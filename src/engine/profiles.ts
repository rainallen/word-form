/**
 * 档案存储（03 票）：索引与档案记录的读写、id 分配、命名空间清除、旧键迁移。
 * 纯函数模块：一切经注入的 storage，不持有状态。
 */
import type { ProfileRecord, StorageAdapter } from './types'
import {
  APP_NS,
  PROFILES_KEY,
  keysWithPrefix,
  legacyKeys,
  profileKey,
  profilePrefix,
  readDoc,
  writeDoc,
} from './persistence'

/** 档案索引：全局键 `wt.profiles` 的载荷（ids 顺序即选择页顺序；seq 单调递增不复用） */
export interface ProfileIndex {
  ids: string[]
  /** 已分配过的最大档案号（删除不回退——新档案 id 永不与历史命名空间冲突） */
  seq: number
}

/** 档案记录在命名空间内的叶子键：`wt.<id>.profile` */
const PROFILE_LEAF = 'profile'

export function loadIndex(storage: StorageAdapter): ProfileIndex | null {
  const idx = readDoc<ProfileIndex>(storage, PROFILES_KEY)
  if (idx === null || !Array.isArray(idx.ids)) return null
  const seq = Math.max(
    typeof idx.seq === 'number' ? idx.seq : 0,
    ...idx.ids.map((id) => Number(/^p(\d+)$/.exec(id)?.[1] ?? 0)),
  )
  return { ids: idx.ids.filter((id) => typeof id === 'string'), seq }
}

export function saveIndex(storage: StorageAdapter, index: ProfileIndex): void {
  writeDoc(storage, PROFILES_KEY, index)
}

export function loadProfileRecord(storage: StorageAdapter, profileId: string): ProfileRecord | null {
  const rec = readDoc<Omit<ProfileRecord, 'id'>>(storage, profileKey(profileId, PROFILE_LEAF))
  if (rec === null || typeof rec.name !== 'string') return null
  return {
    id: profileId,
    name: rec.name,
    sub: typeof rec.sub === 'string' ? rec.sub : '',
    av: typeof rec.av === 'number' ? rec.av : 0,
  }
}

export function saveProfileRecord(storage: StorageAdapter, record: ProfileRecord): void {
  const { id, ...rest } = record
  writeDoc(storage, profileKey(id, PROFILE_LEAF), rest)
}

/** 分配新档案 id：`p<seq+1>`，单调递增 */
export function allocateProfileId(index: ProfileIndex): { id: string; index: ProfileIndex } {
  const n = index.seq + 1
  return { id: `p${n}`, index: { ids: [...index.ids, `p${n}`], seq: n } }
}

/**
 * 索引读不出（缺失或损坏）时的兜底空索引：seq 从现存档案命名空间键推断，
 * 保证新档案 id 不与孤儿命名空间冲突。
 */
export function fallbackIndex(storage: StorageAdapter): ProfileIndex {
  let max = 0
  for (const key of keysWithPrefix(storage, `${APP_NS}.p`)) {
    const n = Number(/^wt\.p(\d+)\./.exec(key)?.[1] ?? 0)
    if (n > max) max = n
  }
  return { ids: [], seq: max }
}

/** 清除档案命名空间的全部键（档案记录 + 未来的练习/设置等一切数据） */
export function removeProfileKeys(storage: StorageAdapter, profileId: string): void {
  for (const key of keysWithPrefix(storage, profilePrefix(profileId))) {
    storage.remove(key)
  }
}

/**
 * 旧单档案版本键迁移：把应用前缀下除索引键以外的全部键搬进目标档案命名空间
 * （`wt.<rest>` → `wt.<id>.<rest>`，搬完即删旧键——迁移后旧键不复存在、不再被读取）。
 * 返回迁移的键数。
 */
export function migrateLegacyKeys(storage: StorageAdapter, targetProfileId: string): number {
  let moved = 0
  for (const key of legacyKeys(storage)) {
    const target = profileKey(targetProfileId, key.slice(APP_NS.length + 1))
    if (target === key) continue // 罕见：孤儿档案键恰好落在目标命名空间内，位置已对
    const value = storage.get(key)
    if (value === null) continue
    storage.set(target, value)
    storage.remove(key)
    moved++
  }
  return moved
}
