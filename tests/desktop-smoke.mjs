import { execFileSync, spawn } from 'node:child_process'
import { copyFileSync, existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { createServer } from 'node:net'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const root = mkdtempSync(resolve('tests/.generated/desktop-'))
const exe = join(root, 'wotascope.exe')
copyFileSync('src-tauri/target/release/wotascope.exe', exe)
const config = join(root, 'data/settings.jsonc')
console.log('Test scope', root)
async function launch(test) {
  const listener = createServer()
  await new Promise((resolve) => listener.listen(0, '127.0.0.1', resolve))
  const { port } = listener.address()
  await new Promise((resolve) => listener.close(resolve))
  const child = spawn(exe, [], {
    windowsHide: true,
    env: {
      ...process.env,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:
        '--remote-debugging-address=127.0.0.1 --remote-debugging-port=' + port + ' --mute-audio',
    },
  })
  let browser
  try {
    for (let i = 0; i < 100 && !browser; ++i) {
      if (child.exitCode !== null) throw Error('Early exit ' + child.exitCode)
      await delay(150)
      try {
        browser = await chromium.connectOverCDP('http://127.0.0.1:' + port, { timeout: 1200 })
      } catch {}
    }
    assert(browser, 'WebView2 test connection unavailable')
    const context = browser.contexts()[0]
    const page = context.pages()[0] || (await context.waitForEvent('page', { timeout: 8000 }))
    const errors = []
    page.setDefaultTimeout(15000)
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (msg) => {
      if (['error', 'warning'].includes(msg.type())) console.log(msg.text())
    })
    const button = (name) => page.getByRole('button', { name, exact: true })
    await button('添加视频').waitFor()
    console.log(
      'WebView2',
      browser.version(),
      page.url(),
      await page.evaluate(() => [isSecureContext, typeof VideoDecoder]),
    )
    assert(existsSync(join(root, 'data/webview2/EBWebView')))
    await test(page, button, child.pid)
    assert.deepEqual(errors, [])
    await button('关闭')
      .click({ noWaitAfter: true })
      .catch(() => {})
    for (let i = 0; i < 60 && child.exitCode === null; i++) await delay(100)
    assert.equal(child.exitCode, 0)
  } finally {
    await browser?.close().catch(() => {})
    if (child.exitCode === null) child.kill()
  }
}
async function geometry(page) {
  // 等待原生窗口动画和标题栏 ResizeObserver 的后续 IPC 都完成。
  await delay(500)
  return page.evaluate(async () => ({
    maximized: await window.__TAURI_INTERNALS__.invoke('plugin:window|is_maximized', { label: 'main' }),
    bounds: [screenX, screenY, innerWidth, innerHeight],
    workArea: [screen.availLeft, screen.availTop, screen.availWidth, screen.availHeight],
    restore: !!document.querySelector('button[aria-label="还原"]'),
  }))
}

let initial
await launch(async (page, button, pid) => {
  assert.match(readFileSync(config, 'utf8'), /"autoMatchBpm": true/)
  assert.match(readFileSync(config, 'utf8'), /"themeMode": "system"/)
  await button('设置').click()
  await button('主题模式：系统').locator('.lucide-monitor').waitFor()
  const scheme = () => page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)
  const preferred = await page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)
  assert.equal(await scheme(), preferred ? 'dark' : 'light')
  await button('主题模式：系统').click()
  await button('主题模式：浅色').locator('.lucide-sun').waitFor()
  assert.equal(await scheme(), 'light')
  await page.screenshot({ path: join(root, 'light.png') })
  await page.keyboard.press('Escape')
  initial = await geometry(page)
  await button('最大化').click()
  const full = await geometry(page)
  console.log('First maximize', initial, full)
  assert.equal(full.maximized, true)
  assert.equal(full.restore, true)
  assert(full.bounds.every((value, i) => Math.abs(value - full.workArea[i]) <= 1))
  await button('还原').click()
  assert.deepEqual(await geometry(page), initial)
  await page.screenshot({ path: join(root, 'home.png') })
  async function pick(label, file) {
    await button(label).click()
    await delay(600)
    execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Sta',
        '-File',
        'tests/select-files.ps1',
        String(pid),
        'tests/.generated/' + file,
      ],
      { stdio: 'inherit', windowsHide: true, timeout: 20000 },
    )
  }
  await pick('添加视频', '节拍 80.mp4')
  await page.waitForFunction(() => document.querySelector('canvas')?.width === 320)
  await page.waitForFunction(() => parseFloat(document.querySelector('.tempo .number')?.textContent) > 0)
  const bpm = parseFloat(await button('修改 BPM').textContent())
  console.log('Native file picker / IPC / AAC', bpm)
  assert(Math.abs(bpm - 160) < 1)
  await pick('添加', 'beat190.mp4')
  await page.waitForFunction(() => parseFloat(document.querySelectorAll('.tempo .number')[1]?.textContent) > 0)
  const second = parseFloat(await button('修改 BPM').nth(1).textContent())
  assert(Math.abs(second - 190) < 1)
  await button('下一帧').click()
  await page.waitForFunction(() => +document.querySelector('.progress').value > 0)
  await button('播放').click()
  await page.waitForFunction(() => +document.querySelector('.progress').value > 0.03)
  await button('暂停').click()
  const progress = () => page.locator('.progress').evaluateAll((nodes) => nodes.map((n) => +n.value))
  const [a, b] = await progress()
  assert(Math.abs(b / a - bpm / second) < 0.001)
  await button('设为 Master').nth(1).click()
  assert.deepEqual(await progress(), [a, b])
  await button('播放').click()
  await page.waitForFunction((p) => +document.querySelector('.progress').value > p + 0.03, a)
  await button('暂停').click()
  const [c, d] = await progress()
  assert(Math.abs((c - a) / (d - b) - second / bpm) < 0.001)
  console.log('Native dual BPM and rates', bpm, second, b / a, (c - a) / (d - b))
  await page.screenshot({ path: join(root, 'pair.png') })
  await button('设置').click()
  await button('主题模式：浅色').click()
  await button('主题模式：深色').locator('.lucide-moon').waitFor()
  assert.equal(await scheme(), 'dark')
  assert.deepEqual(await progress(), [c, d])
  await page.screenshot({ path: join(root, 'dark.png') })
  await page.getByRole('switch').click()
  await page.keyboard.press('Escape')
  await button('最大化').click()
  assert.deepEqual(await geometry(page), full)
})
assert.match(readFileSync(config, 'utf8'), /"autoMatchBpm": false/)
assert.match(readFileSync(config, 'utf8'), /"themeMode": "dark"/)
assert.match(readFileSync(config, 'utf8'), /"maximized": true/)
await delay(500)
await launch(async (page, button) => {
  const restarted = await geometry(page)
  console.log('Restart maximized', restarted)
  assert.equal(restarted.maximized, true)
  await button('还原').click()
  assert.deepEqual(await geometry(page), initial)
  await button('设置').click()
  await button('主题模式：深色').click()
  await button('主题模式：系统').locator('.lucide-monitor').waitFor()
  const switcher = page.getByRole('switch')
  await page.waitForFunction(
    () => document.querySelector('[role=switch]')?.getAttribute('aria-checked') === 'false',
  )
  await switcher.click()
  await page.keyboard.press('Escape')
})
assert.match(readFileSync(config, 'utf8'), /"autoMatchBpm": true/)
assert.match(readFileSync(config, 'utf8'), /"themeMode": "system"/)
assert.match(readFileSync(config, 'utf8'), /"maximized": false/)
console.log('Desktop restart and local JSONC OK')
