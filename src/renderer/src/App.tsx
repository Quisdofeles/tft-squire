import { Outlet } from 'react-router'
import Sidebar from './components/Sidebar'

// App shell: sidebar + the current page (routes are defined in main.tsx).
export default function App() {
  return (
    <div className="app-shell">
      <Sidebar />
      <main className="app-main">
        <Outlet />
      </main>
    </div>
  )
}
