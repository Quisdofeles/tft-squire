// Branded replacements for the browser's confirm / alert / prompt (which would open native
// Windows dialogs). Every question the app asks goes through these.
//
//   const dialogs = useDialogs()
//   if (await dialogs.confirm({ title: 'Delete comp?', message: '…', confirmLabel: 'Delete' })) …
//   const name = await dialogs.prompt({ title: 'Name this comp', label: 'Name', initial: '' })
//   const choice = await dialogs.choose({ title, message, buttons: [...] })  // null = cancelled
//
// Each returns a promise that settles when the person answers. Escape, the backdrop and Cancel
// all count as cancelling.

import { createContext, type ReactNode, useCallback, useContext, useMemo, useRef, useState } from 'react'
import { Modal } from './Modal'

export interface DialogButton {
  label: string
  value: string
  kind?: 'primary' | 'ghost' | 'default'
}

interface ChooseOptions {
  title: string
  message?: ReactNode
  buttons: DialogButton[]
}

interface ConfirmOptions {
  title: string
  message?: ReactNode
  confirmLabel?: string
  cancelLabel?: string
}

interface PromptOptions {
  title: string
  message?: ReactNode
  label: string
  initial?: string
  placeholder?: string
  confirmLabel?: string
  maxLength?: number
}

export interface Dialogs {
  choose: (o: ChooseOptions) => Promise<string | null>
  confirm: (o: ConfirmOptions) => Promise<boolean>
  alert: (o: { title: string; message?: ReactNode; okLabel?: string }) => Promise<void>
  prompt: (o: PromptOptions) => Promise<string | null>
}

type Open =
  | { kind: 'choose'; o: ChooseOptions; resolve: (v: string | null) => void }
  | { kind: 'prompt'; o: PromptOptions; resolve: (v: string | null) => void }

const DialogContext = createContext<Dialogs | null>(null)

export function DialogProvider({ children }: { children: ReactNode }) {
  const [queue, setQueue] = useState<Open[]>([])
  const push = useCallback((d: Open) => setQueue((q) => [...q, d]), [])
  const done = (d: Open, value: string | null): void => {
    setQueue((q) => q.filter((x) => x !== d))
    d.resolve(value)
  }

  const api = useMemo<Dialogs>(() => {
    const choose: Dialogs['choose'] = (o) => new Promise((resolve) => push({ kind: 'choose', o, resolve }))
    return {
      choose,
      confirm: async (o) =>
        (await choose({
          title: o.title,
          message: o.message,
          buttons: [
            { label: o.cancelLabel ?? 'Cancel', value: 'cancel', kind: 'ghost' },
            { label: o.confirmLabel ?? 'OK', value: 'ok', kind: 'primary' }
          ]
        })) === 'ok',
      alert: async (o) => {
        await choose({ title: o.title, message: o.message, buttons: [{ label: o.okLabel ?? 'OK', value: 'ok', kind: 'primary' }] })
      },
      prompt: (o) => new Promise((resolve) => push({ kind: 'prompt', o, resolve }))
    }
  }, [push])

  return (
    <DialogContext.Provider value={api}>
      {children}
      {queue.map((d, i) =>
        d.kind === 'choose' ? (
          <ChooseDialog key={i} o={d.o} onDone={(v) => done(d, v)} />
        ) : (
          <PromptDialog key={i} o={d.o} onDone={(v) => done(d, v)} />
        )
      )}
    </DialogContext.Provider>
  )
}

export function useDialogs(): Dialogs {
  const ctx = useContext(DialogContext)
  if (!ctx) throw new Error('useDialogs must be used inside <DialogProvider>')
  return ctx
}

const btnClass = (kind: DialogButton['kind']): string => (kind === 'primary' ? 'btn btn--primary' : kind === 'ghost' ? 'btn btn--ghost' : 'btn')

function ChooseDialog({ o, onDone }: { o: ChooseOptions; onDone: (v: string | null) => void }) {
  const primary = o.buttons.find((b) => b.kind === 'primary')
  return (
    <Modal
      title={o.title}
      size="sm"
      hideClose
      className="dialog"
      onClose={() => onDone(null)}
      footer={o.buttons.map((b) => (
        <button key={b.value} className={btnClass(b.kind)} data-value={b.value} data-autofocus={b === primary || undefined} onClick={() => onDone(b.value === 'cancel' ? null : b.value)}>
          {b.label}
        </button>
      ))}
    >
      {o.message && <div className="dialog__message">{o.message}</div>}
    </Modal>
  )
}

function PromptDialog({ o, onDone }: { o: PromptOptions; onDone: (v: string | null) => void }) {
  const [value, setValue] = useState(o.initial ?? '')
  const input = useRef<HTMLInputElement>(null)
  const ok = value.trim().length > 0
  const submit = (): void => {
    if (ok) onDone(value.trim())
  }
  return (
    <Modal
      title={o.title}
      size="sm"
      hideClose
      className="dialog"
      onClose={() => onDone(null)}
      footer={
        <>
          <button className="btn btn--ghost" data-value="cancel" onClick={() => onDone(null)}>
            Cancel
          </button>
          <button className="btn btn--primary" data-value="ok" disabled={!ok} onClick={submit}>
            {o.confirmLabel ?? 'OK'}
          </button>
        </>
      }
    >
      {o.message && <div className="dialog__message">{o.message}</div>}
      <label className="dialog__field">
        <span className="label">{o.label}</span>
        <input
          ref={input}
          className="field"
          autoFocus
          value={value}
          placeholder={o.placeholder}
          maxLength={o.maxLength ?? 60}
          onChange={(e) => setValue(e.target.value)}
          onFocus={(e) => e.currentTarget.select()}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              submit()
            }
          }}
        />
      </label>
    </Modal>
  )
}
