// A meta comp's Guide and Conditions (comp format 9), as shown in the Team builder's Guide and
// Conditions cards (dev mode, editable) and on the Comp overview (everyone, read only).
//
// - Guide: four sections side by side ("When to play", Phase 1-3), each a text and champions
//   with no star levels (at most two rows of them). Display only: never read by comp
//   suggestions. The text scrolls inside its section; the title and champions stay put.
// - Conditions: three stacked rows (Items, Units with a star level, Augments). Structured data a
//   future comp suggestion algorithm reads.
// With `edit`, every part can be changed: a + in each row's / section's heading opens a picker;
// every chip works like Item priority's (components/edit-chips.tsx): click it (or its small × on
// hover) to remove it, drag it to reorder; a condition unit's stars set its level. Without it,
// it's read only and empty rows are left out.

import type { ReactNode } from 'react'
import { isConditionsEmpty, isGuideEmpty, GUIDE_LABEL, MAX_GUIDE_UNITS } from '../lib/comp-format'
import { useSetData } from '../lib/set-data'
import { type CompConditions, type CompGuide, GUIDE_SECTIONS, type GuideSectionKey } from '../types'
import { AugmentTile, ChampionArt, ItemIcon } from './game'
import { Plus, Star } from './icons'
import { EditChip, useReorder } from './edit-chips'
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
  /** A section's champions after a remove or a reorder. */
  onUnits: (section: GuideSectionKey, championIds: string[]) => void
}

/** A section's champions in edit mode: editable chips (click removes, drag reorders). */
function GuideUnitsEdit({ title, ids, onChange }: { title: string; ids: string[]; onChange: (next: string[]) => void }) {
  const { lk } = useSetData()
  const list = useReorder<HTMLDivElement>(ids, onChange)
  return (
    <div ref={list.ref} className="guide__units" role="group" aria-label={`${title} champions`}>
      {list.shown.map((id) => (
        <EditChip key={id} id={id} label={lk.champions.get(id)?.name ?? id} className="meta-unit--guide" list={list} onRemove={() => onChange(ids.filter((x) => x !== id))}>
          <UnitArt championId={id} />
        </EditChip>
      ))}
    </div>
  )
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
              {edit && (
                <>
                  <span className="guide__count mono">
                    {ids.length} / {MAX_GUIDE_UNITS}
                  </span>
                  {ids.length < MAX_GUIDE_UNITS && <AddButton label={`Add a champion to ${title}`} onClick={() => edit.onAdd(key)} />}
                </>
              )}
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
            {edit ? (
              <GuideUnitsEdit title={title} ids={ids} onChange={(next) => edit.onUnits(key, next)} />
            ) : (
              ids.length > 0 && (
                <div className="guide__units" role="group" aria-label={`${title} champions`}>
                  {ids.map((id) => (
                    <span key={id} className="meta-unit meta-unit--guide" role="img" aria-label={lk.champions.get(id)?.name ?? id}>
                      <UnitArt championId={id} />
                    </span>
                  ))}
                </div>
              )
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

/** One Conditions row's chips: read only, or editable chips (click removes, drag reorders). */
function CondChips<T>({
  list,
  idOf,
  onChange,
  edit,
  render
}: {
  list: T[]
  idOf: (x: T) => string
  onChange: (next: T[]) => void
  edit: boolean
  /** The chip's label, its look, and what goes under it (a unit's stars). */
  render: (x: T) => { label: string; body: ReactNode; className: string; after?: ReactNode } | null
}) {
  const ids = list.map(idOf)
  const byId = new Map(list.map((x) => [idOf(x), x]))
  const reorder = useReorder<HTMLDivElement>(ids, (next) => onChange(next.map((id) => byId.get(id)!)))
  if (list.length === 0) return <div className="conds__chips"><span className="conds__empty">None yet</span></div>
  return (
    <div ref={reorder.ref} className="conds__chips scroll-area">
      {(edit ? reorder.shown : ids).map((id) => {
        const x = byId.get(id)!
        const r = render(x)
        if (!r) return null
        return edit ? (
          <EditChip key={id} id={id} label={r.label} className={`meta-chip ${r.className}`} list={reorder} onRemove={() => onChange(list.filter((y) => idOf(y) !== id))} after={r.after}>
            {r.body}
          </EditChip>
        ) : (
          <span key={id} className={`meta-chip ${r.className}`} role="group" aria-label={r.label}>
            {r.body}
            {r.after}
          </span>
        )
      })}
    </div>
  )
}

export function ConditionRows({ conditions, edit }: { conditions: CompConditions; edit?: ConditionsEdit }) {
  const { lk, augments } = useSetData()
  const tip = useTooltip()
  const c = conditions
  const set = (patch: Partial<CompConditions>): void => edit?.onChange({ ...c, ...patch })
  const stars = (u: CompConditions['units'][number], name: string): ReactNode => (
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
  )
  const id = (x: string): string => x
  const rows: { kind: ConditionKind; label: string; count: number; chips: ReactNode }[] = [
    {
      kind: 'items',
      label: 'Items',
      count: c.itemIds.length,
      chips: (
        <CondChips
          list={c.itemIds}
          idOf={id}
          edit={!!edit}
          onChange={(itemIds) => set({ itemIds })}
          render={(x) => ({ label: lk.items.get(x)?.name ?? x, className: 'meta-chip--item', body: <ItemIcon item={lk.items.get(x)} /> })}
        />
      )
    },
    {
      kind: 'units',
      label: 'Units',
      count: c.units.length,
      chips: (
        <CondChips
          list={c.units}
          idOf={(u) => u.championId}
          edit={!!edit}
          onChange={(units) => set({ units })}
          render={(u) => {
            const name = lk.champions.get(u.championId)?.name ?? u.championId
            return { label: `${u.star}-star ${name}`, className: 'meta-unit', body: <UnitArt championId={u.championId} />, after: stars(u, name) }
          }}
        />
      )
    },
    {
      kind: 'augments',
      label: 'Augments',
      count: c.augmentIds.length,
      chips: (
        <CondChips
          list={c.augmentIds}
          idOf={id}
          edit={!!edit}
          onChange={(augmentIds) => set({ augmentIds })}
          render={(x) => {
            const a = augments.get(x)
            return a ? { label: a.name, className: 'meta-chip--augment', body: <AugmentTile augment={a} size="xs" tip={tip({ kind: 'augment', id: x })} /> } : null
          }}
        />
      )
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
            {r.chips}
          </section>
        ))}
    </div>
  )
}

export { isConditionsEmpty, isGuideEmpty }
