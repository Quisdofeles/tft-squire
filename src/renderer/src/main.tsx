import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createHashRouter, Navigate, RouterProvider } from 'react-router'
import App from './App'
import CompsPage from './routes/comps/CompsPage'
import BuilderPage from './routes/builder/BuilderPage'
import CompOverviewPage from './routes/comp-overview/CompOverviewPage'
import LiveFeedPage from './routes/live-feed/LiveFeedPage'
import './styles/global.css'

// Hash URLs (#/comps) work when the app is loaded from a local file in production, where there
// is no web server to handle real paths. createHashRouter (a "data router") is used instead of
// <HashRouter> because it supports useBlocker, which the Team Builder uses to warn about
// unsaved changes before you navigate away.
const router = createHashRouter([
  {
    path: '/',
    element: <App />,
    children: [
      { index: true, element: <Navigate to="/comps" replace /> },
      { path: 'comps', element: <CompsPage /> },
      { path: 'builder', element: <BuilderPage /> },
      { path: 'comp-overview', element: <CompOverviewPage /> },
      { path: 'live-feed', element: <LiveFeedPage /> },
      { path: '*', element: <Navigate to="/comps" replace /> }
    ]
  }
])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>
)
