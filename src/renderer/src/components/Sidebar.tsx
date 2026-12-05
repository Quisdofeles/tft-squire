import { useEffect, useState } from 'react'
import { NavLink } from 'react-router'
import { assetUrl } from '../lib/assets'
import { useSetState } from '../lib/set-data'
import { useTextTip } from './tooltip'

// Left sidebar: plain glass, inset from the window edges. Lockup on top, the page links, and the
// set / patch with Settings and a collapse button at the bottom. Collapsed, it's an icon-only
// rail (labels show as branded tooltips); the choice is remembered (localStorage). Icons are
// the mockup's own line icons.

const COLLAPSED_KEY = 'squire.sidebarCollapsed'

const icon = { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' } as const

const links = [
  {
    to: '/tier-list',
    label: 'Tier list',
    icon: (
      <svg {...icon} aria-hidden>
        <path d="M4 6h16M4 12h11M4 18h7" />
      </svg>
    )
  },
  {
    to: '/builder',
    label: 'Team builder',
    icon: (
      <svg {...icon} aria-hidden>
        <path d="M12 3l4 2.3v4.6L12 12 8 9.9V5.3zM7 12l4 2.3v4.6L7 21.2 3 18.9v-4.6zM17 12l4 2.3v4.6l-4 2.3-4-2.3v-4.6z" />
      </svg>
    )
  },
  {
    to: '/comp-overview',
    label: 'Comp overview',
    icon: (
      <svg {...icon} aria-hidden>
        <path d="M5 4h10l4 4v12H5z" />
        <path d="M15 4v4h4M8.5 12.5h7M8.5 16h5" />
      </svg>
    )
  },
  {
    to: '/live-game',
    label: 'Live game',
    icon: (
      <svg {...icon} aria-hidden>
        <circle cx="12" cy="12" r="3" />
        <path d="M6.3 6.3a8 8 0 000 11.4M17.7 6.3a8 8 0 010 11.4" />
      </svg>
    )
  }
]

export function useSidebarCollapsed(): [boolean, (v: boolean) => void] {
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSED_KEY) === '1')
  useEffect(() => localStorage.setItem(COLLAPSED_KEY, collapsed ? '1' : '0'), [collapsed])
  return [collapsed, setCollapsed]
}

export default function Sidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const [version, setVersion] = useState<string | null>(null)
  const set = useSetState()
  useEffect(() => {
    window.squire.app.getVersion().then(setVersion)
  }, [])
  const manifest = set.status === 'ready' ? set.value.set.manifest : null
  const textTip = useTextTip()
  // A game is never detected yet (the Live game engine isn't built), so the dot stays hidden.
  const gameDetected = false

  return (
    <aside className="sidebar glass" data-collapsed={collapsed || undefined}>
      <NavLink to="/tier-list" className="sidebar__brand" aria-label="TFT Squire home">
        {collapsed ? (
          <img className="sidebar__helmet" src={assetUrl('brand/Helmet_Shaded.svg')} alt="" draggable={false} />
        ) : (
          <img className="sidebar__lockup" src={assetUrl('brand/Sidebar_Lockup.svg')} alt="TFT Squire" draggable={false} />
        )}
      </NavLink>
      <nav className="sidebar__nav" aria-label="Main">
        {links.map((l) => (
          <NavLink key={l.to} to={l.to} className="sidebar__link" aria-label={collapsed ? l.label : undefined} {...(collapsed ? textTip(l.label) : {})}>
            {l.icon}
            {!collapsed && <span className="truncate">{l.label}</span>}
            {l.to === '/live-game' && gameDetected && <span className="live-dot" aria-label="Game detected" />}
          </NavLink>
        ))}
      </nav>
      <NavLink to="/settings" className="sidebar__link sidebar__settings" aria-label={collapsed ? 'Settings' : undefined} {...(collapsed ? textTip('Settings') : {})}>
        <svg {...icon} aria-hidden>
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z" />
        </svg>
        {!collapsed && <span className="truncate">Settings</span>}
      </NavLink>
      <div className="sidebar__foot">
        {!collapsed && manifest && (
          <span className="sidebar__set mono truncate" {...textTip(version ? `${manifest.setName} · TFT Squire v${version}` : manifest.setName)} tabIndex={-1}>
            Set {manifest.setNumber} · Patch {manifest.patch}
          </span>
        )}
        <button
          className="sidebar__collapse"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          {...textTip(collapsed ? 'Expand sidebar' : 'Collapse sidebar')}
          aria-expanded={!collapsed}
          onClick={onToggle}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            {collapsed ? <path d="M10 6l6 6-6 6M4 6v12" /> : <path d="M14 6l-6 6 6 6M20 6v12" />}
          </svg>
        </button>
      </div>
    </aside>
  )
}
