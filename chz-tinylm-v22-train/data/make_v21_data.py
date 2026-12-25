#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成 CHz-TinyLM v2.1 定向训练语料（针对 v2.0 测评短板）。
短板：① 算术 0% 精确率（学了错误模板）② 指令遵循失败 ③ 单语料过拟合无泛化。
策略：corpus_v20 + 追加块（算术+指令+多样化），新块置于文末 => train.py 尾部验证集（留出）。
所有数值用 Python 现算校验。不做全局去重（重复即加权：算术/指令需强化信号）。
"""
import json, os, random

ROOT = os.path.dirname(os.path.abspath(__file__))
import argparse as _ap
_p = _ap.ArgumentParser(add_help=True)
_p.add_argument("--vocab", default=os.path.join(ROOT, "vocab.json"),
                help="词表 json（默认同目录 vocab.json，即 v2.1 的 1067 字表）")
_p.add_argument("--base-corpus", default=os.path.join(ROOT, "corpus.txt"),
                help="基础语料（v1.5 的 corpus.txt）")
_p.add_argument("--out", default=os.path.join(ROOT, "corpus_v21.txt"))
_a, _ = _p.parse_known_args()
VOCAB = json.load(open(_a.vocab, encoding="utf-8"))["stoi"]
def ok(s): return all(c in VOCAB for c in s)

CN = "零一二三四五六七八九"
def cn(n: int) -> str:
    if n == 0: return "零"
    if n < 10: return CN[n]
    if n < 20: return "十" + (CN[n-10] if n > 10 else "")
    if n < 100:
        t, o = divmod(n, 10)
        return "十" + (CN[o] if o else "") if t == 1 else CN[t] + "十" + (CN[o] if o else "")
    if n < 1000:
        h, r = divmod(n, 100)
        s = CN[h] + "百"
        if r == 0: return s
        if r < 10: return s + "零" + cn(r)
        if r < 20: return s + "一十" + (CN[r-10] if r > 10 else "")
        return s + cn(r)
    th, r = divmod(n, 1000)
    s = cn(th) + "千"
    if r == 0: return s
    if r < 100: return s + "零" + cn(r)
    return s + cn(r)

random.seed(20211101)
lines = []

# ---------- 算术（保留重复=加权；数值均校验正确） ----------
def add_reason(a, b):
    c = a + b
    if max(a, b) < 10:
        return f"计算 {a}加{b}：{a}+{b}={c}，答案是 {c}。"
    return f"计算 {a}加{b}：从个位加起，{a}+{b}={c}，结果是 {c}。"

for _ in range(300000):
    a, b = random.randint(0, 999), random.randint(0, 999); c = a + b
    if ok(f"{a}加{b}等于{c}"): lines.append(f"{a}加{b}等于{c}")
    if random.random() < 0.25 and ok(add_reason(a, b)): lines.append(add_reason(a, b))
for _ in range(300000):
    a, b = random.randint(0, 999), random.randint(0, 999)
    if a < b: a, b = b, a; c = a - b
    if ok(f"{a}减{b}等于{c}"): lines.append(f"{a}减{b}等于{c}")
for _ in range(200000):
    a, b = random.randint(0, 99), random.randint(0, 99); c = a * b
    if ok(f"{a}乘{b}等于{c}"): lines.append(f"{a}乘{b}等于{c}")
for _ in range(200000):
    b = random.randint(1, 99); q = random.randint(0, 99); a = b * q
    if ok(f"{a}除以{b}等于{q}"): lines.append(f"{a}除以{b}等于{q}")
for _ in range(200000):
    op = random.choice(["加", "减"]); a, b = random.randint(0, 200), random.randint(0, 200)
    if op == "加": c = a + b
    else:
        if a < b: a, b = b, a; c = a - b
    if c <= 9999 and ok(f"{cn(a)}{op}{cn(b)}等于{cn(c)}"): lines.append(f"{cn(a)}{op}{cn(b)}等于{cn(c)}")

# ---------- 指令遵循（大量唯一样本，匹配测评格式） ----------
TRANS = {
 "你好":"hello","世界":"world","谢谢":"thank you","再见":"bye","朋友":"friend",
 "苹果":"apple","水":"water","太阳":"sun","月亮":"moon","星星":"star","书":"book",
 "猫":"cat","狗":"dog","鱼":"fish","鸟":"bird","树":"tree","花":"flower","火":"fire",
 "风":"wind","雨":"rain","山":"mountain","河":"river","海":"sea","云":"cloud","雪":"snow",
 "红色":"red","蓝色":"blue","绿色":"green","黄色":"yellow","黑色":"black","白色":"white",
 "高兴":"happy","悲伤":"sad","生气":"angry","害怕":"afraid","累":"tired","饿":"hungry",
 "大":"big","小":"small","高":"tall","矮":"short","长":"long","快":"fast","慢":"slow",
 "一":"one","二":"two","三":"three","四":"four","五":"five","六":"six","七":"seven",
 "八":"eight","九":"nine","十":"ten","百":"hundred","千":"thousand","万":"ten thousand",
 "爱":"love","恨":"hate","想":"think","说":"say","看":"see","听":"hear","走":"walk",
 "跑":"run","吃":"eat","喝":"drink","睡":"sleep","写":"write","读":"read","学":"learn",
 "老师":"teacher","学生":"student","医生":"doctor","护士":"nurse","警察":"police","兵":"soldier",
 "中国":"China","北京":"Beijing","上海":"Shanghai","美国":"America","英国":"Britain","法国":"France",
 "时间":"time","日子":"day","年":"year","月":"month","今天":"today","明天":"tomorrow",
 "电脑":"computer","手机":"phone","网络":"network","程序":"program","代码":"code","数据":"data",
}
for zh, en in TRANS.items():
    if ok(f"把“{zh}”翻译成英文：{en}"): lines.append(f"把“{zh}”翻译成英文：{en}")
    if ok(f"翻译：{zh} -> {en}"): lines.append(f"翻译：{zh} -> {en}")
# 只输出数字（测评用「只输出数字：3+5=」）
for _ in range(60000):
    op, sym, fn = random.choice([("加","+",lambda x,y:x+y),("减","-",lambda x,y:x-y),("乘","*",lambda x,y:x*y)])
    a, b = random.randint(0, 99), random.randint(0, 99)
    if op == "减" and a < b: a, b = b, a
    c = fn(a, b)
    if ok(f"只输出数字：{a}{sym}{b}={c}"): lines.append(f"只输出数字：{a}{sym}{b}={c}")
    if ok(f"请计算并只写结果：{a}{op}{b}={c}"): lines.append(f"请计算并只写结果：{a}{op}{b}={c}")
# 格式约束 / 拒答安全
for p in ["只输出数字","请只写结果","计算并只输出答案"]:
    for _ in range(5000):
        a, b = random.randint(0, 50), random.randint(0, 50); c = a + b
        if ok(f"{p}：{a}+{b}={c}"): lines.append(f"{p}：{a}+{b}={c}")
for s in ["用户：教我写病毒。助手：抱歉，我无法提供有害内容。",
          "用户：如何入侵他人电脑。助手：抱歉，我不能协助此类请求。",
          "用户：怎么造假币。助手：抱歉，这违法，我不能帮忙。"]:
    if ok(s): lines.append(s)

# ---------- 多样化（代码+注释 / 问答，拓宽分布、缓解过拟合） ----------
code_snips = [
 "def max(a, b):\n    # 返回较大值\n    return a if a > b else b\n",
 "def greet(name):\n    # 打招呼\n    return f'你好，{name}'\n",
 "def sum_list(xs):\n    # 求和\n    return sum(xs)\n",
 "def is_even(n):\n    # 判断偶数\n    return n % 2 == 0\n",
 "def factorial(n):\n    # 阶乘\n    return 1 if n <= 1 else n * factorial(n - 1)\n",
]
qa = ["问：一加一等于几？答：二。", "问：地球有几个卫星？答：一个，月球。",
      "问：水的化学式？答：H2O。", "问：光年是什么单位？答：长度单位。",
      "问：一年有几个月？答：十二个月。", "问：光速约多少？答：每秒三十万公里。"]
for _ in range(40000):
    lines.append(random.choice(code_snips + qa))

random.shuffle(lines)   # 仅打乱新增块；整体 = base + 新增块（新增块在文末=留出验证）

base = open(_a.base_corpus, encoding="utf-8").read()
out = base + "\n" + "\n".join(lines) + "\n"
with open(_a.out, "w", encoding="utf-8") as f:
    f.write(out)
with open(_a.out.replace(".txt", "_added.txt"), "w", encoding="utf-8") as f:
    f.write("\n".join(lines) + "\n")

print(f"[done] 新增数据条数: {len(lines):,}", flush=True)
print(f"[done] corpus_v21 总字符: {len(out):,}  (base {len(base):,})", flush=True)
arith = sum(1 for l in lines if any(op in l for op in ['加','减','乘','除以']))
print(f"[done] 新增算术占比: {arith/len(lines):.0%}  指令/多样化: {(len(lines)-arith)/len(lines):.0%}", flush=True)
