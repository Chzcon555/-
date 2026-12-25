# -*- coding: utf-8 -*-
"""
CHz-TinyLM 文本生成（PyTorch 推理）
====================================
加载发布的 .npz 权重与配置，交互式/批量生成文本。

用法：
  python generate.py --prompt "春天的山谷" --max-len 120 --temperature 0.8 --top-k 20
  python generate.py --interactive
"""
from __future__ import annotations

import argparse
import os

import numpy as np
import torch

from architecture import TinyLM, TinyLMConfig
from tokenizer import CharTokenizer

HERE = os.path.dirname(os.path.abspath(__file__))


def load_model(weights_dir: str, device: str = "cpu"):
    """从发布目录加载模型（权重为 .npz，config/vocab 为 JSON）。"""
    with open(os.path.join(weights_dir, "config.json"), encoding="utf-8") as f:
        import json
        cfg = TinyLMConfig.from_dict(json.load(f))
    tok = CharTokenizer.load(os.path.join(weights_dir, "vocab.json"))
    model = TinyLM(cfg)

    arrays = dict(np.load(os.path.join(weights_dir, "model_best.npz")))
    # npz 键 = 参数名将 "." 替换为 "_"；用模型自身的参数名列表建立可靠映射
    key_map = {name.replace(".", "_"): name for name, _ in model.named_parameters()}
    state = {}
    for k, v in arrays.items():
        if k not in key_map:
            raise KeyError(f"权重键 {k!r} 无法对应到模型参数")
        state[key_map[k]] = torch.from_numpy(v)
    missing, unexpected = model.load_state_dict(state, strict=False)
    # head.weight 与 tok_emb.weight 共享，允许缺失
    missing = [k for k in missing if k != "head.weight"]
    assert not missing and not unexpected, f"权重加载异常 missing={missing} unexpected={unexpected}"
    model.to(device).eval()
    return model, tok, cfg


@torch.no_grad()
def generate(model, tok, prompt: str, max_len: int = 120,
             temperature: float = 0.8, top_k: int = 20, top_p: float = 1.0,
             seed: int | None = None) -> str:
    if seed is not None:
        torch.manual_seed(seed)
    ids = tok.encode(prompt)
    if not ids:
        ids = [tok.stoi.get("\n", 1)]
    for _ in range(max_len):
        x = torch.tensor([ids[-model.cfg.max_seq_len:]], dtype=torch.long)
        logits, _ = model(x)
        logits = logits[0, -1] / max(temperature, 1e-5)
        if top_k:
            v, _ = torch.topk(logits, min(top_k, logits.numel()))
            logits[logits < v[-1]] = -float("inf")
        if top_p < 1.0:
            sorted_logits, sorted_idx = torch.sort(logits, descending=True)
            cum = torch.cumsum(torch.softmax(sorted_logits, dim=-1), dim=-1)
            sorted_logits[cum - torch.softmax(sorted_logits, dim=-1) >= top_p] = -float("inf")
            logits = torch.zeros_like(logits).scatter(0, sorted_idx, sorted_logits)
        probs = torch.softmax(logits, dim=-1)
        ids.append(int(torch.multinomial(probs, 1)))
    return tok.decode(ids)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--weights", default=os.path.join(HERE, "..", "weights"))
    ap.add_argument("--prompt", default="春天的山谷")
    ap.add_argument("--max-len", type=int, default=120)
    ap.add_argument("--temperature", type=float, default=0.8)
    ap.add_argument("--top-k", type=int, default=20)
    ap.add_argument("--top-p", type=float, default=1.0)
    ap.add_argument("--seed", type=int, default=None)
    ap.add_argument("--interactive", action="store_true")
    args = ap.parse_args()

    model, tok, cfg = load_model(args.weights)
    print(f"模型已加载：{cfg.n_layers} 层 / d_model={cfg.d_model} / "
          f"词表 {cfg.vocab_size} / 上下文 {cfg.max_seq_len}")

    if args.interactive:
        print("进入交互模式，输入提示词回车生成，Ctrl+C 退出。")
        while True:
            try:
                p = input("\n提示词> ").strip()
            except (EOFError, KeyboardInterrupt):
                break
            if not p:
                continue
            print(generate(model, tok, p, args.max_len, args.temperature,
                           args.top_k, args.top_p, args.seed))
    else:
        print(generate(model, tok, args.prompt, args.max_len, args.temperature,
                       args.top_k, args.top_p, args.seed))


if __name__ == "__main__":
    main()
