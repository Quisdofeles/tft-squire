// Items tab: the popup an item opens, the champions it's good on (best first). Meta data from
// data/sets/<set-id>/item-champions.json (set.itemChampions). Separate from Best in slot and
// from item-tags.json: editing this list never changes them.
// Users: view only. Dev mode: remove a champion (×) or add one from the search list; each change
// is saved into the repo file right away (published to users with `npm run publish-meta`).

import { useState } from 'react'
import { ItemIcon, UnitHex } from '../../components/game'
import { Search, X } from '../../components/icons'
import { Modal } from '../../components/Modal'
import { useToast } from '../../components/Toast'
import { useTextTip } from '../../components/tooltip'
import { isDev } from '../../lib/mode'
import { usePatchSet, useSetData } from '../../lib/set-data'
import type { Champion } from '../../types'

export function ItemChampionsModal({ itemId, onClose }: { itemId: string; onClose: () => void }) {
  const { set, lk } = useSetData()
  const item = lk.items.get(itemId)
  const ids = set.itemChampions[itemId] ?? []
  const champions = ids.map((id) => lk.champions.get(id)).filter((c): c is Champion => !!c)
  const dev = __SQUIRE_DEV__ && isDev()
  return (
    <Modal title={item?.name ?? itemId} onClose={onClose} size="md" className="item-champs">
      <div className="item-champs__body scroll-area">
        <div className="item-champs__head">
          <span className="item-champs__icon">
            <ItemIcon item={item} />
          </span>
          <h3 className="card__title card__title--sm">Good on</h3>
        </div>
        {champions.length === 0 ? (
          <p className="empty-note">No champions listed for this item yet.</p>
        ) : (
          <ol className="item-champs__list">
            {champions.map((c) => (
              <li key={c.id} className="item-champs__row">
                <span role="img" aria-label={c.name}>
                  <UnitHex champion={c} size="sm" />
                </span>
                <span className="item-champs__name truncate">{c.name}</span>
                {dev && <RemoveButton itemId={itemId} championId={c.id} ids={ids} name={c.name} />}
              </li>
            ))}
          </ol>
        )}
        {dev && <AddChampion itemId={itemId} ids={ids} />}
      </div>
    </Modal>
  )
}

/** Dev mode: saves the item's champion list and updates the page. */
function useSave(itemId: string) {
  const { set } = useSetData()
  const patchSet = usePatchSet()
  const toast = useToast()
  return async (next: string[]): Promise<void> => {
    try {
      await window.squire.dev!.saveItemChampions(set.manifest.setId, itemId, next)
      patchSet((s) => {
        const itemChampions = { ...s.itemChampions }
        if (next.length) itemChampions[itemId] = next
        else delete itemChampions[itemId]
        return { ...s, itemChampions }
      })
    } catch (err) {
      console.error('Saving item champions failed', err)
      toast('Saving failed. Please try again.', 'danger')
    }
  }
}

function RemoveButton({ itemId, championId, ids, name }: { itemId: string; championId: string; ids: string[]; name: string }) {
  const save = useSave(itemId)
  const textTip = useTextTip()
  return (
    <button className="icon-btn icon-btn--sm" aria-label={`Remove ${name}`} {...textTip('Remove')} onClick={() => save(ids.filter((id) => id !== championId))}>
      <X />
    </button>
  )
}

function AddChampion({ itemId, ids }: { itemId: string; ids: string[] }) {
  const { set, lk } = useSetData()
  const save = useSave(itemId)
  const [q, setQ] = useState('')
  const query = q.trim().toLowerCase()
  const options = set.champions
    .filter((c) => !ids.includes(c.id))
    .filter((c) => !query || c.name.toLowerCase().includes(query) || c.traits.some((t) => lk.traits.get(t)?.name.toLowerCase().includes(query)))
    .sort((a, b) => a.cost - b.cost || a.name.localeCompare(b.name))
  return (
    <section className="item-champs__add" aria-label="Add a champion">
      <h3 className="card__title card__title--sm">Add a champion</h3>
      <label className="search">
        <Search />
        <input className="field" type="search" placeholder="Search champions" value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      <div className="item-champs__options">
        {options.length === 0 && <p className="empty-note">No champions match.</p>}
        {options.map((c) => (
          <button key={c.id} className="item-champs__option" aria-label={`Add ${c.name}`} onClick={() => save([...ids, c.id])}>
            <UnitHex champion={c} size="xs" />
            <span className="truncate">{c.name}</span>
          </button>
        ))}
      </div>
    </section>
  )
}
