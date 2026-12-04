// Tooltip bodies for champions, placed units, traits, items and augments (styles: .tt in game.css).
// Optional data (descriptions, roles, unlock conditions) is simply left out when missing.

import { assetUrl } from '../lib/assets'
import { ITEM_KIND_LABEL } from '../lib/game/items'
import type { Lookups, TraitStatus } from '../lib/game/traits'
import type { Augment, Champion, Item, Trait } from '../types'
import { Star } from './icons'

const AUGMENT_TIER_LABEL = { silver: 'Silver augment', gold: 'Gold augment', prismatic: 'Prismatic augment' } as const

export function Portrait({ champion, className }: { champion: Champion; className?: string }) {
  const path = champion.plannerPortraitPath ?? champion.iconPath
  return path ? <img className={className} src={assetUrl(path)} alt="" draggable={false} /> : <span className={className} />
}

/** A unit's own state, when the tooltip is for a placed unit. */
export interface UnitInfo {
  star: number
  carry: boolean
  core: boolean
  itemIds: string[]
}

export function ChampionTip({ champion, lk, unit, hint }: { champion: Champion; lk: Lookups; unit?: UnitInfo; hint?: string }) {
  const items = (unit?.itemIds ?? []).map((id) => lk.items.get(id)).filter((i): i is Item => !!i)
  const role = unit?.carry ? 'carry' : unit?.core ? 'core' : null
  return (
    <div className="tt">
      <div className="tt__head" data-cost={champion.cost}>
        <Portrait champion={champion} className="tt__portrait" />
        <div className="tt__titles">
          <span className="tt__title">{champion.name}</span>
          <span className="tt__sub">
            <span data-cost={champion.cost}>{champion.cost}-cost</span>
            {unit && (
              <>
                {' · '}
                <span className="tt__sub--gold">{unit.star}★</span>
              </>
            )}
            {role && (
              <>
                {' · '}
                <span className="tt__sub--gold">{role}</span>
              </>
            )}
            {champion.teamSlots && champion.teamSlots > 1 ? ` · ${champion.teamSlots} team slots` : ''}
          </span>
        </div>
      </div>
      <div className="tt__chips">
        {champion.traits.map((id) => {
          const t = lk.traits.get(id)
          return (
            <span key={id} className="tt__chip">
              {t?.iconPath && <img src={assetUrl(t.iconPath)} alt="" />}
              {t?.name ?? id}
            </span>
          )
        })}
      </div>
      {champion.role && <p className="tt__hint">{champion.role}</p>}
      {champion.unlockable && (
        <p className="tt__body">
          <strong>Unlock:</strong> {champion.unlockCondition ?? 'condition unknown'}
        </p>
      )}
      {items.length > 0 && (
        <div className="tt__items">
          {items.map((i, n) => (
            <span key={`${i.id}-${n}`} className="tt__item">
              {i.iconPath && <img src={assetUrl(i.iconPath)} alt="" />}
              {i.name}
            </span>
          ))}
        </div>
      )}
      {hint && <p className="tt__body">{hint}</p>}
    </div>
  )
}

export function TraitTip({ trait, status, lk, onBoard }: { trait: Trait; status?: TraitStatus; lk: Lookups; onBoard?: Set<string> }) {
  const members = [...lk.champions.values()]
    .filter((c) => c.traits.includes(trait.id))
    .sort((a, b) => a.cost - b.cost || a.name.localeCompare(b.name))
  // Most descriptions are an intro and go first. A list of "Name: value" lines (Heartsteel's
  // per-champion bonuses) goes after the breakpoints, dimmed, as the game shows it.
  const listLike = !!trait.description && trait.description.split('\n').every((l) => /^[^:]{1,30}: \S/.test(l))
  return (
    <div className="tt">
      <div className="tt__head">
        <span className="trait-hex" data-level={status?.tier ?? 'none'}>
          {trait.iconPath && <img className="trait-hex__icon" src={assetUrl(trait.iconPath)} alt="" />}
        </span>
        <div className="tt__titles">
          <span className="tt__title">{trait.name}</span>
          <span className="tt__sub">
            {trait.type === 'origin' ? 'Origin' : trait.type === 'class' ? 'Class' : 'Trait'}
            {status ? ` · ${status.count} on board` : ''}
          </span>
        </div>
      </div>
      {trait.description && !listLike && <p className="tt__body">{trait.description}</p>}
      {trait.countBy === 'stars' && <p className="tt__hint">Counts star levels, not units.</p>}
      {trait.breakpoints.length > 0 && (
        <ol className="tt__breakpoints">
          {trait.breakpoints.map((bp, i) => (
            <li key={`${bp.count}-${i}`} data-active={status?.activeIndex === i || undefined}>
              <span className="tt__bp-count">{bp.count}</span>
              <span>{bp.effect ?? (bp.style === 'unique' ? 'Unique trait.' : '')}</span>
            </li>
          ))}
        </ol>
      )}
      {listLike && <p className="tt__body tt__body--dim">{trait.description}</p>}
      {members.length > 0 && (
        <div className="tt__members">
          {members.map((c) => (
            <span key={c.id} className="tt__member" data-cost={c.cost} data-on-board={!onBoard || onBoard.has(c.id) || undefined}>
              <Portrait champion={c} />
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

export function ItemTip({ item, lk, hint }: { item: Item; lk: Lookups; hint?: string }) {
  const grants = item.trait ? lk.traits.get(item.trait) : undefined
  return (
    <div className="tt">
      <div className="tt__head">
        {item.iconPath && <img className="tt__icon" src={assetUrl(item.iconPath)} alt="" />}
        <div className="tt__titles">
          <span className="tt__title">{item.name}</span>
          <span className="tt__sub">{ITEM_KIND_LABEL[item.kind]}</span>
        </div>
      </div>
      {grants && (
        <p className="tt__note">
          Grants {grants.iconPath && <img src={assetUrl(grants.iconPath)} alt="" />} {grants.name}
          {grants.type ? ` (${grants.type})` : ''}
        </p>
      )}
      {item.components.length === 2 && (
        <div className="tt__recipe">
          {item.components.map((id, i) => {
            const c = lk.items.get(id)
            return (
              <span key={i} className="tt__item">
                {i > 0 && <span className="tt__plus">+</span>}
                {c?.iconPath && <img src={assetUrl(c.iconPath)} alt="" />}
                {c?.name ?? id}
              </span>
            )
          })}
        </div>
      )}
      {item.unique && <p className="tt__rule">Unique: only 1 per champion.</p>}
      {item.slots && item.slots > 1 && <p className="tt__rule">Uses all {item.slots} item slots.</p>}
      {item.description && <p className="tt__body">{item.description}</p>}
      {hint && <p className="tt__hint">{hint}</p>}
    </div>
  )
}

export function AugmentTip({ augment, hint }: { augment: Augment; hint?: string }) {
  return (
    <div className="tt">
      <div className="tt__head">
        {augment.iconPath && <img className="tt__icon" src={assetUrl(augment.iconPath)} alt="" />}
        <div className="tt__titles">
          <span className="tt__title">{augment.name}</span>
          <span className="tt__sub">{augment.tier ? AUGMENT_TIER_LABEL[augment.tier] : 'Augment'}</span>
        </div>
      </div>
      {augment.description && <p className="tt__body">{augment.description}</p>}
      {hint && <p className="tt__hint">{hint}</p>}
    </div>
  )
}

/** Three stars, filled up to `star`. */
export function StarRow({ star }: { star: number }) {
  return (
    <span className="tt__stars">
      {[1, 2, 3].map((n) => (
        <Star key={n} filled={n <= star} />
      ))}
    </span>
  )
}
