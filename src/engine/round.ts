/**
 * 练习一轮制（07 票）：按档案维护「本轮已做」，抽题永远优先范围内没做过的；
 * 本池耗尽自动重置洗牌开新轮，上一轮末尾做过的题排到新轮靠后（前半段避开）。
 * 轮档持久化在 wt.<id>.round；临时范围的题同样记「本轮已做」。
 */
import type { QuestionRecord } from '../data/types'
import { profileKey, readDoc, writeDoc } from './persistence'
import { shuffle } from './practice'
import type { Rng, StorageAdapter } from './types'

const ROUND_LEAF = 'round'

/** 轮档：done 按完成顺序追加（重置时取末尾作 bias） */
export interface RoundState {
  /** 本轮已做的题目 id（完成顺序） */
  done: string[]
  /** 上轮末尾做过的题（重置时算出；本轮内这些题排到非 bias 题之后） */
  bias: string[]
}

export function emptyRound(): RoundState {
  return { done: [], bias: [] }
}

export function loadRound(storage: StorageAdapter, profileId: string): RoundState {
  const doc = readDoc<Partial<RoundState>>(storage, profileKey(profileId, ROUND_LEAF))
  if (!doc) return emptyRound()
  return {
    done: Array.isArray(doc.done) ? [...new Set(doc.done)] : [],
    bias: Array.isArray(doc.bias) ? [...new Set(doc.bias)] : [],
  }
}

export function saveRound(storage: StorageAdapter, profileId: string, round: RoundState): void {
  writeDoc(storage, profileKey(profileId, ROUND_LEAF), round)
}

/** 一题做完（不看对错）记「本轮已做」 */
export function markDone(round: RoundState, qid: string): RoundState {
  return round.done.includes(qid) ? round : { ...round, done: [...round.done, qid] }
}

export interface RoundDraw {
  /** 本组题（洗牌后按 bias 分区取前 groupCount；不足则整组更短） */
  queue: QuestionRecord[]
  /** 抽题后的轮档（重置发生时已更新，调用方负责落盘） */
  round: RoundState
  /** 本次开组是否触发了重置开新轮 */
  reset: boolean
}

/**
 * 一轮制抽题：池 = 范围内（或临时范围的该考点）题目。
 * - 池内全部做完 → 重置：只清本池的「已做」（临时考点耗尽不误伤主轮），
 *   并把上轮末尾做过的 ⌈池/2⌉ 题记为 bias；
 * - bias 题稳定排到非 bias 题之后 → 新轮前半段（⌊池/2⌋ 题）必然避开上轮末尾。
 */
export function drawRound(pool: QuestionRecord[], round: RoundState, rng: Rng, groupCount: number): RoundDraw {
  const poolIds = new Set(pool.map((q) => q.id))
  const doneSet = new Set(round.done)
  let { done, bias } = round
  let reset = false
  if (pool.every((q) => doneSet.has(q.id))) {
    reset = true
    const doneInPool = round.done.filter((id) => poolIds.has(id)) // 完成顺序保留
    bias = doneInPool.slice(-Math.ceil(pool.length / 2))
    done = round.done.filter((id) => !poolIds.has(id))
  }
  const remainingDone = new Set(done)
  const shuffled = shuffle(
    pool.filter((q) => !remainingDone.has(q.id)),
    rng,
  )
  const biasSet = new Set(bias)
  const ordered = [
    ...shuffled.filter((q) => !biasSet.has(q.id)),
    ...shuffled.filter((q) => biasSet.has(q.id)),
  ]
  return { queue: ordered.slice(0, groupCount), round: { done, bias }, reset }
}
