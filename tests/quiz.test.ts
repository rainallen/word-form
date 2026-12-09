import { describe, expect, it } from 'vitest'
import { memoryStorage, seededRng } from './helpers/doubles'
import { createEngine } from '../src/engine'
import type { Clock, Engine } from '../src/engine'
import type { Bank, Diagram, QuestionRecord } from '../src/data'
import type { MemoryStorage } from './helpers/doubles'

/**
 * 08 票引擎接缝测试：测验纵切——考试体验（连续作答、无提示、速查锁定、答题卡、
 * 未答完禁交卷、计时冻结）与交卷统一判分（同口径规范化、只记对/错进错题本）。
 * 只看命令返回的 vm 与注入 storage 的副作用；组卷配比断言走多种子。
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

/** 按考点道数造题库（pre 全局唯一，作答驱动靠 pre 对回题库记录） */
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

/** 可步进 clock：交卷冻结用时类用例快进（测验时长经引擎 clock 权威计算） */
function steppedClock(start: number): Clock & { advance(ms: number): void } {
  let now = start
  return {
    now: () => now,
    advance: (ms: number) => {
      now += ms
    },
  }
}

function makeEngine(
  storage: MemoryStorage,
  bank: Bank,
  seed: number,
): { engine: Engine; clock: ReturnType<typeof steppedClock> } {
  const clock = steppedClock(T0)
  return { engine: createEngine({ storage, clock, rng: seededRng(seed), bank }), clock }
}

function entered(
  bank: Bank,
  seed = 20261206,
  storage = memoryStorage(),
): { engine: Engine; storage: MemoryStorage; clock: ReturnType<typeof steppedClock> } {
  const { engine, clock } = makeEngine(storage, bank, seed)
  engine.openApp()
  engine.createProfile({ name: '小林', av: 0 })
  engine.selectProfile('p1')
  return { engine, storage, clock }
}

/** 卷内题目按 pre 对回题库记录（作答驱动与断言共用） */
function recOf(bank: Bank, pre: string): QuestionRecord {
  return bank.questions.find((b) => b.pre === pre)!
}

describe('startQuiz：范围内组卷开考', () => {
  it('只出勾选叶子的题、按测验题数档位收卷、导航进测验页；题面字段不含考点/答案', () => {
    const bank = pointBank({ 比较级: 6, '单复数（规则）': 4 })
    for (const seed of [7, 42, 2026]) {
      const { engine } = entered(bank, seed)
      const vm = engine.startQuiz()
      expect(vm.ok).toBe(true)
      expect(vm.nav).toBe('quiz')
      expect(vm.quiz).not.toBeNull()
      const qs = vm.quiz!.questions!
      expect(qs).toHaveLength(10) // 测验默认题数档位 10
      for (const q of qs) {
        expect(['比较级', '单复数（规则）']).toContain(recOf(bank, q.pre).point)
      }
      expect(new Set(qs.map((q) => q.pre)).size).toBe(10) // 卷内不重复
      // 题面形状只有作答所需（no/pre/post/given/当前输入）——防泄底由类型形状保证
      expect(Object.keys(qs[0]!).sort()).toEqual(['answer', 'given', 'no', 'post', 'pre'])
    }
  })

  it('范围内题目不足题数档位时卷面更短，不静默凑数', () => {
    const bank = pointBank({ 比较级: 3 })
    const { engine } = entered(bank)
    const vm = engine.startQuiz()
    expect(vm.ok).toBe(true)
    expect(vm.quiz!.questions).toHaveLength(3)
  })
})

describe('startQuiz 守卫', () => {
  it('未进入档案拒绝开卷', () => {
    const bank = pointBank({ 比较级: 2 })
    const { engine } = makeEngine(memoryStorage(), bank, 1)
    engine.openApp()
    engine.createProfile({ name: '小林', av: 0 })
    const vm = engine.startQuiz()
    expect(vm.ok).toBe(false)
    expect(vm.notice).toContain('档案')
    expect(vm.quiz).toBeNull()
    expect(vm.nav).toBeNull()
  })

  it('范围清空时给守卫提示、不静默空转（07 票预告、本票接入）', () => {
    const bank = pointBank({ 比较级: 2 })
    const { engine } = entered(bank)
    engine.clearScope()
    const vm = engine.startQuiz()
    expect(vm.ok).toBe(false)
    expect(vm.notice).toContain('测验范围')
    expect(vm.notice).toContain('设置')
    expect(vm.quiz).toBeNull()
    expect(vm.nav).toBeNull()
  })

  it('范围内没有题目（勾了考点但题库无题）同样拒绝并点名去设置页', () => {
    const bank = pointBank({ 比较级: 2, '单复数（规则）': 2 })
    const { engine } = entered(bank)
    engine.clearScope()
    engine.setScopeLeaf('最高级', true) // 叶子存在但题库无题
    const vm = engine.startQuiz()
    expect(vm.ok).toBe(false)
    expect(vm.notice).toContain('扩大范围')
    expect(vm.quiz).toBeNull()
  })
})

describe('组卷配比（08 票：范围内考频配比；近期跟随在 09 票）', () => {
  it('各考点配额 ∝ 范围内题量占比（多种子下配额恒定）', () => {
    // 比较级 10 题 / 单复数（规则）6 题，卷 15 → 份额 9.375 / 5.625 → 基额 9 / 5，余额给单复数 → 9 / 6
    const bank = pointBank({ 比较级: 10, '单复数（规则）': 6 })
    for (const seed of [2, 9, 31, 244, 99991]) {
      const { engine } = entered(bank, seed)
      engine.updateSettings({ qcount: 15 })
      const vm = engine.startQuiz()
      const points = vm.quiz!.questions!.map((q) => recOf(bank, q.pre).point)
      expect(points.filter((p) => p === '比较级')).toHaveLength(9)
      expect(points.filter((p) => p === '单复数（规则）')).toHaveLength(6)
    }
  })

  it('三个考点的小数余额从大到小分配（固定规则，同种子确定）', () => {
    // 9 / 4 / 3 共 16 题；qcount 档位外值（12）整单拒绝 → 按默认 10 组卷：
    // 份额 5.625 / 2.5 / 1.875 → 基额 5 / 2 / 1，余额 2 依小数大者给 最高级(.875) 与 比较级(.625)
    const bank = pointBank({ 比较级: 9, '单复数（规则）': 4, 最高级: 3 })
    for (const seed of [5, 77, 4242]) {
      const { engine } = entered(bank, seed)
      const patch = engine.updateSettings({ qcount: 12 })
      expect(patch.ok).toBe(false) // 档位外值拒绝，qcount 仍是默认 10
      const vm = engine.startQuiz()
      expect(vm.quiz!.questions).toHaveLength(10)
      const points = vm.quiz!.questions!.map((q) => recOf(bank, q.pre).point)
      expect(points.filter((p) => p === '比较级')).toHaveLength(6)
      expect(points.filter((p) => p === '单复数（规则）')).toHaveLength(2)
      expect(points.filter((p) => p === '最高级')).toHaveLength(2)
    }
  })

  it('范围内题量不足题数档位时整池入卷、不重复', () => {
    const bank = pointBank({ 比较级: 3, 最高级: 2 })
    for (const seed of [1, 8, 90]) {
      const { engine } = entered(bank, seed)
      const vm = engine.startQuiz() // 默认 10 题，池只有 5
      const pres = vm.quiz!.questions!.map((q) => q.pre)
      expect(pres).toHaveLength(5)
      expect(new Set(pres).size).toBe(5)
    }
  })
})

describe('作答与答题卡（setQuizAnswer）', () => {
  it('实时已答计数、答题卡格子、交卷门禁随输入推进；空白不算已答、可清空重填', () => {
    const bank = pointBank({ 比较级: 3 })
    const { engine } = entered(bank)
    const start = engine.startQuiz()
    const q0 = start.quiz!
    expect(q0.answeredLabel).toBe('已答 0 / 3')
    expect(q0.sheet).toHaveLength(3)
    expect(q0.sheet!.every((c) => !c.answered)).toBe(true)
    expect(q0.canSubmit).toBe(false)
    expect(q0.submitNote).toBe('还差 3 题')

    engine.setQuizAnswer(0, 'more carefully')
    const blank = engine.setQuizAnswer(1, '   ') // 纯空白不算已答
    expect(blank.quiz!.answeredLabel).toBe('已答 1 / 3')
    expect(blank.quiz!.sheet![1]!.answered).toBe(false)
    expect(blank.quiz!.canSubmit).toBe(false)
    expect(blank.quiz!.submitNote).toBe('还差 2 题')

    engine.setQuizAnswer(1, 'more carefully')
    engine.setQuizAnswer(2, 'more carefully')
    const full = engine.setQuizAnswer(2, '  MORE CAREFULLY  ') // 重写覆盖上一稿
    expect(full.quiz!.answeredLabel).toBe('已答 3 / 3')
    expect(full.quiz!.canSubmit).toBe(true)
    expect(full.quiz!.submitNote).toContain('可以交卷')
    // 题面携带当前输入原文（壳重渲染恢复输入值；规范化只在判分时发生）
    expect(full.quiz!.questions!.map((x) => x.answer)).toEqual([
      'more carefully',
      'more carefully',
      '  MORE CAREFULLY  ',
    ])

    const cleared = engine.setQuizAnswer(0, '') // 清空回到未答
    expect(cleared.quiz!.answeredLabel).toBe('已答 2 / 3')
    expect(cleared.quiz!.canSubmit).toBe(false)
    expect(cleared.quiz!.submitNote).toBe('还差 1 题')
  })

  it('守卫：无会话 / 序号越界拒绝且状态不变', () => {
    const bank = pointBank({ 比较级: 3 })
    const { engine } = entered(bank)
    const noSession = engine.setQuizAnswer(0, 'x')
    expect(noSession.ok).toBe(false)
    expect(noSession.notice).toContain('测验')
    engine.startQuiz()
    for (const bad of [3, -1]) {
      const vm = engine.setQuizAnswer(bad, 'x')
      expect(vm.ok).toBe(false)
      expect(vm.quiz!.answeredLabel).toBe('已答 0 / 3')
    }
  })
})

describe('交卷（submitQuiz）：门禁 + 统一判分 + 出分', () => {
  it('未答完禁交卷：拒绝并点名差额，卷面仍作答期', () => {
    const bank = pointBank({ 比较级: 3 })
    const { engine } = entered(bank)
    engine.startQuiz()
    engine.setQuizAnswer(0, 'more carefully')
    engine.setQuizAnswer(1, 'zzz')
    const vm = engine.submitQuiz()
    expect(vm.ok).toBe(false)
    expect(vm.notice).toContain('1 题')
    expect(vm.quiz!.result).toBeNull()
    expect(vm.quiz!.questions).not.toBeNull()
  })

  it('判分与练习同口径（忽略首尾空格/大小写/内部连续空格），分数=对/题数；用时冻结出自引擎 clock', () => {
    const bank = pointBank({ 比较级: 2, '单复数（规则）': 2 })
    const { engine, clock } = entered(bank)
    const start = engine.startQuiz()
    const pres = start.quiz!.questions!.map((q) => q.pre)
    const a0 = recOf(bank, pres[0]!)
    // 卷内顺序作答：前两题用等价输入（首尾空格 + 大小写 + 内部连续空格），后两题判错
    const equiv = (ans: string) => (ans === 'students' ? '  STUDENTS ' : '  More   Carefully ')
    engine.setQuizAnswer(0, equiv(a0.answer))
    engine.setQuizAnswer(1, equiv(recOf(bank, pres[1]!).answer))
    engine.setQuizAnswer(2, 'zzz')
    engine.setQuizAnswer(3, 'wrongzz')
    clock.advance(65_000)
    const vm = engine.submitQuiz()
    expect(vm.ok).toBe(true)
    expect(vm.quiz!.result).toMatchObject({ score: 50, correct: 2, total: 4, durationLabel: '01:05' })
    expect(vm.quiz!.result!.line).toContain('50')
    expect(vm.quiz!.result!.line).toContain('2 / 4')
    expect(vm.quiz!.result!.line).toContain('01:05')
    // 复盘行：作答原文 vs 正确形式 + 对错标记（错题信息只在交卷后出现）；
    // 错题排在所有对题之前（10 票）：no3/no4 错在前、组内保持卷面顺序，no1/no2 对在后
    const rows = vm.quiz!.result!.rows
    expect(rows).toHaveLength(4)
    expect(rows[0]).toMatchObject({ no: 3, raw: 'zzz', answer: recOf(bank, pres[2]!).answer, correct: false, verdict: '✗ 错' })
    expect(rows[1]).toMatchObject({ no: 4, raw: 'wrongzz', answer: recOf(bank, pres[3]!).answer, correct: false })
    expect(rows[2]).toMatchObject({ no: 1, pre: pres[0], raw: '  More   Carefully ', answer: a0.answer, correct: true, verdict: '✓ 对' })
    expect(rows[3]).toMatchObject({ no: 2, correct: true })
    expect(vm.quiz!.result!.note).toContain('错题本')
  })

  it('交卷后：题面与门禁收起、作答/交卷命令都拒绝；速查锁与建议用时两态文案', () => {
    const bank = pointBank({ 比较级: 2 })
    const { engine } = entered(bank)
    const start = engine.startQuiz()
    expect(start.quiz!.lockTag).toContain('锁定')
    expect(start.quiz!.suggestLabel).toContain('建议用时')
    expect(start.quiz!.startedAtMs).toBe(T0) // 走秒显示的引擎权威起点（壳只按它刷数字）
    engine.setQuizAnswer(0, 'more carefully')
    engine.setQuizAnswer(1, 'more carefully')
    const done = engine.submitQuiz()
    expect(done.ok).toBe(true)
    expect(done.quiz!.questions).toBeNull()
    expect(done.quiz!.sheet).toBeNull()
    expect(done.quiz!.answeredLabel).toBeNull()
    expect(done.quiz!.submitNote).toBeNull()
    expect(done.quiz!.canSubmit).toBeNull()
    expect(done.quiz!.startedAtMs).toBeNull() // 交卷后走秒停：显示切到冻结的 durationLabel
    expect(done.quiz!.lockTag).toContain('解锁')
    expect(done.quiz!.suggestLabel).toContain('建议用时') // 结果页仍带建议用时对照
    const write = engine.setQuizAnswer(0, 'x')
    expect(write.ok).toBe(false)
    expect(write.notice).toContain('交')
    const again = engine.submitQuiz()
    expect(again.ok).toBe(false)
    expect(again.notice).toContain('交')
    expect(again.quiz!.result).not.toBeNull() // 结果保留（复盘随时回看）
  })

  it('全对卷：满分、无错题；零分卷：0 分也照常出分', () => {
    const bank = pointBank({ 比较级: 2 })
    const { engine } = entered(bank)
    engine.startQuiz()
    engine.setQuizAnswer(0, 'more carefully')
    engine.setQuizAnswer(1, 'more carefully')
    const full = engine.submitQuiz()
    expect(full.quiz!.result!.score).toBe(100)
    expect(full.quiz!.result!.rows.every((r) => r.correct)).toBe(true)

    engine.startQuiz() // 重新开卷（覆盖旧会话）
    engine.setQuizAnswer(0, 'a')
    engine.setQuizAnswer(1, 'b')
    const zero = engine.submitQuiz()
    expect(zero.quiz!.result!.score).toBe(0)
    expect(zero.quiz!.result!.correct).toBe(0)
  })
})

describe('交卷记档：只记对/错进错题本与待重做队列', () => {
  /** 读注入 storage 里的学习记录文档（副作用断言用） */
  function records(storage: MemoryStorage): {
    causes: Record<string, number>
    wrongbook: { qid: string; times: number; causes: string[] }[]
    redo: { qid: string }[]
  } {
    return JSON.parse(storage.get('wt.p1.records')!).data
  }

  it('错题入错题本与待重做队列、不带步骤错因、错因四类计数不动；对题零记录', () => {
    const bank = pointBank({ 比较级: 2, '单复数（规则）': 2 })
    const { engine, storage } = entered(bank)
    const start = engine.startQuiz()
    const pres = start.quiz!.questions!.map((q) => q.pre)
    const wrongIds = [pres[1]!, pres[3]!].map((p) => recOf(bank, p).id)
    engine.setQuizAnswer(0, recOf(bank, pres[0]!).answer) // 对
    engine.setQuizAnswer(1, 'zzz') // 错
    engine.setQuizAnswer(2, recOf(bank, pres[2]!).answer) // 对
    engine.setQuizAnswer(3, 'wrongzz') // 错
    engine.submitQuiz()

    const doc = records(storage)
    expect(doc.wrongbook.map((w) => w.qid).sort()).toEqual([...wrongIds].sort())
    for (const w of doc.wrongbook) {
      expect(w.times).toBe(1)
      expect(w.causes).toEqual([]) // 测验只记对/错：不产生步骤级错因
    }
    expect(doc.redo.map((r) => r.qid).sort()).toEqual([...wrongIds].sort())
    expect(Object.values(doc.causes).every((n) => n === 0)).toBe(true) // 错因计数只在练习记
    expect(storage.get('wt.p2.records')).toBeNull() // 档案间隔离
  })

  it('测验不消耗练习的一轮：轮档不被触碰，随后的练习照常抽到卷内题', () => {
    const bank = pointBank({ 比较级: 2 })
    const { engine, storage } = entered(bank)
    engine.startQuiz()
    engine.setQuizAnswer(0, 'more carefully')
    engine.setQuizAnswer(1, 'more carefully')
    engine.submitQuiz()
    expect(storage.get('wt.p1.round')).toBeNull() // 一轮制只属练习

    const p = engine.startPractice()
    const firstPre = p.practice!.question!.pre
    expect(bank.questions.some((q) => q.pre === firstPre)).toBe(true) // 练习仍从全池抽（未被测验「做掉」）
  })

  it('同一题再错：times 累计、待重做不重复入队', () => {
    const bank = pointBank({ 比较级: 2 })
    const { engine, storage } = entered(bank)
    for (let round = 1; round <= 2; round++) {
      engine.startQuiz()
      engine.setQuizAnswer(0, 'zzz')
      engine.setQuizAnswer(1, 'zzz')
      engine.submitQuiz()
    }
    const doc = records(storage)
    expect(doc.wrongbook).toHaveLength(2)
    expect(doc.wrongbook.every((w) => w.times === 2)).toBe(true)
    expect(doc.redo).toHaveLength(2)
  })

  it('切换档案作废测验会话；档案内错题与练习错题同本共存（测验行不带错因）', () => {
    const bank = pointBank({ 比较级: 3 })
    const { engine, storage } = entered(bank)
    engine.startQuiz()
    engine.setQuizAnswer(0, 'zzz')
    engine.setQuizAnswer(1, 'zzz')
    engine.setQuizAnswer(2, 'zzz')
    engine.submitQuiz()

    // 练习错一道（走揭示路径，带步骤错因）
    const p = engine.startPractice()
    const rec = recOf(bank, p.practice!.question!.pre)
    engine.pickPos(rec.pos)
    engine.togglePoint(rec.point)
    engine.submitPoints()
    engine.submitFill('zzz')
    engine.revealAnswer()

    engine.createProfile({ name: '同学', av: 1 })
    engine.selectProfile('p2')
    const stranger = engine.setQuizAnswer(0, 'x')
    expect(stranger.ok).toBe(false) // 会话随档案作废
    const fresh = engine.startQuiz()
    expect(fresh.ok).toBe(true)

    engine.selectProfile('p1')
    const doc = records(storage)
    const fromQuiz = doc.wrongbook.find((w) => w.causes.length === 0)!
    const fromPractice = doc.wrongbook.find((w) => w.causes.length > 0)!
    expect(fromQuiz).toBeDefined()
    expect(fromPractice).toBeDefined()
  })
})

describe('速查表锁（顶栏按钮：进行中锁定、交卷解锁；两态文案出自引擎）', () => {
  it('无测验不锁；开卷即锁（按钮文案点名）；交卷解锁', () => {
    const bank = pointBank({ 比较级: 2 })
    const { engine } = entered(bank)
    const idle = engine.openApp()
    expect(idle.cheatLocked).toBe(false)

    engine.selectProfile('p1')
    engine.startQuiz()
    const during = engine.setQuizAnswer(0, 'more carefully')
    expect(during.cheatLocked).toBe(true)
    expect(during.cheatLabel).toContain('锁定')

    engine.setQuizAnswer(1, 'more carefully')
    const done = engine.submitQuiz()
    expect(done.cheatLocked).toBe(false)
    expect(done.cheatLabel).not.toContain('锁定')

    // 交卷后再开新卷：重新锁定
    engine.startQuiz()
    expect(engine.setQuizAnswer(0, 'x').cheatLocked).toBe(true)
  })
})

/* ---- 复盘讲解（10 票）：错题排前、默认展开/收起、完整讲解要素、简版、切换守卫 ---- */

/** 讲解要素专用题库：hard 题带图解与三条线索、wrong 映射可命中；easy 题一条线索 */
function teachBank(): Bank {
  const diagram: Diagram = { subj: 'He', link: 'is', blank: 'more carefully', blankLabel: '表语', why: 'WHY-D' }
  const mk = (id: string, hard: boolean): QuestionRecord => ({
    ...BASE,
    id,
    pre: `${id} `,
    point: '比较级',
    pos: '副词',
    answer: 'more carefully',
    hard,
    diagram: hard ? diagram : undefined,
    clues: hard ? ['线索一', '线索二', '线索三'] : ['唯一线索'],
    wrong: { carefullier: { type: '形式错', rule: 'RULE-A' } },
    cheatRefs: [{ g: '形容词', rows: [1] }],
  })
  return {
    questions: [mk('w1', true), mk('w2', false), mk('w3', false), mk('w4', false)],
    cheat: [],
    scope: [
      { g: '形容词', leaves: ['比较级', '最高级'] },
      { g: '名词', leaves: ['单复数（规则）', '不可数名词'] },
    ],
  }
}

describe('复盘排序与默认态（错题排前、错题展开、对题收起）', () => {
  it('错题排在所有对题之前（组内卷面顺序、卷内题号保留）；错题默认展开、对题默认收起，chev 文案两态', () => {
    const bank = pointBank({ 比较级: 4 })
    for (const seed of [3, 21, 888]) {
      const { engine } = entered(bank, seed)
      engine.startQuiz()
      for (let i = 0; i < 4; i++) engine.setQuizAnswer(i, i % 2 === 0 ? 'more carefully' : 'zzz') // 对错相间
      const rows = engine.submitQuiz().quiz!.result!.rows
      expect(rows.map((r) => r.no)).toEqual([2, 4, 1, 3]) // 错（卷面序）→ 对（卷面序）
      expect(rows.map((r) => r.correct)).toEqual([false, false, true, true])
      expect(rows.map((r) => r.expanded)).toEqual([true, true, false, false])
      expect(rows.map((r) => r.chevLabel)).toEqual(['▴ 收起', '▴ 收起', '▾ 简版', '▾ 简版'])
    }
  })
})

describe('复盘行切换（toggleReviewItem）', () => {
  it('两类行都可点击切换：对题展开出简版文案、错题收起出展开文案，其余行不受影响', () => {
    const bank = pointBank({ 比较级: 4 })
    const { engine } = entered(bank)
    engine.startQuiz()
    for (let i = 0; i < 4; i++) engine.setQuizAnswer(i, i % 2 === 0 ? 'more carefully' : 'zzz')
    engine.submitQuiz()

    const openCorrect = engine.toggleReviewItem(1) // 卷内题号 1 = 对题
    expect(openCorrect.ok).toBe(true)
    let rows = openCorrect.quiz!.result!.rows
    expect(rows.find((r) => r.no === 1)).toMatchObject({ expanded: true, chevLabel: '▴ 收起' })
    expect(rows.find((r) => r.no === 2)!.expanded).toBe(true) // 错题默认展开不动

    const closeWrong = engine.toggleReviewItem(2) // 卷内题号 2 = 错题
    rows = closeWrong.quiz!.result!.rows
    expect(rows.find((r) => r.no === 2)).toMatchObject({ expanded: false, chevLabel: '▾ 展开' })
    expect(rows.find((r) => r.no === 1)!.expanded).toBe(true)

    const back = engine.toggleReviewItem(1) // 再切回：对题收起回到简版文案
    expect(back.quiz!.result!.rows.find((r) => r.no === 1)).toMatchObject({ expanded: false, chevLabel: '▾ 简版' })
  })

  it('守卫：无会话 / 未交卷 / 卷外题号（含非整数）拒绝且复盘状态不变', () => {
    const bank = pointBank({ 比较级: 2 })
    const { engine } = entered(bank)
    const none = engine.toggleReviewItem(1)
    expect(none.ok).toBe(false)
    expect(none.notice).toContain('测验')

    engine.startQuiz()
    engine.setQuizAnswer(0, 'zzz')
    engine.setQuizAnswer(1, 'zzz')
    const during = engine.toggleReviewItem(1)
    expect(during.ok).toBe(false)
    expect(during.notice).toContain('交卷')
    expect(during.quiz!.result).toBeNull()

    engine.submitQuiz()
    for (const bad of [0, 3, 1.5]) {
      const vm = engine.toggleReviewItem(bad)
      expect(vm.ok).toBe(false)
      expect(vm.quiz!.result!.rows.every((r) => r.expanded)).toBe(true) // 全错卷默认全展开，拒绝不改变它
    }
  })
})

describe('完整讲解要素（错题 full：线索 → 考点 → 形式与错因 → 图解 → 相关速查）', () => {
  it('线索全量、考点点名、形式对比、wrong 映射与默认归因两路、hard 题带图解、相关速查引用随题', () => {
    const bank = teachBank()
    const { engine } = entered(bank)
    engine.startQuiz()
    const questions = engine.setQuizAnswer(0, '').quiz!.questions! // 借一次命令取卷面（不改变判分语义）
    questions.forEach((_, i) => engine.setQuizAnswer(i, i % 2 === 0 ? 'carefullier' : 'qhqh')) // 映射内 / 映射外各半
    const rows = engine.submitQuiz().quiz!.result!.rows

    expect(rows).toHaveLength(4)
    expect(rows.every((r) => !r.correct)).toBe(true)
    for (const row of rows) {
      const rec = recOf(bank, row.pre)
      const d = row.detail
      expect(d.kind).toBe('full')
      if (d.kind !== 'full') throw new Error('错题行讲解必须是 full') // 联合类型收窄（供下方字段直取）
      expect(d.point).toBe('比较级') // 考点标签讲解时才出现
      expect(d.clues).toEqual(rec.clues) // 线索全量（非首条）
      expect(d.cheatRefs).toEqual(rec.cheatRefs)
      // 形式对比取行上的 raw/answer；错因点名在 wrong.text（wrong 映射命中 / 测验语境默认归因）
      expect(row.raw).toBeTruthy()
      expect(row.answer).toBe('more carefully')
      expect(d.wrong.text).toContain('形式错')
      expect(d.wrong.text).toContain(row.raw === 'carefullier' ? 'RULE-A' : '比较级')
      expect(d.wrong.text).not.toContain('第 2 步') // 测验无步骤无解析：不带练习语境（评审修复）
      expect(d.wrong.text).not.toContain('解析')
      expect(row.errTag).toBe(d.wrong.type) // 行头短标签与形式块同源
      expect(d.diagram ? rec.hard : !rec.hard).toBe(true) // 图解只在 hard 题
      if (rec.hard) expect(d.diagram).toMatchObject({ blank: 'more carefully', why: 'WHY-D' })
    }
  })

  it('对题简版：考点 + 首条线索 + 相关速查；不带错因与图解（hard 题也一样）', () => {
    const bank = teachBank()
    const { engine } = entered(bank)
    engine.startQuiz()
    engine.setQuizAnswer(0, '').quiz!.questions!.forEach((_, i) => engine.setQuizAnswer(i, 'more carefully'))
    const rows = engine.submitQuiz().quiz!.result!.rows

    expect(rows.every((r) => r.correct)).toBe(true)
    for (const row of rows) {
      const rec = recOf(bank, row.pre)
      expect(row.detail).toMatchObject({ kind: 'simple', point: '比较级' })
      if (row.detail.kind === 'simple') expect(row.detail.clue).toBe(rec.clues[0]) // 只取首条
      expect(row.errTag).toBeNull() // 对题行头无错因 chip
      expect(row.detail.cheatRefs).toEqual(rec.cheatRefs)
    }
  })

  it('结果说明与 mini 提示行成文出自引擎：复盘形态说明 + 错题去向 + 按卷解锁语义', () => {
    const bank = pointBank({ 比较级: 2 })
    const { engine } = entered(bank)
    engine.startQuiz()
    engine.setQuizAnswer(0, 'zzz')
    engine.setQuizAnswer(1, 'more carefully')
    const result = engine.submitQuiz().quiz!.result!
    expect(result.note).toContain('错题默认展开完整讲解')
    expect(result.note).toContain('简版')
    expect(result.note).toContain('错题本') // 错题去向仍在（08 票语义保留）
    expect(result.miniNote).toContain('交卷后')
  })
})
