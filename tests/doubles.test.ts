import { describe, expect, it } from 'vitest'
import { fixedClock, memoryStorage, seededRng } from './helpers/doubles'

// 测试替身的契约测试：它们承载后续所有引擎测试的可复现性，坏了要第一时间知道。

describe('内存 storage 适配器', () => {
  it('set 后 get 返回原值；未命中返回 null；remove 后回到 null', () => {
    const s = memoryStorage()
    expect(s.get('k')).toBeNull()
    s.set('k', 'v1')
    expect(s.get('k')).toBe('v1')
    s.set('k', 'v2')
    expect(s.get('k')).toBe('v2')
    s.remove('k')
    expect(s.get('k')).toBeNull()
  })

  it('键互相隔离；keys() 反映当前全部键', () => {
    const s = memoryStorage()
    s.set('a', '1')
    s.set('b', '2')
    expect(s.keys().sort()).toEqual(['a', 'b'])
    s.remove('a')
    expect(s.keys()).toEqual(['b'])
  })
})

describe('固定 clock', () => {
  it('now() 恒返回给定时间戳', () => {
    const t = Date.parse('2026-12-06T08:00:00+08:00')
    const clock = fixedClock(t)
    expect(clock.now()).toBe(t)
    expect(clock.now()).toBe(t)
  })
})

describe('种子 rng', () => {
  it('同种子同序列；输出恒在 [0,1)', () => {
    const a = seededRng(42)
    const b = seededRng(42)
    const seqA = Array.from({ length: 20 }, () => a())
    const seqB = Array.from({ length: 20 }, () => b())
    expect(seqA).toEqual(seqB)
    for (const v of seqA) {
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThan(1)
    }
  })

  it('不同种子序列不同', () => {
    const a = seededRng(1)
    const b = seededRng(2)
    const seqA = Array.from({ length: 10 }, () => a())
    const seqB = Array.from({ length: 10 }, () => b())
    expect(seqA).not.toEqual(seqB)
  })
})
