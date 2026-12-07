/**
 * 首页视图模型（13 票）：今日摘要五块 + 练习/测验大入口 + 「出题怎么选」说明卡。
 * 一切随档案数据变化的文案（空态行、正确率、范围/本轮进度、入口题数、说明卡的 N 值）
 * 都在此成文——壳零派生计算。当日还没有做完的题时，今日两块（今日练/今日正确率）
 * 整体不出现、换空态行；待重做/当前范围/本轮进度常驻（v2 设计：待重做与当前范围始终可见）。
 */
import type { Bank } from '../data/types'
import type { ProfileRecords } from './practice'
import { todayCount } from './practice'
import { allLeaves, type Settings } from './settings'
import type { HomeTileVm, HomeVm } from './types'

/** 首页摘要的输入（buildVm 已为错题本/设置备好同一批数据，共用不重读） */
export interface HomeInput {
  records: ProfileRecords
  bank: Bank
  settings: Settings
  /** 本轮已做（wt.<id>.round.done，完成顺序无关） */
  roundDone: readonly string[]
  now: number
  /** 当前档案名（头部标签） */
  name: string
}

/** 今日正确率文案（百分制取整；done 为 0 时调用方走空态，不会要文案） */
function rateLabel(clean: number, done: number): string {
  return `${Math.round((clean / done) * 100)}%`
}

/** 「出题怎么选」练习行：与 07 票一轮制行为一致（范围内未做优先、耗尽重置、上轮末尾靠后） */
const ALGO_PRACTICE =
  '范围内没做过的题 → 随机抽到本组题数，做完一题就记「本轮已做」→ 都做过时自动重置、重新洗牌开新一轮；上一轮末尾做过的题排到新轮靠后，避免隔天就重现。'

/** 「出题怎么选」测验行：与 09 票实际行为一致（近期加权 + 三级回退链 + 空态考频配比） */
function algoQuiz(recent: number): string {
  return `取近期练习（最近 ${recent} 次，设置页可调 1~5）里各考点出现的频次 → 按频次加权定各考点题数 → 同考点内先出没练过的题、再退回练过但不在近期的题、最后才让近期原题进卷（回退发生时卷面不做任何提示）；还没有近期练习时，按范围内考频配比出卷。`
}

export function homeVm(input: HomeInput): HomeVm {
  const today = todayCount(input.records.daily, input.now)

  // 待重做数与错题本队列卡同口径：题库演进后已不存在的 qid 不数（11 票 wrongbookVm 同规则）
  const redoCount = input.records.redo.filter((r) => input.bank.questions.some((q) => q.id === r.qid)).length

  // 当前范围块：全选显示「全部 27 / 27」，部分勾选显示「13 / 27」
  const total = allLeaves(input.bank.scope).length
  const on = input.settings.scope.length
  const scopeTile: HomeTileVm = {
    value: on === total ? '全部' : String(on),
    unit: on === total ? `${total} / ${total}` : `/ ${total}`,
    label: '当前范围 · 设置页可改',
  }

  // 本轮进度块：池 = 范围内题目（与 drawRound 同过滤）；done 只数池内的（范围改窄后重算）
  const scopeSet = new Set(input.settings.scope)
  const pool = input.bank.questions.filter((q) => scopeSet.has(q.point))
  const doneSet = new Set(input.roundDone)
  const roundTile: HomeTileVm =
    pool.length > 0
      ? {
          value: String(pool.filter((q) => doneSet.has(q.id)).length),
          unit: `/ ${pool.length}`,
          label: '本轮进度 · 一轮制',
        }
      : { value: '—', unit: null, label: '本轮进度 · 一轮制' }

  const tiles: HomeTileVm[] = []
  if (today.done > 0) {
    tiles.push(
      { value: String(today.done), unit: '题', label: '今日练' },
      { value: rateLabel(today.clean, today.done), unit: null, label: '今日正确率' },
    )
  }
  tiles.push(
    { value: String(redoCount), unit: '题', label: '待重做' },
    scopeTile,
    roundTile,
  )

  return {
    titleTag: `${input.name}的主场`,
    todayEmpty: today.done === 0 ? `今天还没练，来 ${input.settings.pcount} 题？` : null,
    tiles,
    practiceEntry: { note: `${input.settings.pcount} 题 · 一组十分钟内收尾`, action: '开始练习' },
    quizEntry: { note: `${input.settings.qcount} 题 · 模拟真实考试`, action: '开始测验' },
    algoPractice: ALGO_PRACTICE,
    algoQuiz: algoQuiz(input.settings.recent),
  }
}
