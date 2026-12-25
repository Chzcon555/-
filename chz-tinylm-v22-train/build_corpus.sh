#!/usr/bin/env bash
# 构建训练语料：v1.5 基础 + 新种子扩容 + v2.1 算术/指令增量
# 输出：data/corpus_train.txt（训练集，尾部 5% 由 train.py 自动留作验证）
set -e
PY=${PY:-python}
cd "$(dirname "$0")"

echo "[1/4] v1.5 基础语料（若 data/corpus.txt 已存在则跳过）"
[ -f data/corpus.txt ] || $PY train/dataset.py --out data/corpus.txt --lines 100000 --seed 20261018

echo "[2/4] 新种子扩容（20 万块，同分布不同样本）"
$PY train/dataset.py --out data/corpus_extra.txt --lines 200000 --seed 20261122

echo "[3/4] 合并基础 + 扩容"
$PY - <<'PYEOF'
a = open("data/corpus.txt", encoding="utf-8").read()
b = open("data/corpus_extra.txt", encoding="utf-8").read()
open("data/corpus_base_all.txt", "w", encoding="utf-8").write(a + "\n" + b)
print(f"  base_all: {len(a)+len(b):,} 字符")
PYEOF

echo "[4/4] 追加 v2.1 算术 / 指令 / 多样化块"
$PY data/make_v21_data.py --vocab data/vocab.json --base-corpus data/corpus_base_all.txt --out data/corpus_train.txt
wc -c data/corpus_train.txt
