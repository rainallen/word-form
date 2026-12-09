/**
 * UI 壳（spec：哑层）——只做视图渲染与事件转发：渲染引擎命令返回的视图模型、
 * 把界面事件转成引擎命令；不含任何业务规则（校验/拒绝原因/导航意图/提示文案都在引擎）。
 */
import type {
  AppVm,
  BankImportVm,
  BankVm,
  BuildTileVm,
  Engine,
  ExportFileVm,
  HomeTileVm,
  OnboardingVm,
  PracticeQuestionVm,
  ProfileCardVm,
  QuizQuestionVm,
  QuizResultVm,
  QuizSessionVm,
  RedoRowVm,
  ReportCauseVm,
  StepVm,
  WordRowVm,
  WrongRowVm,
  WrongbookGroupVm,
} from '../engine'
import type { Pos, SentencePart } from '../data'
import { CHEAT } from '../data'
import {
  AVATAR_COLORS,
  NAME_MAX,
  PRACTICE_COUNT_DEFAULT,
  PRACTICE_COUNT_OPTIONS,
  QUIZ_COUNT_DEFAULT,
  QUIZ_COUNT_OPTIONS,
  RECENT_MAX,
  RECENT_MIN,
  formatDuration,
} from '../engine'
import {
  cheatBtnHtml,
  cheatFullHtml,
  cheatMiniHtml,
  cluesListHtml,
  diagramHtml,
  esc,
  givenHtml,
  methodExampleHtml,
  partsLegendHtml,
  partsSentenceHtml,
  reviewDetailHtml,
} from './components'

/** 视图 id 沿用原型约定（view-pick/home/practice/…），档案选择屏为整屏独立态 */
const VIEW_PICK = 'view-pick'
const VIEW_HOME = 'view-home'

function $<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T
}

function queryAll<T extends Element>(selector: string): T[] {
  return Array.from(document.querySelectorAll<T>(selector))
}

/** 视图路由（原型 showView 语义）：切换唯一可见视图 */
export function showView(id: string): void {
  curView = id
  document.body.classList.toggle('picking', id === VIEW_PICK)
  for (const v of queryAll<HTMLElement>('.view')) {
    v.hidden = v.id !== id
  }
  for (const t of queryAll<HTMLElement>('.tab')) {
    t.classList.toggle('on', t.dataset.view === id)
  }
  window.scrollTo({ top: 0 })
  syncQuizTimer() // 测验计时随视图进入/离开起停（壳层机制）
}

/** 当前可见视图 id（showView 维护；测验计时器据此起停） */
let curView = ''

/* ---- toast（一次性提示；文案来自引擎 vm.notice） ---- */
let toastTimer: number | undefined

function toast(msg: string): void {
  const el = $('toast')
  el.textContent = msg
  el.hidden = false
  window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => {
    el.hidden = true
  }, 3000)
}

/* ---- 渲染：全部从 vm 派生，壳不做计算 ---- */

function avatarHtml(p: ProfileCardVm, cls = ''): string {
  return `<span class="avatar av${p.av} ${cls}">${esc(p.name.slice(0, 1))}</span>`
}

function renderPick(vm: AppVm): void {
  $('pick-grid').innerHTML = vm.profiles
    .map(
      (p) => `<button class="profile-card" data-id="${p.id}">${avatarHtml(p, 'lg')}
        <b>${esc(p.name)}</b><span class="pc-sub">${esc(p.sub)} · 独立数据</span></button>`,
    )
    .join('')
  const empty = $('pick-empty')
  empty.hidden = vm.pickHint === null
  empty.textContent = vm.pickHint ?? ''
}

function renderChip(vm: AppVm): void {
  $('chip').innerHTML = vm.current
    ? `${avatarHtml(vm.current)}<span><b>${esc(vm.current.name)}</b>（${esc(vm.current.sub)}）</span>`
    : '选择档案'
}

function renderProfileRows(vm: AppVm): void {
  $('profile-rows').innerHTML = vm.profiles
    .map((p) => {
      const isCurrent = vm.current?.id === p.id
      return `<div class="profile-row">${avatarHtml(p)}
        <span class="pr-info"><b>${esc(p.name)}</b> <span class="note">${esc(p.sub)} · 错题本与记录独立</span></span>
        ${isCurrent ? '<span class="tag oktag">当前档案</span>' : ''}
        <button class="btn mini pm-rename" data-id="${p.id}">改名</button>
        <button class="btn mini danger pm-del" data-id="${p.id}">删除</button></div>`
    })
    .join('')
}

/* ---- 首页视图（13 票）：五块摘要 / 大小入口 / 出题说明，全部从 vm.home 渲染，壳不做派生计算 ---- */

/** 摘要块：主值 + 小单位 + 标签（形状与文案出自引擎） */
function tileHtml(t: HomeTileVm): string {
  return `<div class="tile"><div class="t-val">${esc(t.value)}${t.unit ? `<small> ${esc(t.unit)}</small>` : ''}</div>
    <div class="t-label">${esc(t.label)}</div></div>`
}

function renderHome(vm: AppVm): void {
  const h = vm.home
  const empty = $('home-today-empty')
  const tiles = $('home-tiles')
  if (!h) {
    // 未进入档案：首页无从谈起（正常流程到不了这里——选择页是整屏态）
    empty.hidden = true
    tiles.innerHTML = ''
    $('home-title-tag').textContent = ''
    $('home-practice-note').textContent = ''
    $('home-quiz-note').textContent = ''
    $('home-algo-practice').textContent = ''
    $('home-algo-quiz').textContent = ''
    const wb = $('home-wb-badge')
    wb.textContent = ''
    wb.hidden = true
    return
  }
  $('home-title-tag').textContent = h.titleTag
  // 空态行与今日两块互斥（引擎裁定）；常驻三块照常渲染
  empty.textContent = h.todayEmpty ?? ''
  empty.hidden = h.todayEmpty === null
  tiles.innerHTML = h.tiles.map(tileHtml).join('')
  $('home-practice-note').textContent = h.practiceEntry.note
  $('home-quiz-note').textContent = h.quizEntry.note
  $('home-algo-practice').textContent = h.algoPractice
  $('home-algo-quiz').textContent = h.algoQuiz
  // 错题本小入口 badge 与顶栏 tab badge 同源（vm.wrongbook.badge）
  const wb = $('home-wb-badge')
  const n = vm.wrongbook?.badge ?? 0
  wb.textContent = String(n)
  wb.hidden = n === 0
}

/* ---- 设置页（07 票）：范围树 + 题数档位 + 近期练习，全部从 vm.settings 渲染 ---- */

/** 组展开态是纯视图机械态（不属业务规则），留在壳里跨重渲染保持 */
const openGroups = new Set<number>([0])

function segHtml(options: readonly number[], current: number): string {
  return options
    .map((v) => `<button type="button" class="seg-btn${v === current ? ' on' : ''}" data-v="${v}">${v}</button>`)
    .join('')
}

function renderSettings(vm: AppVm): void {
  const s = vm.settings
  const recent = $('set-recent') as HTMLInputElement
  recent.min = String(RECENT_MIN) // 档位边界单源于引擎
  recent.max = String(RECENT_MAX)
  recent.step = '1'
  if (!s) {
    // 未进入档案：范围与题数无从谈起（档案管理卡仍可用）
    $('set-pcount').innerHTML = ''
    $('set-qcount').innerHTML = ''
    $('set-pcount-note').textContent = ''
    $('set-qcount-note').textContent = ''
    recent.value = ''
    recent.disabled = true
    $('set-recent-v').textContent = ''
    $('scope-summary').textContent = ''
    $('scope-empty').hidden = true
    $('scope-tree').innerHTML = '<p class="sub">先从选择页进入档案，再设置范围与题数。</p>'
    return
  }
  recent.disabled = false
  $('set-pcount').innerHTML = segHtml(PRACTICE_COUNT_OPTIONS, s.pcount)
  $('set-qcount').innerHTML = segHtml(QUIZ_COUNT_OPTIONS, s.qcount)
  $('set-pcount-note').textContent = `默认 ${PRACTICE_COUNT_DEFAULT} 题 · 一组十分钟内收尾`
  $('set-qcount-note').textContent = `默认 ${QUIZ_COUNT_DEFAULT} 题 · 测验成绩可对照中考量感`
  recent.value = String(s.recent)
  $('set-recent-v').textContent = `${s.recent} 次`
  $('scope-summary').innerHTML = esc(s.scopeSummary)
  const empty = $('scope-empty')
  empty.textContent = s.emptyWarning ?? ''
  empty.hidden = s.emptyWarning === null
  $('scope-tree').innerHTML = s.groups
    .map(
      (g, gi) => `<div class="tree-group">
      <div class="tree-head">
        <button type="button" class="chev" data-gi="${gi}" aria-label="展开或收起">${openGroups.has(gi) ? '▾' : '▸'}</button>
        <label class="glabel"><input type="checkbox" class="gchk" data-gi="${gi}"> <b>${esc(g.g)}</b></label>
        <span class="cnt">${esc(g.count)}</span>
      </div>
      <div class="tree-leaves" ${openGroups.has(gi) ? '' : 'hidden'}>${g.leaves
        .map((l) => `<label class="leaf"><input type="checkbox" data-leaf="${esc(l.name)}" ${l.on ? 'checked' : ''}>${esc(l.name)}</label>`)
        .join('')}</div>
    </div>`,
    )
    .join('')
  // checked 只能表达「全选」；半选要经 indeterminate 属性（渲染后统一补上）
  s.groups.forEach((g, gi) => {
    const box = document.querySelector<HTMLInputElement>(`.gchk[data-gi="${gi}"]`)
    if (!box) return
    box.checked = g.state === 'on'
    box.indeterminate = g.state === 'part'
  })
}

/* ---- 练习视图（04 票）：全部从 vm.practice 渲染，壳不做派生计算 ---- */

const VIEW_PRACTICE = 'view-practice'

/** 上一帧拦截计数（纯视图机械态）：拦截卡只在「错选刚发生」时滚动进视野 */
let lastIntercepts = 0

/** 上一帧作答步（纯视图机械态）：焦点只在「刚进入第 3 步」时落输入框，点拼装块不抢焦点 */
let lastStage: 1 | 2 | 3 | null = null

/** 上一帧第 3 步最近判错键（纯视图机械态）：判错刚发生时焦点回落输入框（重试打字），点块不抢 */
let lastFillWrongKey: string | null = null

/** 拦截卡 / 标成分共用的题面上下文（着色数据全部来自 vm，壳不做派生计算） */
interface SentenceCtx {
  parts: SentencePart[]
  given: string
}

/** 拦截卡（06 票完整形态）：自动成分着色 + 空格成分标注 + 一句判定依据 + 查全表入口 */
function interceptHtml(i: { wrongPick: string; why: string }, ctx: SentenceCtx): string {
  // why 是题库作者书写的 HTML（<b> 强调等，沿原型按原样呈现；壳不重组题库内容）
  return `<div class="icpt">
    <div class="icpt-head"><span class="hint-tag">拦截 · 成分着色</span>
      <span>「${esc(i.wrongPick)}」不对——看成分，再选一次</span>
      <button type="button" class="btn mini" data-cheat>查全表</button></div>
    ${partsSentenceHtml(ctx.parts, { given: ctx.given })}
    ${partsLegendHtml(ctx.parts)}
    <p class="icpt-why"><b>判定依据：</b>${i.why}</p>
    <span class="note">依据只说到成分位置为止，「成分 → 词性」这一跳留给你自己完成；这次错选已经记档，乱选骗提示占不到便宜。</span>
  </div>`
}

function hintHtml(hint: string): string {
  return `<div class="hint"><span class="hint-tag">拦截提示</span><span>${esc(hint)}</span><button type="button" class="btn mini" data-cheat>查全表</button></div>`
}

function wrongboxHtml(w: { attempt: string; type: string; rule: string }): string {
  return `<div class="banner bad">判错 · 错因：${esc(w.type)}<span class="w">判分与考试一致，本题先按错记录</span></div>
  <div class="attr"><span class="at-tag">规则点名：</span>${esc(w.rule)}</div>
  <div class="attr-row"><button class="btn mini" id="p-retry">再试一次</button>
    <button class="btn mini" id="p-reveal">直接看解析（记为错）</button></div>`
}

/** 选项（第 1 步 .chip 行内 / 第 2 步 .opt 列表）：状态、暂存与可点性全部来自 vm（规则在引擎） */
function pickHtml(p: { label: string; state: string; on: boolean; disabled: boolean }, kind: 'pos' | 'point'): string {
  const cls = `${kind === 'pos' ? 'chip' : 'opt'} ${p.state}${p.on ? ' on' : ''}`
  const attr = kind === 'pos' ? `data-pos="${esc(p.label)}"` : `data-point="${esc(p.label)}"`
  return `<button type="button" class="${cls}" ${attr}${p.disabled ? ' disabled' : ''}>${esc(p.label)}</button>`
}

/** 拼装块按钮（04 票）：面文本与可接性全部来自 vm（折算语义在引擎 tilebuild） */
function buildTileHtml(t: BuildTileVm, i: number): string {
  return `<button type="button" class="bt bt-${t.kind}" data-tile="${i}"${t.disabled ? ' disabled' : ''}>${esc(t.text)}</button>`
}

function stepHtml(s: StepVm, ctx: SentenceCtx): string {
  if (s.state === 'ghost') return '<div class="step-slot" aria-hidden="true"></div>'
  const detailInner =
    s.step === 1
      ? `<div class="chiprow">${s.picks!.map((p) => pickHtml(p, 'pos')).join('')}</div>${s.intercept ? interceptHtml(s.intercept, ctx) : ''}`
      : s.step === 2
        ? `<div class="optlist">${s.picks!.map((p) => pickHtml(p, 'point')).join('')}</div>${s.hint ? hintHtml(s.hint) : ''}`
        : `<div class="fillrow"><input class="fill" value="${esc(s.lastFill ?? '')}" disabled readonly>
            <span class="note">判分与考试一致，其余差异判错</span></div>${s.fillWrong ? wrongboxHtml(s.fillWrong) : ''}`
  if (s.state === 'active') {
    const label = `第 ${s.step} 步 · ${s.name}`
    if (s.step === 1) {
      return `<div class="step-panel unfold">
        <div class="step-label">${label} <span class="hint-where">—— 空格处需要什么词性？</span></div>
        <div class="chiprow">${s.picks!.map((p) => pickHtml(p, 'pos')).join('')}</div>
        ${s.intercept ? interceptHtml(s.intercept, ctx) : ''}
      </div>`
    }
    if (s.step === 2) {
      return `<div class="step-panel unfold">
        <div class="step-label">${label} <span class="hint-where">—— 可点选多项，按「确定」提交判分</span></div>
        <div class="optlist">${s.picks!.map((p) => pickHtml(p, 'point')).join('')}</div>
        <div class="fillrow point-confirm">
          <button type="button" class="btn primary" id="p-confirm">确定</button>
          <span class="note">空格里叠加了几种变化就选几项——只要不含没参与变化的选项就算对</span>
        </div>
        ${s.hint ? hintHtml(s.hint) : ''}
      </div>`
    }
    return `<div class="step-panel unfold">
      <div class="step-label">${label} <span class="hint-where">—— 注意拼写规则：变 y 为 i、双写、不规则变化</span></div>
      <div class="fillrow"><input class="fill" id="p-fill" autocomplete="off" spellcheck="false" placeholder="填适当形式" value="${esc(s.lastFill ?? '')}">
        <button type="button" class="btn primary" id="p-submit">提交答案</button>
        <span class="note">判分与考试一致：忽略首尾空格与大小写，其余差异判错</span></div>
      <div class="build-zone">
        <div class="bt-row">${s.build!.tiles.map((t, i) => buildTileHtml(t, i)).join('')}</div>
        <div class="build-ops">
          <button type="button" class="btn mini" id="p-back"${s.build!.canBackspace ? '' : ' disabled'}>⌫ 退格</button>
          <button type="button" class="btn mini" id="p-clear"${s.build!.canBackspace ? '' : ' disabled'}>清空</button>
          <span class="note">点块拼答案（所给词原形也在块里）或直接打字，两条路判分一致</span>
        </div>
      </div>
      ${s.fillWrong ? wrongboxHtml(s.fillWrong) : ''}
    </div>`
  }
  // done：收敛为一行小结，可展开重看
  const sum = s.summary!
  return `<div class="step-done">
    <button type="button" class="step-line ${sum.ok ? 'ok' : 'bad'}" data-step="${s.step}" aria-expanded="${s.expanded}">
      <span class="sl-mark">${sum.ok ? '✓' : '✗'}</span>
      <span class="sl-text">${esc(sum.text)}</span>
      <span class="sl-step">第 ${s.step} 步 · ${s.name}</span>
      <span class="sl-chev">${s.expanded ? '▴ 收起' : '▾ 展开'}</span>
    </button>
    <div class="step-detail" ${s.expanded ? '' : 'hidden'}>${detailInner}</div>
  </div>`
}

function explainHtml(q: PracticeQuestionVm): string {
  const e = q.explain!
  const bannerCls = e.outcome === 'failed' ? 'bad' : 'ok'
  return `<div class="banner ${bannerCls}">${esc(e.banner)}</div>
  <div class="explain">
    <div class="explain-head"><b>解析</b><span class="tag kp">${esc(e.point)}</span>
      <span class="tag ${e.diagram ? 'hard' : 'neutral'}">${esc(e.modeTag)}</span>
      <span class="note">考点：做题时藏、讲解时留</span></div>
    ${e.diagram ? diagramHtml(e.diagram) : ''}
    ${cluesListHtml(e.clues)}
    ${cheatMiniHtml(e.cheatRefs, CHEAT)}
    <div class="err-log">本次错因记录：<b>${esc(e.causeLine)}</b>（练习按步骤记错因；测验只记对错）</div>
    <div class="next-row"><button type="button" class="btn primary" id="p-next">${esc(q.nextLabel ?? '下一题')}</button>
      ${cheatBtnHtml('打开速查表（全表）')}</div>
  </div>`
}

function questionHtml(q: PracticeQuestionVm): string {
  const ctx: SentenceCtx = { parts: q.parts, given: q.given }
  // 句面两形态：普通挖空句 / 「标成分」开启的着色句（resolved 后着色句空格填正确形式）
  const sentence = q.marked
    ? `${partsSentenceHtml(q.parts, { answer: q.answer, given: q.given })}${partsLegendHtml(q.parts)}`
    : `<div class="sentence">${esc(q.pre)}<span class="blank">${q.answer ? esc(q.answer) : '&nbsp;'}</span>${esc(q.post)}${givenHtml(q.given)}</div>`
  const rail = q.steps
    .map((s) =>
      s.state === 'done'
        ? `<li class="done"><span class="sr-dot">✓</span>${s.name}</li>`
        : s.state === 'active'
          ? `<li class="current"><span class="sr-dot">${s.step}</span>${s.name}</li>`
          : `<li class="ghost"><span class="sr-dot">${s.step}</span></li>`,
    )
    .join('<li class="sr-arrow" aria-hidden="true">→</li>')
  return `<article class="card q-card">
    <div class="q-meta"><span class="idx">第 ${q.no} 题</span><span class="tag neutral">练习 · 三步引导 · 每步拦截</span></div>
    <div class="mark-row">
      <button type="button" class="btn mini" id="p-mark">${esc(q.markLabel)}</button>
      <span class="note">主动求助：只在原句上标成分（空格也标成分位置），不含词性 / 考点 / 答案</span>
    </div>
    ${sentence}
    <ol class="steprail">${rail}<li class="sr-note">${esc(q.railNote)}</li></ol>
    ${q.steps.map((s) => stepHtml(s, ctx)).join('')}
    ${q.resolved && q.explain ? explainHtml(q) : ''}
  </article>`
}

function renderPractice(vm: AppVm): void {
  const body = $('p-body')
  const progress = $('p-progress')
  const banner = $('p-temp-banner')
  const p = vm.practice
  // 临时范围横幅全程随会话（题面与组末小结都显示）；文案出自引擎
  if (p?.tempScope) {
    banner.textContent = p.tempScope.banner
    banner.hidden = false
  } else {
    banner.hidden = true
  }
  if (!p) {
    progress.innerHTML = ''
    banner.hidden = true
    body.innerHTML = `<div class="card empty">
      <h3>开始一组练习</h3>
      <p class="sub">三步作答：判词性 → 选考点 → 填形式。范围内随机抽题、本轮内不重复；错题自动进错题本与待重做队列。</p>
      <div class="next-row"><button type="button" class="btn primary" id="p-start">开始练习</button></div>
    </div>`
    return
  }
  if (p.summary) {
    progress.innerHTML = ''
    body.innerHTML = `<div class="card done-card">
      <h3>${esc(p.summary.title)}</h3>
      <p class="sub">${esc(p.summary.line)}。${esc(p.summary.note)}</p>
      <div class="next-row"><button type="button" class="btn primary" id="p-again">再来一组</button></div>
    </div>`
    return
  }
  const q = p.question!
  progress.innerHTML = `${esc(p.progressLabel ?? '')}<span class="note">${esc(p.sessionNote)}</span>`
  body.innerHTML = questionHtml(q)
  // 拦截卡只在计数增长（错选刚发生）时滚动进视野——开着拦截卡切换标成分不跳视口
  const interceptJumped = q.intercepts > lastIntercepts && !q.resolved
  lastIntercepts = q.intercepts
  // 刚进入第 3 步（步跳变）或判错刚发生：焦点落在填空输入（重试打字）；点拼装块不抢焦点（04 票）
  const s3 = q.steps[2]
  const wrongKey = s3.fillWrong ? `${s3.fillWrong.attempt}|${s3.fillWrong.type}` : null
  const fillJumped = !q.resolved && q.stage === 3 && wrongKey !== null && wrongKey !== lastFillWrongKey
  lastFillWrongKey = q.resolved || q.stage !== 3 ? null : wrongKey
  const enteredStage3 = !q.resolved && q.stage === 3 && lastStage !== 3
  lastStage = q.resolved ? null : q.stage
  if (enteredStage3 || fillJumped) {
    const fill = document.getElementById('p-fill') as HTMLInputElement | null
    fill?.focus()
  } else if (interceptJumped && q.stage === 1) {
    document.querySelector('#p-body .icpt')?.scrollIntoView({ block: 'nearest' })
  } else if (q.resolved) {
    document.querySelector('#p-body .banner')?.scrollIntoView({ block: 'nearest' })
  }
}

/** 最近一次应用的视图模型（applyVm 单点维护）：纯视图态切换（范围树展开、错题本双维度档）
 *  需要「按最新 vm 局部重画、不发命令」时读它——命令处理器不必各自记账 vm，杜绝读到陈旧状态 */
let latestVm: AppVm | null = null

/** 应用一份视图模型：重渲染 + 导航意图 + 一次性提示 */
function applyVm(vm: AppVm): void {
  latestVm = vm
  renderPick(vm)
  renderChip(vm)
  renderTopbar(vm)
  renderProfileRows(vm)
  renderHome(vm)
  renderSettings(vm)
  renderPractice(vm)
  renderQuiz(vm)
  renderWrongbook(vm)
  renderReport(vm)
  if (vm.onboarding) showOnboarding(vm.onboarding) // 首访引导：只在创建第一个档案的响应携带
  if (vm.nav === 'pick') showView(VIEW_PICK)
  else if (vm.nav === 'home') showView(VIEW_HOME)
  else if (vm.nav === 'practice') showView(VIEW_PRACTICE)
  else if (vm.nav === 'quiz') showView(VIEW_QUIZ)
  if (vm.notice) toast(vm.notice)
  if (vm.file) downloadFile(vm.file) // 导出命令的返回：文件立即落地为下载（一次性消费）
}

/* ---- 测验视图（08 票）：全部从 vm.quiz 渲染；作答期输入值由 vm 恢复 ---- */

const VIEW_QUIZ = 'view-quiz'

/**
 * 作答期不整段重建题面（输入焦点留在 DOM 里）：只在阶段切换（空态/作答/结果）时
 * 重建 #q-body；结果态例外——复盘行展开/收起改 vm，且结果卡无输入元素，每次按 vm 重画。
 * 答题卡、已答计数、交卷门禁是题面外的元素，每次都按 vm 刷新。
 * 初始 'none'：保证第一次渲染就把空态卡片画出来（否则空态永不出现）。
 */
let quizPhase: 'none' | 'empty' | 'answering' | 'result' = 'none'

function quizCardHtml(q: QuizQuestionVm): string {
  return `<article class="card quiz-card">
    <div class="q-meta"><span class="idx">第 ${q.no} 题</span>
      <span class="tag neutral">测验 · 连续作答 · 不判步骤</span></div>
    <div class="sentence">${esc(q.pre)}<input class="fill-inline" data-i="${q.no - 1}" autocomplete="off" spellcheck="false" aria-label="第 ${q.no} 题答案" value="${esc(q.answer ?? '')}"> (${esc(q.given)}) ${esc(q.post)}</div>
  </article>`
}

function quizResultHtml(r: QuizResultVm): string {
  const rows = r.rows
    .map(
      (row) => `<div class="rv">
      <button type="button" class="rrow" data-no="${row.no}" aria-expanded="${row.expanded}">
        <span class="ridx">${row.no}</span>
        <span class="rq">${esc(row.pre)}<b class="${row.correct ? 'raw-ok' : 'raw-no'}">${esc(row.raw)}</b> (${esc(row.given)}) ${esc(row.post)}</span>
        <span class="ans">正确答案 <b>${esc(row.answer)}</b></span>
        <span class="tag ${row.correct ? 'oktag' : 'badtag'}">${esc(row.verdict)}</span>
        ${row.errTag ? `<span class="err-tag">${esc(row.errTag)}</span>` : ''}
        <span class="chev">${esc(row.chevLabel)}</span>
      </button>
      <div class="rv-detail" ${row.expanded ? '' : 'hidden'}>${reviewDetailHtml(row, CHEAT, r.miniNote)}</div>
    </div>`,
    )
    .join('')
  return `<div class="card">
    <div class="hero"><div class="hero-num">${r.score}</div><div class="hero-side">${esc(r.line)}</div></div>
    <p class="sub" style="margin:0 0 10px">${esc(r.note)}</p>
    ${rows}
    <div class="next-row"><button type="button" class="btn primary" id="q-again">重新测验</button>
      <button type="button" class="btn" id="q-tobook">去看错题本</button>
      ${cheatBtnHtml('打开速查表（交卷后解锁）')}</div>
  </div>`
}

/** 测验条（计时/建议用时/已答/速查锁/答题卡）：无输入元素，每次按 vm 整刷 */
function renderQuizBar(q: QuizSessionVm | null): void {
  const bar = $('q-bar')
  if (!q) {
    bar.hidden = true
    quizStartMs = null
    return
  }
  bar.hidden = false
  $('q-suggest').textContent = q.suggestLabel
  const lock = $('q-lock')
  lock.textContent = q.lockTag
  lock.className = `tag ${q.result ? 'oktag' : 'wtag'}`
  const answered = $('q-answered')
  const sheet = $('q-sheet')
  if (q.result) {
    $('q-timer').textContent = q.result.durationLabel // 交卷冻结：用时出自引擎（权威计时）
    answered.hidden = true
    sheet.hidden = true
    quizStartMs = null
  } else {
    answered.hidden = false
    answered.textContent = q.answeredLabel ?? ''
    sheet.hidden = false
    sheet.innerHTML = (q.sheet ?? [])
      .map((c) => `<span class="cell${c.answered ? ' answered' : ''}">${c.no}</span>`)
      .join('')
    quizStartMs = q.startedAtMs // 走秒显示 = 引擎格式化(现在 − 引擎起点)；规则在引擎，壳只刷数字
    refreshQuizClock()
  }
}

function renderQuiz(vm: AppVm): void {
  const q = vm.quiz
  renderQuizBar(q)
  const phase: typeof quizPhase = !q ? 'empty' : q.questions ? 'answering' : 'result'
  if (phase !== quizPhase) {
    quizPhase = phase
    const body = $('q-body')
    if (phase === 'empty') {
      body.innerHTML = `<div class="card empty">
        <h3>开始一张测验卷</h3>
        <p class="sub">模拟真实考试：连续作答、无提示、不判步骤。范围内按考频配比出卷；交卷统一判分（与练习同口径），只记对 / 错进错题本。进行中速查表锁定、计时自控。</p>
        <div class="next-row"><button type="button" class="btn primary" id="q-start">开始测验</button></div>
      </div>`
    } else if (phase === 'answering') {
      body.innerHTML = q!.questions!.map(quizCardHtml).join('')
    } else {
      body.innerHTML = quizResultHtml(q!.result!)
    }
  } else if (phase === 'result') {
    // 复盘切换（toggleReviewItem）改 vm：结果卡无输入元素，直接按 vm 重画
    $('q-body').innerHTML = quizResultHtml(q!.result!)
  }
  const submitbar = $('q-submitbar')
  if (phase === 'answering') {
    ;($('q-submit') as HTMLButtonElement).disabled = q!.canSubmit === false // 未答完禁交卷
    $('q-submit-note').textContent = q!.submitNote ?? ''
    submitbar.hidden = false
  } else {
    submitbar.hidden = true
  }
  syncQuizTimer()
}

/* ---- 测验计时（壳层机制，规则在引擎）：走秒显示 = 引擎格式化(现在 − 引擎起点)。 ----
 * 计时间隔随测验视图进入/离开起停（不空转），数值按引擎起点连续累计（考试语义：
 * 离开视图时间照算），交卷后由引擎的冻结 durationLabel 接管——单一权威，两口径不分裂。 */

/** 当前作答卷的引擎开考时刻（renderQuizBar 维护）；null = 无进行中作答（不走秒） */
let quizStartMs: number | null = null
let quizTick: number | undefined

function refreshQuizClock(): void {
  if (quizStartMs !== null) $('q-timer').textContent = formatDuration(Date.now() - quizStartMs)
}

function syncQuizTimer(): void {
  const shouldRun = curView === VIEW_QUIZ && quizPhase === 'answering'
  if (shouldRun && quizTick === undefined) {
    refreshQuizClock()
    quizTick = window.setInterval(refreshQuizClock, 1000)
  } else if (!shouldRun && quizTick !== undefined) {
    window.clearInterval(quizTick)
    quizTick = undefined
  }
}

/* ---- 错题本视图（11 票）：全部从 vm.wrongbook 渲染；双维度切换是纯视图机械态（留在壳） ---- */

/** 双维度视图的当前档（point = 按考点分组【默认】，word = 按单词列表）——纯视图态，跨重渲染保持 */
let wbMode: 'point' | 'word' = 'point'

/** 挖空句（错题本行展示形态：空格留洞 + 所给词括注） */
function wbSentenceHtml(r: { pre: string; post: string; given: string }): string {
  return `${esc(r.pre)}<span class="blank-hole" aria-hidden="true"></span>(${esc(r.given)}) ${esc(r.post)}`
}

function wbQueueRowHtml(r: RedoRowVm): string {
  return `<div class="queue-row"><span class="${r.canRedo ? 'badge-v' : 'badge-o'}">${esc(r.badge)}</span>
    <span class="kp tag">${esc(r.point)}</span>
    <span class="qs">${wbSentenceHtml(r)}</span>
    ${r.canRedo ? '<button type="button" class="btn mini wb-redo">重做</button>' : ''}</div>`
}

function wbWrongRowHtml(r: WrongRowVm): string {
  const form = `<span class="wform">${
    r.lastWrong ? `<span class="no">${esc(r.lastWrong)}</span> → ` : ''
  }<span class="yes">${esc(r.answer)}</span></span>`
  return `<div class="wb-row"><span class="ws">${wbSentenceHtml(r)}</span>${form}
    <span class="et">${esc(r.causeLabel)}</span><span class="note">错 ${r.times} 次</span>
    <span class="wb-date">${esc(r.dateLabel)}</span>
    ${r.inQueue && r.canRedo ? '<button type="button" class="btn mini wb-redo">重做</button>' : ''}</div>`
}

function wbGroupHtml(g: WrongbookGroupVm): string {
  return `<div class="group">
    <div class="group-head"><b>${esc(g.point)}</b><span class="wb-cnt">${esc(g.countLabel)}</span>
      ${g.weak ? '<span class="tag wtag">薄弱考点</span>' : ''}
      <button type="button" class="btn mini only-this" data-point="${esc(g.point)}">只练这个考点</button></div>
    ${g.rows.map(wbWrongRowHtml).join('')}
  </div>`
}

function wbWordRowHtml(r: WordRowVm): string {
  return `<tr><td><b>${esc(r.word)}</b></td><td class="num">${r.times}</td><td>${esc(r.point)}</td>
    <td><span class="et">${esc(r.causeLabel)}</span></td><td class="num">${esc(r.dateLabel)}</td></tr>`
}

function renderWrongbook(vm: AppVm): void {
  const badge = $('wb-badge')
  const wb = vm.wrongbook
  badge.textContent = wb ? String(wb.badge) : ''
  badge.hidden = !wb || wb.badge === 0

  const body = $('wb-body')
  if (!wb) {
    body.innerHTML = '<div class="card empty"><p class="sub">先从选择页进入档案，再看这个档案的错题本。</p></div>'
    return
  }
  if (wb.emptyHint) {
    body.innerHTML = `<div class="card empty"><h3>还没有错题</h3><p class="sub">${esc(wb.emptyHint)}</p></div>`
    return
  }
  const queueCard = `<div class="card" id="wb-queue">
    <h3>${esc(wb.queueTitle)}<span class="sub-tag">重做优先出没做过的同考点变式题；再错回队列最前</span></h3>
    ${wb.redoGateNote ? `<p class="wb-gate">${esc(wb.redoGateNote)}</p>` : ''}
    ${wb.queueEmptyNote ? `<p class="sub">${esc(wb.queueEmptyNote)}</p>` : ''}
    ${wb.queue.map(wbQueueRowHtml).join('')}
  </div>`
  const pointView = `${wb.groups.map(wbGroupHtml).join('')}
    <p class="note wb-foot">分组按错题数排序，最薄弱的考点排最上面；「只练这个考点」先确认再以临时范围进入练习——不改设置页的长期范围，重做也不受范围影响。</p>`
  const wordView = `<div class="card"><table class="wb-table">
    <thead><tr><th>单词</th><th>错过</th><th>考点</th><th>最近错因</th><th>最后错于</th></tr></thead>
    <tbody>${wb.words.map(wbWordRowHtml).join('')}</tbody></table></div>`
  body.innerHTML = `${queueCard}
    <div id="wb-point"${wbMode === 'point' ? '' : ' hidden'}>${pointView}</div>
    <div id="wb-word"${wbMode === 'word' ? '' : ' hidden'}>${wordView}</div>`
}

/* ---- 学情报告视图（14 票）：五节 + 备份与恢复，全部从 vm.report 渲染，壳不做派生计算 ---- */

/** 题库导入校验报告（06 票）：头句与条目全部出自引擎 vm，壳只排列不拼装 */
function bankImportReportHtml(r: BankImportVm): string {
  const blockers = r.blockers.map((b) => `<li>${esc(b)}</li>`).join('')
  const warnings = r.warnings.map((w) => `<li>${esc(w)}</li>`).join('')
  return `<div id="bank-import-report">
    <p class="rep-line bad">${esc(r.blockersLabel ?? '')}</p>
    <ul class="bank-issues">${blockers}</ul>
    ${r.warningsLabel ? `<p class="note">${esc(r.warningsLabel)}</p><ul class="bank-issues warn">${warnings}</ul>` : ''}
  </div>`
}

/** 报告页题库卡（06 票）：来源行 + 导入入口 + 恢复出口 + 导入校验报告 */
function bankCardHtml(b: BankVm, report: BankImportVm | null): string {
  return `<p class="bank-source">${esc(b.sourceLabel)}</p>
    ${b.warningsNote ? `<p class="note">${esc(b.warningsNote)}</p>` : ''}
    <p class="note">导入即校验：题目标注（副考点口径、可拼出、parts 拼回等）必须全过，不过不落库；题数 / 配比 / 叶子覆盖只提示不阻断。导入的题库对全部档案生效，档案、错题本、设置不受影响。</p>
    <div class="next-row">
      <button type="button" class="btn" id="rep-export-bank">导出题库 JSON</button>
      <label class="btn" for="rep-import-bank-file">导入题库…</label>
      <input type="file" id="rep-import-bank-file" accept="application/json,.json" hidden />
      ${b.restoreConfirm ? '<button type="button" class="btn" id="rep-restore-bank">恢复内置题库</button>' : ''}
    </div>
    ${report && report.blockers.length > 0 ? bankImportReportHtml(report) : ''}`
}

/** 错因分布行（三节）：错因名 + 条数 + 占比文案（数值全部出自引擎） */
function repCauseRowHtml(c: ReportCauseVm): string {
  return `<div class="rep-row"><span class="et">${esc(c.label)}</span><b>${c.count} 条</b><span class="note">${esc(c.shareLabel)}</span></div>`
}

function renderReport(vm: AppVm): void {
  const body = $('rep-body')
  const r = vm.report
  if (!r) {
    body.innerHTML = '<div class="card empty"><p class="sub">先从选择页进入档案，再看这个档案的学情报告。</p></div>'
    return
  }
  const pointsHtml =
    r.points.length === 0
      ? `<p class="sub">${esc(r.pointsEmptyNote ?? '')}</p>`
      : `<div class="rep-rows">${r.points
          .map(
            (p) => `<div class="rep-row"><span class="kp tag">${esc(p.point)}</span>
        <b class="${p.weak ? 'bad' : 'ok'}">${esc(p.accuracyLabel)}</b><span class="note">${esc(p.attemptsLabel)}</span>
        ${p.weak ? '<span class="tag wtag">薄弱</span>' : ''}</div>`,
          )
          .join('')}</div>
      <p class="note">${esc(r.pointsNote)}</p>`
  const causesHtml =
    r.causes.length === 0
      ? `<p class="sub">${esc(r.causesEmptyNote ?? '')}</p>`
      : `<div class="rep-rows">${r.causes.map(repCauseRowHtml).join('')}</div><p class="note">${esc(r.causesNote)}</p>`
  const wordsHtml =
    r.words.length === 0
      ? `<p class="sub">${esc(r.wordsEmptyNote ?? '')}</p>`
      : `<table class="wb-table">
        <thead><tr><th>单词</th><th>错过</th><th>考点</th><th>最近错因</th><th>最后错于</th></tr></thead>
        <tbody>${r.words.map(wbWordRowHtml).join('')}</tbody></table>`
  body.innerHTML = `
    <div class="card" id="rep-overview">
      <h3>总体<span class="sub-tag">数字与错题本、练习记录同源</span></h3>
      ${r.overview.emptyNote ? `<p class="sub">${esc(r.overview.emptyNote)}</p>` : ''}
      <div class="rep-stats">
        <div class="rep-stat">${esc(r.overview.practicedLabel)}<span>练习口径 · 做过的不重复计</span></div>
        <div class="rep-stat">${esc(r.overview.accuracyLabel)}</div>
        <div class="rep-stat">${esc(r.overview.wrongLabel)}</div>
        <div class="rep-stat">${esc(r.overview.redoLabel)}</div>
      </div>
    </div>
    <div class="card" id="rep-points">
      <h3>薄弱考点<span class="sub-tag">正确率从低到高</span></h3>
      ${pointsHtml}
    </div>
    <div class="card" id="rep-causes">
      <h3>错因分布<span class="sub-tag">按最近一次记错统计</span></h3>
      ${causesHtml}
    </div>
    <div class="card" id="rep-words">
      <h3>高频错词<span class="sub-tag">与错题本「按单词」同源</span></h3>
      ${wordsHtml}
    </div>
    <div class="card" id="rep-redo">
      <h3>待重做<span class="sub-tag">错题自动进队 · 隔天可重做</span></h3>
      <p class="rep-line">${esc(r.redo.countLabel)}</p>
      <p class="sub">${esc(r.redo.note)}</p>
    </div>
    <div class="card" id="rep-backup">
      <h3>备份与恢复<span class="sub-tag">JSON 备份可导入恢复 · 文本报告微信可发</span></h3>
      <p class="rep-backup${r.backup.stale ? ' stale' : ''}">${esc(r.backup.lastLabel)}</p>
      <p class="sub">${esc(r.backup.hint)}</p>
      <div class="next-row">
        <button type="button" class="btn primary" id="rep-export-json">导出 JSON 备份</button>
        <button type="button" class="btn" id="rep-export-txt">导出文本报告</button>
        <label class="btn" for="rep-import-file">导入备份…</label>
        <input type="file" id="rep-import-file" accept="application/json,.json" hidden />
      </div>
    </div>
    <div class="card" id="rep-bank">
      <h3>题库<span class="sub-tag">JSON · 带逐字段注释模板 · 给改题的人</span></h3>
      <p class="sub">导出当前生效的题库为 JSON 文件：全部题目（含副考点标注）、速查表与考点范围树，文件里带逐字段注释模板——在文件里改题不需要读源码。</p>
      ${vm.bank ? bankCardHtml(vm.bank, vm.bankImport) : ''}
    </div>`
}

/** 出口文件落地为浏览器下载（外部能力归壳；内容、文件名、类型全部来自引擎 vm.file） */
function downloadFile(file: ExportFileVm): void {
  const blob = new Blob([file.content], {
    type: file.kind === 'json' ? 'application/json' : 'text/plain;charset=utf-8',
  })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = file.filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

/* ---- 首访引导（15 票）：文案全来自引擎 vm.onboarding；出现即已落档，两键都是纯导航收尾 ---- */
function showOnboarding(o: OnboardingVm): void {
  $('ob-title').textContent = o.title
  $('ob-body').textContent = o.body
  $('ob-view').textContent = o.viewLabel
  $('ob-skip').textContent = o.skipLabel
  $('onboard-modal').hidden = false
}

/* ---- 顶栏速查表按钮：锁定态（禁用 + 文案）完全由引擎 vm 驱动 ---- */

function renderTopbar(vm: AppVm): void {
  const btn = $('btn-cheat-top') as HTMLButtonElement
  btn.disabled = vm.cheatLocked
  btn.textContent = vm.cheatLabel
}

/* ---- 通用确认框（回调只由壳持有；删除的两次确认在此链成两段） ---- */
let cfOnOk: (() => void) | null = null

function openConfirm(opts: { title: string; body: string; ok: string; danger?: boolean; onOk: () => void }): void {
  $('cf-title').textContent = opts.title
  $('cf-body').textContent = opts.body
  const ok = $('cf-ok')
  ok.textContent = opts.ok
  ok.className = `btn ${opts.danger ? 'danger' : 'primary'}`
  cfOnOk = opts.onOk
  $('confirm-modal').hidden = false
}

/* ---- 档案编辑器（新建 / 改名共用） ---- */
type ProfileFormMode = { mode: 'create' } | { mode: 'rename'; id: string }
let pmMode: ProfileFormMode = { mode: 'create' }
let editorAv = 0

function nameInput(): HTMLInputElement {
  return $('pm-name') as HTMLInputElement
}

function renderAvatarPicker(): void {
  $('pm-avs').innerHTML = Array.from({ length: AVATAR_COLORS }, (_, i) => `<button type="button" class="avpick av${i}${i === editorAv ? ' on' : ''}" data-i="${i}" aria-label="头像色${i + 1}"></button>`).join('')
}

function openProfileModal(mode: ProfileFormMode, vm: AppVm): void {
  pmMode = mode
  const existing = mode.mode === 'rename' ? vm.profiles.find((p) => p.id === mode.id) : undefined
  editorAv = existing ? existing.av : vm.suggestedAv // 默认色来自引擎，壳不派生
  $('pm-title').textContent = mode.mode === 'create' ? '新建档案（无密码）' : '给档案改名'
  nameInput().value = existing ? existing.name : ''
  $('pm-ok').textContent = mode.mode === 'create' ? '创建' : '保存'
  renderAvatarPicker()
  $('profile-modal').hidden = false
  nameInput().focus()
}

/** 壳初始化：接好导航与档案流转，打开应用（每次加载都落到档案选择页） */
export function initShell(engine: Engine): void {
  for (const b of queryAll<HTMLElement>('[data-view]')) {
    b.addEventListener('click', () => showView(b.dataset.view!))
  }
  // 顶栏档案 chip：随时回到选择页（纯导航；不改变会话内当前档案）
  $('chip').addEventListener('click', () => showView(VIEW_PICK))

  // 首页大入口（13 票）：直达 = 直接开组/开卷（空范围等守卫由引擎拒绝并 toast 说明）
  $('home-go-practice').addEventListener('click', () => applyVm(engine.startPractice()))
  $('home-go-quiz').addEventListener('click', () => applyVm(engine.startQuiz()))

  // 选择页：点卡片进入档案（唯一入口，经引擎命令）；新建按钮开编辑器
  $('pick-grid').addEventListener('click', (e) => {
    const card = (e.target as Element).closest<HTMLElement>('.profile-card')
    if (!card) return
    applyVm(engine.selectProfile(card.dataset.id!))
  })
  $('pick-new').addEventListener('click', () => openProfileModal({ mode: 'create' }, latestVm!))
  $('set-new-profile').addEventListener('click', () => openProfileModal({ mode: 'create' }, latestVm!))

  // 档案编辑器：选色 / 取消 / 提交（校验与拒绝原因来自引擎）
  $('pm-avs').addEventListener('click', (e) => {
    const swatch = (e.target as Element).closest<HTMLElement>('.avpick')
    if (!swatch) return
    editorAv = Number(swatch.dataset.i)
    renderAvatarPicker()
  })
  $('pm-cancel').addEventListener('click', () => {
    $('profile-modal').hidden = true
  })
  nameInput().maxLength = NAME_MAX // 名字上限单源于引擎
  $('pm-ok').addEventListener('click', () => {
    const name = nameInput().value
    const result =
      pmMode.mode === 'create'
        ? engine.createProfile({ name, av: editorAv })
        : engine.renameProfile(pmMode.id, { name, av: editorAv })
    if (!result.ok) {
      toast(result.notice ?? '操作未生效') // 拒绝：编辑器留着改
      return
    }
    $('profile-modal').hidden = true
    applyVm(result)
  })

  // 设置页档案管理：改名 / 删除（删除两次确认在壳层串链，删不删由引擎裁定）
  $('profile-rows').addEventListener('click', (e) => {
    const renameBtn = (e.target as Element).closest<HTMLElement>('.pm-rename')
    if (renameBtn) {
      openProfileModal({ mode: 'rename', id: renameBtn.dataset.id! }, latestVm!)
      return
    }
    const delBtn = (e.target as Element).closest<HTMLElement>('.pm-del')
    if (!delBtn) return
    const id = delBtn.dataset.id!
    const target = latestVm!.profiles.find((p) => p.id === id)
    if (!target) return
    openConfirm({
      title: `删除档案【${target.name}】？`,
      body: `会连同 ${target.name} 的错题本、练习与测验记录一起删除，且无法恢复。建议先在学情报告里导出备份。这是第一次确认。`,
      ok: '继续',
      onOk: () =>
        openConfirm({
          title: `再确认一次：真的删除【${target.name}】？`,
          body: '这是第二次确认。删除后数据不可找回。',
          ok: '确认删除',
          danger: true,
          onOk: () => {
            applyVm(engine.deleteProfile(id))
          },
        }),
    })
  })

  // 设置页：范围树 / 题数档位 / 近期练习（壳只转发；组态、计数、校验都在引擎）
  const tree = $('scope-tree')
  tree.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement
    if (!latestVm!.settings) return
    if (t.classList.contains('gchk')) {
      applyVm(engine.setScopeGroup(latestVm!.settings.groups[Number(t.dataset.gi)]!.g))
      return
    }
    if (t.dataset.leaf !== undefined) {
      applyVm(engine.setScopeLeaf(t.dataset.leaf, t.checked))
    }
  })
  tree.addEventListener('click', (e) => {
    const chev = (e.target as Element).closest<HTMLElement>('.chev')
    if (!chev) return
    const gi = Number(chev.dataset.gi)
    if (openGroups.has(gi)) openGroups.delete(gi)
    else openGroups.add(gi)
    renderSettings(latestVm!) // 纯视图态切换：按最新 vm 只重画树，不发命令
  })
  $('scope-all').addEventListener('click', () => applyVm(engine.selectAllScope()))
  $('scope-none').addEventListener('click', () => applyVm(engine.clearScope()))
  for (const id of ['set-pcount', 'set-qcount'] as const) {
    $(id).addEventListener('click', (e) => {
      const btn = (e.target as Element).closest<HTMLElement>('.seg-btn')
      if (!btn) return
      const patch = id === 'set-pcount' ? { pcount: Number(btn.dataset.v) } : { qcount: Number(btn.dataset.v) }
      applyVm(engine.updateSettings(patch))
    })
  }
  $('set-recent').addEventListener('input', (e) => {
    applyVm(engine.updateSettings({ recent: Number((e.target as HTMLInputElement).value) }))
  })

  // 练习视图：界面事件 → 引擎命令（壳只转发；按钮可用性由 vm 状态驱动）
  const pBody = $('p-body')
  pBody.addEventListener('click', (e) => {
    const target = e.target as Element
    if (target.closest('#p-start') || target.closest('#p-again')) {
      applyVm(engine.startPractice())
      return
    }
    if (target.closest('#p-mark')) {
      applyVm(engine.toggleMark()) // 标成分开关：即时切换（只标成分的主动求助）
      return
    }
    if (target.closest('[data-cheat]')) {
      openCheat() // 拦截卡 / 提示 / 解析里的「查全表」入口：与顶栏同一个全表浮层
      return
    }
    if (target.closest('#p-next')) {
      applyVm(engine.nextQuestion())
      return
    }
    if (target.closest('#p-reveal')) {
      applyVm(engine.revealAnswer())
      return
    }
    if (target.closest('#p-retry')) {
      ;(document.getElementById('p-fill') as HTMLInputElement | null)?.focus() // 纯 UI：回到输入框再试
      return
    }
    if (target.closest('#p-submit')) {
      const fill = document.getElementById('p-fill') as HTMLInputElement | null
      if (fill) applyVm(engine.submitFill(fill.value))
      return
    }
    if (target.closest('#p-back')) {
      applyVm(engine.backspaceBuild()) // ⌫ 退格删末块（拼装串同步输入框）
      return
    }
    if (target.closest('#p-clear')) {
      applyVm(engine.clearBuild()) // 清空重拼
      return
    }
    const bt = target.closest<HTMLButtonElement>('.bt[data-tile]')
    if (bt && !bt.disabled) {
      applyVm(engine.tapBuildTile(Number(bt.dataset.tile))) // 点块线性追加
      return
    }
    const line = target.closest<HTMLElement>('.step-line')
    if (line) {
      applyVm(engine.toggleStepDetail(Number(line.dataset.step) as 1 | 2 | 3))
      return
    }
    const chip = target.closest<HTMLButtonElement>(".chip[data-pos]")
    if (chip && !chip.disabled) {
      applyVm(engine.pickPos(chip.dataset.pos as Pos))
      return
    }
    const opt = target.closest<HTMLButtonElement>(".opt[data-point]")
    if (opt && !opt.disabled) {
      applyVm(engine.togglePoint(opt.dataset.point!)) // 多选暂存（增/减），判分在「确定」
      return
    }
    if (target.closest('#p-confirm')) {
      applyVm(engine.submitPoints())
    }
  })
  pBody.addEventListener('keydown', (e) => {
    if ((e.target as HTMLElement).id !== 'p-fill' || e.key !== 'Enter') return
    const fill = e.target as HTMLInputElement
    applyVm(engine.submitFill(fill.value))
  })

  // 测验视图：输入即时登记（引擎驱动答题卡与门禁；题面不重建——焦点留在输入框）
  const qBody = $('q-body')
  qBody.addEventListener('input', (e) => {
    const inp = e.target as HTMLInputElement
    if (!inp.classList.contains('fill-inline')) return
    applyVm(engine.setQuizAnswer(Number(inp.dataset.i), inp.value))
  })
  qBody.addEventListener('click', (e) => {
    const target = e.target as Element
    if (target.closest('#q-start') || target.closest('#q-again')) {
      applyVm(engine.startQuiz()) // 新卷的引擎起点即计时起点，壳不另设零点
      return
    }
    if (target.closest('#q-tobook')) {
      showView('view-wrongbook') // 纯导航：错题本内容 11 票落地，会话与复盘不丢
      return
    }
    if (target.closest('[data-cheat]')) {
      openCheat() // 复盘结果卡的「打开速查表」入口：与顶栏同一个全表浮层
      return
    }
    const rrow = target.closest<HTMLButtonElement>('.rrow')
    if (rrow) {
      applyVm(engine.toggleReviewItem(Number(rrow.dataset.no))) // 复盘行整行可点：展开/收起讲解
    }
  })
  // 交卷按钮在 #q-submitbar（题面外的常驻元素），单独接线
  $('q-submit').addEventListener('click', () => applyVm(engine.submitQuiz()))

  // 错题本（11 票）：双维度切换是纯视图态（只重画本视图，不发命令）；
  // 「只练这个考点」确认文案来自引擎 vm，确认后以临时范围开组（长期范围不动——07 票机制）
  $('wb-toggle').addEventListener('click', (e) => {
    const btn = (e.target as Element).closest<HTMLElement>('[data-wb]')
    if (!btn) return
    wbMode = btn.dataset.wb as 'point' | 'word'
    for (const b of queryAll<HTMLElement>('#wb-toggle .seg-btn')) b.classList.toggle('on', b === btn)
    renderWrongbook(latestVm!) // 纯视图态切换：按最新 vm 只重画本视图，不发命令
  })
  $('wb-body').addEventListener('click', (e) => {
    const target = e.target as Element
    const onlyThis = target.closest<HTMLElement>('.only-this')
    if (onlyThis) {
      const g = latestVm!.wrongbook?.groups.find((x) => x.point === onlyThis.dataset.point)
      if (!g) return
      openConfirm({
        title: g.onlyThis.title,
        body: g.onlyThis.body,
        ok: g.onlyThis.ok,
        onOk: () => {
          applyVm(engine.startPractice(g.point))
        },
      })
      return
    }
    if (target.closest('.wb-redo')) {
      applyVm(engine.startRedo()) // 重做入口：队列隔天条目成组（不可重做时引擎拒绝并说明）
    }
  })

  // 学情报告（14 票）：导出按钮转发引擎命令（内容与文件名出自引擎；下载落地是壳的外部能力）
  // 05 票：题库导出入口在备份区旁，同一转发机制（vm.file → downloadFile）
  // 06 票：恢复内置题库同样先弹引擎文案的确认框，确认才发命令
  $('rep-body').addEventListener('click', (e) => {
    const target = e.target as Element
    if (target.closest('#rep-export-json')) {
      applyVm(engine.exportBackup())
      return
    }
    if (target.closest('#rep-export-txt')) {
      applyVm(engine.exportReport())
      return
    }
    if (target.closest('#rep-export-bank')) {
      applyVm(engine.exportBank())
      return
    }
    if (target.closest('#rep-restore-bank')) {
      const spec = latestVm!.bank?.restoreConfirm
      if (!spec) return
      openConfirm({
        title: spec.title,
        body: spec.body,
        ok: spec.ok,
        danger: true,
        onOk: () => {
          applyVm(engine.restoreBank())
        },
      })
    }
  })
  // 导入备份 / 导入题库：选文件 → 读文本 → 引擎把关 → 确认后才发落库命令。
  // 备份的确认文案先备好（vm.report.backup.importConfirm）；题库先跑引擎校验命令
  //（06 票导入即校验：vm.bankImport 报告随 vm 渲染，通过才开确认框——不过不落库）。
  // change 委托在静态容器上——文件输入随每次重渲染重建，直接挂监听会随旧 DOM 一起丢失
  $('rep-body').addEventListener('change', (e) => {
    const input = e.target as HTMLInputElement
    if (input.id !== 'rep-import-file' && input.id !== 'rep-import-bank-file') return
    const file = input.files?.[0]
    input.value = '' // 复位选择，允许紧接着重选同一份文件
    if (!file) return
    void file.text().then((text) => {
      if (input.id === 'rep-import-file') {
        const spec = latestVm!.report?.backup.importConfirm
        if (!spec) return
        openConfirm({
          title: spec.title,
          body: spec.body,
          ok: spec.ok,
          onOk: () => {
            applyVm(engine.importBackup(text))
          },
        })
        return
      }
      applyVm(engine.importBank(text)) // 校验报告 / 拒绝提示随 vm 呈现；失败路径到此为止
      const spec = latestVm!.bankImport?.confirm
      if (spec) {
        openConfirm({
          title: spec.title,
          body: spec.body,
          ok: spec.ok,
          onOk: () => {
            applyVm(engine.confirmBankImport())
          },
        })
      }
    })
  })

  // 弹层通用关闭机制：点遮罩 / Esc（新弹层注册进 MODAL_IDS 即得两路关闭；
  // 各弹层自己的 × / 取消 / 确定按钮在下方各自接）
  const MODAL_IDS = ['confirm-modal', 'profile-modal', 'cheat-modal', 'onboard-modal']
  for (const id of MODAL_IDS) {
    const backdrop = $(id)
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) backdrop.hidden = true
    })
  }
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return
    for (const id of MODAL_IDS) $(id).hidden = true
  })

  // 确认框按钮
  $('cf-ok').addEventListener('click', () => {
    $('confirm-modal').hidden = true
    const fn = cfOnOk
    cfOnOk = null
    fn?.()
  })
  $('cf-cancel').addEventListener('click', () => {
    $('confirm-modal').hidden = true
  })

  // 速查表全表浮层（05 票）：内容与数据模块同源、只吃 CHEAT——不接收题目上下文，
  // 「答题期间只有全表」由结构保证；提示行文案来自引擎 vm.cheatNote（作答态另有一句）
  const openCheat = () => {
    $('cheat-note').textContent = latestVm!.cheatNote
    $('cheat-modal').hidden = false
  }
  $('cheat-body').innerHTML = cheatFullHtml(CHEAT)
  $('btn-cheat-top').addEventListener('click', openCheat)
  $('cheat-close').addEventListener('click', () => {
    $('cheat-modal').hidden = true
  })

  // 首访引导两键：看方法页 = 纯导航（引擎已在创建命令里落档，跳过不需要命令）
  $('ob-view').addEventListener('click', () => {
    $('onboard-modal').hidden = true
    showView('view-method')
  })
  $('ob-skip').addEventListener('click', () => {
    $('onboard-modal').hidden = true
  })

  // 方法页（15 票）：速查表与浮层同源同渲染（同一函数、CHEAT 单一数据源）；
  // 例题与练习拦截卡走同一条 parts 渲染路径；内容与档案/会话状态无关，初始化画一次
  $('method-cheat').innerHTML = cheatFullHtml(CHEAT)
  $('method-example').innerHTML = methodExampleHtml()
  $('btn-cheat-method').addEventListener('click', openCheat)

  // 应用每次加载都从档案选择页开始（spec：不自动进入上次档案）
  applyVm(engine.openApp())
}
