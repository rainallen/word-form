# 10: 测验复盘讲解

**What to build:** 交卷后的教学闭环（spec 故事 44~46，v2 决策 q8）：复盘页错题**默认展开完整讲解**（判定线索 → 考点 → 形式与错因，难题带成分图解，相关速查按卷解锁内嵌）；对题收起只留对勾、可点开简版（考点 + 首条线索）；错题排在所有对题之前；讲解复盘即时给出、不另设专区。

**Blocked by:** 08, 05.

**Status:** ready-for-agent

- [x] 错题默认展开、对题默认收起；两类行都可点击切换
- [x] 错题排在所有对题之前
- [x] 完整讲解要素齐：线索清单 / 考点标签（讲解时才出现）/ 形式对比 + 错因 / hard 题图解 / 相关速查 mini
- [x] 交卷后顶栏速查表可打开全表；复盘内 mini 按题出现（测验按卷解锁语义）

## Comments


- 2026-12-06（agent）：已实现。**引擎**：`QuizSession` 增 `reviewOpen[]`（交卷时初始化为「错题展开、对题收起」）；`quizResultVm` 复盘行重排——错题排所有对题之前（稳定 sort，组内保持卷面顺序，`no` 保留卷内题号），每行带 `expanded` / `chevLabel`（'▴ 收起' / '▾ 展开' / '▾ 简版'，引擎成文）与 `detail`；新增 `QuizReviewDetailVm`：错题 `full`（线索全量 → 考点 → 形式对比 + 错因点名 → hard 题图解 → 相关速查引用）、对题 `simple`（考点 + 首条线索），错因归因复用 `gradeFill` 单源（wrong 映射 → 默认形式错），图解判别式与练习解析同款（仅 hard）。`QuizResultVm` 增 `miniNote`（'本题相关 · 交卷后按卷解锁'），`note` 换复盘形态说明（错题去向语义保留）。命令面长出 `toggleReviewItem(no)`（按卷内题号寻址；守卫：无会话 / 未交卷 / 卷外题号）。**壳**：复盘行改整行可点按钮（`data-no` + `aria-expanded`，按钮 UA 样式清零），`.rv-detail` 由 `hidden` 切显隐；结果态 `#q-body` 每次按 vm 重画（复盘切换改 vm、结果卡无输入元素——作答期仍不重建保焦点）；结果卡尾加「打开速查表（全表）」入口。**测试**：`tests/quiz.test.ts` 增 6 例（排序与默认态多种子、双向切换、守卫、完整要素两路归因、简版、成文），08 票两处行序断言按「错题排前」更新；冒烟加复盘段 8 项（默认展开、行点收起/再展开、chev 文案、考点标签、按题 mini、复盘与顶栏速查入口）。全套 172 绿、tsc 无错、构建通过、冒烟 80 项；另以真实 DOM 脚本复核混合卷排序与简版形态（对题展开仅考点 + 首条线索 + mini，无形式对比无图解）。
- 2026-12-06（agent，code-review 后修复）：双轴评审（Standards/Spec）产出并已修：① **Spec（重）**——默认错因复用练习的 `defaultFillWrong`，文案带「第 2 步 / 解析」练习语境，测验无步骤无解析（spec：测验「无提示、不判步骤」）且长句进 `nowrap` chip 会溢出。修复：`quiz.ts` 自带 `quizDefaultRule`（「对照考点「X」的变形规则没套对——线索清单就在上方，逐条核对」），wrong 映射直查（`canonicalForm` 单源）；`.et` 更名 `.err-tag` 并允许换行。② **Standards（borderline hard）**——`reviewDetailHtml` 是纯渲染函数却放 `shell.ts`（CODING_STANDARDS「测试放置」：纯渲染函数在 `components.ts` 直测）：已移入 `components.ts` 并加 4 例直测；顺带抽出 `cluesListHtml` / `cheatBtnHtml` 收拢与练习解析的逐字重复（`explainHtml` 同步改用）。③ **Standards**——壳层造默认值（`clues[0] ?? ''`、`form?.raw ?? ''`）：`QuizReviewDetailVm` 改判别联合（full 带 `clues/wrong/diagram`，simple 带 `clue`），兼消除 `form {raw,answer,wrongText}` 与行字段的 Data Clump（形式对比取行上 `raw/answer`，错因只留 `wrong {type,text}`）。④ **Spec（缺失）**——结果卡补「去看错题本」按钮（原型定稿三按钮，纯导航 `showView('view-wrongbook')`，内容 11 票落地）；错题行头补错因短标签（`row.errTag` = `wrong.type`，原型 `.et` chip 形随义变——我们数据模型的 rule 是整句，短标签放行头、全文在展开形式块）；速查按钮文案改「打开速查表（交卷后解锁）」。备案（不改）：复盘行用 `<button>` + `aria-expanded`（原型是 div，评审认定有益无害）；chev 三态由引擎跟踪而非原型的事后 DOM 推导（更干净）。评审后全套 178 绿、tsc 无错、构建通过、冒烟 83 项。
