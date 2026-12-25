#!/usr/bin/env bash
# WSP v2 全流程复现（仅需 numpy）
# 用法：bash run_all.sh <v2.1原始权重目录> [输出目录]
set -e
PY=${PY:-python3}
SRC=${1:?用法: bash run_all.sh <v2.1原始权重目录> [输出目录]}
OUT=${2:-out}

echo "== 1/5 公平评测（基线） =="
$PY eval_suite.py --weights "$SRC" --tag base --budget screen --out "$OUT/base.json"

echo "== 2/5 函数保持扩参（+32.6%，输出逐位一致） =="
$PY wsp2_expand.py --weights "$SRC" --out "$OUT/wide" --extra 896 --verify

echo "== 3/5 写入域外保守化门（λ=0.9, p99, 末层） =="
$PY wsp2_ood.py --weights "$SRC" --out "$OUT/gated" --lam 0.9 --pct 99.0 --layers 13 --allow-cannibalize

echo "== 4/5 评测（交付权重） =="
$PY eval_suite.py --weights "$OUT/gated" --tag final --budget screen --out "$OUT/final.json"
$PY ood_acc.py --weights "$OUT/gated" --tag final

echo "== 5/5 行为指纹对比（贪心输出逐字一致率） =="
$PY cmp_greedy.py --a base.json --b final.json

echo "完成：$OUT/"
