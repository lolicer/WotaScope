import { invoke, isTauri } from '@tauri-apps/api/core'
import { computed, onBeforeUnmount, ref, watch } from 'vue'

export type ThemeMode = 'system' | 'light' | 'dark'
export type Preferences = {
  autoMatchBpm: boolean
  themeMode: ThemeMode
}

export function useTheme(initial: ThemeMode) {
  const theme = ref(initial)
  const set = usePreference(
    initial,
    mode => { theme.value = mode },
    async mode => {
      if (isTauri()) await invoke('set_theme_mode', { mode })
    },
  )
  watch(theme, (mode, _, cleanup) => {
    const root = document.documentElement
    if (mode !== 'system') {
      root.dataset.theme = mode
      return
    }
    const dark = window.matchMedia('(prefers-color-scheme: dark)')
    const sync = () => { root.dataset.theme = dark.matches ? 'dark' : 'light' }
    sync()
    dark.addEventListener('change', sync)
    cleanup(() => dark.removeEventListener('change', sync))
  }, { immediate: true })
  return computed({ get: () => theme.value, set })
}

// 每项偏好独立排队写入，较早的失败不能覆盖后续点击。
export function usePreference<T>(initial: T, apply: (value: T) => void, save: (value: T) => Promise<void>) {
  let saved = initial
  let revision = 0
  let writes = Promise.resolve()
  onBeforeUnmount(() => { ++revision })

  return (value: T) => {
    const current = ++revision
    apply(value)
    writes = writes.then(async () => {
      try {
        await save(value)
        saved = value
      } catch (error) {
        console.error('设置保存失败', error)
        if (current === revision) apply(saved)
      }
    })
  }
}
