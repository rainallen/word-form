import { describe, expect, it } from 'vitest'
import { fixedClock, memoryStorage, seededRng } from './helpers/doubles'
import { createEngine } from '../src/engine'
import type { Engine } from '../src/engine'
import { SEED_BANK, TILE_SETS } from '../src/data'
import type { Bank, Pos, QuestionRecord } from '../src/data'
import type { MemoryStorage } from './helpers/doubles'

/**
 * 04 票引擎接缝测试：练习状态机（三步作答、判分、记档）。
 * 只发命令、断言返回的视图模型与注入 storage 的副作用（CODING_STANDARDS 测试放置）。
 * 题库注入手工小题库（哨兵串标记文案），断言不依赖题库内部顺序。
 */

const T0 = Date.parse('2026-12-06T08:00:00+08:00')

/** 手工题：副词 / 比较级，双词答案 more carefully（覆盖内部空格折叠），wrong 映射含一个 形式错 条目 */
const T1: QuestionRecord = {
  id: 't1',
  pre: 'Lucy draws ',
  post: ' than Lily.',
  given: 'carefully',
  pos: '副词',
  point: '比较级',
  pointOptions: ['比较级', '最高级', '形容词变副词', '单复数（规则）'],
  pointHint: 'HINT-POINT',
  icptWhy: 'WHY-POS',
  answer: 'more carefully',
  wrong: {
    'much carefully': { type: '形式错', rule: 'RULE-FORM' },
    'more carefulli': { type: '拼写错', rule: 'RULE-SPELL' },
  },
  clues: ['CLUE-1', 'CLUE-2'],
  cheatRefs: [{ g: '副词', rows: [0] }],
  parts: [
    { t: 'Lucy', c: 'subj', label: '主语' },
    { t: 'draws', c: 'pred', label: '谓语' },
    { t: '', blank: true, label: '状语位置' },
    { t: 'than Lily.', c: 'adv', label: '比较状语' },
  ],
  hard: false,
  difficulty: '基础',
}

/**
 * 手工题三（02 票 point-multi）：副考点标注题，形状对齐题库 poss1（child → children's）。
 * 判分集合 = { 主考点「所有格 · 's/of」} ∪ { 副考点「单复数（不规则）」}，其余两项为未标注项。
 */
const T3: QuestionRecord = {
  ...T1,
  id: 't3',
  pre: "It's ",
  post: ' Day.',
  given: 'child',
  pos: '名词',
  point: "所有格 · 's/of",
  subPoints: ['单复数（不规则）'],
  pointOptions: ["所有格 · 's/of", '单复数（规则）', '单复数（不规则）', '不可数名词'],
  answer: "children's",
  wrong: {},
  clues: ['CLUE-3-1'],
  cheatRefs: [{ g: '名词', rows: [0] }],
  hard: false,
}

/** 手工题二：与 T1 不同考点/词性，供组题推进与小结断言；图解档难题（解析默认带成分图解） */
const T2: QuestionRecord = {
  ...T1,
  id: 't2',
  pre: 'Lucy is one of the best ',
  post: ' in our class.',
  given: 'student',
  pos: '名词',
  point: '单复数（规则）',
  pointOptions: ['单复数（规则）', '不可数名词', '比较级', '最高级'],
  answer: 'students',
  wrong: {},
  clues: ['CLUE-2-1'],
  cheatRefs: [{ g: '名词', rows: [0] }],
  diagram: {
    subj: 'Lucy',
    link: 'is',
    blank: 'students',
    blankLabel: '表语（名词复数）',
    why: 'DIAGRAM-WHY：one of the best 后接复数名词。',
  },
  hard: true,
  difficulty: '中考', // 图解档难题对齐真实题库档位语义（hard 一律中考）
}

// 范围树覆盖两题考点（07 票起抽题按范围过滤；组结构与真实 SCOPE 一致性由题库校验器把守）
const TEST_BANK: Bank = {
  questions: [T1, T2],
  cheat: [],
  scope: [
    { g: '形容词', leaves: ['比较级'] },
    { g: '名词', leaves: ['单复数（规则）'] },
  ],
}

/** 单题库：判分与状态机分支测试用（当前题恒为 T1，消除随机顺序） */
const SOLO_BANK: Bank = { ...TEST_BANK, questions: [T1] }

/** 单题库（图解档难题）：解析组装的 hard 分支测试用（当前题恒为 T2） */
const SOLO_HARD_BANK: Bank = { ...TEST_BANK, questions: [T2] }

/** 单题库（副考点标注题）：多选判分测试用（当前题恒为 T3） */
const SOLO_CROSS_BANK: Bank = {
  questions: [T3],
  cheat: [],
  scope: [{ g: '所有格', leaves: ["所有格 · 's/of"] }],
}

/**
 * 手工题四（04 票）：动词三块拼装——are + play + -ing = are playing
 * （功能词前导自成一词 + 词缀合并进末词，票面点名的多词答案形态之一）
 */
const T4: QuestionRecord = {
  ...T1,
  id: 't4',
  pre: 'Look! The children ',
  post: ' football now.',
  given: 'play',
  pos: '动词',
  point: '现在进行时',
  pointOptions: ['现在进行时', '一般过去时', '动词不定式', '情态动词后接原形'],
  answer: 'are playing',
  wrong: {},
  clues: ['CLUE-4-1'],
  cheatRefs: [{ g: '动词', rows: [0] }],
}

/** 单题库（动词三块拼装题）：当前题恒为 T4 */
const SOLO_VERB_BANK: Bank = {
  questions: [T4],
  cheat: [],
  scope: [{ g: '动词', leaves: ['现在进行时'] }],
}

function newEngine(storage: MemoryStorage, bank: Bank = TEST_BANK): Engine {
  return createEngine({ storage, clock: fixedClock(T0), rng: seededRng(20261206), bank })
}

/** 以给定种子构造并进入档案 p1 的引擎（显示序/抽题不变量用可变种子） */
function enterWith(seed: number, bank: Bank = TEST_BANK) {
  const storage = memoryStorage()
  const engine = createEngine({ storage, clock: fixedClock(T0), rng: seededRng(seed), bank })
  engine.openApp()
  engine.createProfile({ name: '小林', av: 0 })
  engine.selectProfile('p1')
  return { engine, storage }
}

/** 已进入档案 p1 的引擎（练习命令的前置） */
function entered(bank: Bank = TEST_BANK) {
  return enterWith(20261206, bank)
}

describe('开始练习（startPractice）', () => {
  it('未进入档案时拒绝，不产生练习会话', () => {
    const storage = memoryStorage()
    const engine = newEngine(storage)
    engine.openApp()
    const vm = engine.startPractice()
    expect(vm.ok).toBe(false)
    expect(vm.practice).toBeNull()
    expect(vm.nav).toBeNull()
  })

  it('开出一组题：导航去练习页、进度第 1 题、题面来自题库且不含考点/答案', () => {
    const { engine } = entered()
    const vm = engine.startPractice()
    expect(vm.ok).toBe(true)
    expect(vm.nav).toBe('practice')
    expect(vm.practice?.summary).toBeNull()
    const q = vm.practice?.question
    expect(q).toBeDefined()
    expect(q!.no).toBe(1)
    expect(q!.total).toBe(2)
    expect([T1.pre, T2.pre]).toContain(q!.pre)
    expect(q!.given).toBe(q!.pre === T1.pre ? T1.given : T2.given)
    expect(q!.resolved).toBe(false)
    // 做题界面不泄底：作答期题面 VM 没有考点/答案/难度字段（讲解时才出现）；
    // markLabel/marked/parts 是「标成分」求助的数据（06 票）——只含成分标注，不含词性/考点/答案
    expect(Object.keys(q!).sort()).toEqual([
      'answer',
      'explain',
      'given',
      'intercepts',
      'markLabel',
      'marked',
      'nextLabel',
      'no',
      'parts',
      'post',
      'pre',
      'railNote',
      'resolved',
      'stage',
      'steps',
      'total',
    ])
    expect(q!.answer).toBeNull()
    expect(q!.explain).toBeNull()
  })

  it('注入空题库时拒绝开始，不产生会话', () => {
    const { engine } = entered({ questions: [], cheat: [], scope: [] })
    const vm = engine.startPractice()
    expect(vm.ok).toBe(false)
    expect(vm.practice).toBeNull()
  })
})

/** 当前题对应的题库记录（经题面 pre 对回题库——不触碰引擎内部） */
function currentRecord(vm: ReturnType<Engine['startPractice']>, bank: Bank = TEST_BANK): QuestionRecord {
  const q = vm.practice!.question!
  return bank.questions.find((b) => b.pre === q.pre)!
}

/** 与当前题词性不同的一个错选项 */
function wrongPosOf(q: QuestionRecord): Pos {
  const all: readonly Pos[] = ['名词', '动词', '形容词', '副词', '代词', '数词']
  return all.find((p) => p !== q.pos)!
}

/** 单题库下走到第 2 步（当前题恒为 T1；第 1 步点对即进） */
function toStage2(engine: Engine): QuestionRecord {
  const rec = currentRecord(engine.startPractice(), SOLO_BANK)
  engine.pickPos(rec.pos)
  return rec
}

/** 单题库下走到第 3 步（当前题恒为 T1；两处 describe 共用） */
function toStage3(engine: Engine): QuestionRecord {
  const rec = toStage2(engine)
  engine.togglePoint(rec.point)
  engine.submitPoints()
  return rec
}

describe('第 1 步 · 判词性', () => {
  it('错选记拦截：计数+1、出文字版判定依据、停在第 1 步、错选项标 missed 而正确项不标', () => {
    const { engine } = entered()
    const start = engine.startPractice()
    const rec = currentRecord(start)
    const wrong = wrongPosOf(rec)

    const vm = engine.pickPos(wrong)
    expect(vm.ok).toBe(true)
    const q = vm.practice!.question!
    expect(q.stage).toBe(1)
    expect(q.resolved).toBe(false)
    expect(q.intercepts).toBe(1)
    expect(q.railNote).toContain('拦截 1 次')
    const s1 = q.steps[0]
    expect(s1.state).toBe('active')
    expect(s1.intercept).toEqual({ wrongPick: wrong, why: rec.icptWhy })
    expect(s1.picks!.find((p) => p.label === wrong)!.state).toBe('missed')
    expect(s1.picks!.find((p) => p.label === rec.pos)!.state).toBe('idle') // 正确项绝不提前标出
    expect(q.steps[1].state).toBe('ghost')
    expect(q.steps[1].picks).toBeNull()
    expect(q.steps[2].state).toBe('ghost')
  })

  it('对选进第 2 步：第 1 步收敛为一行小结（正确项此时才标出），第 2 步展开四个考点选项', () => {
    const { engine } = entered()
    const rec = currentRecord(engine.startPractice())
    const vm = engine.pickPos(rec.pos)
    expect(vm.ok).toBe(true)
    const q = vm.practice!.question!
    expect(q.stage).toBe(2)
    const s1 = q.steps[0]
    expect(s1.state).toBe('done')
    expect(s1.summary).toEqual({ ok: true, text: `词性：${rec.pos}` })
    expect(s1.picks!.find((p) => p.label === rec.pos)!.state).toBe('picked')
    const s2 = q.steps[1]
    expect(s2.state).toBe('active')
    expect([...s2.picks!.map((p) => p.label)].sort()).toEqual([...rec.pointOptions].sort()) // 显示序洗牌，集合不变
    expect(s2.picks!.every((p) => p.state === 'idle')).toBe(true) // 考点正确项同样不提前标出
    expect(q.steps[2].state).toBe('ghost')
  })

  it('有错选后完成：小结点名错选与正确项（ok=false）', () => {
    const { engine } = entered()
    const rec = currentRecord(engine.startPractice())
    const wrong = wrongPosOf(rec)
    engine.pickPos(wrong)
    const vm = engine.pickPos(rec.pos)
    const s1 = vm.practice!.question!.steps[0]
    expect(s1.state).toBe('done')
    expect(s1.summary!.ok).toBe(false)
    expect(s1.summary!.text).toBe(`选了${wrong} → 正确：${rec.pos}`)
    expect(s1.intercept).toEqual({ wrongPick: wrong, why: rec.icptWhy }) // 展开重看仍可回看拦截
    expect(vm.practice!.question!.intercepts).toBe(1)
  })
})

describe('第 2 步 · 选考点多选与宽容判对（02 票 point-multi）', () => {
  /** 副考点标注题走到第 2 步（当前题恒为 T3；点对词性即进） */
  function crossStage2(engine: Engine) {
    engine.startPractice()
    engine.pickPos(T3.pos)
  }

  it('chips 可反复增减不判分：点选入集合（on 态）、重点取消；不记账、不出线索、停在第 2 步', () => {
    const { engine } = entered(SOLO_CROSS_BANK)
    crossStage2(engine)

    const vm = engine.togglePoint('单复数（规则）')
    expect(vm.ok).toBe(true)
    const q = vm.practice!.question!
    expect(q.stage).toBe(2)
    expect(q.intercepts).toBe(0)
    const s2 = q.steps[1]
    expect(s2.hint).toBeNull() // 线索只在错选提交后出现，点选本身不触发
    expect(s2.picks!.find((p) => p.label === '单复数（规则）')!).toEqual({
      label: '单复数（规则）',
      state: 'idle',
      on: true,
      disabled: false, // 作答期 chip 保持可点（重点取消）
    })
    expect(s2.picks!.every((p) => p.state === 'idle')).toBe(true) // 作答期绝不标出主/副考点

    const vm2 = engine.togglePoint('单复数（规则）')
    expect(vm2.practice!.question!.steps[1].picks!.find((p) => p.label === '单复数（规则）')!.on).toBe(false)
  })

  it('只选主考点按「确定」通过：进第 3 步，第 2 步小结点名主考点', () => {
    const { engine } = entered(SOLO_CROSS_BANK)
    crossStage2(engine)
    engine.togglePoint(T3.point)
    const vm = engine.submitPoints()
    expect(vm.ok).toBe(true)
    const q = vm.practice!.question!
    expect(q.stage).toBe(3)
    expect(q.intercepts).toBe(0)
    // 小结括注副考点属题目标注，与学生选没选副考点无关
    expect(q.steps[1].summary).toEqual({ ok: true, text: `考点：${T3.point}（副：单复数（不规则））` })
  })

  it('主 + 副都选同样通过（宽容判对：副考点选不选都过）', () => {
    const { engine } = entered(SOLO_CROSS_BANK)
    crossStage2(engine)
    engine.togglePoint(T3.point)
    engine.togglePoint(T3.subPoints![0]!)
    const vm = engine.submitPoints()
    expect(vm.ok).toBe(true)
    expect(vm.practice!.question!.stage).toBe(3)
    expect(vm.practice!.question!.steps[1].summary).toEqual({
      ok: true,
      text: `考点：${T3.point}（副：单复数（不规则））`,
    })
  })

  it('含未标注项按「确定」不过：每个未标注项各记一次「考点判错」，已选集合保留、pointHint 出现', () => {
    const { engine } = entered(SOLO_CROSS_BANK)
    crossStage2(engine)
    engine.togglePoint(T3.point)
    engine.togglePoint('单复数（规则）')
    engine.togglePoint('不可数名词')

    const vm = engine.submitPoints()
    expect(vm.ok).toBe(true)
    const q = vm.practice!.question!
    expect(q.stage).toBe(2) // 停在第 2 步
    expect(q.intercepts).toBe(2) // 按项记账：两个未标注项各一次
    expect(q.railNote).toContain('拦截 2 次')
    const s2 = q.steps[1]
    expect(s2.hint).toBe(T3.pointHint)
    // 已选集合保留（可改选重交），错选项标 missed 但仍可点（取消重选）
    expect(s2.picks!.find((p) => p.label === T3.point)!.on).toBe(true)
    expect(s2.picks!.find((p) => p.label === '单复数（规则）')!).toEqual({
      label: '单复数（规则）',
      state: 'missed',
      on: true,
      disabled: false, // 错选项不禁用——多选要能取消错项改选重交
    })
  })

  it('改选重交可通过：取消未标注项、补上主考点后确定过关；此前记账不抹（口径与第 1 步连错连记同粒度）', () => {
    const { engine } = entered(SOLO_CROSS_BANK)
    crossStage2(engine)
    engine.togglePoint('单复数（规则）')
    engine.submitPoints() // 只选未标注项：拦截 + 记账 1 次
    engine.togglePoint('单复数（规则）') // 取消错项
    engine.togglePoint(T3.point) // 补主考点
    const vm = engine.submitPoints()
    expect(vm.ok).toBe(true)
    const q = vm.practice!.question!
    expect(q.stage).toBe(3)
    expect(q.intercepts).toBe(1) // 记账保留
    expect(q.steps[1].summary).toEqual({
      ok: false,
      text: `选了单复数（规则） → 正确：${T3.point}（副：单复数（不规则））`,
    })
  })

  it('只选副考点（漏主考点）不过：无未标注项不记账，但 pointHint 出现、已选保留', () => {
    const { engine } = entered(SOLO_CROSS_BANK)
    crossStage2(engine)
    engine.togglePoint(T3.subPoints![0]!)
    const vm = engine.submitPoints()
    expect(vm.ok).toBe(true)
    const q = vm.practice!.question!
    expect(q.stage).toBe(2)
    expect(q.intercepts).toBe(0) // 副考点是标注项，不记「考点判错」
    expect(q.steps[1].hint).toBe(T3.pointHint) // 但提交被拦，文字线索照出
    expect(q.steps[1].picks!.find((p) => p.label === T3.subPoints![0])!.on).toBe(true)
  })

  it('未选任何项按「确定」被拒绝且不算一次提交', () => {
    const { engine } = entered(SOLO_CROSS_BANK)
    crossStage2(engine)
    const vm = engine.submitPoints()
    expect(vm.ok).toBe(false)
    expect(vm.notice).toContain('先选一个考点')
    const q = vm.practice!.question!
    expect(q.stage).toBe(2)
    expect(q.steps[1].hint).toBeNull() // 拒绝不是拦截：不出线索
    expect(q.intercepts).toBe(0)
  })

  it('点不在选项里的考点被拒绝（脏输入不入暂存集合）', () => {
    const { engine } = entered(SOLO_CROSS_BANK)
    crossStage2(engine)
    const vm = engine.togglePoint('不存在的考点')
    expect(vm.ok).toBe(false)
    expect(vm.practice!.question!.steps[1].picks!.every((p) => !p.on)).toBe(true)
  })

  it('没标副考点的题同样可多选：选两项必含未标注项 → 拦截记账', () => {
    const { engine } = entered(SOLO_BANK) // T1 无副考点标注
    const rec = toStage2(engine)
    engine.togglePoint(rec.point)
    engine.togglePoint(rec.pointOptions.find((o) => o !== rec.point)!)
    const vm = engine.submitPoints()
    const q = vm.practice!.question!
    expect(q.stage).toBe(2)
    expect(q.intercepts).toBe(1)
    expect(q.steps[1].hint).toBe(rec.pointHint)
  })

  it('泄底专测：resolved 前的作答期只标记错项，主考点与副考点绝不标出（拦截后也不标）', () => {
    const { engine } = entered(SOLO_CROSS_BANK)
    crossStage2(engine)
    // 作答期（尚无提交）：选项全 idle、无线索、无答案、无解析
    const pristine = engine.togglePoint('单复数（规则）').practice!.question!
    expect(pristine.steps[1].picks!.every((p) => p.state === 'idle')).toBe(true)
    expect(pristine.steps[1].hint).toBeNull()
    expect(pristine.answer).toBeNull()
    expect(pristine.explain).toBeNull()
    // 拦截发生后：只有记过账的未标注项标 missed，主/副考点仍是 idle
    const blocked = engine.submitPoints().practice!.question!
    const s2 = blocked.steps[1]
    expect(s2.picks!.find((p) => p.label === T3.point)!.state).toBe('idle')
    expect(s2.picks!.find((p) => p.label === T3.subPoints![0])!.state).toBe('idle')
    expect(s2.picks!.find((p) => p.label === '单复数（规则）')!.state).toBe('missed')
  })

  it('done 小结与解析在主考点后括注副考点；无标注题不加括注', () => {
    const { engine } = entered(SOLO_CROSS_BANK)
    crossStage2(engine)
    engine.togglePoint(T3.point)
    engine.submitPoints()
    const vm = engine.submitFill(T3.answer)
    const e = vm.practice!.question!.explain!
    expect(e.point).toBe(`${T3.point}（副：单复数（不规则））`) // 讲解时才点名，含括注
    expect(e.causeLine).toBe('词性判错 ×0 · 考点判错 ×0 · 形式/拼写错 ×0')

    const plain = entered(SOLO_BANK) // T1 无副考点
    const rec = toStage3(plain.engine)
    const vm2 = plain.engine.submitFill(rec.answer)
    expect(vm2.practice!.question!.explain!.point).toBe(rec.point) // 无标注：就是主考点
  })

  it('归因口径不动：错题本分组 / 学情报告薄弱考点与错因分布 / 待重做仍按主考点（专测）', () => {
    const { engine } = entered(SOLO_CROSS_BANK)
    crossStage2(engine)
    engine.togglePoint('单复数（规则）')
    engine.submitPoints() // 考点判错 ×1（按未标注项记账）
    engine.togglePoint('单复数（规则）')
    engine.togglePoint(T3.point)
    engine.submitPoints() // 改选重交通过
    engine.submitFill('zzz') // 形式错 ×1
    engine.revealAnswer() // flawed 落档
    const vm = engine.startPractice() // 任意命令的返回都携带 wrongbook / report
    // 错题本按主考点分组（副考点不开组）；待重做条目落本题
    expect(vm.wrongbook!.groups.map((g) => g.point)).toEqual([T3.point])
    expect(vm.wrongbook!.queue.map((r) => r.qid)).toEqual([T3.id])
    // 学情报告薄弱考点按主考点出行；错因分布「考点判错」按记账次数计数
    expect(vm.report!.points.map((p) => p.point)).toEqual([T3.point])
    const cause = vm.report!.causes.find((c) => c.label === '考点判错')!
    expect(cause.count).toBe(1)
  })
})

describe('「标成分」开关（toggleMark · 主动求助，只标成分）', () => {
  it('无进行中的题目（未开组）时拒绝', () => {
    const { engine } = entered()
    expect(engine.toggleMark().ok).toBe(false)
  })

  it('开题默认关闭；开启后开关态与按钮文案切换、题面携带成分数组，并提示只标成分', () => {
    const { engine } = entered(SOLO_BANK)
    const q0 = engine.startPractice().practice!.question!
    expect(q0.marked).toBe(false)
    expect(q0.markLabel).toBe('标成分')

    const vm = engine.toggleMark()
    expect(vm.ok).toBe(true)
    expect(vm.notice).toContain('只标成分')
    const q = vm.practice!.question!
    expect(q.marked).toBe(true)
    expect(q.markLabel).toBe('收起成分')
    // 着色数据源：成分数组与题库一致（透传，壳零派生计算）
    expect(q.parts).toEqual(T1.parts)
  })

  it('再点关闭：开关态与文案回到初始；不动作答步与拦截计数', () => {
    const { engine } = entered(SOLO_BANK)
    engine.startPractice()
    engine.toggleMark()
    const vm = engine.toggleMark()
    expect(vm.ok).toBe(true)
    expect(vm.notice).toBeNull()
    const q = vm.practice!.question!
    expect(q.marked).toBe(false)
    expect(q.markLabel).toBe('标成分')
    expect(q.stage).toBe(1)
    expect(q.intercepts).toBe(0)
  })

  it('标注不泄底：开启标成分的作答期，答案与解析仍缺席（空格留洞由壳出图）', () => {
    const { engine } = entered(SOLO_BANK)
    engine.startPractice()
    const vm = engine.toggleMark()
    const q = vm.practice!.question!
    expect(q.answer).toBeNull()
    expect(q.explain).toBeNull()
  })

  it('resolved 后仍可切换（讲解形态的着色句由壳按 vm.answer 出图）', () => {
    const { engine } = entered(SOLO_BANK)
    const rec = toStage3(engine)
    engine.submitFill(rec.answer)
    const vm = engine.toggleMark()
    expect(vm.ok).toBe(true)
    expect(vm.practice!.question!.marked).toBe(true)
  })
})

describe('词性拦截卡完整形态（06 票：着色图 + 判定依据；记档在先）', () => {
  it('错选的同一条命令里：拦截计数已 +1、拦截视图带判定依据与最近错选、题面携带着色所需数据', () => {
    const { engine } = entered(SOLO_BANK)
    engine.startPractice()
    const wrong = wrongPosOf(T1)

    const vm = engine.pickPos(wrong)
    const q = vm.practice!.question!
    // 记档在先：出拦截卡的这条命令里计数照增（乱选骗提示占不到便宜）
    expect(q.intercepts).toBe(1)
    expect(q.steps[0].intercept).toEqual({ wrongPick: wrong, why: T1.icptWhy })
    // 拦截卡自动成分着色的数据源：成分数组与所给词（空格留洞，不含答案）
    expect(q.parts).toEqual(T1.parts)
    expect(q.given).toBe(T1.given)
    expect(q.answer).toBeNull()
  })

  it('连续乱选：每次错选拦截计数照增、拦截视图点名最近一次错选', () => {
    const { engine } = entered(SOLO_BANK)
    engine.startPractice()
    const wrongs = (['名词', '动词', '形容词', '副词', '代词', '数词'] as const).filter((p) => p !== T1.pos)
    engine.pickPos(wrongs[0])
    const vm = engine.pickPos(wrongs[1])
    const q = vm.practice!.question!
    expect(q.intercepts).toBe(2)
    expect(q.steps[0].intercept!.wrongPick).toBe(wrongs[1])
    expect(q.steps[0].intercept!.why).toBe(T1.icptWhy) // 判定依据不随错选变化（逐题书写，非逐错选）
  })
})

describe('状态机守卫（非法命令不改状态）', () => {
  it('不在对应步骤的作答命令被拒绝：第 1 步时点选/确定考点、提交填空，第 2 步时判词性', () => {
    const { engine } = entered()
    const rec = currentRecord(engine.startPractice())
    expect(engine.togglePoint(rec.point).ok).toBe(false)
    expect(engine.submitPoints().ok).toBe(false)
    expect(engine.submitFill('x').ok).toBe(false)
    engine.pickPos(rec.pos)
    expect(engine.pickPos(rec.pos).ok).toBe(false)
  })

  it('未答完时的推进/揭示/展开被拒绝：revealAnswer 需先有判错、nextQuestion 需先 resolved', () => {
    const { engine } = entered()
    const rec = currentRecord(engine.startPractice())
    expect(engine.nextQuestion().ok).toBe(false)
    expect(engine.revealAnswer().ok).toBe(false)
    engine.pickPos(rec.pos)
    expect(engine.revealAnswer().ok).toBe(false) // 第 3 步还没到
    expect(engine.toggleStepDetail(2).ok).toBe(false) // 未完成步骤不可展开重看
  })

  it('无会话时任何练习命令都被拒绝', () => {
    const { engine } = entered()
    expect(engine.pickPos('名词').ok).toBe(false)
    expect(engine.submitFill('x').ok).toBe(false)
    expect(engine.nextQuestion().ok).toBe(false)
  })
})

describe('第 3 步 · 填形式与判分（与考试同口径）', () => {
  it('空提交被拒绝且不记任何错因', () => {
    const { engine } = entered(SOLO_BANK)
    toStage3(engine)
    const vm = engine.submitFill('   ')
    expect(vm.ok).toBe(false)
    const q = vm.practice!.question!
    expect(q.steps[2].fillWrong).toBeNull()
    expect(q.intercepts).toBe(0)
  })

  it('规范化等价判对：忽略大小写、首尾空格、内部连续空格 → 首填即对 = 一次过关', () => {
    const { engine } = entered(SOLO_BANK)
    const rec = toStage3(engine)
    const vm = engine.submitFill('  More   CAREFULLY  ')
    expect(vm.ok).toBe(true)
    const q = vm.practice!.question!
    expect(q.resolved).toBe(true)
    expect(q.explain).toEqual({
      outcome: 'clean',
      banner: '一次过关 · 全链路正确，无拦截',
      point: rec.point,
      modeTag: '线索档 · 关键词线索',
      clues: rec.clues,
      diagram: null,
      cheatRefs: rec.cheatRefs,
      causeLine: '词性判错 ×0 · 考点判错 ×0 · 形式/拼写错 ×0',
    })
    expect(q.steps[2].summary).toEqual({ ok: true, text: '形式：more carefully' })
    expect(q.answer).toBe('more carefully') // 解析后才给出答案
    expect(q.nextLabel).toBe('本组小结') // 单题组：答完即组末
    // resolved 后不再受理作答命令
    expect(engine.submitFill('more carefully').ok).toBe(false)
  })

  it('判错查 wrong 映射归因：规范化后命中「形式错」点名具体规则，停在第 3 步可再试', () => {
    const { engine } = entered(SOLO_BANK)
    toStage3(engine)
    const vm = engine.submitFill('Much   CAREFULLY') // 规范化 → much carefully，命中映射
    expect(vm.ok).toBe(true)
    const q = vm.practice!.question!
    expect(q.resolved).toBe(false)
    expect(q.stage).toBe(3)
    const s3 = q.steps[2]
    expect(s3.state).toBe('active')
    expect(s3.lastFill).toBe('Much   CAREFULLY')
    expect(s3.fillWrong).toEqual({ attempt: 'Much   CAREFULLY', type: '形式错', rule: 'RULE-FORM' })
  })

  it('查不到映射默认「形式错」并给通用规则提示（点名考点）', () => {
    const { engine } = entered(SOLO_BANK)
    const rec = toStage3(engine)
    const vm = engine.submitFill('zzz')
    const s3 = vm.practice!.question!.steps[2]
    expect(s3.fillWrong!.type).toBe('形式错')
    expect(s3.fillWrong!.rule).toContain(rec.point)
  })

  it('其余任何差异判错：改一个字母不行，换正确答案的词序也不行', () => {
    const { engine } = entered(SOLO_BANK)
    toStage3(engine)
    for (const bad of ['more carefullyy', 'carefully more']) {
      const vm = engine.submitFill(bad)
      expect(vm.ok).toBe(true)
      const q = vm.practice!.question!
      expect(q.resolved).toBe(false)
      expect(q.steps[2].fillWrong).not.toBeNull()
    }
  })
})

describe('揭示与记档（错题本 / 待重做 / 错因四类按档案持久化）', () => {
  const RECORDS_KEY = 'wt.p1.records'

  /** 直读持久化的学习记录文档（副作用断言） */
  function readRecords(storage: MemoryStorage) {
    const doc = JSON.parse(storage.get(RECORDS_KEY)!) as {
      schemaVersion: number
      data: {
        causes: Record<string, number>
        wrongbook: Array<{ qid: string; times: number; causes: string[]; lastWrong: string }>
        redo: Array<{ qid: string }>
        daily: Record<string, { done: number; clean: number }>
      }
    }
    expect(doc.schemaVersion).toBe(1)
    return doc.data
  }

  it('一次过关只记今日计数（错因计数/错题本/待重做都不动）', () => {
    const { engine, storage } = entered(SOLO_BANK)
    toStage3(engine)
    engine.submitFill('more carefully')
    const data = readRecords(storage)
    expect(data.causes).toEqual({ 词性判错: 0, 考点判错: 0, 形式错: 0, 拼写错: 0 })
    expect(data.wrongbook).toEqual([])
    expect(data.redo).toEqual([])
    // 13 票起今日摘要需要数据源：一次过关唯一落档的是当日计数（键 = 本地日历日，断言值不断言键）
    expect(Object.values(data.daily)).toEqual([{ done: 1, clean: 1 }])
  })

  it('中途错最终对（flawed）：解析点名「最终填对」，错因计数/错题本/待重做一次原子落档', () => {
    const { engine, storage } = entered(SOLO_BANK)
    toStage3(engine)
    engine.submitFill('zzz')
    const vm = engine.submitFill('more carefully')
    const q = vm.practice!.question!
    expect(q.explain!.outcome).toBe('flawed')
    expect(q.explain!.banner).toContain('最终填对')
    expect(q.explain!.causeLine).toBe('词性判错 ×0 · 考点判错 ×0 · 形式/拼写错 ×1')
    expect(q.steps[2].summary!.ok).toBe(false)
    expect(q.steps[2].summary!.text).toBe('填了zzz → 正确：more carefully')

    const data = readRecords(storage)
    expect(data.causes).toEqual({ 词性判错: 0, 考点判错: 0, 形式错: 1, 拼写错: 0 })
    expect(data.wrongbook).toEqual([{ qid: 't1', times: 1, lastAt: T0, causes: ['形式错'], lastWrong: 'zzz' }])
    expect(data.redo).toEqual([{ qid: 't1', queuedAt: T0 }])
  })

  it('揭示路径（failed）：记为错并落档；无判错提交时不可揭示', () => {
    const { engine, storage } = entered(SOLO_BANK)
    toStage3(engine)
    expect(engine.revealAnswer().ok).toBe(false) // 没判过错，不给「看解析」出口
    engine.submitFill('zzz')
    const vm = engine.revealAnswer()
    expect(vm.ok).toBe(true)
    const q = vm.practice!.question!
    expect(q.resolved).toBe(true)
    expect(q.explain!.outcome).toBe('failed')
    expect(q.explain!.banner).toContain('本题记错')
    expect(q.steps[2].summary!.text).toBe('填了zzz、（看解析） → 正确：more carefully')
    const data = readRecords(storage)
    expect(data.wrongbook).toHaveLength(1)
    expect(data.redo).toHaveLength(1)
  })

  it('一题内四类错因按次累计：词性判错×2、考点判错×1、形式错×1、拼写错×1', () => {
    const { engine, storage } = entered(SOLO_BANK)
    const rec = currentRecord(engine.startPractice(), SOLO_BANK)
    const wrong = (['名词', '动词', '形容词', '副词', '代词', '数词'] as const).filter((p) => p !== rec.pos)
    engine.pickPos(wrong[0])
    engine.pickPos(wrong[1])
    engine.pickPos(rec.pos)
    engine.togglePoint(rec.pointOptions.find((o) => o !== rec.point)!)
    engine.submitPoints() // 含未标注项：记 考点判错 ×1
    engine.togglePoint(rec.pointOptions.find((o) => o !== rec.point)!) // 取消错项
    engine.togglePoint(rec.point)
    engine.submitPoints() // 改选重交通过
    engine.submitFill('much carefully') // 形式错（映射）
    engine.submitFill('more carefulli') // 拼写错（映射）
    const vm = engine.revealAnswer()
    expect(vm.practice!.question!.explain!.causeLine).toBe('词性判错 ×2 · 考点判错 ×1 · 形式/拼写错 ×2')

    const data = readRecords(storage)
    expect(data.causes).toEqual({ 词性判错: 2, 考点判错: 1, 形式错: 1, 拼写错: 1 })
    expect(data.wrongbook[0]!.causes).toEqual(['词性判错', '考点判错', '形式错', '拼写错'])
  })

  it('刷新后仍在：新引擎同 storage 继续练习，计数累计、错题 times 递增、队列不重复入队', () => {
    const { engine, storage } = entered(SOLO_BANK)
    toStage3(engine)
    engine.submitFill('zzz')
    engine.submitFill('more carefully') // flawed 落档

    // 模拟刷新：新引擎实例读同一 storage，重新进入档案再练一题（同题库；旧种子掩盖过库不匹配）
    const engine2 = newEngine(storage, SOLO_BANK)
    engine2.openApp()
    engine2.selectProfile('p1')
    const rec = currentRecord(engine2.startPractice(), SOLO_BANK)
    engine2.pickPos(rec.pos)
    engine2.togglePoint(rec.point)
    engine2.submitPoints()
    engine2.submitFill('zzz')
    engine2.revealAnswer()

    const data = readRecords(storage)
    expect(data.causes.形式错).toBe(2) // 跨会话累计
    expect(data.wrongbook[0]!.times).toBe(2)
    expect(data.redo).toHaveLength(1) // 同题不重复入队
  })

  it('档案隔离：p1 的错题记录不出现在 p2 的命名空间', () => {
    const { engine, storage } = entered(SOLO_BANK)
    toStage3(engine)
    engine.submitFill('zzz')
    engine.revealAnswer()
    expect(storage.get('wt.p2.records')).toBeNull()
  })
})

describe('展开重看与组推进（组末小结 / 再来一组）', () => {
  it('已完成步骤可展开重看：toggle 只切换该步', () => {
    const { engine } = entered(SOLO_BANK)
    toStage2(engine)
    const vm1 = engine.toggleStepDetail(1)
    expect(vm1.ok).toBe(true)
    expect(vm1.practice!.question!.steps[0].expanded).toBe(true)
    const vm2 = engine.toggleStepDetail(1)
    expect(vm2.practice!.question!.steps[0].expanded).toBe(false)
  })

  it('nextQuestion 推进：新题作答轨迹清零、进度 2/2、上一题小结不再出现', () => {
    const { engine } = entered()
    const rec1 = currentRecord(engine.startPractice())
    engine.pickPos(rec1.pos)
    engine.togglePoint(rec1.point)
    engine.submitPoints()
    engine.submitFill(rec1.answer)
    const vm = engine.nextQuestion()
    expect(vm.ok).toBe(true)
    const q = vm.practice!.question!
    expect(q.no).toBe(2)
    expect(q.total).toBe(2)
    expect(q.stage).toBe(1)
    expect(q.intercepts).toBe(0)
    expect(q.steps[0].state).toBe('active')
    expect(q.steps[0].summary).toBeNull()
  })

  it('最后一题答完进组末小结：一次过关/记错计数正确；再来一组重开新组', () => {
    const { engine } = entered()
    // 第 1 题：一次过关
    const rec1 = currentRecord(engine.startPractice())
    engine.pickPos(rec1.pos)
    engine.togglePoint(rec1.point)
    engine.submitPoints()
    expect(engine.submitFill(rec1.answer).practice!.question!.nextLabel).toBe('下一题')
    engine.nextQuestion()
    // 第 2 题（末题）：中途错最终对 → 记错；末题的推进按钮是「本组小结」
    const rec2 = TEST_BANK.questions.find((b) => b.id !== rec1.id)!
    engine.pickPos(rec2.pos)
    engine.togglePoint(rec2.point)
    engine.submitPoints()
    engine.submitFill('zzz')
    expect(engine.submitFill(rec2.answer).practice!.question!.nextLabel).toBe('本组小结')

    const vm = engine.nextQuestion()
    expect(vm.practice!.question).toBeNull()
    expect(vm.practice!.summary).toMatchObject({ total: 2, clean: 1, flawed: 1, line: '共 2 题：一次过关 1 题、记错 1 题' })
    expect(vm.practice!.summary!.title).toBe('这一组练完了') // 07 票：小结标题/附注入 vm（临时范围组会点名）
    expect(vm.practice!.summary!.note).toContain('错题本')
    expect(vm.practice!.progressLabel).toBeNull()

    // 再来一组：重开新组回到第 1 题
    const again = engine.startPractice()
    expect(again.ok).toBe(true)
    expect(again.practice!.question!.no).toBe(1)
    expect(again.practice!.question!.intercepts).toBe(0)
  })
})

describe('抽题不变量与作废', () => {
  /** n 道互异题的变式题库（同考点同词性，pre 互异） */
  function variantBank(n: number): Bank {
    return {
      questions: Array.from({ length: n }, (_, i) => ({ ...T1, id: `v${i + 1}`, pre: `S${i + 1} ` })),
      cheat: [],
      scope: [{ g: '形容词', leaves: ['比较级'] }],
    }
  }

  /** 走完一整组（每题走揭示路径最快），返回按作答顺序的题目 id */
  function driveGroup(storage: MemoryStorage, bank: Bank, seed: number): string[] {
    const engine = createEngine({ storage, clock: fixedClock(T0), rng: seededRng(seed), bank })
    engine.openApp()
    engine.createProfile({ name: '小林', av: 0 })
    engine.selectProfile('p1')
    const ids: string[] = []
    let vm = engine.startPractice()
    // 上界保险：组题数不会超过题库规模（推进命令若失守，宁可断言失败也不许死循环）
    for (let guard = 0; guard <= bank.questions.length + 1 && vm.practice?.question; guard++) {
      const rec = bank.questions.find((b) => b.pre === vm.practice!.question!.pre)!
      ids.push(rec.id)
      engine.pickPos(rec.pos)
      engine.togglePoint(rec.point)
      engine.submitPoints()
      engine.submitFill('zzz')
      vm = engine.revealAnswer()
      vm = engine.nextQuestion()
    }
    return ids
  }

  it('多种子下：组题数 = min(默认题数, 题库规模)，组内同题不重复', () => {
    const bank = variantBank(12)
    for (const seed of [1, 7, 42, 2026, 99991]) {
      const ids = driveGroup(memoryStorage(), bank, seed)
      expect(ids).toHaveLength(10) // 默认一组 10 题，题库 12 道 → 取 10
      expect(new Set(ids).size).toBe(10)
    }
  })

  it('题库不足一组时整组更短且全覆盖', () => {
    const bank = variantBank(3)
    const ids = driveGroup(memoryStorage(), bank, 5)
    expect(ids).toHaveLength(3)
    expect(new Set(ids).size).toBe(3)
  })

  it('重新进入档案（含重进同一档案）作废进行中的练习会话', () => {
    const { engine } = entered(SOLO_BANK)
    const rec = currentRecord(engine.startPractice(), SOLO_BANK)
    engine.pickPos(rec.pos)
    const vm = engine.selectProfile('p1')
    expect(vm.practice).toBeNull()
    expect(engine.pickPos(rec.pos).ok).toBe(false) // 会话已弃，作答命令一律拒绝
  })
})

describe('解析组装（06 票：考点讲解时才点名 + 图解/线索分档 + 相关速查内嵌）', () => {
  it('resolved 前：解析缺席、速查浮层提示仍是全表口径（任何界面查不到本题考点）', () => {
    const { engine } = entered(SOLO_BANK)
    const vm = engine.startPractice()
    expect(vm.practice!.question!.explain).toBeNull()
    expect(vm.practice!.question!.steps.every((s) => !JSON.stringify(s).includes(T1.point))).toBe(true)
    expect(vm.cheatNote).toContain('全表')
  })

  it('线索档（简单题）：解析无图解、档位标签为关键词线索，线索清单/相关速查引用/错因记录行齐备', () => {
    const { engine } = entered(SOLO_BANK)
    const rec = toStage3(engine)
    const vm = engine.submitFill(rec.answer)
    const e = vm.practice!.question!.explain!
    expect(e.diagram).toBeNull()
    expect(e.modeTag).toBe('线索档 · 关键词线索')
    expect(e.clues).toEqual(rec.clues)
    expect(e.cheatRefs).toEqual(rec.cheatRefs) // 相关条目引用随解析给出（答完即解锁）
    expect(e.causeLine).toBe('词性判错 ×0 · 考点判错 ×0 · 形式/拼写错 ×0')
  })

  it('图解档（难题）：解析默认带成分图解（与题库一致）与「图解档 · 成分分析」标签', () => {
    const { engine } = entered(SOLO_HARD_BANK)
    const rec = currentRecord(engine.startPractice(), SOLO_HARD_BANK)
    engine.pickPos(rec.pos)
    engine.togglePoint(rec.point)
    engine.submitPoints()
    const vm = engine.submitFill(rec.answer)
    const e = vm.practice!.question!.explain!
    expect(e.modeTag).toBe('图解档 · 成分分析')
    expect(e.diagram).toEqual(T2.diagram)
    expect(e.point).toBe(T2.point) // 讲解时才点名考点
  })
})

describe('速查表浮层提示（05 票：答题期间只有全表）', () => {
  it('非作答态：提示为通用说明（按词性分组、与方法页同源）', () => {
    const { engine } = entered()
    const vm = engine.selectProfile('p1')
    expect(vm.cheatNote).toContain('方法页')
    expect(vm.cheatNote).not.toContain('答题期间')
  })

  it('作答期：提示说明只有全表、无「本题相关」高亮', () => {
    const { engine } = entered(SOLO_BANK)
    engine.startPractice()
    const vm = engine.pickPos(wrongPosOf(T1)) // 停在第 1 步，仍在作答
    expect(vm.cheatNote).toContain('全表')
    expect(vm.cheatNote).toContain('答题期间')
  })

  it('题目 resolved 后回落为通用提示；下一题开题又回到作答期提示', () => {
    const { engine } = entered(SOLO_BANK)
    const rec = toStage3(engine)
    engine.submitFill(rec.answer)
    const resolved = engine.toggleStepDetail(1)
    expect(resolved.cheatNote).not.toContain('答题期间')
    engine.nextQuestion() // 单题库 → 组末小结，无进行中题目
    const summary = engine.startPractice() // 再开一组，回到作答期
    expect(summary.cheatNote).toContain('答题期间')
  })
})

describe('第 3 步 · 点选构造拼装区（04 票）', () => {
  /** 名词题走到第 3 步（当前题恒为 T2：student → students，名词块集合） */
  function nounStage3(engine: Engine) {
    const rec = currentRecord(engine.startPractice(), SOLO_HARD_BANK)
    engine.pickPos(rec.pos)
    engine.togglePoint(rec.point)
    engine.submitPoints()
    return rec
  }

  it('拼装区按所给词词性出块：原形块居首 + 与 TILE_SETS 单源一致的固定全量（不裁剪不排序）', () => {
    const { engine } = entered(SOLO_BANK) // T1 副词
    toStage3(engine)
    const s3 = engine.toggleMark().practice!.question!.steps[2] // 任意命令的 vm 都带拼装区
    expect(s3.build).not.toBeNull()
    expect(s3.build!.built).toBe('')
    expect(s3.build!.canBackspace).toBe(false)
    expect(s3.build!.tiles[0]).toEqual({ kind: 'word', text: 'carefully', disabled: false })
    // 单源：vm 块与数据模块 TILE_SETS 逐块一致（壳只消费不复制）
    expect(s3.build!.tiles.slice(1).map(({ kind, text }) => ({ kind, text }))).toEqual(
      TILE_SETS['副词'].map(({ kind, text }) => ({ kind, text })),
    )
    // 其余步骤与已完成的第 3 步重看都不带拼装区
    expect(engine.toggleMark().practice!.question!.steps[0].build ?? null).toBeNull()
    expect(engine.toggleMark().practice!.question!.steps[1].build ?? null).toBeNull()

    const { engine: e2 } = entered(SOLO_HARD_BANK) // T2 名词
    nounStage3(e2)
    const tiles = e2.toggleMark().practice!.question!.steps[2].build!.tiles
    expect(tiles.slice(1).map(({ kind, text }) => ({ kind, text }))).toEqual(
      TILE_SETS['名词'].map(({ kind, text }) => ({ kind, text })),
    )
  })

  it('点块线性追加、多词块自动带空格：more + carefully 折算出「more carefully」', () => {
    const { engine } = entered(SOLO_BANK)
    toStage3(engine)
    const more = engine.toggleMark().practice!.question!.steps[2].build!.tiles.findIndex((t) => t.text === 'more')
    const root = 0
    let vm = engine.tapBuildTile(more)
    expect(vm.ok).toBe(true)
    let s3 = vm.practice!.question!.steps[2]
    expect(s3.build!.built).toBe('more')
    expect(s3.build!.canBackspace).toBe(true)
    expect(s3.lastFill).toBe('more') // 拼装同步输入草稿（单源恢复值）

    vm = engine.tapBuildTile(root)
    s3 = vm.practice!.question!.steps[2]
    expect(s3.build!.built).toBe('more carefully') // 功能词块点击自动带空格
    expect(s3.lastFill).toBe('more carefully')
  })

  it('词缀块走正字法合并：carefully + -er 折算「carefullier」（变 y 为 i），不可接的块在 vm 标禁用', () => {
    const { engine } = entered(SOLO_BANK)
    toStage3(engine)
    engine.tapBuildTile(0) // 原形块先挂上词干（空串上后缀无处可挂）
    const er = engine.toggleMark().practice!.question!.steps[2].build!.tiles.findIndex((t) => t.text === '-er')
    const vm = engine.tapBuildTile(er)
    expect(vm.practice!.question!.steps[2].build!.built).toBe('carefullier')

    // 名词题：非 y 结尾词干上「-ies」（去尾变 y）接不上 → vm 禁用；点它被引擎拒绝
    const { engine: e2 } = entered(SOLO_HARD_BANK)
    nounStage3(e2)
    let s3 = e2.toggleMark().practice!.question!.steps[2]
    const ies = s3.build!.tiles.findIndex((t) => t.text === '-ies')
    expect(s3.build!.tiles[ies]!.disabled).toBe(true)
    expect(e2.tapBuildTile(ies).ok).toBe(false)

    // 名词原形 + -s 直加：students
    const s = s3.build!.tiles.findIndex((t) => t.text === '-s')
    const vm2 = e2.tapBuildTile(0) // 原形块：当帧折算出原形
    expect(vm2.practice!.question!.steps[2].build!.built).toBe('student')
    e2.tapBuildTile(s)
    expect(e2.toggleMark().practice!.question!.steps[2].build!.built).toBe('students')
  })

  it('⌫ 退格删末块、清空重拼；清到零块时输入草稿一并清空', () => {
    const { engine } = entered(SOLO_BANK)
    toStage3(engine)
    const more = engine.toggleMark().practice!.question!.steps[2].build!.tiles.findIndex((t) => t.text === 'more')
    engine.tapBuildTile(more)
    engine.tapBuildTile(0)
    let vm = engine.backspaceBuild()
    expect(vm.ok).toBe(true)
    expect(vm.practice!.question!.steps[2].build!.built).toBe('more')
    expect(vm.practice!.question!.steps[2].lastFill).toBe('more')

    vm = engine.backspaceBuild()
    expect(vm.practice!.question!.steps[2].build!.built).toBe('')
    expect(vm.practice!.question!.steps[2].lastFill).toBeNull() // 草稿随清零而清（空串渲染为 null，输入框随之清空）
    expect(vm.practice!.question!.steps[2].build!.canBackspace).toBe(false)
    expect(engine.backspaceBuild().ok).toBe(false) // 无块可退

    engine.tapBuildTile(more)
    const cleared = engine.clearBuild()
    expect(cleared.practice!.question!.steps[2].build!.built).toBe('')
    expect(cleared.practice!.question!.steps[2].lastFill).toBeNull() // 草稿一并清空
    expect(engine.clearBuild().ok).toBe(false) // 无块可清
  })

  it('守卫：不在第 3 步 / 越界下标 / 未拼时接词缀块，一律拒绝且状态不变', () => {
    const { engine } = entered(SOLO_BANK)
    engine.startPractice()
    expect(engine.tapBuildTile(0).ok).toBe(false) // 第 1 步
    expect(engine.backspaceBuild().ok).toBe(false)
    expect(engine.clearBuild().ok).toBe(false)
    const rec = toStage3(engine)
    expect(engine.tapBuildTile(99).ok).toBe(false)
    const suffix = engine.toggleMark().practice!.question!.steps[2].build!.tiles.findIndex((t) => t.kind === 'suffix')
    expect(engine.tapBuildTile(suffix).ok).toBe(false) // 空串上接后缀：无处可挂
    expect(engine.submitFill(rec.answer).practice!.question!.resolved).toBe(true)
    expect(engine.tapBuildTile(0).ok).toBe(false) // resolved 后不再受理
  })

  it('拼出正确答案提交通过：more + carefully 走同一条 submitFill，一次过关', () => {
    const { engine } = entered(SOLO_BANK)
    toStage3(engine)
    const more = engine.toggleMark().practice!.question!.steps[2].build!.tiles.findIndex((t) => t.text === 'more')
    engine.tapBuildTile(more)
    engine.tapBuildTile(0)
    const built = engine.toggleMark().practice!.question!.steps[2].build!.built
    const vm = engine.submitFill(built)
    const q = vm.practice!.question!
    expect(q.resolved).toBe(true)
    expect(q.explain!.outcome).toBe('clean') // 与打字提交同口径：无拦截无判错
    expect(q.intercepts).toBe(0)
  })

  it('拼错的串可见归因：carefullier 判「形式错」停在第 3 步可重拼（判分规则零改动）', () => {
    const { engine } = entered(SOLO_BANK)
    toStage3(engine)
    engine.tapBuildTile(0)
    const er = engine.toggleMark().practice!.question!.steps[2].build!.tiles.findIndex((t) => t.text === '-er')
    engine.tapBuildTile(er)
    const built = engine.toggleMark().practice!.question!.steps[2].build!.built
    const vm = engine.submitFill(built)
    const q = vm.practice!.question!
    expect(q.resolved).toBe(false)
    const s3 = q.steps[2]
    expect(s3.fillWrong!.attempt).toBe('carefullier')
    expect(s3.fillWrong!.type).toBe('形式错') // 查不到映射的默认归因——与打字同一条 gradeFill
    expect(s3.build).not.toBeNull() // 判错后拼装区仍在，可改拼重交
  })

  it('resolved 后第 3 步重看不带拼装区（讲解形态只有填空对照与错因）', () => {
    const { engine } = entered(SOLO_BANK)
    const rec = toStage3(engine)
    engine.submitFill(rec.answer)
    expect(engine.toggleMark().practice!.question!.steps[2].build ?? null).toBeNull()
  })

  it('动词三块拼装：are + 原形 + -ing = are playing（功能词前导、词缀合并末词），提交一次过关', () => {
    const { engine } = entered(SOLO_VERB_BANK)
    engine.startPractice()
    engine.pickPos(T4.pos)
    engine.togglePoint(T4.point)
    engine.submitPoints()
    const tileOf = (text: string) =>
      engine.toggleMark().practice!.question!.steps[2].build!.tiles.findIndex((t) => t.text === text)
    engine.tapBuildTile(tileOf('are'))
    engine.tapBuildTile(tileOf('play')) // 原形块（居首）
    engine.tapBuildTile(tileOf('-ing')) // 词缀块合并进末词 play → playing
    const built = engine.toggleMark().practice!.question!.steps[2].build!.built
    expect(built).toBe('are playing')
    const vm = engine.submitFill(built)
    expect(vm.practice!.question!.resolved).toBe(true)
    expect(vm.practice!.question!.explain!.outcome).toBe('clean')
  })
})

describe('poss1 真题纵切（种子题库唯一副考点标注题：child → children\'s）', () => {
  it('临时范围锁定 poss1：只主过、主+副过、含未标注项拦且按项记账（真实标注驱动判分集合）', () => {
    const storage = memoryStorage()
    const engine = createEngine({ storage, clock: fixedClock(T0), rng: seededRng(7), bank: SEED_BANK })
    engine.openApp()
    engine.createProfile({ name: '小林', av: 0 })
    engine.selectProfile('p1')
    const poss1 = SEED_BANK.questions.find((q) => q.id === 'poss1')!

    // 只选主考点「所有格 · 's/of」：通过
    engine.startPractice(poss1.point)
    engine.pickPos(poss1.pos)
    engine.togglePoint(poss1.point)
    expect(engine.submitPoints().practice!.question!.stage).toBe(3)

    // 主 + 副都选：同样通过（宽容判对）
    engine.startPractice(poss1.point)
    engine.pickPos(poss1.pos)
    engine.togglePoint(poss1.point)
    engine.togglePoint(poss1.subPoints![0]!)
    const vm2 = engine.submitPoints()
    expect(vm2.practice!.question!.stage).toBe(3)
    expect(vm2.practice!.question!.steps[1].summary!.text).toBe(`考点：${poss1.point}（副：${poss1.subPoints![0]}）`)

    // 含未标注项「单复数（规则）」：拦在第 2 步、按项记账、出文字线索
    engine.startPractice(poss1.point)
    engine.pickPos(poss1.pos)
    engine.togglePoint(poss1.point)
    engine.togglePoint('单复数（规则）')
    const vm3 = engine.submitPoints()
    const q3 = vm3.practice!.question!
    expect(q3.stage).toBe(2)
    expect(q3.intercepts).toBe(1)
    expect(q3.steps[1].hint).toBe(poss1.pointHint)
  })
})

describe('考点显示序（开题洗牌，防「选第一个」猜对）', () => {
  it('选项恒为题库 pointOptions 的排列，且同题内跨命令稳定', () => {
    for (const seed of [3, 11, 88, 2027]) {
      const { engine } = enterWith(seed, SOLO_BANK)
      const rec = currentRecord(engine.startPractice(), SOLO_BANK)
      const first = engine.pickPos(rec.pos)
      const wrong1 = rec.pointOptions.find((o) => o !== rec.point)!
      const picks1 = first.practice!.question!.steps[1].picks!
      expect([...picks1.map((p) => p.label)].sort()).toEqual([...rec.pointOptions].sort())

      const wrong2 = rec.pointOptions.find((o) => o !== rec.point && o !== wrong1)!
      engine.togglePoint(wrong2)
      const picks2 = engine.submitPoints().practice!.question!.steps[1].picks!
      expect(picks2.map((p) => p.label)).toEqual(picks1.map((p) => p.label)) // 只在开题时洗一次
    }
  })

  it('正确考点不恒居首：多种子下显示位置会变化（题库存储序正确项全部居首）', () => {
    const positions = new Set<number>()
    for (const seed of [1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233]) {
      const { engine } = enterWith(seed, SOLO_BANK)
      const rec = currentRecord(engine.startPractice(), SOLO_BANK)
      const picks = engine.pickPos(rec.pos).practice!.question!.steps[1].picks!
      positions.add(picks.findIndex((p) => p.label === rec.point))
    }
    expect(positions.size).toBeGreaterThan(1)
  })
})
