import { useEffect, useState } from 'react'
import { NavLink } from 'react-router'
import UpdateNotice from './UpdateNotice'

const compsLinks = [
  { to: '/comps', label: 'Tier List' },
  { to: '/builder', label: 'Team Builder' },
  { to: '/comp-overview', label: 'Comp Overview' }
]

const liveLinks = [{ to: '/live-feed', label: 'Live Feed' }]

export default function Sidebar() {
  const [version, setVersion] = useState<string | null>(null)

  useEffect(() => {
    window.squire.app.getVersion().then(setVersion)
  }, [])

  return (
    <aside className="sidebar">
      <div className="sidebar__brand">TFT Squire</div>

      <nav>
        <div className="sidebar__section-label">Comps</div>
        <div className="sidebar__nav">
          {compsLinks.map((l) => (
            <NavLink key={l.to} to={l.to} className="sidebar__link">
              {l.label}
            </NavLink>
          ))}
        </div>
      </nav>

      <nav>
        <div className="sidebar__section-label">Live</div>
        <div className="sidebar__nav">
          {liveLinks.map((l) => (
            <NavLink key={l.to} to={l.to} className="sidebar__link">
              {l.label}
            </NavLink>
          ))}
        </div>
      </nav>

      <div className="sidebar__footer">
        <UpdateNotice />
        {version ? `v${version}` : ''}
      </div>
    </aside>
  )
}
