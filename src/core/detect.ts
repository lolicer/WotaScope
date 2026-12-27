import { analyzeChannelData } from 'realtime-bpm-analyzer/node'
import { acceptedTempo, needsConfirmation, type Estimate } from './tempo.ts'
import { refineTempo } from './refine.ts'

export async function detectWindow(pcm: Float32Array, sampleRate: number) {
  const reading = await analyzeChannelData(pcm, sampleRate)
  if (!reading) return null
  const { bpmExact, confidence } = reading
  const result: Estimate = { bpmExact, confidence }
  if (pcm.length >= 16 * sampleRate && needsConfirmation(result)) {
    // 复用已经解码的样本，串行验证前后两个互不重叠的片段，每段至少 8 秒。
    const middle = Math.floor(pcm.length / 2)
    result.halves = [
      await analyzeChannelData(pcm.subarray(0, middle), sampleRate),
      await analyzeChannelData(pcm.subarray(middle), sampleRate),
    ]
  }
  const accepted = acceptedTempo(result)
  return { ...result, bpm: accepted && refineTempo(pcm, sampleRate, accepted) }
}
