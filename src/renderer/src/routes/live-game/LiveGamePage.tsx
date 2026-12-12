import { useMemo } from 'react'
import { Link } from 'react-router'
import { LiveDot } from '../../components/LiveDot'
import { PageHeader } from '../../components/PageHeader'
import { assetUrl } from '../../lib/assets'
import { clock, secondsAgo, useLiveState, useNow } from '../../lib/live'
import { useSetState } from '../../lib/set-data'
import type { LiveItemRead, LiveRead, LiveState, LiveUnit } from '../../types/live'
import './live-game.css'

// Live game: a plain, temporary readout of what the engine reads (the final design comes later).
// Where the player is (closed / TFT open / lobby / match: src/main/live/index.ts), then gold,
// the item bench, your units' and enemy units' items and augments, each with its confidence and
// when it was last read. Reads under the engine's threshold show as uncertain instead of as a
// value. "Live for" counts from the start of the match.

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
