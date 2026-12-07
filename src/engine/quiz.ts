/**
 * 测验会话与组卷（08 票考试体验与交卷判分；09 票组卷跟随近期练习；10 票复盘讲解）。
 * 会话是内存态（刷新即弃）；组卷按近期练习组考点频次加权、同考点内三级回退链回避近期原题，
 * 回退静默（卷面零提示）；空态（新档案/无近期数据/范围刚改）退回范围内考频配比（v1 行为）。
 * 复盘：错题排前、默认展开完整讲解，对题收起简版（toggleReviewItem 切换）。
 */
import type { QuestionRecord } from '../data/types'
import { canonicalForm } from './normalize'
import { gradeFill, redoEnqueue, shuffle } from './practice'
import type { ProfileRecords } from './practice'
import type { Rng } from './types'
import type { QuizResultVm, QuizReviewDetailVm, QuizSessionVm } from './types'

/** 卷上一题（08 票评审备案：收拢平行数组——题目/作答/判分/复盘展开同栖一格，下标对齐由形状保证） */
export interface QuizItem {
  q: QuestionRecord
  /** 学生作答原文（null = 未答）；交卷判分统一走规范化（与练习同口径） */
  answer: string | null
  /** 交卷判分（对/错）；交卷前为 null */
  correct: boolean | null
  /** 复盘行展开态（交卷时初始化为错题展开、对题收起，toggleReviewItem 切换）；交卷前为 null */
  open: boolean | null
}

/** 测验会话（属于当前档案，进/删档案即作废） */
export interface QuizSession {
  /** 卷面（组卷定死，交卷前不重排） */
  items: QuizItem[]
  /** 开考时间（clock.now()）——交卷用时的权威起点 */
  startedAt: number
  /** 交卷时间；null = 进行中（速查表锁定、答题卡、交卷门禁都看它） */
  submittedAt: number | null
}

/** 近期跟随组卷的输入（09 票）：近 N 组每组题目 id（时间升序）+ 累计练过集合 */
export interface RecentInput {
  groups: readonly (readonly string[])[]
  ever: ReadonlySet<string>
}

/** 已答判定：去首尾空白后非空才算已答（答题卡、交卷门禁共用） */
export function isAnswered(raw: string | null): boolean {
  return raw !== null && raw.trim() !== ''
}

/** 用时文案（mm:ss，分钟不封顶） */
export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

/** 交卷判分：与练习同口径的规范化判分（gradeFill 单源），只取对/错——测验不产生步骤级错因 */
export function gradeQuiz(session: QuizSession): boolean[] {
  return session.items.map((it) => gradeFill(it.q, it.answer ?? '').correct)
}

/** 交卷记档的错题载荷：题目 + 学生作答原文（错误形式进错题本展示） */
export interface QuizWrong {
  q: QuestionRecord
  raw: string
}

/**
 * 交卷记档（唯一写点，原子）：错题 upsert 进错题本与待重做队列。
 * 测验语义只记对/错——不带步骤错因（causes 置空），错因四类计数不动（那是练习的记档）；
 * 待重做入队与练习同规则（再错提最前、新错排队尾——redoEnqueue 单源）。
 */
export function commitQuizWrongs(records: ProfileRecords, wrongs: readonly QuizWrong[], now: number): ProfileRecords {
  for (const { q, raw } of wrongs) {
    const existing = records.wrongbook.find((w) => w.qid === q.id)
    if (existing) {
      existing.times += 1
      existing.lastAt = now
      existing.causes = []
      existing.lastWrong = raw.trim()
    } else {
      records.wrongbook.push({ qid: q.id, times: 1, lastAt: now, causes: [], lastWrong: raw.trim() })
    }
    records.redo = redoEnqueue(records.redo, q.id, now)
  }
  return records
}

/* ---- 组卷（09 票：近期跟随 + 三级回退链；空态退回考频配比） ---- */

/**
 * 组卷唯一入口：有近期练习数据且范围内权重非空 → 按频次加权 + 三级回退链；
 * 否则（新档案 / 无近期数据 / 范围刚改导致范围内无近期题）→ 考频配比（08 票行为）。
 */
export function assembleQuiz(
  pool: QuestionRecord[],
  count: number,
  rng: Rng,
  recent?: RecentInput,
): QuestionRecord[] {
  const byPoint = groupByPoint(pool)
  const weights = recent ? pointWeights(pool, recent.groups) : null
  if (weights && weights.size > 0) {
    return weightedQuiz(byPoint, pool.length, count, weights, recent!, rng)
  }
  return proportionalQuiz(byPoint, pool.length, count, rng)
}

/** 按考点分组（保池内出现序——并列打破的确定依据） */
function groupByPoint(pool: QuestionRecord[]): Map<string, QuestionRecord[]> {
  const byPoint = new Map<string, QuestionRecord[]>()
  for (const q of pool) {
    const list = byPoint.get(q.point)
    if (list) list.push(q)
    else byPoint.set(q.point, [q])
  }
  return byPoint
}

/** 近期各考点的出现频次（只计范围内的近期题——出范围的题不产生权重，权重表为空即空态） */
function pointWeights(pool: QuestionRecord[], groups: readonly (readonly string[])[]): Map<string, number> {
  const inPool = new Map(pool.map((q) => [q.id, q]))
  const weights = new Map<string, number>()
  for (const group of groups) {
    for (const qid of group) {
      const q = inPool.get(qid)
      if (!q) continue
      weights.set(q.point, (weights.get(q.point) ?? 0) + 1)
    }
  }
  return weights
}

/**
 * 最大余额配额分配（考频配比与近期加权共用骨架）：want 席按 basis 权重比例分给各考点，
 * 单考点不超过其容量；基额取整后小数余额从大到小 +1（并列按 basis 出现序），
 * 被容量压下来的缺额按同一优先序循环流转直到分完（Σ容量 ≥ want 由调用方保证）。
 */
function allocateSeats(
  basis: readonly { p: string; w: number }[],
  capOf: (p: string) => number,
  want: number,
): Map<string, number> {
  const seats = new Map<string, number>(basis.map((b) => [b.p, 0]))
  const totalW = basis.reduce((s, b) => s + b.w, 0)
  if (want <= 0 || basis.length === 0 || totalW <= 0) return seats
  let left = want
  const order = basis.map((b, i) => {
    const share = (want * b.w) / totalW
    const base = Math.min(Math.floor(share), capOf(b.p))
    seats.set(b.p, base)
    left -= base
    return { p: b.p, frac: share - Math.floor(share), i }
  })
  const byFrac = [...order].sort((a, b) => b.frac - a.frac || a.i - b.i)
  while (left > 0) {
    const before = left
    for (const { p } of byFrac) {
      if (left <= 0) break
      if (seats.get(p)! < capOf(p)) {
        seats.set(p, seats.get(p)! + 1)
        left -= 1
      }
    }
    if (left === before) break // 全场饱和（防御：调用方保证 Σ容量 ≥ want，不会走到）
  }
  return seats
}

/**
 * 考频配比组卷（08 票行为；09 票起作为空态回退）：
 * 每个考点在卷里的配额 ∝ 它在范围内题量中的占比（考频即题库配比）；
 * 考点内经 rng 洗牌抽取、卷面再整体洗牌。范围内题目不足题数档位时整卷更短，不跨考点凑数。
 */
function proportionalQuiz(
  byPoint: Map<string, QuestionRecord[]>,
  total: number,
  count: number,
  rng: Rng,
): QuestionRecord[] {
  const want = Math.min(count, total)
  const basis = [...byPoint].map(([p, list]) => ({ p, w: list.length }))
  const quotas = allocateSeats(basis, (p) => byPoint.get(p)!.length, want)
  const picked = [...quotas].flatMap(([p, take]) => shuffle(byPoint.get(p)!, rng).slice(0, take))
  return shuffle(picked, rng)
}

/**
 * 近期加权组卷（spec v2 决策 3）：
 * ① 各考点配额 ∝ 近期各组中该考点的出现频次（配额不越过范围内该考点题量）；
 * ② 加权考点全部到量仍有缺额 → 缺额按「池内剩余题量」配比补到其余考点（考频形状，保卷面多样性）；
 * ③ 同考点内候选三级回退链写死：未练过 → 练过但不在近期 → 近期原题（最后手段），各层内 rng 洗牌；
 * ④ 卷面整体洗牌——回退发生在哪级、哪道是原题，卷面零提示。
 */
function weightedQuiz(
  byPoint: Map<string, QuestionRecord[]>,
  total: number,
  count: number,
  weights: Map<string, number>,
  recent: RecentInput,
  rng: Rng,
): QuestionRecord[] {
  const want = Math.min(count, total)
  const capOf = (p: string) => byPoint.get(p)?.length ?? 0
  const seats = allocateSeats(
    [...weights].map(([p, w]) => ({ p, w })),
    capOf,
    want,
  )
  const seated = [...seats.values()].reduce((a, b) => a + b, 0)
  if (want - seated > 0) {
    const taken = (p: string) => seats.get(p) ?? 0
    const spare = [...byPoint]
      .map(([p, list]) => ({ p, w: list.length - taken(p) }))
      .filter((b) => b.w > 0)
    for (const [p, n] of allocateSeats(spare, (p) => capOf(p) - taken(p), want - seated)) {
      seats.set(p, taken(p) + n)
    }
  }
  const recentSet = new Set(recent.groups.flat())
  const picked: QuestionRecord[] = []
  for (const [p, take] of seats) {
    if (take <= 0) continue
    const cands = byPoint.get(p)!
    const chain = [
      ...shuffle(cands.filter((q) => !recent.ever.has(q.id)), rng), // ① 范围内同考点未练过
      ...shuffle(cands.filter((q) => recent.ever.has(q.id) && !recentSet.has(q.id)), rng), // ② 练过但不在近期
      ...shuffle(cands.filter((q) => recentSet.has(q.id)), rng), // ③ 近期原题（最后手段）
    ]
    picked.push(...chain.slice(0, take))
  }
  return shuffle(picked, rng)
}

/* ---- 视图模型（引擎唯一出口形状；壳零派生计算） ---- */

function quizResultVm(quiz: QuizSession): QuizResultVm {
  const correct = quiz.items.filter((it) => it.correct).length
  const total = quiz.items.length
  const score = Math.round((correct / total) * 100)
  const durationLabel = formatDuration(quiz.submittedAt! - quiz.startedAt)
  // 错题排在所有对题之前（组内保持卷面顺序；no 保留卷内题号，讲解与答题卡同址）
  const order = quiz.items
    .map((_, i) => i)
    .sort((a, b) => Number(quiz.items[a]!.correct) - Number(quiz.items[b]!.correct)) // sort 稳定：错/对各自保持卷面顺序
  return {
    score,
    correct,
    total,
    durationLabel,
    line: `${score} 分 · 答对 ${correct} / ${total} 题 · 用时 ${durationLabel}`,
    note: '错题默认展开完整讲解（判定线索 → 考点 → 形式，难题带成分图解），对题收起只留对勾、可点开简版；相关速查按题给出（交卷后解锁）。本次错题已按「对 / 错」记入错题本与待重做队列——测验不记步骤错因，错因只在练习模式记录。',
    miniNote: '本题相关 · 交卷后按卷解锁',
    rows: order.map((i) => {
      const it = quiz.items[i]!
      const ok = it.correct!
      const raw = it.answer ?? ''
      const expanded = it.open!
      const detail = reviewDetailVm(it.q, ok, raw)
      return {
        no: i + 1,
        pre: it.q.pre,
        post: it.q.post,
        given: it.q.given,
        raw,
        answer: it.q.answer,
        correct: ok,
        verdict: ok ? '✓ 对' : '✗ 错',
        errTag: detail.kind === 'full' ? detail.wrong.type : null,
        expanded,
        chevLabel: expanded ? '▴ 收起' : ok ? '▾ 简版' : '▾ 展开',
        detail,
      }
    }),
  }
}

/** 测验默认错因文案：不带练习语境（不说「第 2 步 / 解析」——测验无步骤无解析），线索清单就在本行讲解里 */
function quizDefaultRule(point: string): string {
  return `对照考点「${point}」的变形规则没套对——线索清单就在上方，逐条核对`
}

/** 每题讲解：错题 full（全部要素），对题 simple（考点 + 首条线索） */
function reviewDetailVm(q: QuestionRecord, correct: boolean, raw: string): QuizReviewDetailVm {
  if (correct) {
    return { kind: 'simple', point: q.point, clue: q.clues[0] ?? '', cheatRefs: q.cheatRefs }
  }
  // 错因归因与交卷判分同键（canonicalForm 单源）：wrong 映射命中 → 测验语境的默认 形式错
  const mapped = q.wrong[canonicalForm(raw)]
  const type = mapped?.type ?? '形式错'
  return {
    kind: 'full',
    point: q.point,
    clues: q.clues,
    wrong: { type, text: `${type} · ${mapped?.rule ?? quizDefaultRule(q.point)}` },
    // 图解档 / 线索档与练习解析同判别式：仅 hard 题带图解
    diagram: q.hard ? q.diagram ?? null : null,
    cheatRefs: q.cheatRefs,
  }
}

/** 测验会话视图模型（引擎唯一出口形状；壳零派生计算） */
export function quizVm(quiz: QuizSession | null): QuizSessionVm | null {
  if (!quiz) return null
  const total = quiz.items.length
  const suggestLabel = `建议用时 ${total} 分钟 · 自控节奏，不强制`
  if (quiz.submittedAt !== null) {
    return {
      questions: null,
      sheet: null,
      answeredLabel: null,
      submitNote: null,
      canSubmit: null,
      lockTag: '速查表已解锁 · 复盘与全表随时可查',
      suggestLabel,
      startedAtMs: null,
      result: quizResultVm(quiz),
    }
  }
  const answered = quiz.items.filter((it) => isAnswered(it.answer)).length
  const remaining = total - answered
  return {
    questions: quiz.items.map((it, i) => ({
      no: i + 1,
      pre: it.q.pre,
      post: it.q.post,
      given: it.q.given,
      answer: it.answer,
    })),
    sheet: quiz.items.map((it, i) => ({ no: i + 1, answered: isAnswered(it.answer) })),
    answeredLabel: `已答 ${answered} / ${total}`,
    submitNote: remaining > 0 ? `还差 ${remaining} 题` : '全部答完，可以交卷',
    canSubmit: remaining === 0,
    lockTag: '速查表已锁定 · 交卷后解锁',
    suggestLabel,
    startedAtMs: quiz.startedAt,
    result: null,
  }
}
