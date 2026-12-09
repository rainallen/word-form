import { describe, expect, it } from 'vitest'
import { memoryStorage, seededRng } from './helpers/doubles'
import { createEngine } from '../src/engine'
import type { Engine } from '../src/engine'
import { SEED_BANK } from '../src/data'
import type { Bank, QuestionRecord } from '../src/data'
import type { Clock, Rng } from '../src/engine/types'
import type { MemoryStorage } from './helpers/doubles'

/**
 * 05 票引擎接缝测试：题库 JSON 导出（注释模板 + schemaVersion）。
 * 只看命令返回的 vm 与注入 storage 的副作用：导出的是「当前生效的题库」（注入哪个出哪个）、
 * 文件带 schemaVersion 外壳与逐字段注释模板、副考点字段（01 票 schema）原样在位、
 * 文件名含日期沿备份命名习惯、题库导出不触碰「上次备份时间」（备份语义不变）。
 */

/** 本地日历日的第 0 天 09:00（与 report.test 同口径：时区不影响日期文案） */
const DAY0 = new Date(2026, 11, 6, 9, 0, 0).getTime()

function makeEngine(storage: MemoryStorage, bank: Bank | undefined, clock: Clock): Engine {
  const rng: Rng = seededRng(20261209)
  return createEngine(bank === undefined ? { storage, clock, rng } : { storage, clock, rng, bank })
}

/** 已进入档案（p1 · 小林）的引擎 + storage */
function entered(bank?: Bank, clock: Clock = { now: () => DAY0 }): { engine: Engine; storage: MemoryStorage } {
  const storage = memoryStorage()
  const engine = makeEngine(storage, bank, clock)
  engine.openApp()
  engine.createProfile({ name: '小林', av: 0 })
  engine.selectProfile('p1')
  return { engine, storage }
}

describe('导出题库 JSON：结构完整', () => {
  it('完整题库 + schemaVersion + 副考点字段在位（导出的是当前生效的种子题库）', () => {
    const { engine } = entered()
    const vm = engine.exportBank()
    expect(vm.ok).toBe(true)
    expect(vm.file!.kind).toBe('json')
    const doc = JSON.parse(vm.file!.content) as {
      schemaVersion: number
      data: { questions: QuestionRecord[]; cheat: Bank['cheat']; scope: Bank['scope'] }
    }
    expect(doc.schemaVersion).toBe(1)
    // 题库本体三段原样导出：题目 / 速查表 / 范围树（与校验器一体校验的同一份）
    expect(doc.data).toEqual({ questions: SEED_BANK.questions, cheat: SEED_BANK.cheat, scope: SEED_BANK.scope })
    expect(doc.data.questions).toHaveLength(SEED_BANK.questions.length)
    // 副考点字段（01 票 schema）：poss1 唯一标注，原样携带
    const poss1 = doc.data.questions.find((q) => q.id === 'poss1')!
    expect(poss1.subPoints).toEqual(['单复数（不规则）'])
    expect(doc.data.questions.filter((q) => q.subPoints !== undefined)).toHaveLength(1)
  })

  it('文件名含日期、沿备份命名习惯；题库不属档案，无档案名段', () => {
    const { engine } = entered(undefined, { now: () => new Date(2026, 11, 9, 23, 30).getTime() })
    const vm = engine.exportBank()
    expect(vm.file!.filename).toBe('题库-2026-12-09.json')
  })

  it('导出的是注入的当前生效题库，不是写死的种子题库', () => {
    const custom: Bank = {
      questions: [
        {
          id: 'x1',
          pre: 'X1 ',
          post: ' end.',
          given: 'xx',
          pos: '名词',
          point: '单复数（规则）',
          subPoints: ['比较级'],
          pointOptions: ['单复数（规则）', '比较级', '最高级', '不可数名词'],
          pointHint: 'HINT',
          icptWhy: 'WHY',
          answer: 'xxs',
          wrong: {},
          clues: [],
          cheatRefs: [],
          parts: [],
          hard: false,
          difficulty: '基础',
        },
      ],
      cheat: [],
      scope: [{ g: '名词', leaves: ['单复数（规则）'] }],
    }
    const { engine } = entered(custom)
    const doc = JSON.parse(engine.exportBank().file!.content) as { data: Bank }
    expect(doc.data).toEqual(custom) // 注入哪个题库出哪个（含副考点字段原样携带）
  })
})

/** QuestionRecord 的全部字段（独立于实现的清单：模板缺字段 = 测试红） */
const FIELDS = [
  'id',
  'pre',
  'post',
  'given',
  'pos',
  'point',
  'subPoints',
  'pointOptions',
  'pointHint',
  'icptWhy',
  'answer',
  'wrong',
  'clues',
  'cheatRefs',
  'parts',
  'diagram',
  'hard',
  'difficulty',
  'variantGroup',
] as const

describe('注释模板：在文件里改题的人无需读源码', () => {
  it('模板逐字段在位且各带 // 注释——每个题字段（含三个可省字段）都有一句说明', () => {
    const { engine } = entered()
    const doc = JSON.parse(engine.exportBank().file!.content) as Record<string, unknown>
    const template = doc.template as Record<string, unknown>
    for (const f of FIELDS) {
      expect(template[f], `字段 ${f} 应在模板里（可省字段也须示例）`).not.toBeUndefined()
      expect(typeof template[`//${f}`], `字段 ${f} 应带 // 注释`).toBe('string')
    }
    // 注释键与字段一一对应：不缺注、不写没头没尾的注
    expect(Object.keys(template).filter((k) => k.startsWith('//')).sort()).toEqual(
      [...FIELDS].map((f) => `//${f}`).sort(),
    )
    // 数据段干净：模板与注释都不进 data（06 票导入按三段一体校验）
    expect(Object.keys(doc.data as object).sort()).toEqual(['cheat', 'questions', 'scope'])
  })

  it('文件头有整体说明注释（怎么改、注释键可删可留）', () => {
    const { engine } = entered()
    const doc = JSON.parse(engine.exportBank().file!.content) as Record<string, unknown>
    expect(typeof doc['//']).toBe('string')
    expect((doc['//'] as string)).toContain('questions')
    expect(typeof doc['//template']).toBe('string')
  })
})

describe('导出题库的守卫与备份语义', () => {
  it('未进入档案：拒绝导出题库（与备份 / 报告导出同纪律）', () => {
    const storage = memoryStorage()
    const engine = makeEngine(storage, undefined, { now: () => DAY0 })
    engine.openApp()
    const vm = engine.exportBank()
    expect(vm.ok).toBe(false)
    expect(vm.file).toBeNull()
    expect(vm.notice).toContain('档案')
  })

  it('导出题库不是备份：不写「上次备份时间」，备份提醒文案不动', () => {
    const { engine, storage } = entered()
    const vm = engine.exportBank()
    expect(vm.ok).toBe(true)
    expect(storage.get('wt.p1.backup')).toBeNull() // 备份元数据键不落盘
    expect(vm.report!.backup.lastLabel).toContain('还没备份过') // 提醒仍按未备份呈现
  })
})
