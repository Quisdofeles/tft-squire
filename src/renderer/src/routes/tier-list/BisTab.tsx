// Team compositions > Best in slot. Not a tier list: a grid of every champion in the set, each
// with its best build (3 items) under the portrait, filtered by the toolbar's search and the cost
// chips here. Click a champion for its detail view: its ranked builds (3 items each, at most 8).
//
// Meta data: data/sets/<set-id>/best-in-slot.json (set.bestInSlot), nothing worked out from the
// comps. Users only view it. Dev mode: the detail view adds, edits, reorders and removes builds,
// saved into the repo file right away (published with `npm run publish-meta`).
// Champions without builds show "No builds yet" (dim text; the portrait stays full color).
//
// Only the champion grid scrolls: the page header, tabs, search and cost chips stay put, and the
// scroll area ends level with the bottom of the sidebar (the page is .page--fill). No scrollbar is
// drawn; the wheel, trackpad, keyboard (it's focusable) and dragging still scroll it. A soft fade
// cuts the grid off at the bottom (and at the top once scrolled).

import { useEffect, useRef, useState } from 'react'
import { ItemIcon, UnitHex } from '../../components/game'
import { ArrowDown, ArrowUp, Check, Pencil, Plus, Search, Trash } from '../../components/icons'
import { Modal } from '../../components/Modal'
import { useToast } from '../../components/Toast'
import { useTextTip } from '../../components/tooltip'
import { isDev } from '../../lib/mode'
import { usePatchSet, useSetData } from '../../lib/set-data'
import { BIS_BUILD_SIZE, type Champion, type ChampionBis, type ChampionCost, type ItemKind, MAX_BIS_BUILDS } from '../../types'

const COSTS: ChampionCost[] = [1, 2, 3, 4, 5, 7]
const NO_BIS: ChampionBis = { builds: [] }
/** A press that moves further than this (px) is a drag-scroll, not a click. */
const DRAG_SLOP = 5

export function BisTab({ search, costs, setCosts }: { search: string; costs: number[]; setCosts: (c: number[]) => void }) {
  const { set, lk } = useSetData()
  const [open, setOpen] = useState<string | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const scrolled = useDragScroll(scroller)
  const q = search.trim().toLowerCase()
  const shown = set.champions.filter(
    (c) =>
      (!costs.length || costs.includes(c.cost)) &&
      (!q || c.name.toLowerCase().includes(q) || c.traits.some((t) => lk.traits.get(t)?.name.toLowerCase().includes(q)))
  )
  const toggleCost = (cost: number): void => setCosts(costs.includes(cost) ? costs.filter((c) => c !== cost) : [...costs, cost])
  const bis = (id: string): ChampionBis => set.bestInSlot?.[id] ?? NO_BIS
  const opened = open ? lk.champions.get(open) : undefined
  return (
    <div className="tl-bis">
      <div className="tl-subbar">
        <div className="tl-subtabs" role="group" aria-label="Cost">
          <button className="chip" aria-pressed={costs.length === 0} onClick={() => setCosts([])}>
            All
          </button>
          {COSTS.map((cost) => (
            <button key={cost} className="chip mono" data-cost={cost} aria-pressed={costs.includes(cost)} onClick={() => toggleCost(cost)}>
              <span className="cost-dot" />
              {cost}
            </button>
          ))}
        </div>
      </div>
      <div ref={scroller} className="tl-bis__scroll" tabIndex={0} aria-label="Champions" data-scrolled={scrolled || undefined}>
        {shown.length === 0 ? (
          <div className="card page-state">
            <p className="page-state__text">No champions match.</p>
          </div>
        ) : (
          COSTS.map((cost) => {
            const group = shown.filter((c) => c.cost === cost).sort((a, b) => a.name.localeCompare(b.name))
            if (!group.length) return null
            return (
              <section key={cost} className="tl-bis__group" aria-label={`${cost}-cost`}>
                <div className="tl-bis__divider mono" data-cost={cost}>
                  <span className="cost-dot" />
                  {cost}-cost
                </div>
                <div className="tl-bis__grid">
                  {group.map((c) => (
                    <BisTile key={c.id} champion={c} bis={bis(c.id)} onOpen={() => setOpen(c.id)} />
                  ))}
                </div>
              </section>
            )
          })
        )}
      </div>
      {opened && <BisDetail champion={opened} bis={bis(opened.id)} onClose={() => setOpen(null)} />}
    </div>
  )
}

/**
 * Drag to scroll (the grid has no scrollbar to grab). A press that moves more than DRAG_SLOP
 * scrolls instead of clicking the tile under it. Returns whether the area is scrolled down (for
 * the top fade).
 */
function useDragScroll(ref: React.RefObject<HTMLDivElement | null>): boolean {
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let start: { y: number; top: number; id: number } | null = null
    let dragged = false
    // Moves and the release are followed on the window, so the drag keeps going when the pointer
    // leaves the grid (above it, onto the header, or out of the window).
    const move = (e: PointerEvent): void => {
      if (!start || e.pointerId !== start.id) return
      const dy = e.clientY - start.y
      if (!dragged && Math.abs(dy) < DRAG_SLOP) return
      if (!dragged) {
        dragged = true
        el.dataset.dragging = 'true'
      }
      el.scrollTop = start.top - dy
    }
    const up = (e: PointerEvent): void => {
      if (!start || e.pointerId !== start.id) return
      start = null
      delete el.dataset.dragging
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
    }
    const down = (e: PointerEvent): void => {
      if (e.button !== 0) return
      start = { y: e.clientY, top: el.scrollTop, id: e.pointerId }
      dragged = false
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', up)
      window.addEventListener('pointercancel', up)
    }
    // A drag ends with a click on whatever is under the pointer: swallow that one.
    const click = (e: MouseEvent): void => {
      if (!dragged) return
      dragged = false
      e.preventDefault()
      e.stopPropagation()
    }
    const onScroll = (): void => setScrolled(el.scrollTop > 0)
    el.addEventListener('pointerdown', down)
    el.addEventListener('click', click, true)
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      el.removeEventListener('pointerdown', down)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      el.removeEventListener('click', click, true)
      el.removeEventListener('scroll', onScroll)
    }
  }, [ref])
  return scrolled
}

function BisTile({ champion, bis, onOpen }: { champion: Champion; bis: ChampionBis; onOpen: () => void }) {
  const { lk } = useSetData()
  // The grid shows the best build (the first one).
  const best = (bis.builds[0] ?? []).filter((id) => lk.items.has(id))
  return (
    <button className="tl-bis__tile glass" data-empty={!best.length || undefined} aria-label={`${champion.name}: best items`} onClick={onOpen}>
      <UnitHex champion={champion} size="md" />
      <span className="tl-bis__name truncate">{champion.name}</span>
      <span className="tl-bis__best">
        {best.length > 0 ? (
          best.map((id, i) => (
            <span key={`${id}-${i}`} className="tl-bis__item">
              <ItemIcon item={lk.items.get(id)} />
            </span>
          ))
        ) : (
          <span className="tl-bis__none">No builds yet</span>
        )}
      </span>
    </button>
  )
}

function BisDetail({ champion, bis, onClose }: { champion: Champion; bis: ChampionBis; onClose: () => void }) {
  const { set, lk } = useSetData()
  const patchSet = usePatchSet()
  const toast = useToast()
  const textTip = useTextTip()
  const dev = __SQUIRE_DEV__ && isDev()
  /** Dev: the build being edited (its index; builds.length = a new one), or null. */
  const [editing, setEditing] = useState<number | null>(null)
  const builds = bis.builds.filter((b) => b.every((id) => lk.items.has(id)))

  /** Dev mode: save this champion's builds into best-in-slot.json and update the page. */
  const save = async (next: string[][]): Promise<boolean> => {
    try {
      await window.squire.dev!.saveBestInSlot(set.manifest.setId, champion.id, next)
      patchSet((s) => ({ ...s, bestInSlot: { ...s.bestInSlot, [champion.id]: { builds: next } } }))
      return true
    } catch (err) {
      console.error('Saving Best in slot failed', err)
      toast('Saving failed. Please try again.', 'danger')
      return false
    }
  }
  const move = (i: number, dir: -1 | 1): void => {
    const next = [...builds]
    ;[next[i], next[i + dir]] = [next[i + dir], next[i]]
    save(next)
  }

  return (
    <Modal title={champion.name} onClose={onClose} size="lg" className="bis-detail">
      <div className="bis-detail__body scroll-area">
        <div className="bis-detail__who">
          <UnitHex champion={champion} size="lg" />
        </div>
        <section className="bis-detail__section" aria-label="Best builds">
          <h3 className="card__title card__title--sm">Best builds</h3>
          {builds.length === 0 ? (
            <p className="empty-note bis-detail__empty">No best in slot for {champion.name} yet.</p>
          ) : (
            <ol className="bis-detail__builds">
              {builds.map((b, i) => (
                <li key={`${b.join('|')}-${i}`} className="bis-detail__build" data-dev={dev || undefined}>
                  <span className="bis-detail__rank mono">{i + 1}</span>
                  <span className="bis-detail__items">
                    {b.map((id, n) => (
                      <span key={`${id}-${n}`} className="bis-detail__item">
                        <ItemIcon item={lk.items.get(id)} />
                      </span>
                    ))}
                  </span>
                  <span className="bis-detail__names">{b.map((id) => lk.items.get(id)?.name ?? id).join(' · ')}</span>
                  {dev && (
                    <span className="bis-detail__actions">
                      <button className="icon-btn icon-btn--sm" aria-label="Move up" {...textTip('Move up')} disabled={i === 0} onClick={() => move(i, -1)}>
                        <ArrowUp />
                      </button>
                      <button className="icon-btn icon-btn--sm" aria-label="Move down" {...textTip('Move down')} disabled={i === builds.length - 1} onClick={() => move(i, 1)}>
                        <ArrowDown />
                      </button>
                      <button className="icon-btn icon-btn--sm" aria-label="Edit build" {...textTip('Edit')} onClick={() => setEditing(i)}>
                        <Pencil />
                      </button>
                      <button className="icon-btn icon-btn--sm btn--danger" aria-label="Remove build" {...textTip('Remove')} onClick={() => save(builds.filter((_, n) => n !== i))}>
                        <Trash />
                      </button>
                    </span>
                  )}
                </li>
              ))}
            </ol>
          )}
          {dev &&
            (editing !== null ? (
              <BuildEditor
                key={editing}
                initial={builds[editing] ?? []}
                isNew={editing >= builds.length}
                onCancel={() => setEditing(null)}
                onSave={async (build) => {
                  const next = [...builds]
                  next[editing] = build
                  if (await save(next)) setEditing(null)
                }}
              />
            ) : (
              <button className="btn btn--sm bis-detail__add" disabled={builds.length >= MAX_BIS_BUILDS} onClick={() => setEditing(builds.length)}>
                <Plus />
                {builds.length >= MAX_BIS_BUILDS ? `At most ${MAX_BIS_BUILDS} builds` : 'Add build'}
              </button>
            ))}
        </section>
      </div>
    </Modal>
  )
}

/** Item kinds a build can use (not components or support items). */
const BUILD_KINDS: ItemKind[] = ['completed', 'radiant', 'artifact', 'emblem']
const KIND_LABEL: Record<string, string> = { completed: 'Craftables', radiant: 'Radiants', artifact: 'Artifacts', emblem: 'Emblems' }

/**
 * Dev mode: pick a build's 3 items. Click a slot to choose which one the next item fills (else
 * the first empty slot); click a filled slot's item again to clear it.
 */
function BuildEditor({ initial, isNew, onSave, onCancel }: { initial: string[]; isNew: boolean; onSave: (build: string[]) => void; onCancel: () => void }) {
  const { set, lk } = useSetData()
  const [slots, setSlots] = useState<(string | null)[]>(() => Array.from({ length: BIS_BUILD_SIZE }, (_, i) => initial[i] ?? null))
  const [active, setActive] = useState(0)
  const [kind, setKind] = useState<ItemKind>('completed')
  const [q, setQ] = useState('')
  const query = q.trim().toLowerCase()
  const options = set.items
    .filter((i) => (query ? BUILD_KINDS.includes(i.kind) : i.kind === kind))
    .filter((i) => !query || i.name.toLowerCase().includes(query))
    .sort((a, b) => a.name.localeCompare(b.name))
  const pick = (id: string): void => {
    const next = [...slots]
    next[active] = id
    setSlots(next)
    const empty = next.findIndex((s, i) => !s && i !== active)
    setActive(empty >= 0 ? empty : active)
  }
  const full = slots.every((s): s is string => !!s)
  return (
    <div className="bis-editor" aria-label={isNew ? 'New build' : 'Edit build'}>
      <div className="bis-editor__slots" role="group" aria-label="Build items">
        {slots.map((id, i) => (
          <button
            key={i}
            className="bis-editor__slot"
            aria-pressed={active === i}
            aria-label={id ? `Slot ${i + 1}: ${lk.items.get(id)?.name ?? id}` : `Slot ${i + 1}: empty`}
            onClick={() => (active === i && id ? setSlots(slots.map((s, n) => (n === i ? null : s))) : setActive(i))}
          >
            {id ? <ItemIcon item={lk.items.get(id)} /> : <span className="bis-editor__empty mono">{i + 1}</span>}
          </button>
        ))}
        <span className="bis-editor__buttons">
          <button className="btn btn--sm" onClick={onCancel}>
            Cancel
          </button>
          <button className="btn btn--sm btn--primary" disabled={!full} onClick={() => full && onSave(slots)}>
            <Check />
            {isNew ? 'Add build' : 'Save build'}
          </button>
        </span>
      </div>
      <div className="bis-editor__filters">
        <div className="tl-subtabs" role="tablist" aria-label="Item type">
          {BUILD_KINDS.map((k) => (
            <button key={k} className="chip" role="tab" aria-selected={kind === k && !query} aria-pressed={kind === k && !query} onClick={() => (setKind(k), setQ(''))}>
              {KIND_LABEL[k]}
            </button>
          ))}
        </div>
        <label className="search bis-editor__search">
          <Search />
          <input className="field" type="search" placeholder="Search items" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
      </div>
      <div className="bis-editor__options">
        {options.length === 0 && <p className="empty-note">No items match.</p>}
        {options.map((i) => (
          <button key={i.id} className="bis-editor__option" aria-label={`Add ${i.name}`} onClick={() => pick(i.id)}>
            <span className="bis-detail__item">
              <ItemIcon item={i} />
            </span>
            <span className="truncate">{i.name}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
