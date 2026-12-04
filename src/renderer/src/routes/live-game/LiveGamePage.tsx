import './live-game.css'

// Live game: placeholder until the screen-reading tracker (engine/) exists.
export default function LiveGamePage() {
  return (
    <div className="live">
      <section className="card live__card">
        <span className="live__status">
          <span className="live-dot" aria-hidden />
          Live game
        </span>
        <h1 className="page-state__title">The live tracker is coming</h1>
        <p className="page-state__text">
          It will follow your game from screenshots on a second screen and recommend comps as your board, items and augments
          come in.
        </p>
      </section>
    </div>
  )
}
