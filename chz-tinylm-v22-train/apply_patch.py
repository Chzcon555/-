# -*- coding: utf-8 -*-
"""把 v2.1 → v2.2 的权重改动导出为补丁，并支持反向应用。

补丁只含被改动的张量（本次：末层 2 个单元相关的 4 个张量），体积约 3.6 KB。
apply 时按 key 覆盖到基础权重上，未列出的张量原样保留。

用法：
  python make_patch.py export --base <v21目录> --target <v22目录> --out patch/delta.npz
  python make_patch.py apply  --base <v21目录> --patch patch/delta.npz --out <输出目录>
"""
from __future__ import annotations
import argparse, json, os, shutil, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))


def load_npz(d):
    z = np.load(os.path.join(d, "model_best.npz"))
    return {k: z[k] for k in z.files}


def export(base, target, out):
    a, b = load_npz(base), load_npz(target)
    assert set(a) == set(b), "结构不一致，无法做张量级补丁"
    delta, changed = {}, []
    for k in a:
        if a[k].shape != b[k].shape:
            raise SystemExit(f"{k} 形状不同（{a[k].shape} vs {b[k].shape}）：扩参版请直接分发权重，不要用补丁")
        if np.array_equal(a[k], b[k]):
            continue
        A, B = a[k], b[k]
        if A.ndim == 2:
            rows = np.where((A != B).any(1))[0]
            cols = np.where((A != B).any(0))[0]
            if len(rows) <= len(cols):
                delta[k + "__rows_idx"] = rows
                delta[k + "__rows_val"] = B[rows]
                spec = f"rows({len(rows)})"
            else:
                delta[k + "__cols_idx"] = cols
                delta[k + "__cols_val"] = B[:, cols]
                spec = f"cols({len(cols)})"
        else:
            idx = np.where(A != B)[0]
            delta[k + "__idx"] = idx
            delta[k + "__val"] = B[idx]
            spec = f"idx({len(idx)})"
        changed.append({"key": k, "spec": spec,
                        "n": int(sum(delta[x].size for x in delta if x.startswith(k + "__"))),
                        "max_abs_delta": float(np.abs(B.astype(np.float64) - A).max())})
    os.makedirs(os.path.dirname(out) or ".", exist_ok=True)
    np.savez(out, **delta)
    meta = {"changed": changed, "n_tensors": len(changed),
            "n_floats": int(sum(c["n"] for c in changed)),
            "bytes": os.path.getsize(out)}
    with open(out.replace(".npz", ".json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=2)
    print(f"[PATCH] {len(changed)} 个张量, {meta['n_floats']:,} 个浮点, {meta['bytes']/1024:.1f} KB")
    for c in changed:
        print(f"  · {c['key']:<28} n={c['n']:>8}  max|Δ|={c['max_abs_delta']:.4g}")


def apply(base, patch, out):
    a = load_npz(base)
    z = np.load(patch)
    keys = set(z.files)
    os.makedirs(out, exist_ok=True)
    for f in ("config.json", "vocab.json"):
        shutil.copy(os.path.join(base, f), os.path.join(out, f))
    n = 0
    bases = sorted({k.split("__")[0] for k in keys})
    for k in bases:
        if k not in a:
            raise SystemExit(f"补丁里的 {k} 在基础权重中不存在")
        W = a[k].copy()
        if k + "__rows_idx" in keys:
            idx, val = z[k + "__rows_idx"], z[k + "__rows_val"]
            W[idx] = val
        elif k + "__cols_idx" in keys:
            idx, val = z[k + "__cols_idx"], z[k + "__cols_val"]
            W[:, idx] = val
        elif k + "__idx" in keys:
            idx, val = z[k + "__idx"], z[k + "__val"]
            W[idx] = val
        else:
            raise SystemExit(f"补丁缺少 {k} 的写入位置")
        a[k] = W.astype(a[k].dtype)
        n += 1
    np.savez(os.path.join(out, "model_best.npz"), **a)
    print(f"[APPLY] 覆盖 {n} 个张量 → {out}/model_best.npz")
    # 附带元数据
    for src in ("wsp_ood_meta.json",):
        p = os.path.join(os.path.dirname(patch), "..", src)
        if os.path.exists(p):
            shutil.copy(p, out)


def main():
    # 默认动作是 apply：允许 `apply_patch.py --base ... --patch ... --out ...`
    if len(sys.argv) < 2 or sys.argv[1] not in ("export", "apply", "-h", "--help"):
        sys.argv.insert(1, "apply")
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    e = sub.add_parser("export")
    e.add_argument("--base", required=True)
    e.add_argument("--target", required=True)
    e.add_argument("--out", required=True)
    a = sub.add_parser("apply")
    a.add_argument("--base", required=True)
    a.add_argument("--patch", required=True)
    a.add_argument("--out", required=True)
    args = ap.parse_args()
    if args.cmd == "export":
        export(args.base, args.target, args.out)
    else:
        apply(args.base, args.patch, args.out)


if __name__ == "__main__":
    main()
