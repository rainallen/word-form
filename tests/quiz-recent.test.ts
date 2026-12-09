import { describe, expect, it } from 'vitest'
import { fixedClock, memoryStorage, seededRng } from './helpers/doubles'
import { createEngine } from '../src/engine'
import type { Engine } from '../src/engine'
import type { Bank, QuestionRecord } from '../src/data'
import type { MemoryStorage } from './helpers/doubles'

/**
 * 09 票引擎接缝测试：测验组卷·近期跟随与回退链。
 * 近期 = 最近 N 次**已完成**练习组（wt.<id>.recent 的 groups）；考点权重 = 各组中范围内题目的出现频次；
 * 同考点内三级回退链写死（①未练过 → ②练过但不在近期 → ③近期原题），回退静默（卷面零提示）；
 * 空态（新档案/无近期数据/范围刚改）退回考频配比。不变量断言走多种子；只看命令 vm 与注入 storage。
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

/** 按考点道数造题库（pre 全局唯一，作答驱动与断言靠 pre 对回题库记录） */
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

/** 走完当前这一组（每题一次过关最快路径），返回按作答顺序的题目 id */
function runGroup(engine: Engine, bank: Bank, tempPoint?: string): string[] {
  const ids: string[] = []
  let vm = engine.startPractice(tempPoint)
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
  return ids
}

/** 把范围收成给定叶子集合（构造特定考点的练习组用） */
function scopeTo(engine: Engine, ...leaves: string[]): void {
  engine.clearScope()
  for (const leaf of leaves) engine.setScopeLeaf(leaf, true)
}

/** 读注入 storage 里的近期练习档案（副作用断言与场景构造的对回数据源） */
function recentDoc(storage: MemoryStorage): { ever: string[]; groups: string[][] } {
  const raw = storage.get('wt.p1.recent')
  return raw ? JSON.parse(raw).data : { ever: [], groups: [] }
}

/** 卷内各考点计数（题库全部考点先置 0，缺席考点可断言） */
function pointCounts(bank: Bank, engine: Engine): Record<string, number> {
  const vm = engine.startQuiz()
  expect(vm.ok).toBe(true)
  const counts: Record<string, number> = {}
  for (const q of bank.questions) counts[q.point] = 0
  for (const q of vm.quiz!.questions!) {
    counts[bank.questions.find((b) => b.pre === q.pre)!.point] += 1
  }
  return counts
}

describe('近期练习档案的记与不记（wt.<id>.recent）', () => {
  it('每题做完即记「累计练过」；只有走完的组才进「近期组」', () => {
    const bank = pointBank({ 比较级: 6 })
    const { engine, storage } = entered(bank)
    engine.updateSettings({ pcount: 5 }) // 池 6 → 一组收 5 题
    let vm = engine.startPractice()
    const part: string[] = []
    for (let i = 0; i < 2; i++) {
      const rec = bank.questions.find((b) => b.pre === vm.practice!.question!.pre)!
      part.push(rec.id)
      engine.pickPos(rec.pos)
      engine.togglePoint(rec.point)
      engine.submitPoints()
      vm = engine.submitFill(rec.answer)
      vm = engine.nextQuestion()
    }
    expect(recentDoc(storage)).toMatchObject({ ever: part, groups: [] }) // 半组：只累计、不成组

    while (vm.practice?.question) {
      const rec = bank.questions.find((b) => b.pre === vm.practice!.question!.pre)!
      engine.pickPos(rec.pos)
      engine.togglePoint(rec.point)
      engine.submitPoints()
      vm = engine.submitFill(rec.answer)
      vm = engine.nextQuestion()
    }
    const done = recentDoc(storage)
    expect(done.groups).toHaveLength(1) // 组末小结出现 → 这组才算「已完成练习组」
    expect(done.groups[0]).toHaveLength(5)
    expect(done.ever).toHaveLength(5)
    expect(done.ever).toEqual(expect.arrayContaining(part))
  })

  it('测验不写近期练习档案；档案间隔离', () => {
    const bank = pointBank({ 比较级: 3 })
    const { engine, storage } = entered(bank)
    runGroup(engine, bank) // 练一组，落一份近期档案
    expect(storage.get('wt.p1.recent')).not.toBeNull()

    engine.startQuiz()
    for (let i = 0; i < 3; i++) engine.setQuizAnswer(i, 'more carefully')
    engine.submitQuiz()
    expect(recentDoc(storage).groups).toHaveLength(1) // 交卷不追加组、不累计练过

    engine.createProfile({ name: '同学', av: 1 })
    engine.selectProfile('p2')
    const fresh = engine.startQuiz()
    expect(fresh.ok).toBe(true)
    expect(storage.get('wt.p2.recent')).toBeNull() // 近期档案按档案命名空间隔离
  })
})

describe('组卷配比跟随近期频次（权重 = 近 N 组中各考点的出现次数）', () => {
  /** 造三组历史：比较级×5 → 最高级×5 → 比较级×5（权重 比较级:最高级 = 10:5） */
  function practicedEngine(bank: Bank, seed: number) {
    const ctx = entered(bank, seed)
    ctx.engine.updateSettings({ pcount: 5 })
    scopeTo(ctx.engine, '比较级')
    runGroup(ctx.engine, bank)
    scopeTo(ctx.engine, '最高级')
    runGroup(ctx.engine, bank)
    scopeTo(ctx.engine, '比较级')
    runGroup(ctx.engine, bank)
    ctx.engine.selectAllScope()
    return ctx
  }

  it('配额 ∝ 近期频次（多种子恒定），未练考点让位', () => {
    // 权重 10:5、卷 10 → 份额 6.67/3.33 → 基额 6/3、余额给比较级 → 7/3；单复数频次为 0 → 0 题
    const bank = pointBank({ 比较级: 12, 最高级: 6, '单复数（规则）': 6 })
    for (const seed of [2, 19, 244, 99991]) {
      const { engine } = practicedEngine(bank, seed)
      expect(pointCounts(bank, engine)).toEqual({ 比较级: 7, 最高级: 3, '单复数（规则）': 0 })
    }
  })

  it('对照：同题库新档案（无近期数据）仍按考频配比 5/3/2', () => {
    const bank = pointBank({ 比较级: 12, 最高级: 6, '单复数（规则）': 6 })
    for (const seed of [2, 19, 244]) {
      const { engine } = entered(bank, seed)
      expect(pointCounts(bank, engine)).toEqual({ 比较级: 5, 最高级: 3, '单复数（规则）': 2 })
    }
  })
})

describe('同考点三级回退链（①未练过 → ②练过但不在近期 → ③近期原题）', () => {
  it('窄范围小题量逐级触发：未练过的全进卷 → 再补不在近期的 → 近期原题不进（多种子不变量）', () => {
    // 池 25 题、4 组×5：近期 N=3 = 后三组（15 题）；第 1 组 5 题是「练过但不在近期」；5 题从未练过。
    // 卷 10 → ①5 题未练全进 + ②第 1 组 5 题全进 + ③近期原题 0 题。
    const bank = pointBank({ 比较级: 25 })
    for (const seed of [3, 21, 2026, 31337]) {
      const { engine, storage } = entered(bank, seed)
      engine.updateSettings({ pcount: 5 })
      for (let g = 0; g < 4; g++) runGroup(engine, bank)
      const doc = recentDoc(storage)
      expect(doc.groups).toHaveLength(4)
      const recent = new Set(doc.groups.slice(-3).flat())
      const oldest = new Set(doc.groups[0]!)
      const ever = new Set(doc.ever)
      const never = bank.questions.filter((q) => !ever.has(q.id)).map((q) => q.id)
      expect(never).toHaveLength(5)

      const vm = engine.startQuiz()
      const paper = vm.quiz!.questions!.map((q) => bank.questions.find((b) => b.pre === q.pre)!.id)
      expect(paper).toHaveLength(10)
      expect(never.every((id) => paper.includes(id))).toBe(true) // ① 先用完未练过的
      expect([...oldest].every((id) => paper.includes(id))).toBe(true) // ② 再用不在近期的
      expect(paper.some((id) => recent.has(id))).toBe(false) // ③ 近期原题最后手段——还没轮到
    }
  })

  it('①②耗尽才动用近期原题：第 1 组全进 + 恰好补 5 道近期原题（多种子不变量）', () => {
    const bank = pointBank({ 比较级: 20 })
    for (const seed of [5, 77, 4242]) {
      const { engine, storage } = entered(bank, seed)
      engine.updateSettings({ pcount: 5 })
      for (let g = 0; g < 4; g++) runGroup(engine, bank) // 20 题全部练过
      const doc = recentDoc(storage)
      const oldest = new Set(doc.groups[0]!)
      const recent = new Set(doc.groups.slice(-3).flat())
      expect(recent.size).toBe(15)

      const vm = engine.startQuiz()
      const paper = vm.quiz!.questions!.map((q) => bank.questions.find((b) => b.pre === q.pre)!.id)
      expect(paper).toHaveLength(10)
      expect([...oldest].every((id) => paper.includes(id))).toBe(true) // ② 练过但不在近期的优先
      expect(paper.filter((id) => recent.has(id))).toHaveLength(5) // ③ 缺口才由近期原题补上
    }
  })

  it('回退静默：卷面确有原题时，视图模型不含任何「回退/原题」标记', () => {
    const bank = pointBank({ 比较级: 20 })
    const { engine } = entered(bank)
    engine.updateSettings({ pcount: 5 })
    for (let g = 0; g < 4; g++) runGroup(engine, bank)
    const vm = engine.startQuiz()
    expect(vm.quiz!.questions).toHaveLength(10)
    const json = JSON.stringify(vm.quiz)
    expect(json).not.toContain('回退')
    expect(json).not.toContain('原题')
    expect(Object.keys(vm.quiz!.questions![0]!).sort()).toEqual(['answer', 'given', 'no', 'post', 'pre'])
  })
})

describe('空态退回考频配比（新档案 / 无近期数据 / 范围刚改）', () => {
  const bank = pointBank({ 比较级: 12, 最高级: 6, '单复数（规则）': 6 })

  it('练过但没有走完的组（近期为空）：不构成权重，照考频配比 5/3/2', () => {
    for (const seed of [7, 42, 2026]) {
      const { engine } = entered(bank, seed)
      engine.updateSettings({ pcount: 5 })
      let vm = engine.startPractice()
      const rec = bank.questions.find((b) => b.pre === vm.practice!.question!.pre)!
      engine.pickPos(rec.pos)
      engine.togglePoint(rec.point)
      engine.submitPoints()
      vm = engine.submitFill(rec.answer)
      engine.nextQuestion() // 只做完 1 题，组未走完
      expect(pointCounts(bank, engine)).toEqual({ 比较级: 5, 最高级: 3, '单复数（规则）': 2 })
    }
  })

  it('范围刚改（近期的题全在新范围外）：新范围内照考频配比，不混入旧范围考点', () => {
    for (const seed of [11, 88, 2027]) {
      const { engine } = entered(bank, seed)
      engine.updateSettings({ pcount: 5 })
      scopeTo(engine, '比较级')
      runGroup(engine, bank) // 近期只有比较级
      scopeTo(engine, '最高级', '单复数（规则）') // 范围刚改成与近期无关
      expect(pointCounts(bank, engine)).toEqual({ 比较级: 0, 最高级: 5, '单复数（规则）': 5 })
    }
  })
})

describe('近期练习次数 N（设置滑杆 1~5）立即影响下一次组卷', () => {
  /** 造四组历史：比较级×5 → 最高级×5 → 比较级×5 → 最高级×5 */
  function practicedEngine(bank: Bank, seed: number) {
    const ctx = entered(bank, seed)
    ctx.engine.updateSettings({ pcount: 5 })
    for (const leaf of ['比较级', '最高级', '比较级', '最高级']) {
      scopeTo(ctx.engine, leaf)
      runGroup(ctx.engine, bank)
    }
    ctx.engine.selectAllScope()
    return ctx
  }

  it('N=3（默认）权重 5:10 → 3/7；改 N=1 → 0/10；改 N=5 → 5/5（无需再练）', () => {
    const bank = pointBank({ 比较级: 12, 最高级: 12 })
    for (const seed of [1, 23, 101]) {
      const { engine } = practicedEngine(bank, seed)
      expect(pointCounts(bank, engine)).toEqual({ 比较级: 3, 最高级: 7 }) // 近 3 组 = 后三组
      engine.updateSettings({ recent: 1 })
      expect(pointCounts(bank, engine)).toEqual({ 比较级: 0, 最高级: 10 }) // 只看最后 1 组
      engine.updateSettings({ recent: 5 })
      expect(pointCounts(bank, engine)).toEqual({ 比较级: 5, 最高级: 5 }) // 看全部 4 组
    }
  })
})

describe('临时范围组同样算近期练习组（跟随以「做完的组」为准，不分常规/临时）', () => {
  it('临时组后开卷：权重全在该考点，且回避该组原题（未练过的先用）', () => {
    const bank = pointBank({ 比较级: 12, 最高级: 6 })
    for (const seed of [4, 17, 2028]) {
      const { engine, storage } = entered(bank, seed)
      engine.updateSettings({ pcount: 5 })
      const tempIds = runGroup(engine, bank, '比较级')
      expect(tempIds).toHaveLength(5)

      const vm = engine.startQuiz() // 长期范围仍是默认全部
      const paper = vm.quiz!.questions!.map((q) => bank.questions.find((b) => b.pre === q.pre)!.id)
      expect(paper).toHaveLength(10)
      expect(paper.every((id) => bank.questions.find((q) => q.id === id)!.point === '比较级')).toBe(true)
      expect(paper.filter((id) => tempIds.includes(id))).toHaveLength(3) // 7 道未练 + 3 道近期原题
      const ever = new Set(recentDoc(storage).ever)
      expect(paper.filter((id) => !ever.has(id))).toHaveLength(7) // ① 未练过的全进卷

      // 刷新模拟：近期档案持久化，新引擎照常跟随
      const e2 = makeEngine(storage, bank, seed)
      e2.openApp()
      e2.selectProfile('p1')
      const again = e2.startQuiz()
      const paper2 = again.quiz!.questions!.map((q) => bank.questions.find((b) => b.pre === q.pre)!.id)
      expect(paper2.filter((id) => !ever.has(id))).toHaveLength(7)
    }
  })
})
