/**
 * 判分规范化（spec：判分与错因归因）：去首尾空白、转小写、内部连续空白折叠为单空格。
 * 练习与测验同口径；题库里 answer 与 wrong 的键都必须已存成此规范形（校验器把关）。
 */
export function canonicalForm(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, ' ')
}
