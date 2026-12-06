import type { Engine, EngineDeps } from './types'
import { SEED_BANK } from '../data'
import { validateBank } from './validate'

export type { Engine, EngineDeps, EngineState, StorageAdapter, Clock, Rng } from './types'
export type { BankIssue, BankValidationReport } from './validate'

/**
 * 创建领域引擎。构造只完成依赖注入、零副作用（不写 storage）；
 * 一切状态变化须经命令发生。题库默认种子题库，测试可注入（含坏题库）。
 */
export function createEngine(deps: EngineDeps): Engine {
  const bank = deps.bank ?? SEED_BANK
  return {
    state: {},
    validateBank: () => validateBank(bank),
  }
}
