import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

export default function Modal({ children, onDismiss, className = '' }: {
  children: ReactNode
  onDismiss?: () => void
  className?: string
}) {
  const titleId = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const [last, setLast] = useState<ReactNode>(null)
  useLayoutEffect(() => {
    const panel = dialog.current
    if (!panel) return
    panel.inert = !children
    if (children) {
      const heading = panel.querySelector('h2')
      if (heading) {
        heading.id ||= titleId
        panel.setAttribute('aria-labelledby', heading.id)
      }
      setLast(children)
      if (!panel.open) {
        panel.showModal()
        panel.querySelector<HTMLInputElement>('input[data-initial-focus]')?.focus()
      }
      return
    }
    if (!panel.open) return
    const timer = window.setTimeout(() => {
      panel.close()
      setLast(null)
    }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 160)
    return () => clearTimeout(timer)
  }, [children, titleId])
  return <dialog ref={dialog} className={`modal-backdrop ${className}`} data-closing={!children}
    onCancel={event => { event.preventDefault(); if (children) onDismiss?.() }}
    onMouseDown={event => { if (children && event.target === event.currentTarget) onDismiss?.() }}>
    {children || last}
  </dialog>
}
