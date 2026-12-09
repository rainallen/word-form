import type {
  AppVm,
  BankImportVm,
  BankVm,
  Engine,
  EngineDeps,
  EngineState,
  ExportFileVm,
  ProfileInput,
  ProfileRecord,
  ReportVm,
} from './types'
import { SEED_BANK } from '../data'
import type { Bank, QuestionRecord } from '../data/types'
import { validateBank } from './validate'
import {
  allocateProfileId,
  fallbackIndex,
  loadIndex,
  loadProfileRecord,
  migrateLegacyKeys,
  removeProfileKeys,
  saveIndex,
  saveProfileRecord,
  type ProfileIndex,
} from './profiles'
import { ONBOARDING_PROMPT, loadOnboarded, saveOnboarded } from './onboard'
import {
  applyPatch,
  allLeaves,
  defaultSettings,
  emptyScopeNotice,
  loadSettings,
  saveSettings,
  settingsVm,
  type Settings,
} from './settings'
import {
  bumpDaily,
  buildTilesOf,
  commitResolution,
  foldBuild,
  freshProgress,
  gradeFill,
  isCleanPass,
  judgingSetOf,
  loadRecords,
  redoEnqueue,
  saveRecords,
  sessionVm,
  setBuild,
  type PracticeSession,
  type ProfileRecords,
  type QuestionProgress,
} from './practice'
import { drawRound, loadRound, markDone, saveRound } from './round'
import { commitGroup, loadRecent, markEver, saveRecent } from './recent'
import { applyTile } from './tilebuild'
import { assembleQuiz, commitQuizWrongs, gradeQuiz, isAnswered, quizVm, type QuizSession, type QuizWrong } from './quiz'
import { isRedoEligible, pickRedoServing, wrongbookVm } from './wrongbook'
import { PROFILES_KEY, SCHEMA_VERSION, legacyKeys } from './persistence'
import { BANK_STORE_KEY, buildBankExport, checkImportable, loadStoredBank, parseBankImport } from './bankio'
import {
  applyBackup,
  buildBackup,
  exportFilename,
  loadBackupMeta,
  parseBackup,
  reportText,
  reportVm,
  saveBackupMeta,
} from './report'
import { homeVm } from './home'

export type {
  Engine,
  EngineDeps,
  EngineState,
  StorageAdapter,
  Clock,
  Rng,
  AppVm,
  BuildTileVm,
  BuildVm,
  OnboardingVm,
  ProfileCardVm,
  ProfileInput,
  ProfileRecord,
  ExplainVm,
  PickVm,
  PracticeQuestionVm,
  PracticeSessionVm,
  PracticeSummaryVm,
  ScopeGroupVm,
  ScopeLeafVm,
  SettingsVm,
  StepVm,
  WrongCause,
} from './types'
export type { BankIssue, BankValidationReport } from './validate'
export type {
  DailyCount,
  FillAttempt,
  PracticeSession as PracticeSessionState,
  ProfileRecords,
  QuestionProgress,
  RedoItem,
  WrongRecord,
} from './practice'
export type { Settings, SettingsPatch } from './settings'
export type {
  HomeEntryVm,
  HomeTileVm,
  HomeVm,
  QuizQuestionVm,
  QuizResultVm,
  QuizReviewDetailVm,
  QuizReviewRowVm,
  QuizReviewWrongVm,
  QuizSessionVm,
  QuizSheetCellVm,
  RedoRowVm,
  WordRowVm,
  WrongRowVm,
  WrongbookGroupVm,
  WrongbookVm,
  ReportVm,
  ReportPointVm,
  ReportCauseVm,
  ExportFileVm,
  BankImportVm,
  BankVm,
} from './types'
export type { BackupData } from './report'
export { formatDuration } from './quiz'
export {
  PRACTICE_COUNT_OPTIONS,
  PRACTICE_COUNT_DEFAULT,
  QUIZ_COUNT_OPTIONS,
  QUIZ_COUNT_DEFAULT,
  RECENT_MIN,
  RECENT_MAX,
  RECENT_DEFAULT,
  emptyScopeNotice,
} from './settings'

/** 头像色档位数（spec：档案字段——头像色 5 色）；壳渲染选色器同用此值 */
export const AVATAR_COLORS = 5

/** 名字上限（对齐原型 maxlength=8；引擎是权威，壳只转发） */
export const NAME_MAX = 8

/** bank 级形态断言的口径短语（题数 / 配比 / 叶子覆盖）——降为提示的说明文案单源 */
const BANK_SHAPE_NOTE = '题数 / 配比 / 叶子覆盖'

/**
 * 创建领域引擎。构造只完成依赖注入、零副作用（不写 storage）；
 * 一切状态变化须经命令发生。题库默认种子题库，测试可注入（含坏题库）；
 * 06 票起构造优先加载 storage 里已导入的题库（两级校验有阻断即回落内置——不过不落库的读侧同款纪律）。
 */
export function createEngine(deps: EngineDeps): Engine {
  const seedBank = deps.bank ?? SEED_BANK
  const storage = deps.storage
  let bank = loadStoredBank(storage) ?? seedBank
  const state: EngineState = {
    booted: false,
    profiles: [],
    currentProfileId: null,
  }
  /** 练习会话（内存态，不持久化）：属于当前档案，进/删档案即作废 */
  let session: PracticeSession | null = null
  /** 测验会话（内存态，不持久化）：属于当前档案，进/删档案即作废 */
  let quiz: QuizSession | null = null
  /** 待确认的题库导入（06 票）：importBank 校验通过后暂存于此，confirmBankImport 才落库 */
  let pendingImport: { text: string; bank: Bank } | null = null

  /**
   * 引导（幂等）：载入档案索引；仅当索引键完全不存在且检测到旧单档案键时迁移。
   * 索引键存在但读不出（损坏/未来版本）→ 视为空档案表但不写任何键：
   * 不迁移（旧键判定排除了档案段键）、不压实（读不出 ≠ 永久除名）。
   */
  function ensureBoot(): void {
    if (state.booted) return
    if (storage.get(PROFILES_KEY) !== null) {
      const index = loadIndex(storage)
      state.profiles = index
        ? index.ids.flatMap((id) => {
            const rec = loadProfileRecord(storage, id)
            return rec ? [rec] : []
          })
        : []
    } else if (legacyKeys(storage).length > 0) {
      // 旧单档案版本数据 → 自动迁入第一个档案（spec 故事 64）。
      // 先搬旧键、后写记录与索引：避免旧键恰好落到目标记录键上时覆盖新记录。
      const { id, index } = allocateProfileId(fallbackIndex(storage))
      migrateLegacyKeys(storage, id)
      const record: ProfileRecord = { id, name: '学生', sub: '', av: 0 }
      commitProfile(index, record)
    } else {
      state.profiles = [] // 全新浏览器：不写任何键，等第一份档案数据
    }
    state.booted = true
  }

  /** 持久化新档案并加入状态（新建命令与旧键迁移共用） */
  function commitProfile(index: ProfileIndex, record: ProfileRecord): ProfileRecord {
    saveProfileRecord(storage, record)
    saveIndex(storage, index)
    state.profiles = [...state.profiles, record]
    return record
  }

  function byId(profileId: string): ProfileRecord | undefined {
    return state.profiles.find((p) => p.id === profileId)
  }

  function cardOf(p: ProfileRecord) {
    return { id: p.id, name: p.name, sub: p.sub.trim() || '学生', av: p.av }
  }

  /** 报告视图（与 buildVm 同源读取：records / 当前时间由调用方递入（13 票起档案级数据只读一次），recent / 备份提醒在此补读） */
  function reportOf(record: ProfileRecord, records: ProfileRecords, now: number): ReportVm {
    return reportVm({
      records,
      bank: bank.questions,
      recent: loadRecent(storage, record.id),
      backupMeta: loadBackupMeta(storage, record.id),
      now,
      name: record.name,
    })
  }

  /** 题库状态视图（06 票）：来源行 + bank 级形态提示（对导入题库降为警告的口径在导入后常驻可见） */
  function bankStatusVm(): BankVm {
    const imported = bank !== seedBank
    const warnings = imported ? checkImportable(bank).warnings : []
    return {
      sourceLabel: `当前生效：${imported ? '导入的题库' : '内置题库'} · ${bank.questions.length} 题`,
      warningsNote:
        warnings.length > 0
          ? `导入的题库带 ${warnings.length} 条形态提示（${BANK_SHAPE_NOTE}，不阻断）：${warnings.join('；')}`
          : null,
      restoreConfirm: imported
        ? {
            title: '恢复内置题库？',
            body: `将弃用导入的题库（${bank.questions.length} 题），回到应用内置题库（${seedBank.questions.length} 题）。档案、错题本、设置等学习状态不受影响；进行中的练习 / 测验进度会作废。`,
            ok: '恢复内置题库',
          }
        : null,
    }
  }

  function buildVm(opts: {
    ok: boolean
    nav?: AppVm['nav']
    notice?: string
    /** 出口文件（仅导出命令携带；壳消费触发下载后即弃） */
    file?: ExportFileVm
    /** 首访引导（仅创建第一个档案的成功响应携带；出现即已落档） */
    onboarding?: AppVm['onboarding']
    /** 题库导入校验报告（仅 importBank 命令携带；壳渲染进报告页题库卡） */
    bankImport?: AppVm['bankImport']
  }): AppVm {
    const currentRecord = state.currentProfileId ? byId(state.currentProfileId) : undefined
    const answering = session?.prog != null && !session.prog.resolved
    const quizActive = quiz !== null && quiz.submittedAt === null // 测验进行中：速查表锁定（q6）
    // 档案级数据只读一次，错题本 / 设置 / 首页三份视图模型共用（此前各读各的）
    const records = currentRecord ? loadRecords(storage, currentRecord.id) : null
    const round = currentRecord ? loadRound(storage, currentRecord.id) : null
    const settings =
      currentRecord ? loadSettings(storage, currentRecord.id, bank.scope) : null
    const now = deps.clock.now()
    return {
      ok: opts.ok,
      profiles: state.profiles.map(cardOf),
      pickHint:
        state.profiles.length === 0
          ? '还没有档案——点「＋ 新建档案」建一个，建好后点卡片进入。'
          : null,
      current: currentRecord ? cardOf(currentRecord) : null,
      suggestedAv: state.profiles.length % AVATAR_COLORS,
      practice: sessionVm(session),
      quiz: quizVm(quiz),
      wrongbook:
        records && round
          ? wrongbookVm(records, bank.questions, round.done, now)
          : null,
      home:
        records && round && settings && currentRecord
          ? homeVm({ records, bank, settings, roundDone: round.done, now, name: currentRecord.name })
          : null,
      // q6：答题期间速查表只有全表、绝无「本题相关」——浮层提示行说明这一点
      cheatNote: answering
        ? '答题期间打开的是全表，不做「本题相关」高亮——相关条目在做完该题后的解析里解锁'
        : '按词性分组 · 与方法页同一份 · 做完的题在其解析里高亮相关条目',
      cheatLocked: quizActive,
      cheatLabel: quizActive ? '速查表（测验中锁定）' : '速查表',
      settings: settings ? settingsVm(settings, bank.scope) : null,
      report: records && currentRecord ? reportOf(currentRecord, records, now) : null,
      bank: currentRecord ? bankStatusVm() : null,
      bankImport: opts.bankImport ?? null,
      file: opts.file ?? null,
      onboarding: opts.onboarding ?? null,
      nav: opts.nav ?? null,
      notice: opts.notice ?? null,
    }
  }

  /** 拒绝：状态不变，notice 说明原因 */
  function reject(notice: string): AppVm {
    return buildVm({ ok: false, notice })
  }

  /** 守卫：给定步骤可作答则返回其轨迹；否则返回带 notice 的拒绝 vm（六命令共用） */
  function stepGate(step: 1 | 2 | 3, notice: string): { prog: QuestionProgress } | { vm: AppVm } {
    const prog = session?.prog
    if (!prog || prog.resolved || prog.stage !== step) return { vm: reject(notice) }
    return { prog }
  }

  /** 开当前题：新作答轨迹，考点显示序经注入 rng 洗牌定死（重渲染稳定） */
  function openCurrentQuestion(): QuestionProgress {
    const prog = freshProgress(session!.queue[session!.idx]!.pointOptions, deps.rng)
    session!.prog = prog
    return prog
  }

  /**
   * 当前题 resolved：先记「本轮已做」与「累计练过」（都不看对错），再结算一次过关 / 记错，
   * 错题记录原子落档到当前档案命名空间（wt.<id>.records，唯一写点）。
   * 今日计数同点累计（13 票首页摘要）：一次过关计全对，否则只计做完——与错题本「记错」同边界。
   * 重做会话另有队列结算：全链路对 → 移出待重做队列；任何一步再错 → 条目回队列最前
   * （结算对象是队列条目原题——即使本组实出的是变式题；错题本条目两种情况都保留）。
   */
  function resolveCurrent(revealed: boolean): void {
    const prog = session!.prog!
    prog.resolved = true
    prog.revealed = revealed
    const q = session!.queue[session!.idx]!
    const now = deps.clock.now()
    saveRound(storage, state.currentProfileId!, markDone(loadRound(storage, state.currentProfileId!), q.id))
    saveRecent(storage, state.currentProfileId!, markEver(loadRecent(storage, state.currentProfileId!), q.id))
    const redoTarget = session!.redoTargets?.[session!.idx] ?? null
    const clean = isCleanPass(prog)
    const records = loadRecords(storage, state.currentProfileId!)
    records.daily = bumpDaily(records.daily, now, 1, clean ? 1 : 0)
    if (clean) {
      session!.clean += 1 // 一次过关：不产生错题记录，但今日计数照记
      if (redoTarget !== null) {
        records.redo = records.redo.filter((r) => r.qid !== redoTarget)
      }
      saveRecords(storage, state.currentProfileId!, records)
      return
    }
    session!.flawed += 1
    commitResolution(records, q, prog, now)
    if (redoTarget !== null) {
      records.redo = redoEnqueue(records.redo, redoTarget, now) // 再错（或变式再错）→ 条目回最前
    }
    saveRecords(storage, state.currentProfileId!, records)
  }

  /** 档案输入校验（引擎是唯一权威）：名字去空白、1~8 字；头像色 0~4 整数 */
  function validateInput(input: ProfileInput): ProfileInput | string {
    const name = input.name.trim()
    if (!name) return '先写个名字'
    if (name.length > NAME_MAX) return `名字最多 ${NAME_MAX} 个字`
    if (!Number.isInteger(input.av) || input.av < 0 || input.av >= AVATAR_COLORS) {
      return '请选择头像色'
    }
    return { name, av: input.av }
  }

  /** 设置命令共用骨架：进入档案 → 读 → 改（非法给文案则拒绝）→ 落盘 → 成 vm */
  function withSettings(mutate: (s: Settings) => Settings | string, notice?: string): AppVm {
    if (!state.currentProfileId) return reject('先在选择页进入你的档案，再改设置')
    const next = mutate(loadSettings(storage, state.currentProfileId, bank.scope))
    if (typeof next === 'string') return reject(next)
    saveSettings(storage, state.currentProfileId, next)
    return buildVm({ ok: true, notice })
  }

  return {
    state,
    validateBank: () => validateBank(bank),

    openApp() {
      ensureBoot()
      return buildVm({ ok: true, nav: 'pick' })
    },

    selectProfile(profileId: string) {
      ensureBoot()
      const record = byId(profileId)
      if (!record) return reject('档案不存在，请重新选择')
      state.currentProfileId = record.id
      session = null // 会话随档案作废：进档案总是全新开始
      quiz = null
      return buildVm({
        ok: true,
        nav: 'home',
        notice: `欢迎回来，${record.name}！这是你的独立数据空间`,
      })
    },

    createProfile(input) {
      ensureBoot()
      const valid = validateInput(input)
      if (typeof valid === 'string') return reject(valid)
      // 首访引导（15 票）：只在「0 → 1 个档案」且从未提示过时触发；
      // 提示与落档同一命令——vm 发出的瞬间 wt.onboard 已写好，任何收尾方式都不会再弹
      const firstEver = state.profiles.length === 0 && !loadOnboarded(storage)
      if (firstEver) saveOnboarded(storage)
      const index = loadIndex(storage) ?? fallbackIndex(storage)
      const { id, index: next } = allocateProfileId(index)
      commitProfile(next, { id, name: valid.name, sub: '', av: valid.av })
      return buildVm({
        ok: true,
        notice: `已创建档案【${valid.name}】——回到选择页（或设置页）点击即可进入`,
        onboarding: firstEver ? ONBOARDING_PROMPT : undefined,
      })
    },

    renameProfile(profileId: string, input) {
      ensureBoot()
      const record = byId(profileId)
      if (!record) return reject('档案不存在')
      const valid = validateInput(input)
      if (typeof valid === 'string') return reject(valid)
      record.name = valid.name
      record.av = valid.av
      saveProfileRecord(storage, record)
      return buildVm({ ok: true, notice: '已保存' })
    },

    deleteProfile(profileId: string) {
      ensureBoot()
      const record = byId(profileId)
      if (!record) return reject('档案不存在')
      if (state.profiles.length <= 1) {
        return reject('至少保留一个档案：先新建一个，再删这个')
      }
      removeProfileKeys(storage, profileId)
      const index = loadIndex(storage)
      if (index) saveIndex(storage, { ids: index.ids.filter((id) => id !== profileId), seq: index.seq })
      state.profiles = state.profiles.filter((p) => p.id !== profileId)
      const wasCurrent = state.currentProfileId === profileId
      if (wasCurrent) {
        state.currentProfileId = null
        session = null
        quiz = null
      }
      return buildVm(
        wasCurrent
          ? { ok: true, nav: 'pick', notice: '档案已删除；请重新选择档案进入' }
          : { ok: true, notice: `已删除档案【${record.name}】` },
      )
    },

    updateSettings(patch) {
      return withSettings((s) => applyPatch(s, patch), '已保存')
    },
    setScopeLeaf(leaf, on) {
      return withSettings((s) => {
        if (!allLeaves(bank.scope).includes(leaf)) return '没有这个考点'
        return { ...s, scope: on ? [...new Set([...s.scope, leaf])] : s.scope.filter((l) => l !== leaf) }
      })
    },
    setScopeGroup(group) {
      return withSettings((s) => {
        const g = bank.scope.find((x) => x.g === group)
        if (!g) return '没有这个考点组'
        const allOn = g.leaves.every((l) => s.scope.includes(l))
        const rest = s.scope.filter((l) => !g.leaves.includes(l))
        return { ...s, scope: allOn ? rest : [...rest, ...g.leaves] }
      })
    },
    selectAllScope() {
      return withSettings((s) => ({ ...s, scope: defaultSettings(bank.scope).scope }), '已全选范围')
    },
    clearScope() {
      return withSettings((s) => ({ ...s, scope: [] }), '范围已清空：练习 / 测验会先提示去勾选考点')
    },

    startPractice(tempPoint) {
      ensureBoot()
      if (!state.currentProfileId) return reject('先在选择页进入你的档案，再开始练习')
      if (bank.questions.length === 0) return reject('题库里还没有题，无法开始练习')
      const settings = loadSettings(storage, state.currentProfileId, bank.scope)
      if (tempPoint === undefined && settings.scope.length === 0) {
        return reject(emptyScopeNotice('练习')) // 空范围守卫：不静默空转
      }
      if (tempPoint !== undefined && !allLeaves(bank.scope).includes(tempPoint)) {
        return reject('没有这个考点，无法开临时范围练习')
      }
      // 临时范围 = 会话级覆盖：只出该考点的题，同样走一轮制、同样记「本轮已做」
      const pool =
        tempPoint !== undefined
          ? bank.questions.filter((q) => q.point === tempPoint)
          : bank.questions.filter((q) => settings.scope.includes(q.point))
      if (pool.length === 0) {
        return reject(
          tempPoint !== undefined ? '这个考点暂时还没有题目' : '当前范围里还没有题目——先在设置页扩大范围',
        )
      }
      const draw = drawRound(pool, loadRound(storage, state.currentProfileId), deps.rng, settings.pcount)
      if (draw.reset) saveRound(storage, state.currentProfileId, draw.round) // 重置即落盘
      session = {
        queue: draw.queue,
        idx: 0,
        prog: null,
        clean: 0,
        flawed: 0,
        tempPoint: tempPoint ?? null,
        redoTargets: null,
        // 本轮进度快照（抽题后口径：重置过则从 0 起）；临时范围组不显示进度，null
        roundPrior:
          tempPoint !== undefined ? null : pool.filter((q) => draw.round.done.includes(q.id)).length,
        roundTotal: tempPoint !== undefined ? null : pool.length,
      }
      openCurrentQuestion()
      return buildVm({
        ok: true,
        nav: 'practice',
        notice: draw.reset ? '本轮的题都做完了——已重新洗牌、开启新一轮' : undefined,
      })
    },

    toggleMark() {
      const prog = session?.prog
      if (!prog) return reject('现在没有在做题，标成分只在题卡上可用')
      prog.marked = !prog.marked
      return buildVm({
        ok: true,
        notice: prog.marked ? '已标出句子成分：只标成分，不提示词性 / 考点 / 答案' : undefined,
      })
    },
    pickPos(pos) {
      const gate = stepGate(1, '现在不在第 1 步')
      if ('vm' in gate) return gate.vm
      const q = session!.queue[session!.idx]!
      if (pos !== q.pos) {
        gate.prog.posWrongPicks.push(pos) // 错选记拦截（记档在先，提示在后）
      } else {
        gate.prog.stage = 2
      }
      return buildVm({ ok: true })
    },
    togglePoint(option) {
      const gate = stepGate(2, '现在不在第 2 步')
      if ('vm' in gate) return gate.vm
      const prog = gate.prog
      if (!prog.pointOrder.includes(option)) return reject('没有这个考点选项')
      prog.pointSelected = prog.pointSelected.includes(option)
        ? prog.pointSelected.filter((o) => o !== option)
        : [...prog.pointSelected, option]
      return buildVm({ ok: true })
    },
    submitPoints() {
      const gate = stepGate(2, '现在不在第 2 步')
      if ('vm' in gate) return gate.vm
      const prog = gate.prog
      if (prog.pointSelected.length === 0) return reject('先选一个考点，再按「确定」')
      const q = session!.queue[session!.idx]!
      const judging = judgingSetOf(q)
      const wrong = prog.pointSelected.filter((o) => !judging.has(o))
      // 宽容判对：含主考点且不含任何未标注项（判分集合 = 主 ∪ 副考点）
      if (wrong.length === 0 && prog.pointSelected.includes(q.point)) {
        prog.stage = 3
      } else {
        // 按项记账：每个未标注的已选项各记一次「考点判错」；已选集合保留供改选重交
        prog.pointBlocked = true
        prog.pointWrongPicks.push(...wrong)
      }
      return buildVm({ ok: true })
    },
    submitFill(text) {
      const gate = stepGate(3, '现在不在第 3 步')
      if ('vm' in gate) return gate.vm
      if (!text.trim()) return reject('先填一个形式再提交')
      const q = session!.queue[session!.idx]!
      const result = gradeFill(q, text)
      gate.prog.lastFill = result.correct ? text.trim() : result.attempt
      if (result.correct) {
        resolveCurrent(false)
      } else {
        gate.prog.fills.push({ attempt: result.attempt, ...result.attribution })
      }
      return buildVm({ ok: true })
    },
    tapBuildTile(index) {
      const gate = stepGate(3, '现在不在第 3 步')
      if ('vm' in gate) return gate.vm
      const q = session!.queue[session!.idx]!
      const tiles = buildTilesOf(q)
      if (!Number.isInteger(index) || index < 0 || index >= tiles.length) return reject('没有这个块')
      if (applyTile(foldBuild(gate.prog.buildSeq, tiles), tiles[index]!) === null) {
        return reject('这个块现在接不上')
      }
      setBuild(gate.prog, [...gate.prog.buildSeq, index], q)
      return buildVm({ ok: true })
    },
    backspaceBuild() {
      const gate = stepGate(3, '现在不在第 3 步')
      if ('vm' in gate) return gate.vm
      const prog = gate.prog
      if (prog.buildSeq.length === 0) return reject('还没有可退的块')
      setBuild(prog, prog.buildSeq.slice(0, -1), session!.queue[session!.idx]!)
      return buildVm({ ok: true })
    },
    clearBuild() {
      const gate = stepGate(3, '现在不在第 3 步')
      if ('vm' in gate) return gate.vm
      if (gate.prog.buildSeq.length === 0) return reject('还没有可拼的块')
      setBuild(gate.prog, [], session!.queue[session!.idx]!)
      return buildVm({ ok: true })
    },
    revealAnswer() {
      const gate = stepGate(3, '现在不能看解析')
      if ('vm' in gate) return gate.vm
      if (gate.prog.fills.length === 0) {
        return reject('先提交一次答案，判错后可以再试或看解析')
      }
      resolveCurrent(true) // 直接看解析：本题记为错
      return buildVm({ ok: true })
    },
    toggleStepDetail(step) {
      const prog = session?.prog
      if (!prog || !(prog.resolved || step < prog.stage)) {
        return reject('这一步还不能展开重看')
      }
      prog.expanded[step] = !prog.expanded[step]
      return buildVm({ ok: true })
    },
    nextQuestion() {
      if (!session?.prog?.resolved) return reject('先答完这道题')
      session.idx += 1
      if (session.idx < session.queue.length) {
        session.prog = openCurrentQuestion()
      } else {
        session.prog = null // 越过末题 → 组末小结；这组自此算「已完成练习组」
        saveRecent(
          storage,
          state.currentProfileId!,
          commitGroup(loadRecent(storage, state.currentProfileId!), session.queue.map((q) => q.id)),
        )
      }
      return buildVm({ ok: true })
    },

    startRedo() {
      ensureBoot()
      if (!state.currentProfileId) return reject('先在选择页进入你的档案，再开始重做')
      const records = loadRecords(storage, state.currentProfileId)
      const now = deps.clock.now()
      const round = loadRound(storage, state.currentProfileId)
      const roundDone = new Set(round.done)
      const queued = new Set(records.redo.map((r) => r.qid))
      const used = new Set<string>()
      const queue: QuestionRecord[] = []
      const redoTargets: string[] = []
      for (const item of records.redo) {
        if (!isRedoEligible(item, now)) continue // 隔天（自然日）门槛：当日错题不可重做
        const original = bank.questions.find((q) => q.id === item.qid)
        if (!original) continue // 队列里的题已不在题库：跳过（不入组、不结算）
        const serving = pickRedoServing(bank.questions, original, { roundDone, used, queued })
        used.add(serving.id)
        queue.push(serving)
        redoTargets.push(item.qid)
      }
      if (queue.length === 0) {
        return reject(
          records.redo.length === 0
            ? '错题本还没有待重做的错题——练习和测验里记错的题会自动进队列'
            : '今天的错题要过一晚才能重做——明天再来，隔天回忆才有效',
        )
      }
      session = {
        queue,
        idx: 0,
        prog: null,
        clean: 0,
        flawed: 0,
        tempPoint: null,
        redoTargets, // 重做会话：错题驱动，不受设置范围影响；题数 = 队列隔天条目数（不看题数档位）
        roundPrior: null,
        roundTotal: null,
      }
      openCurrentQuestion()
      return buildVm({
        ok: true,
        nav: 'practice',
        notice: '重做开始：优先出没做过的同考点变式题；全链路对才移出队列，再错回队列最前',
      })
    },

    startQuiz() {
      ensureBoot()
      if (!state.currentProfileId) return reject('先在选择页进入你的档案，再开始测验')
      if (bank.questions.length === 0) return reject('题库里还没有题，无法开始测验')
      const settings = loadSettings(storage, state.currentProfileId, bank.scope)
      if (settings.scope.length === 0) {
        return reject(emptyScopeNotice('测验')) // 空范围守卫（07 票预告、08 票接入）：不静默空转
      }
      const pool = bank.questions.filter((q) => settings.scope.includes(q.point))
      if (pool.length === 0) {
        return reject('测验范围里还没有题目——先在设置页扩大范围')
      }
      // 近期跟随：近 N 组（N=设置值）驱动权重与原题回避；空态在 assembleQuiz 内退回考频配比
      const recentState = loadRecent(storage, state.currentProfileId)
      const queue = assembleQuiz(pool, settings.qcount, deps.rng, {
        groups: recentState.groups.slice(-settings.recent),
        ever: new Set(recentState.ever),
      })
      quiz = {
        items: queue.map((q) => ({ q, answer: null, correct: null, open: null })),
        startedAt: deps.clock.now(),
        submittedAt: null,
      }
      return buildVm({ ok: true, nav: 'quiz' })
    },

    setQuizAnswer(index, text) {
      if (!quiz) return reject('现在没有进行中的测验')
      if (quiz.submittedAt !== null) return reject('这张卷已经交过了')
      if (!Number.isInteger(index) || index < 0 || index >= quiz.items.length) {
        return reject('卷上没有这一题')
      }
      quiz.items[index]!.answer = text
      return buildVm({ ok: true })
    },

    submitQuiz() {
      const paper = quiz
      if (!paper) return reject('现在没有进行中的测验')
      if (paper.submittedAt !== null) return reject('这张卷已经交过了')
      const remaining = paper.items.filter((it) => !isAnswered(it.answer)).length
      if (remaining > 0) return reject(`还有 ${remaining} 题没答完——答完才能交卷`) // 未答完禁交卷
      const graded = gradeQuiz(paper) // 统一判分：与练习同口径（gradeFill 单源），只取对/错
      paper.items.forEach((it, i) => {
        it.correct = graded[i]
        it.open = !graded[i] // 复盘默认态：错题展开、对题收起
      })
      const wrongs: QuizWrong[] = paper.items.flatMap((it) =>
        it.correct ? [] : [{ q: it.q, raw: it.answer ?? '' }],
      )
      const now = deps.clock.now()
      // 只记对/错进错题本与待重做队列（不带步骤错因；一轮制与近期练习档都不属测验）；
      // 今日计数按整卷累计（13 票首页摘要）——全对的卷也要落档，故 records 恒写
      const records = loadRecords(storage, state.currentProfileId!)
      if (wrongs.length > 0) commitQuizWrongs(records, wrongs, now)
      records.daily = bumpDaily(
        records.daily,
        now,
        paper.items.length,
        graded.filter(Boolean).length,
      )
      saveRecords(storage, state.currentProfileId!, records)
      paper.submittedAt = now // 交卷即冻结用时
      return buildVm({ ok: true })
    },

    toggleReviewItem(no) {
      const paper = quiz
      if (!paper) return reject('现在没有进行中的测验')
      if (paper.submittedAt === null) return reject('交卷后的复盘里才能展开讲解')
      if (!Number.isInteger(no) || no < 1 || no > paper.items.length) return reject('卷上没有这一题')
      const it = paper.items[no - 1]!
      it.open = !it.open
      return buildVm({ ok: true })
    },

    /* ---- 出口（14 票） ---- */

    exportBackup() {
      ensureBoot()
      if (!state.currentProfileId) return reject('先在选择页进入你的档案，再导出备份')
      const record = byId(state.currentProfileId)!
      const data = buildBackup(storage, record.id, bank.scope, {
        name: record.name,
        sub: record.sub,
        av: record.av,
      })
      const now = deps.clock.now()
      saveBackupMeta(storage, record.id, { lastAt: now }) // 「上次备份时间」随每次导出更新（常驻报告页）
      const filename = exportFilename('备份', record.name, now, 'json')
      return buildVm({
        ok: true,
        notice: `已导出 JSON 备份「${filename}」——请妥善保存；清缓存 / 换浏览器后在报告页「导入备份」即可恢复`,
        file: { kind: 'json', filename, content: JSON.stringify({ schemaVersion: SCHEMA_VERSION, data }, null, 2) },
      })
    },

    importBackup(text) {
      ensureBoot()
      if (!state.currentProfileId) return reject('先在选择页进入你的档案，再导入恢复')
      const parsed = parseBackup(text)
      if (typeof parsed === 'string') return reject(parsed) // 读不出：状态不变，notice 说明原因
      applyBackup(storage, state.currentProfileId, parsed) // 只写当前档案命名空间的学习四文档
      session = null // 整档恢复：进行中的练习 / 测验会话作废，从恢复后的状态重新开始
      quiz = null
      return buildVm({
        ok: true,
        notice: '已导入恢复：设置、范围、错题本、待重做队列、本轮标记与统计都回到了备份时的样子',
      })
    },

    exportReport() {
      ensureBoot()
      if (!state.currentProfileId) return reject('先在选择页进入你的档案，再导出报告')
      const record = byId(state.currentProfileId)!
      const now = deps.clock.now()
      const filename = exportFilename('学情报告', record.name, now, 'txt')
      // 文本报告与报告页同源：同一份 reportVm 成文（数字绝不二算）
      const content = reportText(reportOf(record, loadRecords(storage, record.id), now), record.name, now)
      return buildVm({
        ok: true,
        notice: `已导出文本报告「${filename}」——UTF-8 纯文本，可直接微信发给老师`,
        file: { kind: 'txt', filename, content },
      })
    },

    /* ---- 题库出口（05 票） ---- */

    exportBank() {
      ensureBoot()
      if (!state.currentProfileId) return reject('先在选择页进入你的档案，再导出题库')
      const now = deps.clock.now()
      const filename = exportFilename('题库', null, now, 'json') // 题库不属档案：无档案名段
      return buildVm({
        ok: true,
        notice: `已导出题库 JSON「${filename}」——文件里带逐字段注释模板，可在文件里改题`,
        file: { kind: 'json', filename, content: buildBankExport(bank) },
      })
    },

    /* ---- 题库导入（06 票：导入即校验，不过不落库） ---- */

    importBank(text) {
      ensureBoot()
      if (!state.currentProfileId) return reject('先在选择页进入你的档案，再导入题库')
      const fail = (report: BankImportVm, notice: string): AppVm =>
        buildVm({ ok: false, notice, bankImport: report })
      const parsed = parseBankImport(text)
      if (typeof parsed === 'string') {
        pendingImport = null // 任何被拦下的导入都作废早前暂存：不过不落库不留尾巴
        return fail(
          {
            blockers: [parsed],
            blockersLabel: '校验未过——这份文件读不出来，没有导入（题库与学习状态未动）：',
            warnings: [],
            warningsLabel: null,
            confirm: null,
          },
          parsed,
        )
      }
      const { blockers, warnings } = checkImportable(parsed)
      if (blockers.length > 0) {
        pendingImport = null // 同上：换一份文件重新来过
        return fail(
          {
            blockers,
            blockersLabel: `校验未过——${blockers.length} 个问题必须先修复，这份文件没有导入（题库与学习状态未动）：`,
            warnings,
            warningsLabel:
              warnings.length > 0
                ? `另有 ${warnings.length} 条形态提示（${BANK_SHAPE_NOTE}，不阻断）：`
                : null,
            confirm: null,
          },
          `这份题库导入被拦下：${blockers.length} 个问题必须先修复（见下方校验报告）——题库与学习状态未动`,
        )
      }
      pendingImport = { text, bank: parsed }
      const warnNote =
        warnings.length > 0 ? `，${warnings.length} 条形态提示（${BANK_SHAPE_NOTE}——不阻断，个人题库可自由增删，导入后题库卡会常驻提示）` : ''
      return buildVm({
        ok: true,
        bankImport: {
          blockers: [],
          blockersLabel: null, // 通过即无报告头（壳按 blockers 非空才渲染报告区）
          warnings,
          warningsLabel: null,
          confirm: {
            title: '导入这份题库？',
            body: `校验通过：${parsed.questions.length} 题${warnNote}。导入后应用优先使用这份题库（重新打开仍在）；档案、错题本、设置等学习状态不受影响；进行中的练习 / 测验进度会作废。`,
            ok: '导入题库',
          },
        },
      })
    },

    confirmBankImport() {
      ensureBoot()
      if (!state.currentProfileId) return reject('先在选择页进入你的档案，再导入题库')
      if (!pendingImport) return reject('先选择一份通过校验的题库文件，再确认导入')
      storage.set(BANK_STORE_KEY, pendingImport.text) // 存导入文件原文：读侧重走同一套解析与校验
      bank = pendingImport.bank
      const count = pendingImport.bank.questions.length
      pendingImport = null
      session = null // 题库整体换血：进行中的练习 / 测验会话作废（题目引用的题库已换）
      quiz = null
      return buildVm({
        ok: true,
        notice: `已导入题库（${count} 题）——应用现在优先使用这份题库；「恢复内置题库」随时可退回`,
      })
    },

    restoreBank() {
      ensureBoot()
      if (!state.currentProfileId) return reject('先在选择页进入你的档案，再恢复内置题库')
      if (bank === seedBank) return reject('当前生效的已经是内置题库')
      storage.remove(BANK_STORE_KEY)
      bank = seedBank
      session = null
      quiz = null
      return buildVm({
        ok: true,
        notice: `已恢复内置题库（${bank.questions.length} 题）`,
      })
    },
  }
}
