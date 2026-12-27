import { chooseTempo, windows } from './tempo'

interface AudioSource {
  durationUs: number
  audio(start: number, end: number): Promise<{ sampleRate: number; channels: Float32Array[] } | null>
}

function readTempo(worker: Worker, channels: Float32Array[], sampleRate: number, signal: AbortSignal) {
  return new Promise<{ bpm: number | null } | null>((resolve, reject) => {
    const abort = () => resolve(null)
    signal.addEventListener('abort', abort, { once: true })
    worker.onmessage = ({ data }) => {
      signal.removeEventListener('abort', abort)
      if (data.error) reject(new Error(data.error))
      else resolve(data.result)
    }
    worker.onerror = (event) => {
      signal.removeEventListener('abort', abort)
      reject(new Error(event.message))
    }
    worker.postMessage(
      { channels, sampleRate },
      channels.map((c) => c.buffer),
    )
  })
}

// Decode one window at a time across the entire workspace, independently of playback.
export class Analyzer {
  private queue = Promise.resolve()
  analyze(media: AudioSource, signal: AbortSignal, receive: (bpm: number) => void) {
    this.queue = this.queue
      .then(async () => {
        if (signal.aborted || media.durationUs < 4e6) return
        const worker = new Worker(new URL('./tempo.worker.ts', import.meta.url), { type: 'module' })
        const results: (number | null)[] = []
        try {
          for (const [start, end] of windows(media.durationUs)) {
            if (signal.aborted) return
            const pcm = await media.audio(start, end)
            if (signal.aborted) return
            if (!pcm) continue
            const reading = await readTempo(worker, pcm.channels, pcm.sampleRate, signal)
            if (reading) results.push(reading.bpm)
          }
          const bpm = chooseTempo(results)
          if (bpm && !signal.aborted) receive(bpm)
        } finally {
          worker.terminate()
        }
      })
      .catch((error) => {
        if (!signal.aborted) console.warn('BPM 分析失败', error)
      })
  }
}
