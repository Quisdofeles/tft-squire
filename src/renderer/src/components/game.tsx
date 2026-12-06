// Game pieces shared by every page (styles in styles/game.css). See docs/reference/redesign/
// 4-style-sheet.png for how each one looks.

import { type CSSProperties, type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { assetUrl } from '../lib/assets'
import type { Augment, Champion, CompTier, CompTrend, HexPosition, Item, Trait } from '../types'
import type { TraitTier } from '../lib/game/traits'
import { Star } from './icons'
import type { TipProps } from './tooltip'

// ---------- Images ----------

/**
 * Champion art by use: 'portrait' = the in-game planner portrait (square, pool tiles and hexes),
 * 'card' = the planner card art (board cards), 'icon' = the small square icon. Falls back to
 * whatever exists.
 */
export function ChampionArt({ champion, variant, className }: { champion: Champion; variant: 'portrait' | 'card' | 'icon'; className?: string }) {
  const path =
    variant === 'portrait'
      ? (champion.plannerPortraitPath ?? champion.iconPath)
      : variant === 'card'
        ? (champion.plannerSplashPath ?? champion.splashPath ?? champion.iconPath)
        : champion.iconPath
  const cls = `art art--${variant}${className ? ` ${className}` : ''}`
  return path ? <img className={cls} src={assetUrl(path)} alt="" draggable={false} /> : <span className={`${cls} art--empty`} />
}

export function TraitIcon({ trait, className }: { trait: Trait | undefined; className?: string }) {
  if (!trait?.iconPath) return null
  return <img className={className ?? 'trait-icon'} src={assetUrl(trait.iconPath)} alt="" draggable={false} />
}

export function ItemIcon({ item, className }: { item: Item | undefined; className?: string }) {
  return item?.iconPath ? (
    <img className={className ?? 'item-icon'} src={assetUrl(item.iconPath)} alt={item.name} draggable={false} />
  ) : (
    <span className={`${className ?? 'item-icon'} item-icon--empty`} />
  )
}

// ---------- Traits ----------

/** Hex badge filled by trait level; the white icon turns black on colored fills. */
export function TraitHex({ trait, level, size = 'md' }: { trait: Trait | undefined; level: TraitTier; size?: 'sm' | 'md' }) {
  return (
    <span className="trait-hex" data-level={level} data-size={size}>
      <TraitIcon trait={trait} className="trait-hex__icon" />
    </span>
  )
}

/** Small rounded chip in the level fill: black icon + count. */
export function TraitChip({ trait, level, count, tip }: { trait: Trait | undefined; level: TraitTier; count: number; tip?: TipProps }) {
  return (
    <span className="trait-chip" data-level={level} {...tip}>
      <TraitIcon trait={trait} className="trait-chip__icon" />
      <span className="mono">{count}</span>
    </span>
  )
}

// ---------- Units ----------

/**
 * Pointy-top hex portrait with a cost-colored ring. `ring` overrides the ring (hero hex: tier
 * color). Item badges overlap the bottom edge.
 */
export function UnitHex({
  champion,
  items,
  size = 'md',
  carry,
  tierRing,
  tip,
  className,
  children
}: {
  champion: Champion
  items?: (Item | undefined)[]
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'hero'
  carry?: boolean
  /** Ring in this tier's color instead of the cost color. */
  tierRing?: CompTier
  tip?: TipProps
  className?: string
  children?: ReactNode
}) {
  const shown = (items ?? []).filter((i): i is Item => !!i)
  return (
    <span
      className={`unit-hex${className ? ` ${className}` : ''}`}
      data-size={size}
      data-cost={champion.cost}
      data-tier-letter={tierRing}
      data-carry={carry || undefined}
      data-ring={tierRing ? 'tier' : 'cost'}
      {...tip}
    >
      <span className="unit-hex__ring">
        <span className="unit-hex__clip">
          <ChampionArt champion={champion} variant="portrait" />
        </span>
      </span>
      {shown.length > 0 && (
        <span className="unit-hex__items">
          {shown.map((item, i) => (
            <ItemIcon key={`${item.id}-${i}`} item={item} className="unit-hex__item" />
          ))}
        </span>
      )}
      {children}
    </span>
  )
}

// ---------- Augments ----------

export function AugmentTile({ augment, size = 'md', tip, onClick, selected, label }: {
  augment: Augment
  size?: 'sm' | 'md' | 'fill'
  tip?: TipProps
  onClick?: () => void
  selected?: boolean
  label?: string
}) {
  const body = (
    <>
      <span className="augment-tile__inner">
        {augment.iconPath && <img src={assetUrl(augment.iconPath)} alt="" draggable={false} />}
      </span>
      {selected && <span className="augment-tile__check" aria-hidden />}
    </>
  )
  const common = {
    className: 'augment-tile',
    'data-level': augment.tier ?? 'silver',
    'data-size': size,
    'data-selected': selected || undefined,
    'aria-label': label ?? augment.name,
    ...tip
  }
  return onClick ? (
    <button type="button" {...common} onClick={onClick} aria-pressed={selected}>
      {body}
    </button>
  ) : (
    <span {...common} role="img">
      {body}
    </span>
  )
}

// ---------- Status badges ----------

const TREND_ICON: Record<CompTrend, ReactNode> = {
  rising: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M5 15l7-7 7 7" />
    </svg>
  ),
  falling: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M5 9l7 7 7-7" />
    </svg>
  ),
  new: (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M12 2l2.6 7.4L22 12l-7.4 2.6L12 22l-2.6-7.4L2 12l7.4-2.6z" />
    </svg>
  )
}

/**
 * Hex badge for the top-left of a carry: a trend arrow (rising / falling / new), or for X comps
 * the tier they play at when they hit. `bare` = without the black edge (legends).
 */
export function StatusHex({ trend, tier, bare, className }: { trend?: CompTrend; tier?: CompTier; bare?: boolean; className?: string }) {
  return (
    <span className={`status-hex${className ? ` ${className}` : ''}`} data-trend={trend} data-tier-letter={trend ? undefined : tier} data-bare={bare || undefined} aria-hidden>
      <span className="status-hex__fill">{trend ? TREND_ICON[trend] : <span className="status-hex__letter">{tier}</span>}</span>
    </span>
  )
}

// ---------- Tier ----------

export function TierTile({ tier, className }: { tier: CompTier; className?: string }) {
  return (
    <span className={`tier-tile${className ? ` ${className}` : ''}`} data-tier-letter={tier} aria-label={`${tier} tier`}>
      {tier}
    </span>
  )
}

// ---------- Hex board ----------

/**
 * The 4×7 positioning board as glass hexes with even spacing on every side.
 * Geometry (all from --hex-w and --hex-gap, see game.css): hex width W, height ≈ 1.155W,
 * column step W + gap, row step 0.75H + 0.87 × gap, odd rows shifted half a column step.
 * Row 0 (the front row) is drawn at the top.
 *
 * Clicks: a cell only takes the pointer inside its visible hex (the clipped glass and art), never
 * its rectangle, so a neighbor's corner can't sit over another unit's items. `overlay` content
 * (stars, items, badges) is drawn in a layer above every cell, positioned like its cell, so it is
 * always on top and clickable.
 */
/** How long a 1- or 2-star unit's stars stay after the pointer leaves it (moving onto the pill). */
const STAR_GRACE_MS = 160

/**
 * Board star rule (Team builder board, Comp overview Positioning): a 3-star unit always shows its
 * stars; a 1- or 2-star unit only while it (or its star pill) is hovered. This tracks which unit
 * is hovered. Entering shows it at once; leaving starts a short timer, so crossing the gap between
 * the hex and the pill never flickers.
 */
export function useHoverStars() {
  const [uid, setUid] = useState<string | null>(null)
  const timer = useRef<number>(0)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const enter = useCallback((id: string) => {
    window.clearTimeout(timer.current)
    setUid(id)
  }, [])
  const leave = useCallback(() => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setUid(null), STAR_GRACE_MS)
  }, [])
  return { uid, enter, leave }
}

/** Read-only star level on a small dark pill (Comp overview Positioning). */
export function StarPill({ star, shown }: { star: 1 | 2 | 3; shown: boolean }) {
  return (
    <span className="star-pill" data-shown={shown || undefined} role="img" aria-label={`${star}-star`}>
      {[1, 2, 3].map((n) => (
        <Star key={n} filled={n <= star} data-filled={n <= star || undefined} />
      ))}
    </span>
  )
}

/**
 * An empty board hex's engraving: an inner hex drawn only at its six corners (small paper
 * ticks), over a faint black glass fill with a paper hairline edge (game.css .hex-cell). Used by
 * the Team builder board and the Comp overview's Positioning.
 */
const EMPTY_HEX_TICKS =
  'M41.8 12.1L50 8L58.2 12.1M82.8 24.4L91 28.5L91 37.1M91 62.9L91 71.5L82.8 75.6M58.2 87.9L50 92L41.8 87.9M17.2 75.6L9 71.5L9 62.9M9 37.1L9 28.5L17.2 24.4'

function EmptyHexMarks() {
  return (
    <svg className="hex-cell__marks" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden focusable={false}>
      <path d={EMPTY_HEX_TICKS} />
    </svg>
  )
}

export function HexBoard({
  rows,
  cols,
  cell,
  overlay,
  className,
  style
}: {
  rows: number
  cols: number
  /** Content and attributes for one cell. */
  cell: (pos: HexPosition) => { content?: ReactNode; edge?: 'empty' | 'unit'; cost?: number; carry?: boolean; props?: Record<string, unknown> }
  /** Controls drawn above every cell for this position (or null). */
  overlay?: (pos: HexPosition) => ReactNode
  className?: string
  style?: CSSProperties
}) {
  return (
    <div className={`hex-board${className ? ` ${className}` : ''}`} style={{ ...style, ['--rows' as string]: rows, ['--cols' as string]: cols }}>
      {Array.from({ length: rows }, (_, row) =>
        Array.from({ length: cols }, (_, col) => {
          const c = cell({ row, col })
          return (
            <div
              key={`${row}-${col}`}
              className="hex-cell"
              style={{ ['--r' as string]: row, ['--c' as string]: col, ['--odd' as string]: row % 2 }}
              data-edge={c.edge ?? 'empty'}
              data-cost={c.cost}
              data-carry={c.carry || undefined}
              {...c.props}
            >
              <span className="hex-cell__glass" />
              {(c.edge ?? 'empty') === 'empty' && <EmptyHexMarks />}
              {c.content}
            </div>
          )
        })
      )}
      {overlay &&
        Array.from({ length: rows }, (_, row) =>
          Array.from({ length: cols }, (_, col) => {
            const o = overlay({ row, col })
            return o ? (
              <div key={`o-${row}-${col}`} className="hex-overlay" style={{ ['--r' as string]: row, ['--c' as string]: col, ['--odd' as string]: row % 2 }}>
                {o}
              </div>
            ) : null
          })
        )}
    </div>
  )
}
