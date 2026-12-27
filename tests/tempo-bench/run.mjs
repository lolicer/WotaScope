// 两个独立进程接收同一个单声道 f32 缓冲，不落盘。每例运行三遍。
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { detectWindow } from '../../src/core/detect.ts'
import { normalizeBpm, chooseTempo, windows } from '../../src/core/tempo.ts'

const file = fileURLToPath(import.meta.url)
const rust = fileURLToPath(new URL('./target/release/tempo-bench.exe', import.meta.url))
function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

async function measureJs(rate) {
  const bytes = readFileSync(0)
  const pcm = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4)
  const base = process.resourceUsage().maxRSS
  const ms = []
  let first
  for (let i = 0; i < 3; i++) {
    const start = performance.now()
    const result = await detectWindow(pcm, rate)
    const bpm = result?.bpm ?? null
    ms.push(performance.now() - start)
    first ??= {
      bpm,
      raw: result?.bpmExact,
      confidence: result?.confidence,
      halves: result?.halves?.map((h) => [h?.bpmExact, h?.confidence]),
    }
  }
  console.log(JSON.stringify({ ...first, ms, extra: (process.resourceUsage().maxRSS - base) * 1024 }))
}

// 只生成确定性测试脉冲、干扰和噪声，真值不依赖任何检测器。
function signal(rate, bpm, mode, seed) {
  const pcm = new Float32Array(24 * rate)
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32
  if (mode === 'silent') return pcm
  const noisy = mode === 'noisy' || mode === 'crowd'
  if (noisy || mode === 'noise' || mode === 'irregular')
    for (let i = 0; i < pcm.length; i++) pcm[i] = (random() - 0.5) * 0.1
  if (mode === 'noise') return pcm
  const click = (sec, amplitude) => {
    const pos = Math.round(sec * rate)
    for (let j = 0; j < rate * 0.016 && pos + j < pcm.length; j++)
      pcm[pos + j] += amplitude * (1 - j / (rate * 0.016)) * (1 + 0.2 * (random() - 0.5))
  }
  if (mode === 'irregular') {
    for (let i = 0; i < 70; i++) click(24 * random(), 0.4)
    return pcm
  }
  if (mode === 'crowd') {
    // 非周期突发干扰与弱回声，保留稳定的源脉冲。
    for (let i = 0; i < 145; i++) click(24 * random(), 0.3 * random())
  }
  for (let i = 0; (i * 60) / bpm < 24; ++i) {
    const t = (i * 60) / bpm
    if (noisy && (t < 3 || i % 11 === 5)) continue
    const strength = mode === 'crowd' ? 0.35 : 1
    click(t + (noisy ? 0.004 * random() : 0), strength * (i % 4 ? 0.4 : 0.6))
    if (noisy) {
      click(t + 30 / bpm, strength * 0.1)
      click(t + 0.083, strength * 0.08)
    }
  }
  return pcm
}

const rows = []
function compare(name, rate, pcm, expected) {
  const opts = { input: Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength), windowsHide: true }
  const js = JSON.parse(execFileSync(process.execPath, [file, '--child', String(rate)], opts))
  const rs = JSON.parse(execFileSync(rust, [String(rate)], opts))
  // Stratum 的 bpm_confidence 未校准，使用独立的节拍网格稳定度拒绝噪声。
  rs.bpm = rs.grid >= 0.7 ? normalizeBpm(rs.raw) : null
  console.log(JSON.stringify({ name, rate, expected, js, rs }))
  rows.push({ expected, js, rs })
  return { js, rs }
}

function summarize(engine) {
  const stable = rows.filter((r) => r.expected > 0)
  const controls = rows.filter((r) => r.expected === null)
  const readings = stable.filter((r) => r[engine].bpm != null)
  const errors = readings.map((r) => Math.abs(r[engine].bpm / r.expected - 1))
  const times = rows.map((r) => median(r[engine].ms))
  const memory = rows.map((r) => r[engine].extra / 1048576)
  console.log(
    JSON.stringify({
      engine,
      stable: stable.length,
      withinPointOnePct: errors.filter((x) => x <= 0.001).length,
      withinOnePct: errors.filter((x) => x <= 0.01).length,
      wrong: errors.filter((x) => x > 0.01).length,
      rejected: stable.length - readings.length,
      controls: controls.length,
      falseTempo: controls.filter((r) => r[engine].bpm != null).length,
      medianMs: median(times),
      maxMs: Math.max(...times),
      medianMiB: median(memory),
      maxMiB: Math.max(...memory),
    }),
  )
}

function local(path, index) {
  const duration = Number(
    execFileSync('ffprobe', [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=duration',
      '-of',
      'csv=p=0',
      path,
    ]),
  )
  const base = {}
  for (const speed of [1, 0.95, 1.025, 1.05]) {
    const results = []
    // 同一原片按已知采样率比改变速度，不向磁盘导出音频。
    for (const [start, end] of windows(Math.round((duration / speed) * 1e6))) {
      const filter =
        'pan=mono|c0=0.5*c0+0.5*c1,' +
        (speed === 1
          ? 'aresample=44100'
          : 'aresample=48000,asetrate=' + Math.round(48000 * speed) + ',aresample=44100')
      const data = execFileSync(
        'ffmpeg',
        [
          '-v',
          'error',
          '-ss',
          String((start / 1e6) * speed),
          '-i',
          path,
          '-vn',
          '-t',
          String((end - start) / 1e6),
          '-af',
          filter,
          '-f',
          'f32le',
          'pipe:1',
        ],
        { maxBuffer: 8 * 1024 * 1024 },
      )
      results.push(
        compare(
          'local-' + index + '-' + speed + '-' + start,
          44100,
          new Float32Array(data.buffer, data.byteOffset, data.length / 4),
        ),
      )
    }
    for (const engine of ['js', 'rs']) {
      const bpm = chooseTempo(results.map((r) => r[engine].bpm))
      if (speed === 1) base[engine] = bpm
      const driftMs = bpm && base[engine] ? 180000 * Math.abs((speed * base[engine]) / bpm - 1) : null
      console.log(JSON.stringify({ index, engine, speed, bpm, driftMs }))
    }
  }
}

function synthetic(holdout) {
  const tempi = holdout
    ? [73.5, 87, 109, 123.4, 136, 153, 171.25, 178, 193.5, 222.2]
    : [80, 95, 120, 128, 147.5, 165, 174, 190, 205, 230]
  const seed = holdout ? 7919 : 1234
  for (const rate of [44100, 48000]) {
    for (const mode of ['clean', 'noisy', 'crowd'])
      for (const bpm of tempi)
        compare(mode + bpm, rate, signal(rate, bpm, mode, seed + rate + bpm), normalizeBpm(bpm))
    for (const mode of ['silent', 'noise', 'irregular'])
      compare(mode, rate, signal(rate, 0, mode, holdout ? seed + rate : rate), null)
  }
}

if (process.argv[2] === '--child') {
  await measureJs(Number(process.argv[3]))
} else if (process.argv[2] === '--local') {
  process.argv.slice(3).forEach(local)
} else {
  if (process.argv[2] !== '--holdout') synthetic(false)
  if (process.argv[2] === '--holdout' || process.argv[2] === '--all') synthetic(true)
  summarize('js')
  summarize('rs')
}
