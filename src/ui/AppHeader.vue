<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { isTauri } from '@tauri-apps/api/core'
import { getCurrentWindow, LogicalSize } from '@tauri-apps/api/window'
import { Copy, FolderPlus, Layers2, Minus, Monitor, Moon, Settings2, Square, Sun, X } from 'lucide-vue-next'
import type { ThemeMode } from '../settings'
import type { Session } from '../session'
import type { View } from './workspace'
import Popover from './Popover.vue'
import Pad from './Pad.vue'

const props = defineProps<{ session: Session; views: View[] }>()
const overlap = defineModel<boolean>('overlap', { required: true })
const themeMode = defineModel<ThemeMode>('themeMode', { required: true })
const themes = {
  system: { label: '系统', icon: Monitor, next: 'light' },
  light: { label: '浅色', icon: Sun, next: 'dark' },
  dark: { label: '深色', icon: Moon, next: 'system' },
} as const
const theme = computed(() => themes[themeMode.value])
const canOverlap = computed(() => props.views.length === 2)
const maximized = ref(false)
const menus = ref<HTMLElement>()
const frameButtons = ref<HTMLElement>()
const appWindow = isTauri() ? getCurrentWindow() : null
let unlisten: (() => void) | undefined
let observer: ResizeObserver | undefined
let disposed = false
let revision = 0
let minimum: LogicalSize | undefined

async function syncWindow() {
  if (!appWindow || disposed) return
  const request = ++revision
  const full = await appWindow.isMaximized()
  if (disposed || request !== revision) return
  maximized.value = full
  // Windows 上 Tao 设置最小尺寸时会重设当前尺寸并退出最大化。等还原后再更新。
  if (full || !menus.value || !frameButtons.value) return
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize)
  const controls = menus.value.offsetWidth + frameButtons.value.offsetWidth
  const width = Math.min(Math.ceil(Math.max(controls + 3 * rem, 26 * rem)), screen.availWidth)
  const height = Math.min(Math.ceil(19 * rem), screen.availHeight)
  if (minimum?.width === width && minimum.height === height) return
  const size = new LogicalSize(width, height)
  await appWindow.setMinSize(size)
  minimum = size
}
onMounted(async () => {
  if (!appWindow || !menus.value || !frameButtons.value) return
  observer = new ResizeObserver(syncWindow)
  observer.observe(menus.value)
  observer.observe(frameButtons.value)
  unlisten = await appWindow.onResized(syncWindow)
  if (disposed) unlisten()
  else await syncWindow()
})
onBeforeUnmount(() => {
  disposed = true
  observer?.disconnect()
  unlisten?.()
})
</script>

<template>
  <header data-tauri-drag-region>
    <nav ref="menus">
      <svg class="mark" viewBox="0 0 32 32" fill="none" aria-hidden="true">
        <rect x="2" y="2" width="28" height="28" rx="8" fill="#51D8DF"/>
        <path d="m7 11 4.5 11 4.5-11 4.5 11L25 11" stroke="#10303A" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
      <button :disabled="session.busy || session.tracks.length >= 9" @click="session.add()">
        <FolderPlus />添加
      </button>
      <Popover label="设置">
        <template #button><Settings2 />设置</template>
        <div class="setting-row">
          主题模式
          <button class="theme" :aria-label="`主题模式：${theme.label}`" :title="theme.label"
                  @click="themeMode = theme.next">
            <component :is="theme.icon" aria-hidden="true" />
          </button>
        </div>
        <div class="setting-row">
          自动匹配 BPM
          <button role="switch" class="switch" aria-label="自动匹配 BPM" :aria-checked="session.autoMatchBpm"
                  @click="session.setAutoMatch(!session.autoMatchBpm)" />
        </div>
      </Popover>
      <Popover label="重叠" :disabled="!canOverlap" :active="overlap">
        <template #button><Layers2 />重叠</template>
        <div class="setting-row">
          重叠
          <button role="switch" class="switch" aria-label="重叠" :aria-checked="overlap"
                  @click="overlap = !overlap" />
        </div>
        <div v-if="overlap" class="pads">
          <Pad v-for="(view, i) in views" :key="i" :view="view" :index="i" />
        </div>
      </Popover>
    </nav>
    <div ref="frameButtons" class="window">
      <button aria-label="最小化" @click="appWindow?.minimize()"><Minus /></button>
      <button :aria-label="maximized ? '还原' : '最大化'" @click="appWindow?.toggleMaximize()">
        <Copy v-if="maximized" />
        <Square v-else />
      </button>
      <button class="close" aria-label="关闭" @click="appWindow?.close()"><X /></button>
    </div>
  </header>
</template>

<style scoped>
header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  background: var(--surface);
  box-shadow: inset 0 -1px var(--line);
  min-block-size: calc(var(--unit) + .72rem);
}
nav, .window { display: flex; align-items: center }
nav {
  gap: .18rem;
  padding-inline-start: var(--gutter);
  font-weight: 500;
}
.mark { width: calc(var(--icon) * 1.5); height: auto; margin-inline-end: .65rem }
nav :deep(button) { padding: 0 .68rem; height: var(--unit); gap: .42rem }
nav :deep(svg.lucide) { color: currentColor; width: var(--icon) }
.window { align-self: stretch }
.window button {
  height: 100%;
  border-radius: 0;
  width: clamp(2rem, 5.1vw, 3rem);
  color: var(--secondary);
}
.window button svg { width: .98rem; height: .98rem }
.window button:nth-child(2) svg { width: .8rem; height: .8rem }
.window .close:hover { color: white; background: #c42b37 }
.theme {
  width: var(--switch-width);
  height: var(--switch-width);
  border-radius: var(--radius);
  color: var(--accent);
}
.pads { border-top: 1px solid var(--line); padding-top: .3rem; width: min(14rem, 75vw) }
@container app (width < 33rem) {
  nav :deep(svg.lucide) { display: none }
  nav :deep(button) { padding-inline: .45rem }
  .mark { margin-inline-end: .2rem }
}
@container app (width < 27rem) or (height < 19rem) {
  header { min-block-size: calc(var(--unit) + 2cqh) }
  nav :deep(button) { padding-inline: 1.3cqw }
  .window button { width: min(9cqw, 13cqh) }
  .window button svg { max-width: 60% }
}
</style>
