import { createEngine } from './engine'
import { browserDeps } from './adapters/browserDeps'
import { initShell } from './ui/shell'
import './ui/shell.css'

// 生产装配：以浏览器依赖（localStorage / 系统时钟 / Math.random）构造引擎，
// 壳初始化时打开应用（载入档案索引、旧键迁移判定）并落到档案选择页。
const engine = createEngine(browserDeps())

initShell(engine)
