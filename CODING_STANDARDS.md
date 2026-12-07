# Coding Standards

评审与实现共用的判断题标准；完整决策见 `.scratch/word-trans-app/spec.md`（Implementation Decisions 节）。机械问题交给工具：`npm run typecheck` / `npm test` / `npm run test:smoke`。

## 分层（最高优先级）

- 一切业务逻辑在领域引擎（`src/engine`）：校验、拒绝原因、提示文案、导航意图、默认值全部出自引擎命令返回的视图模型。
- UI 壳（`src/ui`）只渲染视图模型与转发命令：零业务规则、零派生计算。静态呈现文案（按钮标签、弹层标题）可以在壳里；一切随状态变化的文案来自视图模型。
- 数据层（`src/data`）是纯数据；引擎零 DOM 依赖；外部能力（storage/clock/rng）只在构造时注入。
- 跨层共享的常量单源于引擎导出（如 `AVATAR_COLORS`、`NAME_MAX`）；壳与 HTML 只消费，不复制数值。

## 测试放置

- 引擎行为只测命令接缝：发命令，断言返回的状态/视图模型与注入 storage 的副作用；不断言内部数组顺序或私有函数。
- 讲解组件等**纯渲染函数**（`src/ui/components.ts`：数据形状 → HTML 字符串）按纯函数直测（`tests/ui-components.test.ts`）——它们零业务规则、零 DOM，且接入视图前没有命令接缝可走（05 票起的第三类被测面）；接入后的显隐等机制仍归 `test:smoke`。
- UI 壳的机制性问题由 `npm run test:smoke` 覆盖（`scripts/smoke.mjs`，先 `npm run build`；驱动系统 Edge/Chrome 对 dist 单文件产物断言）；15 票起含全流程冒烟（选档案 → 答一题含拦截 → 交小卷出复盘）与断网终验（file:// 直开单文件产物、全程零外部请求）。

## 术语纪律

写代码、测试名、提交信息同样遵守：叫「范围」不叫「过滤/筛选」；叫「档案」不叫「账号/用户」；「一轮」「近期练习」「临时范围」「相关条目」「步骤链」「错因」按 spec 的 Terms 表使用。

## UI 壳机制

- 依赖 `hidden` 属性切换显隐的元素，样式一旦设置 `display`，必须补一条 `[hidden] { display: none }` 兜底——作者样式会压过浏览器 UA 样式表的 `[hidden]`（03 票弹窗常驻 bug 的根因；`test:smoke` 有对应断言）。
- 视图切换沿用 `showView` 语义（唯一可见视图 + `body.picking` 整屏态），新视图注册进 `index.html` 的 `.view` 约定。
