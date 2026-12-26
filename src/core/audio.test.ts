import { afterEach, expect, it, vi } from 'vitest'
import { Mixer } from './audio'
import { Timeline } from './timeline'
import type { Media, Pcm } from '../media'

afterEach(() => vi.unstubAllGlobals())

function setup() {
  const gains: Array<{ gain: { value: number } }> = []
  const nodes: Array<{ playbackRate: { value: number }; start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> }> = []
  const time = { now: 4 }
  vi.stubGlobal('AudioContext', class {
    get currentTime() { return time.now }
    createGain() {
      const gain = { gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() }
      gains.push(gain)
      return gain
    }
    createBuffer(_channels: number, frames: number, rate: number) {
      return { duration: frames / rate, getChannelData: () => new Float32Array(frames) }
    }
    createBufferSource() {
      const node = { playbackRate: { value: 1 }, connect: vi.fn(), start: vi.fn(), stop: vi.fn() }
      nodes.push(node)
      return node
    }
    close() {}
  })
  const clock = new Timeline()
  const master = clock.add('a', 'a.mp4')
  const slave = clock.add('b', 'b.mp4')
  for (const t of clock.tracks) {
    t.status = 'ready'
    t.durationUs = 300e6
  }
  clock.setBpm(master, 80)
  clock.setBpm(slave, 190)
  const audio = vi.fn(async (startUs: number, endUs: number): Promise<Pcm | null> => ({
    channels: [new Float32Array(Math.round((endUs - startUs) * 0.048))],
    sampleRate: 48000,
    startUs,
  }))
  const media = () => ({ hasAudio: true, audio }) as unknown as Media
  const mixer = new Mixer()
  mixer.activate()
  clock.play(time.now)
  return { mixer, clock, media, audio, nodes, gains, slave, time }
}

it.each([0.25, 0.5, 0.75, 1, 1.5, 2])('全局 %s× 只乘一次，声画共用同一校速', async (speed) => {
  const { mixer, clock, media, nodes, gains, slave } = setup()
  clock.speed = speed
  slave.volume = 0.4
  mixer.pump(clock, media)
  await Promise.resolve()
  expect(nodes).toHaveLength(2)
  expect(nodes[0].playbackRate.value).toBe(speed)
  expect(nodes[1].playbackRate.value).toBeCloseTo(speed * 16 / 19, 10)
  expect(nodes[1].start).toHaveBeenCalledWith(4, 0)
  mixer.volume(0.75, true, clock.tracks)
  expect(gains.map(g => g.gain.value)).toEqual([0, 1, 0.4])
  mixer.volume(0.75, false, clock.tracks)
  expect(gains.map(g => g.gain.value)).toEqual([0.75, 1, 0.4])
  mixer.reset()
  for (const node of nodes) expect(node.stop).toHaveBeenCalledOnce()
})

it('旧 PCM 在重排后到达不会发声，迟到的新片段按实际倍率裁切', async () => {
  const { mixer, clock, media, nodes, time, audio } = setup()
  let finish!: (pcm: Pcm | null) => void
  const old = new Promise<Pcm | null>((resolve) => { finish = resolve })
  clock.tracks[0].selected = false
  audio.mockReturnValueOnce(old)
  mixer.pump(clock, media)
  mixer.reset()
  mixer.pump(clock, media)
  time.now += 0.1
  finish({ startUs: 0, channels: [new Float32Array(48000)], sampleRate: 48000 })
  await Promise.resolve()
  await Promise.resolve()
  expect(nodes).toHaveLength(1)
  expect(nodes[0].start.mock.calls[0][1]).toBeCloseTo(0.1 * 16 / 19, 10)
  mixer.close()
})
