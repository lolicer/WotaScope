// The PCM entry contains no Node APIs and works without an AudioContext in a Worker.
import { analyzeChannelData } from 'realtime-bpm-analyzer/node'
import { downmix } from './tempo'

self.onmessage = async ({ data: { channels, sampleRate } }) => {
  try {
    const result = await analyzeChannelData(downmix(channels), sampleRate)
    self.postMessage({ result })
  } catch (error) {
    self.postMessage({ error: String(error) })
  }
}
