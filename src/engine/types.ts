/**
 * 领域引擎的唯一接缝（spec：架构与技术栈）。
 * 引擎零 DOM 依赖；一切外部能力在构造时注入，测试传内存 storage / 固定 clock / 种子 rng。
 */
import type { Bank } from '../data/types'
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
  /** 命令后的导航意图：'pick' 回选择页、'home' 进首页；null = 原地不动 */
  nav: 'pick' | 'home' | null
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
}
