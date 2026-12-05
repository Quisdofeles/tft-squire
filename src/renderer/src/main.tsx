// Global styles first, so page stylesheets (imported by the pages) come after them and win.
import './styles/global.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createHashRouter, Navigate, RouterProvider } from 'react-router'
import App from './App'
import BuilderPage from './routes/builder/BuilderPage'
import CompOverviewPage from './routes/comp-overview/CompOverviewPage'
import LiveGamePage from './routes/live-game/LiveGamePage'
import SettingsPage from './routes/settings/SettingsPage'
import TierListPage from './routes/tier-list/TierListPage'

// Hash URLs (#/tier-list) work when the app is loaded from a local file in production, where
// there is no web server to handle real paths. createHashRouter (a "data router") is used
// because it supports useBlocker, which the Team builder uses to warn about unsaved changes.
//
// Routes:
//   #/tier-list                 comps by tier
//   #/builder[?comp=<id>]       Team builder (opens that comp, else the last opened one)
//   #/comp-overview[/<id>]      one comp (else the last opened one)
//   #/live-game                 placeholder
//   #/settings                  Settings > Appearance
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
      { path: 'settings', element: <SettingsPage /> },
      { path: '*', element: <Navigate to="/tier-list" replace /> }
    ]
  }
])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>
)
