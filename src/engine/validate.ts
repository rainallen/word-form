import type { Bank, QuestionRecord, SurfaceChange } from '../data/types'
import { POS } from '../data/pos'
import { POINT_CHANGES } from '../data/point-changes'
import { canonicalForm } from './normalize'
import { assemblableByTiles } from './tilebuild'

/** 一条校验问题：码（机器可读，测试/工具用）+ 人读信息 + 涉及题目 */
export interface BankIssue {
  code: string
  message: string
  questionId?: string
}

/** 校验报告：ok = 零问题；issues 是视图模型，UI/CLI 可直接呈现 */
export interface BankValidationReport {
  ok: boolean
  issues: BankIssue[]
}

/** 范围树结构规格（spec 数据模型）：9 组 27 叶，各组叶子数锁定 */
const SCOPE_SHAPE: Record<string, number> = {
  形容词: 4,
  副词: 2,
  名词: 4,
  动词: 4,
  代词: 4,
  数词: 2,
  所有格: 2,
  否定前缀: 2,
  非谓语: 3,
}

/** bank 级内容承诺（spec 数据模型 / 12 票）：50 题、基础:中考 ≈ 3:7 */
const BANK_SIZE = 50
const RATIO_TARGET = 0.3 // 基础:中考 = 3:7
const RATIO_TOLERANCE = 0.06 // 按占比给、不随题量缩放（50 题时相当于 ±3 题）

/**
 * icptWhy 词性结论越界检测：「填/用/选 + 六词性」直接说出了该填什么词性。
 * 描述句中已有成分（系动词 / 谓语动词 / 数词 Two…）不算越界——它们说的是别的词。
 */
const ICPT_CONCLUSION_RE = /(填|用|选)(形容词|副词|名词|动词|代词|数词)/

/** 变化签名表按叶子索引（数据声明，消费侧一次构建；03 票「可拼出」断言复用同表） */
const changeByLeaf = new Map(POINT_CHANGES.map((e) => [e.leaf, e.changes]))

/** 施加一步表层变化；声明不适用（词尾不匹配 / 词干不在对照表）返回 null */
function applyChange(form: string, change: SurfaceChange): string | null {
  if ('keep' in change) return form
  if ('word' in change) return `${change.word} ${form}`
  if ('stem' in change) return change.stem[form] ?? null
  if ('drop' in change) {
    return form.endsWith(change.drop) ? form.slice(0, -change.drop.length) + change.add : null
  }
  return form + change.add
}

/** given 施加一组考点变化能产出的全部表层形式（任意施加顺序、每叶子任选一条声明） */
function producibleForms(given: string, leaves: string[]): Set<string> {
  const results = new Set<string>()
  const walk = (form: string, remaining: string[]) => {
    if (remaining.length === 0) {
      results.add(form)
      return
    }
    remaining.forEach((leaf, i) => {
      for (const change of changeByLeaf.get(leaf) ?? []) {
        const next = applyChange(form, change)
        if (next !== null) walk(next, remaining.filter((_, j) => j !== i))
      }
    })
  }
  walk(canonicalForm(given), leaves)
  return results
}

/**
 * 题库校验器（02 票）：后续扩题（12 号票）与一切抽题逻辑的守门员。
 * 校验范围树/速查表结构与逐题标注（point、pointOptions、wrong、cheatRefs、parts、
 * diagram、pos、difficulty、id；01 票起含 subPoints 的仅产出交叉口径）。
 * 坏数据的用例族见 tests/bank-validate.test.ts。
 */
export function validateBank(bank: Bank): BankValidationReport {
  const issues: BankIssue[] = []
  const push = (code: string, message: string, questionId?: string) =>
    issues.push({ code, message, questionId })

  // ---- 范围树结构：9 组 27 叶、叶子名全局唯一（题目 point 靠叶子名唯一定位） ----
  const expected = new Map(Object.entries(SCOPE_SHAPE))
  const leafOwner = new Map<string, string>() // 叶子名 → 组名
  for (const group of bank.scope) {
    const want = expected.get(group.g)
    if (want === undefined) {
      push('scope/unexpected-group', `范围树出现规格外的组："${group.g}"`)
    } else {
      if (group.leaves.length !== want) {
        push('scope/leaf-count', `范围树组 "${group.g}" 应有 ${want} 个叶子，实际 ${group.leaves.length} 个`)
      }
      expected.delete(group.g)
    }
    for (const leaf of group.leaves) {
      if (leafOwner.has(leaf)) push('scope/duplicate-leaf', `叶子考点 "${leaf}" 在多个组里重复出现`)
      else leafOwner.set(leaf, group.g)
    }
  }
  for (const missing of expected.keys()) push('scope/missing-group', `范围树缺少规格组 "${missing}"`)

  // ---- 速查表结构：组名与范围树组名同一套、组内有行、行内线索与结论非空 ----
  const scopeGroups = new Set(bank.scope.map((g) => g.g))
  const cheatGroupRows = new Map<string, number>() // 组名 → 行数（cheatRefs 行号上界）
  for (const cg of bank.cheat) {
    if (!scopeGroups.has(cg.g)) {
      push('cheat/group-not-in-scope', `速查表组 "${cg.g}" 不在范围树组名里（两套分组发生漂移）`)
    }
    cheatGroupRows.set(cg.g, cg.rows.length)
    if (cg.rows.length === 0) push('cheat/empty-rows', `速查表组 "${cg.g}" 没有任何行`)
    cg.rows.forEach((row, i) => {
      if (!row[0]?.trim() || !row[1]?.trim()) {
        push('cheat/empty-row', `速查表组 "${cg.g}" 第 ${i} 行的线索或结论为空`)
      }
    })
  }

  // ---- 逐题校验 ----
  const seenIds = new Set<string>()
  const variantPoint = new Map<number, string>() // 变式组号 → 组内已见的考点
  for (const q of bank.questions) {
    if (seenIds.has(q.id)) push('question/dup-id', `题目 id 重复："${q.id}"`, q.id)
    seenIds.add(q.id)
    validateQuestion(q, { push, leafOwner, cheatGroupRows })
    // 变式组（预留字段）：同组必须同考点——待重做的「变式优先」靠它换题不换考点
    if (q.variantGroup !== undefined) {
      if (!Number.isInteger(q.variantGroup) || q.variantGroup < 1) {
        push(
          'question/variant-group-invalid',
          `variantGroup "${q.variantGroup}" 应为正整数（同考点变式组号）`,
          q.id,
        )
      } else {
        const known = variantPoint.get(q.variantGroup)
        if (known === undefined) variantPoint.set(q.variantGroup, q.point)
        else if (known !== q.point) {
          push(
            'question/variant-group-mismatch',
            `变式组 ${q.variantGroup} 混入了不同考点："${known}" 与 "${q.point}"`,
            q.id,
          )
        }
      }
    }
  }

  // ---- bank 级内容承诺（12 票）：规模、27 叶全覆盖、基础:中考 ≈ 3:7 ----
  if (bank.questions.length !== BANK_SIZE) {
    push('bank/size', `题库应为 ${BANK_SIZE} 题（spec 内容承诺），实际 ${bank.questions.length} 题`)
  }
  const covered = new Set(bank.questions.map((q) => q.point))
  for (const [leaf, group] of leafOwner) {
    if (!covered.has(leaf)) push('bank/coverage', `叶子考点 "${leaf}"（${group}组）没有任何题目覆盖`)
  }
  if (bank.questions.length > 0) {
    const basics = bank.questions.filter((q) => q.difficulty === '基础').length
    const ratio = basics / bank.questions.length
    if (Math.abs(ratio - RATIO_TARGET) > RATIO_TOLERANCE) {
      push(
        'bank/ratio',
        `基础:中考 配比应 ≈ 3:7（容差 ±${RATIO_TOLERANCE}），实际 基础 ${basics} / 共 ${bank.questions.length}`,
      )
    }
  }

  return { ok: issues.length === 0, issues }
}

/** 逐题校验的上下文：结构检查产出的叶子全集与速查表行数 */
interface QuestionCtx {
  push: (code: string, message: string, questionId?: string) => void
  leafOwner: Map<string, string>
  cheatGroupRows: Map<string, number>
}

function validateQuestion(q: QuestionRecord, ctx: QuestionCtx): void {
  const { push, leafOwner, cheatGroupRows } = ctx
  const at = (code: string, message: string) => push(code, message, q.id)

  // 必填字段非空（标注错误最常见的形态：整段忘写）
  const emptyFields = (['id', 'pre', 'post', 'given', 'answer', 'point', 'pointHint', 'icptWhy'] as const)
    .filter((f) => !String(q[f] ?? '').trim())
    .join('、')
  if (emptyFields) at('question/field-empty', `必填字段为空：${emptyFields}`)
  if (!q.clues || q.clues.length === 0 || q.clues.some((c) => !c.trim())) {
    at('question/field-empty', '解析线索清单（clues）为空或含空条目')
  }

  // 词性 ∈ 六词性
  if (!POS.includes(q.pos)) at('question/pos-invalid', `词性 "${q.pos}" 不在六词性（${POS.join(' / ')}）里`)

  // 点选块「可拼出」断言（03 票）：答案必须能由所给词 + 所属词性集合的块拼出——
  // 新词形进了题却不在集合（如将来加 -ies 题）在这里被机械拦截，不等到拼装区当场翻车
  if (POS.includes(q.pos) && q.given.trim() && q.answer.trim() && !assemblableByTiles(q.given, q.answer, q.pos)) {
    at(
      'question/answer-unbuildable',
      `answer "${q.answer}" 无法由所给词 "${q.given}" + ${q.pos}词性的点选块集合拼出（块集合与题库演进脱节）`,
    )
  }

  // 考点 = 范围树叶子
  if (!leafOwner.has(q.point)) at('question/point-not-leaf', `考点 "${q.point}" 不是范围树叶子`)

  // pointOptions：恰含正确考点 + 3 个互异干扰项（均为真实叶子——学生看到的选项必须是真考点）
  const opts = q.pointOptions ?? []
  if (opts.length !== 4) {
    at('question/pointoptions-size', `pointOptions 应为 4 项（正确考点 + 3 个干扰项），实际 ${opts.length} 项`)
  }
  if (!opts.includes(q.point)) {
    at('question/pointoptions-missing-point', `pointOptions 不含正确考点 "${q.point}"`)
  }
  if (new Set(opts).size !== opts.length) {
    at('question/pointoptions-duplicate', 'pointOptions 存在重复选项')
  }
  for (const o of opts) {
    if (o !== q.point && !leafOwner.has(o)) {
      at('question/pointoptions-non-leaf', `干扰项 "${o}" 不是范围树叶子`)
    }
  }

  // 副考点（01 票）：判分集合 = { 主考点 } ∪ subPoints（消费在练习判分），仅产出交叉可标。
  // ∈ pointOptions 即自动保证是真叶子（上面对 pointOptions 把过关），故这里不再查叶子。
  const subs = q.subPoints ?? []
  if (subs.length > 0) {
    for (const sp of subs) {
      if (!opts.includes(sp)) {
        at('question/subpoint-not-in-options', `副考点 "${sp}" 不在 pointOptions 里（多选界面按它给选项）`)
      }
      if (sp === q.point) {
        at('question/subpoint-equals-point', `副考点 "${sp}" 与主考点相同（主考点本就在判分集合里）`)
      }
    }
    if (new Set(subs).size !== subs.length) {
      at('question/subpoint-duplicate', '副考点彼此重复')
    }
    // 从严拒标：主/副任一叶子在变化签名表无条目即拒（首版覆盖 名词组/所有格两族/比较级最高级，扩表按需）
    const uncovered = [q.point, ...subs].filter((leaf) => !changeByLeaf.has(leaf))
    if (uncovered.length > 0) {
      at(
        'question/change-signature-missing',
        `副考点标注涉及的变化签名表缺条目：${uncovered.join('、')}（首版仅支持名词组、所有格两族、比较级/最高级）`,
      )
    } else {
      // 产出交叉判据 = 两条等式同时成立：
      // ① answer ∉ apply{主}(given)——存在主考点解释不掉的残留（防「词缀恰好出现」的假阳性：
      //    来自主考点自身变化的词缀不产生残留，标了也过不去）；
      // ② answer ∈ apply{主∪副}(given)——主 + 副恰好解释全部差异（结构交叉在句面，解释不了空格）。
      const answer = canonicalForm(q.answer)
      const byMainOnly = producibleForms(q.given, [q.point])
      if (byMainOnly.has(answer) || !producibleForms(q.given, [q.point, ...subs]).has(answer)) {
        at(
          'question/subpoint-not-crossing',
          `副考点 [${subs.join('、')}] 不是产出交叉：对应变化未真实出现在 given "${q.given}" → answer "${q.answer}" 的差异中（结构交叉不标）`,
        )
      }
    }
  }

  // answer 与 wrong 的键：一律规范形；错误形不能就是答案、彼此不能碰撞
  if (q.answer !== canonicalForm(q.answer)) {
    at('question/answer-not-canonical', `answer "${q.answer}" 不是规范形（小写、内部单空格）`)
  }
  const answerCanon = canonicalForm(q.answer)
  const canonSeen = new Set<string>()
  for (const key of Object.keys(q.wrong ?? {})) {
    const canon = canonicalForm(key)
    if (key !== canon) at('question/wrong-key-not-canonical', `wrong 键 "${key}" 未存成规范形`)
    if (canon === answerCanon) at('question/wrong-key-equals-answer', `wrong 键 "${key}" 与 answer 规范相等（错误形不能就是答案）`)
    if (canonSeen.has(canon)) at('question/wrong-keys-collide', `wrong 键 "${key}" 与另一键规范相等（判分查表歧义）`)
    canonSeen.add(canon)
  }

  // cheatRefs 指向真实组与行号
  if (!q.cheatRefs || q.cheatRefs.length === 0) {
    at('question/cheatrefs-empty', '没有相关速查条目引用（解析内嵌相关条目依赖它）')
  }
  for (const ref of q.cheatRefs ?? []) {
    const rowCount = cheatGroupRows.get(ref.g)
    if (rowCount === undefined) {
      at('question/cheatref-unknown-group', `cheatRefs 指向不存在的速查表组 "${ref.g}"`)
    } else if (ref.rows.length === 0) {
      at('question/cheatrefs-empty', `cheatRefs 组 "${ref.g}" 未引用任何行`)
    } else {
      for (const r of ref.rows) {
        if (!Number.isInteger(r) || r < 0 || r >= rowCount) {
          at('question/cheatref-row-out-of-range', `cheatRefs 组 "${ref.g}" 行号 ${r} 越界（该组共 ${rowCount} 行）`)
        }
      }
    }
  }

  // parts：恰含一个空格片段，且能拼回 pre/post（拦截卡着色、成分图解都依赖这份切分）
  const parts = q.parts ?? []
  const blankParts = parts.filter((p): p is Extract<typeof p, { blank: true }> => 'blank' in p && p.blank === true)
  if (blankParts.length !== 1) {
    at('question/parts-blank-count', `parts 应恰含一个空格片段，实际 ${blankParts.length} 个`)
  } else {
    const blankIdx = parts.indexOf(blankParts[0])
    const preBuilt = [...parts.slice(0, blankIdx), blankParts[0]]
      .map((p) => p.t ?? '')
      .filter((t) => t !== '')
      .join(' ')
    const postBuilt = parts
      .slice(blankIdx + 1)
      .map((p) => p.t ?? '')
      .join(' ')
    if (canonicalForm(preBuilt) !== canonicalForm(q.pre)) {
      at('question/parts-mismatch', `parts 拼不回 pre："${preBuilt}" ≠ "${q.pre}"`)
    }
    if (canonicalForm(postBuilt) !== canonicalForm(q.post)) {
      at('question/parts-mismatch', `parts 拼不回 post："${postBuilt}" ≠ "${q.post}"`)
    }
  }

  // 图解与 hard 互为充要（图解档难题：解析默认展开成分图解）
  if (q.diagram !== undefined && !q.hard) {
    at('question/diagram-without-hard', '非 hard 题不应带成分图解（图解仅图解档难题有）')
  }
  if (q.diagram === undefined && q.hard) {
    at('question/hard-without-diagram', 'hard 题缺成分图解')
  }
  if (q.diagram !== undefined) {
    const d = q.diagram
    if (!d.subj?.trim() || !d.blank?.trim() || !d.blankLabel?.trim() || !d.why?.trim()) {
      at('question/field-empty', 'diagram 必填字段（subj / blank / blankLabel / why）为空')
    }
  }

  // 难度仅两档（只进 基础:中考 ≈ 3:7 配比统计，任何界面不渲染）
  if (q.difficulty !== '基础' && q.difficulty !== '中考') {
    at('question/difficulty-invalid', `难度 "${q.difficulty}" 应为 基础 或 中考`)
  }

  // icptWhy 纪律（spec 故事 18）：判定依据只说到成分位置为止——
  // 不得替学生说出"因此要填什么词性"，且以问句收尾把最后一跳留给他
  //（先剥 HTML 标签再测，防止"用<b>形容词"这类标签隔断绕过正则）
  if (ICPT_CONCLUSION_RE.test(q.icptWhy.replace(/<[^>]+>/g, ''))) {
    at('question/icpt-conclusion', 'icptWhy 出现词性结论（"填/用/选 + 词性"）——判定依据只说到成分位置为止')
  }
  if (q.icptWhy && !q.icptWhy.endsWith('？')) {
    at('question/icpt-form', 'icptWhy 应以问句收尾（把"该填什么词性"这一跳留给学生自己走）')
  }
}
