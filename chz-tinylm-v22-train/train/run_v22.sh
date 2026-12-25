#!/usr/bin/env bash
# 推荐的 v2.2 热启微调（8 核 CPU 实测 7.3 s/步）
# 用法：bash train/run_v22.sh [步数]   （默认 2000 步 ≈ 6 小时）
# 中断后重跑同一条命令即可 --resume 续训。
set -eu
STEPS=${1:-2000}
cd "$(dirname "$0")"
PY=${PY:-python}

[ -f ../weights_v22_wide/model_best.npz ] || {
  echo "缺少 ../weights_v22_wide：先跑"
  echo "  python wsp2_source/wsp2_expand.py --weights <v2.1>/weights_v21 --out weights_v22_wide --extra 896 --verify"
  exit 1
}
[ -f ../data/corpus_train.txt ] || { echo "缺少 ../data/corpus_train.txt：先跑 bash build_corpus.sh"; exit 1; }

$PY verify_pt_numpy.py --weights ../weights_v22_wide

$PY train.py --corpus ../data/corpus_train.txt --out ../runs/exp_v22 \
  --init-from ../weights_v22_wide/model_best.npz --vocab ../data/vocab.json \
  --steps "$STEPS" --batch-size 8 --seq-len 128 --max-seq-len 448 \
  --d-model 448 --n-layers 14 --n-heads 14 --d-ff 2688 \
  --lr 1e-4 --warmup 100 --weight-decay 0.1 --grad-clip 1.0 \
  --eval-interval 200 --eval-iters 10 --threads 8 --seed 42 --resume

echo "完成：runs/exp_v22/model_best.npz"
echo "验收：python wsp2_source/eval_suite.py --weights runs/exp_v22 --tag exp_v22 --budget full"
