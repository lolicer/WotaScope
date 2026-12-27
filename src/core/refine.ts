// 每毫秒一个均值。只在已有候选附近校正，不从无节拍的输入生成新候选。
function waveform(pcm: Float32Array, sampleRate: number) {
  const values = new Float32Array(Math.floor((pcm.length * 1000) / sampleRate))
  let offset = 0
  let sum = 0
  for (let j = 0; j < values.length; j++) {
    const end = Math.round(((j + 1) * sampleRate) / 1000)
    const count = end - offset
    let value = 0
    while (offset < end) value += pcm[offset++]
    values[j] = value / count
    sum += values[j]
  }
  const mean = sum / values.length
  for (let i = 0; i < values.length; i++) values[i] -= mean
  return values
}

function correlation(values: Float32Array, lag: number) {
  let xy = 0,
    xx = 0,
    yy = 0
  for (let i = 0; i < values.length - lag; i++) {
    const x = values[i],
      y = values[i + lag]
    xy += x * y
    xx += x * x
    yy += y * y
  }
  return xx && yy ? xy / Math.sqrt(xx * yy) : 0
}

function peak(values: Float32Array, beats: number, bpm: number) {
  const center = (beats * 60000) / bpm
  // 至少保留约 40% 重叠；只搜索预期拍距的 ±1.5%。
  if (center > values.length * 0.6) return
  const start = Math.floor(center * 0.985)
  const end = Math.ceil(center * 1.015)
  let lag = start
  let score = 0
  for (let i = start; i <= end; i++) {
    const candidate = correlation(values, i)
    if (candidate > score) {
      lag = i
      score = candidate
    }
  }
  if (score < 0.06 || lag === start || lag === end) return
  // 用峰值两侧做抛物线插值，减少整毫秒量化误差。
  const left = correlation(values, lag - 1)
  const right = correlation(values, lag + 1)
  const offset = (0.5 * (left - right)) / (left - 2 * score + right)
  return { bpm: (beats * 60000) / (lag + offset), score }
}

export function refineTempo(pcm: Float32Array, sampleRate: number, bpm: number) {
  if (pcm.length < 8 * sampleRate) return bpm
  const values = waveform(pcm, sampleRate)
  const peaks = [4, 8, 16, 32].map((n) => peak(values, n, bpm)).filter((p) => p !== undefined)
  peaks.sort((a, b) => b.score - a.score)
  const best = peaks[0]
  // 至少两个不同拍距相互印证。不能越过 120/240 边界改变倍频解释。
  if (!best || best.score < 0.1 || !(best.bpm >= 120 && best.bpm < 240)) return bpm
  return peaks.slice(1).some((p) => Math.abs(p.bpm / best.bpm - 1) <= 0.0015) ? best.bpm : bpm
}
