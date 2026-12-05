import type { ReactNode } from 'react'

// Page header: a row of small glass chips (patch, last updated), then the big uppercase title
// "FIRST ▸ SECOND" with the second half in tan. Optional actions sit at the right of the title.

export function PageHeader({ first, second, chips, actions }: { first: string; second: string; chips?: ReactNode[]; actions?: ReactNode }) {
  const shown = (chips ?? []).filter(Boolean)
  return (
    <header className="page-head">
      {shown.length > 0 && (
        <div className="page-head__chips">
          {shown.map((c, i) => (
            <span key={i} className="page-chip glass">
              {c}
            </span>
          ))}
        </div>
      )}
      <div className="page-head__row">
        <h1 className="page-title">
          <span className="page-title__first">{first}</span>
          <svg className="page-title__arrow" viewBox="0 0 14 18" aria-hidden>
            <path d="M0 0l14 9-14 9z" />
          </svg>
          <span className="page-title__second">{second}</span>
        </h1>
        {actions && <div className="page-head__actions">{actions}</div>}
      </div>
    </header>
  )
}
