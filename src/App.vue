<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useTheme, type Preferences } from './settings'
import { useSession } from './session'
import { grid, newView, type View } from './ui/workspace'
import AppHeader from './ui/AppHeader.vue'
import VideoTile from './ui/VideoTile.vue'
import TransportBar from './ui/TransportBar.vue'
import './ui/theme.css'

const settings = withDefaults(defineProps<Partial<Preferences>>(), { themeMode: 'system', autoMatchBpm: true })
const session = useSession(settings.autoMatchBpm)
const theme = useTheme(settings.themeMode)
const overlap = ref(false)
const views = reactive(new Map<string, View>())
const identifiers = computed(() => session.tracks.map(t => t.id))

watch(identifiers, ids => {
  if (ids.length !== 2) overlap.value = false
  for (const id of views.keys()) if (!ids.includes(id)) views.delete(id)
  for (const id of ids) if (!views.has(id)) views.set(id, newView())
}, { immediate: true })
const projections = computed(() => identifiers.value.map(id => views.get(id)!))
const layout = computed(() => grid(session.tracks.length, overlap.value))
</script>

<template>
  <AppHeader :session="session" :views="projections" v-model:overlap="overlap" v-model:theme-mode="theme" />
  <main v-if="session.tracks.length" class="grid" :class="{ overlay: overlap }"
        :style="{ '--columns': layout.columns * 2, '--rows': layout.rows }">
    <VideoTile v-for="(track, index) in session.tracks" :key="track.id"
               :style="{ gridColumn: layout.slots[index].column + ' / span 2', gridRow: layout.slots[index].row }"
               :session="session" :track="track" :view="projections[index]"
               :layer="overlap ? index + 1 : 0" />
  </main>
  <main v-else class="empty">
    <button class="open-file" :disabled="session.busy" aria-label="添加视频" @click="session.add()">
      <svg viewBox="0 0 112 112" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">
        <path d="M14 31V19a5 5 0 0 1 5-5h12m50 0h12a5 5 0 0 1 5 5v12m0 50v12a5 5 0 0 1-5 5H81m-50 0H19a5 5 0 0 1-5-5V81" stroke-width="2.2"/>
        <g class="film" stroke-width="2">
          <path d="m31 36 43-7a4 4 0 0 1 4.5 3.2L80 41M28 46l-1-5.5a4 4 0 0 1 3.5-4.4"/>
          <rect x="26" y="41" width="60" height="40" rx="4"/>
          <path d="M35 42v38m42-38v38M27 49h8m-8 8h8m-8 8h8m-8 8h8m42-24h8m-8 8h8m-8 8h8m-8 8h8"/>
        </g>
        <path d="M47 61h18m-9-9v18" stroke-width="3"/>
      </svg>
    </button>
  </main>
  <TransportBar :session="session" />
</template>

<style scoped>
.grid {
  /* 视频衬底与直接覆盖画面的标记保持相同对比度，避免改变双路透明叠加的底色。 */
  --video-accent: #52dae3;
  --video-secondary: #a3adbc;
  display: grid;
  grid-template-columns: repeat(var(--columns), minmax(0, 1fr));
  grid-template-rows: repeat(var(--rows), minmax(0, 1fr));
  gap: .25rem;
  background: #080a0f;
  padding: .25rem;
}
.empty {
  display: grid;
  place-items: center;
  background: radial-gradient(ellipse at center, var(--glow), transparent 66%), var(--canvas);
  position: relative;
}
.empty::before {
  content: '';
  position: absolute;
  inset: 0;
  background-image: radial-gradient(circle, var(--dots) .85px, transparent 1px);
  background-size: 1.4rem 1.4rem;
  background-position: center;
  mask-image: radial-gradient(ellipse at center, #000 0%, transparent 78%);
}
.open-file {
  position: relative;
  width: clamp(5.5rem, 17vmin, 10rem);
  aspect-ratio: 1;
  padding: 0;
  color: var(--open-fg);
  background: radial-gradient(circle, var(--open-bg) 40%, transparent 72%);
  border-radius: 18%;
  transition: transform .2s, color .2s;
}
.open-file svg { width: 100%; height: 100% }
.open-file .film { color: var(--film); transition: color .2s }
.open-file:hover { color: var(--open-hover); transform: translateY(-2px) }
.open-file:hover .film { color: var(--film-hover) }
</style>
