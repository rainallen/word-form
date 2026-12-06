import type { QuestionRecord } from './types'

/**
 * 种子题库：v2 原型（docs/word-trans-v2-visual.html）PRACTICE 3 题 + QUIZ 5 题，
 * 迁移为统一的 QuestionRecord 形状（练习与测验共用同一题库）。
 * 迁移时的四处对齐（校验器把关，扩题时别退回去）：
 * - point / pointOptions 一律使用范围树叶子名（原型里的「形容词比较级」等已归位为「比较级」）；
 * - QUIZ 的 wrong 从「类型 · 规则」字符串拆为 {type, rule}，kp 归位为叶子考点，
 *   并补齐三步作答所需的 pointOptions / pointHint / icptWhy / parts；
 * - parts 末尾成分带上句末标点，确保能逐字拼回 pre/post；
 * - p1 的 clues 删去原型第 3 条（"需要成分分析的题 → 解析带主系表图解"——那是 UI 行为
 *   说明，不是本题的判定线索）。
 * 12 号票把题库扩到 50 题、覆盖全部 27 叶子并配平 基础:中考 ≈ 3:7。
 */
export const QUESTIONS: QuestionRecord[] = [
  {
    id: 'p1',
    pre: 'The flowers smell ',
    post: ' in the garden.',
    given: 'sweet',
    pos: '形容词',
    point: '系动词后接形容词',
    pointOptions: ['系动词后接形容词', '形容词变副词', '比较级', '最高级'],
    pointHint: '所给词 sweet 本身就是形容词原形；句中没有 than、也没有比较范围——考点是"系动词后面接什么"。',
    icptWhy:
      'smell 在这里不是"闻"这个动作，而是"闻起来"——它和 look、sound 是同一类<b>系动词</b>。空格就在系动词后面，充当句子的<b>表语</b>。想想：能站上表语位置的，是什么词性的词？',
    answer: 'sweet',
    wrong: {
      sweetly: {
        type: '形式错',
        rule: 'sweetly 是副词，副词不能作表语；主系表结构（The flowers / smell / ____）必须用形容词 sweet——这正是这题的陷阱',
      },
      sweetest: { type: '形式错', rule: '句中没有比较范围（of all / in the park），不用最高级' },
    },
    clues: [
      'smell 是系动词（同 look / sound / feel）→ 后接形容词作表语',
      '所给词 sweet 本身就是形容词——考点在"敢不敢填原形"',
    ],
    cheatRefs: [{ g: '形容词', rows: [0] }],
    parts: [
      { t: 'The flowers', c: 'subj', label: '主语' },
      { t: 'smell', c: 'pred', label: '系动词' },
      { t: '', blank: true, label: '表语位置' },
      { t: 'in the garden.', c: 'adv', label: '状语' },
    ],
    diagram: {
      subj: 'The flowers',
      link: 'smell',
      blank: 'sweet',
      blankLabel: '表语（形容词）',
      why: 'smell 是系动词，主系表结构的表语必须用形容词——填 sweet，不填 sweetly。',
    },
    hard: true,
    difficulty: '中考',
  },
  {
    id: 'p2',
    pre: 'It rained ',
    post: ' last night.',
    given: 'heavy',
    pos: '副词',
    point: '形容词变副词',
    pointOptions: ['形容词变副词', '比较级', '最高级', '单复数（规则）'],
    pointHint: '句子里没有 than，也没有比较范围；空格修饰的是动词 rained → 考形容词变副词。',
    icptWhy:
      '空格紧挨在 <b>rained</b> 后面——rained 是句子的<b>谓语动词</b>，空格修饰这个动作，充当<b>状语</b>。想想：修饰动词的，是什么词性的词？',
    answer: 'heavily',
    wrong: {
      heavyly: {
        type: '拼写错',
        rule: 'heavy 以"辅音字母 + y"结尾，要先变 y 为 i 再加 -ly：heavy → heav-i-ly',
      },
      heavly: { type: '拼写错', rule: '漏了变 y 为 i：heavy 的副词是 heav + i + ly = heavily' },
      heavy: { type: '形式错', rule: '所给词是形容词原形；修饰动词 rained 要用它的副词形式' },
    },
    clues: [
      'rained 是实义动词 → 空格修饰动词 → 用副词',
      'heavy 变副词：辅音字母 + y → 变 y 为 i 加 -ly → heavily',
      'last night 是时间状语，不影响词形',
    ],
    cheatRefs: [{ g: '副词', rows: [0] }],
    parts: [
      { t: 'It', c: 'subj', label: '主语' },
      { t: 'rained', c: 'pred', label: '谓语' },
      { t: '', blank: true, label: '状语位置' },
      { t: 'last night.', c: 'adv', label: '时间状语' },
    ],
    hard: false,
    difficulty: '基础',
  },
  {
    id: 'p3',
    pre: 'Lucy is one of the best ',
    post: ' in our class.',
    given: 'student',
    pos: '名词',
    point: '单复数（规则）',
    pointOptions: ['单复数（规则）', "所有格 · 's/of", '不可数名词', '基数词变序数词'],
    pointHint: '关键词是 one of（"……之一"）：of 后面接复数名词——所以这里考单复数。',
    icptWhy:
      '空格和前面的 one of the best 连在一起，在系动词 is 后面充当<b>表语</b>；the best 修饰的正是空格这个位置。想想：被"the best + ……"修饰的，是什么词性的词？',
    answer: 'students',
    wrong: {
      student: { type: '形式错', rule: '考点选对了（one of + 复数），但形式没变形：student → students' },
      studentes: { type: '拼写错', rule: 'student 以辅音字母结尾，直接加 -s：students' },
    },
    clues: ['one of + 复数名词 → students', 'the best 修饰名词 → 空格是名词', 'student 是规则变化，直接 +s'],
    cheatRefs: [{ g: '名词', rows: [2] }],
    parts: [
      { t: 'Lucy', c: 'subj', label: '主语' },
      { t: 'is', c: 'pred', label: '系动词' },
      { t: 'one of the best', blank: true, label: '表语位置' },
      { t: 'in our class.', c: 'attrib', label: '定语' },
    ],
    hard: false,
    difficulty: '基础',
  },
  {
    id: 'q1',
    pre: 'Two ',
    post: ' live in this building.',
    given: 'family',
    pos: '名词',
    point: '单复数（规则）',
    pointOptions: ['单复数（规则）', '单复数（不规则）', '不可数名词', "所有格 · 's/of"],
    pointHint: '数词 two 大于 1，后面要接复数名词；family 是规则变化（变 y 为 i 加 -es）——考规则单复数。',
    icptWhy:
      '空格前面的 <b>Two</b> 是数词，空格和它一起充当这句话的<b>主语</b>——后面的 live 正是"空格这群人"做的事。想想：能和数词连用作主语的，是什么词性的词？',
    answer: 'families',
    wrong: {
      familys: {
        type: '拼写错',
        rule: 'family 以"辅音字母 + y"结尾，要先变 y 为 i 再加 -es：families',
      },
      family: { type: '形式错', rule: 'two 是数词且大于 1，后面必须用复数名词 families' },
    },
    clues: ['two 是数词 > 1 → 后面接复数名词', 'family 以"辅音字母 + y"结尾 → 变 y 为 i 加 -es → families'],
    cheatRefs: [{ g: '名词', rows: [3, 4] }],
    parts: [
      { t: 'Two', c: 'attrib', label: '数词定语' },
      { t: '', blank: true, label: '主语位置' },
      { t: 'live', c: 'pred', label: '谓语' },
      { t: 'in this building.', c: 'adv', label: '地点状语' },
    ],
    hard: false,
    difficulty: '中考',
  },
  {
    id: 'q2',
    pre: 'I enjoy ',
    post: ' books on weekends.',
    given: 'read',
    pos: '动词',
    point: '动名词作宾语',
    pointOptions: ['动名词作宾语', '表目的 to do', '介词后 doing', '情态动词后接原形'],
    pointHint: '空格在 enjoy 后面作宾语；enjoy 这类动词后面接 doing——考动名词作宾语。',
    icptWhy:
      '空格紧挨在 <b>enjoy</b> 后面。enjoy 是句子的<b>谓语动词</b>，空格的位置是它的<b>宾语</b>。想想：动词后面能充当宾语的，可以是什么形式？',
    answer: 'reading',
    wrong: {
      read: { type: '形式错', rule: 'enjoy 后接 doing：enjoy reading（enjoy 后不接动词原形）' },
    },
    clues: ['enjoy 后接 doing', 'read 直接加 -ing，无拼写变化'],
    cheatRefs: [{ g: '非谓语', rows: [0] }],
    parts: [
      { t: 'I', c: 'subj', label: '主语' },
      { t: 'enjoy', c: 'pred', label: '谓语' },
      { t: '', blank: true, label: '宾语位置' },
      { t: 'books', c: 'obj', label: '宾语' },
      { t: 'on weekends.', c: 'adv', label: '时间状语' },
    ],
    hard: false,
    difficulty: '基础',
  },
  {
    id: 'q3',
    pre: 'September is the ',
    post: ' month of the year.',
    given: 'nine',
    pos: '数词',
    point: '基数词变序数词',
    pointOptions: ['基数词变序数词', '最高级', '单复数（规则）', '不可数名词'],
    pointHint: '空格前的 the 加句意"第九个月"提示要用序数词；nine → ninth 是拼写变化——考基数词变序数词。',
    icptWhy:
      '空格前面是 <b>the</b>，空格修饰后面的名词 <b>month</b>，充当<b>定语</b>。想想：能站在"the + ____ + 名词"这个位置上的，是什么词性的词？',
    answer: 'ninth',
    wrong: {
      nineth: { type: '拼写错', rule: 'nine 去 e 加 th → ninth（不是 nineth）' },
      nine: { type: '形式错', rule: 'the 后接序数词：the ninth month' },
    },
    clues: ['"the + 第几" → 用序数词：the ninth month', 'nine 去 e 加 th → ninth（不是 nineth，不规则拼写）'],
    cheatRefs: [{ g: '数词', rows: [0, 2] }],
    parts: [
      { t: 'September', c: 'subj', label: '主语' },
      { t: 'is', c: 'pred', label: '系动词' },
      { t: 'the', c: 'attrib', label: '冠词' },
      { t: '', blank: true, label: '定语位置' },
      { t: 'month of the year.', c: 'obj', label: '表语（中心词）' },
    ],
    hard: false,
    difficulty: '中考',
  },
  {
    id: 'q4',
    pre: "It's ",
    post: ' to talk with your mouth full.',
    given: 'polite',
    pos: '形容词',
    point: 'im-（p / b / m 开头）',
    pointOptions: ['im-（p / b / m 开头）', 'un- / in- / dis-', '比较级', '最高级'],
    pointHint: '句意"嘴里含着东西说话"是不礼貌 → 要加否定前缀；polite 以 p 开头 → 用 im-。',
    icptWhy:
      "<b>It's</b>（It is）里的 is 是<b>系动词</b>，空格就在系动词后面，充当<b>表语</b>。想想：能站上表语位置的，是什么词性的词？",
    answer: 'impolite',
    wrong: {
      unpolite: { type: '形式错', rule: 'polite 以 p 开头，否定前缀用 im-（不是 un-）' },
      polite: { type: '形式错', rule: '句意需要否定：嘴里含着东西说话是不礼貌的' },
    },
    clues: ['句意"嘴里含着东西说话"→ 不礼貌 → 需要否定前缀', 'polite 以 p 开头 → 用 im-：impolite'],
    cheatRefs: [{ g: '否定前缀', rows: [0, 1] }],
    parts: [
      { t: "It's", c: 'subj', label: '形式主语' },
      { t: '', blank: true, label: '表语位置' },
      { t: 'to talk with your mouth full.', c: 'subj', label: '真正的主语' },
    ],
    hard: false,
    difficulty: '中考',
  },
  {
    id: 'q5',
    pre: 'Look! The children ',
    post: ' football on the playground.',
    given: 'play',
    pos: '动词',
    point: '现在进行时',
    pointOptions: ['现在进行时', '一般现在时（三单）', '一般过去时', '情态动词后接原形'],
    pointHint: 'Look! 提示动作正在发生 → 现在进行时；the children 是复数 → be 动词用 are。',
    icptWhy:
      '空格前面是主语 <b>The children</b>，空格本身就是这句话的<b>谓语</b>位置，后面还带着宾语 football。想想：能作谓语的，是什么词性的词？',
    answer: 'are playing',
    wrong: {
      playing: { type: '形式错', rule: '缺 be 动词：进行时要用 be + doing' },
      'is playing': { type: '形式错', rule: 'the children 是复数，be 动词用 are，不用 is' },
      play: { type: '形式错', rule: 'Look! 提示动作正在发生，要用进行时' },
    },
    clues: ['Look! 提示动作正在发生 → 现在进行时 be + doing', 'the children 是复数 → be 动词用 are，不用 is'],
    cheatRefs: [{ g: '动词', rows: [2, 3] }],
    parts: [
      { t: 'Look!', c: 'adv', label: '提示语' },
      { t: 'The children', c: 'subj', label: '主语' },
      { t: '', blank: true, label: '谓语位置' },
      { t: 'football', c: 'obj', label: '宾语' },
      { t: 'on the playground.', c: 'adv', label: '地点状语' },
    ],
    diagram: {
      subj: 'The children',
      blank: 'are playing',
      blankLabel: '谓语 · 进行时',
      obj: 'football',
      why: 'Look! 说明动作正在发生 → 谓语用现在进行时；主语 the children 是复数 → be 动词用 are → are playing。',
    },
    hard: true,
    difficulty: '中考',
  },
]
