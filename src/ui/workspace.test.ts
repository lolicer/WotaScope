import { describe, expect, it } from 'vitest'
import { grid, newView, pan, reset, zoom, bpmLabel } from './workspace'

describe('分屏布局', () => {
  it('从空态到九路都按原顺序居中，无交叠', () => {
    const expected = [[], [1], [2], [2, 1], [2, 2], [3, 2], [3, 3], [2, 3, 2], [3, 3, 2], [3, 3, 3]]
    for (const [count, rows] of expected.entries()) {
      const { columns, slots } = grid(count)
      expect(slots).toHaveLength(count)
      rows.forEach((size, row) => {
        const cells = slots.filter(cell => cell.row === row + 1)
        expect(cells).toHaveLength(size)
        expect(cells[0].column + cells[size - 1].column).toBe(2 * columns)
        cells.forEach((cell, i) => expect(cell.column).toBe(cells[0].column + i * 2))
      })
    }
  })

  it('仅当两路时允许重叠', () => {
    expect(grid(2, true).slots[0]).toEqual(grid(2, true).slots[1])
    expect(grid(3, true)).toEqual(grid(3))
  })
})

describe('画面交互', () => {
  it('平移以适配后的画面大小为基准，镜像和缩放不改变手势方向', () => {
    const view = newView()
    view.mirrored = true
    view.scale = 2
    pan(view, 100, -50, 400, 200)
    expect([view.x, view.y]).toEqual([.25, -.25])
    pan(view, 100, -50, 0, 0)
    expect([view.x, view.y]).toEqual([.25, -.25])
  })
  it('缩放受限，复位只修改缩放与平移', () => {
    const view = { ...newView(), x: 1, y: 1, mirrored: true, opacity: .3 }
    zoom(view, 1000)
    expect(view.scale).toBe(3)
    zoom(view, .01)
    expect(view.scale).toBe(.5)
    reset(view)
    expect(view).toEqual({ x: 0, y: 0, scale: 1, mirrored: true, opacity: .3 })
  })
})

it('BPM 显示不舍入到区间之外', () => {
  expect(bpmLabel(null)).toBe('—')
  expect(bpmLabel(160)).toBe('160')
  expect(bpmLabel(239.999)).toBe('239.99')
  expect(bpmLabel(120.019)).toBe('120.02')
})
