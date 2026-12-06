import { describe, expect, it } from 'vitest'
import { fixedClock, memoryStorage, seededRng } from './helpers/doubles'
import { createEngine } from '../src/engine'
import type { Engine } from '../src/engine'
import type { Bank } from '../src/data'
import type { MemoryStorage } from './helpers/doubles'

/**
 * 07 票引擎接缝测试：设置命令（两层树范围勾选 + 题数档位 + 近期练习次数）。
 * 只发命令、断言返回的视图模型与注入 storage 的副作用；术语按 spec：范围 / 档位 / 档案。
 */

const T0 = Date.parse('2026-12-06T08:00:00+08:00')

/** 两小组四叶子的范围树；题目为空（本文件只测设置，不开练习） */
const SETTINGS_BANK: Bank = {
  questions: [],
  cheat: [],
  scope: [
    { g: '形容词', leaves: ['比较级', '最高级'] },
    { g: '名词', leaves: ['单复数（规则）', '不可数名词'] },
  ],
}

function makeEngine(storage: MemoryStorage, bank: Bank): Engine {
  return createEngine({ storage, clock: fixedClock(T0), rng: seededRng(20261206), bank })
}

/** 建档 p1 并进入 */
function entered(storage = memoryStorage(), bank: Bank = SETTINGS_BANK): { engine: Engine; storage: MemoryStorage } {
  const engine = makeEngine(storage, bank)
  engine.openApp()
  engine.createProfile({ name: '小林', av: 0 })
  engine.selectProfile('p1')
  return { engine, storage }
}

/** 同一 storage 重开引擎（刷新模拟）：不建档、直接重进 p1 */
function reopened(storage: MemoryStorage, bank: Bank = SETTINGS_BANK): Engine {
  const engine = makeEngine(storage, bank)
  engine.openApp()
  engine.selectProfile('p1')
  return engine
}

describe('设置视图模型（进入档案后）', () => {
  it('未进入档案时 settings 为 null；范围命令拒绝', () => {
    const engine = makeEngine(memoryStorage(), SETTINGS_BANK)
    engine.openApp()
    expect(engine.openApp().settings).toBeNull()
    const vm = engine.setScopeLeaf('比较级', false)
    expect(vm.ok).toBe(false)
    expect(vm.notice).toContain('档案')
  })

  it('默认全部勾选：组态 on、计数与摘要行成文、无空范围警示、档位默认值', () => {
    const { engine } = entered()
    const s = engine.setScopeLeaf('比较级', true).settings! // 幂等勾选：借任意命令读 vm
    expect(s.groups.map((g) => g.g)).toEqual(['形容词', '名词'])
    expect(s.groups.every((g) => g.state === 'on')).toBe(true)
    expect(s.groups.every((g) => g.leaves.every((l) => l.on))).toBe(true)
    expect(s.groups.map((g) => g.count)).toEqual(['2 / 2 个考点', '2 / 2 个考点'])
    expect(s.scopeSummary).toBe('当前范围：4 / 4 个考点 —— 练习和测验都只在勾选的考点里出题')
    expect(s.emptyWarning).toBeNull()
    expect(s.pcount).toBe(10)
    expect(s.qcount).toBe(10)
    expect(s.recent).toBe(3)
  })
})

describe('范围命令（叶子 / 组头 / 全选 / 清空）', () => {
  it('勾掉一个叶子：该组转半选、计数与摘要行更新、持久化到档案命名空间', () => {
    const { engine, storage } = entered()
    const vm = engine.setScopeLeaf('比较级', false)
    expect(vm.ok).toBe(true)
    const s = vm.settings!
    expect(s.groups[0]).toMatchObject({ g: '形容词', state: 'part', count: '1 / 2 个考点' })
    expect(s.groups[0]!.leaves.find((l) => l.name === '比较级')!.on).toBe(false)
    expect(s.groups[1]!.state).toBe('on')
    expect(s.scopeSummary).toBe('当前范围：3 / 4 个考点 —— 练习和测验都只在勾选的考点里出题')
    expect(storage.get('wt.p1.settings')).not.toBeNull()

    // 同一 storage 重开引擎（刷新模拟）：勾选态仍在（selectProfile 不改设置，读它即可）
    expect(reopened(storage).selectProfile('p1').settings!.groups[0]!.state).toBe('part')
  })

  it('未知叶子拒绝，状态不变', () => {
    const { engine } = entered()
    const vm = engine.setScopeLeaf('不存在的考点', true)
    expect(vm.ok).toBe(false)
    expect(vm.settings!.scopeSummary).toContain('4 / 4')
  })

  it('组头反转：半选/全不选 → 全选；全选 → 全不选', () => {
    const { engine } = entered()
    engine.setScopeLeaf('比较级', false)
    const on = engine.setScopeGroup('形容词')
    expect(on.ok).toBe(true)
    expect(on.settings!.groups[0]).toMatchObject({ state: 'on', count: '2 / 2 个考点' })
    const off = engine.setScopeGroup('形容词')
    expect(off.settings!.groups[0]).toMatchObject({ state: 'off', count: '0 / 2 个考点' })
    expect(off.settings!.groups[0]!.leaves.every((l) => !l.on)).toBe(true)
  })

  it('未知组拒绝', () => {
    const { engine } = entered()
    expect(engine.setScopeGroup('动词').ok).toBe(false)
  })

  it('全选恢复默认；清空给警示文案、设置页出现空范围守卫提示', () => {
    const { engine } = entered()
    engine.setScopeLeaf('比较级', false)
    const all = engine.selectAllScope()
    expect(all.ok).toBe(true)
    expect(all.settings!.groups.every((g) => g.state === 'on')).toBe(true)

    const none = engine.clearScope()
    expect(none.ok).toBe(true)
    expect(none.notice).toContain('范围已清空')
    expect(none.settings!.groups.every((g) => g.state === 'off')).toBe(true)
    expect(none.settings!.scopeSummary).toBe('当前范围：0 / 4 个考点 —— 练习和测验都只在勾选的考点里出题')
    expect(none.settings!.emptyWarning).toContain('勾选')
    expect(engine.selectAllScope().settings!.emptyWarning).toBeNull()
  })

  it('范围按档案隔离：p1 清空不影响 p2 的默认全部', () => {
    const { engine } = entered()
    engine.createProfile({ name: '小红', av: 1 })
    engine.clearScope()
    expect(engine.selectProfile('p2').settings!.groups.every((g) => g.state === 'on')).toBe(true)
    expect(engine.selectProfile('p1').settings!.groups.every((g) => g.state === 'off')).toBe(true)
  })
})

describe('题数档位与近期练习次数（updateSettings）', () => {
  it('练习档位 5/10/15/20、测验 10/15/20、近期 1~5：合法值生效并持久化', () => {
    const { engine, storage } = entered()
    const vm = engine.updateSettings({ pcount: 5, qcount: 15, recent: 1 })
    expect(vm.ok).toBe(true)
    expect(vm.settings).toMatchObject({ pcount: 5, qcount: 15, recent: 1 })
    expect(storage.get('wt.p1.settings')).toContain('"pcount":5')

    expect(reopened(storage).setScopeLeaf('比较级', true).settings).toMatchObject({ pcount: 5, qcount: 15, recent: 1 })
  })

  it('档位外的值拒绝且不落盘', () => {
    const { engine } = entered()
    for (const patch of [{ pcount: 7 }, { pcount: 0 }, { qcount: 12 }, { recent: 0 }, { recent: 6 }]) {
      const vm = engine.updateSettings(patch)
      expect(vm.ok).toBe(false)
      expect(vm.notice).toContain('档位')
      expect(vm.settings).toMatchObject({ pcount: 10, qcount: 10, recent: 3 })
    }
  })

  it('损坏/超前的设置文档读入回落默认', () => {
    const storage = memoryStorage()
    const { engine } = entered(storage) // 先建档（避免预写键占掉 p1 段），再写坏文档
    storage.set('wt.p1.settings', '{"schemaVersion":999,"data":{}}')
    const vm = engine.setScopeLeaf('比较级', false)
    expect(vm.ok).toBe(true)
    expect(vm.settings!.groups[0]!.count).toBe('1 / 2 个考点')
    expect(vm.settings!.pcount).toBe(10)
  })
})
