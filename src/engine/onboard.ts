/**
 * 首访方法页引导（15 票，spec 故事 62）：全局键 `wt.onboard` 的读写与提示文案。
 * 「只提示一次」由写入时点保证——创建第一个档案的命令在返回提示的**同一刻**落档；
 * 看方法页 / 跳过（含 Esc 关闭）都只是壳层收尾，不需要再发命令、也不会有第二次。
 * 「老档案不再提示」由触发条件保证——提示只挂在「0 → 1 个档案」这一次创建上：
 * 已有档案索引的浏览器、旧单档案版本迁移建档（ensureBoot 内建，不走 createProfile）都不触发。
 */
import { ONBOARD_KEY, readDoc, writeDoc } from './persistence'
import type { OnboardingVm, StorageAdapter } from './types'

/** 是否已提示过（全局，浏览器级——与哪个档案无关） */
export function loadOnboarded(storage: StorageAdapter): boolean {
  return readDoc<boolean>(storage, ONBOARD_KEY) === true
}

/** 落档「已提示」（与携带提示的 vm 同一命令内调用） */
export function saveOnboarded(storage: StorageAdapter): void {
  writeDoc(storage, ONBOARD_KEY, true)
}

/** 引导弹窗文案（引擎成文；只在创建第一个档案的成功响应里随 vm 发给壳） */
export const ONBOARDING_PROMPT: OnboardingVm = {
  title: '第一次用？先花两分钟看一遍「方法」',
  body: '方法页把这套训练讲成一条步骤链：判词性 → 定考点 → 填形式，配一道成分图解完整例题和整张线索速查表。第一组练习前看一遍，做起题来就不懵。这个提示只出现一次，之后随时从顶栏进「方法」回炉。',
  viewLabel: '看方法页',
  skipLabel: '跳过，直接开始',
}
