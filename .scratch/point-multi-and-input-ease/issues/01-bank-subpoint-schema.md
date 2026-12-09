# 01: 题库·副考点 schema 与产出交叉校验断言

**What to build:** 数据层与校验器纵切：`QuestionRecord` 新增可空 `subPoints?: string[]`（**副考点**，术语见设计文档「术语」节），判分集合 = { 主考点 } ∪ 副考点——消费在 02 票，本票不动任何作答界面、判分与归因。副考点只认**产出交叉**（变化真实出现在 given → answer 差异中），靠新增的**变化签名表**（叶子考点 → 表层变化的纯声明：追加词缀 / 去尾变形 / 不规则词干对照）机械化把关；这份签名表同时是 03 票「可拼出」断言要复用的同一份词形知识，数据层纯声明、引擎消费，不重复发明。poss1（child → children's）是首个也是本期唯一标注样本；sup2 / p3 / th2 的交叉在句面、ap2 的复数在给定词（结构交叉与给定复数），一律不标。

**Blocked by:** None (can start immediately).

**Status:** done

> Status 行补翻（2026-12-09，收口核对时发现收票提交勾了六项但漏翻此行；内容以勾选与 Comments 为准）。

- [x] `src/data/types.ts`：`QuestionRecord` 增可空 `subPoints?: string[]`（注释写明判分集合口径与「仅产出交叉可标」）；`src/data/questions.ts` 仅 poss1 标 `['单复数（不规则）']`，其余 49 题不动
- [x] 变化签名表：纯声明式新模块进 `src/data/`（零逻辑，与 scope/cheat 同纪律），叶子 → given→answer 表层变化（含不规则词干对照表、`'s` 与 `'` 两式所有格、多词产出）；消费逻辑全在 `src/engine/validate.ts`
- [x] 逐题断言（新 issue 码、挂 id）：每项副考点 ∈ `pointOptions` 且 ≠ 主考点、彼此互异（∈ pointOptions 即自动保证真叶子）；主/副任一叶子在签名表无条目 → 从严拒标（专用码）——首版签名表覆盖测试足迹所需叶子（名词组、所有格两族、比较级/最高级），扩表按需
- [x] 产出交叉判据 = 两条等式同时成立：`undo{主}(answer) ≠ given`（存在主考点解释不掉的残留）**且** `undo{主}∪副考点(answer) = given`（主 + 副恰好解释全部差异）。防「词缀恰好出现」假阳性的关键在第一条：来自主考点自身变化的词缀不产生残留，标了也过不去
- [x] 坏题注入专测（`tests/bank-validate.test.ts`，按 id 定位、沿用 02 票纪律）：sup2 标「单复数（规则）」拒（结构交叉冒充——festivals 复数在句面，空格只产出 happiest）；ap2 标「单复数（规则）」拒（复数是给定的——twins' 只加撇号，undo{主} 即还原）；q1 标「单复数（不规则）」拒（families 的 -es 来自主考点自身变化）；poss1 真标注过校验
- [x] 无标注零回归：全套种子题库过校验、`npm run typecheck` / `npm test` 全绿；作答期视图模型（`PracticeQuestionVm`）不新增 subPoints 暴露——防泄底的类型形状不动，判分集合比对是 02 票在引擎内部做的事

## Comments

- **2026-12-09 · 实现完成**（分支 `point-multi-01`）：b76aeb6 落地全部六项（schema / 签名表 `src/data/point-changes.ts` / 五类断言码 / 两等式判据 / 四例坏题注入专测 / poss1 唯一标注）；双轴评审后 eb39a64 修注释落差（所有格 `'` 变体无 s 结尾前置 = 首版从严，多拒不漏放）。typecheck + 253 测试全绿。评审遗留判断：签名表两所有格叶子声明同形不抽共享常量（纯数据模块，重复即如实记录）。
