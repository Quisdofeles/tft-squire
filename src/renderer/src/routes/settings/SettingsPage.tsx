// Settings > Appearance: the splash backgrounds (Tier list image, zoom, focus, fade, dim) and
// the glass panels (opacity, blur). Every change applies live and is remembered
// (lib/appearance.tsx). "Preview" switches the background behind this page between the
// Tier list splash and a champion splash, so the champion settings can be judged here too.

import { useMemo, useState } from 'react'
import { usePageBackground } from '../../components/Background'
import { useDialogs } from '../../components/Dialog'
import { PageHeader } from '../../components/PageHeader'
import { Slider } from '../../components/Slider'
import { useToast } from '../../components/Toast'
import { APPEARANCE_RANGES, useAppearance } from '../../lib/appearance'
import { assetUrl } from '../../lib/assets'
import { SET_SPLASHES } from '../../lib/backgrounds'
import { compIconChampion } from '../../lib/comp-format'
import { getLastCompId } from '../../lib/last-comp'
import { useSetState } from '../../lib/set-data'
import { useComps } from '../../lib/use-comps'
import type { Champion } from '../../types'
import './settings.css'

const R = APPEARANCE_RANGES

export default function SettingsPage() {
  const { appearance: a, update, reset } = useAppearance()
  const dialogs = useDialogs()
  const toast = useToast()
  const [preview, setPreview] = useState<'set' | 'champion'>('set')
  const champion = usePreviewChampion()
  usePageBackground(preview === 'champion' ? champion : null)

  const onReset = async (): Promise<void> => {
    const ok = await dialogs.confirm({
      title: 'Reset appearance?',
      message: 'Every Appearance setting goes back to its default.',
      confirmLabel: 'Reset'
    })
    if (!ok) return
    reset()
    toast('Appearance reset to defaults')
  }

  return (
    <div className="page page--settings">
      <PageHeader
        first="Settings"
        second="Appearance"
        actions={
          <button className="btn btn--glass settings__reset" onClick={onReset}>
            Reset to defaults
          </button>
        }
      />

      <section className="card settings__card" aria-label="Tier list background">
        <header className="card__head">
          <h2 className="card__title">Tier list background</h2>
        </header>
        <div className="splash-picker" role="radiogroup" aria-label="Tier list splash">
          {SET_SPLASHES.map((s) => (
            <button
              key={s.id}
              className="splash-picker__opt"
              role="radio"
              aria-checked={a.setSplash === s.id}
              onClick={() => {
                update({ setSplash: s.id })
                setPreview('set')
              }}
            >
              <img src={assetUrl(s.path)} alt="" draggable={false} />
              <span className="splash-picker__name truncate">{s.label}</span>
            </button>
          ))}
        </div>
        <div className="settings__grid">
          <Slider label="Zoom" value={a.zoom} min={R.zoom[0]} max={R.zoom[1]} unit="%" onChange={(zoom) => update({ zoom })} />
          <Slider label="Focus X" value={a.focusX} min={R.focusX[0]} max={R.focusX[1]} unit="%" onChange={(focusX) => update({ focusX })} />
          <Slider label="Focus Y" value={a.focusY} min={R.focusY[0]} max={R.focusY[1]} unit="%" onChange={(focusY) => update({ focusY })} />
          <Slider label="Splash dim" value={a.dimSet} min={R.dimSet[0]} max={R.dimSet[1]} unit="%" onChange={(dimSet) => update({ dimSet })} />
        </div>
      </section>

      <section className="card settings__card" aria-label="Champion backgrounds">
        <header className="card__head">
          <h2 className="card__title">Champion backgrounds</h2>
          <span className="card__meta">Team builder and Comp overview</span>
        </header>
        <div className="settings__grid">
          <div className="setting">
            <span className="setting__label">Art</span>
            <span className="seg" role="radiogroup" aria-label="Champion art">
              <button className="seg__opt" role="radio" aria-checked={a.championArt === 'full'} onClick={() => update({ championArt: 'full' })}>
                Full-size splash
              </button>
              <button className="seg__opt" role="radio" aria-checked={a.championArt === 'set'} onClick={() => update({ championArt: 'set' })}>
                Set art
              </button>
            </span>
          </div>
          <Slider label="Splash dim" value={a.dimChampion} min={R.dimChampion[0]} max={R.dimChampion[1]} unit="%" onChange={(dimChampion) => update({ dimChampion })} />
        </div>
        <p className="settings__note">
          Full-size splashes are the champions' League of Legends art (sharper). Set art is this set's own look, but only
          available as a small crop, so it's softer on big windows.
        </p>
      </section>

      <section className="card settings__card" aria-label="Fade">
        <header className="card__head">
          <h2 className="card__title">Fade</h2>
          <span className="card__meta">Black from the left, behind every page</span>
        </header>
        <div className="settings__grid">
          <Slider label="Strength" value={a.fadeStrength} min={R.fadeStrength[0]} max={R.fadeStrength[1]} unit="%" onChange={(fadeStrength) => update({ fadeStrength })} />
          <Slider label="Reach" value={a.fadeReach} min={R.fadeReach[0]} max={R.fadeReach[1]} unit="%" onChange={(fadeReach) => update({ fadeReach })} />
          <Slider label="Angle" value={a.fadeAngle} min={R.fadeAngle[0]} max={R.fadeAngle[1]} unit="°" onChange={(fadeAngle) => update({ fadeAngle })} />
        </div>
      </section>

      <section className="card settings__card" aria-label="Glass">
        <header className="card__head">
          <h2 className="card__title">Glass panels</h2>
        </header>
        <div className="settings__grid">
          <Slider label="Opacity" value={a.glassOpacity} min={R.glassOpacity[0]} max={R.glassOpacity[1]} unit="%" onChange={(glassOpacity) => update({ glassOpacity })} />
          <Slider label="Blur" value={a.glassBlur} min={R.glassBlur[0]} max={R.glassBlur[1]} unit="px" onChange={(glassBlur) => update({ glassBlur })} />
        </div>
      </section>

      <div className="settings__preview glass" role="radiogroup" aria-label="Preview background">
        <span className="label">Preview</span>
        <span className="seg">
          <button className="seg__opt" role="radio" aria-checked={preview === 'set'} onClick={() => setPreview('set')}>
            Tier list
          </button>
          <button className="seg__opt" role="radio" aria-checked={preview === 'champion'} disabled={!champion} onClick={() => setPreview('champion')}>
            {champion ? champion.name : 'Champion'}
          </button>
        </span>
      </div>
    </div>
  )
}

/** The last opened comp's carry, else the first champion with a full splash. */
function usePreviewChampion(): Champion | null {
  const s = useSetState()
  const { entries } = useComps()
  return useMemo(() => {
    if (s.status !== 'ready') return null
    const lk = s.value.lk
    const last = entries?.find((e) => e.comp.id === getLastCompId())
    const id = last ? compIconChampion(last.comp) : null
    return (id && lk.champions.get(id)) || s.value.set.champions.find((c) => c.splashFullPath) || null
  }, [s, entries])
}
