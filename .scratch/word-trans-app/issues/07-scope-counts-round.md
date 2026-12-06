# 07: 范围、题数与一轮制抽题

**What to build:** 出题策略与设置页（spec 故事 31~33、56~59）：设置页两层树范围勾选（组头全选/半选、默认全部、空范围守卫提示）；练习题数档位 5/10/15/20（默认 10）、测验题数 10/15/20（默认 10）；**一轮制抽题**——"本轮已做"标记按档案记、抽题永远优先范围内未做过的、耗尽自动重置洗牌开新轮、上轮末尾做过的题排到新轮靠后；**临时范围**——错题本"只练这个考点"发起的会话级范围覆盖，横幅声明仅本次生效、不改长期范围、同样记本轮已做。

**Blocked by:** 04.

**Status:** ready-for-agent

- [x] 一轮内同题不重复（多种子不变量测试）；范围内做完自动重开新轮
- [x] 新轮前半段不含上一轮末尾做过的题（多种子不变量测试）
- [x] 抽题只出勾选叶子的题；范围清空时练习/测验给提示、不静默空转（练习侧已落地；测验入口在 08 票接 `emptyScopeNotice`）
- [x] 临时范围练习全程显示横幅，设置页长期范围不变；临时题也记"本轮已做"
- [x] 组头全选/半选/计数状态正确；题数档位修改立即生效

## Comments

- 2026-12-06（agent）：已实现。**引擎**：新增 `engine/settings.ts`（`wt.<id>.settings`：scope 叶子集 + pcount/qcount/recent；档位常量 `PRACTICE_COUNT_OPTIONS` 等单源导出，读入对未知叶子/档位外值逐字段回落默认）与 `engine/round.ts`（`wt.<id>.round`：`done` 按完成顺序追加 + `bias`）。命令面长出 `updateSettings / setScopeLeaf / setScopeGroup（组头反转：全选→全不选，否则→全选）/ selectAllScope / clearScope`，`startPractice(tempPoint?)` 重写为：范围（或临时考点）过滤 → 排除本轮已做 → 洗牌抽至 pcount；本池耗尽自动重置开新轮（notice 点名「新一轮」，重置即落盘），上轮末尾 ⌈池/2⌉ 题记为 bias、稳定排到非 bias 之后（多种子验证新轮前半段 ⌊池/2⌋ 完全避开上轮末尾）。**重置是「只清本池」**：临时考点耗尽只清该考点的已做标记，不连带重置主轮（专测覆盖）。resolve 现在先记「本轮已做」（一次过关也记、不看对错）再落错题档。`AppVm.settings`（组态 on/part/off + 计数 + 摘要行 + 空范围守卫文案）与 `PracticeSessionVm.sessionNote / tempScope`（横幅全程随会话、组末小结标题/附注入 vm）成文出自引擎。**壳**：设置页三张卡（题数档位 seg / 近期练习滑杆 / 范围树：组头 indeterminate 半选、chev 折叠为纯视图态）、练习页临时范围横幅（`[hidden]` 兜底按 CODING_STANDARDS）。**测试**：`tests/settings.test.ts`（11）+ `tests/round.test.ts`（11，含刷新模拟与多种子不变量）；旧 practice 题库补范围树后，新守卫暴露出一处潜伏的库不匹配（`newEngine(storage)` 默认库与 SOLO_BANK 对题靠旧种子掩盖，已改同库）。过程说明：设置与一轮制切片先红后绿；临时范围用例是 Green ② 落地后补写的确认（非先红）。全套 106 绿、tsc 无错、构建通过、冒烟 35 项（加设置页机制段）。

- 2026-12-06（agent，code-review 后修复）：双轴评审（Standards/Spec）产出并已修 4 处：① **Spec（中）**——组末小结附注与进度行说明丢了原型的轮制文案（spec：文案细节以 v2 原型为准）。修复：`summary.note` 补「下一组自动从本轮/这个考点没做过的题里随机抽……自动重开一轮」（临时变体同）；进度行说明加「本轮进度 X / Y」——会话携带 `roundPrior/roundTotal` 开组快照（重置后从 0 起），随组内作答推进（`sessionVm` 内 `roundPrior + clean + flawed`），临时组不显示进度。② **Standards（轻）**——`isValidRecent` 谓词去重（`validRecent` 回落与 `applyPatch` 校验此前各写一遍边界判断，现为 `value is number` 守卫共用）。③ `tests/round.test.ts` 的 `void seq` 死代码删除、补「本轮进度 0/8 → 5/8」断言。未修（判断题备案）：`startPractice` 的 tempPoint 三连分支（弱 Repeated Switches，拆路径可读性收益有限）；`(storage, profileId)` 数据团（与既有 persistence 惯例一致，跨票重构）；`ScopeGroupVm.g` 单字母（沿数据层命名）；测试 per-file helper 重复（practice.test.ts 同惯例）；smoke 设置段断言引擎成文内容（每条兼验证接线，不再加码）。评审另确认：重置在下次 startPractice 时检测而非字面「组末」——接缝可见行为等价（下一组即新轮、notice 点名、轮档重置即落盘），记录不改。评审后全套 106 绿、tsc 无错、构建+冒烟 35 项通过。
