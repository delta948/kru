import { useRef, useState } from 'react'
import { FolderUp, X } from 'lucide-react'
import { api } from './api'
import { translate as t } from './i18n'
import Modal from './Modal'
import type { DocNode } from './types'

type Entry = { file: File; dirs: string[] }
type Props = {
  folders: { node: DocNode; depth: number }[]
  destination: number | null
  onFinish: (root: number, parent: number | null, complete: boolean) => Promise<void>
}

function readFolder(files: File[]) {
  const entries: Entry[] = []
  const skipped: string[] = []
  for (const file of files) {
    const path = file.webkitRelativePath
    const dirs = path.split('/')
    const name = dirs.pop()
    if (!dirs.length || name !== file.name || dirs.some(d => !d || d === '..') ||
        (entries.length && dirs[0] !== entries[0].dirs[0])) {
      throw new Error(t('Выберите одну папку с файлами.'))
    }
    if (!file.size || dirs.some(d => d.startsWith('.')) || /^(\.|~\$)/.test(name) ||
        /^(thumbs\.db|desktop\.ini)$/i.test(name)) {
      skipped.push(path)
      continue
    }
    entries.push({ file, dirs })
  }
  return { entries, skipped }
}

export default function FolderImport({ folders, destination, onFinish }: Props) {
  const picker = useRef<HTMLInputElement>(null)
  const [batch, setBatch] = useState<ReturnType<typeof readFolder> | null>(null)
  const [parent, setParent] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(0)
  const created = useRef(new Map<string, number>())
  const root = batch?.entries[0]?.dirs[0]

  function choose(files: File[]) {
    if (!files.length) return
    created.current.clear()
    setDone(0)
    setError('')
    try {
      const next = readFolder(files)
      const selected = folders.find(({ node }) => node.id === destination)?.node
      // After a successful import the imported root becomes the selection.
      const sameRoot = selected && selected.title.normalize('NFC') === next.entries[0]?.dirs[0].trim().normalize('NFC')
      setParent(sameRoot ? selected.parent : destination)
      setBatch(next)
    }
    catch (e) {
      setBatch({ entries: [], skipped: [] })
      setError(String(e))
    }
  }

  async function finish(complete: boolean) {
    const id = root && created.current.get(root)
    if (id) await onFinish(id, parent, complete)
    setBatch(null)
  }

  async function upload() {
    if (!batch || !root || busy) return
    setBusy(true)
    setError('')
    let current = ''
    try {
      for (let i = done; i < batch.entries.length; i++) {
        const { file, dirs } = batch.entries[i]
        current = file.webkitRelativePath
        let target = parent
        let path = ''
        for (const title of dirs) {
          path = path ? path + '/' + title : title
          let id = created.current.get(path)
          if (id === undefined) {
            const data = new FormData()
            data.set('kind', 'folder')
            data.set('title', title)
            if (target !== null) data.set('parent', String(target))
            data.set('is_public', 'false')
            id = (await api.importNode(data)).id
            created.current.set(path, id)
          }
          target = id
        }
        const data = new FormData()
        data.set('kind', 'document')
        data.set('parent', String(target))
        data.set('title', file.name)
        data.set('attachment', file, file.name.normalize('NFC'))
        data.set('is_public', 'false')
        data.set('is_attachment_public', 'false')
        await api.importNode(data)
        setDone(i + 1)
      }
      await finish(true)
    } catch (e) {
      setError(current + ' — ' + (e instanceof Error ? e.message : t('Ошибка сервера')))
    } finally { setBusy(false) }
  }

  const dismiss = () => { if (!busy) void finish(false) }
  return <>
    <input hidden type="file" multiple ref={picker} {...{ webkitdirectory: '' }}
      onChange={e => { const files = Array.from(e.target.files ?? []); e.target.value = ''; choose(files) }} />
    <button type="button" className="icon-button" title={t('Импорт папки')} aria-label={t('Импорт папки')}
      onClick={() => picker.current?.click()}><FolderUp size={18} /></button>
    <Modal onDismiss={dismiss}>{batch && <form className="modal" onSubmit={e => { e.preventDefault(); void upload() }}>
      <div className="modal-head"><h2><FolderUp />{t('Импорт папки')}</h2>
        <button type="button" className="icon-button" aria-label={t('Закрыть')} disabled={busy} onClick={dismiss}><X size={18} /></button>
      </div>
      <div className="form-body" style={{ overflowWrap: 'anywhere' }}>
        {root && <>
          <strong>{root}</strong>
          <label className="form-field">{t('Родительская папка')}
            <select value={parent ?? ''} disabled={busy || !!created.current.size} onChange={e => setParent(Number(e.target.value) || null)}>
              <option value="">{t('Корень каталога')}</option>
              {folders.map(({ node, depth }) => <option key={node.id} value={node.id}>{'　'.repeat(depth)}{node.title}</option>)}
            </select>
          </label>
          <small>{t('Файлы и подпапки будут добавлены без публикации.')}</small>
          <span role="status">{t('Загружено файлов')} {done} / {batch.entries.length}</span>
          {(busy || done > 0) && <progress style={{ width: '100%' }} value={done} max={batch.entries.length} />}
        </>}
        {!root && <span>{t('Нет непустых файлов для импорта.')}</span>}
        {!!batch.skipped.length && <details><summary>{t('Пропущено файлов')} ({batch.skipped.length})</summary>
          {batch.skipped.map(path => <small key={path} style={{ display: 'block' }}>{path}</small>)}
        </details>}
        {error && <div role="alert">{error} {created.current.size > 0 && t('При закрытии загруженные материалы сохранятся.')}</div>}
      </div>
      <div className="modal-foot">
        <button type="button" className="button secondary" disabled={busy} onClick={dismiss}>{t('Закрыть')}</button>
        <button type="submit" className="button primary" disabled={!root || busy}>{t(error ? 'Повторить' : 'Импортировать')}</button>
      </div>
    </form>}</Modal>
  </>
}
