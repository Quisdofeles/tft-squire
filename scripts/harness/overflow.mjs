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
    // A tooltip's arrow hangs over its edge on purpose (past the right edge when it opens to the
    // left of its anchor): measure without it.
    const arrow = box.querySelector(':scope > .tip__arrow')
    if (arrow) arrow.style.display = 'none'
    const sw = box.scrollWidth
    if (arrow) arrow.style.display = ''
    if (sw > box.clientWidth + 1 && cs.overflowX !== 'auto' && cs.overflowX !== 'scroll') {
      problems.push('content wider than ' + name(box) + ' (' + sw + ' > ' + box.clientWidth + ')')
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

// Layout check (round 3), run by qa.mjs on every page at every size. For every card (.card, a
// board unit card, a comp row, a Best in slot tile, a dialog, a popover):
// - no descendant's box extends outside the card's padding box (inside its border);
// - nothing (the card or anything in it) is taller than its box unless it is meant to scroll
//   (normal-flow content past the bottom; overhanging badges are covered by the first rule);
// and on the whole page:
// - no two interactive elements overlap (more than a hairline), unless one is inside the other.
// Content inside an inner scroll area is checked against that scroll area only (it's clipped on
// purpose), and nested cards are checked on their own. Purely decorative layers (aria-hidden,
// e.g. the overview hero's glow) and invisible elements are skipped.
export const LAYOUT_JS = `(() => {
  const problems = []
  const CARDS = '.card, .unit-card:not(.unit-card--ghost):not(.unit-card--empty), .tl-crow, .tl-bis__tile, .modal__panel, .popover'
  const name = (el) => (el.getAttribute('aria-label') || (typeof el.className === 'string' ? el.className : '') || el.tagName).toString().slice(0, 50)
  const vis = (el) => {
    const r = el.getBoundingClientRect()
    if (r.width < 1 || r.height < 1) return false
    for (let a = el; a && a !== document.documentElement; a = a.parentElement) {
      const cs = getComputedStyle(a)
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false
    }
    return true
  }
  const scrolls = (el) => {
    const cs = getComputedStyle(el)
    return /(auto|scroll)/.test(cs.overflowY) || /(auto|scroll)/.test(cs.overflowX)
  }
  // Taller than its box: normal-flow content runs past the bottom. Absolutely positioned extras
  // that hang over an edge on purpose (item badges under a hex, a button's small menu arrow) are
  // checked by the card rule above instead (they must stay inside the card).
  const outOfFlow = (d, root) => {
    for (let a = d; a && a !== root; a = a.parentElement) if (/^(absolute|fixed)$/.test(getComputedStyle(a).position)) return true
    return false
  }
  const tall = (el) => {
    if (scrolls(el) || el.clientHeight === 0 || el.scrollHeight <= el.clientHeight + 1 || getComputedStyle(el).display === 'inline') return false
    const bottom = el.getBoundingClientRect().top + el.clientTop + el.clientHeight
    for (const d of el.querySelectorAll('*')) {
      if (outOfFlow(d, el)) continue
      const r = d.getBoundingClientRect()
      if (r.height > 0 && r.bottom > bottom + 1) return true
    }
    return false
  }
  for (const card of document.querySelectorAll(CARDS)) {
    if (!vis(card) || card.closest('[aria-hidden="true"]')) continue
    const cr = card.getBoundingClientRect()
    const cs = getComputedStyle(card)
    const box = { l: cr.left + parseFloat(cs.borderLeftWidth), r: cr.right - parseFloat(cs.borderRightWidth), t: cr.top + parseFloat(cs.borderTopWidth), b: cr.bottom - parseFloat(cs.borderBottomWidth) }
    if (tall(card)) problems.push('content taller than ' + name(card) + ' (' + card.scrollHeight + ' > ' + card.clientHeight + ')')
    for (const el of card.querySelectorAll('*')) {
      if (el.closest('[aria-hidden="true"]') && el.tagName !== 'svg' && !el.closest('svg')) continue
      if (el.closest('svg') && el.tagName !== 'svg') continue
      if (el.parentElement.closest(CARDS) !== card) continue
      let clipped = false
      for (let a = el.parentElement; a && a !== card; a = a.parentElement) if (scrolls(a)) { clipped = true; break }
      if (clipped || !vis(el)) continue
      const r = el.getBoundingClientRect()
      // A card that scrolls itself (a long popover) clips its content top and bottom on purpose.
      const vertical = !scrolls(card) && (r.top < box.t - 1 || r.bottom > box.b + 1)
      if (r.left < box.l - 1 || r.right > box.r + 1 || vertical) {
        problems.push(name(el) + ' sticks out of ' + name(card) + ' (' + [Math.round(r.left - box.l), Math.round(box.r - r.right), Math.round(r.top - box.t), Math.round(box.b - r.bottom)].join('/') + ')')
      }
      if (tall(el)) problems.push(name(el) + ' content taller than its box, in ' + name(card))
    }
  }
  // Interactive overlap. Hexes are left out: their click area is the clipped hex, not the box.
  const INTER = 'button, input, textarea, a[href], [role="radio"], [role="tab"], [role="switch"], .unit-card:not(.unit-card--empty):not(.unit-card--ghost)'
  const inView = (el) => {
    const r = el.getBoundingClientRect()
    for (let a = el.parentElement; a; a = a.parentElement) {
      if (!scrolls(a)) continue
      const s = a.getBoundingClientRect()
      if (r.bottom <= s.top || r.top >= s.bottom || r.right <= s.left || r.left >= s.right) return false
    }
    return true
  }
  // With a dialog open, only its own buttons can be clicked (the page is behind the backdrop).
  const top = [...document.querySelectorAll('.modal')].pop() ?? null
  const floating = (e) => !!e.closest('.popover, .menu, .tip')
  const els = [...document.querySelectorAll(INTER)].filter((e) => vis(e) && inView(e) && !e.closest('[aria-hidden="true"], .tl-ghost, .drag-ghost')).filter((e) => !top || top.contains(e))
  const rects = els.map((e) => e.getBoundingClientRect())
  for (let i = 0; i < els.length; i++) {
    for (let j = i + 1; j < els.length; j++) {
      const a = els[i], b = els[j]
      if (a.contains(b) || b.contains(a)) continue
      // Popovers and menus float over the page on purpose.
      if (floating(a) !== floating(b)) continue
      const ra = rects[i], rb = rects[j]
      const w = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left)
      const h = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top)
      if (w > 2 && h > 2) problems.push('clickable overlap: ' + name(a) + ' / ' + name(b) + ' (' + Math.round(w) + 'x' + Math.round(h) + ')')
    }
  }
  return [...new Set(problems)]
})()`
