// The PCM entry contains no Node APIs and works without an AudioContext in a Worker.
import { detectWindow } from './detect'
import { downmix } from './tempo'

self.onmessage = async ({ data: { channels, sampleRate } }) => {
  try {
    const result = await detectWindow(downmix(channels), sampleRate)
    self.postMessage({ result: result && { bpm: result.bpm } })
  } catch (error) {
    self.postMessage({ error: String(error) })
  }
}
