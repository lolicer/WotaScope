// Run after pnpm fixtures. Requires Edge and ffmpeg. Exercises the real Vite Worker.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('../', import.meta.url))
const files = [
  'cfr24',
  'ntsc',
  'cfr30',
  'cfr60',
  'vfr',
  'single',
  'rotated',
  'beat190',
  'sample.mov',
  'sample.mkv',
  'corrupt',
]

// Independent reference for the printed frame number. Keep the source orientation and
// presentation order, including every VFR frame. No player timestamps are used here.
function markers(file) {
  return execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-noautorotate',
      '-i',
      file,
      '-an',
      '-vf',
      'crop=66:40:10:10,format=gray',
      '-fps_mode',
      'passthrough',
      '-f',
      'rawvideo',
      'pipe:1',
    ],
    { maxBuffer: 4 * 1024 * 1024 },
  ).toString('base64')
}

async function run({ name, filename, expected, labels }) {
  const { openMedia } = await import('/src/media/index.ts')
  const blob = await (await fetch('/tests/.generated/' + filename)).blob()
  function check(value, message) {
    if (!value) throw new Error(name + ': ' + message)
  }
  if (name === 'corrupt') {
    try {
      const unexpected = await openMedia(blob)
      unexpected.close()
    } catch {
      return { rejected: true }
    }
    throw new Error('Invalid file accepted')
  }
  let reads = 0
  // Also cover the CustomSource and its byte-transfer bridge. Rust itself is tested separately.
  window.__TAURI_INTERNALS__ = {
    invoke: async (command, { id, offset, length }) => {
      check(command === 'read_range' && id === name, 'wrong file handle')
      check(offset >= 0 && length > 0 && offset + length <= blob.size, 'bad range')
      reads++
      return blob.slice(offset, offset + length).arrayBuffer()
    },
  }
  const ipc = name === 'beat190' || name === 'vfr'
  const media = await openMedia(ipc ? { id: name, name, size: blob.size } : blob)
  try {
    const rotated = name === 'rotated'
    check(media.width === (rotated ? 180 : 320) && media.height === (rotated ? 320 : 180), 'rotation')
    const duration = { ntsc: 10.01, vfr: 2, single: 1, beat190: 24 }[name] ?? 10
    check(media.durationUs === Math.round(duration * 1e6), 'duration ' + media.durationUs)
    check(media.hasAudio === (name === 'beat190'), 'audio metadata')
    const ref = Uint8Array.from(atob(labels), (x) => x.charCodeAt(0))
    const canvas = new OffscreenCanvas(320, 180)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (rotated) ctx.setTransform(0, 1, -1, 0, 320, 0)
    const seen = new Map()
    const recorded = []
    async function verify(time, index) {
      const start = performance.now()
      const frame = await media.frameAt(time)
      recorded.push(performance.now() - start)
      check(frame, 'no frame at ' + time)
      try {
        check(frame.timestamp === expected[index].us, 'PTS mismatch ' + [index, time, frame.timestamp])
        ctx.drawImage(frame, 0, 0)
      } finally {
        frame.close()
      }
      const pixels = ctx.getImageData(10, 10, 66, 40).data
      const old = seen.get(index)
      if (old) {
        check(
          old.every((v, i) => pixels[i] === v),
          'changed pixels at ' + index,
        )
        return
      }
      seen.set(index, pixels)
      // Read the frame number by matching the rendered luminance crop to all ffmpeg crops.
      // Allow colour-conversion rounding, but the closest marker must be the exact ordinal.
      const gray = new Uint8Array(66 * 40)
      for (let i = 0; i < gray.length; i++) {
        gray[i] = Math.round(
          pixels[i * 4] * 0.299 + pixels[i * 4 + 1] * 0.587 + pixels[i * 4 + 2] * 0.114,
        )
      }
      let nearest = -1,
        best = Infinity
      for (let i = 0; i < expected.length; i++) {
        let distance = 0
        for (let p = 0; p < gray.length && distance < best; p += 2) {
          distance += Math.abs(gray[p] - ref[i * gray.length + p])
        }
        if (distance < best) {
          nearest = i
          best = distance
        }
      }
      check(nearest === index, 'picture mismatch ' + [index, nearest, time])
    }
    const count = Math.min(101, expected.length)
    let t = 0
    for (let i = 0; i < count; i++) {
      if (i) t = await media.step(t, 1)
      check(t === expected[i].us, 'forward step at ' + i)
      await verify(t, i)
    }
    for (let i = count - 1; i >= 0; i--) {
      check(t === expected[i].us, 'reverse step at ' + i)
      await verify(t, i)
      t = await media.step(t, -1)
    }
    check(t === 0, 'stepped before first frame')
    await verify(media.durationUs, expected.length - 1)
    if (name === 'vfr') {
      for (let i = 0; i < 100; i++) {
        const target = (i * 1723123) % media.durationUs
        await verify(target, expected.findLast((row) => row.us <= target).i)
      }
      for (const row of expected) {
        await verify(row.us - 1, Math.max(0, row.i - 1))
        await verify(row.us + 1, row.i)
      }
    }
    const rush = await Promise.all(Array.from({ length: 50 }, (_, i) => media.frameAt(i * 11234)))
    const accepted = rush.filter(Boolean)
    check(accepted.length === 1 && rush[49], 'stale frames accepted')
    accepted[0].close()
    if (media.hasAudio) {
      const blocks = await Promise.all([
        media.audio(0, 24e6),
        media.audio(123456, 623456),
        media.audio(0, 1e6),
      ])
      for (const [i, pcm] of blocks.entries()) {
        check(
          pcm.sampleRate === 48000 && pcm.channels[0].length === [1152000, 24000, 48000][i],
          'PCM size',
        )
        check(
          pcm.channels[0].some((v) => v > 0.03),
          'decoded silence',
        )
      }
    } else check((await media.audio(0, 1e6)) === null, 'unexpected audio')
    if (ipc) check(reads > 0, 'expected range requests')
    recorded.sort((a, b) => a - b)
    return {
      frames: seen.size,
      samples: recorded.length,
      reads,
      frameAtP95ms: recorded[Math.floor(recorded.length * 0.95)],
    }
  } finally {
    media.close()
  }
}

const server = await createServer({
  root,
  configFile: false,
  server: { host: '127.0.0.1', port: 41268 },
  optimizeDeps: { include: ['mediabunny', '@tauri-apps/api/core'] },
  cacheDir: 'node_modules/.vite/media-test',
})
let browser
try {
  await server.listen()
  browser = await chromium.launch({ channel: 'msedge', headless: true })
  console.log('Edge', browser.version())
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(String(error)))
  await page.route('**/smoke', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' }),
  )
  await page.goto(server.resolvedUrls.local[0] + 'smoke')
  for (const name of files) {
    const filename = name.includes('.') ? name : name + '.mp4'
    const path = root + 'tests/.generated/' + filename
    const data =
      name === 'corrupt'
        ? {}
        : { expected: JSON.parse(readFileSync(path + '.json')), labels: markers(path) }
    console.log(name, await page.evaluate(run, { name, filename, ...data }))
  }
  assert.deepEqual(errors, [])
} finally {
  await browser?.close()
  await server.close()
}
