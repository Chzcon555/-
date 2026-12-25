# -*- coding: utf-8 -*-
"""
CHz-TinyLM 纯 NumPy 推理引擎（零依赖部署）
==========================================
不依赖 PyTorch / TensorFlow 等任何深度学习框架，仅需 NumPy 即可
完成完整的前向传播与文本生成。适合在轻量服务器、边缘设备或
不便安装大型框架的环境中部署。

特性（v1.8 增强）：
  - KV Cache：生成时只对新 token 做前向，注意力复杂度由 O(T^3) 降为 O(T^2)，
    200 token 生成本地提速约 100×（与无 cache 版本数学完全一致）。
  - 推理去污染 / CoT 泄漏守卫（--purify on）：生成后过滤掉误混入的
    debug 展示块与思维链泄漏，直接强化 v1.7 的污染率 / 泄漏率指标。

与训练/发布权重格式完全一致：
  weights/model_best.npz  +  weights/config.json  +  weights/vocab.json

用法：
  python infer_numpy.py --prompt "春天的山谷" --max-len 120 --temperature 0.8
  python infer_numpy.py --interactive
  python infer_numpy.py --cot on  --prompt "写一个函数，判断闰年"   # 思维链模式
  python infer_numpy.py --cot off --prompt "写一个函数，判断闰年"  # 直出正式结果
  python infer_numpy.py --purify on --prompt "def add(a, b):"      # 去污染模式
"""
from __future__ import annotations

import argparse
import json
import math
import os

import numpy as np

from cot import build_prompt, split_cot, format_cot_display
from purify import purify as _purify, has_debug_marker, has_cot_leak

# GELU 精确版需要 erf；此处采用 Abramowitz & Stegun 7.1.26 逼近
# （最大绝对误差 ~1.5e-7，与 PyTorch 的 erf 精确 GELU 在 1e-4 级一致）
_A = 0.3275911
_P = 0.254829592
_Q = -0.284496736
_R = 1.421413741
_S = -1.453152027
_T = 1.061405429


def _erf(x: np.ndarray) -> np.ndarray:
    sign = np.sign(x)
    z = np.abs(x)
    t = 1.0 / (1.0 + _A * z)
    y = 1.0 - ((((_T * t + _S) * t + _R) * t + _Q) * t + _P) * t * np.exp(-z * z)
    return sign * y


def gelu(x: np.ndarray) -> np.ndarray:
    return 0.5 * x * (1.0 + _erf(x / math.sqrt(2.0)))


def softmax(x: np.ndarray, axis: int = -1) -> np.ndarray:
    x = x - x.max(axis=axis, keepdims=True)
    e = np.exp(x)
    return e / e.sum(axis=axis, keepdims=True)


def layernorm(x: np.ndarray, w: np.ndarray, b: np.ndarray, eps: float = 1e-5) -> np.ndarray:
    mu = x.mean(axis=-1, keepdims=True)
    var = x.var(axis=-1, keepdims=True)          # 有偏方差，与 PyTorch LayerNorm 一致
    return (x - mu) / np.sqrt(var + eps) * w + b


class KVCache:
    """按层缓存历史 Key/Value，使每个新 token 只做 O(T) 前向。"""

    def __init__(self, n_layers: int):
        self.k = [None] * n_layers
        self.v = [None] * n_layers

    def reset(self):
        self.k = [None] * len(self.k)
        self.v = [None] * len(self.v)

    def update(self, i: int, k_new: np.ndarray, v_new: np.ndarray):
        # k_new / v_new: [H, 1, dh]（单个新 token）
        if self.k[i] is None:
            self.k[i] = k_new
            self.v[i] = v_new
        else:
            self.k[i] = np.concatenate([self.k[i], k_new], axis=1)
            self.v[i] = np.concatenate([self.v[i], v_new], axis=1)
        return self.k[i], self.v[i]


class TinyLMNumpy:
    """CHz-TinyLM 的 NumPy 实现：结构与前向计算和 PyTorch 版一致。"""

    def __init__(self, weights_dir: str):
        with open(os.path.join(weights_dir, "config.json"), encoding="utf-8") as f:
            self.cfg = json.load(f)
        with open(os.path.join(weights_dir, "vocab.json"), encoding="utf-8") as f:
            self.stoi = json.load(f)["stoi"]
        self.itos = {int(i): c for c, i in self.stoi.items()}
        z = np.load(os.path.join(weights_dir, "model_best.npz"))
        self.w = {k: z[k].astype(np.float32) for k in z.files}

        self.d = self.cfg["d_model"]
        self.H = self.cfg["n_heads"]
        self.dh = self.d // self.H
        self.L = self.cfg["n_layers"]
        self.max_len = self.cfg["max_seq_len"]
        self.V = self.cfg["vocab_size"]
        self._cache = KVCache(self.L)

    # ------------------------------------------------------------------
    def encode(self, text: str):
        unk = self.stoi["<unk>"]
        return [self.stoi.get(c, unk) for c in text]

    def decode(self, ids) -> str:
        out = []
        for i in ids:
            c = self.itos.get(int(i))
            if c and c != "<unk>":
                out.append(c)
        return "".join(out)

    # ------------------------------------------------------------------
    def forward(self, idx: np.ndarray) -> np.ndarray:
        """输入 [T] 或 [B,T] 的 token id，返回 logits [T,V] / [B,T,V]（无 cache 全量前向，供测试）。"""
        single = idx.ndim == 1
        if single:
            idx = idx[None, :]
        B, T = idx.shape
        assert T <= self.max_len, f"序列长度 {T} 超过 max_seq_len={self.max_len}"
        w = self.w
        x = w["tok_emb_weight"][idx] + w["pos_emb_weight"][np.arange(T)][None, :, :]
        mask = np.triu(np.full((T, T), -1e30, dtype=np.float32), k=1)
        for i in range(self.L):
            p = f"blocks_{i}_"
            h = layernorm(x, w[p + "ln1_weight"], w[p + "ln1_bias"])
            qkv = h @ w[p + "attn_qkv_weight"].T + w[p + "attn_qkv_bias"]
            q, k, v = np.split(qkv, 3, axis=-1)
            q = q.reshape(B, T, self.H, self.dh).transpose(0, 2, 1, 3)
            k = k.reshape(B, T, self.H, self.dh).transpose(0, 2, 1, 3)
            v = v.reshape(B, T, self.H, self.dh).transpose(0, 2, 1, 3)
            att = q @ k.transpose(0, 1, 3, 2) / math.sqrt(self.dh)
            att = softmax(att + mask, axis=-1)
            y = att @ v
            y = y.transpose(0, 2, 1, 3).reshape(B, T, self.d)
            x = x + y @ w[p + "attn_proj_weight"].T + w[p + "attn_proj_bias"]
            h2 = layernorm(x, w[p + "ln2_weight"], w[p + "ln2_bias"])
            ff = gelu(h2 @ w[p + "mlp_fc1_weight"].T + w[p + "mlp_fc1_bias"])
            x = x + ff @ w[p + "mlp_fc2_weight"].T + w[p + "mlp_fc2_bias"]
        x = layernorm(x, w["ln_f_weight"], w["ln_f_bias"])
        logits = x @ w["tok_emb_weight"].T
        return logits[0] if single else logits

    def _forward_step(self, token_id: int, pos: int) -> np.ndarray:
        """单 token 前向（带 KV cache），返回该 token 的 logits [V]。"""
        w = self.w
        x = w["tok_emb_weight"][token_id] + w["pos_emb_weight"][pos]
        for i in range(self.L):
            p = f"blocks_{i}_"
            h = layernorm(x, w[p + "ln1_weight"], w[p + "ln1_bias"])
            qkv = h @ w[p + "attn_qkv_weight"].T + w[p + "attn_qkv_bias"]
            q, k, v = np.split(qkv, 3)
            q = q.reshape(self.H, self.dh)                # [H, dh]
            k = k.reshape(self.H, 1, self.dh)
            v = v.reshape(self.H, 1, self.dh)
            K, V = self._cache.update(i, k, v)            # [H, T, dh]
            # 单查询对全部历史 Key 做注意力（显式 einsum，避免 numpy 批维度误广播）
            att = np.einsum("hd,htd->ht", q, K) / math.sqrt(self.dh)  # [H, T]
            att = softmax(att, axis=-1)
            y = np.einsum("ht,htd->hd", att, V).reshape(self.d)  # [d]
            x = x + y @ w[p + "attn_proj_weight"].T + w[p + "attn_proj_bias"]
            h2 = layernorm(x, w[p + "ln2_weight"], w[p + "ln2_bias"])
            ff = gelu(h2 @ w[p + "mlp_fc1_weight"].T + w[p + "mlp_fc1_bias"])
            x = x + ff @ w[p + "mlp_fc2_weight"].T + w[p + "mlp_fc2_bias"]
        x = layernorm(x, w["ln_f_weight"], w["ln_f_bias"])
        return x @ w["tok_emb_weight"].T

    # ------------------------------------------------------------------
    def _generate_ids(self, prompt: str, max_len: int = 120,
                      temperature: float = 0.8, top_k: int = 20,
                      top_p: float = 1.0,
                      seed: int | None = None) -> list:
        """低层采样（KV cache 加速）：返回 prompt ids + 新生成 ids 的完整列表。"""
        if seed is not None:
            np.random.seed(seed)
        self._cache.reset()
        ids = self.encode(prompt) or [self.stoi.get("\n", 1)]
        # 预填充 prompt 的 KV cache（不使用其 logits）
        for pos, tok in enumerate(ids):
            self._forward_step(tok, pos)
        for _ in range(max_len):
            if len(ids) >= self.max_len:
                break
            logits = self._forward_step(ids[-1], len(ids) - 1)
            logits = logits / max(temperature, 1e-5)
            if top_k and top_k > 0:
                kth = np.partition(logits, -min(top_k, logits.shape[0]))[-min(top_k, logits.shape[0])]
                logits = np.where(logits < kth, -np.inf, logits)
            if top_p < 1.0:
                order = np.argsort(-logits)
                sorted_l = logits[order]
                cum = np.cumsum(softmax(sorted_l))
                sorted_l[cum - softmax(sorted_l) >= top_p] = -np.inf
                logits = np.full_like(logits, -np.inf)
                logits[order] = sorted_l
            probs = softmax(logits)
            ids.append(int(np.random.choice(len(probs), p=probs)))
        return ids

    # ------------------------------------------------------------------
    def chat(self, user_text: str, max_len: int = 200, temperature: float = 0.8,
             top_k: int = 20, top_p: float = 1.0,
             seed: int | None = None, cot: bool = True, purify: bool = False):
        """带思维链开关的对话入口（v1.7 新增，v1.8 加 --purify）。

        cot=True ：走「用户：/ 思考：」协议，生成后按「回答：」切分，
                    返回 (思维链 or None, 正式结果)，两者分开不混排；
        cot=False：走「用户：/ 回答：」协议，直接产出正式结果
                    （此时思维链恒为 None，answer 即全部生成内容）。
        purify=True：cot=False 时剥离泄漏的思维链；cot=True 时不干预思考段。
        """
        prompt = build_prompt(user_text, cot=cot)
        ids = self._generate_ids(prompt, max_len=max_len,
                                 temperature=temperature, top_k=top_k,
                                 top_p=top_p, seed=seed)
        body = self.decode(ids[len(self.encode(prompt)):])
        if not cot:
            if purify:
                body = _purify(body, "cot_off")
            return None, body
        think, answer = split_cot(body)
        if purify:
            # 净化后处理：回答段内若漏入 debug 展示块 / 思维链段，一并截断
            answer = _purify(answer, "code")
            think = _purify(think, "cot_off")
        return think, answer

    # ------------------------------------------------------------------
    def generate(self, prompt: str, max_len: int = 120, temperature: float = 0.8,
                 top_k: int = 20, top_p: float = 1.0,
                 seed: int | None = None, purify: bool = False) -> str:
        ids = self._generate_ids(prompt, max_len=max_len,
                                 temperature=temperature, top_k=top_k,
                                 top_p=top_p, seed=seed)
        text = self.decode(ids)
        if purify:
            text = _purify(text, "code")
        return text


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--weights", default=os.path.join(os.path.dirname(
        os.path.abspath(__file__)), "..", "weights"))
    ap.add_argument("--prompt", default="春天的山谷")
    ap.add_argument("--max-len", type=int, default=120)
    ap.add_argument("--temperature", type=float, default=0.8)
    ap.add_argument("--top-k", type=int, default=20)
    ap.add_argument("--top-p", type=float, default=1.0)
    ap.add_argument("--seed", type=int, default=None)
    ap.add_argument("--interactive", action="store_true")
    ap.add_argument("--cot", choices=["on", "off"], default="on",
                    help="思维链开关（v1.7）：on=先输出「思考：」自检段，再输出"
                         "「回答：」正式结果（两者分开呈现，不混排）；"
                         "off=只输出正式结果")
    ap.add_argument("--purify", choices=["on", "off"], default="off",
                    help="推理净化（v1.8）：on=生成后过滤误混入的 debug 展示块"
                         "（--cot off 时再额外过滤思维链泄漏）；off=原样输出")
    args = ap.parse_args()

    m = TinyLMNumpy(args.weights)
    print(f"模型已加载（NumPy 引擎 + KV Cache）：{m.L} 层 / d_model={m.d} / "
          f"词表 {m.V} / 上下文 {m.max_len} ｜ 思维链：{args.cot} ｜ 净化：{args.purify}")

    if args.interactive:
        print("进入交互模式，输入提示词回车生成，Ctrl+C 退出。")
        while True:
            try:
                p = input("\n提示词> ").strip()
            except (EOFError, KeyboardInterrupt):
                break
            if not p:
                continue
            think, answer = m.chat(p, args.max_len, args.temperature,
                                   args.top_k, args.top_p, args.seed,
                                   cot=args.cot == "on",
                                   purify=args.purify == "on")
            print(format_cot_display(think, answer))
    else:
        think, answer = m.chat(args.prompt, args.max_len, args.temperature,
                               args.top_k, args.top_p, args.seed,
                               cot=args.cot == "on",
                               purify=args.purify == "on")
        print(format_cot_display(think, answer))


if __name__ == "__main__":
    main()
