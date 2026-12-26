import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { createReadStream, statSync, mkdirSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'

// Local low-motion clips for repeatable resource tests. File reads are true ranges,
// not Rust IPC. No user recordings or physical audio device required.
const folder = 'tests/.generated/'
mkdirSync(folder, { recursive: true })
const ff = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args])
const seconds = Number(process.argv[2] || 600)
const count = Number(process.argv[3] || 2)
assert(seconds >= 5 && seconds <= 3600 && [1, 2, 4, 9].includes(count))
const sizes = ['1280x720', '1920x1080', '1920x1080', '1280x720']
const files = []
for (let i = 0; i < count; ++i) {
  const path = folder + 'load' + i + '.mp4'
  const rate = i % 4 === 1 ? 60 : 30
  ff(
    '-f',
    'lavfi',
    '-i',
    `color=c=0x1a2938:size=${sizes[i % 4]}:rate=${rate}:duration=2`,
    '-f',
    'lavfi',
    '-i',
    'aevalsrc=if(lt(mod(t\\,0.4)\\,0.01)\\,0.03\\,0):s=48000:d=2',
    '-vf',
    `drawbox=x=${40 + i * 30}:y=180:w=100:h=80:c=cyan:t=fill:enable='lt(mod(t,0.4),0.1)'`,
    '-c:v',
    'libx264',
    '-threads',
    '3',
    '-preset',
    'veryfast',
    '-g',
    String(rate),
    '-c:a',
    'aac',
    folder + 'seed.mp4',
  )
  ff('-stream_loop', '-1', '-i', folder + 'seed.mp4', '-t', String(seconds + 30), '-c', 'copy', path)
  files.push({ id: String(i), name: 'load' + i, size: statSync(path).size })
}
const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 4187 } })
let browser
try {
  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--mute-audio'] })
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.route('**/range/*', async (route) => {
    const [i, start, end] = route.request().url().split('/').pop().split('_').map(Number)
    const stream = createReadStream(folder + 'load' + i + '.mp4', { start, end: end - 1 })
    const body = Buffer.concat(await stream.toArray())
    await route.fulfill({ body })
  })
  await page.addInitScript((list) => {
    window.__TAURI_INTERNALS__ = {
      invoke: async (cmd, args) => {
        if (cmd === 'open_media') return list
        if (cmd === 'get_settings') return { autoMatchBpm: true }
        if (cmd === 'read_range')
          return (
            await fetch('/range/' + args.id + '_' + args.offset + '_' + (args.offset + args.length))
          ).arrayBuffer()
      },
    }
    const draw = CanvasRenderingContext2D.prototype.drawImage
    CanvasRenderingContext2D.prototype.drawImage = function (frame, ...args) {
      this.canvas.dataset.time = frame.timestamp
      this.canvas.dataset.frames = Number(this.canvas.dataset.frames || 0) + 1
      draw.call(this, frame, ...args)
    }
  }, files)
  await page.goto(server.resolvedUrls.local[0])
  const button = (name) => page.getByRole('button', { name, exact: true })
  if (process.argv[4] === 'off') {
    await button('设置').click()
    await page.getByRole('switch', { name: '自动匹配 BPM' }).click()
    await page.keyboard.press('Escape')
  }
  const openTime = Date.now()
  await button('添加视频').click()
  await page.waitForFunction((n) => document.querySelectorAll('canvas[data-frames]').length === n, count)
  console.log('All first frames (ms)', Date.now() - openTime)
  await button('播放').click()
  const start = Date.now()
  let last = []
  while (Date.now() - start < seconds * 1000) {
    await delay(Math.min(15000, seconds * 1000 - (Date.now() - start)))
    last = await page
      .locator('canvas')
      .evaluateAll((nodes) => nodes.map((c) => [+c.dataset.frames, +c.dataset.time / 1e6]))
    console.log((Date.now() - start) / 1000, JSON.stringify(last))
    assert.deepEqual(errors, [])
  }
  await button('暂停').click()
  assert(last.every(([, t]) => t > seconds - 2))
  console.log('Soak passed')
} finally {
  await browser?.close()
  await server.close()
}
