/**
 * UI 壳冒烟（03 票弹窗 bug 后沉淀；15 票在此之上加全流程冒烟）。
 *
 * 用法：npm run build && npm run test:smoke
 * 前置：本机装有 Edge 或 Chrome（playwright-core 经 channel 驱动系统浏览器，不下载浏览器）。
 *
 * 断言的是壳层机制，不承接业务断言（那是引擎测试的职责）：
 * 加载即选择页、全部弹层加载时不可见（display 压过 [hidden] 的 bug 类）、
 * 建档后编辑器关闭、取消/Esc 关闭、进入档案显示欢迎语、chip 回选择页、重载仍从选择页开始。
 */
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { chromium } from 'playwright-core'

const DIST = resolve(process.cwd(), 'dist/index.html')
if (!existsSync(DIST)) {
  console.error('[smoke] 缺少 dist/index.html —— 先运行 npm run build')
  process.exit(1)
}

/** 最小静态服务：单文件产物，任意路径都回 HTML（含 favicon 请求，200 即无声） */
const html = await readFile(DIST, 'utf8')
const server = createServer((_req, res) => {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
  res.end(html)
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const BASE = `http://127.0.0.1:${server.address().port}`

/** 依次尝试系统 Edge / Chrome，最后退回 playwright 自带浏览器查找路径 */
async function launch() {
  for (const channel of ['msedge', 'chrome']) {
    try {
      return await chromium.launch({ channel, headless: true })
    } catch {
      /* 试下一个 */
    }
  }
  console.error('[smoke] 未找到 Edge/Chrome：请安装其一后重试')
  process.exit(1)
}

const browser = await launch()
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
const consoleErrors = []
page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e}`))
page.on('console', (m) => {
  if (m.type() === 'error') consoleErrors.push(`console: ${m.text()}`)
})

let passed = 0
const failures = []
async function check(label, cond) {
  if (cond) {
    passed++
    console.log(`[smoke] ✓ ${label}`)
  } else {
    failures.push(label)
    console.error(`[smoke] ✗ ${label}`)
  }
}

try {
  await page.goto(BASE, { waitUntil: 'load' })

  // 1. 加载即档案选择页，主区视图隐藏
  await check('加载落在档案选择页', await page.isVisible('#view-pick'))
  await check('首页在加载时隐藏', !(await page.isVisible('#view-home')))

  // 2. 全部弹层加载时不可见（03 票 bug 类：作者 display 压过 [hidden]）
  const modalsHiddenAtLoad = await page.evaluate(() =>
    Array.from(document.querySelectorAll('.modal-backdrop')).every(
      (m) => m.hidden && getComputedStyle(m).display === 'none',
    ),
  )
  await check('全部弹层加载时不可见', modalsHiddenAtLoad)

  // 3. 新建档案 → 编辑器弹出 → 创建 → 关闭 + 卡片 + toast
  await page.click('#pick-new')
  await check('新建时编辑器弹出', await page.isVisible('#profile-modal'))
  await page.fill('#pm-name', '小林')
  await page.click('#pm-ok')
  await page.waitForTimeout(200)
  await check('创建后编辑器关闭', !(await page.isVisible('#profile-modal')))
  await check('档案卡片出现', await page.isVisible('.profile-card:has-text("小林")'))
  await check('创建成功 toast', await page.isVisible('#toast:has-text("已创建档案")'))

  // 4. 重开编辑器 → 取消 / Esc 都能关闭
  await page.click('#pick-new')
  await page.click('#pm-cancel')
  await check('取消能关闭编辑器', !(await page.isVisible('#profile-modal')))
  await page.click('#pick-new')
  await page.press('#pm-name', 'Escape')
  await check('Esc 能关闭编辑器', !(await page.isVisible('#profile-modal')))

  // 5. 点卡片进入档案 → 首页 + 欢迎语；chip 回选择页
  await page.click('.profile-card')
  await page.waitForTimeout(200)
  await check('进入档案后到首页', await page.isVisible('#view-home'))
  await check('欢迎语出现', await page.isVisible('#toast:has-text("欢迎回来")'))
  await page.click('#chip')
  await check('chip 回到选择页', await page.isVisible('#view-pick'))

  // 6. 重载：仍从选择页开始（不自动进入上次档案），档案数据仍在
  await page.reload({ waitUntil: 'load' })
  await check('重载仍从选择页开始', await page.isVisible('#view-pick'))
  await check('重载后档案仍在', await page.isVisible('.profile-card:has-text("小林")'))

  await check('无 console/page 错误', consoleErrors.length === 0)
} catch (e) {
  failures.push(`异常中断: ${e}`)
} finally {
  if (failures.length > 0) {
    const shot = join(tmpdir(), 'word-form-smoke-failure.png')
    await page.screenshot({ path: shot, fullPage: true }).catch(() => {})
    console.error(`[smoke] 失败现场截图: ${shot}`)
  }
  await browser.close()
  server.close()
}

console.log(`[smoke] ${passed} 通过 / ${failures.length} 失败`)
process.exit(failures.length > 0 ? 1 : 0)
