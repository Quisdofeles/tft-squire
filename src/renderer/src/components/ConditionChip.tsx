// "Play when" condition chips (How to play): icon + name. Used by the Team builder and the
// Comp overview. Conditions point at a trait (opener), an augment, or an item (emblem, artifact).

import { assetUrl } from '../lib/assets'
import { CONDITION_LABEL } from '../lib/comp-format'
import { useSetData } from '../lib/set-data'
import type { CompCondition } from '../types'
import { X } from './icons'
import { type TipProps, useTooltip } from './tooltip'

/** The condition's name, or null when its id isn't in the set data. */
export function useConditionInfo(): (c: CompCondition) => { name: string; iconPath: string | null; level?: string } | null {
  const { lk, augments } = useSetData()
  return (c) => {
    if (c.type === 'opener') {
      const t = lk.traits.get(c.id)
      return t ? { name: t.name, iconPath: t.iconPath } : null
    }
    if (c.type === 'augment') {
      const a = augments.get(c.id)
      return a ? { name: a.name, iconPath: a.iconPath, level: a.tier ?? 'silver' } : null
    }
    const i = lk.items.get(c.id)
    return i ? { name: i.name, iconPath: i.iconPath } : null
  }
}

export function ConditionIcon({ condition }: { condition: CompCondition }) {
  const info = useConditionInfo()(condition)
  if (!info?.iconPath) return <span className="condition-icon" />
  return (
    <span className="condition-icon" data-type={condition.type} data-level={info.level}>
      <img src={assetUrl(info.iconPath)} alt="" draggable={false} />
    </span>
  )
}

/** Traits and augments have hover tooltips; items (emblems, artifacts) don't. */
function useConditionTip(c: CompCondition): TipProps | Record<string, never> {
  const tip = useTooltip()
  return c.type === 'opener' ? tip({ kind: 'trait', id: c.id }) : c.type === 'augment' ? tip({ kind: 'augment', id: c.id }) : {}
}

export function ConditionChip({ condition, onRemove }: { condition: CompCondition; onRemove?: () => void }) {
  const info = useConditionInfo()(condition)
  const tip = useConditionTip(condition)
  if (!info) return null
  const label = `${CONDITION_LABEL[condition.type]}: ${info.name}`
  return (
    <span className="condition-chip" aria-label={label} {...tip}>
      <ConditionIcon condition={condition} />
      <span className="truncate">{info.name}</span>
      {condition.type === 'opener' && <span className="condition-chip__kind">opener</span>}
      {onRemove && (
        <button className="condition-chip__x" aria-label={`Remove ${info.name}`} onClick={onRemove}>
          <X />
        </button>
      )}
    </span>
  )
}
