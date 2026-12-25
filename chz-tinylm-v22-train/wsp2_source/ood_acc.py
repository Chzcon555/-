# -*- coding: utf-8 -*-
"""OOD 诚实性检查：PPL 与 top-1 准确率必须一起看。

只压 PPL 而不动准确率 = 纯校准（可接受，但要如实标注）；
PPL 与 top-1 同时改善 = 真实的能力性改善。
"""
from __future__ import annotations
import argparse, json, math, os, pickle, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from eval_suite import get_encoded, GROUPS, CTX  # noqa: E402

ROOT = os.path.dirname(HERE)
_cands = [os.path.join(ROOT, "train"),
          os.path.join(ROOT, "pkg", "chz-tinylm-v2.1-wsp", "model")]
MODEL_DIR = next(p for p in _cands if os.path.exists(os.path.join(p, "infer_numpy.py")))
sys.path.insert(0, MODEL_DIR)
from infer_numpy import TinyLMNumpy  # noqa: E402


def stats(m, ids, nwin=2):
    wins = [ids[i:i + CTX + 1] for i in range(0, len(ids) - CTX - 1, CTX)][:nwin]
    if not wins:
        wins = [ids]
    nll, hit, n = 0.0, 0, 0
    for s in range(0, len(wins), 4):
        chunk = wins[s:s + 4]
        arr = np.stack([np.asarray(w[:-1], dtype=np.int64) for w in chunk])
        lg = m.forward(arr)
        lg = lg - lg.max(-1, keepdims=True)
        logp = lg - np.log(np.exp(lg).sum(-1, keepdims=True))
        pred = lg.argmax(-1)
        for j, w in enumerate(chunk):
            tgt = np.asarray(w[1:], dtype=np.int64)
            nll += -logp[j, np.arange(len(tgt)), tgt].sum()
            hit += int((pred[j] == tgt).sum())
            n += len(tgt)
    return math.exp(nll / n), hit / n


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--weights", required=True)
    ap.add_argument("--tag", default="x")
    args = ap.parse_args()
    m = TinyLMNumpy(args.weights)
    enc = get_encoded(m)
    res = {}
    for g in GROUPS:
        p, a = stats(m, enc[g])
        res[g] = {"ppl": round(p, 2), "top1": round(a, 4)}
    oods = [stats(m, ids) for ids in enc["ood"]]
    res["ood_mean_ppl"] = round(float(np.mean([x[0] for x in oods])), 2)
    res["ood_mean_top1"] = round(float(np.mean([x[1] for x in oods])), 4)
    print(f"[{args.tag}] " + json.dumps(res, ensure_ascii=False))
    out = os.path.join(HERE, "out" if os.path.isdir(os.path.join(HERE, "out")) else "eval",
                       f"acc_{args.tag}.json")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    json.dump(res, open(out, "w", encoding="utf-8"), ensure_ascii=False, indent=2)


if __name__ == "__main__":
    main()
