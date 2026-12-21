import { PageHeader } from '../../components/PageHeader'
import { SegPill } from '../../components/SegPill'
import { useLiveState } from '../../lib/live'
import './settings.css'

// Settings. Settings > Appearance was removed in Layout round 2; the backgrounds and glass it
// controlled are fixed theme values now (tokens.css and THEME_SPLASH in lib/backgrounds.ts).
//
// Live capture: off by default. When on, the app reads the TFT window by itself whenever a game
// is detected (src/main/live/). Saved in the user data folder (settings.json).
// Record matches: off by default, every user. Each match is saved to the user data folder's
// sessions\ (video of the TFT window + every read, src/main/live/recording.ts); never uploaded.

const formatBytes = (b: number): string =>
  b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b >= 1e6 ? `${Math.round(b / 1e6)} MB` : `${Math.round(b / 1e3)} kB`

export default function SettingsPage() {
  const live = useLiveState(false)
  const on = live?.autoCapture ?? null
  const set = (value: boolean): void => {
    void window.squire.live.setAutoCapture(value)
  }
  const record = live?.record ?? null
  const rec = live?.recording ?? null
  const status = rec
    ? `Recording this match · ${formatBytes(rec.bytes)} so far`
    : record
      ? on
        ? 'Starts with your next match.'
        : 'Turn on Live capture to record.'
      : ''
  return (
    <div className="page page--settings">
      <PageHeader first="Settings" />
      <section className="card settings__card">
        <h2 className="card__title">Live capture</h2>
        <p className="settings__text">
          When on, TFT Squire reads your TFT window (only that window, about 2 times a second) whenever a game is running, and
          shows your gold, items and augments on the Live game page. Off by default.
        </p>
        <span className="seg" role="radiogroup" aria-label="Live capture" data-testid="live-capture-toggle">
          <SegPill />
          <button className="seg__opt" role="radio" aria-checked={on === false} onClick={() => set(false)}>
            Off
          </button>
          <button className="seg__opt" role="radio" aria-checked={on === true} onClick={() => set(true)}>
            On
          </button>
        </span>
      </section>
      <section className="card settings__card">
        <h2 className="card__title">Record matches</h2>
        <p className="settings__text">
          When on, every match is saved on this PC: a video of the TFT window (only that window) and everything TFT Squire
          read, so you can watch it back or send it in with a bug report. About 2.7 GB an hour; nothing is uploaded or
          deleted automatically. Needs Live capture. Off by default.
        </p>
        <div className="settings__row">
          <span className="seg" role="radiogroup" aria-label="Record matches" data-testid="live-record">
            <SegPill />
            <button className="seg__opt" role="radio" aria-checked={record === false} onClick={() => void window.squire.live.setRecord(false)}>
              Off
            </button>
            <button className="seg__opt" role="radio" aria-checked={record === true} onClick={() => void window.squire.live.setRecord(true)}>
              On
            </button>
          </span>
          <button className="btn btn--sm" onClick={() => void window.squire.live.showSessions()}>
            Show recordings folder
          </button>
        </div>
        {status || (live?.sessionsBytes ?? 0) > 0 ? (
          <p className="settings__text" data-testid="live-record-status">
            {status}
            {status && (live?.sessionsBytes ?? 0) > 0 ? ' · ' : ''}
            {(live?.sessionsBytes ?? 0) > 0 ? `Recordings on disk: ${formatBytes(live!.sessionsBytes)}` : ''}
          </p>
        ) : null}
      </section>
    </div>
  )
}
