/**
 * 领域引擎的唯一接缝（spec：架构与技术栈）。
 * 引擎零 DOM 依赖；一切外部能力在构造时注入，测试传内存 storage / 固定 clock / 种子 rng。
 */
import type { Bank } from '../data/types'
import type { BankValidationReport } from './validate'

/** storage 适配器：按键读写（生产 = localStorage，测试 = 内存 map） */
export interface StorageAdapter {
  get(key: string): string | null
  set(key: string, value: string): void
  remove(key: string): void
}

/** clock：引擎内一切时间只经此处（测试传固定时间或手动快进） */
export interface Clock {
  now(): number
}

/** rng：引擎内一切随机只经此处，返回 [0,1)（测试传种子随机） */
export type Rng = () => number

export interface EngineDeps {
  storage: StorageAdapter
  clock: Clock
  rng: Rng
  /** 题库（默认种子题库；测试注入坏题库验证校验器守门） */
  bank?: Bank
}

/** 引擎状态：命令进、新状态出。当前为骨架占位，后续票在此累积档案/设置/练习/测验等状态。 */
export interface EngineState {}

/** 引擎对外只暴露命令式 API；命令面逐票长出（validateBank / selectProfile / startPractice / …）。 */
export interface Engine {
  readonly state: Readonly<EngineState>
  /** 题库校验命令（02 票）：报告是视图模型，可直接呈现 */
  validateBank(): BankValidationReport
}
