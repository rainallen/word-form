import type { Pos } from './types'

/** 词性清单（「判词性」步骤的选项全集，固定六值；题库 pos 字段的合法域） */
export const POS: readonly Pos[] = ['名词', '动词', '形容词', '副词', '代词', '数词']
