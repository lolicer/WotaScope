// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import { nextTick, reactive } from 'vue'
import { Timeline } from '../core/timeline'
import { useSession, type Session } from '../session'
import App from '../App.vue'

vi.mock('../session', () => ({ useSession: vi.fn() }))

let cleanup: () => void
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

function workspace() {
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
  const ui = mount(App, { attachTo: document.body })
  cleanup = () => ui.unmount()
  const click = (name: string) => ui.get(`[aria-label="${name}"]`).trigger('click')
  return { session, ui, add, click }
}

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
