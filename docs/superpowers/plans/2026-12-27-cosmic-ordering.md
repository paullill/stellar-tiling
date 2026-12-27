# COSMIC-style Ordering Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let users place tiled windows anywhere, by keyboard and mouse, following COSMIC's rules.

**Architecture:** `contents/code/main.js` keeps its structure; the binary split node becomes a group with N children and shares. Moves and drops share one primitive that swaps the window for a hole, inserts it elsewhere, then removes the hole. Tests load `main.js` into a Node `vm` context with a fake KWin and assert on window geometry.

**Tech Stack:** KWin 6 JavaScript; `node --test` (built in) for tests only.

**Spec:** `docs/superpowers/specs/2026-12-27-cosmic-ordering-design.md`

## Global Constraints

- Single script file, no imports, no dependencies; avoid syntax newer than ES2018.
- Config keys (`InnerGap`, `OuterGap`, `TileByDefault`, `FloatClasses`) and `CosmicTiling*` shortcut IDs unchanged.
- Edge band 32 px; swap zone is the middle third on both axes.

## Review Focus

1. Esc during a drag: KWin still emits `interactiveMoveResizeFinished`; nothing may change. (Task 2)
2. Drop within 20 px of the screen edge: KWin also quick-tiles or maximizes the window; our layout must win. (Task 2, real KWin)
3. Restoring a minimised window after its row/column collapsed or its neighbour closed: must land somewhere sane, never crash. (Task 3)
4. Dragging or moving a window to another monitor: old layout closes up, new one places it where dropped / at the near edge. (Tasks 1, 2)
5. A window closing while another is being dragged: the drag still ends cleanly. (Task 2)

### Task 1: Groups and keyboard moves

**Files:** Modify `contents/code/main.js`; Create `tests/fake-kwin.js`, `tests/tiling.test.js`

**Interfaces (produces):**
- group node: `{ type: "group", horizontal, children: [], shares: [], parent, rect }`
- `insertAt(group, idx, node, share)` (share defaults to `1/(n+1)`), `detach(s, node)`, `wrap(s, target, node, horizontal, before)`
- `relocate(s, leaf, insert)`: hole in place of leaf, run `insert()`, detach hole
- `moveLeaf(s, leaf, dir) -> boolean`
- test helper `start({ screens }) -> { open(id), press(name), layout(), win }`

- [ ] Write failing tests on a 1200x600 screen with zero gaps: three-in-a-row stays equal after a move out; `A|(B/C)`, C right → `A|(B|C)`, C left twice → `A|C|B` at 400 px each; swap of two keeps shares with positions; pair-up in a row of three; entering a neighbouring group (along, across even, across odd); no neighbour → next monitor's near edge; closing one of three equal columns gives 600/600; resizing a boundary in a row of three changes only the two tiles beside it.
- [ ] Run `node --test tests/`, see them fail
- [ ] Implement; `adjustSplit` moves the boundary between two neighbours, each keeping at least 10% of the pair
- [ ] Tests pass; commit

### Task 2: Drag and drop

**Files:** Modify `contents/code/main.js`, `tests/tiling.test.js`

**Interfaces:**
- `dropAt(s, leaf, p) -> null | { swap: leaf } | { split: leaf, horizontal, before } | { group, idx } | { wrap: root, horizontal, before }` (`leaf` null when the window comes from elsewhere)
- `applyDrop(s, leaf, drop)`; `previewRect(s, leaf, drop)` runs it on a copy of the tree
- Outline is shown from a 0 ms `QTimer`, since KWin hides it after every `interactiveMoveResizeStepped`

- [ ] Write failing tests: each zone; insert between; full-height column from a stacked pair; own tile and Esc change nothing; drop from another monitor lands at the cursor; previewed rect equals the rect after the drop; other window closing mid-drag
- [ ] Implement; read `w.resize` at drag start to tell resizes from moves
- [ ] Tests pass; commit

### Task 3: Keep places

**Files:** Modify `contents/code/main.js`, `tests/tiling.test.js`

**Interfaces:** `info.back = { key, leaf, group, idx, share, sibling }`, set when un-tiled, used and cleared when tiled again; ignored in another space or after toggling tiling.

- [ ] Write failing tests: minimise/restore in a row of three with uneven shares; same when the group collapsed; neighbour closed meanwhile; float toggle; fullscreen round trip leaves other tiles untouched
- [ ] Implement; tests pass; commit

### Task 4: Real KWin, docs

- [ ] In KWin 6.8, with real input: moves, every drop zone, screen edges, Esc, outline visible, two monitors, minimise/fullscreen
- [ ] README (features, shortcuts setup, mouse, how it works, limitations, tests) and version 2.0; commit
