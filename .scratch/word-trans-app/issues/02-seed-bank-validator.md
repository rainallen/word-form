# 02: 种子题库与校验器

**What to build:** 数据层落地：从 v2 原型迁移种子数据（3 道练习题 + 5 道测验题、速查表 9 组、范围树 27 叶子）为独立数据模块；引擎提供**题库校验命令**，校验测试族全绿。校验器是后续扩题（12 号票）与一切抽题逻辑的守门员——标注错误是本项目最大的数据风险（见 spec Further Notes）。

**Blocked by:** 01.

**Status:** ready-for-agent

- [ ] 每题 `point` ∈ 范围树叶子；`cheatRefs` 指向真实组与行号
- [ ] `wrong` 映射键均不规范等于 `answer`、且互相不等；`pointOptions` 恰含正确考点 + 3 个互异干扰项
- [ ] `parts` 能拼回 pre/post 文本；`diagram` 仅 `hard` 题有；`pos` ∈ 六词性
- [ ] 校验作为引擎命令可独立运行，人为注入坏数据能让测试变红
