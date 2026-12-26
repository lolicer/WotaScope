export function grid(count: number, overlap = false) {
  if (!count) return { rows: 0, columns: 0, slots: [] }
  if (overlap && count === 2) {
    return { rows: 1, columns: 1, slots: [{ column: 1, row: 1 }, { column: 1, row: 1 }] }
  }
  const columns = Math.ceil(Math.sqrt(count))
  const rows = Math.ceil(count / columns)
  const sizes = Array<number>(rows).fill(Math.floor(count / rows))
  const distance = (i: number) => Math.abs(i - (rows - 1) / 2)
  const order = sizes.map((_, i) => i).sort((a, b) => distance(a) - distance(b))
  for (let i = 0; i < count % rows; i++) sizes[order[i]]++
  // 每路跨两个网格列，最后一行少一路时仍可精确居中。
  const slots = sizes.flatMap((n, row) =>
    Array.from({ length: n }, (_, i) => ({ column: columns - n + 1 + i * 2, row: row + 1 })),
  )
  return { rows, columns, slots }
}

export function newView() {
  return { x: 0, y: 0, scale: 1, mirrored: false, opacity: 1 }
}

export type View = ReturnType<typeof newView>

export function pan(view: View, dx: number, dy: number, width: number, height: number) {
  if (width <= 0 || height <= 0) return
  view.x += dx / width
  view.y += dy / height
}

export function zoom(view: View, factor: number) {
  view.scale = Math.max(.5, Math.min(3, view.scale * factor))
}

export function eventFactor(event: WheelEvent) {
  const steps = event.deltaMode === 0 ? event.deltaY / 100 : event.deltaY / 3
  return 1.1 ** -Math.max(-4, Math.min(4, steps))
}

export function reset(view: View) {
  view.scale = 1
  view.x = view.y = 0
}

export function bpmLabel(bpm: number | null) {
  return bpm === null ? '—' : String(Math.min(239.99, Number(bpm.toFixed(2))))
}
