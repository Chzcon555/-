# -*- coding: utf-8 -*-
"""WSP 程序 3：用扩参腾出的新单元做「闭式读出拟合」（把容量真正用起来）

思路（零梯度）：
  扩参后末层有 896 个 fc2 列恒为 0 的空单元。取其中 r 个作为随机特征 φ(h)，
  在语料上最小化「logit 残差」的二乘误差：
        min_U  || A U Wᵀ − R ||²,   A = φ(H) ∈ R^{N×r},  R = Y_onehot − logits
  正规方程可分离（Kronecker 结构）：
        U = (AᵀA + λI)⁻¹ (Aᵀ R W) (WᵀW + λI)⁻¹
  —— 全是闭式矩阵解，没有反传、没有梯度下降、没有有限差分。

用法：
  python wsp2_fit.py --weights weights_v21_wsp2 --out weights_v21_wsp2_fit \
      --rank 256 --lam 1e-2 --scale 1.0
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
from eval_suite import build_slices, CTX  # noqa: E402


def collect(m, windows, layer, max_tokens=8000):
    """单次前向：收集第 layer 层 MLP 输入 h2、最终 logits、下一 token 目标。
    windows 为若干 [T] token 数组（每个 ≤ max_seq_len）。"""
    w = m.w
    Hs, Ls, Ys = [], [], []
    n = 0
    for ids in windows:
        if len(ids) < 8:
            continue
        x = w["tok_emb_weight"][ids] + w["pos_emb_weight"][np.arange(len(ids))]
        T = len(ids)
        mask = np.triu(np.full((T, T), -1e30, dtype=np.float32), k=1)
        h_keep = None
        for i in range(m.L):
            p = f"blocks_{i}_"
            h = layernorm(x, w[p + "ln1_weight"], w[p + "ln1_bias"])
            qkv = h @ w[p + "attn_qkv_weight"].T + w[p + "attn_qkv_bias"]
            q, k, v = np.split(qkv, 3, axis=-1)
            q = q.reshape(1, T, m.H, m.dh).transpose(0, 2, 1, 3)
            k = k.reshape(1, T, m.H, m.dh).transpose(0, 2, 1, 3)
            v = v.reshape(1, T, m.H, m.dh).transpose(0, 2, 1, 3)
            att = softmax(q @ k.transpose(0, 1, 3, 2) / math.sqrt(m.dh) + mask, axis=-1)
            y = (att @ v).transpose(0, 2, 1, 3).reshape(1, T, m.d)
            x = x + y @ w[p + "attn_proj_weight"].T + w[p + "attn_proj_bias"]
            h2 = layernorm(x, w[p + "ln2_weight"], w[p + "ln2_bias"])
            if i == layer:
                h_keep = h2[0, :-1].copy()
            ff = gelu(h2 @ w[p + "mlp_fc1_weight"].T + w[p + "mlp_fc1_bias"])
            x = x + ff @ w[p + "mlp_fc2_weight"].T + w[p + "mlp_fc2_bias"]
        xf = layernorm(x, w["ln_f_weight"], w["ln_f_bias"])
        logits = xf @ w["tok_emb_weight"].T
        Hs.append(h_keep)
        Ls.append(logits[0, :-1])
        Ys.append(ids[1:])
        n += T - 1
        if n >= max_tokens:
            break
    return (np.concatenate(Hs, 0), np.concatenate(Ls, 0), np.concatenate(Ys, 0))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--weights", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--layer", type=int, default=13)
    ap.add_argument("--rank", type=int, default=256)
    ap.add_argument("--lam", type=float, default=1e-2)
    ap.add_argument("--scale", type=float, default=1.0)
    ap.add_argument("--max-tokens", type=int, default=8000)
    args = ap.parse_args()

    m = TinyLMNumpy(args.weights)
    w = m.w
    sl = build_slices(n_per_gen=30)
    windows = []
    for t in sl.values():
        ids = np.array(m.encode(t), dtype=np.int64)
        for i in range(0, len(ids) - m.max_len - 1, m.max_len):
            windows.append(ids[i:i + m.max_len])
    H, LG, Y = collect(m, windows, args.layer, args.max_tokens)
    N = len(H)
    print(f"[DATA] tokens={N} V={m.V} d={m.d}")

    p = f"blocks_{args.layer}_"
    W1, b1 = w[p + "mlp_fc1_weight"], w[p + "mlp_fc1_bias"]
    W2 = w[p + "mlp_fc2_weight"]
    ff = W1.shape[0]
    free = np.where(np.abs(W2).sum(0) == 0)[0]
    r = min(args.rank, len(free))
    idx = free[:r]
    print(f"[UNIT] ff={ff} free={len(free)} use={r}")

    A = gelu(H @ W1[idx].T + b1[idx]).astype(np.float64)      # [N,r]
    W = w["tok_emb_weight"].astype(np.float64)                # [V,d]
    # 残差目标：onehot - P(当前预测概率)，只用 top-k 加速
    lg = LG - LG.max(-1, keepdims=True)
    Pp = np.exp(lg)
    Pp /= Pp.sum(-1, keepdims=True)
    R = -Pp
    R[np.arange(N), Y] += 1.0
    del Pp

    AtA = A.T @ A + args.lam * np.eye(r)
    BtB = W.T @ W + args.lam * np.eye(W.shape[1])
    rhs = A.T @ (R @ W.astype(np.float32))                    # [r,d]
    U = np.linalg.solve(AtA, rhs)
    U = np.linalg.solve(BtB, U.T).T                           # [r,d] -> fc2 列
    U *= args.scale
    print(f"[SOLVE] |U|={np.linalg.norm(U):.3f} max|U|={np.abs(U).max():.3f} "
          f"fit_rmse={np.sqrt(((A @ U @ W.T - R) ** 2).mean()):.4f} "
          f"base_rmse={np.sqrt((R ** 2).mean()):.4f}")

    nW2 = W2.copy()
    nW2[:, idx] = U.T.astype(np.float32)
    newW = dict(w)
    newW[p + "mlp_fc2_weight"] = nW2

    os.makedirs(args.out, exist_ok=True)
    for f in ("config.json", "vocab.json"):
        shutil.copy(os.path.join(args.weights, f), os.path.join(args.out, f))
    np.savez(os.path.join(args.out, "model_best.npz"),
             **{k: np.asarray(v) for k, v in newW.items()})
    json.dump({"layer": args.layer, "rank": r, "lam": args.lam, "scale": args.scale,
               "tokens": int(N)}, open(os.path.join(args.out, "wsp_fit_meta.json"), "w"),
              ensure_ascii=False, indent=2)
    print(f"[SAVE] {args.out}")


if __name__ == "__main__":
    main()
