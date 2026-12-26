export function normalizeBpm(value: number | null) {
  if (value == null || !Number.isFinite(value) || value <= 0) return null
  while (value < 120) value *= 2
  while (value >= 240) value /= 2
  return value
}

export function correction(master: number | null, local: number | null, enabled: boolean) {
  const m = normalizeBpm(master)
  const s = normalizeBpm(local)
  return enabled && m && s ? m / s : 1
}

export type Estimate = { bpmExact: number; confidence: number | null }

// 在对数轴上比较倍频等价的窗口，避免 119.99 和 120 被当成两种节奏。
export function chooseTempo(estimates: Estimate[]) {
  const bpm: number[] = []
  for (const estimate of estimates) {
    const n = normalizeBpm(estimate.bpmExact)
    if (n && (estimate.confidence == null || estimate.confidence >= 0.55)) bpm.push(n)
  }
  const groups = bpm.map((pivot) =>
    bpm
      .map((n) => n * 2 ** Math.round(Math.log2(pivot / n)))
      .filter((n) => Math.abs(n / pivot - 1) <= 0.025),
  )
  const best = groups.sort((a, b) => b.length - a.length)[0]
  if (!best || best.length <= estimates.length / 2) return null
  best.sort((a, b) => a - b)
  return normalizeBpm((best[Math.floor(best.length / 2)] + best[Math.floor((best.length - 1) / 2)]) / 2)
}

export function windows(durationUs: number): [number, number][] {
  const count = Math.max(1, Math.min(3, Math.floor(durationUs / 20e6)))
  const size = Math.min(24e6, Math.floor(durationUs / count))
  return Array.from({ length: count }, (_, i) => {
    const start = Math.floor(((durationUs - size) * i) / Math.max(1, count - 1))
    return [start, start + size]
  })
}

export function downmix(channels: Float32Array[]) {
  const mono = new Float32Array(channels[0].length)
  for (const channel of channels) {
    for (let i = 0; i < mono.length; i++) mono[i] += channel[i] / channels.length
  }
  return mono
}
