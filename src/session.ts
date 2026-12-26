import { invoke } from '@tauri-apps/api/core'
import { onBeforeUnmount, reactive } from 'vue'
import { Timeline, type Track } from './core/timeline'
import { Analyzer } from './core/analyzer'
import { Mixer } from './core/audio'
import { openMedia, type LocalFile, type Media } from './media'

export type { Track }
export interface Session {
  readonly tracks: Track[]
  readonly masterId: string | null
  readonly playing: boolean
  readonly speed: number
  readonly busy: boolean
  readonly volume: number
  readonly muted: boolean
  readonly autoMatchBpm: boolean
  add(): void
  remove(id: string): void
  togglePlay(): void
  skip(seconds: number): void
  step(delta: number): void
  seek(id: string, fraction: number): void
  select(id: string, selected: boolean): void
  setVolume(value: number): void
  toggleMute(): void
  setTrackVolume(id: string, value: number): void
  setSpeed(value: number): void
  setAutoMatch(enabled: boolean): void
  setMaster(id: string): void
  setBpm(id: string, value: number): void
  attach(id: string, canvas: HTMLCanvasElement | null): void
}

interface Runtime {
  media?: Media
  canvas?: HTMLCanvasElement | null
  cancel: AbortController
  serial: number
  drawing: boolean
  displayed?: number
}

const clamp = (n: number) => Math.max(0, Math.min(n, 1))

export function useSession(): Session {
  const clock = reactive(new Timeline())
  const ui = reactive({ busy: false, volume: 1, muted: false })
  // Raw frames, DOM references and decoder state stay outside Vue reactivity.
  const runtimes = new Map<string, Runtime>()
  const analyzer = new Analyzer()
  const mixer = new Mixer()
  const mediaFor = (id: string) => runtimes.get(id)?.media
  let raf = 0
  let generation = 0
  let steps = Promise.resolve()
  let settingsRevision = 0
  let savedAutoMatch = clock.autoMatchBpm
  let settingWrites = Promise.resolve()
  let disposed = false

  function applyVolume() {
    mixer.volume(ui.volume, ui.muted, clock.tracks)
  }

  function reschedule(start = mixer.now()) {
    mixer.reset()
    if (!clock.active().length) clock.playing = false
    mixer.pump(clock, mediaFor, start)
    applyVolume()
  }

  function adjust(change: () => void) {
    const now = mixer.now()
    clock.freeze(now)
    change()
    reschedule(now)
  }

  function failed(track: Track, error: unknown) {
    if (!runtimes.has(track.id)) return
    console.error('媒体读取失败', error)
    track.status = 'error'
    release(track.id)
    reschedule()
  }

  async function fetchFrame(track: Track, realtime: boolean) {
    const rt = runtimes.get(track.id)
    if (!rt?.media || !rt.canvas || track.status !== 'ready') return
    if (realtime && rt.drawing) return
    const serial = ++rt.serial
    rt.drawing = true
    try {
      const frame = await rt.media.frameAt(track.positionUs)
      if (frame) return { frame, rt, serial, track }
    } catch (error) {
      if (rt.serial === serial) failed(track, error)
    } finally {
      if (rt.serial === serial) rt.drawing = false
    }
  }

  function present(result: Awaited<ReturnType<typeof fetchFrame>>) {
    if (!result) return
    const { frame, rt, serial, track } = result
    try {
      const canvas = rt.canvas
      if (
        rt.serial !== serial ||
        !canvas ||
        rt.cancel.signal.aborted ||
        frame.timestamp === rt.displayed
      )
        return
      if (canvas.width !== track.width) canvas.width = track.width
      if (canvas.height !== track.height) canvas.height = track.height
      canvas.getContext('2d', { alpha: false })?.drawImage(frame, 0, 0, track.width, track.height)
      rt.displayed = frame.timestamp
    } catch (error) {
      failed(track, error)
    } finally {
      frame.close()
    }
  }

  // An exact seek commits all selected pictures in a single browser task.
  async function exact(tracks = clock.active()) {
    const frames = await Promise.all(tracks.map((t) => fetchFrame(t, false)))
    frames.forEach(present)
  }

  function tick() {
    if (!clock.playing || disposed) return
    clock.sample(mixer.now())
    const active = clock.active()
    if (active.every((t) => t.ended)) {
      // 保存每路的实际末尾，之后的逆向步进才能从这些位置一起回退。
      pause()
      void exact(active)
      return
    }
    mixer.pump(clock, mediaFor)
    for (const track of active) void fetchFrame(track, true).then(present)
    raf = requestAnimationFrame(tick)
  }

  function pause() {
    clock.freeze(mixer.now())
    clock.playing = false
    cancelAnimationFrame(raf)
    mixer.reset()
  }

  function release(id: string) {
    const rt = runtimes.get(id)
    if (!rt) return
    runtimes.delete(id)
    rt.cancel.abort()
    rt.media?.close()
    void invoke('close_media', { id }).catch(console.warn)
  }

  async function load(file: LocalFile) {
    const track = clock.add(file.id, file.name)
    const rt: Runtime = { serial: 0, drawing: false, cancel: new AbortController() }
    runtimes.set(file.id, rt)
    try {
      const media = await openMedia(file, rt.cancel.signal)
      if (rt.cancel.signal.aborted) {
        media.close()
        return
      }
      rt.media = media
      adjust(() => {
        const ref = clock.reference()
        track.width = media.width
        track.height = media.height
        track.durationUs = media.durationUs
        track.status = 'ready'
        if (clock.playing && ref) clock.move(track, ref.positionUs)
      })
      await exact([track])
      if (media.hasAudio)
        analyzer.analyze(media, rt.cancel.signal, (bpm) => {
          if (track.manual || !clock.autoMatchBpm) clock.setBpm(track, bpm, false)
          else adjust(() => clock.setBpm(track, bpm, false))
        })
    } catch (error) {
      failed(track, error)
    }
  }

  settingWrites = invoke<{ autoMatchBpm: boolean }>('get_settings')
    .then((settings) => {
      savedAutoMatch = settings.autoMatchBpm
      if (!disposed && settingsRevision === 0)
        adjust(() => {
          clock.autoMatchBpm = settings.autoMatchBpm
        })
    })
    .catch(console.warn)

  onBeforeUnmount(() => {
    disposed = true
    ++generation
    pause()
    for (const id of runtimes.keys()) release(id)
    mixer.close()
  })

  return {
    get tracks() {
      return clock.tracks
    },
    get playing() {
      return clock.playing
    },
    get speed() {
      return clock.speed
    },
    get masterId() {
      return clock.masterId
    },
    get volume() {
      return ui.volume
    },
    get muted() {
      return ui.muted
    },
    get autoMatchBpm() {
      return clock.autoMatchBpm
    },
    get busy() {
      return ui.busy
    },
    async add() {
      const limit = 9 - clock.tracks.length
      if (ui.busy || limit <= 0) return
      ui.busy = true
      try {
        const files = await invoke<LocalFile[]>('open_media', { limit })
        if (disposed) {
          for (const file of files) void invoke('close_media', { id: file.id }).catch(console.warn)
          return
        }
        await Promise.all(files.map(load))
      } catch (error) {
        console.error('打开视频失败', error)
      } finally {
        ui.busy = false
      }
    },
    remove(id) {
      const track = clock.find(id)
      if (!track) return
      ++generation
      adjust(() => {
        clock.remove(track)
        release(id)
      })
    },
    attach(id, canvas) {
      const rt = runtimes.get(id)
      if (!rt || canvas === rt.canvas) return
      rt.canvas = canvas
      rt.displayed = undefined
      const track = clock.find(id)
      if (canvas && track?.status === 'ready') void exact([track])
    },
    togglePlay() {
      ++generation
      if (clock.playing) {
        pause()
        void exact()
      } else if (clock.active().length) {
        mixer.activate()
        const start = mixer.now() + 0.08
        clock.play(start)
        reschedule(start)
        cancelAnimationFrame(raf)
        raf = requestAnimationFrame(tick)
      }
    },
    skip(seconds) {
      ++generation
      adjust(() => {
        for (const t of clock.active())
          clock.move(t, t.positionUs + (seconds * 1e6 * clock.rate(t)) / clock.speed)
      })
      void exact()
    },
    seek(id, fraction) {
      const track = clock.find(id)
      if (!track?.selected || track.status !== 'ready') return
      ++generation
      adjust(() => clock.move(track, clamp(fraction) * track.durationUs))
      void exact([track])
    },
    step(delta) {
      if (clock.playing) pause()
      const request = generation
      // Serialize target computation, not rendering. Fast repeated presses accumulate.
      steps = steps
        .then(async () => {
          if (disposed || request !== generation) return
          const ref = clock.reference()
          const media = ref && mediaFor(ref.id)
          if (!ref || !media) return
          const target = await media.step(ref.positionUs, delta)
          if (request !== generation) return
          clock.shiftByReference(ref, target)
          void exact()
        })
        .catch((error) => {
          if (request === generation) console.error('逐帧定位失败', error)
        })
    },
    select(id, selected) {
      const track = clock.find(id)
      if (!track) return
      ++generation
      adjust(() => {
        track.selected = selected
      })
      void exact([track])
    },
    setSpeed(value) {
      adjust(() => {
        clock.speed = value
      })
    },
    setVolume(value) {
      ui.volume = clamp(value)
      applyVolume()
    },
    setTrackVolume(id, value) {
      const track = clock.find(id)
      if (track) track.volume = clamp(value)
      applyVolume()
    },
    toggleMute() {
      ui.muted = !ui.muted
      applyVolume()
    },
    setBpm(id, bpm) {
      const track = clock.find(id)
      if (track) adjust(() => clock.setBpm(track, bpm))
    },
    setMaster(id) {
      if (!clock.find(id)) return
      ++generation
      adjust(() => {
        clock.masterId = id
      })
    },
    setAutoMatch(enabled) {
      const rev = ++settingsRevision
      adjust(() => {
        clock.autoMatchBpm = enabled
      })
      settingWrites = settingWrites
        .then(async () => {
          await invoke('set_auto_match_bpm', { enabled })
          savedAutoMatch = enabled
        })
        .catch((error) => {
          console.error('设置保存失败', error)
          if (!disposed && settingsRevision === rev)
            adjust(() => {
              clock.autoMatchBpm = savedAutoMatch
            })
        })
    },
  }
}
