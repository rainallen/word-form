/**
 * 测验会话（08 票考试体验与交卷判分；10 票复盘讲解：错题排前、默认展开、对题简版）。
 * 会话是内存态（刷新即弃）；组卷本票为范围内考频配比（跟随近期练习的加权组卷在 09 票）。
 */
import type { QuestionRecord } from '../data/types'
import { canonicalForm } from './normalize'
import { gradeFill, redoEnqueue, shuffle } from './practice'
import type { ProfileRecords } from './practice'
import type { Rng } from './types'
import type { QuizResultVm, QuizReviewDetailVm, QuizSessionVm } from './types'

/** 测验会话（属于当前档案，进/删档案即作废） */
export interface QuizSession {
  /** 卷面题目（组卷定死，交卷前不重排） */
  queue: QuestionRecord[]
  /** 每题作答原文（null = 未答）；交卷判分统一走规范化（与练习同口径） */
  answers: (string | null)[]
  /** 开考时间（clock.now()）——交卷用时的权威起点 */
  startedAt: number
  /** 交卷时间；null = 进行中（速查表锁定、答题卡、交卷门禁都看它） */
  submittedAt: number | null
  /** 交卷判分结果（顺序同 queue）；交卷前为 null */
  graded: boolean[] | null
  /** 复盘行展开态（顺序同 queue；交卷时初始化为错题展开、对题收起）；交卷前为 null */
  reviewOpen: boolean[] | null
}

/**
 * 考频配比组卷（08 票行为；09 票在此基础上长出近期跟随与三级回退链）：
 * 每个考点在卷里的配额 ∝ 它在范围内题量中的占比（考频即题库配比），
 * 余额按小数部分大者优先、并列按出现序（同种子确定）；考点内经 rng 洗牌抽取、
 * 卷面再整体洗牌。范围内题目不足题数档位时整卷更短，不跨考点凑数。
 */
export function assembleQuiz(pool: QuestionRecord[], count: number, rng: Rng): QuestionRecord[] {
  const byPoint = new Map<string, QuestionRecord[]>()
  for (const q of pool) {
    const list = byPoint.get(q.point)
    if (list) list.push(q)
    else byPoint.set(q.point, [q])
  }
  const total = pool.length
  const want = Math.min(count, total)
  const quotas: { p: string; take: number; frac: number; i: number }[] = []
  let used = 0
  let i = 0
  for (const [p, list] of byPoint) {
    const share = (want * list.length) / total
    const base = Math.floor(share)
    quotas.push({ p, take: base, frac: share - base, i: i++ })
    used += base
  }
  let left = want - used
  for (const t of [...quotas].sort((a, b) => b.frac - a.frac || a.i - b.i)) {
    if (left <= 0) break
    if (t.take < byPoint.get(t.p)!.length) {
      t.take += 1
      left -= 1
    }
  }
  const picked = quotas.flatMap((t) => shuffle(byPoint.get(t.p)!, rng).slice(0, t.take))
  return shuffle(picked, rng)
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
  return session.queue.map((q, i) => gradeFill(q, session.answers[i] ?? '').correct)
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

function quizResultVm(quiz: QuizSession): QuizResultVm {
  const graded = quiz.graded!
  const correct = graded.filter(Boolean).length
  const total = quiz.queue.length
  const score = Math.round((correct / total) * 100)
  const durationLabel = formatDuration(quiz.submittedAt! - quiz.startedAt)
  // 错题排在所有对题之前（组内保持卷面顺序；no 保留卷内题号，讲解与答题卡同址）
  const order = quiz.queue
    .map((_, i) => i)
    .sort((a, b) => Number(graded[a]) - Number(graded[b])) // sort 稳定：错/对各自保持卷面顺序
  return {
    score,
    correct,
    total,
    durationLabel,
    line: `${score} 分 · 答对 ${correct} / ${total} 题 · 用时 ${durationLabel}`,
    note: '错题默认展开完整讲解（判定线索 → 考点 → 形式，难题带成分图解），对题收起只留对勾、可点开简版；相关速查按题给出（交卷后解锁）。本次错题已按「对 / 错」记入错题本与待重做队列——测验不记步骤错因，错因只在练习模式记录。',
    miniNote: '本题相关 · 交卷后按卷解锁',
    rows: order.map((i) => {
      const q = quiz.queue[i]!
      const ok = graded[i]!
      const raw = quiz.answers[i] ?? ''
      const expanded = quiz.reviewOpen![i]!
      const detail = reviewDetailVm(q, ok, raw)
      return {
        no: i + 1,
        pre: q.pre,
        post: q.post,
        given: q.given,
        raw,
        answer: q.answer,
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
  const total = quiz.queue.length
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
  const answered = quiz.answers.filter(isAnswered).length
  const remaining = total - answered
  return {
    questions: quiz.queue.map((q, i) => ({
      no: i + 1,
      pre: q.pre,
      post: q.post,
      given: q.given,
      answer: quiz.answers[i] ?? null,
    })),
    sheet: quiz.answers.map((a, i) => ({ no: i + 1, answered: isAnswered(a) })),
    answeredLabel: `已答 ${answered} / ${total}`,
    submitNote: remaining > 0 ? `还差 ${remaining} 题` : '全部答完，可以交卷',
    canSubmit: remaining === 0,
    lockTag: '速查表已锁定 · 交卷后解锁',
    suggestLabel,
    startedAtMs: quiz.startedAt,
    result: null,
  }
}
