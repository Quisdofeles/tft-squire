// Dev mode page (sidebar link only while dev mode is unlocked; otherwise this route goes to Team
// compositions). Dev edits (meta comps, tiers, Best in slot, item champions, augment categories)
// are saved to the dev's draft, which users never see. This page lists what the draft changes,
// in plain words, and publishes it to every user (the `meta` branch on GitHub) or throws it away.
// Lock ends dev mode (so does closing the app).

import { useCallback, useEffect, useState } from 'react'
import { Navigate, useNavigate } from 'react-router'
import { DevAccessDialog } from '../../components/DevAccess'
import { useDialogs } from '../../components/Dialog'
import { PageHeader } from '../../components/PageHeader'
import { useToast } from '../../components/Toast'
import { canLeave } from '../../lib/leave-guard'
import { isDev, setMode } from '../../lib/mode'
import { timeAgo } from '../../lib/time'
import type { DraftStatus } from '../../types'
import './dev.css'

export default function DevModePage() {
  if (!isDev()) return <Navigate to="/tier-list" replace />
  return <DevMode />
}

function DevMode() {
  const navigate = useNavigate()
  const dialogs = useDialogs()
  const toast = useToast()
  const [status, setStatus] = useState<DraftStatus | null>(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState<'publish' | 'discard' | null>(null)
  const [tokenOpen, setTokenOpen] = useState(false)

  const load = useCallback(async () => {
    try {
      setStatus(await window.squire.dev.draftStatus())
      setFailed(false)
    } catch (err) {
      console.error('Loading the draft failed', err)
      setFailed(true)
    }
  }, [])
  useEffect(() => {
    load()
  }, [load])

  const publish = async (): Promise<void> => {
    if (!status) return
    const n = status.changes.length
    const ok = await dialogs.confirm({
      title: 'Publish to every user?',
      message: `${n} ${n === 1 ? 'change goes' : 'changes go'} live for everyone the next time they open TFT Squire.`,
      confirmLabel: 'Publish'
    })
    if (!ok) return
    setBusy('publish')
    try {
      const result = await window.squire.dev.publish()
      if (result.ok) toast(`Published ${result.changes.length} ${result.changes.length === 1 ? 'change' : 'changes'} to every user`)
      else
        await dialogs.alert({
          title: 'Not published',
          message: (
            <>
              <p>{result.message}</p>
              {result.problems && (
                <ul className="dev-list dev-list--problems">
                  {result.problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              )}
            </>
          )
        })
    } catch (err) {
      console.error('Publishing failed', err)
      await dialogs.alert({ title: 'Not published', message: 'Publishing failed. Your draft is kept; try again.' })
    }
    setBusy(null)
    await load()
  }

  const discard = async (): Promise<void> => {
    const ok = await dialogs.confirm({
      title: 'Discard the draft?',
      message: 'Every unpublished change goes, and the meta data goes back to the published copy. This can’t be undone.',
      confirmLabel: 'Discard draft'
    })
    if (!ok) return
    setBusy('discard')
    try {
      await window.squire.dev.discardDraft()
      toast('Draft discarded')
    } catch (err) {
      console.error('Discarding the draft failed', err)
      toast('Discarding the draft failed. Please try again.', 'danger')
    }
    setBusy(null)
    await load()
  }

  const lock = async (): Promise<void> => {
    if (!(await canLeave())) return
    await window.squire.devAccess.lock()
    setMode('user')
    navigate('/tier-list')
    toast('Dev mode locked')
  }

  const published = status ? (status.basePublishedAt ? `Published ${timeAgo(status.basePublishedAt) ?? ''}`.trim() : 'Not published yet') : null
  const changes = status?.changes ?? []
  const problems = status?.problems ?? []

  return (
    <div className="page page--dev">
      <PageHeader first="Dev mode" chips={[published, status ? `${changes.length} unpublished ${changes.length === 1 ? 'change' : 'changes'}` : null]} />
      <div className="dev-actions">
        <button className="btn btn--primary dev-actions__publish" onClick={publish} disabled={!status || !changes.length || problems.length > 0 || !!busy}>
          {busy === 'publish' ? 'Publishing…' : 'Publish'}
        </button>
        <button className="btn dev-actions__discard" onClick={discard} disabled={!status || !changes.length || !!busy}>
          Discard draft
        </button>
        <span className="dev-actions__gap" />
        <button className="btn btn--ghost dev-actions__token" onClick={() => setTokenOpen(true)} disabled={!!busy}>
          Replace token
        </button>
        <button className="btn dev-actions__lock" onClick={lock} disabled={!!busy}>
          Lock
        </button>
      </div>

      {failed && <div className="card page-state text-danger">The draft could not be loaded.</div>}

      {problems.length > 0 && (
        <section className="card dev-card dev-card--problems" aria-label="Problems">
          <h2 className="card__title card__title--sm">Fix before publishing</h2>
          <ul className="dev-list dev-list--problems scroll-area">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </section>
      )}

      <section className="card dev-card" aria-label="Unpublished changes">
        <h2 className="card__title card__title--sm">Unpublished changes</h2>
        {!status ? (
          <p className="empty-note">Loading…</p>
        ) : changes.length === 0 ? (
          <p className="empty-note">No unpublished changes. Edits you make in dev mode show up here until you publish them.</p>
        ) : (
          <ul className="dev-list dev-list--changes scroll-area">
            {changes.map((c, i) => (
              <li key={`${i}-${c}`}>{c}</li>
            ))}
          </ul>
        )}
        {status && status.notes.length > 0 && (
          <ul className="dev-list dev-list--notes">
            {status.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        )}
      </section>

      {tokenOpen && (
        <DevAccessDialog
          kind="token"
          onClose={() => setTokenOpen(false)}
          onDone={() => {
            setTokenOpen(false)
            toast('Token replaced')
          }}
        />
      )}
    </div>
  )
}
