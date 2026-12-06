// "My comps": the saved comps list (open, rename, duplicate, delete, new), as a glass modal.
// User mode: only the user's own comps (meta comps can't be opened in the Team builder). Dev mode:
// two sections, Meta comps (data/comps/, published with npm run publish-meta) and My comps
// (personal, user data). The user's own comps have a "Show on tier list" toggle: on, the comp
// joins their own tier list on Team compositions (where they can drag it to any tier).

import { useState } from 'react'
import { TierTile, UnitHex } from '../../../components/game'
import { Check, Duplicate, FilePlus, Pencil, Trash } from '../../../components/icons'
import { Modal } from '../../../components/Modal'
import { useTextTip } from '../../../components/tooltip'
import { compIconChampion } from '../../../lib/comp-format'
import { useSetData } from '../../../lib/set-data'
import type { CompEntry, CompOrigin } from '../../../types'

export function CompsDialog({
  entries,
  current,
  dev,
  onOpen,
  onNew,
  onRename,
  onDuplicate,
  onDelete,
  onToggleTierList,
  onClose
}: {
  entries: CompEntry[]
  /** The comp open in the builder. */
  current: { id: string | null; origin: CompOrigin }
  dev: boolean
  onOpen: (e: CompEntry) => void
  onNew: () => void
  onRename: (e: CompEntry, name: string) => void
  onDuplicate: (e: CompEntry) => void
  onDelete: (e: CompEntry) => void
  onToggleTierList: (e: CompEntry) => void
  onClose: () => void
}) {
  const meta = entries.filter((e) => e.comp.origin === 'meta')
  const mine = entries.filter((e) => e.comp.origin === 'user')
  const rowProps = { current, onOpen, onRename, onDuplicate, onDelete, onToggleTierList }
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
      <div className="comp-list scroll-area">
        {/* __SQUIRE_DEV__ first: the release build drops this section entirely. */}
        {__SQUIRE_DEV__ && dev && (
          <section className="comp-list__section" aria-label="Meta comps">
            <h3 className="comp-list__heading">Meta comps</h3>
            <p className="empty-note">Dev mode: saved into data/comps/. Users get them with npm run publish-meta.</p>
            <ul className="comp-list__rows">
              {meta.length === 0 && <li className="empty-note">No meta comps yet.</li>}
              {meta.map((e) => (
                <Row key={`meta:${e.comp.id}`} e={e} {...rowProps} />
              ))}
            </ul>
          </section>
        )}
        <section className="comp-list__section" aria-label="My comps">
          {__SQUIRE_DEV__ && dev && <h3 className="comp-list__heading">My comps</h3>}
          <p className="empty-note">Your own comps, saved on this PC. “Show on tier list” adds one to your tier list on Team compositions.</p>
          <ul className="comp-list__rows">
            {mine.length === 0 && <li className="empty-note">No saved comps yet.</li>}
            {mine.map((e) => (
              <Row key={`user:${e.comp.id}`} e={e} {...rowProps} />
            ))}
          </ul>
        </section>
      </div>
    </Modal>
  )
}

function Row({
  e,
  current,
  onOpen,
  onRename,
  onDuplicate,
  onDelete,
  onToggleTierList
}: {
  e: CompEntry
  current: { id: string | null; origin: CompOrigin }
  onOpen: (e: CompEntry) => void
  onRename: (e: CompEntry, name: string) => void
  onDuplicate: (e: CompEntry) => void
  onDelete: (e: CompEntry) => void
  onToggleTierList: (e: CompEntry) => void
}) {
  const { lk } = useSetData()
  const textTip = useTextTip()
  const [renaming, setRenaming] = useState(false)
  const [draft, setDraft] = useState('')
  const iconId = compIconChampion(e.comp)
  const icon = iconId ? lk.champions.get(iconId) : undefined
  const isUser = e.comp.origin === 'user'
  return (
    <li className="comp-list__row" data-current={(e.comp.id === current.id && e.comp.origin === current.origin) || undefined}>
      {icon ? <UnitHex champion={icon} size="sm" /> : <span className="comp-list__noicon" />}
      <div className="comp-list__main">
        {renaming ? (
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
                setRenaming(false)
              }
              if (ev.key === 'Escape') {
                ev.stopPropagation()
                setRenaming(false)
              }
            }}
            onBlur={() => setRenaming(false)}
          />
        ) : (
          <button className="comp-list__name truncate" {...textTip(e.comp.name)} onClick={() => onOpen(e)}>
            {e.comp.name}
          </button>
        )}
        <span className="comp-list__meta">
          {/* A user comp's tier only means something on their tier list. */}
          {(!isUser || e.comp.onTierList) && <TierTile tier={e.comp.tier} />}
          <span className="mono">{e.comp.board.length} units</span>
          {isUser && (
            <button className="chip comp-list__tl" aria-pressed={e.comp.onTierList} onClick={() => onToggleTierList(e)}>
              {e.comp.onTierList && <Check />}
              {e.comp.onTierList ? 'On tier list' : 'Show on tier list'}
            </button>
          )}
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
          onClick={() => {
            setDraft(e.comp.name)
            setRenaming(true)
          }}
        >
          <Pencil />
        </button>
        <button className="icon-btn icon-btn--sm" aria-label="Duplicate" {...textTip('Duplicate')} onClick={() => onDuplicate(e)}>
          <Duplicate />
        </button>
        <button className="icon-btn icon-btn--sm btn--danger" aria-label="Delete" {...textTip('Delete')} onClick={() => onDelete(e)}>
          <Trash />
        </button>
      </div>
    </li>
  )
}
