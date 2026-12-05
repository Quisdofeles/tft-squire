// Crash recovery for the Team builder. While the open comp has unsaved changes, the builder
// keeps a copy on disk (window.squire.drafts, %APPDATA%\TFT Squire\drafts\builder.json). On the
// next launch App.tsx offers to restore it; "Restore" hands it to the builder through here.

import type { CompDraft } from '../types'

let pending: CompDraft | null = null

export function setPendingDraft(d: CompDraft | null): void {
  pending = d
}

/** The draft to restore (once): the builder takes it when it opens. */
export function takePendingDraft(): CompDraft | null {
  const d = pending
  pending = null
  return d
}
