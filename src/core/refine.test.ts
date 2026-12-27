import { expect, it } from 'vitest'
import { refineTempo } from './refine'

it('通过多拍间距修正检测器 90 BPM 下限附近的截断', () => {
  const rate = 44100
  const pcm = new Float32Array(rate * 24)
  const target = 178.35
  for (let i = 0; (i * 60) / target < 24; i++) {
    const pos = Math.round((i * 60 * rate) / target)
    pcm.fill(0.7, pos, pos + 310)
  }
  expect(Math.abs(refineTempo(pcm, rate, 180) - target)).toBeLessThan(0.02)
})

it('短片、无周期和恒定偏置不能改变原始读数', () => {
  const pcm = new Float32Array(48000 * 24)
  expect(refineTempo(pcm, 48000, 175)).toBe(175)
  pcm.fill(0.25)
  expect(refineTempo(pcm, 48000, 175)).toBe(175)
  expect(refineTempo(pcm.subarray(0, 2000), 48000, 175)).toBe(175)
})
