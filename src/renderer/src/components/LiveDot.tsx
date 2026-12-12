// The live tracker's status dot: a dim dot while no game is live, a glowing, gently pulsing red
// dot while one is. Shown on the sidebar's Live game link and in the Live game page's status
// chip. Live = a TFT game is detected (the client is running and its window exists).

export function LiveDot({ live, className }: { live: boolean; className?: string }) {
  return <span className={`live-dot${className ? ` ${className}` : ''}`} data-live={live || undefined} role="img" aria-label={live ? 'Live' : 'Not live'} />
}
