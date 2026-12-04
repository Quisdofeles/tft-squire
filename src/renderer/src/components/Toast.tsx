// Small glass notices in the bottom-right corner ("Saved", "Team code copied"...).
// useToast()(message) shows one for a few seconds. `persistent` content (the update notice)
// sits in the same stack and stays until it goes away by itself.

import { createContext, type ReactNode, useCallback, useContext, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

export type ToastTone = 'default' | 'danger'

interface ToastItem {
  id: number
  message: string
  tone: ToastTone
}

type ShowToast = (message: string, tone?: ToastTone) => void

const ToastContext = createContext<ShowToast>(() => {})

const TOAST_MS = 2600
const MAX_TOASTS = 3

export function ToastProvider({ children, persistent }: { children: ReactNode; persistent?: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const next = useRef(1)

  const show = useCallback<ShowToast>((message, tone = 'default') => {
    const id = next.current++
    // The same message again restarts it instead of stacking a copy.
    setToasts((list) => [...list.filter((t) => t.message !== message), { id, message, tone }].slice(-MAX_TOASTS))
    window.setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), TOAST_MS)
  }, [])

  return (
    <ToastContext.Provider value={show}>
      {children}
      {createPortal(
        <div className="toasts" aria-live="polite">
          {persistent}
          {toasts.map((t) => (
            <div key={t.id} className="toast" data-tone={t.tone} role="status">
              {t.message}
            </div>
          ))}
        </div>,
        document.body
      )}
    </ToastContext.Provider>
  )
}

export const useToast = (): ShowToast => useContext(ToastContext)
