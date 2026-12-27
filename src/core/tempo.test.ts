import { describe, expect, it } from 'vitest'
import { detectWindow } from './detect'
import { acceptedTempo, normalizeBpm, correction, chooseTempo, windows, downmix } from './tempo'

describe('BPM 倍频与实际速度', () => {
  it.each([
    [30, 120],
    [60, 120],
    [80, 160],
    [95, 190],
    [119.999, 239.998],
    [120, 120],
    [122, 122],
    [125, 125],
    [239.999, 239.999],
    [240, 120],
    [480, 120],
  ])('%s → %s', (n, expected) => {
    expect(normalizeBpm(n)).toBeCloseTo(expected, 8)
    expect(normalizeBpm(normalizeBpm(n))).toBeCloseTo(expected)
  })
  it.each([NaN, Infinity, 0, -100, null])('拒绝 %s', (n) => expect(normalizeBpm(n)).toBeNull())
  it.each([
    [80, 190, 16 / 19],
    [190, 80, 19 / 16],
    [80, 160, 1],
    [120, 240, 1],
    [95, 190, 1],
    [122, 125, 0.976],
    [160, null, 1],
    [null, 190, 1],
    [160, 200, 0.8],
    [152, 190, 0.8],
  ])('Master %s, Slave %s', (m, s, r) => {
    expect(correction(m, s, true)).toBeCloseTo(r!, 9)
    expect(correction(m, s, false)).toBe(1)
  })
  it('按倍频一致性投票，拒绝无稳定结果的片段', () => {
    expect(chooseTempo([80, 160, 191])).toBe(160)
    expect(chooseTempo([80, 100, 125])).toBeNull()
    expect(chooseTempo([120, 119.99, 60])).toBe(120)
    expect(chooseTempo([174, null, null])).toBeNull()
    expect(acceptedTempo({ bpmExact: 180, confidence: 0.12 })).toBeNull()
    expect(chooseTempo([])).toBeNull()
  })
  it('保留经过两段独立音频复核的中等置信读数，拒绝单次猜测和相互矛盾的读数', () => {
    const read = (bpmExact: number, confidence: number) => ({ bpmExact, confidence })
    const full = read(174.101, 0.5)
    const verify = (first: typeof full | null, second: typeof full | null) =>
      acceptedTempo({ ...full, halves: [first, second] })
    expect(acceptedTempo(full)).toBeNull()
    expect(verify(read(173.924, 0.328), read(174.057, 0.5))).toBeCloseTo(174.057)
    expect(verify(read(87, 0.7), read(174, 0.5))).toBe(174)
    expect(verify(read(174, 0.5), read(116, 0.8))).toBeNull()
    expect(verify(read(174, 0.5), read(174, 0.1))).toBeNull()
    expect(verify(null, read(174, 0.5))).toBeNull()
  })
  it('自动估计在折算边界两侧摇摆时放弃校速，手动折算不受影响', () => {
    const read = (bpmExact: number) => ({ bpmExact, confidence: 0.61 })
    expect(acceptedTempo({ ...read(119.98), halves: [read(120.04), read(119.97)] })).toBeNull()
    expect(normalizeBpm(119.98)).toBeCloseTo(239.96)
  })
  it('单声道混合及首中尾窗口无重叠', () => {
    expect([...downmix([Float32Array.of(0, 1), Float32Array.of(1, 0)])]).toEqual([0.5, 0.5])
    for (const s of [1, 5, 20, 34, 57, 66, 200]) {
      const w = windows(s * 1e6)
      expect(w.length).toBeLessThanOrEqual(3)
      w.forEach(([start, end], i) => {
        expect(start).toBeGreaterThanOrEqual(w[i - 1]?.[1] ?? 0)
        expect(end).toBeLessThanOrEqual(s * 1e6)
        expect(end - start).toBeLessThanOrEqual(24e6)
      })
    }
  })
  it.each([0, 80, 95, 120, 160, 190])('A1 %s BPM，实际检测器', async (bpm) => {
    const pcm = new Float32Array(24 * 48000)
    if (bpm) for (let i = 0; i * 60 < 24 * bpm; ++i) pcm[Math.round((i * 60 * 48000) / bpm)] = 1
    const result = await detectWindow(pcm, 48000)
    const actual = chooseTempo(result ? [result.bpm] : [])
    if (bpm) expect(Math.abs(actual! - normalizeBpm(bpm)!)).toBeLessThan(1)
    else expect(actual).toBeNull()
  })
})
