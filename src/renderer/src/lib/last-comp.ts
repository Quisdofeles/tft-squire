// Remembers the comp opened or saved most recently (in the page's localStorage, which lives in
// the app's user data folder). The Team builder reopens it, and the Comp overview shows it when
// no comp was picked.

const KEY = 'squire.lastCompId'

export function getLastCompId(): string | null {
  try {
    return window.localStorage.getItem(KEY)
  } catch {
    return null
  }
}

export function setLastCompId(id: string | null): void {
  try {
    if (id) window.localStorage.setItem(KEY, id)
    else window.localStorage.removeItem(KEY)
  } catch {
    // Storage unavailable: nothing to remember.
  }
}
