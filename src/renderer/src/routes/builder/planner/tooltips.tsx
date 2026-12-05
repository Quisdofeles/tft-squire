// Renders the Team builder's tooltips from current data (see components/tooltip.tsx).
// Only traits and augments have hover tooltips; champions and items don't (their buttons keep
// accessible labels for screen readers).

import type { ReactNode } from 'react'
import { AugmentTip, TraitTip } from '../../../components/tips'
import type { TipDesc } from '../../../components/tooltip'
import type { Lookups, TraitStatus } from '../../../lib/game/traits'
import type { Augment } from '../../../types'

export function renderBuilderTip(
  desc: TipDesc,
  data: { lk: Lookups; augments: Map<string, Augment>; statuses: TraitStatus[]; onBoard: Set<string> }
): ReactNode | null {
  const { lk } = data
  switch (desc.kind) {
    case 'trait': {
      const t = lk.traits.get(desc.id)
      return t ? <TraitTip trait={t} status={data.statuses.find((s) => s.trait.id === desc.id)} lk={lk} onBoard={data.onBoard} /> : null
    }
    case 'augment': {
      const a = data.augments.get(desc.id)
      return a ? <AugmentTip augment={a} /> : null
    }
    default:
      return null
  }
}
