// Team compositions > Best in slot. Not a tier list: a grid of every champion in the set, each
// with its best three items under the portrait, filtered by the toolbar's search and the cost
// chips here. Click a champion for its detail view: its ranked full builds and ranked single items.
//
// The data is set by hand in data/sets/<set-id>/best-in-slot.json (loaded by the main process into
// set.bestInSlot); nothing here is worked out from the comps and nobody edits it in the app.
// Champions without an entry show "No builds yet" (dim text; the portrait stays full color).
//
// Only the champion grid scrolls: the page header, tabs, search and cost chips stay put, and the
// scroll area ends level with the bottom of the sidebar (the page is .page--fill). No scrollbar is
// drawn; the wheel, trackpad, keyboard (it's focusable) and dragging still scroll it. A soft fade
// cuts the grid off at the bottom (and at the top once scrolled).

import { useEffect, useRef, useState } from 'react'
import { ItemIcon, UnitHex } from '../../components/game'
import { Modal } from '../../components/Modal'
import { useSetData } from '../../lib/set-data'
import type { Champion, ChampionBis, ChampionCost } from '../../types'

const COSTS: ChampionCost[] = [1, 2, 3, 4, 5, 7]
const NO_BIS: ChampionBis = { top: [], builds: [], items: [] }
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
  const best = bis.top.filter((id) => lk.items.has(id))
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
  const { lk } = useSetData()
  const builds = bis.builds.map((b) => b.filter((id) => lk.items.has(id))).filter((b) => b.length > 0)
  const items = bis.items.filter((id) => lk.items.has(id))
  return (
    <Modal title={champion.name} onClose={onClose} size="lg" className="bis-detail">
      <div className="bis-detail__body scroll-area">
        <div className="bis-detail__who">
          <UnitHex champion={champion} size="lg" />
        </div>
        {!builds.length && !items.length ? (
          <p className="empty-note bis-detail__empty">No best in slot for {champion.name} yet.</p>
        ) : (
          <>
            <section className="bis-detail__section" aria-label="Best builds">
              <h3 className="card__title card__title--sm">Best builds</h3>
              {builds.length === 0 ? (
                <p className="empty-note">No full builds yet.</p>
              ) : (
                <ol className="bis-detail__builds">
                  {builds.map((b, i) => (
                    <li key={`${b.join('|')}-${i}`} className="bis-detail__build">
                      <span className="bis-detail__rank mono">{i + 1}</span>
                      <span className="bis-detail__items">
                        {b.map((id, n) => (
                          <span key={`${id}-${n}`} className="bis-detail__item">
                            <ItemIcon item={lk.items.get(id)} />
                          </span>
                        ))}
                      </span>
                      <span className="bis-detail__names">{b.map((id) => lk.items.get(id)?.name ?? id).join(' · ')}</span>
                    </li>
                  ))}
                </ol>
              )}
            </section>
            <section className="bis-detail__section" aria-label="Best items">
              <h3 className="card__title card__title--sm">Best items</h3>
              {items.length === 0 ? (
                <p className="empty-note">No single items yet.</p>
              ) : (
                <ol className="bis-detail__singles">
                  {items.map((id, i) => {
                    const item = lk.items.get(id)
                    return (
                      <li key={id} className="bis-detail__single">
                        <span className="bis-detail__rank mono">{i + 1}</span>
                        <span className="bis-detail__item">
                          <ItemIcon item={item} />
                        </span>
                        <span className="bis-detail__single-text">
                          <span className="bis-detail__single-name">{item?.name ?? id}</span>
                        </span>
                      </li>
                    )
                  })}
                </ol>
              )}
            </section>
          </>
        )}
      </div>
    </Modal>
  )
}
