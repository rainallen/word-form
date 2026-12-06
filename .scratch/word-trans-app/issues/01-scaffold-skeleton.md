# 01: 脚手架与运行骨架

**What to build:** 工程可跑、可测、可交付的地基：Vite + TypeScript + Vitest 工程，构建产物为**单个自包含 HTML**（断网双击即开）；领域引擎骨架（构造时注入 storage/clock/rng，命令面暂空）与 UI 壳（视图路由、顶栏含速查表按钮与档案 chip 占位）。后续所有票都在这一骨架上叠加——引擎是唯一接缝，UI 壳只发命令、读视图模型。

**Blocked by:** None (can start immediately).

**Status:** ready-for-agent

- [x] Vitest 全绿，含一条"引擎以内存 storage / 固定 clock / 种子 rng 构造"的冒烟测试
- [x] 构建产物为单个自包含 HTML 文件，断网状态下双击可打开
- [x] UI 壳可在各视图间切换（tab + showView 语义），顶栏含速查表按钮与档案 chip 占位
- [x] UI 壳不含业务规则：一切状态来自引擎命令的返回

## Comments

- 2026-12-06（agent）：已实现。工程 = Vite + TS + Vitest（node 环境，测试只收 `tests/`）；`src/engine` 为唯一接缝（`createEngine(deps)`，命令面暂空、构造零副作用）；测试替身三件套（内存 storage / 固定 clock / mulberry32 种子 rng）在 `tests/helpers/doubles.ts`，其契约有独立测试；UI 壳 `src/ui/shell.ts`（tab + showView，档案选择为整屏独立态，启动即档案选择屏）+ 生产装配 `src/adapters/browserDeps.ts`；`npm run build` 产出 `dist/index.html` 单文件（JS/CSS 内联、无外链）。7 测试全绿、tsc 无错。
