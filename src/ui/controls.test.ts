// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { invoke } from '@tauri-apps/api/core'
import { afterEach, expect, it, vi } from 'vitest'
import { nextTick, reactive } from 'vue'
import { Timeline } from '../core/timeline'
import { useSession, type Session } from '../session'
import App from '../App.vue'

vi.mock('../session', () => ({ useSession: vi.fn() }))
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true, invoke: vi.fn() }))
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => null }))

let cleanup: () => void
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.resetAllMocks()
})

function workspace(themeMode?: 'system' | 'light' | 'dark') {
  const clock = reactive(new Timeline())
  function add() {
    const track = clock.add(String(clock.tracks.length), 'clip.mp4')
    track.status = 'ready'
    track.width = 640
    track.height = 480
    track.durationUs = 2_000_000
  }
  const session: Session = {
    tracks: clock.tracks, masterId: '0', autoMatchBpm: true, speed: 1,
    volume: 1, muted: false, playing: false, busy: false,
    add, attach: vi.fn(), seek: vi.fn(), skip: vi.fn(), step: vi.fn(), select: vi.fn(),
    remove: vi.fn(), setMaster: vi.fn(), setBpm: vi.fn(), setAutoMatch: vi.fn(),
    setVolume: vi.fn(), setTrackVolume: vi.fn(), toggleMute: vi.fn(),
    setSpeed: vi.fn(), togglePlay: vi.fn(),
  }
  vi.mocked(useSession).mockReturnValue(session)
  const ui = mount(App, { attachTo: document.body, props: { themeMode } })
  cleanup = () => ui.unmount()
  const click = (name: string) => ui.get(`[aria-label="${name}"]`).trigger('click')
  return { session, ui, add, click }
}

it('同一主题按钮循环显示当前模式，只有系统模式跟随配色变化', async () => {
  const media = window.matchMedia('(prefers-color-scheme: dark)')
  let dark = true
  vi.spyOn(media, 'matches', 'get').mockImplementation(() => dark)
  vi.spyOn(window, 'matchMedia').mockReturnValue(media)
  const { click, session } = workspace()
  await click('设置')
  const button = document.querySelector<HTMLButtonElement>('.popup [aria-label^="主题模式"]')!
  const check = (mode: string, icon: string, color: string) => {
    expect(button.isConnected).toBe(true)
    expect(button.getAttribute('aria-label')).toBe(`主题模式：${mode}`)
    expect(button.querySelector(`.lucide-${icon}`)).toBeTruthy()
    expect(document.documentElement.dataset.theme).toBe(color)
  }
  check('系统', 'monitor', 'dark')
  dark = false
  media.dispatchEvent(new Event('change'))
  check('系统', 'monitor', 'light')
  button.click()
  await nextTick()
  dark = true
  media.dispatchEvent(new Event('change'))
  check('浅色', 'sun', 'light')
  button.click()
  await nextTick()
  dark = false
  media.dispatchEvent(new Event('change'))
  check('深色', 'moon', 'dark')
  button.click()
  await flushPromises()
  check('系统', 'monitor', 'light')
  expect(vi.mocked(invoke).mock.calls).toEqual(['light', 'dark', 'system'].map(mode =>
    ['set_theme_mode', { mode }]))
  expect(session.setAutoMatch).not.toHaveBeenCalled()
})

it('恢复已保存主题，连续切换保存失败时只回退到最近一次成功值', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(invoke).mockResolvedValueOnce(undefined).mockRejectedValueOnce(Error('locked'))
  const { click } = workspace('light')
  await click('设置')
  const button = document.querySelector<HTMLButtonElement>('.popup [aria-label="主题模式：浅色"]')!
  expect(document.documentElement.dataset.theme).toBe('light')
  button.click()
  await nextTick()
  button.click()
  await flushPromises()
  expect(button.getAttribute('aria-label')).toBe('主题模式：深色')
  expect(document.documentElement.dataset.theme).toBe('dark')
})

it('九路上限、双路重叠与数量切换不重建画布', async () => {
  const { ui, add, click, session } = workspace()
  expect(ui.get('[aria-label="播放"]').attributes('disabled')).toBeDefined()
  await click('添加视频')
  await ui.get('nav button').trigger('click')
  const first = ui.get('canvas').element
  await click('重叠')
  document.querySelector<HTMLButtonElement>('.popup [role=switch]')!.click()
  await nextTick()
  expect(ui.findAll('.stacked')).toHaveLength(2)
  expect(document.querySelectorAll('.pad')).toHaveLength(2)
  add()
  await nextTick()
  expect(ui.findAll('.stacked')).toHaveLength(0)
  expect(ui.get('canvas').element).toBe(first)
  for (let i = 3; i < 9; i++) add()
  await nextTick()
  expect(ui.get('nav button').attributes('disabled')).toBeDefined()
  expect(session.attach).toHaveBeenCalledTimes(9)
})

it('底栏控制只发出对应会话指令', async () => {
  const { click, session, ui } = workspace()
  await click('添加视频')
  await click('播放')
  await click('静音')
  await click('快退五秒')
  await click('上一帧')
  await click('下一帧')
  await click('快进十秒')
  await ui.get('[aria-label="音量"]').setValue('.75')
  expect(session.togglePlay).toHaveBeenCalledOnce()
  expect(session.toggleMute).toHaveBeenCalledOnce()
  expect(session.setVolume).toHaveBeenCalledWith(.75)
  expect(session.step).toHaveBeenNthCalledWith(1, -1)
  expect(session.step).toHaveBeenNthCalledWith(2, 1)
  expect(session.skip).toHaveBeenNthCalledWith(1, -5)
  expect(session.skip).toHaveBeenNthCalledWith(2, 10)
  await click('播放速度')
  const speeds = document.querySelectorAll<HTMLButtonElement>('.speed-list button')
  expect(Array.from(speeds, b => b.textContent)).toEqual(['2×', '1.5×', '1×', '0.75×', '0.5×', '0.25×'])
  speeds[3].click()
  expect(session.setSpeed).toHaveBeenCalledWith(.75)
})

it('设置、镜像、复位、选中与进度条互不串扰', async () => {
  const { click, session, ui } = workspace()
  await click('设置')
  document.querySelector<HTMLButtonElement>('.popup [role=switch]')!.click()
  expect(session.setAutoMatch).toHaveBeenCalledWith(false)
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  await click('添加视频')
  await click('视频菜单')
  const [mirror, reset] = document.querySelectorAll<HTMLButtonElement>('.popup button.setting-row')
  mirror.click()
  await nextTick()
  const canvas = ui.get('canvas').element
  expect(canvas.style.transform).toContain('scale(-1, 1)')
  await ui.get('.surface').trigger('wheel', { deltaY: -100, deltaMode: 0 })
  expect(canvas.style.transform).toContain('scale(-1.1, 1.1)')
  reset.click()
  await nextTick()
  expect(canvas.style.transform).toContain('scale(-1, 1)')
  await click('选中视频')
  expect(session.select).toHaveBeenCalledWith('0', false)
  await ui.get('.progress').setValue('0.25')
  expect(session.seek).toHaveBeenCalledWith('0', .25)
  await click('移除视频')
  expect(session.remove).toHaveBeenCalledWith('0')
})
