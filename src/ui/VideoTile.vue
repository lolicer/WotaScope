<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { AlertCircle, CheckSquare, FlipHorizontal2, LoaderCircle, MoreHorizontal, RotateCcw, Square, X } from 'lucide-vue-next'
import type { Session, Track } from '../session'
import { eventFactor, pan, reset, zoom, type View } from './workspace'
import BpmControl from './BpmControl.vue'
import Popover from './Popover.vue'

const props = defineProps<{ session: Session; track: Track; view: View; layer: number }>()
const canvas = ref<HTMLCanvasElement>()
const preview = ref<number | null>(null)
const ratio = computed(() => props.track.width / props.track.height || 1)
const progress = computed(() => preview.value ?? Math.max(0,
  Math.min(1, props.track.positionUs / props.track.durationUs || 0)))

onMounted(() => props.session.attach(props.track.id, canvas.value!))
onBeforeUnmount(() => props.session.attach(props.track.id, null))

let last = { x: 0, y: 0 }
function begin(event: PointerEvent) {
  if (props.layer || event.button !== 0) return
  const el = event.currentTarget as HTMLElement
  el.setPointerCapture(event.pointerId)
  last = { x: event.clientX, y: event.clientY }
}
function move(event: PointerEvent) {
  const el = event.currentTarget as HTMLElement
  if (!canvas.value || !el.hasPointerCapture(event.pointerId)) return
  pan(props.view, event.clientX - last.x, event.clientY - last.y,
    canvas.value.offsetWidth, canvas.value.offsetHeight)
  last = { x: event.clientX, y: event.clientY }
}
function seek(event: Event) {
  const fraction = (event.currentTarget as HTMLInputElement).valueAsNumber
  preview.value = null
  props.session.seek(props.track.id, fraction)
}
</script>

<template>
  <article :class="{ selected: track.selected, stacked: layer, upper: layer === 2 }" :aria-label="track.name">
    <div class="surface" @pointerdown="begin" @pointermove="move" @wheel.prevent="!layer && zoom(view, eventFactor($event))">
      <canvas ref="canvas" :style="{
        '--ratio': ratio,
        opacity: layer ? view.opacity : 1,
        transform: `translate(${view.x * 100}%, ${view.y * 100}%) scale(${view.mirrored ? -view.scale : view.scale}, ${view.scale})`,
      }" />
      <LoaderCircle v-if="track.status === 'loading'" class="status loading" aria-label="加载中" />
      <AlertCircle v-else-if="track.status === 'error'" class="status" aria-label="视频播放失败" />
    </div>
    <div class="tools glass">
      <Popover label="视频菜单">
        <template #button><MoreHorizontal /></template>
        <div class="setting-row">
          音量
          <input type="range" min="0" max="1" step=".01" :value="track.volume" aria-label="单路音量"
                 :style="{ '--fill': track.volume * 100 + '%' }"
                 @input="session.setTrackVolume(track.id, ($event.target as HTMLInputElement).valueAsNumber)">
        </div>
        <button class="setting-row" :class="{ active: view.mirrored }" :aria-pressed="view.mirrored" @click="view.mirrored = !view.mirrored">
          镜像 <FlipHorizontal2 />
        </button>
        <button class="setting-row" @click="reset(view)">复位 <RotateCcw /></button>
      </Popover>
      <button aria-label="选中视频" :aria-pressed="track.selected" @click="session.select(track.id, !track.selected)">
        <CheckSquare v-if="track.selected" class="checked" />
        <Square v-else />
      </button>
      <button class="remove" aria-label="移除视频" @click="session.remove(track.id)"><X /></button>
    </div>
    <BpmControl class="tempo" :master="session.masterId === track.id" :bpm="track.bpm"
                @master="session.setMaster(track.id)" @change="session.setBpm(track.id, $event)" />
    <input class="progress" type="range" aria-label="视频进度" min="0" max="1" step="any"
           :value="progress" :disabled="!track.selected || track.status !== 'ready'"
           :style="{ '--fill': progress * 100 + '%' }"
           @input="preview = ($event.target as HTMLInputElement).valueAsNumber"
           @change="seek" @pointercancel="preview = null">
  </article>
</template>

<style scoped>
article {
  --inset: clamp(.28rem, .95vmin, .72rem);
  --hit: clamp(1.45rem, 6cqw, 1.9rem);
  --progress: .95rem;
  position: relative;
  min-width: 0;
  min-height: 0;
  container-type: size;
}
article::after {
  content: '';
  pointer-events: none;
  position: absolute;
  inset: 0;
  border: 1px solid #ffffff1f;
  border-radius: .34rem;
}
article.selected::after { border-color: var(--video-accent) }
.surface {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  overflow: hidden;
  border-radius: .34rem;
  cursor: grab;
  touch-action: none;
}
.surface:active { cursor: grabbing }
canvas {
  width: min(100cqw, calc(100cqh * var(--ratio)));
  height: min(100cqh, calc(100cqw / var(--ratio)));
  pointer-events: none;
}
.status { position: absolute; width: 2rem; height: 2rem; color: var(--video-secondary) }
.loading { animation: spin 1.25s linear infinite }
@keyframes spin { to { transform: rotate(360deg) } }
.tools, .tempo, .progress { position: absolute; z-index: 2; pointer-events: auto }
.tools {
  top: var(--inset);
  right: var(--inset);
  opacity: 0;
  transition: opacity .12s;
}
.tools .checked { color: var(--accent) }
.tools .remove:hover { background: #b82d3e; color: white }
article:hover .tools, .tools:focus-within, .tools:has([aria-expanded=true]) { opacity: 1 }
button.setting-row { width: 100% }
.setting-row input { width: 6rem }
.tempo { right: var(--inset); bottom: calc(var(--inset) + var(--progress)) }
.progress {
  --accent: var(--video-accent);
  --secondary: var(--video-secondary);
  width: calc(100% - 2 * var(--inset));
  bottom: 0;
  left: var(--inset);
  --height: .22rem;
  --track: #adb5c070;
  height: var(--progress);
  filter: drop-shadow(0 0 1px #000);
}
.progress:not(:hover, :focus-visible)::-webkit-slider-thumb { opacity: 0 }
/* 叠加后让绘制面与遮罩忽略指针，下层的标记和菜单仍可操作。 */
.stacked { pointer-events: none; container-type: normal }
.stacked .surface { container-type: size }
.stacked .tools { left: var(--inset); right: auto; top: auto; bottom: calc(var(--inset) + var(--progress)); opacity: 1 }
.upper .tools, .upper .tempo { bottom: auto; top: calc(var(--inset) + var(--progress)) }
.upper .progress { top: 0; bottom: auto }
@container (height < 6rem) {
  .progress { height: 20cqh }
  .tools, .tempo { padding: 2cqh; --hit: 32cqh; right: 3cqh }
  .tools { top: 3cqh }
  .tempo { bottom: 22cqh; font-size: min(.8rem, 28cqh, 14cqw) }
  .tempo :deep(.number) { padding: 0 3cqh }
}
@media (hover: none) { .tools { opacity: 1 } }
</style>
