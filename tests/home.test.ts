import { describe, expect, it } from 'vitest'
import { memoryStorage, seededRng } from './helpers/doubles'
import { createEngine } from '../src/engine'
import type { Engine } from '../src/engine'
import type { Bank, QuestionRecord } from '../src/data'
import type { Clock } from '../src/engine/types'
import type { MemoryStorage } from './helpers/doubles'

/**
 * 13 票引擎接缝测试：首页与今日摘要。
 * 五块数字与当前档案数据一致（练习/测验后任意命令的 vm 即刷新）、当日无数据出空态行不出空仪表、
 * 空态行与大入口的题数跟随设置档位、出题说明卡的 N 值跟随近期练习设置、每日计数跨日清零且持久化。
 * 只发命令、断言 vm 与注入 storage 的副作用；时间用可快进 clock（本地日历日构造，测试机时区不影响判定）。
 */

/** 本地日历日的第 0 天 09:00（与 11 票测试同款构造） */
const DAY0 = new Date(2026, 11, 6, 9, 0, 0).getTime()
const DAY = 86_400_000

/** 可快进的 clock：advance(ms) 手动走时间 */
function steppingClock(start: number): { clock: Clock; advance: (ms: number) => void } {
  let ms = start
  return { clock: { now: () => ms }, advance: (d) => (ms += d) }
}

/** 手工题：正答一次过关；'zzz' 必错（无映射 → 默认 形式错） */
function q(id: string, point: string): QuestionRecord {
  return {
    id,
    pre: `${id.toUpperCase()} `,
    post: ' end.',
    given: 'gg',
    pos: '副词',
    point,
    pointOptions: [point, '最高级', '形容词变副词', '单复数（规则）'],
    pointHint: 'HINT',
    icptWhy: 'WHY',
    answer: `ok ${id}`,
    wrong: {},
    clues: [],
    cheatRefs: [],
    parts: [],
    hard: false,
    difficulty: '基础',
  }
}

/** 三考点 × 各 2 题的题库（范围树两组四叶子——部分勾选/本轮进度的形状都用得上） */
const BANK: Bank = {
  questions: [
    q('a1', '比较级'),
    q('a2', '比较级'),
    q('b1', '最高级'),
    q('b2', '最高级'),
    q('c1', '单复数（规则）'),
    q('c2', '单复数（规则）'),
  ],
  cheat: [],
  scope: [
    { g: '形容词', leaves: ['比较级', '最高级'] },
    { g: '名词', leaves: ['单复数（规则）', '不可数名词'] },
  ],
}

function makeEngine(storage: MemoryStorage, clock: Clock, bank: Bank = BANK, seed = 20261206): Engine {
  return createEngine({ storage, clock, rng: seededRng(seed), bank })
}

function entered(clock: Clock, storage = memoryStorage(), bank: Bank = BANK): { engine: Engine; storage: MemoryStorage } {
  const engine = makeEngine(storage, clock, bank)
  engine.openApp()
  engine.createProfile({ name: '小林', av: 0 })
  engine.selectProfile('p1')
  return { engine, storage }
}

/** 直读持久化的每日计数（副作用断言） */
function readDaily(storage: MemoryStorage): Record<string, { done: number; clean: number }> {
  return JSON.parse(storage.get('wt.p1.records')!).data.daily
}

/** 摘要块按标签前缀取（vm.home 来自 openApp 的重放——不改档案态，与最近命令同源） */
function tileOf(vm: ReturnType<Engine['openApp']>, label: string) {
  return vm.home!.tiles.find((t) => t.label.startsWith(label))
}

/** 当前题按 pre 对回题库记录（不依赖抽题顺序） */
function current(engine: Engine, bank: Bank): QuestionRecord {
  const pre = engine.openApp().practice!.question!.pre
  return bank.questions.find((b) => b.pre === pre)!
}

/** 一次过关做完一题（组末自动开新组；小结态或无会话时先开组） */
function passClean(engine: Engine, bank: Bank): void {
  engine.startPractice()
  const rec = current(engine, bank)
  engine.pickPos(rec.pos)
  engine.togglePoint(rec.point)
    engine.submitPoints()
  engine.submitFill(rec.answer)
  engine.nextQuestion()
}

/** 中途错最终对做完一题（记错入队） */
function passFlawed(engine: Engine, bank: Bank): void {
  engine.startPractice()
  const rec = current(engine, bank)
  engine.pickPos(rec.pos)
  engine.togglePoint(rec.point)
    engine.submitPoints()
  engine.submitFill('zzz')
  engine.submitFill(rec.answer)
  engine.nextQuestion()
}

describe('今日摘要：空态与五块数字', () => {
  it('首日空态：空态行 + 常驻三块，今日两块不出现（不出空仪表）', () => {
    const { engine } = entered(steppingClock(DAY0).clock)
    const home = engine.openApp().home!
    expect(home.todayEmpty).toBe('今天还没练，来 10 题？')
    expect(home.tiles.map((t) => t.label)).toEqual(['待重做', '当前范围 · 设置页可改', '本轮进度 · 一轮制'])
    expect(tileOf(engine.openApp(), '待重做')!.value).toBe('0')
    expect(tileOf(engine.openApp(), '当前范围')!.value).toBe('全部')
    expect(tileOf(engine.openApp(), '当前范围')!.unit).toBe('4 / 4')
    expect(tileOf(engine.openApp(), '本轮进度')!.value).toBe('0')
    expect(tileOf(engine.openApp(), '本轮进度')!.unit).toBe('/ 6')
  })

  it('练习后回首页即刷新：今日练/正确率随做完的题累计', () => {
    const { clock } = steppingClock(DAY0)
    const { engine } = entered(clock)
    passClean(engine, BANK)
    let home = engine.openApp().home!
    expect(home.todayEmpty).toBeNull()
    expect(home.tiles.find((t) => t.label === '今日练')!.value).toBe('1')
    expect(home.tiles.find((t) => t.label === '今日正确率')!.value).toBe('100%')
    passFlawed(engine, BANK)
    home = engine.openApp().home!
    expect(home.tiles.find((t) => t.label === '今日练')!.value).toBe('2')
    expect(home.tiles.find((t) => t.label === '今日正确率')!.value).toBe('50%')
    expect(home.todayEmpty).toBeNull()
  })

  it('测验交卷按整卷计入：全对的卷也落档、正确率含判对题', () => {
    const { engine, storage } = entered(steppingClock(DAY0).clock)
    engine.startQuiz()
    const qs = engine.openApp().quiz!.questions!
    expect(qs).toHaveLength(BANK.questions.length) // 池 6 < 档位 10 → 整卷更短
    qs.forEach((it, i) => {
      const rec = BANK.questions.find((b) => b.pre === it.pre)!
      engine.setQuizAnswer(i, rec.answer)
    })
    engine.submitQuiz()
    const vm = engine.openApp()
    expect(vm.home!.todayEmpty).toBeNull()
    expect(tileOf(vm, '今日练')!.value).toBe('6')
    expect(tileOf(vm, '今日正确率')!.value).toBe('100%')
    expect(tileOf(vm, '待重做')!.value).toBe('0') // 全对卷：不错题不进队
    expect(readDaily(storage)).toEqual({ '2026-12-06': { done: 6, clean: 6 } })
  })

  it('待重做块与错题本队列卡同数（同源，题库里已不存在的 qid 不数）', () => {
    const { engine } = entered(steppingClock(DAY0).clock)
    passFlawed(engine, BANK)
    expect(tileOf(engine.openApp(), '待重做')!.value).toBe('1')
    engine.startQuiz()
    const qs = engine.openApp().quiz!.questions!
    qs.forEach((_it, i) => engine.setQuizAnswer(i, 'zzz'))
    engine.submitQuiz()
    const vm = engine.openApp()
    expect(Number(tileOf(vm, '待重做')!.value)).toBe(vm.wrongbook!.queue.length)
    expect(vm.wrongbook!.queue.length).toBeGreaterThanOrEqual(BANK.questions.length)
  })

  it('当前范围块跟随设置：部分勾选出 2/4 式计数；范围收窄后本轮进度按池重算', () => {
    const { engine } = entered(steppingClock(DAY0).clock)
    engine.setScopeGroup('形容词') // 组头反转：默认全选 → 全不选，剩名词组两叶
    let vm = engine.openApp()
    expect(tileOf(vm, '当前范围')!.value).toBe('2')
    expect(tileOf(vm, '当前范围')!.unit).toBe('/ 4')
    expect(tileOf(vm, '本轮进度')!.unit).toBe('/ 2') // 池 = 单复数两题（不可数名词无题）
    passClean(engine, BANK)
    vm = engine.openApp()
    expect(tileOf(vm, '本轮进度')!.value).toBe('1')
  })

  it('空范围的本轮进度显示占位；空态行题数随练习档位', () => {
    const { engine } = entered(steppingClock(DAY0).clock)
    engine.clearScope()
    let vm = engine.openApp()
    expect(tileOf(vm, '本轮进度')!.value).toBe('—')
    expect(tileOf(vm, '本轮进度')!.unit).toBeNull()
    engine.selectAllScope()
    engine.updateSettings({ pcount: 5 })
    vm = engine.openApp()
    expect(vm.home!.todayEmpty).toBe('今天还没练，来 5 题？')
    expect(vm.home!.practiceEntry.note).toBe('5 题 · 一组十分钟内收尾')
    expect(vm.home!.practiceEntry.action).toBe('开始练习')
    expect(vm.home!.quizEntry.note).toBe('10 题 · 模拟真实考试')
    expect(vm.home!.quizEntry.action).toBe('开始测验')
  })
})

describe('今日摘要：跨日与持久化', () => {
  it('次日清零回空态；昨日计数仍在档（不丢）', () => {
    const { clock, advance } = steppingClock(DAY0)
    const { engine, storage } = entered(clock)
    passClean(engine, BANK)
    expect(tileOf(engine.openApp(), '今日练')!.value).toBe('1')
    advance(DAY)
    const vm = engine.openApp()
    expect(vm.home!.todayEmpty).toBe('今天还没练，来 10 题？')
    expect(vm.home!.tiles.some((t) => t.label === '今日练')).toBe(false)
    expect(readDaily(storage)).toEqual({ '2026-12-06': { done: 1, clean: 1 } })
  })

  it('刷新（新引擎同 storage）后今日计数照读', () => {
    const storage = memoryStorage()
    const { engine } = entered(steppingClock(DAY0).clock, storage)
    passClean(engine, BANK)
    passFlawed(engine, BANK)
    const again = makeEngine(storage, steppingClock(DAY0).clock)
    again.openApp()
    again.selectProfile('p1')
    const vm = again.openApp()
    expect(tileOf(vm, '今日练')!.value).toBe('2')
    expect(tileOf(vm, '今日正确率')!.value).toBe('50%')
  })

  it('每日计数按本地日历日分档，且只保最近 30 天', () => {
    const { clock, advance } = steppingClock(DAY0)
    const { engine, storage } = entered(clock)
    for (let i = 0; i < 32; i++) {
      passClean(engine, BANK)
      advance(DAY)
    }
    const daily = readDaily(storage)
    const keys = Object.keys(daily).sort()
    expect(keys).toHaveLength(30)
    expect(keys[0]).toBe('2026-12-08') // 12-06、12-07 两天被裁掉
    expect(daily['2027-01-06']).toEqual({ done: 1, clean: 1 }) // 每天恰一题、一次过关
  })
})

describe('出题说明卡与首页杂项', () => {
  it('说明卡两行与 07/09 行为一致：N 值跟随近期练习设置', () => {
    const { engine } = entered(steppingClock(DAY0).clock)
    let home = engine.openApp().home!
    expect(home.algoPractice).toContain('本轮已做')
    expect(home.algoPractice).toContain('上一轮末尾做过的题排到新轮靠后')
    expect(home.algoQuiz).toContain('最近 3 次')
    expect(home.algoQuiz).toContain('先出没练过的题、再退回练过但不在近期的题、最后才让近期原题进卷')
    expect(home.algoQuiz).toContain('按范围内考频配比出卷')
    engine.updateSettings({ recent: 5 })
    home = engine.openApp().home!
    expect(home.algoQuiz).toContain('最近 5 次')
    expect(home.algoQuiz).not.toContain('最近 3 次')
  })

  it('头部标签点名当前档案；未进入档案时 home 为 null；档案间摘要隔离', () => {
    const storage = memoryStorage()
    const engine = makeEngine(storage, steppingClock(DAY0).clock)
    engine.openApp()
    expect(engine.openApp().home).toBeNull()
    engine.createProfile({ name: '小林', av: 0 })
    engine.createProfile({ name: '小明', av: 1 })
    engine.selectProfile('p1')
    passClean(engine, BANK)
    expect(engine.openApp().home!.titleTag).toBe('小林的主场')
    engine.selectProfile('p2')
    const other = engine.openApp().home!
    expect(other.titleTag).toBe('小明的主场')
    expect(other.todayEmpty).toBe('今天还没练，来 10 题？') // 档案隔离：小林的今日练不串档
  })
})
