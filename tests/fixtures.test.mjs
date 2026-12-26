import { readFileSync, existsSync } from 'node:fs'
import { expect, test } from 'vitest'
const file = (name) => new URL('./.generated/' + name + '.mp4.json', import.meta.url)
const table = (name) => JSON.parse(readFileSync(file(name)))
const fixture = test.skipIf(!existsSync(file('vfr')))

fixture('V1/V2 固定帧率与跨 GOP 基准', () => {
  for (const [name, fps] of [
    ['cfr24', 24],
    ['cfr30', 30],
    ['cfr60', 60],
    ['ntsc', 30000 / 1001],
  ]) {
    const frames = table(name)
    expect(frames.length).toBe(Math.round(10 * fps))
    expect(frames[30].key && frames[60].key).toBe(true)
    expect(frames.some((f) => f.type === 'B')).toBe(true)
    expect(frames[100].us).toBe(Math.round(100e6 / fps))
  }
})
fixture('V3 变帧率与 V4 单帧素材', () => {
  const frames = table('vfr')
  expect(frames).toHaveLength(90)
  expect(frames.slice(29, 32).map((f) => f.us)).toEqual([966667, 1000000, 1016667])
  expect(table('single')).toHaveLength(1)
})
