// Augments tab, dev mode only: click an augment to set its categories (Combat, Econ, Item, any
// combination). Each toggle saves to the dev's draft right away (published from the Dev mode
// page); the Category filter uses them. Users get no augment popup.

import { useState } from 'react'
import { AugmentTile } from '../../components/game'
import { Modal } from '../../components/Modal'
import { useToast } from '../../components/Toast'
import { usePatchSet, useSetData } from '../../lib/set-data'
import { AUGMENT_CATEGORIES, AUGMENT_CATEGORY_LABEL, type AugmentCategory } from '../../types'

export function AugmentCategoriesModal({ augmentId, onClose }: { augmentId: string; onClose: () => void }) {
  const { set, augments } = useSetData()
  const patchSet = usePatchSet()
  const toast = useToast()
  const augment = augments.get(augmentId)
  const current = set.augmentCategories[augmentId] ?? []
  const [saving, setSaving] = useState(false)

  const toggle = async (c: AugmentCategory): Promise<void> => {
    const next = AUGMENT_CATEGORIES.filter((x) => (x === c ? !current.includes(c) : current.includes(x)))
    setSaving(true)
    try {
      await window.squire.dev.saveAugmentCategories(set.manifest.setId, augmentId, next)
      patchSet((s) => {
        const augmentCategories = { ...s.augmentCategories }
        if (next.length) augmentCategories[augmentId] = next
        else delete augmentCategories[augmentId]
        return { ...s, augmentCategories }
      })
    } catch (err) {
      console.error('Saving augment categories failed', err)
      toast('Saving failed. Please try again.', 'danger')
    }
    setSaving(false)
  }

  return (
    <Modal title={augment?.name ?? augmentId} onClose={onClose} size="sm" className="aug-cats">
      <div className="aug-cats__head">
        {augment && <AugmentTile augment={augment} />}
        {augment?.description && <p className="aug-cats__desc">{augment.description}</p>}
      </div>
      <h3 className="card__title card__title--sm">Categories</h3>
      <div className="aug-cats__toggles" role="group" aria-label="Categories">
        {AUGMENT_CATEGORIES.map((c) => (
          <button key={c} className="chip aug-cats__toggle" aria-pressed={current.includes(c)} disabled={saving} onClick={() => toggle(c)}>
            {AUGMENT_CATEGORY_LABEL[c]}
          </button>
        ))}
      </div>
      <p className="empty-note">{current.length ? 'Shown under each category it has.' : 'No category yet: shown only under “Show All”.'}</p>
    </Modal>
  )
}
