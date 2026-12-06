import type { Clock, Rng, StorageAdapter } from '../../src/engine/types'

/**
 * 测试替身三件套（spec Testing Decisions：内存 storage、固定 clock、种子 rng）。
 * 后续所有引擎测试共用，故其契约自身有测试把关（见 tests/doubles.test.ts）。
 */

export interface MemoryStorage extends StorageAdapter {
  /** 当前全部键（快照，用于断言副作用） */
  keys(): string[]
}

/** 内存 storage 适配器：行为对齐生产 localStorage 适配器（未命中返回 null） */
export function memoryStorage(): MemoryStorage {
  const map = new Map<string, string>()
  return {
    get: (key) => (map.has(key) ? map.get(key)! : null),
    set: (key, value) => {
      map.set(key, value)
    },
    remove: (key) => {
      map.delete(key)
    },
    keys: () => [...map.keys()],
  }
}

/** 固定 clock：now() 恒返回给定毫秒时间戳，供“隔天可重做/跨日统计”类用例快进 */
export function fixedClock(ms: number): Clock {
  return { now: () => ms }
}

/** 种子随机（mulberry32）：同种子必出同序列，输出恒在 [0,1)；引擎内一切随机只经注入的 rng */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
