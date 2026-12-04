// Small inline SVG UI icons (stroke/fill use currentColor, so CSS tokens color them).
// Game art never comes from here; only from harvested assets.

type IconProps = { className?: string; title?: string }

const svg = (path: React.ReactNode, viewBox = '0 0 24 24') =>
  function Icon({ className, title }: IconProps) {
    return (
      <svg className={className} viewBox={viewBox} aria-hidden={title ? undefined : true} role={title ? 'img' : undefined}>
        {title && <title>{title}</title>}
        {path}
      </svg>
    )
  }

const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const

export const FilterIcon = svg(
  <g {...stroke}>
    <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" />
    <circle cx="16" cy="6" r="2" />
    <circle cx="10" cy="12" r="2" />
    <circle cx="18" cy="18" r="2" />
  </g>
)
export const ChevronRightIcon = svg(<path {...stroke} d="M9 5l7 7-7 7" />)
export const PencilIcon = svg(<path {...stroke} d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" />)
export const BroomIcon = svg(
  <g {...stroke}>
    <path d="M20 4l-7.5 7.5" />
    <path d="M12.5 11.5l-3-1-5 5 3 3 2 2 5-5-1-3z" />
    <path d="M7.5 15.5l2 2M5.5 13.5l4 4" />
  </g>
)
export const UndoIcon = svg(<path {...stroke} d="M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3" />)
export const LockIcon = svg(
  <g {...stroke}>
    <rect x="5" y="11" width="14" height="10" rx="2" />
    <path d="M8 11V8a4 4 0 018 0v3" />
  </g>
)
export const UnlockIcon = svg(
  <g {...stroke}>
    <rect x="5" y="11" width="14" height="10" rx="2" />
    <path d="M8 11V8a4 4 0 017.5-2" />
  </g>
)
/** Generic armored helmet, used for empty board slots. */
export const HelmetIcon = svg(
  <path
    fill="currentColor"
    d="M12 2C7 2 4 5.5 4 10v5.5c0 .8.4 1.5 1 2l3 2.5V13h2v9h4v-9h2v7l3-2.5c.6-.5 1-1.2 1-2V10c0-4.5-3-8-8-8zm-5 9c0-2.8 2.2-5 5-5s5 2.2 5 5H7z"
  />
)
export const HexGridIcon = svg(
  <g {...stroke}>
    <path d="M7 3l4 2.3v4.6L7 12.2 3 9.9V5.3zM17 3l4 2.3v4.6l-4 2.3-4-2.3V5.3zM12 11.8l4 2.3v4.6L12 21l-4-2.3v-4.6z" />
  </g>
)
export const SlotsIcon = svg(
  <g {...stroke}>
    <rect x="3" y="4" width="5" height="7" rx="1" />
    <rect x="10" y="4" width="5" height="7" rx="1" />
    <rect x="17" y="4" width="4" height="7" rx="1" />
    <rect x="3" y="13" width="5" height="7" rx="1" />
    <rect x="10" y="13" width="5" height="7" rx="1" />
    <rect x="17" y="13" width="4" height="7" rx="1" />
  </g>
)
export const CrownIcon = svg(<path fill="currentColor" d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5L3 8z" />)
export const ShieldIcon = svg(<path fill="currentColor" d="M12 2l8 3v6c0 5-3.4 9.4-8 11-4.6-1.6-8-6-8-11V5l8-3z" />)
export const SaveIcon = svg(
  <g {...stroke}>
    <path d="M5 3h11l3 3v15H5z" />
    <path d="M8 3v5h7V3M8 21v-7h8v7" />
  </g>
)
export const FolderIcon = svg(<path {...stroke} d="M3 6a1 1 0 011-1h5l2 2h9a1 1 0 011 1v10a1 1 0 01-1 1H4a1 1 0 01-1-1z" />)
export const ShareIcon = svg(
  <g {...stroke}>
    <circle cx="18" cy="5" r="2.5" />
    <circle cx="6" cy="12" r="2.5" />
    <circle cx="18" cy="19" r="2.5" />
    <path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4" />
  </g>
)
export const CloseIcon = svg(<path {...stroke} d="M6 6l12 12M18 6L6 18" />)
export const HelpIcon = svg(
  <g {...stroke}>
    <circle cx="12" cy="12" r="9.5" />
    <path d="M9.4 9.3a2.7 2.7 0 015.2.9c0 1.8-2.6 2.3-2.6 4" />
    <path d="M12 17.6h.01" strokeWidth="2.6" />
  </g>
)
export const CopyIcon = svg(
  <g {...stroke}>
    <rect x="8" y="8" width="12" height="12" rx="1.5" />
    <path d="M16 8V5.5A1.5 1.5 0 0014.5 4h-9A1.5 1.5 0 004 5.5v9A1.5 1.5 0 005.5 16H8" />
  </g>
)
export const PlusIcon = svg(<path {...stroke} d="M12 5v14M5 12h14" />)
export const MinusIcon = svg(<path {...stroke} d="M5 12h14" />)
export const StarIcon = svg(<path fill="currentColor" d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z" />)
/** Gold coin used for cost group labels. */
export const CoinIcon = svg(
  <g>
    <ellipse cx="12" cy="13" rx="9" ry="6" fill="currentColor" opacity="0.55" />
    <ellipse cx="12" cy="11" rx="9" ry="6" fill="currentColor" />
  </g>
)
