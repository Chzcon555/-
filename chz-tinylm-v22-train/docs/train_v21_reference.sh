#!/bin/bash
# CHz-TinyLM v2.1 续训：热启动自 v2.0，喂入加权定向语料 corpus_v21
# 目标：修复 v2.0 测评短板（算术 0%、指令遵循失败、单语料过拟合）
# 带 --resume 容错：中断后重跑本脚本可从最近检查点无缝续训。
set -u
cd "$(dirname "$0")/.." || exit 1
cd model || exit 1

OUT=../runs/exp21b
INIT=../weights_v20/model_best.npz
VOCAB=../weights_v20/vocab.json
CORPUS=../corpus/corpus_v21.txt
STEPS=2000

python3 train.py --corpus "$CORPUS" --out "$OUT" --steps "$STEPS" \
  --init-from "$INIT" --vocab "$VOCAB" \
  --batch-size 12 --seq-len 256 --max-seq-len 448 \
  --d-model 448 --n-layers 14 --n-heads 14 --dropout 0.1 \
  --lr 2e-4 --min-lr-frac 0.1 --warmup 200 --weight-decay 0.1 --grad-clip 1.0 \
  --eval-interval 200 --eval-iters 10 --threads 8 --seed 42 --resume
rc=$?

if [ "$rc" -eq 0 ] && [ -f "$OUT/model_best.npz" ]; then
  mkdir -p ../weights_v21
  cp "$OUT/model_best.npz" ../weights_v21/model_best.npz
  cp "$OUT/config.json"    ../weights_v21/config.json
  cp "$OUT/vocab.json"     ../weights_v21/vocab.json
  echo "V21_TRAINING_COMPLETE $(date)" > ../runs/v21_done.txt
  echo "===== [$(date)] v2.1 权重已发布到 weights_v21/ ====="
else
  echo "===== [$(date)] 续训未完整完成（rc=$rc），可重跑本脚本 --resume 续训 ====="
  exit 1
fi
