import { Outlet } from 'react-router'
import Background from './components/Background'
import { ToastProvider } from './components/Toast'
import { TooltipProvider } from './components/tooltip'
import TopNav from './components/TopNav'
import UpdateNotice from './components/UpdateNotice'
import { SetDataProvider } from './lib/set-data'

// App shell: animated background, floating top nav, the current page (routes in main.tsx),
// and the toast stack (with the auto-update notice) in the bottom-right corner.
// The outer TooltipProvider only shows short text tooltips; pages add their own provider for
// champion / trait / item tooltips.
export default function App() {
  return (
    <SetDataProvider>
      <ToastProvider persistent={<UpdateNotice />}>
        <TooltipProvider render={() => null}>
          <Background />
          <div className="app">
            <TopNav />
            <main className="app__page">
              <Outlet />
            </main>
          </div>
        </TooltipProvider>
      </ToastProvider>
    </SetDataProvider>
  )
}
