# -*- coding: utf-8 -*-
"""CHz-TinyLM 评测套件 v2（可分级预算）

修正旧评测的三处失真：
  1. PPL 不再只看一段 140 字文本 —— 用未参与训练的生成器种子重建 5 个域切片 + 6 段域外文本，
     按域报告并给出窗口数/字符数。
  2. 代码合法率按缩进提取「首个完整顶层块」再 ast.parse，消除「截断即语法错」假阴性。
  3. 算术改为答案字段精确匹配（旧法用子串，会把 348 里的 8 当作答案 8）。

用法：
  python eval_suite.py --weights <dir> --tag x --budget screen   # 3 窗/域，快
  python eval_suite.py --weights <dir> --tag x --budget full     # 12 窗/域 + 全量生成指标
  python eval_suite.py --weights <dir> --tag x --ppl-only --windows 4
"""
from __future__ import annotations
import argparse, ast, hashlib, json, math, os, pickle, random, sys, time

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
_cands = [os.path.join(ROOT, "train"),
          os.path.join(ROOT, "pkg", "chz-tinylm-v2.1-wsp", "model")]
MODEL_DIR = next(p for p in _cands if os.path.exists(os.path.join(p, "infer_numpy.py")))
_dcands = [MODEL_DIR, os.path.join(ROOT, "repo", "chz-tinylm", "model")]
DATA_DIR = next(p for p in _dcands if os.path.exists(os.path.join(p, "dataset.py")))
sys.path.insert(0, MODEL_DIR)
sys.path.insert(0, DATA_DIR)

from infer_numpy import TinyLMNumpy  # noqa: E402
import dataset as ds  # noqa: E402
from cot import build_prompt, split_cot  # noqa: E402

CTX = 448
CACHE = os.path.join(HERE, "data", "slices.pkl")

GROUPS = {
    "cn": ["gen_scenic", "gen_tech", "gen_life", "gen_prose", "gen_fact", "gen_dialogue"],
    "poem": ["gen_poem5", "gen_poem7"],
    "arith": ["gen_arith"],
    "code": ["gen_python", "gen_py_decorator", "gen_py_module", "gen_py_oop",
             "gen_py_highorder", "gen_py_complex"],
    "debug": ["gen_py_debug"],
}

OOD = [
    "人工智能是人类智慧的延伸，它通过数据学习规律，从而完成识别、预测与决策等任务。模型的能力受训练分布限制，超出分布的样本往往表现不稳定，应更关注泛化而非记忆。可解释性与安全性，是部署到真实场景前必须认真审视的两个维度。未来，人机协作将比单纯追求参数规模更具实际价值。",
    "冬天的海边很安静，浪一层层推上来，又退回去。老人坐在礁石上补网，针脚细密，偶尔抬头看看天色。风里有盐的味道，也有远处渔船的柴油味。他说，海不会骗人，你对它诚实，它就给你鱼；你贪心，它就收走你的船。",
    "把一个列表里的偶数挑出来，最直接的办法是遍历一次，用条件判断留下需要的元素。如果数据量很大，可以考虑先排序再分段处理，减少重复比较的次数。代码的可读性比技巧更重要，半年后你还要看得懂自己写的东西。",
    "城市的夜晚并不黑，灯把天空映成淡橙色。地铁末班车开走后，站台上只剩清洁工推着车，轮子在地砖上滚出很轻的声音。有人在出口处等雨停，把外套的帽子拉起来，看着手机。",
    "数学里很多结论看起来反直觉，是因为我们习惯用有限的例子去推全体。一旦样本足够大，平均数的稳定性就会显现出来，这也是统计能成立的前提。但前提终究是前提，条件不满足时，结论就不该被随便搬用。",
    "写程序时最容易被忽略的是边界：空输入、只有一个元素、数值溢出、文件不存在。把这些情况先想清楚，主干逻辑往往只需要几行。测试不是额外的负担，而是把你对问题的理解固定下来的一种方式。",
]

CONTAM = {
    "cn": ["\ndef ", "\nimport ", "\nclass ", "# 错误代码：", "AI 分析：", "AI 修复：",
           "\n计算 ", "等于", "用户：下面这段代码", "思考：\n"],
    "poem": ["\ndef ", "\nimport ", "\nclass ", "# 错误代码：", "AI 分析：", "\n计算 ",
             "等于", "用户：下面这段代码"],
    "code": ["\nAI 分析：", "\nAI 修复：", "# 错误代码：", "用户：下面这段代码",
             "\n小纤，", "思考：\n"],
}

PROMPTS = {
    "cn": ["春天的山谷里，归舟", "秋天的树林深处", "清晨的湖面上", "夜深了，风停了",
           "记忆像一条河", "远方的灯塔亮起", "冬天的第一场雪", "老街尽头的钟楼"],
    "poem": ["一夜寒鸦照残灯", "霜华入清笛", "月色落满空山", "风吹草低见牛羊"],
    "code": ["def fib(n):\n", "def is_palindrome(s):\n", "class Point:\n",
             "def bubble_sort(arr):\n", "import math\n\ndef area(r):\n",
             "def cache(func):\n"],
    "qa": ["问：今天天气如何", "问：水的化学式是什么", "问：地球有几个卫星",
           "问：什么是梯度"],
    "arith": ["3加5等于", "12加34等于", "100减1等于", "7乘8等于", "20除以4等于",
              "三十七加一等于", "一百减一等于", "456加947等于"],
}

GREEDY = ["春天的山谷里，归舟", "神经网络通过数据", "def fib(n):\n", "class Point:\n",
          "问：地球有几个卫星", "计算 3加5：", "def cache(func):\n", "深夜的图书馆",
          "人工智能是", "import math\n\ndef area(r):\n", "一百减一等于", "从前有一座城"]

ARITH = [("3加5等于", "8"), ("12加34等于", "46"), ("100减1等于", "99"),
         ("7乘8等于", "56"), ("20除以4等于", "5"), ("三十七加一等于", "三十八"),
         ("一百减一等于", "九十九"), ("456加947等于", "1403"),
         ("71乘73等于", "5183"), ("88除以8等于", "11")]


def build_slices(n_per_gen=110, seed=777001):
    rng = random.Random(seed)
    out = {}
    for g, gens in GROUPS.items():
        blocks = []
        for name in gens:
            fn = getattr(ds, name)
            for _ in range(n_per_gen):
                blocks.append(fn(rng).strip())
        rng.shuffle(blocks)
        out[g] = "\n".join(blocks)
    return out


def get_encoded(m):
    if os.path.exists(CACHE):
        with open(CACHE, "rb") as f:
            d = pickle.load(f)
    else:
        os.makedirs(os.path.dirname(CACHE), exist_ok=True)
        txt = build_slices()
        d = {g: np.array(m.encode(t), dtype=np.int32) for g, t in txt.items()}
        d["ood"] = [np.array(m.encode(t), dtype=np.int32) for t in OOD]
        with open(CACHE, "wb") as f:
            pickle.dump(d, f)
    return d


def nll_windows(m, ids, nwin, batch=8):
    ctx = CTX
    wins = [ids[i:i + ctx + 1] for i in range(0, len(ids) - ctx - 1, ctx)][:nwin]
    if not wins:
        wins = [ids]
    total, n = 0.0, 0
    for s in range(0, len(wins), batch):
        chunk = wins[s:s + batch]
        arr = np.stack([np.asarray(w[:-1], dtype=np.int64) for w in chunk])
        logits = m.forward(arr)
        logits = logits - logits.max(-1, keepdims=True)
        logp = logits - np.log(np.exp(logits).sum(-1, keepdims=True))
        for j, w in enumerate(chunk):
            tgt = np.asarray(w[1:], dtype=np.int64)
            total += -logp[j, np.arange(len(tgt)), tgt].sum()
            n += len(tgt)
    return total / max(n, 1), n


def ppl_all(m, enc, nwin):
    out = {}
    for g in GROUPS:
        p, n = nll_windows(m, enc[g], nwin)
        out[g] = round(math.exp(p), 2)
    ood = []
    for ids in enc["ood"]:
        p, n = nll_windows(m, ids, nwin)
        ood.append(round(math.exp(p), 2))
    out["ood"] = ood
    out["ood_mean"] = round(float(np.mean(ood)), 2)
    out["indist_mean"] = round(float(np.mean([out[g] for g in GROUPS])), 2)
    return out


def gen(m, prompt, n=160, t=0.9, topk=20, seed=11):
    return m.generate(prompt, max_len=n, temperature=t, top_k=topk, seed=seed)


def rep_rate(text, k=4):
    if len(text) < k + 1:
        return 0.0
    g = [text[i:i + k] for i in range(len(text) - k + 1)]
    return 1 - len(set(g)) / len(g)


def contaminated(genre, out):
    hits = [mk for mk in CONTAM.get(genre, []) if mk in out]
    return bool(hits), hits[:3]


def first_block(text, prompt):
    lines = text.split("\n")
    kept, entered = [], False
    for ln in lines:
        if not ln.strip():
            kept.append(ln)
            continue
        if ln[:1] in (" ", "\t"):
            entered = True
            kept.append(ln)
        else:
            if entered:
                break
            kept.append(ln)
    body = "\n".join(kept)
    return prompt + body


def arith_ok(out):
    i = out.find("等于")
    if i < 0:
        return None
    seg = out[i + 2:].split("\n")[0]
    for stop in "。，, ":
        j = seg.find(stop)
        if j >= 0:
            seg = seg[:j]
    return seg.strip()


def run_full_metrics(m, budget="screen"):
    res = {}
    nseed = 1 if budget == "screen" else 2
    ntok = 128 if budget == "screen" else 176
    cont, reps, details = {}, [], []
    for g, ps in PROMPTS.items():
        use = ps[:3] if budget == "screen" else ps
        for p in use:
            outs = [gen(m, p, n=ntok, seed=11 + 12 * s) for s in range(nseed)]
            bad = sum(1 for o in outs if contaminated(g, o)[0])
            cont.setdefault(g, [0, 0])
            cont[g][0] += bad
            cont[g][1] += len(outs)
            reps += [rep_rate(o) for o in outs]
            if len(details) < 10:
                details.append({"genre": g, "prompt": p, "bad": contaminated(g, outs[0])[0],
                                "marks": contaminated(g, outs[0])[1], "out": outs[0][:80]})
    res["contamination"] = {g: round(v[0] / v[1], 3) for g, v in cont.items()}
    res["contamination"]["overall"] = round(
        sum(v[0] for v in cont.values()) / sum(v[1] for v in cont.values()), 3)
    res["repetition"] = round(float(np.mean(reps)), 3)
    res["contam_examples"] = details
    print(f"[CONT] overall={res['contamination']['overall']} rep={res['repetition']}", flush=True)

    cps = PROMPTS["code"][:4] if budget == "screen" else PROMPTS["code"]
    cv = []
    for p in cps:
        out = gen(m, p, n=160 if budget == "screen" else 240, t=0.5, seed=3)
        try:
            ast.parse(first_block(out, p))
            cv.append(True)
        except SyntaxError:
            cv.append(False)
    res["code_valid"] = {"rate": round(sum(cv) / len(cv), 3), "n": len(cv), "ok": cv}
    print(f"[CODE] first-block valid {sum(cv)}/{len(cv)}", flush=True)

    proto = []
    for p in (["写一个函数判断闰年", "把字符串反转"] if budget == "screen"
              else ["写一个函数判断闰年", "把字符串反转", "计算 12加34"]):
        full = m.generate(build_prompt(p, cot=True), max_len=120 if budget == "screen" else 150,
                          temperature=0.5, top_k=20, seed=5)
        think, ans = split_cot(full)
        proto.append({"p": p, "split": think is not None, "xian": "纤" in full,
                      "answer": (ans or "")[:50]})
    res["protocol"] = {"split": sum(1 for x in proto if x["split"]),
                       "xian": sum(1 for x in proto if x["xian"]), "n": len(proto),
                       "detail": proto}
    print(f"[PROTO] split {res['protocol']['split']}/{len(proto)} "
          f"xian {res['protocol']['xian']}/{len(proto)}", flush=True)

    gps = GREEDY[:6] if budget == "screen" else GREEDY
    fp = {p: gen(m, p, n=32 if budget == "screen" else 40, t=1e-4, seed=1) for p in gps}
    res["greedy_sha"] = hashlib.sha256("".join(fp[p] for p in gps).encode()).hexdigest()[:16]
    res["greedy_out"] = fp

    ar = []
    for p, want in ARITH:
        out = gen(m, p, n=24, t=0.3, seed=7)
        got = arith_ok(out)
        ar.append({"p": p, "want": want, "got": got, "ok": got == want})
    res["arith"] = {"rate": round(sum(x["ok"] for x in ar) / len(ar), 3), "n": len(ar),
                    "detail": ar}
    print(f"[ARITH] exact {sum(x['ok'] for x in ar)}/{len(ar)}", flush=True)
    return res


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--weights", required=True)
    ap.add_argument("--tag", default="run")
    ap.add_argument("--out", default=None)
    ap.add_argument("--budget", default="screen", choices=["screen", "full"])
    ap.add_argument("--ppl-only", action="store_true")
    ap.add_argument("--windows", type=int, default=0, help="每域窗口数(0=按预算)")
    args = ap.parse_args()

    t0 = time.time()
    m = TinyLMNumpy(args.weights)
    ff = m.w["blocks_0_mlp_fc1_weight"].shape[0]
    print(f"[LOAD] {args.tag} L={m.L} d={m.d} ff={ff} params="
          f"{sum(v.size for v in m.w.values()):,}", flush=True)
    enc = get_encoded(m)
    nwin = args.windows or (3 if args.budget == "screen" else 12)
    res = {"tag": args.tag, "weights": os.path.abspath(args.weights),
           "params": int(sum(v.size for v in m.w.values())), "ff": ff}
    res["ppl"] = ppl_all(m, enc, nwin)
    print(f"[PPL] {json.dumps(res['ppl'], ensure_ascii=False)}", flush=True)
    if not args.ppl_only:
        res.update(run_full_metrics(m, args.budget))
    res["elapsed_s"] = round(time.time() - t0, 1)
    _eval_dir = os.path.join(ROOT, "eval")
    _od = _eval_dir if os.path.isdir(_eval_dir) else os.path.join(HERE, "out")
    out = args.out or os.path.join(_od, f"{args.tag}.json")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, "w", encoding="utf-8") as f:
        json.dump(res, f, ensure_ascii=False, indent=2)
    print(f"[DONE] {out} {res['elapsed_s']}s", flush=True)


if __name__ == "__main__":
    main()
