"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { start } = require("./fake-kwin.js");

const same = (k, expected) => assert.deepEqual(k.layout(), expected);

const ROW = { A: [0, 0, 400, 600], B: [400, 0, 400, 600], C: [800, 0, 400, 600] };

// A | (B / C)
function stack() {
    const k = start();
    k.open("A", "B", "C");
    return k;
}
const STACK = { A: [0, 0, 600, 600], B: [600, 0, 600, 300], C: [600, 300, 600, 300] };

// A | B | C as one row, built by dropping C on the right screen edge
function columns() {
    const k = start();
    k.open("A", "B", "C");
    k.drag("C", 1195, 450);
    same(k, ROW);
    return k;
}

// ───────── opening, closing, resizing

test("new windows split the focused tile along its longer side", () => same(stack(), STACK));

test("closing one of three equal columns leaves two equal columns", () => {
    const k = start();
    k.open("A", "B", "C");
    k.press("C", "MoveRight", "MoveLeft", "MoveLeft");
    same(k, { A: [0, 0, 400, 600], C: [400, 0, 400, 600], B: [800, 0, 400, 600] });
    k.close("C");
    same(k, { A: [0, 0, 600, 600], B: [600, 0, 600, 600] });
});

test("resizing a boundary only changes the two tiles beside it", () => {
    const k = columns();
    k.resize("A", { width: 500 });
    same(k, { A: [0, 0, 500, 600], B: [500, 0, 300, 600], C: [800, 0, 400, 600] });
    k.resize("C", { x: 700, width: 500 });
    same(k, { A: [0, 0, 500, 600], B: [500, 0, 200, 600], C: [700, 0, 500, 600] });
});

test("gaps go around and between tiles", () => {
    const k = start({ config: { InnerGap: 10, OuterGap: 20 } });
    k.open("A", "B");
    same(k, { A: [20, 20, 575, 560], B: [605, 20, 575, 560] });
});

test("changed settings apply when the settings window is left", () => {
    const k = start();
    k.open("A", "systemsettings");
    k.saved.InnerGap = 100;
    k.focus("A");
    same(k, { A: [0, 0, 550, 600], systemsettings: [650, 0, 550, 600] });
    k.focus("systemsettings");
    k.saved.InnerGap = 0;
    k.close("systemsettings");
    k.focus("A");
    k.open("B");
    same(k, { A: [0, 0, 600, 600], B: [600, 0, 600, 600] });
});

test("resizing moves both sides of the boundary while dragging", () => {
    const k = columns();
    const e = k.holdEdge("A");
    e.to({ width: 500 });
    assert.deepEqual([k.rect("B"), k.rect("C")], [[500, 0, 300, 600], [800, 0, 400, 600]]);
    e.to({ width: 300 });
    assert.deepEqual([k.rect("B"), k.rect("C")], [[300, 0, 500, 600], [800, 0, 400, 600]]);
    e.drop();
    same(k, { A: [0, 0, 300, 600], B: [300, 0, 500, 600], C: [800, 0, 400, 600] });
});

test("Esc while resizing puts the boundary back", () => {
    const k = columns();
    const e = k.holdEdge("A");
    e.to({ width: 500 });
    e.cancel();
    same(k, ROW);
});

test("tiles make room for a panel", () => {
    const k = start();
    k.open("A", "B");
    k.setPanel(100);
    same(k, { A: [0, 0, 600, 500], B: [600, 0, 600, 500] });
    k.setPanel(200);
    same(k, { A: [0, 0, 600, 400], B: [600, 0, 600, 400] });
    k.setPanel(0);
    same(k, { A: [0, 0, 600, 600], B: [600, 0, 600, 600] });
});

test("a maximised tile stays maximised until a window joins or it is moved", () => {
    const k = columns();
    const full = [0, 0, 1200, 600];
    k.wins.A.setMaximize(true, true);
    k.close("C");
    assert.deepEqual(k.rect("A"), full);
    k.wins.A.setMaximize(false, false); // back to its tile
    same(k, { A: [0, 0, 600, 600], B: [600, 0, 600, 600] });
    k.wins.A.setMaximize(true, true);
    k.focus("B");
    k.open("D");
    same(k, { A: [0, 0, 600, 600], B: [600, 0, 600, 300], D: [600, 300, 600, 300] });
    k.wins.A.setMaximize(true, true);
    k.press("A", "MoveRight");
    assert.equal(k.wins.A.maximizeMode, 0);
});

test("a maximised tile is still maximised after minimising, and not after floating", () => {
    const k = start();
    k.open("A", "B");
    k.wins.A.setMaximize(true, true);
    k.set("A", "minimized", true);
    k.set("A", "minimized", false);
    assert.deepEqual([k.wins.A.maximizeMode, k.rect("A")], [3, [0, 0, 1200, 600]]);
    k.press("A", "Toggle");
    assert.deepEqual([k.wins.A.maximizeMode, k.rect("A")], [0, [10, 10, 300, 200]]);
});

test("a monitor that comes back gets its layout back", () => {
    const k = start({ screens: 2 });
    k.open("A");
    k.workspace.activeScreen = k.workspace.screens[1];
    k.open("B", "C", "D", "E");
    k.resize("B", { width: 800 });
    const before = k.layout();
    k.workspace.activeScreen = k.workspace.screens[0];
    const replug = k.unplug();
    const area = () => Object.values(k.layout()).reduce((n, r) => n + r[2] * r[3], 0);
    assert.equal(area(), 1200 * 600); // all on the first one
    replug();
    same(k, before);
    const again = k.unplug();
    k.close("D");
    again();
    assert.equal(area(), 2 * 1200 * 600); // no hole where D was
    assert.deepEqual([k.rect("A"), k.rect("B")], [before.A, before.B]);
});

// ───────── keyboard moves

test("a stacked window moves out into its own column, then along the row", () => {
    const k = stack();
    k.press("C", "MoveRight");
    same(k, { A: [0, 0, 600, 600], B: [600, 0, 300, 600], C: [900, 0, 300, 600] });
    k.press("C", "MoveLeft");
    same(k, { A: [0, 0, 600, 600], C: [600, 0, 300, 600], B: [900, 0, 300, 600] });
    k.press("C", "MoveLeft");
    same(k, { A: [0, 0, 400, 600], C: [400, 0, 400, 600], B: [800, 0, 400, 600] });
});

test("two windows swap and keep their own sizes", () => {
    const k = start();
    k.open("A", "B");
    k.resize("A", { width: 800 });
    k.press("A", "MoveRight");
    same(k, { B: [0, 0, 400, 600], A: [400, 0, 800, 600] });
});

test("in a longer row a window pairs up with its neighbour", () => {
    const k = columns();
    k.press("A", "MoveRight");
    same(k, { A: [0, 0, 300, 600], B: [300, 0, 300, 600], C: [600, 0, 600, 600] });
});

test("moving against the row makes a full-width row", () => {
    const k = columns();
    k.press("B", "MoveUp");
    same(k, { B: [0, 0, 1200, 300], A: [0, 300, 600, 300], C: [600, 300, 600, 300] });
});

test("a window enters a neighbouring stack in the middle", () => {
    const k = stack();
    k.press("A", "MoveRight");
    same(k, { B: [0, 0, 1200, 200], A: [0, 200, 1200, 200], C: [0, 400, 1200, 200] });
});

test("a window enters an odd stack by splitting its middle tile", () => {
    const k = start();
    k.open("A", "B", "C", "D");
    k.drag("D", 750, 295); // A | (B / D / C)
    same(k, { A: [0, 0, 600, 600], B: [600, 0, 600, 200], D: [600, 200, 600, 200], C: [600, 400, 600, 200] });
    k.press("A", "MoveRight");
    same(k, { B: [0, 0, 1200, 200], A: [0, 200, 600, 200], D: [600, 200, 600, 200], C: [0, 400, 1200, 200] });
});

test("at the edge a window goes to the next monitor's near side", () => {
    const k = start({ screens: 2 });
    k.open("A", "B");
    k.workspace.activeScreen = k.workspace.screens[1];
    k.open("C", "D");
    k.press("B", "MoveRight");
    same(k, { A: [0, 0, 1200, 600], B: [1200, 0, 600, 600], C: [1800, 0, 300, 600], D: [2100, 0, 300, 600] });
    k.press("A", "MoveLeft"); // nowhere to go
    assert.deepEqual(k.rect("A"), [0, 0, 1200, 600]);
});

test("Plasma's Meta+arrows move a tile instead of covering the others", () => {
    const k = stack();
    k.snap("C", "right");
    same(k, { A: [0, 0, 600, 600], B: [600, 0, 300, 600], C: [900, 0, 300, 600] });
    k.snap("C", "right");
    same(k, ROW);
    k.snap("C", "right"); // nowhere to go
    same(k, ROW);
    k.snap("C", "up");
    same(k, { C: [0, 0, 1200, 300], A: [0, 300, 600, 300], B: [600, 300, 600, 300] });
    k.snap("C", "down");
    same(k, { A: [0, 0, 400, 600], C: [400, 0, 400, 600], B: [800, 0, 400, 600] });
    k.press("C", "Toggle");
    k.snap("C", "left"); // floating windows snap as usual
    assert.deepEqual(k.rect("C"), [0, 0, 600, 600]);
});

test("Plasma's Meta+arrows go on to the next monitor", () => {
    const k = start({ screens: 2 });
    k.open("A", "B");
    k.workspace.activeScreen = k.workspace.screens[1];
    k.open("C");
    k.snap("B", "right");
    same(k, { A: [0, 0, 1200, 600], B: [1200, 0, 600, 600], C: [1800, 0, 600, 600] });
});

test("the orientation shortcut turns a whole row into a column", () => {
    const k = columns();
    k.press("B", "Orientation");
    same(k, { A: [0, 0, 1200, 200], B: [0, 200, 1200, 200], C: [0, 400, 1200, 200] });
});

test("with separate desktops per monitor, windows go to the desktop that is showing", () => {
    const k = start({ screens: 2 });
    const [one, two] = k.workspace.screens;
    k.workspace.activeScreen = two;
    k.open("C"); // on the second monitor's first desktop
    k.desktopOn.set(two, k.desktop2);
    k.workspace.activeScreen = one;
    k.open("A", "B");
    k.workspace.activeScreen = two;
    k.press("B", "MoveRight");
    assert.deepEqual([k.rect("A"), k.rect("B"), k.rect("C")], [[0, 0, 1200, 600], [1200, 0, 1200, 600], [1200, 0, 1200, 600]]);
    k.workspace.activeScreen = one;
    k.drag("A", 2300, 300);
    assert.deepEqual([k.rect("A"), k.rect("B"), k.rect("C")], [[1800, 0, 600, 600], [1200, 0, 600, 600], [1200, 0, 1200, 600]]);
});

test("with separate desktops per monitor, Plasma's Meta+arrows do the same", () => {
    const k = start({ screens: 2 });
    k.desktopOn.set(k.workspace.screens[1], k.desktop2);
    k.open("A", "B");
    k.snap("B", "right");
    assert.deepEqual([k.wins.B.output.name, k.wins.B.desktops[0].id], ["S1", "d2"]); // not on a hidden desktop
    same(k, { A: [0, 0, 1200, 600], B: [1200, 0, 1200, 600] });
    k.snap("B", "left");
    assert.deepEqual([k.wins.B.output.name, k.wins.B.desktops[0].id], ["S0", "d1"]);
});

test("with separate desktops per monitor, a window KWin is moving isn't held back", () => {
    const k = start({ screens: 2 });
    const [, two] = k.workspace.screens, w = () => k.wins.B;
    k.desktopOn.set(two, k.desktop2);
    k.open("A", "B", "C"); // A | (B / C)
    // KWin changes the desktop at once, but the monitor only when the app has redrawn
    const asked = w().frameGeometry;
    w().desktops = [k.desktop2];
    w().desktopsChanged.emit();
    k.close("C"); // something else changes the layout meanwhile
    assert.equal(w().frameGeometry, asked);
    w().output = two;
    w().outputChanged.emit();
    same(k, { A: [0, 0, 1200, 600], B: [1200, 0, 1200, 600] });
});

test("a window sent to a desktop that another monitor shows leaves its tile", () => {
    const k = start({ screens: 2 });
    k.desktopOn.set(k.workspace.screens[1], k.desktop2);
    k.open("A", "B");
    k.wins.B.desktops = [k.desktop2]; // but it stays on this monitor, where that desktop is hidden
    k.wins.B.desktopsChanged.emit();
    k.tick();
    assert.deepEqual(k.rect("A"), [0, 0, 1200, 600]);
});

test("shortcuts leave fullscreen windows and untiled workspaces alone", () => {
    const k = stack();
    k.wins.C.frameGeometry = { x: 0, y: 0, width: 1200, height: 600 };
    k.set("C", "fullScreen", true);
    k.press("C", "Toggle", "Orientation", "MoveLeft");
    same(k, Object.assign({}, STACK, { C: [0, 0, 1200, 600] }));
    k.set("C", "fullScreen", false);
    same(k, STACK);
    k.press("C", "ToggleWorkspace", "Toggle", "ToggleWorkspace");
    assert.notDeepEqual(k.rect("C"), [10, 10, 300, 200]); // tiled, not floating
});

// ───────── drag and drop

test("dropping on a side splits that tile", () => {
    const at = { left: [100, 300], right: [500, 300], up: [300, 100], down: [300, 500] };
    const want = {
        left: { B: [0, 0, 600, 600], A: [600, 0, 600, 600] },
        right: { A: [0, 0, 600, 600], B: [600, 0, 600, 600] },
        up: { B: [0, 0, 1200, 300], A: [0, 300, 1200, 300] },
        down: { A: [0, 0, 1200, 300], B: [0, 300, 1200, 300] }
    };
    for (const side of Object.keys(at)) {
        const k = start();
        k.open("A", "B");
        k.drag("B", ...at[side]);
        same(k, want[side]);
    }
});

test("dropping on the middle swaps", () => {
    const k = stack();
    k.drag("C", 300, 300);
    same(k, { C: [0, 0, 600, 600], B: [600, 0, 600, 300], A: [600, 300, 600, 300] });
});

test("dropping on a boundary inserts between two tiles", () => {
    for (const x of [390, 410]) {
        const k = columns();
        k.open("D"); // splits C: A | B | (C / D)
        k.drag("D", x, 300);
        same(k, { A: [0, 0, 300, 600], D: [300, 0, 300, 600], B: [600, 0, 300, 600], C: [900, 0, 300, 600] });
    }
});

test("dropping on a screen edge spans the whole edge", () => {
    let k = stack();
    k.drag("C", 1195, 450); // from its own tile
    same(k, ROW);
    k = stack();
    k.drag("C", 300, 595);
    same(k, { A: [0, 0, 600, 300], B: [600, 0, 600, 300], C: [0, 300, 1200, 300] });
});

test("dropping on its own tile or next to itself changes nothing", () => {
    const k = columns();
    k.resize("A", { width: 600 });
    const before = k.layout();
    for (const [x, y] of [[700, 300], [605, 300], [795, 300], [590, 300], [810, 300]]) {
        k.drag("B", x, y);
        same(k, before);
    }
    const one = start();
    one.open("A");
    one.drag("A", 5, 300);
    same(one, { A: [0, 0, 1200, 600] });
});

test("nudging a window by its titlebar changes nothing", () => {
    const k = start();
    k.open("A", "B");
    k.drag("A", 300, 10);
    same(k, { A: [0, 0, 600, 600], B: [600, 0, 600, 600] });
});

test("Esc during a drag changes nothing", () => {
    const k = stack();
    k.grab("C", 300, 300).cancel();
    same(k, STACK);
});

// Every window except the dragged one
const others = (k, id) => Object.fromEntries(Object.entries(k.layout()).filter(e => e[0] !== id));

test("while dragging, the other windows make room and an outline marks the spot", () => {
    for (const [x, y] of [[300, 300], [100, 300], [300, 595], [1195, 450], [5, 300], [900, 5], [595, 300], [900, 100], [900, 450]]) {
        const k = stack();
        const g = k.grab("C", x, y);
        const during = others(k, "C"), outline = k.shown.outline;
        assert.deepEqual(k.rect("C"), [x - 5, y - 5, 600, 300]); // the dragged window itself doesn't change
        g.drop();
        assert.deepEqual(during, others(k, "C"), `at ${x},${y}`);
        assert.deepEqual(outline, k.rect("C"), `at ${x},${y}`);
        assert.equal(k.shown.outline, null);
    }
});

test("the preview can show the window itself in its new place", () => {
    for (const [x, y] of [[300, 300], [100, 300], [300, 595], [1195, 450], [5, 300], [900, 5]]) {
        const k = stack();
        k.saved.DropPreview = 1;
        k.open("systemsettings");
        k.close("systemsettings");
        k.focus("C");
        const g = k.grab("C", x, y), held = k.layout();
        assert.equal(k.shown.outline, null);
        g.sweep(x + 2, y - 2); // it stays there while the cursor moves on a little
        assert.deepEqual(k.layout(), held);
        g.drop();
        assert.deepEqual(k.layout(), held, `at ${x},${y}`); // nothing moves any more
    }
    const k = start({ config: { DropPreview: 1 } });
    k.open("A", "B", "C");
    const g = k.grab("C", 300, 100);
    assert.deepEqual(k.rect("C"), [0, 0, 600, 300]);
    g.over(900, 450); // back over its own tile: in the user's hand again
    assert.deepEqual(k.rect("C"), [895, 445, 600, 300]);
    g.over(300, 100);
    g.cancel();
    same(k, STACK);
});

test("the window itself as preview, for an app that rounds its size", () => {
    const k = start({ config: { DropPreview: 1 } });
    const redraw = () => Object.values(k.wins).forEach(w => w.redraw && w.redraw());
    k.open("A", "terminal", "B");
    redraw();
    k.press("B", "MoveUp"); // A | (B / terminal)
    redraw();
    const g = k.grab("terminal", 300, 107); // over the top of A: 600x300 there
    redraw();
    for (const [x, y] of [[302, 105], [310, 90], [290, 100]]) {
        g.sweep(x, y);
        assert.deepEqual(k.rect("terminal"), [0, 0, 592, 288]);
    }
});

test("the window itself as preview, where it can't be tiled", () => {
    const k = start({ screens: 2, config: { DropPreview: 1 } });
    k.open("A", "B");
    k.workspace.activeScreen = k.workspace.screens[1];
    k.press("B", "ToggleWorkspace");
    const g = k.grab("B", 300, 100);
    assert.deepEqual(k.rect("B"), [0, 0, 1200, 300]);
    g.over(1900, 300);
    assert.deepEqual(k.rect("B"), [1895, 295, 600, 600]);
    g.drop();
    assert.deepEqual(k.rect("B").slice(2), [300, 200]);
});

test("the preview can be just the empty space", () => {
    const k = start({ config: { DropPreview: 2 } });
    k.open("A", "B", "C");
    k.grab("C", 300, 100);
    assert.equal(k.shown.outline, null);
    same(k, { A: [0, 300, 600, 300], B: [600, 0, 600, 600], C: [295, 95, 600, 300] });
});

test("the preview follows the cursor and goes back when there is nothing to do", () => {
    const k = stack();
    const g = k.grab("C", 300, 300);
    assert.deepEqual(others(k, "C"), { A: [600, 300, 600, 300], B: [600, 0, 600, 300] });
    g.over(300, 100);
    assert.deepEqual(others(k, "C"), { A: [0, 300, 600, 300], B: [600, 0, 600, 600] });
    g.over(900, 450); // its own tile
    assert.deepEqual(others(k, "C"), { A: STACK.A, B: STACK.B });
    g.over(300, 100);
    g.cancel();
    same(k, STACK);
});

test("no outline where the window can't be tiled", () => {
    const k = start({ screens: 2 });
    k.open("A", "B");
    k.workspace.activeScreen = k.workspace.screens[1];
    const g = k.grab("B", 1800, 300); // an empty monitor: it would fill it
    assert.deepEqual(k.shown.outline, [1200, 0, 1200, 600]);
    k.press("B", "ToggleWorkspace"); // now nothing is tiled there
    g.over(1900, 300);
    assert.equal(k.shown.outline, null);
    assert.deepEqual(k.rect("B").slice(2), [600, 600]);
    assert.deepEqual(k.rect("A"), [0, 0, 1200, 600]); // already makes use of the space B leaves
    g.over(300, 100);
    assert.notEqual(k.shown.outline, null);
    g.sweep(1900, 300); // let go before the preview catches up
    g.drop();
    assert.deepEqual([k.shown.outline, k.rect("B").slice(2)], [null, [300, 200]]);
});

test("a window dragged in from an untiled monitor remembers its floating size", () => {
    const k = start({ screens: 2 });
    k.open("A");
    k.workspace.activeScreen = k.workspace.screens[1];
    k.press("A", "ToggleWorkspace");
    k.open("B"); // floats, 300x200
    k.drag("B", 900, 300);
    assert.deepEqual(k.rect("B"), [600, 0, 600, 600]);
    k.press("B", "Toggle");
    assert.deepEqual(k.rect("B").slice(2), [300, 200]);
});

test("disabling the script leaves nothing running", () => {
    const k = stack();
    const listeners = w => Object.values(w).filter(v => v && typeof v.count === "function").reduce((n, s) => n + s.count(), 0);
    const closed = k.wins.B;
    assert.ok(listeners(closed) > 5);
    k.close("B");
    assert.equal(listeners(closed), 0); // or they would pile up until logout
    k.grab("C", 300, 300);
    k.stop();
    assert.equal(k.shown.outline, null);
    assert.equal(k.options.electricBorderTiling, true);
    const signals = [k.workspace, k.options, ...Object.values(k.wins)]
        .flatMap(o => Object.values(o)).filter(v => v && typeof v.count === "function");
    assert.ok(signals.length > 20);
    assert.equal(signals.reduce((n, s) => n + s.count(), 0), 0);
});

test("windows don't move for places the cursor only passes over", () => {
    const k = stack();
    const g = k.grab("C", 900, 450);
    g.sweep(300, 300);
    assert.deepEqual(others(k, "C"), { A: STACK.A, B: STACK.B });
    g.drop(); // but dropping there counts at once
    assert.deepEqual(k.rect("C"), STACK.A);
});

test("KWin's own edge snapping pauses while a tile is dragged", () => {
    const k = stack();
    const snapping = () => [k.options.electricBorderTiling, k.options.electricBorderMaximize];
    k.options.electricBorderMaximize = false; // the user's own setting
    k.grab("C", 300, 300).drop();
    assert.deepEqual(snapping(), [true, false]);
    const g = k.grab("C", 300, 300);
    assert.deepEqual(snapping(), [false, false]);
    g.cancel();
    assert.deepEqual(snapping(), [true, false]);
    k.grab("C", 300, 300);
    k.close("C");
    assert.deepEqual(snapping(), [true, false]);
    k.press("A", "Toggle");
    k.grab("A", 300, 300);
    assert.deepEqual(snapping(), [true, false]); // floating windows still snap
    const m = start({ screens: 2 });
    m.open("A", "B");
    m.workspace.activeScreen = m.workspace.screens[1];
    m.press("A", "ToggleWorkspace");
    m.grab("B", 1800, 300); // over an untiled monitor
    assert.equal(m.options.electricBorderTiling, false);
});

test("dragging to another monitor lands where it is dropped", () => {
    const k = start({ screens: 2 });
    k.open("A", "B");
    k.workspace.activeScreen = k.workspace.screens[1];
    k.open("C");
    const g = k.grab("B", 2300, 300);
    assert.deepEqual(others(k, "B"), { A: [0, 0, 1200, 600], C: [1200, 0, 600, 600] });
    g.over(900, 300); // back home: both monitors as they were
    assert.deepEqual(others(k, "B"), { A: [0, 0, 600, 600], C: [1200, 0, 1200, 600] });
    g.over(2300, 300);
    g.cancel();
    same(k, { A: [0, 0, 600, 600], B: [600, 0, 600, 600], C: [1200, 0, 1200, 600] });
    k.drag("B", 2300, 300);
    same(k, { A: [0, 0, 1200, 600], C: [1200, 0, 600, 600], B: [1800, 0, 600, 600] });
});

test("the cursor decides which monitor a window is dropped on", () => {
    const k = start({ screens: 2 });
    k.open("A");
    k.workspace.activeScreen = k.workspace.screens[1];
    k.open("B");
    k.grab("A", 1300, 300, 1100).drop(); // its centre is still on the first monitor
    same(k, { A: [1200, 0, 600, 600], B: [1800, 0, 600, 600] });
    k.grab("A", 1190, 300, 5).drop(); // and now on the second
    same(k, { A: [0, 0, 1200, 600], B: [1200, 0, 1200, 600] });
    k.open("C"); // B | C
    k.workspace.activeScreen = k.workspace.screens[0];
    k.open("D"); // A | D
    k.grab("A", 1195, 300, 5).drop();
    assert.deepEqual([k.rect("D"), k.rect("A")], [[0, 0, 600, 600], [600, 0, 600, 600]]);
});

test("a quick drop on another monitor counts, even if the app is slow", () => {
    const k = start({ screens: 2 });
    k.open("A", "B");
    const g = k.grab("B", 1210, 300, 590);
    k.workspace.slow = true;
    g.drop();
    same(k, { A: [0, 0, 1200, 600], B: [1200, 0, 1200, 600] });
});

test("the cursor also decides on a monitor without tiling", () => {
    const k = start({ screens: 2 });
    k.open("A", "B");
    k.workspace.activeScreen = k.workspace.screens[1];
    k.press("A", "ToggleWorkspace");
    k.grab("B", 1210, 300, 590).drop(); // grabbed at its right end, so its centre is on the first monitor
    assert.equal(k.wins.B.output.name, "S1");
    assert.deepEqual(k.rect("B").slice(2), [300, 200]);
    assert.deepEqual(k.rect("A"), [0, 0, 1200, 600]);
});

test("a drop beats the window's old place on that monitor", () => {
    const k = start({ screens: 2 });
    k.open("A", "B", "C");
    k.workspace.activeScreen = k.workspace.screens[1];
    k.press("A", "ToggleWorkspace"); // second monitor floats
    k.drag("A", 1500, 300);
    same(k, { A: [1498, 298, 300, 200], B: [0, 0, 1200, 300], C: [0, 300, 1200, 300] });
    k.drag("A", 1195, 450);
    same(k, { A: [600, 0, 600, 600], B: [0, 0, 600, 300], C: [0, 300, 600, 300] });
});

test("a floating window is not tiled by dragging it", () => {
    const k = stack();
    k.press("C", "Toggle");
    const g = k.grab("C", 300, 300);
    assert.deepEqual(others(k, "C"), { A: [0, 0, 600, 600], B: [600, 0, 600, 600] });
    g.drop();
    same(k, { A: [0, 0, 600, 600], B: [600, 0, 600, 600], C: [295, 295, 300, 200] });
});

test("floating a window or turning tiling off while dragging it", () => {
    for (const name of ["Toggle", "ToggleWorkspace"]) {
        const k = start();
        k.open("A", "B");
        const g = k.grab("B", 300, 300);
        k.press("B", name);
        g.drop();
        assert.deepEqual(k.rect("B"), [298, 298, 300, 200], name); // stays where it was let go
    }
});

test("another window closing during a drag", () => {
    const k = stack();
    const g = k.grab("C", 500, 60);
    k.close("A");
    assert.deepEqual(k.rect("C"), [495, 55, 600, 300]); // still in the user's hand
    g.drop();
    same(k, { C: [0, 0, 1200, 300], B: [0, 300, 1200, 300] });
    k.grab("C", 300, 300);
    k.close("C"); // the dragged window itself
    same(k, { B: [0, 0, 1200, 600] });
});

// ───────── keeping places

test("a minimised window returns to its place and size", () => {
    const k = columns();
    k.resize("A", { width: 600 }); // 600, 200, 400
    const before = k.layout();
    for (const id of ["A", "B", "C"]) {
        k.set(id, "minimized", true);
        k.set(id, "minimized", false);
        same(k, before);
    }
});

test("minimised windows return when their row had collapsed", () => {
    const k = columns();
    k.resize("A", { width: 600 });
    const before = k.layout();
    k.set("B", "minimized", true);
    k.set("C", "minimized", true);
    k.set("C", "minimized", false);
    k.set("B", "minimized", false);
    same(k, before);
    const s = stack();
    s.set("B", "minimized", true);
    same(s, Object.assign({}, STACK, { C: [600, 0, 600, 600] }));
    s.set("B", "minimized", false);
    same(s, STACK);
});

test("a minimised window whose neighbours are gone is still tiled", () => {
    const k = stack();
    k.set("B", "minimized", true);
    k.close("C");
    k.set("B", "minimized", false);
    same(k, { A: [0, 0, 600, 600], B: [600, 0, 600, 600] });
    k.set("B", "minimized", true);
    k.close("A");
    k.set("B", "minimized", false);
    same(k, { B: [0, 0, 1200, 600] });
});

test("floating a window and tiling it again keeps its place", () => {
    const k = stack();
    k.press("B", "Toggle");
    assert.deepEqual(k.rect("B"), [10, 10, 300, 200]);
    k.press("B", "Toggle");
    same(k, STACK);
});

test("floating a window keeps it on its current monitor", () => {
    const k = start({ screens: 2 });
    k.open("A");
    k.press("A", "MoveRight", "Toggle");
    assert.deepEqual(k.rect("A"), [1200, 0, 300, 200]);
});

test("floating windows stay above tiles", () => {
    const k = start({ config: { FloatClasses: "calc" } });
    k.open("A", "calc");
    const above = () => Object.values(k.wins).filter(w => w.keepAbove).map(w => w.internalId);
    assert.deepEqual(above(), ["calc"]);
    k.press("A", "Toggle");
    assert.deepEqual(above(), ["A", "calc"]);
    k.press("A", "Toggle");
    assert.deepEqual(above(), ["calc"]);
    k.press("A", "ToggleWorkspace"); // nothing to stay above
    assert.deepEqual(above(), []);
});

test("floating windows don't cover a fullscreen or maximised window's neighbours", () => {
    const k = start({ config: { FloatClasses: "mpv" } });
    k.open("A", "mpv");
    const above = () => k.wins.mpv.keepAbove;
    k.set("mpv", "fullScreen", true); // otherwise it would hide every tile you switch to
    assert.equal(above(), false);
    k.set("mpv", "fullScreen", false);
    assert.equal(above(), true);
    k.wins.mpv.setMaximize(true, true);
    assert.equal(above(), false);
    k.wins.mpv.setMaximize(false, false);
    assert.equal(above(), true);
    k.wins.A.setMaximize(true, true); // a maximised tile isn't covered either
    assert.equal(above(), false);
    k.set("A", "minimized", true);
    assert.equal(above(), true);
    k.set("A", "minimized", false);
    assert.equal(above(), false);
    k.close("A");
    assert.equal(above(), true);
});

test("a maximised floating window can come in front of other floating windows", () => {
    const k = start({ config: { FloatClasses: "steam, calc" } });
    k.open("A", "calc", "steam");
    const above = () => ["calc", "steam"].map(id => k.wins[id].keepAbove);
    k.wins.steam.setMaximize(true, true);
    assert.deepEqual(above(), [false, false]);
    k.set("steam", "minimized", true);
    assert.equal(above()[0], true);
    k.set("steam", "minimized", false);
    assert.deepEqual(above(), [false, false]);
    k.close("steam");
    assert.equal(k.wins.calc.keepAbove, true);
});

test("a window on all desktops is only kept above on tiled ones", () => {
    const k = start({ config: { FloatClasses: "music" } });
    k.open("A", "music");
    k.wins.music.onAllDesktops = true;
    k.wins.music.desktopsChanged.emit();
    const show = desktop => {
        k.desktopOn.set(k.workspace.screens[0], desktop);
        k.workspace.currentDesktopChanged.emit();
    };
    show(k.desktop2);
    k.press("A", "ToggleWorkspace"); // turns tiling off there
    assert.equal(k.wins.music.keepAbove, false);
    show(k.workspace.desktops[0]);
    assert.equal(k.wins.music.keepAbove, true);
    show(k.desktop2);
    assert.equal(k.wins.music.keepAbove, false);
});

test("dialogs and windows on all desktops stay above tiles too", () => {
    const k = start({ config: { FloatClasses: "calc" } });
    k.open("A", "calc", "dialog");
    k.wins.dialog.transient = true;
    k.set("dialog", "minimized", true);
    k.set("dialog", "minimized", false);
    k.wins.calc.onAllDesktops = true;
    k.wins.calc.desktopsChanged.emit();
    assert.deepEqual([k.wins.dialog.keepAbove, k.wins.calc.keepAbove, k.wins.A.keepAbove], [true, true, false]);
});

test("windows that leave tiling get their floating size back", () => {
    const float = [300, 200];
    let k = stack();
    k.wins.C.onAllDesktops = true;
    k.wins.C.desktopsChanged.emit();
    assert.deepEqual(k.rect("C").slice(2), float);

    k = stack();
    k.set("C", "minimized", true);
    k.press("A", "ToggleWorkspace");
    k.set("C", "minimized", false);
    assert.deepEqual(k.rect("C").slice(2), float);

    for (const leave of [k => k.press("B", "MoveRight"), k => k.drag("B", 1800, 300)]) {
        k = start({ screens: 2 });
        k.open("A", "B");
        k.workspace.activeScreen = k.workspace.screens[1];
        k.press("A", "ToggleWorkspace"); // the second monitor floats
        leave(k);
        assert.equal(k.wins.B.output.name, "S1");
        assert.deepEqual(k.rect("B").slice(2), float);
    }
});

test("apps and single windows can be set to float, also while running", () => {
    const k = start({ config: { FloatClasses: "calc, mail:Compose" } });
    k.open("A", "calc", "mail");
    assert.deepEqual(k.rect("calc").slice(2), [300, 200]);
    assert.deepEqual(k.rect("mail"), [600, 0, 600, 600]);
    k.wins.mail.caption = "Compose: hello";
    k.set("mail", "minimized", true);
    k.set("mail", "minimized", false);
    assert.deepEqual(k.rect("mail").slice(2), [300, 200]);
    k.saved.FloatClasses = "";
    k.open("systemsettings");
    k.close("systemsettings");
    k.focus("A");
    assert.equal(Object.values(k.layout()).reduce((n, r) => n + r[2] * r[3], 0), 1200 * 600);
});

test("fullscreen keeps the tile reserved", () => {
    const k = stack();
    k.wins.B.moveable = k.wins.B.resizeable = false; // as KWin reports it
    k.wins.B.frameGeometry = { x: 0, y: 0, width: 1200, height: 600 };
    k.set("B", "fullScreen", true);
    same(k, Object.assign({}, STACK, { B: [0, 0, 1200, 600] }));
    k.resize("A", { width: 800 });
    assert.deepEqual(k.rect("B"), [0, 0, 1200, 600]);
    k.wins.B.moveable = k.wins.B.resizeable = true;
    k.set("B", "fullScreen", false);
    same(k, { A: [0, 0, 800, 600], B: [800, 0, 400, 300], C: [800, 300, 400, 300] });
});

// A | (B / (C | D)) with uneven sizes
function nested() {
    const k = start();
    k.open("A", "B", "C", "D");
    k.resize("A", { width: 700 });
    k.resize("B", { height: 200 });
    k.resize("C", { width: 300 });
    return k;
}

test("turning tiling off and on again keeps the whole layout", () => {
    const k = nested(), before = k.layout();
    k.press("C", "ToggleWorkspace");
    for (const id of ["A", "B", "C", "D"]) assert.deepEqual(k.rect(id), [10, 10, 300, 200]);
    k.press("D", "ToggleWorkspace");
    same(k, before);
    k.press("A", "ToggleWorkspace");
    k.close("B");
    k.open("E");
    k.press("E", "ToggleWorkspace"); // one gone, one new: everything still tiled
    assert.equal(Object.values(k.layout()).reduce((n, r) => n + r[2] * r[3], 0), 1200 * 600);
    assert.equal(k.rect("A")[0], 0);
    assert.ok(k.rect("C")[0] < k.rect("D")[0]);
});

test("floated windows return to their places in any order", () => {
    const orders = xs => xs.length < 2 ? [xs] : xs.flatMap((x, i) => orders([...xs.slice(0, i), ...xs.slice(i + 1)]).map(o => [x, ...o]));
    for (const make of [columns, nested]) {
        const ids = Object.keys(make().wins);
        for (const off of orders(ids)) for (const on of [off, off.slice().reverse(), ids]) {
            const k = make(), before = k.layout();
            off.forEach(id => k.press(id, "Toggle"));
            on.forEach(id => k.press(id, "Toggle"));
            assert.deepEqual(k.layout(), before, `float ${off}, tile ${on}`);
        }
    }
});

test("a floated window's place moves along with its neighbour", () => {
    const k = stack(); // A | (B / C)
    k.press("C", "Toggle");
    same(k, { A: [0, 0, 600, 600], B: [600, 0, 600, 600], C: [10, 10, 300, 200] });
    k.press("B", "MoveLeft"); // looks like two columns, so it acts like two columns
    same(k, { B: [0, 0, 600, 600], A: [600, 0, 600, 600], C: [10, 10, 300, 200] });
    k.press("C", "Toggle");
    same(k, { B: [0, 0, 600, 300], C: [0, 300, 600, 300], A: [600, 0, 600, 600] });
});

test("tiles around a floated window behave as if it wasn't there", () => {
    let k = columns(); // A | B | C
    k.press("B", "Toggle");
    k.press("A", "MoveRight"); // two left: they swap
    same(k, { C: [0, 0, 600, 600], A: [600, 0, 600, 600], B: [10, 10, 300, 200] });
    k.resize("C", { width: 800 });
    same(k, { C: [0, 0, 800, 600], A: [800, 0, 400, 600], B: [10, 10, 300, 200] });

    for (const [away, one, other] of [["C", "A", "B"], ["A", "B", "C"]]) { // swapping leaves the outer place alone
        k = columns();
        k.press(away, "Toggle");
        k.press(one, "MoveRight");
        k.press(away, "Toggle");
        const order = Object.keys(k.wins).sort((a, b) => k.rect(a)[0] - k.rect(b)[0]);
        assert.deepEqual(order, away === "C" ? [other, one, away] : [away, other, one]);
    }

    k = stack(); // A | (B / C)
    k.resize("B", { height: 200 });
    k.press("A", "Toggle");
    const nudged = k.layout();
    k.drag("C", 900, 590); // to its own bottom side
    same(k, nudged);
    k = columns();
    k.resize("A", { width: 700 });
    k.press("B", "Toggle");
    const beside = k.layout();
    k.drag("A", k.rect("C")[0] + 10, 300); // to where it is already, next to C
    same(k, beside);

    k = start();
    k.open("A", "B");
    k.press("B", "Toggle");
    k.close("A");
    k.open("C");
    k.press("B", "Toggle"); // the whole screen is wide, so they go side by side
    assert.deepEqual([k.rect("B")[3], k.rect("C")[3]], [600, 600]);

    k = stack(); // A | (B / C)
    k.press("C", "Toggle");
    k.open("D");
    k.drag("D", 900, 595); // the bottom of the screen, not of a column that isn't there
    same(k, { A: [0, 0, 600, 300], B: [600, 0, 600, 300], D: [0, 300, 1200, 300], C: [10, 10, 300, 200] });

    k = stack();
    k.press("C", "Toggle");
    k.press("B", "Orientation");
    same(k, { A: [0, 0, 1200, 300], B: [0, 300, 1200, 300], C: [10, 10, 300, 200] });
});

test("a place is given up when the window closes or is tiled elsewhere", () => {
    const k = start({ screens: 2 });
    k.open("A", "B", "C");
    k.press("B", "Toggle");
    k.close("B");
    k.press("C", "MoveUp");
    same(k, { C: [0, 0, 1200, 300], A: [0, 300, 1200, 300] });
    k.press("C", "Toggle");
    k.wins.C.moveTo(k.workspace.screens[1]);
    k.press("C", "Toggle");
    same(k, { A: [0, 0, 1200, 600], C: [1200, 0, 1200, 600] });
    k.wins.C.moveTo(k.workspace.screens[0]); // like a new window, not back on top
    same(k, { A: [0, 0, 600, 600], C: [600, 0, 600, 600] });

    const m = columns();
    m.resize("A", { width: 600 });
    m.press("B", "Toggle");
    m.close("B");
    m.open("D");
    m.drag("D", 1198, 300);
    assert.equal(m.rect("D")[2], 400); // a third, not a quarter
});
