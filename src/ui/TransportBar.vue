<script setup lang="ts">
import { computed } from 'vue'
import { Pause, Play, RotateCcw, RotateCw, StepBack, StepForward, Volume1, Volume2, VolumeX, ChevronUp } from 'lucide-vue-next'
import type { Session } from '../session'
import Popover from './Popover.vue'

const props = defineProps<{ session: Session }>()
const playable = computed(() => props.session.tracks.some(t => t.selected && t.status === 'ready'))
const speeds = [2, 1.5, 1, .75, .5, .25]
</script>

<template>
  <footer>
    <div class="sound">
      <button :aria-label="session.muted ? '取消静音' : '静音'" :aria-pressed="session.muted" @click="session.toggleMute()">
        <VolumeX v-if="session.muted || !session.volume" />
        <Volume1 v-else-if="session.volume <= .5" />
        <Volume2 v-else />
      </button>
      <input type="range" aria-label="音量" min="0" max="1" step=".01" :value="session.volume"
             :style="{ '--fill': session.volume * 100 + '%' }"
             @input="session.setVolume(($event.target as HTMLInputElement).valueAsNumber)">
    </div>
    <div class="controls">
      <button class="skip" aria-label="快退五秒" :disabled="!playable" @click="session.skip(-5)">
        <RotateCcw /><span>5</span>
      </button>
      <button aria-label="上一帧" :disabled="!playable" @click="session.step(-1)">
        <StepBack fill="currentColor" />
      </button>
      <button class="play" :aria-label="session.playing ? '暂停' : '播放'" :disabled="!playable" @click="session.togglePlay()">
        <Pause v-if="session.playing" fill="currentColor" />
        <Play v-else fill="currentColor" />
      </button>
      <button aria-label="下一帧" :disabled="!playable" @click="session.step(1)">
        <StepForward fill="currentColor" />
      </button>
      <button class="skip" aria-label="快进十秒" :disabled="!playable" @click="session.skip(10)">
        <RotateCw /><span>10</span>
      </button>
    </div>
    <Popover label="播放速度">
      <template #button>{{ session.speed }}× <ChevronUp /></template>
      <template #default="{ close }">
        <div class="speed-list">
          <button v-for="speed in speeds" :key="speed" :class="{ active: session.speed === speed }"
                  @click="session.setSpeed(speed); close()">{{ speed }}×</button>
        </div>
      </template>
    </Popover>
  </footer>
</template>

<style scoped>
footer {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  gap: .8rem;
  background: var(--surface);
  border-top: 1px solid var(--line);
  padding: clamp(.6rem, 1.25vmin, 1rem) var(--gutter);
}
footer button { width: var(--unit); height: var(--unit) }
footer > :deep(button) {
  gap: .4rem;
  padding: 0 .55rem;
  height: var(--unit);
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  justify-self: end;
}
footer > :deep(button) svg { width: .85em; color: var(--secondary) }
.sound, .controls { display: flex; align-items: center; gap: clamp(.1rem, 1vw, 1.1rem) }
.sound { gap: .45rem }
.sound input { width: clamp(3.6rem, 9vw, 8rem) }
.play {
  width: calc(var(--unit) * 1.28);
  height: calc(var(--unit) * 1.28);
  border-radius: 50%;
  color: var(--on-accent);
  background: var(--accent);
}
footer .play:hover:not(:disabled) { background: var(--accent-hover); color: var(--on-accent) }
footer .play:disabled { color: #17202c; background: #91a3b6; opacity: .78 }
.play .lucide-play { transform: translateX(5%) }
.skip { position: relative }
.skip svg { width: calc(var(--icon) * 1.27); height: auto; stroke-width: 1.55 }
.skip span {
  position: absolute;
  font-size: calc(var(--icon) * .45);
  line-height: 1;
  font-weight: 700;
  margin-top: .1em;
}
.speed-list { display: grid }
.speed-list button { font-variant-numeric: tabular-nums; height: var(--unit); padding: 0 1rem }
@container app (width < 34rem) {
  footer { gap: .25rem }
  footer > :deep(button) { padding-inline: .25rem; gap: .12rem }
  .sound { gap: .1rem }
  .sound input { width: 2.5rem }
  .controls { gap: .08rem }
}
@container app (width < 27rem) or (height < 19rem) {
  footer { padding-block: 1.5cqh; gap: 1cqw }
  .sound input { width: 9cqw }
  footer > :deep(button) { padding-inline: 0 }
}
</style>
