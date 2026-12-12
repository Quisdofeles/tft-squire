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
import { isDev } from '../../lib/mode'
import { useSetData, useSetState } from '../../lib/set-data'
import type { BoardUnit, Comp, CompEntry, CompList, CompOrigin } from '../../types'
import { type BoardActions, BoardCard, type BoardView } from './planner/Board'
import { compToDoc, type Details, docToComp, emptyDetails, newCompId, statsError, unitsFromBoard } from './planner/comp'
import { CompsDialog } from './planner/CompsDialog'
import { emptyFilters, type Filters, PlannerContext, type PlannerContextValue, type PoolTab, type Rejection } from './planner/context'
import { CompStatsCard, ExodiaCard, ItemPriorityCard } from './planner/DetailCards'
import { ConditionsCard, GuideCard } from './planner/MetaCards'
import { DndProvider, type DragPayload, type DropInfo, useDnd } from './planner/dnd'
import { PoolCard } from './planner/Pool'
import { decodeGameCode, decodeShareCode, encodeGameCode, encodeShareCode, isGameCode } from './planner/share'
import { emptyDoc, emptyGuideUnits, initialState, MAX_UNITS, type PlannerDoc, plannerReducer, unitAtHex, unitAtSlot } from './planner/state'
import { MAX_EXODIA, MAX_FLEX, MAX_ITEM_PRIORITY } from '../../lib/comp-format'
import { renderBuilderTip } from './planner/tooltips'
import { TraitList } from './planner/TraitList'
import { carryUnit, normalizeComp } from '../../lib/comp-format'
import './builder.css'

// Team builder: build, check and save comps. It is also the comp's edit mode: everything the
// Comp overview and Tier list show is edited here.
// Layout (docs/reference/round-2/, Layout round 2): three columns whose top row is one height:
// Champions / Items | the board with Item priority and Exodia under it | Traits. The bottom row
// (meta comps only, so dev mode only): Comp stats | Guide | Conditions, one height, bottoms
// lined up. The board card has three views: Slots, Board (positions) and Flex (the Flex units:
// one row of larger cards, no stars or items).
// The pieces live in ./planner/: state (doc + undo), comp (save format), share (team codes),
// dnd (drag and drop), the cards (Pool, TraitList, Board, DetailCards) and the pickers.
// Open a specific comp with #/builder?comp=<id>; without it, the last opened comp reopens.
//
// Saving: everything autosaves, there is no Save button (round 3).
// - A comp saves itself about a second after the last change. A new comp gets its file as soon
//   as it has at least one unit; an empty new comp isn't saved. Undo history is unaffected.
// - Dev mode vs user mode (CLAUDE.md): users open, make and save only their own comps (user data,
//   %APPDATA%\TFT Squire\comps); meta comps can't be opened here (the Comp overview's "Copy to
//   my comps" makes an editable copy). Comp stats (and any later comp-info card) is meta-only:
//   it shows only for a meta comp, which only dev mode can open. In dev mode, + New comp and
//   pasting a code ask whether the comp is a meta comp (the dev's draft) or a personal one (user data).
// - Leaving (sidebar, opening another comp, New comp, pasting a code, closing the app) saves
//   any pending change first; nothing is asked. Only a change that can't be saved (an invalid
//   stat field) asks "Leave without saving?".
// - Comps are deleted from My comps (trash button) or with the board's Delete comp button (the open
//   comp), both after a branded confirm. Users only ever have their own comps open here; in dev
//   mode, deleting a meta comp removes it from the draft like any other meta edit.
// - While there are unsaved changes, a copy sits in the user data folder (drafts); after a
//   crash or force-quit, the next launch offers to restore it (App.tsx).

interface Current {
  /** Id of the comp file this board was loaded from or saved to; null = never saved. */
  id: string | null
  base: Comp | null
  /** Meta comp (dev mode only) or the user's own comp. */
  origin: CompOrigin
}

const NEW_USER: Current = { id: null, base: null, origin: 'user' }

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

export default function BuilderPage() {
  const s = useSetState()
  if (s.status === 'error') return <BuilderShell><div className="card page-state text-danger">Failed to load set data: {s.message}</div></BuilderShell>
  if (s.status === 'loading') return <BuilderShell><div className="card page-state">Loading…</div></BuilderShell>
  return <Builder />
}

function BuilderShell({ children, patch }: { children: React.ReactNode; patch?: string }) {
  return (
    <div className="page page--fill page--builder">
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

  const [current, setCurrent] = useState<Current>(NEW_USER)
  const dev = isDev()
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

  // Background: the carry's splash (the crowned unit, else the first unit with items, else the
  // first unit), else the set-wide splash.
  const carryId = carryUnit(doc.units)?.championId
  const carry = useMemo(() => (carryId ? lk.champions.get(carryId) : undefined), [carryId, lk])
  usePageBackground(carry)

  const dirty = snapshot(doc, details) !== saved
  // Saved comps always autosave; a new one once it has a unit.
  const autosaves = !!current.id || doc.units.length > 0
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
          if (!silent) toast(invalid, 'danger')
          return false
        }
        const id = cur.id ?? newCompId(d.name)
        const comp = docToComp(d, det, { setId, patch: set.manifest.patch }, cur.base, id, cur.origin)
        try {
          const entry = await window.squire.comps.save(comp)
          if (name) dispatch({ type: 'setName', name })
          setCurrent({ id, base: entry.comp, origin: cur.origin })
          setSaved(snapshot(d, det))
          setLastCompId(id)
          await refreshComps()
          if (!silent) toast('Saved')
          return true
        } catch (err) {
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

  // Autosave: a second after the last change.
  useEffect(() => {
    if (!autosaves || !dirty) return
    const t = window.setTimeout(() => persist({ silent: true }), AUTOSAVE_MS)
    return () => window.clearTimeout(t)
  }, [doc, details, autosaves, dirty, persist])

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

  // ---- Leaving: save what's pending first. Only an unsaveable change asks. ----
  const confirmLeave = useCallback(async (): Promise<boolean> => {
    const { doc: d, current: cur, dirty: isDirty } = latest.current
    if (!isDirty) return true
    // An empty new comp has nothing worth keeping.
    if (!cur.id && !d.units.length) {
      hasDraft.current = false
      await window.squire.drafts.clear().catch(() => {})
      return true
    }
    if (await persist({ silent: true })) {
      hasDraft.current = false
      await window.squire.drafts.clear().catch(() => {})
      return true
    }
    const ok = await dialogs.confirm({
      title: 'Leave without saving?',
      message: 'The latest changes to this comp could not be saved (check the highlighted field).',
      confirmLabel: 'Leave anyway',
      cancelLabel: 'Stay'
    })
    if (ok) await window.squire.drafts.clear()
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
    if (view === 'flex') return addFlex(championId)
    if (doc.units.length >= MAX_UNITS) return toast(`The board holds ${MAX_UNITS} units.`)
    dispatch({ type: 'add', championId })
  }
  /** Flex view: a champion goes into the given slot (replacing what's there) or after the others. */
  const addFlex = (championId: string, index?: number): void => {
    if (doc.flexUnits.includes(championId)) return toast('That champion is already a flex unit.')
    if ((index === undefined || index >= doc.flexUnits.length) && doc.flexUnits.length >= MAX_FLEX) return toast(`Flex holds ${MAX_FLEX} units.`)
    dispatch({ type: 'addFlex', championId, index })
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
    // Flex view: champions from the menu fill a slot; flex units swap places, or leave when
    // dropped outside the board.
    if (payload.kind === 'flex') {
      if (target?.kind === 'flex') dispatch({ type: 'moveFlex', from: payload.index, to: target.index })
      else if (!insideBoard) dispatch({ type: 'removeFlex', index: payload.index })
      return
    }
    if (target?.kind === 'flex') {
      if (payload.kind === 'champion') addFlex(payload.championId, target.index)
      return
    }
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

  // ---- Load. ----
  const loadDoc = (next: PlannerDoc, nextDetails: Details, cur: Current, warns: string[], savedAs = snapshot(next, nextDetails)): void => {
    dispatch({ type: 'load', doc: next })
    setDetails(nextDetails)
    setCurrent(cur)
    setSaved(savedAs)
    setWarnings(warns)
    setSelectedUid(null)
  }

  const openEntry = async (e: CompEntry, ask = true): Promise<void> => {
    // User mode: meta comps are read-only (copy one to My comps from its Comp overview).
    if (!e.editable) return toast('This comp can’t be changed. Open it on Team compositions and use “Copy to my comps”.')
    if (ask && e.comp.id !== latest.current.current.id && !(await confirmLeave())) return
    const loaded = compToDoc(e.comp, setId, lk, augments)
    loadDoc(loaded.doc, loaded.details, { id: e.comp.id, base: e.comp, origin: e.comp.origin }, loaded.warnings)
    setLastCompId(e.comp.id)
    setDialog(null)
  }

  /** A draft from last time (crash / force-quit), handed over by App.tsx. */
  const restoreDraft = (): boolean => {
    const draft = takePendingDraft()
    const st = draft?.state as DraftState | undefined
    if (!st?.doc || !st.details || !st.current) return false
    // Drafts from before comp format 9: fill in the Guide / Conditions, drop the old fields.
    // Before format 10: fill in Item priority / Exodia, drop the removed extras.
    const docIn = { ...(st.doc as Partial<PlannerDoc> & Record<string, unknown>) }
    for (const k of ['augments', 'level9', 'earlyUnits', 'altBuilds', 'augmentPath']) delete docIn[k]
    if (docIn.playstyle) docIn.playstyle = { speed: docIn.playstyle.speed ?? null }
    st.doc = { ...emptyDoc(), ...docIn, guideUnits: { ...emptyGuideUnits(), ...docIn.guideUnits } }
    if (Array.isArray(docIn.conditions) || !docIn.conditions) st.doc.conditions = emptyDoc().conditions
    st.details = { ...emptyDetails(), ...st.details, guideText: { ...emptyDetails().guideText, ...st.details.guideText } }
    if (st.current.base) st.current.base = normalizeComp(st.current.base, st.current.base.id, st.current.base.origin ?? 'user')
    // Drafts from before meta / user comps: a read-only (shipped) comp's draft becomes a new copy.
    const old = st.current as Current & { readOnly?: boolean }
    if (!old.origin) st.current = old.readOnly ? { id: null, base: null, origin: 'user' } : { id: old.id, base: old.base, origin: dev ? 'meta' : 'user' }
    // A meta comp's draft from dev mode can't be saved in user mode: keep it as a new own comp.
    if (st.current.origin === 'meta' && !dev) st.current = { id: null, base: null, origin: 'user' }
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
    // Only comps this PC can edit reopen (the overview also remembers meta comps it showed).
    const entry = last ? comps.entries.find((e) => e.comp.id === last && e.editable) : undefined
    if (entry) openEntry(entry, false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comps, wanted, wantsDraft])

  /** Dev mode: a new comp is a meta comp or a personal one (asked). User mode: always their own. */
  const pickOrigin = async (): Promise<CompOrigin | null> => {
    if (!dev) return 'user'
    const answer = await dialogs.choose({
      title: 'Meta comp or personal comp?',
      message: 'Meta comps go into your draft and reach users when you publish it (Dev mode page). Personal comps stay on this PC (user data).',
      buttons: [
        { label: 'Personal comp', value: 'user', kind: 'ghost' },
        { label: 'Meta comp', value: 'meta', kind: 'primary' }
      ]
    })
    return answer === 'meta' || answer === 'user' ? answer : null
  }

  const newComp = async (): Promise<void> => {
    const origin = await pickOrigin()
    if (!origin || !(await confirmLeave())) return
    loadDoc(emptyDoc(), emptyDetails(), { id: null, base: null, origin }, [])
    setDialog(null)
  }

  const renameEntry = async (e: CompEntry, name: string): Promise<void> => {
    try {
      await window.squire.comps.save({ ...e.comp, name, updatedAt: new Date().toISOString() })
    } catch (err) {
      return failed('Rename', err)
    }
    if (e.comp.id === current.id && e.comp.origin === current.origin) {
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
      await window.squire.comps.save({ ...e.comp, id: newCompId(name), name, order: null, onTierList: e.comp.origin === 'meta', updatedAt: new Date().toISOString() })
    } catch (err) {
      return failed('Duplicate', err)
    }
    await refreshComps()
    toast(`Duplicated as “${name}”`)
  }

  const deleteComp = async (c: { id: string; name: string; origin: CompOrigin }): Promise<void> => {
    const ok = await dialogs.confirm({
      title: 'Delete comp?',
      message: `“${c.name}” will be deleted. This can't be undone.`,
      confirmLabel: 'Delete'
    })
    if (!ok) return
    try {
      await window.squire.comps.delete(c.id, c.origin)
    } catch (err) {
      return failed('Delete', err)
    }
    // Deleting the open comp clears the board (else autosave would save it again).
    if (c.id === current.id && c.origin === current.origin) loadDoc(emptyDoc(), emptyDetails(), NEW_USER, [])
    if (getLastCompId() === c.id) setLastCompId(null)
    toast(`Deleted “${c.name}”`)
    await refreshComps()
  }
  const deleteEntry = (e: CompEntry): Promise<void> => deleteComp({ id: e.comp.id, name: e.comp.name, origin: e.comp.origin })

  /** My comps: put one of the user's own comps on (or off) their tier list. */
  const toggleTierList = async (e: CompEntry): Promise<void> => {
    const onTierList = !e.comp.onTierList
    try {
      const saved = await window.squire.comps.save({ ...e.comp, onTierList })
      if (e.comp.id === current.id && e.comp.origin === current.origin) setCurrent((c) => ({ ...c, base: saved.comp }))
    } catch (err) {
      return failed('Saving', err)
    }
    toast(onTierList ? `“${e.comp.name}” is on your tier list` : `“${e.comp.name}” is off your tier list`)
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
    let lists = { flexUnits: [] as string[], itemPriority: [] as string[], exodia: [] as string[] }
    const extra: string[] = []
    try {
      if (isGameCode(text)) {
        const g = decodeGameCode(text, lk, gameSuffix)
        if (!g.championIds.length) return 'That team code has no champions this set knows.'
        units = g.championIds.map((championId, slot) => ({ championId, carry: false, star: 1, itemIds: [], slot, hex: { row: -1, col: -1 } }))
        name = 'Imported team'
        extra.push(...g.warnings)
      } else {
        const d = decodeShareCode(text)
        if (d.setId !== setId) extra.push(`This code is for ${d.setId}; it's shown with ${setId} data.`)
        units = d.units
        name = d.name
        // Unknown ids (another set, removed champions or items) are left out.
        lists = {
          flexUnits: d.flexUnits.filter((id) => lk.champions.has(id)).slice(0, MAX_FLEX),
          itemPriority: d.itemPriority.filter((id) => lk.items.has(id)).slice(0, MAX_ITEM_PRIORITY),
          exodia: d.exodia.filter((id) => lk.items.has(id)).slice(0, MAX_EXODIA)
        }
      }
    } catch (err) {
      return err instanceof Error ? err.message : String(err)
    }
    // Importing replaces the board: same as leaving this comp.
    const origin = await pickOrigin()
    if (!origin || !(await confirmLeave())) return null
    const warns = [...extra]
    const placed = unitsFromBoard(units, lk, warns)
    const next = { ...emptyDoc(), name, units: placed, ...lists }
    // An import is new, unsaved work.
    loadDoc(next, emptyDetails(), { id: null, base: null, origin }, warns, snapshot(emptyDoc(), emptyDetails()))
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
    rejection,
    toast
  }
  const actions: BoardActions = {
    onNew: () => void newComp(),
    onOpenComps: () => {
      refreshComps()
      setDialog('comps')
    },
    onCopy: copyCode,
    onPaste: pasteCode,
    // Only a comp that has a file (a new comp gets one with its first unit).
    onDelete: current.id ? () => void deleteComp({ id: current.id as string, name: doc.name, origin: current.origin }) : null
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
              <PoolCard
                tab={tab}
                setTab={(t) => {
                  setTab(t)
                  if (t === 'champions') setSelectedUid(null)
                }}
                onAddChampion={addChampion}
                onPickItem={pickItem}
              />
              <div className="builder__mid">
                <BoardCard view={view} setView={setView} canUndo={state.past.length > 0} statuses={statuses} actions={actions} />
                <div className="builder__items">
                  <ItemPriorityCard />
                  <ExodiaCard />
                </div>
              </div>
              <TraitList statuses={statuses} />
              {/* Meta-only (and so dev-only): user comps have no Comp stats, Guide or Conditions. */}
              {current.origin === 'meta' && (
                <>
                  <CompStatsCard details={details} setDetails={setDetails} />
                  <GuideCard details={details} setDetails={setDetails} />
                  <ConditionsCard />
                </>
              )}
            </div>
          </BuilderShell>

          {dialog === 'comps' && comps && (
            <CompsDialog
              entries={dev ? comps.entries : comps.entries.filter((e) => e.comp.origin === 'user')}
              current={current}
              dev={dev}
              onOpen={(e) => openEntry(e)}
              onNew={newComp}
              onRename={renameEntry}
              onDuplicate={duplicateEntry}
              onDelete={deleteEntry}
              onToggleTierList={toggleTierList}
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
