import { Navigate, Route, Routes } from 'react-router'
import Sidebar from './components/Sidebar'
import CompsPage from './routes/comps/CompsPage'
import BuilderPage from './routes/builder/BuilderPage'
import CompOverviewPage from './routes/comp-overview/CompOverviewPage'
import LiveFeedPage from './routes/live-feed/LiveFeedPage'

export default function App() {
  return (
    <div className="app-shell">
      <Sidebar />
      <main className="app-main">
        <Routes>
          <Route path="/" element={<Navigate to="/comps" replace />} />
          <Route path="/comps" element={<CompsPage />} />
          <Route path="/builder" element={<BuilderPage />} />
          <Route path="/comp-overview" element={<CompOverviewPage />} />
          <Route path="/live-feed" element={<LiveFeedPage />} />
          <Route path="*" element={<Navigate to="/comps" replace />} />
        </Routes>
      </main>
    </div>
  )
}
