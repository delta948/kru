import type { DocNode } from './types'

export type Vertex = {
  id: number; parent: number; kind: 'root' | 'folder' | 'document'; title: string
  x: number; y: number; vx: number; vy: number
}

export function layout(tree: DocNode[]) {
  const nodes: Vertex[] = [{ id: 0, parent: -1, kind: 'root', title: 'КРУ', x: 0, y: 0, vx: 0, vy: 0 }]
  // Seed each child near its parent, without assigning sectors or fixed levels.
  function visit(items: DocNode[], parent: number) {
    for (const item of items) {
      const angle = Math.random() * Math.PI * 2
      const radius = 72 + Math.random() * Math.max(115, Math.sqrt(items.length) * 21)
      const index = nodes.length
      nodes.push({ id: item.id, title: item.title, kind: item.kind, parent,
        x: nodes[parent].x + radius * Math.cos(angle),
        y: nodes[parent].y + radius * Math.sin(angle), vx: 0, vy: 0 })
      visit(item.children, index)
    }
  }
  visit(tree, 0)
  return nodes
}

// Reuse the grid and linked lists for the lifetime of this graph.
export function simulation(nodes: Vertex[]) {
  const grid = new Map<number, number>()
  const next = new Int32Array(nodes.length)
  let heat = 1, accumulator = 0
  const fixed = 1000 / 60
  function step(held: number) {
    grid.clear()
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i]
      const cell = Math.floor(a.x / 260) * 1048576 + Math.floor(a.y / 260)
      for (let x = -1; x <= 1; x++) {
        for (let y = -1; y <= 1; y++) {
          let j = grid.get(cell + x * 1048576 + y) ?? -1
          // Bound work when many siblings start in the same cell.
          for (let left = 32; j >= 0 && left > 0; left--, j = next[j]) {
            const b = nodes[j]
            const dx = a.x - b.x || .01, dy = a.y - b.y || .01
            const d2 = dx * dx + dy * dy
            if (d2 >= 67600) continue
            const d = Math.sqrt(d2)
            const push = Math.min(8, 12500 / d2) * (1 / d - 1 / 260)
            a.vx += dx * push; a.vy += dy * push
            b.vx -= dx * push; b.vy -= dy * push
          }
        }
      }
      next[i] = grid.get(cell) ?? -1
      grid.set(cell,i)
      const parent = nodes[a.parent]
      if (!parent) continue
      const dx = a.x - parent.x, dy = a.y - parent.y
      const d = Math.sqrt(dx * dx + dy * dy) || 1
      const stiffness = i === held || a.parent === held ? .062 : .035
      const spring = stiffness * (d - (a.parent === 0 ? 230 : a.kind === 'folder' ? 182 : 148)) / d
      a.vx -= dx * spring; a.vy -= dy * spring
      parent.vx += dx * spring; parent.vy += dy * spring
    }
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i]
      if (i === held || !i) { a.vx = a.vy = 0; continue }
      a.vx = (a.vx - a.x * .0015) * .84
      a.vy = (a.vy - a.y * .0015) * .84
      const delta = Math.min(heat, 12 / Math.sqrt(a.vx * a.vx + a.vy * a.vy || 1))
      a.x += a.vx * delta
      a.y += a.vy * delta
    }
  }
  return {
    get settled() { return heat < .12 },
    restart(strength = 1) { heat = strength; accumulator = 0 },
    advance(elapsed: number, held: number) {
      if (heat <= .01) return
      accumulator = Math.min(fixed * 2, accumulator + elapsed)
      while (accumulator >= fixed) {
        step(held)
        heat *= .961
        accumulator -= fixed
      }
    },
    settle() {
      for (let i = 0; i < 40 && heat > .01; i++) { step(-1); heat *= .89 }
      heat = 0
    },
  }
}
