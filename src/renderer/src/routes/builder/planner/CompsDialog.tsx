// "My comps": the saved comps list (open, rename, duplicate, delete, new), as a glass modal.

import { useState } from 'react'
import { TierTile, UnitHex } from '../../../components/game'
import { Duplicate, FilePlus, Lock, Pencil, Trash } from '../../../components/icons'
import { Modal } from '../../../components/Modal'
import { useTextTip } from '../../../components/tooltip'
import { compIconChampion } from '../../../lib/comp-format'
import { useSetData } from '../../../lib/set-data'
import type { CompEntry, CompSource } from '../../../types'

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
  const { lk } = useSetData()
  const textTip = useTextTip()
  const [renaming, setRenaming] = useState<string | null>(null)
  const [draft, setDraft] = useState('')

  return (
    <Modal
      title="My comps"
      onClose={onClose}
      footer={
        <button className="btn btn--primary" onClick={onNew}>
          <FilePlus />
          New comp
        </button>
      }
    >
      <p className="empty-note">
        {saveTo === 'shipped'
          ? 'Dev mode: comps you save here ship with the next release.'
          : 'Comps that come with the app are read-only; duplicate one to edit it.'}
      </p>
      <ul className="comp-list scroll-area">
        {entries.length === 0 && <li className="empty-note">No saved comps yet.</li>}
        {entries.map((e) => {
          const iconId = compIconChampion(e.comp)
          const icon = iconId ? lk.champions.get(iconId) : undefined
          return (
            <li key={`${e.source}:${e.comp.id}`} className="comp-list__row" data-current={e.comp.id === currentId || undefined}>
              {icon ? <UnitHex champion={icon} size="sm" /> : <span className="comp-list__noicon" />}
              <div className="comp-list__main">
                {renaming === e.comp.id ? (
                  <input
                    className="field"
                    value={draft}
                    autoFocus
                    maxLength={60}
                    aria-label="New name"
                    onChange={(ev) => setDraft(ev.target.value)}
                    onKeyDown={(ev) => {
                      if (ev.key === 'Enter' && draft.trim()) {
                        onRename(e, draft.trim())
                        setRenaming(null)
                      }
                      if (ev.key === 'Escape') {
                        ev.stopPropagation()
                        setRenaming(null)
                      }
                    }}
                    onBlur={() => setRenaming(null)}
                  />
                ) : (
                  <button className="comp-list__name truncate" {...textTip(e.comp.name)} onClick={() => onOpen(e)}>
                    {e.comp.name}
                  </button>
                )}
                <span className="comp-list__meta">
                  <TierTile tier={e.comp.tier} />
                  {e.readOnly && (
                    <span className="comp-list__lock">
                      <Lock /> Shipped
                    </span>
                  )}
                  <span className="mono">{e.comp.board.length} units</span>
                </span>
              </div>
              <div className="comp-list__actions">
                <button className="btn btn--sm" onClick={() => onOpen(e)}>
                  Open
                </button>
                <button
                  className="icon-btn icon-btn--sm"
                  aria-label="Rename"
                  {...textTip('Rename')}
                  disabled={e.readOnly}
                  onClick={() => {
                    setDraft(e.comp.name)
                    setRenaming(e.comp.id)
                  }}
                >
                  <Pencil />
                </button>
                <button className="icon-btn icon-btn--sm" aria-label="Duplicate" {...textTip('Duplicate')} onClick={() => onDuplicate(e)}>
                  <Duplicate />
                </button>
                <button className="icon-btn icon-btn--sm btn--danger" aria-label="Delete" {...textTip('Delete')} disabled={e.readOnly} onClick={() => onDelete(e)}>
                  <Trash />
                </button>
              </div>
            </li>
          )
        })}
      </ul>
    </Modal>
  )
}
