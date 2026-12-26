<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'

const props = defineProps<{ label: string; disabled?: boolean; active?: boolean }>()
const open = ref(false)
const button = ref<HTMLButtonElement>()
const panel = ref<HTMLElement>()

function position() {
  if (!button.value || !panel.value) return
  const anchor = button.value.getBoundingClientRect()
  const { width, height } = panel.value.getBoundingClientRect()
  const left = Math.max(6, Math.min(innerWidth - width - 6, anchor.left))
  const below = anchor.bottom + 6
  const above = anchor.top - height - 6
  const top = below + height < innerHeight - 6 ? below : Math.max(6, above)
  Object.assign(panel.value.style, { top: `${top}px`, left: `${left}px` })
}
function dismiss(event: Event) {
  const el = event.target as Node
  if (!panel.value?.contains(el) && !button.value?.contains(el)) open.value = false
}
function close() {
  open.value = false
  button.value?.focus()
}
function escape(event: KeyboardEvent) {
  if (event.key === 'Escape') close()
}
function cleanup() {
  document.removeEventListener('pointerdown', dismiss, true)
  document.removeEventListener('focusin', dismiss)
  document.removeEventListener('keydown', escape)
  window.removeEventListener('resize', position)
}
watch(() => props.disabled, disabled => { if (disabled) open.value = false })
watch(open, async active => {
  if (!active) return cleanup()
  document.addEventListener('pointerdown', dismiss, true)
  document.addEventListener('focusin', dismiss)
  document.addEventListener('keydown', escape)
  window.addEventListener('resize', position)
  await nextTick()
  position()
  panel.value?.focus({ preventScroll: true })
})
onBeforeUnmount(cleanup)
</script>

<template>
  <button ref="button" :class="{ active: active || open }" :disabled="disabled"
          :aria-label="label" :aria-expanded="open" @click="open = !open">
    <slot name="button" />
  </button>
  <Teleport to="body">
    <section v-if="open" ref="panel" tabindex="-1" class="popup" :aria-label="label">
      <slot :close="close" />
    </section>
  </Teleport>
</template>

<style scoped>
.popup {
  position: fixed;
  z-index: 20;
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  box-shadow: 0 .5rem 2rem var(--shadow);
  padding: .4rem;
  max-inline-size: calc(100vw - 12px);
  max-block-size: calc(100vh - 12px);
  overflow: auto;
  outline: none;
}
</style>
