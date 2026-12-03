// Tooltip bodies for champions, traits and items. Optional data (descriptions, ability text,
// unlock conditions) is simply left out when the set data doesn't have it.

import { assetUrl } from '../../../lib/assets'
import type { Champion, Item, Trait } from '../../../types'
import type { Lookups, TraitStatus } from './traits'

const KIND_LABEL: Record<Item['kind'], string> = {
  component: 'Component',
  completed: 'Completed item',
  emblem: 'Emblem',
  radiant: 'Radiant item',
  artifact: 'Artifact',
  support: 'Support item'
}

export function TraitIcon({ trait, className }: { trait: Trait | undefined; className?: string }) {
  if (!trait?.iconPath) return null
  return <img className={className} src={assetUrl(trait.iconPath)} alt="" draggable={false} />
}

/** Strip the game's markup tags and @placeholders@ so descriptions read as plain text. */
const plain = (text: string): string =>
  text
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/@[^@]+@/g, '?')
    .trim()

export function ChampionTooltip({ champion, lk, star }: { champion: Champion; lk: Lookups; star?: number }) {
  return (
    <div className="tt">
      <div className="tt__head">
        <span className="tt__title">{champion.name}</span>
        <span className="tt__cost" data-cost={champion.cost}>
          {champion.cost}-cost{star ? ` · ${star}★` : ''}
        </span>
      </div>
      <ul className="tt__traits">
        {champion.traits.map((id) => {
          const t = lk.traits.get(id)
          return (
            <li key={id}>
              <TraitIcon trait={t} className="tt__trait-icon" />
              {t?.name ?? id}
            </li>
          )
        })}
      </ul>
      {champion.teamSlots && champion.teamSlots > 1 && (
        <p className="tt__note">Takes {champion.teamSlots} team slots.</p>
      )}
      {champion.unlockable && (
        <p className="tt__unlock">
          <strong>Unlock:</strong> {champion.unlockCondition ?? 'condition unknown'}
        </p>
      )}
      {champion.ability && (
        <p className="tt__body">
          <strong>{champion.ability.name}:</strong> {plain(champion.ability.description)}
        </p>
      )}
    </div>
  )
}

export function TraitTooltip({ status, trait }: { status?: TraitStatus; trait: Trait }) {
  return (
    <div className="tt">
      <div className="tt__head">
        <span className="tt__title">{trait.name}</span>
        {status && <span className="tt__count">{status.count}</span>}
      </div>
      {trait.description && <p className="tt__body">{plain(trait.description)}</p>}
      {trait.countBy === 'stars' && <p className="tt__note">Counts star levels, not units.</p>}
      {trait.breakpoints.length > 0 && (
        <ol className="tt__breakpoints">
          {trait.breakpoints.map((bp, i) => (
            <li key={bp.count} data-tier={bp.style} data-active={status?.activeIndex === i || undefined}>
              {bp.style === 'unique' ? 'Unique' : `(${bp.count})`}
              <span className="tt__bp-style">{bp.style}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

export function ItemTooltip({ item, lk }: { item: Item; lk: Lookups }) {
  const grants = item.trait ? lk.traits.get(item.trait) : undefined
  return (
    <div className="tt">
      <div className="tt__head">
        <span className="tt__title">{item.name}</span>
        <span className="tt__kind">{KIND_LABEL[item.kind]}</span>
      </div>
      {grants && (
        <p className="tt__note">
          Grants <TraitIcon trait={grants} className="tt__trait-icon" /> {grants.name}
        </p>
      )}
      {item.components.length === 2 && (
        <div className="tt__recipe">
          {item.components.map((id, i) => {
            const c = lk.items.get(id)
            return (
              <span key={i} className="tt__recipe-part">
                {i > 0 && <span className="tt__plus">+</span>}
                {c?.iconPath && <img src={assetUrl(c.iconPath)} alt="" />}
                {c?.name ?? id}
              </span>
            )
          })}
        </div>
      )}
      {item.description && <p className="tt__body">{plain(item.description)}</p>}
    </div>
  )
}
