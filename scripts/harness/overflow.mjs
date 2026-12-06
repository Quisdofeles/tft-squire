// Overflow detector shared by the harnesses (screenshots.mjs, qa.mjs). `OVERFLOW_JS` runs in the
// page and returns a list of problems it can see:
// - the page itself scrolls sideways;
// - a card, dialog, comp row or Best in slot tile whose content is wider than it (scrollWidth);
// - text that runs past the right edge of the card / dialog / row it sits in;
// - text that overflows its own box without an ellipsis (unbroken strings).
// Text inside an inner scroll area only counts against that scroll area. Single-line labels
// that truncate with an ellipsis are fine (that's what they're for). Decorations that hang over
// an edge on purpose (badges, remove buttons) aren't text, so they're not checked.

export const OVERFLOW_JS = `(() => {
  const problems = []
  const de = document.documentElement
  if (de.scrollWidth > innerWidth + 1) problems.push('page scrolls sideways: ' + de.scrollWidth + ' > ' + innerWidth)
  const BOXES = '.card, .modal__panel, .tl-crow, .tl-bis__tile, .tl-row__items, .tip, .toast, .menu'
  const name = (el) => (el.getAttribute('aria-label') || el.className || el.tagName).toString().slice(0, 60)
  for (const box of document.querySelectorAll(BOXES)) {
    const cs = getComputedStyle(box)
    if (cs.display === 'none' || cs.visibility === 'hidden') continue
    if (box.scrollWidth > box.clientWidth + 1 && cs.overflowX !== 'auto' && cs.overflowX !== 'scroll') {
      problems.push('content wider than ' + name(box) + ' (' + box.scrollWidth + ' > ' + box.clientWidth + ')')
    }
  }
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  const seen = new Set()
  while (walker.nextNode()) {
    const node = walker.currentNode
    if (!node.textContent.trim()) continue
    const el = node.parentElement
    if (!el || seen.has(el) || el.closest('[aria-hidden="true"], .backdrop, #boot')) continue
    seen.add(el)
    const cs = getComputedStyle(el)
    if (cs.display === 'none' || cs.visibility === 'hidden') continue
    // Ellipsis on the element or on an ancestor that clips it (e.g. spans inside a .truncate).
    let ellipsis = false
    for (let a = el; a && a !== document.body; a = a.parentElement) {
      const s = getComputedStyle(a)
      if (s.textOverflow === 'ellipsis' && s.overflow === 'hidden') { ellipsis = true; break }
      if (a.matches(BOXES)) break
    }
    if (!ellipsis && el.scrollWidth > el.clientWidth + 1 && cs.display !== 'inline') {
      problems.push('text overflows its box: ' + name(el) + ' "' + node.textContent.trim().slice(0, 30) + '"')
      continue
    }
    const host = el.closest('.scroll-area, ' + BOXES)
    if (!host) continue
    const r = el.getBoundingClientRect()
    const h = host.getBoundingClientRect()
    if (r.width && r.right > h.right + 1 && !ellipsis) {
      problems.push('text past the edge of ' + name(host) + ': ' + name(el) + ' "' + node.textContent.trim().slice(0, 30) + '" (' + Math.round(r.right) + ' > ' + Math.round(h.right) + ')')
    }
  }
  return [...new Set(problems)]
})()`
