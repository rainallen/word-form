import { describe, expect, it } from 'vitest'
import { createEngine } from '../src/engine'
import { SEED_BANK } from '../src/data'
import type { Bank } from '../src/data'
import { fixedClock, memoryStorage, seededRng } from './helpers/doubles'

// 02 票：题库校验器。被测接缝 = 引擎命令 validateBank()（题库经构造注入，默认种子题库）。
// 好数据全绿只是基线；校验器存在的意义由「人为注入坏数据 → 变红」的用例族证明
// （标注错误是本项目最大的数据风险，见 spec Further Notes）。

/** 种子题库深拷贝 + 人为破坏：模拟扩题/改题时的标注错误 */
function sabotagedBank(mutate: (bank: Bank) => void): Bank {
  const bank = structuredClone(SEED_BANK)
  mutate(bank)
  return bank
}

/** 在被破坏的题库上构造引擎并执行校验命令 */
function validateSabotaged(mutate: (bank: Bank) => void) {
  const engine = createEngine({
    storage: memoryStorage(),
    clock: fixedClock(0),
    rng: seededRng(1),
    bank: sabotagedBank(mutate),
  })
  return engine.validateBank()
}

/** 报告里的问题码清单（断言「某个守门检查确实拦住了这类坏数据」） */
const codes = (report: { issues: Array<{ code: string }> }) => report.issues.map((i) => i.code)

/** 按 id 定位题目：注入目标不依赖种子排序（12 号票扩到 50 题后会重排） */
const byId = (b: Bank, id: string) => b.questions.find((q) => q.id === id)!

describe('题库校验：种子数据全绿（基线）', () => {
  it('默认引擎用种子题库校验通过、零问题', () => {
    const engine = createEngine({
      storage: memoryStorage(),
      clock: fixedClock(0),
      rng: seededRng(7),
    })
    const report = engine.validateBank()
    expect(report.ok).toBe(true)
    expect(report.issues).toEqual([])
  })

  it('题库可经构造注入：种子题库的深拷贝同样全绿', () => {
    const report = validateSabotaged(() => {})
    expect(report.ok).toBe(true)
    expect(report.issues).toEqual([])
  })
})

describe('题库校验：范围树与速查表结构', () => {
  it('删掉一个叶子 → scope/leaf-count 变红（27 叶规格被破坏）', () => {
    const report = validateSabotaged((b) => {
      b.scope.find((g) => g.g === '名词')!.leaves.pop()
    })
    expect(report.ok).toBe(false)
    expect(codes(report)).toContain('scope/leaf-count')
  })

  it('多出规格外的组 → scope/unexpected-group', () => {
    const report = validateSabotaged((b) => {
      b.scope.push({ g: '连词', leaves: ['because'] })
    })
    expect(report.ok).toBe(false)
    expect(codes(report)).toContain('scope/unexpected-group')
  })

  it('缺少规格组 → scope/missing-group', () => {
    const report = validateSabotaged((b) => {
      b.scope = b.scope.filter((g) => g.g !== '副词') // 连带触发速查表组漂移等码，断言含目标码即可
    })
    expect(report.ok).toBe(false)
    expect(codes(report)).toContain('scope/missing-group')
  })

  it('叶子名重复 → scope/duplicate-leaf（point 必须唯一定位一个叶子）', () => {
    const report = validateSabotaged((b) => {
      const adverbs = b.scope.find((g) => g.g === '副词')!
      adverbs.leaves[1] = adverbs.leaves[0]
    })
    expect(report.ok).toBe(false)
    expect(codes(report)).toContain('scope/duplicate-leaf')
  })

  it('速查表组名与范围树组名漂移 → cheat/group-not-in-scope', () => {
    const report = validateSabotaged((b) => {
      b.cheat.find((c) => c.g === '副词')!.g = '副词组'
    })
    expect(report.ok).toBe(false)
    expect(codes(report)).toContain('cheat/group-not-in-scope')
  })
})

describe('题库校验：考点与速查引用（逐题）', () => {
  it('考点不在范围树叶子里 → question/point-not-leaf', () => {
    const report = validateSabotaged((b) => {
      byId(b, 'p1').point = '系动词接形容词' // 少个"后"，抽题会找不到考点
    })
    expect(report.ok).toBe(false)
    expect(codes(report)).toContain('question/point-not-leaf')
  })

  it('cheatRefs 指向不存在的速查表组 → question/cheatref-unknown-group', () => {
    const report = validateSabotaged((b) => {
      byId(b, 'p2').cheatRefs[0].g = '语法'
    })
    expect(report.ok).toBe(false)
    expect(codes(report)).toContain('question/cheatref-unknown-group')
  })

  it('cheatRefs 行号越界 → question/cheatref-row-out-of-range', () => {
    const report = validateSabotaged((b) => {
      byId(b, 'p1').cheatRefs[0].rows = [99]
    })
    expect(report.ok).toBe(false)
    expect(codes(report)).toContain('question/cheatref-row-out-of-range')
  })
})

describe('题库校验：wrong 映射与 pointOptions', () => {
  it('wrong 键与 answer 规范相等 → question/wrong-key-equals-answer（错误形不能就是答案）', () => {
    const report = validateSabotaged((b) => {
      byId(b, 'q1').wrong['Families'] = { type: '形式错', rule: '误标' } // canonical = families = answer
    })
    expect(report.ok).toBe(false)
    expect(codes(report)).toContain('question/wrong-key-equals-answer')
  })

  it('wrong 键规范形互相碰撞 → question/wrong-keys-collide（判分查表会歧义）', () => {
    const report = validateSabotaged((b) => {
      byId(b, 'q2').wrong['READ'] = { type: '形式错', rule: '误标' } // canonical = read，与既有键碰撞
    })
    expect(report.ok).toBe(false)
    expect(codes(report)).toContain('question/wrong-keys-collide')
  })

  it('wrong 键未存成规范形 → question/wrong-key-not-canonical（判分按规范形查表会漏）', () => {
    const report = validateSabotaged((b) => {
      byId(b, 'p2').wrong['Heavily'] = { type: '形式错', rule: '误标' }
    })
    expect(report.ok).toBe(false)
    expect(codes(report)).toContain('question/wrong-key-not-canonical')
  })

  it('answer 未存成规范形 → question/answer-not-canonical', () => {
    const report = validateSabotaged((b) => {
      byId(b, 'p2').answer = 'Heavily '
    })
    expect(report.ok).toBe(false)
    expect(codes(report)).toContain('question/answer-not-canonical')
  })

  it('pointOptions 缺正确考点 → question/pointoptions-missing-point', () => {
    const report = validateSabotaged((b) => {
      byId(b, 'p2').pointOptions = ['比较级', '最高级', '单复数（规则）', '不可数名词']
    })
    expect(report.ok).toBe(false)
    expect(codes(report)).toContain('question/pointoptions-missing-point')
  })

  it('pointOptions 出现重复选项 → question/pointoptions-duplicate', () => {
    const report = validateSabotaged((b) => {
      byId(b, 'p2').pointOptions = ['形容词变副词', '比较级', '比较级', '单复数（规则）']
    })
    expect(report.ok).toBe(false)
    expect(codes(report)).toContain('question/pointoptions-duplicate')
  })

  it('pointOptions 干扰项不是范围树叶子 → question/pointoptions-non-leaf（选项必须是真考点）', () => {
    const report = validateSabotaged((b) => {
      byId(b, 'p2').pointOptions = ['形容词变副词', '比较级', '最高级', '名词单复数']
    })
    expect(report.ok).toBe(false)
    expect(codes(report)).toContain('question/pointoptions-non-leaf')
  })

  it('pointOptions 不是 4 项 → question/pointoptions-size（正确考点 + 3 个干扰项）', () => {
    const report = validateSabotaged((b) => {
      byId(b, 'p2').pointOptions = ['形容词变副词', '比较级', '最高级']
    })
    expect(report.ok).toBe(false)
    expect(codes(report)).toContain('question/pointoptions-size')
  })
})

describe('题库校验：parts 拼回 / 图解 / 词性 / 杂项', () => {
  it('考点选错的线索被清空 → question/field-empty（pointHint 是选错时的唯一抓手）', () => {
    const report = validateSabotaged((b) => {
      byId(b, 'p1').pointHint = ''
    })
    expect(report.ok).toBe(false)
    expect(codes(report)).toContain('question/field-empty')
  })

  it('parts 拼不回 pre 文本 → question/parts-mismatch（着色句会与原句对不上）', () => {
    const report = validateSabotaged((b) => {
      byId(b, 'p1').pre = 'The flowers look '
    })
    expect(report.ok).toBe(false)
    expect(codes(report)).toContain('question/parts-mismatch')
  })

  it('parts 拼不回 post 文本 → question/parts-mismatch', () => {
    const report = validateSabotaged((b) => {
      byId(b, 'p2').post = ' last night'
    })
    expect(report.ok).toBe(false)
    expect(codes(report)).toContain('question/parts-mismatch')
  })

  it('parts 缺空格片段 → question/parts-blank-count（拦截卡靠它标注空格成分）', () => {
    const report = validateSabotaged((b) => {
      byId(b, 'p1').parts = byId(b, 'p1').parts.filter((p) => !('blank' in p))
    })
    expect(report.ok).toBe(false)
    expect(codes(report)).toContain('question/parts-blank-count')
  })

  it('非 hard 题带成分图解 → question/diagram-without-hard（图解仅图解档难题有）', () => {
    const report = validateSabotaged((b) => {
      byId(b, 'p2').diagram = structuredClone(byId(b, 'p1').diagram)
    })
    expect(report.ok).toBe(false)
    expect(codes(report)).toContain('question/diagram-without-hard')
  })

  it('hard 题缺成分图解 → question/hard-without-diagram（难题解析默认展开图解）', () => {
    const report = validateSabotaged((b) => {
      delete byId(b, 'p1').diagram
    })
    expect(report.ok).toBe(false)
    expect(codes(report)).toContain('question/hard-without-diagram')
  })

  it('词性不在六词性里 → question/pos-invalid', () => {
    const report = validateSabotaged((b) => {
      // 类型系统拦不住的坏数据（外部导入/手改 JSON），正是校验器的职责
      ;(byId(b, 'p1') as { pos: string }).pos = '介词'
    })
    expect(report.ok).toBe(false)
    expect(codes(report)).toContain('question/pos-invalid')
  })

  it('题目 id 重复 → question/dup-id（错题本/统计都以 id 记账）', () => {
    const report = validateSabotaged((b) => {
      byId(b, 'p2').id = byId(b, 'p1').id
    })
    expect(report.ok).toBe(false)
    expect(codes(report)).toContain('question/dup-id')
  })

  it('难度不合法 → question/difficulty-invalid（仅 基础/中考 两档，供 3:7 配比）', () => {
    const report = validateSabotaged((b) => {
      ;(byId(b, 'p1') as { difficulty: string }).difficulty = '困难'
    })
    expect(report.ok).toBe(false)
    expect(codes(report)).toContain('question/difficulty-invalid')
  })
})
