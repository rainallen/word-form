# 03: 档案与命名空间持久化

**What to build:** 多档案闭环（spec"档案与首页"故事 1~9）：启动即档案选择页（头像+名字卡片）；新建（名字+5 色头像）/改名/删除（两次确认、至少保留一个）；点名字进入并短暂显示欢迎语；数据按档案独立命名空间写 localStorage；检测到旧单档案版本的键时自动迁入第一个档案（无则无操作）；档案管理集中在设置页（本票可为最小占位版，完整设置页在 07）。

**Blocked by:** 01.

**Status:** ready-for-agent

- [x] 两个档案各自产生数据后互不可见（命名空间隔离，注入 storage 测试）
- [x] 删除需两次确认；最后一个档案不可删并有提示
- [x] 每次加载都从档案选择页开始，不自动进入上次档案；进入时显示欢迎语
- [x] 旧键迁移后不再被读取；无旧键时行为不变
- [x] 顶栏档案 chip 可随时回到选择页
- [x] 删除 01 票遗留的 pick 屏"以占位档案进入"演示按钮——进入首页改经 `selectProfile` 命令，不得在 UI 壳绕过引擎

## Comments

- 2026-12-06（01 票 code-review 挂账）：pick 屏演示按钮（`data-view="view-home"`）是骨架期路由演示，模拟了 `selectProfile` 的效果但绕过引擎；spec 评审指出若本票忘删即成业务规则泄漏进 UI 壳的第一个点。
- 2026-12-06（agent）：已实现。引擎命令面长出 `openApp / selectProfile / createProfile / renameProfile / deleteProfile`，返回 `AppVm`（含 `ok`（false=引擎拒绝）/ 卡片列表 / 空态提示 / 当前档案 / `suggestedAv` 新建默认头像色 / `nav` 导航意图 / `notice` 提示文案——欢迎语、拒绝原因、操作结果全在引擎，壳零派生计算）。持久化：全局索引键 `wt.profiles`（ids+seq，seq 单调不复用，删除后新建不撞旧命名空间）+ 档案记录键 `wt.<id>.profile`，载荷统一 `{schemaVersion, data}` 外壳（`engine/persistence.ts`）；删除档案 = 清除 `wt.<id>.` 前缀全部键。旧键迁移在 `openApp` 引导时判定：索引键完全不存在且存在旧式 `wt.*` 键（排除 `wt.p<N>.*` 档案段形状）→ 自动建第一个档案（名"学生"）并把旧键整段搬进其命名空间、搬完即删（幂等）；索引键存在但读不出 → 视为空档案表且不写任何键（不迁移、不压实——读不出 ≠ 永久除名），此时新档案 id 从现存档案段键推断的 seq 起分配，不撞孤儿命名空间。会话当前档案绝不持久化——每次加载 `currentProfileId` 从 null 开始。`StorageAdapter` 增加 `keys()`（迁移/删除枚举需要，生产 localStorage 适配器同步实现）。UI 壳：pick 屏真实档案卡片 + 空态 + 新建入口；设置页最小档案管理卡（改名/删除/当前档案标记）；通用确认框（删除两次确认链）+ 档案编辑器弹层（名字 1~8 字 + 5 色头像，上限与色数常量单源于引擎）+ toast + Esc/点空白关闭；chip 点击回选择页；01 票演示按钮已删。引擎接缝 20 用例，全套 54 绿、tsc 无错、单文件构建通过。
- 2026-12-06（agent，code-review 后修复）：① Standards 硬违规——新建默认头像色 `length % 5` 原在壳内派生，移入引擎 vm（`suggestedAv`）；顺带单源化 `AVATAR_COLORS`/`NAME_MAX`（壳导入引擎常量）、去重 `commitProfile`/`byId`、`keysWithPrefix` 落地使用、`ProfileInput` 命名。② Spec 实错——`legacyKeys` 判定过宽（索引损坏时会把 `wt.p1.*` 误当旧键搬成 `wt.p1.p1.*` 并覆盖档案记录），修复为排除档案段形状键 + 仅索引键完全不存在才迁移；引导期索引压实（蠕变）移除——读不出的档案只在展示层跳过，不改写索引不清键。新增 5 用例锁死这些行为。
- 2026-12-06（agent，延期记录）：① **副标（sub）暂不可编辑**——spec 档案字段含"副标（如初二）"，但 v2 原型档案编辑器定稿只有名字+5 色头像（`word-trans-v2-visual.html` profile-modal），本票按原型落地；`sub` 已入数据模型并在展示层回退"学生"，编辑入口待真实需求出现时（伴随备份导入/迁移）在设置页补。② **schemaVersion 迁移链为 v1 占位**——当前无历史版本可迁，`readDoc` 对版本不符按无数据处理；v2 出现时在 `engine/persistence.ts` 的读入处接迁移链（挂点已注释标明）。
