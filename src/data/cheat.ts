import type { CheatGroup } from './types'

/**
 * 速查表（按词性分组，每行 [线索, 结论]）。组名与范围树组名是同一套九组词性。
 * 方法页、悬浮全表、题后相关条目三处共用这一份单一数据源（spec：数据模型）。
 */
export const CHEAT: CheatGroup[] = [
  {
    g: '形容词',
    rows: [
      ['be / look / sound / feel / smell / taste / get / become 后', '表语用形容词'],
      ['名词前面', '形容词修饰名词'],
      ['than', '比较级'],
      ['much / even / a little', '加强比较级'],
      ['the +（in / of…）范围', '最高级'],
    ],
  },
  {
    g: '副词',
    rows: [
      ['实义动词之后（修饰动作）', '用副词'],
      ['修饰整句（句首 / 句尾）', '用副词'],
    ],
  },
  {
    g: '名词',
    rows: [
      ['a / an / the 后', '用名词'],
      ['介词后', '用名词'],
      ['one of …', '复数名词'],
      ['many / few 后', '复数'],
      ['数词 > 1（two / three…）后', '复数名词'],
      ['much / little 后', '不可数'],
      ['every / each 后', '单数'],
      ['man→men、child→children', '不规则复数'],
    ],
  },
  {
    g: '动词',
    rows: [
      ['情态动词 / to 后', '原形'],
      ['enjoy / finish / practise 后', 'doing'],
      ['主语三单 + 一般现在时', '动词加 s / es'],
      ['yesterday / last… / now / Look!', '先定时态再定形式'],
    ],
  },
  {
    g: '代词',
    rows: [
      ['作主语', '主格（I / he / they）'],
      ['动词、介词后', '宾格（me / him / them）'],
      ['名词前面', '形容词性物主（my / his）'],
      ['后面无名词', '名词性物主（mine / his）'],
      ['主语和宾语是同一人或物', '反身代词（myself / themselves）'],
    ],
  },
  {
    g: '数词',
    rows: [
      ['"第几" / the 后', '序数词'],
      ['表数量', '基数词'],
      ['nine→ninth、twelve→twelfth', '不规则拼写'],
    ],
  },
  {
    g: '所有格',
    rows: [
      ['"某某的"', "名词加 's"],
      ['of + 名词', '无生命所有格'],
    ],
  },
  {
    g: '否定前缀',
    rows: [
      ['构成反义', 'un- / im- / in- / dis-'],
      ['p / b / m 开头的词根', '用 im-（impolite）'],
    ],
  },
  {
    g: '非谓语',
    rows: [
      ['作主语、宾语', 'doing'],
      ['表目的', 'to do'],
      ['介词后', 'doing'],
    ],
  },
]
