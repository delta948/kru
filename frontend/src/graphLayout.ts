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
      const radius = 54 + Math.random() * 92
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

// Springs follow parent links. A spatial grid bounds the range of repulsion.
export function step(nodes: Vertex[], held: number, heat: number) {
  const grid = new Map<string, Vertex[]>()
  for (const a of nodes) {
    const gx = Math.floor(a.x / 260), gy = Math.floor(a.y / 260)
    for (let x = gx - 1; x <= gx + 1; x++) {
      for (let y = gy - 1; y <= gy + 1; y++) {
        const nearby = grid.get(x + ',' + y)
        if (!nearby) continue
        for (const b of nearby) {
          const dx = a.x - b.x || .01, dy = a.y - b.y || .01
          const d = Math.hypot(dx, dy)
          if (d >= 260) continue
          const push = Math.min(8, 9000 / (d * d)) * (1 - d / 260) / d
          a.vx += dx * push; a.vy += dy * push
          b.vx -= dx * push; b.vy -= dy * push
        }
      }
    }
    const key = gx + ',' + gy
    if (!grid.has(key)) grid.set(key, [])
    grid.get(key)!.push(a)
    const parent = nodes[a.parent]
    if (parent) {
      const dx = a.x - parent.x, dy = a.y - parent.y
      const d = Math.hypot(dx, dy) || 1
      const stiffness = a === nodes[held] || a.parent === held ? .062 : .035
      const spring = stiffness * (d - (a.parent === 0 ? 175 : 128)) / d
      a.vx -= dx * spring; a.vy -= dy * spring
      parent.vx += dx * spring; parent.vy += dy * spring
    }
  }
  for (const [i, a] of nodes.entries()) {
    if (i === held || i === 0) { a.vx = a.vy = 0; continue }
    a.vx = (a.vx - a.x * .0015) * .84
    a.vy = (a.vy - a.y * .0015) * .84
    const delta = Math.min(heat, 12 / (Math.hypot(a.vx, a.vy) || 1))
    a.x += a.vx * delta
    a.y += a.vy * delta
  }
}
