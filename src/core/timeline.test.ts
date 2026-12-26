import { it, expect } from 'vitest'
import { Timeline } from './timeline'

function setup() {
  const t = new Timeline()
  const [a, b, c] = ['a', 'b', 'c'].map((id) => {
    const track = t.add(id, id)
    track.status = 'ready'
    track.durationUs = 120e6
    return track
  })
  t.setBpm(a, 80)
  t.setBpm(b, 190)
  t.setBpm(c, 200)
  t.play(0)
  return { t, a, b, c }
}
it('RATE-12 切换 master 后锚点保持连续，关闭开关后等速', () => {
  const { t, a, b } = setup()
  t.freeze(19)
  expect([a.positionUs, b.positionUs]).toEqual([19e6, 16e6])
  t.masterId = b.id
  t.freeze(27)
  expect([a.positionUs, b.positionUs]).toEqual([28.5e6, 24e6])
  t.autoMatchBpm = false
  t.freeze(28)
  expect([a.positionUs, b.positionUs]).toEqual([29.5e6, 25e6])
})
it('RATE-13 手改具有优先权，Slave 互不影响，重新选主后全部跟随', () => {
  const { t, a, b, c } = setup()
  t.setBpm(b, 160)
  t.setBpm(b, 190, false)
  expect([t.rate(b), t.rate(c)]).toEqual([1, 0.8])
  t.setBpm(a, 180)
  expect([t.rate(b), t.rate(c)]).toEqual([1.125, 0.9])
  t.speed = 0.5
  expect(t.rate(c)).toBe(0.45)
})
it('SY-02/03 保留原偏移，取消选中冻结，移除后角色顺延', () => {
  const { t, a, b } = setup()
  t.autoMatchBpm = false
  t.move(b, 420000)
  t.freeze(15)
  expect(b.positionUs).toBe(15420000)
  b.selected = false
  t.freeze(17)
  expect(b.positionUs).toBe(15420000)
  b.selected = true
  t.freeze(18)
  expect(b.positionUs).toBe(16420000)
  t.remove(a)
  expect(t.masterId).toBe(b.id)
})
it('SY-04 短路结束不阻断，全部结束后可重播', () => {
  const { t, a, b } = setup()
  a.durationUs = 1e6
  t.sample(3)
  expect(a.ended).toBe(true)
  expect(b.ended).toBe(false)
  expect(t.reference()?.id).toBe('b')
  t.freeze(200)
  t.playing = false
  t.play(201)
  expect(t.tracks.map((x) => x.positionUs)).toEqual([0, 0, 0])
})
it('以基准帧反算组时间，逆向可返回结尾前一帧', () => {
  const { t, a, b } = setup()
  t.playing = false
  t.shiftByReference(a, 33333)
  expect(b.positionUs).toBe(28070)
  t.shiftByReference(a, 0)
  expect(b.positionUs).toBe(0)
})
it('千次跨帧定位按精确倍率映射，不逐帧累计从路的微秒舍入误差', () => {
  const { t, a, b } = setup()
  t.playing = false
  for (let i = 1; i <= 1000; i++) t.shiftByReference(a, Math.round((i * 1e6) / 30))
  expect(b.positionUs).toBe(Math.round((a.positionUs * 16) / 19))
})
