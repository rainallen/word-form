/**
 * 数据层类型（spec：题库数据模型——原型 PRACTICE/QUIZ 形状 trim 后的统一形状）。
 * 数据层是纯数据模块：零逻辑、零 DOM；一切行为在领域引擎。
 */

/** 六词性（第一步「判词性」的选项全集，固定六值） */
export type Pos = '名词' | '动词' | '形容词' | '副词' | '代词' | '数词'

/** 难度：仅内部 基础:中考 ≈ 3:7 配比统计用，任何学生可见界面不得渲染（spec UI 壳） */
export type Difficulty = '基础' | '中考'

/** 错因二类（填空判分归因用；词性/考点判错在练习状态机另记） */
export type WrongType = '形式错' | '拼写错'

/** 错误形式条目：wrong 映射的值——错在哪类、点名具体规则 */
export interface WrongEntry {
  type: WrongType
  rule: string
}

/** 速查表行 [线索, 结论]（方法页 / 悬浮全表 / 题后相关条目三处共用的单一数据源） */
export type CheatRow = [clue: string, conclusion: string]

/** 速查表组：按词性分组，组名与范围树组名是同一套 */
export interface CheatGroup {
  g: string
  rows: CheatRow[]
}

/** 范围树组：词性组 → 叶子考点名（两层树的全部层级；勾选态属于档案设置，不进数据层） */
export interface ScopeGroup {
  g: string
  leaves: string[]
}

/**
 * 表层变化声明（变化签名表的条目元素，01 票）：given → answer 的一步词形变化。
 * 纯数据——怎么施加（含不适用即失败）是引擎消费侧的事（src/engine/validate.ts）。
 * 四种形态：词尾追加 / 去尾变形 / 不规则词干对照 / 多词产出，外加原形不变。
 */
export type SurfaceChange =
  | { add: string } // 词尾追加词缀：child + 's
  | { drop: string; add: string } // 去尾变形：family 去 y 加 ies
  | { stem: Record<string, string> } // 不规则词干对照：child → children
  | { word: string } // 多词产出（前置虚词）：China → of China
  | { keep: true } // 原形不变：不可数名词 sugar → sugar

/** 变化签名表条目：叶子考点 → 它可能产出的表层变化集合 */
export interface PointChangeEntry {
  /** 叶子考点名（范围树叶子，与 SCOPE 同一套命名） */
  leaf: string
  /** 该叶子可能产出的表层变化（任一条能施加即算该叶子可解释这步变化） */
  changes: SurfaceChange[]
}

/** 相关速查条目引用：指向速查表真实组名与行号（0 起） */
export interface CheatRef {
  g: string
  rows: number[]
}

/** 成分角色（着色与拦截卡标注用） */
export type PartRole = 'subj' | 'pred' | 'obj' | 'attrib' | 'adv'

/**
 * 成分片段（parts 数组元素），按顺序拼出整句：
 * - 普通成分 {t, c}（label 可选，用于着色图例）；
 * - 空格 {blank, label}，label = 空格充当的成分（如「表语位置」）；
 *   t = 空格前的残余文本（如「one of the best ____」里的 one of the best），可省。
 */
export type SentencePart =
  | { t: string; c: PartRole; label?: string }
  | { t?: string; blank: true; label: string }

/** 成分图解（仅 hard 题有，与 hard 互为充要；主系表 / 主谓宾着色示范） */
export interface Diagram {
  subj: string
  /** 系动词（主系表结构才有） */
  link?: string
  blank: string
  blankLabel: string
  obj?: string
  why: string
}

/** 题目记录（题库唯一形状；练习与测验共用同一题库） */
export interface QuestionRecord {
  id: string
  /** 挖空句：空格前文本 / 空格后文本 / 所给原形 */
  pre: string
  post: string
  given: string
  pos: Pos
  /** 考点 = 范围树叶子名 */
  point: string
  /**
   * 副考点（01 票）：交叉题中同样参与答案形式构成的第二考点。
   * 判分集合 = { 主考点 } ∪ subPoints（消费在练习判分）；归因统计仍按主考点。
   * 仅产出交叉可标——变化须真实出现在 given → answer 差异中（校验器按变化签名表机械把关）；
   * 结构交叉（句面已给定的变化）不标。宽容判对下选不选副考点都过，无交叉题不填。
   */
  subPoints?: string[]
  /** 正确考点 + 3 个互异干扰项（均为真实叶子名） */
  pointOptions: string[]
  /** 考点选错的文字线索 */
  pointHint: string
  /** 词性拦截判定依据（HTML，只说到成分位置为止，绝不说出该填什么词性） */
  icptWhy: string
  /** 正确形式（规范形：小写、内部单空格） */
  answer: string
  /** 规范化错误形 → 归因（键为规范形） */
  wrong: Record<string, WrongEntry>
  /** 解析线索清单 */
  clues: string[]
  /** 相关速查条目引用 */
  cheatRefs: CheatRef[]
  /** 成分数组（须能拼回 pre/post） */
  parts: SentencePart[]
  /** 图解档难题才有 */
  diagram?: Diagram
  /** true = 图解档（难题）：解析默认展开成分图解 */
  hard: boolean
  difficulty: Difficulty
  /** 预留：同考点变式组号（变式题优先出在待重做；12 号票后启用） */
  variantGroup?: number
}

/** 题库 = 题目 + 速查表 + 范围树（三者互相引用，校验器把它们当一体校验） */
export interface Bank {
  questions: QuestionRecord[]
  cheat: CheatGroup[]
  scope: ScopeGroup[]
}
