// Global styles first, so page stylesheets (imported by the pages) come after them and win.
import './styles/global.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createHashRouter, Navigate, RouterProvider } from 'react-router'
import App from './App'
import { isDev, loadMode } from './lib/mode'
import DevModePage from './routes/dev/DevModePage'
import BuilderPage from './routes/builder/BuilderPage'
import CompOverviewPage from './routes/comp-overview/CompOverviewPage'
import HelpPage from './routes/help/HelpPage'
import LiveGamePage from './routes/live-game/LiveGamePage'
import SettingsPage from './routes/settings/SettingsPage'
import TierListPage from './routes/tier-list/TierListPage'

// Hash URLs (#/tier-list) work when the app is loaded from a local file in production, where
// there is no web server to handle real paths. createHashRouter (a "data router") is used
// because it supports useBlocker, which the Team builder uses to warn about unsaved changes.
//
// Routes:
//   #/tier-list                 Team compositions: comps by tier (+ items, augments, best in slot)
//   #/builder[?comp=<id>]       Team builder (opens that comp, else the last opened one)
//   #/comp-overview[/<id>]      one comp (else the last opened one); not in the sidebar, opened
//                               from a comp on the Team compositions page
//   #/live-game                 placeholder
//   #/help                      Help (title only for now)
//   #/settings                  Settings (title only for now)
//   #/dev                       Dev mode (title only for now; dev mode only, absent from the installed app)
// Dev or user mode is known before the first render (lib/mode.ts), so routes and the sidebar
// never show a dev-only page to a user, not even for a moment.
await loadMode()

const router = createHashRouter([
  {
    path: '/',
    element: <App />,
    children: [
      { index: true, element: <Navigate to="/tier-list" replace /> },
      { path: 'tier-list', element: <TierListPage /> },
      { path: 'builder', element: <BuilderPage /> },
      { path: 'comp-overview', element: <CompOverviewPage /> },
      { path: 'comp-overview/:compId', element: <CompOverviewPage /> },
      { path: 'live-game', element: <LiveGamePage /> },
      { path: 'help', element: <HelpPage /> },
      { path: 'settings', element: <SettingsPage /> },
      ...(__SQUIRE_DEV__ && isDev() ? [{ path: 'dev', element: <DevModePage /> }] : []),
      { path: '*', element: <Navigate to="/tier-list" replace /> }
    ]
  }
])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>
)
