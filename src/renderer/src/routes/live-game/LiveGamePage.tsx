import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { LiveDot } from '../../components/LiveDot'
import { PageHeader } from '../../components/PageHeader'
import { SegPill } from '../../components/SegPill'
import { assetUrl } from '../../lib/assets'
import { clock, secondsAgo, useLiveState, useNow } from '../../lib/live'
import { useMode } from '../../lib/mode'
import { useSetState } from '../../lib/set-data'
import { LIVE_RATES, type LiveFrameSave, type LiveItemRead, type LiveRead, type LiveReadBrief, type LiveState, type LiveUnit, type LiveWindowInfo } from '../../types/live'
import { GameView, gameSummary } from './GameView'
import './live-game.css'

// Live game. Outside a match: where the player is (closed / TFT open / lobby: src/main/live/
// index.ts) and what's needed to read the game. In a match: the game view (GameView.tsx): the
// board on screen, my numbers, augments, items, traits and shop, and every opponent (click one
// for their board as last scouted). "Live for" counts from the start of the match.
// Dev mode adds the raw reads of the last frame (every read with its confidence), the Capture
// card (reads a second, and live stats: real reads a second, read and copy times, dropped frames,
// and the CPU, GPU and memory of TFT Squire's own processes, never the game's) and the window
// diagnostics: every window of a TFT / Riot / League process, which one capture is on, and "Save
// last frame" (two PNGs of what the engine was given: only ever on the button's click).

export default function LiveGamePage() {
  const s = useSetState()
  const live = useLiveState(true)
  const now = useNow()
  const patch = s.status === 'ready' ? `Patch ${s.value.set.manifest.patch}` : null
  const icons = useMemo(() => {
    const m = new Map<string, string>()
    if (s.status === 'ready') {
      for (const it of s.value.set.items) if (it.iconPath) m.set(it.id, it.iconPath)
      for (const a of s.value.set.augments) if (a.iconPath) m.set(a.id, a.iconPath)
      for (const c of s.value.set.champions) if (c.iconPath) m.set(c.id, c.iconPath)
    }
    return m
  }, [s])
  const since = live?.game.phase === 'match' ? live.game.matchSince : null
  const dev = useMode() === 'dev'
  const inMatch = !!live && (live.game.phase === 'match' || !!live.fixture)
  const game = inMatch ? live?.reads?.game : undefined
  const summary = gameSummary(game)

  return (
    <div className="page page--live">
      <PageHeader
        first="Live"
        second="Game"
        chips={[
          patch,
          <span key="live" className="live__length">
            Live for <span className="mono">{since ? clock(now - since) : '00:00'}</span>
          </span>,
          summary && (
            <span key="game" data-testid="live-summary">
              {summary}
            </span>
          )
        ]}
      />
      {live && game && live.reads ? (
        <GameView reads={live.reads} game={game} dev={dev} />
      ) : (
        <section className="card live__card">
          {live ? <Status live={live} /> : <p className="live__muted">Starting…</p>}
          {inMatch && <p className="live__muted">Waiting for the first read of the match…</p>}
        </section>
      )}
      {dev && live && game && (
        <section className="card live__card">
          <Status live={live} />
        </section>
      )}
      {dev && live && inMatch && (live.reads || live.capture === 'running' || live.fixture) && (
        <section className="card live__card" data-testid="live-raw">
          <Reads live={live} now={now} icons={icons} />
        </section>
      )}
      {dev && live && (
        <section className="card live__card" data-testid="live-capture-stats">
          <CaptureStats live={live} />
        </section>
      )}
      {dev && live && (
        <section className="card live__card" data-testid="live-windows">
          <Windows live={live} />
        </section>
      )}
    </div>
  )
}

function Status({ live }: { live: LiveState }) {
  const w = live.game.window
  const phase = live.game.phase
  return (
    <div className="live__status-block">
      <span className="live__status" data-testid="live-status" data-phase={phase}>
        <LiveDot live={phase === 'match'} />
        {PHASE_TEXT[phase]}
      </span>
      {phase === 'open' && (
        <p className="live__muted">
          TFT is running, but the lobby and a match run in the same program: only the screen tells them apart. Turn on Live capture to see
          which.
        </p>
      )}
      <dl className="live__facts">
        <dt>TFT client</dt>
        <dd>{live.game.running ? 'Running' : 'Not running'}</dd>
        <dt>Match HUD</dt>
        <dd>{hudText(live)}</dd>
        <dt>Game window</dt>
        <dd>
          {w
            ? `${w.width} × ${w.height}${w.minimized ? ', minimised' : ''}${w.fillsMonitor ? ', fills the screen' : ', windowed'}`
            : 'None'}
        </dd>
        <dt>Reader</dt>
        <dd>{engineText(live)}</dd>
        <dt>Live capture</dt>
        <dd>
          {captureText(live)}
          {!live.autoCapture && (
            <>
              {' '}
              <Link to="/settings" className="live__link">
                Turn on in Settings
              </Link>
            </>
          )}
        </dd>
      </dl>
    </div>
  )
}

const PHASE_TEXT: Record<LiveState['game']['phase'], string> = {
  closed: 'Not running',
  open: 'TFT open',
  lobby: 'In the lobby',
  match: 'In a match'
}

function hudText(live: LiveState): string {
  const h = live.reads?.hud
  if (!h || (live.capture !== 'running' && !live.fixture)) return live.autoCapture ? 'Not read yet' : 'Needs Live capture'
  if (live.reads?.frame?.black) return "Can't tell: the captured picture is black (Windows sent an empty frame)"
  const verdict = h.value === true ? 'On screen' : h.value === false ? 'Not on screen' : 'Unsure'
  return `${verdict} (${h.found} of ${Object.keys(h.anchors).length} parts found, ${Math.round(h.confidence * 100)}%)`
}

function engineText(live: LiveState): string {
  switch (live.engine) {
    case 'ready':
      return 'Ready'
    case 'starting':
      return 'Starting…'
    case 'off':
      return 'Off'
    default:
      return live.engineMessage ?? 'Not available'
  }
}

function captureText(live: LiveState): string {
  if (live.fixture) return `Test screenshot: ${live.fixture}`
  switch (live.capture) {
    case 'running':
      return `Capturing the TFT window ${live.rate} times a second`
    case 'waiting':
      return 'On, waiting for the TFT window'
    case 'error':
      return live.captureMessage ?? 'Capture failed'
    default:
      return live.autoCapture ? 'On, waiting for TFT' : 'Off'
  }
}

function Reads({ live, now, icons }: { live: LiveState; now: number; icons: Map<string, string> }) {
  const r = live.reads
  const updated = secondsAgo(live.readAt, now)
  if (!r) return <p className="live__muted">Waiting for the first read…</p>
  const bench = r.bench.filter((b) => !b.empty || b.held)
  const units = r.units ?? []
  const board = units.filter((u) => u.side === 'mine' && u.zone === 'board')
  const benchUnits = units.filter((u) => u.side === 'mine' && u.zone === 'bench' && !u.empty).sort((a, b) => (a.benchSlot ?? 0) - (b.benchSlot ?? 0))
  const enemies = units.filter((u) => u.side !== 'mine')
  const shop = r.shop?.slots ?? []
  return (
    <div className="live__reads">
      <h3 className="live__label">Raw reads of the last frame (dev mode)</h3>
      <p className="live__muted">
        {r.mode ? `${r.mode} layout · ` : ''}Last read {updated} · {r.ms} ms · {r.window.width} × {r.window.height}
        {!r.window.aspectSupported && ' · not 16:9: reads are uncertain'} · threshold {Math.round(live.threshold * 100)}%
      </p>
      <div className="live__row">
        <h3 className="live__label">Round</h3>
        <ReadValue read={r.round} text={r.round.value ?? '—'} now={now} held={(v) => String(v)} />
      </div>
      <div className="live__row">
        <h3 className="live__label">Health</h3>
        <ReadValue read={r.health} text={r.health.value === null ? '—' : String(r.health.value)} now={now} held={(v) => String(v)} />
      </div>
      <div className="live__row">
        <h3 className="live__label">Level</h3>
        <ReadValue read={r.level} text={r.level.value === null ? '—' : String(r.level.value)} now={now} held={(v) => String(v)} />
        {!r.level.certain && (r.level.hud || r.level.badge) && (
          <span className="live__muted">
            "Lvl." reads <span className="mono">{brief(r.level.hud)}</span> · portrait badge reads{' '}
            <span className="mono">{brief(r.level.badge)}</span>
          </span>
        )}
      </div>
      <div className="live__row">
        <h3 className="live__label">XP</h3>
        <ReadValue
          read={r.xp}
          text={r.xp.value === null ? '—' : `${r.xp.value.current}/${r.xp.value.needed}`}
          now={now}
          held={(v) => {
            const x = v as { current: number; needed: number }
            return `${x.current}/${x.needed}`
          }}
        />
      </div>
      <div className="live__row">
        <h3 className="live__label">Gold</h3>
        <ReadValue read={r.gold} text={r.gold.value === null ? '—' : String(r.gold.value)} now={now} held={(v) => String(v)} />
      </div>
      <div className="live__row">
        <h3 className="live__label">Item bench</h3>
        <div className="live__items">
          {bench.length === 0 && <span className="live__muted">Empty</span>}
          {bench.map((b) => (
            <ItemRead key={b.slot} read={b} icons={icons} now={now} />
          ))}
        </div>
      </div>
      <div className="live__row">
        <h3 className="live__label">Shop</h3>
        <div className="live__items">
          {shop.length === 0 && <span className="live__muted">Not read</span>}
          {shop.map((c) =>
            c.empty && !c.held ? (
              <span key={c.slot} className="live__item live__muted">
                Empty
              </span>
            ) : (
              <ItemRead key={c.slot} read={c} icons={icons} now={now} />
            )
          )}
        </div>
      </div>
      <UnitRows label="Your board" units={board} none="No units on your board" icons={icons} />
      <UnitRows label="Your bench" units={benchUnits} none="No units on your bench" icons={icons} />
      <UnitRows label="Enemy units" units={enemies} none="No enemy units" icons={icons} />
      <div className="live__row">
        <h3 className="live__label">Augments</h3>
        <div className="live__items">
          {r.augments.status === 'not-built' && <span className="live__muted">Not read yet: {r.augments.reason ?? ''}</span>}
          {r.augments.status === 'ok' && r.augments.augments.length === 0 && <span className="live__muted">None yet</span>}
          {r.augments.augments.map((a, i) => (
            <ItemRead key={i} read={a} icons={icons} now={now} />
          ))}
        </div>
      </div>
    </div>
  )
}

/** "2★ · hex 1-4", "1★ · bench 3", "3★?": star level and where the unit stands. */
function unitText(u: LiveUnit): string {
  const stars = u.stars?.value == null ? '?★' : `${u.stars.value}★${u.stars.certain ? '' : '?'}`
  const where =
    u.side !== 'mine' ? null : u.zone === 'bench' ? `bench ${(u.benchSlot ?? 0) + 1}` : u.hex ? `hex ${u.hex[0] + 1}-${u.hex[1] + 1}` : 'board'
  return where ? `${stars} · ${where}` : stars
}

/** Units (green health bar = yours, red = an enemy's): which champion, star level, where they
 *  stand, their items. */
function UnitRows({ label, units, none, icons }: { label: string; units: LiveUnit[]; none: string; icons: Map<string, string> }) {
  return (
    <div className="live__row">
      <h3 className="live__label">{label}</h3>
      <div className="live__units">
        {units.length === 0 && <span className="live__muted">{none}</span>}
        {units.map((u, i) => (
          <div key={i} className="live__unit">
            {u.champion ? (
              <ItemRead read={u.champion} icons={icons} />
            ) : (
              <span className="live__muted">Champion not read (older engine)</span>
            )}
            <span className="live__muted mono">{unitText(u)}</span>
            <div className="live__items">
              {(u.items ?? []).map((it) => (
                <ItemRead key={it.spot} read={it} icons={icons} />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

/** One of the two level reads: "5 (88%)", or "—" when it saw nothing. */
function brief(read: LiveReadBrief | null): string {
  return read?.value == null ? '—' : `${read.value} (${Math.round(read.confidence * 100)}%)`
}

/** "Unverified · 12 s ago": a remembered value shown while the read is unsure. */
function Unverified({ at, now }: { at: number; now: number }) {
  return <span className="live__unverified mono">Unverified · seen {secondsAgo(at, now)}</span>
}

function ReadValue({ read, text, now, held }: { read: LiveRead<unknown>; text: string; now?: number; held?: (v: unknown) => string }) {
  // Unsure now, but seen for sure earlier in this match: show that, tagged.
  if (!read.certain && read.held && held && now !== undefined) {
    return (
      <span className="live__value" data-held>
        <span className="live__big mono">{held(read.held.value)}</span>
        <Unverified at={read.held.at} now={now} />
      </span>
    )
  }
  return (
    <span className="live__value" data-certain={read.certain || undefined}>
      <span className="live__big mono">{read.certain ? text : read.value === null ? '—' : `${text}?`}</span>
      <Confidence read={read} />
    </span>
  )
}

function ItemRead({ read, icons, now }: { read: LiveItemRead; icons: Map<string, string>; now?: number }) {
  if (!read.certain && read.held && now !== undefined) {
    const id = String(read.held.value)
    const heldIcon = icons.get(id)
    return (
      <span className="live__item" data-held>
        {heldIcon ? <img className="live__icon" src={assetUrl(heldIcon)} alt="" /> : <span className="live__icon live__icon--none" />}
        <span className="live__item-text">
          <span className="truncate">{read.held.name ?? id}</span>
          <Unverified at={read.held.at} now={now} />
        </span>
      </span>
    )
  }
  const icon = read.value ? icons.get(read.value) : undefined
  return (
    <span className="live__item" data-certain={read.certain || undefined}>
      {icon ? <img className="live__icon" src={assetUrl(icon)} alt="" /> : <span className="live__icon live__icon--none" />}
      <span className="live__item-text">
        <span className="truncate">{read.certain ? read.name : `Uncertain${read.name ? ` (${read.name}?)` : ''}`}</span>
        <Confidence read={read} />
      </span>
    </span>
  )
}

function Confidence({ read }: { read: LiveRead<unknown> }) {
  return (
    <span className="live__conf mono" data-certain={read.certain || undefined}>
      {Math.round(read.confidence * 100)}%{read.certain ? '' : ' · uncertain'}
    </span>
  )
}

/** Dev mode: every window of a TFT / Riot / League process (window list only, never pixels). */
/** Dev mode: the capture rate, and what capture and reading really do and cost while it runs. */
function CaptureStats({ live }: { live: LiveState }) {
  // Sampling costs a little itself: only while this card is on screen.
  useEffect(() => {
    void window.squire.live.watchStats(true)
    return () => void window.squire.live.watchStats(false)
  }, [])
  const st = live.stats
  const capturing = live.capture === 'running'
  const pct = (v: number | null): string => (v === null ? '—' : v > 0 && v < 0.05 ? '<0.1%' : `${v.toFixed(1)}%`)
  return (
    <div className="live__reads">
      <h3 className="live__label">Capture (dev mode)</h3>
      <div className="live__save">
        <span className="live__muted">Reads a second</span>
        <span className="seg" role="radiogroup" aria-label="Reads a second" data-testid="live-rate">
          <SegPill />
          {LIVE_RATES.map((r) => (
            <button key={r} className="seg__opt mono" role="radio" aria-checked={live.rate === r} onClick={() => void window.squire.live.setRate(r)}>
              {r}
            </button>
          ))}
        </span>
        <span className="live__muted">{capturing ? 'Changing it restarts capture.' : 'Takes effect when capture runs.'}</span>
      </div>
      <RecordMatches live={live} />
      {st ? (
        <>
          <dl className="live__facts">
            <dt>Reads a second</dt>
            <dd className="mono">
              {st.readsPerSecond.toFixed(1)} of {live.rate}
            </dd>
            <dt>Read time</dt>
            <dd className="mono">{st.readMs === null ? '—' : `${st.readMs} ms`} engine · {st.copyMs === null ? '—' : `${st.copyMs} ms`} copy off the GPU</dd>
            <dt>Frames dropped</dt>
            <dd className="mono">
              {st.droppedPerSecond.toFixed(1)} a second · {st.droppedTotal} since capture started
            </dd>
            <dt>TFT Squire</dt>
            <dd className="mono">
              CPU {pct(st.cpu)} · GPU {pct(st.gpu)}
              {st.gpuEngine ? ` (${st.gpuEngine})` : ''} · {Math.round(st.memoryMb)} MB
            </dd>
          </dl>
          <p className="live__muted">
            Over the last 10 seconds. CPU is a share of the whole processor (all cores = 100%); GPU is the busiest GPU engine, from Windows&apos;
            own GPU counters (Task Manager&apos;s numbers). Only TFT Squire&apos;s own processes, never the game&apos;s.
            {st.gpuNote ? ` GPU: ${st.gpuNote}` : ''}
          </p>
          <table className="live__usage">
            <thead>
              <tr>
                <th>Process</th>
                <th>PID</th>
                <th>CPU</th>
                <th>GPU</th>
                <th>Memory</th>
              </tr>
            </thead>
            <tbody className="mono">
              {st.processes.map((p) => (
                <tr key={p.pid}>
                  <td className="truncate">{p.name}</td>
                  <td>{p.pid}</td>
                  <td>{pct(p.cpu)}</td>
                  <td>{pct(p.gpu)}</td>
                  <td>{Math.round(p.memoryMb)} MB</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : (
        <p className="live__muted">Starting the stats…</p>
      )}
    </div>
  )
}

const formatBytes = (b: number): string =>
  b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b >= 1e6 ? `${Math.round(b / 1e6)} MB` : `${Math.round(b / 1e3)} kB`

/** Dev mode: record every match (video of the TFT window + every read, src/main/live/recording.ts). */
function RecordMatches({ live }: { live: LiveState }) {
  const rec = live.recording
  return (
    <div className="live__save">
      <span className="live__muted">Record matches</span>
      <span className="seg" role="radiogroup" aria-label="Record matches" data-testid="live-record">
        <SegPill />
        {[false, true].map((on) => (
          <button key={String(on)} className="seg__opt" role="radio" aria-checked={live.record === on} onClick={() => void window.squire.live.setRecord(on)}>
            {on ? 'On' : 'Off'}
          </button>
        ))}
      </span>
      <button className="btn btn--sm" onClick={() => void window.squire.live.showSessions()}>
        Show sessions folder
      </button>
      <span className="live__muted">
        {rec
          ? `Recording · ${formatBytes(rec.bytes)} · ${rec.reads} reads · ${rec.parts} video part${rec.parts === 1 ? '' : 's'}`
          : live.record
            ? 'Starts with the next match.'
            : 'Off.'}{' '}
        {live.sessionsBytes > 0 ? `Sessions on disk: ${formatBytes(live.sessionsBytes)}` : ''}
      </span>
    </div>
  )
}

function Windows({ live }: { live: LiveState }) {
  const g = live.game
  const rows = [...g.windows].sort((a, b) => Number(b.visible) - Number(a.visible))
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState<LiveFrameSave | null>(null)
  const save = async (): Promise<void> => {
    setSaving(true)
    try {
      setSaved(await window.squire.live.saveFrame())
    } catch (err) {
      setSaved({ ok: false, message: (err as Error).message })
    } finally {
      setSaving(false)
    }
  }
  return (
    <div className="live__reads">
      <h3 className="live__label">Windows (dev mode)</h3>
      <div className="live__save">
        <button className="btn btn--sm" onClick={() => void save()} disabled={saving || live.capture !== 'running'} data-testid="live-save-frame">
          {saving ? 'Saving…' : 'Save last frame'}
        </button>
        {saved?.ok && (
          <button className="btn btn--sm" onClick={() => void window.squire.live.showFrame()}>
            Show in folder
          </button>
        )}
        <span className="live__muted">
          {saved
            ? saved.ok
              ? 'Saved the frame as captured and with the crop regions drawn:'
              : `Not saved: ${saved.message}`
            : live.capture === 'running'
              ? 'The latest frame sent for reading, as captured and with the crop regions drawn on it.'
              : 'Needs capture running.'}
        </span>
      </div>
      {saved?.ok && (
        <ul className="live__files">
          {saved.files.map((f) => (
            <li key={f} className="mono live__path">
              {f}
            </li>
          ))}
        </ul>
      )}
      <p className="live__muted">
        Capturing: {live.capturedHwnd ? hwndText(live.capturedHwnd) : 'no window'}. Picked:{' '}
        {g.pickedHwnd ? `${hwndText(g.pickedHwnd)} (${g.pickReason})` : g.pickReason || 'none'}. Processes:{' '}
        {g.processes.map((p) => `${p.name} (${p.pid})`).join(', ') || 'none'}.
      </p>
      <p className="live__muted">
        Logged on every change to <span className="mono live__path">{live.windowLog}</span>
      </p>
      {rows.length === 0 ? (
        <p className="live__muted">No TFT, Riot or League windows.</p>
      ) : (
        <table className="live__windows">
          <thead>
            <tr>
              <th>Capture</th>
              <th>Process</th>
              <th>PID</th>
              <th>Title</th>
              <th>Class</th>
              <th>Size</th>
              <th>Scale</th>
              <th>State</th>
              <th>Handle</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((w) => (
              <tr key={w.hwnd} data-hidden={!w.visible || undefined} data-captured={w.hwnd === live.capturedHwnd || undefined}>
                <td>{w.hwnd === live.capturedHwnd ? 'Captured' : w.hwnd === g.pickedHwnd ? 'Picked' : ''}</td>
                <td className="truncate">{w.process}</td>
                <td className="mono">{w.pid}</td>
                <td className="truncate">{w.title || '(no title)'}</td>
                <td className="truncate">{w.className}</td>
                <td className="mono">
                  {w.width} × {w.height}
                </td>
                <td className="mono">{Math.round((w.dpi / 96) * 100)}%</td>
                <td>{windowState(w)}</td>
                <td className="mono">{hwndText(w.hwnd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

const hwndText = (h: number): string => `0x${h.toString(16).toUpperCase()}`

function windowState(w: LiveWindowInfo): string {
  return [w.visible ? 'Visible' : 'Hidden', w.minimized && 'minimised', w.cloaked && 'cloaked', w.owned && 'owned'].filter(Boolean).join(', ')
}
