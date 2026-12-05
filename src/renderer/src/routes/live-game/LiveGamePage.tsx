import { PageHeader } from '../../components/PageHeader'
import './live-game.css'

// Live game: placeholder until the screen-reading tracker (engine/) exists. Not designed yet:
// it only has the shell, the set-wide splash background and the page title.
export default function LiveGamePage() {
  return (
    <div className="page page--live">
      <PageHeader first="Live" second="Game" />
      <section className="card live__card">
        <span className="live__status">No game detected</span>
        <h2 className="page-state__title">The live tracker is coming</h2>
        <p className="page-state__text">
          It will follow your game from screenshots on a second screen and recommend comps as your board, items and augments
          come in.
        </p>
      </section>
    </div>
  )
}
