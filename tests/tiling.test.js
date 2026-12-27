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
    k.press("C", "Float");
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

test("while dragging, the other windows already make room", () => {
    for (const [x, y] of [[300, 300], [100, 300], [300, 595], [1195, 450], [5, 300], [900, 5], [595, 300], [900, 100]]) {
        const k = stack();
        const g = k.grab("C", x, y);
        const during = others(k, "C"), [left, top, width, height] = k.rect("C");
        assert.ok(x >= left && x < left + width && y >= top && y < top + height); // stays in the user's hand
        g.drop();
        assert.deepEqual(during, others(k, "C"), `at ${x},${y}`);
        assert.deepEqual([width, height], k.rect("C").slice(2), `at ${x},${y}`); // and has its new size
    }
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

test("the dragged window goes back to its size where it can't be tiled", () => {
    const k = start({ screens: 2 });
    k.open("A", "B");
    k.workspace.activeScreen = k.workspace.screens[1];
    const g = k.grab("B", 300, 100);
    assert.deepEqual(k.rect("B").slice(2), [1200, 300]);
    g.over(1800, 300); // an empty monitor: it would fill it
    assert.deepEqual(k.rect("B").slice(2), [1200, 600]);
    k.press("B", "Toggle"); // now nothing is tiled there
    g.over(1900, 300);
    assert.deepEqual(k.rect("B").slice(2), [600, 600]);
    g.over(300, 100);
    g.sweep(1900, 300); // let go before the preview catches up
    g.drop();
    assert.deepEqual(k.rect("B").slice(2), [600, 600]);
});

test("a window dragged in from an untiled monitor remembers its floating size", () => {
    const k = start({ screens: 2 });
    k.open("A");
    k.workspace.activeScreen = k.workspace.screens[1];
    k.press("A", "Toggle");
    k.open("B"); // floats, 300x200
    k.drag("B", 900, 300);
    assert.deepEqual(k.rect("B"), [600, 0, 600, 600]);
    k.press("B", "Float");
    assert.deepEqual(k.rect("B").slice(2), [300, 200]);
});

test("Esc after the dragged window was resized", () => {
    const k = stack();
    const g = k.grab("C", 1195, 450);
    assert.deepEqual(k.rect("C").slice(2), [400, 600]);
    g.cancel();
    same(k, STACK);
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
    k.press("A", "Float");
    k.grab("A", 300, 300);
    assert.deepEqual(snapping(), [true, false]); // floating windows still snap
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

test("a drop beats the window's old place on that monitor", () => {
    const k = start({ screens: 2 });
    k.open("A", "B", "C");
    k.workspace.activeScreen = k.workspace.screens[1];
    k.press("A", "Toggle"); // second monitor floats
    k.drag("A", 1500, 300);
    same(k, { A: [1495, 295, 600, 600], B: [0, 0, 1200, 300], C: [0, 300, 1200, 300] });
    k.drag("A", 1195, 450);
    same(k, { A: [600, 0, 600, 600], B: [0, 0, 600, 300], C: [0, 300, 600, 300] });
});

test("a floating window is not tiled by dragging it", () => {
    const k = stack();
    k.press("C", "Float");
    const g = k.grab("C", 300, 300);
    assert.deepEqual(others(k, "C"), { A: [0, 0, 600, 600], B: [600, 0, 600, 600] });
    g.drop();
    same(k, { A: [0, 0, 600, 600], B: [600, 0, 600, 600], C: [295, 295, 300, 200] });
});

test("floating a window or turning tiling off while dragging it", () => {
    for (const name of ["Float", "Toggle"]) {
        const k = start();
        k.open("A", "B");
        const g = k.grab("B", 300, 300);
        k.press("B", name);
        g.drop();
        assert.deepEqual(k.rect("B"), [295, 295, 600, 600], name); // stays where it was let go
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
    k.press("B", "Float");
    assert.deepEqual(k.rect("B"), [10, 10, 300, 200]);
    k.press("B", "Float");
    same(k, STACK);
});

test("floating a window keeps it on its current monitor", () => {
    const k = start({ screens: 2 });
    k.open("A");
    k.press("A", "MoveRight", "Float");
    assert.deepEqual(k.rect("A"), [1200, 0, 300, 200]);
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

test("turning tiling off and on again tiles every window", () => {
    const k = stack();
    k.press("A", "Toggle");
    assert.deepEqual(k.rect("A"), [10, 10, 300, 200]);
    k.press("A", "Toggle");
    const area = Object.values(k.layout()).reduce((n, r) => n + r[2] * r[3], 0);
    assert.equal(area, 1200 * 600);
});
