import { useEffect, useRef, useState } from 'react'
import { Minus, Plus, Scan, X } from 'lucide-react'
import { translate as t } from './i18n'
import type { DocNode } from './types'
import { layout, step } from './graphLayout'
import { graphMotion } from './graphMotion'
import './graph.css'

type Props = { tree: DocNode[]; renderPreview: (node: DocNode) => React.ReactNode }


export default function GraphView({ tree, renderPreview }: Props) {
  // Polling replaces the tree even if nothing changed. Keep the current camera in that case.
  const allowed = new Map<number, DocNode>()
  function collect(items: DocNode[]) {
    for (const item of items) {
      allowed.set(item.id, item)
      collect(item.children)
    }
  }
  collect(tree)
  const signature = JSON.stringify([...allowed.values()].map(n => [n.id, n.parent, n.kind, n.title]))
  const [previewId, setPreviewId] = useState<number | null>(null)
  const preview = previewId === null ? undefined : allowed.get(previewId)
  const canvas = useRef<HTMLCanvasElement>(null)
  const controls = useRef<(factor: number) => void>(() => {})
  const [caption, setCaption] = useState('')
  useEffect(() => {
    const el = canvas.current!
    const ctx = el.getContext('2d')!
    const nodes = layout(tree)
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    let width = 0, height = 0, scale = 1, tx = 0, ty = 0
    let selected = -1, previous = -1, clickedAt = -Infinity
    let target: { x: number; y: number; scale: number } | null = null
    const motion = graphMotion(ctx, nodes, reduced)
    let autoFit = true, centered = false
    const interval = nodes.length > 450 ? 32 : 15
    let vx = 0, vy = 0, movedAt = 0
    let hover = -1, heat = 1, frame = 0, last = 0
    let drag: { index: number; x: number; y: number; moved: boolean; id: number } | null = null
    function paint() {
      if (width && height) motion.paint(width,height,tx,ty,scale,hover,selected,drag?.index ?? -1)
    }
    function wake() {
      if (!frame && !document.hidden) frame = requestAnimationFrame(tick)
    }
    function tick(time: number) {
      if (time - last >= interval) {
        if (heat > .01) {
          step(nodes, drag?.index ?? -1, heat)
          heat *= .961
          if (autoFit && !centered && heat < .12 && !drag) {
            centered = true
            fit()
          }
        }
        if (target) {
          const ease = reduced ? 1 : 1 - Math.exp(-Math.min(time - last, 32) / 85)
          tx += (target.x - tx) * ease
          ty += (target.y - ty) * ease
          scale += (target.scale - scale) * ease
          if (Math.abs(target.scale - scale) < .0005 && Math.hypot(target.x - tx,target.y - ty) < .2) {
            tx = target.x; ty = target.y; scale = target.scale
            target = null
          }
        }
        last = time
        paint()
      }
      frame = !document.hidden && (heat > .01 || target || !reduced) ? requestAnimationFrame(tick) : 0
    }
    function fit(index = 0, immediate = false) {
      autoFit = index === 0
      const branch = new Set([index])
      let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity
      nodes.forEach((n, i) => {
        if (i !== index && !branch.has(n.parent)) return
        branch.add(i)
        left = Math.min(left,n.x); right = Math.max(right,n.x)
        top = Math.min(top,n.y); bottom = Math.max(bottom,n.y)
      })
      const z = Math.min(index ? 2.8 : 1.4, Math.max(70,width-160)/Math.max(90,right-left),
        Math.max(70,height-145)/Math.max(90,bottom-top))
      const x = width/2 - (left+right)*z/2, y = height/2 - (top+bottom)*z/2
      if (immediate) {
        tx = x; ty = y; scale = z; target = null
        paint()
      } else {
        target = { x, y, scale: z }
        wake()
      }
    }
    function resize() {
      const initial = !width || !height
      if (width === el.clientWidth && height === el.clientHeight) return
      width = el.clientWidth; height = el.clientHeight
      const ratio = Math.min(devicePixelRatio, nodes.length > 450 ? 1.25 : 2)
      el.width = width * ratio; el.height = height * ratio
      ctx.setTransform(ratio,0,0,ratio,0,0)
      fit(0, initial || reduced)
    }
    function zoom(factor: number, x = width/2, y = height/2) {
      if (!factor) { fit(); return }
      autoFit = false
      const from = target ?? { scale, x: tx, y: ty }
      const next = Math.min(5, Math.max(.01, from.scale * factor))
      target = { x: x - (x - from.x) * next / from.scale,
        y: y - (y - from.y) * next / from.scale, scale: next }
      wake()
    }
    controls.current = zoom
    function hit(e: PointerEvent) {
      const x = (e.offsetX - tx)/scale, y = (e.offsetY - ty)/scale
      let index = -1, best = Infinity
      motion.points.forEach((n, i) => {
        if (n.fade < .55) return
        const d = Math.hypot(n.x-x,n.y-y)
        if (d < best && d < Math.max(i ? 17 : 32, 11/scale)) { best = d; index = i }
      })
      if (index < 0) for (const [i,b] of motion.labels) {
        if (e.offsetX >= b[0] && e.offsetX <= b[2] && e.offsetY >= b[1] && e.offsetY <= b[3]) return i
      }
      return index
    }
    function highlight(index: number) {
      if (index === hover) return
      hover = index
      setCaption(nodes[index]?.title ?? '')
      el.style.cursor = index >= 0 ? 'pointer' : 'grab'
      paint()
    }
    el.onpointerdown = e => {
      if (drag || e.button !== 0) return
      target = null
      vx = vy = 0
      el.setPointerCapture(e.pointerId)
      const index = hit(e)
      drag = { index, x: e.clientX, y: e.clientY, moved: false, id: e.pointerId }
      highlight(index)
    }
    el.onpointermove = e => {
      if (!drag) {
        motion.pointer.x = e.offsetX
        motion.pointer.y = e.offsetY
        motion.pointer.at = performance.now()
        highlight(hit(e))
        return
      }
      if (drag.id !== e.pointerId) return
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y
      if (!drag.moved && Math.hypot(dx,dy) < 4) return
      autoFit = false
      drag.moved = true; drag.x = e.clientX; drag.y = e.clientY
      if (drag.index > 0) {
        const n = nodes[drag.index]
        n.x += dx / scale; n.y += dy / scale
        const dt = Math.max(10, e.timeStamp - movedAt)
        vx = dx * 16 / dt / scale; vy = dy * 16 / dt / scale
        movedAt = e.timeStamp
        heat = 1
        wake()
      } else { tx += dx; ty += dy }
      wake()
    }
    el.onpointerup = e => {
      if (!drag || drag.id !== e.pointerId) return
      const { moved, index } = drag
      drag = null
      if (moved) {
        previous = -1
        if (index > 0 && !reduced && e.timeStamp - movedAt < 80) {
          const limit = Math.min(1, 10 / (Math.hypot(vx,vy) || 1))
          nodes[index].vx = vx * limit; nodes[index].vy = vy * limit
          heat = 1
          wake()
        }
        return
      }
      selected = index
      if (index >= 0 && previous === index && e.timeStamp - clickedAt < 430) {
        previous = -1
        const node = nodes[index]
        if (node.kind === 'document') setPreviewId(node.id)
        else { setPreviewId(null); fit(index) }
      } else {
        previous = index
        clickedAt = e.timeStamp
      }
      paint()
    }
    el.onlostpointercapture = () => { drag = null }
    el.onpointerleave = () => { motion.pointer.at = -Infinity; if (!drag) highlight(-1) }
    el.onwheel = e => {
      e.preventDefault()
      zoom(Math.exp(-Math.max(-160, Math.min(160,e.deltaY)) * .002), e.offsetX, e.offsetY)
    }
    setCaption('')
    for (let i = 0; i < (reduced ? 75 : 24); i++) step(nodes, -1, 1)
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(el)
    function visibility() {
      if (document.hidden) { cancelAnimationFrame(frame); frame = 0 }
      else wake()
    }
    document.addEventListener('visibilitychange', visibility)
    if (reduced) heat = 0
    else wake()
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('visibilitychange', visibility)
      observer.disconnect()
      el.onpointerdown = el.onpointermove = el.onpointerup = el.onlostpointercapture = el.onpointerleave = el.onwheel = null
    }
  }, [signature])
  return <div className="kru-graph">
    <canvas ref={canvas} aria-label={t('Граф')} />
    <div className="graph-key"><span>{t('Папка')}</span><span>{t('Документ')}</span></div>
    <div className="graph-controls">
      {([[1.25, Plus, 'Увеличить'], [.8, Minus, 'Уменьшить'], [0, Scan, 'Показать весь граф']] as const).map(([factor, Icon, label]) =>
        <button key={label} title={t(label)} aria-label={t(label)} onClick={() => controls.current(factor)}>
          <Icon size={17}/>
        </button>)}
    </div>
    {preview?.kind === 'document' && <aside className="graph-preview" key={preview.id} aria-label={preview.title}>
      <header>
        <h3>{preview.title}</h3>
        <button aria-label={t('Закрыть')} onClick={() => setPreviewId(null)}><X size={18}/></button>
      </header>
      <div className="graph-preview-body">
        {preview.document_number && <p>№ {preview.document_number}</p>}
        {renderPreview(preview)}
      </div>
    </aside>}
    {caption && <div className="graph-caption">{caption}</div>}
  </div>
}
