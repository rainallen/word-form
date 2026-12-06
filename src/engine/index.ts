import type { Engine, EngineDeps } from './types'

export type { Engine, EngineDeps, EngineState, StorageAdapter, Clock, Rng } from './types'

/**
 * 创建领域引擎。构造只完成依赖注入、零副作用（不写 storage）；
 * 一切状态变化须经后续票加入的命令发生。
 */
export function createEngine(deps: EngineDeps): Engine {
  void deps // 骨架阶段仅持有依赖；命令面暂空，命令加入后 deps 即被使用
  return { state: {} }
}
