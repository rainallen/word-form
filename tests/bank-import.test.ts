import { describe, expect, it } from 'vitest'
import { memoryStorage, seededRng } from './helpers/doubles'
import { createEngine } from '../src/engine'
import type { Engine } from '../src/engine'
import { SEED_BANK } from '../src/data'
import type { Bank } from '../src/data'
import type { Clock, Rng } from '../src/engine/types'
import type { MemoryStorage } from './helpers/doubles'

/**
 * 06 票引擎接缝测试：题库 JSON 导入与导入即校验。
 * 只看命令返回的 vm（bankImport 校验报告 / bank 状态 / notice）与注入 storage 的副作用
 * （wt.bank 键）：导入先校验、不过不落库；bank 级断言对导入题库降为警告；
 * 确认后落库生效、打开应用优先加载；学习状态全程不动。
 */

/** 本地日历日的第 0 天 09:00（与 bank-export.test 同口径：时区不影响日期文案） */
const DAY0 = new Date(2026, 11, 6, 9, 0, 0).getTime()

function makeEngine(storage: MemoryStorage, clock: Clock = { now: () => DAY0 }): Engine {
  const rng: Rng = seededRng(20261209)
  return createEngine({ storage, clock, rng })
}

/** 已进入档案（p1 · 小林）的引擎 + storage */
function entered(clock?: Clock): { engine: Engine; storage: MemoryStorage } {
  const storage = memoryStorage()
  const engine = makeEngine(storage, clock)
  engine.openApp()
  engine.createProfile({ name: '小林', av: 0 })
  engine.selectProfile('p1')
  return { engine, storage }
}

describe('题库导入：round-trip 校验全绿', () => {
  it('05 票导出的 JSON 原样导入：零阻断零提示、确认弹窗文案在位', () => {
    const { engine } = entered()
    const text = engine.exportBank().file!.content
    const vm = engine.importBank(text)
    expect(vm.ok).toBe(true)
    expect(vm.bankImport).not.toBeNull()
    expect(vm.bankImport!.blockers).toEqual([])
    expect(vm.bankImport!.warnings).toEqual([])
    expect(vm.bankImport!.confirm?.title).toContain('导入')
    expect(vm.bankImport!.confirm?.ok).toContain('导入')
  })
})

/** 05 票导出格式（保留 template 与 // 注释键）里破坏题目：被测路径 = 真·导出文件改出来的导入 */
function mutatedExport(engine: Engine, mutate: (b: Bank) => void): string {
  const doc = JSON.parse(engine.exportBank().file!.content) as { schemaVersion: number; data: Bank }
  mutate(doc.data)
  return JSON.stringify(doc, null, 2)
}

describe('题库导入：不过不落库（专测）', () => {
  it('坏 JSON → 校验报告呈现拒绝文案；storage 一个键都不写、题库仍是内置', () => {
    const { engine, storage } = entered()
    engine.updateSettings({ pcount: 15 }) // 先留一点学习状态
    const keysBefore = storage.keys().sort()
    const vm = engine.importBank('not json {')
    expect(vm.ok).toBe(false)
    expect(vm.bankImport!.confirm).toBeNull()
    expect(vm.bankImport!.blockers).toHaveLength(1)
    expect(vm.bankImport!.blockers[0]).toContain('JSON')
    expect(storage.keys().sort()).toEqual(keysBefore) // 完全不动：无新增无改动
    expect(engine.validateBank().ok).toBe(true) // 题库仍是全绿的内置题库
    expect(vm.settings!.pcount).toBe(15) // 学习状态照旧
  })

  it('题级断言不过（考点不是叶子）→ 阻断清单点名该题、确认文案不出、不落库', () => {
    const { engine, storage } = entered()
    const text = mutatedExport(engine, (b) => {
      const q = b.questions.find((x) => x.id === 'p1')!
      q.point = '不存在的考点'
    })
    const vm = engine.importBank(text)
    expect(vm.ok).toBe(false)
    expect(vm.bankImport!.blockers.join('\n')).toContain('不是范围树叶子')
    expect(vm.bankImport!.confirm).toBeNull()
    expect(vm.notice).toContain('未动')
    expect(storage.get('wt.bank')).toBeNull()
  })

  it('形状读不出（题目缺必填字段）→ 拒绝文案点名字段位置', () => {
    const { engine } = entered()
    const text = mutatedExport(engine, (b) => {
      const q = b.questions.find((x) => x.id === 'p2')! as unknown as Record<string, unknown>
      delete q.answer
    })
    const vm = engine.importBank(text)
    expect(vm.ok).toBe(false)
    expect(vm.bankImport!.blockers[0]).toContain('answer')
  })

  it('被拦下（含坏 JSON）→ 早前暂存的待确认导入一并作废（评审修复：不过不落库不留尾巴）', () => {
    const { engine, storage } = entered()
    const good = engine.exportBank().file!.content
    expect(engine.importBank(good).ok).toBe(true) // 先暂存一份通过校验的
    expect(engine.importBank('not json {').ok).toBe(false) // 再导入坏文件被拦
    const vm = engine.confirmBankImport()
    expect(vm.ok).toBe(false) // 早前那份不得随之落库
    expect(storage.get('wt.bank')).toBeNull()
    // 题级断言被拦同样作废早前暂存
    expect(engine.importBank(good).ok).toBe(true)
    const sabotaged = mutatedExport(engine, (b) => {
      b.questions.find((x) => x.id === 'p1')!.point = '不存在的考点'
    })
    expect(engine.importBank(sabotaged).ok).toBe(false)
    expect(engine.confirmBankImport().ok).toBe(false)
    expect(storage.get('wt.bank')).toBeNull()
  })
})

describe('题库导入：bank 级断言降为警告', () => {
  it('删一题（题数 / 叶子覆盖）→ 只提示不阻断，确认文案点名提示条数', () => {
    const { engine } = entered()
    const text = mutatedExport(engine, (b) => {
      b.questions.pop()
    })
    const vm = engine.importBank(text)
    expect(vm.ok).toBe(true)
    expect(vm.bankImport!.blockers).toEqual([])
    expect(vm.bankImport!.warnings.length).toBeGreaterThan(0)
    expect(vm.bankImport!.warnings.join('\n')).toContain('50')
    expect(vm.bankImport!.confirm).not.toBeNull()
    expect(vm.bankImport!.confirm!.body).toContain('形态提示')
  })

  it('配比漂出容差（全部改中考）→ bank/ratio 提示、仍可导入', () => {
    const { engine } = entered()
    const text = mutatedExport(engine, (b) => {
      b.questions.forEach((q) => (q.difficulty = '中考'))
    })
    const vm = engine.importBank(text)
    expect(vm.ok).toBe(true)
    expect(vm.bankImport!.warnings.join('\n')).toContain('配比')
    expect(vm.bankImport!.confirm).not.toBeNull()
  })
})

describe('题库导入：确认后落库生效', () => {
  it('校验通过但未确认 → 不落库；确认后原文落盘、来源行切换、提示行常驻', () => {
    const { engine, storage } = entered()
    const text = mutatedExport(engine, (b) => {
      b.questions.pop()
    })
    engine.importBank(text)
    expect(storage.get('wt.bank')).toBeNull() // 确认前绝不落库
    const vm = engine.confirmBankImport()
    expect(vm.ok).toBe(true)
    expect(storage.get('wt.bank')).toBe(text) // 存导入文件原文（读侧重走同一套解析与校验）
    expect(vm.bank!.sourceLabel).toContain('导入的题库')
    expect(vm.bank!.sourceLabel).toContain('49 题')
    expect(vm.bank!.warningsNote).toContain('形态提示')
    expect(vm.bank!.restoreConfirm).not.toBeNull()
    expect(vm.notice).toContain('已导入题库')
  })

  it('学习状态不受影响：设置与档案原样；进行中的练习作废（题库换血）', () => {
    const { engine } = entered()
    engine.updateSettings({ pcount: 20 })
    expect(engine.startPractice().ok).toBe(true)
    const text = engine.exportBank().file!.content
    engine.importBank(text)
    const vm = engine.confirmBankImport()
    expect(vm.settings!.pcount).toBe(20)
    expect(vm.settings!.scopeSummary).toContain('27 / 27') // 范围照旧（同一份范围树）
    expect(vm.practice).toBeNull()
    expect(vm.profiles).toHaveLength(1) // 档案不动
  })

  it('没有待确认的导入 → 确认命令拒绝', () => {
    const { engine } = entered()
    const vm = engine.confirmBankImport()
    expect(vm.ok).toBe(false)
    expect(vm.notice).toContain('先选择')
  })

  it('未进入档案 → 导入与恢复都拒绝（与备份导出同纪律）', () => {
    const storage = memoryStorage()
    const engine = makeEngine(storage)
    engine.openApp()
    expect(engine.importBank('{}').ok).toBe(false)
    expect(engine.confirmBankImport().ok).toBe(false)
    expect(engine.restoreBank().ok).toBe(false)
  })
})

describe('题库导入：打开应用优先加载导入题库', () => {
  it('确认后新引擎（同 storage）优先加载导入题库；恢复内置回到种子并移除键', () => {
    const storage = memoryStorage()
    const first = makeEngine(storage)
    first.openApp()
    first.createProfile({ name: '小林', av: 0 })
    first.selectProfile('p1')
    const text = mutatedExport(first, (b) => {
      b.questions.pop()
    })
    first.importBank(text)
    first.confirmBankImport()

    const second = makeEngine(storage)
    const vm = second.selectProfile('p1')
    expect(second.exportBank().file!.content).toContain('"questions"')
    expect(vm.bank!.sourceLabel).toContain('导入的题库 · 49 题')

    const restored = second.restoreBank()
    expect(restored.ok).toBe(true)
    expect(storage.get('wt.bank')).toBeNull()
    expect(restored.bank!.sourceLabel).toContain('内置题库 · 50 题')
    expect(restored.bank!.restoreConfirm).toBeNull() // 内置生效：恢复入口不再出现
    expect(second.restoreBank().ok).toBe(false) // 再恢复 → 拒绝

    const third = makeEngine(storage) // 移除后新引擎回落内置
    expect(third.selectProfile('p1').bank!.sourceLabel).toContain('内置题库')
  })

  it('注入 deps.bank 的引擎：导入优先于注入题库，恢复回到注入题库（注入即该测试的「内置」）', () => {
    const storage = memoryStorage()
    const injected: Bank = structuredClone(SEED_BANK)
    injected.questions.pop() // 49 题：与导入的 49 题区分开靠 id 标记
    const withInjected = createEngine({ storage, clock: { now: () => DAY0 }, rng: seededRng(7), bank: injected })
    withInjected.openApp()
    withInjected.createProfile({ name: '小林', av: 0 })
    withInjected.selectProfile('p1')
    const text = mutatedExport(withInjected, (b) => {
      b.questions.pop() // 48 题
    })
    withInjected.importBank(text)
    expect(withInjected.confirmBankImport().bank!.sourceLabel).toContain('导入的题库 · 48 题')
    expect(withInjected.restoreBank().bank!.sourceLabel).toContain('内置题库 · 49 题') // 回注入题库
  })

  it('wt.bank 不被 openApp 当旧版单档案数据迁走（键原样、照常加载）', () => {
    const { engine: seed } = entered()
    const text = seed.exportBank().file!.content
    const storage = memoryStorage()
    storage.set('wt.bank', text) // 只有 wt.bank、没有 wt.profiles：旧键迁移的判定场景
    const engine = makeEngine(storage)
    engine.openApp()
    expect(storage.get('wt.bank')).toBe(text) // 未被搬走或改写
    engine.createProfile({ name: '小林', av: 0 })
    expect(engine.selectProfile('p1').bank!.sourceLabel).toContain('导入的题库 · 50 题') // 照常加载
  })
})

describe('题库导入：round-trip 落库后练习可用导入题作答', () => {
  it('原样导入（校验全绿）→ 练习抽到导入的题、三步作答判对', () => {
    const { engine } = entered()
    const text = engine.exportBank().file!.content
    expect(engine.importBank(text).bankImport!.confirm).not.toBeNull()
    engine.confirmBankImport()
    const vm = engine.startPractice()
    expect(vm.ok).toBe(true)
    // 按题面（pre + given）在种子题库里认出这道题——导入的是原样种子，答案口径一致
    const face = vm.practice!.question!
    const q = SEED_BANK.questions.find((x) => x.pre === face.pre && x.given === face.given)!
    engine.pickPos(q.pos)
    engine.togglePoint(q.point)
    engine.submitPoints()
    const done = engine.submitFill(q.answer)
    expect(done.ok).toBe(true)
    expect(done.practice!.question!.resolved).toBe(true)
    expect(done.practice!.question!.answer).toBe(q.answer)
  })

  it('裁成单题的个人题库（全套 bank 级提示）仍可导入、练习必出这道题', () => {
    const { engine } = entered()
    const text = mutatedExport(engine, (b) => {
      b.questions = [b.questions.find((x) => x.id === 'poss1')!]
    })
    const staged = engine.importBank(text)
    expect(staged.bankImport!.warnings.length).toBeGreaterThan(0) // 题数 / 覆盖全套提示
    expect(staged.bankImport!.confirm).not.toBeNull()
    engine.confirmBankImport()
    const vm = engine.startPractice()
    expect(vm.ok).toBe(true)
    expect(vm.practice!.question!.given).toBe('child')
    const q = SEED_BANK.questions.find((x) => x.id === 'poss1')!
    engine.pickPos(q.pos)
    engine.togglePoint(q.point)
    engine.submitPoints()
    expect(engine.submitFill(q.answer).practice!.question!.resolved).toBe(true)
  })
})
