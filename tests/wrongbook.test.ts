import { describe, expect, it } from 'vitest'
import { memoryStorage, seededRng } from './helpers/doubles'
import { createEngine } from '../src/engine'
import type { Engine } from '../src/engine'
import type { Bank, QuestionRecord } from '../src/data'
import type { Clock, Rng } from '../src/engine/types'
import type { MemoryStorage } from './helpers/doubles'

/**
 * 11 票引擎接缝测试：错题本与待重做队列。
 * 只看命令返回的 vm 与注入 storage 的副作用：隔天门槛（自然日）、全链路对才移出、
 * 再错回队列最前、队列不受范围影响、「只练这个考点」临时范围、双维度同源、变式优先/回退。
 * 入队走测验路径（交卷记档）——测验不触碰轮档，队列顺序因此完全可预测。
 */

/** 本地日历日的第 0 天 09:00（测试机的时区不影响自然日判定） */
const DAY0 = new Date(2026, 11, 6, 9, 0, 0).getTime()
const DAY = 86_400_000

/** 可快进的 clock：advance(ms) 手动走时间 */
function steppingClock(start: number): { clock: Clock; advance: (ms: number) => void } {
  let ms = start
  return { clock: { now: () => ms }, advance: (d) => (ms += d) }
}

const A1: QuestionRecord = {
  id: 'a1',
  pre: 'A1 ',
  post: ' end.',
  given: 'aa',
  pos: '副词',
  point: '比较级',
  pointOptions: ['比较级', '最高级', '形容词变副词', '单复数（规则）'],
  pointHint: 'HINT',
  icptWhy: 'WHY',
  answer: 'more aa',
  wrong: {},
  clues: [],
  cheatRefs: [],
  parts: [],
  hard: false,
  difficulty: '基础',
  variantGroup: 2,
}
/** a1 的同考点同变式组孪生（重做时优先出的那道「没做过的变式」） */
const A2: QuestionRecord = { ...A1, id: 'a2', pre: 'A2 ' }
/** 无变式组标注的单题考点 */
const B1: QuestionRecord = {
  id: 'b1',
  pre: 'B1 ',
  post: ' end.',
  given: 'student',
  pos: '名词',
  point: '单复数（规则）',
  pointOptions: ['单复数（规则）', '不可数名词', '比较级', '最高级'],
  pointHint: 'HINT',
  icptWhy: 'WHY',
  answer: 'students',
  wrong: {},
  clues: [],
  cheatRefs: [],
  parts: [],
  hard: false,
  difficulty: '基础',
}
const C1: QuestionRecord = { ...B1, id: 'c1', pre: 'C1 ', given: 'cc', point: '不可数名词', answer: 'cc', variantGroup: 7 }
const C2: QuestionRecord = { ...C1, id: 'c2', pre: 'C2 ' }

function bankOf(...questions: QuestionRecord[]): Bank {
  return {
    questions,
    cheat: [],
    scope: [
      { g: '形容词', leaves: ['比较级', '最高级'] },
      { g: '名词', leaves: ['单复数（规则）', '不可数名词'] },
    ],
  }
}

function makeEngine(storage: MemoryStorage, bank: Bank, clock: Clock, seed = 20261206): Engine {
  const rng: Rng = seededRng(seed)
  return createEngine({ storage, clock, rng, bank })
}

function entered(
  bank: Bank,
  clock: Clock,
  storage: MemoryStorage = memoryStorage(),
): { engine: Engine; storage: MemoryStorage } {
  const engine = makeEngine(storage, bank, clock)
  engine.openApp()
  engine.createProfile({ name: '小林', av: 0 })
  engine.selectProfile('p1')
  return { engine, storage }
}

/** 交一张「指定题答错、其余全对」的卷：测验记档路径入队（不触碰轮档，顺序 = 卷面序） */
function quizWrong(engine: Engine, bank: Bank, wrongIds: string[]): void {
  const vm = engine.startQuiz()
  expect(vm.ok).toBe(true)
  vm.quiz!.questions!.forEach((qvm, i) => {
    const rec = bank.questions.find((b) => b.pre === qvm.pre)!
    engine.setQuizAnswer(i, wrongIds.includes(rec.id) ? 'zzz' : rec.answer)
  })
  expect(engine.submitQuiz().ok).toBe(true)
}

/** 直读注入 storage 里的学习记录文档（副作用断言） */
function readDoc(storage: MemoryStorage): { wrongbook: { qid: string; times: number; lastWrong: string }[]; redo: { qid: string; queuedAt: number }[] } {
  return JSON.parse(storage.get('wt.p1.records')!).data
}

/** 当前练习题对应的题库记录（靠 vm 里的题面 pre 对回题库） */
function currentOf(vm: AppVmLike, bank: Bank): QuestionRecord {
  return bank.questions.find((b) => b.pre === vm.practice!.question!.pre)!
}

type AppVmLike = ReturnType<Engine['startRedo']>

/** 一道题走「一次过关」最快路径 */
function cleanPass(engine: Engine, rec: QuestionRecord): void {
  engine.pickPos(rec.pos)
  engine.togglePoint(rec.point)
    engine.submitPoints()
  expect(engine.submitFill(rec.answer).practice!.question!.resolved).toBe(true)
}

/** 一道题走「判错后看解析」最快路径（resolved 记错） */
function failByReveal(engine: Engine, rec: QuestionRecord): void {
  engine.pickPos(rec.pos)
  engine.togglePoint(rec.point)
    engine.submitPoints()
  engine.submitFill('zzz')
  expect(engine.revealAnswer().practice!.question!.resolved).toBe(true)
}

describe('错题自动入队与双维度视图（同一份错题数据）', () => {
  it('测验记错的题进错题本与队列；badge = 条目数，与两个维度的行数一致', () => {
    const { clock } = steppingClock(DAY0)
    const bank = bankOf(A1, A2, B1)
    const { engine } = entered(bank, clock)
    quizWrong(engine, bank, ['a1', 'a2', 'b1'])

    const wb = engine.openApp().wrongbook // openApp 不改变会话内档案；用任何命令的 vm 均可
    expect(engine.selectProfile('p1').wrongbook).toEqual(wb) // 同一份数据，与命令无关
    expect(wb!.badge).toBe(3)
    expect(wb!.queue).toHaveLength(3)
    expect(wb!.groups.reduce((n, g) => n + g.rows.length, 0)).toBe(3) // 按考点维度同源
    expect(wb!.words.reduce((n, w) => n + w.times, 0)).toBe(3) // 按单词维度同源
    expect(wb!.emptyHint).toBeNull()
  })

  it('按考点分组：薄弱排序在前、计数成文；按单词列表：同词聚合求和', () => {
    const { clock } = steppingClock(DAY0)
    const bank = bankOf(A1, A2, B1, C1)
    const { engine } = entered(bank, clock)
    quizWrong(engine, bank, ['a1', 'a2', 'b1']) // 比较级 2 条、单复数 1 条

    const wb = engine.startQuiz().wrongbook
    expect(wb!.groups.map((g) => g.point)).toEqual(['比较级', '单复数（规则）'])
    expect(wb!.groups[0]!.countLabel).toBe('2 条错题')
    expect(wb!.groups[0]!.weak).toBe(true) // 条目最多且 ≥2 → 薄弱
    expect(wb!.groups[1]!.weak).toBe(false)
    expect(wb!.words[0]).toMatchObject({ word: 'aa', times: 2, point: '比较级' }) // a1/a2 同所给词聚合
    expect(wb!.words[1]).toMatchObject({ word: 'student', times: 1 })
  })

  it('错题本行成文：最近错误形式对照、错因标签（测验来源点名测验语义）、日期', () => {
    const { clock } = steppingClock(DAY0)
    const bank = bankOf(A1, B1)
    const { engine } = entered(bank, clock)
    quizWrong(engine, bank, ['a1']) // 测验答错 a1，作答原文 zzz
    const row = engine.startQuiz().wrongbook!.groups[0]!.rows[0]!
    expect(row).toMatchObject({ qid: 'a1', answer: 'more aa', lastWrong: 'zzz', times: 1 })
    expect(row.causeLabel).toBe('测验记错') // 测验只记对/错
    expect(row.dateLabel).toBe('12-06')
    expect(row.inQueue).toBe(true)
  })

  it('未进入档案时 wrongbook 为 null；空错题本给空态提示', () => {
    const { clock } = steppingClock(DAY0)
    const engine = makeEngine(memoryStorage(), bankOf(A1), clock)
    engine.openApp()
    expect(engine.openApp().wrongbook).toBeNull()
    const { engine: e2 } = entered(bankOf(A1), clock)
    const wb = e2.startQuiz().wrongbook
    expect(wb!.badge).toBe(0)
    expect(wb!.emptyHint).toContain('还没有错题')
    expect(wb!.queue).toHaveLength(0)
  })
})

describe('隔天门槛（自然日）', () => {
  it('当日错题当日不可重做、次日可做（固定时间快进）', () => {
    const { clock, advance } = steppingClock(DAY0)
    const bank = bankOf(A1) // 无孪生 → 次日重做出原题
    const { engine } = entered(bank, clock)
    quizWrong(engine, bank, ['a1'])

    const today = engine.startQuiz().wrongbook!
    expect(today.queue[0]).toMatchObject({ qid: 'a1', canRedo: false })
    expect(today.queue[0]!.badge).toContain('明天')
    expect(today.canRedo).toBe(false)
    expect(today.redoGateNote).toContain('明天')
    const rejected = engine.startRedo()
    expect(rejected.ok).toBe(false)
    expect(rejected.notice).toContain('明天')
    expect(rejected.practice).toBeNull()

    advance(DAY) // 次日同一时刻 → 恰好跨一个自然日
    const tomorrow = engine.startQuiz().wrongbook!
    expect(tomorrow.queue[0]!.canRedo).toBe(true)
    expect(tomorrow.queue[0]!.badge).toContain('已隔 1 天')
    const vm = engine.startRedo()
    expect(vm.ok).toBe(true)
    expect(vm.nav).toBe('practice')
    expect(vm.notice).toContain('变式')
    expect(vm.practice!.sessionNote).toContain('重做')
    expect(vm.practice!.sessionNote).toContain('不受设置范围影响')
    expect(currentOf(vm, bank).id).toBe('a1') // 无变式数据 → 直接原题
  })

  it('守卫：未进入档案 / 队列为空 → 拒绝并说明', () => {
    const { clock } = steppingClock(DAY0)
    const engine = makeEngine(memoryStorage(), bankOf(A1), clock)
    engine.openApp()
    expect(engine.startRedo().notice).toContain('档案')
    const { engine: e2 } = entered(bankOf(A1), clock)
    const vm = e2.startRedo()
    expect(vm.ok).toBe(false)
    expect(vm.notice).toContain('还没有待重做')
  })
})

describe('重做结算：全链路对才移出；再错回队列最前', () => {
  it('三步无错 + 首填即对 → 移出队列；错题本条目保留（移出 ≠ 删档案）', () => {
    const { clock, advance } = steppingClock(DAY0)
    const bank = bankOf(A1)
    const { engine, storage } = entered(bank, clock)
    quizWrong(engine, bank, ['a1'])
    advance(DAY)

    const vm = engine.startRedo()
    cleanPass(engine, currentOf(vm, bank))
    const doc = readDoc(storage)
    expect(doc.redo).toEqual([]) // 移出
    expect(doc.wrongbook).toHaveLength(1) // 错题本保留
    const wb = engine.nextQuestion().wrongbook!
    expect(wb.queue).toHaveLength(0)
    expect(wb.queueEmptyNote).not.toBeNull()
    expect(wb.badge).toBe(1)
    expect(engine.nextQuestion().practice!.summary).toMatchObject({ title: '这组重做完成', clean: 1, flawed: 0 })
  })

  it('任何一步再错 → 回队列最前；出的是变式时，条目原题回最前、变式按新错排队尾', () => {
    const { clock, advance } = steppingClock(DAY0)
    const bank = bankOf(A1, A2, B1, C1, C2) // b1 无变式；c1/a1 各有孪生——垫出「条目在中间」的队序
    const { engine, storage } = entered(bank, clock)
    quizWrong(engine, bank, ['b1']) // 队 [b1]
    advance(DAY)
    quizWrong(engine, bank, ['c1']) // 队 [b1, c1]（c1 今日，明日起可重做）
    advance(DAY)
    quizWrong(engine, bank, ['a1']) // 队 [b1, c1, a1]
    advance(DAY) // 第 4 天：三条全部隔天

    const vm = engine.startRedo()
    // 队序 = 存储序：b1（无变式组 → 原题）、c1（变式 c2 未做过 → 出 c2）、a1（变式 a2 → 出 a2）
    const r1 = currentOf(vm, bank)
    expect(r1.id).toBe('b1')
    cleanPass(engine, r1) // b1 全链路对 → 移出；队 [c1, a1]
    const vm2 = engine.nextQuestion()
    const r2 = currentOf(vm2, bank)
    expect(r2.id).toBe('c2') // c1 的变式
    failByReveal(engine, r2) // 再错：c1 条目回最前；变式 c2 是新错 → 排队尾 → 队 [c1, a1, c2]
    const vm3 = engine.nextQuestion()
    const r3 = currentOf(vm3, bank)
    expect(r3.id).toBe('a2') // a1 的变式
    failByReveal(engine, r3) // 再错：a1 条目从中间提到最前 → 队 [a1, c1, c2]

    const doc = readDoc(storage)
    // 队列终态：a1 提到最前（原题条目）、c1 随后再错也居前、判错的变式 c2/a2 按新错排队尾
    expect(doc.redo.map((r) => r.qid)).toEqual(['a1', 'c1', 'c2', 'a2'])
    expect(doc.redo[0]!.queuedAt).toBe(DAY0 + 3 * DAY) // 「隔天可重做」从再错当天重新起算
    expect(doc.wrongbook.map((w) => w.qid).sort()).toEqual(['a1', 'a2', 'b1', 'c1', 'c2'])
    // 错题本按「实际答错的那道题」计数：变式 c2 被判错 → c2 自记 1 次；原题条目 c1 只保留测验那 1 次
    expect(doc.wrongbook.find((w) => w.qid === 'c1')!.times).toBe(1)
    expect(doc.wrongbook.find((w) => w.qid === 'c2')!.times).toBe(1)

    const sum = engine.nextQuestion().practice!.summary!
    expect(sum).toMatchObject({ total: 3, clean: 1, flawed: 2 })
    expect(sum.note).toContain('最前')
  })

  it('重做中的作答照常记「本轮已做」（重走练习模式的轮档语义）', () => {
    const { clock, advance } = steppingClock(DAY0)
    const bank = bankOf(A1, A2)
    const { engine, storage } = entered(bank, clock)
    quizWrong(engine, bank, ['a1'])
    advance(DAY)
    const vm = engine.startRedo()
    expect(currentOf(vm, bank).id).toBe('a2') // 变式优先
    failByReveal(engine, currentOf(vm, bank)) // a1 条目回最前
    const round = JSON.parse(storage.get('wt.p1.round')!).data.done as string[]
    expect(round).toContain('a2') // 重走练习模式：记「本轮已做」
  })

  it('常规练习中再错已入队的题 → 同样提到队列最前并刷新入队时间', () => {
    const { clock, advance } = steppingClock(DAY0)
    const bank = bankOf(A1, A2, B1)
    const { engine, storage } = entered(bank, clock)
    quizWrong(engine, bank, ['a1']) // 队 [a1]
    advance(DAY)
    quizWrong(engine, bank, ['b1']) // 队 [a1, b1]（b1 今日）
    advance(DAY)
    // 临时范围练习「单复数（规则）」：池只有 b1，走揭示路径再错
    const vm = engine.startPractice('单复数（规则）')
    const b1 = bank.questions.find((b) => b.id === 'b1')!
    expect(currentOf(vm, bank).id).toBe('b1')
    failByReveal(engine, b1)
    const doc = readDoc(storage)
    expect(doc.redo.map((r) => r.qid)).toEqual(['b1', 'a1']) // 从队中提到最前
    expect(doc.redo[0]!.queuedAt).toBe(DAY0 + 2 * DAY)
  })
})

describe('队列不受设置范围影响（错题驱动而非范围驱动）', () => {
  it('范围改窄 / 清空后，队列中的错题仍全部可练；长期范围不被重做改动', () => {
    const { clock, advance } = steppingClock(DAY0)
    const bank = bankOf(A1, A2, B1)
    const { engine } = entered(bank, clock)
    quizWrong(engine, bank, ['a1']) // 比较级题入队
    advance(DAY)
    engine.clearScope()
    engine.setScopeLeaf('单复数（规则）', true) // 长期范围只剩名词考点

    const vm = engine.startRedo()
    expect(vm.ok).toBe(true)
    expect(currentOf(vm, bank).point).toBe('比较级') // 出队不看范围
    expect(vm.practice!.tempScope).toBeNull() // 重做不是临时范围（无横幅）
    const scopeAfter = engine.startQuiz().settings!.groups
    expect(scopeAfter[1]!.leaves.map((l) => ({ n: l.name, on: l.on }))).toEqual([
      { n: '单复数（规则）', on: true },
      { n: '不可数名词', on: false },
    ]) // 长期范围保持改窄后的样子
  })

  it('范围清空时练习被守卫拦下，重做照常开组', () => {
    const { clock, advance } = steppingClock(DAY0)
    const bank = bankOf(A1)
    const { engine } = entered(bank, clock)
    quizWrong(engine, bank, ['a1'])
    advance(DAY)
    engine.clearScope()
    expect(engine.startPractice().ok).toBe(false) // 空范围守卫（07 票）
    expect(engine.startRedo().ok).toBe(true) // 错题驱动，不看范围
  })
})

describe('「只练这个考点」：确认文案出自引擎，确认后以临时范围开组', () => {
  it('分组头确认文案点名考点与「长期范围保持不变」；临时范围机制沿 07 票', () => {
    const { clock } = steppingClock(DAY0)
    const bank = bankOf(A1, A2, B1)
    const { engine } = entered(bank, clock)
    quizWrong(engine, bank, ['a1'])
    const onlyThis = engine.startQuiz().wrongbook!.groups[0]!.onlyThis
    expect(onlyThis.title).toContain('比较级')
    expect(onlyThis.body).toContain('临时范围')
    expect(onlyThis.body).toContain('长期范围保持不变')
    expect(onlyThis.ok).toBe('开始练习')

    const vm = engine.startPractice('比较级')
    expect(vm.ok).toBe(true)
    expect(vm.practice!.tempScope!.point).toBe('比较级')
    expect(vm.practice!.tempScope!.banner).toContain('仅本次')
  })
})

describe('变式优先：有未做过的同考点变式先出，用尽回退原题', () => {
  it('孪生未做过 → 出孪生（换题不换考点）；全链路对后移出的是原题条目', () => {
    const { clock, advance } = steppingClock(DAY0)
    const bank = bankOf(A1, A2)
    const { engine, storage } = entered(bank, clock)
    quizWrong(engine, bank, ['a1'])
    advance(DAY)
    const vm = engine.startRedo()
    const serving = currentOf(vm, bank)
    expect(serving.id).toBe('a2')
    expect(serving.point).toBe(A1.point) // 换题不换考点
    cleanPass(engine, serving) // 变式全链路对 → a1 条目移出
    expect(readDoc(storage).redo).toEqual([])
    expect(readDoc(storage).wrongbook.map((w) => w.qid)).toEqual(['a1']) // 变式一次过关不进错题本
  })

  it('孪生本轮已做过 → 回退原题；两道孪生都在队列 → 各出各的原题（队里的题不出让当变式）', () => {
    const { clock, advance } = steppingClock(DAY0)
    const bank = bankOf(A1, A2)
    const { engine, storage } = entered(bank, clock)
    // 临时范围练习把 a1/a2 都做过（a1 揭示记错、a2 一次过关）→ 轮档含两题、队列只 a1
    const vm = engine.startPractice('比较级')
    const first = bank.questions.find((b) => b.pre === vm.practice!.question!.pre)!
    const second = bank.questions.find((b) => b.id !== first.id)!
    failByReveal(engine, first)
    engine.nextQuestion()
    cleanPass(engine, second)
    expect(readDoc(storage).redo.map((r) => r.qid)).toEqual([first.id])
    advance(DAY)

    const redoVm = engine.startRedo()
    // a1 的孪生 a2 已在本轮做过 → 回退原题 a1
    expect(currentOf(redoVm, bank).id).toBe(first.id)

    // 孪生双双在队（测验把两道都判错）：各自条目都出原题，不出让对方当变式
    const { clock: c2, advance: adv2 } = steppingClock(DAY0)
    const { engine: e2 } = entered(bank, c2)
    quizWrong(e2, bank, ['a1', 'a2'])
    adv2(DAY)
    const vm2 = e2.startRedo()
    const q1 = currentOf(vm2, bank)
    e2.pickPos(q1.pos)
    e2.togglePoint(q1.point)
    e2.submitPoints()
    e2.submitFill(q1.answer)
    const vm3 = e2.nextQuestion()
    const q2 = currentOf(vm3, bank)
    expect(new Set([q1.id, q2.id])).toEqual(new Set(['a1', 'a2'])) // 两条目各出原题
  })

  it('无变式组标注的题直接出原题', () => {
    const { clock, advance } = steppingClock(DAY0)
    const bank = bankOf(B1, C1, C2)
    const { engine } = entered(bank, clock)
    quizWrong(engine, bank, ['b1'])
    advance(DAY)
    expect(currentOf(engine.startRedo(), bank).id).toBe('b1')
  })

  it('队列行徽标预告出题：变式可用标「变式 · 未做过」，用尽标「原题 · 已隔 N 天」', () => {
    const { clock, advance } = steppingClock(DAY0)
    const bank = bankOf(A1, A2, B1)
    const { engine } = entered(bank, clock)
    quizWrong(engine, bank, ['a1', 'b1'])
    advance(DAY)
    const wb = engine.startQuiz().wrongbook!
    const byId = new Map(wb.queue.map((r) => [r.qid, r]))
    expect(byId.get('a1')!.badge).toBe('变式 · 未做过') // a2 没做过
    expect(byId.get('b1')!.badge).toBe('原题 · 已隔 1 天') // 无孪生
  })
})
