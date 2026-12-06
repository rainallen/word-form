# 02: 种子题库与校验器

**What to build:** 数据层落地：从 v2 原型迁移种子数据（3 道练习题 + 5 道测验题、速查表 9 组、范围树 27 叶子）为独立数据模块；引擎提供**题库校验命令**，校验测试族全绿。校验器是后续扩题（12 号票）与一切抽题逻辑的守门员——标注错误是本项目最大的数据风险（见 spec Further Notes）。

**Blocked by:** 01.

**Status:** ready-for-agent

- [x] 每题 `point` ∈ 范围树叶子；`cheatRefs` 指向真实组与行号
- [x] `wrong` 映射键均不规范等于 `answer`、且互相不等；`pointOptions` 恰含正确考点 + 3 个互异干扰项
- [x] `parts` 能拼回 pre/post 文本；`diagram` 仅 `hard` 题有；`pos` ∈ 六词性
- [x] 校验作为引擎命令可独立运行，人为注入坏数据能让测试变红

## Comments

- 2026-12-06（agent）：已实现。数据层 `src/data/`（types / pos / scope / cheat / questions / index→SEED_BANK）——范围树 9 组 27 叶（叶子名全局唯一，勾选态属档案设置不进数据层）、速查表 9 组、8 题统一 QuestionRecord 形状。迁移时四处对齐（校验器把关）：①point/pointOptions 全部改用范围树叶子名（原型的「形容词比较级」「名词单复数」等不是叶子名）；②QUIZ 的 wrong 从「类型 · 规则」字符串拆为 `{type, rule}`、kp 归位叶子考点，并补齐三步作答所需 pointOptions/pointHint/icptWhy/parts；③parts 末尾成分补句末标点、逐题能拼回 pre/post；④p1 的 clues 删去原型第 3 条（UI 行为说明，非本题判定线索）。引擎命令 `engine.validateBank()`（题库经 `deps.bank` 注入，默认种子题库）：结构族（9 组 27 叶规格、叶子唯一、速查表组名与范围树组名同一套）+ 逐题族（point ∈ 叶子、pointOptions 恰 4 项含正确考点且干扰项均真叶子、wrong 键规范形且 ≠ answer 且互不碰撞、cheatRefs 组真行真、parts 拼回、diagram⟺hard 互为充要、pos ∈ 六词性、difficulty 两档、id 唯一、必填字段非空）；`canonicalForm`（判分规范化）在 `src/engine/normalize.ts`，04 号票判分直接复用。测试 `tests/bank-validate.test.ts`：2 条种子全绿基线 + 25 条注入坏数据变红用例（注入按题目 id 定位，不依赖种子排序）；全套测试绿、tsc 无错、单文件构建成立。难度配比 ≈3:7 与 27 叶全覆盖留给 12 号票（50 题时校验）。

- 2026-12-06（agent，code-review 后）：修复两轴审查发现——①坏数据注入用例从下标定位改为按 id 定位；②`scope/leaf-count` 拆为 `scope/leaf-count` / `scope/unexpected-group` / `scope/missing-group` 三码并补两条用例；③补记第 4 处迁移改动（p1 clues 删 UI 元信息条）。**给后续票的预警**：种子数据 pointOptions 的正确项恒在首位，且 v2 原型渲染不洗牌——练习/测验 UI 票渲染选项时必须洗牌（或由引擎视图模型输出随机序），否则第二步直接泄底。
