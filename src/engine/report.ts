/**
 * 学情报告与数据出口（14 票）：报告视图模型、文本报告成文、JSON 备份的构建/解析/落档。
 * 报告数字与错题本、练习记录同源——同一份 records / recent 派生（wordRows 与 causeLabelOf
 * 从 wrongbook 单源共用）；正确率按题去重：做过 = 练过的题 ∪ 记错的题（测验只记对错，
 * 记错的题也算做过），错过 = 错题本条目（历史口径——重做全链路对后条目保留，仍计错过）。
 * 导入恢复只写**当前档案**命名空间的四份文档（档案记录与「上次备份时间」不动）。
 */
import type { QuestionRecord, ScopeGroup } from '../data/types'
import { profileKey, readDoc, writeDoc, SCHEMA_VERSION } from './persistence'
import type { StorageAdapter } from './types'
import type { ProfileRecords, WrongRecord } from './practice'
import { WRONG_CAUSES, loadRecords, saveRecords, validDaily } from './practice'
import { loadRound, saveRound, type RoundState } from './round'
import { loadRecent, saveRecent, type RecentState } from './recent'
import {
  loadSettings,
  saveSettings,
  PRACTICE_COUNT_OPTIONS,
  QUIZ_COUNT_OPTIONS,
  RECENT_MAX,
  RECENT_MIN,
  type Settings,
} from './settings'
import { QUIZ_WRONG_LABEL, dayGap, wordRows } from './wrongbook'
import type { ReportCauseVm, ReportPointVm, ReportVm, WrongCause } from './types'

/** 薄弱线：按题正确率低于 60% 标薄弱（spec：薄弱考点排序口径） */
const WEAK_LINE = 0.6

/** 错因分布窗口：只统计最近 30 条记错（spec 故事 67 / 68） */
export const CAUSES_WINDOW = 30

/** 高频错词上限（与错题本「按单词」同源，报告只取前 10） */
const WORDS_TOP = 10

/** 备份提醒的陈旧线：距上次导出超过 7 天 → 追补提醒（天数用本地自然日差） */
const STALE_DAYS = 7

/* ---- 「上次备份时间」（wt.<id>.backup；每次导出更新，常驻报告页） ---- */

const BACKUP_LEAF = 'backup'

export interface BackupMeta {
  /** 最近一次「导出 JSON 备份」的时间（ms） */
  lastAt: number
}

export function loadBackupMeta(storage: StorageAdapter, profileId: string): BackupMeta | null {
  const doc = readDoc<Partial<BackupMeta>>(storage, profileKey(profileId, BACKUP_LEAF))
  return doc && typeof doc.lastAt === 'number' ? { lastAt: doc.lastAt } : null
}

export function saveBackupMeta(storage: StorageAdapter, profileId: string, meta: BackupMeta): void {
  writeDoc(storage, profileKey(profileId, BACKUP_LEAF), meta)
}

/* ---- JSON 备份：构建 / 解析 / 落档 ---- */

/** 备份载荷 = 完整档案状态（学习四文档）+ 档案信息（仅随文件携带便于辨认，导入不覆盖档案名与头像） */
export interface BackupData {
  profile: { name: string; sub: string; av: number } | null
  settings: Settings
  records: ProfileRecords
  round: RoundState
  recent: RecentState
}

/** 从当前档案命名空间构建备份载荷（读四份文档，不写任何键） */
export function buildBackup(
  storage: StorageAdapter,
  profileId: string,
  scopeTree: readonly ScopeGroup[],
  profile: { name: string; sub: string; av: number },
): BackupData {
  return {
    profile,
    settings: loadSettings(storage, profileId, scopeTree),
    records: loadRecords(storage, profileId),
    round: loadRound(storage, profileId),
    recent: loadRecent(storage, profileId),
  }
}

/** 导入落档：只写当前档案命名空间的学习四文档（档案记录与备份提醒不动） */
export function applyBackup(storage: StorageAdapter, profileId: string, data: BackupData): void {
  saveSettings(storage, profileId, data.settings)
  saveRecords(storage, profileId, data.records)
  saveRound(storage, profileId, data.round)
  saveRecent(storage, profileId, data.recent)
}

/* ---- 备份解析（严格形状校验；读不出 → 拒绝文案，状态不动） ---- */

const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x)
const isStr = (x: unknown): x is string => typeof x === 'string'
const isStrArr = (x: unknown): x is string[] => Array.isArray(x) && x.every(isStr)
const isInt = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x)
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)

function isWrongRecord(x: unknown): x is WrongRecord {
  return (
    isObj(x) &&
    isStr(x.qid) &&
    isInt(x.times) &&
    x.times >= 1 &&
    isNum(x.lastAt) &&
    Array.isArray(x.causes) &&
    x.causes.every((c) => WRONG_CAUSES.includes(c as WrongCause)) &&
    isStr(x.lastWrong)
  )
}

/**
 * 解析备份文本：JSON 外壳（schemaVersion + data）与四段形状逐一校验，
 * 任何一处读不出 → 返回拒绝文案（调用方原样作为 notice，状态不变）。
 */
export function parseBackup(text: string): BackupData | string {
  let doc: unknown
  try {
    doc = JSON.parse(text)
  } catch {
    return '这份备份读不出来：不是合法的 JSON——确认选的是「导出 JSON 备份」得到的文件'
  }
  if (!isObj(doc) || !isObj(doc.data)) {
    return '这份备份读不出来：缺少数据段——确认选的是本应用导出的备份文件'
  }
  if (!isInt(doc.schemaVersion) || doc.schemaVersion !== SCHEMA_VERSION) {
    return `这份备份的 schemaVersion 是 ${String(doc.schemaVersion)}，应用只认识 ${SCHEMA_VERSION}——版本不匹配，无法导入`
  }
  const d = doc.data
  const bad = '这份备份读不出来：'
  if (!isObj(d.settings) || !isStrArr(d.settings.scope)) return `${bad}范围段缺失或形状不对`
  if (!PRACTICE_COUNT_OPTIONS.includes(d.settings.pcount as number)) return `${bad}练习题数不在档位内`
  if (!QUIZ_COUNT_OPTIONS.includes(d.settings.qcount as number)) return `${bad}测验题数不在档位内`
  const recentN = d.settings.recent
  if (!isInt(recentN) || recentN < RECENT_MIN || recentN > RECENT_MAX) return `${bad}近期练习次数不在档位内`
  if (!isObj(d.records) || !Array.isArray(d.records.wrongbook) || !d.records.wrongbook.every(isWrongRecord)) {
    return `${bad}错题本段缺失或形状不对`
  }
  if (
    !Array.isArray(d.records.redo) ||
    !d.records.redo.every((r) => isObj(r) && isStr(r.qid) && isNum(r.queuedAt))
  ) {
    return `${bad}待重做队列段缺失或形状不对`
  }
  const causes = d.records.causes
  if (!isObj(causes) || !WRONG_CAUSES.every((k) => isInt(causes[k]) && (causes[k] as number) >= 0)) {
    return `${bad}错因统计段缺失或形状不对`
  }
  if (!isObj(d.round) || !isStrArr(d.round.done) || !isStrArr(d.round.bias)) return `${bad}本轮标记段缺失或形状不对`
  if (
    !isObj(d.recent) ||
    !isStrArr(d.recent.ever) ||
    !Array.isArray(d.recent.groups) ||
    !d.recent.groups.every(isStrArr)
  ) {
    return `${bad}近期练习档段缺失或形状不对`
  }
  const profile = isObj(d.profile)
    ? {
        name: isStr(d.profile.name) ? d.profile.name : '',
        sub: isStr(d.profile.sub) ? d.profile.sub : '',
        av: isInt(d.profile.av) ? d.profile.av : 0,
      }
    : null
  return {
    profile,
    settings: {
      scope: d.settings.scope,
      pcount: d.settings.pcount as number,
      qcount: d.settings.qcount as number,
      recent: recentN,
    },
    records: {
      causes: Object.fromEntries(WRONG_CAUSES.map((k) => [k, causes[k] as number])) as Record<WrongCause, number>,
      wrongbook: d.records.wrongbook as WrongRecord[],
      redo: d.records.redo as { qid: string; queuedAt: number }[],
      // 每日统计是可再生的缓存量：沿 loadRecords 的 validDaily 容错（缺段 → 空、脏条目丢弃）
      daily: validDaily(d.records.daily),
    },
    round: { done: d.round.done, bias: d.round.bias },
    recent: { ever: d.recent.ever, groups: d.recent.groups },
  }
}

/* ---- 日期文案（本地日历；文件名含档案名与日期是 14 票验收项） ---- */

/** 本地日期 YYYY-MM-DD（文件名与报告头共用） */
function dateIso(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** 本地日期时间 YYYY-MM-DD HH:mm（备份提醒） */
function dateTime(ms: number): string {
  const d = new Date(ms)
  return `${dateIso(ms)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** 出口文件名：`<前缀>-<档案名>-<YYYY-MM-DD>.<扩展>`；档案名里的文件系统非法字符替换为 _。
 *  name 传 null 表示导出物不属任何档案（如题库）：省去档案名段，`<前缀>-<YYYY-MM-DD>.<扩展>`。 */
export function exportFilename(prefix: string, name: string | null, now: number, ext: 'json' | 'txt'): string {
  if (name === null) return `${prefix}-${dateIso(now)}.${ext}`
  const safe = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim() || '学生'
  return `${prefix}-${safe}-${dateIso(now)}.${ext}`
}

/* ---- 报告视图模型（引擎唯一出口形状；壳零派生计算） ---- */

export interface ReportInput {
  records: ProfileRecords
  bank: readonly QuestionRecord[]
  recent: RecentState
  backupMeta: BackupMeta | null
  now: number
  /** 档案名（导入确认文案点名当前档案） */
  name: string
}

export function reportVm(input: ReportInput): ReportVm {
  const { records, bank, recent, backupMeta, now, name } = input
  const byId = new Map(bank.map((q) => [q.id, q]))

  // 薄弱考点：做过 = 练过的题（recent.ever）∪ 记错的题（wrongbook，测验记错也算做过），按题去重
  const wrongQids = new Set(records.wrongbook.map((w) => w.qid))
  const attemptedByPoint = new Map<string, Set<string>>()
  for (const qid of new Set([...recent.ever, ...wrongQids])) {
    const q = byId.get(qid)
    if (!q) continue // 题库演进后已不存在的题：不进统计
    const set = attemptedByPoint.get(q.point)
    if (set) set.add(qid)
    else attemptedByPoint.set(q.point, new Set([qid]))
  }
  const wrongByPoint = new Map<string, number>()
  for (const w of records.wrongbook) {
    const q = byId.get(w.qid)
    if (!q) continue
    wrongByPoint.set(q.point, (wrongByPoint.get(q.point) ?? 0) + 1)
  }
  const points: ReportPointVm[] = [...attemptedByPoint.entries()]
    .map(([point, set]) => {
      const wrong = wrongByPoint.get(point) ?? 0
      const accuracy = (set.size - wrong) / set.size
      return {
        point,
        attempts: set.size,
        accuracy,
        accuracyLabel: `${Math.round(accuracy * 100)}%`,
        attemptsLabel: `做过 ${set.size} 题`,
        weak: accuracy < WEAK_LINE,
      }
    })
    .sort((a, b) => a.accuracy - b.accuracy || b.attempts - a.attempts || a.point.localeCompare(b.point))

  // 总体（同一口径的全体合计）
  const attempted = [...attemptedByPoint.values()].reduce((n, s) => n + s.size, 0)
  const practiced = recent.ever.filter((qid) => byId.has(qid)).length
  const wrongTotal = records.wrongbook.filter((w) => byId.has(w.qid)).length
  const overview: ReportVm['overview'] = {
    practicedLabel: `累计练过 ${practiced} 题`,
    accuracyLabel:
      attempted > 0
        ? `按题正确率 ${Math.round(((attempted - wrongTotal) / attempted) * 100)}%（做过的 ${attempted} 题里 ${wrongTotal} 题错过）`
        : '按题正确率：还没有作答数据',
    wrongLabel: `错题本 ${wrongTotal} 条`,
    redoLabel: `待重做 ${records.redo.length} 题`,
    emptyNote:
      attempted === 0 && records.redo.length === 0
        ? '还没有练习数据——练过之后，这里会给出薄弱考点、错因分布与高频错词'
        : null,
  }

  // 错因分布（近 30 条记错：每条按最近一次错因计，可多类；测验来源单列）
  const windowEntries = [...records.wrongbook].sort((a, b) => b.lastAt - a.lastAt).slice(0, CAUSES_WINDOW)
  const tally = new Map<string, number>()
  for (const w of windowEntries) {
    const labels = w.causes.length > 0 ? w.causes : [QUIZ_WRONG_LABEL]
    for (const label of labels) tally.set(label, (tally.get(label) ?? 0) + 1)
  }
  const tallyTotal = [...tally.values()].reduce((a, b) => a + b, 0)
  const canonical = [...WRONG_CAUSES, QUIZ_WRONG_LABEL]
  const causes: ReportCauseVm[] = [...tally.entries()]
    .sort((a, b) => b[1] - a[1] || canonical.indexOf(a[0]) - canonical.indexOf(b[0]))
    .map(([label, count]) => ({
      label,
      count,
      shareLabel: tallyTotal > 0 ? `${Math.round((count / tallyTotal) * 100)}%` : '0%',
    }))

  // 高频错词（与错题本「按单词」维度同源，取前 10）
  const entries = records.wrongbook.flatMap((w) => {
    const q = byId.get(w.qid)
    return q ? [{ w, q }] : []
  })
  const words = wordRows(entries).slice(0, WORDS_TOP)

  // 备份提醒（常驻）：未备份 / 距上次超过 7 个自然日 → 追补句与提醒色（dayGap 与重做隔天同一自然日口径）
  const stale = backupMeta === null || dayGap(backupMeta.lastAt, now) > STALE_DAYS
  const backup: ReportVm['backup'] = {
    lastLabel:
      backupMeta === null
        ? '还没备份过——数据只存在本机浏览器里，清缓存 / 换浏览器前记得先导出一份'
        : stale
          ? `上次备份：${dateTime(backupMeta.lastAt)} ——已超过 ${STALE_DAYS} 天，建议再导出一份`
          : `上次备份：${dateTime(backupMeta.lastAt)}`,
    stale,
    hint: 'JSON 备份包含设置、范围、错题本、待重做队列、本轮标记与统计；导入恢复只写当前档案（档案名与头像不变，其他档案不受影响）。',
    importConfirm: {
      title: '导入备份并覆盖当前档案？',
      body: `将用这份备份覆盖【${name}】的学习状态：设置、范围、错题本、待重做队列、本轮标记与统计都会回到备份时的样子（档案名与头像不变，其他档案不受影响）。进行中的练习 / 测验进度会作废。`,
      ok: '导入恢复',
    },
  }

  return {
    overview,
    points,
    pointsNote: `按题去重：做过 = 练过的题与记错的题取并集，错过 = 错题本条目（历史记错，重做通过后仍保留）；正确率低于 ${Math.round(WEAK_LINE * 100)}% 标薄弱。`,
    pointsEmptyNote: points.length === 0 ? '还没有做过的题——先练一组，正确率才会出现' : null,
    causes,
    causesNote: `统计最近 ${windowEntries.length} 条记错：每条按其最近一次错因计（一条可含多类），测验记错单列`,
    causesEmptyNote: windowEntries.length === 0 ? '还没有记错——练习与测验里记错的题会出现在这里' : null,
    words,
    wordsNote: `与错题本「按单词列表」同源，取前 ${WORDS_TOP} 个`,
    wordsEmptyNote: words.length === 0 ? '还没有错词——记错的题会按单词聚在这里' : null,
    redo: {
      countLabel: `待重做 ${records.redo.length} 题`,
      note: '错题自动进队、隔天（自然日）起可重做、变式优先；重做全链路对才移出，队列不受设置范围影响。',
    },
    backup,
  }
}

/* ---- 文本报告成文（五节：总体 / 薄弱考点 / 错因分布 / 高频错词 / 待重做；UTF-8 纯文本、微信可发） ---- */

export function reportText(vm: ReportVm, name: string, now: number): string {
  const L: string[] = []
  L.push('【适当形式填空 · 学情报告】')
  L.push(`档案：${name}　导出日期：${dateIso(now)}`)
  L.push('')
  L.push('一、总体')
  if (vm.overview.emptyNote) L.push(vm.overview.emptyNote)
  L.push(`· ${vm.overview.practicedLabel}（做过的不重复计）`)
  L.push(`· ${vm.overview.accuracyLabel}`)
  L.push(`· ${vm.overview.wrongLabel} · ${vm.overview.redoLabel}`)
  L.push('')
  L.push('二、薄弱考点（正确率从低到高；低于 60% 标【薄弱】）')
  if (vm.points.length === 0) L.push('暂无——还没有做过的题')
  vm.points.forEach((p, i) => {
    L.push(`${i + 1}. ${p.point} —— ${p.accuracyLabel}（${p.attemptsLabel}）${p.weak ? '【薄弱】' : ''}`)
  })
  L.push(`口径：${vm.pointsNote}`)
  L.push('')
  L.push('三、错因分布')
  if (vm.causes.length === 0) L.push('暂无——还没有记错')
  vm.causes.forEach((c) => L.push(`· ${c.label} ${c.count} 条 · 占 ${c.shareLabel}`))
  L.push(`口径：${vm.causesNote}`)
  L.push('')
  L.push('四、高频错词（按错过次数从多到少）')
  if (vm.words.length === 0) L.push('暂无——还没有错词')
  vm.words.forEach((w, i) => L.push(`${i + 1}. ${w.word} —— 错 ${w.times} 次（${w.point}，最近错因：${w.causeLabel}）`))
  L.push('')
  L.push('五、待重做')
  L.push(`· ${vm.redo.countLabel}`)
  L.push(`· ${vm.redo.note}`)
  L.push('')
  L.push('——数字与错题本、练习记录同源；数据按档案隔离存于本机浏览器。')
  return L.join('\n')
}
