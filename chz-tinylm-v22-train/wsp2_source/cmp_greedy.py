# -*- coding: utf-8 -*-
"""行为指纹对比：逐提示词比较两个权重的贪心输出是否逐字一致。"""
from __future__ import annotations
import argparse, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--a", required=True)
    ap.add_argument("--b", required=True)
    args = ap.parse_args()
    def _p(name):
        for d in ("out", "eval", ".", os.path.join("..", "eval"), os.path.join("..", "out")):
            q = os.path.join(HERE, d, name) if not os.path.isabs(name) else name
            if os.path.exists(q):
                return q
        raise SystemExit(f"找不到 {name}")

    A = json.load(open(_p(args.a), encoding="utf-8"))
    B = json.load(open(_p(args.b), encoding="utf-8"))
    ga, gb = A.get("greedy_out", {}), B.get("greedy_out", {})
    keys = [k for k in ga if k in gb]
    same = [k for k in keys if ga[k] == gb[k]]
    print(f"greedy_sha  A={A.get('greedy_sha')}  B={B.get('greedy_sha')}")
    print(f"逐字一致 {len(same)}/{len(keys)} 个提示")
    for k in keys:
        if ga[k] != gb[k]:
            print(f"  DIFF [{k!r}]")
            print(f"    A: {ga[k][:60]!r}")
            print(f"    B: {gb[k][:60]!r}")


if __name__ == "__main__":
    main()
