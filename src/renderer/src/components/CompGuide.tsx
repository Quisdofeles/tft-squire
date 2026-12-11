// A meta comp's Guide and Conditions (comp format 9), as shown in the Team builder's Guide and
// Conditions cards (dev mode, editable) and on the Comp overview (everyone, read only).
//
// - Guide: four sections side by side ("When to play", Phase 1-3), each a text and champions
//   with no star levels (at most two rows of them). Display only: never read by comp
//   suggestions. The text scrolls inside its section; the title and champions stay put.
// - Conditions: three stacked rows (Items, Units with a star level, Augments). Structured data a
//   future comp suggestion algorithm reads.
// With `edit`, every part can be changed: a + per row / section opens a picker, a guide champion
// is removed by clicking it, a condition chip by the small × that shows on hover (or focus), and
// a unit's stars set its level. Without it, it's read only and empty rows are left out.

import type { ReactNode } from 'react'
import { isConditionsEmpty, isGuideEmpty, GUIDE_LABEL, MAX_GUIDE_UNITS } from '../lib/comp-format'
import { useSetData } from '../lib/set-data'
import { type CompConditions, type CompGuide, GUIDE_SECTIONS, type GuideSectionKey } from '../types'
import { AugmentTile, ChampionArt, ItemIcon } from './game'
import { Plus, Star, X } from './icons'
import { useTextTip, useTooltip } from './tooltip'

/** A small + button that opens a picker. */
function AddButton({ label, onClick, disabled }: { label: string; onClick: () => void; disabled?: boolean }) {
  const textTip = useTextTip()
  return (
    <button type="button" className="icon-btn icon-btn--sm meta-add" aria-label={label} disabled={disabled} {...textTip(label)} onClick={onClick}>
      <Plus />
    </button>
  )
}

/** A champion portrait in its cost ring. */
function UnitArt({ championId }: { championId: string }) {
  const { lk } = useSetData()
  const c = lk.champions.get(championId)
  return (
    <span className="meta-unit__art" data-cost={c?.cost}>
      {c ? <ChampionArt champion={c} variant="icon" /> : <span className="art art--empty" />}
    </span>
  )
}

// ---------- Guide ----------

export interface GuideEdit {
  /** The text per section (kept by the builder outside the undo history). */
  text: Record<GuideSectionKey, string>
  onText: (section: GuideSectionKey, text: string) => void
  onAdd: (section: GuideSectionKey) => void
  onRemove: (section: GuideSectionKey, championId: string) => void
}

export function GuideSections({ guide, edit }: { guide: CompGuide; edit?: GuideEdit }) {
  const { lk } = useSetData()
  return (
    <div className="guide">
      {GUIDE_SECTIONS.map((key) => {
        const title = GUIDE_LABEL[key]
        const ids = guide[key].championIds
        const text = edit ? edit.text[key] : guide[key].text
        return (
          <section key={key} className="guide__section" aria-label={title}>
            <div className="guide__head">
              <h3 className="guide__title">{title}</h3>
            </div>
            {edit ? (
              <textarea
                className="field guide__text scroll-area"
                aria-label={`${title} text`}
                placeholder={key === 'whenToPlay' ? 'When this comp is the right pick…' : `How to play ${title}…`}
                value={text}
                onChange={(e) => edit.onText(key, e.target.value)}
              />
            ) : (
              <p className="guide__text guide__text--read scroll-area">{text}</p>
            )}
            {(edit || ids.length > 0) && (
              <div className="guide__units" role="group" aria-label={`${title} champions`}>
                {ids.map((id) => {
                  const name = lk.champions.get(id)?.name ?? id
                  return edit ? (
                    <button key={id} type="button" className="meta-unit meta-unit--guide" aria-label={`Remove ${name} from ${title}`} onClick={() => edit.onRemove(key, id)}>
                      <UnitArt championId={id} />
                    </button>
                  ) : (
                    <span key={id} className="meta-unit meta-unit--guide" role="img" aria-label={name}>
                      <UnitArt championId={id} />
                    </span>
                  )
                })}
                {/* Full (two rows): no + (it would start a third row); removing one brings it back. */}
                {edit && ids.length < MAX_GUIDE_UNITS && <AddButton label={`Add a champion to ${title}`} onClick={() => edit.onAdd(key)} />}
              </div>
            )}
          </section>
        )
      })}
    </div>
  )
}

// ---------- Conditions ----------

export type ConditionKind = 'items' | 'units' | 'augments'

export interface ConditionsEdit {
  onAdd: (kind: ConditionKind) => void
  onChange: (next: CompConditions) => void
}

/** A chip with a small × on hover (edit mode). */
function Removable({ label, onRemove, children, className }: { label: string; onRemove?: () => void; children: ReactNode; className: string }) {
  if (!onRemove)
    return (
      <span className={className} role="group" aria-label={label}>
        {children}
      </span>
    )
  return (
    <span className={`${className} meta-chip--edit`} role="group" aria-label={label}>
      {children}
      <button type="button" className="meta-chip__x" aria-label={`Remove ${label}`} onClick={onRemove}>
        <X />
      </button>
    </span>
  )
}

export function ConditionRows({ conditions, edit }: { conditions: CompConditions; edit?: ConditionsEdit }) {
  const { lk, augments } = useSetData()
  const tip = useTooltip()
  const c = conditions
  const set = (patch: Partial<CompConditions>): void => edit?.onChange({ ...c, ...patch })
  const rows: { kind: ConditionKind; label: string; count: number; chips: ReactNode }[] = [
    {
      kind: 'items',
      label: 'Items',
      count: c.itemIds.length,
      chips: c.itemIds.map((id) => {
        const item = lk.items.get(id)
        return (
          <Removable key={id} className="meta-chip meta-chip--item" label={item?.name ?? id} onRemove={edit && (() => set({ itemIds: c.itemIds.filter((x) => x !== id) }))}>
            <ItemIcon item={item} />
          </Removable>
        )
      })
    },
    {
      kind: 'units',
      label: 'Units',
      count: c.units.length,
      chips: c.units.map((u) => {
        const name = lk.champions.get(u.championId)?.name ?? u.championId
        return (
          <Removable
            key={u.championId}
            className="meta-chip meta-unit"
            label={`${u.star}-star ${name}`}
            onRemove={edit && (() => set({ units: c.units.filter((x) => x.championId !== u.championId) }))}
          >
            <UnitArt championId={u.championId} />
            <span className="meta-unit__stars" role={edit ? 'group' : 'img'} aria-label={`${u.star}-star`}>
              {([1, 2, 3] as const).map((n) =>
                edit ? (
                  <button
                    key={n}
                    type="button"
                    className="meta-unit__star"
                    data-filled={n <= u.star || undefined}
                    aria-label={`${name}: ${n}-star`}
                    aria-pressed={u.star === n}
                    onClick={() => set({ units: c.units.map((x) => (x.championId === u.championId ? { ...x, star: n } : x)) })}
                  >
                    <Star filled={n <= u.star} />
                  </button>
                ) : (
                  <span key={n} className="meta-unit__star" data-filled={n <= u.star || undefined}>
                    <Star filled={n <= u.star} />
                  </span>
                )
              )}
            </span>
          </Removable>
        )
      })
    },
    {
      kind: 'augments',
      label: 'Augments',
      count: c.augmentIds.length,
      chips: c.augmentIds.map((id) => {
        const a = augments.get(id)
        if (!a) return null
        return (
          <Removable key={id} className="meta-chip meta-chip--augment" label={a.name} onRemove={edit && (() => set({ augmentIds: c.augmentIds.filter((x) => x !== id) }))}>
            <AugmentTile augment={a} size="xs" tip={tip({ kind: 'augment', id })} />
          </Removable>
        )
      })
    }
  ]
  return (
    <div className="conds">
      {rows
        .filter((r) => edit || r.count > 0)
        .map((r) => (
          <section key={r.kind} className="conds__row" aria-label={r.label}>
            <div className="conds__head">
              <h3 className="conds__label">{r.label}</h3>
              {edit && <AddButton label={`Add ${r.label.toLowerCase()}`} onClick={() => edit.onAdd(r.kind)} />}
            </div>
            <div className="conds__chips scroll-area">
              {r.count === 0 ? <span className="conds__empty">None yet</span> : r.chips}
            </div>
          </section>
        ))}
    </div>
  )
}

export { isConditionsEmpty, isGuideEmpty }
