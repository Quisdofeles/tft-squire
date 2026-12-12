import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { LiveDot } from '../../components/LiveDot'
import { PageHeader } from '../../components/PageHeader'
import { assetUrl } from '../../lib/assets'
import { clock, secondsAgo, useLiveState, useNow } from '../../lib/live'
import { useMode } from '../../lib/mode'
import { useSetState } from '../../lib/set-data'
import type { LiveFrameSave, LiveItemRead, LiveRead, LiveReadBrief, LiveState, LiveUnit, LiveWindowInfo } from '../../types/live'
import './live-game.css'

// Live game: a plain, temporary readout of what the engine reads (the final design comes later).
// Where the player is (closed / TFT open / lobby / match: src/main/live/index.ts), then gold,
// the item bench, your units' and enemy units' items and augments, each with its confidence and
// when it was last read. Reads under the engine's threshold show as uncertain instead of as a
// value. "Live for" counts from the start of the match. Dev mode adds the window diagnostics:
// every window of a TFT / Riot / League process, which one capture is on, and "Save last frame"
// (two PNGs of what the engine was given: only ever on the button's click).

export default function LiveGamePage() {
  const s = useSetState()
  const live = useLiveState(true)
  const now = useNow()
  const patch = s.status === 'ready' ? `Patch ${s.value.set.manifest.patch}` : null
  const icons = useMemo(() => {
    const m = new Map<string, string>()
    if (s.status === 'ready') for (const it of s.value.set.items) if (it.iconPath) m.set(it.id, it.iconPath)
    return m
  }, [s])
  const since = live?.game.phase === 'match' ? live.game.matchSince : null
  const dev = useMode() === 'dev'

  return (
    <div className="page page--live">
      <PageHeader
        first="Live"
        second="Game"
        chips={[
          patch,
          <span key="live" className="live__length">
            Live for <span className="mono">{since ? clock(now - since) : '00:00'}</span>
          </span>
        ]}
      />
      <section className="card live__card">
        {live ? <Status live={live} /> : <p className="live__muted">Starting…</p>}
      </section>
      {live && (live.game.phase === 'match' || live.fixture) && (live.reads || live.capture === 'running' || live.fixture) && (
        <section className="card live__card">
          <Reads live={live} now={now} icons={icons} />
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
      return 'Reading the TFT window about 2 times a second'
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
  const bench = r.bench.filter((b) => !b.empty)
  const yours = r.units.filter((u) => u.bar === 'green' && u.items.length > 0)
  const enemies = r.units.filter((u) => u.bar === 'red' && u.items.length > 0)
  return (
    <div className="live__reads">
      <p className="live__muted">
        Last read {updated} · {r.ms} ms · {r.window.width} × {r.window.height}
        {!r.window.aspectSupported && ' · not 16:9: reads are uncertain'} · threshold {Math.round(live.threshold * 100)}%
      </p>
      <div className="live__row">
        <h3 className="live__label">Round</h3>
        <ReadValue read={r.round} text={r.round.value ?? '—'} />
      </div>
      <div className="live__row">
        <h3 className="live__label">Health</h3>
        <ReadValue read={r.health} text={r.health.value === null ? '—' : String(r.health.value)} />
      </div>
      <div className="live__row">
        <h3 className="live__label">Level</h3>
        <ReadValue read={r.level} text={r.level.value === null ? '—' : String(r.level.value)} />
        {!r.level.certain && (r.level.hud || r.level.badge) && (
          <span className="live__muted">
            "Lvl." reads <span className="mono">{brief(r.level.hud)}</span> · portrait badge reads{' '}
            <span className="mono">{brief(r.level.badge)}</span>
          </span>
        )}
      </div>
      <div className="live__row">
        <h3 className="live__label">XP</h3>
        <ReadValue read={r.xp} text={r.xp.value === null ? '—' : `${r.xp.value.current}/${r.xp.value.needed}`} />
      </div>
      <div className="live__row">
        <h3 className="live__label">Gold</h3>
        <ReadValue read={r.gold} text={r.gold.value === null ? '—' : String(r.gold.value)} />
      </div>
      <div className="live__row">
        <h3 className="live__label">Item bench</h3>
        <div className="live__items">
          {bench.length === 0 && <span className="live__muted">Empty</span>}
          {bench.map((b) => (
            <ItemRead key={b.slot} read={b} icons={icons} />
          ))}
        </div>
      </div>
      <UnitRows label="Your units' items" who="Your unit" units={yours} none="No items on your units" icons={icons} />
      <UnitRows label="Enemy units' items" who="Enemy unit" units={enemies} none="No enemy units with items" icons={icons} />
      <div className="live__row">
        <h3 className="live__label">Augments</h3>
        <span className="live__muted">{r.augments.status === 'not-built' ? `Not read yet: ${r.augments.reason ?? ''}` : ''}</span>
      </div>
    </div>
  )
}

/** Units with items (green health bar = yours, red = an enemy's), where on screen, and their items. */
function UnitRows({ label, who, units, none, icons }: { label: string; who: string; units: LiveUnit[]; none: string; icons: Map<string, string> }) {
  return (
    <div className="live__row">
      <h3 className="live__label">{label}</h3>
      <div className="live__units">
        {units.length === 0 && <span className="live__muted">{none}</span>}
        {units.map((u, i) => (
          <div key={i} className="live__unit">
            <span className="live__muted">
              {who} at{' '}
              <span className="mono">
                {Math.round(u.x * 100)}%, {Math.round(u.y * 100)}%
              </span>
            </span>
            <div className="live__items">
              {u.items.map((it) => (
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

function ReadValue({ read, text }: { read: LiveRead<unknown>; text: string }) {
  return (
    <span className="live__value" data-certain={read.certain || undefined}>
      <span className="live__big mono">{read.certain ? text : read.value === null ? '—' : `${text}?`}</span>
      <Confidence read={read} />
    </span>
  )
}

function ItemRead({ read, icons }: { read: LiveItemRead; icons: Map<string, string> }) {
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
