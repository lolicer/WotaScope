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

type Reading = { bpmExact: number; confidence: number | null }
export type Estimate = Reading & { halves?: [Reading | null, Reading | null] }

export function needsConfirmation(reading: Reading) {
  const bpm = normalizeBpm(reading.bpmExact)
  const confidence = reading.confidence ?? 0
  if (!bpm || confidence < 0.4) return false
  // 折算边界附近很小的估计误差也可能导致接近两倍的速度差。
  const nearBoundary = bpm < 120 * 1.0025 || bpm > 240 * 0.9975
  return confidence < 0.55 || (nearBoundary && confidence < 0.8)
}

export function acceptedTempo(estimate: Estimate) {
  const bpm = normalizeBpm(estimate.bpmExact)
  const confidence = estimate.confidence ?? 0
  if (!bpm || !Number.isFinite(confidence) || confidence < 0.4) return null
  if (!needsConfirmation(estimate)) return bpm
  if (!estimate.halves) return null
  const values = [bpm]
  for (const part of estimate.halves) {
    if (!part || !Number.isFinite(part.confidence) || (part.confidence ?? 0) < 0.25) return null
    const value = normalizeBpm(part.bpmExact)
    if (!value) return null
    values.push(value)
  }
  values.sort((a, b) => a - b)
  // 以最终会参与校速的值比较，跨 120/240 边界时不可互相佐证。
  return values[2] / values[0] <= 1.01 ? values[1] : null
}

// 在对数轴上比较倍频等价的窗口，避免 119.99 和 120 被当成两种节奏。
export function chooseTempo(estimates: (number | null)[]) {
  const bpm = estimates.map(normalizeBpm).filter((n) => n !== null)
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
