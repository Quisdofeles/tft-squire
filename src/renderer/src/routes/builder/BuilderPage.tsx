import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { useBlocker, useSearchParams } from 'react-router'
import { usePageBackground } from '../../components/Background'
import { useDialogs } from '../../components/Dialog'
import { PageHeader } from '../../components/PageHeader'
import { useToast } from '../../components/Toast'
import { TooltipProvider } from '../../components/tooltip'
import { takePendingDraft } from '../../lib/draft'
import { itemRefusal } from '../../lib/game/items'
import { computeTraits } from '../../lib/game/traits'
import { setLastCompId, getLastCompId } from '../../lib/last-comp'
import { setLeaveGuard } from '../../lib/leave-guard'
import { useSetData, useSetState } from '../../lib/set-data'
import type { BoardUnit, Comp, CompEntry, CompList } from '../../types'
import { type BoardActions, BoardCard, type BoardView, type SaveState } from './planner/Board'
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
import './builder.css'

// Team builder: build, check and save comps. It is also the comp's edit mode: everything the
// Comp overview and Tier list show is edited here.
// Visual reference: docs/reference/redesign/2-team-builder.png. Three columns: champion pool +
// item priority | board, augments, how to play | traits + comp stats.
// The pieces live in ./planner/: state (doc + undo), comp (save format), share (team codes),
// dnd (drag and drop), the cards (Pool, TraitList, Board, DetailCards) and the pickers.
// Open a specific comp with #/builder?comp=<id>; without it, the last opened comp reopens.
//
// Saving, so work is never lost:
// - A comp that has a file (saved before, and writable) autosaves about a second after the last
//   change. The status next to Save comp says "Saving…" / "Saved". Undo history is unaffected.
// - A new comp (never saved) doesn't autosave. Leaving the builder with units on it (sidebar,
//   opening another comp, New comp, pasting a team code, closing the app) asks "Save this
//   comp?": Save (asks for a name only if it still has the default one), Don't save, Cancel.
// - While there are unsaved changes, a copy sits in the user data folder (drafts); after a
//   crash or force-quit, the next launch offers to restore it (App.tsx).

interface Current {
  /** Id of the comp file this board was loaded from or saved to; null = never saved. */
  id: string | null
  base: Comp | null
  readOnly: boolean
}

/** What the draft file keeps (CompDraft.state). */
interface DraftState {
  doc: PlannerDoc
  details: Details
  current: Current
}

const snapshot = (doc: PlannerDoc, details: Details): string => JSON.stringify([doc, details])
const REJECTION_MS = 2600
const AUTOSAVE_MS = 1000
const DRAFT_MS = 600
const NO_CODE = 'No team code on the clipboard'
const DEFAULT_NAME = emptyDoc().name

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
  const dialogs = useDialogs()
  const setId = set.manifest.setId
  const gameSuffix = set.manifest.teamPlannerSet ?? `TFTSet${set.manifest.setNumber}`
  const [state, dispatch] = useReducer(plannerReducer, undefined, () => initialState())
  const doc = state.present
  const [details, setDetails] = useState<Details>(emptyDetails)

  const [current, setCurrent] = useState<Current>({ id: null, base: null, readOnly: false })
  const [saved, setSaved] = useState(() => snapshot(emptyDoc(), emptyDetails()))
  const [saveState, setSaveState] = useState<SaveState>(null)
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
  usePageBackground(carry)

  const dirty = snapshot(doc, details) !== saved
  const autosaves = !!current.id && !current.readOnly
  const statuses = useMemo(() => computeTraits(doc.units, lk), [doc.units, lk])
  const onBoard = useMemo(() => new Set(doc.units.map((u) => u.championId)), [doc.units])

  // Latest values for async work (autosave, the leave dialog) that outlives a render.
  const latest = useRef({ doc, details, current, saved, dirty })
  latest.current = { doc, details, current, saved, dirty }

  const refreshComps = useCallback(() => window.squire.comps.list().then(setComps), [])
  useEffect(() => {
    refreshComps()
  }, [refreshComps])

  /** Errors from the main process can include file paths; never show those in the UI. */
  const failed = (what: string, err: unknown): void => {
    console.error(`${what} failed`, err)
    toast(`${what} failed. Please try again.`, 'danger')
  }

  // ---- Saving (manual, autosave and from the leave dialog share this). ----
  const saving = useRef<Promise<boolean> | null>(null)
  /**
   * Saves the current board. `name` renames it first (leave dialog). Returns true when saved.
   * Read-only comps (shipped, installed app) are saved as a new copy.
   */
  const persist = useCallback(
    async ({ silent = false, name }: { silent?: boolean; name?: string } = {}): Promise<boolean> => {
      // One write at a time; a second request waits for the first, then saves the newest state.
      while (saving.current) await saving.current
      const run = (async (): Promise<boolean> => {
        const { doc: d0, details: det, current: cur } = latest.current
        const d = name ? { ...d0, name } : d0
        const invalid = statsError(det)
        if (invalid) {
          setSaveState('invalid')
          if (!silent) toast(invalid, 'danger')
          return false
        }
        const id = cur.id && !cur.readOnly ? cur.id : newCompId(d.name)
        const comp = docToComp(d, det, { setId, patch: set.manifest.patch }, cur.base, id)
        setSaveState('saving')
        try {
          const entry = await window.squire.comps.save(comp)
          if (name) dispatch({ type: 'setName', name })
          setCurrent({ id, base: entry.comp, readOnly: false })
          setSaved(snapshot(d, det))
          setSaveState('saved')
          setLastCompId(id)
          await refreshComps()
          if (!silent) toast(cur.readOnly ? 'Saved as your own copy' : 'Saved')
          return true
        } catch (err) {
          setSaveState('error')
          failed('Save', err)
          return false
        }
      })()
      saving.current = run
      try {
        return await run
      } finally {
        saving.current = null
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [setId, set.manifest.patch, refreshComps, toast]
  )

  // Autosave: a comp with a writable file saves itself a second after the last change.
  useEffect(() => {
    if (!autosaves || !dirty) return
    const t = window.setTimeout(() => persist({ silent: true }), AUTOSAVE_MS)
    return () => window.clearTimeout(t)
  }, [doc, details, autosaves, dirty, persist])

  // A finished "Saved" fades back to nothing when the next edit starts.
  useEffect(() => {
    if (dirty && (saveState === 'saved' || saveState === 'invalid')) setSaveState(autosaves ? 'pending' : null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, details])

  // ---- Crash safety: keep a draft on disk while there are unsaved changes. ----
  const hasDraft = useRef(false)
  useEffect(() => {
    const t = window.setTimeout(() => {
      if (dirty) {
        hasDraft.current = true
        const draftState: DraftState = { doc, details, current }
        window.squire.drafts.save({ savedAt: new Date().toISOString(), compId: current.id, name: doc.name, state: draftState }).catch(() => {})
      } else if (hasDraft.current) {
        hasDraft.current = false
        window.squire.drafts.clear().catch(() => {})
      }
    }, DRAFT_MS)
    return () => window.clearTimeout(t)
  }, [doc, details, current, dirty])

  // ---- Leaving: autosaved comps flush; new comps with units ask "Save this comp?". ----
  const confirmLeave = useCallback(async (): Promise<boolean> => {
    const { doc: d, current: cur, dirty: isDirty } = latest.current
    if (!isDirty) return true
    if (cur.id && !cur.readOnly) {
      if (await persist({ silent: true })) return true
      const ok = await dialogs.confirm({
        title: 'Leave without saving?',
        message: 'The latest changes to this comp could not be saved (check the highlighted field).',
        confirmLabel: 'Leave anyway',
        cancelLabel: 'Stay'
      })
      if (ok) await window.squire.drafts.clear()
      return ok
    }
    // New (or read-only) comp: only worth asking about when there's a board.
    if (!d.units.length) return true
    const choice = await dialogs.choose({
      title: cur.readOnly ? 'Save a copy of this comp?' : 'Save this comp?',
      message: cur.readOnly
        ? `“${d.name}” comes with the app and can't be changed. Save your changes as your own copy?`
        : `“${d.name}” hasn't been saved yet. Save it before leaving?`,
      buttons: [
        { label: "Don't save", value: 'discard', kind: 'ghost' },
        { label: 'Cancel', value: 'cancel', kind: 'ghost' },
        { label: 'Save', value: 'save', kind: 'primary' }
      ]
    })
    if (choice === 'discard') {
      hasDraft.current = false
      await window.squire.drafts.clear()
      return true
    }
    if (choice !== 'save') return false
    let name: string | undefined
    if (d.name.trim() === DEFAULT_NAME || !d.name.trim()) {
      const typed = await dialogs.prompt({ title: 'Name this comp', label: 'Comp name', initial: '', placeholder: 'e.g. Jazz Zeri high cap', confirmLabel: 'Save' })
      if (!typed) return false
      name = typed
    }
    const ok = await persist({ name })
    if (ok) {
      hasDraft.current = false
      await window.squire.drafts.clear()
    }
    return ok
  }, [dialogs, persist])

  // In-app navigation (sidebar, links to another page).
  const blocker = useBlocker(({ currentLocation, nextLocation }) => latest.current.dirty && currentLocation.pathname !== nextLocation.pathname)
  useEffect(() => {
    if (blocker.state !== 'blocked') return
    confirmLeave().then((ok) => (ok ? blocker.proceed() : blocker.reset()))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocker.state])
  // Closing the window (App.tsx asks the guard).
  useEffect(() => setLeaveGuard(confirmLeave), [confirmLeave])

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

  // ---- Load. ----
  const loadDoc = (next: PlannerDoc, nextDetails: Details, cur: Current, warns: string[], savedAs = snapshot(next, nextDetails)): void => {
    dispatch({ type: 'load', doc: next })
    setDetails(nextDetails)
    setCurrent(cur)
    setSaved(savedAs)
    setSaveState(null)
    setWarnings(warns)
    setSelectedUid(null)
  }

  const openEntry = async (e: CompEntry, ask = true): Promise<void> => {
    if (ask && e.comp.id !== latest.current.current.id && !(await confirmLeave())) return
    const loaded = compToDoc(e.comp, setId, lk, augments)
    loadDoc(loaded.doc, loaded.details, { id: e.comp.id, base: e.comp, readOnly: e.readOnly }, loaded.warnings)
    setLastCompId(e.comp.id)
    setDialog(null)
  }

  /** A draft from last time (crash / force-quit), handed over by App.tsx. */
  const restoreDraft = (): boolean => {
    const draft = takePendingDraft()
    const st = draft?.state as DraftState | undefined
    if (!st?.doc || !st.details || !st.current) return false
    // "Saved" = the comp file as it is on disk (or empty for a new comp), so it shows unsaved.
    const base = st.current.base
    const baseSnap = base ? (() => {
      const l = compToDoc(base, setId, lk, augments)
      return snapshot(l.doc, l.details)
    })() : snapshot(emptyDoc(), emptyDetails())
    loadDoc(st.doc, st.details, st.current, [], baseSnap)
    toast(`Restored “${st.doc.name}”`)
    return true
  }

  // Open the comp from the URL (#/builder?comp=<id>), a restored draft (?draft=1), else the last
  // opened one, once the list loads. Also reacts when the URL changes while the builder is open.
  const [params, setParams] = useSearchParams()
  const wanted = params.get('comp')
  const wantsDraft = params.get('draft')
  const opened = useRef(false)
  useEffect(() => {
    if (!comps) return
    if (wantsDraft) {
      opened.current = true
      restoreDraft()
      setParams({}, { replace: true })
      return
    }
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
  }, [comps, wanted, wantsDraft])

  const newComp = async (): Promise<void> => {
    if (!(await confirmLeave())) return
    loadDoc(emptyDoc(), emptyDetails(), { id: null, base: null, readOnly: false }, [])
    setDialog(null)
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
      await window.squire.comps.save({ ...e.comp, id: newCompId(name), name, order: null, updatedAt: new Date().toISOString() })
    } catch (err) {
      return failed('Duplicate', err)
    }
    await refreshComps()
    toast(`Duplicated as “${name}”`)
  }

  const deleteEntry = async (e: CompEntry): Promise<void> => {
    const ok = await dialogs.confirm({
      title: 'Delete comp?',
      message: `“${e.comp.name}” will be deleted. This can't be undone.`,
      confirmLabel: 'Delete'
    })
    if (!ok) return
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
    // Importing replaces the board: same as leaving this comp.
    if (!(await confirmLeave())) return null
    const warns = [...extra]
    const placed = unitsFromBoard(units, lk, warns)
    const next = { ...emptyDoc(), name, units: placed }
    // An import is new, unsaved work.
    loadDoc(next, emptyDetails(), { id: null, base: null, readOnly: false }, warns, snapshot(emptyDoc(), emptyDetails()))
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
    onSave: () => persist(),
    saveLabel: current.readOnly ? 'Save copy' : 'Save comp',
    saveDisabled: !dirty && !!current.id && !current.readOnly,
    saveState: autosaves ? (dirty && saveState !== 'saving' && saveState !== 'invalid' && saveState !== 'error' ? 'pending' : saveState) : null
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
              onOpen={(e) => openEntry(e)}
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
