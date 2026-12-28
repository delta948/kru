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
  ctx.lineWidth = .72 / scale
  ctx.strokeStyle = mint
  ctx.globalAlpha *= .45 + .22 * pulse
  for (let i = 0; i < 3; i++) {
    const a = t * .37 + i * tau / 3
    ctx.beginPath(); ctx.arc(0, 0, 23 + pulse * .9, a, a + 1.42); ctx.stroke()
  }
  ctx.strokeStyle = gold
  ctx.beginPath()
  for (let i = 0; i < 48; i++) {
    const a = i * tau / 48 - t * .19
    const x = Math.cos(a), y = Math.sin(a), r = i % 6 ? 27 : 30
    ctx.moveTo(x * 25, y * 25); ctx.lineTo(x * r, y * r)
  }
  ctx.stroke()
  ctx.restore()
}

export function graphMotion(ctx: CanvasRenderingContext2D, nodes: Vertex[], reduced: boolean) {
  let born = performance.now()
  let last = born, focus = -2, mask = new Uint8Array(nodes.length)
  const points = nodes.map((n,i) => ({
    ...n, light: 1, fade: 0, dx: 0, dy: 0, phase: i * 2.39996,
    text: n.title.length > 22 ? n.title.slice(0,21) + '…' : n.title,
    depth: 0, rect: [0,0,0,0], textWidth: 0,
  }))
  points.forEach(p => { if (p.parent >= 0) p.depth = points[p.parent].depth + 1 })
  const labels = new Map<number, number[]>()
  // Mark every cell touched by the padded bounds, including adjacent rows.
  let occupied = new Uint8Array(0)
  let columns = 0
  function reserve(x: number, y: number, halfWidth: number, halfHeight: number, check: boolean) {
    const x0 = Math.max(0, Math.floor((x-halfWidth)/8))
    const x1 = Math.min(columns-1, Math.floor((x+halfWidth)/8))
    const y0 = Math.max(0, Math.floor((y-halfHeight)/8)) * columns
    const y1 = Math.min(occupied.length-columns, Math.floor((y+halfHeight)/8) * columns)
    if (x1 < x0 || y1 < y0) return false
    if (check) {
      for (let row=y0; row<=y1; row+=columns) {
        for (let j=row+x0; j<=row+x1; j++) if (occupied[j]) return false
      }
    }
    for (let row=y0; row<=y1; row+=columns) occupied.fill(1,row+x0,row+x1+1)
    return true
  }
  const pointer = { x: 0, y: 0, at: -Infinity }

  const visible = new Int32Array(nodes.length)
  const pulses = new Int32Array(128)
  // Rasterize the halo once instead of blurring the canvas on every frame.
  function halo(color: string) {
    const sprite = document.createElement('canvas')
    sprite.width = sprite.height = 96
    const c = sprite.getContext('2d')!
    const gradient = c.createRadialGradient(48,48,0,48,48,48)
    gradient.addColorStop(0, color + '68')
    gradient.addColorStop(.55, color + '28')
    gradient.addColorStop(1, color + '00')
    c.fillStyle = gradient
    c.fillRect(0,0,96,96)
    return sprite
  }
  const halos = [halo(gold),halo(mint)]
  function paint(width: number, height: number, tx: number, ty: number, scale: number,
    hover: number, selected: number, held: number, quality: number) {
    const now = performance.now(), t = reduced ? 0 : (now - born) / 1000
    const ease = reduced ? 1 : 1 - Math.exp(-Math.min(65, now - last) / 105)
    last = now
    const active = hover >= 0 ? hover : selected
    if (focus !== active) { focus = active; mask = branch(nodes, focus) }
    const pull = reduced || held >= 0 ? 0 : Math.exp(-(now - pointer.at) / 620)
    ctx.clearRect(0,0,width,height)
    ctx.save()
    const count = Math.min(12 + 19 * quality, Math.ceil(width * height / 15500))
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
    const amp = Math.min(11, 5.6 / scale)
    const settled = reduced || t > 1.4
    for (let i = 0; i < points.length; i++) {
      const p = points[i], n = nodes[i]
      const delay = Math.min(.44, p.depth * .087 + (i % 9) * .016)
      const u = settled || !i ? 1 : clamp((t - delay) / .94)
      const travel = u === 1 ? 1 : 1 - (1-u)**3 * Math.cos(u * 3.6)
      p.fade = reduced ? 1 : !i ? clamp(t * 6) : clamp(u * 4)
      p.light += ((active < 0 || mask[i] ? 1 : .16) - p.light) * ease
      if (reduced) {
        p.dx = p.dy = 0
      } else if (i && held !== i) {
        const x = pointer.x - tx - n.x * scale, y = pointer.y - ty - n.y * scale
        const d2 = x*x + y*y
        const force = pull > .01 && d2 < 24025 ? pull * .3 * (1 - Math.sqrt(d2) / 155) ** 2 : 0
        p.dx += (amp * Math.sin(t * .89 + p.phase) + x * force / scale - p.dx) * ease
        p.dy += (amp * Math.cos(t * .73 + p.phase * 1.41) + y * force / scale - p.dy) * ease
      }
      p.x = (n.x + p.dx) * travel
      p.y = (n.y + p.dy) * travel
    }
    const stride = Math.max(1, Math.ceil(nodes.length / (24 + 52 * quality)))
    let pulseCount = 0, visibleCount = 0
    const left = -tx/scale, right = (width-tx)/scale, top = -ty/scale, bottom = (height-ty)/scale
    for (let i = 1; i < points.length; i++) {
      const p = points[i], a = points[p.parent]
      if (!p.fade || Math.max(p.x,a.x) < left || Math.min(p.x,a.x) > right ||
        Math.max(p.y,a.y) < top || Math.min(p.y,a.y) > bottom) continue
      visible[visibleCount++] = i
      if (!reduced && !(i % stride) && p.light >= .3) pulses[pulseCount++] = i
    }
    // Batch ordinary edges when their opacity has settled.
    const batch = settled && active < 0 && points[0].light > .99
    if (batch) {
      ctx.globalAlpha = 1
      ctx.strokeStyle = '#508e7c'
      ctx.lineWidth = .65 / scale
      ctx.beginPath()
    }
    for (let j = 0; j < visibleCount; j++) {
      const i = visible[j], p = points[i], a = points[p.parent]
      if (!batch) {
        ctx.globalAlpha = p.fade * p.light
        ctx.strokeStyle = mask[i] ? gold : '#508e7c'
        ctx.lineWidth = (mask[i] ? 1.15 : .65) / scale
        ctx.beginPath()
      }
      ctx.moveTo(a.x,a.y); ctx.lineTo(p.x,p.y)
      if (!batch) ctx.stroke()
    }
    if (batch) ctx.stroke()
    for (let k = 0; k < pulseCount; k++) {
      const i = pulses[k], p = points[i], a = points[p.parent], hot = !!mask[i]
      ctx.globalAlpha = p.fade * p.light
      const f = (t * (hot ? .48 : .25) + i * .618) % 1
      const dx = p.x - a.x, dy = p.y - a.y
      const x = a.x + dx * f, y = a.y + dy * f
      ctx.strokeStyle = hot ? '#ffedb8' : mint
      ctx.fillStyle = ctx.strokeStyle
      ctx.globalAlpha *= Math.min(1, f * 6, (1-f) * 6)
      for (let j = quality + 1; j > 0; j--) {
        ctx.lineWidth = (4 - j) * .48 / scale
        ctx.beginPath(); ctx.moveTo(x - dx * j * .045,y - dy * j * .045); ctx.lineTo(x,y); ctx.stroke()
      }
      ctx.beginPath(); ctx.arc(x,y,1.45/scale,0,tau); ctx.fill()
    }
    labels.clear()
    columns = Math.max(1, Math.ceil(width / 8))
    const size = columns * Math.ceil(height / 8)
    if (occupied.length !== size) occupied = new Uint8Array(size)
    else occupied.fill(0)
    let countVisible = 0
    for (let i = 0; i < points.length; i++) {
      const p = points[i], x = p.x * scale + tx, y = p.y * scale + ty
      if (!p.fade || x < -150 || y < -75 || x > width+150 || y > height+75) continue
      const radius = !i ? 17 : p.kind === 'folder' ? 7 : 4.5
      const extent = (i ? radius : 30) * scale
      if (p.kind !== 'document' || scale >= .8 || i === active) reserve(x,y,extent,extent,false)
      visible[countVisible++] = i
      const color = p.kind === 'document' ? mint : gold
      ctx.globalAlpha = p.fade * p.light
      if (!i) rings(ctx,t,scale)
      ctx.strokeStyle = color; ctx.fillStyle = color
      if (mask[i] || !i || selected === i) {
        ctx.lineWidth = (selected === i ? 1.2 : .7) / scale
        ctx.beginPath(); ctx.arc(p.x,p.y,radius+3,0,tau); ctx.stroke()
      }
      if (!i || active === i) {
        const r = radius + ((i ? 8 : 12 + 2 * Math.sin(t*2.2)) * (.6 + quality * .2)) / scale
        ctx.drawImage(halos[p.kind === 'document' ? 1 : 0],p.x-r,p.y-r,r*2,r*2)
      }
      ctx.beginPath(); ctx.arc(p.x,p.y,radius,0,tau); ctx.fill()
    }
    ctx.restore()
    // Draw in CSS pixels so zoom never changes the font or invalidates measurements.
    ctx.save()
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    ctx.font = '400 12px sans-serif'
    const inside = scale >= .92
    const rootY = inside ? ty : ty + 30*scale + 16
    if (inside || reserve(tx,rootY,18,9,true)) {
      ctx.globalAlpha = points[0].fade * points[0].light
      ctx.fillStyle = inside ? '#093428' : gold
      ctx.fillText(points[0].title,tx,rootY)
    }
    for (let k = -1; k < countVisible; k++) {
      const i = k < 0 ? active : visible[k]
      if (i <= 0 || (k >= 0 && i === active)) continue
      const p = points[i], folder = p.kind === 'folder'
      if (i !== active && (labels.size >= 80 + quality * 48 || (scale < .45 && !folder))) continue
      const x = p.x*scale+tx, y = p.y*scale+ty
      ctx.font = folder ? '400 13px sans-serif' : '400 12px sans-serif'
      if (!p.textWidth) p.textWidth = ctx.measureText(p.text).width + 6
      const half = p.textWidth / 2
      if (x-half < 0 || x+half > width) continue
      const gap = (folder ? 7 : 4.5) * scale + 17
      let cy = y + gap
      if (cy+9 > height || !reserve(x,cy,half,9,true)) {
        cy = y - gap
        if (cy < 9 || !reserve(x,cy,half,9,true)) continue
      }
      const r = p.rect
      r[0] = x-half; r[2] = x+half; r[1] = cy-9; r[3] = cy+9
      labels.set(i,r)
      ctx.globalAlpha = p.fade * p.light
      ctx.fillStyle = folder ? gold : '#d7eee6'
      ctx.fillText(p.text,x,cy)
    }
    ctx.restore()
  }
  function setReduced(value: boolean) {
    reduced = value
    // A mode change must not replay the opening animation.
    born = performance.now() - 1500
    pointer.at = -Infinity
  }
  return { points, labels, pointer, paint, setReduced }
}
