import { HexBoard } from '../../components/game'
import { PageHeader } from '../../components/PageHeader'
import { SegPill } from '../../components/SegPill'
import { LiveIcon } from '../../components/Sidebar'
import { PREVIEW_OPTIONS, type PreviewKey, setPreviewOption, usePreviewOption } from '../../lib/preview-options'
import './settings.css'

// Settings. Settings > Appearance was removed in Layout round 2; the backgrounds and glass it
// controlled are fixed theme values now (tokens.css and THEME_SPLASH in lib/backgrounds.ts).
// TEMPORARY: "Preview options" lets the owner click through design versions (empty board hexes,
// the Live game icon). It goes away once a version is picked (lib/preview-options.ts).
export default function SettingsPage() {
  return (
    <div className="page page--settings">
      <PageHeader first="Settings" />
      <section className="card preview-opts" aria-label="Preview options">
        <div className="preview-opts__head">
          <h2 className="card__title">Preview options</h2>
          <span className="preview-opts__tag">Temporary</span>
        </div>
        <p className="preview-opts__intro">Click through the versions; the choice applies everywhere in the app right away and is remembered. Tell Claude which one to keep.</p>
        <PreviewRow k="hex" preview={<HexPreview />} />
        <PreviewRow k="liveIcon" preview={<IconPreview />} />
      </section>
    </div>
  )
}

function PreviewRow<K extends PreviewKey>({ k, preview }: { k: K; preview: React.ReactNode }) {
  const opt = PREVIEW_OPTIONS[k]
  const value = usePreviewOption(k)
  const current = opt.choices.find((c) => c.value === value)
  return (
    <div className="preview-opts__row">
      <div className="preview-opts__text">
        <h3 className="card__title card__title--sm">{opt.label}</h3>
        <p className="preview-opts__note">{opt.note}</p>
        <span className="seg preview-opts__seg" role="radiogroup" aria-label={opt.label}>
          <SegPill />
          {opt.choices.map((c) => (
            <button key={c.value} className="seg__opt" role="radio" aria-checked={value === c.value} onClick={() => setPreviewOption(k, c.value as never)}>
              {c.label}
            </button>
          ))}
        </span>
        <p className="preview-opts__hint">{current?.hint}</p>
      </div>
      <div className="preview-opts__preview">{preview}</div>
    </div>
  )
}

/** Two rows of empty hexes, as on the Team builder board (hover them). */
function HexPreview() {
  return <HexBoard rows={2} cols={4} className="hex-board--builder hex-board--preview" cell={() => ({ edge: 'empty' })} />
}

/** The chosen icon as the sidebar shows it, big and small. */
function IconPreview() {
  return (
    <div className="preview-opts__icons">
      <span className="preview-opts__icon-lg">
        <LiveIcon />
      </span>
      <span className="sidebar__link preview-opts__link">
        <LiveIcon />
        <span>Live game</span>
      </span>
    </div>
  )
}
