<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import { zoom, eventFactor, type View } from './workspace'
const props = defineProps<{ view: View; index: number }>()
const x = ref(0)
const y = ref(0)
let start = { x: 0, y: 0 }
let last = 0
let frame = 0

function move(event: PointerEvent) {
  const el = event.currentTarget as HTMLElement
  if (!el.hasPointerCapture(event.pointerId)) return
  const dx = event.clientX - start.x
  const dy = event.clientY - start.y
  const divider = Math.max(el.clientWidth * .32, Math.hypot(dx, dy))
  if (divider > 0) {
    x.value = dx / divider
    y.value = dy / divider
  }
}
function tick(now: number) {
  const delta = Math.min(50, now - last) / 1000
  last = now
  props.view.x += x.value * delta * .32
  props.view.y += y.value * delta * .32
  frame = requestAnimationFrame(tick)
}
function begin(event: PointerEvent) {
  if (event.button !== 0 || frame) return
  const el = event.currentTarget as HTMLElement
  el.setPointerCapture(event.pointerId)
  start = { x: event.clientX, y: event.clientY }
  last = performance.now()
  frame = requestAnimationFrame(tick)
}
function end() {
  cancelAnimationFrame(frame)
  frame = x.value = y.value = 0
}
onBeforeUnmount(end)
</script>

<template>
  <div class="pad-row">
    <button class="pad" :aria-label="`第${index + 1}路移动与缩放`"
            @pointerdown="begin" @pointermove="move" @lostpointercapture="end"
            @dblclick="view.x = view.y = 0" @wheel.prevent="zoom(view, eventFactor($event))">
      <span :style="{ transform: `translate(${x * 72}%, ${y * 72}%)` }" />
    </button>
    <input type="range" :aria-label="`第${index + 1}路透明度`" min="0" max="1" step=".01"
           v-model.number="view.opacity" :style="{ '--fill': view.opacity * 100 + '%' }">
  </div>
</template>

<style scoped>
.pad-row { display: flex; align-items: center; gap: .85rem; padding: .35rem .55rem }
.pad { width: 2.25rem; height: 2.25rem; border-radius: 50%; border: 1px solid var(--line); background: var(--pad); touch-action: none; cursor: move }
.pad span { width: 45%; height: 45%; border-radius: 50%; background: var(--handle) }
.pad:active span { background: var(--accent) }
input { flex: 1; min-width: 0 }
</style>
