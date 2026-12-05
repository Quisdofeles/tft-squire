import { Outlet } from 'react-router'
import { BackgroundProvider } from './components/Background'
import Sidebar, { useSidebarCollapsed } from './components/Sidebar'
import { ToastProvider } from './components/Toast'
import { TooltipProvider } from './components/tooltip'
import UpdateNotice from './components/UpdateNotice'
import { SetDataProvider } from './lib/set-data'

// App shell: the splash background, the collapsible glass sidebar on the left, the current page
// (routes in main.tsx), and the toast stack (with the auto-update notice) in the bottom-right.
// Pages keep open space on their right, where the splash art shows.
// The outer TooltipProvider only shows short text tooltips; pages add their own provider for
// trait / augment tooltips.
export default function App() {
  const [collapsed, setCollapsed] = useSidebarCollapsed()
  return (
    <SetDataProvider>
      <ToastProvider persistent={<UpdateNotice />}>
        <TooltipProvider render={() => null}>
          <BackgroundProvider>
            <div className="app" data-sidebar={collapsed ? 'rail' : 'open'}>
              <Sidebar collapsed={collapsed} onToggle={() => setCollapsed(!collapsed)} />
              <main className="app__page">
                <Outlet />
              </main>
            </div>
          </BackgroundProvider>
        </TooltipProvider>
      </ToastProvider>
    </SetDataProvider>
  )
}
