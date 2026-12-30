export type NodeKind = 'folder' | 'document'

export interface DocNode {
  id: number
  title: string
  kind: NodeKind
  parent: number | null
  description: string
  content: string
  attachment: string | null
  attachment_name?: string
  document_number: string
  document_date: string | null
  has_expiry: boolean
  expiry_date: string | null
  is_public: boolean
  is_attachment_public: boolean
  is_archived: boolean
  archived_at: string | null
  created_at: string
  updated_at: string
  children: DocNode[]
}

export type NodeInput = Pick<DocNode, 'title' | 'kind' | 'parent' | 'description' | 'content' | 'document_number' | 'document_date' | 'is_public' | 'is_attachment_public' | 'has_expiry' | 'expiry_date'> & { attachment?: File | null }

