import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronRight, FileText, Maximize, Minimize, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react'
import type { DocNode } from './types'
import { translate as t } from './i18n'

const narrow = () => window.matchMedia('(max-width: 760px)').matches
const clamp = (n: number) => Math.min(560, Math.max(246, n))
const ids = (value: unknown): number[] => Array.isArray(value) ? [...new Set(value.filter(Number.isSafeInteger))] : []

function read(key: string) {
  try {
    const data = JSON.parse(localStorage.getItem(key) || '{}')
    return {
      tabs: ids(data.tabs), expanded: ids(data.expanded), archiveTabs: ids(data.archiveTabs),
      archiveSelection: Number.isSafeInteger(data.archiveSelection) ? Number(data.archiveSelection) : null,
      selected: Number.isSafeInteger(data.selected) ? Number(data.selected) : null,
      width: Number.isFinite(data.width) ? clamp(data.width) : 304,
      collapsed: data.collapsed === true,
    }
  } catch {
    return { tabs: [], archiveTabs: [], archiveSelection: null, expanded: [], selected: null, width: 304, collapsed: false }
  }
}

export function useWorkspace(scope: string, mode: 'active' | 'archive') {
  const key = 'kru.workspace.v1.' + scope
  const [saved] = useState(() => read(key))
  const [catalogSelection, setCatalogSelection] = useState(saved.selected)
  const [archiveSelection, setArchiveSelection] = useState(saved.archiveSelection)
  const [archiveTabs, setArchiveTabs] = useState(saved.archiveTabs)
  const selected = mode === 'archive' ? archiveSelection : catalogSelection
  const setSelected = mode === 'archive' ? setArchiveSelection : setCatalogSelection
  const [expanded, setExpanded] = useState(() => new Set(saved.expanded))
  const [tabs, setTabs] = useState(saved.tabs)
  const [width, setWidth] = useState(saved.width)
  const [collapsed, setCollapsed] = useState(saved.collapsed)
  const [mobile, setMobile] = useState(narrow)
  const [drawer, setDrawer] = useState(() => narrow() && !saved.selected)
  const [focus, setFocus] = useState(false)
  const [graph, setGraph] = useState(false)
  const hidden = focus || (mobile ? !drawer : collapsed)
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 760px)')
    const resize = () => { setMobile(mq.matches); setDrawer(false) }
    const fullscreen = () => { if (!document.fullscreenElement) setFocus(false) }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) {
        setDrawer(false)
        setFocus(false)
      }
    }
    mq.addEventListener('change', resize)
    document.addEventListener('fullscreenchange', fullscreen)
    window.addEventListener('keydown', escape)
    return () => {
      mq.removeEventListener('change', resize)
      document.removeEventListener('fullscreenchange', fullscreen)
      window.removeEventListener('keydown', escape)
    }
  }, [])
  useEffect(() => {
    function save() {
      try { localStorage.setItem(key, JSON.stringify({ selected: catalogSelection, expanded: [...expanded], tabs, archiveTabs, archiveSelection, width, collapsed })) }
      catch { /* Storage is optional in private browsing. */ }
    }
    const timer = setTimeout(save, 80)
    window.addEventListener('pagehide', save)
    return () => { clearTimeout(timer); window.removeEventListener('pagehide', save) }
  }, [key, catalogSelection, expanded, tabs, archiveTabs, archiveSelection, width, collapsed])

  function select(id: number | null) {
    setGraph(false)
    setSelected(id)
    setDrawer(false)
  }
  function maximize() {
    if (focus) {
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    } else {
      void document.documentElement.requestFullscreen?.().catch(() => {})
    }
    setFocus(!focus)
    setDrawer(false)
  }
  const separator = !mobile && !hidden && <div className="ws-grip" role="separator" tabIndex={0}
    aria-label={t('Ширина каталога')} aria-orientation="vertical" aria-valuenow={width} aria-valuemin={246} aria-valuemax={560}
    onDoubleClick={() => setWidth(304)}
    onKeyDown={e => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
      e.preventDefault()
      setWidth(w => clamp(w + (e.key === 'ArrowLeft' ? -16 : 16)))
    }}
    onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId) }}
    onPointerMove={e => {
      if (!e.currentTarget.hasPointerCapture(e.pointerId) || !panel.current) return
      const box = panel.current.getBoundingClientRect()
      setWidth(clamp(Math.min(box.width - 390, Math.round(e.clientX - box.left))))
    }} />
  return { graph, setGraph, select, selectFolder: (id: number) => { setGraph(false); setSelected(id) },
    selectCatalog: (id: number) => { setGraph(false); setCatalogSelection(id) }, selected, expanded, setExpanded,
    tabs: mode === 'archive' ? archiveTabs : tabs, setTabs: mode === 'archive' ? setArchiveTabs : setTabs,
    width, focus, maximize, mobile, hidden,
    panel, separator, toggle: () => mobile ? setDrawer(!drawer) : setCollapsed(!collapsed) }
}

type State = ReturnType<typeof useWorkspace>
type Item = { node: DocNode }

function reconcileTabs(previous: number[], nodes: Map<number, DocNode>, selected: number | null) {
  const next = previous.filter(id => nodes.get(id)?.kind === 'document')
  if (selected && nodes.get(selected)?.kind === 'document' && !next.includes(selected)) next.push(selected)
  return next.length === previous.length && next.every((id, i) => id === previous[i]) ? previous : next
}

function closeTab(tabs: number[], index: number, selected: number | null) {
  const next = tabs.filter((_, i) => i !== index)
  return { next, active: selected === tabs[index] ? next[index] ?? next[index - 1] ?? null : selected }
}

export function WorkspaceBar({ ws, items, path, root, ready }: {
  ws: State; items: Item[]; path: DocNode[]; root: string; ready: boolean
}) {
  const { selected, select, tabs, setTabs, hidden, focus } = ws
  const nodes = useMemo(() => new Map(items.map(({ node }) => [node.id, node])), [items])
  const current = useRef<HTMLDivElement>(null)
  const crumbs = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!ready) return
    setTabs(previous => reconcileTabs(previous, nodes, selected))
  }, [nodes, selected, ready, setTabs])
  useEffect(() => {
    current.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    if (crumbs.current) crumbs.current.scrollLeft = crumbs.current.scrollWidth
  }, [selected, tabs, ready])
  function close(index: number) {
    const { next, active } = closeTab(tabs, index, selected)
    if (selected !== active) select(active)
    setTabs(next)
  }
  const sidebar = t(hidden ? 'Показать каталог' : 'Свернуть каталог')
  const screen = t(focus ? 'Выйти из полноэкранного режима' : 'На весь экран')
  return <div className="ws-bar">
    <div className="ws-strip">
      {!focus && <button title={sidebar} aria-label={sidebar} aria-expanded={!hidden} onClick={ws.toggle}>
        {hidden ? <PanelLeftOpen size={18}/> : <PanelLeftClose size={18}/>}
      </button>}
      <div className="graph-switch">
        <button aria-pressed={!ws.graph} onClick={() => ws.setGraph(false)}>{t('Каталог')}</button>
        <button aria-pressed={ws.graph} onClick={() => ws.setGraph(true)}>{t('Граф')}</button>
      </div>
      <nav className="ws-tabs" aria-label={t('Открытые документы')}>
        {!tabs.length && <small>{t('Открытые документы')}</small>}
        {tabs.map((id, i) => {
          const node = nodes.get(id)
          if (!node) return null
          return <div key={id} className="ws-tab" data-active={selected === id} ref={selected === id ? current : undefined}>
            <button title={node.title} aria-current={selected === id} onClick={() => select(id)}>
              <FileText size={14}/><span>{node.title}</span>
            </button>
            <button aria-label={t('Закрыть') + ' ' + node.title} onClick={() => close(i)}><X size={14}/></button>
          </div>
        })}
      </nav>
      <button title={screen} aria-label={screen} onClick={ws.maximize}>{focus ? <Minimize size={17}/> : <Maximize size={17}/>}</button>
    </div>
    {!ws.graph && !!path.length && <nav className="ws-path" ref={crumbs} aria-label={t('Иерархия')}>
      <button onClick={() => select(null)}>{root}</button>
      {path.map(node => <span key={node.id}><ChevronRight size={12}/><button onClick={() => select(node.id)}>{node.title}</button></span>)}
    </nav>}
  </div>
}
