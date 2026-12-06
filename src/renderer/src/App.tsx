import { Fragment, useEffect } from 'react'
import { Outlet, useNavigate } from 'react-router'
import { BackgroundProvider } from './components/Background'
import { ContextMenuLayer } from './components/ContextMenu'
import { DevAccessShortcut } from './components/DevAccess'
import { DialogProvider, useDialogs } from './components/Dialog'
import Sidebar, { useSidebarCollapsed } from './components/Sidebar'
import { TitleBar } from './components/TitleBar'
import { ToastProvider } from './components/Toast'
import { TooltipProvider } from './components/tooltip'
import UpdateNotice from './components/UpdateNotice'
import { OLD_APPEARANCE_KEY } from './lib/backgrounds'
import { setPendingDraft } from './lib/draft'
import { canLeave } from './lib/leave-guard'
import { useMode } from './lib/mode'
import { SetDataProvider, useSetState } from './lib/set-data'
import { timeAgo } from './lib/time'

// App shell: our own title bar, the splash background, the collapsible glass sidebar on the
// left, the current page (routes in main.tsx), and the toast stack (with the auto-update
// notice) in the bottom-right. Pages keep open space on their right, where the splash art shows.
// The outer TooltipProvider only shows short text tooltips; pages add their own provider for
// trait / augment tooltips. Unlocking or locking dev mode (Ctrl+Shift+D, DevAccess.tsx) remounts
// the page (keyed by the mode), so it reloads its data and shows the right controls.
// Settings > Appearance is gone (Layout round 2): its saved values would do nothing, so they're
// cleared once, on launch.
try {
  localStorage.removeItem(OLD_APPEARANCE_KEY)
} catch {
  // Storage unavailable: nothing to clear.
}

export default function App() {
  const [collapsed, setCollapsed] = useSidebarCollapsed()
  const mode = useMode()
  return (
    <SetDataProvider>
      <ToastProvider persistent={<UpdateNotice />}>
        <DialogProvider>
          <TooltipProvider render={() => null}>
            <BackgroundProvider>
              <TitleBar />
              <div className="app" data-sidebar={collapsed ? 'rail' : 'open'}>
                <Sidebar collapsed={collapsed} onToggle={() => setCollapsed(!collapsed)} />
                <main className="app__page">
                  <Fragment key={mode}>
                    <Outlet />
                  </Fragment>
                </main>
              </div>
              <ContextMenuLayer />
              <CloseHandler />
              <DevAccessShortcut />
              <DraftRestore />
              <BootDone />
            </BackgroundProvider>
          </TooltipProvider>
        </DialogProvider>
      </ToastProvider>
    </SetDataProvider>
  )
}

/** Closing the window first asks the open page (Team builder: unsaved comp). */
function CloseHandler() {
  useEffect(
    () =>
      window.squire.window.onCloseRequested(async () => {
        await window.squire.window.ackClose()
        if (await canLeave()) await window.squire.window.confirmClose()
        else await window.squire.window.cancelClose()
      }),
    []
  )
  return null
}

/** On launch: offer to restore a Team builder comp that wasn't saved (crash, force-quit). */
function DraftRestore() {
  const dialogs = useDialogs()
  const navigate = useNavigate()
  useEffect(() => {
    let live = true
    window.squire.drafts.get().then(async (draft) => {
      if (!live || !draft) return
      const when = timeAgo(draft.savedAt)
      const answer = await dialogs.choose({
        title: 'Restore unsaved comp?',
        message: (
          <>
            “{draft.name}” had changes that weren't saved{when ? ` (${when})` : ''}. Open it in the Team builder?
          </>
        ),
        buttons: [
          { label: 'Discard', value: 'discard', kind: 'ghost' },
          { label: 'Restore', value: 'restore', kind: 'primary' }
        ]
      })
      if (answer === 'restore') {
        setPendingDraft(draft)
        navigate('/builder?draft=1')
      } else if (answer === 'discard') {
        await window.squire.drafts.clear()
      }
    })
    return () => {
      live = false
    }
    // Once per launch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return null
}

/** Fades out the launch screen (index.html #boot) once the set data has loaded. */
function BootDone() {
  const s = useSetState()
  useEffect(() => {
    if (s.status === 'loading') return
    const boot = document.getElementById('boot')
    if (!boot) return
    boot.setAttribute('data-done', '')
    const t = window.setTimeout(() => boot.remove(), 400)
    return () => window.clearTimeout(t)
  }, [s.status])
  return null
}
