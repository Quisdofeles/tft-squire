// The Team builder's Guide card (under Item priority) and Conditions card (under Traits). Both
// are meta-only: shown only for a meta comp, so only in dev mode, and edited into the dev's draft
// like all meta data. User comps never have them.
// The Guide is for players (display only); the Conditions are what a future comp suggestion
// algorithm reads (and the only part of a comp it may read). See components/CompGuide.tsx.

import { useState } from 'react'
import { type ConditionKind, ConditionRows, GuideSections } from '../../../components/CompGuide'
import { GUIDE_LABEL, MAX_GUIDE_UNITS } from '../../../lib/comp-format'
import { GUIDE_SECTIONS, type GuideSectionKey } from '../../../types'
import type { Details } from './comp'
import { usePlanner } from './context'
import { AugmentPicker, ChampionPicker, ItemPicker } from './Pickers'

const toggle = (list: string[], id: string): string[] => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id])

export function GuideCard({ details, setDetails }: { details: Details; setDetails: (d: Details) => void }) {
  const { doc, dispatch } = usePlanner()
  const [picking, setPicking] = useState<GuideSectionKey | null>(null)
  const guide = Object.fromEntries(GUIDE_SECTIONS.map((k) => [k, { text: details.guideText[k], championIds: doc.guideUnits[k] }])) as Parameters<typeof GuideSections>[0]['guide']
  const setUnits = (section: GuideSectionKey, championIds: string[]): void => dispatch({ type: 'setGuideUnits', section, championIds })
  return (
    <section className="card guide-card" aria-label="Guide">
      <h2 className="card__title">Guide</h2>
      <GuideSections
        guide={guide}
        edit={{
          text: details.guideText,
          onText: (k, text) => setDetails({ ...details, guideText: { ...details.guideText, [k]: text } }),
          onAdd: (k) => setPicking(k),
          onRemove: (k, id) => setUnits(k, doc.guideUnits[k].filter((x) => x !== id))
        }}
      />
      {picking && (
        <ChampionPicker
          title={`${GUIDE_LABEL[picking]}: champions`}
          selected={doc.guideUnits[picking]}
          max={MAX_GUIDE_UNITS}
          onToggle={(id) => setUnits(picking, toggle(doc.guideUnits[picking], id))}
          onClose={() => setPicking(null)}
        />
      )}
    </section>
  )
}

export function ConditionsCard() {
  const { doc, dispatch } = usePlanner()
  const [picking, setPicking] = useState<ConditionKind | null>(null)
  const c = doc.conditions
  const set = (next: typeof c): void => dispatch({ type: 'setConditions', conditions: next })
  return (
    <section className="card conds-card" aria-label="Conditions">
      <h2 className="card__title">Conditions</h2>
      <ConditionRows conditions={c} edit={{ onAdd: setPicking, onChange: set }} />
      {picking === 'items' && (
        <ItemPicker title="Conditions: items" selected={c.itemIds} onToggle={(id) => set({ ...c, itemIds: toggle(c.itemIds, id) })} onClose={() => setPicking(null)} />
      )}
      {picking === 'units' && (
        <ChampionPicker
          title="Conditions: units"
          selected={c.units.map((u) => u.championId)}
          onToggle={(id) =>
            set({ ...c, units: c.units.some((u) => u.championId === id) ? c.units.filter((u) => u.championId !== id) : [...c.units, { championId: id, star: 1 }] })
          }
          onClose={() => setPicking(null)}
        />
      )}
      {picking === 'augments' && (
        <AugmentPicker title="Conditions: augments" selected={c.augmentIds} onToggle={(id) => set({ ...c, augmentIds: toggle(c.augmentIds, id) })} onClose={() => setPicking(null)} />
      )}
    </section>
  )
}
