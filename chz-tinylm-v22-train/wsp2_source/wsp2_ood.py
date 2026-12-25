# -*- coding: utf-8 -*-
"""WSP 程序 2：分布外保守化门（OOD 保守化，零梯度、闭式解）

动机（实测）：模型在域外文本上 PPL≈3894，比「1067 字均匀猜」的 1067 还差 ——
即它在不认识的文本上**过度自信地猜错**。这不是"泛化不足"，是"该收的时候不收"。

程序 p(W,I) -> W'：
  1. 检测方向：末层 MLP 输入 h 上，w = normalize(mean(h_OOD) - mean(h_域内))，
     阈值 t = percentile(w·h_域内, 99.5) —— 域内几乎不触发（≤0.5% 位置）；
  2. 保守化读出：把「把输出边际往均匀方向拉」写成 token 向量 c = -log q（q 为域内平均预测边际），
     用最小二乘把它投影回隐藏空间：u = -(λ/K)·(WᵀW+εI)⁻¹ Wᵀ c，
     这样 fc2 列 u 在 logit 空间里近似等于 -λ·log q；
  3. 在末层新单元写入一对斜坡门（饱和到 K），fc2 列 = u / -u 的组合。
     域内：门关 → 输出恒 0，网络与原版权重逐位一致；
     域外：门开 → 输出边际被拉平，不再"自信地猜错"。

这不是"教模型新知识"，而是"让它在不认识的文本上别把话说满" —— 报告里单独归类为
「OOD 保守化 / 校准」，不与"能力提升"混为一谈。

用法：
  python wsp2_ood.py --weights weights_v21_wsp2 --out weights_v21_wsp2_ood --lam 0.6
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
from wsp2_program import forward_collect, CLEAN  # noqa: E402
from eval_suite import OOD, build_slices  # noqa: E402


def collect_h(m, texts, layer):
    out = []
    for t in texts:
        ids = m.encode(t)[:m.max_len]
        if len(ids) < 4:
            continue
        out.append(forward_collect(m, np.array(ids), {layer})[layer])
    return np.concatenate(out, 0)


def mean_softmax(m, enc, nwin=2, batch=4):
    V = m.V
    acc = np.zeros(V, dtype=np.float64)
    n = 0
    for g, ids in enc.items():
        wins = [ids[i:i + 448 + 1] for i in range(0, len(ids) - 449, 448)][:nwin]
        for s in range(0, len(wins), batch):
            chunk = wins[s:s + batch]
            arr = np.stack([np.asarray(w[:-1], dtype=np.int64) for w in chunk])
            lg = m.forward(arr)
            p = np.exp(lg - lg.max(-1, keepdims=True))
            p /= p.sum(-1, keepdims=True)
            acc += p.reshape(-1, V).sum(0)
            n += p.shape[0] * p.shape[1]
    return acc / max(n, 1)


def auc(score, label):
    order = np.argsort(score)
    ranks = np.empty(len(score), dtype=np.float64)
    ranks[order] = np.arange(1, len(score) + 1)
    n1 = label.sum()
    n0 = len(label) - n1
    if n1 == 0 or n0 == 0:
        return float("nan")
    return float((ranks[label == 1].sum() - n1 * (n1 + 1) / 2) / (n1 * n0))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--weights", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--lam", type=float, default=0.6)
    ap.add_argument("--layers", default="13")
    ap.add_argument("--K", type=float, default=3.0)
    ap.add_argument("--k", type=float, default=2.0)
    ap.add_argument("--pct", type=float, default=99.5)
    ap.add_argument("--eps", type=float, default=1e-2)
    ap.add_argument("--allow-cannibalize", action="store_true")
    args = ap.parse_args()

    def parse_layers(s):
        if "-" in s:
            a, b = s.split("-")
            return list(range(int(a), int(b) + 1))
        return [int(x) for x in s.split(",")]

    m = TinyLMNumpy(args.weights)
    w = m.w
    sl = build_slices(n_per_gen=25)
    in_dist = list(sl.values())[:5] + CLEAN

    enc = {g: np.array(m.encode(t_)[:20000], dtype=np.int32) for g, t_ in sl.items()}
    q = mean_softmax(m, enc)
    q = np.clip(q, 1e-8, 1)
    c = -np.log(q)                      # 往均匀拉的 token 向量
    c -= c.mean()
    W = w["tok_emb_weight"].astype(np.float64)          # [V,d]
    G = W.T @ W + args.eps * np.eye(W.shape[1])

    newW = dict(w)
    metas, units = [], 0
    for layer in parse_layers(args.layers):
        hC = collect_h(m, in_dist, layer)
        hO = collect_h(m, OOD, layer)
        d = hO.mean(0) - hC.mean(0)
        d /= np.linalg.norm(d) + 1e-8
        pc, po = hC @ d, hO @ d
        t = float(np.percentile(pc, args.pct))
        a = auc(np.concatenate([pc, po]),
                np.concatenate([np.zeros(len(pc)), np.ones(len(po))]))
        fire_in = float((pc > t).mean())
        fire_out = float((po > t).mean())
        u = -(args.lam / args.K) * np.linalg.solve(G, W.T @ c)
        u = u.astype(np.float32)
        proj = W @ u
        cos = float(proj @ c / (np.linalg.norm(proj) * np.linalg.norm(c) + 1e-12))
        print(f"[DET L{layer}] AUC={a:.4f} fire_in={fire_in*100:.3f}% "
              f"fire_out={fire_out*100:.2f}% t={t:.2f} cos={cos:.3f}", flush=True)

        p = f"blocks_{layer}_"
        W1, b1 = w[p + "mlp_fc1_weight"], w[p + "mlp_fc1_bias"]
        W2, b2 = w[p + "mlp_fc2_weight"], w[p + "mlp_fc2_bias"]
        new_cols = np.where(np.abs(W2).sum(0) == 0)[0]
        nW1, nb1, nW2, nb2 = W1.copy(), b1.copy(), W2.copy(), b2.copy()
        if len(new_cols) < 2:
            if not args.allow_cannibalize:
                raise SystemExit(f"layer {layer} 没有空闲新单元，请先扩参或加 --allow-cannibalize")
            # 兜底：挑域内最不活跃的 2 个单元腾空（把均值贡献折进 fc2_bias）
            pre = hC @ W1.T + b1
            score = np.abs(pre.mean(0))
            jA = int(np.argmin(score))
            sc = score.copy()
            sc[jA] = 1e9
            jB = int(np.argmin(sc))
            nb2 = nb2 + float(np.mean(np.maximum(pre[:, jA], 0))) * W2[:, jA]
            nb2 = nb2 + float(np.mean(np.maximum(pre[:, jB], 0))) * W2[:, jB]
            print(f"[CANN] L{layer} 沿用已有单元 {jA},{jB}（已折抵均值贡献）")
        else:
            jA, jB = int(new_cols[0]), int(new_cols[1])
        nW1[jA] = args.k * d.astype(np.float32)
        nb1[jA] = -args.k * t
        nW1[jB] = args.k * d.astype(np.float32)
        nb1[jB] = -args.k * t - args.K
        nW2[:, jA] = u
        nW2[:, jB] = -u
        newW[p + "mlp_fc1_weight"] = nW1
        newW[p + "mlp_fc1_bias"] = nb1
        newW[p + "mlp_fc2_weight"] = nW2
        newW[p + "mlp_fc2_bias"] = nb2
        units += 2
        metas.append({"layer": layer, "t": round(t, 4), "auc": round(a, 4),
                      "fire_in": round(fire_in, 5), "fire_out": round(fire_out, 4),
                      "cos": round(cos, 4), "jA": jA, "jB": jB})

    os.makedirs(args.out, exist_ok=True)
    for f in ("config.json", "vocab.json"):
        shutil.copy(os.path.join(args.weights, f), os.path.join(args.out, f))
    np.savez(os.path.join(args.out, "model_best.npz"),
             **{k: np.asarray(v) for k, v in newW.items()})
    with open(os.path.join(args.out, "wsp_ood_meta.json"), "w", encoding="utf-8") as f:
        json.dump({"lam": args.lam, "K": args.K, "k": args.k, "pct": args.pct,
                   "layers": parse_layers(args.layers), "gates": metas},
                  f, ensure_ascii=False, indent=2)
    print(f"[SAVE] {args.out}  gates={units}")


if __name__ == "__main__":
    main()
