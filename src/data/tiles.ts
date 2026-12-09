import type { Pos } from './types'

/**
 * 点选块集合（03 票）：练习第 3 步「填形式」拼装区的数据地基（拼装区 UI 在 04 票）。
 *
 * 集合按所给词**词性**分组、固定全量——绝不按题面特征或学生历史裁剪排序（防泄底，
 * 设计文档 Q5）：按词性分组只泄露「所给词的词性」，那是第 1 步学生自己刚判过的。
 * 数据层纪律：纯声明、零逻辑；拼装语义（功能词空格、词缀正字法合并）在
 * engine/tilebuild.ts，校验器「可拼出」断言在 engine/validate.ts。
 *
 * 块的面文本即拼进答案的表层串：后缀带前导 '-'、前缀带尾随 '-'（引擎拼装时剥掉）；
 * 功能词块与整词块是光杆词。所给词本身（原形）恒为可用块，不写进集合。
 */

/**
 * 后缀块参与的拼写路径（正字法变化的知识声明；引擎按所挂词干的词尾形状择一执行）：
 * - append    直加（slowly、gets、goes）
 * - drop-e    去末尾 e 再加（hoped、coming）
 * - y-to-i    辅音字母 + y 结尾 → 变 y 为 i 再加（heavily、happiest）
 * - replace-y 去尾变 y（family → families：块面 '-ies' 整体替换末尾 y）
 * - double    重读闭音节双写末辅音再加（stopped）
 */
export type SuffixOp = 'append' | 'drop-e' | 'y-to-i' | 'replace-y' | 'double'

/** 点选块：后缀 / 前缀 / 功能词（自成一词、点击自动带空格）/ 整词（全表类集合） */
export type BuildTile =
  | { kind: 'suffix'; text: string; ops: readonly SuffixOp[] }
  | { kind: 'prefix'; text: string }
  | { kind: 'func'; text: string }
  | { kind: 'word'; text: string }

/**
 * 动词块：进行/时态功能词 + 四类词缀 + 否定前缀 dis-（agree → disagree）。
 * 否定前缀跨词性出现（形容词/副词集合也有 un-/im-/dis-），动词集合按全量口径收录 dis-。
 */
const VERB_TILES: readonly BuildTile[] = [
  { kind: 'func', text: 'to' },
  { kind: 'func', text: 'is' },
  { kind: 'func', text: 'am' },
  { kind: 'func', text: 'are' },
  { kind: 'func', text: 'was' },
  { kind: 'func', text: 'were' },
  { kind: 'suffix', text: '-s', ops: ['append'] },
  // 三单 -es 含变 y 为 i 通路（study → studies、carry → carries）；动词集合没有 -ies 块，
  // 缺这条通路会把合法未来题误判拼不出
  { kind: 'suffix', text: '-es', ops: ['y-to-i', 'append'] },
  { kind: 'suffix', text: '-ed', ops: ['drop-e', 'y-to-i', 'double', 'append'] },
  { kind: 'suffix', text: '-ing', ops: ['drop-e', 'double', 'append'] },
  { kind: 'prefix', text: 'dis-' },
]

/** 形容词 / 副词共用同一份集合（单源：两键引用同一数组，壳与引擎只消费不复制） */
const ADJ_ADV_TILES: readonly BuildTile[] = [
  { kind: 'suffix', text: '-er', ops: ['y-to-i', 'drop-e', 'double', 'append'] },
  { kind: 'suffix', text: '-est', ops: ['y-to-i', 'drop-e', 'double', 'append'] },
  { kind: 'suffix', text: '-ly', ops: ['y-to-i', 'append'] },
  { kind: 'func', text: 'more' },
  { kind: 'func', text: 'most' },
  { kind: 'prefix', text: 'un-' },
  { kind: 'prefix', text: 'im-' },
  { kind: 'prefix', text: 'dis-' },
]

/**
 * 名词块：单复数词缀（-ies 即「去尾变 y」）、两式所有格、of 结构块，
 * 加不规则复数全表（整词块，与人称代词全表同纪律）——men / children 这类词干替换
 * 无法由词缀拼出，靠全表覆盖；将来扩表按需。
 */
const NOUN_TILES: readonly BuildTile[] = [
  { kind: 'suffix', text: '-s', ops: ['append'] },
  { kind: 'suffix', text: '-es', ops: ['append'] },
  { kind: 'suffix', text: '-ies', ops: ['replace-y'] },
  { kind: 'suffix', text: "'s", ops: ['append'] },
  { kind: 'suffix', text: "'", ops: ['append'] },
  { kind: 'func', text: 'of' },
  { kind: 'word', text: 'men' },
  { kind: 'word', text: 'women' },
  { kind: 'word', text: 'children' },
  { kind: 'word', text: 'feet' },
  { kind: 'word', text: 'teeth' },
  { kind: 'word', text: 'mice' },
  { kind: 'word', text: 'people' },
]

/** 代词块：人称代词全表（主格 / 宾格 / 形容词性物主 / 名词性物主 / 反身） */
const PRONOUN_TILES: readonly BuildTile[] = [
  { kind: 'word', text: 'I' },
  { kind: 'word', text: 'me' },
  { kind: 'word', text: 'my' },
  { kind: 'word', text: 'mine' },
  { kind: 'word', text: 'myself' },
  { kind: 'word', text: 'we' },
  { kind: 'word', text: 'us' },
  { kind: 'word', text: 'our' },
  { kind: 'word', text: 'ours' },
  { kind: 'word', text: 'ourselves' },
  { kind: 'word', text: 'you' },
  { kind: 'word', text: 'your' },
  { kind: 'word', text: 'yours' },
  { kind: 'word', text: 'yourself' },
  { kind: 'word', text: 'yourselves' },
  { kind: 'word', text: 'he' },
  { kind: 'word', text: 'him' },
  { kind: 'word', text: 'his' },
  { kind: 'word', text: 'himself' },
  { kind: 'word', text: 'she' },
  { kind: 'word', text: 'her' },
  { kind: 'word', text: 'hers' },
  { kind: 'word', text: 'herself' },
  { kind: 'word', text: 'it' },
  { kind: 'word', text: 'its' },
  { kind: 'word', text: 'itself' },
  { kind: 'word', text: 'they' },
  { kind: 'word', text: 'them' },
  { kind: 'word', text: 'their' },
  { kind: 'word', text: 'theirs' },
  { kind: 'word', text: 'themselves' },
]

/**
 * 数词块：序数词全表（整词块）。基数词变序数词的通路不规则（second / twelfth 无法
 * 由词缀拼出），与人称代词同纪律走全表；复合序数词（twenty-first 等）暂不收，
 * 题库出现时扩表（校验器「可拼出」断言会拦住缺口）。
 */
const ORDINAL_TILES: readonly BuildTile[] = [
  { kind: 'word', text: 'first' },
  { kind: 'word', text: 'second' },
  { kind: 'word', text: 'third' },
  { kind: 'word', text: 'fourth' },
  { kind: 'word', text: 'fifth' },
  { kind: 'word', text: 'sixth' },
  { kind: 'word', text: 'seventh' },
  { kind: 'word', text: 'eighth' },
  { kind: 'word', text: 'ninth' },
  { kind: 'word', text: 'tenth' },
  { kind: 'word', text: 'eleventh' },
  { kind: 'word', text: 'twelfth' },
  { kind: 'word', text: 'thirteenth' },
  { kind: 'word', text: 'fifteenth' },
  { kind: 'word', text: 'twentieth' },
  { kind: 'word', text: 'thirtieth' },
  { kind: 'word', text: 'fortieth' },
  { kind: 'word', text: 'fiftieth' },
  { kind: 'word', text: 'sixtieth' },
  { kind: 'word', text: 'seventieth' },
  { kind: 'word', text: 'eightieth' },
  { kind: 'word', text: 'ninetieth' },
  { kind: 'word', text: 'hundredth' },
]

/** 按词性分组的固定全量块集合（静态单源：不依赖任何题目或档案数据） */
export const TILE_SETS: Readonly<Record<Pos, readonly BuildTile[]>> = {
  动词: VERB_TILES,
  形容词: ADJ_ADV_TILES,
  副词: ADJ_ADV_TILES,
  名词: NOUN_TILES,
  代词: PRONOUN_TILES,
  数词: ORDINAL_TILES,
}
