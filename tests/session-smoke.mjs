import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

// Production build in Edge. Stub only the file dialog, raw byte IPC and settings store.
// The real Vue components, media workers, disjoint audio windows and clock are exercised.
const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 4185 } })
let browser
try {
  browser = await chromium.launch({ channel: 'msedge', headless: true })
  const page = await browser.newPage({ viewport: { width: 1040, height: 640 } })
  const errors = []
  page.setDefaultTimeout(12000)
  page.on('pageerror', (err) => errors.push(String(err)))
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text())
    if (['warning', 'error'].includes(msg.type())) console.log(msg.text())
  })
  await page.route('**/fixtures/*', (route) => {
    const name = decodeURIComponent(new URL(route.request().url()).pathname.split('/').pop())
    assert.match(name, /^[\w 节拍]+\.mp4$/)
    return route.fulfill({ path: 'tests/.generated/' + name, contentType: 'video/mp4' })
  })
  await page.addInitScript(() => {
    const files = new Map()
    let i = 0
    window.__TAURI_INTERNALS__ = {
      invoke: async (cmd, args) => {
        switch (cmd) {
          case 'get_settings':
            return { autoMatchBpm: true }
          case 'set_auto_match_bpm':
            window.saved = args.enabled
            return
          case 'open_media':
            return Promise.all(
              window.nextFiles.slice(0, args.limit).map(async (name) => {
                const id = String(++i)
                const bytes = await (await fetch('/fixtures/' + name + '.mp4')).arrayBuffer()
                files.set(id, bytes)
                return { id, name, size: bytes.byteLength }
              }),
            )
          case 'read_range':
            return files.get(args.id).slice(args.offset, args.offset + args.length)
          case 'close_media':
            files.delete(args.id)
            window.opened = files.size
            return
          default:
            throw Error(cmd)
        }
      },
    }
  })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const tile = page.locator('article')
  const progress = () =>
    page.locator('.progress').evaluateAll((nodes) => nodes.map((n) => Number(n.value)))
  const add = async (files) => {
    const count = (await tile.count()) + files.length
    await page.evaluate((names) => {
      window.nextFiles = names
    }, files)
    await button('添加').click()
    await page.waitForFunction(
      (n) => document.querySelectorAll('canvas[width="320"]').length === n,
      count,
    )
    assert.equal(await page.locator('.status').count(), 0)
  }
  const edit = async (i, bpm) => {
    await button('修改 BPM').nth(i).click()
    const input = page.getByLabel('编辑 BPM')
    await input.fill(String(bpm))
    await input.press('Enter')
  }
  await page.goto(server.resolvedUrls.local[0])
  await button('添加视频').waitFor()
  await button('设置').click()
  const colors = () => page.evaluate(() => ['header', '.empty', 'footer', '.popup'].map(
    selector => getComputedStyle(document.querySelector(selector)).backgroundColor,
  ))
  const prefer = async (colorScheme) => {
    await page.emulateMedia({ colorScheme })
    await page.waitForFunction(
      scheme => getComputedStyle(document.documentElement).colorScheme === scheme, colorScheme,
    )
    return colors()
  }
  const light = await prefer('light')
  const dark = await prefer('dark')
  assert(light.every((color, i) => color !== dark[i]))
  const theme = button('主题模式：系统')
  const row = page.locator('.setting-row').filter({ hasText: '主题模式' })
  const bounds = await row.boundingBox()
  const hit = await theme.boundingBox()
  const icon = await theme.locator('svg').boundingBox()
  const toggleBox = await page.getByRole('switch', { name: '自动匹配 BPM' }).boundingBox()
  assert.equal(hit.width, hit.height)
  assert.equal(hit.width, toggleBox.width)
  assert.equal(hit.x, toggleBox.x)
  assert(icon.x - hit.x >= 4 && icon.y - hit.y >= 4)
  const radius = await theme.evaluate(el => parseFloat(getComputedStyle(el).borderTopLeftRadius))
  assert(radius > 0 && radius < hit.width / 2)
  const y = bounds.y + bounds.height / 2
  for (const x of [bounds.x + 20, hit.x - 2]) {
    await page.mouse.move(x, y)
    assert.equal(await theme.evaluate(el => el.matches(':hover')), false)
    await page.mouse.click(x, y)
    assert(await theme.isVisible())
  }
  await page.mouse.move(icon.x - 3, y)
  assert(await theme.evaluate(el => el.matches(':hover')))
  await page.mouse.click(icon.x - 3, y)
  assert.deepEqual(await colors(), light)
  await button('主题模式：浅色').click()
  await page.emulateMedia({ colorScheme: 'light' })
  await page.setViewportSize({ width: 416, height: 304 })
  await button('主题模式：深色').locator('.lucide-moon').waitFor()
  assert.deepEqual(await colors(), dark)
  await page.screenshot({ path: 'tests/.generated/theme-small.png' })
  await button('主题模式：深色').click()
  assert.deepEqual(await colors(), light)
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1040, height: 640 })
  await page.screenshot({ path: 'tests/.generated/home.png' })
  await add(['节拍 80', 'beat190'])
  await page.waitForFunction(() =>
    [...document.querySelectorAll('.tempo .number')].every((n) => !n.textContent.includes('—')),
  )
  const detected = await button('修改 BPM').allTextContents()
  console.log('Detector', detected)
  assert(Math.abs(parseFloat(detected[0]) - 160) < 1)
  assert(Math.abs(parseFloat(detected[1]) - 190) < 1)
  await edit(0, 80)
  // 自动值可能刚好显示为 190。输入等价的 95，确保实际提交精确的手动值。
  await edit(1, 95)
  assert.deepEqual(await button('修改 BPM').allTextContents(), ['160 BPM', '190 BPM'])
  await page.screenshot({ path: 'tests/.generated/pair.png' })
  await button('下一帧').evaluate((btn) => {
    for (let i = 0; i < 30; i++) btn.click()
  })
  await page.waitForFunction(() => +document.querySelector('.progress').value > 0.04166)
  let [a, b] = await progress()
  assert(Math.abs(a * 24 - 1) < 0.00001)
  assert(Math.abs(b / a - 16 / 19) < 0.00002)
  await button('上一帧').click()
  await page.waitForFunction(() => +document.querySelector('.progress').value < 0.04166)
  const before = await progress()
  await button('设为 Master').nth(1).click()
  assert.deepEqual(await progress(), before)
  await button('播放').click()
  await page.waitForFunction(() => +document.querySelector('.progress').value > 0.085)
  await button('暂停').click()
  ;[a, b] = await progress()
  const ratio = (a - before[0]) / (b - before[1])
  assert(Math.abs(ratio - 19 / 16) < 0.00003)
  console.log('After switching master, relative speed', ratio)
  await button('设置').click()
  const toggle = page.getByRole('switch', { name: '自动匹配 BPM' })
  assert.equal(await toggle.getAttribute('aria-checked'), 'true')
  await toggle.click()
  assert.equal(await page.evaluate(() => window.saved), false)
  await button('重叠').click()
  await page.getByRole('switch', { name: '重叠' }).click()
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('article.stacked').count(), 2)
  await edit(0, 125)
  await edit(1, 240)
  assert.match(await button('修改 BPM').nth(1).textContent(), /^120/)
  await button('移除视频').nth(1).click()
  assert.equal(await button('设为 Master').getAttribute('aria-pressed'), 'true')
  await add(['cfr24', 'ntsc', 'cfr30', 'cfr60', 'vfr', 'cfr30', 'cfr60', 'cfr30'])
  assert(await button('添加').isDisabled())
  await button('下一帧').click()
  await page.waitForFunction(() =>
    Array.from(document.querySelectorAll('.progress')).every((n) => Number(n.value) > 0),
  )
  await page.screenshot({ path: 'tests/.generated/grid.png' })
  await button('播放').click()
  await page.waitForFunction(() => +document.querySelectorAll('.progress')[1].value > 0.06)
  await button('暂停').click()
  await page.setViewportSize({ width: 416, height: 304 })
  await page.screenshot({ path: 'tests/.generated/small.png' })
  for (let i = 9; i > 0; i--)
    await button('移除视频')
      .last()
      .evaluate((btn) => btn.click())
  assert.equal(await page.evaluate(() => window.opened), 0)
  await button('添加视频').waitFor()
  await add(['vfr', 'single'])
  await button('播放').click()
  await page.waitForFunction(() =>
    [...document.querySelectorAll('.progress')].every((n) => +n.value === 1),
  )
  await button('上一帧').click()
  await page.waitForFunction(() => +document.querySelector('.progress').value < 1)
  const tail = await progress()
  assert(Math.abs(tail[0] * 2 - 1.966667) < 0.000002)
  assert(Math.abs(tail[1] - 0.966667) < 0.000002, 'Unexpected group position at EOS: ' + tail)
  for (let i = 0; i < 2; i++) await button('移除视频').last().click()
  for (let i = 0; i < 20; i++) {
    await add([i % 2 ? 'cfr30' : '节拍 80'])
    await button('移除视频').click()
    await page.waitForFunction(() => window.opened === 0)
  }
  assert.equal(await tile.count(), 0)
  assert.deepEqual(errors, [])
  console.log('UI, clock, BPM, 9-track playback and cleanup OK')
} finally {
  await browser?.close()
  await server.close()
}
