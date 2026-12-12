// Item rules for placing items on a unit. All data-driven (item.slots, item.unique, item.trait):
// - A unit has 3 item slots. Most items use 1; Thief's Gloves uses all 3 (item.slots).
// - "Unique - only 1 per champion" items (item.unique): one copy per unit.
// - Emblems: never two of the same emblem on one unit, and never an emblem for a trait the
//   champion already has (no Frontman Emblem on a Frontman).

import type { Item } from '../../types'
import type { Lookups } from './traits'

export const MAX_ITEMS = 3

export const itemSlots = (item: Item | undefined): number => item?.slots ?? 1

export const slotsUsed = (unit: { itemIds: string[] }, lk: Lookups): number =>
  unit.itemIds.reduce((sum, id) => sum + itemSlots(lk.items.get(id)), 0)

/** Why `itemId` can't go on `unit`, or null when it can. */
export function itemRefusal(unit: { championId: string; itemIds: string[] }, itemId: string, lk: Lookups): string | null {
  const item = lk.items.get(itemId)
  const champion = lk.champions.get(unit.championId)
  if (!item || !champion) return 'Unknown item.'
  if (item.kind === 'consumable') return `${item.name} is used from the bench, not held.`
  const need = itemSlots(item)
  if (slotsUsed(unit, lk) + need > MAX_ITEMS) {
    return need > 1 ? `${item.name} needs an empty unit (it uses all ${MAX_ITEMS} item slots).` : `A unit holds ${MAX_ITEMS} items.`
  }
  if (unit.itemIds.includes(itemId)) {
    if (item.kind === 'emblem') return `Already holds a ${item.name}.`
    if (item.unique) return `Only one ${item.name} per champion.`
  }
  if (item.kind === 'emblem' && item.trait && champion.traits.includes(item.trait)) {
    const trait = lk.traits.get(item.trait)
    return `${champion.name} is already ${trait?.name ?? 'that trait'}.`
  }
  return null
}

export const ITEM_KIND_LABEL: Record<Item['kind'], string> = {
  component: 'Component',
  completed: 'Craftable item',
  emblem: 'Emblem',
  radiant: 'Radiant item',
  artifact: 'Artifact',
  support: 'Support item',
  consumable: 'Consumable'
}
