# -*- coding: utf-8 -*-
"""
CHz-TinyLM 思维链（CoT）开关（v1.7 新增）
==========================================
只做一件事：控制模型是否先输出「思考：」自我检查段，再输出「回答：」正式结果。
本模块不含任何模型逻辑，两个推理引擎（infer_numpy.py / generate.py）共用，
保证「描述=行为」一致，并可脱离权重单独测试。

协议（与 model/dataset.py 的 gen_cot 训练格式逐字一致）：

    用户：<请求>
    思考：
    <以「小纤，…」口头禅开头的自我检查过程>   ← 仅 --cot on 时出现
    回答：
    <正式结果>

  --cot on ：提示词以「思考：」结尾；生成后在第一个「回答：」处切分，
             思维链与正式结果分开呈现，绝不混排；
  --cot off：提示词直接以「回答：」结尾，只产出正式结果。

口头禅（思考段开头，训练语料 gen_cot 同款）：
  小纤，我们做得好 / 不对，小纤我们要想想 / 有点奇怪，小纤 / 小纤，我们再检查一下吧
"""
from __future__ import annotations

COT_THINK_MARK = "思考：\n"
COT_ANSWER_MARK = "回答：\n"
COT_USER_MARK = "用户："


def build_prompt(user_text: str, cot: bool = True) -> str:
    """按开关构造提示词。

    on ：用户文本后接「思考：」；off ：用户文本后接「回答：」。
    user_text 可含换行（如「请求\\n代码块」），与 gen_cot 语料格式一致。
    """
    head = COT_USER_MARK + user_text.rstrip("\n") + "\n"
    return head + (COT_THINK_MARK if cot else COT_ANSWER_MARK)


def split_cot(body: str):
    """在第一个「回答：」处切分生成结果。

    返回 (思维链 or None, 正式结果)。找不到「回答：」时思维链为 None，
    全部内容视为正式结果（退化兜底，保证不丢输出）。
    """
    i = body.find(COT_ANSWER_MARK)
    if i < 0:
        return None, body
    think = body[:i].rstrip("\n")
    answer = body[i + len(COT_ANSWER_MARK):]
    return (think or None), answer


def format_cot_display(think, answer: str) -> str:
    """把思维链与正式结果格式化为分开呈现的文本（不混排）。"""
    parts = []
    if think:
        parts.append("【思考】\n" + think)
    parts.append("【回答】\n" + answer)
    return "\n".join(parts)


def strip_prompt(full_text: str, prompt: str) -> str:
    """从完整生成文本中剥掉提示词前缀；前缀不匹配时原样返回（兜底）。"""
    if full_text.startswith(prompt):
        return full_text[len(prompt):]
    return full_text
