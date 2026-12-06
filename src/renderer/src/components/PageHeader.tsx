import type { ReactNode } from 'react'

// Page header: a row of small glass chips (patch, last updated), then the big uppercase title
// "FIRST ▸ SECOND" with the second half in tan (a one-word title, e.g. "HELP", has no second
// half). `lead` sits before the title (the Comp overview's back button); optional actions sit
// at the right.

export function PageHeader({
  first,
  second,
  chips,
  actions,
  lead
}: {
  first: string
  second?: string
  chips?: ReactNode[]
  actions?: ReactNode
  lead?: ReactNode
}) {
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
        {lead}
        <h1 className="page-title">
          <span className="page-title__first">{first}</span>
          {second && (
            <>
              <svg className="page-title__arrow" viewBox="0 0 14 18" aria-hidden>
                <path d="M0 0l14 9-14 9z" />
              </svg>
              <span className="page-title__second truncate">{second}</span>
            </>
          )}
        </h1>
        {actions && <div className="page-head__actions">{actions}</div>}
      </div>
    </header>
  )
}
