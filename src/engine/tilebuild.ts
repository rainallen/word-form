import type { Pos } from '../data/types'
import { canonicalForm } from './normalize'
import { TILE_SETS, type BuildTile } from '../data/tiles'

/**
 * 点选构造的拼装语义（03 票；拼装区 UI 在 04 票）。
 * 一个「块序列」按线性顺序折算成答案串：功能词/整词块自成一词（点击自动带空格）、
 * 后缀块按正字法合并进末词、前缀块拼到串首。所给词（原形，取规范形）恒为可用块。
 * 判分口径零改动：拼出的串与打字输入一样走 canonicalForm 全等（设计文档 Q2/Q7）。
 */

/** 拼装的最长块数（设计文档 Q7：线性追加，答案最长三块，如 are + 原形 + -ing） */
const MAX_BUILD_TILES = 3

/** 辅音字母 + y 结尾（变 y 为 i 的适用形状；元音 + y 不适用，如 play → playing） */
const CONSONANT_Y_RE = /[bcdfghjklmnpqrstvwxz]y$/

/**
 * 重读闭音节词尾：末位单个辅音（w/x/y 从不双写）、前接单元音、再前是辅音或词首、
 * 全词仅一个元音组（多音节默认非重读结尾，如 visit → visited 不双写）→ 双写末辅音。
 */
function endsInStressedCvc(stem: string): boolean {
  if (stem.length < 3) return false
  const last = stem.at(-1)!
  const prev = stem.at(-2)!
  const before = stem.at(-3)!
  if (!/[bcdfghjklmnprstvz]/.test(last)) return false
  if (!/[aeiou]/.test(prev) || /[aeiou]/.test(before)) return false
  return (stem.match(/[aeiou]+/g) ?? []).length === 1
}

/**
 * 把后缀块合并到词干上：按块的拼写路径声明（SuffixOp）与词干词尾形状择一路径执行；
 * 词尾形状不适用（如 -ies 遇到非 y 结尾）时返回 null——该块对此词干不可用。
 */
function mergeSuffix(stem: string, tile: Extract<BuildTile, { kind: 'suffix' }>): string | null {
  const core = tile.text.replace(/^-/, '')
  const ops = tile.ops
  if (ops.includes('replace-y')) {
    return stem.endsWith('y') ? stem.slice(0, -1) + core : null // famil + ies = families
  }
  if (ops.includes('drop-e') && stem.endsWith('e')) {
    return stem.slice(0, -1) + core // hop(ed) → hoped
  }
  if (ops.includes('y-to-i') && CONSONANT_Y_RE.test(stem)) {
    return stem.slice(0, -1) + 'i' + core // happ(i)est、heav(i)ly
  }
  if (ops.includes('double') && endsInStressedCvc(stem)) {
    return stem + stem.slice(-1) + core // sto(pp)ed
  }
  return ops.includes('append') ? stem + core : null
}

/**
 * 把一个块接到当前串上，返回新串；块对此串不可用时返回 null：
 * - word / func：自成一词（串非空则空格分隔）——to catch、are playing、of china；
 * - suffix：合并进末词（串为空则无处可挂）；
 * - prefix：拼到串首（串为空则无处可拼）。
 */
function applyTile(s: string, tile: BuildTile): string | null {
  switch (tile.kind) {
    case 'word':
    case 'func': {
      const text = tile.text.toLowerCase()
      return s === '' ? text : `${s} ${text}`
    }
    case 'suffix': {
      const cut = s.lastIndexOf(' ') + 1
      const stem = s.slice(cut)
      if (stem === '') return null
      const merged = mergeSuffix(stem, tile)
      return merged === null ? null : s.slice(0, cut) + merged
    }
    case 'prefix': {
      if (s === '') return null
      return tile.text.replace(/-$/, '').toLowerCase() + s
    }
  }
}

/**
 * 块序列 → 答案串（04 票拼装区判分复用）：从空串起逐块折算，不可用块视为无效输入
 * 直接短路返回当前串。所给词以原形块（word 类）身份进序列，不单列参数。
 * 比较一律走 canonicalForm 口径。
 */
export function assembleTiles(seq: readonly BuildTile[]): string {
  let s = ''
  for (const tile of seq) {
    const next = applyTile(s, tile)
    if (next === null) return s
    s = next
  }
  return s
}

/**
 * 「可拼出」判定（03 票校验器断言的芯）：是否存在至多 MAX_BUILD_TILES 个块
 * （含原形）的序列，由所给词折算出目标答案。宽度优先逐层扩展，状态按串去重、
 * 超过目标长度的剪枝——集合是静态全量，判定只依赖 given / answer / 词性，
 * 不读题面特征与学生数据（防泄底纪律机械化）。
 */
export function assemblableByTiles(given: string, answer: string, pos: Pos): boolean {
  const target = canonicalForm(answer)
  if (target === '') return false
  const root: BuildTile = { kind: 'word', text: canonicalForm(given) }
  const tiles = [...TILE_SETS[pos], root]
  let frontier = new Set([''])
  const seen = new Set([''])
  for (let depth = 0; depth < MAX_BUILD_TILES; depth++) {
    const next = new Set<string>()
    for (const s of frontier) {
      for (const tile of tiles) {
        const built = applyTile(s, tile)
        if (built === null) continue
        const cand = canonicalForm(built)
        if (cand.length > target.length || seen.has(cand)) continue
        if (cand === target) return true
        next.add(cand)
        seen.add(cand)
      }
    }
    frontier = next
    if (frontier.size === 0) return false
  }
  return false
}
