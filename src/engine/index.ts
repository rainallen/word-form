import type { AppVm, Engine, EngineDeps, EngineState, ProfileRecord } from './types'
import { SEED_BANK } from '../data'
import { validateBank } from './validate'
import {
  allocateProfileId,
  loadIndex,
  loadProfileRecord,
  migrateLegacyKeys,
  removeProfileKeys,
  saveIndex,
  saveProfileRecord,
} from './profiles'
import { legacyKeys } from './persistence'

export type {
  Engine,
  EngineDeps,
  EngineState,
  StorageAdapter,
  Clock,
  Rng,
  AppVm,
  ProfileCardVm,
  ProfileRecord,
} from './types'
export type { BankIssue, BankValidationReport } from './validate'

/** 头像色档位数（spec：档案字段——头像色 5 色） */
const AVATAR_COLORS = 5

/** 名字上限（对齐原型 maxlength=8；引擎是权威，壳只转发） */
const NAME_MAX = 8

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

  /** 引导（幂等）：载入档案索引；首次升级且检测到旧单档案键时迁入第一个档案 */
  function ensureBoot(): void {
    if (state.booted) return
    const index = loadIndex(storage)
    if (index) {
      const profiles = index.ids
        .map((id) => loadProfileRecord(storage, id))
        .filter((p): p is ProfileRecord => p !== null)
      if (profiles.length !== index.ids.length) {
        saveIndex(storage, { ids: profiles.map((p) => p.id), seq: index.seq })
      }
      state.profiles = profiles
    } else if (legacyKeys(storage).length > 0) {
      // 旧单档案版本数据 → 自动迁入第一个档案（spec 故事 64）
      const { id, index: next } = allocateProfileId({ ids: [], seq: 0 })
      migrateLegacyKeys(storage, id)
      const record: ProfileRecord = { id, name: '学生', sub: '', av: 0 }
      saveProfileRecord(storage, record)
      saveIndex(storage, next)
      state.profiles = [record]
    } else {
      state.profiles = [] // 全新浏览器：不写任何键，等第一份档案数据
    }
    state.booted = true
  }

  function cardOf(p: ProfileRecord) {
    return { id: p.id, name: p.name, sub: p.sub.trim() || '学生', av: p.av }
  }

  function buildVm(opts: { ok: boolean; nav?: AppVm['nav']; notice?: string }): AppVm {
    const current =
      state.profiles.find((p) => p.id === state.currentProfileId) ?? null
    return {
      ok: opts.ok,
      profiles: state.profiles.map(cardOf),
      pickHint:
        state.profiles.length === 0
          ? '还没有档案——点「＋ 新建档案」建一个，建好后点卡片进入。'
          : null,
      current: current ? cardOf(current) : null,
      nav: opts.nav ?? null,
      notice: opts.notice ?? null,
    }
  }

  /** 拒绝：状态不变，notice 说明原因 */
  function reject(notice: string): AppVm {
    return buildVm({ ok: false, notice })
  }

  /** 档案输入校验（引擎是唯一权威）：名字去空白、1~8 字；头像色 0~4 整数 */
  function validateInput(input: { name: string; av: number }): { name: string; av: number } | string {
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
      const record = state.profiles.find((p) => p.id === profileId)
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
      const index = loadIndex(storage) ?? { ids: [], seq: 0 }
      const { id, index: next } = allocateProfileId(index)
      const record: ProfileRecord = { id, name: valid.name, sub: '', av: valid.av }
      saveProfileRecord(storage, record)
      saveIndex(storage, next)
      state.profiles = [...state.profiles, record]
      return buildVm({
        ok: true,
        notice: `已创建档案【${record.name}】——回到选择页（或设置页）点击即可进入`,
      })
    },

    renameProfile(profileId: string, input) {
      ensureBoot()
      const record = state.profiles.find((p) => p.id === profileId)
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
      const record = state.profiles.find((p) => p.id === profileId)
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
