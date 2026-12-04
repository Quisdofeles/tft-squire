// Renders the Team builder's tooltips from current data (see components/tooltip.tsx).

import type { ReactNode } from 'react'
import { AugmentTip, ChampionTip, ItemTip, TraitTip } from '../../../components/tips'
import type { TipDesc } from '../../../components/tooltip'
import type { Lookups, TraitStatus } from '../../../lib/game/traits'
import type { Augment } from '../../../types'
import type { PlannerUnit } from './state'

const UNIT_HINT = 'Right-click for stars. Drag items onto the card. Click to remove.'

export function renderBuilderTip(
  desc: TipDesc,
  data: { lk: Lookups; augments: Map<string, Augment>; units: PlannerUnit[]; statuses: TraitStatus[]; onBoard: Set<string> }
): ReactNode | null {
  const { lk, units } = data
  switch (desc.kind) {
    case 'champion': {
      const c = lk.champions.get(desc.id)
      return c ? <ChampionTip champion={c} lk={lk} /> : null
    }
    case 'unit': {
      const unit = units.find((u) => u.uid === desc.uid)
      const c = unit && lk.champions.get(unit.championId)
      return unit && c ? <ChampionTip champion={c} lk={lk} unit={unit} hint={UNIT_HINT} /> : null
    }
    case 'unitItem': {
      const unit = units.find((u) => u.uid === desc.uid)
      const item = unit && lk.items.get(unit.itemIds[desc.index])
      return item ? <ItemTip item={item} lk={lk} hint="Click to remove" /> : null
    }
    case 'trait': {
      const t = lk.traits.get(desc.id)
      return t ? <TraitTip trait={t} status={data.statuses.find((s) => s.trait.id === desc.id)} lk={lk} onBoard={data.onBoard} /> : null
    }
    case 'item': {
      const item = lk.items.get(desc.id)
      return item ? <ItemTip item={item} lk={lk} /> : null
    }
    case 'augment': {
      const a = data.augments.get(desc.id)
      return a ? <AugmentTip augment={a} /> : null
    }
    default:
      return null
  }
}
