import { type ReactNode, useCallback, useEffect, useMemo, useReducer, useState } from 'react'
import { useBlocker } from 'react-router'
import type { Comp, CompEntry, CompList, SetData } from '../../types'
import { BoardPanel, type BoardView } from './planner/Board'
import { compToDoc, docToComp, newCompId, unitsToDoc } from './planner/comp'
import { emptyFilters, type Filters, PlannerContext, type PoolTab } from './planner/context'
import { CompsDialog, ShareDialog } from './planner/Dialogs'
import { DndProvider, type DragPayload, type DropInfo, useDnd } from './planner/dnd'
import { FolderIcon, SaveIcon, ShareIcon } from './planner/icons'
import { PoolPanel } from './planner/Pool'
import { decodeShareCode, encodeShareCode } from './planner/share'
import { emptyDoc, initialState, MAX_UNITS, type PlannerDoc, plannerReducer, unitAtHex, unitAtSlot } from './planner/state'
import { TooltipProvider } from './planner/tooltip'
import { TraitColumn } from './planner/TraitColumn'
import { computeTraits, makeLookups, teamSlotsUsed } from './planner/traits'
import './planner/planner.css'

// Team Builder: a TFT-style team planner for building, checking and saving comps.
// The pieces live in ./planner/: state (board + undo), traits (trait math), comp (save format),
// share (share codes), dnd (drag and drop), and the Pool / TraitColumn / Board panels.

interface Current {
  /** Id of the comp file this board was loaded from or saved to; null = never saved. */
  id: string | null
  base: Comp | null
  readOnly: boolean
}

const snapshot = (doc: PlannerDoc): string => JSON.stringify(doc)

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

  const dirty = snapshot(doc) !== saved
  const statuses = useMemo(() => computeTraits(doc.units, lk), [doc.units, lk])
  const slotsUsed = teamSlotsUsed(doc.units, lk)

  const flash = useCallback((msg: string) => {
    setStatus(msg)
    window.setTimeout(() => setStatus((s) => (s === msg ? null : s)), 3500)
  }, [])

  const refreshComps = useCallback(() => window.squire.comps.list().then(setComps), [])
  useEffect(() => {
    refreshComps()
  }, [refreshComps])

  // ---- Unsaved changes: block in-app navigation and window close. ----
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

  // ---- Keyboard: Ctrl+Z undo (not while typing). ----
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

  // ---- Board edits from the pool and drag and drop. ----
  const addChampion = (championId: string): void => {
    if (doc.units.length >= MAX_UNITS) return flash(`The board holds ${MAX_UNITS} units.`)
    dispatch({ type: 'add', championId })
  }
  const pickItem = (itemId: string): void => {
    if (!selectedUid) return flash('Select a unit on the board first, then click an item.')
    const unit = doc.units.find((u) => u.uid === selectedUid)
    if (unit && unit.itemIds.length >= 3) return flash('A unit can hold 3 items.')
    dispatch({ type: 'addItem', uid: selectedUid, itemId })
  }
  const onDrop = (payload: DragPayload, { target, insideBoard }: DropInfo): void => {
    if (payload.kind === 'champion') {
      if (target) dispatch({ type: 'add', championId: payload.championId, target })
    } else if (payload.kind === 'unit') {
      if (target) dispatch({ type: 'move', uid: payload.uid, target })
      else if (!insideBoard) dispatch({ type: 'remove', uid: payload.uid })
    } else if (target) {
      const unit = target.kind === 'slot' ? unitAtSlot(doc.units, target.slot) : unitAtHex(doc.units, target.hex)
      if (!unit) return
      if (unit.itemIds.length >= 3) return flash('A unit can hold 3 items.')
      dispatch({ type: 'addItem', uid: unit.uid, itemId: payload.itemId })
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
    flash(`Opened “${e.comp.name}”.`)
  }

  const newComp = (): void => {
    if (!confirmDiscard()) return
    loadDoc(emptyDoc(), { id: null, base: null, readOnly: false }, [])
    setDialog(null)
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
      flash(entry.source === 'shipped' ? `Saved to data/comps/${id}.json` : 'Saved on this PC.')
    } catch (err) {
      flash(`Save failed: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  const renameEntry = async (e: CompEntry, name: string): Promise<void> => {
    await window.squire.comps.save({ ...e.comp, name })
    if (e.comp.id === current.id) {
      dispatch({ type: 'setName', name })
      setSaved(snapshot({ ...doc, name }))
      setCurrent((c) => ({ ...c, base: { ...e.comp, name } }))
    }
    await refreshComps()
  }

  const duplicateEntry = async (e: CompEntry): Promise<void> => {
    const name = `${e.comp.name} (copy)`
    await window.squire.comps.save({ ...e.comp, id: newCompId(name), name })
    await refreshComps()
    flash(`Duplicated as “${name}”.`)
  }

  const deleteEntry = async (e: CompEntry): Promise<void> => {
    if (!window.confirm(`Delete “${e.comp.name}”? This can't be undone.`)) return
    await window.squire.comps.delete(e.comp.id)
    if (e.comp.id === current.id) setCurrent({ id: null, base: null, readOnly: false })
    await refreshComps()
  }

  const importCode = (code: string): string | null => {
    let decoded
    try {
      decoded = decodeShareCode(code)
    } catch (err) {
      return err instanceof Error ? err.message : String(err)
    }
    if (!confirmDiscard()) return null
    const { doc: loaded, warnings: warns } = unitsToDoc(decoded.units, decoded, setId, lk)
    loadDoc(loaded, { id: null, base: null, readOnly: false }, warns)
    // An import is new, unsaved work.
    setSaved(snapshot(emptyDoc()))
    setDialog(null)
    flash(`Imported “${loaded.name}”.`)
    return null
  }

  const ctx = {
    set,
    lk,
    dispatch,
    highlightTrait,
    setHighlightTrait,
    selectedUid,
    setSelectedUid,
    tab,
    filters,
    setFilters
  }
  const saveLabel = current.readOnly ? 'Save copy' : 'Save'

  return (
    <PlannerContext.Provider value={ctx}>
      <DndProvider onDrop={onDrop}>
        <TooltipLayer>
          <div className="planner">
            <header className="planner__titlebar">
              <h1 className="planner__title">Team Planner</h1>
              <span className="planner__meta">
                {set.manifest.setName} · Set {set.manifest.setNumber} · Patch {set.manifest.patch}
              </span>
              {status && <span className="planner__status" role="status">{status}</span>}
              <div className="planner__actions">
                <button className="btn-outline btn-outline--sm" onClick={() => setDialog('comps')}>
                  <FolderIcon className="icon" />
                  Comps
                </button>
                <button className="btn-outline btn-outline--sm" onClick={() => setDialog('share')}>
                  <ShareIcon className="icon" />
                  Share
                </button>
                <button className="btn-gold btn-outline--sm" onClick={save} disabled={!dirty && !!current.id && !current.readOnly}>
                  <SaveIcon className="icon" />
                  {saveLabel}
                </button>
              </div>
            </header>

            {warnings.length > 0 && (
              <div className="planner__warnings" role="alert">
                {warnings.map((w) => (
                  <p key={w}>{w}</p>
                ))}
                <button className="btn-ghost" onClick={() => setWarnings([])}>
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
              <BoardPanel doc={doc} view={view} setView={setView} canUndo={state.past.length > 0} slotsUsed={slotsUsed} dirty={dirty} />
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
          {dialog === 'share' && (
            <ShareDialog code={encodeShareCode(doc, setId)} onImport={importCode} onClose={() => setDialog(null)} />
          )}
        </TooltipLayer>
      </DndProvider>
    </PlannerContext.Provider>
  )
}

/** Tooltips are hidden while something is being dragged. */
function TooltipLayer({ children }: { children: ReactNode }) {
  const { dragging } = useDnd()
  return <TooltipProvider suppressed={!!dragging}>{children}</TooltipProvider>
}
