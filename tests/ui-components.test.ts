import { describe, expect, it } from 'vitest'
import {
  cheatBtnHtml,
  cheatFullHtml,
  cheatMiniHtml,
  cluesListHtml,
  diagramHtml,
  givenHtml,
  methodExampleHtml,
  partsLegendHtml,
  partsSentenceHtml,
  reviewDetailHtml,
} from '../src/ui/components'
import type { CheatGroup, Diagram, SentencePart } from '../src/data'
import type { QuizReviewRowVm } from '../src/engine'

/**
 * 05 票纯渲染函数测试：可复用讲解组件（全表浮层 / parts 着色 / 难题图解 / 相关条目 mini）。
 * 断言数据 → HTML 的映射本身（纯函数、零 DOM）；它们接进视图是 06/10/15 票，
 * 显隐等壳机制由 test:smoke 覆盖（CODING_STANDARDS 测试放置）。
 * 题材用独立小夹具，不依赖种子速查表内容（改数据不红）。
 */

const FIX_CHEAT: CheatGroup[] = [
  {
    g: '形容词',
    rows: [
      ['be / look / sound 后', '表语用形容词'],
      ['than', '比较级'],
      ['the +（in / of…）范围', '最高级'],
    ],
  },
  { g: '副词', rows: [['实义动词之后（修饰动作）', '用副词']] },
]

describe('全表渲染（cheatFullHtml）', () => {
  it('每个组一张卡：组名与全部行的线索、结论都出现', () => {
    const html = cheatFullHtml(FIX_CHEAT)
    for (const g of FIX_CHEAT) {
      expect(html).toContain(`<div class="cheat-g">${g.g}</div>`)
      for (const [clue, conclusion] of g.rows) {
        expect(html).toContain(clue)
        expect(html).toContain(conclusion)
      }
    }
  })

  it('全表永不出按题高亮 / 压暗（答题期间打开也只有全表）', () => {
    const html = cheatFullHtml(FIX_CHEAT)
    expect(html).not.toContain('class="hl"')
    expect(html).not.toContain('class="dim"')
    expect(html).not.toMatch(/<tr class=/)
  })

  it('行内容按文本转义（线索里的 < 不进标签层）', () => {
    const html = cheatFullHtml([{ g: '测试组', rows: [['a < b', 'x & y']] }])
    expect(html).toContain('a &lt; b')
    expect(html).toContain('x &amp; y')
    expect(html).not.toContain('a < b')
  })
})

describe('相关条目 mini（cheatMiniHtml）', () => {
  it('引用行高亮（hl）、同组其余行压暗（dim）；未引用的组整组不出现', () => {
    const html = cheatMiniHtml([{ g: '形容词', rows: [0] }], FIX_CHEAT)
    expect(html).toContain('<tr class="hl"><td>be / look / sound 后</td>')
    expect(html).toContain('<tr class="dim"><td>than</td>')
    expect(html).toContain('<tr class="dim"><td>the +（in / of…）范围</td>')
    expect(html).not.toContain('实义动词之后') // 副词组不在引用里
    expect(html).not.toContain('<div class="cheat-g">副词</div>')
  })

  it('多行引用各自 hl；多组引用各出一张卡', () => {
    const html = cheatMiniHtml(
      [
        { g: '形容词', rows: [0, 2] },
        { g: '副词', rows: [0] },
      ],
      FIX_CHEAT,
    )
    expect(html).toContain('<tr class="hl"><td>be / look / sound 后</td>')
    expect(html).toContain('<tr class="hl"><td>the +（in / of…）范围</td>')
    expect(html).toContain('<tr class="dim"><td>than</td>')
    expect(html).toContain('<div class="cheat-g">副词</div>')
  })

  it('组名带头部说明（默认本题相关·做完即解锁），说明可换（测验复盘换文案）', () => {
    const def = cheatMiniHtml([{ g: '副词', rows: [0] }], FIX_CHEAT)
    expect(def).toContain('本题相关')
    expect(def).toContain('做完该题即解锁')
    const custom = cheatMiniHtml([{ g: '副词', rows: [0] }], FIX_CHEAT, '交卷后按题解锁')
    expect(custom).toContain('交卷后按题解锁')
    expect(custom).not.toContain('本题相关')
  })

  it('引用了不存在的组：静默跳过（校验器是防线，渲染不炸）', () => {
    const html = cheatMiniHtml(
      [
        { g: '不存在的组', rows: [0] },
        { g: '副词', rows: [0] },
      ],
      FIX_CHEAT,
    )
    expect(html).toContain('cheat-mini')
    expect(html).toContain('副词')
    expect(html).not.toContain('不存在的组')
  })
})

/** p1 形状的成分夹具：主语 / 系动词 / 空格（表语位置）/ 状语 */
const FIX_PARTS: SentencePart[] = [
  { t: 'The flowers', c: 'subj', label: '主语' },
  { t: 'smell', c: 'pred', label: '系动词' },
  { t: '', blank: true, label: '表语位置' },
  { t: 'in the garden.', c: 'adv', label: '状语' },
]

describe('成分着色句（partsSentenceHtml）', () => {
  it('严格按 parts 出图：每个成分一段、角色类 + 成分下标', () => {
    const html = partsSentenceHtml(FIX_PARTS)
    expect(html).toContain('<span class="pc pc-subj">The flowers<i>主语</i></span>')
    expect(html).toContain('<span class="pc pc-pred">smell<i>系动词</i></span>')
    expect(html).toContain('<span class="pc pc-adv">in the garden.<i>状语</i></span>')
  })

  it('空格成分：pc-blank 类 + 空洞 + 成分标注（如「表语位置」）', () => {
    const html = partsSentenceHtml(FIX_PARTS)
    expect(html).toContain('pc-blank')
    expect(html).toContain('pc-hole')
    expect(html).toContain('<i>表语位置</i>')
  })

  it('空格带前置残余文本时一并标出（one of the best ____）', () => {
    const html = partsSentenceHtml([{ t: 'one of the best', blank: true, label: '表语位置' }])
    expect(html).toContain('one of the best')
    expect(html).toContain('pc-hole')
  })

  it('讲解形态（answer）填入空格；作答形态留空洞', () => {
    const answered = partsSentenceHtml(FIX_PARTS, { answer: 'sweet' })
    expect(answered).toContain('<b>sweet</b>')
    expect(answered).not.toContain('pc-hole')
    const blank = partsSentenceHtml(FIX_PARTS)
    expect(blank).toContain('pc-hole')
    expect(blank).not.toContain('<b>sweet</b>')
  })

  it('所给词随句尾给出（given 选项）', () => {
    const html = partsSentenceHtml(FIX_PARTS, { given: 'sweet' })
    expect(html).toContain('<span class="given">所给词 sweet（原形）</span>')
  })

  it('所给词胶囊独立导出（普通挖空句面与着色句共用的同一标记，06 票收拢）', () => {
    expect(givenHtml('sweet')).toBe('<span class="given">所给词 sweet（原形）</span>')
    expect(givenHtml('a & b')).toBe('<span class="given">所给词 a &amp; b（原形）</span>')
  })

  it('成分文本转义', () => {
    const html = partsSentenceHtml([{ t: 'a & b', c: 'subj', label: '主<x>语' }])
    expect(html).toContain('a &amp; b')
    expect(html).toContain('主&lt;x') // < 转义进实体（> 无标签语义，沿壳层 esc 既有口径）
    expect(html).not.toContain('<x')
  })
})

describe('成分图例（partsLegendHtml）', () => {
  it('只列本题出现的成分种类：未出现的角色不进图例', () => {
    const html = partsLegendHtml(FIX_PARTS) // subj / pred / blank / adv
    expect(html).toContain('主语')
    expect(html).toContain('谓语 / 系动词')
    expect(html).toContain('状语')
    expect(html).toContain('空格 · 表语位置')
    expect(html).not.toContain('宾语')
    expect(html).not.toContain('定语')
  })

  it('同角色多段只列一次；按首次出现排序', () => {
    const parts: SentencePart[] = [
      { t: 'Two', c: 'attrib', label: '数词定语' },
      { t: '', blank: true, label: '主语位置' },
      { t: 'live', c: 'pred', label: '谓语' },
      { t: 'here', c: 'adv', label: '地点状语' },
      { t: 'now', c: 'adv', label: '时间状语' },
    ]
    const html = partsLegendHtml(parts)
    expect(html.match(/<span>/g)).toHaveLength(4) // attrib / blank / pred / adv 各一次
    expect(html.indexOf('定语')).toBeLessThan(html.indexOf('空格'))
    expect(html.indexOf('空格')).toBeLessThan(html.indexOf('谓语 / 系动词'))
    expect(html.indexOf('谓语 / 系动词')).toBeLessThan(html.indexOf('状语'))
  })
})

/** 主系表图解夹具（p1） */
const FIX_DIAGRAM_SVC: Diagram = {
  subj: 'The flowers',
  link: 'smell',
  blank: 'sweet',
  blankLabel: '表语（形容词）',
  why: 'smell 是系动词，主系表结构的表语必须用形容词。',
}

/** 主谓宾图解夹具（q5 形状：无 link、有 obj） */
const FIX_DIAGRAM_SVO: Diagram = {
  subj: 'The children',
  blank: 'are playing',
  blankLabel: '谓语 · 进行时',
  obj: 'football',
  why: 'Look! 说明动作正在发生 → 谓语用现在进行时。',
}

describe('难题图解（diagramHtml）', () => {
  it('主系表：主语 / 系动词 / 空格各自着色 + 成分下标 + 图例 + 一句判定依据', () => {
    const html = diagramHtml(FIX_DIAGRAM_SVC)
    expect(html).toContain('<span class="dg-sub">The flowers<i>主语</i></span>')
    expect(html).toContain('<span class="dg-link">smell<i>系动词</i></span>')
    expect(html).toContain('<span class="dg-blank">sweet<i>表语（形容词）</i></span>')
    expect(html).toContain('dg-legend')
    expect(html).toContain('主语')
    expect(html).toContain('系动词')
    expect(html).toContain('表语（形容词）（空格）')
    expect(html).toContain('判定依据')
    expect(html).toContain(FIX_DIAGRAM_SVC.why)
  })

  it('主谓宾（无 link）：不出系动词段与图例项；宾语着色出现', () => {
    const html = diagramHtml(FIX_DIAGRAM_SVO)
    expect(html).not.toContain('dg-link')
    expect(html).not.toContain('系动词')
    expect(html).toContain('<span class="dg-obj">football<i>宾语</i></span>')
    expect(html).toContain('宾语')
    expect(html).toContain('谓语 · 进行时（空格）')
  })

  it('标题可换（06 解析 / 15 方法页各自措辞），默认「难题讲解默认展开」', () => {
    expect(diagramHtml(FIX_DIAGRAM_SVC)).toContain('难题讲解默认展开')
    expect(diagramHtml(FIX_DIAGRAM_SVC, { title: '成分图解 · 空格位置高亮' })).toContain('成分图解 · 空格位置高亮')
  })
})

/* ---- 测验复盘行讲解（10 票；CODING_STANDARDS：纯渲染函数直测） ---- */

/** 复盘行夹具（讲解渲染只吃行上字段；形式对比的作答/正确取自行） */
function reviewRow(detail: QuizReviewRowVm['detail']): QuizReviewRowVm {
  return {
    no: 3,
    pre: 'Tom is ',
    post: ' than his brother.',
    given: 'tall',
    raw: 'more tall',
    answer: 'taller',
    correct: false,
    verdict: '✗ 错',
    errTag: null,
    expanded: true,
    chevLabel: '▴ 收起',
    detail,
  }
}

describe('复盘行讲解（reviewDetailHtml）', () => {
  it('full：线索清单 → 考点标签 → 形式对比（作答划线 → 正确）+ 错因点名 → 图解 → 相关速查 mini', () => {
    const html = reviewDetailHtml(
      reviewRow({
        kind: 'full',
        point: '比较级',
        clues: ['than 是比较级的信号词', 'tall 是单音节词 → 直接加 -er'],
        wrong: { type: '形式错', text: '形式错 · tall 是单音节词，比较级直接加 -er' },
        diagram: FIX_DIAGRAM_SVC,
        cheatRefs: [{ g: '形容词', rows: [1] }],
      }),
      FIX_CHEAT,
      '本题相关 · 交卷后按卷解锁',
    )
    expect(html).toContain('<ul class="clues"><li data-n="1">than 是比较级的信号词</li>')
    expect(html).toContain('<span class="tag kp">比较级</span>')
    expect(html).toContain('做题时藏、讲解时留')
    expect(html).toContain('<span class="no">more tall</span> → <span class="yes">taller</span>')
    expect(html).toContain('形式错 · tall 是单音节词，比较级直接加 -er')
    expect(html).toContain('dg-sentence') // hard 题图解
    expect(html).toContain('本题相关 · 交卷后按卷解锁') // mini 提示行文案由引擎给
    expect(html).toContain('<tr class="hl"><td>than</td>') // 引用行高亮
  })

  it('full 无图解（easy 题）：不出图解；错因全文照排（不截断）', () => {
    const html = reviewDetailHtml(
      reviewRow({
        kind: 'full',
        point: '比较级',
        clues: ['唯一线索'],
        wrong: { type: '拼写错', text: '拼写错 · 变 y 为 i' },
        diagram: null,
        cheatRefs: [],
      }),
      FIX_CHEAT,
      'note',
    )
    expect(html).not.toContain('dg-')
    expect(html).toContain('拼写错 · 变 y 为 i')
  })

  it('simple：考点 + 首条线索 + mini；不出线索清单 / 形式对比 / 图解', () => {
    const html = reviewDetailHtml(
      reviewRow({
        kind: 'simple',
        point: '比较级',
        clue: 'than 是比较级的信号词',
        cheatRefs: [{ g: '副词', rows: [0] }],
      }),
      FIX_CHEAT,
      '本题相关 · 交卷后按卷解锁',
    )
    expect(html).toContain('<span class="tag kp">比较级</span>')
    expect(html).toContain('than 是比较级的信号词')
    expect(html).toContain('cheat-mini')
    expect(html).not.toContain('<ul class="clues">')
    expect(html).not.toContain('wform')
    expect(html).not.toContain('diagram')
  })

  it('文本转义：错因与线索里的 < 不进标签层', () => {
    const html = reviewDetailHtml(
      reviewRow({
        kind: 'full',
        point: '比较级',
        clues: ['a < b'],
        wrong: { type: '形式错', text: '形式错 · x & y' },
        diagram: null,
        cheatRefs: [],
      }),
      FIX_CHEAT,
      'note',
    )
    expect(html).toContain('a &lt; b')
    expect(html).toContain('x &amp; y')
    expect(html).not.toContain('a < b')
  })
})

describe('讲解组装件（练习解析与测验复盘共用）', () => {
  it('线索清单：编号从 1 起、逐条转义', () => {
    expect(cluesListHtml(['一', '二'])).toBe('<ul class="clues"><li data-n="1">一</li><li data-n="2">二</li></ul>')
    expect(cluesListHtml(['a < b'])).not.toContain('a < b')
  })

  it('速查入口按钮：data-cheat 行为钩子 + 文案可换（两处措辞不同）', () => {
    expect(cheatBtnHtml('打开速查表（全表）')).toBe(
      '<button type="button" class="btn" data-cheat>打开速查表（全表）</button>',
    )
    expect(cheatBtnHtml('打开速查表（交卷后解锁）')).toContain('交卷后解锁')
  })
})

describe('方法页例题（methodExampleHtml，15 票）', () => {
  const html = methodExampleHtml()

  it('着色句走 parts 渲染（与练习拦截卡同一条路径）：主语 / 系动词 / 空格表语位置 / 状语齐', () => {
    expect(html).toContain('The music')
    expect(html).toContain('sounds')
    expect(html).toContain('pc pc-subj')
    expect(html).toContain('pc pc-pred')
    expect(html).toContain('pc-blank') // 空格着色块——拦截卡同形态
    expect(html).toContain('表语位置') // 空格充当的成分
    expect(html).toContain('状语')
    expect(html).toContain('in the hall.')
  })

  it('讲解形态：空格填正确形式 beautiful、附所给词胶囊 beautifully', () => {
    expect(html).toContain('<b>beautiful</b>')
    expect(html).toContain('beautifully（原形）')
  })

  it('三步走查齐：判词性 / 定考点 / 定形式 各一条 demo-step', () => {
    expect(html).toMatch(/<li data-n="判词性">/)
    expect(html).toMatch(/<li data-n="定考点">/)
    expect(html).toMatch(/<li data-n="定形式">/)
  })

  it('判定依据说完整推理链，并点名练习拦截卡就是这张图的形态', () => {
    expect(html).toContain('判定依据')
    expect(html).toContain('系动词')
    expect(html).toContain('拦截卡')
  })
})
