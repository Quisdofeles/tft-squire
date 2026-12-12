// Team compositions (the sidebar's first page, route #/tier-list). Reference:
// docs/reference/redesign/1-tier-list.png and docs/reference/round-2/ (TFT Academy's rows).
// Tabs like TFT Academy's tier lists: Comps, Items, Augments, Best in slot. The tiled / row view
// toggle, the Set dropdown and the set's logo sit beside them. #/tier-list?tab=items opens a tab
// directly. Every tab shows its own "Updated" chip ("Not ranked yet" until first edited).
//   Comps:        every meta comp by its tier, plus the user's own comps they put on the tier list
//                 (person badge), with a Rising/Falling/New legend. Tiled (carry hexes in tier
//                 blocks) or rows (one full-width row per comp, like TFT Academy). Drag (or
//                 Alt+arrows) moves a comp; Ctrl+Z undoes. A plain click opens the Comp overview.
//   Items:        Craftables / Radiants / Artifacts / Emblems / Consumables. Click an item (not a
//                 consumable): the champions it's good on (ItemChampionsModal).
//   Augments:     search (by name), Rarity (Silver / Gold / Prismatic) and Category (Combat / Econ /
//                 Item) filters, combined; an augment in several categories shows under each. Dev mode: click an
//                 augment to set its categories (AugmentCategoriesModal).
//   Best in slot: not a tier list: every champion with its best build (BisTab.tsx). Search + cost
//                 filter.
//
// Dev mode vs user mode (CLAUDE.md, "Dev mode and user mode"):
//   dev:  edits the meta data (saved to the dev's draft, published from the Dev mode page). Comps
//         move between and inside tiers, "Edit tiers" sets item / augment tiers, Best in slot,
//         item champions and augment categories are editable.
//   user: meta data is read-only. Meta comps, items and augments can be reordered only inside
//         their tier, as the user's own order (user data, "Reset to default order" clears it);
//         the user's own comps move freely.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useDialogs } from '../../components/Dialog'
import { assetUrl } from '../../lib/assets'
import { Link, useSearchParams } from 'react-router'
import { AugmentTile, StatusHex } from '../../components/game'
import { Check, Grid, Pencil, Reset, Rows, Search, User } from '../../components/icons'
import { PageHeader } from '../../components/PageHeader'
import { Select } from '../../components/Select'
import { useToast } from '../../components/Toast'
import { TooltipProvider, type TipDesc } from '../../components/tooltip'
import { AugmentTip } from '../../components/tips'
import { SPEED_LABEL, SPEEDS } from '../../lib/comp-format'
import { isDev } from '../../lib/mode'
import { mergeOrder, reorderSubset } from '../../lib/ordering'
import { useSetChoice, useSetData, useSetState } from '../../lib/set-data'
import { timeAgo } from '../../lib/time'
import { useComps } from '../../lib/use-comps'
import {
  AUGMENT_CATEGORIES,
  AUGMENT_CATEGORY_LABEL,
  type AugmentCategory,
  type AugmentTier,
  type Comp,
  type CompEntry,
  COMP_TIERS,
  type CompTier,
  type CompTierPatch,
  emptyUserOrdering,
  type ItemKind,
  type OrderPart,
  placeIn,
  type PlaystyleSpeed,
  RANK_TIERS,
  type RankTier,
  type TierLists,
  type UserOrdering
} from '../../types'
import { applyPatches, canMove, devPatches, displayOrder, planMove } from './comp-moves'
import { AugmentCategoriesModal } from './AugmentCategoriesModal'
import { ItemChampionsModal } from './ItemChampionsModal'
import { BisTab } from './BisTab'
import { useDragScroll } from './drag-scroll'
import { CompsTab } from './CompsTab'
import { ItemSquare, type RankedEntry, RankedTab } from './RankedTab'
import type { View } from './TierRows'
import './tier-list.css'

type Tab = 'comps' | 'items' | 'augments' | 'bis'

const TABS: { key: Tab; label: string }[] = [
  { key: 'comps', label: 'Comps' },
  { key: 'items', label: 'Items' },
  { key: 'augments', label: 'Augments' },
  { key: 'bis', label: 'Best in slot' }
]

/** The page title follows the tab (the sidebar link still says Team compositions). Best in slot
 * is one word group in one color: no arrow, no tan second half. */
const TITLES: Record<Tab, [string, string?]> = {
  comps: ['Teams', 'Tier list'],
  items: ['Items', 'Tier list'],
  augments: ['Augments', 'Tier list'],
  bis: ['Best in slot']
}

const ITEM_CATEGORIES: { key: ItemKind; label: string }[] = [
  { key: 'completed', label: 'Craftables' },
  { key: 'radiant', label: 'Radiants' },
  { key: 'artifact', label: 'Artifacts' },
  { key: 'emblem', label: 'Emblems' },
  { key: 'consumable', label: 'Consumables' }
]

const AUGMENT_TIERS: { key: AugmentTier; label: string }[] = [
  { key: 'silver', label: 'Silver' },
  { key: 'gold', label: 'Gold' },
  { key: 'prismatic', label: 'Prismatic' }
]

const VIEW_KEY = 'squire.tierListView'

export default function TierListPage() {
  const s = useSetState()
  const { entries, error, setEntries } = useComps()
  const [params, setParams] = useSearchParams()
  const tab = (TABS.find((t) => t.key === params.get('tab'))?.key ?? 'comps') as Tab
  const setTab = (t: Tab): void => setParams(t === 'comps' ? {} : { tab: t }, { replace: true })
  const [view, setView] = useState<View>(() => (localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'grid'))
  useEffect(() => localStorage.setItem(VIEW_KEY, view), [view])

  const title = TITLES[tab]
  const ready = s.status === 'ready' && entries
  const body =
    s.status === 'error' ? (
      <div className="card page-state text-danger">Failed to load set data: {s.message}</div>
    ) : error ? (
      <div className="card page-state text-danger">{error}</div>
    ) : !ready ? (
      <div className="card page-state">Loading…</div>
    ) : null

  return (
    <div className={`page page--tier-list${tab !== 'comps' ? ' page--fill' : ''}`}>
      {body ? (
        <>
          <PageHeader first={title[0]} second={title[1]} />
          {body}
        </>
      ) : (
        <TierList tab={tab} setTab={setTab} view={view} setView={setView} entries={entries!} setEntries={setEntries} title={title} />
      )}
    </div>
  )
}

function TierList({
  tab,
  setTab,
  view,
  setView,
  entries,
  setEntries,
  title
}: {
  tab: Tab
  setTab: (t: Tab) => void
  view: View
  setView: (v: View) => void
  entries: CompEntry[]
  setEntries: (fn: (e: CompEntry[] | null) => CompEntry[] | null) => void
  title: [string, string?]
}) {
  const { set, lk, augments } = useSetData()
  const toast = useToast()
  const dialogs = useDialogs()
  const dev = isDev()
  const setId = set.manifest.setId
  // Meta comps, plus the user's own comps they put on their tier list (My comps toggle).
  const comps = useMemo(() => entries.map((e) => e.comp).filter((c) => (!c.setId || c.setId === setId) && c.onTierList), [entries, setId])

  // ---- The user's own order inside tiers (user mode only; dev mode edits the meta order). ----
  const [ordering, setOrdering] = useState<UserOrdering>(emptyUserOrdering)
  useEffect(() => {
    if (dev) return
    let live = true
    window.squire.ordering
      .get(setId)
      .then((o) => live && setOrdering(o))
      .catch((err: unknown) => console.error('Loading your tier order failed', err))
    return () => {
      live = false
    }
  }, [dev, setId])
  const saveOrdering = useCallback(
    async (part: OrderPart, tiers: UserOrdering[OrderPart]): Promise<void> => {
      setOrdering((o) => ({ ...o, [part]: { ...o[part], ...tiers } }))
      await window.squire.ordering.save(setId, part, tiers)
    },
    [setId]
  )
  const resetOrder = async (part: OrderPart): Promise<void> => {
    const ok = await dialogs.confirm({
      title: 'Reset to default order?',
      message: 'Your own order inside each tier goes back to the default order.',
      confirmLabel: 'Reset'
    })
    if (!ok) return
    try {
      await window.squire.ordering.reset(setId, part)
      setOrdering((o) => ({ ...o, [part]: {} }))
      if (part === 'comps') undoStack.current = []
      toast('Back to the default order')
    } catch (err) {
      console.error('Resetting the order failed', err)
      toast('Resetting the order failed. Please try again.', 'danger')
    }
  }
  const hasOrder = (part: OrderPart): boolean => Object.values(ordering[part]).some((l) => l && l.length > 0)

  // ---- Comps filters (search + playstyle). ----
  const [q, setQ] = useState('')
  const [speed, setSpeed] = useState<PlaystyleSpeed | null>(null)
  const query = q.trim().toLowerCase()
  const display = useMemo(() => displayOrder(comps, dev ? null : ordering.comps), [comps, dev, ordering.comps])
  const shown = COMP_TIERS.flatMap((t) => display[t])
    .filter((c) => !speed || c.playstyle.speed === speed)
    .filter((c) => !query || c.name.toLowerCase().includes(query) || c.board.some((u) => lk.champions.get(u.championId)?.name.toLowerCase().includes(query)))

  // ---- Moving comps between / inside tiers (drag and drop, Alt+arrows). Saved right away. ----
  // Each undo entry puts one move back (and returns whether that worked).
  const undoStack = useRef<(() => Promise<boolean>)[]>([])
  const rankedScroller = useRef<HTMLDivElement>(null)
  const rankedScrolled = useDragScroll(rankedScroller, '[draggable="true"]', tab)
  const [focusId, setFocusId] = useState<string | null>(null)
  const applyLocal = useCallback(
    (patches: CompTierPatch[]) =>
      setEntries((list) => {
        if (!list) return list
        const next = applyPatches(
          list.map((e) => e.comp),
          patches
        )
        return list.map((e, i) => ({ ...e, comp: next[i] }))
      }),
    [setEntries]
  )
  /** Dev mode: write tier / order into the comp files. */
  const savePatches = useCallback(
    async (patches: CompTierPatch[], revert: CompTierPatch[]): Promise<boolean> => {
      applyLocal(patches)
      try {
        await window.squire.comps.setTiers(patches)
        return true
      } catch (err) {
        console.error('Saving the tier move failed', err)
        applyLocal(revert)
        toast('Saving the move failed. Please try again.', 'danger')
        return false
      }
    },
    [applyLocal, toast]
  )
  /** User mode: the user's order for some tiers, plus their own comps' new tiers. */
  const saveUserMove = useCallback(
    async (order: UserOrdering['comps'], patches: CompTierPatch[], revertOrder: UserOrdering['comps'], revertPatches: CompTierPatch[]): Promise<boolean> => {
      applyLocal(patches)
      try {
        if (patches.length) await window.squire.comps.setTiers(patches)
        await saveOrdering('comps', order)
        return true
      } catch (err) {
        console.error('Saving the tier move failed', err)
        applyLocal(revertPatches)
        setOrdering((o) => ({ ...o, comps: { ...o.comps, ...revertOrder } }))
        toast('Saving the move failed. Please try again.', 'danger')
        return false
      }
    },
    [applyLocal, saveOrdering, toast]
  )
  const undoMove = useCallback(async () => {
    const undo = undoStack.current.pop()
    if (undo && (await undo())) toast('Move undone')
  }, [toast])
  const moveComp = async (id: string, tier: CompTier, index: number, keyboard = false): Promise<void> => {
    const comp = comps.find((c) => c.id === id)
    if (!comp || !canMove(comp, tier, dev)) return
    const plan = planMove(display, shown, id, tier, index)
    if (!plan) return
    if (keyboard) setFocusId(id)
    let undo: () => Promise<boolean>
    if (dev) {
      const { patches, inverse } = devPatches(comps, plan.next)
      if (!(await savePatches(patches, inverse))) return
      undo = () => savePatches(inverse, patches)
    } else {
      const ids = (m: Partial<Record<CompTier, Comp[]>>): UserOrdering['comps'] =>
        Object.fromEntries(Object.entries(m).map(([t, list]) => [t, list!.map((c) => c.id)]))
      const nextOrder = ids(plan.next)
      const prevOrder = ids(Object.fromEntries(Object.keys(plan.next).map((t) => [t, display[t as CompTier]])))
      const moved = plan.fromTier !== plan.toTier
      const forward: CompTierPatch[] = moved ? [{ id, origin: 'user', tier: plan.toTier, order: null }] : []
      const back: CompTierPatch[] = moved ? [{ id, origin: 'user', tier: plan.fromTier, order: comp.order }] : []
      if (!(await saveUserMove(nextOrder, forward, prevOrder, back))) return
      undo = () => saveUserMove(prevOrder, back, nextOrder, forward)
    }
    undoStack.current.push(undo)
    const message = plan.fromTier === plan.toTier ? 'Moved' : `Moved to ${tier}`
    toast(message, 'default', { action: { label: 'Undo', onClick: undoMove }, duration: 5000 })
  }
  useEffect(() => {
    if (tab !== 'comps') return
    const key = (e: KeyboardEvent): void => {
      if ((e.target as HTMLElement).closest('input, textarea, [role="dialog"]')) return
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && undoStack.current.length) {
        e.preventDefault()
        undoMove()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [tab, undoMove])

  // ---- Item / augment rankings (meta). ----
  const [lists, setLists] = useState<TierLists | null>(null)
  const [editing, setEditing] = useState(false)
  const [itemCat, setItemCat] = useState<ItemKind>('completed')
  const [augRarity, setAugRarity] = useState<AugmentTier | null>(null)
  const [augCat, setAugCat] = useState<AugmentCategory | null>(null)
  const [augQ, setAugQ] = useState('')
  const augQuery = augQ.trim().toLowerCase()
  const [openItem, setOpenItem] = useState<string | null>(null)
  const [openAugment, setOpenAugment] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    setLists(null)
    window.squire.tierLists
      .get(setId)
      .then((l) => live && setLists(l))
      .catch((err: unknown) => {
        console.error('Loading tier lists failed', err)
        toast('The item and augment tier lists could not be loaded.', 'danger')
      })
    return () => {
      live = false
    }
  }, [setId, toast])
  useEffect(() => setEditing(false), [tab])

  /** Dev mode: save the meta tier lists. */
  const saveLists = async (updated: TierLists): Promise<void> => {
    setLists(updated)
    try {
      setLists(await window.squire.dev!.saveTierLists(updated))
    } catch (err) {
      console.error('Saving tier list failed', err)
      toast('Saving the tier list failed. Please try again.', 'danger')
    }
  }
  /** Edit tiers (dev): move an entry to a tier, before another entry or at the end. */
  const rank = (kind: 'items' | 'augments') => (id: string, tier: RankTier | null, beforeId?: string) => {
    if (!lists || !dev) return
    const order = lists[kind]
    const list = tier ? order[tier].filter((x) => x !== id) : []
    const at = beforeId ? list.indexOf(beforeId) : -1
    saveLists({ ...lists, [kind]: placeIn(order, id, tier, at < 0 ? undefined : at) })
  }
  /** The full order of one tier as shown (user mode: with the user's own order). */
  const tierIds = (kind: 'items' | 'augments', tier: RankTier): string[] =>
    !lists ? [] : dev ? lists[kind][tier] : mergeOrder(lists[kind][tier], ordering[kind][tier])
  /** Reorder inside a tier: `ids` = the tier's shown entries (one category) in their new order. */
  const reorder = (kind: 'items' | 'augments') => async (tier: RankTier, ids: string[]) => {
    if (!lists) return
    const full = reorderSubset(tierIds(kind, tier), ids)
    if (dev) return saveLists({ ...lists, [kind]: { ...lists[kind], [tier]: full } })
    try {
      await saveOrdering(kind, { [tier]: full })
    } catch (err) {
      console.error('Saving your order failed', err)
      toast('Saving your order failed. Please try again.', 'danger')
    }
  }

  const itemEntries: RankedEntry[] = set.items
    .filter((i) => i.kind === itemCat)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((i) => ({ id: i.id, name: i.name, icon: <ItemSquare item={i} /> }))
  const augmentEntries: RankedEntry[] = [...augments.values()]
    // Augments with no rarity in the game data show only under "Show All".
    .filter((a) => !augRarity || a.tier === augRarity)
    .filter((a) => !augCat || (set.augmentCategories[a.id] ?? []).includes(augCat))
    .filter((a) => !augQuery || a.name.toLowerCase().includes(augQuery))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((a) => ({ id: a.id, name: a.name, tipId: a.id, icon: <AugmentTile augment={a} /> }))
  const rankedView = (kind: 'items' | 'augments', all: RankedEntry[]) => {
    const byId = new Map(all.map((e) => [e.id, e]))
    const tiers = Object.fromEntries(RANK_TIERS.map((t) => [t, tierIds(kind, t).flatMap((id) => byId.get(id) ?? [])])) as Record<RankTier, RankedEntry[]>
    const ranked = new Set(RANK_TIERS.flatMap((t) => tiers[t].map((e) => e.id)))
    return { tiers, unranked: all.filter((e) => !ranked.has(e.id)) }
  }

  // ---- Header chips: each tab's own last edit (Comps: the newest meta comp). Best in slot has
  // no Updated chip. ----
  const latest = (list: (string | null)[]): string | null => list.filter((x): x is string => !!x).sort().pop() ?? null
  const editedAt =
    tab === 'items'
      ? (lists?.itemsUpdatedAt ?? null)
      : tab === 'augments'
        ? (lists?.augmentsUpdatedAt ?? null)
        : latest(comps.filter((c) => c.origin === 'meta').map((c) => c.updatedAt))
  const updated = timeAgo(editedAt)
  const updatedChip = tab === 'bis' || (tab !== 'comps' && !lists) ? null : updated ? `Updated ${updated}` : 'Not ranked yet'

  // ---- Best in slot filters. ----
  const [bisQ, setBisQ] = useState('')
  const [bisCosts, setBisCosts] = useState<number[]>([])

  const render = (desc: TipDesc) => {
    if (desc.kind !== 'augment') return null
    const a = augments.get(desc.id)
    return a ? <AugmentTip augment={a} /> : null
  }

  /** User mode: back to the dev's order for this tab's list. */
  const resetButton = (part: OrderPart) =>
    !dev && (
      <button className="btn btn--sm tl-reset" onClick={() => resetOrder(part)} disabled={!hasOrder(part)}>
        <Reset />
        Reset to default order
      </button>
    )

  return (
    <TooltipProvider render={render}>
      <PageHeader first={title[0]} second={title[1]} chips={[`Patch ${set.manifest.patch}`, updatedChip]} />

      <div className="tl-toolbar">
        <div className="tl-tabs glass" role="tablist" aria-label="Tier list type">
          {TABS.map((t) => (
            <button key={t.key} className="tl-tabs__tab" role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)}>
              {t.label}
            </button>
          ))}
        </div>
        {tab !== 'bis' && (
          <div className="tl-view glass" role="group" aria-label="View">
            <button className="tl-view__btn" aria-label="Tiled view" aria-pressed={view === 'grid'} onClick={() => setView('grid')}>
              <Grid />
            </button>
            <button className="tl-view__btn" aria-label="Row view" aria-pressed={view === 'list'} onClick={() => setView('list')}>
              <Rows />
            </button>
          </div>
        )}
        <SetPicker />
        {set.manifest.logoPath && <img className="tl-logo" src={assetUrl(set.manifest.logoPath)} alt={set.manifest.setName || `Set ${set.manifest.setNumber}`} draggable={false} />}
        {tab === 'bis' && (
          <div className="tl-toolbar__end">
            <label className="search tl-search">
              <Search />
              <input className="field" type="search" placeholder="Search champions" value={bisQ} onChange={(e) => setBisQ(e.target.value)} />
            </label>
          </div>
        )}
        {tab === 'augments' && (
          <div className="tl-toolbar__end">
            <label className="search tl-search">
              <Search />
              <input className="field" type="search" placeholder="Search augments" value={augQ} onChange={(e) => setAugQ(e.target.value)} />
            </label>
            <Select
              variant="toolbar"
              label="Rarity"
              placeholder="Show All"
              align="end"
              clearable={false}
              value={augRarity ?? 'all'}
              options={[{ value: 'all' as const, label: 'Show All' }, ...AUGMENT_TIERS.map((t) => ({ value: t.key, label: t.label }))]}
              onChange={(v) => setAugRarity(v === 'all' ? null : v)}
            />
            <Select
              variant="toolbar"
              label="Category"
              placeholder="Show All"
              align="end"
              clearable={false}
              value={augCat ?? 'all'}
              options={[{ value: 'all' as const, label: 'Show All' }, ...AUGMENT_CATEGORIES.map((c) => ({ value: c, label: AUGMENT_CATEGORY_LABEL[c] }))]}
              onChange={(v) => setAugCat(v === 'all' ? null : v)}
            />
          </div>
        )}
        {tab === 'comps' && (
          <div className="tl-toolbar__end">
            <label className="search tl-search">
              <Search />
              <input className="field" type="search" placeholder="Search comps" value={q} onChange={(e) => setQ(e.target.value)} />
            </label>
            <Select
              variant="toolbar"
              label="Playstyle"
              placeholder="Show All"
              align="end"
              clearable={false}
              value={speed ?? 'all'}
              options={[{ value: 'all' as const, label: 'Show All' }, ...SPEEDS.map((sp) => ({ value: sp, label: SPEED_LABEL[sp] }))]}
              onChange={(v) => setSpeed(v === 'all' ? null : v)}
            />
          </div>
        )}
      </div>

      {tab === 'comps' && (
        <div className="tl-legend" aria-label="Legend">
          <span className="tl-legend__item">
            <StatusHex trend="rising" bare />
            Rising
          </span>
          <span className="tl-legend__item">
            <StatusHex trend="falling" bare />
            Falling
          </span>
          <span className="tl-legend__item">
            <StatusHex trend="new" bare />
            New
          </span>
          {comps.some((c) => c.origin === 'user') && (
            <span className="tl-legend__item">
              <span className="tl-legend__mine" aria-hidden>
                <User />
              </span>
              Your comp
            </span>
          )}
          {resetButton('comps')}
        </div>
      )}

      {(tab === 'items' || tab === 'augments') && (
        <div className="tl-subbar">
          {tab === 'items' ? (
            <div className="tl-subtabs" role="tablist" aria-label="Item type">
              {ITEM_CATEGORIES.map((c) => (
                <button key={c.key} className="chip" role="tab" aria-selected={itemCat === c.key} aria-pressed={itemCat === c.key} onClick={() => setItemCat(c.key)}>
                  {c.label}
                </button>
              ))}
            </div>
          ) : (
            <span className="tl-subtabs" />
          )}
          {/* Dev mode only: setting the meta tiers. Users can only reorder inside a tier. */}
          {dev ? (
            <button className={`btn btn--sm${editing ? ' btn--primary' : ''} tl-edit`} onClick={() => setEditing((e) => !e)} disabled={!lists}>
              {editing ? <Check /> : <Pencil />}
              {editing ? 'Done' : 'Edit tiers'}
            </button>
          ) : (
            resetButton(tab)
          )}
        </div>
      )}

      {tab === 'comps' &&
        (comps.length === 0 ? (
          <div className="card page-state">
            <h2 className="page-state__title">No comps yet</h2>
            <p className="page-state__text">
              {dev ? 'Build a meta comp in the Team builder; it shows up here by tier.' : 'Comps show up here by tier. Your own comps join them when you turn on “Show on tier list” in My comps.'}
            </p>
            <Link className="btn btn--primary" to="/builder">
              Open the Team builder
            </Link>
          </div>
        ) : (
          <CompsTab
            comps={shown}
            view={view}
            filtered={!!(query || speed)}
            focusId={focusId}
            canMoveTo={(c, t) => canMove(c, t, dev)}
            onMove={(id, tier, index) => moveComp(id, tier, index, document.activeElement?.getAttribute('data-comp-id') === id)}
          />
        ))}
      {(tab === 'items' || tab === 'augments') && (
        // Only the tier rows scroll, like Best in slot. Drag-to-scroll starts on empty space only:
        // pressing a tile drags it (reorder).
        <div
          ref={rankedScroller}
          className="tl-scroll tl-ranked__scroll"
          tabIndex={0}
          aria-label={tab === 'items' ? 'Item tiers' : 'Augment tiers'}
          data-scrolled={rankedScrolled || undefined}
        >
          {tab === 'items' ? (
            <RankedTab
              key="items"
              {...rankedView('items', itemEntries)}
              editing={editing}
              view={view}
              noun="items"
              openLabel="champions it's good on"
              onRank={rank('items')}
              onReorder={reorder('items')}
              // Consumables are never held, so they have no "champions it's good on".
              onOpen={itemCat === 'consumable' ? undefined : setOpenItem}
            />
          ) : (
            <RankedTab
              key="augments"
              {...rankedView('augments', augmentEntries)}
              editing={editing}
              view={view}
              noun="augments"
              filtered={!!(augRarity || augCat || augQuery)}
              onRank={rank('augments')}
              onReorder={reorder('augments')}
              // Dev mode: click an augment to set its categories. Users get no augment popup.
              onOpen={dev ? setOpenAugment : undefined}
              openLabel="set its categories"
            />
          )}
        </div>
      )}
      {tab === 'bis' && <BisTab search={bisQ} costs={bisCosts} setCosts={setBisCosts} />}
      {openItem && <ItemChampionsModal itemId={openItem} onClose={() => setOpenItem(null)} />}
      {dev && openAugment && <AugmentCategoriesModal augmentId={openAugment} onClose={() => setOpenAugment(null)} />}
    </TooltipProvider>
  )
}

/** Set dropdown: every harvested set. Switching changes the set for the whole app. */
function SetPicker() {
  const { sets, setId, choose } = useSetChoice()
  return (
    <Select
      variant="toolbar"
      label="Set"
      placeholder="Set"
      clearable={false}
      value={setId}
      options={sets.map((s) => ({ value: s.setId, label: `Set ${s.setNumber}` }))}
      onChange={(v) => v && choose(v)}
    />
  )
}
