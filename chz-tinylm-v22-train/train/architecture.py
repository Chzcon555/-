# -*- coding: utf-8 -*-
"""
CHz-TinyLM 模型架构（从零实现）
===============================
一个字符级解码器 Transformer（GPT 风格），全部代码原创：

  - 词元嵌入 + 可学习绝对位置嵌入；
  - N 个 pre-norm 解码器块：
      * 因果多头自注意力（QKV 融合投影 + SDPA 高效内核）；
      * GELU 前馈网络（4 倍扩展）；
  - 最终 LayerNorm + 线性输出头（与词元嵌入**权重共享**）。

所有参数均为正态分布随机初始化（std=0.02，残差分支按 GPT-2 惯例
缩放 1/sqrt(2*N)），不加载、不继承任何预训练权重。
"""
from __future__ import annotations

import math
from dataclasses import dataclass, asdict

import torch
import torch.nn as nn
import torch.nn.functional as F


@dataclass
class TinyLMConfig:
    vocab_size: int = 2200
    d_model: int = 192
    n_layers: int = 4
    n_heads: int = 6
    max_seq_len: int = 96
    dropout: float = 0.1
    # 可选：MLP 中间维。0 表示沿用传统的 4*d_model（默认，完全向后兼容）。
    # 扩参模型（如 ff=2688=6*448）必须显式给出，否则 MLP 权重会因形状不符被跳过。
    d_ff: int = 0

    def to_dict(self) -> dict:
        return asdict(self)

    @classmethod
    def from_dict(cls, d: dict) -> "TinyLMConfig":
        fields = cls.__dataclass_fields__
        return cls(**{k: v for k, v in d.items() if k in fields})


class CausalSelfAttention(nn.Module):
    """因果多头自注意力。"""

    def __init__(self, cfg: TinyLMConfig):
        super().__init__()
        assert cfg.d_model % cfg.n_heads == 0, "d_model 必须能被 n_heads 整除"
        self.n_heads = cfg.n_heads
        self.d_head = cfg.d_model // cfg.n_heads
        self.qkv = nn.Linear(cfg.d_model, 3 * cfg.d_model)   # Q/K/V 融合投影
        self.proj = nn.Linear(cfg.d_model, cfg.d_model)      # 输出投影
        self.p_drop = cfg.dropout

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        B, T, C = x.shape
        q, k, v = self.qkv(x).chunk(3, dim=-1)
        q = q.view(B, T, self.n_heads, self.d_head).transpose(1, 2)
        k = k.view(B, T, self.n_heads, self.d_head).transpose(1, 2)
        v = v.view(B, T, self.n_heads, self.d_head).transpose(1, 2)
        # is_causal=True 内置上三角因果掩码
        y = F.scaled_dot_product_attention(
            q, k, v, is_causal=True,
            dropout_p=self.p_drop if self.training else 0.0,
        )
        y = y.transpose(1, 2).contiguous().view(B, T, C)
        return self.proj(y)


class MLP(nn.Module):
    """GELU 前馈网络，隐藏维默认 4*d_model，可用 cfg.d_ff 覆盖。"""

    def __init__(self, cfg: TinyLMConfig):
        super().__init__()
        ff = cfg.d_ff if cfg.d_ff and cfg.d_ff > 0 else 4 * cfg.d_model
        self.fc1 = nn.Linear(cfg.d_model, ff)
        self.fc2 = nn.Linear(ff, cfg.d_model)
        self.drop = nn.Dropout(cfg.dropout)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.drop(self.fc2(F.gelu(self.fc1(x))))


class Block(nn.Module):
    """pre-norm 解码器块：x + Attn(LN(x))，然后 x + MLP(LN(x))。"""

    def __init__(self, cfg: TinyLMConfig):
        super().__init__()
        self.ln1 = nn.LayerNorm(cfg.d_model)
        self.attn = CausalSelfAttention(cfg)
        self.ln2 = nn.LayerNorm(cfg.d_model)
        self.mlp = MLP(cfg)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        x = x + self.attn(self.ln1(x))
        x = x + self.mlp(self.ln2(x))
        return x


class TinyLM(nn.Module):
    """CHz-TinyLM：字符级因果语言模型。"""

    def __init__(self, cfg: TinyLMConfig):
        super().__init__()
        self.cfg = cfg
        self.tok_emb = nn.Embedding(cfg.vocab_size, cfg.d_model)
        self.pos_emb = nn.Embedding(cfg.max_seq_len, cfg.d_model)
        self.drop = nn.Dropout(cfg.dropout)
        self.blocks = nn.ModuleList([Block(cfg) for _ in range(cfg.n_layers)])
        self.ln_f = nn.LayerNorm(cfg.d_model)
        self.head = nn.Linear(cfg.d_model, cfg.vocab_size, bias=False)
        # 输出头与词元嵌入共享权重（小模型常用技巧，减少参数、提升泛化）
        self.head.weight = self.tok_emb.weight

        self.apply(self._init_weights)
        # 残差分支末端投影按 0.02/sqrt(2*N) 缩放初始化（GPT-2 风格）
        for name, p in self.named_parameters():
            if name.endswith("proj.weight") or name.endswith("fc2.weight"):
                nn.init.normal_(p, mean=0.0, std=0.02 / math.sqrt(2 * cfg.n_layers))

    @staticmethod
    def _init_weights(m: nn.Module):
        if isinstance(m, nn.Linear):
            nn.init.normal_(m.weight, mean=0.0, std=0.02)
            if m.bias is not None:
                nn.init.zeros_(m.bias)
        elif isinstance(m, nn.Embedding):
            nn.init.normal_(m.weight, mean=0.0, std=0.02)

    def forward(self, idx: torch.Tensor, targets: torch.Tensor | None = None):
        B, T = idx.shape
        if T > self.cfg.max_seq_len:
            raise ValueError(f"序列长度 {T} 超过 max_seq_len={self.cfg.max_seq_len}")
        pos = torch.arange(T, device=idx.device)
        x = self.drop(self.tok_emb(idx) + self.pos_emb(pos)[None, :, :])
        for blk in self.blocks:
            x = blk(x)
        x = self.ln_f(x)
        logits = self.head(x)
        loss = None
        if targets is not None:
            loss = F.cross_entropy(
                logits.reshape(-1, logits.size(-1)), targets.reshape(-1)
            )
        return logits, loss

    def num_params(self) -> int:
        return sum(p.numel() for p in self.parameters())
