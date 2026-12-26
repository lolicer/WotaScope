<script setup lang="ts">
import { nextTick, ref } from 'vue'
import { Crown } from 'lucide-vue-next'
import { bpmLabel } from './workspace'

const props = defineProps<{ master: boolean; bpm: number | null }>()
const emit = defineEmits<{ master: []; change: [number] }>()
const editing = ref(false)
const draft = ref('')
const input = ref<HTMLInputElement>()
let initial = ''

async function edit() {
  initial = draft.value = props.bpm === null ? '' : bpmLabel(props.bpm)
  editing.value = true
  await nextTick()
  input.value?.select()
}
function commit() {
  if (!editing.value) return
  editing.value = false
  const raw = draft.value.trim()
  if (!/^\d+(?:\.\d+)?$/.test(raw)) return
  const value = Number(raw)
  if (Number.isFinite(value) && value > 0 && raw !== initial) emit('change', value)
}
</script>

<template>
  <div class="bpm glass">
    <button :class="{ active: master }" aria-label="设为 Master" :aria-pressed="master" @click="emit('master')">
      <Crown :fill="master ? 'currentColor' : 'none'" />
    </button>
    <input v-if="editing" ref="input" v-model="draft" inputmode="decimal" aria-label="编辑 BPM"
           @blur="commit" @keydown.enter.prevent="commit" @keydown.esc.prevent="editing = false">
    <button v-else class="number" aria-label="修改 BPM" @click="edit">
      {{ bpmLabel(bpm) }} <span>BPM</span>
    </button>
  </div>
</template>

<style scoped>
.bpm { font-variant-numeric: tabular-nums; font-size: .8rem }
.number { gap: .3em; padding: 0 .55em; min-width: 4.6em }
span { font-size: .78em; color: var(--secondary); font-weight: 600 }
input { color: var(--text); background: var(--canvas); width: 5.5em; padding: 0 .35em; outline: 1px solid var(--accent); border: 0; border-radius: .2rem }
@container (width < 10rem) {
  span { display: none }
  .number, input { min-width: 3em; max-width: 4.7em }
}
</style>
