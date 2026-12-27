// 两个独立进程接收同一个单声道 f32 缓冲，不落盘。每例运行三遍。
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { analyzeChannelData } from 'realtime-bpm-analyzer/node'
import { normalizeBpm, chooseTempo } from '../../src/core/tempo.ts'

const file = fileURLToPath(import.meta.url)
const rust = fileURLToPath(new URL('./target/release/tempo-bench.exe', import.meta.url))
const median = values => [...values].sort((a,b) => a-b)[Math.floor(values.length / 2)]

async function measureJs(rate) {
  const bytes = readFileSync(0)
  const pcm = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4)
  const base = process.resourceUsage().maxRSS
  const ms = []
  let first
  for (let i = 0; i < 3; i++) {
    const start = performance.now()
    const result = await analyzeChannelData(pcm, rate)
    const bpm = chooseTempo(result ? [result] : [])
    ms.push(performance.now() - start)
    first ??= { bpm, raw: result?.bpmExact, confidence: result?.confidence }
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
    for (let i = 0; i < pcm.length; i++) pcm[i] = (random() - .5) * .1
  if (mode === 'noise') return pcm
  const click = (sec, amplitude) => {
    const pos = Math.round(sec * rate)
    for (let j = 0; j < rate * .016 && pos + j < pcm.length; j++)
      pcm[pos + j] += amplitude * (1 - j / (rate * .016)) * (1 + .2 * (random() - .5))
  }
  if (mode === 'irregular') {
    for (let i = 0; i < 70; i++) click(24 * random(), .4)
    return pcm
  }
  if (mode === 'crowd') {
    // 非周期突发干扰与弱回声，保留稳定的源脉冲。
    for (let i = 0; i < 145; i++) click(24 * random(), .3 * random())
  }
  for (let i = 0; i * 60 / bpm < 24; ++i) {
    const t = i * 60 / bpm
    if (noisy && (t < 3 || i % 11 === 5)) continue
    const strength = mode === 'crowd' ? .35 : 1
    click(t + (noisy ? .004 * random() : 0), strength * (i % 4 ? .4 : .6))
    if (noisy) {
      click(t + 30 / bpm, strength * .1)
      click(t + .083, strength * .08)
    }
  }
  return pcm
}

const rows = []
function compare(name, rate, pcm, expected) {
  const opts = { input: Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength), windowsHide: true }
  const js = JSON.parse(execFileSync(process.execPath, [file, '--child', String(rate)], opts))
  const rs = JSON.parse(execFileSync(rust, [String(rate)], opts))
  rs.bpm = normalizeBpm(rs.raw)
  console.log(JSON.stringify({ name, rate, expected, js, rs }))
  rows.push({ expected, js, rs })
}

function summarize(engine) {
  const stable = rows.filter(r => r.expected > 0)
  const controls = rows.filter(r => r.expected === null)
  const readings = stable.filter(r => r[engine].bpm != null)
  const errors = readings.map(r => Math.abs(r[engine].bpm / r.expected - 1))
  const times = rows.map(r => median(r[engine].ms))
  const memory = rows.map(r => r[engine].extra / 1048576)
  console.log(JSON.stringify({
    engine, stable: stable.length, withinPointOnePct: errors.filter(x => x <= .001).length,
    withinOnePct: errors.filter(x => x <= .01).length, wrong: errors.filter(x => x > .01).length,
    rejected: stable.length - readings.length, controls: controls.length,
    falseTempo: controls.filter(r => r[engine].bpm != null).length,
    medianMs: median(times), maxMs: Math.max(...times),
    medianMiB: median(memory), maxMiB: Math.max(...memory),
  }))
}

if (process.argv[2] === '--child') {
  await measureJs(Number(process.argv[3]))
} else {
  for (const rate of [44100, 48000]) {
    for (const mode of ['clean','noisy','crowd'])
      for (const bpm of [80, 95, 120, 128, 147.5, 165, 174, 190, 205, 230])
        compare(mode + bpm, rate, signal(rate, bpm, mode, 1234 + rate + bpm), normalizeBpm(bpm))
    for (const mode of ['silent', 'noise', 'irregular'])
      compare(mode, rate, signal(rate, 0, mode, rate), null)
  }
  for (const [i, path] of process.argv.slice(2).entries()) {
    const data = execFileSync('ffmpeg', ['-v','error','-i',path,'-vn','-t','24','-ac','1','-ar','44100','-f','f32le','pipe:1'], { maxBuffer: 8 * 1024 * 1024 })
    compare('local-' + i, 44100, new Float32Array(data.buffer, data.byteOffset, data.length / 4))
  }
  summarize('js')
  summarize('rs')
}
