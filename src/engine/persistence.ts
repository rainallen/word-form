/**
 * 持久化键方案与文档读写（spec：持久化与档案）。
 * - 全局档案索引键：`wt.profiles`
 * - 档案命名空间键：`wt.<profileId>.<leaf>`（每档案独立）
 * - 每份写出的数据带 schemaVersion；读入做版本校验（迁移链随版本演进在此接入）
 */
import type { StorageAdapter } from './types'

/** 应用级键前缀（word-trans） */
export const APP_NS = 'wt'

/** 全局档案索引键 */
export const PROFILES_KEY = `${APP_NS}.profiles`

/** 全局首访引导标记键（15 票）：出现一次即写入，非档案数据（不属任何命名空间） */
export const ONBOARD_KEY = `${APP_NS}.onboard`

/** 全局已导入题库键（06 票）：非档案数据（不属任何命名空间），在 bankio 定义载荷 */
export const BANK_STORE_KEY = `${APP_NS}.bank`

/** 当前持久化结构版本 */
export const SCHEMA_VERSION = 1

/** 带版本的数据文档（一切持久化载荷的统一外壳） */
export interface Doc<T> {
  schemaVersion: number
  data: T
}

/** 档案命名空间键：`wt.<id>.<leaf>` */
export function profileKey(profileId: string, leaf: string): string {
  return `${APP_NS}.${profileId}.${leaf}`
}

/** 档案命名空间前缀（删除档案时整段清除） */
export function profilePrefix(profileId: string): string {
  return `${APP_NS}.${profileId}.`
}

/** 读入数据文档：缺键 / JSON 损坏 / 版本超前 → null（版本迁移链随新版本在此扩展） */
export function readDoc<T>(storage: StorageAdapter, key: string): T | null {
  const raw = storage.get(key)
  if (raw === null) return null
  try {
    const doc = JSON.parse(raw) as Doc<T> | null
    if (typeof doc !== 'object' || doc === null) return null
    if (doc.schemaVersion !== SCHEMA_VERSION) return null
    return doc.data
  } catch {
    return null
  }
}

/** 写出数据文档（带 schemaVersion 外壳） */
export function writeDoc<T>(storage: StorageAdapter, key: string, data: T): void {
  const doc: Doc<T> = { schemaVersion: SCHEMA_VERSION, data }
  storage.set(key, JSON.stringify(doc))
}

/** 以前缀枚举全部键（依赖注入的 keys()，不触碰 storage 内部） */
export function keysWithPrefix(storage: StorageAdapter, prefix: string): string[] {
  return storage.keys().filter((k) => k.startsWith(prefix))
}

/**
 * 旧单档案版本的键：应用前缀下、除档案索引键以外的全部键，
 * 但排除已带档案段的键（`wt.p<N>.*` 是本版命名空间，不是旧版数据——
 * 索引缺失/损坏时误迁会造成 `wt.p1.p1.*` 双重嵌套并覆盖档案记录）
 * 与全局键（`wt.onboard` 首访引导、`wt.bank` 已导入题库——都不是旧版数据）。
 * （旧版本无档案概念，键形如 `wt.settings`；检测到即整段迁入第一个档案）
 */
export function legacyKeys(storage: StorageAdapter): string[] {
  return storage.keys().filter(
    (k) =>
      k.startsWith(`${APP_NS}.`) &&
      k !== PROFILES_KEY &&
      k !== ONBOARD_KEY &&
      k !== BANK_STORE_KEY &&
      !/^wt\.p\d+\./.test(k),
  )
}
