// Dev mode access: Ctrl+Shift+D anywhere opens a small password prompt (no button or menu item
// for it). First time on a PC it's dev setup instead: a password plus a GitHub token that can
// push to the tft-squire repo (the main process checks it; see src/main/dev-access.ts). The page
// only sends the password / token to the main process; it never gets them back or keeps them.
//
// Unlocked: the Dev mode page opens (sidebar link, only while unlocked). Lock is on that page.

import { type FormEvent, useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { canLeave } from '../lib/leave-guard'
import { isDev, setMode } from '../lib/mode'
import type { DevResult } from '../types'
import { Modal } from './Modal'
import { useToast } from './Toast'

export type DevAccessKind = 'unlock' | 'setup' | 'reset' | 'token'

const TITLES: Record<DevAccessKind, string> = {
  unlock: 'Dev mode',
  setup: 'Set up dev mode',
  reset: 'Set up dev mode again',
  token: 'Replace GitHub token'
}

/** The shortcut, on every page. */
export function DevAccessShortcut() {
  const navigate = useNavigate()
  const toast = useToast()
  const [open, setOpen] = useState<DevAccessKind | null>(null)

  useEffect(() => {
    const onKey = async (e: KeyboardEvent): Promise<void> => {
      if (!(e.ctrlKey && e.shiftKey && !e.altKey && (e.code === 'KeyD' || e.key.toLowerCase() === 'd')) || e.repeat) return
      e.preventDefault()
      if (isDev()) return void navigate('/dev')
      // Another dialog is open: don't stack the prompt on top of it.
      if (document.querySelector('.modal')) return
      // Unsaved Team builder work is saved first (the page remounts in dev mode).
      if (!(await canLeave())) return
      try {
        const s = await window.squire.devAccess.status()
        setOpen(s.setUp ? 'unlock' : 'setup')
      } catch (err) {
        console.error('Dev access status failed', err)
      }
    }
    const listener = (e: KeyboardEvent): void => void onKey(e)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [navigate])

  if (!open) return null
  return (
    <DevAccessDialog
      kind={open}
      onKind={setOpen}
      onClose={() => setOpen(null)}
      onDone={() => {
        setOpen(null)
        setMode('dev')
        navigate('/dev')
        toast('Dev mode unlocked')
      }}
    />
  )
}

/** Password prompt, dev setup ("Forgot password?" = setup again), or a new token. */
export function DevAccessDialog({
  kind,
  onKind,
  onClose,
  onDone
}: {
  kind: DevAccessKind
  onKind?: (k: DevAccessKind) => void
  onClose: () => void
  onDone: () => void
}) {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const setup = kind === 'setup' || kind === 'reset'

  useEffect(() => {
    setError(null)
    setPassword('')
    setConfirm('')
  }, [kind])

  const ready = kind === 'unlock' ? password.length > 0 : kind === 'token' ? token.trim().length > 0 : password.length > 0 && confirm.length > 0 && token.trim().length > 0

  const submit = async (e?: FormEvent): Promise<void> => {
    e?.preventDefault()
    if (!ready || busy) return
    if (setup && password !== confirm) return setError("The two passwords don't match.")
    setBusy(true)
    setError(null)
    let result: DevResult
    try {
      result =
        kind === 'unlock'
          ? await window.squire.devAccess.unlock(password)
          : kind === 'token'
            ? await window.squire.devAccess.replaceToken(token)
            : await window.squire.devAccess.setup(password, token)
    } catch (err) {
      console.error('Dev access failed', err)
      result = { ok: false, message: 'Something went wrong. Please try again.' }
    }
    setBusy(false)
    if (result.ok) onDone()
    else {
      setError(result.message)
      if (kind === 'unlock') setPassword('')
    }
  }

  const label = busy ? (kind === 'unlock' ? 'Unlocking…' : 'Checking the token…') : kind === 'unlock' ? 'Unlock' : kind === 'token' ? 'Check and save' : 'Check token and unlock'

  return (
    <Modal
      title={TITLES[kind]}
      size="sm"
      hideClose
      className="dialog dev-access"
      onClose={() => !busy && onClose()}
      footer={
        <>
          {kind === 'unlock' && onKind && (
            <button className="btn btn--ghost dev-access__forgot" type="button" onClick={() => onKind('reset')} disabled={busy}>
              Forgot password?
            </button>
          )}
          <button className="btn btn--ghost" data-value="cancel" type="button" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="btn btn--primary" data-value="ok" type="submit" form="dev-access-form" disabled={!ready || busy}>
            {label}
          </button>
        </>
      }
    >
      <form id="dev-access-form" className="dev-access__form" onSubmit={submit}>
        {kind === 'setup' && (
          <p className="dialog__message">First time on this PC: pick a dev password and paste a GitHub token that can push to the tft-squire repository. Both stay on this PC, encrypted.</p>
        )}
        {kind === 'reset' && <p className="dialog__message">Paste a GitHub token that can push to the tft-squire repository, then pick a new password.</p>}
        {kind === 'token' && <p className="dialog__message">Paste the new token. It's checked for push access before it replaces the old one.</p>}
        {kind !== 'token' && (
          <label className="dialog__field">
            <span className="label">{setup ? 'New password (at least 8 characters)' : 'Password'}</span>
            <input className="field" type="password" autoFocus autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} aria-invalid={!!error || undefined} />
          </label>
        )}
        {setup && (
          <label className="dialog__field">
            <span className="label">Password again</span>
            <input className="field" type="password" autoComplete="off" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </label>
        )}
        {kind !== 'unlock' && (
          <label className="dialog__field">
            <span className="label">GitHub token</span>
            <input
              className="field field--mono"
              type="password"
              autoFocus={kind === 'token'}
              autoComplete="off"
              spellCheck={false}
              placeholder="github_pat_…"
              value={token}
              onChange={(e) => setToken(e.target.value)}
            />
          </label>
        )}
        {error && (
          <p className="dev-access__error" role="alert">
            {error}
          </p>
        )}
      </form>
    </Modal>
  )
}
