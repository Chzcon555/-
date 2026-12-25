# -*- coding: utf-8 -*-
"""
CHz-TinyLM 训练脚本（从零训练）
================================
训练流程全部由本项目实现：
  1. 读取/生成自建语料 -> 字符级编码 -> 训练/验证划分；
  2. 随机裁剪定长序列，构造 (输入, 目标) 对；
  3. AdamW（解耦权重衰减，仅作用于矩阵类参数）+ 线性 warmup + 余弦退火；
  4. 梯度裁剪 1.0，定期在验证集上评估损失与困惑度；
  5. 保存最佳权重（.npz，float32）、配置与训练日志。

用法：
  python train.py --out runs/exp1 --steps 2500
"""
from __future__ import annotations

import argparse
import json
import math
import os
import time

import numpy as np
import torch
import torch.nn as nn

from architecture import TinyLM, TinyLMConfig
from tokenizer import CharTokenizer


def build_data(corpus_path: str, vocab_path: str = None, val_frac: float = 0.05):
    """读取语料，构建/加载词表并编码为 token 序列，按尾部比例划分验证集。
    若给出 vocab_path，则加载该词表（迁移学习用，固定词表尺寸，保证可加载旧权重）。"""
    with open(corpus_path, encoding="utf-8") as f:
        text = f.read()
    if vocab_path:
        tok = CharTokenizer.load(vocab_path)
        print(f"[data] 已加载词表 {vocab_path}（词表大小 {tok.vocab_size}）", flush=True)
    else:
        tok = CharTokenizer.build_from_text(text)
    ids = np.array(tok.encode(text), dtype=np.int32)
    n_val = int(len(ids) * val_frac)
    return ids[:-n_val], ids[-n_val:], tok


def get_batch(data: np.ndarray, batch_size: int, seq_len: int,
              generator: torch.Generator):
    """从 token 流中随机裁剪一个批次。"""
    ix = torch.randint(0, len(data) - seq_len - 1, (batch_size,), generator=generator)
    x = torch.stack([torch.from_numpy(data[i:i + seq_len].astype(np.int64)) for i in ix])
    y = torch.stack([torch.from_numpy(data[i + 1:i + seq_len + 1].astype(np.int64)) for i in ix])
    return x, y


@torch.no_grad()
def estimate_loss(model, data, iters, batch_size, seq_len, generator):
    """在训练/验证集上多次采样估计平均损失。"""
    model.eval()
    out = []
    for _ in range(iters):
        x, y = get_batch(data, batch_size, seq_len, generator)
        _, loss = model(x, y)
        out.append(loss.item())
    model.train()
    return float(np.mean(out))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--corpus", default="corpus/corpus.txt")
    ap.add_argument("--out", default="runs/exp1")
    ap.add_argument("--steps", type=int, default=2500)
    ap.add_argument("--batch-size", type=int, default=64)
    ap.add_argument("--seq-len", type=int, default=192,
                    help="训练序列长度。256 可容纳完整函数/类定义，是长代码生成不错乱的关键")
    ap.add_argument("--max-seq-len", type=int, default=320,
                    help="位置嵌入长度（上下文上限）。>= --seq-len，为推理生成留出更长窗口余量")
    ap.add_argument("--d-model", type=int, default=192)
    ap.add_argument("--n-layers", type=int, default=4)
    ap.add_argument("--n-heads", type=int, default=6)
    ap.add_argument("--d-ff", type=int, default=0,
                    help="MLP 中间维；0=4*d_model（默认）。扩参模型必须显式指定（如 2688）")
    ap.add_argument("--dropout", type=float, default=0.1)
    ap.add_argument("--lr", type=float, default=6e-4)
    ap.add_argument("--min-lr-frac", type=float, default=0.1)
    ap.add_argument("--warmup", type=int, default=150)
    ap.add_argument("--weight-decay", type=float, default=0.1)
    ap.add_argument("--grad-clip", type=float, default=1.0)
    ap.add_argument("--eval-interval", type=int, default=100)
    ap.add_argument("--eval-iters", type=int, default=20)
    ap.add_argument("--resume", action="store_true",
                    help="从输出目录的 model_best.npz 断点续训（沙盒休眠中断后使用）")
    ap.add_argument("--vocab", default=None,
                    help="加载已有 vocab.json 固定词表（迁移学习用，确保词表尺寸一致）")
    ap.add_argument("--init-from", default=None,
                    help="从指定 .npz 初始化模型权重（迁移学习，保留已学能力）；"
                         "需配合 --vocab 使用以固定词表尺寸")
    ap.add_argument("--threads", type=int, default=8,
                    help="CPU 训练线程数。小模型下 8 线程显著优于 32（避免线程抖动）")
    ap.add_argument("--seed", type=int, default=42)
    args = ap.parse_args()

    torch.set_num_threads(args.threads)
    torch.manual_seed(args.seed)
    rng = np.random.default_rng(args.seed)
    gen = torch.Generator().manual_seed(args.seed)

    os.makedirs(args.out, exist_ok=True)

    # ---------------- 数据 ----------------
    t0 = time.time()
    train_ids, val_ids, tok = build_data(args.corpus, args.vocab)
    tok.save(os.path.join(args.out, "vocab.json"))
    print(f"[data] 训练 token: {len(train_ids):,}  验证 token: {len(val_ids):,}  "
          f"词表大小: {tok.vocab_size}  ({time.time()-t0:.1f}s)", flush=True)

    # ---------------- 模型 ----------------
    cfg = TinyLMConfig(vocab_size=tok.vocab_size, d_model=args.d_model, d_ff=args.d_ff,
                       n_layers=args.n_layers, n_heads=args.n_heads,
                       max_seq_len=args.max_seq_len, dropout=args.dropout)
    model = TinyLM(cfg)
    n_params = model.num_params()
    print(f"[model] 参数量: {n_params:,} ({n_params/1e6:.2f}M)  配置: {cfg.to_dict()}", flush=True)

    # ---------------- 迁移学习：从已有权重初始化（支持词表扩展）----------------
    if args.init_from:
        init_path = args.init_from
        init_dir = os.path.dirname(os.path.abspath(init_path))
        init_vocab_path = os.path.join(init_dir, "vocab.json")
        old_tok = CharTokenizer.load(init_vocab_path) if os.path.exists(init_vocab_path) else None
        arrays = dict(np.load(init_path))
        key_map = {name.replace(".", "_"): name for name, _ in model.named_parameters()}
        state = {}
        for k, v in arrays.items():
            if k not in key_map:
                continue
            pname = key_map[k]
            p = dict(model.named_parameters())[pname]
            w = torch.from_numpy(v)
            if p.data.shape == w.shape:
                state[pname] = w
            elif (pname == "tok_emb.weight" and w.dim() == 2 and p.data.dim() == 2
                  and w.shape[1] == p.data.shape[1] and old_tok is not None):
                # 字符对齐扩展：旧词表中的字复制权重，新字随机初始化（影响极小）
                ext = p.data.clone()
                for new_id, ch in tok.itos.items():
                    if ch in old_tok.stoi:
                        ext[new_id] = w[old_tok.stoi[ch]]
                    else:
                        nn.init.normal_(ext[new_id], mean=0.0, std=0.02)
                state[pname] = ext
                reused = sum(1 for ch in tok.itos.values() if ch in old_tok.stoi)
                print(f"[init] tok_emb 按字符对齐扩展：{old_tok.vocab_size} -> {tok.vocab_size} "
                      f"（复用 {reused} 字，新增随机 {tok.vocab_size - reused} 字）", flush=True)
            else:
                print(f"[init] 跳过 {pname}：形状 {tuple(w.shape)} vs {tuple(p.data.shape)} 非 embedding 扩展", flush=True)
        missing = model.load_state_dict(state, strict=False)
        print(f"[init] 已从 {init_path} 初始化权重：加载 {len(state)}/{len(key_map)} 个张量；"
              f"缺失 {len(missing.missing_keys)} 个（head 与 tok_emb 共享，无需加载）", flush=True)

    # ---------------- 优化器 ----------------
    # 权重衰减只作用于 >=2 维参数（矩阵），LayerNorm/偏置不衰减
    decay, no_decay = [], []
    for p in model.parameters():
        (decay if p.dim() >= 2 else no_decay).append(p)
    optim = torch.optim.AdamW([
        {"params": decay, "weight_decay": args.weight_decay},
        {"params": no_decay, "weight_decay": 0.0},
    ], lr=args.lr, betas=(0.9, 0.95), eps=1e-8)

    def lr_at(step: int) -> float:
        if step < args.warmup:
            return args.lr * (step + 1) / args.warmup
        prog = (step - args.warmup) / max(1, args.steps - args.warmup)
        prog = min(1.0, max(0.0, prog))
        cos = 0.5 * (1.0 + math.cos(math.pi * prog))
        return args.lr * (args.min_lr_frac + (1 - args.min_lr_frac) * cos)

    # ---------------- 训练循环 ----------------
    log_path = os.path.join(args.out, "train_log.jsonl")
    start_step, best_val = 0, float("inf")
    if args.resume:
        best_path = os.path.join(args.out, "model_best.npz")
        if os.path.exists(best_path):
            arrays = dict(np.load(best_path))
            key_map = {name.replace(".", "_"): name for name, _ in model.named_parameters()}
            state = {key_map[k]: torch.from_numpy(v) for k, v in arrays.items()}
            model.load_state_dict(state, strict=False)
            if os.path.exists(log_path):
                with open(log_path, encoding="utf-8") as f:
                    records = [json.loads(l) for l in f if l.strip()]
                if records:
                    start_step = records[-1]["step"] + 1
                    best_val = min(r["val_loss"] for r in records)
            print(f"[resume] 已从 {best_path} 恢复，起始 step={start_step}，"
                  f"历史最佳 val_loss={best_val:.4f}", flush=True)
        else:
            print("[resume] 未找到 model_best.npz，改为从头训练", flush=True)
    log_f = open(log_path, "a" if args.resume else "w", encoding="utf-8")
    t_start = time.time()
    tokens_seen = 0

    for step in range(start_step, args.steps):
        lr = lr_at(step)
        for g in optim.param_groups:
            g["lr"] = lr

        x, y = get_batch(train_ids, args.batch_size, args.seq_len, gen)
        _, loss = model(x, y)
        optim.zero_grad(set_to_none=True)
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), args.grad_clip)
        optim.step()
        tokens_seen += x.numel()

        if step % args.eval_interval == 0 or step == args.steps - 1:
            tl = estimate_loss(model, train_ids, args.eval_iters,
                               args.batch_size, args.seq_len, gen)
            vl = estimate_loss(model, val_ids, args.eval_iters,
                               args.batch_size, args.seq_len, gen)
            rec = {
                "step": step, "train_loss": round(tl, 4),
                "val_loss": round(vl, 4),
                "val_ppl": round(math.exp(min(vl, 20)), 2),
                "lr": lr, "elapsed_s": round(time.time() - t_start, 1),
                "tokens_seen": tokens_seen,
            }
            log_f.write(json.dumps(rec, ensure_ascii=False) + "\n")
            log_f.flush()
            print(f"[step {step:5d}] train_loss={tl:.4f} val_loss={vl:.4f} "
                  f"val_ppl={rec['val_ppl']:.2f} lr={lr:.2e} "
                  f"({rec['elapsed_s']:.0f}s)", flush=True)
            if vl < best_val:
                best_val = vl
                save_checkpoint(model, cfg, args.out, "best")

    save_checkpoint(model, cfg, args.out, "final")

    total_s = time.time() - t_start
    summary = {
        "params": n_params, "steps": args.steps,
        "tokens_seen": tokens_seen,
        "best_val_loss": round(best_val, 4),
        "best_val_ppl": round(math.exp(min(best_val, 20)), 2),
        "train_seconds": round(total_s, 1),
        "threads": args.threads, "seed": args.seed,
        "config": cfg.to_dict(),
    }
    with open(os.path.join(args.out, "summary.json"), "w", encoding="utf-8") as f:
        json.dump(summary, f, ensure_ascii=False, indent=2)
    print(f"[done] 最佳验证损失 {best_val:.4f} (ppl {summary['best_val_ppl']})，"
          f"总耗时 {total_s/60:.1f} 分钟，checkpoint 已保存到 {args.out}", flush=True)


def save_checkpoint(model: TinyLM, cfg: TinyLMConfig, out_dir: str, tag: str):
    """将权重保存为 float32 .npz（与推理引擎 infer_numpy.py 兼容）。"""
    npz_path = os.path.join(out_dir, f"model_{tag}.npz")
    arrays = {}
    for name, p in model.named_parameters():
        if name == "head.weight":      # 与 tok_emb 共享，跳过避免重复
            continue
        arrays[name.replace(".", "_")] = p.detach().cpu().numpy().astype(np.float32)
    # 原子写：先写临时文件再 os.replace，避免训练被 OOM/SIGKILL 中断时损坏检查点
    # 注意：np.savez 会给非 .npz 结尾的文件自动补 .npz 后缀，故临时文件必须显式以 .npz 结尾
    tmp_path = npz_path + ".tmp.npz"
    np.savez(tmp_path, **arrays)
    os.replace(tmp_path, npz_path)
    with open(os.path.join(out_dir, "config.json"), "w", encoding="utf-8") as f:
        json.dump(cfg.to_dict(), f, ensure_ascii=False, indent=2)


if __name__ == "__main__":
    main()
