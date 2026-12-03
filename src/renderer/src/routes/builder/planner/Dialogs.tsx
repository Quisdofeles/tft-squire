// Modal dialogs: saved comps list, and share code export/import.

import { type ReactNode, useEffect, useState } from 'react'
import type { CompEntry, CompSource } from '../../../types'
import { CloseIcon, LockIcon, PlusIcon } from './icons'

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onClose])
  return (
    <div className="modal" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal__panel panel" role="dialog" aria-modal="true" aria-label={title}>
        <header className="modal__header">
          <h2 className="modal__title">{title}</h2>
          <button className="icon-btn" onClick={onClose} title="Close">
            <CloseIcon className="icon" />
          </button>
        </header>
        {children}
      </div>
    </div>
  )
}

const SOURCE_LABEL: Record<CompSource, string> = { shipped: 'Shipped', user: 'Mine' }

export function CompsDialog({
  entries,
  currentId,
  saveTo,
  onOpen,
  onNew,
  onRename,
  onDuplicate,
  onDelete,
  onClose
}: {
  entries: CompEntry[]
  currentId: string | null
  saveTo: CompSource
  onOpen: (e: CompEntry) => void
  onNew: () => void
  onRename: (e: CompEntry, name: string) => void
  onDuplicate: (e: CompEntry) => void
  onDelete: (e: CompEntry) => void
  onClose: () => void
}) {
  const [renaming, setRenaming] = useState<string | null>(null)
  const [draft, setDraft] = useState('')

  return (
    <Modal title="Comps" onClose={onClose}>
      <p className="modal__note">
        {saveTo === 'shipped'
          ? 'Dev mode: Save writes to data/comps/ in the repo, so comps ship with the next release.'
          : 'Saved comps are stored on this PC. Shipped comps come with the app and are read-only; duplicate one to edit it.'}
      </p>
      <ul className="comp-list scroll-gold">
        {entries.length === 0 && <li className="comp-list__empty">No saved comps yet.</li>}
        {entries.map((e) => (
          <li key={`${e.source}:${e.comp.id}`} className="comp-list__row" data-current={e.comp.id === currentId || undefined}>
            <div className="comp-list__main">
              {renaming === e.comp.id ? (
                <input
                  className="input"
                  value={draft}
                  autoFocus
                  maxLength={60}
                  onChange={(ev) => setDraft(ev.target.value)}
                  onKeyDown={(ev) => {
                    if (ev.key === 'Enter' && draft.trim()) {
                      onRename(e, draft.trim())
                      setRenaming(null)
                    }
                    if (ev.key === 'Escape') setRenaming(null)
                  }}
                  onBlur={() => setRenaming(null)}
                />
              ) : (
                <span className="comp-list__name">{e.comp.name}</span>
              )}
              <span className="comp-list__meta">
                <span className="tag" data-source={e.source}>
                  {e.readOnly && <LockIcon className="icon icon--xs" />}
                  {SOURCE_LABEL[e.source]}
                </span>
                {e.comp.setId} · {e.comp.finalBoard?.length ?? 0} units
              </span>
            </div>
            <div className="comp-list__actions">
              <button className="btn-outline btn-outline--sm" onClick={() => onOpen(e)}>
                Open
              </button>
              <button
                className="btn-ghost"
                disabled={e.readOnly}
                onClick={() => {
                  setDraft(e.comp.name)
                  setRenaming(e.comp.id)
                }}
              >
                Rename
              </button>
              <button className="btn-ghost" onClick={() => onDuplicate(e)}>
                Duplicate
              </button>
              <button className="btn-ghost btn-ghost--danger" disabled={e.readOnly} onClick={() => onDelete(e)}>
                Delete
              </button>
            </div>
          </li>
        ))}
      </ul>
      <footer className="modal__footer">
        <button className="btn-outline" onClick={onNew}>
          <PlusIcon className="icon" />
          New comp
        </button>
      </footer>
    </Modal>
  )
}

export function ShareDialog({
  code,
  onImport,
  onClose
}: {
  code: string
  onImport: (code: string) => string | null
  onClose: () => void
}) {
  const [input, setInput] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  return (
    <Modal title="Share code" onClose={onClose}>
      <label className="field">
        <span className="field__label">This comp</span>
        <textarea className="input input--code" readOnly value={code} rows={3} onFocus={(e) => e.target.select()} />
      </label>
      <div className="modal__row">
        <button
          className="btn-outline btn-outline--sm"
          onClick={() => {
            navigator.clipboard.writeText(code).then(() => setCopied(true))
          }}
        >
          {copied ? 'Copied' : 'Copy code'}
        </button>
      </div>
      <label className="field">
        <span className="field__label">Import a code</span>
        <textarea
          className="input input--code"
          rows={3}
          placeholder="TSQ1.…"
          value={input}
          onChange={(e) => {
            setInput(e.target.value)
            setError(null)
          }}
        />
      </label>
      {error && <p className="field__error">{error}</p>}
      <footer className="modal__footer">
        <button
          className="btn-outline"
          disabled={!input.trim()}
          onClick={() => {
            const err = onImport(input)
            if (err) setError(err)
          }}
        >
          Import
        </button>
      </footer>
    </Modal>
  )
}
