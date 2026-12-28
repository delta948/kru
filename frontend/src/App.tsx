import FolderImport from './FolderImport'
import { translate, locale } from './i18n'
import Modal from './Modal'
import AboutProject from "./AboutProject"
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlignCenter, AlignLeft, AlignRight, BellRing, BookOpen, ChevronRight, Download, FileText, Folder, List, ListOrdered, LoaderCircle, Paperclip, Pencil, Plus, RotateCcw, Search, Trash2, X } from 'lucide-react'
import { api, type AttachmentPreview } from './api'
import type { DocNode, NodeInput, NodeKind } from './types'

type Draft = NodeInput & { id?: number; attachment?: File | null; existingAttachment?: string | null }
const emptyDraft = (kind: NodeKind = 'folder', parent: number | null = null): Draft => ({ title: '', kind, parent, description: '', content: '', document_number: '', document_date: '', is_public: false, is_attachment_public: false, has_expiry: false, expiry_date: '', attachment: null })
const formatDate = (date: string | null | undefined) => date ? new Date(`${date}T00:00:00`).toLocaleDateString(locale()) : null
const expiryText = (node: DocNode) => node.has_expiry && node.expiry_date ? formatDate(node.expiry_date) : translate("Бессрочно")
const tomorrowIso = (() => { const date = new Date(); date.setDate(date.getDate() + 1); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}` })()

function flatten(nodes: DocNode[], depth = 0): Array<{ node: DocNode; depth: number }> {
  return nodes.flatMap(node => [{ node, depth }, ...flatten(node.children ?? [], depth + 1)])
}

function isExpiringSoon(node: DocNode) {
  if (!node.has_expiry || !node.expiry_date || node.is_archived) return false
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const expiry = new Date(`${node.expiry_date}T00:00:00`)
  const daysLeft = Math.round((expiry.getTime() - today.getTime()) / 86400000)
  return daysLeft >= 0 && daysLeft <= 7
}

function lightPanel(event: React.PointerEvent<HTMLElement>) {
  if (event.pointerType !== 'mouse' || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const panel = event.currentTarget
  const rect = panel.getBoundingClientRect()
  panel.style.setProperty('--pointer-x', `${event.clientX - rect.left}px`)
  panel.style.setProperty('--pointer-y', `${event.clientY - rect.top}px`)
}

function CatalogSkeleton() {
  return <div className="catalog-skeleton" role="status" aria-label={translate("Загрузка каталога")}>
    {[65, 85, 50, 72, 90, 60].map(width => <span key={width} style={{ width: width + '%' }} />)}
  </div>
}

function CatalogBook() {
  return <div className="catalog-book" aria-hidden="true">
    <svg viewBox="0 0 180 180" fill="none" stroke="currentColor">
      <g className="book-orbit">
        <circle cx="90" cy="90" r="84" strokeDasharray="110 12 4 6" opacity=".42" />
        <circle cx="174" cy="90" r="3" fill="currentColor" />
      </g>
      <g className="book-orbit">
        <circle cx="90" cy="90" r="69" strokeDasharray="2 5" opacity=".6" />
        <circle cx="90" cy="90" r="64" strokeDasharray="46 155" strokeWidth="2" />
      </g>
    </svg>
    <BookOpen size={56} strokeWidth={1.35} />
  </div>
}

function App({ guest, canEdit, languageControl, accountControls }: { languageControl: React.ReactNode; guest: boolean; canEdit: boolean; accountControls: React.ReactNode }) {
  const [loading, setLoading] = useState(true)
  const [tree, setTree] = useState<DocNode[]>([])
  const [archiveTree, setArchiveTree] = useState<DocNode[]>([])
  const [catalogMode, setCatalogMode] = useState<'active' | 'archive'>('active')
  const [selected, setSelected] = useState<number | null>(null)
  const [expanded, setExpanded] = useState<Set<number>>(new Set())
  const [search, setSearch] = useState('')
  const [draft, setDraft] = useState<Draft | null>(null)
  const [exportOpen, setExportOpen] = useState(false)
  const [exportDocumentId, setExportDocumentId] = useState<number | null>(null)
  const [exporting, setExporting] = useState(false)
  const [restoreNode, setRestoreNode] = useState<DocNode | null>(null)
  const [restoreParent, setRestoreParent] = useState<number | null>(null)
  const [restoring, setRestoring] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [expiryNoticeOpen, setExpiryNoticeOpen] = useState(true)

  const refresh = useCallback(async (selectId?: number | null) => {
    const [data, archiveData] = await Promise.all([api.tree(), api.archiveTree()])
    setTree(data); setArchiveTree(archiveData)
    if (selectId !== undefined) setSelected(selectId)
    else if (selected && !flatten(catalogMode === 'archive' ? archiveData : data).some(item => item.node.id === selected)) setSelected(null)
  }, [selected, catalogMode])

  useEffect(() => {
    let active = true
    let timer: number | undefined
    async function loadCatalog() {
      try {
        const data = await (canEdit ? api.tree() : api.publicDocuments())
        if (!active) return
        setTree(data)
        setError('')
      } catch (e) {
        if (active) {
          setTree([])
          setError(e instanceof Error ? e.message : translate("Ошибка загрузки каталога"))
        }
      } finally {
        if (active) {
          setLoading(false)
          if (!canEdit) timer = window.setTimeout(loadCatalog, 15000)
        }
      }
    }
    void loadCatalog()
    if (canEdit) api.archiveTree().then(data => {
      if (active) setArchiveTree(data)
    }).catch(e => { if (active) setError(e.message) })
    return () => { active = false; window.clearTimeout(timer) }
  }, [guest, canEdit])

  const all = useMemo(() => flatten(tree), [tree])
  const expiringItems = useMemo(() => all.filter(({ node }) => isExpiringSoon(node)), [all])
  const expiringKey = expiringItems.map(({ node }) => `${node.id}:${node.expiry_date}`).join('|')
  const archivedAll = useMemo(() => flatten(archiveTree), [archiveTree])
  const currentTree = catalogMode === 'archive' ? archiveTree : tree
  const currentAll = catalogMode === 'archive' ? archivedAll : all
  const active = currentAll.find(item => item.node.id === selected)?.node ?? null
  const exportDocuments = useMemo(() => numberTree(currentTree).filter(item => item.node.kind === 'document'), [currentTree])
  const exportSelection = exportDocuments.find(item => item.node.id === exportDocumentId) ?? null
  const exportPath = exportSelection ? findNodePath(currentTree, exportSelection.node.id) ?? [] : []

  useEffect(() => { if (expiringKey) setExpiryNoticeOpen(true) }, [expiringKey])
  const query = search.trim().toLocaleLowerCase(locale())
  const matches = (node: DocNode): boolean => {
    if (!query) return true
    const date = node.document_date ?? ''
    const localizedDate = date ? new Date(`${date}T00:00:00`).toLocaleDateString(locale()) : ''
    return [node.title, node.document_number ?? '', date, localizedDate].some(value => value.toLocaleLowerCase(locale()).includes(query))
  }
  const isSearching = Boolean(query)
  const matchingCount = currentAll.filter(({ node }) => matches(node)).length
  const visibleTree = isSearching ? currentTree.filter(function filter(node): boolean { return matches(node) || node.children.some(filter) }).map(function pruned(node): DocNode { return { ...node, children: node.children.filter(function filter(child): boolean { return matches(child) || child.children.some(filter) }).map(pruned) } }) : currentTree

  function toggle(id: number) { setExpanded(old => { const next = new Set(old); next.has(id) ? next.delete(id) : next.add(id); return next }) }
  function startCreate(kind: NodeKind, parent: number | null = null) { setError(''); setDraft(emptyDraft(kind, parent)) }
  function startEdit(node: DocNode) { setError(''); setDraft({ id: node.id, title: node.title, kind: node.kind, parent: node.parent, description: node.description, content: node.content ?? '', document_number: node.document_number, document_date: node.document_date ?? '', is_public: node.is_public, is_attachment_public: node.is_attachment_public, existingAttachment: node.attachment, has_expiry: node.has_expiry ?? false, expiry_date: node.expiry_date ?? '', attachment: null }) }
  function openExport() { const preferred = active?.kind === 'document' ? active.id : exportDocuments[0]?.node.id ?? null; setExportDocumentId(preferred); setError(''); setExportOpen(true) }
  function switchCatalog(mode: 'active' | 'archive') { setCatalogMode(mode); setSelected(null); setSearch(''); setExpanded(new Set()) }
  function openExpiringNode(id: number) { const path = findNodePath(tree, id) ?? []; setCatalogMode('active'); setSelected(id); setExpanded(new Set(path.filter(node => node.kind === 'folder').map(node => node.id))); setExpiryNoticeOpen(false) }
  function startRestore(node: DocNode) { setRestoreNode(node); setRestoreParent(null); setError('') }

  async function restoreArchived(event: React.FormEvent) {
    event.preventDefault()
    if (!restoreNode) return
    setRestoring(true); setError('')
    try { const restored = await api.restore(restoreNode.id, restoreParent); setRestoreNode(null); await refresh(null); setCatalogMode('active'); setSelected(restored.id); if (restoreParent) setExpanded(old => new Set(old).add(restoreParent)); setNotice(translate("Элемент возвращён из архива")); window.setTimeout(() => setNotice(''), 2600) }
    catch (error) { setError(error instanceof Error ? error.message : translate("Не удалось вернуть элемент из архива")) }
    finally { setRestoring(false) }
  }

  async function finishImport(root: number, parent: number | null, complete: boolean) {
    try {
      await refresh(root)
      setSearch('')
      const path = parent ? findNodePath(tree, parent) ?? [] : []
      setExpanded(old => new Set([...old, ...path.map(node => node.id), root]))
      setNotice(translate(complete ? 'Папка импортирована' : 'Импорт остановлен'))
      window.setTimeout(() => setNotice(''), 3200)
    } catch {
      setError(translate('Материалы сохранены. Обновите страницу для загрузки каталога.'))
    }
  }

  async function saveDraft(event: React.FormEvent) {
    event.preventDefault()
    if (!draft) return
    if (draft.has_expiry && (!draft.expiry_date || draft.expiry_date < tomorrowIso)) { setError(translate("Срок действия должен быть позже сегодняшней даты. Выберите последующую дату.")); return }
    setBusy(true); setError('')
    try {
      const payload = { ...draft, content: sanitizeRichText(draft.content), document_date: draft.kind === 'document' && draft.document_date ? draft.document_date : null, document_number: draft.kind === 'document' ? draft.document_number : '', expiry_date: draft.has_expiry && draft.expiry_date ? draft.expiry_date : null }
      const { attachment, existingAttachment: _existingAttachment, ...jsonPayload } = payload
      const requestPayload = attachment ? Object.entries({ ...jsonPayload, attachment }).reduce((form, [key, value]) => { if (value !== undefined && value !== null) form.append(key, value instanceof File ? value : String(value)); return form }, new FormData()) : jsonPayload
      const result = draft.id ? await api.update(draft.id, requestPayload) : await api.create(requestPayload)
      if (payload.parent) setExpanded(old => new Set(old).add(payload.parent!))
      await refresh(result.id); setDraft(null); setNotice(draft.id ? translate("Изменения сохранены") : translate("Элемент добавлен")); window.setTimeout(() => setNotice(''), 2600)
    } catch (e) { setError(e instanceof Error ? e.message : translate("Не удалось сохранить элемент")) }
    finally { setBusy(false) }
  }

  const [deleting, setDeleting] = useState<DocNode | null>(null)
  async function deleteNode(node: DocNode) {
    if (busy) return
    setBusy(true); setError('')
    try { await api.remove(node.id); setDeleting(null); await refresh(null); setNotice(translate("Элемент удалён")); window.setTimeout(() => setNotice(''), 2600) }
    catch (e) { setError(e instanceof Error ? e.message : translate("Не удалось удалить элемент")) }
    finally { setBusy(false) }
  }

  return <div className="app-shell">
    <main className="main">
      <header className="topbar">
        <div className="app-title">
          <div className="title-seal">
            <svg viewBox="0 0 64 64" fill="none" stroke="currentColor" aria-hidden="true">
              <circle cx="32" cy="32" r="30" strokeDasharray="34 4 6 3.124" />
              <circle cx="32" cy="32" r="27" strokeDasharray="1 6.069" strokeWidth="2" opacity=".7" />
              <circle cx="62" cy="32" r="1.5" fill="currentColor" />
            </svg>
            <img src="/gps-emblem-transparent.png" alt={translate("Эмблема ГПС КР")} />
          </div>
          <h1>{translate("Книга руководящих указаний")} <span>{translate("Пограничного контроля")}</span></h1>
        </div>
        <div className="credit">
          <span className="credit-seal">
            <svg viewBox="134 22 950 1132" role="img" aria-label={translate("Эмблема Управления цифровизации ГПС КР")}>
              <defs>
                <clipPath id="directorate-shield">
                  <path d="M248 89 Q605 -37 963 89 Q991 202 1080 248
                    C1072 460 1051 695 996 832 Q917 1039 611 1150
                    Q289 1030 221 831 C164 665 147 452 138 247 Q225 199 248 89Z" />
                </clipPath>
              </defs>
              <image href="/digital-directorate.jpeg" width="1254" height="1254" clipPath="url(#directorate-shield)" />
            </svg>
          </span>
          <span><small>{translate("Разработано")}</small><strong>{translate("Управление цифровизации ГПС КР")}</strong></span>
        </div>
      </header>
      <div className="project-tools"><AboutProject />{languageControl}{accountControls}</div>
      <div className="content">
        {error && !draft && !exportOpen && !restoreNode && !deleting && <div className="alert"><span>{error}</span><button onClick={() => setError('')}><X size={16} /></button></div>}
        {notice && <div className="toast">{notice}</div>}
        {expiryNoticeOpen && expiringItems.length > 0 && <aside className="expiry-notification" role="alert" aria-live="assertive"><div className="expiry-notification-head"><span className="expiry-bell"><BellRing size={18} /></span><div><b>{translate("Заканчивается срок действия")}</b><small>{expiringItems.length} {expiringItems.length === 1 ? translate("объект требует") : translate("объектов требуют")} {translate("внимания")}</small></div><button aria-label={translate("Закрыть уведомление")} onClick={() => setExpiryNoticeOpen(false)}><X size={16} /></button></div><div className="expiry-notification-list">{expiringItems.slice(0, 5).map(({ node }) => <button key={node.id} onClick={() => openExpiringNode(node.id)}><span>{node.kind === 'folder' ? <Folder size={14} /> : <FileText size={14} />}</span><b>{node.title}</b><time>{formatDate(node.expiry_date)}</time></button>)}{expiringItems.length > 5 && <small className="expiry-more">{translate("И ещё:")} {expiringItems.length - 5}</small>}</div></aside>}
        <div className="workspace">
          <section className="tree-panel" onPointerMove={lightPanel}>
            <div className="panel-title"><div><h2>{catalogMode === 'archive' ? translate("Архив документов") : translate("Каталог руководящих указаний")}</h2><span>{currentAll.length} {translate("элементов")}</span></div><div className="panel-actions">{canEdit && <button className="export-book-button" title={translate("Скачать выбранный документ в PDF")} disabled={!exportDocuments.length} onClick={openExport}><Download size={15} />PDF</button>}{canEdit && catalogMode === 'active' && <FolderImport folders={all.filter(({ node }) => node.kind === 'folder')} destination={active?.kind === 'folder' ? active.id : active?.parent ?? null} onFinish={finishImport} />}{canEdit && catalogMode === 'active' && <button className="icon-button" title={translate("Создать раздел верхнего уровня")} onClick={() => startCreate('folder')}><Plus size={18} /></button>}</div></div>
            {canEdit && <div className="catalog-tabs" data-mode={catalogMode}><button className={catalogMode === 'active' ? 'active' : ''} onClick={() => switchCatalog('active')}><Folder size={14} />{translate("Каталог")} <span>{all.length}</span></button><button className={catalogMode === 'archive' ? 'active archive' : 'archive'} onClick={() => switchCatalog('archive')}><BookOpen size={14} />{translate("Архив")} <span>{archivedAll.length}</span></button></div>}
            <label className="search"><Search size={16} /><input aria-label={translate("Поиск по каталогу")} value={search} onChange={e => setSearch(e.target.value)} placeholder={translate("Название папки, номер или дата")} />{search && <button aria-label={translate("Очистить поиск")} onClick={() => setSearch('')}><X size={14} /></button>}</label>
            <div className="search-help">{translate("Ищет по названию папки и документа, номеру и дате.")}</div>
            {isSearching && <div className="search-count">{matchingCount ? `${translate('Найдено')}: ${matchingCount}` : translate("Совпадений нет")}</div>}
            <div className="tree-scroll" key={catalogMode}>{loading ? <CatalogSkeleton /> : <Tree nodes={visibleTree} selected={selected} expanded={expanded} searching={isSearching} archived={catalogMode === 'archive'} onToggle={toggle} onSelect={setSelected} onCreate={canEdit ? startCreate : undefined} />}</div>
            <div className="tree-footer"><span className="legend-folder" />{translate("Раздел")}<span className="legend-doc" />{translate("Документ")}</div>
          </section>
          <section className="detail-panel" onPointerMove={lightPanel}>
            {loading ? <CatalogSkeleton /> : active ? <><div key={active.id} className={`detail-header ${isExpiringSoon(active) ? 'expiry-blink' : ''}`}><div className="detail-icon">{active.kind === 'folder' ? <Folder size={22} /> : <FileText size={22} />}</div><div className="detail-title"><span className="eyebrow">{active.is_archived ? translate("АРХИВ") : active.kind === 'folder' ? translate("ПАПКА") : translate("РУКОВОДЯЩИЙ ДОКУМЕНТ")}</span><h2>{active.title}</h2></div>{canEdit && (active.is_archived ? <div className="detail-actions"><button className="button restore-button" onClick={() => startRestore(active)}><RotateCcw size={15} />{translate("Вернуть")}</button></div> : <div className="detail-actions"><button className="button secondary" onClick={() => startEdit(active)}><Pencil size={15} />{translate("Изменить")}</button><button className="button danger-ghost" title={translate("Удалить")} onClick={() => { setError(''); setDeleting(active) }}><Trash2 size={16} /></button></div>)}</div>
              <div className="detail-body" key={`body-${active.id}`}>{isExpiringSoon(active) && <div className="expiry-warning">{translate("Срок действия заканчивается")} {formatDate(active.expiry_date)}</div>}{active.is_archived && <div className="archive-notice">{translate("Элемент автоматически перемещён в архив")}{active.archived_at ? ` ${new Date(active.archived_at).toLocaleDateString(locale())}` : ''}</div>}{active.kind === 'folder' && <div className="folder-summary"><Folder size={18} /><span>{translate("В разделе")} <b>{active.children.length}</b> {translate("элементов")}</span>{canEdit && !active.is_archived && <div className="folder-actions"><button onClick={() => startCreate('folder', active.id)}><Plus size={14} />{translate("Подраздел")}</button><button onClick={() => startCreate('document', active.id)}><Plus size={14} />{translate("Документ")}</button></div>}</div>}
                {active.kind === 'document' ? <><div className="metadata"><div><span>{translate("Номер документа")}</span><b>{active.document_number || translate("Не указан")}</b></div><div><span>{translate("Дата документа")}</span><b>{formatDate(active.document_date) || translate("Не указана")}</b></div><div><span>{translate("Срок действия")}</span><b>{expiryText(active)}</b></div></div><article className="document-page">
                  <h3>{translate("Содержание")}</h3>
                  {active.attachment && <DocumentAttachment key={active.attachment} url={active.attachment} nodeId={active.id} guest={!canEdit} />}
                  {active.content ? <RichContent value={active.content} /> : !active.attachment && <p className="muted">{translate("Содержание документа пока не добавлено.")}</p>}
                </article></> : canEdit && <><div className="metadata folder-metadata"><div><span>{translate("Срок действия")}</span><b>{expiryText(active)}</b></div></div><div className="description"><span className="field-caption">{translate("ОПИСАНИЕ")}</span><p>{active.description || translate("Описание не добавлено.")}</p></div></>}
                {canEdit && <div className="timestamps"><span>{translate("Создан")} {new Date(active.created_at).toLocaleDateString(locale())}</span><span>{translate("Обновлён")} {new Date(active.updated_at).toLocaleDateString(locale())}</span>{active.archived_at && <span>{translate("Архивирован")} {new Date(active.archived_at).toLocaleDateString(locale())}</span>}</div>}
              </div>
              {active.kind === 'folder' && active.children.length > 0 && <div className="children-section"><div className="children-heading">{translate("Содержимое папки")} <span>{active.children.length}</span></div>{active.children.map(child => <button key={child.id} className="child-row" onClick={() => setSelected(child.id)}><span className={`child-icon ${child.kind}`}>{child.kind === 'folder' ? <Folder size={16} /> : <FileText size={16} />}</span><span className="child-name">{child.title}<small>{child.kind === 'folder' ? translate("Папка") : child.document_number || translate("Документ")}</small></span><ChevronRight size={16} /></button>)}</div>}
            </> : <div className="welcome" key={catalogMode}><CatalogBook /><h2>{guest && !all.length ? translate("Нет открытых документов") : translate("Выберите элемент каталога")}</h2><p>{guest && !all.length ? translate("Здесь появятся документы, доступные без входа.") : <>{translate("Нажмите на папку или документ слева, чтобы посмотреть сведения.")}</>}</p>{canEdit && <div className="welcome-hint"><span>+</span> {translate("Создавайте папки и документы прямо из дерева")}</div>}</div>}
          </section>
        </div>
      </div>
    </main>
    <Modal onDismiss={() => setDraft(null)}>{canEdit && draft && <form className={draft.kind === 'document' ? 'modal document-editor' : 'modal'} onSubmit={saveDraft}><div className="modal-head"><div>{draft.id && <span className="eyebrow">{translate("РЕДАКТИРОВАНИЕ")}</span>}<h2>{draft.id ? <Pencil /> : draft.kind === 'folder' ? <Folder /> : <FileText />}{draft.id ? translate("Изменить элемент") : draft.kind === 'folder' ? translate("Добавить раздел") : translate("Добавить документ")}</h2></div><button type="button" className="icon-button" aria-label={translate("Закрыть")} onClick={() => setDraft(null)}><X size={18} /></button></div>
      <div className="form-body">
        <label className="form-field">{draft.kind === 'document' ? translate("Имя документа") : translate("Название")}<span className="required">*</span><input required data-initial-focus maxLength={255} value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} placeholder={draft.kind === 'document' ? translate("Введите имя документа") : translate("Введите название")} /></label>
        <label className="form-field"><span className="expiry-toggle">{translate("Указать срок действия")}<input type="checkbox" role="switch" checked={!!draft.has_expiry} onChange={e => setDraft({ ...draft, has_expiry: e.target.checked })} /></span></label>
        <label className="form-field">
          <span className="expiry-toggle">{translate("Показывать без входа")}<input type="checkbox" role="switch" checked={draft.is_public} onChange={e => setDraft({ ...draft, is_public: e.target.checked, is_attachment_public: e.target.checked ? draft.is_attachment_public : false })} /></span>
          <small>{draft.kind === 'folder' ? translate("Видны только открытые вложенные элементы. Все родительские папки тоже должны быть открыты.") : translate("Гостям будут видны название, текст, номер, дата и срок действия.")}</small>
        </label>
        {draft.has_expiry && <label className={`form-field ${draft.expiry_date && draft.expiry_date < tomorrowIso ? 'has-error' : ''}`}>{translate("Действует до")}<input type="date" required min={tomorrowIso} value={draft.expiry_date ?? ""} onChange={e => setDraft({ ...draft, expiry_date: e.target.value })} />{draft.expiry_date && draft.expiry_date < tomorrowIso && <small className="form-error">{translate("Нельзя указывать сегодняшнюю или предыдущую дату. Выберите последующую дату.")}</small>}</label>}
        {draft.kind === 'document' && <div className="form-grid"><label className="form-field">{translate("Номер документа")}<input value={draft.document_number} onChange={e => setDraft({ ...draft, document_number: e.target.value })} placeholder={translate("Например, ПР-01")} /></label><label className="form-field">{translate("Дата документа")}<input type="date" value={draft.document_date ?? ''} onChange={e => setDraft({ ...draft, document_date: e.target.value })} /></label></div>}
        {draft.kind === 'document' && <><div className="form-field document-content-field"><span>{translate("Содержание")}</span><RichTextEditor value={draft.content} onChange={content => setDraft({ ...draft, content })} /></div><label className="form-field attachment-field">{translate("Прикрепить файл")}<input type="file" onChange={e => setDraft({ ...draft, attachment: e.target.files?.[0] ?? null, is_attachment_public: false })} /><small>{draft.attachment?.name || (draft.existingAttachment ? decodeURIComponent(draft.existingAttachment.split('/').pop() || '') : translate("Файл любого формата"))}</small></label>{draft.is_public && <label className="form-field"><span className="expiry-toggle">{translate("Показывать вложение без входа")}<input type="checkbox" role="switch" checked={draft.is_attachment_public} disabled={!previewable.test(draft.attachment?.name || draft.existingAttachment || "")} onChange={e => setDraft({ ...draft, is_attachment_public: e.target.checked })} /></span><small>{translate((draft.attachment || draft.existingAttachment) && !previewable.test(draft.attachment?.name || draft.existingAttachment || "") ? "Этот формат доступен только администратору." : "Включайте только для открытых образцов без персональных и служебных данных.")}</small></label>}</>}
        <label className="form-field">{draft.id ? translate("Родительская папка") : translate("Иерархия")}<select value={draft.parent ?? ''} onChange={e => setDraft({ ...draft, parent: e.target.value ? Number(e.target.value) : null })}><option value="">{translate("Корень каталога")}</option>{all.filter(({ node }) => node.kind === 'folder' && node.id !== draft.id && !(draft.id && isInside(node, draft.id))).map(({ node, depth }) => <option key={node.id} value={node.id}>{'　'.repeat(depth)}{node.title}</option>)}</select>{draft.id && <small>{translate("Выберите раздел, в который переместить элемент")}</small>}</label>
        {draft.kind === 'folder' && <label className="form-field">{translate("Описание")}<textarea rows={4} value={draft.description} onChange={e => setDraft({ ...draft, description: e.target.value })} placeholder={translate("Краткое описание или примечание")} /></label>}</div>
      {error && <div role="alert">{error}</div>}<div className="modal-foot"><button type="button" className="button secondary" onClick={() => setDraft(null)}>{translate("Отмена")}</button><button type="submit" className="button primary" disabled={busy}>{busy && <LoaderCircle size={15} className="spin" />}{draft.id ? translate("Сохранить") : translate("Создать")}</button></div>
    </form>}</Modal>
    <Modal onDismiss={() => !exporting && setExportOpen(false)}>{canEdit && exportOpen && <form className="modal export-modal" onSubmit={async event => { event.preventDefault(); if (!exportDocumentId) return; setExporting(true); try { await exportPdf(currentTree, exportDocumentId); setExportOpen(false) } catch (error) { setError(error instanceof Error ? error.message : translate("Не удалось создать PDF")) } finally { setExporting(false) } }}><div className="modal-head"><div><span className="eyebrow">{translate("ЭКСПОРТ В PDF")}</span><h2><Download />{translate("Выберите документ")}</h2></div><button type="button" className="icon-button" aria-label={translate("Закрыть")} disabled={exporting} onClick={() => setExportOpen(false)}><X size={18} /></button></div><div className="form-body"><label className="form-field">{translate("Документ")}<select required disabled={exporting} value={exportDocumentId ?? ''} onChange={event => setExportDocumentId(Number(event.target.value))}><option value="" disabled>{translate("Выберите документ")}</option>{exportDocuments.map(item => <option key={item.node.id} value={item.node.id}>{item.number} — {item.node.title}</option>)}</select></label>{exportSelection && <div className="export-context"><span>{translate("К чему относится")}</span><b>{exportPath.slice(0, -1).map(node => node.title).join(' → ') || translate("Корень каталога")}</b><small>{translate("Иерархический номер:")} {exportSelection.number}</small></div>}</div>{error && <div role="alert">{error}</div>}<div className="modal-foot"><button type="button" className="button secondary" disabled={exporting} onClick={() => setExportOpen(false)}>{translate("Отмена")}</button><button type="submit" className="button primary" disabled={!exportDocumentId || exporting}>{exporting ? <LoaderCircle size={15} className="spin" /> : <Download size={15} />}{exporting ? translate("Создание PDF…") : translate("Скачать PDF")}</button></div></form>}</Modal>
    <Modal onDismiss={() => !restoring && setRestoreNode(null)}>{canEdit && restoreNode && <form className="modal restore-modal" onSubmit={restoreArchived}><div className="modal-head"><div><span className="eyebrow">{translate("ВОЗВРАТ ИЗ АРХИВА")}</span><h2><RotateCcw />{translate("Вернуть «")}{restoreNode.title}»</h2></div><button type="button" className="icon-button" aria-label={translate("Закрыть")} disabled={restoring} onClick={() => setRestoreNode(null)}><X size={18} /></button></div><div className="form-body"><label className="form-field">{translate("Вернуть в")}<select disabled={restoring} value={restoreParent ?? ''} onChange={event => setRestoreParent(event.target.value ? Number(event.target.value) : null)}><option value="">{translate("Корень каталога")}</option>{all.filter(({ node }) => node.kind === 'folder').map(({ node, depth }) => <option key={node.id} value={node.id}>{'　'.repeat(depth)}{node.title}</option>)}</select><small>{translate("Выберите действующий раздел, в который нужно вернуть элемент.")}</small></label><div className="restore-info"><RotateCcw size={17} /><span>{restoreNode.kind === 'folder' ? translate("Папка будет возвращена вместе со всем архивным содержимым.") : translate("Документ будет возвращён в выбранный раздел.")}<small>{translate("Просроченный срок будет сброшен. Новый срок можно установить после восстановления.")}</small></span></div></div>{error && <div role="alert">{error}</div>}<div className="modal-foot"><button type="button" className="button secondary" disabled={restoring} onClick={() => setRestoreNode(null)}>{translate("Отмена")}</button><button type="submit" className="button restore-button" disabled={restoring}>{restoring ? <LoaderCircle size={15} className="spin" /> : <RotateCcw size={15} />}{restoring ? translate("Возвращаю…") : translate("Вернуть")}</button></div></form>}</Modal>
    <Modal onDismiss={() => !busy && setDeleting(null)}>
      {canEdit && deleting && <section className="modal">
        <div className="modal-head"><h2><Trash2 />{translate("Удалить элемент?")}</h2></div>
        <p className="delete-copy">{translate("Удалить «")}{deleting.title}»{deleting.kind === 'folder' && deleting.children.length > 0 ? (' ' + translate("и всё её содержимое")) : ''}?</p>
        {error && <div role="alert">{error}</div>}<div className="modal-foot">
          <button className="button secondary" disabled={busy} onClick={() => setDeleting(null)}>{translate("Отмена")}</button>
          <button className="button destructive" disabled={busy} onClick={() => deleteNode(deleting)}>{busy && <LoaderCircle className="spin" size={16} />}{translate("Удалить")}</button>
        </div>
      </section>}
    </Modal>
  </div>
}

const richTextTags = new Set(['P', 'DIV', 'BR', 'UL', 'OL', 'LI'])
const textAlignments = new Set(['left', 'center', 'right'])

function escapeHtml(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function sanitizeRichText(value: string) {
  if (!value || typeof document === 'undefined') return value
  const template = document.createElement('template')
  template.innerHTML = value
  const elements = Array.from(template.content.querySelectorAll('*')).reverse()
  elements.forEach(element => {
    if (!richTextTags.has(element.tagName)) {
      element.replaceWith(...Array.from(element.childNodes))
      return
    }
    const alignment = element instanceof HTMLElement ? element.style.textAlign : ''
    Array.from(element.attributes).forEach(attribute => element.removeAttribute(attribute.name))
    if (element instanceof HTMLElement && textAlignments.has(alignment)) element.style.textAlign = alignment
  })
  return template.innerHTML
}

function richTextHtml(value: string) {
  value = value.replace(/&(?:amp;)*(?:nbsp|#160|#xa0);/gi, ' ')
  if (/<\/?(?:p|div|br|ul|ol|li)\b/i.test(value)) return sanitizeRichText(value)
  return value.split('\n').map(line => line ? `<p>${escapeHtml(line)}</p>` : '<p><br></p>').join('')
}

type NumberedNode = { node: DocNode; number: string; depth: number }

function numberTree(nodes: DocNode[], prefix: number[] = []): NumberedNode[] {
  return nodes.flatMap((node, index) => {
    const path = [...prefix, index + 1]
    return [{ node, number: path.join('.'), depth: path.length - 1 }, ...numberTree(node.children ?? [], path)]
  })
}

function findNodePath(nodes: DocNode[], targetId: number, path: DocNode[] = []): DocNode[] | null {
  for (const node of nodes) {
    const nextPath = [...path, node]
    if (node.id === targetId) return nextPath
    const childPath = findNodePath(node.children ?? [], targetId, nextPath)
    if (childPath) return childPath
  }
  return null
}

function richTextToPdf(value: string): any[] {
  const template = document.createElement('template')
  template.innerHTML = richTextHtml(value)
  return Array.from(template.content.children).map(element => {
    const alignment = element instanceof HTMLElement && textAlignments.has(element.style.textAlign) ? element.style.textAlign : 'left'
    if (element.tagName === 'UL' || element.tagName === 'OL') {
      const items = Array.from(element.children).map(item => item.textContent?.trim() || '')
      return { [element.tagName === 'UL' ? 'ul' : 'ol']: items, alignment, fontSize: 14, lineHeight: 1, margin: [0, 1, 0, 3] }
    }
    return { text: element.textContent || ' ', alignment, fontSize: 14, margin: [0, 0, 0, 3], lineHeight: 1 }
  })
}

async function fileToBase64(url: string) {
  const response = await fetch(url)
  if (!response.ok) throw new Error(translate("Не удалось загрузить шрифт PDF"))
  const bytes = new Uint8Array(await response.arrayBuffer())
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 32768) binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768))
  return btoa(binary)
}

async function imageToDataUrl(url: string) {
  const response = await fetch(new URL(url, window.location.origin).href)
  if (!response.ok) throw new Error(translate("Не удалось загрузить изображение для PDF"))
  const blob = await response.blob()
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error(translate("Не удалось обработать изображение для PDF")))
    reader.readAsDataURL(blob)
  })
}

async function exportPdf(nodes: DocNode[], documentId: number) {
  const [{ default: pdfMake }, times, timesBold, timesItalic, timesBoldItalic] = await Promise.all([
    import('pdfmake/build/pdfmake'),
    fileToBase64('/fonts/times.ttf'),
    fileToBase64('/fonts/timesbd.ttf'),
    fileToBase64('/fonts/timesi.ttf'),
    fileToBase64('/fonts/timesbi.ttf'),
  ])
  pdfMake.addVirtualFileSystem({ 'times.ttf': times, 'timesbd.ttf': timesBold, 'timesi.ttf': timesItalic, 'timesbi.ttf': timesBoldItalic })
  pdfMake.addFonts({ TimesNewRoman: { normal: 'times.ttf', bold: 'timesbd.ttf', italics: 'timesi.ttf', bolditalics: 'timesbi.ttf' } })
  const allItems = numberTree(nodes)
  const selectedItem = allItems.find(item => item.node.id === documentId && item.node.kind === 'document')
  const path = findNodePath(nodes, documentId)
  if (!selectedItem || !path) throw new Error(translate("Выбранный документ не найден"))
  const node = selectedItem.node
  const parentPath = path.slice(0, -1)
  const hierarchy = parentPath.map(item => item.title).join(' → ') || translate("Корень каталога")
  let emblem: string | null = null
  let attachment: string | null = null
  try { emblem = await imageToDataUrl('/gps-emblem-transparent.png') } catch { emblem = null }
  if (node.attachment && /\.(png|jpe?g|webp|bmp)(\?|$)/i.test(node.attachment)) {
    try { attachment = await imageToDataUrl(node.attachment) } catch { attachment = null }
  }

  const toc = path.map((item, index) => {
    const numbered = allItems.find(entry => entry.node.id === item.id)
    return { columns: [{ text: numbered?.number || '', width: 42, bold: true }, { text: item.title, bold: item.kind === 'document' }], fontSize: 14, margin: [index * 12, 0, 0, 2] }
  })
  const contentBlocks = node.content ? richTextToPdf(node.content) : [{ text: translate("Содержание документа не добавлено."), italics: true, color: '#777777' }]
  const definition: any = {
    pageSize: 'A4',
    pageMargins: [34, 28, 34, 30],
    info: { title: node.title, subject: hierarchy, creator: translate("Книга руководящих указаний пограничного контроля") },
    defaultStyle: { font: 'TimesNewRoman', fontSize: 14, lineHeight: 1, color: '#111111' },
    content: [
      ...(emblem ? [{ image: emblem, width: 85, height: 98, alignment: 'center', margin: [0, 145, 0, 28] }] : [{ text: '', margin: [0, 195, 0, 0] }]),
      { text: translate("КНИГА РУКОВОДЯЩИХ УКАЗАНИЙ\nПОГРАНИЧНОГО КОНТРОЛЯ"), alignment: 'center', bold: true, fontSize: 14, lineHeight: 1.15, margin: [35, 0, 35, 0], pageBreak: 'after' },
      { text: translate("ОГЛАВЛЕНИЕ"), alignment: 'center', bold: true, fontSize: 14, margin: [0, 0, 0, 5] },
      ...toc,
      { text: '', pageBreak: 'after' },
      { text: `ДОКУМЕНТ ${selectedItem.number}`, bold: true, fontSize: 14, margin: [0, 0, 0, 3] },
      { text: node.title, alignment: 'center', bold: true, fontSize: 14, margin: [0, 0, 0, 6] },
      { text: `${translate('Относится к')}: ${hierarchy}`, fontSize: 14, margin: [0, 0, 0, 4] },
      { table: { widths: ['*', '*', '*'], body: [[{ text: translate("Номер документа"), style: 'metaLabel' }, { text: translate("Дата документа"), style: 'metaLabel' }, { text: translate("Срок действия"), style: 'metaLabel' }], [{ text: node.document_number || translate("Не указан"), style: 'metaValue' }, { text: formatDate(node.document_date) || translate("Не указана"), style: 'metaValue' }, { text: expiryText(node) || translate("Бессрочно"), style: 'metaValue' }]] }, layout: { hLineColor: () => '#888888', vLineColor: () => '#888888', paddingLeft: () => 4, paddingRight: () => 4, paddingTop: () => 3, paddingBottom: () => 3 }, margin: [0, 0, 0, 7] },
      { text: translate("СОДЕРЖАНИЕ ДОКУМЕНТА"), bold: true, fontSize: 14, margin: [0, 0, 0, 4] },
      ...contentBlocks,
      ...(attachment ? [{ text: translate("ПРИЛОЖЕНИЕ"), bold: true, fontSize: 14, margin: [0, 6, 0, 4] }, { image: attachment, fit: [500, 180], alignment: 'center' }] : []),
    ],
    styles: { metaLabel: { fontSize: 14, bold: true }, metaValue: { fontSize: 14 } },
    footer: (currentPage: number, pageCount: number) => ({ text: `${currentPage} / ${pageCount}`, alignment: 'center', font: 'TimesNewRoman', fontSize: 10, margin: [0, 10, 0, 0] }),
  }
  const safeName = node.title.replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').trim() || 'document'
  await pdfMake.createPdf(definition).download(`${safeName}.pdf`)
}

/* Previous print-preview implementation retained only for migration reference.
function exportBook(nodes: DocNode[], documentId: number) {
  const allItems = numberTree(nodes)
  const selectedItem = allItems.find(item => item.node.id === documentId && item.node.kind === 'document')
  const selectedPath = findNodePath(nodes, documentId)
  if (!selectedItem || !selectedPath) return
  const includedIds = new Set(selectedPath.map(node => node.id))
  const items = allItems.filter(item => includedIds.has(item.node.id))
  const printWindow = window.open('', '_blank')
  if (!printWindow) {
    window.alert('Браузер заблокировал окно экспорта. Разрешите всплывающие окна для этого сайта.')
    return
  }
  printWindow.opener = null
  const generatedAt = new Date().toLocaleDateString(locale())
  const logoUrl = `${window.location.origin}/gps-emblem.jpeg`
  const toc = items.map(({ node, number, depth }) => `<div class="toc-row ${node.kind} depth-${Math.min(depth, 5)}"><span class="toc-number">${number}</span><span class="toc-title"><small>${node.kind === 'document' ? 'Документ' : 'Раздел'}</small>${escapeHtml(node.title)}</span></div>`).join('')
  const chapters = items.map(({ node, number, depth }) => {
    const description = node.description ? `<p class="description">${escapeHtml(node.description)}</p>` : ''
    if (node.kind === 'folder') return `<section class="chapter-heading depth-${Math.min(depth, 5)} ${depth === 0 ? 'root-section' : ''}"><div class="chapter-label">Раздел ${number}</div><h2>${escapeHtml(node.title)}</h2><div class="chapter-rule"></div>${description}</section>`
    const metadata = `<div class="document-metadata"><div><span>Номер документа</span><b>${escapeHtml(node.document_number || 'Не указан')}</b></div><div><span>Дата документа</span><b>${escapeHtml(formatDate(node.document_date) || 'Не указана')}</b></div><div><span>Срок действия</span><b>${escapeHtml(expiryText(node) || 'Бессрочно')}</b></div></div>`
    const content = node.content ? `<div class="document-content">${richTextHtml(node.content)}</div>` : '<p class="empty-content">Содержание документа не добавлено.</p>'
    const attachmentUrl = node.attachment && /\.(png|jpe?g|gif|webp|bmp)(\?|$)/i.test(node.attachment) ? new URL(node.attachment, window.location.origin).href : null
    const attachment = attachmentUrl ? `<figure><img src="${escapeHtml(attachmentUrl)}" alt="Приложение к документу"><figcaption>Приложение</figcaption></figure>` : ''
    return `<article class="document-sheet"><header class="document-header"><div class="document-label">Документ ${number}</div><h2>${escapeHtml(node.title)}</h2></header>${metadata}<section class="document-body"><h3>Содержание документа</h3>${content}</section>${attachment}</article>`
  }).join('')

  printWindow.document.open()
  printWindow.document.write(`<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>${escapeHtml(selectedItem.node.title)}</title><style>
    @page{size:A4;margin:20mm 18mm 22mm}*{box-sizing:border-box}body{margin:0;color:#171717;background:#fff;font:12pt/1.55 Georgia,'Times New Roman',serif}.cover{height:250mm;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;page-break-after:always}.cover img{width:90px;height:105px;object-fit:contain;margin-bottom:30px}.cover h1{max-width:150mm;margin:0;font:700 22pt/1.45 Arial,sans-serif;text-transform:uppercase}.cover p{margin-top:38mm;font-size:11pt}.contents{page-break-after:always}.contents h1{font:700 20pt Arial,sans-serif;text-align:center;margin:0 0 15mm}.toc-row{display:flex;align-items:flex-end;gap:8px;border-bottom:1px dotted #aaa;padding:5px 0;font-size:11pt}.toc-row.document{font-weight:600}.toc-number{font-weight:700;min-width:18mm;color:#274b39}.toc-title{display:flex;flex-direction:column;line-height:1.25}.toc-title small{font:7.5pt Arial,sans-serif;text-transform:uppercase;letter-spacing:.7px;color:#788078;margin-bottom:1px}.toc-row.depth-1{padding-left:8mm}.toc-row.depth-2{padding-left:16mm}.toc-row.depth-3{padding-left:24mm}.toc-row.depth-4,.toc-row.depth-5{padding-left:32mm}.chapter-heading{break-inside:avoid;margin:0 0 10mm;padding-top:4mm}.chapter-heading.root-section:not(:first-child){break-before:page}.chapter-label,.document-label{font:700 9pt Arial,sans-serif;text-transform:uppercase;letter-spacing:1px;color:#356248}.chapter-heading h2{font:700 18pt/1.35 Arial,sans-serif;margin:3mm 0}.chapter-heading.depth-1 h2{font-size:15pt}.chapter-heading.depth-2 h2,.chapter-heading.depth-3 h2,.chapter-heading.depth-4 h2,.chapter-heading.depth-5 h2{font-size:13.5pt}.chapter-rule{height:2px;background:#356248;width:35mm;margin-bottom:4mm}.description{white-space:pre-wrap;color:#444}.document-sheet{break-before:page}.document-header{padding:0 0 7mm;border-bottom:2px solid #356248}.document-header h2{font:700 19pt/1.35 Arial,sans-serif;margin:3mm 0 0}.document-metadata{display:grid;grid-template-columns:repeat(3,1fr);gap:5mm;padding:5mm 0;border-bottom:1px solid #b9c6bd;font-family:Arial,sans-serif}.document-metadata span,.document-metadata b{display:block}.document-metadata span{font-size:8pt;text-transform:uppercase;letter-spacing:.4px;color:#707970;margin-bottom:2mm}.document-metadata b{font-size:10pt}.document-body{margin-top:8mm}.document-body>h3{font:700 12pt Arial,sans-serif;margin:0 0 5mm;color:#356248;text-transform:uppercase;letter-spacing:.5px}.document-content{text-align:justify}.document-content p{margin:0 0 3mm}.document-content ul,.document-content ol{padding-left:8mm}.document-content li{margin:1.5mm 0}.empty-content{color:#777;font-style:italic}figure{margin:8mm 0;text-align:center;break-inside:avoid}figure img{max-width:100%;max-height:190mm}figcaption{font-size:9pt;color:#666;margin-top:2mm}@media screen{body{max-width:210mm;margin:0 auto;padding:12mm;box-shadow:0 0 20px #0002}.cover{height:260mm}}@media print{body{print-color-adjust:exact}.cover{height:250mm}}
  </style></head><body><section class="cover"><img src="${logoUrl}" alt="Эмблема"><h1>${escapeHtml(selectedItem.node.title)}</h1><p>Книга руководящих указаний пограничного контроля<br>Сформировано: ${generatedAt}</p></section><section class="contents"><h1>Оглавление</h1>${toc}</section><main>${chapters}</main><script>window.addEventListener('load',()=>setTimeout(()=>window.print(),300))<\/script></body></html>`)
  printWindow.document.close()
}
*/

function RichContent({ value }: { value: string }) {
  return <div className="rich-content" dangerouslySetInnerHTML={{ __html: richTextHtml(value) }} />
}

function RichTextEditor({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const editorRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (editorRef.current && editorRef.current.innerHTML !== value) editorRef.current.innerHTML = richTextHtml(value)
  }, [value])

  const runCommand = (command: 'insertUnorderedList' | 'insertOrderedList' | 'justifyLeft' | 'justifyCenter' | 'justifyRight') => {
    editorRef.current?.focus()
    document.execCommand(command)
    if (editorRef.current) onChange(editorRef.current.innerHTML)
  }

  const tools = [
    { command: 'insertUnorderedList' as const, title: translate("Маркированный список"), icon: <List size={16} /> },
    { command: 'insertOrderedList' as const, title: translate("Нумерованный список"), icon: <ListOrdered size={16} /> },
    { command: 'justifyLeft' as const, title: translate("Выровнять слева"), icon: <AlignLeft size={16} /> },
    { command: 'justifyCenter' as const, title: translate("Выровнять по центру"), icon: <AlignCenter size={16} /> },
    { command: 'justifyRight' as const, title: translate("Выровнять справа"), icon: <AlignRight size={16} /> },
  ]

  return <div className="rich-editor">
    <div className="rich-toolbar" role="toolbar" aria-label={translate("Форматирование содержания")}>
      {tools.map(tool => <button key={tool.command} type="button" title={tool.title} aria-label={tool.title} onMouseDown={event => event.preventDefault()} onClick={() => runCommand(tool.command)}>{tool.icon}</button>)}
    </div>
    <div
      ref={editorRef}
      className="rich-editor-area"
      contentEditable
      suppressContentEditableWarning
      role="textbox"
      aria-multiline="true"
      data-placeholder={translate("Введите содержание документа")}
      onInput={event => onChange(event.currentTarget.innerHTML)}
      onPaste={event => {
        event.preventDefault()
        document.execCommand('insertText', false, event.clipboardData.getData('text/plain'))
      }}
    />
  </div>
}

function isInside(node: DocNode, id: number): boolean { return node.id === id || node.children.some(child => isInside(child, id)) }

const previewable = /\.(pdf|docx|xlsx|png|jpe?g|gif|webp|bmp)$/i
const textFile = /\.(txt|csv|tsv|md|log|json|xml|yaml|yml|ini|html?|css|js|ts|py|sql)$/i

function TextPreview({ url }: { url: string }) {
  const [text, setText] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    async function read() {
      const response = await fetch(url, { signal: controller.signal, cache: 'no-store' })
      if (!response.ok || !response.body) throw new Error()
      const reader = response.body.getReader()
      const limit = 256 * 1024
      const bytes = new Uint8Array(limit)
      let length = 0
      let truncated = false
      try {
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          const chunk = value.subarray(0, limit - length)
          bytes.set(chunk, length)
          length += chunk.length
          if (value.length > chunk.length) { truncated = true; break }
        }
      } finally { await reader.cancel() }
      const encoding = bytes[0] === 255 && bytes[1] === 254 ? 'utf-16le' :
        bytes[0] === 254 && bytes[1] === 255 ? 'utf-16be' : 'utf-8'
      const data = bytes.subarray(0, length)
      let result = new TextDecoder(encoding).decode(data, { stream: truncated })
      if (encoding === 'utf-8' && result.includes('\uFFFD')) result = new TextDecoder('windows-1251').decode(data)
      if (!controller.signal.aborted) setText(result + (truncated ? '\n… ' + translate('Показано начало файла.') : ''))
    }
    read().catch(() => {
      if (!controller.signal.aborted) setText(translate('Не удалось показать вложение'))
    })
    return () => controller.abort()
  }, [url])
  return <pre className="office-preview" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{text || translate('Загружаю предпросмотр…')}</pre>
}

function DocumentAttachment({ url, nodeId, guest }: { url: string; nodeId: number; guest: boolean }) {
  const path = url.split(/[?#]/)[0]
  let name = path.split('/').pop() || translate("Вложение")
  try { name = decodeURIComponent(name) } catch { /* Keep the original file name. */ }
  return <>
    {guest ? <span className="attachment-link"><Paperclip size={16} />{name}</span> : <a className="attachment-link" href={url} download>
      <Paperclip size={16} />{name}<Download size={14} />
    </a>}
    {/\.(png|jpe?g|gif|webp|bmp)$/i.test(name) &&
      <div className="attachment-preview"><img src={url} alt={translate("Прикреплённое фото")} /></div>}
    {/\.pdf$/i.test(name) &&
      <div className="attachment-preview"><iframe className="pdf-preview" src={url} title={translate("Прикреплённый PDF")} /></div>}
    {!guest && !previewable.test(name) && (textFile.test(name)
      ? <TextPreview url={url} />
      : <small>{translate('Для просмотра скачайте оригинал файла.')}</small>)}
    {/\.(docx|xlsx)$/i.test(name) && <OfficePreview nodeId={nodeId} guest={guest} />}
  </>
}

function OfficePreview({ nodeId, guest }: { nodeId: number; guest: boolean }) {
  const [preview, setPreview] = useState<AttachmentPreview | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    api.attachmentPreview(nodeId, guest).then(data => { if (active) setPreview(data) }).catch(err => { if (active) setError(err instanceof Error ? err.message : translate("Не удалось показать вложение")) })
    return () => { active = false }
  }, [nodeId, guest])
  if (error) return <div className="office-preview-error">{error}</div>
  if (!preview) return <div className="office-preview-loading">{translate("Загружаю предпросмотр…")}</div>
  if (preview.format === 'word') return <div className="office-preview word-preview"><div className="attachment-caption">{translate("Прикреплённый файл · Word")}</div>{preview.paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)}{preview.tables.map((table, tableIndex) => <table key={tableIndex}><tbody>{table.map((row, rowIndex) => <tr key={rowIndex}>{row.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}</tr>)}</tbody></table>)}</div>
  return <div className="office-preview excel-preview"><div className="attachment-caption">{translate("Прикреплённый файл · Excel")}</div>{preview.sheets.map(sheet => <section key={sheet.name}><h4>{sheet.name}</h4><div className="excel-scroll"><table><tbody>{sheet.rows.map((row, rowIndex) => <tr key={rowIndex}>{row.map((cell, cellIndex) => <td key={cellIndex}>{String(cell ?? '')}</td>)}</tr>)}</tbody></table></div></section>)}</div>
}

function Tree({ nodes, selected, expanded, searching, archived, onToggle, onSelect, onCreate }: { nodes: DocNode[]; selected: number | null; expanded: Set<number>; searching: boolean; archived: boolean; onToggle: (id: number) => void; onSelect: (id: number) => void; onCreate?: (kind: NodeKind, parent: number | null) => void }) {
  if (!nodes.length) return <div className="search-empty">{translate("Ничего не найдено")}</div>
  return <div className="tree-list">{nodes.map(node => <div key={node.id}><div className={`tree-row ${selected === node.id ? 'selected' : ''} ${isExpiringSoon(node) ? 'expiry-blink' : ''} ${archived ? 'archived' : ''}`}><button className="tree-open" aria-label={node.kind === "folder" ? node.title : undefined} aria-expanded={node.kind === "folder" ? searching || expanded.has(node.id) : undefined} onClick={() => node.kind === 'folder' && onToggle(node.id)}>{node.kind === 'folder' ? (<ChevronRight size={15} className={searching || expanded.has(node.id) ? "expanded" : ""} />) : <span className="tree-spacer" />}</button><button className="tree-main" onClick={() => { onSelect(node.id); if (node.kind === 'folder' && !searching) onToggle(node.id) }}><span className={`node-icon ${node.kind}`}>{node.kind === 'folder' ? <Folder size={17} /> : <FileText size={16} />}</span><span className="node-title">{node.title}</span></button>{node.has_expiry && node.expiry_date && <span className="tree-expiry" title={translate("Срок действия")}>{translate("до")} {formatDate(node.expiry_date)}</span>}{node.kind === 'folder' && !archived && onCreate && <button className="add-child" title={translate("Создать вложенную папку или документ")} onClick={() => onCreate('folder', node.id)}><Plus size={15} /></button>}</div>{node.kind === 'folder' && node.children.length > 0 && <div className="tree-branch" aria-hidden={!searching && !expanded.has(node.id)}><div className="tree-children"><Tree nodes={node.children} selected={selected} expanded={expanded} searching={searching} archived={archived} onToggle={onToggle} onSelect={onSelect} onCreate={onCreate} /></div></div>}</div>)}</div>
}

export default App

