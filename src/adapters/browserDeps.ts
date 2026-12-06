import type { EngineDeps, StorageAdapter } from '../engine'

/** 生产 storage 适配器：localStorage（档案命名空间键在持久化票落地） */
const localStorageAdapter: StorageAdapter = {
  get: (key) => globalThis.localStorage.getItem(key),
  set: (key, value) => {
    globalThis.localStorage.setItem(key, value)
  },
  remove: (key) => {
    globalThis.localStorage.removeItem(key)
  },
}

/** 生产装配：浏览器环境的三项依赖（内存/固定/种子版本仅存在于测试） */
export function browserDeps(): EngineDeps {
  return {
    storage: localStorageAdapter,
    clock: { now: () => Date.now() },
    rng: Math.random,
  }
}
