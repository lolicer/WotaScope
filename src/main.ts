import { createApp } from 'vue'
import { invoke, isTauri } from '@tauri-apps/api/core'
import App from './App.vue'
import type { Preferences } from './settings'

if (isTauri()) {
  // WebView2 may already reflect the Windows text preference in its medium size.
  // Use the larger minimum instead of applying DPI or font scaling a second time.
  const refreshText = async () => {
    const factor = await invoke<number>('text_scale').catch(() => 1)
    document.documentElement.style.fontSize = factor > 1 ? `max(100%, ${16 * factor}px)` : ''
  }
  void refreshText()
  window.addEventListener('focus', refreshText)
}

async function start() {
  const settings = isTauri() ? await invoke<Preferences>('get_settings').catch(console.warn) : {}
  createApp(App, settings || {}).mount('#app')
}
void start()
