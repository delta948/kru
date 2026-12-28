import { useEffect, useMemo, useRef, useState } from 'react'
import { Minus, Plus, Scan, X } from 'lucide-react'
import { translate as t } from './i18n'
import type { DocNode } from './types'
import { layout, simulation } from './graphLayout'
import { graphMotion } from './graphMotion'
import './graph.css'

type Props = { tree: DocNode[]; renderPreview: (node: DocNode) => React.ReactNode }
type Mode = 'auto' | 'on' | 'off'
const modeKey = 'kru.graph.animation'
function readMode(): Mode {
  try {
    const value = localStorage.getItem(modeKey)
    if (value === 'on' || value === 'off') return value
  } catch { /* Settings are optional in private browsing. */ }
  return 'auto'
}

export default function GraphView({ tree, renderPreview }: Props) {
  // Polling replaces the tree even if nothing changed. Keep the current camera in that case.
  const { allowed, signature } = useMemo(() => {
    const allowed = new Map<number, DocNode>()
    function collect(items: DocNode[]) {
      for (const item of items) {
        allowed.set(item.id, item)
        collect(item.children)
      }
    }
    collect(tree)
    const signature = JSON.stringify([...allowed.values()].map(n => [n.id, n.parent, n.kind, n.title]))
    return { allowed, signature }
  }, [tree])
  const [previewId, setPreviewId] = useState<number | null>(null)
  const preview = previewId === null ? undefined : allowed.get(previewId)
  const canvas = useRef<HTMLCanvasElement>(null)
  const controls = useRef<(factor: number) => void>(() => {})
  const caption = useRef<HTMLDivElement>(null)
  const [mode, setMode] = useState<Mode>(readMode)
  const [media] = useState(() => matchMedia('(prefers-reduced-motion: reduce)'))
  const [systemReduced, setSystemReduced] = useState(media.matches)
  const disableMotion = mode === 'off' || (mode === 'auto' && systemReduced)
  const updateMotion = useRef<(value: boolean) => void>(() => {})
  useEffect(() => {
    const sync = () => setSystemReduced(media.matches)
    media.addEventListener('change', sync)
    sync()
    return () => media.removeEventListener('change', sync)
  }, [media])
  useEffect(() => { updateMotion.current(disableMotion) }, [disableMotion])
  useEffect(() => {
    const el = canvas.current!
    const context = el.getContext('2d', { willReadFrequently: false }) ?? el.getContext('2d')
    if (!context) return
    const ctx = context
    const nodes = layout(tree)
    let reduced = disableMotion
    let width = 0, height = 0, scale = 1, tx = 0, ty = 0
    let selected = -1, previous = -1, clickedAt = -Infinity
    let target: { x: number; y: number; scale: number } | null = null
    const motion = graphMotion(ctx, nodes, reduced)
    let autoFit = true, centered = false
    const physics = simulation(nodes)
    let quality = nodes.length > 900 ? 1 : 2
    let samples = 0, slow = 0, fastWindows = 0
    let disposed = false
    let pendingHover = false
    let deadline = 0
    let vx = 0, vy = 0, movedAt = 0
    let hover = -1, last = 0
    let frame: number | null = null
    let drag: { index: number; x: number; y: number; moved: boolean; id: number } | null = null
    function wake() {
      if (!disposed && frame === null && !document.hidden) frame = requestAnimationFrame(tick)
    }
    // Adjust detail instead of halving the frame rate. Recover more slowly than we drop.
    function sample(cost: number, elapsed: number) {
      if (cost > 12 || elapsed > 26) slow++
      if (++samples < 45) return
      fastWindows = slow <= 1 ? fastWindows + 1 : 0
      const next = slow >= 7 ? Math.max(0, quality - 1)
        : fastWindows >= 5 ? Math.min(2, quality + 1) : quality
      slow = samples = 0
      if (quality !== next) {
        quality = next
        fastWindows = 0
        sizeCanvas()
      }
    }
    function tick(time: number) {
      if (disposed || document.hidden) { frame = null; return }
      const period = 1000 / 60
      if (reduced || time + .6 >= deadline) {
        deadline = Math.max(deadline + period, time + .5 * period)
        if (!last || time - last > 40) deadline = time + period
        const start = performance.now()
        const elapsed = last ? Math.min(time - last, 50) : period
        if (pendingHover && !drag) {
          pendingHover = false
          highlight(hit(motion.pointer.x, motion.pointer.y))
        }
        if (!reduced) {
          physics.advance(elapsed, drag?.index ?? -1)
          if (autoFit && !centered && physics.settled && !drag) {
            centered = true
            fit()
          }
        }
        if (target) {
          const ease = reduced ? 1 : 1 - Math.exp(-elapsed / 85)
          tx += (target.x - tx) * ease
          ty += (target.y - ty) * ease
          scale += (target.scale - scale) * ease
          if (Math.abs(target.scale - scale) < .0005 && Math.hypot(target.x - tx,target.y - ty) < .2) {
            tx = target.x; ty = target.y; scale = target.scale
            target = null
          }
        }
        last = time
        if (width && height) motion.paint(width,height,tx,ty,scale,hover,selected,drag?.index ?? -1,quality)
        if (!reduced) sample(performance.now() - start, elapsed)
      }
      frame = null
      if (!reduced || target) wake()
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
        wake()
      } else {
        target = { x, y, scale: z }
        wake()
      }
    }
    function sizeCanvas() {
      const ratio = Math.min(devicePixelRatio || 1, quality === 2 ? 2 : quality === 1 ? 1.35 : 1)
      const w = Math.round(width * ratio), h = Math.round(height * ratio)
      if (el.width !== w) el.width = w
      if (el.height !== h) el.height = h
      ctx.setTransform(ratio,0,0,ratio,0,0)
    }
    function resize() {
      const initial = !width || !height
      if (width === el.clientWidth && height === el.clientHeight) return
      width = el.clientWidth; height = el.clientHeight
      sizeCanvas()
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
    function hit(offsetX: number, offsetY: number) {
      const x = (offsetX - tx)/scale, y = (offsetY - ty)/scale
      let index = -1, best = Infinity
      motion.points.forEach((n, i) => {
        if (n.fade < .55) return
        const d = (n.x-x)**2 + (n.y-y)**2
        const radius = !i ? 18 : n.kind === 'folder' ? 8 : 5.5
        if (d < best && d < Math.max(radius, 11/scale)**2) { best = d; index = i }
      })
      if (index < 0) for (const [i,b] of motion.labels) {
        if (offsetX >= b[0] && offsetX <= b[2] && offsetY >= b[1] && offsetY <= b[3]) return i
      }
      return index
    }
    function highlight(index: number) {
      if (index === hover) return
      hover = index
      if (caption.current) caption.current.textContent = nodes[index]?.title ?? ''
      el.style.cursor = index >= 0 ? 'pointer' : 'grab'
      wake()
    }
    el.onpointerdown = e => {
      if (drag || e.button !== 0) return
      target = null
      vx = vy = 0
      el.setPointerCapture(e.pointerId)
      pendingHover = false
      const index = hit(e.offsetX,e.offsetY)
      drag = { index, x: e.clientX, y: e.clientY, moved: false, id: e.pointerId }
      highlight(index)
    }
    el.onpointermove = e => {
      if (!drag) {
        motion.pointer.x = e.offsetX
        motion.pointer.y = e.offsetY
        motion.pointer.at = performance.now()
        pendingHover = true
        wake()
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
        if (!reduced) physics.restart()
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
          physics.restart()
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
      wake()
    }
    el.onlostpointercapture = () => { drag = null }
    el.onpointerleave = () => { pendingHover = false; motion.pointer.at = -Infinity; if (!drag) highlight(-1) }
    el.onwheel = e => {
      e.preventDefault()
      zoom(Math.exp(-Math.max(-160, Math.min(160,e.deltaY)) * .002), e.offsetX, e.offsetY)
    }
    if (caption.current) caption.current.textContent = ''
    if (reduced) physics.settle()
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(el)
    function stop() {
      if (frame !== null) cancelAnimationFrame(frame)
      frame = null
      last = deadline = 0
    }
    function visibility() {
      stop()
      if (!document.hidden) wake()
    }
    updateMotion.current = value => {
      if (reduced === value) return
      stop()
      reduced = value
      motion.setReduced(value)
      physics.restart(reduced ? 0 : .35)
      wake()
    }
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('pageshow', visibility)
    el.addEventListener('contextrestored', resizeContext)
    function resizeContext() { sizeCanvas(); visibility() }
    wake()
    return () => {
      disposed = true
      controls.current = () => {}
      updateMotion.current = () => {}
      stop()
      window.removeEventListener('pageshow', visibility)
      el.removeEventListener('contextrestored', resizeContext)
      document.removeEventListener('visibilitychange', visibility)
      observer.disconnect()
      el.onpointerdown = el.onpointermove = el.onpointerup = el.onlostpointercapture = el.onpointerleave = el.onwheel = null
    }
  }, [signature])
  return <div className="kru-graph" data-motion={!disableMotion}>
    <canvas ref={canvas} aria-label={t('Граф')} />
    <div className="graph-key"><span>{t('Папка')}</span><span>{t('Документ')}</span></div>
    <label className="graph-motion">
      {t('Анимация графа')}
      <select value={mode} onChange={e => {
        const next = e.target.value as Mode
        setMode(next)
        try { localStorage.setItem(modeKey, next) } catch { /* Keep the session choice. */ }
      }}>
        <option value="auto">{t('Авто')}</option>
        <option value="on">{t('Включена')}</option>
        <option value="off">{t('Выключена')}</option>
      </select>
    </label>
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
    <div ref={caption} className="graph-caption" />
  </div>
}
