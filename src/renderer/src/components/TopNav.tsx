import { useEffect, useState } from 'react'
import { NavLink } from 'react-router'
import { useSetState } from '../lib/set-data'

// Floating glass navigation bar at the top of every page (sticky while the page scrolls).

const links = [
  { to: '/tier-list', label: 'Tier list' },
  { to: '/builder', label: 'Team builder' },
  { to: '/comp-overview', label: 'Comp overview' },
  { to: '/live-game', label: 'Live game', live: true }
]

export default function TopNav() {
  const [version, setVersion] = useState<string | null>(null)
  const set = useSetState()

  useEffect(() => {
    window.squire.app.getVersion().then(setVersion)
  }, [])

  const manifest = set.status === 'ready' ? set.value.set.manifest : null

  return (
    <header className="nav">
      <span className="nav__brand">TFT Squire</span>
      <nav className="nav__links" aria-label="Pages">
        {links.map((l) => (
          <NavLink key={l.to} to={l.to} className="nav__link">
            {l.live && <span className="live-dot" aria-hidden />}
            {l.label}
          </NavLink>
        ))}
      </nav>
      <div className="nav__end">
        {manifest && (
          <span className="nav__set mono" title={manifest.setName}>
            Set {manifest.setNumber} · {manifest.patch}
          </span>
        )}
        {version && <span className="nav__version mono">v{version}</span>}
      </div>
    </header>
  )
}
