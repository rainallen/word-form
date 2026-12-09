# 05: 出口·题库 JSON 导出（注释模板 + schemaVersion）

**What to build:** 学情报告页的备份区旁新增「导出题库」入口：把当前生效的题库导出为 JSON 文件，带 schemaVersion 与逐字段注释模板（改题的人不需要读源码就能照着改），文件名含日期，沿现有备份导出的下载机制与命名习惯。导出内容携带副考点字段（01 票的 schema）。

**Blocked by:** 01.

**Status:** done

> Status 行补翻（2026-12-09，收口核对时发现收票提交勾了四项但漏翻此行；内容以勾选与 Comments 为准）。

- [x] 引擎命令导出题库 JSON：完整题库 + schemaVersion + 副考点字段；壳消费触发下载（沿现有导出文件视图先例）
- [x] 模板带注释与逐字段示例（在文件里改题的人无需读源码）
- [x] 入口在报告页备份区旁；原备份、报告导出语义不变
- [x] 测试断言导出结构完整：全题数、schemaVersion、副考点字段在位

## Comments

- **2026-12-09 · 实现完成**（分支 `1t05`）：7563bc4 落地全部四项（引擎命令 `exportBank()` / 新模块 `src/engine/bankio.ts` 成文 / `#rep-bank` 入口 / `tests/bank-export.test.ts` 七测）。文件形状：`{ // 注释, schemaVersion, template 逐字段示例, data{questions,cheat,scope} }`——`data` 段恰为 `validateBank` 输入形状，`//` 键只在顶层与 template 内，06 票导入端只读 `schemaVersion + data` 即可严格解析；`BANK_TEMPLATE` 钉死 `Required<QuestionRecord>`，schema 加字段时 typecheck 逼模板跟进。题库不属档案：文件名无档案名段（`题库-YYYY-MM-DD.json`，`exportFilename` 增可空 name 段），导出不写「上次备份时间」。双轴评审后 1232c8d 修两处：`//wrong` 兜底错型对齐引擎口径（实为「形式错」，非「拼写错」）、smoke 备份提醒断言改前后读值比对。typecheck + 260 单测 + 155 冒烟全绿。评审遗留判断：测试 FIELDS 清单是已知双份真相（`Record<//…>` 不强制逐字段带注，只有它在一一对应地查）——保留。
