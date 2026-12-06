import { LiveDot } from '../../components/LiveDot'
import { PageHeader } from '../../components/PageHeader'
import { useSetState } from '../../lib/set-data'
import './live-game.css'

// Live game: placeholder until the screen-reading tracker (engine/) exists. Not designed yet:
// it only has the shell, the set-wide splash background, the page title and its chips: the
// patch, and the game length ("Live for 00:00", a placeholder that doesn't count yet).
export default function LiveGamePage() {
  const s = useSetState()
  const patch = s.status === 'ready' ? `Patch ${s.value.set.manifest.patch}` : null
  return (
    <div className="page page--live">
      <PageHeader
        first="Live"
        second="Game"
        chips={[
          patch,
          <span key="live" className="live__length">
            Live for <span className="mono">00:00</span>
          </span>
        ]}
      />
      <section className="card live__card">
        <span className="live__status">
          <LiveDot live={false} />
          No game detected
        </span>
        <h2 className="page-state__title">The live tracker is coming</h2>
        <p className="page-state__text">
          It will follow your game from screenshots on a second screen and recommend comps as your board, items and augments
          come in.
        </p>
      </section>
    </div>
  )
}
