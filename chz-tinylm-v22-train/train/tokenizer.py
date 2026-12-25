# -*- coding: utf-8 -*-
"""
CHz-TinyLM 字符级分词器
======================
将任意文本映射为字符 id 序列，反之亦然。
- id 0 保留给 <unk>（未收录字符），其余字符按词频降序编号；
- 词表由训练语料构建，保存为 JSON，与权重一同发布。
"""
from __future__ import annotations

import json
from collections import Counter


class CharTokenizer:
    UNK = "<unk>"

    def __init__(self, chars):
        # chars: 按词频降序排列的字符列表
        self.stoi = {self.UNK: 0}
        for i, c in enumerate(chars):
            if c not in self.stoi:
                self.stoi[c] = len(self.stoi)
        self.itos = {i: c for c, i in self.stoi.items()}

    @property
    def vocab_size(self) -> int:
        return len(self.stoi)

    def encode(self, text: str):
        unk = self.stoi[self.UNK]
        return [self.stoi.get(c, unk) for c in text]

    def decode(self, ids) -> str:
        out = []
        for i in ids:
            c = self.itos.get(int(i))
            if c is None or c == self.UNK:
                continue
            out.append(c)
        return "".join(out)

    # ------------------------------------------------------------------
    @classmethod
    def build_from_text(cls, text: str, min_freq: int = 1) -> "CharTokenizer":
        cnt = Counter(text)
        chars = [c for c, n in cnt.most_common() if n >= min_freq and c != cls.UNK]
        return cls(chars)

    def save(self, path: str):
        with open(path, "w", encoding="utf-8") as f:
            json.dump({"stoi": self.stoi}, f, ensure_ascii=False, indent=1)

    @classmethod
    def load(cls, path: str) -> "CharTokenizer":
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
        tok = cls.__new__(cls)
        tok.stoi = {k: int(v) for k, v in data["stoi"].items()}
        tok.itos = {i: c for c, i in tok.stoi.items()}
        return tok
