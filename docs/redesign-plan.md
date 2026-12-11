# Redesign plan

## Round 4 (2026-12-06)

References: `docs/reference/round-4/` (1-2 builder, 3 the dropdown shading bug, 4 Best in slot
scrolling, 5 Comp overview).

- Comp stats: Playstyle (TFT Academy's six, two rows of three, one control), Trend and Play rate
  are segmented controls; every segmented control has a sliding paper pill (`SegPill`).
- Builder header: "+" new comp beside My comps (New comp stays in the My comps dialog too).
- "Core" removed (comp format 7, which also maps the old playstyles: Fast 8 -> 4-Cost Fast 8,
  Standard -> not set).
- Board view: rows interlock more tightly; stars only for 3-stars or while hovered; new empty
  hexes (after a Settings preview, the owner picked a thin paper hairline, 1.25px; glow on hover / drop).
- Items menu: no Components.
- Team compositions: per-tab titles (TEAMS / ITEMS / AUGMENTS ▸ TIER LIST, BEST IN SLOT);
  playstyle filter = Show All + the six; dropdowns and popovers on `<body>` with a solid fill
  (the shading bug was the menu's backdrop blur partly redrawn over glass on hover).
- Best in slot: hand-set `data/sets/set-19/best-in-slot.json`; only the grid scrolls (no
  scrollbar, soft fade, ends at the sidebar's bottom); portraits no longer dimmed.
- Comp overview: Characters title; all traits incl. unique in a fixed three-row area with "+N";
  Stats = the builder's fields; no positioning caption; star rule as the builder.
- Live game: Patch + "Live for 00:00" chips; new sidebar icon (crossed swords, picked from a Settings preview). Help /
  Settings keep the chip row's space so every title sits at the same height.

## Builder fixes round 3 (2026-12-05)

References: `docs/reference/round-3/` (1-4 = the problems, 5-6 = where content should end).

- Content + sidebar take 90% of the window (the owner asked 81%, then 80%; 85% on 2026-12-10). Every page ends at
  the same x (QA measures it at five sizes).
- Fixed card sizes in the Team builder; pool 23.5rem, traits 12.5rem (narrower), the board
  column takes the rest. Board cards and hexes scale with the board card.
- Item priority: at most 9 on one row (carry first, at least 3 tank + 3 damage, then board
  order), "+N" popover with the full list. Item tags: `data/sets/set-19/item-tags.json`.
- Slot cards: stars on one row, items on the next; all three items always fit.
- Board view: star pill above each hex, items inside its bottom point, both in an overlay layer
  above every hex; hexes take clicks only inside their shape; extra room between rows; no
  Front / Back labels.
- Saving: no Save button; new comps autosave once they have a unit; no "Save this comp?"
  dialog; delete in My comps (deleting the open comp clears the board).
- "Hits at" removed everywhere (comp format 6). Comp stats: no MetaTFT note; fits its card.
- QA: layout check (nothing outside its card, nothing taller than its box, no overlapping
  clickables) on every page at five sizes with normal + stress comps; card-size, item priority
  and full-board click checks.

## Layout round 2, empty Settings, Help page (2026-12-05)

Notes and references: `docs/reference/round-2/` (1-5 = the app before, 6 + 8 = TFT Academy).
Splash art placement was not touched (focus points, zoom, per-champion tuning).

- **75% layout:** sidebar + content take `--content-share` (0.75) of the window on every page.
  The Team builder already ended at 75% at 16:9, so it gained room from the new layout, not width.
  Ultrawide windows keep 16:9 proportions (the right edge sits at 75% of 120rem).
- **Window buttons** sit on a glass pill.
- **Overflow:** body wraps unbroken text (`overflow-wrap: anywhere`); fields show focus with
  their border (the global outline was clipped, e.g. the augment picker's search bar); overview
  stats never break; QA + screenshots report overflow (`scripts/harness/overflow.mjs`) with a
  stress-test comp.
- **Team compositions** (was Tier list): per-tab "Updated" chip ("Not ranked yet"); tiled view
  first and default; a TFT Academy row view (drag and drop too); the set logo from
  `assets/<set>/logo/`; Best in slot is a champion grid with a detail view, automatic only
  (owner's choice), from units' items and alt builds.
- **Team builder:** pool | board + Item priority | traits in one top row, Comp stats under the
  pool, open space beside it. Strong augments, How to play and the Overview details button are
  removed for now (owner's choice: their fields aren't editable until a new editor exists; the
  data stays in the files and on the overview). Item priority is the equipped items, carry
  first. One carry per comp (crown, always visible). Playstyle in Comp stats. 7-cost =
  prismatic gradient everywhere. Components: Frying Pan + Spatula last.
- **Comp format 5:** one carry; `itemPriority` = item ids worked out from the board. Older files:
  the first old item priority row's champion becomes the carry.
- **Comp overview:** not in the sidebar; back button beside the title.
- **Settings** is empty (title only); Appearance and its store are gone, its values are fixed
  (Sky arena, fade 80/90/90, glass 50% / 12px, dim 20% champion / 0% set). **Help** page added
  (title only), above Settings in the sidebar.

## Splash fixes, tier list drag and drop, autosave, branded UI (2026-12-05)

Reported problem: `docs/reference/redesign/issues/team-builder-splash-problems.png`.

- **Full-size splashes:** the set's own art only exists as 512px crops (CommunityDragon's TFT
  export, Riot's pages, Universe and the wiki were checked). Backgrounds now use each champion's
  League of Legends uncentered splash, 1215×717 (CommunityDragon CDN, Data Dragon fallback), the
  largest available; nothing at 1920+ exists. Base skin, except K/DA Akali (skin 9) and True
  Damage Akali (skin 15). Alune, Baron Nashor, Kobuko, Smeech and Tibbers aren't League
  champions and keep the 512 set art. Settings > Appearance can switch back to the set art.
- **Framing:** always covers the window; a per-champion face point (`splashFocus`, set for every
  champion from the renders in `splash-check/`) is placed in the open space. Mirrored
  (`splashFlip`) where the face sits far left in the art: Galio, K'Sante, Mel, Rell, Sett, Yuumi.
- **Fade:** full strength for the first half of the reach (the mockup curve dropped off at 30%,
  which left bright art behind the panels). Splash dim: 25% champion, 0% set.
- **Red** only means "falling"; errors and the bad-paste flash are paper. The title bar's close
  hover is the one other (muted) red.
- **Settings > Appearance** is built (it was skipped in the redesign; the redesign prompt asked
  for it, item 9).
- **Tier list:** comps can be dragged between tiers and reordered (comp format 4 adds `order`).
- **Team builder:** saved comps autosave; new comps ask "Save this comp?" when leaving; drafts
  survive a crash.
- **Window:** frameless with our own title bar. The snap-layouts flyout on hovering maximize only
  exists for Windows' own button, so ours doesn't show it (Win+Z and dragging to the screen edges
  still work).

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
- No Settings / Appearance controls: the splash backgrounds use fixed defaults. (Reversed on
  2026-12-05: Settings > Appearance exists now.)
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
- No help button (a Help page was added in Layout round 2). Undo button + Ctrl+Z cover the builder's structured edits (board, item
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
13. Copy in-game code, copy TFT Squire code, import both (round-trip a real game code), paper
    outline flash on a bad paste.
14. Save (dev: data/comps; installed: %APPDATA%), Save copy for read-only shipped comps,
    My comps: open, rename, duplicate, delete, new.
15. Saved comps autosave; a new comp with units asks "Save this comp?" (Save / Don't save /
    Cancel) on navigation, opening another comp, New comp, paste and window close; crash drafts.
16. Inline comp rename.

## Dev harness

`scripts/harness/screenshots.mjs` takes screenshots of every page at every size from the built app
(see the comment at its top). Test comps live in `scripts/harness/fixtures/comps/` and are only
loaded into a temporary user data folder; they never ship.
