import type { PointChangeEntry } from './types'

/**
 * 变化签名表（01 票）：叶子考点 → given→answer 表层变化的纯声明，零逻辑（与 scope/cheat 同纪律）。
 * 两个消费方共用这一份词形知识，不重复发明：
 * - 校验器的产出交叉断言（01 票）：副考点对应变化必须真实出现在 given→answer 差异中；
 * - 「可拼出」断言（03 票）：题库每题答案必须可由所给词 + 该词性点选块拼出。
 * 首版只收测试足迹所需叶子（名词组、所有格两族、比较级/最高级）——叶子无条目时
 * 校验器对副考点标注从严拒标（question/change-signature-missing），扩表按需。
 */
export const POINT_CHANGES: PointChangeEntry[] = [
  {
    leaf: '单复数（规则）',
    changes: [
      { add: 's' }, // student → students
      { add: 'es' }, // watch → watches
      { drop: 'y', add: 'ies' }, // family → families（变 y 为 i 加 -es）
    ],
  },
  {
    leaf: '单复数（不规则）',
    changes: [
      {
        // 不规则词干对照表（初中足迹；题库线索里点名的同类一并收录）
        stem: {
          child: 'children',
          man: 'men',
          woman: 'women',
          foot: 'feet',
          tooth: 'teeth',
          mouse: 'mice',
        },
      },
    ],
  },
  {
    leaf: '不可数名词',
    changes: [{ keep: true }], // much 后保持原形（sugar → sugar）
  },
  {
    // 两式所有格：加 's（child's）/ 只加 '（复数 s 结尾：students'）。
    // "'" 变体不设「以 s 结尾」前置——apply 集合偏大只会多拒不会漏放（首版从严，误杀再放宽）
    leaf: "所有格 · 's/of",
    changes: [{ add: "'s" }, { add: "'" }],
  },
  {
    // 同上：两式所有格，"'" 不设 s 结尾前置
    leaf: "'s 所有格",
    changes: [{ add: "'s" }, { add: "'" }],
  },
  {
    leaf: 'of 结构',
    changes: [{ word: 'of' }], // China → of China（多词产出）
  },
  {
    leaf: '比较级',
    changes: [
      { add: 'er' }, // tall → taller
      { drop: 'y', add: 'ier' }, // happy → happier
      { word: 'more' }, // careful → more careful
    ],
  },
  {
    leaf: '最高级',
    changes: [
      { add: 'est' }, // tall → tallest
      { drop: 'y', add: 'iest' }, // happy → happiest
      { word: 'most' }, // careful → most careful
    ],
  },
]
