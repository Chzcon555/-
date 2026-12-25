# -*- coding: utf-8 -*-
"""
CHz-TinyLM 推理去污染 + 思维链泄漏守卫（v1.8 新增）
==================================================
纯函数、零依赖（仅需标准库），与 NumPy / PyTorch 两个推理引擎共用，
作为生成结果的「后处理过滤器」，在不重新训练的前提下直接强化 v1.7
的两项最弱服务指标：

  1) debug 污染（contamination）：v1.7 纯代码补全时仍有 31% 概率"顺手"补出
     「用户：…请修复 / # 错误代码：/ AI 分析：/ AI 修复：/ 子任务：」展示块。
     本模块在"提示词不是 debug 请求"时，把这些展示块从续写结果中截断掉，
     让对外呈现的纯代码保持干净。

  2) CoT 泄漏（leak）：--cot off 时 v1.7 仍有 7% 概率把「思考：/ 口头禅」
     混进正式结果。本模块在 off 模式下把泄漏的思维链段截断掉。

设计原则（与项目"描述=行为"一致）：
  - 只在明确"非 debug 请求"或"cot off"时净化，绝不误伤 debug / cot-on 的合法输出；
  - 截断位置取"第一个污染锚点"，保留其之前的全部正确内容；
  - 任何函数都不动引擎底层，可作为生成后的可选开关（--purify on/off）。
"""
from __future__ import annotations

# debug 展示块锚点：出现在纯代码续写中即视为污染
DEBUG_ANCHORS = [
    "用户：下面这段代码有错误",
    "# 错误代码：",
    "# 错误：",
    "AI 分析：",
    "AI 修复：",
    "# 分析：",
    "# 正确：",
    "子任务：",
    "该请求超出本地模型能力范围",
]

# 思维链泄漏锚点：cot off 时出现在正式结果中即视为泄漏
COT_ANCHORS = [
    "思考：",
    "小纤，我们做得好",
    "不对，小纤我们要想想",
    "有点奇怪，小纤",
    "小纤，我们再检查一下吧",
]


def _first_anchor(text: str, anchors) -> int:
    """返回 text 中最早出现的锚点下标；无则返回 len(text)。"""
    cut = len(text)
    for a in anchors:
        i = text.find(a)
        if i != -1 and i < cut:
            cut = i
    return cut


def strip_debug_showcase(text: str) -> str:
    """截断第一个 debug 展示块锚点及其之后的内容，保留之前的干净代码。"""
    cut = _first_anchor(text, DEBUG_ANCHORS)
    return text[:cut].rstrip()


def strip_cot_leak(text: str) -> str:
    """截断第一个思维链泄漏锚点及其之后的内容，保留之前的正式结果。"""
    cut = _first_anchor(text, COT_ANCHORS)
    return text[:cut].rstrip()


def purify(text: str, prompt_kind: str = "code") -> str:
    """按提示词类型净化生成结果。

    prompt_kind:
      "debug"   —— debug 请求（用户：…请修复），不净化，原样返回；
      "cot_off" —— 思维链关闭，剥离泄漏的思维链段；
      "code"    —— 纯代码 / 普通补全，剥离可能混进的 debug 展示块。
    """
    if prompt_kind == "debug":
        return text
    if prompt_kind == "cot_off":
        # 修复：cot off 时思维链泄漏与 debug 展示块都属污染，二者锚点一并截断。
        # （原实现只截 COT_ANCHORS，"AI 分析：/ # 错误代码：" 等 debug 块会漏入正式结果。）
        cut = min(_first_anchor(text, COT_ANCHORS), _first_anchor(text, DEBUG_ANCHORS))
        return text[:cut].rstrip()
    # 默认 code：去 debug 污染（同时顺带去 CoT 泄漏，二者锚点不冲突）
    return strip_debug_showcase(text)


def has_debug_marker(text: str) -> bool:
    """是否仍含 debug 展示锚点（用于评测污染率）。"""
    return any(a in text for a in DEBUG_ANCHORS)


def has_cot_leak(text: str) -> bool:
    """是否仍含思维链泄漏锚点（用于评测 off 泄漏率）。"""
    return any(a in text for a in COT_ANCHORS)
