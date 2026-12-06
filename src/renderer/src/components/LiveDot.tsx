// The live tracker's status dot: a dim dot while no game is live, a glowing, gently pulsing red
// dot while one is. Shown on the sidebar's Live game link and in the Live game page's status
// chip. Nothing detects games yet (the engine isn't built), so it's always "not live" for now.

export function LiveDot({ live, className }: { live: boolean; className?: string }) {
  return <span className={`live-dot${className ? ` ${className}` : ''}`} data-live={live || undefined} role="img" aria-label={live ? 'Live' : 'Not live'} />
}
