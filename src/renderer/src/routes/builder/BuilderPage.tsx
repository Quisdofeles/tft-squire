import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { useBlocker, useSearchParams } from 'react-router'
import { usePageBackground } from '../../components/Background'
import { PageHeader } from '../../components/PageHeader'
import { useToast } from '../../components/Toast'
import { TooltipProvider } from '../../components/tooltip'
import { itemRefusal } from '../../lib/game/items'
import { computeTraits } from '../../lib/game/traits'
import { setLastCompId, getLastCompId } from '../../lib/last-comp'
import { useSetData, useSetState } from '../../lib/set-data'
import type { BoardUnit, Comp, CompEntry, CompList } from '../../types'
import { type BoardActions, BoardCard, type BoardView } from './planner/Board'
import { compToDoc, type Details, docToComp, emptyDetails, newCompId, statsError, unitsFromBoard } from './planner/comp'
import { CompsDialog } from './planner/CompsDialog'
import { emptyFilters, type Filters, PlannerContext, type PlannerContextValue, type PoolTab, type Rejection } from './planner/context'
import { AugmentsCard, CompStatsCard, HowToPlayCard, ItemPriorityCard } from './planner/DetailCards'
import { DndProvider, type DragPayload, type DropInfo, useDnd } from './planner/dnd'
import { PoolCard } from './planner/Pool'
import { decodeGameCode, decodeShareCode, encodeGameCode, encodeShareCode, isGameCode } from './planner/share'
import { emptyDoc, initialState, MAX_UNITS, type PlannerDoc, plannerReducer, unitAtHex, unitAtSlot } from './planner/state'
import { renderBuilderTip } from './planner/tooltips'
import { TraitList } from './planner/TraitList'
import { MAX_PRIORITY_ITEMS } from '../../lib/comp-format'
import { CARRY_FRAME } from '../../lib/backgrounds'
import './builder.css'

// Team builder: build, check and save comps. It is also the comp's edit mode: everything the
// Comp overview and Tier list show is edited here.
// Visual reference: docs/reference/redesign/2-team-builder.png. Three columns: champion pool +
// item priority | board, augments, how to play | traits + comp stats.
// The pieces live in ./planner/: state (doc + undo), comp (save format), share (team codes),
// dnd (drag and drop), the cards (Pool, TraitList, Board, DetailCards) and the pickers.
// Open a specific comp with #/builder?comp=<id>; without it, the last opened comp reopens.

interface Current {
  /** Id of the comp file this board was loaded from or saved to; null = never saved. */
  id: string | null
  base: Comp | null
  readOnly: boolean
}

const snapshot = (doc: PlannerDoc, details: Details): string => JSON.stringify([doc, details])
const REJECTION_MS = 2600
const NO_CODE = 'No team code on the clipboard'

export default function BuilderPage() {
  const s = useSetState()
  if (s.status === 'error') return <BuilderShell><div className="card page-state text-danger">Failed to load set data: {s.message}</div></BuilderShell>
  if (s.status === 'loading') return <BuilderShell><div className="card page-state">Loading…</div></BuilderShell>
  return <Builder />
}

function BuilderShell({ children, patch }: { children: React.ReactNode; patch?: string }) {
  return (
    <div className="page page--builder">
      <PageHeader first="Team" second="Builder" chips={[patch && `Patch ${patch}`]} />
      {children}
    </div>
  )
}

function Builder() {
  const { set, lk, augments } = useSetData()
  const toast = useToast()
  const setId = set.manifest.setId
  const gameSuffix = set.manifest.teamPlannerSet ?? `TFTSet${set.manifest.setNumber}`
  const [state, dispatch] = useReducer(plannerReducer, undefined, () => initialState())
  const doc = state.present
  const [details, setDetails] = useState<Details>(emptyDetails)

  const [current, setCurrent] = useState<Current>({ id: null, base: null, readOnly: false })
  const [saved, setSaved] = useState(() => snapshot(emptyDoc(), emptyDetails()))
  const [comps, setComps] = useState<CompList | null>(null)
  const [warnings, setWarnings] = useState<string[]>([])
  const [dialog, setDialog] = useState<'comps' | null>(null)

  const [view, setView] = useState<BoardView>('slots')
  const [tab, setTab] = useState<PoolTab>('champions')
  const [filters, setFilters] = useState<Filters>(emptyFilters)
  const [highlightTrait, setHighlightTrait] = useState<string | null>(null)
  const [selectedUid, setSelectedUid] = useState<string | null>(null)
  const [rejection, setRejection] = useState<Rejection | null>(null)

  // Background: the carry's splash (first Item priority row), else the set-wide splash.
  const carry = doc.itemPriority[0] ? lk.champions.get(doc.itemPriority[0].championId) : undefined
  usePageBackground(carry?.splashPath ? { path: carry.splashPath, frame: CARRY_FRAME } : null)

  const dirty = snapshot(doc, details) !== saved
  const statuses = useMemo(() => computeTraits(doc.units, lk), [doc.units, lk])
  const onBoard = useMemo(() => new Set(doc.units.map((u) => u.championId)), [doc.units])

  const refreshComps = useCallback(() => window.squire.comps.list().then(setComps), [])
  useEffect(() => {
    refreshComps()
  }, [refreshComps])

  // ---- Unsaved changes: ask before in-app navigation and before closing the window. ----
  const blocker = useBlocker(dirty)
  useEffect(() => {
    if (blocker.state !== 'blocked') return
    if (window.confirm('You have unsaved changes. Leave the Team builder and lose them?')) blocker.proceed()
    else blocker.reset()
  }, [blocker])
  useEffect(() => {
    if (!dirty) return
    const handler = (e: BeforeUnloadEvent): void => e.preventDefault()
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [dirty])

  const confirmDiscard = (): boolean => !dirty || window.confirm('Discard unsaved changes to the current comp?')

  // ---- Keyboard: Ctrl+Z undo (text fields keep their own undo), Escape ends item picking. ----
  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      const el = e.target as HTMLElement
      if (el.closest('input, textarea, [role="dialog"]')) return
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        dispatch({ type: 'undo' })
      }
      if (e.key === 'Escape') setSelectedUid(null)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  // The selected unit may disappear (removed, cleared, undone).
  useEffect(() => {
    if (selectedUid && !doc.units.some((u) => u.uid === selectedUid)) setSelectedUid(null)
  }, [doc.units, selectedUid])

  useEffect(() => {
    if (!rejection) return
    const t = window.setTimeout(() => setRejection(null), REJECTION_MS)
    return () => window.clearTimeout(t)
  }, [rejection])

  // ---- Board edits from the pool and drag and drop. ----
  const addChampion = (championId: string): void => {
    if (doc.units.length >= MAX_UNITS) return toast(`The board holds ${MAX_UNITS} units.`)
    dispatch({ type: 'add', championId })
  }
  const addItem = (uid: string, itemId: string): void => {
    const unit = doc.units.find((u) => u.uid === uid)
    if (!unit) return
    const refusal = itemRefusal(unit, itemId, lk)
    if (refusal) {
      setRejection({ uid, message: refusal, stamp: Date.now() })
      if (view === 'hex') toast(refusal)
      return
    }
    dispatch({ type: 'addItem', uid, itemId })
  }
  const addRowItem = (row: number, itemId: string): void => {
    const r = doc.itemPriority[row]
    if (!r) return
    if (r.itemIds.length >= MAX_PRIORITY_ITEMS) return toast(`A row holds ${MAX_PRIORITY_ITEMS} items. Remove one first.`)
    dispatch({ type: 'addRowItem', row, itemId })
  }
  const pickItem = (itemId: string): void => {
    if (!selectedUid) return toast('Drag the item onto a unit, or click an empty item slot on a unit first.')
    addItem(selectedUid, itemId)
  }
  const selectUnitForItems = (uid: string | null): void => {
    setSelectedUid(uid)
    if (uid) setTab('items')
  }
  const toggleTraitFilter = (traitId: string): void =>
    setFilters((f) => ({
      ...f,
      traitIds: f.traitIds.includes(traitId) ? f.traitIds.filter((t) => t !== traitId) : [...f.traitIds, traitId]
    }))
  const onDrop = (payload: DragPayload, { target, insideBoard }: DropInfo): void => {
    if (payload.kind === 'row') {
      if (target?.kind === 'row') dispatch({ type: 'moveRow', from: payload.row, to: target.row })
      return
    }
    if (payload.kind === 'champion') {
      if (target && target.kind !== 'row') dispatch({ type: 'add', championId: payload.championId, target })
    } else if (payload.kind === 'unit') {
      if (target && target.kind !== 'row') dispatch({ type: 'move', uid: payload.uid, target })
      else if (!insideBoard) dispatch({ type: 'remove', uid: payload.uid })
    } else if (target?.kind === 'row') {
      addRowItem(target.row, payload.itemId)
    } else if (target) {
      const unit = target.kind === 'slot' ? unitAtSlot(doc.units, target.slot) : unitAtHex(doc.units, target.hex)
      if (unit) addItem(unit.uid, payload.itemId)
    }
  }

  // ---- Load / save. ----
  const loadDoc = (next: PlannerDoc, nextDetails: Details, cur: Current, warns: string[]): void => {
    dispatch({ type: 'load', doc: next })
    setDetails(nextDetails)
    setCurrent(cur)
    setSaved(snapshot(next, nextDetails))
    setWarnings(warns)
    setSelectedUid(null)
  }

  const openEntry = (e: CompEntry, ask = true): void => {
    if (ask && !confirmDiscard()) return
    const loaded = compToDoc(e.comp, setId, lk, augments)
    loadDoc(loaded.doc, loaded.details, { id: e.comp.id, base: e.comp, readOnly: e.readOnly }, loaded.warnings)
    setLastCompId(e.comp.id)
    setDialog(null)
  }

  // Open the comp from the URL (#/builder?comp=<id>), else the last opened one, once the list loads.
  // Also reacts when ?comp= changes while the builder is already open.
  const [params, setParams] = useSearchParams()
  const wanted = params.get('comp')
  const opened = useRef(false)
  useEffect(() => {
    if (!comps) return
    if (wanted) {
      opened.current = true
      const entry = comps.entries.find((e) => e.comp.id === wanted)
      if (entry) openEntry(entry, true)
      else toast('That comp could not be found.')
      setParams({}, { replace: true })
      return
    }
    if (opened.current) return
    opened.current = true
    const last = getLastCompId()
    const entry = last ? comps.entries.find((e) => e.comp.id === last) : undefined
    if (entry) openEntry(entry, false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comps, wanted])

  const newComp = (): void => {
    if (!confirmDiscard()) return
    loadDoc(emptyDoc(), emptyDetails(), { id: null, base: null, readOnly: false }, [])
    setDialog(null)
  }

  /** Errors from the main process can include file paths; never show those in the UI. */
  const failed = (what: string, err: unknown): void => {
    console.error(`${what} failed`, err)
    toast(`${what} failed. Please try again.`, 'danger')
  }

  const save = async (): Promise<void> => {
    const invalid = statsError(details)
    if (invalid) return toast(invalid, 'danger')
    // Read-only (shipped, installed app) comps are saved as a new copy.
    const id = current.id && !current.readOnly ? current.id : newCompId(doc.name)
    const comp = docToComp(doc, details, { setId, patch: set.manifest.patch }, current.base, id)
    try {
      const entry = await window.squire.comps.save(comp)
      setCurrent({ id, base: entry.comp, readOnly: false })
      setSaved(snapshot(doc, details))
      setLastCompId(id)
      await refreshComps()
      toast(current.readOnly ? 'Saved as your own copy' : 'Saved')
    } catch (err) {
      failed('Save', err)
    }
  }

  const renameEntry = async (e: CompEntry, name: string): Promise<void> => {
    try {
      await window.squire.comps.save({ ...e.comp, name, updatedAt: new Date().toISOString() })
    } catch (err) {
      return failed('Rename', err)
    }
    if (e.comp.id === current.id) {
      // Renaming the open comp renames the board too, without making it "unsaved".
      const renamed = { ...doc, name }
      dispatch({ type: 'setName', name })
      setSaved(snapshot(renamed, details))
      setCurrent((c) => ({ ...c, base: { ...e.comp, name } }))
    }
    await refreshComps()
  }

  const duplicateEntry = async (e: CompEntry): Promise<void> => {
    const name = `${e.comp.name} (copy)`
    try {
      await window.squire.comps.save({ ...e.comp, id: newCompId(name), name, updatedAt: new Date().toISOString() })
    } catch (err) {
      return failed('Duplicate', err)
    }
    await refreshComps()
    toast(`Duplicated as “${name}”`)
  }

  const deleteEntry = async (e: CompEntry): Promise<void> => {
    if (!window.confirm(`Delete “${e.comp.name}”? This can't be undone.`)) return
    try {
      await window.squire.comps.delete(e.comp.id)
    } catch (err) {
      return failed('Delete', err)
    }
    if (e.comp.id === current.id) setCurrent({ id: null, base: null, readOnly: false })
    if (getLastCompId() === e.comp.id) setLastCompId(null)
    await refreshComps()
  }

  // ---- Team codes. ----
  const copyCode = async (kind: 'game' | 'squire'): Promise<void> => {
    if (!doc.units.length) return toast('The board is empty.')
    try {
      if (kind === 'game') {
        const { code, skipped } = encodeGameCode(doc.units, lk, gameSuffix)
        await window.squire.clipboard.write(code)
        toast(skipped.length ? `Team code copied. Left out: ${skipped.join('; ')}.` : 'Team code copied')
      } else {
        await window.squire.clipboard.write(encodeShareCode(doc, setId))
        toast('TFT Squire code copied')
      }
    } catch (err) {
      failed('Copy', err)
    }
  }

  /** Reads the clipboard and imports a team code. Returns an error for the paste button, or null. */
  const pasteCode = async (): Promise<string | null> => {
    let text: string
    try {
      text = (await window.squire.clipboard.read()).trim()
    } catch {
      return NO_CODE
    }
    if (!text || (!isGameCode(text) && !text.startsWith('TSQ'))) return NO_CODE
    let units: BoardUnit[]
    let name: string
    const extra: string[] = []
    try {
      if (isGameCode(text)) {
        const g = decodeGameCode(text, lk, gameSuffix)
        if (!g.championIds.length) return 'That team code has no champions this set knows.'
        units = g.championIds.map((championId, slot) => ({ championId, carry: false, core: false, star: 1, itemIds: [], slot, hex: { row: -1, col: -1 } }))
        name = 'Imported team'
        extra.push(...g.warnings)
      } else {
        const d = decodeShareCode(text)
        if (d.setId !== setId) extra.push(`This code is for ${d.setId}; it's shown with ${setId} data.`)
        units = d.units
        name = d.name
      }
    } catch (err) {
      return err instanceof Error ? err.message : String(err)
    }
    if (!confirmDiscard()) return null
    const warns = [...extra]
    const placed = unitsFromBoard(units, lk, warns)
    const next = { ...emptyDoc(), name, units: placed }
    loadDoc(next, emptyDetails(), { id: null, base: null, readOnly: false }, warns)
    // An import is new, unsaved work.
    setSaved(snapshot(emptyDoc(), emptyDetails()))
    toast(`Imported “${name}”`)
    return null
  }

  const ctx: PlannerContextValue = {
    set,
    lk,
    augments,
    doc,
    dispatch,
    highlightTrait,
    setHighlightTrait,
    selectedUid,
    selectUnitForItems,
    tab,
    filters,
    setFilters,
    toggleTraitFilter,
    onBoard,
    addItem,
    addRowItem,
    rejection,
    toast
  }
  const actions: BoardActions = {
    onOpenComps: () => {
      refreshComps()
      setDialog('comps')
    },
    onCopy: copyCode,
    onPaste: pasteCode,
    onSave: save,
    saveLabel: current.readOnly ? 'Save copy' : 'Save comp',
    saveDisabled: !dirty && !!current.id && !current.readOnly
  }

  return (
    <PlannerContext.Provider value={ctx}>
      <DndProvider onDrop={onDrop}>
        <TipLayer statuses={statuses} onBoard={onBoard}>
          <BuilderShell patch={set.manifest.patch}>
            {warnings.length > 0 && (
              <div className="card builder__warnings" role="alert">
                <div>
                  {warnings.map((w) => (
                    <p key={w}>{w}</p>
                  ))}
                </div>
                <button className="btn btn--sm" onClick={() => setWarnings([])}>
                  Dismiss
                </button>
              </div>
            )}
            <div className="builder">
              <div className="builder__col">
                <PoolCard
                  tab={tab}
                  setTab={(t) => {
                    setTab(t)
                    if (t === 'champions') setSelectedUid(null)
                  }}
                  onAddChampion={addChampion}
                  onPickItem={pickItem}
                />
                <ItemPriorityCard />
              </div>
              <div className="builder__col">
                <BoardCard view={view} setView={setView} canUndo={state.past.length > 0} statuses={statuses} actions={actions} />
                <AugmentsCard />
                <HowToPlayCard details={details} setDetails={setDetails} />
              </div>
              <div className="builder__col">
                <TraitList statuses={statuses} />
                <CompStatsCard details={details} setDetails={setDetails} />
              </div>
            </div>
          </BuilderShell>

          {dialog === 'comps' && comps && (
            <CompsDialog
              entries={comps.entries}
              currentId={current.id}
              saveTo={comps.saveTo}
              onOpen={openEntry}
              onNew={newComp}
              onRename={renameEntry}
              onDuplicate={duplicateEntry}
              onDelete={deleteEntry}
              onClose={() => setDialog(null)}
            />
          )}
        </TipLayer>
      </DndProvider>
    </PlannerContext.Provider>
  )
}

/** Tooltips render from current data, and close while something is being dragged. */
function TipLayer({ children, statuses, onBoard }: { children: React.ReactNode; statuses: ReturnType<typeof computeTraits>; onBoard: Set<string> }) {
  const { dragging } = useDnd()
  const { lk, augments } = useSetData()
  return (
    <TooltipProvider suppressed={!!dragging} render={(desc) => renderBuilderTip(desc, { lk, augments, statuses, onBoard })}>
      {children}
    </TooltipProvider>
  )
}
