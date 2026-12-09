/**
 * 练习会话（04 票）：三步作答状态机、判分归因、错因记档——全部纯逻辑，零 DOM。
 * 会话是内存态（刷新即弃）；resolved 时把该题错因与错题记录原子落档（按档案命名空间）。
 * 抽题本票为全范围简单随机（正式一轮制在 07 票）。
 */
import type { Pos, QuestionRecord, WrongType } from '../data/types'
import type { BuildTile } from '../data/tiles'
import { POS, TILE_SETS } from '../data'
import { canonicalForm } from './normalize'
import { applyTile } from './tilebuild'
import { profileKey, readDoc, writeDoc } from './persistence'
import type {
  BuildVm,
  ExplainVm,
  PickVm,
  PracticeQuestionVm,
  PracticeSessionVm,
  PracticeSummaryVm,
  StorageAdapter,
  StepVm,
  WrongCause,
  Rng,
} from './types'

/** 步骤名（固定三步：判词性 → 选考点 → 填形式） */
export const STEP_NAMES: Readonly<Record<1 | 2 | 3, string>> = { 1: '判词性', 2: '选考点', 3: '填形式' }

/* ---- 单题作答轨迹（会话态，不持久化） ---- */

/** 第 3 步一次判错提交的归因 */
export interface FillAttempt {
  attempt: string
  type: WrongType
  rule: string
}

export interface QuestionProgress {
  stage: 1 | 2 | 3
  resolved: boolean
  /** 走了「直接看解析」 */
  revealed: boolean
  posWrongPicks: Pos[]
  /** 第 2 步的未标注错选项累计（按项记账：每次被拦提交把其中每个未标注已选项记一次；口径与第 1 步连错连记同粒度） */
  pointWrongPicks: string[]
  /** 第 2 步多选暂存集合（chips 点选增减，「确定」才判分；被拦后保留供改选重交） */
  pointSelected: string[]
  /** 第 2 步有过被拦的「确定」提交（文字线索出现的门——漏主考点而无未标注项的提交不记账，但线索仍要出） */
  pointBlocked: boolean
  /** 考点选项的显示序（开题时经 rng 洗牌定死——题库存储序正确项恒居首，照抄即可被位置猜对） */
  pointOrder: string[]
  /** 全部判错提交（归因逐次记录，错因计数按类累计） */
  fills: FillAttempt[]
  lastFill: string
  /** 第 3 步拼装块序列（下标指向 buildTilesOf 的块表；04 票，点选追加、⌫/清空收敛） */
  buildSeq: number[]
  expanded: Record<1 | 2 | 3, boolean>
  /** 「标成分」开关（主动求助）：开启后题面句按成分着色（06 票） */
  marked: boolean
}

export function freshProgress(pointOptions: readonly string[], rng: Rng): QuestionProgress {
  return {
    stage: 1,
    resolved: false,
    revealed: false,
    posWrongPicks: [],
    pointWrongPicks: [],
    pointSelected: [],
    pointBlocked: false,
    pointOrder: shuffle(pointOptions, rng),
    fills: [],
    lastFill: '',
    buildSeq: [],
    expanded: { 1: false, 2: false, 3: false },
    marked: false,
  }
}

export interface PracticeSession {
  queue: QuestionRecord[]
  idx: number
  /** 当前题作答轨迹；组末小结后为 null */
  prog: QuestionProgress | null
  clean: number
  flawed: number
  /** 临时范围（错题本「只练这个考点」发起；null = 非临时范围组） */
  tempPoint: string | null
  /**
   * 重做会话（错题本「重做」发起）：非 null 时本组由待重做队列驱动（不受设置范围影响）；
   * 第 i 项 = 第 i 题结算的队列条目 qid（原题 id——即使实出的是变式题，移出/排最前都落在原题条目上）。
   */
  redoTargets: string[] | null
  /** 本轮进度快照（开组时算好）：池内此前已做数 / 池总数——临时范围与重做组不显示，null */
  roundPrior: number | null
  roundTotal: number | null
}

/** Fisher-Yates 洗牌（引擎内一切随机只经注入的 rng） */
export function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/* ---- 判分与归因（spec：与考试同口径） ---- */

/** 查不到映射时的默认归因（形式错 + 通用规则提示） */
export function defaultFillWrong(point: string): { type: WrongType; rule: string } {
  return {
    type: '形式错',
    rule: `对照第 2 步的考点「${point}」：变形规则没套对，可在解析的线索清单里逐条核对。`,
  }
}

/* ---- 错因记档与错题数据（按档案持久化；11 票在此之上长出重做语义） ---- */

/** 错题本条目（双维度视图模型在 11 票；这里只落数据） */
export interface WrongRecord {
  qid: string
  /** 累计记错次数 */
  times: number
  /** 最近记错时间（ms） */
  lastAt: number
  /** 最近一次记错的错因（可多条） */
  causes: WrongCause[]
  /** 最近一次判错的错误形式（无判错提交——纯步骤错——为空串；展示用 '' → null 的换算在 vm） */
  lastWrong: string
}

/** 待重做队列项（隔天可做/变式优先/再错排最前：11 票 wrongbook.ts） */
export interface RedoItem {
  qid: string
  queuedAt: number
}

/* ---- 每日练习计数（13 票首页「今日练 / 今日正确率」的数据源） ---- */

/** 一天的练习计数：练习/重做按题累计，测验按卷累计（交卷一次记全卷） */
export interface DailyCount {
  /** 做完的题数（按次计：练习/重做每 resolved 一题 +1，测验交卷 +卷面题数） */
  done: number
  /** 全对题数（练习「一次过关」+ 测验判对——与错题本「记错」的边界一致） */
  clean: number
}

/** daily 保留的天数（日期键倒序裁剪，防无界增长；量级对齐报告的「近 30 条」） */
export const DAILY_KEEP = 30

/** 本地日历日键（YYYY-MM-DD）——与隔天门槛（dayGap）同一「自然日」口径 */
export function dayKey(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** 读今日计数（缺日为零值；首页摘要与累计共用） */
export function todayCount(daily: Record<string, DailyCount>, now: number): DailyCount {
  return daily[dayKey(now)] ?? { done: 0, clean: 0 }
}

/** 今日计数累加（练习一题 {1, clean?1:0}；测验一卷 {题数, 判对数}）并裁到最近 DAILY_KEEP 天 */
export function bumpDaily(
  daily: Record<string, DailyCount>,
  now: number,
  done: number,
  clean: number,
): Record<string, DailyCount> {
  const key = dayKey(now)
  const prev = daily[key] ?? { done: 0, clean: 0 }
  const next = { ...daily, [key]: { done: prev.done + done, clean: prev.clean + clean } }
  const keys = Object.keys(next).sort() // 键形 YYYY-MM-DD，字典序即日期序
  for (const k of keys.slice(0, Math.max(0, keys.length - DAILY_KEEP))) delete next[k]
  return next
}

/**
 * 待重做入队 / 提前（队列唯一写路径，练习与测验共用）：
 * 已在队列的题再错 → 提到**最前**并刷新入队时间（「隔天可重做」从再错当天重新起算）；
 * 新错 → 排到队尾（先错先重做）。
 */
export function redoEnqueue(redo: RedoItem[], qid: string, now: number): RedoItem[] {
  if (redo.some((r) => r.qid === qid)) return [{ qid, queuedAt: now }, ...redo.filter((r) => r.qid !== qid)]
  return [...redo, { qid, queuedAt: now }]
}

/** 档案学习记录（wt.<id>.records 一份文档原子读写） */
export interface ProfileRecords {
  /** 错因四类累计计数 */
  causes: Record<WrongCause, number>
  wrongbook: WrongRecord[]
  redo: RedoItem[]
  /** 每日练习计数（键 = 本地日历日 YYYY-MM-DD，只保最近 DAILY_KEEP 天） */
  daily: Record<string, DailyCount>
}

/** 错因四类运行时清单（WrongCause 的单源伴随：默认零值计数与学情报告的分布统计共用） */
export const WRONG_CAUSES: readonly WrongCause[] = ['词性判错', '考点判错', '形式错', '拼写错']

const RECORDS_LEAF = 'records'

export function emptyRecords(): ProfileRecords {
  return {
    causes: Object.fromEntries(WRONG_CAUSES.map((c) => [c, 0])) as ProfileRecords['causes'],
    wrongbook: [],
    redo: [],
    daily: {},
  }
}

/** 读入校验：daily 只收 {done, clean} 均为非负整数的日条目（脏键丢弃；读档与备份解析共用） */
export function validDaily(raw: unknown): Record<string, DailyCount> {
  if (typeof raw !== 'object' || raw === null) return {}
  const out: Record<string, DailyCount> = {}
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v !== 'object' || v === null) continue
    const { done, clean } = v as Record<string, unknown>
    if (
      Number.isInteger(done) && (done as number) >= 0 &&
      Number.isInteger(clean) && (clean as number) >= 0
    ) {
      out[k] = { done: done as number, clean: clean as number }
    }
  }
  return out
}

/** 读档案学习记录：缺键/损坏 → 空记录（含全部四类零值计数） */
export function loadRecords(storage: StorageAdapter, profileId: string): ProfileRecords {
  const doc = readDoc<ProfileRecords>(storage, profileKey(profileId, RECORDS_LEAF))
  if (!doc) return emptyRecords()
  const base = emptyRecords()
  return { ...base, ...doc, causes: { ...base.causes, ...doc.causes }, daily: validDaily(doc.daily) }
}

export function saveRecords(storage: StorageAdapter, profileId: string, records: ProfileRecords): void {
  writeDoc(storage, profileKey(profileId, RECORDS_LEAF), records)
}

/**
 * 一题 resolved 时落档（唯一写点，原子）：错因四类计数累计、错题本 upsert（含最近错误形式）、待重做入队。
 * clean（一次过关）不产生任何记录；flawed/failed 记入错题本与队列。
 */
export function commitResolution(
  records: ProfileRecords,
  q: QuestionRecord,
  prog: QuestionProgress,
  now: number,
): ProfileRecords {
  const causes: WrongCause[] = []
  if (prog.posWrongPicks.length > 0) {
    records.causes.词性判错 += prog.posWrongPicks.length
    causes.push('词性判错')
  }
  if (prog.pointWrongPicks.length > 0) {
    records.causes.考点判错 += prog.pointWrongPicks.length
    causes.push('考点判错')
  }
  for (const f of prog.fills) {
    records.causes[f.type] += 1
    if (!causes.includes(f.type)) causes.push(f.type)
  }
  if (prog.revealed || prog.fills.length > 0 || prog.posWrongPicks.length > 0 || prog.pointWrongPicks.length > 0) {
    const lastFill = prog.fills[prog.fills.length - 1]
    const existing = records.wrongbook.find((w) => w.qid === q.id)
    if (existing) {
      existing.times += 1
      existing.lastAt = now
      existing.causes = causes
      existing.lastWrong = lastFill?.attempt ?? ''
    } else {
      records.wrongbook.push({ qid: q.id, times: 1, lastAt: now, causes, lastWrong: lastFill?.attempt ?? '' })
    }
    records.redo = redoEnqueue(records.redo, q.id, now) // 再错提最前、新错排队尾（11 票重做语义）
  }
  return records
}

/** 一次过关 = 三步均无错选且未揭示（首填即对由 resolved 且 fills 为空保证） */
export function isCleanPass(prog: QuestionProgress): boolean {
  return (
    !prog.revealed &&
    prog.posWrongPicks.length === 0 &&
    prog.pointWrongPicks.length === 0 &&
    prog.fills.length === 0
  )
}

/* ---- 视图模型（引擎唯一出口形状；壳零派生计算） ---- */

/** 判分集合 = { 主考点 } ∪ 副考点（宽容判对的「已标注」边界；01 票 schema 的消费点） */
export function judgingSetOf(q: QuestionRecord): Set<string> {
  return new Set([q.point, ...(q.subPoints ?? [])])
}

/** 讲解语境的考点点名：主考点，有副考点标注时后括注（done 小结与解析共用；作答期绝不出现） */
function pointLabel(q: QuestionRecord): string {
  return q.subPoints?.length ? `${q.point}（副：${q.subPoints.join('、')}）` : q.point
}

/** chip 锁定档：'all' = done 重看全禁用；'missed' = 只禁错选（第 1 步单选点选即判）；'none' = 全可点（第 2 步多选，取消错项改选重交） */
type PickLock = 'all' | 'missed' | 'none'

/** 第 3 步拼装块表：原形块居首 + 所给词词性的固定全量集合（静态单源，不裁剪不排序） */
export function buildTilesOf(q: QuestionRecord): readonly BuildTile[] {
  return [{ kind: 'word', text: canonicalForm(q.given) }, ...TILE_SETS[q.pos]]
}

/** 把已拼块序列折算成串（点选时逐块校验过可接、追加/退格只动末尾，前缀不变性保证全程可折算） */
export function foldBuild(seq: readonly number[], tiles: readonly BuildTile[]): string {
  let s = ''
  for (const i of seq) s = applyTile(s, tiles[i]!) ?? s
  return s
}

/**
 * 拼装状态的唯一写路径（点块/退格/清空三命令共用，沿 redoEnqueue 先例）：
 * 换块序列的同时同步输入草稿 lastFill——「点块即接管输入框」，清到零块即清草稿。
 * 单向同步：打字本身不写 lastFill（打字草稿存活在 DOM，直到下一次拼装或提交接管）。
 */
export function setBuild(prog: QuestionProgress, seq: readonly number[], q: QuestionRecord): void {
  prog.buildSeq = [...seq]
  prog.lastFill = foldBuild(prog.buildSeq, buildTilesOf(q))
}

function pickStates(
  options: readonly string[],
  marks: { picked?: readonly string[]; missed?: readonly string[]; on?: readonly string[]; lock: PickLock },
): PickVm[] {
  return options.map((label) => {
    const state = marks.missed?.includes(label) ? 'missed' : marks.picked?.includes(label) ? 'picked' : 'idle'
    return {
      label,
      state,
      on: marks.on?.includes(label) ?? false,
      disabled: marks.lock === 'all' || (marks.lock === 'missed' && state === 'missed'),
    }
  })
}

/** 第 3 步拼装区视图：块表单源 + 已折算串 + 逐块可接性（disabled）——作答中才有 */
function buildVmOf(q: QuestionRecord, prog: QuestionProgress): BuildVm {
  const tiles = buildTilesOf(q)
  const built = foldBuild(prog.buildSeq, tiles)
  return {
    tiles: tiles.map((t) => ({ kind: t.kind, text: t.text, disabled: applyTile(built, t) === null })),
    built,
    canBackspace: prog.buildSeq.length > 0,
  }
}

function stepVm(step: 1 | 2 | 3, q: QuestionRecord, prog: QuestionProgress): StepVm {
  const done = prog.resolved || step < prog.stage
  const state: StepVm['state'] = done ? 'done' : step === prog.stage ? 'active' : 'ghost'
  // 错选/判错只可能发生在已作答过的步骤上——ghost 步骤这些字段天然为 null
  const common = {
    step,
    name: STEP_NAMES[step],
    state,
    expanded: prog.expanded[step],
    build: step === 3 && !done ? buildVmOf(q, prog) : null,
    intercept:
      step === 1 && prog.posWrongPicks.length > 0
        ? { wrongPick: prog.posWrongPicks[prog.posWrongPicks.length - 1]!, why: q.icptWhy }
        : null,
    hint: step === 2 && prog.pointBlocked ? q.pointHint : null,
    lastFill: step === 3 && prog.lastFill ? prog.lastFill : null,
    fillWrong: step === 3 && prog.fills.length > 0 ? prog.fills[prog.fills.length - 1]! : null,
  }
  if (state === 'ghost') {
    return { ...common, summary: null, picks: null }
  }
  if (!done) {
    return {
      ...common,
      summary: null,
      picks:
        step === 1
          ? pickStates(POS, { missed: prog.posWrongPicks, lock: 'missed' })
          : step === 2
            ? // 作答期只标错项与暂存态，绝不标出主/副考点（泄底纪律）；错选项保持可点（取消重选）
              pickStates(prog.pointOrder, { missed: prog.pointWrongPicks, on: prog.pointSelected, lock: 'none' })
            : null,
    }
  }
  const summary =
    step === 1
      ? {
          ok: prog.posWrongPicks.length === 0,
          text:
            prog.posWrongPicks.length === 0
              ? `词性：${q.pos}`
              : `选了${prog.posWrongPicks.join('、')} → 正确：${q.pos}`,
        }
      : step === 2
        ? {
            ok: prog.pointWrongPicks.length === 0,
            text:
              prog.pointWrongPicks.length === 0
                ? `考点：${pointLabel(q)}`
                : `选了${prog.pointWrongPicks.join('、')} → 正确：${pointLabel(q)}`,
            }
        : {
            ok: prog.fills.length === 0 && !prog.revealed,
            text:
              prog.fills.length === 0 && !prog.revealed
                ? `形式：${q.answer}`
                : `填了${[...prog.fills.map((f) => f.attempt), ...(prog.revealed ? ['（看解析）'] : [])].join('、')} → 正确：${q.answer}`,
          }
  return {
    ...common,
    summary,
    picks:
      step === 1
        ? pickStates(POS, { picked: [q.pos], missed: prog.posWrongPicks, lock: 'all' })
        : step === 2
          ? // done 重看标出整个判分集合（主 + 副都算定选）与记过账的错项
            pickStates(prog.pointOrder, { picked: [...judgingSetOf(q)], missed: prog.pointWrongPicks, lock: 'all' })
          : null,
  }
}

function explainVm(q: QuestionRecord, prog: QuestionProgress): ExplainVm {
  const clean = isCleanPass(prog)
  const outcome: ExplainVm['outcome'] = clean ? 'clean' : prog.revealed ? 'failed' : 'flawed'
  const banner = clean
    ? '一次过关 · 全链路正确，无拦截'
    : outcome === 'flawed'
      ? '最终填对 · 中途错因已记入错题本'
      : '本题记错 · 已进错题本与待重做队列'
  const causeLine = `词性判错 ×${prog.posWrongPicks.length} · 考点判错 ×${prog.pointWrongPicks.length} · 形式/拼写错 ×${prog.fills.length}`
  // 图解档 / 线索档单点决定：档位标签与图解数据同源，避免同判别式散开两处
  const tier: Pick<ExplainVm, 'modeTag' | 'diagram'> = q.hard
    ? { modeTag: '图解档 · 成分分析', diagram: q.diagram ?? null }
    : { modeTag: '线索档 · 关键词线索', diagram: null }
  return {
    outcome,
    banner,
    point: pointLabel(q), // 主考点后括注副考点（讲解语境；归因统计仍按主考点）
    ...tier,
    clues: q.clues,
    cheatRefs: q.cheatRefs,
    causeLine,
  }
}

export function questionVm(session: PracticeSession): PracticeQuestionVm | null {
  if (session.prog === null) return null
  const q = session.queue[session.idx]!
  const prog = session.prog
  return {
    no: session.idx + 1,
    total: session.queue.length,
    pre: q.pre,
    post: q.post,
    given: q.given,
    stage: prog.stage,
    resolved: prog.resolved,
    /** 解析后空格里展示的正确形式；作答期为 null（防泄底由类型形状保证） */
    answer: prog.resolved ? q.answer : null,
    marked: prog.marked,
    markLabel: prog.marked ? '收起成分' : '标成分',
    parts: q.parts,
    intercepts: prog.posWrongPicks.length + prog.pointWrongPicks.length,
    railNote: `拦截 ${prog.posWrongPicks.length + prog.pointWrongPicks.length} 次 · 全链路对才算过关`,
    steps: [stepVm(1, q, prog), stepVm(2, q, prog), stepVm(3, q, prog)],
    explain: prog.resolved ? explainVm(q, prog) : null,
    nextLabel: prog.resolved ? (session.idx < session.queue.length - 1 ? '下一题' : '本组小结') : null,
  }
}

export function sessionVm(session: PracticeSession | null): PracticeSessionVm | null {
  if (!session) return null
  // 临时范围横幅与进度行说明：全程（题面与组末小结）都随会话携带，文案出自引擎
  const tempScope = session.tempPoint
    ? {
        point: session.tempPoint,
        banner: `临时范围 · ${session.tempPoint} —— 仅本次练习生效，设置页的长期范围保持不变`,
      }
    : null
  // 本轮进度随组内作答推进（开组快照 + 本组已解决数；重置开新轮后从 0 起）
  const done = session.roundPrior !== null ? session.roundPrior + session.clean + session.flawed : null
  const modeNote = session.tempPoint
    ? '临时范围 · 仅本次生效'
    : session.redoTargets
      ? `重做 · 待重做队列 ${session.queue.length} 题 · 不受设置范围影响`
      : `本轮进度 ${done} / ${session.roundTotal} · 范围内随机、不重复（一轮制）`
  const sessionNote = `${modeNote} · 一组 ${session.queue.length} 题 · 题卡不带考点标签`
  const question = questionVm(session)
  if (question) {
    return { question, summary: null, progressLabel: `第 ${question.no} / ${question.total} 题`, tempScope, sessionNote }
  }
  const counts = `共 ${session.queue.length} 题：一次过关 ${session.clean} 题、记错 ${session.flawed} 题`
  const summary: PracticeSummaryVm = session.redoTargets
    ? {
        title: '这组重做完成',
        total: session.queue.length,
        clean: session.clean,
        flawed: session.flawed,
        line: `共 ${session.queue.length} 题：全链路对 ${session.clean} 题、再错 ${session.flawed} 题`,
        note:
          session.flawed > 0
            ? '全链路对的题已移出待重做队列；再错的题回到队列最前，明天起可以再重做。重做只看待重做队列，不受设置范围影响。'
            : '这组的错题已全部移出待重做队列——全链路对才算掌握。重做不受设置范围影响。',
      }
    : {
        title: session.tempPoint ? '这组临时范围练习完成' : '这一组练完了',
        total: session.queue.length,
        clean: session.clean,
        flawed: session.flawed,
        line: counts,
        note: session.tempPoint
          ? '下一组自动从这个考点没做过的题里随机抽（临时范围不改动设置页的长期范围）；记错的题已进错题本与待重做队列（隔天可重做）。'
          : '下一组自动从本轮没做过的题里随机抽，全部做完会自动重开一轮并重新洗牌；记错的题已进错题本与待重做队列（隔天可重做）。',
      }
  return { question: null, summary, progressLabel: null, tempScope, sessionNote }
}

/* ---- 判分（规范化 + wrong 映射归因；练习与测验同口径） ---- */

export function gradeFill(
  q: QuestionRecord,
  raw: string,
): { correct: true } | { correct: false; attribution: { type: WrongType; rule: string }; attempt: string } {
  const attempt = raw.trim()
  const v = canonicalForm(attempt)
  if (v === canonicalForm(q.answer)) return { correct: true }
  const mapped = q.wrong[v]
  return { correct: false, attribution: mapped ?? defaultFillWrong(q.point), attempt }
}
