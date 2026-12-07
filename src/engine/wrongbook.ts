/**
 * 错题本与待重做队列（11 票）：双维度视图模型 + 重做抽题。
 * 错题驱动而非范围驱动——队列、重做一律不看设置范围（那是常规练习与测验的规则）；
 * 隔天（自然日）门槛、变式优先/回退原题、再错排最前的结算都在此单源。
 */
import type { QuestionRecord } from '../data/types'
import type { ProfileRecords, RedoItem, WrongRecord } from './practice'
import type { RedoRowVm, WordRowVm, WrongRowVm, WrongbookGroupVm, WrongbookVm } from './types'

/** 自然日差（本地日历日，不受 DST 影响）：to 晚于 from 几个自然日；同日为 0 */
export function dayGap(from: number, to: number): number {
  const a = new Date(from)
  const b = new Date(to)
  const dayA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())
  const dayB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate())
  return Math.round((dayB - dayA) / 86_400_000)
}

/** 隔天（自然日）起可重做：入队当天不可做（spec 故事 50） */
export function isRedoEligible(item: RedoItem, now: number): boolean {
  return dayGap(item.queuedAt, now) >= 1
}

/** 重做出题的排除集：本轮已做过的、本组已占用的、待重做队列里的（队里的题各有各的重做回合） */
export interface RedoServingOpts {
  roundDone: ReadonlySet<string>
  used: ReadonlySet<string>
  queued: ReadonlySet<string>
}

/**
 * 重做出题（变式优先 / 回退原题）：优先**同考点同变式组、未做过**的变式题
 * （「未做过」= 不在本轮已做、未被本组占用、也不在待重做队列里）；候选用尽或
 * 题库无变式标注 → 出原题（无变式数据时直接原题，spec 故事 51）。
 */
export function pickRedoServing(
  bank: readonly QuestionRecord[],
  original: QuestionRecord,
  opts: RedoServingOpts,
): QuestionRecord {
  if (original.variantGroup !== undefined) {
    const variant = bank.find(
      (x) =>
        x.id !== original.id &&
        x.point === original.point &&
        x.variantGroup === original.variantGroup &&
        !opts.roundDone.has(x.id) &&
        !opts.used.has(x.id) &&
        !opts.queued.has(x.id),
    )
    if (variant) return variant
  }
  return original
}

/* ---- 视图模型（引擎唯一出口形状；壳零派生计算） ---- */

/** 最近记错日期文案（MM-DD，本地日历日） */
function dateLabel(ms: number): string {
  const d = new Date(ms)
  return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** 测验来源错题的标签（测验只记对错、无步骤错因；错题本行与学情报告错因分布共用） */
export const QUIZ_WRONG_LABEL = '测验记错'

/** 错因标签：练习来源列错因名；测验来源（无步骤错因）点名测验语义（错题本与学情报告共用） */
export function causeLabelOf(w: WrongRecord): string {
  return w.causes.length > 0 ? w.causes.join('、') : QUIZ_WRONG_LABEL
}

/** 「只练这个考点」确认弹窗文案（引擎成文；确认后以临时范围开组，不动长期范围） */
function onlyThisConfirm(point: string): WrongbookGroupVm['onlyThis'] {
  return {
    title: `本次只练【${point}】？`,
    body: `将以临时范围开始一组练习：只出「${point}」的题（优先没做过的），设置页的长期范围保持不变。`,
    ok: '开始练习',
  }
}

/**
 * 按单词聚合行（14 票从 wrongbookVm 抽出单源）：同一所给词聚合——次数求和、考点/错因/日期取最近一次，
 * 次数降序（并列按最近记错、再并列按词序）。错题本「按单词」维度与学情报告「高频错词」同源共用。
 */
export function wordRows(entries: readonly { w: WrongRecord; q: QuestionRecord }[]): WordRowVm[] {
  const byWord = new Map<string, { word: string; times: number; latest: { w: WrongRecord; q: QuestionRecord } }>()
  for (const e of entries) {
    const cur = byWord.get(e.q.given)
    if (!cur) byWord.set(e.q.given, { word: e.q.given, times: e.w.times, latest: e })
    else {
      cur.times += e.w.times
      if (e.w.lastAt > cur.latest.w.lastAt) cur.latest = e
    }
  }
  return [...byWord.values()]
    .sort((a, b) => b.times - a.times || b.latest.w.lastAt - a.latest.w.lastAt || a.word.localeCompare(b.word))
    .map((v) => ({
      word: v.word,
      times: v.times,
      point: v.latest.q.point,
      causeLabel: causeLabelOf(v.latest.w),
      dateLabel: dateLabel(v.latest.w.lastAt),
    }))
}

/**
 * 错题本视图模型：待重做队列 + 双维度（按考点分组 / 按单词列表）同出一份错题数据。
 * 队列徽标预告重做会出什么（变式 / 原题 · 已隔 N 天 / 今天错的），隔天门槛决定行内可重做。
 */
export function wrongbookVm(
  records: ProfileRecords,
  bank: readonly QuestionRecord[],
  roundDone: readonly string[],
  now: number,
): WrongbookVm {
  const byId = new Map(bank.map((q) => [q.id, q]))
  const doneSet = new Set(roundDone)
  const queuedItem = new Map(records.redo.map((r) => [r.qid, r]))

  const queue: RedoRowVm[] = []
  for (const item of records.redo) {
    const q = byId.get(item.qid)
    if (!q) continue // 题库演进后已不存在的题：不展示（也不可重做）
    const gap = dayGap(item.queuedAt, now)
    const eligible = gap >= 1
    // 队列行只做预告：变式可用性按「本轮未做过且不在队列里」判断（会话占用无从谈起）
    const variant = pickRedoServing(bank, q, { roundDone: doneSet, used: new Set(), queued: new Set(queuedItem.keys()) })
    queue.push({
      qid: q.id,
      point: q.point,
      pre: q.pre,
      post: q.post,
      given: q.given,
      badge: !eligible ? '今天错的 · 明天才可重做' : variant.id !== q.id ? '变式 · 未做过' : `原题 · 已隔 ${gap} 天`,
      canRedo: eligible,
    })
  }
  const canRedo = queue.some((r) => r.canRedo)

  // 错题本条目（跳过题库里已不存在的 qid）
  const entries = records.wrongbook.flatMap((w) => {
    const q = byId.get(w.qid)
    return q ? [{ w, q }] : []
  })

  const rowOf =
    (queued: ReadonlyMap<string, RedoItem>) =>
    ({ w, q }: { w: WrongRecord; q: QuestionRecord }): WrongRowVm => {
      const item = queued.get(q.id)
      return {
        qid: q.id,
        pre: q.pre,
        post: q.post,
        given: q.given,
        answer: q.answer,
        lastWrong: w.lastWrong || null,
        causeLabel: causeLabelOf(w),
        dateLabel: dateLabel(w.lastAt),
        times: w.times,
        inQueue: item !== undefined,
        canRedo: item !== undefined && isRedoEligible(item, now),
      }
    }

  // 按考点分组（薄弱排序：条目数降序，并列按最近记错时间，再并列按考点名——稳定）
  const byPoint = new Map<string, { w: WrongRecord; q: QuestionRecord }[]>()
  for (const e of entries) {
    const list = byPoint.get(e.q.point)
    if (list) list.push(e)
    else byPoint.set(e.q.point, [e])
  }
  const groupLists = [...byPoint.entries()].map(([point, list]) => ({ point, list }))
  groupLists.sort(
    (a, b) =>
      b.list.length - a.list.length ||
      Math.max(...b.list.map((e) => e.w.lastAt)) - Math.max(...a.list.map((e) => e.w.lastAt)) ||
      a.point.localeCompare(b.point),
  )
  const maxCount = groupLists.length > 0 ? groupLists[0]!.list.length : 0
  const groups: WrongbookGroupVm[] = groupLists.map(({ point, list }) => ({
    point,
    countLabel: `${list.length} 条错题`,
    // 薄弱考点 = 条目数并列最多且 ≥2（单条错题不成「薄弱」模式）
    weak: list.length >= 2 && list.length === maxCount,
    rows: [...list].sort((a, b) => b.w.lastAt - a.w.lastAt).map(rowOf(queuedItem)),
    onlyThis: onlyThisConfirm(point),
  }))

  // 按单词列表（同一 given 词的全部错题记录聚合：次数求和、其余取最近一次）
  const words: WordRowVm[] = wordRows(entries)

  const empty = entries.length === 0
  return {
    badge: entries.length, // 错题本 tab 常驻 badge = 条目数（不是队列数）
    queueTitle: `待重做 · ${queue.length} 题`,
    queue,
    canRedo,
    redoGateNote: !canRedo && queue.length > 0 ? '今天的错题要过一晚才能重做——明天再来，隔天回忆才有效' : null,
    queueEmptyNote: queue.length === 0 && !empty ? '队列是空的：记错的题隔天自动可重做，重做全链路对才移出。' : null,
    groups,
    words,
    emptyHint: empty ? '还没有错题——练习和测验里记错的题会自动进这里；隔天可以重做，重做全链路对才移出队列。' : null,
  }
}
