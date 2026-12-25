# -*- coding: utf-8 -*-
"""
CHz-TinyLM 自建语料生成器
=========================
本文件生成模型训练所需的全部语料。语料为程序化合成的中文文本，
覆盖 9 种中文风格：写景 / 科技 / 生活 / 五言诗句 / 七言诗句 / 问答 /
知识卡 / 中文数字算式 / 代码注释，另含人工撰写的散文段落。

Python 代码语料（v1.4 大幅增强）覆盖：
  - 基础片段：函数 / 循环 / 条件 / 类 / 推导式 / 字符串 / 异常 / 算法 / 字典 / f-string；
  - 切面（AOP）：装饰器（日志 / 计时 / 重试 / 缓存 / 鉴权 / 堆叠）与 with 上下文管理器；
  - 复杂函数耦合：多函数数据处理流水线、服务编排、数学链式组合；
  - 面向对象：继承多态、状态类方法互调、属性封装；
  - 高阶函数：map/filter/reduce、回调、partial 柯里化；
  - 综合长片段：类 + 装饰器 + 方法耦合的完整模块。

设计原则（对应“不从网上下载任何基座与数据”的约束）：
  1. 所有词库、模板、散文均为本项目原创，无外部数据依赖；
  2. 通过随机组合产生足够多样的句子，使模型必须学习字符级统计
     规律与局部句法，而非简单背诵；
  3. 使用固定随机种子即可完全复现同一份语料。
"""
from __future__ import annotations

import random

# ---------------------------------------------------------------------------
# 词库（全部原创整理）
# ---------------------------------------------------------------------------
NATURE = ["山谷", "溪流", "星光", "云海", "月色", "晨曦", "晚风", "森林", "湖泊",
          "雪山", "花海", "萤火", "竹林", "霞光", "浪潮", "田野", "黄昏", "细雨",
          "苍穹", "群山", "沼泽", "冰川", "岛屿", "沙洲", "松涛", "雾霭", "星河",
          "露珠", "落叶", "寒蝉", "归舟", "远岸", "晴空", "旷野", "深涧", "幽兰"]

SEASON = ["春天", "夏天", "秋天", "冬天", "初春", "盛夏", "深秋", "隆冬", "早春",
          "晚秋", "仲夏", "残冬", "初雪", "梅雨", "霜降", "立春", "清明", "谷雨"]

TIME = ["清晨", "正午", "午后", "黄昏", "深夜", "拂晓", "夜半", "日落时分",
        "天光乍亮", "万籁俱寂", "月上中天", "晨雾未散", "暮色四合"]

ACTION = ["生长", "流淌", "闪耀", "低语", "奔跑", "沉睡", "苏醒", "燃烧", "飘落",
          "蔓延", "守护", "等待", "远行", "归来", "凝结", "升腾", "沉淀", "呼啸",
          "盛开", "枯萎", "重逢", "告别", "启程", "停泊", "燃烧自己", "照亮四方"]

EMOTION = ["温暖", "寂静", "忧伤", "欢喜", "从容", "勇敢", "温柔", "坚定", "坦然",
           "热切", "宁静", "澎湃", "哀伤", "欣慰", "期待", "安然", "倔强", "澄澈"]

TECH = ["计算机", "神经网络", "数据", "算法", "模型", "芯片", "程序", "网络",
        "智能", "云端", "像素", "矩阵", "函数", "参数", "向量", "梯度", "编码",
        "解码", "处理器", "传感器", "机器人", "编译器", "数据库", "操作系统",
        "注意力机制", "语言模型", "嵌入层", "张量", "循环"]

PLACE = ["城市", "港口", "图书馆", "车站", "山顶", "湖畔", "老街", "实验室",
         "太空站", "巷陌", "驿站", "码头", "钟楼", "神殿", "废墟", "花园",
         "教室", "工坊", "观测台", "避难所", "集市", "灯塔", "穹顶", "回廊"]

ROLE = ["少年", "旅人", "工匠", "学者", "守望者", "水手", "诗人", "工程师",
        "星辰观测者", "守灯人", "抄写员", "引路人", "炼金术士", "档案管理员",
        "领航员", "织工", "园丁", "哨兵", "信使", "棋手"]

COLOR = ["深蓝", "灰白", "绯红", "金黄", "墨绿", "银灰", "赭石", "淡紫", "藏青"]

# 古风诗句素材
POEM_NOUN = ["云山", "烟树", "孤舟", "寒鸦", "清笛", "画角", "霜华", "月痕",
             "归鸿", "落照", "疏钟", "残灯", "飞絮", "流泉", "碧落", "苍梧"]
POEM_VERB = ["归", "入", "过", "映", "照", "连", "锁", "横", "压", "逐"]
POEM_ADJ = ["迢迢", "漠漠", "萧萧", "沉沉", "悠悠", "寂寂", "飒飒", "粼粼"]

# 问答素材
QA = [
    ("今天天气如何", "今天天气晴朗，微风正好"),
    ("你从哪里来", "我从很远的地方来，路过这片山谷"),
    ("这是什么树", "那是一棵老松树，已经活了很多年"),
    ("时间去哪儿了", "时间藏在潮汐和落叶里，一去不回"),
    ("星星为什么会闪", "星光穿过大气时不断折射，看起来便在闪烁"),
    ("模型是什么", "模型是一组从数据里学来的参数"),
    ("数据从哪里来", "数据来自对世界持续不断的观察与记录"),
    ("如何学习编程", "先读别人的代码，再写自己的代码，循环往复"),
    ("什么是注意力", "注意力是决定把有限的算力分给哪些信息"),
    ("神经网络是什么", "神经网络是用层层矩阵运算拟合规律的结构"),
    ("春天什么时候来", "当第一枝花开的时候，春天就来了"),
    ("夜晚为什么黑", "因为星光尚未抵达，宇宙还在沉默"),
    ("海的那边是什么", "海的那边还是海，但船从未停下"),
    ("书里有什么", "书里有别人一生的一部分"),
    ("梦是什么", "梦是大脑在夜里整理记忆的方式"),
    ("光是什么", "光是电磁波，也是希望的比喻"),
    ("雨什么时候停", "雨总会停的，只是每朵云脾气不同"),
    ("你是谁", "我是一个从零训练的小小语言模型"),
    ("你会做什么", "我会读字符，然后猜下一个字符"),
    ("累了怎么办", "那就坐下看看云，云从来不去追赶风"),
]

# 知识卡素材（主体-成分/属性）
FACT_SUBJ = ["水", "空气", "钢铁", "玻璃", "纸张", "橡胶", "石墨", "金刚石", "盐"]
FACT_COMP = [("氢和氧",), ("氮气和氧气",), ("铁和碳",), ("二氧化硅",), ("纤维素",),
             ("长链高分子",), ("碳",), ("碳",), ("钠和氯",)]
FACT_PROP = [
    ("水", "在标准大气压下", "一百摄氏度", "沸腾"),
    ("水", "在标准大气压下", "零摄氏度", "结冰"),
    ("光", "在真空中的速度约为", "每秒三十万公里", "传播"),
    ("铜", "是热和电的", "良导体", "被用于导线"),
    ("金刚石", "是天然存在的", "最硬物质", "之一"),
    ("地球", "围绕太阳公转一周", "约三百六十五天", "称为一年"),
]

# 代码注释风格素材
FUNC_CN = ["求和", "排序", "查找", "计算平均值", "统计词频", "读取文件", "绘制曲线",
           "生成随机数", "验证签名", "压缩数据", "连接数据库", "发送请求",
           "训练模型", "保存权重", "加载词表", "编码文本", "解析参数", "关闭连接"]
CODE_TPL = [
    "# 这个函数用来{fn}",
    "# {fn}之前要先检查输入是否合法",
    "# 注意：{fn}的时间复杂度是线性阶",
    "# 这里把结果保存到变量里，方便后面{fn}",
    "# 如果失败，就重试三次再调用{fn}",
    "# 主函数：先{fn}，再打印结果",
    "# TODO: 给{fn}加上更完整的错误处理",
    "# 返回值：成功时为零，失败时小于零",
]

# 人工撰写散文段落（原创）
PROSE = [
    "深夜的图书馆只剩一盏灯。少年翻开旧书，纸页间掉出一张星图，边角已经磨圆。他忽然想起很多年前，有人在这张纸上画过一整条银河。",
    "海边的风带着咸味。灯塔每七秒转一次，把光推向黑色的浪。守灯人说，别盯着浪看，要盯着光看，浪会骗人，光不会。",
    "山里的雨来得很快。溪水一夜之间涨了半尺，把昨日的落叶全部带走。植物在雨后疯长，仿佛整个山谷都在悄悄翻身。",
    "城市的清晨从地铁开始。人流像数据包一样被按时分发到各个站点。有人在车厢里背单词，有人对着黑屏的手机整理一天的表情。",
    "老工匠的工作台上有七十二件工具。他说工具不在多，在手顺。手顺不是天赋，是每天磨同一件事，磨到金属记住你的温度。",
    "观测台的穹顶缓缓打开。猎户座悬在正上方，像一枚遥远的印章。观测者在记录本上写下：晴，无云，视宁度良好，银河可见。",
    "废墟上开出了第一枝花。没有人播种，是风带来的种子。孩子们在断墙间奔跑，把这里当成城堡，把黄昏当成庆典。",
    "冬天的湖边结了一层薄冰。脚印从北岸延伸到湖心就消失了。第二天冰面重新封合，仿佛昨夜从未有人小心翼翼地走向深渊。",
    "他把写坏的第三十七张纸揉成一团，扔进纸篓，然后摊开第三十八张。墨干了可以再磨，句子断了可以再写，只有放弃是无法回滚的操作。",
    "港口停泊着来自各处的船。水手们在甲板上修补帆索，把远行的故事系成结。每一根系法不同的结，都是一段无法转录的记忆。",
    "春分那天，昼夜一样长。老人说这是世界最平衡的一天，往后光会一天比一天贪心。孩子问贪心是好话还是坏话，老人笑了很久。",
    "实验室的服务器风扇轰鸣。训练曲线在屏幕上缓慢下降，像一条正在学会呼吸的河。工程师盯着它，像盯着一个尚未命名的黎明。",
]

# ---------------------------------------------------------------------------
# 中文数字工具（0 - 9999）
# ---------------------------------------------------------------------------
_CN_DIGIT = "零一二三四五六七八九"
_CN_UNIT = ["", "十", "百", "千"]


def cn_number(n: int) -> str:
    """整数转中文数字串，如 42 -> 四十二，105 -> 一百零五。"""
    if n == 0:
        return "零"
    s = str(n)
    out, zero_flag = [], False
    for i, ch in enumerate(s):
        d = int(ch)
        unit = _CN_UNIT[len(s) - 1 - i]
        if d == 0:
            zero_flag = True
        else:
            if zero_flag and out:
                out.append("零")
            zero_flag = False
            if d == 1 and unit == "十" and i == 0 and len(s) == 2:
                out.append("十")  # 10-19 读作十X
            else:
                out.append(_CN_DIGIT[d] + unit)
    return "".join(out)


# ---------------------------------------------------------------------------
# 句子生成器
# ---------------------------------------------------------------------------
def gen_scenic(rng):
    a, b = rng.choice(NATURE), rng.choice(NATURE)
    tpl = rng.choice([
        f"{rng.choice(SEASON)}的{a}里，{b}正在{rng.choice(ACTION)}。",
        f"{rng.choice(TIME)}，{rng.choice(EMOTION)}的{a}映着远处的{b}。",
        f"{a}之上是{b}，{b}之下是{rng.choice(COLOR)}的{rng.choice(PLACE)}。",
        f"我们沿着{a}一直走，走到{b}开始{rng.choice(ACTION)}的地方。",
        f"据说每一片{a}里都藏着一个正在{rng.choice(ACTION)}的故事。",
    ])
    return tpl


def gen_tech(rng):
    a, b = rng.choice(TECH), rng.choice(TECH)
    tpl = rng.choice([
        f"{a}通过{b}学习数据的规律。",
        f"每一个{a}都由无数个{b}组成。",
        f"工程师调整了{a}的{b}，模型的效果变好了。",
        f"所谓智能，不过是让{a}在{b}里找到方向。",
        f"服务器昼夜不停地计算，把{b}送进{a}的每一层。",
    ])
    return tpl


def gen_life(rng):
    tpl = rng.choice([
        f"他在{rng.choice(PLACE)}度过了一个{rng.choice(EMOTION)}的{rng.choice(SEASON)}。",
        f"{rng.choice(ROLE)}把{rng.choice(NATURE)}装进了口袋。",
        f"每天{rng.choice(TIME)}，{rng.choice(ROLE)}都会路过那座{rng.choice(PLACE)}。",
        f"她相信{rng.choice(NATURE)}终会{rng.choice(ACTION)}，像相信春天总会来。",
        f"少年在{rng.choice(PLACE)}里学会了{rng.choice(ACTION)}。",
    ])
    return tpl


def gen_poem5(rng):
    tpl = rng.choice([
        f"{rng.choice(POEM_NOUN)}{rng.choice(POEM_VERB)}{rng.choice(POEM_NOUN)}，{rng.choice(POEM_ADJ)}{rng.choice(POEM_NOUN)}{rng.choice(POEM_VERB)}{rng.choice(POEM_NOUN)}。",
        f"一夜{rng.choice(POEM_NOUN)}{rng.choice(POEM_VERB)}{rng.choice(POEM_NOUN)}，半窗{rng.choice(POEM_ADJ)}{rng.choice(POEM_NOUN)}。",
        f"{rng.choice(POEM_ADJ)}{rng.choice(POEM_NOUN)}{rng.choice(POEM_VERB)}{rng.choice(POEM_NOUN)}，{rng.choice(POEM_NOUN)}深处{rng.choice(POEM_NOUN)}{rng.choice(POEM_VERB)}。",
    ])
    return tpl


def gen_poem7(rng):
    tpl = rng.choice([
        f"{rng.choice(POEM_ADJ)}{rng.choice(POEM_NOUN)}{rng.choice(POEM_VERB)}{rng.choice(POEM_NOUN)}{rng.choice(POEM_NOUN)}，{rng.choice(POEM_ADJ)}{rng.choice(POEM_NOUN)}{rng.choice(POEM_VERB)}{rng.choice(POEM_NOUN)}{rng.choice(POEM_NOUN)}。",
        f"{rng.choice(POEM_NOUN)}{rng.choice(POEM_VERB)}{rng.choice(POEM_NOUN)}{rng.choice(POEM_ADJ)}{rng.choice(POEM_NOUN)}{rng.choice(POEM_VERB)}{rng.choice(POEM_NOUN)}，{rng.choice(POEM_NOUN)}{rng.choice(POEM_VERB)}{rng.choice(POEM_NOUN)}{rng.choice(POEM_ADJ)}{rng.choice(POEM_NOUN)}{rng.choice(POEM_VERB)}{rng.choice(POEM_NOUN)}。",
    ])
    return tpl


def gen_dialogue(rng):
    q, a = rng.choice(QA)
    tpl = rng.choice([
        f"问：{q}？答：{a}。",
        f"有人问：{q}？他想了想说，{a}。",
    ])
    return tpl


def gen_fact(rng):
    if rng.random() < 0.5:
        subj, (comp,) = rng.choice(FACT_SUBJ), rng.choice(FACT_COMP)
        return f"{subj}是由{comp}组成的。"
    subj, mid, val, tail = rng.choice(FACT_PROP)
    return f"{subj}{mid}{val}{tail}。"


def gen_arith(rng):
    op = rng.choice(["+", "-", "×", "÷"])
    if op == "+":
        a = rng.randint(0, 999); b = rng.randint(0, 999); r = a + b
    elif op == "-":
        a = rng.randint(1, 999); b = rng.randint(0, a); r = a - b
    elif op == "×":
        a = rng.randint(1, 99); b = rng.randint(1, 99); r = a * b
    else:
        b = rng.randint(1, 20); r = rng.randint(1, 99); a = b * r
    if r == 0:
        r = 1; a += 1
    tpl = rng.choice([
        f"{cn_number(a)}{'+' if op=='+' else '-' if op=='-' else '乘以' if op=='×' else '除以'}{cn_number(b)}等于{cn_number(r)}。",
        f"{cn_number(a)} {'+' if op=='+' else '-' if op=='-' else '×' if op=='×' else '÷'} {cn_number(b)} = {cn_number(r)}",
    ])
    return tpl


def gen_code(rng):
    fn = rng.choice(FUNC_CN)
    tpl = rng.choice(CODE_TPL).format(fn=fn)
    return tpl


def gen_prose(rng):
    return rng.choice(PROSE)


# ---------------------------------------------------------------------------
# Python 代码素材（增强模型的 Python 代码能力）
# ---------------------------------------------------------------------------
PY_VARS = ["a", "b", "n", "i", "x", "y", "result", "total", "items", "data",
           "value", "count", "nums", "arr", "text", "name", "temp", "res",
           "acc", "idx", "s", "t", "m", "k"]
PY_FUNCS = ["fib", "factorial", "sum_list", "max_of", "reverse_str",
            "count_vowels", "is_prime", "gcd", "power", "average", "double",
            "square", "is_even", "cumsum", "unique", "flatten"]
PY_METHODS = ["dist", "area", "show", "reset", "add", "get", "set", "step"]
PY_CLASSES = ["Point", "Counter", "Stack", "Queue", "Node", "Box", "Timer"]
PY_CONST = [0, 1, 2, 3, 5, 10, 100]
PY_RANGES = ["range(10)", "range(n)", "range(1, n + 1)", "range(len(arr))",
             "range(m)", "range(0, n, 2)"]


def _v(rng, exclude=None):
    """随机取一个不与 exclude 冲突的变量名。"""
    cand = [v for v in PY_VARS if v != exclude]
    return rng.choice(cand)


def gen_python(rng):
    """生成一段简短、语法正确的 Python 代码片段（含中文注释）。"""
    kind = rng.choice(["func", "loop", "cond", "class", "comprehension",
                       "string", "exception", "algorithm", "dict_op", "fstring"])
    v1, v2, v3 = _v(rng), _v(rng), _v(rng)
    n = rng.choice(PY_CONST)

    if kind == "func":
        fn = rng.choice(PY_FUNCS)
        if fn == "fib":
            body = (f"def fib(n):\n"
                    f"    if n <= 1:\n"
                    f"        return n\n"
                    f"    return fib(n - 1) + fib(n - 2)\n")
        elif fn == "factorial":
            body = (f"def factorial(n):\n"
                    f"    result = 1\n"
                    f"    for i in range(1, n + 1):\n"
                    f"        result = result * i\n"
                    f"    return result\n")
        elif fn == "sum_list":
            body = (f"def sum_list(items):\n"
                    f"    total = 0\n"
                    f"    for x in items:\n"
                    f"        total = total + x\n"
                    f"    return total\n")
        elif fn == "is_prime":
            body = (f"def is_prime(n):\n"
                    f"    if n < 2:\n"
                    f"        return False\n"
                    f"    for i in range(2, n):\n"
                    f"        if n % i == 0:\n"
                    f"            return False\n"
                    f"    return True\n")
        elif fn == "gcd":
            body = (f"def gcd(a, b):\n"
                    f"    while b > 0:\n"
                    f"        a, b = b, a % b\n"
                    f"    return a\n")
        elif fn == "reverse_str":
            body = (f"def reverse_str(text):\n"
                    f"    return text[::-1]\n")
        elif fn == "count_vowels":
            body = (f"def count_vowels(text):\n"
                    f"    count = 0\n"
                    f"    for ch in text:\n"
                    f"        if ch in \"aeiou\":\n"
                    f"            count = count + 1\n"
                    f"    return count\n")
        elif fn == "average":
            body = (f"def average(nums):\n"
                    f"    if len(nums) == 0:\n"
                    f"        return 0\n"
                    f"    return sum(nums) / len(nums)\n")
        else:
            body = (f"def {fn}({v1}):\n"
                    f"    return {v1} * {v1}\n")
        if rng.random() < 0.5:
            body = f"# {rng.choice(['计算', '实现', '这个函数用来', '示例'])}{rng.choice(['斐波那契数', '阶乘', '列表求和', '素数判断', '最大公约数', '平均值', '字符串反转', '元音统计', '平方', '通用处理'])}\n" + body

    elif kind == "loop":
        tmpl = rng.choice([
            f"total = 0\nfor i in {rng.choice(PY_RANGES)}:\n    total = total + i\n",
            f"count = 0\nwhile count < {n}:\n    count = count + 1\n",
            f"for x in items:\n    if x > 0:\n        result = result + x\n",
            f"for i in range({n}):\n    print(i)\n",
        ])
        body = tmpl

    elif kind == "cond":
        body = (f"if {v1} > {v2}:\n"
                f"    result = {v1}\n"
                f"elif {v1} < {v2}:\n"
                f"    result = {v2}\n"
                f"else:\n"
                f"    result = 0\n")

    elif kind == "class":
        cls = rng.choice(PY_CLASSES)
        m1, m2 = rng.choice(PY_METHODS), rng.choice(PY_METHODS)
        body = (f"class {cls}:\n"
                f"    def __init__(self, {v1}, {v2}):\n"
                f"        self.{v1} = {v1}\n"
                f"        self.{v2} = {v2}\n"
                f"\n"
                f"    def {m1}(self):\n"
                f"        return self.{v1} + self.{v2}\n"
                f"\n"
                f"    def {m2}(self):\n"
                f"        return self.{v1} * self.{v2}\n")

    elif kind == "comprehension":
        body = rng.choice([
            f"squares = [x * x for x in range({n})]\n",
            f"evens = [x for x in items if x % 2 == 0]\n",
            f"pairs = [(x, y) for x in range(3) for y in range(3)]\n",
            f"table = {{k: v for k, v in items}}\n",
            f"upper = [s.upper() for s in words]\n",
        ])

    elif kind == "string":
        body = rng.choice([
            f"text = \"hello world\"\nwords = text.split()\n",
            f"name = \"python\"\nprint(name.upper())\n",
            f"s = a + b\nlength = len(s)\n",
            f"line = \"{{}}\\t{{}}\".format({v1}, {v2})\n",
            f"parts = text.split(\",\")\njoined = \"-\".join(parts)\n",
        ])

    elif kind == "exception":
        body = rng.choice([
            f"try:\n    value = int(text)\nexcept ValueError:\n    value = 0\n",
            f"try:\n    data = open(\"f.txt\").read()\nexcept OSError:\n    data = \"\"\n",
            f"try:\n    result = a / b\nexcept ZeroDivisionError:\n    result = 0\n",
        ])

    elif kind == "algorithm":
        body = rng.choice([
            f"def bubble_sort(arr):\n"
            f"    n = len(arr)\n"
            f"    for i in range(n):\n"
            f"        for j in range(0, n - i - 1):\n"
            f"            if arr[j] > arr[j + 1]:\n"
            f"                arr[j], arr[j + 1] = arr[j + 1], arr[j]\n"
            f"    return arr\n",
            f"def fizzbuzz(n):\n"
            f"    for i in range(1, n + 1):\n"
            f"        if i % 15 == 0:\n"
            f"            print(\"fizzbuzz\")\n"
            f"        elif i % 3 == 0:\n"
            f"            print(\"fizz\")\n"
            f"        elif i % 5 == 0:\n"
            f"            print(\"buzz\")\n"
            f"        else:\n"
            f"            print(i)\n",
            f"def is_palindrome(text):\n"
            f"    return text == text[::-1]\n",
            f"def binary_search(arr, target):\n"
            f"    lo, hi = 0, len(arr) - 1\n"
            f"    while lo <= hi:\n"
            f"        mid = (lo + hi) // 2\n"
            f"        if arr[mid] == target:\n"
            f"            return mid\n"
            f"        elif arr[mid] < target:\n"
            f"            lo = mid + 1\n"
            f"        else:\n"
            f"            hi = mid - 1\n"
            f"    return -1\n",
        ])

    elif kind == "dict_op":
        body = rng.choice([
            f"d = {{}}\nd[\"key\"] = {v1}\nvalue = d.get(\"key\", 0)\n",
            f"counts = {{}}\nfor ch in text:\n    counts[ch] = counts.get(ch, 0) + 1\n",
            f"pairs = list(d.items())\nkeys = list(d.keys())\n",
        ])

    else:  # fstring
        body = rng.choice([
            f"msg = f\"{{name}} 的值是 {{value}}\"\n",
            f"print(f\"结果: {{result:.2f}}\")\n",
            f"line = f\"{{i}}: {{items[i]}}\"\n",
        ])

    # ---- 长片段组合（对抗长输出错乱：函数+调用、多函数、完整类、算法+示例）----
    if rng.random() < 0.45:
        v1, v2 = _v(rng), _v(rng)
        combo = rng.choice(["func_call", "multi_func", "class_full", "algo_use"])
        if combo == "func_call":
            fn = rng.choice(PY_FUNCS)
            n = rng.choice(PY_CONST)
            body = (f"def {fn}({v1}):\n"
                    f"    return {v1} * {v1}\n"
                    f"\n"
                    f"result = {fn}({n})\n"
                    f"print(result)\n")
        elif combo == "multi_func":
            body = (f"def double(x):\n"
                    f"    return x * 2\n"
                    f"\n"
                    f"\n"
                    f"def quad(x):\n"
                    f"    return double(double(x))\n"
                    f"\n"
                    f"\n"
                    f"print(quad(3))\n")
        elif combo == "class_full":
            cls = rng.choice(PY_CLASSES)
            body = (f"class {cls}:\n"
                    f"    def __init__(self):\n"
                    f"        self.items = []\n"
                    f"\n"
                    f"    def push(self, item):\n"
                    f"        self.items.append(item)\n"
                    f"\n"
                    f"    def pop(self):\n"
                    f"        return self.items.pop()\n"
                    f"\n"
                    f"    def size(self):\n"
                    f"        return len(self.items)\n")
        else:  # algo_use
            body = (f"def bubble_sort(arr):\n"
                    f"    n = len(arr)\n"
                    f"    for i in range(n):\n"
                    f"        for j in range(0, n - i - 1):\n"
                    f"            if arr[j] > arr[j + 1]:\n"
                    f"                arr[j], arr[j + 1] = arr[j + 1], arr[j]\n"
                    f"    return arr\n"
                    f"\n"
                    f"\n"
                    f"data = [3, 1, 2]\n"
                    f"print(bubble_sort(data))\n")
    return body


# ---------------------------------------------------------------------------
# 切面 / 复杂函数耦合 / 面向对象 / 高阶函数（v1.4 新增，强化工程编程能力）
# ---------------------------------------------------------------------------
def gen_py_decorator(rng):
    """装饰器 / 切面：把日志、计时、重试、缓存、鉴权等横切关注点注入函数。"""
    kind = rng.choice(["logging", "timing", "retry", "memoize", "auth",
                       "stack", "contextmgr"])
    if kind == "logging":
        return ("import functools\n"
                "\n"
                "def log_call(func):\n"
                "    @functools.wraps(func)\n"
                "    def wrapper(*args, **kwargs):\n"
                "        print(f\"调用 {func.__name__} 参数 {args}\")\n"
                "        result = func(*args, **kwargs)\n"
                "        print(f\"返回 {result}\")\n"
                "        return result\n"
                "    return wrapper\n"
                "\n"
                "@log_call\n"
                "def add(a, b):\n"
                "    return a + b\n")
    if kind == "timing":
        return ("import time\n"
                "\n"
                "def measure_time(func):\n"
                "    def wrapper(*args, **kwargs):\n"
                "        start = time.perf_counter()\n"
                "        result = func(*args, **kwargs)\n"
                "        cost = time.perf_counter() - start\n"
                "        print(f\"{func.__name__} 耗时 {cost:.4f}s\")\n"
                "        return result\n"
                "    return wrapper\n"
                "\n"
                "@measure_time\n"
                "def heavy(n):\n"
                "    total = 0\n"
                "    for i in range(n):\n"
                "        total = total + i * i\n"
                "    return total\n")
    if kind == "retry":
        return ("import time\n"
                "\n"
                "def retry(times=3):\n"
                "    def deco(func):\n"
                "        def wrapper(*args, **kwargs):\n"
                "            for attempt in range(times):\n"
                "                try:\n"
                "                    return func(*args, **kwargs)\n"
                "                except Exception:\n"
                "                    if attempt == times - 1:\n"
                "                        raise\n"
                "                    time.sleep(0.1)\n"
                "        return wrapper\n"
                "    return deco\n"
                "\n"
                "@retry(times=5)\n"
                "def fetch(url):\n"
                "    return download(url)\n")
    if kind == "memoize":
        return ("def memoize(func):\n"
                "    cache = {}\n"
                "    def wrapper(*args):\n"
                "        if args not in cache:\n"
                "            cache[args] = func(*args)\n"
                "        return cache[args]\n"
                "    return wrapper\n"
                "\n"
                "@memoize\n"
                "def fib(n):\n"
                "    if n <= 1:\n"
                "        return n\n"
                "    return fib(n - 1) + fib(n - 2)\n")
    if kind == "auth":
        return ("def require_auth(role):\n"
                "    def deco(func):\n"
                "        def wrapper(user, *args, **kwargs):\n"
                "            if user.role != role:\n"
                "                raise PermissionError(\"权限不足\")\n"
                "            return func(user, *args, **kwargs)\n"
                "        return wrapper\n"
                "    return deco\n"
                "\n"
                "@require_auth(\"admin\")\n"
                "def delete_user(user, uid):\n"
                "    return db.remove(uid)\n")
    if kind == "stack":
        return ("def bold(func):\n"
                "    def wrapper(*a, **k):\n"
                "        return \"<b>\" + func(*a, **k) + \"</b>\"\n"
                "    return wrapper\n"
                "\n"
                "def italic(func):\n"
                "    def wrapper(*a, **k):\n"
                "        return \"<i>\" + func(*a, **k) + \"</i>\"\n"
                "    return wrapper\n"
                "\n"
                "@bold\n"
                "@italic\n"
                "def greet(name):\n"
                "    return f\"你好 {name}\"\n")
    # contextmgr
    return ("from contextlib import contextmanager\n"
            "\n"
            "@contextmanager\n"
            "def open_file(path):\n"
            "    f = open(path, \"r\")\n"
            "    try:\n"
            "        yield f\n"
            "    finally:\n"
            "        f.close()\n"
            "\n"
            "with open_file(\"data.txt\") as f:\n"
            "    content = f.read()\n")


def gen_py_module(rng):
    """多函数耦合模块：函数相互调用，构成数据处理流水线 / 服务编排。"""
    kind = rng.choice(["pipeline", "service", "math_chain"])
    if kind == "pipeline":
        return ("def load_config(path):\n"
                "    with open(path) as f:\n"
                "        return json.load(f)\n"
                "\n"
                "def connect(dsn):\n"
                "    return Database.connect(dsn)\n"
                "\n"
                "def fetch_rows(db, sql):\n"
                "    return db.query(sql)\n"
                "\n"
                "def transform(rows):\n"
                "    return [r for r in rows if r.get(\"active\")]\n"
                "\n"
                "def save(out, rows):\n"
                "    with open(out, \"w\") as f:\n"
                "        json.dump(rows, f)\n"
                "\n"
                "def main():\n"
                "    cfg = load_config(\"config.json\")\n"
                "    db = connect(cfg[\"dsn\"])\n"
                "    rows = fetch_rows(db, cfg[\"sql\"])\n"
                "    rows = transform(rows)\n"
                "    save(cfg[\"out\"], rows)\n"
                "    return len(rows)\n")
    if kind == "service":
        return ("def validate(data):\n"
                "    if not data:\n"
                "        raise ValueError(\"空数据\")\n"
                "    return True\n"
                "\n"
                "def normalize(data):\n"
                "    return {k.strip(): v for k, v in data.items()}\n"
                "\n"
                "def enrich(data):\n"
                "    data[\"ts\"] = now()\n"
                "    return data\n"
                "\n"
                "def process(raw):\n"
                "    validate(raw)\n"
                "    data = normalize(raw)\n"
                "    data = enrich(data)\n"
                "    return data\n")
    return ("def square(x):\n"
            "    return x * x\n"
            "\n"
            "def add_one(x):\n"
            "    return x + 1\n"
            "\n"
            "def compose(f, g):\n"
            "    return lambda x: f(g(x))\n"
            "\n"
            "def run():\n"
            "    f = compose(square, add_one)\n"
            "    return f(3)\n")


def gen_py_oop(rng):
    """面向对象：继承多态、状态类方法互调、属性封装。"""
    kind = rng.choice(["inherit", "stateful", "property"])
    if kind == "inherit":
        return ("class Animal:\n"
                "    def speak(self):\n"
                "        return \"...\"\n"
                "\n"
                "class Dog(Animal):\n"
                "    def speak(self):\n"
                "        return \"汪汪\"\n"
                "\n"
                "class Cat(Animal):\n"
                "    def speak(self):\n"
                "        return \"喵喵\"\n"
                "\n"
                "def main():\n"
                "    pets = [Dog(), Cat()]\n"
                "    for pet in pets:\n"
                "        print(pet.speak())\n")
    if kind == "stateful":
        return ("class BankAccount:\n"
                "    def __init__(self, balance=0):\n"
                "        self.balance = balance\n"
                "        self.history = []\n"
                "\n"
                "    def deposit(self, amount):\n"
                "        self.balance = self.balance + amount\n"
                "        self._record(\"存\", amount)\n"
                "        return self.balance\n"
                "\n"
                "    def withdraw(self, amount):\n"
                "        if amount > self.balance:\n"
                "            raise ValueError(\"余额不足\")\n"
                "        self.balance = self.balance - amount\n"
                "        self._record(\"取\", amount)\n"
                "        return self.balance\n"
                "\n"
                "    def _record(self, op, amount):\n"
                "        self.history.append((op, amount))\n")
    return ("class Circle:\n"
            "    def __init__(self, radius):\n"
            "        self.radius = radius\n"
            "\n"
            "    @property\n"
            "    def area(self):\n"
            "        return 3.14159 * self.radius * self.radius\n"
            "\n"
            "    @property\n"
            "    def diameter(self):\n"
            "        return self.radius * 2\n")


def gen_py_highorder(rng):
    """高阶函数与函数式：map/filter/reduce、回调、partial 柯里化。"""
    kind = rng.choice(["mapfilter", "reduce", "callback", "partial"])
    if kind == "mapfilter":
        return ("def is_positive(x):\n"
                "    return x > 0\n"
                "\n"
                "def square(x):\n"
                "    return x * x\n"
                "\n"
                "nums = [-2, 0, 3, 5, -1]\n"
                "result = list(map(square, filter(is_positive, nums)))\n")
    if kind == "reduce":
        return ("from functools import reduce\n"
                "\n"
                "def mul(a, b):\n"
                "    return a * b\n"
                "\n"
                "nums = [1, 2, 3, 4]\n"
                "product = reduce(mul, nums, 1)\n")
    if kind == "callback":
        return ("def on_success(result):\n"
                "    print(f\"成功: {result}\")\n"
                "\n"
                "def on_error(err):\n"
                "    print(f\"失败: {err}\")\n"
                "\n"
                "def run(task, ok, fail):\n"
                "    try:\n"
                "        ok(task())\n"
                "    except Exception as e:\n"
                "        fail(e)\n"
                "\n"
                "run(fetch_data, on_success, on_error)\n")
    return ("from functools import partial\n"
            "\n"
            "def power(base, exp):\n"
            "    return base ** exp\n"
            "\n"
            "square = partial(power, exp=2)\n"
            "cube = partial(power, exp=3)\n")


def gen_py_complex(rng):
    """综合性长片段：类 + 装饰器 + 方法耦合，模拟真实业务模块。"""
    return ("import time\n"
            "\n"
            "def log_calls(func):\n"
            "    def wrapper(*args, **kwargs):\n"
            "        print(f\">> {func.__name__}\")\n"
            "        return func(*args, **kwargs)\n"
            "    return wrapper\n"
            "\n"
            "class Calculator:\n"
            "    def __init__(self):\n"
            "        self.memory = 0\n"
            "\n"
            "    @log_calls\n"
            "    def add(self, a, b):\n"
            "        return a + b\n"
            "\n"
            "    @log_calls\n"
            "    def accumulate(self, value):\n"
            "        self.memory = self.add(self.memory, value)\n"
            "        return self.memory\n"
            "\n"
            "    def reset(self):\n"
            "        self.memory = 0\n"
            "\n"
            "if __name__ == \"__main__\":\n"
            "    calc = Calculator()\n"
            "    calc.accumulate(10)\n"
            "    calc.accumulate(5)\n"
            "    print(calc.memory)\n")


# ---------------------------------------------------------------------------
# 错误代码 -> 错误分析 -> 修正代码 对照语料（v1.5 新增，强化“找错/自纠正”能力）
# ---------------------------------------------------------------------------
# 防混淆设计（关键，回应“模型把正确与错误代码弄混”的担忧）：
#   1. 每条样本采用「用户：对话锚点」隔离的对照结构：
#        用户：下面这段代码有错误，请找出并修复。
#        # 错误代码：
#        <buggy>
#        AI 分析：<analysis>
#        AI 修复：
#        <correct>
#   2. 进入 debug 模式需要明确的「用户：...请找出并修复。」上下文作为边界锚点；
#      错误代码紧跟 “# 错误代码：”，修复代码紧跟 “AI 修复：”。模型学到的是
#      「在 AI 修复： 标记之后必接正确代码」的条件分布，而非把错误模式混入默认生成；
#   3. 本生成器权重仅 16（占全部生成器约 10%），主体是海量正确代码（见上方生成器），
#      因此模型在「无锚点」的纯代码前缀下默认输出正确代码，不会被污染。
DEBUG_CASES = [
    {
        "buggy": (
            "def sum_list(items):\n"
            "    for x in items:\n"
            "        total += x\n"
            "    return total\n"
        ),
        "correct": (
            "def sum_list(items):\n"
            "    total = 0\n"
            "    for x in items:\n"
            "        total += x\n"
            "    return total\n"
        ),
        "analysis": "变量 total 未初始化，循环前需先令 total = 0，否则会报 NameError。",
    },
    {
        "buggy": (
            "def sum_to(n):\n"
            "    s = 0\n"
            "    for i in range(n - 1):\n"
            "        s += i\n"
            "    return s\n"
        ),
        "correct": (
            "def sum_to(n):\n"
            "    s = 0\n"
            "    for i in range(n):\n"
            "        s += i\n"
            "    return s\n"
        ),
        "analysis": "range(n - 1) 少加了最后一个数，是差一错误，应改为 range(n)。",
    },
    {
        "buggy": (
            "def double(x):\n"
            "return x * 2\n"
        ),
        "correct": (
            "def double(x):\n"
            "    return x * 2\n"
        ),
        "analysis": "函数体必须缩进，return 前缺少 4 个空格，会触发 SyntaxError。",
    },
    {
        "buggy": (
            "def max_of(a, b):\n"
            "    if a > b:\n"
            "    return a\n"
            "    return b\n"
        ),
        "correct": (
            "def max_of(a, b):\n"
            "    if a > b:\n"
            "        return a\n"
            "    return b\n"
        ),
        "analysis": "if 分支的 return 未缩进，缺少缩进块，会触发 SyntaxError。",
    },
    {
        "buggy": (
            "def add(a, b):\n"
            "    return a - b\n"
        ),
        "correct": (
            "def add(a, b):\n"
            "    return a + b\n"
        ),
        "analysis": "此处应做加法，误写成了减法运算符。",
    },
    {
        "buggy": (
            "def find_min(arr):\n"
            "    mi = 0\n"
            "    for i in range(len(arr)):\n"
            "        if arr[i] > arr[mi]:\n"
            "            mi = i\n"
            "    return mi\n"
        ),
        "correct": (
            "def find_min(arr):\n"
            "    mi = 0\n"
            "    for i in range(len(arr)):\n"
            "        if arr[i] < arr[mi]:\n"
            "            mi = i\n"
            "    return mi\n"
        ),
        "analysis": "找最小值应使用小于号，误用大于号会变成找最大值。",
    },
    {
        "buggy": (
            "def fib(n):\n"
            "    if n == 1:\n"
            "        return 1\n"
            "    return fib(n - 1) + fib(n - 2)\n"
        ),
        "correct": (
            "def fib(n):\n"
            "    if n <= 1:\n"
            "        return n\n"
            "    return fib(n - 1) + fib(n - 2)\n"
        ),
        "analysis": "递归基例应覆盖 n=0 与 n=1，n==1 会让 fib(0) 无限递归。",
    },
    {
        "buggy": (
            "def square(x):\n"
            "    print(x * x)\n"
        ),
        "correct": (
            "def square(x):\n"
            "    return x * x\n"
        ),
        "analysis": "应当返回计算结果给调用方，而不是 print，print 返回的是 None。",
    },
    {
        "buggy": (
            "def count(items):\n"
            "    cnt = 0\n"
            "    for x in items:\n"
            "        conut += 1\n"
            "    return cnt\n"
        ),
        "correct": (
            "def count(items):\n"
            "    cnt = 0\n"
            "    for x in items:\n"
            "        cnt += 1\n"
            "    return cnt\n"
        ),
        "analysis": "循环体内把 cnt 误拼成 conut，导致 NameError，应保持一致。",
    },
    {
        "buggy": (
            "def avg(nums):\n"
            "    return sum(nums) // len(nums)\n"
        ),
        "correct": (
            "def avg(nums):\n"
            "    return sum(nums) / len(nums)\n"
        ),
        "analysis": "平均值要用普通除法 /，整除 // 会丢失小数部分得到错误整数。",
    },
    {
        "buggy": (
            "def count_char(s):\n"
            "    d = {}\n"
            "    for ch in s:\n"
            "        d[ch] = d[ch] + 1\n"
            "    return d\n"
        ),
        "correct": (
            "def count_char(s):\n"
            "    d = {}\n"
            "    for ch in s:\n"
            "        d[ch] = d.get(ch, 0) + 1\n"
            "    return d\n"
        ),
        "analysis": "首次遇到新字符时 d[ch] 不存在，应改用 d.get(ch, 0) 提供默认值。",
    },
    {
        "buggy": (
            "def last(arr):\n"
            "    return arr[len(arr)]\n"
        ),
        "correct": (
            "def last(arr):\n"
            "    return arr[len(arr) - 1]\n"
        ),
        "analysis": "列表最大下标是 len(arr) - 1，访问 len(arr) 会越界 IndexError。",
    },
    {
        "buggy": (
            "def count_down(n):\n"
            "    while n > 0:\n"
            "        print(n)\n"
            "    return 0\n"
        ),
        "correct": (
            "def count_down(n):\n"
            "    while n > 0:\n"
            "        print(n)\n"
            "        n -= 1\n"
            "    return 0\n"
        ),
        "analysis": "循环体内没有修改 n，会变成死循环，需在循环内 n -= 1。",
    },
    {
        "buggy": (
            "def factorial(n):\n"
            "    if n == 0:\n"
            "        return 1\n"
            "    return n * factorial(n)\n"
        ),
        "correct": (
            "def factorial(n):\n"
            "    if n == 0:\n"
            "        return 1\n"
            "    return n * factorial(n - 1)\n"
        ),
        "analysis": "递归调用 factorial(n) 没有减一，会无限递归，应 factorial(n - 1)。",
    },
    {
        "buggy": (
            "def both_pos(a, b):\n"
            "    if a > 0 or b > 0:\n"
            "        return True\n"
            "    return False\n"
        ),
        "correct": (
            "def both_pos(a, b):\n"
            "    if a > 0 and b > 0:\n"
            "        return True\n"
            "    return False\n"
        ),
        "analysis": "要求两个都为正数应使用 and，误用 or 会在仅一个为正时误判。",
    },
    {
        "buggy": (
            "def pairs(n):\n"
            "    for i in range(n):\n"
            "        for i in range(n):\n"
            "            print(i)\n"
        ),
        "correct": (
            "def pairs(n):\n"
            "    for i in range(n):\n"
            "        for j in range(n):\n"
            "            print(i, j)\n"
        ),
        "analysis": "内外两层循环都用了 i，内层覆盖外层，内层变量应改为 j。",
    },
    {
        "buggy": (
            "def greet(name):\n"
            '    return "你好 + name\n'
        ),
        "correct": (
            "def greet(name):\n"
            '    return "你好 " + name\n'
        ),
        "analysis": "字符串右引号缺失会触发 SyntaxError，并应使用字符串拼接连接 name。",
    },
    {
        "buggy": (
            "def near(a, b):\n"
            "    if a == b:\n"
            "        return True\n"
            "    return False\n"
        ),
        "correct": (
            "def near(a, b):\n"
            "    if abs(a - b) < 1e-9:\n"
            "        return True\n"
            "    return False\n"
        ),
        "analysis": "浮点数不应直接判等，应使用误差阈值 abs(a - b) < 1e-9 比较。",
    },
    {
        "buggy": (
            "def head(items):\n"
            "    return items[0]\n"
        ),
        "correct": (
            "def head(items):\n"
            "    if not items:\n"
            "        return None\n"
            "    return items[0]\n"
        ),
        "analysis": "空列表访问 [0] 会 IndexError，应先用 if not items 判空再返回。",
    },
    {
        "buggy": (
            "def rev(s):\n"
            "    r = ''\n"
            "    i = len(s) - 1\n"
            "    while i > 0:\n"
            "        r += s[i]\n"
            "        i -= 1\n"
            "    return r\n"
        ),
        "correct": (
            "def rev(s):\n"
            "    r = ''\n"
            "    i = len(s) - 1\n"
            "    while i >= 0:\n"
            "        r += s[i]\n"
            "        i -= 1\n"
            "    return r\n"
        ),
        "analysis": "while i > 0 漏掉了下标为 0 的字符，应改为 i >= 0。",
    },
]


def gen_py_debug(rng):
    """生成 错误代码 -> 错误分析 -> 修正代码 的对照样本（对话式强隔离，防混淆）。

    关键防混淆设计：用「用户：...请修复」作为明确边界标记。模型在训练时只在
    「用户：」对话上下文里才会进入 debug 模式；而在「无标记的纯代码前缀」
    （如 def add(a, b):）下不会误吐 debug 标记，从而避免正确/错误代码混淆。
    """
    case = rng.choice(DEBUG_CASES)
    return (
        "用户：下面这段代码有错误，请找出并修复。\n"
        "# 错误代码：\n"
        + case["buggy"]
        + "AI 分析：" + case["analysis"] + "\n"
        + "AI 修复：\n"
        + case["correct"] + "\n"
    )


GENERATORS = [
    (gen_scenic, 12), (gen_tech, 9), (gen_life, 9), (gen_poem5, 7),
    (gen_poem7, 6), (gen_dialogue, 9), (gen_fact, 7), (gen_arith, 7),
    (gen_code, 3), (gen_prose, 3),
    (gen_python, 18), (gen_py_decorator, 12), (gen_py_module, 10),
    (gen_py_oop, 9), (gen_py_highorder, 9), (gen_py_complex, 7),
    (gen_py_debug, 16),
]


def generate_corpus(n_lines: int = 90000, seed: int = 20261018) -> str:
    """生成完整语料文本（行间以换行分隔）。权重决定各风格占比。"""
    rng = random.Random(seed)
    pool, weights = zip(*GENERATORS)
    lines = []
    for _ in range(n_lines):
        g = rng.choices(pool, weights=weights)[0]
        lines.append(g(rng).strip())
    # 打乱并合并为文本流
    rng.shuffle(lines)
    return "\n".join(lines) + "\n"


if __name__ == "__main__":
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="corpus/corpus.txt")
    ap.add_argument("--lines", type=int, default=90000)
    ap.add_argument("--seed", type=int, default=20261018)
    args = ap.parse_args()
    text = generate_corpus(args.lines, args.seed)
    with open(args.out, "w", encoding="utf-8") as f:
        f.write(text)
    chars = set(text)
    print(f"语料已生成: {args.out}")
    print(f"行数: {args.lines}, 字符数: {len(text):,}, 唯一字符数: {len(chars):,}")
    # 抽样展示
    rng = random.Random(0)
    print("---- 抽样 10 行 ----")
    for line in rng.sample(text.splitlines(), 10):
        print(" ", line)
