# -*- coding: utf-8 -*-
"""WSP 程序 0：函数保持的 MLP 加宽（参数扩张，零梯度、零行为变化）

p(W) -> W' ：
  每层 MLP 中间维 ff -> ff + E。
    · 新单元 fc1 行 = 从本层已有行的高斯统计（按列均值/标准差）采样，
      使新单元的预激活分布与旧单元同量级；
    · 新单元 fc2 列 = 精确 0。
  因为 fc2 新列为 0，新增单元对残差流的贡献恒为 0 —— 输出与原网络**逐位相同**。
  换句话说：先扩出"空地"，再由后续权重程序把功能写进去。

用法：
  python wsp2_expand.py --weights <orig_dir> --out <new_dir> --extra 896
  python wsp2_expand.py --weights <orig_dir> --out <new_dir> --verify
"""
from __future__ import annotations
import argparse, json, os, shutil, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
_cands = [os.path.join(os.path.dirname(HERE), "train"),
          os.path.join(os.path.dirname(HERE), "pkg", "chz-tinylm-v2.1-wsp", "model")]
MODEL_DIR = next(p for p in _cands if os.path.exists(os.path.join(p, "infer_numpy.py")))
sys.path.insert(0, MODEL_DIR)
from infer_numpy import TinyLMNumpy  # noqa: E402


def expand(w, extra, seed=20261121):
    rng = np.random.default_rng(seed)
    nL = sum(1 for k in w if k.endswith("mlp_fc1_weight"))
    out = dict(w)
    for i in range(nL):
        p = f"blocks_{i}_"
        W1, b1 = w[p + "mlp_fc1_weight"], w[p + "mlp_fc1_bias"]
        W2, b2 = w[p + "mlp_fc2_weight"], w[p + "mlp_fc2_bias"]
        ff, d = W1.shape
        # 行统计（按输入维），保证新单元预激活与旧单元同分布
        mu = W1.mean(0)
        sd = W1.std(0) + 1e-6
        newW1 = np.empty((extra, d), dtype=np.float32)
        for j in range(extra):
            newW1[j] = mu + sd * rng.standard_normal(d).astype(np.float32)
        newb1 = (b1.mean() + b1.std() * rng.standard_normal(extra)).astype(np.float32)
        newW2 = np.zeros((d, extra), dtype=np.float32)   # 精确 0：函数保持的关键
        out[p + "mlp_fc1_weight"] = np.concatenate([W1, newW1], 0)
        out[p + "mlp_fc1_bias"] = np.concatenate([b1, newb1], 0)
        out[p + "mlp_fc2_weight"] = np.concatenate([W2, newW2], 1)
        out[p + "mlp_fc2_bias"] = b2
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--weights", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--extra", type=int, default=896)
    ap.add_argument("--verify", action="store_true")
    args = ap.parse_args()

    m = TinyLMNumpy(args.weights)
    w = m.w
    w2 = expand(w, args.extra)

    n_old = sum(v.size for v in w.values())
    n_new = sum(v.size for v in w2.values())
    print(f"[EXPAND] params {n_old:,} -> {n_new:,}  (+{n_new - n_old:,}, "
          f"{(n_new / n_old - 1) * 100:.1f}%)")

    os.makedirs(args.out, exist_ok=True)
    for f in ("config.json", "vocab.json"):
        shutil.copy(os.path.join(args.weights, f), os.path.join(args.out, f))
    np.savez(os.path.join(args.out, "model_best.npz"),
             **{k: np.asarray(v) for k, v in w2.items()})
    print(f"[SAVE] {args.out}/model_best.npz "
          f"{os.path.getsize(os.path.join(args.out, 'model_best.npz')) / 1e6:.0f} MB")

    if args.verify:
        m2 = TinyLMNumpy(args.out)
        probes = ["春天的山谷里，归舟", "def fib(n):\n",  "计算 3加5：", "人工智能是"]
        worst = 0.0
        for t in probes:
            ids = np.array(m.encode(t), dtype=np.int64)
            a, b = m.forward(ids), m2.forward(ids)
            worst = max(worst, float(np.abs(a - b).max()))
        print(f"[VERIFY] 最大 logit 偏差 = {worst:.3e}（应严格为 0）")


if __name__ == "__main__":
    main()
