import type { Bank } from './types'
import { CHEAT } from './cheat'
import { SCOPE } from './scope'
import { QUESTIONS } from './questions'

export type {
  Bank,
  CheatGroup,
  CheatRef,
  CheatRow,
  Diagram,
  Difficulty,
  PartRole,
  Pos,
  PointChangeEntry,
  QuestionRecord,
  ScopeGroup,
  SentencePart,
  SurfaceChange,
  WrongEntry,
  WrongType,
} from './types'
export { POS } from './pos'
export { CHEAT } from './cheat'
export { SCOPE } from './scope'
export { QUESTIONS } from './questions'
export { TILE_SETS } from './tiles'
export type { BuildTile, SuffixOp } from './tiles'
export { POINT_CHANGES } from './point-changes'

/** 种子题库：v2 原型迁移（3 道练习 + 5 道测验，统一形状）；12 号票扩到 50 题 */
export const SEED_BANK: Bank = {
  questions: QUESTIONS,
  cheat: CHEAT,
  scope: SCOPE,
}
