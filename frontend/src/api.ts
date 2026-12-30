import { translate } from './i18n'
import type { DocNode, NodeInput } from './types'

const API = '/api'
let csrfToken = ''

export type Role = 'operator' | 'admin' | 'superadmin'
export type Account = { id: number; username: string; role: Role; active: boolean }
type Session = { user: Account | null; csrfToken: string }
export type AccountInput = Pick<Account, 'username' | 'active'> & {
  role: Exclude<Role, 'superadmin'>
  password?: string
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const isForm = init?.body instanceof FormData
  const headers = new Headers(init?.headers)
  if (init?.body && !isForm) headers.set('Content-Type', 'application/json')
  if (init?.method && csrfToken) headers.set('X-CSRFToken', csrfToken)
  const response = await fetch(`${API}${path}`, {
    ...init,
    headers,
  })
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    const message = body ? Object.values(body).flat().join(' ') : `${translate('Ошибка сервера')} (${response.status})`
    throw new Error(String(message))
  }
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}

async function session(init?: RequestInit) {
  const result = await request<Session>('/session/', init)
  csrfToken = result.csrfToken
  return result.user
}

export const auth = {
  current: () => session(),
  login: (username: string, password: string) =>
    session({ method: 'POST', body: JSON.stringify({ username, password }) }),
  logout: () => session({ method: 'DELETE' }),
  accounts: () => request<Account[]>('/accounts/'),
  saveAccount: (input: AccountInput, id?: number) =>
    request<Account>(id === undefined ? '/accounts/' : `/accounts/${id}/`, {
      method: id === undefined ? 'POST' : 'PATCH',
      body: JSON.stringify(input),
    }),
}

type PublicDocument = Pick<DocNode, 'id' | 'title' | 'content' | 'document_number' | 'document_date' | 'has_expiry' | 'expiry_date'> & { attachment?: string | null; attachment_name?: string }

type PublicNode = { parent_id: number | null } & (
  | (PublicDocument & { type: 'document'; children: [] })
  | { id: number; title: string; type: 'folder'; children: PublicNode[] }
)

function guestNode(node: PublicNode, parent: number | null): DocNode {
  if (node.parent_id !== parent || !Array.isArray(node.children) ||
      (node.type !== 'folder' && node.type !== 'document')) {
    throw new Error(translate('Ошибка загрузки каталога'))
  }
  const common = {
    id: node.id, title: node.title, parent, description: '', is_public: true,
    is_archived: false, archived_at: null, created_at: '', updated_at: '',
  }
  if (node.type === 'folder') {
    return {
      ...common, kind: node.type,
      content: '', document_number: '', document_date: null, has_expiry: false, expiry_date: null,
      attachment: null, is_attachment_public: false,
      children: node.children.map(child => guestNode(child, node.id)),
    }
  }
  return {
    ...common, kind: node.type, children: [], attachment: node.attachment ?? null, attachment_name: node.attachment_name,
    content: node.content, document_number: node.document_number, document_date: node.document_date,
    has_expiry: node.has_expiry, expiry_date: node.expiry_date, is_attachment_public: Boolean(node.attachment),
  }
}

export const api = {
  async publicDocuments(): Promise<DocNode[]> {
    const roots = await request<PublicNode[]>('/public-documents/', { cache: 'no-store' })
    return roots.map(node => guestNode(node, null))
  },
  tree: () => request<DocNode[]>('/nodes/tree/'),
  archiveTree: () => request<DocNode[]>('/nodes/archive-tree/'),
  importNode: (body: FormData) => request<DocNode>('/nodes/?folder_import=1', { method: 'POST', body }),
  create: (input: NodeInput | FormData) => request<DocNode>('/nodes/', { method: 'POST', body: input instanceof FormData ? input : JSON.stringify(input) }),
  update: (id: number, input: NodeInput | FormData) => request<DocNode>(`/nodes/${id}/`, { method: 'PATCH', body: input instanceof FormData ? input : JSON.stringify(input) }),
  remove: (id: number) => request<void>(`/nodes/${id}/`, { method: 'DELETE' }),
  restore: (id: number, parent: number | null) => request<DocNode>(`/nodes/${id}/restore/`, { method: 'POST', body: JSON.stringify({ parent }) }),
  export: (id: number, format: 'word' | 'excel') => fetch(`${API}/nodes/${id}/export/${format}/`),
  attachmentPreview: (id: number, guest = false) => request<AttachmentPreview>(`/${guest ? "public-documents" : "nodes"}/${id}/attachment-preview/`),
}

export type AttachmentPreview =
  | { format: 'word'; paragraphs: string[]; tables: string[][][] }
  | { format: 'excel'; sheets: { name: string; rows: unknown[][] }[] }

