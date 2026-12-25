# -*- coding: utf-8 -*-
"""双引擎一致性校验：PyTorch 训练模型 vs NumPy 推理引擎。

用途：扩参权重（ff=2688）在 PyTorch 侧必须能正确加载；如果 d_ff 没配对，
MLP 权重会被 `strict=False` 静默跳过，训练出来的模型和推理引擎对不上。
本脚本用同一段文本比对 logits，最大偏差应在 1e-3 量级以内。

用法：
  python verify_pt_numpy.py --weights <权重目录> [--probe "春天的山谷里，归舟"]
"""
from __future__ import annotations
import argparse, json, os, sys
import numpy as np
import torch

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from architecture import TinyLM, TinyLMConfig  # noqa: E402
from infer_numpy import TinyLMNumpy            # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--weights", required=True)
    ap.add_argument("--probe", default="春天的山谷里，归舟正在远行。")
    args = ap.parse_args()

    cfg_d = json.load(open(os.path.join(args.weights, "config.json"), encoding="utf-8"))
    ff = np.load(os.path.join(args.weights, "model_best.npz"))["blocks_0_mlp_fc1_weight"].shape[0]
    cfg = TinyLMConfig.from_dict(cfg_d)
    if cfg.d_ff == 0:
        cfg.d_ff = ff
    print(f"[cfg] d_model={cfg.d_model} layers={cfg.n_layers} heads={cfg.n_heads} "
          f"d_ff(cfg)={cfg.d_ff} d_ff(权重)={ff}")
    assert cfg.d_ff == ff, "d_ff 与权重不符：训练会静默跳过 MLP 权重"

    model = TinyLM(cfg).eval()
    arrays = dict(np.load(os.path.join(args.weights, "model_best.npz")))
    key_map = {n.replace(".", "_"): n for n, _ in model.named_parameters()}
    state, skipped = {}, []
    for k, v in arrays.items():
        if k not in key_map:
            skipped.append(k)
            continue
        p = dict(model.named_parameters())[key_map[k]]
        if tuple(p.data.shape) == v.shape:
            state[key_map[k]] = torch.from_numpy(v)
        else:
            skipped.append(f"{k} shape {v.shape} vs {tuple(p.data.shape)}")
    model.load_state_dict(state, strict=False)
    print(f"[load] 载入 {len(state)} 个张量，跳过 {len(skipped)} 个"
          + (f"：{skipped[:3]}" if skipped else ""))

    m = TinyLMNumpy(args.weights)
    ids = np.array(m.encode(args.probe), dtype=np.int64)
    with torch.no_grad():
        lg_pt = model(torch.from_numpy(ids)[None, :])[0].numpy()
    lg_np = m.forward(ids)
    diff = np.abs(lg_pt - lg_np).max()
    agree = float((lg_pt.argmax(-1) == lg_np.argmax(-1)).mean())
    print(f"[parity] max|Δlogit| = {diff:.3e}   top-1 一致率 = {agree:.3f}")
    ok = diff < 5e-3 and agree > 0.99
    print("[OK] 双引擎一致" if ok else "[FAIL] 不一致：检查 d_ff / 权重键名 / 归一化实现")
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
