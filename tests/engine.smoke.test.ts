import { describe, expect, it } from 'vitest'
import { fixedClock, memoryStorage, seededRng } from './helpers/doubles'
import { createEngine } from '../src/engine'

// 01 票冒烟：引擎以注入的 storage/clock/rng 构造。
// 命令面暂空——后续票（档案/设置/练习/测验/出口）在此接缝上逐个长出命令与状态。

describe('领域引擎骨架', () => {
  it('以内存 storage、固定 clock、种子 rng 构造，并给出初始状态', () => {
    const storage = memoryStorage()
    const engine = createEngine({
      storage,
      clock: fixedClock(Date.parse('2026-12-06T08:00:00+08:00')),
      rng: seededRng(20261206),
    })
    expect(engine).toBeDefined()
    expect(engine.state).toBeDefined()
  })

  it('构造零副作用：不向注入的 storage 写任何键', () => {
    const storage = memoryStorage()
    createEngine({
      storage,
      clock: fixedClock(0),
      rng: seededRng(1),
    })
    expect(storage.keys()).toEqual([])
  })
})
