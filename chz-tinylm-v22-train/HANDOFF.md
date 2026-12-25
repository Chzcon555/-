# 交接说明：CHz-TinyLM v2.2 → 训练续作

> 给下一个接手的会话/同学：本文件是唯一入口，照它做就能跑。所有数字都是本机实测，不是估计。
> 目标只有一句：**把「扩参腾出来的 11.25M 容量」用数据训练成能力，同时不许把已有能力训崩。**

---

## 1. 交接的到底是什么

| 项 | 值 |
|---|---|
| 模型 | CHz-TinyLM，字符级因果语言模型（中文 + Python 代码 + 算术/问答模板） |
| 结构 | 14 层 / d_model 448 / 14 头 / **ff 2688（已扩参）** / 词表 1067 / 上下文 448 |
| 参数量 | **45,731,392**（v2.1 为 34,479,424，扩参 +32.6%，且是函数保持的） |
| 权重来源 | v2.1 原始权重 → `wsp2_expand.py` 扩参得到；本包不附 183MB 权重，6 秒可复现 |
| 训练框架 | PyTorch 2.5.1+cpu，8 核，无 GPU |
| 当前能力（基线，必须拿这个当对照） | 见 §2 |

## 2. 基线数字（改完必须和它比）

评测口径：`eval_suite.py`，域内 = 语料生成器未参与训练的种子 `777001` 重建，域外 = 6 段人工文本，上下文 448。

| 指标 | v2.1 / v2.2 扩参版权重 | 备注 |
|---|---|---|
| 域内 PPL（中文 / 诗 / 算术 / 代码 / debug） | **2.90 / 7.14 / 7.55 / 1.38 / 1.34** | 已接近记忆级，提升空间小 |
| 域外 PPL 均值（6 段） | **3894.35** | 比「1067 字均匀猜」的 1067 还差 3.6 倍 |
| 域外 top-1 | 0.1082 | 随机基线 0.0009 |
| 算术精确率 | **0/10** | 如 `3加5等于 → 103` |
| 代码首块可解析 | **0/4** | 根因是「签名重启」，不是截断 |
| 跨体裁串味率 | 46.7% | 散文写着写着滑进代码块 |

> 这两项（算术、代码）是已知天花板/已知缺陷，**本轮训练不要求修好**，见 §6。

## 3. 环境（踩坑点，先读再动手）

- **训练必须用系统 Python 3.11**：`C:\Users\user\AppData\Local\Programs\Python\Python311\python.exe`
  （已装 torch 2.5.1+cpu、numpy 1.26.4）
- 工作区 venv（`~/.workbuddy/.../envs/default`）**只有 numpy、没有 torch**。推理/评测可以用它，训练不行。
- 8 核 CPU，`--threads 8`。Windows + Git Bash：路径写 `/`，含中文的路径加引号。
- 显存无关，全在内存里跑；训练峰值内存约 3–4 GB。

## 4. 跑起来（照抄，五步）

```bash
# 4.1 还原 v2.1 原始权重：chz-tinylm-v2.1.zip 解压后是 chz-tinylm-v2.1/weights_v21/
#     （资料库里有这个包；不要用 chz-tinylm-v2.1-wsp-fixed.zip 里的 weights_v21_wsp，那是被审计否掉的旧改造）

# 4.2 扩参 → 45.73M（6 秒；输出与原模型逐位一致，最大 logit 偏差 5.7e-6）
python wsp2_source/wsp2_expand.py --weights <v2.1>/weights_v21 --out weights_v22_wide --extra 896 --verify

# 4.3 双引擎一致性校验（必须看到 [OK]，否则别训练）
cd train
python verify_pt_numpy.py --weights ../weights_v22_wide
#   期望：[cfg] d_ff(cfg)=2688 d_ff(权重)=2688
#         [load] 载入 172 个张量，跳过 0 个
#         [parity] max|Δlogit| = 5.2e-06   top-1 一致率 = 1.000

# 4.4 构建训练语料（约 4 分钟，约 45M 字符）
cd .. && bash build_corpus.sh
#   输出 data/corpus_train.txt；尾部 5% 由 train.py 自动留作验证

# 4.5 热启微调（实测 7.3 s/step；2000 步 ≈ 4 小时）
#     最省事：bash train/run_v22.sh 2000   （内含双引擎校验）
#     等价的手写命令如下：
cd train
python train.py --corpus ../data/corpus_train.txt --out ../runs/exp_v22 \
  --init-from ../weights_v22_wide/model_best.npz --vocab ../data/vocab.json \
  --steps 2000 --batch-size 8 --seq-len 128 --max-seq-len 448 \
  --d-model 448 --n-layers 14 --n-heads 14 --d-ff 2688 \
  --lr 1e-4 --warmup 100 --weight-decay 0.1 --grad-clip 1.0 \
  --eval-interval 200 --eval-iters 10 --threads 8 --seed 42 --resume
```

**两个参数不能省**：
- `--d-ff 2688`：少了它，PyTorch 的 MLP 是 4×448=1792，扩参权重里的 MLP 会因为形状不符被 `strict=False` **静默跳过**，等于从随机 MLP 开始训。
- `--resume`：中断后重跑同一条命令即可续训（沙盒/休眠会中断，这是常态）。

### 实测步速（本机，8 线程）

| 配置 | tokens/step | 秒/步 | 2000 步 | 备注 |
|---|---|---|---|---|
| batch 12 × seq 256 | 3072 | **69.5** | ≈ 38.6 h | 与 v2.1 原配方同参，但 CPU 只有 8 核 |
| batch 8 × seq 128 | 1024 | **7.3**（稳定值；首步含启动 33 s） | **≈ 4.1 h** | 推荐首跑 |
| batch 8 × seq 192 | 1536 | 约 15–20 | ≈ 9 h | 折中，未实测 |

> v2.1 当年在 32 核 EPYC 上是 5.4 s/步；本机 8 核，别拿 38 小时去硬跑同一配方。

### 步数 ≠ 训练量：先算清覆盖比例再定步数

`build_corpus.sh` 产出的 `data/corpus_train.txt` 是 **67,364,754 字符**（v1.5 基础 14.99M + 新种子 30.24M + 算术/指令 22.14M）。
每步只吃 `batch × seq` = 1024 个 token，所以：

| 步数 | 时间 | 实际看的 token | 占语料 |
|---|---|---|---|
| 500 | 1.0 h | 0.51 M | 0.8% |
| **2000** | **4.1 h** | **2.05 M** | **3.0%** |
| 8000 | 16 h | 8.2 M | 12% |
| 32,000 | ~65 h | 32.8 M | 50% |

**这是"轻量热启"，不是"训完"。** 3% 的覆盖足以让模型往新数据的方向挪一点（v2.1 当年是 6.1M token / 0.4 epoch 才有明显变化），
想要"明显变化"得 8000 步以上，建议用 `--resume` 分几个晚上跑。

想提高单位时间的覆盖比例：把语料换成 `data/corpus.txt` + `data/make_v21_data.py` 的输出（约 37M 字符），
同样 2000 步就从 3% 变成 5.5%；代价是数据多样性少一半。**优先保多样性，别为了 epoch 数字砍数据。**

## 5. 验收标准（跑完必须交这张表）

```bash
python wsp2_source/eval_suite.py --weights runs/exp_v22 --tag exp_v22 --budget full
python wsp2_source/ood_acc.py    --weights runs/exp_v22 --tag exp_v22
python wsp2_source/cmp_greedy.py --a <基线json> --b exp_v22.json
```

| 项 | 通过线 | 说明 |
|---|---|---|
| 域内 5 域 PPL | 每项 ≤ 基线 × 1.02 | 不允许"拿记忆换泛化" |
| 域外 PPL 均值 | ≤ 3894.35（未打门时） | 打门后应回到 2100 附近 |
| 代码首块可解析 | ≥ 2/4 | 若达标说明训练真的改善了代码行为 |
| 算术精确 | 不作要求 | 见 §6 |
| 串味率 | 不作硬要求，但要在报告里写 | 行为改变需用户确认 |
| 贪心指纹 | 记录即可（微调必然改） | 变了不是 bug，崩了才是 |

**不要只看 `val_ppl` 下结论**：train.py 的验证集是语料尾部 5%，而 v2.1 的增量块被 `make_v21_data.py` 故意放在文末 —— 验证集因此偏算术/指令模板，`val_ppl` 会显得很乐观。能力一律以 `eval_suite` 为准。

## 6. 已知边界（不要重复踩）

1. **算术不要指望**：字符级 34–45M 学不会进位运算（v2.1 堆了 143 万条算术语料，精确率仍 0/10）。要做就接 calculator 工具，别再加算术语料。
2. **代码 0/4 的根因是「签名重启」**：`def fib(n):` 之后模型又写一遍 `def fib(n):`，内层 def 没有函数体 → IndentationError。这属于语料/解码层问题；训练可能缓解，但别指望自然消失。
3. **不要用单段文本的 PPL 当结论**：上一版就是因为只用一段 140 字文本，把 ±5% 的噪声报成了"泛化提升 −3%"。评测必须多段/多域。
4. **不要覆盖已有单元做权重门控**：旧 WSP 包覆盖了 8 层 × 2 个已有单元，代码 PPL 从 1.31 退化到 1.59。要用门，就写进扩参腾出的空单元（`wsp2_ood.py`），或最多覆盖末层 2 个（本包做法，实测零退化）。

## 7. 训练后可选：重新打「域外保守化门」

训练会把 896 个新单元从"全零"变成"有值"，所以训练后的权重**不能再按空列找位置**。要重新打门：

```bash
python wsp2_source/wsp2_ood.py --weights runs/exp_v22 --out weights_v22_trained_gated \
    --lam 0.9 --pct 99.0 --layers 13 --allow-cannibalize
```

`--allow-cannibalize` 会挑末层最不活跃的 2 个单元覆盖（并折抵均值贡献）。这是本包验证过的唯一安全做法，**不要扩到 8 层**。

## 8. 建议的实验顺序（按预算选）

| 预算 | 命令 | 看什么 |
|---|---|---|
| 1 h | `bash train/run_v22.sh 500` | 先探方向：loss 是否稳定下降、eval 是否不炸。不值得就停 |
| 4 h | `bash train/run_v22.sh 2000` | 域内是否降、域外是否不炸 → 先要"不训崩" |
| 16 h | `bash train/run_v22.sh 8000` | 覆盖 12%，才有资格谈"能力变化" |

- `run_v22.sh` 会把 `verify_pt_numpy.py` 的校验一起跑掉；看到 `[OK] 双引擎一致` 才开始训练。
- `--resume` 已内置：中断后重跑同一条命令，从最近 checkpoint 接着跑。
- 每 200 步存一次 checkpoint，`runs/exp_v22/model_best.npz` 只保留验证损失最好的那一份。

若三次都不涨：结论就是**卡在数据不在容量**。下一步应该做数据（新文体、新代码模板、真实语料清洗），而不是继续加参数或加步数。

## 9. 文件清单

| 路径 | 作用 |
|---|---|
| `train/architecture.py` | 模型定义。**已加 `d_ff` 字段**（默认 0 = 4*d_model，向后兼容）；这是本包唯一改动的引擎代码，逐行 diff 见 `docs/引擎改动记录.md` |
| `train/train.py` | 训练循环。**已加 `--d-ff`**；支持 `--init-from` / `--resume` |
| `train/dataset.py` | 语料生成器（确定性，固定 seed 可复现） |
| `train/verify_pt_numpy.py` | 双引擎一致性校验（新增，训练前必跑） |
| `train/infer_numpy.py` `cot.py` `purify.py` | 纯 NumPy 推理引擎（含 CoT 协议与净化守卫） |
| `data/corpus.txt` | v1.5 基础语料（18.0 MB / 14,988,244 字符） |
| `data/make_v21_data.py` | 生成算术/指令/多样化增量块（**已改**：支持 `--vocab` / `--base-corpus` / `--out`） |
| `build_corpus.sh` | 一键构建 `data/corpus_train.txt`（约 67.4M 字符） |
| `train/run_v22.sh` | 推荐训练入口（内含双引擎校验 + 固定超参） |
| `wsp2_source/wsp2_expand.py` | 函数保持扩参（ff +896） |
| `wsp2_source/wsp2_ood.py` | 域外保守化门（训练后可选） |
| `wsp2_source/wsp2_fit.py` | 闭式读出拟合（负结论，留作消融） |
| `wsp2_source/eval_suite.py` | 评测套件（域内 5 域 + 域外 6 段 + 生成指标） |
| `wsp2_source/{ood_acc,cmp_greedy,make_patch}.py` | PPL/top-1 双指标、贪心指纹对比、补丁工具 |
| `patch/v21_to_v22.npz` | v2.1→v2.2 权重补丁（14.6 KB，只含被改的行列） |
| `eval/baseline_v21.json` 等 | 基线原始评测数据（对照用） |
| `docs/` | 评估报告、旧包审计、技术报告、v2.1 训练脚本参考 |

## 10. 一句话交接

**先跑 §4.3 的校验，再跑 §4.5 的 6 小时；验收只看 §5 那张表，不看 val_ppl。**

## 11. 引擎改动记录（已获批准，2026-11-22）

本包只改了一处引擎代码：**给 MLP 中间维加可选配置 `d_ff`**（`architecture.py` +11/−3 行，`train.py` +3/−1 行）。

- 不改会怎样：`load_state_dict(strict=False)` 会**静默跳过**形状不符的 MLP 权重，参数量显示 34.48M、MLP 随机初始化，而日志毫无异常。
- 不改会不会影响旧模型：不会。默认 `d_ff=0` → `4*d_model`，与改动前逐位等价；新旧 `config.json` 双向兼容。
- 验证：`verify_pt_numpy.py` 里 172/172 张量命中、`max|Δlogit|=5.2e-06`、top-1 一致率 1.000；该脚本还带 `assert cfg.d_ff == ff` 兜底。

逐行 diff、兼容性矩阵、回滚方式：见 `docs/引擎改动记录.md`。
