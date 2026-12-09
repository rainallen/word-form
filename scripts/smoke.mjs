/**
 * UI 壳冒烟（03 票弹窗 bug 后沉淀；04 票加练习三步闭环；07 票加设置页范围树与档位；08 票加测验闭环；11 票加错题本机制；13 票加首页摘要与大入口；14 票加报告与数据出口；15 票加方法页、首访引导、全流程含拦截与断网终验；point-multi 02 票加第 2 步多选确定与拦截/重交两路径；point-multi 04 票加第 3 步拼装区与拼错/拼对两路径）。
 *
 * 用法：npm run build && npm run test:smoke
 * 前置：本机装有 Edge 或 Chrome（playwright-core 经 channel 驱动系统浏览器，不下载浏览器）。
 *
 * 断言的是壳层机制，不承接业务断言（那是引擎测试的职责）：
 * 加载即选择页、全部弹层加载时不可见（display 压过 [hidden] 的 bug 类）、
 * 建档后编辑器关闭、取消/Esc 关闭、进入档案显示欢迎语、chip 回选择页、重载仍从选择页开始；
 * 练习闭环靠「点到对为止」驱动（不预知题目——正确项的判定在引擎，壳不泄底）；
 * 设置页断言范围树组态（半选/全选/清空守卫）与档位按钮机制。
 * 全流程含拦截：第 1 步先点「数词」（题库最稀有的词性，4/50）再逐个点到推进——
 * 首点即正确的概率 8%，连败四题 < 0.005%，未拦到就答下一题再试（最多四题）。
 * 断网终验（15 票）：file:// 直开 dist 单文件产物走核心全流程，全程追踪请求——
 * 不得出现任何非 file: 请求（等价于「断网双击走通全流程」的可自动判定）。
 */
import { createServer } from 'node:http'
import { readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'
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
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, acceptDownloads: true })

// 14 票导入恢复用的手工备份（范围只留「比较级」——导入后设置页摘要应变为 1 / 27）
const backupPath = join(tmpdir(), 'word-form-smoke-backup.json')
await writeFile(
  backupPath,
  JSON.stringify({
    schemaVersion: 1,
    data: {
      profile: { name: '小林', sub: '', av: 0 },
      settings: { scope: ['比较级'], pcount: 10, qcount: 10, recent: 3 },
      records: { causes: { 词性判错: 0, 考点判错: 0, 形式错: 0, 拼写错: 0 }, wrongbook: [], redo: [] },
      round: { done: [], bias: [] },
      recent: { ever: [], groups: [] },
    },
  }),
  'utf8',
)

// 06 票题库导入用的两份文件：坏题库（范围树整段缺失 → 结构性阻断）与
// 好题库（2 题的个人小题库：题级断言全过，题数 / 配比 / 覆盖全套降为形态提示——不阻断）
const badBankPath = join(tmpdir(), 'word-form-smoke-bank-bad.json')
await writeFile(
  badBankPath,
  JSON.stringify({ schemaVersion: 1, data: { questions: [], cheat: [], scope: [] } }),
  'utf8',
)
const goodBankPath = join(tmpdir(), 'word-form-smoke-bank-good.json')
await writeFile(
  goodBankPath,
  JSON.stringify({
    schemaVersion: 1,
    data: {
      scope: [
        { g: '形容词', leaves: ['比较级', '最高级', '形容词变副词', '系动词后接形容词'] },
        { g: '副词', leaves: ['修饰实义动词', '修饰整句'] },
        { g: '名词', leaves: ['单复数（规则）', '单复数（不规则）', '不可数名词', "所有格 · 's/of"] },
        { g: '动词', leaves: ['一般现在时（三单）', '一般过去时', '现在进行时', '情态动词后接原形'] },
        { g: '代词', leaves: ['主格 / 宾格', '形容词性物主', '名词性物主', '反身代词'] },
        { g: '数词', leaves: ['基数词变序数词', 'the + 序数词表"第几"'] },
        { g: '所有格', leaves: ["'s 所有格", 'of 结构'] },
        { g: '否定前缀', leaves: ['un- / in- / dis-', 'im-（p / b / m 开头）'] },
        { g: '非谓语', leaves: ['动名词作宾语', '表目的 to do', '介词后 doing'] },
      ],
      cheat: [
        { g: '形容词', rows: [['句中出现 than / much / even', '往往是比较级信号']] },
        { g: '数词', rows: [['nine → ninth', '基数词变序数词（去 e 加 th）']] },
      ],
      questions: [
        {
          id: 'smoke1',
          pre: 'Tom is ',
          post: ' than Mike.',
          given: 'tall',
          pos: '形容词',
          point: '比较级',
          pointOptions: ['比较级', '最高级', '形容词变副词', '系动词后接形容词'],
          pointHint: '句里有 than，两个人比着说。',
          icptWhy:
            '空格在 <b>is</b> 后面充当<b>表语</b>，后面还连着 than——想想：能被 very 修饰、又表示两个人谁更怎样的，是什么词性的词？',
          answer: 'taller',
          wrong: {},
          clues: ['句中有 than——比较级信号词', 'tall 是单音节词，比较级直接加 -er'],
          cheatRefs: [{ g: '形容词', rows: [0] }],
          parts: [
            { t: 'Tom', c: 'subj' },
            { t: 'is', c: 'pred' },
            { blank: true, label: '表语位置' },
            { t: 'than Mike.', c: 'adv' },
          ],
          hard: false,
          difficulty: '基础',
        },
        {
          id: 'smoke2',
          pre: 'Today is her ',
          post: ' birthday.',
          given: 'nine',
          pos: '数词',
          point: '基数词变序数词',
          pointOptions: ['基数词变序数词', 'the + 序数词表"第几"', '主格 / 宾格', '修饰实义动词'],
          pointHint: 'her 后面说的是第几个生日。',
          icptWhy:
            '空格贴在名词 <b>birthday</b> 前面、跟在 her 后面，说的是"第几个生日"——想想：能放在物主词后面表示"第几"的，是什么词性的词？',
          answer: 'ninth',
          wrong: {},
          clues: ['nine 变序数词 ninth（去 e 加 th）'],
          cheatRefs: [{ g: '数词', rows: [0] }],
          parts: [
            { t: 'Today', c: 'subj' },
            { t: 'is', c: 'pred' },
            { t: 'her', c: 'attrib' },
            { blank: true, label: '定语位置' },
            { t: 'birthday.', c: 'obj' },
          ],
          hard: false,
          difficulty: '中考',
        },
      ],
    },
  }),
  'utf8',
)
const consoleErrors = []
page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e}`))
page.on('console', (m) => {
  if (m.type() === 'error') consoleErrors.push(`console: ${m.text()}`)
})

let passed = 0
const failures = []
const toSec = (t) => {
  const [m, s] = String(t).split(':').map(Number)
  return m * 60 + s
}
async function check(label, cond) {
  if (cond) {
    passed++
    console.log(`[smoke] ✓ ${label}`)
  } else {
    failures.push(label)
    console.error(`[smoke] ✗ ${label}`)
  }
}

/**
 * 拦截卡出现时核验其内部结构（06 票机制：成分着色句 + 查全表入口）。
 * 必须在拦到的**当下**核验——下一题整卡重画，DOM 里就没有这张拦截卡了。
 * 每段（HTTP / 断网）只报一次（seen.icptChecked）；返回本次是否见到拦截卡。
 */
async function noteIntercept(target, seen) {
  const hit = await target.isVisible('#p-body .icpt')
  if (hit && !seen.icptChecked) {
    seen.icptChecked = true
    await check(
      '拦截卡带成分着色句与查全表入口',
      (await target.locator('#p-body .icpt .sentence.parts .pc').count()) > 0 &&
        (await target.locator('#p-body .icpt [data-cheat]').count()) > 0,
    )
  }
  return hit
}

/**
 * 第 2 步多选驱动（02 票 point-multi）：全选 →「确定」必被拦（判分集合至多 2 项，全选 4 项
 * 必含未标注项）→ 按 missed 标记取消错项（标记不随取消消失，按位置逐个点）→ 再「确定」通过。
 * 不预知题目也确定性走通「拦截 → 改选重交」两条路径；返回是否见到文字线索与错项数。
 */
async function completeStep2(target) {
  const opts = target.locator('#p-body .opt[data-point]')
  const n = await opts.count()
  for (let i = 0; i < n; i++) await opts.nth(i).click()
  await target.click('#p-confirm')
  const hadHint = await target.isVisible('#p-body .hint') // 拦截路径：被拦提交出文字线索
  const missedN = await target.locator('#p-body .opt.missed').count()
  for (let i = 0; i < n; i++) {
    if (await opts.nth(i).evaluate((el) => el.classList.contains('missed'))) await opts.nth(i).click()
  }
  await target.click('#p-confirm') // 改选重交：剩余选中 = 判分集合，含主考点 → 通过
  return { hadHint, missedN }
}

/**
 * 第 1 步驱动（不预知题目）：先点「数词」——题库最稀有的词性（4/50），首点即拦截概率 ~92%；
 * 未拦到（该题恰好考数词）就逐个点到推进。返回是否见过拦截卡。
 */
async function completeStep1(target, seen) {
  let saw = false
  await target.locator('#p-body .chip[data-pos]:not([disabled])').last().click()
  if (await noteIntercept(target, seen)) saw = true
  for (let i = 0; i < 6 && !(await target.isVisible('#p-body .optlist')); i++) {
    await target.locator('#p-body .chip[data-pos]:not([disabled])').first().click()
    if (await noteIntercept(target, seen)) saw = true
  }
  return saw
}

/**
 * 完整答完当前练习题（不预知题目：点到对为止 → 判错 → 直接看解析），返回是否见过拦截卡。
 */
async function completePracticeQuestion(target, seen) {
  const saw = await completeStep1(target, seen)
  // 第 2 步：多选 + 确定两段式（拦截 → 改选重交通过）
  await completeStep2(target)
  // 第 3 步：判错（zzz 必错）→ 直接看解析（本题 resolved）
  await target.fill('#p-fill', 'zzz')
  await target.click('#p-submit')
  await target.click('#p-reveal')
  return saw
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

  // 3.5 首访引导（15 票）：创建第一个档案后出现一次；跳过后关闭
  await check('首访创建第一个档案后出现方法页引导', await page.isVisible('#onboard-modal'))
  await check('引导弹窗带方法页说明文案', await page.isVisible('#ob-body:has-text("步骤链")'))
  await page.click('#ob-skip')
  await check('跳过后引导弹窗关闭', !(await page.isVisible('#onboard-modal')))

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

  // 5.5 首页首日空态（13 票）：空态行 + 常驻三块，今日两块不出现；说明卡与小入口齐备
  await check('首日空态行出现（今天还没练）', await page.isVisible('#home-today-empty:has-text("今天还没练，来 10 题？")'))
  await check('空态只有常驻三块（不出空仪表）', (await page.locator('#home-tiles .tile').count()) === 3)
  await check('空态不出今日练/正确率块', !(await page.isVisible('#home-tiles .tile .t-label:has-text("今日练")')))
  await check('头部标签点名档案', await page.isVisible('#home-title-tag:has-text("小林")'))
  await check('出题说明卡练习行（一轮制）', await page.isVisible('#home-algo-practice:has-text("本轮已做")'))
  await check('出题说明卡测验行（近期跟随，N=设置值）', await page.isVisible('#home-algo-quiz:has-text("最近 3 次")'))
  await check('练习大入口副注带题数', await page.isVisible('#home-practice-note:has-text("10 题")'))
  await check('测验大入口副注带题数', await page.isVisible('#home-quiz-note:has-text("10 题")'))
  await check('四个小入口齐备（方法/错题本/学情报告/设置）', (await page.locator('.home-small [data-view]').count()) === 4)
  await check('首日错题本小入口无 badge', !(await page.isVisible('#home-wb-badge')))
  await page.click('#chip')
  await check('chip 回到选择页', await page.isVisible('#view-pick'))

  // 6. 速查表全表浮层（05 票）：顶栏打开 → 全表无按题高亮 → Esc / 点遮罩关闭
  await page.click('.profile-card') // 重新进入档案
  await page.waitForTimeout(200)
  await page.click('#btn-cheat-top')
  await check('顶栏速查表按钮打开浮层', await page.isVisible('#cheat-modal'))
  await check('浮层为全表：速查分组卡出现', await page.isVisible('#cheat-modal .cheat-g:has-text("形容词")'))
  await check('浮层无任何按题高亮行', (await page.locator('#cheat-modal tr.hl').count()) === 0)
  await page.keyboard.press('Escape')
  await check('Esc 关闭浮层', !(await page.isVisible('#cheat-modal')))
  await page.click('#btn-cheat-top')
  await page.click('#cheat-modal', { position: { x: 8, y: 8 } }) // 点在遮罩上（弹体居中，左上角是遮罩）
  await check('点遮罩关闭浮层', !(await page.isVisible('#cheat-modal')))

  // 7. 练习三步闭环（04 票）：开始 → 判词性 → 选考点 → 判错 → 看解析 → 下一题
  await page.click('[data-view="view-practice"]')
  await check('练习页显示开始入口', await page.isVisible('#p-start'))
  await page.click('#p-start')
  await check('题卡出现（三步引导）', await page.isVisible('#p-body .q-card'))
  await check('作答期不出现考点标签', !(await page.isVisible('#p-body .tag.kp')))

  // 7.1 「标成分」开关（06 票）：即时切换着色句 / 图例，收起回到普通挖空句
  await page.click('#p-mark')
  await check(
    '标成分后出着色句与成分图例',
    (await page.isVisible('#p-body .sentence.parts')) && (await page.isVisible('#p-body .pc-legend')),
  )
  await check('标成分 toast 说明只标成分', await page.isVisible('#toast:has-text("只标成分")'))
  await page.click('#p-mark')
  await check('收起成分回到普通挖空句', !(await page.isVisible('#p-body .sentence.parts')))

  // 7.5 作答期打开浮层仍只有全表、无「本题相关」高亮（q6）
  await page.click('#btn-cheat-top')
  await check('作答期浮层仍无高亮行', (await page.locator('#cheat-modal tr.hl').count()) === 0)
  await page.keyboard.press('Escape')
  await check('作答期 Esc 关闭浮层', !(await page.isVisible('#cheat-modal')))

  // 第 1 步：点词性 chip 直到推进（错选出拦截卡并禁用该 chip；对选收敛进第 2 步）
  const seenHttp = { icptChecked: false }
  let sawIntercept = await completeStep1(page, seenHttp)
  await check('第 1 步过后第 2 步考点选项出现', await page.isVisible('#p-body .optlist'))
  await check('已完成第 1 步收敛为一行小结', await page.isVisible('#p-body .step-line'))

  // 第 2 步（02 票多选形态）：chips 可增减、「确定」提交；断言拦截与通过两条路径
  await check('第 2 步多选形态：确定按钮出现', await page.isVisible('#p-confirm'))
  const step2 = await completeStep2(page)
  await check('多选拦截路径：全选确定后被拦（文字线索 + 错项标记）', step2.hadHint && step2.missedN >= 2)
  await check('取消错项改选重交通过（填空输入出现）', await page.isVisible('#p-fill'))

  // 第 3 步拼装区（04 票）：块按所给词词性全量出、与打字框并存；驱动「拼错提交可见归因」与退格/清空机制
  await check(
    '第 3 步拼装区出现（按词性全量块 + ⌫/清空）',
    (await page.isVisible('#p-body .build-zone')) && (await page.locator('#p-body .bt[data-tile]').count()) > 3,
  )
  await check('拼装块无答案高亮形态（防泄底）', (await page.locator('#p-body .bt.picked, #p-body .bt.hl').count()) === 0)
  await page.locator('#p-body .bt[data-tile]:not([disabled])').first().click() // 原形块（居首，恒可点）
  await page.locator('#p-body .bt-func:not([disabled]), #p-body .bt-word:not([disabled])').nth(1).click() // 再点一个功能词/整词块
  const builtVal = await page.inputValue('#p-fill')
  await check('点块折算进输入框，多词块自动带空格', builtVal.includes(' ') && builtVal.trim().length > 0)
  await page.click('#p-submit')
  await check('拼错的串提交可见归因（判错横幅）', await page.isVisible('#p-body .banner.bad'))
  await page.click('#p-back') // ⌫ 退格删末块
  await check('⌫ 退格删末块（输入框随之收敛为单块）', !(await page.inputValue('#p-fill')).includes(' '))
  await page.click('#p-clear') // 清空重拼
  await check('清空后输入框为空（草稿一并清）', (await page.inputValue('#p-fill')) === '')

  // 第 3 步：先判错（zzz 必错），再走「直接看解析」
  await page.fill('#p-fill', 'zzz')
  await page.click('#p-submit')
  await check('判错横幅出现', await page.isVisible('#p-body .banner.bad'))
  await check('再试一次 / 看解析出口出现', (await page.isVisible('#p-retry')) && (await page.isVisible('#p-reveal')))
  await page.click('#p-reveal')
  await check('解析出现并点名考点（讲解时才留）', await page.isVisible('#p-body .tag.kp'))
  const blankText = (await page.textContent('#p-body .blank')) ?? ''
  await check('解析后空格展示正确形式', blankText.trim().length > 0)
  // 解析组装（06 票）：档位标签 + 相关速查 mini（hl 行，答完即解锁）+ 打开速查表入口
  // 档位标签两态：图解档渲染 .tag.hard、线索档渲染 .tag.neutral（抽到哪档由浏览器 rng 定，两态都合法）
  await check(
    '解析带档位标签（图解/线索档）',
    (await page.isVisible('#p-body .explain .tag.hard:has-text("图解档")')) ||
      (await page.isVisible('#p-body .explain .tag.neutral:has-text("线索档")')),
  )
  await check('解析内嵌相关速查 mini 且引用行高亮', (await page.locator('#p-body .cheat-mini tr.hl').count()) > 0)
  await page.click('#p-body .explain [data-cheat]')
  await check('解析里的打开速查表按钮开全表浮层', await page.isVisible('#cheat-modal'))
  await page.keyboard.press('Escape')
  await check('Esc 关闭浮层回到解析', !(await page.isVisible('#cheat-modal')))
  await page.click('#p-next')
  await check('推进到下一题', await page.isVisible('#p-body .q-meta:has-text("第 2 题")'))

  // 7.9 全流程要「答一题含拦截」：首题没拦到（首点恰为正确词性）就答下一题再试（最多四题）
  let practiceDone = 1 // 今日练动态计数：第 7 段已答完 1 题，重试每答一题 +1（8.8 首页断言按此核对）
  for (let extra = 0; extra < 3 && !sawIntercept; extra++) {
    sawIntercept = (await completePracticeQuestion(page, seenHttp)) || sawIntercept
    practiceDone += 1
    if (!sawIntercept && extra < 2) await page.click('#p-next')
  }
  await check('完整答完练习题且见过拦截卡（词性拦截）', sawIntercept)

  // 8. 设置页机制（07 票）：范围树默认全部、组头半选、清空守卫提示、档位按钮
  await page.click('[data-view="view-settings"]')
  await check('设置页范围摘要默认全部', await page.isVisible('#scope-summary:has-text("27 / 27 个考点")'))
  const firstLeaf = page.locator('#scope-tree .leaf input').first()
  await firstLeaf.uncheck()
  await check('取消一个叶子后摘要递减', await page.isVisible('#scope-summary:has-text("26 / 27 个考点")'))
  const firstGroupChk = page.locator('#scope-tree .gchk').first()
  await check('组头转半选（indeterminate）', await firstGroupChk.evaluate((el) => el.indeterminate))
  await firstGroupChk.click() // 半选 → 全选（反转规则在引擎）
  await check('组头点回全选', await firstGroupChk.evaluate((el) => el.checked && !el.indeterminate))
  await page.click('#scope-none')
  await check('全不选出现空范围守卫提示', await page.isVisible('#scope-empty'))
  await check('空范围摘要为 0', await page.isVisible('#scope-summary:has-text("0 / 27 个考点")'))
  await page.click('#scope-all')
  await check('全选恢复 27 / 27', await page.isVisible('#scope-summary:has-text("27 / 27 个考点")'))
  await page.click('#set-pcount .seg-btn[data-v="5"]')
  await check('练习题数档位选中 5', await page.isVisible('#set-pcount .seg-btn.on[data-v="5"]'))
  await check('档位保存提示出现', await page.isVisible('#toast:has-text("已保存")'))

  // 8.4 拼装通过路径（04 票）：范围清空后只勾「不可数名词」——该考点唯一题 unc1（sugar → sugar，
  //     答案即所给词原形）→ 第 3 步只点原形块提交即正确答案，确定性驱动「点选拼出正确答案提交通过」。
  //     7.9 段的练习会话还挂着（未推进），重进档案作废后再开新组，新范围才生效
  await page.click('#scope-none')
  // 名词组默认收起（范围树只展开第 0 组）：先展开再勾叶子，否则 input 不可见。
  // 按组头精确过滤——子串会撞「人称代词 / 动名词」的叶子
  await page
    .locator('#scope-tree .tree-group')
    .filter({ has: page.locator('.glabel b', { hasText: '名词' }) })
    .locator('.chev')
    .click()
  await page.locator('#scope-tree .leaf input[data-leaf="不可数名词"]').check()
  await page.click('#chip')
  await page.click('.profile-card')
  await page.waitForTimeout(200)
  await page.click('[data-view="view-practice"]')
  await page.click('#p-start')
  await completeStep1(page, { icptChecked: true }) // 第 1 步点到推进（拦截核验已在第 7 段做过）
  await completeStep2(page) // 第 2 步多选两段式
  await page.locator('#p-body .bt[data-tile]:not([disabled])').first().click() // 原形块（居首）= 本题正确答案
  await page.click('#p-submit')
  await check('点选拼出正确答案提交通过（解析出现）', await page.isVisible('#p-body .explain .tag.kp'))
  practiceDone += 1 // 今日练动态计数：本节又答完一题（8.8 首页断言按此核对）
  await page.click('[data-view="view-settings"]') // 恢复全范围，后续测验组卷不受影响
  await page.click('#scope-all')
  await check('全选恢复 27 / 27', await page.isVisible('#scope-summary:has-text("27 / 27 个考点")'))

  // 8.5 测验闭环（08 票）：锁定 → 实时已答 → 门禁 → 计时起停/冻结 → 交卷出分 → 解锁
  await page.click('[data-view="view-quiz"]')
  await check('测验页显示开始入口', await page.isVisible('#q-start'))
  await check('开考前速查表按钮可点', !(await page.locator('#btn-cheat-top').isDisabled()))
  await page.click('#q-start')
  await check('卷面题卡出现（连续作答）', await page.isVisible('#q-body .quiz-card'))
  await check('作答期无考点标签', !(await page.isVisible('#q-body .tag.kp')))
  await check('测验卷面无拼装区（纯打字不变）', (await page.locator('#q-body .build-zone, #q-body .bt[data-tile]').count()) === 0)
  await check('测验中速查表按钮置灰', await page.locator('#btn-cheat-top').isDisabled())
  await check('锁定标签可见', await page.isVisible('#q-lock:has-text("锁定")'))
  await check('建议用时提示出现', await page.isVisible('#q-suggest:has-text("建议用时")'))
  await check('计时器走动', await page
    .waitForFunction(() => document.getElementById('q-timer')?.textContent !== '00:00', null, { timeout: 4000 })
    .then(() => true, () => false))
  await check('未答完交卷禁用', await page.locator('#q-submit').isDisabled())
  await check('差额说明出现', await page.isVisible('#q-submit-note:has-text("还差")'))

  const fills = page.locator('.fill-inline')
  const quizN = await fills.count()
  await fills.nth(0).fill('zzz')
  await check('答题卡格子点亮', await page.isVisible('#q-sheet .cell.answered'))
  await check('已答计数实时推进', await page.isVisible('#q-answered:has-text("已答 1 /")'))
  for (let i = 1; i < quizN; i++) await fills.nth(i).fill('zzz')
  await check('答完全部后交卷解锁', !(await page.locator('#q-submit').isDisabled()))
  await check('答完说明切换', await page.isVisible('#q-submit-note:has-text("可以交卷")'))

  // 计时按引擎起点连续累计：离开视图期间不暂停、回视图后不回退（考试语义）
  await page.click('[data-view="view-home"]')
  const beforeLeave = toSec(await page.textContent('#q-timer'))
  await page.waitForTimeout(1300)
  await page.click('[data-view="view-quiz"]')
  await check('离开视图期间计时照算（不暂停不回退）', toSec(await page.textContent('#q-timer')) >= beforeLeave + 1)

  await page.click('#q-submit')
  await check('交卷出分（分数 + 对/题数 + 用时）', await page.isVisible('#q-body .hero-side:has-text("答对")'))
  await check('复盘行齐卷面题数', (await page.locator('#q-body .rrow').count()) === quizN)
  await check('交卷后速查表解锁', !(await page.locator('#btn-cheat-top').isDisabled()))
  await check('解锁标签切换', await page.isVisible('#q-lock:has-text("已解锁")'))
  const frozen = await page.textContent('#q-timer')
  await page.waitForTimeout(1300)
  await check('交卷后计时冻结', (await page.textContent('#q-timer')) === frozen)
  await check('重新测验入口出现', await page.isVisible('#q-again'))

  // 8.6 复盘讲解（10 票）：错题默认展开（本卷全错）、行可点收起/再展开；讲解带考点与相关速查 mini
  await check('复盘行默认全部展开（错题展开态）', (await page.locator('#q-body .rv-detail:not([hidden])').count()) === quizN)
  await check('复盘讲解带考点标签（讲解时才出现）', (await page.locator('#q-body .rv-detail .tag.kp').count()) === quizN)
  await check('复盘按题内嵌相关速查 mini', (await page.locator('#q-body .cheat-mini').count()) === quizN)
  await check('错题行头带错因短标签', (await page.locator('#q-body .rrow .err-tag').count()) === quizN)
  const firstRow = page.locator('#q-body .rrow').first()
  await firstRow.click()
  await check('点复盘行收起该行讲解', (await page.locator('#q-body .rv-detail:not([hidden])').count()) === quizN - 1)
  await check('收起后行尾提示「展开」', (await firstRow.locator('.chev').textContent()) === '▾ 展开')
  await firstRow.click()
  await check('再点重新展开', (await page.locator('#q-body .rv-detail:not([hidden])').count()) === quizN)
  await page.click('#q-body [data-cheat]')
  await check('复盘里的速查表入口开全表浮层', await page.isVisible('#cheat-modal .cheat-g'))
  await page.keyboard.press('Escape')
  await check('Esc 关闭浮层回到复盘', !(await page.isVisible('#cheat-modal')))
  await page.click('#btn-cheat-top')
  await check('交卷后顶栏速查表可打开全表', await page.isVisible('#cheat-modal .cheat-g'))
  await page.keyboard.press('Escape')
  await page.click('#q-tobook')
  await check('「去看错题本」导航到错题本页', await page.isVisible('#view-wrongbook'))
  await page.click('[data-view="view-quiz"]')
  await check('回到测验页复盘仍在', (await page.locator('#q-body .rrow').count()) === quizN)
  // 8.7 错题本（11 票）：判错的题自动入本——badge、双维度视图、当日不可重做、只练确认（机制面）
  await page.click('[data-view="view-wrongbook"]')
  check('错题本 tab badge 出现', await page.isVisible('#wb-badge'))
  const queueRows = await page.locator('#wb-queue .queue-row').count()
  check('badge 数与队列条目一致（同源）', Number((await page.textContent('#wb-badge')) ?? '') === queueRows)
  check('队列条目不少于卷面错题数', queueRows >= quizN)
  check('当日错题给隔天说明（不出重做按钮）', await page.isVisible('#wb-queue .wb-gate'))
  check('队列行无重做按钮', (await page.locator('#wb-queue .wb-redo').count()) === 0)
  check('按考点分组出现分组卡', (await page.locator('#wb-point .group').count()) > 0)
  await page.click('#wb-toggle [data-wb="word"]')
  check('切到按单词列表出表格', await page.isVisible('#wb-word .wb-table'))
  check('分组视图随之隐藏', !(await page.isVisible('#wb-point .group')))
  await page.click('#wb-toggle [data-wb="point"]')
  check('切回按考点分组', await page.isVisible('#wb-point .group'))
  await page.locator('#wb-point .only-this').first().click()
  check('只练这个考点弹确认框', await page.isVisible('#confirm-modal'))
  await page.click('#cf-ok')
  check('确认后以临时范围进入练习（横幅出现）', await page.isVisible('#p-temp-banner'))
  check('临时范围横幅点名仅本次生效', await page.isVisible('#p-temp-banner:has-text("仅本次")'))

  // 8.8 首页摘要刷新与大入口直达（13 票）：练习/测验做完后回首页即刷新；大入口直接开组/开卷
  await page.click('[data-view="view-home"]')
  await check('回首页摘要出今日两块', (await page.locator('#home-tiles .tile .t-label:has-text("今日练")').count()) === 1)
  await check('空态行隐去', !(await page.isVisible('#home-today-empty')))
  // 今日练按 7.9 的实际答题数动态核对（拦截重试会多答练习题，不能写死 1 题）
  await check(
    '今日练 = 练习全部答完 + 测验整卷（练习后回首页即刷新）',
    await page.isVisible(`#home-tiles .tile:has-text("今日练") .t-val:has-text("${practiceDone + quizN}")`),
  )
  await check('错题本小入口 badge 出现', await page.isVisible('#home-wb-badge'))
  await page.click('#home-go-practice')
  await check('练习大入口直达开组（题卡出现）', await page.isVisible('#p-body .q-card'))
  await check('直达落在练习视图', await page.isVisible('#view-practice:not([hidden])'))
  await page.click('[data-view="view-home"]')
  await page.click('#home-go-quiz')
  await check('测验大入口直达开卷（卷面出现）', await page.isVisible('#q-body .quiz-card'))
  await check('直达落在测验视图', await page.isVisible('#view-quiz:not([hidden])'))

  // 8.9 学情报告与数据出口（14 票）：五节卡片、备份提醒常驻、导出刷新提醒、导入恢复机制。
  // （排在 13 票小节之后：本节的导入会覆盖学习记录——13 票的 badge / 今日摘要断言要先跑）
  await page.click('[data-view="view-report"]')
  check('报告页总体卡出现', await page.isVisible('#rep-overview'))
  check('薄弱考点卡出现', await page.isVisible('#rep-points'))
  check('错因分布卡出现', await page.isVisible('#rep-causes'))
  check('高频错词卡出现', await page.isVisible('#rep-words'))
  check('待重做卡出现', await page.isVisible('#rep-redo'))
  check('备份提醒常驻（未备份文案）', await page.isVisible('#rep-backup:has-text("还没备份过")'))
  await page.click('#rep-export-json')
  check('导出 JSON 备份后提醒更新为时间', await page.isVisible('#rep-backup:has-text("上次备份")'))
  check('导出成功提示出现', await page.isVisible('#toast:has-text("JSON 备份")'))
  await page.click('#rep-export-txt')
  check('文本报告导出提示出现', await page.isVisible('#toast:has-text("文本报告")'))
  // 题库导出（05 票）：入口在备份区旁，同一 vm.file → 下载机制；导出题库不刷新备份提醒
  const backupLabelBefore = await page.textContent('#rep-backup .rep-backup')
  await page.click('#rep-export-bank')
  check('题库导出提示出现', await page.isVisible('#toast:has-text("题库 JSON")'))
  check(
    '导出题库后备份提醒原样不动（不当作备份）',
    (await page.textContent('#rep-backup .rep-backup')) === backupLabelBefore,
  )
  // 导入恢复：选文件 → 引擎文案的确认框 → 确认后范围恢复为备份里的 1 个考点
  await page.setInputFiles('#rep-import-file', backupPath)
  // 文件读取是异步的（file.text()）：等确认框出现而不是立即断言
  await page.waitForSelector('#confirm-modal #cf-title:has-text("导入备份")', { state: 'visible', timeout: 3000 })
  check('导入前确认框出现', await page.isVisible('#confirm-modal'))
  await page.click('#cf-ok')
  check('导入成功提示出现', await page.isVisible('#toast:has-text("已导入恢复")'))
  await page.click('[data-view="view-settings"]')
  check('导入恢复的范围生效', await page.isVisible('#scope-summary:has-text("1 / 27 个考点")'))

  // 8.95 题库导入（06 票）：导入即校验的两条路径 + 打开应用优先加载 + 恢复内置。
  // （排在 8.9 之后：同一报告页题库卡；本节以「恢复内置」收尾，净效果回到内置题库）
  await page.click('[data-view="view-report"]')
  // 失败路径：结构性阻断 → 校验报告视图呈现、不过不落库
  await page.setInputFiles('#rep-import-bank-file', badBankPath)
  // 文件读取是异步的（file.text()）：等校验报告出现而不是立即断言
  await page.waitForSelector('#bank-import-report', { state: 'visible', timeout: 3000 })
  check('坏题库：校验报告出现（不过不落库）', await page.isVisible('#bank-import-report:has-text("校验未过")'))
  check('坏题库：报告点名具体阻断问题', await page.isVisible('#bank-import-report:has-text("范围树缺少规格组")'))
  check('坏题库：来源行仍为内置题库', await page.isVisible('#rep-bank .bank-source:has-text("内置题库 · 50 题")'))
  // 成功路径：题级全过（bank 级只提示）→ 确认框 → 落库生效
  await page.setInputFiles('#rep-import-bank-file', goodBankPath)
  await page.waitForSelector('#confirm-modal #cf-title:has-text("导入这份题库")', { state: 'visible', timeout: 3000 })
  check('好题库：校验通过才出确认框（文案带形态提示口径）', await page.isVisible('#confirm-modal #cf-body:has-text("形态提示")'))
  await page.click('#cf-ok')
  check('导入成功提示出现', await page.isVisible('#toast:has-text("已导入题库")'))
  check('来源行切换为导入的题库', await page.isVisible('#rep-bank .bank-source:has-text("导入的题库 · 2 题")'))
  check('bank 级形态提示常驻题库卡（不阻断）', await page.isVisible('#rep-bank .note:has-text("形态提示")'))
  // 重开应用：优先加载导入的题库
  await page.reload({ waitUntil: 'load' })
  await page.click('.profile-card:has-text("小林")')
  await page.click('[data-view="view-report"]')
  check('重新打开优先加载导入的题库', await page.isVisible('#rep-bank .bank-source:has-text("导入的题库 · 2 题")'))
  // 恢复内置题库（同样先确认）
  await page.click('#rep-restore-bank')
  await page.waitForSelector('#confirm-modal #cf-title:has-text("恢复内置题库")', { state: 'visible', timeout: 3000 })
  await page.click('#cf-ok')
  check('恢复内置成功提示', await page.isVisible('#toast:has-text("已恢复内置题库")'))
  check('来源行回到内置题库', await page.isVisible('#rep-bank .bank-source:has-text("内置题库 · 50 题")'))
  check('恢复入口随内置生效消失', !(await page.isVisible('#rep-restore-bank')))

  // 8.10 方法页（15 票）：三要素齐；速查表与浮层同源同渲染（同一数据、同一渲染函数）。
  // （排在 8.9 之后：方法页无档案数据依赖，与导入恢复互不影响）
  await page.click('[data-view="view-method"]')
  await check('方法页总纲三卡出现（判词性/定考点/套规则）', (await page.locator('#view-method .step3').count()) === 3)
  const methodCards = await page.locator('#method-cheat .cheat-card').count()
  await check('方法页速查表渲染全部词性分组（9 组）', methodCards === 9)
  await check(
    '方法页图解例题带成分着色句与图例（拦截卡同形态）',
    (await page.isVisible('#method-example .sentence.parts')) && (await page.isVisible('#method-example .pc-legend')),
  )
  await check('例题空格展示正确形式（讲解形态）', await page.isVisible('#method-example .pc-blank b:has-text("beautiful")'))
  await check('例题三步走查齐（判词性/定考点/定形式）', (await page.locator('#method-example .demo-steps li').count()) === 3)
  await check('例题注明拦截卡就是这张图的形态', await page.isVisible('#method-example .note:has-text("拦截卡")'))
  await page.click('#btn-cheat-method')
  await check('方法页按钮打开同一速查浮层', await page.isVisible('#cheat-modal .cheat-g'))
  await check(
    '浮层与方法页速查表同源同渲染（分组卡数一致）',
    (await page.locator('#cheat-modal .cheat-card').count()) === methodCards,
  )
  await page.keyboard.press('Escape')
  await check('Esc 关闭浮层回到方法页', !(await page.isVisible('#cheat-modal')))

  // 9. 重载：仍从选择页开始（不自动进入上次档案），档案数据仍在；练习会话随刷新作废
  await page.reload({ waitUntil: 'load' })
  await check('重载仍从选择页开始', await page.isVisible('#view-pick'))
  await check('重载后档案仍在', await page.isVisible('.profile-card:has-text("小林")'))

  // 9.5 第二个档案不再出现首访引导（重载后新建 = 老档案语义；之前那次提示已落档）
  await page.click('#pick-new')
  await page.fill('#pm-name', '小红')
  await page.click('#pm-ok')
  await page.waitForTimeout(200)
  await check('第二个档案创建后不再出现方法页引导', !(await page.isVisible('#onboard-modal')))
  await check('第二个档案卡片出现', await page.isVisible('.profile-card:has-text("小红")'))

  await check('HTTP 段无 console/page 错误', consoleErrors.length === 0)

  // 10. 断网双击终验（15 票）：file:// 直开 dist 单文件产物（等价于断网双击），
  //     走核心全流程（选档案 → 完整答完一道练习题 → 交一张小卷出复盘）；
  //     全程追踪请求——任何非 file: 请求都算失败（产物必须零外部依赖）。
  const externalRefs = html.match(/(?:src|href)="https?:\/\/[^"]+"/g) ?? []
  await check('单文件产物无外部 src/href 引用（静态扫描）', externalRefs.length === 0)

  const offlineReqs = []
  const off = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  off.on('request', (r) => offlineReqs.push(r.url()))
  off.on('pageerror', (e) => consoleErrors.push(`[offline] pageerror: ${e}`))
  off.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(`[offline] console: ${m.text()}`)
  })
  try {
    await off.goto(pathToFileURL(DIST).href, { waitUntil: 'load' })
    await check('断网双击：加载即档案选择页', await off.isVisible('#view-pick'))

    // 建档 → 首访引导 → 看方法页（顺带覆盖断网路径上的三要素）→ 回选择页进入档案
    await off.click('#pick-new')
    await off.fill('#pm-name', '离线')
    await off.click('#pm-ok')
    await off.waitForTimeout(200)
    await check('断网：首访引导出现', await off.isVisible('#onboard-modal'))
    await off.click('#ob-view')
    await check('断网：看方法页——引导按钮导航到方法页', await off.isVisible('#view-method'))
    await check('断网：方法页三要素齐', (await off.locator('#view-method .step3').count()) === 3 && (await off.locator('#method-cheat .cheat-card').count()) === 9)
    await off.click('#chip')
    await off.click('.profile-card')
    await off.waitForTimeout(200)
    await check('断网：进入档案到首页', await off.isVisible('#view-home'))

    // 完整答完一道练习题（点到对为止 → 判错 → 看解析；机制同第 7 段）
    await off.click('[data-view="view-practice"]')
    await off.click('#p-start')
    await check('断网：题卡出现（三步引导）', await off.isVisible('#p-body .q-card'))
    await completePracticeQuestion(off, { icptChecked: false })
    await check('断网：完整答完一道练习题（出解析）', await off.isVisible('#p-body .tag.kp'))

    // 交一张小卷：全答 → 交卷出分 → 复盘行
    await off.click('[data-view="view-quiz"]')
    await off.click('#q-start')
    const offFills = off.locator('.fill-inline')
    const offN = await offFills.count()
    for (let i = 0; i < offN; i++) await offFills.nth(i).fill('zzz')
    await off.click('#q-submit')
    await check('断网：交卷出复盘（行数齐卷面）', (await off.locator('#q-body .rrow').count()) === offN)

    // 本地持久化在 file:// 下可用：重载后档案仍在（数据没丢）
    await off.reload({ waitUntil: 'load' })
    await check('断网：重载后档案仍在（file:// localStorage 可用）', await off.isVisible('.profile-card:has-text("离线")'))
  } finally {
    await off.close()
  }
  await check('断网全程零外部请求（全部 file:）', offlineReqs.every((u) => u.startsWith('file:')))
  if (offlineReqs.some((u) => !u.startsWith('file:'))) {
    console.error('[smoke] 外部请求明细:', offlineReqs.filter((u) => !u.startsWith('file:')))
  }
  await check('断网段无 console/page 错误', consoleErrors.length === 0)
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
for (const f of failures) console.error(`[smoke] 失败项: ${f}`)
process.exit(failures.length > 0 ? 1 : 0)
