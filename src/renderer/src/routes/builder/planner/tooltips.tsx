// Tooltip bodies for champions, placed units, traits and items, plus the page help.
// Optional data (descriptions, roles, unlock conditions) is simply left out when missing.

import type { ReactNode } from 'react'
import { assetUrl } from '../../../lib/assets'
import type { Champion, Item, Trait } from '../../../types'
import { CrownIcon, ShieldIcon, StarIcon } from './icons'
import type { PlannerUnit } from './state'
import type { TipDesc } from './tooltip'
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

/** Portrait used in small places (tooltips): the in-game planner portrait, else the icon. */
export function Portrait({ champion, className }: { champion: Champion; className?: string }) {
  const path = champion.plannerPortraitPath ?? champion.iconPath
  return path ? <img className={className} src={assetUrl(path)} alt="" draggable={false} /> : <span className={className} />
}

/** Text with line breaks kept (descriptions and effects are plain text with \n). */
const Lines = ({ text, className }: { text: string; className?: string }) => <p className={className}>{text}</p>

function ChampionTooltip({ champion, lk, unit }: { champion: Champion; lk: Lookups; unit?: PlannerUnit }) {
  return (
    <div className="tt">
      <div className="tt__head">
        <span className="tt__title">{champion.name}</span>
        {champion.role && <span className="tt__role">{champion.role}</span>}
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
      <p className="tt__meta" data-cost={champion.cost}>
        <span className="tt__cost">{champion.cost} gold</span>
        {champion.teamSlots && champion.teamSlots > 1 ? ` · takes ${champion.teamSlots} team slots` : ''}
      </p>
      {champion.unlockable && (
        <p className="tt__unlock">
          <strong>Unlock:</strong> {champion.unlockCondition ?? 'condition unknown'}
        </p>
      )}
      {unit && <UnitState unit={unit} lk={lk} />}
    </div>
  )
}

/** The placed unit's own state: stars, carry/core, items. */
function UnitState({ unit, lk }: { unit: PlannerUnit; lk: Lookups }) {
  const items = unit.itemIds.map((id) => lk.items.get(id)).filter((i): i is Item => !!i)
  return (
    <div className="tt__unit">
      <span className="tt__unit-row">
        <span className="tt__stars" data-star={unit.star}>
          {Array.from({ length: unit.star }, (_, i) => (
            <StarIcon key={i} className="tt__star" />
          ))}
        </span>
        {unit.star}-star
        {unit.carry && (
          <span className="tt__flag tt__flag--carry">
            <CrownIcon className="tt__flag-icon" /> Carry
          </span>
        )}
        {unit.core && (
          <span className="tt__flag tt__flag--core">
            <ShieldIcon className="tt__flag-icon" /> Core
          </span>
        )}
      </span>
      {items.length > 0 && (
        <span className="tt__unit-items">
          {items.map((i, n) => (
            <span key={`${i.id}-${n}`} className="tt__unit-item">
              {i.iconPath && <img src={assetUrl(i.iconPath)} alt="" />}
              {i.name}
            </span>
          ))}
        </span>
      )}
    </div>
  )
}

function TraitTooltip({ trait, status, lk, onBoard }: { trait: Trait; status?: TraitStatus; lk: Lookups; onBoard: Set<string> }) {
  const members = [...lk.champions.values()]
    .filter((c) => c.traits.includes(trait.id))
    .sort((a, b) => a.cost - b.cost || a.name.localeCompare(b.name))
  // Most descriptions are an intro and go first. A list of "Name: value" lines (Heartsteel's
  // per-champion bonuses) goes after the breakpoints, dimmed, as the game shows it.
  const listLike = !!trait.description && trait.description.split('\n').every((l) => /^[^:]{1,30}: \S/.test(l))
  return (
    <div className="tt tt--trait">
      <div className="tt__head tt__head--trait">
        <TraitIcon trait={trait} className="tt__head-icon" />
        <span className="tt__title">{trait.name}</span>
        {trait.type && <span className="tt__type">{trait.type === 'origin' ? 'Origin' : 'Class'}</span>}
      </div>
      {trait.description && !listLike && <Lines className="tt__body" text={trait.description} />}
      {trait.countBy === 'stars' && <p className="tt__note">Counts star levels, not units.</p>}
      {trait.breakpoints.length > 0 && (
        <ol className="tt__breakpoints">
          {trait.breakpoints.map((bp, i) => (
            <li key={`${bp.count}-${i}`} data-active={status?.activeIndex === i || undefined}>
              <span className="tt__bp-count">({bp.count})</span>
              <span className="tt__bp-effect">{bp.effect ?? (bp.style === 'unique' ? 'Unique trait.' : '')}</span>
            </li>
          ))}
        </ol>
      )}
      {listLike && <Lines className="tt__body tt__body--dim" text={trait.description} />}
      {members.length > 0 && (
        <div className="tt__members">
          {members.map((c) => (
            <span key={c.id} className="tt__member" data-cost={c.cost} data-on-board={onBoard.has(c.id) || undefined}>
              <Portrait champion={c} className="tt__member-art" />
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

function ItemTooltip({ item, lk }: { item: Item; lk: Lookups }) {
  const grants = item.trait ? lk.traits.get(item.trait) : undefined
  return (
    <div className="tt">
      <div className="tt__head">
        <span className="tt__title">{item.name}</span>
        <span className="tt__role">{KIND_LABEL[item.kind]}</span>
      </div>
      {grants && (
        <p className="tt__note">
          Grants <TraitIcon trait={grants} className="tt__trait-icon" /> {grants.name}
          {grants.type ? ` (${grants.type})` : ''}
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
      {item.unique && <p className="tt__rule">Unique: only 1 per champion.</p>}
      {item.slots && item.slots > 1 && <p className="tt__rule">Uses all {item.slots} item slots.</p>}
      {item.description && <Lines className="tt__body" text={item.description} />}
    </div>
  )
}

function HelpTooltip() {
  return (
    <div className="tt tt--help">
      <div className="tt__head">
        <span className="tt__title">Champions</span>
      </div>
      <p className="tt__body">Click or drag a champion to add it. Drag units to move or swap them; drag one off the board to remove it.</p>
      <div className="tt__head">
        <span className="tt__title">Units on the board</span>
      </div>
      <ul className="tt__help-list">
        <li>
          <strong>Left-click</strong> removes the unit.
        </li>
        <li>
          <strong>Right-click</strong> cycles its stars (1 → 2 → 3 → 1).
        </li>
        <li>
          <strong>Click a star</strong> to set the star level directly.
        </li>
        <li>
          <strong>Crown / shield</strong> icons mark the unit as a carry or core unit.
        </li>
      </ul>
      <div className="tt__head">
        <span className="tt__title">Items</span>
      </div>
      <p className="tt__body">
        Drag an item onto a unit. Or click an empty item slot on a unit, then click items in the Items tab. Click an item on a unit to
        remove it.
      </p>
      <p className="tt__hint">Ctrl+Z undoes the last change.</p>
    </div>
  )
}

const UNIT_HINT = 'Left-click: remove · Right-click: stars · Crown: carry · Shield: core'

/** Render a tooltip from current planner data. Returns null when its subject no longer exists. */
export function renderTip(
  desc: TipDesc,
  data: { lk: Lookups; units: PlannerUnit[]; statuses: TraitStatus[]; onBoard: Set<string> }
): ReactNode | null {
  const { lk, units } = data
  switch (desc.kind) {
    case 'champion': {
      const c = lk.champions.get(desc.id)
      return c ? <ChampionTooltip champion={c} lk={lk} /> : null
    }
    case 'unit': {
      const unit = units.find((u) => u.uid === desc.uid)
      const c = unit && lk.champions.get(unit.championId)
      if (!unit || !c) return null
      return (
        <>
          <ChampionTooltip champion={c} lk={lk} unit={unit} />
          <p className="tt__hint">{UNIT_HINT}</p>
        </>
      )
    }
    case 'unitItem': {
      const unit = units.find((u) => u.uid === desc.uid)
      const item = unit && lk.items.get(unit.itemIds[desc.index])
      if (!item) return null
      return (
        <>
          <ItemTooltip item={item} lk={lk} />
          <p className="tt__hint">Click to remove</p>
        </>
      )
    }
    case 'trait': {
      const t = lk.traits.get(desc.id)
      return t ? <TraitTooltip trait={t} status={data.statuses.find((s) => s.trait.id === desc.id)} lk={lk} onBoard={data.onBoard} /> : null
    }
    case 'item': {
      const item = lk.items.get(desc.id)
      return item ? <ItemTooltip item={item} lk={lk} /> : null
    }
    case 'help':
      return <HelpTooltip />
  }
}
