/**
 * 近期练习档案（09 票）：已完成练习组历史 + 累计练过集合，按档案持久化（wt.<id>.recent）。
 * 测验组卷的考点权重与原题回避都以它为准（spec v2 决策 3）：
 * - groups 只收**走完**的组（进入组末小结才算「已完成练习组」）；
 * - ever 在每题做完时累计（不看对错、含未走完组里已做完的题）——三级回退链第①②级的分界。
 */
import { RECENT_MAX } from './settings'
import { profileKey, readDoc, writeDoc } from './persistence'
import type { StorageAdapter } from './types'

const RECENT_LEAF = 'recent'

export interface RecentState {
  /** 累计练过的题目 id（去重；含未走完组里已做完的题） */
  ever: string[]
  /** 已完成练习组的题目 id（时间升序追加；只保留最近 RECENT_MAX 组，更旧的丢行——题目仍在 ever） */
  groups: string[][]
}

export function emptyRecent(): RecentState {
  return { ever: [], groups: [] }
}

/** 读近期练习档案：缺键/损坏/脏字段 → 逐段回落空（组数超上限只取最近） */
export function loadRecent(storage: StorageAdapter, profileId: string): RecentState {
  const doc = readDoc<Partial<RecentState>>(storage, profileKey(profileId, RECENT_LEAF))
  if (!doc) return emptyRecent()
  const strings = (xs: unknown): xs is string[] => Array.isArray(xs) && xs.every((x) => typeof x === 'string')
  return {
    ever: strings(doc.ever) ? [...new Set(doc.ever)] : [],
    groups: (Array.isArray(doc.groups) ? doc.groups : [])
      .filter(strings)
      .map((g) => [...new Set(g)])
      .slice(-RECENT_MAX),
  }
}

export function saveRecent(storage: StorageAdapter, profileId: string, recent: RecentState): void {
  writeDoc(storage, profileKey(profileId, RECENT_LEAF), recent)
}

/** 一题做完（不看对错）记「累计练过」——与轮档 markDone 同一调用点 */
export function markEver(recent: RecentState, qid: string): RecentState {
  return recent.ever.includes(qid) ? recent : { ...recent, ever: [...recent.ever, qid] }
}

/** 一组走完（进入组末小结）：推入近期组并裁到容量（调用点在 nextQuestion 越过末题时，一组只发生一次） */
export function commitGroup(recent: RecentState, qids: readonly string[]): RecentState {
  return { ...recent, groups: [...recent.groups, [...qids]].slice(-RECENT_MAX) }
}
