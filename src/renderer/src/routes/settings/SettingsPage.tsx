import { PageHeader } from '../../components/PageHeader'
import { SegPill } from '../../components/SegPill'
import { useLiveState } from '../../lib/live'
import './settings.css'

// Settings. Settings > Appearance was removed in Layout round 2; the backgrounds and glass it
// controlled are fixed theme values now (tokens.css and THEME_SPLASH in lib/backgrounds.ts).
//
// Live capture: off by default. When on, the app reads the TFT window by itself whenever a game
// is detected (src/main/live/). Saved in the user data folder (settings.json).
export default function SettingsPage() {
  const live = useLiveState(false)
  const on = live?.autoCapture ?? null
  const set = (value: boolean): void => {
    void window.squire.live.setAutoCapture(value)
  }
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
    </div>
  )
}
