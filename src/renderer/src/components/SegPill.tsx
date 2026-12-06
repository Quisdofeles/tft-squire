import { useLayoutEffect, useRef } from 'react'

// The sliding active pill of a segmented control (.seg). Put <SegPill /> inside the .seg, next
// to its options: it finds the selected option ([aria-checked="true"] or [aria-selected="true"])
// and slides to it, in two directions when the options wrap onto several rows (Comp stats'
// Playstyle). With nothing selected it fades out where it was. Clicking the selected option of a
// clearable control clears it, so the pill fades out.
//
// The pill is placed after every render and whenever the control changes size. Its first
// placement doesn't animate (no slide in from the corner).

const ACTIVE = '[aria-checked="true"], [aria-selected="true"]'

export function SegPill() {
  const ref = useRef<HTMLSpanElement>(null)
  const placed = useRef(false)

  const place = (): void => {
    const pill = ref.current
    const seg = pill?.parentElement
    if (!pill || !seg) return
    const on = [...seg.children].find((c): c is HTMLElement => c !== pill && c instanceof HTMLElement && c.matches(ACTIVE))
    if (!on) {
      pill.dataset.on = 'false'
      return
    }
    // Offsets are relative to the .seg (position: relative), so scrolling and transforms above
    // it don't matter.
    pill.style.width = `${on.offsetWidth}px`
    pill.style.height = `${on.offsetHeight}px`
    pill.style.transform = `translate(${on.offsetLeft}px, ${on.offsetTop}px)`
    pill.dataset.on = 'true'
    if (!placed.current) {
      placed.current = true
      // Turn the slide on only after the first position has painted.
      requestAnimationFrame(() => requestAnimationFrame(() => pill && (pill.dataset.ready = 'true')))
    }
  }

  // Every render: the selection may have changed.
  useLayoutEffect(place)

  useLayoutEffect(() => {
    const seg = ref.current?.parentElement
    if (!seg) return
    const ro = new ResizeObserver(place)
    ro.observe(seg)
    // Option clicks re-render the parent; this also catches selections made outside React.
    const mo = new MutationObserver(place)
    mo.observe(seg, { subtree: true, attributes: true, attributeFilter: ['aria-checked', 'aria-selected'] })
    return () => {
      ro.disconnect()
      mo.disconnect()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return <span ref={ref} className="seg__pill" aria-hidden data-on="false" />
}
