// Team compositions (the sidebar's first page, route #/tier-list). Reference:
// docs/reference/redesign/1-tier-list.png and docs/reference/round-2/ (TFT Academy's rows).
// Tabs like TFT Academy's tier lists: Comps, Items, Augments, Best in slot. The tiled / row view
// toggle, the Set dropdown and the set's logo sit beside them. #/tier-list?tab=items opens a tab
// directly. Every tab shows its own "Updated" chip ("Not ranked yet" until first edited).
//   Comps:        every comp by its tier (set in the Team builder, or by dragging it here), with a
//                 Rising/Falling/New legend. Tiled (carry hexes in tier blocks) or rows (one
//                 full-width row per comp, like TFT Academy). Drag (or Alt+arrows) moves a comp;
//                 Ctrl+Z undoes. A plain click opens the Comp overview.
//   Items:        Craftables / Radiants / Artifacts / Emblems, ranked by hand ("Edit tiers").
//   Augments:     Silver / Gold / Prismatic, ranked by hand.
//   Best in slot: not a tier list: every champion with its best three items, from the items on
//                 units in the comps and their alt builds (BisTab.tsx). Search + cost filter.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { assetUrl } from '../../lib/assets'
import { Link, useSearchParams } from 'react-router'
import { AugmentTile, StatusHex } from '../../components/game'
import { Check, Grid, Pencil, Rows, Search } from '../../components/icons'
import { PageHeader } from '../../components/PageHeader'
import { Select } from '../../components/Select'
import { useToast } from '../../components/Toast'
import { TooltipProvider, type TipDesc } from '../../components/tooltip'
import { AugmentTip } from '../../components/tips'
import { SPEED_LABEL, SPEEDS } from '../../lib/comp-format'
import { useSetChoice, useSetData, useSetState } from '../../lib/set-data'
import { timeAgo } from '../../lib/time'
import { byTierOrder, useComps } from '../../lib/use-comps'
import { type AugmentTier, type CompEntry, type CompTier, type CompTierPatch, type ItemKind, type PlaystyleSpeed, type RankTier, type TierLists } from '../../types'
import { applyPatches, planMove } from './comp-moves'
import { BisTab } from './BisTab'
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
  { key: 'emblem', label: 'Emblems' }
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
    <div className={`page page--tier-list${tab === 'bis' ? ' page--fill' : ''}`}>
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
  const setId = set.manifest.setId
  const comps = useMemo(() => entries.map((e) => e.comp).filter((c) => !c.setId || c.setId === setId), [entries, setId])

  // ---- Moving comps between / inside tiers (drag and drop, Alt+arrows). Saved right away. ----
  const undoStack = useRef<CompTierPatch[][]>([])
  const [focusId, setFocusId] = useState<string | null>(null)
  const applyLocal = useCallback(
    (patches: CompTierPatch[]) =>
      setEntries((list) => {
        if (!list) return list
        const next = applyPatches(list.map((e) => e.comp), patches)
        return list.map((e, i) => ({ ...e, comp: next[i] }))
      }),
    [setEntries]
  )
  const save = useCallback(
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
  const undoMove = useCallback(async () => {
    const inverse = undoStack.current.pop()
    if (!inverse) return
    const current = inverse.map((p) => {
      const c = comps.find((x) => x.id === p.id)!
      return { id: c.id, tier: c.tier, order: c.order }
    })
    if (await save(inverse, current)) toast('Move undone')
  }, [comps, save, toast])
  const moveComp = async (id: string, tier: CompTier, index: number, keyboard = false): Promise<void> => {
    const plan = planMove(comps, shown, id, tier, index)
    if (!plan) return
    if (keyboard) setFocusId(id)
    if (!(await save(plan.patches, plan.inverse))) return
    undoStack.current.push(plan.inverse)
    toast(`Moved to ${tier}`, 'default', { action: { label: 'Undo', onClick: undoMove }, duration: 5000 })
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

  // ---- Comps filters (search + playstyle), kept from the earlier tier list. ----
  const [q, setQ] = useState('')
  const [speed, setSpeed] = useState<PlaystyleSpeed | null>(null)
  const query = q.trim().toLowerCase()
  const shown = comps
    .filter((c) => !speed || c.playstyle.speed === speed)
    .filter((c) => !query || c.name.toLowerCase().includes(query) || c.board.some((u) => lk.champions.get(u.championId)?.name.toLowerCase().includes(query)))
    // Inside a tier: the order set by dragging, then best average placement, then name.
    .sort(byTierOrder)

  // ---- Item / augment rankings. ----
  const [lists, setLists] = useState<TierLists | null>(null)
  const [editing, setEditing] = useState(false)
  const [itemCat, setItemCat] = useState<ItemKind>('completed')
  const [augTier, setAugTier] = useState<AugmentTier>('silver')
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

  const rank = (kind: 'items' | 'augments') => async (id: string, tier: RankTier | null) => {
    if (!lists) return
    const next = { ...lists[kind] }
    if (tier) next[id] = tier
    else delete next[id]
    const updated = { ...lists, [kind]: next }
    setLists(updated)
    try {
      setLists(await window.squire.tierLists.save(updated))
    } catch (err) {
      console.error('Saving tier list failed', err)
      toast('Saving the tier list failed. Please try again.', 'danger')
    }
  }

  const itemEntries: RankedEntry[] = set.items
    .filter((i) => i.kind === itemCat)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((i) => ({ id: i.id, name: i.name, icon: <ItemSquare item={i} /> }))
  const augmentEntries: RankedEntry[] = [...augments.values()]
    .filter((a) => (a.tier ?? 'silver') === augTier)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((a) => ({ id: a.id, name: a.name, tipId: a.id, icon: <AugmentTile augment={a} /> }))

  // ---- Header chips: each tab's own last edit (Comps: the newest comp). Best in slot is a file
  // set by hand, so it has no Updated chip. ----
  const latest = (list: (string | null)[]): string | null => list.filter((x): x is string => !!x).sort().pop() ?? null
  const editedAt = tab === 'items' ? (lists?.itemsUpdatedAt ?? null) : tab === 'augments' ? (lists?.augmentsUpdatedAt ?? null) : latest(comps.map((c) => c.updatedAt))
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
        </div>
      )}

      {(tab === 'items' || tab === 'augments') && (
        <div className="tl-subbar">
          <div className="tl-subtabs" role="tablist" aria-label={tab === 'items' ? 'Item type' : 'Augment tier'}>
            {(tab === 'items' ? ITEM_CATEGORIES : AUGMENT_TIERS).map((c) => {
              const on = tab === 'items' ? itemCat === c.key : augTier === c.key
              return (
                <button
                  key={c.key}
                  className="chip"
                  role="tab"
                  aria-selected={on}
                  aria-pressed={on}
                  onClick={() => (tab === 'items' ? setItemCat(c.key as ItemKind) : setAugTier(c.key as AugmentTier))}
                >
                  {c.label}
                </button>
              )
            })}
          </div>
          <button className={`btn btn--sm${editing ? ' btn--primary' : ''} tl-edit`} onClick={() => setEditing((e) => !e)} disabled={!lists}>
            {editing ? <Check /> : <Pencil />}
            {editing ? 'Done' : 'Edit tiers'}
          </button>
        </div>
      )}

      {tab === 'comps' &&
        (comps.length === 0 ? (
          <div className="card page-state">
            <h2 className="page-state__title">No comps yet</h2>
            <p className="page-state__text">Build a comp in the Team builder and save it; it shows up here by tier.</p>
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
            onMove={(id, tier, index) => moveComp(id, tier, index, document.activeElement?.getAttribute('data-comp-id') === id)}
          />
        ))}
      {tab === 'items' && <RankedTab entries={itemEntries} ranks={lists?.items ?? {}} editing={editing} view={view} noun="items" onRank={rank('items')} />}
      {tab === 'augments' && (
        <RankedTab entries={augmentEntries} ranks={lists?.augments ?? {}} editing={editing} view={view} noun="augments" onRank={rank('augments')} />
      )}
      {tab === 'bis' && <BisTab search={bisQ} costs={bisCosts} setCosts={setBisCosts} />}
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
