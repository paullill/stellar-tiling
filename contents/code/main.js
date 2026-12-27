/*
 * Stellar Tiling — a KWin script for KDE Plasma 6 that mimics
 * COSMIC's auto-tiling (nested rows and columns, per-workspace toggle).
 *
 * Copyright (C) paullill
 * Based on Cosmic-style Tiling 1.0, Copyright (C) cyb3rl00m
 * License: GPL-3.0-or-later
 */

"use strict";

// Runs the script. `workspace` and `options` are KWin's; main.qml provides the rest:
//   readConfig(key, default), registerShortcut(name, text, keys, fn), callDBus(service, path, interface, method, ...args),
//   timer(ms, fn) -> { start, stop }, outline(rect or null)
// Returns a function that stops everything.
function start(workspace, options, { readConfig, registerShortcut, callDBus, timer, outline }) {

// ───────────────────────── config ─────────────────────────

const CFG = { innerGap: 8, outerGap: 8, tileByDefault: true, dropPreview: 0, floatClasses: [] };

// dropPreview: what marks the landing spot while dragging
const OUTLINE = 0, WINDOW = 1; // 2 = nothing, just the empty space

function readBool(key, def) {
    const v = readConfig(key, def);
    return v === true || v === "true" || v === 1;
}

function readInt(key, def) {
    const v = parseInt(readConfig(key, def), 10);
    return isNaN(v) ? def : Math.max(0, v);
}

function loadConfig() {
    CFG.innerGap = readInt("InnerGap", 8);
    CFG.outerGap = readInt("OuterGap", 8);
    CFG.tileByDefault = readBool("TileByDefault", true);
    CFG.dropPreview = readInt("DropPreview", OUTLINE);
    CFG.floatClasses = String(readConfig("FloatClasses", ""))
        .toLowerCase()
        .split(",")
        .map(s => s.trim())
        .filter(s => s.length > 0);
}

// ───────────────────────── helpers ─────────────────────────

const AREA = 2; // KWin's MaximizeArea: the screen without panels

function arr(x) { return x ? Array.prototype.slice.call(x) : []; }
function idOf(w) { return String(w.internalId); }
function rect(r) { return { x: r.x, y: r.y, width: r.width, height: r.height }; }
function center(r) { return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
function contains(r, p) {
    return p.x >= r.x && p.x < r.x + r.width && p.y >= r.y && p.y < r.y + r.height;
}

// All connections, because KWin doesn't undo them when the script is disabled.
let connections = [];
function disconnect([obj, sig, fn]) {
    try { obj[sig].disconnect(fn); } catch (e) { /* a window that is gone */ }
}
function on(obj, sig, fn) {
    if (!obj || !obj[sig] || typeof obj[sig].connect !== "function") return;
    obj[sig].connect(fn);
    connections.push([obj, sig, fn]);
}
function osd(text, icon) {
    callDBus("org.kde.plasmashell", "/org/kde/osdService", "org.kde.osdService", "showText", icon, text);
}

// ───────────────────────── state ─────────────────────────
//
// A "space" is one virtual desktop on one monitor (like a COSMIC workspace).
// Each space has its own on/off tiling state and its own tree.
//
// Tree nodes:
//   leaf:  { type: "leaf",  id, parent, rect, away }
//   away = the window floats or is minimised: the leaf keeps its place, but takes no space.
//   group: { type: "group", horizontal, children: [...], shares: [...], parent, rect }
//   horizontal = a row (children side by side), otherwise a column.
//   shares = each child's part of the group's length; they add up to 1.

const spaces = new Map();   // key -> space
const infos = new Map();    // window id -> info
// KWin doesn't say when the usable screen area changes, so look at the panels, once they have settled.
const panelTimer = timer(200, relayoutAll);
const leavingTimer = timer(500, () => { // it only changed desktop after all
    for (const info of infos.values()) if (info.leaving) { info.leaving = false; sync(info.win); }
});
let dragged = null;         // info of the window being moved right now

function spaceKey(desktop, output) { return desktop.id + "|" + output.name; }

function getSpace(desktop, output) {
    const key = spaceKey(desktop, output);
    let s = spaces.get(key);
    if (!s) {
        s = {
            key: key,
            desktopId: desktop.id,
            outputName: output.name,
            tiling: CFG.tileByDefault,
            root: null,
            lastFocusedId: null
        };
        spaces.set(key, s);
    }
    return s;
}

// The desktop a monitor shows; Plasma can switch them separately for each monitor.
function desktopOn(output) {
    return workspace.currentDesktopForScreen ? workspace.currentDesktopForScreen(output) : workspace.currentDesktop;
}

function outputAtCursor() { return arr(workspace.screens).find(o => contains(o.geometry, workspace.cursorPos)); }

function outputOf(s) { return arr(workspace.screens).find(o => o.name === s.outputName); }

function windowSpace(w) {
    if (!w || w.deleted || w.onAllDesktops) return null;
    const ds = arr(w.desktops);
    if (ds.length !== 1 || !w.output) return null;
    return getSpace(ds[0], w.output);
}

function currentSpace() {
    const out = workspace.activeScreen;
    return out ? getSpace(desktopOn(out), out) : null;
}

function spaceArea(s) {
    const out = outputOf(s);
    const desk = arr(workspace.desktops).find(d => d.id === s.desktopId);
    if (!out || !desk) return null;
    return rect(workspace.clientArea(AREA, out, desk));
}

// Windows that should never be tiled (dialogs, popups, fixed-size, etc.)
function isTileable(w) {
    if (!w || w.deleted) return false;
    if (!w.normalWindow || w.transient || w.skipTaskbar || !w.resizeable || !w.moveable) return false;
    const min = w.minSize, max = w.maxSize;
    if (min && max && max.width > 0 && max.height > 0 &&
        min.width === max.width && min.height === max.height) return false;
    return !isFloatListed(w);
}

// Entries are "class", or "class:part of the title" for single windows of an app.
function isFloatListed(w) {
    const cls = String(w.resourceClass || "").toLowerCase(), title = String(w.caption || "").toLowerCase();
    return CFG.floatClasses.some(entry => {
        const i = entry.indexOf(":");
        return i < 0 ? cls === entry : cls === entry.slice(0, i).trim() && title.includes(entry.slice(i + 1).trim());
    });
}

// ───────────────────────── tree ─────────────────────────

function allLeaves(n) {
    if (!n) return [];
    return n.type === "leaf" ? [n] : [].concat(...n.children.map(allLeaves));
}
function leaves(n) { return allLeaves(n).filter(l => !l.away); }
function shown(group) { return group.children.filter(c => leaves(c).length > 0); }

// A group where everything else is away looks like just its one child. These go from one to the other.
function outermost(n) {
    while (n.parent && shown(n.parent).length === 1) n = n.parent;
    return n;
}
function innermost(n) {
    while (n.type === "group" && shown(n).length === 1) n = shown(n)[0];
    return n;
}

function largest(ls) {
    let best = ls[0], bestArea = -1;
    for (const l of ls) {
        const a = l.rect ? l.rect.width * l.rect.height : 0;
        if (a > bestArea) { bestArea = a; best = l; }
    }
    return best;
}

function replaceNode(s, oldNode, newNode) {
    const p = oldNode.parent;
    newNode.parent = p;
    if (!p) s.root = newNode;
    else p.children[p.children.indexOf(oldNode)] = newNode;
}

// Add `node` to a group. It gets an equal part; the others shrink to make room.
function insertAt(group, idx, node) {
    const share = 1 / (group.children.length + 1);
    group.shares = group.shares.map(x => x * (1 - share));
    group.shares.splice(idx, 0, share);
    group.children.splice(idx, 0, node);
    node.parent = group;
}

// Take a node out of the tree. Its group fills the space, or dissolves if only one child is left.
function detach(s, node) {
    const p = node.parent;
    node.parent = null;
    if (!p) { if (s.root === node) s.root = null; return; }
    const i = p.children.indexOf(node);
    const share = p.shares[i];
    p.children.splice(i, 1);
    p.shares.splice(i, 1);
    p.shares = p.shares.map(x => x / (1 - share));
    if (p.children.length === 1) {
        replaceNode(s, p, p.children[0]);
        p.parent = null;
    }
}

// Replace `target` with a new half/half group of `target` and `node`.
function wrap(s, target, node, horizontal, before) {
    const group = { type: "group", horizontal: horizontal, children: [target], shares: [1], parent: null, rect: null };
    replaceNode(s, target, group);
    target.parent = group;
    insertAt(group, before ? 0 : 1, node);
}

// Move a leaf to where `insert` puts it. A hole keeps its old spot until then,
// so nothing `insert` refers to shifts or dissolves under it.
function relocate(s, leaf, insert) {
    const hole = { type: "leaf", id: null, parent: null, rect: null };
    replaceNode(s, leaf, hole);
    insert();
    detach(s, hole);
}

// Tile a new window by splitting `target` along its longer side.
function insertLeaf(s, id, target) {
    const leaf = { type: "leaf", id: id, parent: null, rect: null };
    if (!target) s.root = leaf;
    else wrap(s, target, leaf, !target.rect || target.rect.width > target.rect.height, false);
    return leaf;
}

// Two leaves trade places; the shares stay with the places.
function swapLeaves(s, a, b) {
    const hole = {};
    replaceNode(s, a, hole);
    replaceNode(s, b, a);
    replaceNode(s, hole, b);
}

function isRow(dir) { return dir === "left" || dir === "right"; }
function isBackward(dir) { return dir === "left" || dir === "up"; }

// Move a leaf one step, following COSMIC's rules. Returns false if there is nowhere to go.
function moveLeaf(s, leaf, dir) {
    const horizontal = isRow(dir), back = isBackward(dir), start = outermost(leaf);
    for (let n = start; n.parent; n = outermost(n.parent)) {
        const p = n.parent, siblings = shown(p), i = siblings.indexOf(n);

        // Across the group: step out of it, to that side.
        if (p.horizontal !== horizontal) {
            relocate(s, leaf, () => wrap(s, p, leaf, horizontal, back));
            return true;
        }
        // Arrived in an outer group: settle next to the branch we came from.
        if (n !== start) {
            relocate(s, leaf, () => insertAt(p, p.children.indexOf(n) + (back ? 0 : 1), leaf));
            return true;
        }
        const next = siblings[back ? i - 1 : i + 1];
        if (!next) continue;
        const inside = innermost(next);
        if (siblings.length > 2) relocate(s, leaf, () => wrap(s, next, leaf, horizontal, !back));
        else if (inside.type === "group") relocate(s, leaf, () => enterGroup(s, inside, leaf, dir));
        else { // swap
            const a = p.children.indexOf(n), b = p.children.indexOf(next);
            for (const list of [p.children, p.shares]) [list[a], list[b]] = [list[b], list[a]];
        }
        return true;
    }
    return false;
}

function enterGroup(s, group, leaf, dir) {
    const siblings = shown(group), middle = siblings[Math.floor(siblings.length / 2)];
    if (group.horizontal === isRow(dir)) insertAt(group, isBackward(dir) ? group.children.length : 0, leaf);
    else if (siblings.length % 2 === 0) insertAt(group, group.children.indexOf(middle), leaf);
    else wrap(s, middle, leaf, isRow(dir), !isBackward(dir));
}

// ───────────────────────── layout ─────────────────────────

function place(n, r) {
    n.rect = r;
    if (n.type === "leaf") return;
    const g = CFG.innerGap, children = shown(n);
    const share = c => n.shares[n.children.indexOf(c)];
    const total = children.reduce((t, c) => t + share(c), 0);
    const avail = Math.max(0, (n.horizontal ? r.width : r.height) - g * (children.length - 1));
    let sum = 0, start = 0;
    children.forEach((c, i) => {
        sum += share(c) / total;
        const end = Math.round(avail * sum), offset = start + g * i;
        place(c, n.horizontal
            ? { x: r.x + offset, y: r.y, width: end - start, height: r.height }
            : { x: r.x, y: r.y + offset, width: r.width, height: end - start });
        start = end;
    });
}

function tilingArea(s) {
    const a = spaceArea(s), g = CFG.outerGap;
    return a && { x: a.x + g, y: a.y + g, width: a.width - 2 * g, height: a.height - 2 * g };
}

function computeRects(s) {
    const a = s && s.root && tilingArea(s);
    if (a) place(s.root, a);
    return !!a;
}

function applyGeometry(leaf) {
    const info = infos.get(leaf.id);
    if (!info) return;
    const w = info.win;
    if (w.deleted || w.fullScreen || info.maximized || info.drag || info.leaving) return;
    const r = leaf.rect;
    if (w.tile) w.tile = null;
    if (w.maximizable) w.setMaximize(false, false);
    w.frameGeometry = {
        x: Math.round(r.x),
        y: Math.round(r.y),
        width: Math.max(50, Math.round(r.width)),
        height: Math.max(50, Math.round(r.height))
    };
}

function layout(s) {
    updateAbove();
    if (!computeRects(s)) return;
    for (const l of leaves(s.root)) applyGeometry(l);
}

function relayoutAll() {
    for (const s of spaces.values()) layout(s);
}

// ───────────────────────── syncing windows ─────────────────────────

function wantedSpace(info) {
    const w = info.win;
    const s = windowSpace(w);
    if (!s || !s.tiling || info.userFloat || w.minimized) return null;
    if (w.fullScreen) return info.key === s.key ? s : null; // keeps its tile, but doesn't get a new one
    return isTileable(w) ? s : null;
}

// Which tile does a newly tiled window split?
function pickTarget(s, opts) {
    const a = workspace.activeWindow;
    for (const id of opts.largest ? [] : [a && idOf(a), s.lastFocusedId]) {
        const info = infos.get(id);
        if (info && info.key === s.key) return info.leaf;
    }
    return largest(leaves(s.root)) || s.root; // everything else may be away
}

// Add a window to a space it isn't tiled in yet: where it is dropped or enters, or else back in its
// place if it has one (it was away, or the monitor was gone for a while), or else as a new one.
function tile(s, info, opts) {
    computeRects(s);
    if (s.root && (opts.drop || opts.enter)) {
        const leaf = { type: "leaf", id: info.id, parent: null, rect: null };
        if (opts.drop) applyDrop(s, leaf, opts.drop);
        else wrap(s, s.root, leaf, isRow(opts.enter), !isBackward(opts.enter));
        return leaf;
    }
    const own = allLeaves(s.root).find(l => l.id === info.id);
    if (!own) return insertLeaf(s, info.id, pickTarget(s, opts));
    own.away = false;
    return own;
}

// Put a window where it belongs (tiled in a space, or floating).
// opts: largest, noLayout, keepMaximized
//       space (tile it there, whatever monitor KWin has it on; null = float), with drop (see dropAt) or enter: "left" etc.
function sync(w, opts) {
    opts = opts || {};
    if (!w) return;
    const info = infos.get(idOf(w));
    if (!info || info.drag || info.moving || info.leaving) return;

    const want = opts.space !== undefined ? opts.space : wantedSpace(info);
    const have = info.key ? spaces.get(info.key) : null;

    if (have && have !== want) {
        // If the monitor is gone, its tree stays as it is, for when it comes back.
        if (outputOf(have)) {
            info.leaf.away = true;
            info.place = { space: have, leaf: info.leaf };
        }
        info.leaf = null;
        info.key = null;
        if (!opts.noLayout) layout(have);
    }
    if (want && want !== have) {
        if (!info.floatGeom) info.floatGeom = rect(w.frameGeometry);
        const old = info.place;
        info.leaf = tile(want, info, opts);
        info.key = want.key;
        info.place = null;
        if (old && old.leaf !== info.leaf) detach(old.space, old.leaf); // it has a new place now
        if (workspace.activeWindow === w) want.lastFocusedId = info.id; // KWin focuses new windows before we tile them
        for (const l of leaves(want.root)) {
            if (infos.has(l.id) && !(opts.keepMaximized && l === info.leaf)) infos.get(l.id).maximized = false;
        }
        if (!opts.noLayout) layout(want);
    }
    if (!want && info.floatGeom && !w.minimized && !w.fullScreen && !w.deleted) {
        const g = info.floatGeom;
        if (!contains(w.output.geometry, center(g))) { // from another monitor: only the size still fits
            g.x = w.frameGeometry.x;
            g.y = w.frameGeometry.y;
        }
        if (w.maximizeMode) w.setMaximize(false, false);
        w.frameGeometry = g;
        info.floatGeom = null;
    }
    updateAbove();
}

// Keep floating windows and dialogs above the tiles, or clicking a tile would hide them.
// But not where a window is maximised, nor a fullscreen window itself: they would hide what you switch to.
function updateAbove() {
    const spaceOf = w => w.onAllDesktops && w.output ? getSpace(desktopOn(w.output), w.output) : windowSpace(w);
    const all = Array.from(infos.values()).filter(({ win: w }) =>
        !w.deleted && !w.minimized && (w.normalWindow || w.dialog) && (!w.skipTaskbar || w.transient));
    const filled = all.filter(i => i.leaf ? i.maximized : i.win.maximizeMode).map(i => spaceOf(i.win));
    for (const info of all) {
        const w = info.win, s = spaceOf(w);
        const above = !!s && s.tiling && !info.leaf && !w.fullScreen && !filled.includes(s);
        if ((above || info.leaf || info.above) && w.keepAbove !== above) w.keepAbove = above;
        info.above = above;
    }
}

// Move a window to another monitor. KWin also puts it on the desktop that is showing there.
function sendTo(info, output) {
    info.moving = true;
    workspace.sendClientToScreen(info.win, output);
    info.moving = false;
}

// After monitors changed: windows whose tile is on a monitor that came back return to it.
function returnWindows() {
    for (const s of spaces.values()) {
        if (!outputOf(s)) continue;
        for (const l of leaves(s.root)) {
            const info = infos.get(l.id);
            if (info && info.leaf === l) continue;
            if (info && info.leaf && arr(info.win.desktops)[0].id === s.desktopId) {
                sendTo(info, outputOf(s));
                sync(info.win, { space: s, noLayout: true });
            } else {
                detach(s, l); // closed, floating or on another desktop by now
            }
        }
    }
}

function track(w) {
    if (!w.normalWindow && !w.dialog && !w.dock) return null; // menus, tooltips, ...
    const id = idOf(w);
    let info = infos.get(id);
    if (info) return info;
    info = { win: w, id: id, key: null, leaf: null, userFloat: false, floatGeom: null, drag: null, place: null,
        moving: false, leaving: false, maximized: false, above: false };
    infos.set(id, info);
    on(w, "minimizedChanged", () => sync(w, { keepMaximized: true }));
    on(w, "fullScreenChanged", () => {
        sync(w);
        if (info.leaf) layout(spaces.get(info.key));
    });
    on(w, "desktopsChanged", () => {
        // With separate desktops per monitor, KWin moves a window to another monitor in two steps: the desktop
        // at once, the monitor when the app has redrawn. Laying it out in between would hold it back.
        const id = arr(w.desktops).length === 1 && arr(w.desktops)[0].id;
        info.leaving = !info.moving && desktopOn(w.output).id !== id && arr(workspace.screens).some(o => desktopOn(o).id === id);
        if (info.leaving) leavingTimer.start();
        else sync(w);
    });
    on(w, "frameGeometryChanged", () => {
        if (w.dock) panelTimer.start();
        if (dragged === info) holdInPlace();
    });
    on(w, "outputChanged", () => { info.leaving = false; sync(w); });
    on(w, "maximizedChanged", () => {
        info.maximized = !!w.maximizeMode;
        if (info.leaf) layout(spaces.get(info.key));
        else updateAbove();
    });
    on(w, "requestedTileChanged", () => {
        // Plasma's Meta+arrows put a window on half the screen. For a tile that means: move it that way.
        if (!w.tile || !info.leaf || info.drag) return;
        const r = w.tile.relativeGeometry;
        w.tile = null; // while snapped, KWin wouldn't take it to a monitor that shows another desktop
        moveTile(info, r.width < 1 ? (r.x > 0 ? "right" : "left") : (r.y > 0 ? "down" : "up"));
        if (info.leaf) layout(spaces.get(info.key));
    });
    on(w, "frameGeometryAboutToChange", () => {
        // Esc: KWin puts the window back after it has stopped moving or resizing it, but before saying so.
        if (info.drag && !w.move && !w.resize) info.drag.cancelled = true;
    });
    on(w, "interactiveMoveResizeStarted", () => dragStart(info));
    on(w, "interactiveMoveResizeStepped", g => dragStep(info, g));
    on(w, "interactiveMoveResizeFinished", () => dragEnd(info));
    return info;
}

function untrack(w) {
    const info = infos.get(idOf(w));
    if (!info) return;
    if (dragged === info) endDrag();
    if (info.place) detach(info.place.space, info.place.leaf);
    if (info.key) {
        const s = spaces.get(info.key);
        detach(s, info.leaf);
        layout(s);
    }
    for (const s of spaces.values()) if (s.lastFocusedId === info.id) s.lastFocusedId = null;
    infos.delete(info.id);
    connections = connections.filter(c => c[0] !== w || disconnect(c));
    updateAbove();
}

// ───────────────────────── mouse: drag to rearrange, resize to adjust ─────────────────────────

const EDGE = 32; // this close to a tile's side, a drop goes beside the tile instead of splitting it

// What dropping a window at `p` would do; null = nothing. `leaf` is its tile, if it has one in this space.
//   { swap: leaf }                         trade places
//   { split: node, horizontal, before }    halve a tile, or the whole layout
//   { group, idx }                         join a row or column
function dropAt(s, leaf, p) {
    let hit = null, best = Infinity;
    for (const l of leaves(s.root)) { // the nearest tile, so gaps count too
        const r = l.rect;
        const d = Math.max(r.x - p.x, p.x - r.x - r.width, 0) + Math.max(r.y - p.y, p.y - r.y - r.height, 0);
        if (d < best) { best = d; hit = l; }
    }
    if (!hit) return null;

    const r = hit.rect;
    const fx = (p.x - r.x) / r.width, fy = (p.y - r.y) / r.height;
    const horizontal = Math.min(fx, 1 - fx) < Math.min(fy, 1 - fy);
    const f = horizontal ? fx : fy, before = f < 0.5;

    if (Math.min(f, 1 - f) * (horizontal ? r.width : r.height) > EDGE) {
        if (hit === leaf) return null;
        if (leaf && Math.min(fx, 1 - fx, fy, 1 - fy) > 1 / 3) return { swap: hit };
        return { split: hit, horizontal: horizontal, before: before };
    }

    if (hit === leaf && !horizontal && before) return null; // where the titlebar is: just a nudge

    // At the side: find the row or column that has a boundary here.
    let n = hit;
    while (n.parent) {
        const siblings = shown(n.parent);
        if (n.parent.horizontal === horizontal && n !== siblings[before ? 0 : siblings.length - 1]) break;
        n = n.parent;
    }
    let group = n.parent;
    if (!group) { // the outer edge of the layout
        n = innermost(n);
        if (n === leaf) return null;
        if (n.type === "leaf" || n.horizontal !== horizontal) return { split: n, horizontal: horizontal, before: before };
        group = n;
    }
    const index = list => n === group ? (before ? 0 : list.length) : list.indexOf(n) + (before ? 0 : 1);
    const siblings = shown(group), own = leaf ? siblings.indexOf(outermost(leaf)) : -1;
    if (own !== -1 && (index(siblings) === own || index(siblings) === own + 1)) return null; // already there
    return { group: group, idx: index(group.children) };
}

function applyDrop(s, leaf, drop) {
    if (drop.swap) { swapLeaves(s, leaf, drop.swap); return; }
    const insert = drop.group
        ? () => insertAt(drop.group, drop.idx, leaf)
        : () => wrap(s, drop.split, leaf, drop.horizontal, drop.before);
    if (leaf.parent) relocate(s, leaf, insert);
    else insert();
}

// Move the windows of a space to where they would be after a drop (or, without one, after
// `leaf` has left), by trying it on a copy of the tree. The space itself doesn't change.
// Returns where the dropped window would be.
function layoutPreview(s, leaf, drop) {
    const area = tilingArea(s);
    if (!area) return null;
    const copies = new Map();
    const copy = (n, parent) => {
        const c = Object.assign({}, n, { parent: parent });
        copies.set(n, c);
        if (n.children) {
            c.children = n.children.map(x => copy(x, c));
            c.shares = n.shares.slice();
        }
        return c;
    };
    const trial = { root: s.root && copy(s.root, null) };
    const moved = leaf ? copies.get(leaf) : { type: "leaf", id: null, parent: null, rect: null };
    if (drop) {
        applyDrop(trial, moved, Object.assign({}, drop,
            { swap: copies.get(drop.swap), split: copies.get(drop.split), group: copies.get(drop.group) }));
    } else if (leaf) {
        detach(trial, moved);
    } else {
        trial.root = moved; // the first window in an empty space
    }
    if (trial.root) place(trial.root, area);
    for (const l of leaves(trial.root)) applyGeometry(l);
    return moved.rect;
}

// Give the dragged window this size, with the cursor where it was grabbed.
function resizeDragged(size) {
    const p = workspace.cursorPos, { start, cursor } = dragged.drag;
    dragged.win.frameGeometry = {
        x: Math.round(p.x - (cursor.x - start.x) / start.width * size.width),
        y: Math.round(p.y - (cursor.y - start.y) / start.height * size.height),
        width: size.width,
        height: size.height
    };
}

// Keep the dragged window in the place it previews. KWin puts it back under the cursor on every step, and when
// the app has redrawn; this undoes that before it is painted. On Wayland a window only moves at once if it keeps
// the size it has, which is not always the one asked for: terminals round it to whole characters.
let holding = false;
function holdInPlace() {
    const w = dragged.win, g = w.frameGeometry, spot = dragged.drag.spot;
    if (holding || !spot || !w.move) return;
    holding = true;
    if (g.x !== spot.x || g.y !== spot.y) w.frameGeometry = { x: spot.x, y: spot.y, width: g.width, height: g.height };
    if (Math.abs(g.width - spot.width) > 30 || Math.abs(g.height - spot.height) > 30) w.frameGeometry = spot;
    holding = false;
}

// Where a dragged window would go if it were dropped now: a tiled space and what to do there.
function dropTarget(info) {
    const w = info.win, none = { space: null, drop: null };
    if (info.userFloat || w.fullScreen || !windowSpace(w) || !isTileable(w)) return none;
    const out = outputAtCursor();
    const s = out && getSpace(desktopOn(out), out);
    if (!s || !s.tiling) return none;
    computeRects(s);
    return { space: s, drop: dropAt(s, info.key === s.key ? info.leaf : null, workspace.cursorPos) };
}

function sameTarget(a, b) {
    const x = a.drop || {}, y = b.drop || {};
    return a.space === b.space &&
        ["swap", "split", "horizontal", "before", "group", "idx"].every(k => x[k] === y[k]);
}

// The other windows make room once the cursor has stayed over a place for a moment, like in COSMIC.
const previewTimer = timer(150, showPreview);

function showPreview() {
    const drag = dragged.drag, target = dropTarget(dragged);
    const home = dragged.leaf ? spaces.get(dragged.key) : null;
    const away = target.space !== home ? target.space : null;
    if (drag.previewed && drag.previewed !== away) layout(drag.previewed);
    drag.previewed = away;

    let spot = null; // where the window would land
    if (home && target.space !== home) layoutPreview(home, dragged.leaf, null);
    else if (home && target.drop) spot = layoutPreview(home, dragged.leaf, target.drop);
    else if (home) {
        layout(home);
        spot = dragged.leaf.rect;
    }
    if (away) spot = layoutPreview(away, null, target.drop);
    outline(CFG.dropPreview === OUTLINE ? spot : null);

    // Over its own tile the window stays in the user's hand, even if it previews its new place elsewhere.
    const before = drag.spot;
    drag.spot = CFG.dropPreview === WINDOW && (away || target.drop) ? spot : null;
    if (drag.spot) { holdInPlace(); dragged.win.frameGeometry = drag.spot; }
    else if (before) resizeDragged(drag.start);
}

function dragStart(info) {
    info.drag = {
        start: rect(info.win.frameGeometry),
        cursor: { x: workspace.cursorPos.x, y: workspace.cursorPos.y },
        resize: info.win.resize,
        target: { space: null, drop: null },
        previewed: null, // the other space that is showing a preview
        spot: null, // where the window itself is held as a preview
        moved: false,
        cancelled: false,
        shares: [], // of the groups around the tile
        snap: [options.electricBorderTiling, options.electricBorderMaximize]
    };
    if (!info.drag.resize) dragged = info;
    else if (info.leaf) for (let n = info.leaf.parent; n; n = n.parent) info.drag.shares.push([n, n.shares]);
}

// Fit the tiles to a tile being resized: `g` is its geometry now. Starts from the original shares each time.
function resizeStep(info, g) {
    const s = spaces.get(info.key), leaf = info.leaf, start = info.drag.start, t = 2;
    for (const [group, shares] of info.drag.shares) if (group.shares.length === shares.length) group.shares = shares.slice();
    computeRects(s);
    if (Math.abs((g.x + g.width) - (start.x + start.width)) > t) adjustSplit(leaf, true, false, g.x + g.width);
    if (Math.abs(g.x - start.x) > t) adjustSplit(leaf, true, true, g.x);
    if (Math.abs((g.y + g.height) - (start.y + start.height)) > t) adjustSplit(leaf, false, false, g.y + g.height);
    if (Math.abs(g.y - start.y) > t) adjustSplit(leaf, false, true, g.y);
    layout(s);
}

function dragStep(info, geometry) {
    if (info.drag && info.drag.resize && info.leaf) resizeStep(info, geometry);
    if (dragged !== info) return;
    const drag = info.drag, target = dropTarget(info);
    drag.moved = true;
    // KWin's own snapping to screen edges would get in the way of a tile, or over a tiled space.
    const snap = !target.space && !info.leaf;
    options.electricBorderTiling = drag.snap[0] && snap;
    options.electricBorderMaximize = drag.snap[1] && snap;
    if (sameTarget(target, drag.target)) return;
    drag.target = target;
    previewTimer.start();
}

// Stop previewing. Spaces go back to normal, except the one the window is about to be dropped in.
function endDrag(target) {
    const drag = dragged.drag;
    options.electricBorderTiling = drag.snap[0];
    options.electricBorderMaximize = drag.snap[1];
    previewTimer.stop();
    outline(null);
    dragged.drag = null;
    if (drag.previewed && drag.previewed !== target) layout(drag.previewed);
    dragged = null;
}

function dragEnd(info) {
    const w = info.win, drag = info.drag;
    if (!drag) return;
    const s = info.leaf ? spaces.get(info.key) : null;

    if (drag.resize) {
        if (s && drag.cancelled) resizeStep(info, drag.start);
        info.drag = null;
    } else {
        const target = drag.cancelled || !drag.target.space ? { space: null } : dropTarget(info);
        const out = outputAtCursor();
        const floats = s && !target.space && !drag.cancelled && drag.moved && out;
        drag.spot = null;
        if (floats) resizeDragged(info.floatGeom);
        endDrag(target.space);
        if (floats) { // leaves its tile, and stays where it was dropped
            info.floatGeom = null;
            sendTo(info, out);
            sync(w, { space: null });
            return;
        }
        if (target.space) {
            // KWin goes by the window's centre, but the preview follows the cursor.
            sendTo(info, outputOf(target.space));
            if (target.space === s) {
                if (target.drop) applyDrop(s, info.leaf, target.drop);
            } else {
                sync(w, { space: target.space, drop: target.drop });
            }
            layout(target.space);
            return; // KWin may only move the window once the app has redrawn, so its monitor can't be trusted yet
        }
    }
    sync(w);
    if (info.leaf) layout(spaces.get(info.key));
}

// Move the boundary on one side of a tile, up to where `edge` is.
function adjustSplit(leaf, horizontal, before, edge) {
    for (let n = leaf; n.parent; n = n.parent) {
        const p = n.parent, siblings = shown(p), first = siblings.indexOf(n) - (before ? 1 : 0);
        if (p.horizontal !== horizontal || first < 0 || first + 1 >= siblings.length) continue;
        const [i, j] = [first, first + 1].map(x => p.children.indexOf(siblings[x]));
        const a = p.children[i].rect, b = p.children[j].rect;
        const start = horizontal ? a.x : a.y;
        const size = horizontal ? a.width + b.width : a.height + b.height;
        if (size <= 0) return;
        const length = edge - start - (before ? CFG.innerGap : 0);
        const both = p.shares[i] + p.shares[j];
        p.shares[i] = both * Math.min(0.9, Math.max(0.1, length / size));
        p.shares[j] = both - p.shares[i];
        return;
    }
}

// ───────────────────────── keyboard actions ─────────────────────────

// Pick the item whose rect lies in `dir` from `from`, preferring ones that line up.
function pickInDirection(from, items, dir) {
    const fc = center(from);
    let best = null, bestScore = Infinity;
    for (const it of items) {
        const r = it.rect, c = center(r);
        let edgeDist, overlap, perp;
        if (dir === "left" || dir === "right") {
            if (dir === "left" ? c.x >= fc.x : c.x <= fc.x) continue;
            edgeDist = dir === "left" ? from.x - (r.x + r.width) : r.x - (from.x + from.width);
            overlap = Math.min(from.y + from.height, r.y + r.height) - Math.max(from.y, r.y);
            perp = Math.abs(c.y - fc.y);
        } else {
            if (dir === "up" ? c.y >= fc.y : c.y <= fc.y) continue;
            edgeDist = dir === "up" ? from.y - (r.y + r.height) : r.y - (from.y + from.height);
            overlap = Math.min(from.x + from.width, r.x + r.width) - Math.max(from.x, r.x);
            perp = Math.abs(c.x - fc.x);
        }
        const score = (overlap > 0 ? 0 : 1e6) + Math.max(0, edgeDist) + perp * 0.01;
        if (score < bestScore) { bestScore = score; best = it.item; }
    }
    return best;
}

// Move a tile one step, or on to the next monitor if there is nothing further in that direction.
function moveTile(info, dir) {
    info.maximized = false;
    if (moveLeaf(spaces.get(info.key), info.leaf, dir)) return;
    const w = info.win;
    const outs = arr(workspace.screens)
        .filter(o => o.name !== w.output.name)
        .map(o => ({ rect: rect(o.geometry), item: o }));
    const target = pickInDirection(rect(w.output.geometry), outs, dir);
    if (!target) return;
    const s = getSpace(desktopOn(target), target);
    sendTo(info, target);
    sync(w, s.tiling ? { space: s, enter: dir } : {});
}

function toggleOrientation() {
    const a = workspace.activeWindow;
    if (!a || a.fullScreen) return;
    const info = infos.get(idOf(a));
    const group = info && info.leaf && outermost(info.leaf).parent;
    if (!group) return;
    info.maximized = false;
    group.horizontal = !group.horizontal;
    layout(spaces.get(info.key));
}

function toggleFloat() {
    const a = workspace.activeWindow, s = windowSpace(a);
    if (!s || !s.tiling || a.fullScreen) return;
    const info = track(a);
    if (!info.leaf && !info.userFloat) return; // floats anyway
    info.userFloat = !info.userFloat;
    sync(a);
}

function toggleTiling() {
    const s = currentSpace();
    if (!s) return;
    s.tiling = !s.tiling;
    for (const info of infos.values()) { // oldest first, so new windows go around those that have a place
        if (info.key === s.key || windowSpace(info.win) === s) sync(info.win, { largest: true, noLayout: true });
    }
    layout(s);
    osd(s.tiling ? "Tiling on" : "Tiling off", "view-grid");
}

// ───────────────────────── wiring ─────────────────────────

loadConfig();

for (const w of arr(workspace.stackingOrder)) track(w);
for (const w of arr(workspace.stackingOrder)) sync(w, { largest: true });

on(workspace, "windowAdded", w => { track(w); sync(w); if (w.dock) panelTimer.start(); });
on(workspace, "windowRemoved", w => { untrack(w); if (w.dock) panelTimer.start(); });

let inSettings = false;
on(workspace, "windowActivated", w => {
    // KDE's settings dialog for scripts saves without telling KWin, so ask KWin to reload when it's left.
    if (inSettings) callDBus("org.kde.KWin", "/KWin", "org.kde.KWin", "reconfigure");
    inSettings = !!w && /systemsettings|^kcm/.test(String(w.resourceClass));
    if (!w) return;
    const info = infos.get(idOf(w));
    if (info && info.key) spaces.get(info.key).lastFocusedId = info.id;
});
on(workspace, "currentDesktopChanged", updateAbove);
on(workspace, "screensChanged", () => { returnWindows(); relayoutAll(); });
on(workspace, "virtualScreenGeometryChanged", relayoutAll);
on(options, "configChanged", () => {
    loadConfig();
    for (const info of infos.values()) sync(info.win);
    relayoutAll();
});

function shortcut(name, text, keys, fn) {
    registerShortcut("StellarTiling" + name, "Stellar Tiling: " + text, keys, fn);
}

// Only what Plasma doesn't have itself, on keys it doesn't use. Moving tiles is Plasma's Meta+arrows, see track().
// Plasma remembers the key of each name, so a new default only reaches existing installs under a new name.
shortcut("Toggle", "Toggle tiling for active window", "Meta+Y", toggleFloat);
shortcut("ToggleWorkspace", "Toggle tiling on this workspace", "Meta+Shift+Y", toggleTiling);
shortcut("Orientation", "Toggle split orientation", "Meta+O", toggleOrientation);

return function stop() {
    if (dragged) endDrag();
    panelTimer.stop();
    leavingTimer.stop();
    connections.forEach(disconnect);
};
}
