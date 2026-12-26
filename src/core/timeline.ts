import { correction, normalizeBpm } from './tempo'

export interface Track {
  id: string
  name: string
  status: 'loading' | 'ready' | 'error'
  width: number
  height: number
  durationUs: number
  positionUs: number
  anchorUs: number
  selected: boolean
  ended: boolean
  volume: number
  bpm: number | null
  manual: boolean
  detectedBpm: number | null
}

// The caller samples once before changing a rate, selection or master. Only anchors
// affect subsequent playback. Reactive progress updates never advance the clock.
export class Timeline {
  tracks: Track[] = []
  masterId: string | null = null
  autoMatchBpm = true
  speed = 1
  playing = false
  private originSeconds = 0

  add(id: string, name: string) {
    this.tracks.push({
      id,
      name,
      status: 'loading',
      width: 0,
      height: 0,
      durationUs: 0,
      positionUs: 0,
      anchorUs: 0,
      selected: true,
      ended: false,
      volume: 1,
      bpm: null,
      manual: false,
      detectedBpm: null,
    })
    this.masterId ??= id
    return this.tracks[this.tracks.length - 1]
  }

  remove(track: Track) {
    const index = this.tracks.indexOf(track)
    if (index < 0) return
    this.tracks.splice(index, 1)
    if (this.masterId === track.id) this.masterId = this.tracks[0]?.id ?? null
    if (!this.active().length) this.playing = false
  }

  find(id: string) {
    return this.tracks.find((t) => t.id === id)
  }
  active() {
    return this.tracks.filter((t) => t.selected && t.status === 'ready')
  }
  reference() {
    const active = this.active()
    return (
      active.find((t) => t.id === this.masterId && !t.ended) ?? active.find((t) => !t.ended) ?? active[0]
    )
  }

  setBpm(track: Track, bpm: number, manual = true) {
    const normalized = normalizeBpm(bpm)
    if (!normalized) return
    if (!manual) track.detectedBpm = bpm
    if (!manual && track.manual) return
    track.bpm = normalized
    track.manual = manual
  }

  rate(track: Track) {
    const master = this.masterId && this.find(this.masterId)
    return this.speed * correction(master ? master.bpm : null, track.bpm, this.autoMatchBpm)
  }

  private position(track: Track, us: number) {
    track.positionUs = Math.min(track.durationUs, Math.max(0, Math.round(us)))
    track.ended = track.positionUs === track.durationUs
  }

  move(track: Track, us: number) {
    // 保留校速映射的小数余量，只在请求视频帧时量化到微秒。
    track.anchorUs = Math.min(track.durationUs, Math.max(0, us))
    this.position(track, track.anchorUs)
  }

  shiftByReference(ref: Track, targetUs: number) {
    const delta = (targetUs - ref.anchorUs) / this.rate(ref)
    for (const t of this.active()) this.move(t, t === ref ? targetUs : t.anchorUs + delta * this.rate(t))
  }

  sample(now: number) {
    if (!this.playing) return
    const elapsed = Math.max(0, now - this.originSeconds) * 1e6
    for (const t of this.active()) this.position(t, t.anchorUs + elapsed * this.rate(t))
  }

  freeze(now: number) {
    this.sample(now)
    this.originSeconds = now
    for (const t of this.tracks) t.anchorUs = t.positionUs
  }

  play(now: number) {
    const active = this.active()
    if (!active.length) return
    if (active.every((t) => t.ended)) for (const t of active) this.move(t, 0)
    this.originSeconds = now
    this.playing = true
  }
}
