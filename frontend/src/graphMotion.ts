import type { Vertex } from './graphLayout'

const tau = Math.PI * 2
const gold = '#eed18e', mint = '#7ae6bc'
const clamp = (x: number) => Math.min(1, Math.max(0, x))

// Traverse the hovered subtree first, then light its path back to КРУ.
export function branch(nodes: Vertex[], focus: number) {
  const mask = new Uint8Array(nodes.length)
  if (focus < 0) return mask
  mask[focus] = 1
  for (let i = focus + 1; i < nodes.length; i++) mask[i] = mask[nodes[i].parent]
  for (let i = focus; i > 0; i = nodes[i].parent) mask[nodes[i].parent] = 1
  return mask
}

function rings(ctx: CanvasRenderingContext2D, t: number, scale: number) {
  ctx.save()
  const pulse = .5 + .5 * Math.sin(t * 2.2)
  ctx.lineWidth = 1.25 / scale
  ctx.strokeStyle = mint
  ctx.globalAlpha *= .65 + .3 * pulse
  for (let i = 0; i < 3; i++) {
    const a = t * .37 + i * tau / 3
    ctx.beginPath(); ctx.arc(0, 0, 41 + pulse * 1.6, a, a + 1.42); ctx.stroke()
  }
  ctx.strokeStyle = gold
  ctx.beginPath()
  for (let i = 0; i < 48; i++) {
    const a = i * tau / 48 - t * .19
    const x = Math.cos(a), y = Math.sin(a), r = i % 6 ? 49 : 53
    ctx.moveTo(x * 46, y * 46); ctx.lineTo(x * r, y * r)
  }
  ctx.stroke()
  ctx.restore()
}

export function graphMotion(ctx: CanvasRenderingContext2D, nodes: Vertex[], reduced: boolean) {
  const born = performance.now()
  let last = born, focus = -2, mask = new Uint8Array(nodes.length)
  const points = nodes.map((n,i) => ({
    ...n, light: 1, fade: 0, dx: 0, dy: 0, phase: i * 2.39996,
    text: n.title.length > 22 ? n.title.slice(0,21) + '…' : n.title,
    depth: 0, rect: [0,0,0,0], textWidth: 0,
  }))
  points.forEach(p => { if (p.parent >= 0) p.depth = points[p.parent].depth + 1 })
  const labels = new Map<number, number[]>()
  const occupied = new Set<number>()
  const pointer = { x: 0, y: 0, at: -Infinity }
  let fontSize = 0
  function paint(width: number, height: number, tx: number, ty: number, scale: number,
    hover: number, selected: number, held: number) {
    const now = performance.now(), t = reduced ? 0 : (now - born) / 1000
    const ease = reduced ? 1 : 1 - Math.exp(-Math.min(65, now - last) / 105)
    last = now
    const active = hover >= 0 ? hover : selected
    if (focus !== active) { focus = active; mask = branch(nodes, focus) }
    const pull = reduced || held >= 0 ? 0 : Math.exp(-(now - pointer.at) / 620)
    ctx.clearRect(0,0,width,height)
    ctx.save()
    const count = Math.min(85, Math.ceil(width * height / 10500))
    for (let i = 0; i < count; i++) {
      const z = (i % 4 + 1) / 4
      const x = (i * 191.3 + t * 7 * z + 9 * Math.sin(i + t * .3) + 12) % width
      const y = height - (i * 113.7 + t * 10 * z) % height
      ctx.globalAlpha = z * (.39 + .18 * Math.sin(i + t))
      ctx.fillStyle = i % 5 ? mint : gold
      ctx.fillRect(x,y,1 + z,1 + z)
    }
    ctx.translate(tx,ty)
    ctx.scale(scale,scale)
    for (let i = 0; i < points.length; i++) {
      const p = points[i], n = nodes[i]
      const delay = Math.min(.44, p.depth * .087 + (i % 9) * .016)
      const u = reduced || !i ? 1 : clamp((t - delay) / .94)
      const travel = 1 - (1-u)**3 * Math.cos(u * 3.6)
      p.fade = reduced ? 1 : !i ? clamp(t * 6) : clamp(u * 4)
      p.light += ((active < 0 || mask[i] ? 1 : .16) - p.light) * ease
      if (i && !reduced && held !== i) {
        const x = pointer.x - tx - n.x * scale, y = pointer.y - ty - n.y * scale
        const force = pull * .3 * clamp(1 - Math.hypot(x,y) / 155) ** 2
        const amp = Math.min(11, 5.6 / scale)
        p.dx += (amp * Math.sin(t * .89 + p.phase) + x * force / scale - p.dx) * ease
        p.dy += (amp * Math.cos(t * .73 + p.phase * 1.41) + y * force / scale - p.dy) * ease
      }
      p.x = (n.x + p.dx) * travel
      p.y = (n.y + p.dy) * travel
    }
    const stride = Math.max(1, Math.ceil(nodes.length / 160))
    for (let i = 1; i < points.length; i++) {
      const p = points[i], a = points[p.parent]
      if (!p.fade) continue
      const hot = !!mask[i]
      ctx.globalAlpha = p.fade * p.light
      ctx.strokeStyle = hot ? gold : '#508e7c'
      ctx.lineWidth = (hot ? 1.9 : 1.1) / scale
      ctx.beginPath(); ctx.moveTo(a.x,a.y); ctx.lineTo(p.x,p.y); ctx.stroke()
      if (reduced || i % stride || p.light < .3) continue
      const f = (t * (hot ? .48 : .25) + i * .618) % 1
      const dx = p.x - a.x, dy = p.y - a.y
      const x = a.x + dx * f, y = a.y + dy * f
      ctx.strokeStyle = hot ? '#ffedb8' : mint
      ctx.fillStyle = ctx.strokeStyle
      ctx.globalAlpha *= Math.min(1, f * 6, (1-f) * 6)
      for (let j = 3; j > 0; j--) {
        ctx.lineWidth = (4 - j) * .85 / scale
        ctx.beginPath(); ctx.moveTo(x - dx * j * .045,y - dy * j * .045); ctx.lineTo(x,y); ctx.stroke()
      }
      ctx.beginPath(); ctx.arc(x,y,2.1/scale,0,tau); ctx.fill()
    }
    labels.clear()
    occupied.clear()
    const font = Math.min(16, Math.max(11,12*scale))
    const measure = fontSize !== font
    fontSize = font
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    for (let k = -1; k < points.length; k++) {
      const i = k < 0 ? active : k
      if (i < 0 || (k >= 0 && i === active)) continue
      const p = points[i], x = p.x * scale + tx, y = p.y * scale + ty
      if (measure) p.textWidth = 0
      if (!p.fade || x < -150 || y < -75 || x > width+150 || y > height+75) continue
      const radius = !i ? 30 : p.kind === 'folder' ? 13 : 8
      const color = p.kind === 'document' ? mint : gold
      ctx.globalAlpha = p.fade * p.light
      if (!i) rings(ctx,t,scale)
      ctx.strokeStyle = color; ctx.fillStyle = color
      if (mask[i] || !i || selected === i) {
        ctx.lineWidth = (selected === i ? 2 : 1) / scale
        ctx.beginPath(); ctx.arc(p.x,p.y,radius+5,0,tau); ctx.stroke()
      }
      if (!i || active === i) { ctx.shadowBlur = i ? 15 : 18 + 6 * Math.sin(t*2.2); ctx.shadowColor = color }
      ctx.beginPath(); ctx.arc(p.x,p.y,radius,0,tau); ctx.fill()
      ctx.shadowBlur = 0
      if (!i) {
        ctx.fillStyle = '#093428'; ctx.font = 'bold 16px sans-serif'; ctx.fillText('КРУ',0,0)
        continue
      }
      if (i !== active && (labels.size > 175 || (scale < .45 && p.kind === 'document'))) continue
      ctx.font = (p.kind === 'folder' ? '600 ' : '') + font + 'px sans-serif'
      if (!p.textWidth) p.textWidth = ctx.measureText(p.text).width + 6
      const half = p.textWidth / 2, cy = y + radius * scale + font * 1.25
      const row = Math.floor(cy / 20) * 10000
      const start = Math.floor((x-half)/32), end = Math.floor((x+half)/32)
      let blocked = false
      for (let j=start; j<=end; j++) if (occupied.has(row+j)) blocked = true
      if (blocked) continue
      for (let j=start; j<=end; j++) occupied.add(row+j)
      const r = p.rect
      r[0] = x-half; r[2] = x+half; r[1] = cy-font*.65; r[3] = cy+font*.65
      labels.set(i,r)
      ctx.fillStyle = p.kind === 'folder' ? gold : '#d7eee6'
      ctx.fillText(p.text,p.x,(cy-ty)/scale)
    }
    ctx.restore()
  }
  return { points, labels, pointer, paint }
}
