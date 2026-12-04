// Modal dialogs: saved comps list, and share code export/import.

import { type ReactNode, useEffect, useState } from 'react'
import type { CompEntry, CompSource } from '../../../types'
import { CloseIcon, CopyIcon, LockIcon, PlusIcon } from './icons'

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
          <button className="pl-icon-btn" onClick={onClose} title="Close">
            <CloseIcon className="pl-icon" />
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
          ? 'Dev mode: comps you save here ship with the next release.'
          : 'Shipped comps come with the app and are read-only; duplicate one to edit it.'}
      </p>
      <ul className="comp-list pl-scroll">
        {entries.length === 0 && <li className="comp-list__empty">No saved comps yet.</li>}
        {entries.map((e) => (
          <li key={`${e.source}:${e.comp.id}`} className="comp-list__row" data-current={e.comp.id === currentId || undefined}>
            <div className="comp-list__main">
              {renaming === e.comp.id ? (
                <input
                  className="pl-input"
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
                  {e.readOnly && <LockIcon className="pl-icon pl-icon--xs" />}
                  {SOURCE_LABEL[e.source]}
                </span>
                {e.comp.setId} · {e.comp.finalBoard?.length ?? 0} units
              </span>
            </div>
            <div className="comp-list__actions">
              <button className="pl-btn pl-btn--sm" onClick={() => onOpen(e)}>
                Open
              </button>
              <button
                className="pl-ghost"
                disabled={e.readOnly}
                onClick={() => {
                  setDraft(e.comp.name)
                  setRenaming(e.comp.id)
                }}
              >
                Rename
              </button>
              <button className="pl-ghost" onClick={() => onDuplicate(e)}>
                Duplicate
              </button>
              <button className="pl-ghost pl-ghost--danger" disabled={e.readOnly} onClick={() => onDelete(e)}>
                Delete
              </button>
            </div>
          </li>
        ))}
      </ul>
      <footer className="modal__footer">
        <button className="pl-btn" onClick={onNew}>
          <PlusIcon className="pl-icon" />
          New comp
        </button>
      </footer>
    </Modal>
  )
}

export function ShareDialog({
  gameCode,
  gameSkipped,
  squireCode,
  onImport,
  onClose
}: {
  /** In-game Team Planner code: champions only. */
  gameCode: string
  /** Units the in-game code had to leave out, with reasons. */
  gameSkipped: string[]
  /** Full TFT Squire code: stars, items, positions. */
  squireCode: string
  /** Returns an error message, or null when the import worked. */
  onImport: (code: string) => string | null
  onClose: () => void
}) {
  const [kind, setKind] = useState<'game' | 'squire'>('game')
  const [input, setInput] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const code = kind === 'game' ? gameCode : squireCode
  const copy = (): void => {
    navigator.clipboard.writeText(code).then(
      () => setCopied(code),
      () => setError('Could not copy. Select the code and press Ctrl+C.')
    )
  }
  return (
    <Modal title="Share" onClose={onClose}>
      <div className="share-kind" role="radiogroup" aria-label="Code type">
        <button role="radio" aria-checked={kind === 'game'} className="share-kind__opt" onClick={() => setKind('game')}>
          <span className="share-kind__name">TFT Team Planner code</span>
          <span className="share-kind__desc">Paste into the game's Team Planner. Champions only.</span>
        </button>
        <button role="radio" aria-checked={kind === 'squire'} className="share-kind__opt" onClick={() => setKind('squire')}>
          <span className="share-kind__name">TFT Squire code</span>
          <span className="share-kind__desc">Keeps stars, items, positions and carry/core.</span>
        </button>
      </div>
      <div className="share-code">
        <textarea className="pl-input pl-input--code" readOnly value={code} rows={kind === 'game' ? 1 : 3} onFocus={(e) => e.target.select()} />
        <button className="pl-btn" onClick={copy}>
          <CopyIcon className="pl-icon" />
          {copied === code ? 'Copied' : 'Copy'}
        </button>
      </div>
      {kind === 'game' && gameSkipped.length > 0 && (
        <p className="modal__note">Not in the game code: {gameSkipped.join('; ')}.</p>
      )}
      <label className="field">
        <span className="field__label">Import a code</span>
        <textarea
          className="pl-input pl-input--code"
          rows={2}
          placeholder="A TFT Team Planner code (02…TFTSet19) or a TFT Squire code (TSQ1.…)"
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
          className="pl-btn"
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
