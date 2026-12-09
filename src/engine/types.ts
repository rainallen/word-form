/**
 * 领域引擎的唯一接缝（spec：架构与技术栈）。
 * 引擎零 DOM 依赖；一切外部能力在构造时注入，测试传内存 storage / 固定 clock / 种子 rng。
 */
import type { Bank, CheatRef, Diagram, Pos, SentencePart, WrongType } from '../data/types'
import type { BankValidationReport } from './validate'

/** storage 适配器：按键读写（生产 = localStorage，测试 = 内存 map）；keys() 供旧键迁移与档案删除枚举命名空间 */
export interface StorageAdapter {
  get(key: string): string | null
  set(key: string, value: string): void
  remove(key: string): void
  /** 当前全部键（快照） */
  keys(): string[]
}

/** clock：引擎内一切时间只经此处（测试传固定时间或手动快进） */
export interface Clock {
  now(): number
}

/** rng：引擎内一切随机只经此处，返回 [0,1)（测试传种子随机） */
export type Rng = () => number

export interface EngineDeps {
  storage: StorageAdapter
  clock: Clock
  rng: Rng
  /** 题库（默认种子题库；测试注入坏题库验证校验器守门） */
  bank?: Bank
}

/** 档案记录（spec：档案字段——名字、副标、头像色；id 即命名空间段） */
export interface ProfileRecord {
  id: string
  name: string
  /** 副标（如「初二」）；空串时界面显示「学生」 */
  sub: string
  /** 头像色 0~4 */
  av: number
}

/** 引擎状态：命令进、新状态出。档案选择是会话态——每次加载从 null 开始，绝不持久化。 */
export interface EngineState {
  /** openApp 后为 true：档案索引已载入、旧键迁移已判定（只发生一次） */
  booted: boolean
  /** 全部档案（索引顺序） */
  profiles: ProfileRecord[]
  /** 会话内当前档案 id；null = 未进入（每次加载的初始值） */
  currentProfileId: string | null
}

/** 档案卡片视图模型（选择页卡片 / 顶栏 chip / 设置页档案行共用） */
export interface ProfileCardVm {
  id: string
  name: string
  /** 展示用副标（空则「学生」） */
  sub: string
  /** 头像色 0~4 */
  av: number
}

/** 新建/改名编辑器的表单输入（名字 + 头像色；校验在引擎） */
export interface ProfileInput {
  name: string
  av: number
}

/** 错因四类（spec：判分与错因归因；练习按步骤记错因，测验只记对错）。形式错/拼写错与填空归因同词 */
export type WrongCause = '词性判错' | '考点判错' | '形式错' | '拼写错'

/** 选项 chip 视图（第 1/2 步共用）：idle 未选 / picked 正确定选（仅已完成步骤才标出）/ missed 错选 */
export interface PickVm {
  label: string
  state: 'idle' | 'picked' | 'missed'
  /** 第 2 步多选作答态：学生当前已选（02 票；第 1 步单选点选即判，恒 false） */
  on: boolean
  /** chip 可否点击（规则在引擎）：done 重看全禁用；第 1 步错选禁用（单选点选即判）；
   *  第 2 步错选不禁用——多选要能取消错项改选重交（02 票） */
  disabled: boolean
}

/** 拼装区单块视图（04 票）：面文本即拼进答案的表层串；disabled = 当前串形状接不上（规则在引擎） */
export interface BuildTileVm {
  kind: 'suffix' | 'prefix' | 'func' | 'word'
  text: string
  disabled: boolean
}

/** 第 3 步拼装区视图（04 票）：按所给词词性的固定全量块 + 原形块（居首）；不裁剪不排序（防泄底） */
export interface BuildVm {
  tiles: BuildTileVm[]
  /** 已拼块序列折算出的串（未拼为 ''）——与打字共用一个输入框（恢复值单源 lastFill） */
  built: string
  /** 已拼至少一块（⌫ 与清空共用） */
  canBackspace: boolean
}

/**
 * 三步之一的面板视图：active 作答中 / done 已收敛（一行小结，可展开重看）/ ghost 未解锁灰占位线。
 * 泄底纪律：作答期（state ≠ done）绝不标出正确项；考点/答案只进 done 小结与解析。
 */
export interface StepVm {
  step: 1 | 2 | 3
  /** '判词性' | '选考点' | '填形式' */
  name: string
  state: 'active' | 'done' | 'ghost'
  /** done 的一行小结（如「选了副词 → 正确：名词」）；其余为 null */
  summary: { ok: boolean; text: string } | null
  /** done 步骤的展开重看态（初始收起，toggleStepDetail 切换） */
  expanded: boolean
  /** 第 1/2 步选项（active 面板与 done 展开重看渲染；ghost 为 null；第 2 步 active 另携带 on 多选暂存态） */
  picks: PickVm[] | null
  /** 第 3 步拼装区（仅作答中的第 3 步非 null；04 票） */
  build: BuildVm | null
  /** 第 1 步文字版拦截（最近一次词性错选 + 判定依据；无错选为 null；成分着色形态 06 票） */
  intercept: { wrongPick: string; why: string } | null
  /** 第 2 步「确定」提交被拦后的文字线索（被拦过即非空；04 票为文字版，02 票起门是被拦提交） */
  hint: string | null
  /** 第 3 步最近一次提交（未提交为 null） */
  lastFill: string | null
  /** 第 3 步最近一次判错归因（无判错为 null） */
  fillWrong: { attempt: string; type: WrongType; rule: string } | null
}

/** 解析视图（resolved 后才出现——考点讲解时才点名，做题界面绝不出现） */
export interface ExplainVm {
  /** clean=一次过关（三步无错且首填即对）/ flawed=中途有错最终填对 / failed=看了解析记为错 */
  outcome: 'clean' | 'flawed' | 'failed'
  banner: string
  /** 讲解时才出现的考点标签（主考点；有副考点标注时后括注，如「所有格 · 's/of（副：单复数（不规则））」） */
  point: string
  /** 档位标签文案（'图解档 · 成分分析' / '线索档 · 关键词线索'）——不出现「难度」字样 */
  modeTag: string
  clues: string[]
  /** 图解档难题的成分图解（hard 题非 null，讲解形态：空格处是正确形式）；简单题为 null */
  diagram: Diagram | null
  /** 相关速查条目引用（答完即解锁的数据源；壳按数据模块 CHEAT 渲染 mini） */
  cheatRefs: CheatRef[]
  /** 本题错因记录行文案（四类计数） */
  causeLine: string
}

/** 作答期题卡视图：只有作答所需字段——考点/答案/难度/线索一律不进（防泄底由类型形状保证） */
export interface PracticeQuestionVm {
  /** 组内序号（1 起） */
  no: number
  /** 本组题数 */
  total: number
  pre: string
  post: string
  given: string
  /** 当前作答步（resolved 后停在 3） */
  stage: 1 | 2 | 3
  resolved: boolean
  /** 解析后在空格里展示的正确形式；作答期为 null（防泄底由类型形状保证） */
  answer: string | null
  /** 「标成分」开关态（主动求助：只标成分，不含词性/考点/答案） */
  marked: boolean
  /** 开关按钮文案（'标成分' / '收起成分'）——随状态变化的文案出自引擎 */
  markLabel: string
  /** 成分数组（标成分句面与拦截卡着色的数据源；只含成分标注，不含词性/考点/答案） */
  parts: SentencePart[]
  /** 拦截计数（第 1/2 步错选次数） */
  intercepts: number
  /** 步骤栏尾注（如「拦截 2 次 · 全链路对才算过关」） */
  railNote: string
  steps: [StepVm, StepVm, StepVm]
  /** resolved 后的解析；作答期为 null */
  explain: ExplainVm | null
  /** resolved 后的推进按钮文案（'下一题' / '本组小结'）；作答期为 null */
  nextLabel: string | null
}

/** 组末小结页视图 */
export interface PracticeSummaryVm {
  /** 小结标题（临时范围组点名「临时范围练习完成」） */
  title: string
  total: number
  /** 一次过关题数 */
  clean: number
  /** 记错题数（进错题本与待重做队列） */
  flawed: number
  /** 小结一行文案（计数成文出自引擎，壳不拼装） */
  line: string
  /** 小结附注（错题去向；临时范围组附「长期范围不变」） */
  note: string
}

/** 练习会话视图：question 与 summary 互斥（组进行中 / 组末小结） */
export interface PracticeSessionVm {
  question: PracticeQuestionVm | null
  summary: PracticeSummaryVm | null
  /** 进度行文案（如「第 1 / 8 题」）；组末小结时为 null */
  progressLabel: string | null
  /** 临时范围横幅（仅临时会话非 null；题面与组末小结全程携带） */
  tempScope: { point: string; banner: string } | null
  /** 进度行说明文案（范围模式 + 本组题数；引擎成文） */
  sessionNote: string
}

/**
 * 测验题面视图（08 票）：只有作答所需字段——考点/词性/正确答案/难度一律不进
 * （防泄底由类型形状保证；正确信息只进交卷后的结果视图）。
 */
export interface QuizQuestionVm {
  /** 卷内序号（1 起） */
  no: number
  pre: string
  post: string
  given: string
  /** 学生当前输入原文（未答为 null）——壳重渲染时恢复输入值 */
  answer: string | null
}

/** 交卷后错题的错因点名：type = 短标签（复盘行头 chip 用）；text = 全文「类型 · 规则」（形式块用） */
export interface QuizReviewWrongVm {
  type: string
  text: string
}

/**
 * 交卷后每题的讲解视图（10 票）：full = 错题完整讲解（线索 → 考点 → 形式与错因 → 图解 → 相关速查），
 * simple = 对题简版（考点 + 首条线索 + 相关速查）。判别联合保证两类形状互不兜底——
 * 壳按 kind 取字段，不可能状态的默认值全在引擎侧。
 */
export type QuizReviewDetailVm =
  | {
      kind: 'full'
      /** 讲解时才出现的考点标签 */
      point: string
      /** 全部判定线索 */
      clues: string[]
      /** 错因点名（归因与交卷判分同键：wrong 映射 → 测验语境默认 形式错） */
      wrong: QuizReviewWrongVm
      /** 图解档难题的成分图解（hard 题非 null，讲解形态） */
      diagram: Diagram | null
      /** 相关速查条目引用（交卷后按卷解锁的数据源；壳按数据模块 CHEAT 渲染 mini） */
      cheatRefs: CheatRef[]
    }
  | {
      kind: 'simple'
      point: string
      /** 首条判定线索 */
      clue: string
      cheatRefs: CheatRef[]
    }

/** 交卷后的复盘行视图（10 票：句子 + 作答 vs 正确 + 对错 + 讲解；错题排前） */
export interface QuizReviewRowVm {
  no: number
  pre: string
  post: string
  given: string
  /** 学生作答原文（交卷要求全答，故恒非空） */
  raw: string
  /** 正确形式（只属交卷后的信息） */
  answer: string
  correct: boolean
  /** 对/错标记文案（引擎成文） */
  verdict: string
  /** 错因短标签（仅错题行头 chip；对题为 null） */
  errTag: string | null
  /** 行默认态：错题展开、对题收起（toggleReviewItem 切换） */
  expanded: boolean
  /** 行尾切换文案（'▴ 收起' / '▾ 展开' / '▾ 简版'）——引擎成文 */
  chevLabel: string
  /** 讲解内容（错题 full / 对题 simple） */
  detail: QuizReviewDetailVm
}

/** 交卷结果视图：分数 + 对/题数 + 用时（权威计时出自引擎 clock） + 复盘行（错题排前） */
export interface QuizResultVm {
  /** 分数（百分制取整） */
  score: number
  correct: number
  total: number
  /** 冻结用时文案（mm:ss） */
  durationLabel: string
  /** 结果主行文案（如「50 分 · 答对 2 / 4 题 · 用时 01:05」） */
  line: string
  /** 结果说明（复盘形态说明 + 错题去向 + 测验只记对错） */
  note: string
  /** 相关速查 mini 的提示行文案（测验按卷解锁语义；复盘内每题 mini 共用） */
  miniNote: string
  rows: QuizReviewRowVm[]
}

/** 答题卡格子视图 */
export interface QuizSheetCellVm {
  no: number
  answered: boolean
}

/** 测验会话视图：questions 与 result 互斥（作答中 / 已交卷出分） */
export interface QuizSessionVm {
  /** 作答期题面列表；交卷后为 null */
  questions: QuizQuestionVm[] | null
  /** 答题卡格子（作答期实时驱动）；交卷后为 null */
  sheet: QuizSheetCellVm[] | null
  /** 已答计数文案（如「已答 3 / 10」）；交卷后为 null */
  answeredLabel: string | null
  /** 交卷门禁说明（含差额，如「还差 2 题」/「全部答完，可以交卷」）；交卷后为 null */
  submitNote: string | null
  /** 未答完为 false（交卷按钮禁用——门禁规则在引擎）；交卷后为 null */
  canSubmit: boolean | null
  /** 速查锁标签文案（进行中锁定 / 交卷后解锁；两态都由引擎成文） */
  lockTag: string
  /** 建议用时提示（每题约一分钟，不强制） */
  suggestLabel: string
  /** 开考时刻（引擎 clock 的 ms 纪元值）：壳的走秒显示 = 引擎格式化(现在 − 起点)，
   *  计时权威在引擎、壳不做规则只刷数字；交卷后为 null（显示切换为冻结的 durationLabel） */
  startedAtMs: number | null
  /** 交卷结果；作答期为 null */
  result: QuizResultVm | null
}

/** 范围树叶子的勾选视图 */
export interface ScopeLeafVm {
  name: string
  on: boolean
}

/* ---- 错题本与待重做（11 票） ---- */

/** 待重做队列行视图（错题本队列卡；badge 预告重做会出变式还是原题 / 隔天门槛） */
export interface RedoRowVm {
  /** 队列条目的原题 id */
  qid: string
  point: string
  pre: string
  post: string
  given: string
  /** 出题预告徽标：「变式 · 未做过」/「原题 · 已隔 N 天」/「今天错的 · 明天才可重做」 */
  badge: string
  /** 隔天（自然日）起可重做；当日错题为 false（行内不出重做按钮） */
  canRedo: boolean
}

/** 错题本行（按考点分组视图）：句子 + 错对形式对照 + 最近错因与日期 */
export interface WrongRowVm {
  qid: string
  pre: string
  post: string
  given: string
  /** 正确形式（复习语境照常展示——做题时藏、复习时留） */
  answer: string
  /** 最近一次错误形式（纯步骤错无判错提交时为 null，只展示正确形式） */
  lastWrong: string | null
  /** 错因标签（练习来源列错因名；测验来源为「测验记错」） */
  causeLabel: string
  /** 最近记错日期（MM-DD） */
  dateLabel: string
  /** 累计记错次数 */
  times: number
  /** 在待重做队列中 */
  inQueue: boolean
  /** 该题的队列条目已隔天可重做 */
  canRedo: boolean
}

/** 错题本按考点分组视图：薄弱排序 + 「只练这个考点」确认文案（引擎成文） */
export interface WrongbookGroupVm {
  point: string
  /** 组头计数（如「5 条错题」） */
  countLabel: string
  /** 薄弱考点标记（条目数并列最多且 ≥2） */
  weak: boolean
  rows: WrongRowVm[]
  /** 「只练这个考点」确认弹窗文案；确认后以临时范围开组（07 票 startPractice(tempPoint)） */
  onlyThis: ConfirmSpec
}

/** 按单词列表视图的行（同一所给词聚合：错过次数求和，考点/错因/日期取最近一次） */
export interface WordRowVm {
  word: string
  times: number
  point: string
  causeLabel: string
  dateLabel: string
}

/** 错题本视图模型：队列 + 双维度（按考点分组 / 按单词列表）同出一份错题数据 */
export interface WrongbookVm {
  /** 错题本条目数（顶栏 tab 常驻 badge 同值；≠ 待重做数——移出队列的题仍是错题档案） */
  badge: number
  /** 队列卡标题（如「待重做 · 6 题」） */
  queueTitle: string
  queue: RedoRowVm[]
  /** 存在隔天可重做的条目（重做入口的可用性） */
  canRedo: boolean
  /** 队列有条目但全部当日错时的说明；可重做 / 空队列为 null */
  redoGateNote: string | null
  /** 错题本非空而队列空时的说明；队列为 null */
  queueEmptyNote: string | null
  /** 按考点分组视图（薄弱排序在前） */
  groups: WrongbookGroupVm[]
  /** 按单词列表视图（错过次数降序） */
  words: WordRowVm[]
  /** 错题本空态提示；有错题为 null */
  emptyHint: string | null
}

/* ---- 学情报告与数据出口（14 票） ---- */

/** 薄弱考点行（二节）：正确率升序排布，低于 60% 标薄弱 */
export interface ReportPointVm {
  point: string
  /** 做过的题数（练过 ∪ 记错的题，按题去重） */
  attempts: number
  /** 按题正确率（0~1；排序用原值，展示走 accuracyLabel） */
  accuracy: number
  /** 正确率文案（如 '45%'） */
  accuracyLabel: string
  /** 做过题数文案（如 '做过 11 题'） */
  attemptsLabel: string
  /** 低于 60% 标薄弱（spec：薄弱考点排序口径） */
  weak: boolean
}

/** 错因分布行（三节）：近 30 条记错的错因计数 */
export interface ReportCauseVm {
  /** 错因名（四类）或「测验记错」（测验来源无步骤错因） */
  label: string
  count: number
  /** 占比文案（如 '40%'；分母 = 窗口内错因计数总和） */
  shareLabel: string
}

/**
 * 学情报告视图模型（14 票）：五节（总体 / 薄弱考点 / 错因分布 / 高频错词 / 待重做）+ 备份提醒常驻。
 * 数字与错题本、练习记录同源（同一份 records/recent 派生）；文本报告（exportReport）从本 vm 成文。
 */
export interface ReportVm {
  /** 一、总体（四块计数 + 空态） */
  overview: {
    practicedLabel: string
    accuracyLabel: string
    wrongLabel: string
    redoLabel: string
    /** 还没有作答数据时的空态提示；有数据为 null */
    emptyNote: string | null
  }
  /** 二、薄弱考点（正确率升序） */
  points: ReportPointVm[]
  /** 正确率口径说明（教师可核） */
  pointsNote: string
  pointsEmptyNote: string | null
  /** 三、错因分布（近 30 条记错） */
  causes: ReportCauseVm[]
  causesNote: string
  causesEmptyNote: string | null
  /** 四、高频错词（与错题本「按单词」维度同源，取前 10） */
  words: WordRowVm[]
  wordsNote: string
  wordsEmptyNote: string | null
  /** 五、待重做 */
  redo: { countLabel: string; note: string }
  /** 备份与恢复（常驻报告页：上次备份时间 + 导出入口 + 导入确认文案） */
  backup: {
    /** 「上次备份：YYYY-MM-DD HH:mm」或未备份提示（含超 7 天的追补句） */
    lastLabel: string
    /** 未备份或距上次超过 7 天 → 提醒色 */
    stale: boolean
    /** 备份内容与导入语义说明 */
    hint: string
    /** 导入前的确认弹窗文案（确认后才覆盖当前档案的学习状态） */
    importConfirm: ConfirmSpec
  }
}

/** 出口文件（14 票）：仅 exportBackup / exportReport 命令的返回携带；壳立即消费触发下载后即弃 */
export interface ExportFileVm {
  kind: 'json' | 'txt'
  /** 含档案名与日期（如 '备份-小林-2026-12-07.json'） */
  filename: string
  content: string
}

/** 确认弹窗文案（引擎成文、壳照抄的通用形状：备份导入 / 题库导入 / 恢复内置 / 只练这个考点共用） */
export interface ConfirmSpec {
  title: string
  body: string
  ok: string
}

/**
 * 题库导入的校验报告视图（06 票）：断言两级分列——题级/结构级是阻断（不过不落库），
 * bank 级形态断言（题数 / 配比 / 叶子覆盖）降为提示。仅 importBank 命令的返回携带。
 */
export interface BankImportVm {
  /** 阻断问题（非空 = 导入被拦下，题库与学习状态完全不动） */
  blockers: string[]
  /** 报告区头句（含阻断计数，引擎成文）；校验通过（无报告区）为 null */
  blockersLabel: string | null
  /** bank 级形态提示：报告里点名、不阻断——个人题库可自由增删 */
  warnings: string[]
  /** 形态提示的头句（含条数，引擎成文）；无提示为 null */
  warningsLabel: string | null
  /** 校验通过后的确认弹窗文案（导入确认语义沿 14 票备份导入）；有阻断时为 null */
  confirm: ConfirmSpec | null
}

/** 题库状态视图（06 票）：当前生效题库的来源行与「恢复内置题库」出口（报告页题库卡渲染） */
export interface BankVm {
  /** 来源行（如「当前生效：导入的题库 · 12 题」） */
  sourceLabel: string
  /** 导入题库生效且带 bank 级形态提示时的说明行；内置题库为 null */
  warningsNote: string | null
  /** 恢复内置题库的确认弹窗文案；内置题库生效时为 null（按钮不出现） */
  restoreConfirm: ConfirmSpec | null
}

/** 范围树组头视图：组态（全选/半选/全不选）与计数文案由引擎成文 */
export interface ScopeGroupVm {
  g: string
  /** on=全选 / part=半选 / off=全不选 */
  state: 'on' | 'part' | 'off'
  /** 组内计数（如「3 / 4 个考点」） */
  count: string
  leaves: ScopeLeafVm[]
}

/** 设置页视图模型（07 票）：两层树 + 档位现值；文案全部出自引擎 */
export interface SettingsVm {
  groups: ScopeGroupVm[]
  /** 范围摘要行（如「当前范围：13 / 27 个考点 —— …」） */
  scopeSummary: string
  /** 空范围守卫提示；非空范围为 null */
  emptyWarning: string | null
  /** 当前练习题数档位值 */
  pcount: number
  /** 当前测验题数档位值 */
  qcount: number
  /** 近期练习次数（1~5） */
  recent: number
}

/* ---- 首页（13 票） ---- */

/** 今日摘要的一块：主值 + 值旁小单位（如「12 题」「67%」「全部 27 / 27」） */
export interface HomeTileVm {
  value: string
  /** 值后的小号单位/对照（如「题」「/ 27」）；无为 null */
  unit: string | null
  label: string
}

/** 练习/测验大入口：头部副注（题数随档位）+ 主按钮文案 */
export interface HomeEntryVm {
  /** 头部副注（如「10 题 · 一组十分钟内收尾」） */
  note: string
  action: string
}

/** 首页视图模型：今日摘要 + 大小入口 + 出题说明；文案全部出自引擎，壳零派生计算 */
export interface HomeVm {
  /** 头部标签（如「小林的主场」） */
  titleTag: string
  /** 今日摘要空态行（当日还没做完过题）；有数据为 null——今日两块随之隐去，不出现空仪表 */
  todayEmpty: string | null
  /** 摘要块（有数据 5 块：今日练/正确率/待重做/当前范围/本轮进度；空态 3 块常驻） */
  tiles: HomeTileVm[]
  practiceEntry: HomeEntryVm
  quizEntry: HomeEntryVm
  /** 「出题怎么选」练习行（一轮制；与 07 票行为一致） */
  algoPractice: string
  /** 「出题怎么选」测验行（近期跟随；N = 设置值，与 09 票行为一致） */
  algoQuiz: string
}

/**
 * 首访方法页引导（15 票，spec 故事 62）：弹窗文案。只在「创建本浏览器第一个档案」的
 * 成功响应里非 null——出现的同时引擎已落档 wt.onboard，看方法页 / 跳过（含 Esc）
 * 都不会再出现；两键都只是壳层导航收尾，没有对应的引擎命令。
 */
export interface OnboardingVm {
  title: string
  body: string
  /** 主按钮（进方法页）文案 */
  viewLabel: string
  /** 次按钮（跳过）文案 */
  skipLabel: string
}

/** 档案命令的返回视图模型：UI 壳所需的一切（导航意图与提示文案也在其中，壳不做派生计算） */
export interface AppVm {
  /** 命令是否生效（false = 被引擎拒绝，状态未变，notice 说明原因） */
  ok: boolean
  /** 档案选择页：档案卡片（索引顺序） */
  profiles: ProfileCardVm[]
  /** 无档案时的选择页空态提示；有档案时为 null */
  pickHint: string | null
  /** 当前档案（未进入任何档案时为 null） */
  current: ProfileCardVm | null
  /** 新建档案编辑器预选的头像色（默认色规则在引擎，壳直接使用） */
  suggestedAv: number
  /** 练习会话视图（无进行中的练习、或档案切换后为 null） */
  practice: PracticeSessionVm | null
  /** 测验会话视图（无进行中的测验、或档案切换后为 null） */
  quiz: QuizSessionVm | null
  /** 错题本视图（未进入档案时为 null——错题数据按档案隔离） */
  wrongbook: WrongbookVm | null
  /** 首页视图（未进入档案时为 null——摘要与范围按档案隔离） */
  home: HomeVm | null
  /** 速查表浮层的提示行：作答期说明「只有全表、无本题相关」（q6），其余为通用说明 */
  cheatNote: string
  /** 速查表顶栏按钮锁定（测验进行中锁定置灰、交卷解锁；规则在引擎，壳只应用） */
  cheatLocked: boolean
  /** 速查表顶栏按钮文案（锁定态点名「测验中锁定」；随状态变化的文案出自引擎） */
  cheatLabel: string
  /** 设置页视图（未进入档案时为 null——设置按档案存） */
  settings: SettingsVm | null
  /** 学情报告视图（未进入档案时为 null——报告数据按档案隔离） */
  report: ReportVm | null
  /** 导出文件（仅导出命令的返回非 null；壳消费触发下载后即弃） */
  file: ExportFileVm | null
  /** 题库状态（报告页题库卡：来源行 / 形态提示 / 恢复出口；未进入档案时为 null——与 report 同门槛） */
  bank: BankVm | null
  /** 题库导入校验报告（仅 importBank 命令的返回非 null；壳渲染进报告页题库卡） */
  bankImport: BankImportVm | null
  /** 首访方法页引导（仅创建第一个档案的成功响应非 null；出现即已落档，不会再次出现） */
  onboarding: OnboardingVm | null
  /** 命令后的导航意图：'pick' 回选择页、'home' 进首页、'practice' 进练习页、'quiz' 进测验页；null = 原地不动 */
  nav: 'pick' | 'home' | 'practice' | 'quiz' | null
  /** 一次性提示（欢迎语 / 操作结果 / 拒绝原因）；null = 无 */
  notice: string | null
}

/** 引擎对外只暴露命令式 API；命令面逐票长出（validateBank / selectProfile / startPractice / …）。 */
export interface Engine {
  readonly state: Readonly<EngineState>
  /** 题库校验命令（02 票）：报告是视图模型，可直接呈现 */
  validateBank(): BankValidationReport
  /** 打开应用（03 票）：载入档案索引、判定旧键迁移；每次加载的第一个命令 */
  openApp(): AppVm
  /** 进入档案：设会话当前档案，返回欢迎语并导航到首页 */
  selectProfile(profileId: string): AppVm
  /** 新建档案（名字 + 5 色头像），持久化到自己的命名空间 */
  createProfile(input: ProfileInput): AppVm
  /** 改名 / 换头像色 */
  renameProfile(profileId: string, input: ProfileInput): AppVm
  /** 删除档案：清掉其命名空间全部键；最后一个档案不可删 */
  deleteProfile(profileId: string): AppVm
  /* ---- 设置（07 票：范围树 + 题数档位 + 近期练习次数，按档案持久化） ---- */
  /** 改题数档位 / 近期练习次数；档位外的值整单拒绝、状态不变 */
  updateSettings(patch: { pcount?: number; qcount?: number; recent?: number }): AppVm
  /** 勾/勾掉一个叶子考点（未知叶子拒绝） */
  setScopeLeaf(leaf: string, on: boolean): AppVm
  /** 组头反转：组内全选 → 全不选，否则 → 全选（未知组拒绝） */
  setScopeGroup(group: string): AppVm
  /** 恢复默认全部 */
  selectAllScope(): AppVm
  /** 清空范围（允许，但出题入口会给守卫提示） */
  clearScope(): AppVm
  /* ---- 练习（04 票状态机；07 票起抽题走范围 + 一轮制，tempPoint 为临时范围） ---- */
  /** 开一组练习：范围内一轮制抽题；传 tempPoint 则以临时范围开组（不改长期范围） */
  startPractice(tempPoint?: string): AppVm
  /** 「标成分」开关（主动求助）：题面句按成分着色，只标成分、不含词性/考点/答案 */
  toggleMark(): AppVm
  /** 第 1 步选词性：错选记拦截（文字版判定依据），对则进第 2 步 */
  pickPos(pos: Pos): AppVm
  /** 第 2 步点选/取消一个考点 chip（02 票多选暂存，不判分；判分在「确定」） */
  togglePoint(option: string): AppVm
  /** 第 2 步「确定」提交：宽容判对——选中集合含主考点且不含任何未标注项（判分集合 = 主 ∪ 副考点）
   *  即进第 3 步；否则每个未标注的已选项各记一次「考点判错」，已选集合保留、文字线索出现，可改选重交 */
  submitPoints(): AppVm
  /** 第 3 步提交形式：规范化后与答案全等判对（考试同口径），否则查 wrong 映射归因 */
  submitFill(text: string): AppVm
  /* ---- 第 3 步点选构造（04 票：拼装区与打字并存，判分口径零改动） ---- */
  /** 点一个拼装块线性追加到答案末尾（块对此刻串不可接则拒绝；同步输入草稿） */
  tapBuildTile(index: number): AppVm
  /** 「⌫」退格删末块（清到零块时输入草稿一并清空） */
  backspaceBuild(): AppVm
  /** 「清空」重拼（清到零块时输入草稿一并清空） */
  clearBuild(): AppVm
  /** 第 3 步判错后直接看解析：本题记为错并进错题本/待重做队列 */
  revealAnswer(): AppVm
  /** 展开/收起已完成步骤的重看内容 */
  toggleStepDetail(step: 1 | 2 | 3): AppVm
  /** 解析后推进：下一题或组末小结 */
  nextQuestion(): AppVm
  /* ---- 错题本与重做（11 票：隔天门槛 / 变式优先 / 全链路对才移出 / 再错排最前） ---- */
  /** 开始重做：待重做队列里隔天（自然日）的条目全部入组（错题驱动，不受设置范围影响）；
   *  每条优先出同考点未做过的变式题，用尽回退原题；走练习模式，全链路对才移出队列 */
  startRedo(): AppVm
  /* ---- 测验（08 票考试体验与交卷判分；09 票组卷跟随近期练习；10 票复盘讲解） ---- */
  /** 开一张卷：按近期练习组的考点频次加权组卷、同考点内三级回退链回避近期原题（卷面零提示）；
   *  空态（新档案/无近期数据/范围刚改）退回范围内考频配比；连续作答、无提示、不判步骤 */
  startQuiz(): AppVm
  /** 登记一题作答原文（实时驱动答题卡与交卷门禁；空白不算已答；判分只在交卷时发生） */
  setQuizAnswer(index: number, text: string): AppVm
  /** 交卷：全卷统一按规范化口径判分（与练习一致）、只记对/错进错题本、冻结用时并出分 */
  submitQuiz(): AppVm
  /** 复盘行展开/收起切换（错题默认展开、对题默认收起；按卷内题号寻址，仅交卷后可用） */
  toggleReviewItem(no: number): AppVm
  /* ---- 出口（14 票：JSON 备份 / 导入恢复 / 文本报告；05 票：题库 JSON 导出） ---- */
  /** 一键导出当前档案的 JSON 备份（完整档案状态 + schemaVersion），并刷新「上次备份时间」 */
  exportBackup(): AppVm
  /** 导入 JSON 备份恢复到**当前档案**的命名空间（档案名与头像不变，其他档案不受影响） */
  importBackup(text: string): AppVm
  /** 导出可读学情报告文本（五节、UTF-8 纯文本、微信可发；文件名含档案名与日期） */
  exportReport(): AppVm
  /** 导出当前生效的题库为 JSON（完整题库 + 题库 schemaVersion + 逐字段注释模板；文件名含日期） */
  exportBank(): AppVm
  /* ---- 题库导入（06 票：导入即校验，不过不落库；确认语义沿 14 票备份导入） ---- */
  /** 校验并暂存待导入题库：题级断言不过 → vm.bankImport 报告 + 拒绝（题库与学习状态不动）；
   *  通过（bank 级形态断言降为提示）→ vm.bankImport.confirm 携带确认弹窗文案，等确认命令落库 */
  importBank(text: string): AppVm
  /** 确认落库：暂存的导入题库即时生效并持久化（此后打开应用优先加载），学习状态不动 */
  confirmBankImport(): AppVm
  /** 恢复内置题库（确认文案在 vm.bank.restoreConfirm）：移除已导入题库、回到内置题库 */
  restoreBank(): AppVm
}
