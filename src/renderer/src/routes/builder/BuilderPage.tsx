import { type ReactNode, useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { useBlocker } from 'react-router'
import type { BoardUnit, Comp, CompEntry, CompList, SetData } from '../../types'
import { BoardPanel, type BoardView } from './planner/Board'
import { compToDoc, docToComp, newCompId, unitsToDoc } from './planner/comp'
import { emptyFilters, type Filters, PlannerContext, type PlannerContextValue, type PoolTab, type Rejection } from './planner/context'
import { CompsDialog, ShareDialog } from './planner/Dialogs'
import { DndProvider, type DragPayload, type DropInfo, useDnd } from './planner/dnd'
import { FolderIcon, HelpIcon, SaveIcon, ShareIcon } from './planner/icons'
import { itemRefusal } from './planner/items'
import { PoolPanel } from './planner/Pool'
import { decodeGameCode, decodeShareCode, encodeGameCode, encodeShareCode, isGameCode } from './planner/share'
import { emptyDoc, initialState, MAX_UNITS, type PlannerDoc, plannerReducer, unitAtHex, unitAtSlot } from './planner/state'
import { TooltipProvider, useTooltip } from './planner/tooltip'
import { renderTip } from './planner/tooltips'
import { TraitColumn } from './planner/TraitColumn'
import { computeTraits, type Lookups, makeLookups, type TraitStatus } from './planner/traits'
import './planner/planner.css'

// Team Builder: a TFT-style team planner for building, checking and saving comps.
// The pieces live in ./planner/: state (board + undo), traits (trait math), items (item rules),
// comp (save format), share (share codes), dnd (drag and drop), tooltip(s), and the
// Pool / TraitColumn / Board panels. Visual reference: docs/reference/tft-team-planner-*.png.

interface Current {
  /** Id of the comp file this board was loaded from or saved to; null = never saved. */
  id: string | null
  base: Comp | null
  readOnly: boolean
}

const snapshot = (doc: PlannerDoc): string => JSON.stringify(doc)
const REJECTION_MS = 2600

export default function BuilderPage() {
  const [set, setSet] = useState<SetData | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    window.squire.sets
      .list()
      .then((sets) => {
        if (sets.length === 0) throw new Error('No harvested sets in data/sets/. Run `npm run harvest`.')
        return window.squire.sets.get(sets[0].setId)
      })
      .then(setSet)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
  }, [])

  if (error) return <div className="placeholder-card text-danger">Failed to load set data: {error}</div>
  if (!set) return <div className="placeholder-card">Loading…</div>
  return <Planner set={set} />
}

function Planner({ set }: { set: SetData }) {
  const lk = useMemo(() => makeLookups(set), [set])
  const setId = set.manifest.setId
  const gameSuffix = set.manifest.teamPlannerSet ?? `TFTSet${set.manifest.setNumber}`
  const [state, dispatch] = useReducer(plannerReducer, undefined, () => initialState())
  const doc = state.present

  const [current, setCurrent] = useState<Current>({ id: null, base: null, readOnly: false })
  const [saved, setSaved] = useState(() => snapshot(emptyDoc()))
  const [comps, setComps] = useState<CompList | null>(null)
  const [warnings, setWarnings] = useState<string[]>([])
  const [status, setStatus] = useState<string | null>(null)
  const [dialog, setDialog] = useState<'comps' | 'share' | null>(null)

  const [view, setView] = useState<BoardView>('slots')
  const [tab, setTab] = useState<PoolTab>('champions')
  const [filters, setFilters] = useState<Filters>(emptyFilters)
  const [highlightTrait, setHighlightTrait] = useState<string | null>(null)
  const [selectedUid, setSelectedUid] = useState<string | null>(null)
  const [rejection, setRejection] = useState<Rejection | null>(null)

  const dirty = snapshot(doc) !== saved
  const statuses = useMemo(() => computeTraits(doc.units, lk), [doc.units, lk])
  const onBoard = useMemo(() => new Set(doc.units.map((u) => u.championId)), [doc.units])

  const statusTimer = useRef<number>(0)
  const flash = useCallback((msg: string) => {
    setStatus(msg)
    window.clearTimeout(statusTimer.current)
    statusTimer.current = window.setTimeout(() => setStatus(null), 2500)
  }, [])

  const refreshComps = useCallback(() => window.squire.comps.list().then(setComps), [])
  useEffect(() => {
    refreshComps()
  }, [refreshComps])

  // ---- Unsaved changes: ask before in-app navigation and before closing the window. ----
  const blocker = useBlocker(dirty)
  useEffect(() => {
    if (blocker.state !== 'blocked') return
    if (window.confirm('You have unsaved changes. Leave the Team Builder and lose them?')) blocker.proceed()
    else blocker.reset()
  }, [blocker])
  useEffect(() => {
    if (!dirty) return
    const handler = (e: BeforeUnloadEvent): void => e.preventDefault()
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [dirty])

  const confirmDiscard = (): boolean => !dirty || window.confirm('Discard unsaved changes to the current comp?')

  // ---- Keyboard: Ctrl+Z undo (not while typing), Escape ends item picking. ----
  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      const el = e.target as HTMLElement
      if (el.closest('input, textarea')) return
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
    if (doc.units.length >= MAX_UNITS) return flash(`The board holds ${MAX_UNITS} units.`)
    dispatch({ type: 'add', championId })
  }
  const addItem = (uid: string, itemId: string): void => {
    const unit = doc.units.find((u) => u.uid === uid)
    if (!unit) return
    const refusal = itemRefusal(unit, itemId, lk)
    if (refusal) {
      setRejection({ uid, message: refusal, stamp: Date.now() })
      if (view === 'hex') flash(refusal)
      return
    }
    dispatch({ type: 'addItem', uid, itemId })
  }
  const pickItem = (itemId: string): void => {
    if (!selectedUid) return flash('Click an empty item slot on a unit first, or drag the item onto a unit.')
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
    if (payload.kind === 'champion') {
      if (target) dispatch({ type: 'add', championId: payload.championId, target })
    } else if (payload.kind === 'unit') {
      if (target) dispatch({ type: 'move', uid: payload.uid, target })
      else if (!insideBoard) dispatch({ type: 'remove', uid: payload.uid })
    } else if (target) {
      const unit = target.kind === 'slot' ? unitAtSlot(doc.units, target.slot) : unitAtHex(doc.units, target.hex)
      if (unit) addItem(unit.uid, payload.itemId)
    }
  }

  // ---- Load / save. ----
  const loadDoc = (next: PlannerDoc, cur: Current, warns: string[]): void => {
    dispatch({ type: 'load', doc: next })
    setCurrent(cur)
    setSaved(snapshot(next))
    setWarnings(warns)
    setSelectedUid(null)
  }

  const openEntry = (e: CompEntry): void => {
    if (!confirmDiscard()) return
    const { doc: loaded, warnings: warns } = compToDoc(e.comp, setId, lk)
    loadDoc(loaded, { id: e.comp.id, base: e.comp, readOnly: e.readOnly }, warns)
    setDialog(null)
    flash(`Opened “${e.comp.name}”`)
  }

  const newComp = (): void => {
    if (!confirmDiscard()) return
    loadDoc(emptyDoc(), { id: null, base: null, readOnly: false }, [])
    setDialog(null)
  }

  /** Errors from the main process can include file paths; never show those in the UI. */
  const failed = (what: string, err: unknown): void => {
    console.error(`${what} failed`, err)
    flash(`${what} failed. Please try again.`)
  }

  const save = async (): Promise<void> => {
    // Read-only (shipped, installed app) comps are saved as a new copy.
    const id = current.id && !current.readOnly ? current.id : newCompId(doc.name)
    const comp = docToComp(doc, setId, current.base, id)
    try {
      const entry = await window.squire.comps.save(comp)
      setCurrent({ id, base: entry.comp, readOnly: false })
      setSaved(snapshot(doc))
      await refreshComps()
      flash('Saved')
    } catch (err) {
      failed('Save', err)
    }
  }

  const renameEntry = async (e: CompEntry, name: string): Promise<void> => {
    try {
      await window.squire.comps.save({ ...e.comp, name })
    } catch (err) {
      return failed('Rename', err)
    }
    if (e.comp.id === current.id) {
      dispatch({ type: 'setName', name })
      setSaved(snapshot({ ...doc, name }))
      setCurrent((c) => ({ ...c, base: { ...e.comp, name } }))
    }
    await refreshComps()
  }

  const duplicateEntry = async (e: CompEntry): Promise<void> => {
    const name = `${e.comp.name} (copy)`
    try {
      await window.squire.comps.save({ ...e.comp, id: newCompId(name), name })
    } catch (err) {
      return failed('Duplicate', err)
    }
    await refreshComps()
    flash(`Duplicated as “${name}”`)
  }

  const deleteEntry = async (e: CompEntry): Promise<void> => {
    if (!window.confirm(`Delete “${e.comp.name}”? This can't be undone.`)) return
    try {
      await window.squire.comps.delete(e.comp.id)
    } catch (err) {
      return failed('Delete', err)
    }
    if (e.comp.id === current.id) setCurrent({ id: null, base: null, readOnly: false })
    await refreshComps()
  }

  /** Accepts an in-game Team Planner code or a TFT Squire code. Returns an error or null. */
  const importCode = (code: string): string | null => {
    let units: BoardUnit[]
    let meta: { name: string; level?: number; setId: string }
    const extra: string[] = []
    try {
      if (isGameCode(code)) {
        const g = decodeGameCode(code, lk, gameSuffix)
        if (!g.championIds.length) return 'That Team Planner code has no champions this set knows.'
        units = g.championIds.map((championId, slot) => ({ championId, carry: false, core: false, star: 1, itemIds: [], slot }))
        meta = { name: 'Imported team', setId }
        extra.push(...g.warnings)
      } else {
        const d = decodeShareCode(code)
        units = d.units
        meta = d
      }
    } catch (err) {
      return err instanceof Error ? err.message : String(err)
    }
    if (!confirmDiscard()) return null
    const { doc: loaded, warnings: warns } = unitsToDoc(units, meta, setId, lk)
    loadDoc(loaded, { id: null, base: null, readOnly: false }, [...extra, ...warns])
    // An import is new, unsaved work.
    setSaved(snapshot(emptyDoc()))
    setDialog(null)
    flash(`Imported “${loaded.name}”`)
    return null
  }

  const ctx: PlannerContextValue = {
    set,
    lk,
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
    rejection
  }
  const saveLabel = current.readOnly ? 'Save copy' : 'Save'
  const game = dialog === 'share' ? encodeGameCode(doc.units, lk, gameSuffix) : null

  return (
    <PlannerContext.Provider value={ctx}>
      <div className="planner-scope">
        <DndProvider onDrop={onDrop}>
          <TooltipLayer lk={lk} doc={doc} statuses={statuses} onBoard={onBoard}>
            <div className="planner">
              <header className="planner__titlebar">
                <h1 className="planner__title">Team Planner</h1>
                <HelpButton />
                <span className="planner__meta">
                  {set.manifest.setName} · Set {set.manifest.setNumber} · Patch {set.manifest.patch}
                </span>
                {status && (
                  <span className="planner__status" role="status">
                    {status}
                  </span>
                )}
                <div className="planner__actions">
                  <button className="pl-btn" onClick={() => setDialog('comps')}>
                    <FolderIcon className="pl-icon" />
                    Comps
                  </button>
                  <button className="pl-btn" onClick={() => setDialog('share')}>
                    <ShareIcon className="pl-icon" />
                    Share
                  </button>
                  <button className="pl-btn pl-btn--gold" onClick={save} disabled={!dirty && !!current.id && !current.readOnly}>
                    <SaveIcon className="pl-icon" />
                    {saveLabel}
                  </button>
                </div>
              </header>

              {warnings.length > 0 && (
                <div className="planner__warnings" role="alert">
                  {warnings.map((w) => (
                    <p key={w}>{w}</p>
                  ))}
                  <button className="pl-ghost" onClick={() => setWarnings([])}>
                    Dismiss
                  </button>
                </div>
              )}

              <div className="planner__body">
                <PoolPanel
                  tab={tab}
                  setTab={(t) => {
                    setTab(t)
                    if (t === 'champions') setSelectedUid(null)
                  }}
                  onAddChampion={addChampion}
                  onPickItem={pickItem}
                />
                <TraitColumn statuses={statuses} />
                <BoardPanel doc={doc} view={view} setView={setView} canUndo={state.past.length > 0} />
              </div>
            </div>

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
            {dialog === 'share' && game && (
              <ShareDialog
                gameCode={game.code}
                gameSkipped={game.skipped}
                squireCode={encodeShareCode(doc, setId)}
                onImport={importCode}
                onClose={() => setDialog(null)}
              />
            )}
          </TooltipLayer>
        </DndProvider>
      </div>
    </PlannerContext.Provider>
  )
}

function HelpButton() {
  const tip = useTooltip()
  return (
    <button className="planner__help" aria-label="How the planner works" {...tip({ kind: 'help' })}>
      <HelpIcon className="pl-icon" />
    </button>
  )
}

/** Tooltips render from current data, and close while something is being dragged. */
function TooltipLayer({
  children,
  lk,
  doc,
  statuses,
  onBoard
}: {
  children: ReactNode
  lk: Lookups
  doc: PlannerDoc
  statuses: TraitStatus[]
  onBoard: Set<string>
}) {
  const { dragging } = useDnd()
  return (
    <TooltipProvider suppressed={!!dragging} render={(desc) => renderTip(desc, { lk, units: doc.units, statuses, onBoard })}>
      {children}
    </TooltipProvider>
  )
}
