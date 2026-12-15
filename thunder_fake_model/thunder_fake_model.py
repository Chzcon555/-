# -*- coding: utf-8 -*-
"""
雷霆假装模型 v0.5  —— 单文件 CLI 整活玩具
=================================================
定位：规则匹配 + 随机回复池 + 打字机效果的“假装模型”，不是真实 AI。
内置约 63 万字符语料（日常 + 知识 + 热梗 + AI/编程等 105 话题）（data/corpus.json），可正常陪你闲聊。
免责声明：所有回复均为规则拼装与随机抽取，不代表任何真实智能。

运行：python3 thunder_fake_model.py
"""
import os
import json
import random
import time
import sys

# ============================ 配置区（改这里就行） ============================

DEBUG = False                      # debug on / off 可运行时切换
EXIT_WORDS = {"exit", "quit", "再见", "退出", "拜拜"}
THINK_PROB = 0.35                  # 出现“让我想想……”的概率
THINK_TEXT = "让我想想……"
DELAY_MIN, DELAY_MAX = 0.3, 1.2    # 思考随机延迟范围（秒）
TYPE_MIN, TYPE_MAX = 0.02, 0.06    # 打字机单字延迟
PUNCT_PAUSE = 0.12                 # 标点额外停顿
PUNCS = "。！？!?…"
GACHA_PROB = 0.10                  # 每次回复后触发抽卡的概率
PITY_LIMIT = 30                    # 连续多少次没出 R 以上触发保底
RECENT_KEEP = 3                    # 防重复：记住最近几条

# 规则表：name / match(exact|contains) / keywords / replies / weight
RULES = [
    {
        "name": "greeting", "match": "exact",
        "keywords": ["你好", "嗨", "hello", "hi", "哈喽", "早上好", "晚上好"],
        "replies": ["你好呀。", "嗨，我在。", "你好，今天想聊什么？"],
        "weight": 3,
    },
    {
        "name": "farewell", "match": "exact",
        "keywords": ["再见", "拜拜", "bye", "退出", "exit", "quit"],
        "replies": ["那我先下线啦。", "回头聊，我在这儿。", "好的，走好～"],
        "weight": 3,
    },
    {
        "name": "who_are_you", "match": "exact",
        "keywords": ["你是谁", "你叫什么", "自我介绍"],
        "replies": ["我是雷霆假装模型，一个整活玩具。", "我不是真 AI，别当真。", "规则拼装的玩具一枚。"],
        "weight": 3,
    },
    {
        "name": "work_tired", "match": "contains",
        "keywords": ["上班", "加班", "累了", "好累", "疲惫"],
        "replies": ["上班是这样的。", "先摸五分钟鱼。", "听起来今天有点消耗。"],
        "weight": 2,
    },
    {
        "name": "weather", "match": "contains",
        "keywords": ["天气", "下雨", "晴天", "刮风"],
        "replies": ["今天天气就那样吧。", "出门记得看一眼天。", "我这边只能假装感受。"],
        "weight": 2,
    },
]

# 默认回复池（语料未命中时的兜底）
DEFAULT_REPLIES = [
    "嗯嗯，你继续说。", "这个有点意思。", "我假装听懂了。", "让我想想……先别催。",
    "雷霆系统正在假装处理。", "收到，但只收到一半。",
]

# 字符抽卡池：rarity + weight
CHAR_POOL = [
    {"char": "雷", "rarity": "N",   "weight": 50},
    {"char": "霆", "rarity": "R",   "weight": 20},
    {"char": "轰", "rarity": "SR",  "weight": 5},
    {"char": "？", "rarity": "SSR", "weight": 1},
]
RARITY_QUOTE = {
    "N": "平淡无奇的一抽。",
    "R": "有点东西。",
    "SR": "哦？有点稀有。",
    "SSR": "—— 模型假装震惊了一下。",
}

# ============================ 全局状态 ============================

CORPUS = None          # 语料库 {"topics":[...], "default":[...]}
RECENT = []            # 最近回复（防重复）
CONTEXT = {"last_user": "", "last_reply": "", "topic": None}   # 最小上下文
NO_R_STREAK = 0        # 连续未出 R 以上的计数
DEBUG = DEBUG

# ============================ 工具函数 ============================

def load_rules(path=None):
    """加载规则表与 10 万字符语料库。"""
    global CORPUS
    if path is None:
        path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "corpus.json")
    try:
        with open(path, "r", encoding="utf-8") as f:
            CORPUS = json.load(f)
    except Exception as e:
        CORPUS = {"topics": [], "default": DEFAULT_REPLIES}
        if DEBUG:
            print(f"[debug] 语料加载失败: {e}")
    return RULES


def _topic_for_keyword(user):
    """根据用户这句话，找到命中的语料话题。
    评分：匹配关键词越长得分越高，学科话题（名字带·）额外加权，
    避免“什么”“光”这类泛化/过短关键词抢走学科问题。
    返回 (话题名, replies, 命中的关键词列表)。"""
    if not CORPUS:
        return None, None, []
    best, best_score, best_matched = None, 0, []
    for t in CORPUS["topics"]:
        matched = [k for k in t["keywords"] if k and k in user]
        if not matched:
            continue
        # 长词优先：得分=匹配关键词字符数之和
        score = sum(len(k) for k in matched)
        # 学科话题加权，压过日常“疑问/闲聊”等泛化话题
        if "·" in t["name"]:
            score += 5
        if score > best_score:
            best, best_score, best_matched = t, score, matched
    if best:
        return best["name"], best["replies"], best_matched
    return None, None, []


def pick_reply(user, debug=False):
    """按优先级生成回复：精确 > 包含 > 上下文 > 语料话题 > 默认池。
    返回 (reply, info)；info 记录命中的规则与候选数量，供 debug 使用。"""
    global CONTEXT
    candidates = []
    hit = "default"

    # 1. 精确关键词
    for r in RULES:
        if r["match"] == "exact" and user in r["keywords"]:
            candidates = list(r["replies"])
            hit = r["name"]
            break

    # 2. 上下文规则优先覆盖：连续两次提到“加班”（优先级高于包含匹配，满足验收）
    if not candidates and "加班" in user and "加班" in CONTEXT["last_user"]:
        candidates = ["又加班？", "又加班啊，注意身体。"]
        hit = "context:连续加班"

    # 3. 包含关键词
    if not candidates:
        for r in RULES:
            if r["match"] == "contains" and any(k in user for k in r["keywords"]):
                candidates = list(r["replies"])
                hit = r["name"]
                break

    # 4. 语料话题（日常对话 + 初高中知识）
    tname, treplies, matched_kw = _topic_for_keyword(user)
    if not candidates and treplies:
        candidates = list(treplies)
        # 知识话题内按命中的关键词筛选相关回复：问“鸦片战争”就答鸦片战争，而不是秦始皇
        # 用最长关键词优先，避免问“一元二次”答成“一元一次”
        related = []
        for k in sorted(matched_kw, key=len, reverse=True):
            related = [r for r in candidates if k in r]
            if related:
                break
        if related:
            candidates = related
        hit = f"corpus:{tname}"

    # 5. 默认池
    if not candidates:
        pool = (CORPUS or {}).get("default", DEFAULT_REPLIES)
        candidates = list(pool)
        # 上一轮打招呼 → 追加一条上下文回复
        if CONTEXT["last_user"] in ("你好", "嗨", "hello", "hi"):
            candidates.append("我们刚才打过招呼了。")
            hit = "default:接上文"

    # 防重复：避开最近 N 条
    base = list(candidates)
    trimmed = [c for c in candidates if c not in RECENT]
    if trimmed:
        candidates = trimmed
    reply = random.choice(candidates)

    info = {"hit": hit, "candidates": len(candidates), "raw": len(base),
            "recent": list(RECENT), "topic": tname}
    if debug:
        print(f"[debug] 命中={hit} 候选={len(candidates)}/{len(base)} "
              f"最近={RECENT} 话题={tname}")

    # 更新上下文与防重复队列
    CONTEXT["last_reply"] = reply
    CONTEXT["last_user"] = user
    CONTEXT["topic"] = tname
    RECENT.append(reply)
    if len(RECENT) > RECENT_KEEP:
        RECENT.pop(0)
    return reply, info


def type_print(text):
    """打字机输出：普通字符 0.02~0.06s，标点后多停 0.12s。"""
    for ch in text:
        print(ch, end="", flush=True)
        time.sleep(random.uniform(TYPE_MIN, TYPE_MAX))
        if ch in PUNCS:
            time.sleep(PUNCT_PAUSE)
    print()


def char_gacha(forced=False):
    """字符抽卡彩蛋：按权重抽字符，SSR 特殊台词。返回抽取结果字典。"""
    global NO_R_STREAK
    pool = CHAR_POOL
    # 保底：连续 N 次未出 R 以上，本次强制 R 或更高
    if NO_R_STREAK >= PITY_LIMIT:
        pool = [c for c in CHAR_POOL if c["rarity"] in ("R", "SR", "SSR")]
    total = sum(c["weight"] for c in pool)
    r = random.uniform(0, total)
    upto = 0
    picked = pool[-1]
    for c in pool:
        upto += c["weight"]
        if r <= upto:
            picked = c
            break
    rarity = picked["rarity"]
    if rarity in ("R", "SR", "SSR"):
        NO_R_STREAK = 0
    else:
        NO_R_STREAK += 1
    line = f"【雷霆彩蛋】你抽中了：{picked['char']}（{rarity}）{RARITY_QUOTE[rarity]}"
    print(line)
    if DEBUG:
        print(f"[debug] 抽卡随机值={r:.2f}/{total} 池大小={len(pool)} 未出R连击={NO_R_STREAK}")
    return picked


def show_help():
    print("命令：help 帮助 | debug on/off 调试 | gacha 手动抽卡 | exit/quit/再见 退出")


# ============================ 主循环 ============================

def main():
    global DEBUG
    load_rules()
    print("【雷霆假装模型 v0.5】")
    print("这是一个规则+随机回复的整活玩具，不是真实AI模型。")
    print("输入 exit 退出，输入 help 查看命令。")
    print("-" * 40)
    if CORPUS:
        n = sum(len(t["replies"]) for t in CORPUS["topics"])
        chars = sum(len(s) for t in CORPUS["topics"] for s in t["replies"])
        print(f"[玩具模式] 已加载 {len(CORPUS['topics'])} 个日常话题 / {n} 条回复 / 约 {chars} 字符语料")
    print("-" * 40)

    while True:
        try:
            user = input("你：").strip()
        except (EOFError, KeyboardInterrupt):
            print("\n模型：那我先溜了。")
            break
        if not user:
            continue

        lower = user.lower()
        if lower in ("exit", "quit") or user in ("再见", "退出", "拜拜"):
            print("模型：再见，记得常回来玩。")
            break
        if lower == "help":
            show_help()
            continue
        if lower in ("debug on", "debug"):
            DEBUG = True
            print("[debug] 调试已开启")
            continue
        if lower == "debug off":
            DEBUG = False
            print("[debug] 调试已关闭")
            continue
        if lower == "gacha":
            char_gacha(forced=True)
            continue

        reply, info = pick_reply(user, debug=DEBUG)

        # 思考提示（35% 概率）与随机延迟
        if random.random() < THINK_PROB:
            print("模型：让我想想……")
        time.sleep(random.uniform(DELAY_MIN, DELAY_MAX))

        print("模型：", end="", flush=True)
        type_print(reply)

        # 回复后 10% 概率触发抽卡
        if random.random() < GACHA_PROB:
            char_gacha()

    print("【玩具模式结束】感谢游玩。")


if __name__ == "__main__":
    main()
