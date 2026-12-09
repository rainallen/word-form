import { describe, expect, it } from 'vitest'
import { createEngine } from '../src/engine'
import { POS, SEED_BANK, TILE_SETS } from '../src/data'
import type { Bank, Pos } from '../src/data'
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

describe('题库校验：bank 级内容断言（12 票）', () => {
  it('题库不是 50 题 → bank/size（spec：题库 50 题的内容承诺）', () => {
    const report = validateSabotaged((b) => {
      b.questions.pop()
    })
    expect(report.ok).toBe(false)
    expect(codes(report)).toContain('bank/size')
  })

  it('某叶子考点没有任何题目 → bank/coverage（27 叶全覆盖）', () => {
    const report = validateSabotaged((b) => {
      b.questions = b.questions.filter((q) => q.point !== '不可数名词')
    })
    expect(codes(report)).toContain('bank/coverage')
  })

  it('基础:中考 配比超出 3:7 容差 → bank/ratio', () => {
    const report = validateSabotaged((b) => {
      b.questions.forEach((q) => (q.difficulty = '中考'))
    })
    expect(codes(report)).toContain('bank/ratio')
  })

  it('icptWhy 说出词性结论 → question/icpt-conclusion（判定依据只说到成分位置为止）', () => {
    const report = validateSabotaged((b) => {
      byId(b, 'p1').icptWhy = '空格在系动词后面，要用形容词作表语。'
    })
    expect(codes(report)).toContain('question/icpt-conclusion')
  })

  it('icptWhy 不以问句收尾 → question/icpt-form（最后一跳留给学生）', () => {
    const report = validateSabotaged((b) => {
      byId(b, 'p2').icptWhy = '空格修饰动词 rained，充当状语。'
    })
    expect(codes(report)).toContain('question/icpt-form')
  })

  it('variantGroup 非正整数 → question/variant-group-invalid（同考点变式组号）', () => {
    const report = validateSabotaged((b) => {
      byId(b, 'p3').variantGroup = 0
    })
    expect(codes(report)).toContain('question/variant-group-invalid')
  })

  it('同一变式组混入不同考点 → question/variant-group-mismatch（变式组 = 同考点变式）', () => {
    const report = validateSabotaged((b) => {
      byId(b, 'q1').variantGroup = 2 // 组 2 是比较级组；q1 是单复数（规则）
    })
    expect(codes(report)).toContain('question/variant-group-mismatch')
  })
})

describe('题库校验：副考点标注（01 票：仅产出交叉）', () => {
  it('poss1 真标注过校验（child → children\'s = 不规则复数 × 所有格 的产出交叉）', () => {
    const report = validateSabotaged((b) => {
      byId(b, 'poss1').subPoints = ['单复数（不规则）']
    })
    expect(report.ok).toBe(true)
    expect(report.issues).toEqual([])
  })

  it('q1 标「单复数（不规则）」拒（families 的 -es 来自主考点自身变化，无残留）', () => {
    const report = validateSabotaged((b) => {
      byId(b, 'q1').subPoints = ['单复数（不规则）']
    })
    expect(report.ok).toBe(false)
    expect(codes(report)).toContain('question/subpoint-not-crossing')
  })

  it('sup2 标「单复数（规则）」拒（结构交叉冒充：festivals 复数在句面，空格只产出 happiest）', () => {
    const report = validateSabotaged((b) => {
      byId(b, 'sup2').subPoints = ['单复数（规则）']
    })
    expect(report.ok).toBe(false)
    expect(codes(report)).toContain('question/subpoint-not-crossing')
  })

  it('ap2 标「单复数（规则）」拒（twins 复数是给定的，undo{主} 即还原）', () => {
    const report = validateSabotaged((b) => {
      byId(b, 'ap2').subPoints = ['单复数（规则）']
    })
    expect(report.ok).toBe(false)
    expect(codes(report)).toContain('question/subpoint-not-crossing')
  })

  it('副考点不在 pointOptions → question/subpoint-not-in-options', () => {
    const report = validateSabotaged((b) => {
      byId(b, 'q1').subPoints = ['比较级']
    })
    expect(report.ok).toBe(false)
    expect(codes(report)).toContain('question/subpoint-not-in-options')
  })

  it('副考点等于主考点 → question/subpoint-equals-point', () => {
    const report = validateSabotaged((b) => {
      byId(b, 'q1').subPoints = ['单复数（规则）']
    })
    expect(report.ok).toBe(false)
    expect(codes(report)).toContain('question/subpoint-equals-point')
  })

  it('副考点彼此重复 → question/subpoint-duplicate', () => {
    const report = validateSabotaged((b) => {
      byId(b, 'poss1').subPoints = ['单复数（规则）', '单复数（规则）']
    })
    expect(report.ok).toBe(false)
    expect(codes(report)).toContain('question/subpoint-duplicate')
  })

  it('主考点无变化签名表条目 → question/change-signature-missing（从严拒标，扩表按需）', () => {
    const report = validateSabotaged((b) => {
      byId(b, 'q2').subPoints = ['表目的 to do']
    })
    expect(report.ok).toBe(false)
    expect(codes(report)).toContain('question/change-signature-missing')
  })
})

// 直测数据承诺、而非只依赖上面的校验器断言：若 BANK_SIZE 误写成 49、或配比容差被放宽，
// 守门用例与基线仍会全绿——这两条是内容承诺的独立锚点（02 票族只证明了守门存在）。
describe('题库内容承诺（12 票：50 题 / 27 叶全覆盖 / 3:7 配比）', () => {
  it('恰 50 题，基础 15 题、中考 35 题（3:7）', () => {
    expect(SEED_BANK.questions.length).toBe(50)
    const basics = SEED_BANK.questions.filter((q) => q.difficulty === '基础').length
    expect(basics).toBe(15)
  })

  it('27 个叶子考点全部有题', () => {
    const leaves = SEED_BANK.scope.flatMap((g) => g.leaves)
    expect(leaves).toHaveLength(27)
    const covered = new Set(SEED_BANK.questions.map((q) => q.point))
    expect(leaves.filter((leaf) => !covered.has(leaf))).toEqual([])
  })

  it('副考点仅 poss1 一题标注（唯一产出交叉：children\'s = 不规则复数 × 所有格）', () => {
    const annotated = SEED_BANK.questions.filter((q) => q.subPoints !== undefined)
    expect(annotated.map((q) => q.id)).toEqual(['poss1'])
    expect(annotated[0]!.subPoints).toEqual(['单复数（不规则）'])
  })
})

// ---- 03 票：点选块集合 ----
// 集合按所给词词性分组、固定全量：不读题面特征、不读学生历史——防泄底由结构保证
// （模块级纯常量、零参数，与题库/档案数据无 import 关系），本块锚定数据形状。
describe('点选块集合（03 票：按词性分组的静态全量）', () => {
  const texts = (pos: Pos) => TILE_SETS[pos].map((t) => t.text)

  it('六个词性各有一份块集合（键集与六词性完全一致）', () => {
    expect(Object.keys(TILE_SETS).sort()).toEqual([...POS].sort())
  })

  it('形容词与副词引用同一份数组（共用集合单源，壳与引擎只消费不复制）', () => {
    expect(TILE_SETS['形容词']).toBe(TILE_SETS['副词'])
  })

  it('动词集合含锁定的功能词与词缀块，及否定前缀 dis-', () => {
    expect(texts('动词')).toEqual(
      expect.arrayContaining(['-s', '-es', '-ed', '-ing', 'to', 'is', 'am', 'are', 'was', 'were', 'dis-']),
    )
  })

  it('名词集合含 -s / -es / -ies（去尾变 y）与两式所有格、of 结构块', () => {
    expect(texts('名词')).toEqual(expect.arrayContaining(['-s', '-es', '-ies', "'s", "'", 'of']))
  })

  it('形容词/副词集合含锁定的词缀与程度功能词', () => {
    expect(texts('形容词')).toEqual(
      expect.arrayContaining(['-er', '-est', '-ly', 'more', 'most', 'un-', 'im-', 'dis-']),
    )
  })

  it('代词集合是人称代词全表：题库全部代词答案都是集合里的整词块', () => {
    const answers = SEED_BANK.questions.filter((q) => q.pos === '代词').map((q) => q.answer)
    expect(answers.length).toBeGreaterThan(0)
    for (const a of answers) expect(texts('代词')).toContain(a)
  })

  it('数词集合含序数词整词块：题库全部数词答案都在集合里', () => {
    const answers = SEED_BANK.questions.filter((q) => q.pos === '数词').map((q) => q.answer)
    expect(answers.length).toBeGreaterThan(0)
    for (const a of answers) expect(texts('数词')).toContain(a)
  })
})

// ---- 03 票：点选块「可拼出」断言（坏题注入族，沿用 02 票纪律） ----
// 全部 50 题答案（含多词答案 are playing / to catch）可由所给词 + 所属词性集合的块拼出，
// 这一基线由上面的「种子数据全绿」两用例承载；本族证明拼不出的坏题确实被拒。
describe('题库校验：点选块「可拼出」断言（03 票）', () => {
  it('答案无法由所给词 + 词性块集合拼出 → question/answer-unbuildable', () => {
    const report = validateSabotaged((b) => {
      byId(b, 'p2').answer = 'xyz' // 副词集合拼不出的串
    })
    expect(report.ok).toBe(false)
    expect(codes(report)).toContain('question/answer-unbuildable')
  })

  it('块集合按词性把关：动词题拼 un- 前缀被拒（un- 只在形容词/副词集合里）', () => {
    const report = validateSabotaged((b) => {
      byId(b, 'neg1').answer = 'unagree'
    })
    expect(report.ok).toBe(false)
    expect(codes(report)).toContain('question/answer-unbuildable')
  })

  it('数词靠序数词整词块把关：nineth 不是集合里的块 → 拒（连带 wrong 键与 answer 相等）', () => {
    const report = validateSabotaged((b) => {
      byId(b, 'q3').answer = 'nineth'
    })
    expect(codes(report)).toContain('question/answer-unbuildable')
  })

  it('动词 -es 含变 y 为 i 通路：study → studies 这类合法未来题不误拒（code-review 修复）', () => {
    const report = validateSabotaged((b) => {
      byId(b, 'tri2').given = 'study'
      byId(b, 'tri2').answer = 'studies'
    })
    expect(codes(report)).not.toContain('question/answer-unbuildable')
  })
})
