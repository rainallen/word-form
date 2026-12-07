import { describe, expect, it } from 'vitest'
import { fixedClock, memoryStorage, seededRng } from './helpers/doubles'
import { createEngine } from '../src/engine'
import type { Engine } from '../src/engine'
import type { MemoryStorage } from './helpers/doubles'

/**
 * 03 票引擎接缝测试：档案与命名空间持久化。
 * 只发命令、断言返回的视图模型与注入 storage 的副作用（spec Testing Decisions）。
 */

const T0 = Date.parse('2026-12-06T08:00:00+08:00')

function newEngine(storage: MemoryStorage): Engine {
  return createEngine({
    storage,
    clock: fixedClock(T0),
    rng: seededRng(20261206),
  })
}

describe('打开应用（openApp）', () => {
  it('首启无任何键：返回空档案列表与空态提示，且不向 storage 写任何键', () => {
    const storage = memoryStorage()
    const vm = newEngine(storage).openApp()
    expect(vm.ok).toBe(true)
    expect(vm.profiles).toEqual([])
    expect(vm.current).toBeNull()
    expect(vm.pickHint).toContain('新建档案')
    expect(vm.nav).toBe('pick')
    expect(storage.keys()).toEqual([])
  })
})

describe('新建档案（createProfile）', () => {
  it('持久化档案索引与档案记录：键按档案命名空间、载荷带 schemaVersion', () => {
    const storage = memoryStorage()
    const engine = newEngine(storage)
    engine.openApp()
    const vm = engine.createProfile({ name: '  小林  ', av: 1 })

    expect(vm.ok).toBe(true)
    expect(vm.profiles).toEqual([{ id: 'p1', name: '小林', sub: '学生', av: 1 }])
    expect(vm.pickHint).toBeNull()

    // 全局索引 + 首个档案的命名空间记录（wt.p1.profile）+ 首访引导落档（15 票：与提示同命令写入）
    expect(storage.keys().sort()).toEqual(['wt.onboard', 'wt.p1.profile', 'wt.profiles'])
    expect(JSON.parse(storage.get('wt.onboard')!).data).toBe(true)
    const index = JSON.parse(storage.get('wt.profiles')!) as { schemaVersion: number; data: { ids: string[]; seq: number } }
    expect(index.schemaVersion).toBe(1)
    expect(index.data).toEqual({ ids: ['p1'], seq: 1 })
    const record = JSON.parse(storage.get('wt.p1.profile')!) as { schemaVersion: number; data: { name: string; sub: string; av: number } }
    expect(record).toEqual({ schemaVersion: 1, data: { name: '小林', sub: '', av: 1 } })
  })

  it('第二个档案拿到独立 id 与独立命名空间键', () => {
    const storage = memoryStorage()
    const engine = newEngine(storage)
    engine.createProfile({ name: '小林', av: 0 })
    const vm = engine.createProfile({ name: '小芳', av: 2 })

    expect(vm.ok).toBe(true)
    expect(vm.profiles.map((p) => p.id)).toEqual(['p1', 'p2'])
    expect(storage.get('wt.p2.profile')).toContain('小芳')
  })

  it('非法输入被拒绝且不写 storage：空名、超长名、越界头像色', () => {
    const storage = memoryStorage()
    const engine = newEngine(storage)
    engine.openApp()

    const bad: Array<{ name: string; av: number }> = [
      { name: '   ', av: 0 },
      { name: '九个字的名字不行啊', av: 0 },
      { name: '小林', av: 5 },
      { name: '小林', av: -1 },
      { name: '小林', av: 1.5 },
    ]
    for (const input of bad) {
      const vm = engine.createProfile(input)
      expect(vm.ok).toBe(false)
      expect(vm.notice).toBeTruthy()
    }
    expect(engine.state.profiles).toEqual([])
    expect(storage.keys()).toEqual([])
  })
})

describe('进入档案（selectProfile）', () => {
  it('设当前档案、导航到首页并给出含名字的欢迎语；未知 id 被拒绝', () => {
    const storage = memoryStorage()
    const engine = newEngine(storage)
    engine.createProfile({ name: '小林', av: 0 })

    const vm = engine.selectProfile('p1')
    expect(vm.ok).toBe(true)
    expect(vm.nav).toBe('home')
    expect(vm.current).toEqual({ id: 'p1', name: '小林', sub: '学生', av: 0 })
    expect(vm.notice).toContain('小林')

    const bad = engine.selectProfile('p404')
    expect(bad.ok).toBe(false)
    expect(bad.current?.id).toBe('p1') // 状态未变
  })

  it('每次加载都从选择页开始：新引擎实例（同 storage）不记得上次进入的是谁', () => {
    const storage = memoryStorage()
    const first = newEngine(storage)
    first.createProfile({ name: '小林', av: 0 })
    first.createProfile({ name: '小芳', av: 1 })
    first.selectProfile('p2')

    const reloaded = newEngine(storage).openApp()
    expect(reloaded.current).toBeNull()
    expect(reloaded.nav).toBe('pick')
    expect(reloaded.profiles.map((p) => p.name)).toEqual(['小林', '小芳'])
  })
})

describe('命名空间隔离（两个档案各自产生数据后互不可见）', () => {
  it('改名只写自己命名空间的键，另一个档案的记录原封不动', () => {
    const storage = memoryStorage()
    const engine = newEngine(storage)
    engine.createProfile({ name: '小林', av: 0 })
    engine.createProfile({ name: '小芳', av: 1 })
    const before = storage.get('wt.p2.profile')

    const vm = engine.renameProfile('p1', { name: '大林', av: 3 })

    expect(vm.ok).toBe(true)
    expect(vm.profiles.map((p) => p.name)).toEqual(['大林', '小芳'])
    expect(JSON.parse(storage.get('wt.p1.profile')!).data).toEqual({ name: '大林', sub: '', av: 3 })
    expect(storage.get('wt.p2.profile')).toBe(before) // B 的数据未被 A 的操作触碰
  })

  it('档案各自的记录键独立存在，互不覆盖', () => {
    const storage = memoryStorage()
    const engine = newEngine(storage)
    engine.createProfile({ name: '小林', av: 0 })
    engine.createProfile({ name: '小芳', av: 1 })

    expect(storage.keys().filter((k) => k.endsWith('.profile'))).toEqual(['wt.p1.profile', 'wt.p2.profile'])
  })
})

describe('删除档案（deleteProfile）', () => {
  function twoProfiles(storage: MemoryStorage) {
    const engine = newEngine(storage)
    engine.createProfile({ name: '小林', av: 0 })
    engine.createProfile({ name: '小芳', av: 1 })
    return engine
  }

  it('最后一个档案不可删：拒绝并提示，数据仍在', () => {
    const storage = memoryStorage()
    const engine = newEngine(storage)
    engine.createProfile({ name: '独苗', av: 0 })

    const vm = engine.deleteProfile('p1')
    expect(vm.ok).toBe(false)
    expect(vm.notice).toContain('至少保留一个档案')
    expect(engine.state.profiles).toHaveLength(1)
    expect(storage.get('wt.p1.profile')).not.toBeNull()
  })

  it('删除非当前档案：其命名空间全部键被清除（含未来数据键），另一档案不受影响', () => {
    const storage = memoryStorage()
    const engine = twoProfiles(storage)
    engine.selectProfile('p1')
    // 模拟 p2 已产生的其他数据（后续票的数据都落在同一命名空间前缀下）
    storage.set('wt.p2.practice-round', '{"schemaVersion":1,"data":{}}')

    const vm = engine.deleteProfile('p2')

    expect(vm.ok).toBe(true)
    expect(vm.notice).toContain('小芳')
    expect(vm.nav).toBeNull() // 删的不是当前档案，原地不动
    expect(vm.current?.id).toBe('p1')
    // wt.onboard 是全局键，不属任何档案命名空间——删除档案不清它
    expect(storage.keys().sort()).toEqual(['wt.onboard', 'wt.p1.profile', 'wt.profiles'])
    const index = JSON.parse(storage.get('wt.profiles')!).data
    expect(index.ids).toEqual(['p1'])
  })

  it('删除当前档案：回到选择页、当前档案清空', () => {
    const storage = memoryStorage()
    const engine = twoProfiles(storage)
    engine.selectProfile('p2')

    const vm = engine.deleteProfile('p2')

    expect(vm.ok).toBe(true)
    expect(vm.nav).toBe('pick')
    expect(vm.current).toBeNull()
    expect(vm.notice).toContain('重新选择')
  })

  it('删除后新建的档案不复用已删档案的 id（命名空间永不冲突）', () => {
    const storage = memoryStorage()
    const engine = twoProfiles(storage)
    engine.deleteProfile('p2')

    const vm = engine.createProfile({ name: '小三', av: 4 })
    expect(vm.profiles.map((p) => p.id)).toEqual(['p1', 'p3'])
  })
})

describe('旧单档案版本键迁移', () => {
  it('检测到旧键时自动迁入第一个档案：数据原样搬进命名空间、旧键消失', () => {
    const storage = memoryStorage()
    storage.set('wt.settings', '{"schemaVersion":1,"data":{"pcount":10}}')
    storage.set('wt.stats', '{"schemaVersion":1,"data":{"done":12}}')

    const vm = newEngine(storage).openApp()

    // 自动产生了第一个档案（可进入、可改名——升级用户不丢历史）
    expect(vm.profiles).toHaveLength(1)
    expect(vm.profiles[0]!.id).toBe('p1')
    expect(vm.profiles[0]!.sub).toBe('学生')

    // 旧键整体搬进 p1 命名空间，内容原封不动；旧键不复存在
    expect(storage.get('wt.p1.settings')).toBe('{"schemaVersion":1,"data":{"pcount":10}}')
    expect(storage.get('wt.p1.stats')).toBe('{"schemaVersion":1,"data":{"done":12}}')
    expect(storage.get('wt.settings')).toBeNull()
    expect(storage.get('wt.stats')).toBeNull()
    // 档案记录与索引就位
    expect(storage.keys().sort()).toEqual(['wt.p1.profile', 'wt.p1.settings', 'wt.p1.stats', 'wt.profiles'])
  })

  it('迁移幂等：之后的每次加载不再触发迁移，键集稳定', () => {
    const storage = memoryStorage()
    storage.set('wt.settings', '{}')
    newEngine(storage).openApp()
    const afterFirst = storage.keys().sort()

    newEngine(storage).openApp()
    newEngine(storage).openApp()
    expect(storage.keys().sort()).toEqual(afterFirst)
  })

  it('无旧键且无索引时不产生任何键（全新浏览器与迁移判定互不影响）', () => {
    const storage = memoryStorage()
    newEngine(storage).openApp()
    newEngine(storage).openApp()
    expect(storage.keys()).toEqual([])
  })

  it('索引缺失但存在档案命名空间孤儿键：不当作旧键迁移（不双重嵌套、不覆盖）', () => {
    const storage = memoryStorage()
    storage.set('wt.p3.profile', JSON.stringify({ schemaVersion: 1, data: { name: '小三', sub: '', av: 0 } }))
    storage.set('wt.p3.settings', '{}')

    const vm = newEngine(storage).openApp()

    expect(vm.profiles).toEqual([]) // 孤儿不复活也不误迁
    expect(storage.get('wt.p3.profile')).toContain('小三') // 原样未动
    expect(storage.get('wt.p3.settings')).toBe('{}')
    expect(storage.keys().some((k) => k.startsWith('wt.p1.'))).toBe(false)
  })
})

describe('索引损坏（存在但读不出）', () => {
  it('不触发迁移、不改写任何键', () => {
    const storage = memoryStorage()
    storage.set('wt.profiles', 'not-json{')
    storage.set('wt.p7.profile', JSON.stringify({ schemaVersion: 1, data: { name: '小七', sub: '', av: 0 } }))
    const before = storage.keys().sort()

    const vm = newEngine(storage).openApp()

    expect(vm.profiles).toEqual([])
    expect(storage.keys().sort()).toEqual(before)
  })

  it('此后新建档案：id 跳过现存孤儿号，不覆盖其数据', () => {
    const storage = memoryStorage()
    storage.set('wt.profiles', 'not-json{')
    storage.set('wt.p7.profile', JSON.stringify({ schemaVersion: 1, data: { name: '小七', sub: '', av: 0 } }))
    const engine = newEngine(storage)
    engine.openApp()

    const vm = engine.createProfile({ name: '新建', av: 2 })

    expect(vm.profiles.map((p) => p.id)).toEqual(['p8'])
    expect(storage.get('wt.p7.profile')).toContain('小七')
    expect(storage.get('wt.p8.profile')).toContain('新建')
  })
})

describe('索引含读不出的档案记录', () => {
  it('展示时跳过该档案，但不改写索引、不清其键（读不出 ≠ 永久除名）', () => {
    const storage = memoryStorage()
    const rawIndex = JSON.stringify({ schemaVersion: 1, data: { ids: ['p1', 'p2'], seq: 2 } })
    storage.set('wt.profiles', rawIndex)
    storage.set('wt.p1.profile', JSON.stringify({ schemaVersion: 1, data: { name: '小林', sub: '', av: 0 } }))
    storage.set('wt.p2.profile', 'broken')

    const vm = newEngine(storage).openApp()

    expect(vm.profiles.map((p) => p.name)).toEqual(['小林'])
    expect(storage.get('wt.profiles')).toBe(rawIndex) // 未被压实改写
    expect(storage.get('wt.p2.profile')).toBe('broken')
  })
})

describe('新建档案的默认头像色（引擎派生，壳不做计算）', () => {
  it('suggestedAv = 现有档案数 % 5', () => {
    const storage = memoryStorage()
    const engine = newEngine(storage)
    expect(engine.openApp().suggestedAv).toBe(0)
    engine.createProfile({ name: '小林', av: 0 })
    engine.createProfile({ name: '小芳', av: 1 })
    expect(engine.openApp().suggestedAv).toBe(2)
  })
})

describe('首访方法页引导（15 票，spec 故事 62）', () => {
  it('创建本浏览器第一个档案：vm 携带引导文案（看方法页 / 跳过两键齐全）', () => {
    const storage = memoryStorage()
    const engine = newEngine(storage)
    engine.openApp()
    const vm = engine.createProfile({ name: '小林', av: 0 })
    expect(vm.onboarding).not.toBeNull()
    expect(vm.onboarding!.title).toContain('方法')
    expect(vm.onboarding!.viewLabel).toContain('看方法页')
    expect(vm.onboarding!.skipLabel).toContain('跳过')
    expect(vm.onboarding!.body.length).toBeGreaterThan(0)
  })

  it('提示与落档同一命令：wt.onboard 已写，之后一切命令的 vm.onboarding 恒为 null（跳过不需要命令）', () => {
    const storage = memoryStorage()
    const engine = newEngine(storage)
    engine.openApp()
    engine.createProfile({ name: '小林', av: 0 })
    // 用户「跳过」没有对应命令——后续任意命令都不再携带提示
    expect(engine.selectProfile('p1').onboarding).toBeNull()
    expect(engine.startPractice().onboarding).toBeNull()
    expect(engine.openApp().onboarding).toBeNull()
  })

  it('第二个档案起不再提示（同一会话）', () => {
    const storage = memoryStorage()
    const engine = newEngine(storage)
    engine.openApp()
    engine.createProfile({ name: '小林', av: 0 })
    expect(engine.createProfile({ name: '小芳', av: 1 }).onboarding).toBeNull()
  })

  it('老档案不再提示：已有档案的浏览器（新会话）创建档案也无引导', () => {
    const storage = memoryStorage()
    const engine = newEngine(storage)
    engine.openApp()
    engine.createProfile({ name: '小林', av: 0 })
    // 模拟之后重新打开应用（全新引擎会话、读同一 storage）
    const reopened = newEngine(storage)
    reopened.openApp()
    expect(reopened.createProfile({ name: '小芳', av: 1 }).onboarding).toBeNull()
  })

  it('旧单档案版本迁移建档不触发引导（升级用户是老档案）', () => {
    const storage = memoryStorage()
    storage.set('wt.settings', '{"schemaVersion":1,"data":{"pcount":10}}')
    const engine = newEngine(storage)
    engine.openApp() // 迁移自动建档（ensureBoot 内建，不走 createProfile）
    expect(engine.createProfile({ name: '小芳', av: 1 }).onboarding).toBeNull()
  })

  it('非法创建不触发引导：拒绝时不写 wt.onboard', () => {
    const storage = memoryStorage()
    const engine = newEngine(storage)
    engine.openApp()
    expect(engine.createProfile({ name: '   ', av: 0 }).ok).toBe(false)
    expect(storage.get('wt.onboard')).toBeNull()
    // 第一次合法创建仍会提示（拒绝没有消耗掉唯一一次提示）
    expect(engine.createProfile({ name: '小林', av: 0 }).onboarding).not.toBeNull()
  })
})
