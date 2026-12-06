import type { AppVm, Engine, EngineDeps, EngineState, ProfileInput, ProfileRecord } from './types'
import { SEED_BANK } from '../data'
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
import { PROFILES_KEY, legacyKeys } from './persistence'

export type {
  Engine,
  EngineDeps,
  EngineState,
  StorageAdapter,
  Clock,
  Rng,
  AppVm,
  ProfileCardVm,
  ProfileInput,
  ProfileRecord,
} from './types'
export type { BankIssue, BankValidationReport } from './validate'

/** 头像色档位数（spec：档案字段——头像色 5 色）；壳渲染选色器同用此值 */
export const AVATAR_COLORS = 5

/** 名字上限（对齐原型 maxlength=8；引擎是权威，壳只转发） */
export const NAME_MAX = 8

/**
 * 创建领域引擎。构造只完成依赖注入、零副作用（不写 storage）；
 * 一切状态变化须经命令发生。题库默认种子题库，测试可注入（含坏题库）。
 */
export function createEngine(deps: EngineDeps): Engine {
  const bank = deps.bank ?? SEED_BANK
  const storage = deps.storage
  const state: EngineState = {
    booted: false,
    profiles: [],
    currentProfileId: null,
  }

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

  function buildVm(opts: { ok: boolean; nav?: AppVm['nav']; notice?: string }): AppVm {
    const currentRecord = state.currentProfileId ? byId(state.currentProfileId) : undefined
    return {
      ok: opts.ok,
      profiles: state.profiles.map(cardOf),
      pickHint:
        state.profiles.length === 0
          ? '还没有档案——点「＋ 新建档案」建一个，建好后点卡片进入。'
          : null,
      current: currentRecord ? cardOf(currentRecord) : null,
      suggestedAv: state.profiles.length % AVATAR_COLORS,
      nav: opts.nav ?? null,
      notice: opts.notice ?? null,
    }
  }

  /** 拒绝：状态不变，notice 说明原因 */
  function reject(notice: string): AppVm {
    return buildVm({ ok: false, notice })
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
      const index = loadIndex(storage) ?? fallbackIndex(storage)
      const { id, index: next } = allocateProfileId(index)
      commitProfile(next, { id, name: valid.name, sub: '', av: valid.av })
      return buildVm({
        ok: true,
        notice: `已创建档案【${valid.name}】——回到选择页（或设置页）点击即可进入`,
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
      if (wasCurrent) state.currentProfileId = null
      return buildVm(
        wasCurrent
          ? { ok: true, nav: 'pick', notice: '档案已删除；请重新选择档案进入' }
          : { ok: true, notice: `已删除档案【${record.name}】` },
      )
    },
  }
}
