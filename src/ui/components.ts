/**
 * 可复用讲解组件（05 票）：纯渲染函数——数据层形状 → HTML 字符串，零 DOM、零业务规则。
 * 供 06 拦截卡与解析组装、10 测验复盘、15 方法页复用；本票只接全表浮层。
 * 速查表渲染只吃数据模块（CHEAT），不吃任何题目上下文——「答题期间只有全表」由类型形状保证。
 * 10 票起吃引擎视图模型形状（QuizReviewRowVm）：仍零业务规则，只做形状 → HTML 映射。
 */
import type { CheatGroup, CheatRef, Diagram, PartRole, SentencePart } from '../data'
import type { QuizReviewRowVm } from '../engine'

/** 文本转义（壳层唯一转义源；题库作者手写 HTML 字段除外，沿 icptWhy 先例） */
export function esc(s: string): string {
  return s.replace(/[&<"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '"': '&quot;' })[c]!)
}

/** 速查表一行：<tr class> + 线索/结论两格（state 省略 = 全表普通行） */
function cheatRowHtml(row: [string, string], state?: 'hl' | 'dim'): string {
  const cls = state ? ` class="${state}"` : ''
  return `<tr${cls}><td>${esc(row[0])}</td><td>${esc(row[1])}</td></tr>`
}

/** 一张速查表分组卡：组名条 + 行表格（全表与相关条目 mini 共用外壳） */
function cheatCardHtml(g: CheatGroup, rowsHtml: string): string {
  return `<div class="cheat-card"><div class="cheat-g">${esc(g.g)}</div><table class="cheat-t">${rowsHtml}</table></div>`
}

/** 全表浮层 / 方法页共用：按词性分组的完整速查表（绝无按题高亮——不接收任何题目信息） */
export function cheatFullHtml(cheat: readonly CheatGroup[]): string {
  return cheat.map((g) => cheatCardHtml(g, g.rows.map((r) => cheatRowHtml(r)).join(''))).join('')
}

/**
 * 相关条目 mini（q6：答完该题才解锁）：cheatRefs 驱动——引用行 hl、同组其余行 dim。
 * 只渲染被引用的组；组名对不上速查表时静默跳过（cheatRefs 指向真实组/行由题库校验器把关）。
 */
export function cheatMiniHtml(refs: readonly CheatRef[], cheat: readonly CheatGroup[], note = '本题相关 · 做完该题即解锁'): string {
  const cards = refs
    .map((ref) => {
      const g = cheat.find((c) => c.g === ref.g)
      if (!g) return ''
      return cheatCardHtml(g, g.rows.map((r, i) => cheatRowHtml(r, ref.rows.includes(i) ? 'hl' : 'dim')).join(''))
    })
    .join('')
  return `<div class="cheat-mini"><div class="cheat-mini-head">相关速查 · <b>${esc(note)}</b></div><div class="cheat-mini-grid">${cards}</div></div>`
}

/* ---- 成分着色（parts 数据 → 着色句 + 图例；06 拦截卡与「标成分」、15 方法页复用） ---- */

/** 图例用成分角色档：名称（谓语与系动词同色，合并为一档）+ 色卡类（与 .pc-* 同一套色；adv 中性色 sn） */
const PART_ROLES: Readonly<Record<PartRole, { name: string; sw: string }>> = {
  subj: { name: '主语', sw: 's1' },
  pred: { name: '谓语 / 系动词', sw: 's2' },
  obj: { name: '宾语', sw: 's4' },
  attrib: { name: '定语', sw: 's5' },
  adv: { name: '状语', sw: 'sn' },
}

/** 一段成分：着色块 + 成分下标；空格段（含前置残余文本）带空洞或讲解形态的正确形式 */
function partSpanHtml(p: SentencePart, answer: string | null): string {
  if ('blank' in p) {
    const hole = answer ? `<b>${esc(answer)}</b>` : '<span class="pc-hole">&nbsp;</span>'
    return `<span class="pc pc-blank">${p.t ? `${esc(p.t)} ` : ''}${hole}<i>${esc(p.label)}</i></span>`
  }
  return `<span class="pc pc-${p.c}">${esc(p.t)}<i>${esc(p.label ?? '')}</i></span>`
}

/** 所给词胶囊（普通挖空句与成分着色句共用的同一标记，06 票从两处内联收拢） */
export function givenHtml(given: string): string {
  return `<span class="given">所给词 ${esc(given)}（原形）</span>`
}

/**
 * 成分着色句（严格按 parts 数据出图）：answer 给出时空格填正确形式（讲解形态），
 * 否则留空洞（作答 / 拦截形态）；given 给出时附所给词胶囊。
 */
export function partsSentenceHtml(
  parts: readonly SentencePart[],
  opts?: { answer?: string | null; given?: string },
): string {
  const spans = parts.map((p) => partSpanHtml(p, opts?.answer ?? null)).join(' ')
  const given = opts?.given ? givenHtml(opts.given) : ''
  return `<div class="sentence parts">${spans}${given}</div>`
}

/** 成分图例：只列本题出现的成分种类（按首次出现排序，同角色合并；空格单列并点名其成分位置） */
export function partsLegendHtml(parts: readonly SentencePart[]): string {
  const seen = new Set<string>()
  const items: string[] = []
  for (const p of parts) {
    const blank = 'blank' in p
    const key = blank ? 'blank' : p.c
    if (seen.has(key)) continue
    seen.add(key)
    const name = blank ? `空格 · ${p.label}` : PART_ROLES[p.c].name
    const sw = blank ? 's3' : PART_ROLES[p.c].sw
    items.push(`<span><i class="sw ${sw}"></i>${esc(name)}</span>`)
  }
  return `<div class="pc-legend">${items.join('')}</div>`
}

/**
 * 难题图解（仅 hard 题）：主系表 / 主谓宾着色示范 + 一句判定依据。
 * 图例按结构条件出项（无系动词不列系动词、无宾语不列宾语）；why 为题库作者手写 HTML（沿 icptWhy 先例不转义）。
 */
export function diagramHtml(d: Diagram, opts?: { title?: string }): string {
  const legend = `<div class="dg-legend"><span><i class="sw s1"></i>主语</span>${
    d.link ? '<span><i class="sw s2"></i>系动词</span>' : ''
  }<span><i class="sw s3"></i>${esc(d.blankLabel || '表语')}（空格）</span>${
    d.obj ? '<span><i class="sw s4"></i>宾语</span>' : ''
  }</div>`
  return `<div class="diagram">
  <div class="dg-title">${esc(opts?.title ?? '成分图解 · 着色标注（难题讲解默认展开）')}</div>
  <div class="dg-sentence">
    <span class="dg-sub">${esc(d.subj)}<i>主语</i></span>
    ${d.link ? `<span class="dg-link">${esc(d.link)}<i>系动词</i></span>` : ''}
    <span class="dg-blank">${esc(d.blank)}<i>${esc(d.blankLabel || '表语')}</i></span>
    ${d.obj ? `<span class="dg-obj">${esc(d.obj)}<i>宾语</i></span>` : ''}
    <span>.</span>
  </div>
  ${legend}
  <div class="dg-why"><b>判定依据：</b>${d.why}</div>
</div>`
}

/* ---- 讲解组装件（10 票收拢：练习解析与测验复盘共用的同一标记） ---- */

/** 判定线索清单（练习解析与测验复盘共用同一列表标记与编号） */
export function cluesListHtml(clues: readonly string[]): string {
  return `<ul class="clues">${clues.map((c, i) => `<li data-n="${i + 1}">${esc(c)}</li>`).join('')}</ul>`
}

/** 「打开速查表」入口按钮（练习解析 / 测验复盘共用；文案由调用方给——两处措辞不同） */
export function cheatBtnHtml(label: string): string {
  return `<button type="button" class="btn" data-cheat>${esc(label)}</button>`
}

/**
 * 测验复盘行讲解（10 票）：full = 线索清单 → 考点 → 形式对比与错因 →（hard 题）图解 → 相关速查；
 * simple = 考点 + 首条线索 + 相关速查。形式对比的作答/正确取自行上的 raw/answer（vm 单源）。
 */
export function reviewDetailHtml(row: QuizReviewRowVm, cheat: readonly CheatGroup[], miniNote: string): string {
  const d = row.detail
  const mini = cheatMiniHtml(d.cheatRefs, cheat, miniNote)
  if (d.kind === 'simple') {
    return `<div class="rv-block"><span class="rv-k">考点</span><span><span class="tag kp">${esc(d.point)}</span></span></div>
    <div class="rv-block"><span class="rv-k">线索</span><span class="rv-first">${esc(d.clue)}</span></div>
    ${mini}`
  }
  return `<div class="rv-block"><span class="rv-k">判定线索</span>${cluesListHtml(d.clues)}</div>
  <div class="rv-block"><span class="rv-k">考点</span><span><span class="tag kp">${esc(d.point)}</span>
    <span class="note">做题时藏、讲解时留</span></span></div>
  <div class="rv-block"><span class="rv-k">形式</span><span class="rv-form">
    <span class="wform"><span class="no">${esc(row.raw)}</span> → <span class="yes">${esc(row.answer)}</span></span>
    <span class="err-tag">${esc(d.wrong.text)}</span></span></div>
  ${d.diagram ? diagramHtml(d.diagram) : ''}
  ${mini}`
}

/* ---- 方法页例题（15 票）：成分图解完整走一遍 —— 与练习拦截卡同一条渲染路径 ---- */

/**
 * 例题的成分切分（原型 "The music sounds ___ (beautifully). in the hall"）。
 * 着色数据与题库 parts 同构——走 partsSentenceHtml/partsLegendHtml 渲染，
 * 方法页看到的着色图与练习里词性选错时的拦截卡是同一形态（同一函数、同一 CSS）。
 */
const METHOD_EXAMPLE_PARTS: readonly SentencePart[] = [
  { t: 'The music', c: 'subj', label: '主语' },
  { t: 'sounds', c: 'pred', label: '系动词' },
  { blank: true, label: '表语位置' },
  { t: 'in the hall.', c: 'adv', label: '状语' },
]

/**
 * 方法页图解例题（15 票）：着色句（讲解形态——空格填正确形式）+ 图例 + 一句判定依据
 * + 三步走查（判词性 / 定考点 / 定形式）。判定依据在此允许说完整推理链——
 * 这是讲解语境；练习拦截卡的 icptWhy 只说到成分位置为止，两者语境不同、不是同一字段。
 */
export function methodExampleHtml(): string {
  return `<div class="ex-meta"><span class="tag neutral">例题 · 主系表结构</span>
    <span class="tag kp">系动词后接形容词</span>
    <span class="note">考点标签讲解时才出现——做题界面从不露</span></div>
  ${partsSentenceHtml(METHOD_EXAMPLE_PARTS, { answer: 'beautiful', given: 'beautifully' })}
  ${partsLegendHtml(METHOD_EXAMPLE_PARTS)}
  <div class="icpt-why"><b>判定依据：</b>空格前的 sounds 是<b>系动词</b>（同类还有 look / smell / feel / taste / get / become）→ 这里缺<b>表语</b> → 表语必须用<b>形容词</b>；beautifully 是副词，进不了表语位置 → 去掉 -ly，填 <b>beautiful</b>。</div>
  <ol class="demo-steps">
    <li data-n="判词性"><b>sounds 是系动词</b>（同 look / smell / feel）→ 空格缺表语 → 这里要<b>形容词</b>，不是副词</li>
    <li data-n="定考点">系动词后接形容词 → 考点「系动词后接形容词」（速查表 · 形容词组第 1 条）；这类只叠加一种变化，选一项就够——空格里叠加两种变化的题（如 children's）可以多选再按「确定」</li>
    <li data-n="定形式">所给词 beautifully 是副词 → 去掉 -ly 还原成形容词 → 填 <b>beautiful</b></li>
  </ol>
  <p class="note">练习里第 1 步词性选错时，拦截卡自动展开的正是上面这种成分着色图；做题中卡在第 1 步，也可以随时用题卡上的「标成分」开关在原句上看成分。第 2 步选考点可多选、按「确定」提交：含没参与变化的选项会被拦下并给出文字线索。</p>`
}
