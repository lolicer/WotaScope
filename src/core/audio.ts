import type { Media } from '../media'
import type { Track, Timeline } from './timeline'

type Voice = {
  gain: GainNode
  end: number
  cursor: number
  reading: boolean
  sources: Set<AudioBufferSourceNode>
}

// One audio hardware clock for all tracks. Video-only systems use a monotonic clock.
export class Mixer {
  private context?: AudioContext
  private master?: GainNode
  private voices = new Map<string, Voice>()
  private attempted = false

  activate() {
    if (!this.attempted) {
      this.attempted = true
      try {
        this.context = new AudioContext({ latencyHint: 'interactive' })
        this.master = this.context.createGain()
        this.master.connect(this.context.destination)
      } catch (error) {
        console.warn('音频输出不可用', error)
      }
    }
    if (this.context?.state === 'suspended') void this.context.resume().catch(console.warn)
  }
  now() {
    return this.context?.currentTime ?? performance.now() / 1000
  }

  volume(master: number, muted: boolean, tracks: Track[]) {
    if (this.master) this.master.gain.value = muted ? 0 : master
    for (const track of tracks) {
      const voice = this.voices.get(track.id)
      if (voice) voice.gain.gain.value = track.volume
    }
  }

  reset() {
    for (const voice of this.voices.values()) {
      for (const node of voice.sources) node.stop()
      voice.gain.disconnect()
    }
    this.voices.clear()
  }

  pump(
    timeline: Pick<Timeline, 'active' | 'rate' | 'playing'>,
    mediaFor: (id: string) => Media | undefined,
    start = this.now(),
  ) {
    const ctx = this.context
    if (!ctx || !this.master || !timeline.playing) return
    for (const track of timeline.active()) {
      const media = mediaFor(track.id)
      if (!media?.hasAudio || track.ended) continue
      let voice = this.voices.get(track.id)
      if (!voice) {
        const gain = ctx.createGain()
        gain.gain.value = track.volume
        gain.connect(this.master)
        voice = { gain, cursor: track.positionUs, end: start, reading: false, sources: new Set() }
        this.voices.set(track.id, voice)
      }
      if (voice.reading || voice.end > ctx.currentTime + 0.45) continue
      // Skip stale packets after a long compositor stall.
      if (voice.end < ctx.currentTime - 0.1) {
        voice.end = ctx.currentTime
        voice.cursor = track.positionUs
      }
      const rate = timeline.rate(track)
      const until = Math.min(track.durationUs, voice.cursor + Math.round(0.65e6 * rate))
      if (until > voice.cursor) void this.schedule(ctx, voice, media, track.id, until, rate)
    }
  }

  private async schedule(
    ctx: AudioContext,
    voice: Voice,
    media: Media,
    id: string,
    until: number,
    rate: number,
  ) {
    voice.reading = true
    const start = voice.end
    const from = voice.cursor
    voice.end += (until - from) / 1e6 / rate
    voice.cursor = until
    try {
      const pcm = await media.audio(from, until)
      if (!pcm || this.voices.get(id) !== voice) return
      const buffer = ctx.createBuffer(pcm.channels.length, pcm.channels[0].length, pcm.sampleRate)
      pcm.channels.forEach((channel, i) => buffer.getChannelData(i).set(channel))
      const node = ctx.createBufferSource()
      node.buffer = buffer
      node.playbackRate.value = rate
      const time = start + (pcm.startUs - from) / 1e6 / rate
      const late = Math.max(0, ctx.currentTime - time) * rate
      if (late >= buffer.duration) return
      node.connect(voice.gain)
      node.onended = () => {
        voice.sources.delete(node)
        node.disconnect()
      }
      node.start(Math.max(time, ctx.currentTime), late)
      voice.sources.add(node)
    } catch (error) {
      if (this.voices.get(id) === voice) {
        console.warn('无法播放此音轨', error)
        voice.end = Infinity
      }
    } finally {
      voice.reading = false
    }
  }
  close() {
    this.reset()
    void this.context?.close()
  }
}
