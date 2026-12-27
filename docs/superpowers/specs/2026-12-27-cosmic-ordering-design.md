# COSMIC-style window ordering

**Why:** The script tiles automatically, but the user can't put windows where they want them. COSMIC lets you, by keyboard and by mouse. Bring those ordering rules to this KWin 6 script, and nothing that doesn't serve them.

Reference for behaviour: `src/shell/layout/tiling/mod.rs` in pop-os/cosmic-comp.

## Behaviour

1. **Rows and columns of any length.** A group holds two or more tiles, each with a share of its length. An added tile gets `1/(n+1)` and the others shrink in proportion; a removed tile's space goes to the others in proportion. A group left with one child disappears. New windows still split the focused tile along its longer side.
2. **Keyboard move** (`Meta+Shift+arrow`), COSMIC's `move_current_node`. Walk up from the window:
   - group runs across the direction: wrap that group, window on the side it moved towards;
   - group runs along the direction and is an ancestor of the window's own group: insert there, next to the branch it came out of;
   - own group, a neighbour exists: with exactly two children, enter the neighbour if it is a group, otherwise swap; with more, pair up with the neighbour in a new split, on the near side;
   - nothing found: go to the monitor in that direction, entering at the near edge. (COSMIC goes to the next workspace instead along the workspace axis; Plasma's desktops have no such axis.)
3. **Drag and drop**, previewed live: once the cursor has stayed over a place for 150 ms, the other windows move to where they will be after the drop, and a blue outline marks where the dragged window will land (or, as a setting, the window itself is held there, or nothing marks it). (The outline is the script's own window, which is why this is a QML script: KWin's outline flickers, because KWin hides it on every mouse move.) KWin's own edge snapping pauses over a tiled workspace:
   - middle third of a tile (both axes): swap (COSMIC stacks here; KWin scripts can't make tabs);
   - otherwise the nearest side: split that tile;
   - within 32 px of that side: insert at that boundary in the enclosing row/column, or along the whole edge of the layout when there is nothing beyond;
   - Esc, or dropping on the window's own tile: nothing changes. (Its own left, right and bottom sides still work as edges, so a tile can be pulled out to the screen edge it touches.)
4. **Places are kept.** A window that is minimised, floated or untiled with its workspace keeps its place in the tree, marked as away and taking no space, so it returns exactly there in any order. Moves and drops treat it as not there. The place is given up when the window closes or is tiled elsewhere. Fullscreen keeps the tile reserved.
5. **Shortcuts.** COSMIC's defaults stay. The README explains freeing the ones Plasma owns.

## Non-goals

Tabs/stacks, moving whole groups, keyboard resize or swap modes, layout presets, custom animations, new settings, persistence across logout.

## Approaches

- **Chosen: replace the layout logic inside the existing `main.js`.** Everything else (window filter, workspaces, config) stays.
- Patch the binary tree: smaller diff, but no equal columns and no insert-between.
- QML rewrite with its own overlay: closer to COSMIC's look, much more code for little gain.

## Constraints

KWin 6 JavaScript, one file (KWin scripts can't import others), no dependencies. Existing config keys and shortcut IDs unchanged. GPL-3.0-or-later.
