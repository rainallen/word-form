import { createEngine } from './engine'
import { browserDeps } from './adapters/browserDeps'
import { initShell } from './ui/shell'
import './ui/shell.css'

// 生产装配：以浏览器依赖（localStorage / 系统时钟 / Math.random）构造引擎。
// 引擎引用的消费者（练习/测验/档案等视图的命令转发）随后续票接入。
createEngine(browserDeps())

initShell()
