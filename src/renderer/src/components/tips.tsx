// Tooltip bodies for traits and augments (styles: .tt in game.css). Champions and items have no
// hover tooltips. Optional data (descriptions) is simply left out when missing.

import { assetUrl } from '../lib/assets'
import type { Lookups, TraitStatus } from '../lib/game/traits'
import type { Augment, Champion, Trait } from '../types'

const AUGMENT_TIER_LABEL = { silver: 'Silver augment', gold: 'Gold augment', prismatic: 'Prismatic augment' } as const

export function Portrait({ champion, className }: { champion: Champion; className?: string }) {
  const path = champion.plannerPortraitPath ?? champion.iconPath
  return path ? <img className={className} src={assetUrl(path)} alt="" draggable={false} /> : <span className={className} />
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

