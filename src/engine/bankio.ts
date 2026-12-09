/**
 * 题库数据出口（05 票导出；06 票导入在本模块长出）：题库 JSON 的成文与读入。
 * 文件面向「在文件里改题的人」：带 schemaVersion 外壳（对齐 14 票备份文化）与逐字段注释模板；
 * `//` 前缀的键是给人看的注释，消费侧（06 票导入）一律忽略、可删可留。
 * 题库结构版本与学习文档的 SCHEMA_VERSION（persistence）相互独立——两套 schema 各自演进、各自升版。
 */
import type { Bank, CheatRef, QuestionRecord, SentencePart } from '../data/types'
import type { StorageAdapter } from './types'
import { validateBank } from './validate'
import { BANK_STORE_KEY } from './persistence'

/** 题库 JSON 的结构版本（题库 schema 演进时在此升版；06 票导入时核对，不一致拒绝） */
export const BANK_SCHEMA_VERSION = 1

/**
 * 逐字段注释模板：一道编造的示例题（不进题库、不被校验、导入时忽略），
 * 每个字段后跟一句 `//字段` 说明——可省略字段（subPoints / diagram / variantGroup）也示例在位。
 * 类型钉死 Required<QuestionRecord>：schema 加字段时 typecheck 逼着本模板跟进，注释永不落后于字段。
 */
const BANK_TEMPLATE: Required<QuestionRecord> & Record<`//${string}`, string> = {
  id: 'demo1',
  '//id': '题目唯一 id，题库里不得重复；错题本、待重做队列、变式组都靠它指认这道题——改已有题不要换 id。',
  pre: 'This is the ',
  '//pre': '空格前的句面文本（含紧贴空格的空格）。',
  post: ' room.',
  '//post': '空格后的句面文本。',
  given: 'child',
  '//given': '所给的原形词：第 3 步要在空格里写出它的正确形式。',
  pos: '名词',
  '//pos': '所给词的词性（第 1 步「判词性」的正确答案）：名词 / 动词 / 形容词 / 副词 / 代词 / 数词 六值之一。',
  point: "所有格 · 's/of",
  '//point': '主考点 = 范围树（data.scope）的叶子名；错题本、学情报告、组卷都按主考点归因。',
  subPoints: ['单复数（不规则）'],
  '//subPoints':
    '副考点（可省略）：交叉题里同样参与答案形式构成的第二考点——也须是范围树叶子且 ≠ 主考点；只有「产出交叉」才可标（变化要真实出现在 given → answer 的差异中，句面已给定的结构交叉不标）。无交叉题删掉本字段即可。',
  pointOptions: ["所有格 · 's/of", '单复数（规则）', '单复数（不规则）', '不可数名词'],
  '//pointOptions': '第 2 步的选项 = 正确主考点 + 3 个互异干扰项（都是真实叶子名）。',
  pointHint: '空格和 room 连在一起，是"孩子们的房间"——"谁的"要用名词所有格。',
  '//pointHint': '第 2 步考点选错时出现的文字线索：只给线索，不直接说答案。',
  icptWhy:
    '空格在 <b>is</b> 后面充当<b>表语</b>，并且紧贴着后面的名词 <b>room</b>——空格和 room 连在一起表示"____ 的房间"。想想：能带上"…的"意思、贴在名词前面的，是什么词性的词？',
  '//icptWhy': '第 1 步词性选错时的判定依据（可写 HTML；只说到成分位置为止，绝不说出该填什么词性）。',
  answer: "children's",
  '//answer': '正确形式（规范形：小写、内部单空格；多词答案也用单空格，如 are playing）。',
  wrong: {
    children: { type: '形式错', rule: "空格和 room 连成\"……的房间\"——要加 's：children's" },
    childrens: { type: '拼写错', rule: "children 是不规则复数、不以 s 结尾，所有格直接加 's：children's" },
  },
  '//wrong':
    '常见错误形 → 归因的映射（键 = 学生答案的规范形）：type 为 形式错 / 拼写错 二者之一，rule 点名具体规则；不在映射里的错答按「形式错」兜底。',
  clues: ['"孩子的房间" → 名词所有格', "child → 复数 children → 所有格 children's"],
  '//clues': '解析线索清单：做完题后在解析里逐条列出。',
  cheatRefs: [{ g: '所有格', rows: [0] }],
  '//cheatRefs': '相关速查条目引用：g = data.cheat 里的组名，rows = 组内行号（0 起）；指向的行必须真实存在。',
  parts: [
    { t: 'This', c: 'subj', label: '主语' },
    { t: 'is', c: 'pred', label: '系动词' },
    { t: 'the', c: 'attrib', label: '定语（冠词）' },
    { t: '', blank: true, label: '定语位置' },
    { t: 'room.', c: 'obj', label: '表语（中心词）' },
  ],
  '//parts':
    '成分数组：按顺序拼出整句并标注成分（「标成分」与拦截卡的数据源）。普通成分 {t, c, label?}；空格 {blank: true, label}（t = 空格前的残余文本，可省）；c = subj / pred / obj / attrib / adv。全部片段拼回的整句须与 pre + 答案 + post 一致（校验把关）。',
  diagram: {
    subj: 'This',
    link: 'is',
    blank: "children's",
    blankLabel: '定语位置（所有格作定语）',
    obj: 'room',
    why: 'is 连接主语 This 与表语 the ______ room；空格紧贴名词 room、表"谁的"，是名词所有格作定语。',
  },
  '//diagram': '成分图解（可省略；hard: true 时必填，互为充要）：主系表 / 主谓宾结构的讲解图，blank = 空格处的正确形式。',
  hard: true,
  '//hard': 'true = 图解档（难题）：解析默认展开成分图解；false 时不得有 diagram。',
  difficulty: '中考',
  '//difficulty': '基础 / 中考 二值：只用于内部 基础:中考 ≈ 3:7 配比，任何学生可见界面不渲染。',
  variantGroup: 3,
  '//variantGroup': '同考点变式组号（可省略，整数）：组内题目互为变式——错题重做时优先出同组没做过的变式题。',
}

/** 题库导出 JSON 成文：完整题库（题目 / 速查表 / 范围树）+ 逐字段注释模板（壳消费 vm.file 落地为下载） */
export function buildBankExport(bank: Bank): string {
  return JSON.stringify(
    {
      '//': '「适当形式填空」题库导出——改题就在 data.questions 里增、删、改；带 // 前缀的键是注释，应用不读，留着删了都行。',
      schemaVersion: BANK_SCHEMA_VERSION,
      '//schemaVersion': '题库结构版本（目前 1）。用本文件改题不用动它；版本对不上时应用会拒绝导入。',
      template: BANK_TEMPLATE,
      '//template':
        '上面是一道逐字段注释的示例题（编的，仅供查阅、应用不读它）——写新题或拿不准字段含义时先看它；改题请在 data.questions 里改。',
      data: { questions: bank.questions, cheat: bank.cheat, scope: bank.scope },
      '//data':
        '题库本体三段：questions 题目 / cheat 速查表 / scope 范围树（考点全集）。三段互相引用（题里的 pointOptions 是 scope 的叶子名、cheatRefs 指 cheat 的组名与行号），改了一处记得核对另两处。',
    },
    null,
    2,
  )
}

/* ---- 导入侧（06 票）：严格形状解析 + 两级校验 + 已导入题库的存取 ---- */

const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x)
const isStr = (x: unknown): x is string => typeof x === 'string'
const isStrArr = (x: unknown): x is string[] => Array.isArray(x) && x.every(isStr)
const isBool = (x: unknown): x is boolean => typeof x === 'boolean'

/** 一道题的必填文本字段（缺任一 → 解析拒绝；内容口径在校验器） */
const Q_STR_FIELDS = [
  'id',
  'pre',
  'post',
  'given',
  'pos',
  'point',
  'pointHint',
  'icptWhy',
  'answer',
  'difficulty',
] as const

/** 解析一道题：字段逐一验形后显式重建（用户手加的 `//注释` 键随之剥掉）；读不出 → 拒绝文案 */
function parseQuestion(x: unknown, i: number): QuestionRecord | string {
  const at = (field: string) => `data.questions 第 ${i + 1} 题的 ${field} 缺失或类型不对`
  if (!isObj(x)) return at('整段（应为对象）')
  const missing = Q_STR_FIELDS.filter((f) => !isStr(x[f]))
  if (missing.length > 0) return at(missing.join('、'))
  /** 收窄后的文本字段读取（上面的 missing 检查保证了都是字符串） */
  const str = (f: (typeof Q_STR_FIELDS)[number]): string => x[f] as string
  if (!isStrArr(x.pointOptions)) return at('pointOptions（应为文本数组）')
  if (!isStrArr(x.clues)) return at('clues（应为文本数组）')
  if (!isObj(x.wrong)) return at('wrong（应为对象）')
  const wrong: QuestionRecord['wrong'] = {}
  for (const [key, v] of Object.entries(x.wrong)) {
    if (!isObj(v) || !isStr(v.type) || !isStr(v.rule)) return at(`wrong["${key}"] 的条目（应含文本 type 与 rule）`)
    wrong[key] = { type: v.type as QuestionRecord['wrong'][string]['type'], rule: v.rule }
  }
  if (!Array.isArray(x.cheatRefs) || !x.cheatRefs.every(isCheatRef)) return at('cheatRefs（应为 {g, rows} 数组）')
  if (!Array.isArray(x.parts) || !x.parts.every(isPart)) return at('parts（成分数组形状不对）')
  if (!isBool(x.hard)) return at('hard（应为 true / false）')
  if (x.subPoints !== undefined && !isStrArr(x.subPoints)) return at('subPoints（应为文本数组）')
  if (x.variantGroup !== undefined && (typeof x.variantGroup !== 'number' || !Number.isInteger(x.variantGroup))) {
    return at('variantGroup（应为整数）')
  }
  if (x.diagram !== undefined && !isDiagram(x.diagram)) return at('diagram（图解形状不对）')

  const q: QuestionRecord = {
    id: str('id'),
    pre: str('pre'),
    post: str('post'),
    given: str('given'),
    pos: str('pos') as QuestionRecord['pos'],
    point: str('point'),
    pointOptions: x.pointOptions,
    pointHint: str('pointHint'),
    icptWhy: str('icptWhy'),
    answer: str('answer'),
    wrong,
    clues: x.clues,
    cheatRefs: x.cheatRefs as CheatRef[],
    parts: x.parts as SentencePart[],
    hard: x.hard,
    difficulty: str('difficulty') as QuestionRecord['difficulty'],
  }
  if (x.subPoints !== undefined) q.subPoints = x.subPoints
  if (x.variantGroup !== undefined) q.variantGroup = x.variantGroup
  if (x.diagram !== undefined) q.diagram = x.diagram
  return q
}

function isCheatRef(x: unknown): x is { g: string; rows: number[] } {
  return (
    isObj(x) && isStr(x.g) && Array.isArray(x.rows) && x.rows.every((r) => typeof r === 'number' && Number.isInteger(r))
  )
}

function isPart(x: unknown): x is SentencePart {
  if (!isObj(x)) return false
  if ('blank' in x) return x.blank === true && isStr(x.label) && (x.t === undefined || isStr(x.t))
  return isStr(x.t) && isStr(x.c) && (x.label === undefined || isStr(x.label))
}

function isDiagram(x: unknown): x is NonNullable<QuestionRecord['diagram']> {
  return (
    isObj(x) &&
    isStr(x.subj) &&
    isStr(x.blank) &&
    isStr(x.blankLabel) &&
    isStr(x.why) &&
    (x.link === undefined || isStr(x.link)) &&
    (x.obj === undefined || isStr(x.obj))
  )
}

/**
 * 解析导入文本：JSON 外壳（schemaVersion + data 三段）与逐字段形状逐一校验。
 * `//` 注释键与 template 示例天然忽略（只按已知字段重建）；任何一处读不出 → 返回拒绝文案
 * （调用方原样进校验报告视图，状态不变）。内容口径（叶子、可拼出、parts 拼回等）在校验器。
 */
export function parseBankImport(text: string): Bank | string {
  let doc: unknown
  try {
    doc = JSON.parse(text)
  } catch {
    return '这份文件读不出来：不是合法的 JSON——确认选的是「导出题库 JSON」得到的文件'
  }
  if (!isObj(doc)) return '这份文件读不出来：缺少数据外壳——确认选的是本应用导出的题库文件'
  if (doc.schemaVersion !== BANK_SCHEMA_VERSION) {
    return `这份题库的 schemaVersion 是 ${String(doc.schemaVersion)}，应用只认识 ${BANK_SCHEMA_VERSION}——版本不匹配，无法导入`
  }
  const d = doc.data
  if (!isObj(d)) return '这份文件读不出来：缺少 data 段——确认选的是本应用导出的题库文件'
  if (!Array.isArray(d.scope) || !d.scope.every((g) => isObj(g) && isStr(g.g) && isStrArr(g.leaves))) {
    return '这份文件读不出来：data.scope 范围树段缺失或形状不对'
  }
  if (
    !Array.isArray(d.cheat) ||
    !d.cheat.every(
      (g) =>
        isObj(g) &&
        isStr(g.g) &&
        Array.isArray(g.rows) &&
        g.rows.every((r) => Array.isArray(r) && r.length === 2 && isStr(r[0]) && isStr(r[1])),
    )
  ) {
    return '这份文件读不出来：data.cheat 速查表段缺失或形状不对（每行应为 [线索, 结论] 两段文本）'
  }
  if (!Array.isArray(d.questions)) return '这份文件读不出来：data.questions 题目段缺失或不是数组'
  const questions: QuestionRecord[] = []
  for (let i = 0; i < d.questions.length; i++) {
    const q = parseQuestion(d.questions[i], i)
    if (typeof q === 'string') return q
    questions.push(q)
  }
  return {
    questions,
    cheat: d.cheat as Bank['cheat'],
    scope: d.scope as Bank['scope'],
  }
}

/** 导入的两级校验：题级/结构级断言（scope/*、cheat/*、question/*）是阻断；bank/* 形态断言降为提示 */
export interface ImportCheck {
  /** 必须全过才能导入（题级标注口径、可拼出、parts 拼回等） */
  blockers: string[]
  /** bank 级形态提示（题数 / 基础:中考配比 / 叶子覆盖）：报告点名、不阻断——个人题库可自由增删 */
  warnings: string[]
}

/** 对一份已解析的题库跑两级校验（守门员就是题库校验器，不另立口径） */
export function checkImportable(bank: Bank): ImportCheck {
  const blockers: string[] = []
  const warnings: string[] = []
  for (const issue of validateBank(bank).issues) {
    if (issue.code.startsWith('bank/')) warnings.push(issue.message)
    else blockers.push(issue.message)
  }
  return { blockers, warnings }
}

/* ---- 已导入题库的持久化（全局键、不属档案；值为导入文件原文——自带题库 schemaVersion 外壳） ---- */

/** 已导入题库的存储键（单源在 persistence：legacyKeys 排除表同用） */
export { BANK_STORE_KEY }

/** 读已导入题库（打开应用优先加载）：原文 → 解析 → 两级校验；读不出或有阻断 → null（回落内置题库） */
export function loadStoredBank(storage: StorageAdapter): Bank | null {
  const raw = storage.get(BANK_STORE_KEY)
  if (raw === null) return null
  const parsed = parseBankImport(raw)
  if (typeof parsed === 'string') return null
  return checkImportable(parsed).blockers.length === 0 ? parsed : null
}

