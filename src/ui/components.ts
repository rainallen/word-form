/**
 * 可复用讲解组件（05 票）：纯渲染函数——数据层形状 → HTML 字符串，零 DOM、零业务规则。
 * 供 06 拦截卡与解析组装、10 测验复盘、15 方法页复用；本票只接全表浮层。
 * 速查表渲染只吃数据模块（CHEAT），不吃任何题目上下文——「答题期间只有全表」由类型形状保证。
 */
import type { CheatGroup, CheatRef, Diagram, PartRole, SentencePart } from '../data'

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
