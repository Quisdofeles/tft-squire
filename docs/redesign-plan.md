# Redesign plan

## Medieval redesign (2026-12-04)

Replaces the glass look below. Reference: `docs/reference/redesign/` (1-4 screenshots, mockups/,
tokens.css); the earlier references moved to `docs/reference/redesign/previous/`.

Decisions (from the owner):

- The Comp overview's new sections (level 9 add, early / flex units, alt builds, augment path,
  Stage 2/3/4 notes) and the Tier list badges (Rising / Falling / New, X "hits at" tier) are real
  comp fields (format 3). Extras are edited in the builder's Overview details dialog; trend and
  hit tier in Comp stats. Empty sections are hidden on the overview.
- Tier list tabs follow TFT Academy: Comps, Items (Craftables / Radiants / Artifacts / Emblems),
  Augments (Silver / Gold / Prismatic), Best in slot. Items and augments are ranked by hand
  ("Edit tiers"); Best in slot comes from the comps' item priority and alt builds. Search and
  the playstyle filter stay on the Comps tab.
- No Settings / Appearance controls: the splash backgrounds use fixed defaults.
- Display font at Archivo's normal width (matches the approved screenshots; the written spec
  said 125%).
- Kept from before: search + playstyle filter on the tier list, every Team builder behavior.
  Playstyle moved from Comp stats into Overview details (Comp stats matches the mockup).
- The Live game dot shows only when a game is detected, which nothing does yet, so it's hidden.


The full UI redesign: glass design system, top nav shell, rebuilt Team builder, new Comp
overview, Tier list, Live game placeholder. Source of truth for the look:
`docs/reference/redesign/*.png` (the mockup zip and TFT Academy screenshots are not available).

## Decisions (from the owner, 2026-12-03)

- **The Team builder is the edit mode.** Everything on the Comp overview is edited in the Team
  builder, and everything edited in the Team builder shows on the Comp overview. Anything the
  builder can't set (augment path, early/flex units, level 9 additions, alt builds, stage notes)
  is not built.
- Playstyle = fixed choices (speed + difficulty), edited in the builder.
- Where old behavior conflicts with the new design, the new design wins.
- No help button. Undo button + Ctrl+Z cover the builder's structured edits (board, item
  priority, augments, conditions, tier, playstyle, play rate, name). Notes and the stat number
  fields are not in the undo history; they use the text field's own Ctrl+Z.
- "Your games" is a placeholder for now.
- Existing comps in `data/comps/` are test comps and can be deleted.
- Push only at the end, and ask first.
- Unanswered questions, decided by Claude: carry/core toggles show on hover (always visible when
  on); empty item slots show on hover; right-click (or the chevron) on Copy offers the full TFT
  Squire code; "Jazz bonus" only shows while Jazz is active; item priority rows whose champion
  left the board stay, dimmed; carries' items are no longer copied into priority items; undo
  depth stays 100.
- Dependencies: Fontsource (Archivo, Manrope, Geist Mono), lucide-react. Screenshots use a
  dev-only Electron capture mode, no new dependency.

## Phases

- [x] 1. Foundations: fonts, tokens, background, top nav shell, toasts, tooltip portal, set
      provider, window min size, comp format v2 + migration, clipboard IPC, screenshot mode.
- [x] 2. Team builder: row 1 (pool, traits, board) and row 2 (item priority, augments, how to
      play, comp stats). All existing behavior kept.
- [x] 3. Comp overview (sections the builder cannot edit are left out; item priority sits beside positioning).
- [x] 4. Tier list.
- [x] 5. Live game placeholder.
- [x] 6. Cleanup (old CSS, Cinzel, sidebar), CLAUDE.md, QA (feature list below), installer test,
      screenshots at 1280×720, 1600×900, 1920×1080, 2560×1440, 3440×1440.

## Team builder feature inventory (test all at the end)

1. Pool: search (champions or traits), multi-select cost filter, multi-select trait filter
   (any-match, unique traits excluded), Unlockables switch (on = only unlockables), active
   filter chips with remove + Clear all, grouped by cost, greyed when on board.
2. Click a pool champion to add it; drag it onto a slot/hex (replaces an occupied one).
3. Drag a unit to move/swap; drop outside the board removes it; left-click removes it.
4. Right-click cycles stars 1→2→3→1; clicking a star sets that level.
5. Carry / core toggles.
6. Items: drag onto a unit; click an empty item slot to select a unit then click items; click
   an item on a unit to remove it. Rules: 3 slots, Thief's Gloves uses 3, unique items once,
   no duplicate emblem, no emblem for an owned trait; refusals shown on the unit.
7. Trait math: duplicates count once, emblems add traits, K/DA counts stars, sorted by tier.
8. Baron Nashor counts as 2 team slots.
9. Trait hover: tooltip + highlight units; click: toggle that trait in the pool filter.
10. Undo (button + Ctrl+Z, not while typing), Clear.
11. Slots view / Board (hex) view, same interactions in both.
12. Tooltips: close on press/scroll/drag, update live on the hovered unit.
13. Copy in-game code, copy TFT Squire code, import both (round-trip a real game code), red
    flash on a bad paste.
14. Save (dev: data/comps; installed: %APPDATA%), Save copy for read-only shipped comps,
    My comps: open, rename, duplicate, delete, new.
15. Unsaved-changes prompt on navigation and on window close.
16. Inline comp rename.

## Dev harness

`scripts/harness/screenshots.mjs` takes screenshots of every page at every size from the built app
(see the comment at its top). Test comps live in `scripts/harness/fixtures/comps/` and are only
loaded into a temporary user data folder; they never ship.
