import { describe, expect, it } from 'vitest'
import { memoryStorage, seededRng } from './helpers/doubles'
import { createEngine } from '../src/engine'
import type { Engine } from '../src/engine'
import type { Bank, QuestionRecord } from '../src/data'
import type { Clock, Rng } from '../src/engine/types'
import type { MemoryStorage } from './helpers/doubles'

/**
 * 14 票引擎接缝测试：学情报告与数据出口。
 * 只看命令返回的 vm 与注入 storage 的副作用：JSON 备份往返（换浏览器 / 清空档案）、
 * 导入只写当前档案命名空间、报告数字与错题本同源、薄弱考点口径与排序、错因分布近 30 条窗口、
 * 文本报告五节与文件名、「上次备份时间」随导出更新且常驻。
 */

/** 本地日历日的第 0 天 09:00（测试机的时区不影响日期文案与自然日判定） */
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
const A2: QuestionRecord = { ...A1, id: 'a2', pre: 'A2 ' }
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
const C1: QuestionRecord = {
  ...B1,
  id: 'c1',
  pre: 'C1 ',
  given: 'cc',
  point: '不可数名词',
  answer: 'cc',
  variantGroup: 7,
}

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

function makeEngine(storage: MemoryStorage, bank: Bank, clock: Clock, seed = 20261207): Engine {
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

/** 交一张「指定题答错、其余全对」的卷：测验记档路径入队（不触碰轮档与近期档） */
function quizWrong(engine: Engine, bank: Bank, wrongIds: string[]): void {
  const vm = engine.startQuiz()
  expect(vm.ok).toBe(true)
  vm.quiz!.questions!.forEach((qvm, i) => {
    const rec = bank.questions.find((b) => b.pre === qvm.pre)!
    engine.setQuizAnswer(i, wrongIds.includes(rec.id) ? 'zzz' : rec.answer)
  })
  expect(engine.submitQuiz().ok).toBe(true)
}

type VmLike = ReturnType<Engine['startPractice']>

/** 当前练习题对应的题库记录（靠 vm 里的题面 pre 对回题库） */
function currentOf(vm: VmLike, bank: Bank): QuestionRecord {
  return bank.questions.find((b) => b.pre === vm.practice!.question!.pre)!
}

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

/** 混合状态引擎：测验错 1 题 + 比较级练 2 题（1 对 1 错）+ 不可数名词练 1 题（全对） */
function mixedEngine(): { engine: Engine; storage: MemoryStorage; bank: Bank; clock: Clock; advance: (ms: number) => void } {
  const { clock, advance } = steppingClock(DAY0)
  const bank = bankOf(A1, A2, B1, C1)
  const { engine, storage } = entered(bank, clock)
  quizWrong(engine, bank, ['b1']) // 单复数：做过 1 题、错 1 题
  advance(DAY)
  const p1 = engine.startPractice('比较级')
  cleanPass(engine, currentOf(p1, bank)) // 比较级第 1 题一次过关
  engine.nextQuestion()
  failByReveal(engine, currentOf(engine.nextQuestion(), bank)) // 比较级第 2 题记错
  engine.nextQuestion() // 组末小结：近期练习组落档
  const p2 = engine.startPractice('不可数名词')
  cleanPass(engine, currentOf(p2, bank)) // 不可数名词：做过 1 题、无错
  engine.nextQuestion()
  return { engine, storage, bank, clock, advance }
}

/** 学习四文档的叶子键（备份 / 导入的完整覆盖面） */
const LEAVES = ['settings', 'records', 'round', 'recent'] as const

describe('JSON 备份：导出 → 清空 / 换浏览器 → 导入后状态完全恢复', () => {
  it('导出文件带 schemaVersion 与完整档案状态；文件名含档案名与日期', () => {
    const { engine, storage } = mixedEngine()
    engine.updateSettings({ pcount: 5, recent: 2 })
    engine.setScopeLeaf('最高级', false)

    const vm = engine.exportBackup()
    expect(vm.ok).toBe(true)
    expect(vm.file!.kind).toBe('json')
    expect(vm.file!.filename).toBe('备份-小林-2026-12-07.json') // 导出发生在 DAY0+1 天的 09:00
    const doc = JSON.parse(vm.file!.content)
    expect(doc.schemaVersion).toBe(1)
    expect(doc.data.settings).toMatchObject({ pcount: 5, recent: 2, scope: expect.arrayContaining(['比较级']) })
    expect(doc.data.settings.scope).not.toContain('最高级')
    expect(doc.data.profile).toMatchObject({ name: '小林' }) // 档案信息随文件携带（导入不覆盖）
    for (const leaf of LEAVES) {
      expect(doc.data[leaf]).toEqual(JSON.parse(storage.get(`wt.p1.${leaf}`)!).data) // 载荷 = 命名空间里的文档本体
    }
  })

  it('清空档案数据后导入：四份学习文档逐键恢复原样（同档案命名空间）', () => {
    const { engine, storage } = mixedEngine()
    const vm = engine.exportBackup()
    const payload = JSON.parse(vm.file!.content).data
    const snapshot = LEAVES.map((leaf) => [leaf, storage.get(`wt.p1.${leaf}`)] as const)
    for (const leaf of LEAVES) storage.remove(`wt.p1.${leaf}`) // 清空档案（模拟数据丢失）
    expect(engine.openApp().report!.overview.emptyNote).not.toBeNull() // 确已清空

    const re = engine.importBackup(vm.file!.content)
    expect(re.ok).toBe(true)
    for (const leaf of LEAVES) expect(JSON.parse(storage.get(`wt.p1.${leaf}`)!).data).toEqual(payload[leaf])
    for (const [leaf, raw] of snapshot) {
      if (raw !== null) expect(storage.get(`wt.p1.${leaf}`)).toBe(raw) // 曾写过的文档逐字节复原
    }
    expect(re.report!.overview.wrongLabel).toBe(vm.report!.overview.wrongLabel) // 报告数字回到导出时
  })

  it('换浏览器：全新 storage 建档后导入，四文档与报告数字完全一致；档案名保持新档案自己的', () => {
    const { engine } = mixedEngine()
    const exported = engine.exportBackup()
    const payload = JSON.parse(exported.file!.content).data

    const storage2 = memoryStorage()
    const { clock } = steppingClock(DAY0 + DAY)
    const engine2 = makeEngine(storage2, bankOf(A1, A2, B1, C1), clock)
    engine2.openApp()
    engine2.createProfile({ name: '新机', av: 1 })
    engine2.selectProfile('p1')
    const ivm = engine2.importBackup(exported.file!.content)
    expect(ivm.ok).toBe(true)
    for (const leaf of LEAVES) expect(JSON.parse(storage2.get(`wt.p1.${leaf}`)!).data).toEqual(payload[leaf])
    expect(ivm.report!.points).toEqual(exported.report!.points)
    expect(ivm.report!.words).toEqual(exported.report!.words)
    expect(ivm.report!.overview.redoLabel).toBe(exported.report!.overview.redoLabel)
    expect(engine2.openApp().profiles[0]).toMatchObject({ name: '新机' }) // 导入不覆盖档案名 / 头像
  })

  it('进行中的练习会话随导入作废（整档恢复从恢复后的状态重新开始）', () => {
    const { engine } = mixedEngine()
    const exported = engine.exportBackup()
    const started = engine.startPractice('比较级')
    expect(started.practice!.question).not.toBeNull()
    const ivm = engine.importBackup(exported.file!.content)
    expect(ivm.ok).toBe(true)
    expect(ivm.practice).toBeNull()
    expect(ivm.quiz).toBeNull()
  })
})

describe('导入只写当前档案命名空间', () => {
  it('导入到当前档案：其他档案的键、全局索引、档案记录全部不动', () => {
    const { clock } = steppingClock(DAY0)
    const bank = bankOf(A1, B1)
    const { engine, storage } = entered(bank, clock)
    engine.createProfile({ name: '小妹', av: 1 }) // p2
    quizWrong(engine, bank, ['a1']) // p1 攒出错题与队列
    const json = engine.exportBackup().file!.content

    engine.selectProfile('p2')
    const payload = JSON.parse(json).data
    const p1Snapshot = storage.keys().filter((k) => k.startsWith('wt.p1.')).map((k) => [k, storage.get(k)] as const)
    const p2Before = storage.keys().filter((k) => k.startsWith('wt.p2.')).map((k) => [k, storage.get(k)] as const)
    const indexBefore = storage.get('wt.profiles')

    const ivm = engine.importBackup(json)
    expect(ivm.ok).toBe(true)
    for (const [k, v] of p1Snapshot) expect(storage.get(k)).toBe(v) // p1 命名空间原封不动
    for (const [k, v] of p2Before) {
      if (LEAVES.some((leaf) => k === `wt.p2.${leaf}`)) continue // 四份学习文档被备份覆盖（预期）
      expect(storage.get(k)).toBe(v) // 档案记录等其他键不动
    }
    expect(storage.get('wt.profiles')).toBe(indexBefore) // 全局索引不动
    for (const leaf of LEAVES) {
      expect(JSON.parse(storage.get(`wt.p2.${leaf}`)!).data).toEqual(payload[leaf]) // p2 拿到备份里的学习状态
    }
    expect(ivm.report!.overview.wrongLabel).toBe('错题本 1 条') // p2 现在持有 p1 导出时的学习状态
  })
})

describe('「上次备份时间」常驻报告页', () => {
  it('未备份有提醒；随每次导出更新；跨引擎重启仍在；导入不算备份', () => {
    const { clock } = steppingClock(DAY0)
    const { engine, storage } = entered(bankOf(A1), clock)
    expect(engine.openApp().report!.backup.lastLabel).toContain('还没备份过')
    expect(engine.openApp().report!.backup.stale).toBe(true)

    const vm = engine.exportBackup()
    expect(vm.report!.backup.lastLabel).toBe('上次备份：2026-12-06 09:00')
    expect(vm.report!.backup.stale).toBe(false)
    expect(JSON.parse(storage.get('wt.p1.backup')!).data).toEqual({ lastAt: DAY0 }) // 副作用落档

    // 跨引擎重启（同一 storage）：提醒仍在
    const engine2 = makeEngine(storage, bankOf(A1), clock)
    engine2.openApp()
    engine2.selectProfile('p1')
    expect(engine2.openApp().report!.backup.lastLabel).toContain('上次备份：2026-12-06')

    // 导入不算备份：全新浏览器导入后仍是「还没备份过」
    const storage3 = memoryStorage()
    const engine3 = makeEngine(storage3, bankOf(A1), clock)
    engine3.openApp()
    engine3.createProfile({ name: '新机', av: 1 })
    engine3.selectProfile('p1')
    const ivm = engine3.importBackup(vm.file!.content)
    expect(ivm.ok).toBe(true)
    expect(storage3.get('wt.p1.backup')).toBeNull()
    expect(ivm.report!.backup.lastLabel).toContain('还没备份过')
  })

  it('距上次导出超过 7 天 → 追补提醒并转提醒色', () => {
    const stepped = steppingClock(DAY0)
    const { engine } = entered(bankOf(A1), stepped.clock)
    engine.exportBackup()
    stepped.advance(8 * DAY)
    const vm = engine.openApp()
    expect(vm.report!.backup.lastLabel).toContain('上次备份：2026-12-06 09:00')
    expect(vm.report!.backup.lastLabel).toContain('超过 7 天')
    expect(vm.report!.backup.stale).toBe(true)
  })
})

describe('报告数字与错题本、练习记录一致（同源派生）', () => {
  it('错题本条数 / 高频错词 / 待重做数与 wrongbook vm 同值；总体口径成文', () => {
    const { engine, storage } = mixedEngine()
    const vm = engine.openApp()
    const wb = vm.wrongbook!
    const rep = vm.report!
    const doc = JSON.parse(storage.get('wt.p1.records')!).data

    expect(rep.overview.wrongLabel).toBe(`错题本 ${wb.badge} 条`)
    expect(wb.badge).toBe(doc.wrongbook.length)
    expect(rep.words.map((w) => w.word)).toEqual(wb.words.slice(0, 10).map((w) => w.word)) // 高频错词 = 按单词维度前 10
    expect(rep.words[0]!.times).toBe(wb.words[0]!.times)
    expect(rep.redo.countLabel).toBe(`待重做 ${wb.queue.length} 题`)
    expect(wb.queue.length).toBe(doc.redo.length)
    // 总体口径：累计练过 3（练习口径）、做过的题 4（练过 ∪ 记错）、错 2 → 50%
    expect(rep.overview.practicedLabel).toBe('累计练过 3 题')
    expect(rep.overview.accuracyLabel).toBe('按题正确率 50%（做过的 4 题里 2 题错过）')
    expect(rep.overview.emptyNote).toBeNull()
  })
})

describe('薄弱考点：正确率升序、低于 60% 标薄弱', () => {
  it('排序与标记：0% / 50% / 100%；口径说明成文', () => {
    const { engine } = mixedEngine()
    const rep = engine.openApp().report!
    expect(rep.points.map((p) => [p.point, p.accuracyLabel, p.attemptsLabel])).toEqual([
      ['单复数（规则）', '0%', '做过 1 题'],
      ['比较级', '50%', '做过 2 题'],
      ['不可数名词', '100%', '做过 1 题'],
    ])
    expect(rep.points.map((p) => p.weak)).toEqual([true, true, false]) // 60% 恰好不标（低于才标）
    expect(rep.pointsNote).toContain('并集')
  })

  it('恰 60% 不标薄弱（5 做过 2 错——「低于 60%」才是薄弱）；无做过题给空态', () => {
    const { clock } = steppingClock(DAY0)
    const bank = bankOf(A1, B1, C1, { ...C1, id: 'c2', pre: 'C2 ' }, { ...C1, id: 'c3', pre: 'C3 ' }, { ...C1, id: 'c4', pre: 'C4 ' }, { ...C1, id: 'c5', pre: 'C5 ' })
    const { engine } = entered(bank, clock)
    // 不可数名词做 5 题、错 2 题 → 3/5 = 60%，恰好不标薄弱
    const p = engine.startPractice('不可数名词') // 池 5 题，全部入组
    let cur = currentOf(p, bank)
    let wronged = 0
    for (let i = 0; i < 5; i++) {
      if (i === 0) {
        failByReveal(engine, cur)
        wronged++
      } else if (i === 4) {
        failByReveal(engine, cur)
        wronged++
      } else {
        cleanPass(engine, cur)
      }
      if (i < 4) cur = currentOf(engine.nextQuestion(), bank)
    }
    engine.nextQuestion() // 组末小结
    expect(wronged).toBe(2)
    const rep = engine.openApp().report!
    const uncountable = rep.points.find((x) => x.point === '不可数名词')!
    expect(uncountable.accuracyLabel).toBe('60%')
    expect(uncountable.weak).toBe(false) // 「低于 60%」才标：恰 60% 不标

    // 空态：新档案没有任何做过题
    const fresh = entered(bank, clock)
    const frep = fresh.engine.openApp().report!
    expect(frep.points).toEqual([])
    expect(frep.pointsEmptyNote).toContain('还没有做过的题')
  })
})

describe('错因分布：近 30 条窗口', () => {
  it('只统计最近 30 条记错（窗口外的旧错因不计）；测验记错单列；占比分母为窗口内计数总和', () => {
    const { clock } = steppingClock(DAY0)
    const { engine, storage } = entered(bankOf(A1), clock)
    // 直接落一份 35 条错题记录（时间严格递增；qid 不在题库——错因分布只看记录本身）
    const wrongbook = Array.from({ length: 35 }, (_, i) => ({
      qid: `q${i}`,
      times: 1,
      lastAt: DAY0 + i,
      causes: i < 5 ? ['考点判错'] : i % 3 === 0 ? [] : i % 3 === 1 ? ['词性判错'] : ['形式错', '拼写错'],
      lastWrong: '',
    }))
    storage.set(
      'wt.p1.records',
      JSON.stringify({
        schemaVersion: 1,
        data: { causes: { 词性判错: 0, 考点判错: 0, 形式错: 0, 拼写错: 0 }, wrongbook, redo: [] },
      }),
    )
    const rep = engine.openApp().report!
    // 窗口 = lastAt 最新的 30 条（q5..q34）：词性判错 10、形式错 10、拼写错 10、测验记错 10；
    // 窗口外 5 条「考点判错」不进分布
    expect(rep.causes.map((c) => [c.label, c.count])).toEqual([
      ['词性判错', 10],
      ['形式错', 10],
      ['拼写错', 10],
      ['测验记错', 10],
    ])
    expect(rep.causes.every((c) => c.shareLabel === '25%')).toBe(true)
    expect(rep.causesNote).toContain('30')
    expect(rep.causes.find((c) => c.label === '考点判错')).toBeUndefined()
  })

  it('没有记错时给空态；条数不足 30 时按实际条数成文', () => {
    const { clock } = steppingClock(DAY0)
    const bank = bankOf(A1)
    const { engine } = entered(bank, clock)
    const rep = engine.openApp().report!
    expect(rep.causes).toEqual([])
    expect(rep.causesEmptyNote).toContain('还没有记错')

    quizWrong(engine, bank, ['a1'])
    const rep2 = engine.openApp().report!
    expect(rep2.causes).toEqual([{ label: '测验记错', count: 1, shareLabel: '100%' }])
    expect(rep2.causesNote).toContain('最近 1 条')
  })
})

describe('文本报告：五节齐全、UTF-8 纯文本、文件名含档案名与日期', () => {
  it('五节标题与口径齐全；数字与报告页同源（同一份标签成文）', () => {
    const { engine } = mixedEngine()
    const before = engine.openApp().report!
    const vm = engine.exportReport()
    expect(vm.ok).toBe(true)
    expect(vm.file!.kind).toBe('txt')
    expect(vm.file!.filename).toBe('学情报告-小林-2026-12-07.txt')
    const text = vm.file!.content
    for (const header of ['一、总体', '二、薄弱考点', '三、错因分布', '四、高频错词', '五、待重做']) {
      expect(text).toContain(header)
    }
    expect(text).toContain('档案：小林')
    expect(text).toContain('导出日期：2026-12-07')
    expect(text).toContain(`· ${before.overview.practicedLabel}`) // 文本数字 = 报告页标签
    expect(text).toContain(before.overview.accuracyLabel)
    expect(text).toContain(before.points[0]!.accuracyLabel)
    expect(text).toContain('【薄弱】') // 低于 60% 的行带薄弱标记
    expect(text).toContain(`· ${before.redo.countLabel}`)
    expect(text.startsWith('【适当形式填空 · 学情报告】')).toBe(true) // 纯文本头部
    expect(typeof text).toBe('string') // UTF-8 由 Blob 写出（壳），内容为全中文纯文本
  })

  it('空档案也能成文五节（各节给暂无文案，不发空白）', () => {
    const { clock } = steppingClock(DAY0)
    const { engine } = entered(bankOf(A1), clock)
    const vm = engine.exportReport()
    const text = vm.file!.content
    for (const header of ['一、总体', '二、薄弱考点', '三、错因分布', '四、高频错词', '五、待重做']) {
      expect(text).toContain(header)
    }
    expect(text).toContain('暂无')
  })
})

describe('导出 / 导入的守卫', () => {
  it('未进入档案：导出备份 / 导入 / 导出报告都拒绝', () => {
    const { clock } = steppingClock(DAY0)
    const engine = makeEngine(memoryStorage(), bankOf(A1), clock)
    engine.openApp()
    expect(engine.exportBackup().notice).toContain('档案')
    expect(engine.importBackup('{}').notice).toContain('档案')
    expect(engine.exportReport().notice).toContain('档案')
  })

  it('坏备份（非 JSON / 版本不认识 / 形状不对）：拒绝且一个键都不写', () => {
    const { clock } = steppingClock(DAY0)
    const { engine, storage } = entered(bankOf(A1), clock)
    const keysBefore = storage.keys().map((k) => [k, storage.get(k)] as const)
    const cases = [
      ['not-json{', 'JSON'],
      [JSON.stringify({ schemaVersion: 99, data: {} }), 'schemaVersion'],
      [JSON.stringify({ schemaVersion: 1, data: {} }), '范围段'],
      [JSON.stringify({ schemaVersion: 1, data: { settings: { scope: [], pcount: 7, qcount: 10, recent: 3 } } }), '练习题数'],
      [JSON.stringify({ schemaVersion: 1, data: { settings: { scope: [], pcount: 10, qcount: 10, recent: 9 } } }), '近期练习次数'],
      ['{}', '数据段'],
    ] as const
    for (const [text, keyword] of cases) {
      const vm = engine.importBackup(text)
      expect(vm.ok).toBe(false)
      expect(vm.notice).toContain(keyword)
    }
    expect(storage.keys().map((k) => [k, storage.get(k)] as const)).toEqual(keysBefore) // 状态未变
  })

  it('合法备份的最小形状可导入（各段齐全即收）', () => {
    const { clock } = steppingClock(DAY0)
    const { engine } = entered(bankOf(A1), clock)
    const minimal = JSON.stringify({
      schemaVersion: 1,
      data: {
        settings: { scope: ['比较级'], pcount: 10, qcount: 15, recent: 3 },
        records: { causes: { 词性判错: 1, 考点判错: 0, 形式错: 2, 拼写错: 0 }, wrongbook: [], redo: [] },
        round: { done: [], bias: [] },
        recent: { ever: [], groups: [] },
      },
    })
    const vm = engine.importBackup(minimal)
    expect(vm.ok).toBe(true)
    expect(vm.report!.overview.wrongLabel).toBe('错题本 0 条')
    const settings = vm.settings!
    expect(settings.groups[0]!.leaves.map((l) => ({ n: l.name, on: l.on }))).toEqual([
      { n: '比较级', on: true },
      { n: '最高级', on: false },
    ]) // 导入的范围立即生效
  })
})
