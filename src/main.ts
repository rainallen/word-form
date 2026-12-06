import { createEngine } from './engine'
import { browserDeps } from './adapters/browserDeps'
import { initShell } from './ui/shell'
import './ui/shell.css'

// 生产装配：注入浏览器依赖构造引擎，UI 壳只发命令、读状态。
initShell(createEngine(browserDeps()))
