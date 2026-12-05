// "Overview details" dialog (opened from the How to play card): the Comp overview's extras that
// have no card of their own in the Team builder. Playstyle, augment path, level 9 adds, early and
// flex units, alt item builds, and the Stage 2 / 3 / 4 notes.
// Structured choices go through the planner reducer (undoable); stage text lives in `details`
// like the other notes.

import { useState } from 'react'
import { ChampionArt, ItemIcon } from '../../../components/game'
import { ChevronRight, Plus, X } from '../../../components/icons'
import { Modal } from '../../../components/Modal'
import { Select } from '../../../components/Select'
import {
  AUGMENT_PATH_LABEL,
  AUGMENT_PATH_STEPS,
  DIFFICULTIES,
  DIFFICULTY_LABEL,
  MAX_ALT_BUILDS,
  MAX_ALT_ITEMS,
  MAX_AUGMENT_PATH,
  MAX_EARLY,
  MAX_FLEX,
  MAX_LEVEL9,
  SPEED_LABEL,
  SPEEDS,
  STAGE_TITLES
} from '../../../lib/comp-format'
import type { Champion } from '../../../types'
import type { Details } from './comp'
import { usePlanner } from './context'
import { ChampionPicker, ItemPicker } from './Pickers'

type UnitList = 'level9' | 'earlyUnits' | 'flexUnits'

const UNIT_LISTS: { key: UnitList; label: string; hint: string; max: number }[] = [
  { key: 'level9', label: 'Level 9 add', hint: 'Shown after the final board.', max: MAX_LEVEL9 },
  { key: 'earlyUnits', label: 'Early units', hint: 'What to play in stage 2–3.', max: MAX_EARLY },
  { key: 'flexUnits', label: 'Flex units', hint: 'Champions that can swap in.', max: MAX_FLEX }
]

type Picker = { kind: 'units'; list: UnitList } | { kind: 'altChampion' } | { kind: 'altItem'; row: number }

export function OverviewDetailsDialog({ details, setDetails, onClose }: { details: Details; setDetails: (d: Details) => void; onClose: () => void }) {
  const { set, lk, doc, dispatch } = usePlanner()
  const [picker, setPicker] = useState<Picker | null>(null)
  const byCost = (a: Champion, b: Champion): number => a.cost - b.cost || a.name.localeCompare(b.name)

  // Pickers replace the dialog while open (one modal at a time), then it comes back.
  if (picker?.kind === 'units') {
    const taken = new Set(doc[picker.list])
    return (
      <ChampionPicker
        title={`Add to ${UNIT_LISTS.find((l) => l.key === picker.list)!.label.toLowerCase()}`}
        champions={set.champions.filter((c) => !taken.has(c.id)).sort(byCost)}
        onPick={(id) => {
          dispatch({ type: 'setExtras', patch: { [picker.list]: [...doc[picker.list], id] } })
          setPicker(null)
        }}
        onClose={() => setPicker(null)}
      />
    )
  }
  if (picker?.kind === 'altChampion') {
    return (
      <ChampionPicker
        title="Alt build for"
        champions={[...set.champions].sort(byCost)}
        onPick={(id) => {
          dispatch({ type: 'setExtras', patch: { altBuilds: [...doc.altBuilds, { championId: id, itemIds: [] }] } })
          setPicker(null)
        }}
        onClose={() => setPicker(null)}
      />
    )
  }
  if (picker?.kind === 'altItem') {
    const row = doc.altBuilds[picker.row]
    return (
      <ItemPicker
        title={`Item for ${lk.champions.get(row?.championId ?? '')?.name ?? 'this build'}`}
        onPick={(id) => {
          const altBuilds = doc.altBuilds.map((r, i) => (i === picker.row ? { ...r, itemIds: [...r.itemIds, id].slice(0, MAX_ALT_ITEMS) } : r))
          dispatch({ type: 'setExtras', patch: { altBuilds } })
          setPicker(null)
        }}
        onClose={() => setPicker(null)}
      />
    )
  }

  const path = doc.augmentPath
  const setStage = (i: number, patch: Partial<Details['stages'][number]>): void =>
    setDetails({ ...details, stages: details.stages.map((st, n) => (n === i ? { ...st, ...patch } : st)) })

  return (
    <Modal
      title="Overview details"
      onClose={onClose}
      size="lg"
      footer={
        <button className="btn btn--primary" onClick={onClose}>
          Done
        </button>
      }
    >
      <div className="extras scroll-area">
        <section className="extras__section">
          <h3 className="extras__title">Playstyle</h3>
          <div className="extras__row">
            <Select
              label="Speed"
              placeholder="Speed"
              value={doc.playstyle.speed}
              options={SPEEDS.map((s) => ({ value: s, label: SPEED_LABEL[s] }))}
              onChange={(speed) => dispatch({ type: 'setPlaystyle', playstyle: { ...doc.playstyle, speed } })}
            />
            <Select
              label="Difficulty"
              placeholder="Difficulty"
              value={doc.playstyle.difficulty}
              options={DIFFICULTIES.map((d) => ({ value: d, label: DIFFICULTY_LABEL[d] }))}
              onChange={(difficulty) => dispatch({ type: 'setPlaystyle', playstyle: { ...doc.playstyle, difficulty } })}
            />
          </div>
        </section>

        <section className="extras__section">
          <h3 className="extras__title">
            Augment path <span className="extras__hint">Up to {MAX_AUGMENT_PATH}, in order</span>
          </h3>
          <div className="extras__row">
            {path.map((step, i) => (
              <span key={`${step}-${i}`} className="extras__step">
                {i > 0 && <ChevronRight className="prow__arrow" />}
                <button
                  className="chip chip--selected"
                  aria-label={`Remove ${AUGMENT_PATH_LABEL[step]}`}
                  onClick={() => dispatch({ type: 'setExtras', patch: { augmentPath: path.filter((_, n) => n !== i) } })}
                >
                  {AUGMENT_PATH_LABEL[step]}
                  <X className="chip__x" />
                </button>
              </span>
            ))}
            {path.length < MAX_AUGMENT_PATH &&
              AUGMENT_PATH_STEPS.map((step) => (
                <button key={step} className="chip extras__add-step" onClick={() => dispatch({ type: 'setExtras', patch: { augmentPath: [...path, step] } })}>
                  <Plus /> {AUGMENT_PATH_LABEL[step]}
                </button>
              ))}
          </div>
        </section>

        <div className="extras__units">
          {UNIT_LISTS.map((l) => (
            <section key={l.key} className="extras__section">
              <h3 className="extras__title">
                {l.label} <span className="extras__hint">{l.hint}</span>
              </h3>
              <div className="extras__row">
                {doc[l.key].map((id) => {
                  const c = lk.champions.get(id)
                  if (!c) return null
                  return (
                    <button
                      key={id}
                      className="extras__unit"
                      data-cost={c.cost}
                      aria-label={`Remove ${c.name}`}
                      onClick={() => dispatch({ type: 'setExtras', patch: { [l.key]: doc[l.key].filter((x) => x !== id) } })}
                    >
                      <ChampionArt champion={c} variant="portrait" />
                    </button>
                  )
                })}
                {doc[l.key].length < l.max && (
                  <button className="extras__unit extras__unit--add" aria-label={`Add to ${l.label.toLowerCase()}`} onClick={() => setPicker({ kind: 'units', list: l.key })}>
                    <Plus />
                  </button>
                )}
              </div>
            </section>
          ))}
        </div>

        <section className="extras__section">
          <h3 className="extras__title">
            Alt builds <span className="extras__hint">Other item builds, best first</span>
          </h3>
          <div className="extras__builds">
            {doc.altBuilds.map((r, i) => {
              const c = lk.champions.get(r.championId)
              if (!c) return null
              return (
                <div key={`${r.championId}-${i}`} className="extras__build inset">
                  <span className="prow__portrait" data-cost={c.cost} aria-hidden>
                    <ChampionArt champion={c} variant="portrait" />
                  </span>
                  <span className="extras__build-name truncate">{c.name}</span>
                  <span className="prow__items">
                    {r.itemIds.map((id, n) => (
                      <button
                        key={`${id}-${n}`}
                        className="prow__item"
                        aria-label={`Remove ${lk.items.get(id)?.name ?? id}`}
                        onClick={() =>
                          dispatch({
                            type: 'setExtras',
                            patch: { altBuilds: doc.altBuilds.map((x, k) => (k === i ? { ...x, itemIds: x.itemIds.filter((_, m) => m !== n) } : x)) }
                          })
                        }
                      >
                        <ItemIcon item={lk.items.get(id)} />
                      </button>
                    ))}
                    {r.itemIds.length < MAX_ALT_ITEMS && (
                      <button className="prow__empty" aria-label="Add an item" onClick={() => setPicker({ kind: 'altItem', row: i })}>
                        <Plus />
                      </button>
                    )}
                  </span>
                  <button
                    className="icon-btn icon-btn--sm icon-btn--bare"
                    aria-label={`Remove ${c.name}'s alt build`}
                    onClick={() => dispatch({ type: 'setExtras', patch: { altBuilds: doc.altBuilds.filter((_, k) => k !== i) } })}
                  >
                    <X />
                  </button>
                </div>
              )
            })}
            {doc.altBuilds.length < MAX_ALT_BUILDS && (
              <button className="btn btn--dashed btn--block" onClick={() => setPicker({ kind: 'altChampion' })}>
                <Plus /> Add an alt build
              </button>
            )}
          </div>
        </section>

        <section className="extras__section">
          <h3 className="extras__title">Stages</h3>
          <div className="extras__stages">
            {STAGE_TITLES.map((title, i) => (
              <div key={title} className="extras__stage">
                <div className="extras__stage-head">
                  <span className="extras__stage-title">{title}</span>
                  <input
                    className="field extras__levels mono"
                    placeholder="lv 4–6"
                    aria-label={`${title} levels`}
                    maxLength={12}
                    value={details.stages[i]?.levels ?? ''}
                    onChange={(e) => setStage(i, { levels: e.target.value })}
                  />
                </div>
                <textarea
                  className="field extras__stage-text"
                  aria-label={`${title} notes`}
                  placeholder="What to do this stage."
                  value={details.stages[i]?.text ?? ''}
                  onChange={(e) => setStage(i, { text: e.target.value })}
                />
              </div>
            ))}
          </div>
        </section>
      </div>
    </Modal>
  )
}
