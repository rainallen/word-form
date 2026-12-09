# 03: 题库·点选块集合与「可拼出」校验断言

**What to build:** 为第 3 步点选构造准备数据地基：按所给词**词性**分组的固定全量块集合单源导出（动词：原形 / -s / -es / -ed / -ing / to / is / am / are / was / were；形容词、副词：-er / -est / more / most / un- / im- / dis- / -ly；名词：-s / -es / 去尾变 y；代词：人称代词全表），并让校验器把关「题库每题答案都能用所给词 + 所属词性集合的块拼出」。集合是静态全量：不读题面特征、不读学生历史（防泄底纪律机械化）。本票不渲染任何 UI：拼装区在 04 票。

**Blocked by:** None (can start immediately).

**Status:** done

> Status 行补翻（2026-12-09，04 票收尾时发现 03 会话合码勾票但漏翻此行；内容以勾选与 Comments 为准）。

- [x] 块集合按词性分组、单源导出供跨层消费（壳只消费不复制）
- [x] 校验器断言：全部 50 题答案可由所给词 + 所属词性集合的块拼出（含多词答案 are playing、to catch）；拼不出的坏题被拒（专测）
- [x] 集合为静态全量：不依据题目句面特征或学生数据裁剪、排序（防泄底；由结构或专测保证）
- [x] 真实题库过校验；typecheck / test 全绿

## Comments

- 2026-12-09（agent）：已实现。数据层新模块 `src/data/tiles.ts`（纯声明，与 scope/cheat 同纪律）：`TILE_SETS` 按六词性分组的固定全量块集合，`BuildTile` 四类——后缀（附拼写路径声明 `SuffixOp`：append / drop-e / y-to-i / replace-y / double）、前缀、功能词（自成一词、点击自动带空格）、整词（全表类集合）；形容词/副词两键引用同一数组（单源）。拼装语义在 `src/engine/tilebuild.ts`：`assembleTiles`（块序列折算答案串，04 票判分复用）与 `assemblableByTiles`（宽度优先搜至多三块序列、按串去重 + 超长剪枝）；正字法合并按块声明的路径与词干词尾形状择一执行（stopped 双写、happiest/heavily 变 y 为 i、families 走 -ies 去尾变 y、fortunately 直加）。校验器新增逐题断言 `question/answer-unbuildable`（`engine/validate.ts`，词性合法且 given/answer 非空才跑，避免与 field-empty 级联）。专测 3 例（拼不出 / 词性越界拼 un- / nineth 非集合块）+ 数据锚点 7 例；全套 254 绿、tsc 无错、单文件构建通过。
- 2026-12-09（agent，与票面块清单的偏差）：验收第 2 条「全部 50 题答案可拼出」是硬约束，而票面枚举的清单按字面盖不住真实题库——已按全量口径补齐（枚举块一块未删）：①动词集合加 `dis-`（neg1：agree → disagree，票面把否定前缀只放进了形容词/副词清单，但否定前缀跨词性）；②名词集合加 `'s` / `'` 两式所有格、`of` 结构块与不规则复数全表整词块（men / children 这类词干替换拼不出词缀，与代词全表同纪律）；③数词集合 = 序数词全表（设计文档 Q5 未给数词清单；second / twelfth 无法由词缀拼出，走整词块，含 ninth/twelfth/fourth/second 等校典全表）。块数最多的是名词（13 块 + 原形）与代词（31 块），超过设计文档「10 块上下」的预期一角，换来的是断言对全库成立；04 票渲染拼装区时可按块类分组排版压一压找块成本。
- 2026-12-09（agent，code-review 后修复）：① Spec 轴——动词 `-es` 补 `y-to-i` 通路（study → studies、carry → carries 这类合法未来题原本会被误判拼不出：块在、正字法路径缺失），并加 seam 用例锁死；已知未覆盖通路（ie 结尾变 y 加 -ing、多音节重读双写）在 tilebuild 头注记，扩题被断言拦住时再补——「可拼出」断言本就是集合/规则演进的守门员。② Standards 轴——删掉零调用方的 `assembleTiles` 导出（Speculative Generality；04 票带上消费接缝时再落），拼装折算逻辑保留为模块内部 `applyTile`。

