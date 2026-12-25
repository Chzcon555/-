# -*- coding: utf-8 -*-
"""WSP 程序 1：把「漂移纠正门」写进扩参腾出的新单元（零梯度、不改原单元）

p(W, I) -> W'：
  1. 逐层收集 MLP 输入激活 h（ln2 输出），在「干净同域文本」C 与「跑偏文本」D 上各取一遍；
  2. 方向 d = normalize(mean(D) - mean(C))；阈值 t = percentile(d·h_clean, 99) + margin；
  3. 在扩参新增的单元里取一对 (jA, jB)，写入斜坡门
        pre_A = k(d·h - t)          -> GELU
        pre_B = k(d·h - t) - K      -> GELU
        贡献   = (GELU(pre_A) - GELU(pre_B)) * v,  v = -alpha * d
     门只在 d·h 超过干净分布 99% 分位时才打开，沿漂移反方向把表征拉回来；
     门关时输出恒 0，等价于原网络。

与上一版的差别（关键）：
  上一版把门写进**已有**单元，用「平均贡献折进 fc2_bias」抵偿 —— 相当于拿原有记忆换泛化，
  实测代码 PPL 从 1.31 退化到 1.59。
  本版先做函数保持扩参，门写进 fc2 列恒为 0 的**新单元**，原单元一个不动：
  门关时网络与原版逐位一致，泛化收益不再以原有能力为代价。

用法：
  python wsp2_program.py --weights weights_v21_wsp2 --out weights_v21_wsp2_gate \
      --alpha 8 --layers 6-13 --dirs 3
"""
from __future__ import annotations
import argparse, json, math, os, shutil, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
_cands = [os.path.join(ROOT, "train"),
          os.path.join(ROOT, "pkg", "chz-tinylm-v2.1-wsp", "model")]
MODEL_DIR = next(p for p in _cands if os.path.exists(os.path.join(p, "infer_numpy.py")))
sys.path.insert(0, MODEL_DIR)
sys.path.insert(0, HERE)
from infer_numpy import TinyLMNumpy, layernorm, gelu, softmax  # noqa: E402

CACHE = os.path.join(HERE, "data", "acts.npz")

CLEAN = [
    "神经网络是用层层矩阵运算拟合规律的结构。",
    "人工智能是人类智慧的延伸，它通过数据学习规律。",
    "春天的山谷里，归舟正在远行，溪流终会告别。",
    "量子计算利用量子叠加原理处理信息。",
    "分类算法从样本中学习决策边界。",
    "深夜的图书馆只剩一盏灯，管理员把最后一排书推回书架。",
    "问：地球有几个卫星？答：一个，月球。",
    "def is_even(n):\n    return n % 2 == 0\n",
    "def fib(n):\n    if n <= 1:\n        return n\n    return fib(n-1) + fib(n-2)\n",
    "class Point:\n    def __init__(self, x, y):\n        self.x = x\n        self.y = y\n",
]

# 三类「跑偏」提示族：中文散文被代码/算式/调试块入侵；代码被调试展示块入侵
DRIFT_FAMILIES = {
    "code_invade": ["从前有一座城", "春天的山谷里，归舟", "记忆像一条河", "远方的灯塔亮起"],
    "arith_invade": ["宇宙的样子", "秋天的树林", "时间像流水", "夜晚的城市"],
    "debug_invade": ["def fib(n):\n", "class Point:\n", "def bubble_sort(arr):\n"],
}

MARKERS = ["# 错误代码：", "AI 分析：", "AI 修复：", "用户：下面这段代码",
           "\ndef ", "\nimport ", "\nclass ", "\n回答：", "\n计算 ", "等于", "思考：\n"]


def forward_collect(m, ids, layers):
    w = m.w
    x = w["tok_emb_weight"][ids] + w["pos_emb_weight"][np.arange(len(ids))]
    T = len(ids)
    mask = np.triu(np.full((T, T), -1e30, dtype=np.float32), k=1)
    out = {}
    for i in range(m.L):
        p = f"blocks_{i}_"
        h = layernorm(x, w[p + "ln1_weight"], w[p + "ln1_bias"])
        qkv = h @ w[p + "attn_qkv_weight"].T + w[p + "attn_qkv_bias"]
        q, k, v = np.split(qkv, 3, axis=-1)
        q = q.reshape(1, T, m.H, m.dh).transpose(0, 2, 1, 3)
        k = k.reshape(1, T, m.H, m.dh).transpose(0, 2, 1, 3)
        v = v.reshape(1, T, m.H, m.dh).transpose(0, 2, 1, 3)
        att = q @ k.transpose(0, 1, 3, 2) / math.sqrt(m.dh)
        att = softmax(att + mask, axis=-1)
        y = (att @ v).transpose(0, 2, 1, 3).reshape(1, T, m.d)
        x = x + y @ w[p + "attn_proj_weight"].T + w[p + "attn_proj_bias"]
        h2 = layernorm(x, w[p + "ln2_weight"], w[p + "ln2_bias"])
        if i in layers:
            out[i] = h2[0].copy()
        ff = gelu(h2 @ w[p + "mlp_fc1_weight"].T + w[p + "mlp_fc1_bias"])
        x = x + ff @ w[p + "mlp_fc2_weight"].T + w[p + "mlp_fc2_bias"]
    return out


def drift_text(m, prompts, n=200, seed=11):
    """生成会跑偏的续写，只保留「首次出现入侵锚点」附近的一段作为跑偏样本。"""
    out = []
    for p in prompts:
        t = m.generate(p, max_len=n, temperature=0.9, top_k=20, seed=seed)
        cut = len(t)
        for mk in MARKERS:
            i = t.find(mk)
            if i > 5:
                cut = min(cut, i)
        out.append(t[max(0, cut - 40):cut + 90])
    return out


def collect(m, layers):
    if os.path.exists(CACHE):
        z = np.load(CACHE)
        C = {i: z[f"C{i}"] for i in layers}
        D = {f: {i: z[f"D_{f}_{i}"] for i in layers} for f in DRIFT_FAMILIES}
        print(f"[CACHE] {CACHE}")
        return C, D
    C = {i: [] for i in layers}
    for t in CLEAN:
        ids = m.encode(t)[:m.max_len]
        if len(ids) < 4:
            continue
        hs = forward_collect(m, np.array(ids), set(layers))
        for i in layers:
            C[i].append(hs[i])
    C = {i: np.concatenate(C[i], 0) for i in layers if C[i]}
    D = {}
    for fam, prompts in DRIFT_FAMILIES.items():
        D[fam] = {i: [] for i in layers}
        for t in drift_text(m, prompts):
            ids = m.encode(t)[:m.max_len]
            if len(ids) < 4:
                continue
            hs = forward_collect(m, np.array(ids), set(layers))
            for i in layers:
                D[fam][i].append(hs[i])
        D[fam] = {i: np.concatenate(D[fam][i], 0) for i in layers if D[fam][i]}
    os.makedirs(os.path.dirname(CACHE), exist_ok=True)
    np.savez(CACHE, **{f"C{i}": v for i, v in C.items()},
             **{f"D_{f}_{i}": v for f in D for i, v in D[f].items()})
    print(f"[CACHE] saved {CACHE}")
    return C, D


def directions(C, D, layers, ndirs):
    """返回 {layer: [(name, d, t)]}。ndirs=1 用合并均值差；3 用三族跑偏各一条。"""
    out = {}
    for i in layers:
        hc = C[i]
        ds = []
        if ndirs == 1:
            hd = np.concatenate([D[f][i] for f in D], 0)
            d = hd.mean(0) - hc.mean(0)
            ds.append(("mixed", d / (np.linalg.norm(d) + 1e-8), None))
        else:
            for fam in D:
                hd = D[fam][i]
                d = hd.mean(0) - hc.mean(0)
                ds.append((fam, d / (np.linalg.norm(d) + 1e-8), None))
        out[i] = ds
    return out


def write_gates(w, layer_dirs, alpha, k=2.0, K=3.0, t_margin=0.6, clean_proj=None):
    newW = dict(w)
    meta = []
    unit_base = {}
    for i, ds in layer_dirs.items():
        p = f"blocks_{i}_"
        W1, b1 = w[p + "mlp_fc1_weight"], w[p + "mlp_fc1_bias"]
        W2, b2 = w[p + "mlp_fc2_weight"], w[p + "mlp_fc2_bias"]
        ff = W1.shape[0]
        nW1, nb1, nW2 = W1.copy(), b1.copy(), W2.copy()
        # 新单元：fc2 列必须全 0 才能保证「门关 = 原网络」
        new_cols = np.where(np.abs(W2).sum(0) == 0)[0]
        assert len(new_cols) >= 2 * len(ds), f"layer {i} 可用新单元不足"
        for j, (name, d, _) in enumerate(ds):
            jA, jB = int(new_cols[2 * j]), int(new_cols[2 * j + 1])
            pc = clean_proj[i] @ d
            t = float(np.percentile(pc, 99)) + t_margin
            nW1[jA] = k * d.astype(np.float32)
            nb1[jA] = -k * t
            nW1[jB] = k * d.astype(np.float32)
            nb1[jB] = -k * t - K
            v = (-alpha * d).astype(np.float32)
            nW2[:, jA] = v
            nW2[:, jB] = -v
            meta.append({"layer": i, "dir": name, "jA": jA, "jB": jB, "t": round(t, 3),
                         "normsd": round(float(np.abs(pc).mean()), 3)})
        newW[p + "mlp_fc1_weight"] = nW1
        newW[p + "mlp_fc1_bias"] = nb1
        newW[p + "mlp_fc2_weight"] = nW2
    return newW, meta


def parse_layers(s):
    if "-" in s:
        a, b = s.split("-")
        return list(range(int(a), int(b) + 1))
    return [int(x) for x in s.split(",")]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--weights", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--alpha", type=float, default=8.0)
    ap.add_argument("--layers", default="6-13")
    ap.add_argument("--dirs", type=int, default=3, choices=[1, 3])
    ap.add_argument("--k", type=float, default=2.0)
    ap.add_argument("--K", type=float, default=3.0)
    ap.add_argument("--t-margin", type=float, default=0.6)
    ap.add_argument("--no-save", action="store_true")
    args = ap.parse_args()

    m = TinyLMNumpy(args.weights)
    layers = parse_layers(args.layers)
    C, D = collect(m, layers)
    layer_dirs = directions(C, D, layers, args.dirs)
    newW, meta = write_gates(m.w, layer_dirs, args.alpha, args.k, args.K,
                             args.t_margin, clean_proj=C)

    n_edit = sum(2 * (m.d + 1) + 2 * m.d for _ in meta)
    print(f"[GATE] layers={layers} dirs={args.dirs} alpha={args.alpha} "
          f"gates={len(meta)} edited_params={n_edit:,}")
    if not args.no_save:
        os.makedirs(args.out, exist_ok=True)
        for f in ("config.json", "vocab.json"):
            shutil.copy(os.path.join(args.weights, f), os.path.join(args.out, f))
        np.savez(os.path.join(args.out, "model_best.npz"),
                 **{k: np.asarray(v) for k, v in newW.items()})
        with open(os.path.join(args.out, "wsp_gate_meta.json"), "w", encoding="utf-8") as f:
            json.dump({"alpha": args.alpha, "layers": layers, "dirs": args.dirs,
                       "k": args.k, "K": args.K, "t_margin": args.t_margin,
                       "gates": meta}, f, ensure_ascii=False, indent=2)
        print(f"[SAVE] {args.out}")


if __name__ == "__main__":
    main()
