import { describe, expect, it } from 'vitest'
import { fixedClock, memoryStorage, seededRng } from './helpers/doubles'
import { createEngine } from '../src/engine'
import type { Engine } from '../src/engine'
import type { Bank, QuestionRecord } from '../src/data'
import type { MemoryStorage } from './helpers/doubles'

/**
 * 07 票引擎接缝测试：一轮制抽题（本轮已做 / 耗尽重置 / 上轮末尾排后 / 范围过滤 / 档位）。
 * 不变量断言走多种子（spec Testing Decisions）；只看命令返回的 vm 与注入 storage 的副作用。
 */

const T0 = Date.parse('2026-12-06T08:00:00+08:00')

const BASE: QuestionRecord = {
  id: 'q',
  pre: 'S ',
  post: ' than Lily.',
  given: 'carefully',
  pos: '副词',
  point: '比较级',
  pointOptions: ['比较级', '最高级', '形容词变副词', '单复数（规则）'],
  pointHint: 'HINT',
  icptWhy: 'WHY',
  answer: 'more carefully',
  wrong: {},
  clues: [],
  cheatRefs: [],
  parts: [],
  hard: false,
  difficulty: '基础',
}

/**
 * 按考点道数造题库（pre 全局唯一，作答驱动靠 pre 对回题库记录）。
 * 例：pointBank({ 比较级: 4, '单复数（规则）': 4 })
 */
function pointBank(counts: Record<string, number>): Bank {
  let seq = 0
  const questions = Object.entries(counts).flatMap(([point, n]) =>
    Array.from({ length: n }, () => ({
      ...BASE,
      id: `q${seq + 1}`,
      pre: `S${++seq} `,
      point,
      pos: point === '单复数（规则）' ? ('名词' as const) : ('副词' as const),
      answer: point === '单复数（规则）' ? 'students' : 'more carefully',
    })),
  )
  return {
    questions,
    cheat: [],
    scope: [
      { g: '形容词', leaves: ['比较级', '最高级'] },
      { g: '名词', leaves: ['单复数（规则）', '不可数名词'] },
    ],
  }
}

function makeEngine(storage: MemoryStorage, bank: Bank, seed: number): Engine {
  return createEngine({ storage, clock: fixedClock(T0), rng: seededRng(seed), bank })
}

function entered(bank: Bank, seed = 20261206, storage = memoryStorage()): { engine: Engine; storage: MemoryStorage } {
  const engine = makeEngine(storage, bank, seed)
  engine.openApp()
  engine.createProfile({ name: '小林', av: 0 })
  engine.selectProfile('p1')
  return { engine, storage }
}

/** 走完当前这一组（每题一次过关最快路径），返回按作答顺序的题目 id；开组 notice 一并带回 */
function runGroup(engine: Engine, bank: Bank, tempPoint?: string): { ids: string[]; notice: string | null } {
  const ids: string[] = []
  let vm = engine.startPractice(tempPoint)
  const notice = vm.notice
  let guard = 0
  while (vm.practice?.question && guard++ <= bank.questions.length + 1) {
    const rec = bank.questions.find((b) => b.pre === vm.practice!.question!.pre)!
    ids.push(rec.id)
    engine.pickPos(rec.pos)
    engine.togglePoint(rec.point)
    engine.submitPoints()
    vm = engine.submitFill(rec.answer)
    vm = engine.nextQuestion()
  }
  return { ids, notice }
}

/** 读注入 storage 里的轮状态文档（副作用断言用） */
function roundDone(storage: MemoryStorage): string[] {
  const raw = storage.get('wt.p1.round')
  return raw ? (JSON.parse(raw).data.done as string[]) : []
}

describe('本轮已做（做完即记，按档案持久化）', () => {
  it('再来一组只抽本轮没做过的；跨引擎刷新（会话作废）后同样不重做', () => {
    const bank = pointBank({ 比较级: 7 })
    for (const seed of [1, 7, 42, 2026]) {
      const { engine } = entered(bank, seed)
      engine.updateSettings({ pcount: 5 })
      const g1 = runGroup(engine, bank)
      expect(g1.ids).toHaveLength(5)
      const g2 = runGroup(engine, bank)
      expect(g2.ids).toHaveLength(2)
      expect(g2.ids.every((id) => !g1.ids.includes(id))).toBe(true)

      // 刷新模拟：只做完第 1 组的前两题，新引擎同一 storage 开组，抽的只能是没做过的
      const { engine: e1, storage: s1 } = entered(bank, seed)
      e1.updateSettings({ pcount: 5 })
      const part: string[] = []
      let vm = e1.startPractice()
      for (let i = 0; i < 2 && vm.practice?.question; i++) {
        const rec = bank.questions.find((b) => b.pre === vm.practice!.question!.pre)!
        part.push(rec.id)
        e1.pickPos(rec.pos)
        e1.togglePoint(rec.point)
        e1.submitPoints()
        vm = e1.submitFill(rec.answer)
        vm = e1.nextQuestion()
      }
      const e2 = makeEngine(s1, bank, seed)
      e2.openApp()
      e2.selectProfile('p1')
      const after = runGroup(e2, bank)
      expect(after.ids).toHaveLength(5)
      expect(part.every((id) => !after.ids.includes(id))).toBe(true)
    }
  })

  it('记「本轮已做」不看对错：揭示路径（记为错）同样落轮档；档案间隔离', () => {
    const bank = pointBank({ 比较级: 2 })
    const { engine, storage } = entered(bank)
    const vm = engine.startPractice()
    const rec = bank.questions.find((b) => b.pre === vm.practice!.question!.pre)!
    engine.pickPos(rec.pos)
    engine.togglePoint(rec.point)
    engine.submitPoints()
    engine.submitFill('zzz')
    engine.revealAnswer()
    expect(roundDone(storage)).toContain(rec.id)
    expect(storage.get('wt.p2.round')).toBeNull()
  })
})

describe('耗尽自动重开新轮（重置洗牌 + 上轮末尾排后）', () => {
  it('范围内做完 → 下一组开启新一轮：notice 点明、轮档清空本池、新轮照常不重复', () => {
    const bank = pointBank({ 比较级: 7 })
    for (const seed of [3, 11, 88, 2027]) {
      const { engine, storage } = entered(bank, seed)
      engine.updateSettings({ pcount: 5 })
      runGroup(engine, bank) // 5 题
      runGroup(engine, bank) // 2 题 → 本轮耗尽
      expect(roundDone(storage)).toHaveLength(7)

      const start = engine.startPractice()
      expect(start.ok).toBe(true)
      expect(start.notice).toContain('新一轮')
      expect(roundDone(storage)).toHaveLength(0) // 重置已落盘（洗牌前先清「本轮已做」）

      const g3 = runGroup(engine, bank)
      expect(g3.ids).toHaveLength(5)
      expect(new Set(g3.ids).size).toBe(5)
    }
  })

  it('新轮前半段不含上一轮末尾做过的题（多种子不变量）', () => {
    const N = 12
    const bank = pointBank({ 比较级: N })
    for (const seed of [1, 2, 3, 5, 8, 13, 21, 34]) {
      const { engine } = entered(bank, seed) // 此用例只断言命令面
      engine.updateSettings({ pcount: 5 })
      const completion: string[] = []
      for (let g = 0; g < 3; g++) completion.push(...runGroup(engine, bank).ids) // 5+5+2 = 12，本轮耗尽
      expect(completion).toHaveLength(N)

      const tail = new Set(completion.slice(-Math.ceil(N / 2))) // 上一轮末尾做过的 6 题
      const head: string[] = []
      head.push(...runGroup(engine, bank).ids) // 新轮第 1 组（5 题）
      const vm = engine.startPractice() // 新轮第 2 组的第 1 题，凑满前半段 4 题
      head.push(bank.questions.find((b) => b.pre === vm.practice!.question!.pre)!.id)
      expect(head).toHaveLength(Math.floor(N / 2))
      expect(head.every((id) => !tail.has(id))).toBe(true) // 前半段完全避开上轮末尾
      expect(new Set(head).size).toBe(Math.floor(N / 2))
    }
  })
})

describe('范围过滤与档位', () => {
  it('抽题只出勾选叶子的题（多种子、跨组、刷新后仍生效）', () => {
    const bank = pointBank({ 比较级: 4, '单复数（规则）': 4 })
    for (const seed of [5, 23, 101, 99991]) {
      const { engine, storage } = entered(bank, seed)
      engine.updateSettings({ pcount: 5 })
      runGroup(engine, bank) // 全范围先耗掉一部分（顺带把轮档弄脏，验证过滤优先于重置）

      engine.clearScope()
      engine.setScopeLeaf('单复数（规则）', true)
      const e2 = makeEngine(storage, bank, seed)
      e2.openApp()
      e2.selectProfile('p1')
      for (let g = 0; g < 2; g++) {
        const ids = runGroup(e2, bank).ids
        expect(ids.length).toBeGreaterThan(0)
        for (const id of ids) {
          expect(bank.questions.find((q) => q.id === id)!.point).toBe('单复数（规则）')
        }
      }
    }
  })

  it('范围清空时练习给提示、不静默空转', () => {
    const bank = pointBank({ 比较级: 2 })
    const { engine } = entered(bank)
    engine.clearScope()
    const vm = engine.startPractice()
    expect(vm.ok).toBe(false)
    expect(vm.notice).toContain('设置')
    expect(vm.practice).toBeNull()
    expect(vm.nav).toBeNull()
  })

  it('题数档位修改立即生效：下一组按新档位收尾；进度行说明带本组题数', () => {
    const bank = pointBank({ 比较级: 8 })
    const { engine } = entered(bank)
    engine.updateSettings({ pcount: 5 })
    const start = engine.startPractice()
    expect(start.practice!.question!.total).toBe(5)
    expect(start.practice!.sessionNote).toContain('一组 5 题')
    expect(start.practice!.sessionNote).toContain('本轮进度 0 / 8') // 开组快照从 0 起
    const g = runGroup(engine, bank)
    expect(g.ids).toHaveLength(5)
    // 组内作答推进本轮进度（第 1 组做完 → 5 / 8）
    const mid = engine.startPractice()
    expect(mid.practice!.sessionNote).toContain('本轮进度 5 / 8')
  })
})

describe('临时范围（错题本「只练这个考点」发起；会话级覆盖）', () => {
  it('开组：横幅点名考点与「仅本次」、只出该考点的题、长期范围不动（多种子）', () => {
    const bank = pointBank({ 比较级: 3, '单复数（规则）': 3 })
    for (const seed of [4, 17, 64, 2028]) {
      const { engine } = entered(bank, seed)
      const scopeBefore = engine.selectProfile('p1').settings!
      const vm = engine.startPractice('比较级')
      expect(vm.ok).toBe(true)
      expect(vm.practice!.tempScope).toMatchObject({ point: '比较级' })
      expect(vm.practice!.tempScope!.banner).toContain('仅本次')
      expect(vm.practice!.tempScope!.banner).toContain('设置页的长期范围保持不变')
      expect(vm.practice!.sessionNote).toContain('临时范围')
      let cur = vm
      let guard = 0
      while (cur.practice?.question && guard++ <= bank.questions.length + 1) {
        const rec = bank.questions.find((b) => b.pre === cur.practice!.question!.pre)!
        expect(rec.point).toBe('比较级')
        engine.pickPos(rec.pos)
        engine.togglePoint(rec.point)
        engine.submitPoints()
        cur = engine.submitFill(rec.answer)
        cur = engine.nextQuestion()
      }
      // 组末小结横幅仍在（全程显示）
      expect(cur.practice!.summary).not.toBeNull()
      expect(cur.practice!.tempScope).toMatchObject({ point: '比较级' })
      // 长期范围不变：设置视图与开组前一致
      expect(engine.setScopeLeaf('比较级', true).settings!.groups).toEqual(scopeBefore.groups)
    }
  })

  it('临时题同样记「本轮已做」；长期范围为空也不拦临时范围', () => {
    const bank = pointBank({ 比较级: 2, '单复数（规则）': 2 })
    const { engine, storage } = entered(bank)
    engine.clearScope()
    const vm = engine.startPractice('比较级')
    expect(vm.ok).toBe(true) // 临时范围不受设置页空范围影响
    const rec = bank.questions.find((b) => b.pre === vm.practice!.question!.pre)!
    engine.pickPos(rec.pos)
    engine.togglePoint(rec.point)
    engine.submitPoints()
    engine.submitFill(rec.answer)
    expect(roundDone(storage)).toContain(rec.id)
    expect(JSON.parse(storage.get('wt.p1.settings')!).data.scope).toEqual([]) // 长期范围仍是空
  })

  it('临时考点耗尽重置只清该考点的池，主轮「本轮已做」不受牵连', () => {
    const bank = pointBank({ 比较级: 2, '单复数（规则）': 2 })
    const { engine, storage } = entered(bank)
    const adj = bank.questions.filter((q) => q.point === '比较级').map((q) => q.id)
    runGroup(engine, bank, '比较级') // 临时做完 2 题
    const again = runGroup(engine, bank, '比较级') // 耗尽 → 只重置该考点池、开新轮
    expect(again.notice).toContain('新一轮')
    expect(again.ids).toHaveLength(2)

    // 回常规范围开组：形容词题仍是「本轮已做」，只会抽名词的题
    const normal = runGroup(engine, bank)
    expect(normal.ids).toHaveLength(2)
    expect(normal.ids.every((id) => !adj.includes(id))).toBe(true)
    expect(roundDone(storage).length).toBeGreaterThanOrEqual(4)
  })

  it('未知考点拒绝开组', () => {
    const bank = pointBank({ 比较级: 1 })
    const { engine } = entered(bank)
    const vm = engine.startPractice('不存在的考点')
    expect(vm.ok).toBe(false)
    expect(vm.practice).toBeNull()
    expect(vm.nav).toBeNull()
  })
})
