// "Is it OK to leave?" for the whole app. A page with unsaved work (the Team builder) registers
// a guard; closing the window asks it first (App.tsx -> window.squire.window.onCloseRequested).
// The guard shows its own dialog and resolves true (go ahead) or false (stay).

type Guard = () => Promise<boolean>

let guard: Guard | null = null

/** Registers the guard; returns a function that removes it. */
export function setLeaveGuard(g: Guard): () => void {
  guard = g
  return () => {
    if (guard === g) guard = null
  }
}

export function canLeave(): Promise<boolean> {
  return guard ? guard() : Promise.resolve(true)
}
