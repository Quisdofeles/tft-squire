import { useEffect, useState } from 'react'

// Our own window title bar (the window is frameless, see src/main/window.ts): a transparent drag
// strip across the top of the window with minimize, maximize / restore and close on the right.
// Drag it to move the window; double-click it to maximize. The buttons sit on a small glass
// pill so they read on any splash art. Close hovers to a muted red.
// While not maximized, a thin border in the glass border color outlines the window.

const glyph = { width: 10, height: 10, viewBox: '0 0 10 10', fill: 'none', stroke: 'currentColor', strokeWidth: 1, 'aria-hidden': true } as const

export function TitleBar() {
  const [maximized, setMaximized] = useState(false)
  useEffect(() => {
    window.squire.window.isMaximized().then(setMaximized)
    return window.squire.window.onMaximizedChange(setMaximized)
  }, [])
  useEffect(() => {
    document.documentElement.toggleAttribute('data-maximized', maximized)
  }, [maximized])

  return (
    <>
      <div className="titlebar" onDoubleClick={(e) => e.target === e.currentTarget && window.squire.window.toggleMaximize()}>
        <div className="titlebar__buttons glass">
          <button className="titlebar__btn" aria-label="Minimize" onClick={() => window.squire.window.minimize()}>
            <svg {...glyph}>
              <path d="M0 5.5h10" />
            </svg>
          </button>
          <button className="titlebar__btn" aria-label={maximized ? 'Restore' : 'Maximize'} onClick={() => window.squire.window.toggleMaximize()}>
            {maximized ? (
              <svg {...glyph}>
                <path d="M2.5 2.5V.5h7v7h-2M.5 2.5h7v7h-7z" />
              </svg>
            ) : (
              <svg {...glyph}>
                <path d="M.5.5h9v9h-9z" />
              </svg>
            )}
          </button>
          <button className="titlebar__btn titlebar__btn--close" aria-label="Close" onClick={() => window.squire.window.close()}>
            <svg {...glyph}>
              <path d="M.5.5l9 9M9.5.5l-9 9" />
            </svg>
          </button>
        </div>
      </div>
      <div className="window-border" aria-hidden />
    </>
  )
}
