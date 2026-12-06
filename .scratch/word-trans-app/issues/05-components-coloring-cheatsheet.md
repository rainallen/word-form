# 05: 组件纵切·成分着色与速查表

**What to build:** 可复用讲解组件的纵切落地：顶栏速查表按钮打开**全表浮层**（按词性分组的完整速查表，答题期间也只有全表、绝无"本题相关"提示）；`parts` 成分着色渲染 + 图例（只列本题出现的成分）+ 空格成分标注（如"表语位置"）；难题图解组件（主系表/主谓宾着色 + 一句判定依据）；相关条目 mini（cheatRefs 驱动，本题行 hl、同组其余行 dim）。这些组件供 06 拦截卡、10 测验复盘、15 方法页复用。

**Blocked by:** 04.

**Status:** ready-for-agent

- [x] 全表浮层可从顶栏打开，Esc / 点遮罩可关闭；内容与数据模块同源（改数据两处同步）
- [x] 着色渲染严格按 parts 数据出图，空格标出其成分位置；图例只含本题出现的成分种类
- [x] 相关条目 mini 按 cheatRefs 高亮正确行、压暗同组其余行
- [x] 答题期间打开浮层没有任何按题过滤或高亮（q6：相关只属于已答完的题）

## Comments

- 2026-12-06（agent）：已实现。`src/ui/components.ts` 落可复用纯渲染函数（数据形状 → HTML、零 DOM）：`cheatFullHtml`（全表，只吃 CHEAT）、`cheatMiniHtml`（cheatRefs 驱动，引用行 hl / 同组其余行 dim，note 可换供 10 复盘措辞）、`partsSentenceHtml` / `partsLegendHtml`（严格按 parts 出图；图例按首次出现去重、只含本题出现的成分种类；空格带成分标注与可选 answer 讲解形态）、`diagramHtml`（主系表/主谓宾着色 + 条件图例 + 一句判定依据，标题可换供 15 方法页）。顶栏速查表按钮接全表浮层（× / Esc / 点遮罩三路关闭；`.modal-backdrop[hidden]` 兜底复用既有规则）。`AppVm.cheatNote`：作答期（存在未 resolved 的练习题）提示「只有全表、不做本题相关高亮」，resolved 后回落通用句——浮层提示行随状态变化的文案出自引擎。测试：`tests/ui-components.test.ts` 纯函数映射断言（18 例）、practice 增 cheatNote 三态、smoke 增浮层开关与「作答期无高亮行」断言（33 项）。全套 105 绿、tsc 无错、构建 + 冒烟通过。
- 2026-12-06（agent，code-review 后修复）：双轴评审（Standards/Spec）产出并已修：① CODING_STANDARDS「测试放置」回写纯渲染函数直测这一第三类被测面（评审指出标准源与现实脱节）；② 去重：`cheatCardHtml` 收拢全表与 mini 的卡片外壳、`PART_ROLES` 合并名称/色卡两张平行表、CSS 合并 `.pc-legend`≡`.dg-legend` 与成分下标定位规则、壳层弹层关闭机制收拢为 `MODAL_IDS` 循环（新弹层一行注册即得遮罩 + Esc 两路关闭）；③ 测试收紧：全表断言从裸子串 `dim`/`hl ` 改为 `<tr class=` 形状（避免线索文本误红）。备案（判断题，不改）：**作答态判定与原型有意不同**——原型按当前视图（curView）判「答题期间」，本仓按引擎会话态判（视图路由是壳层导航、引擎不跟踪当前视图）；题开着时无论从哪个页开浮层，提示与「只有全表」的保证都一致。着色块含句末标点沿仓库数据约定（parts 逐字拼回 pre/post，校验器把关），与原型视觉略异不算 bug。供 06 注意：`diagramHtml` 渲染答案且 `why` 不转义（沿 icptWhy 作者 HTML 先例），只能在解析态出现；mini 的测验措辞「交卷后按题解锁」届时应来自视图模型。
