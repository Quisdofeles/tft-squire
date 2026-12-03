import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router'
import App from './App'
import './styles/global.css'

// HashRouter keeps routes in the URL hash (#/comps), which works when the app is loaded
// from a local file in production, where there is no web server to handle real paths.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HashRouter>
      <App />
    </HashRouter>
  </StrictMode>
)
