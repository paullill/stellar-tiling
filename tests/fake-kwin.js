// A minimal stand-in for KWin's scripting API, just enough to run main.js in Node.
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const SOURCE = fs.readFileSync(path.join(__dirname, "../contents/code/main.js"), "utf8");

function signal() {
    const fns = [];
    return { connect: f => fns.push(f), emit: (...a) => fns.forEach(f => f(...a)) };
}
const inside = (r, p) => p.x >= r.x && p.x < r.x + r.width && p.y >= r.y && p.y < r.y + r.height;

// Screens are 1200x600, side by side. Gaps are 0 unless configured.
function start(opts = {}) {
    const config = Object.assign({ InnerGap: 0, OuterGap: 0, TileByDefault: true }, opts.config);
    const screens = Array.from({ length: opts.screens || 1 }, (_, i) =>
        ({ name: "S" + i, geometry: { x: i * 1200, y: 0, width: 1200, height: 600 } }));
    const desktop = { id: "d1" };
    const shortcuts = {}, timers = [], wins = {};

    const workspace = {
        screens, desktops: [desktop], currentDesktop: desktop, activeScreen: screens[0],
        activeWindow: null, cursorPos: { x: 0, y: 0 }, outline: null,
        windowAdded: signal(), windowRemoved: signal(), windowActivated: signal(),
        windowList: () => Object.values(wins),
        clientArea: (_, out) => out.geometry,
        sendClientToScreen: (w, out) => w.moveTo(out),
        showOutline: r => { workspace.outline = { x: r.x, y: r.y, width: r.width, height: r.height }; },
        hideOutline: () => { workspace.outline = null; }
    };
    Object.defineProperty(workspace, "stackingOrder", { get: () => Object.values(wins) });

    vm.runInNewContext(SOURCE, {
        workspace,
        readConfig: (k, d) => (k in config ? config[k] : d),
        registerShortcut: (name, text, keys, fn) => { shortcuts[name.replace("CosmicTiling", "")] = fn; },
        callDBus: () => {},
        QTimer: function () { this.timeout = signal(); this.start = () => timers.push(this); this.stop = () => {}; }
    });

    function focus(id) { workspace.activeWindow = wins[id]; workspace.windowActivated.emit(wins[id]); }

    // Opens a window. KWin focuses it before announcing it.
    function open(...ids) {
        for (const id of ids) {
            const w = {
                internalId: id, normalWindow: true, resizeable: true, moveable: true, maximizable: true,
                desktops: [desktop], output: workspace.activeScreen, resourceClass: id, tile: null, resize: false,
                minimized: false, fullScreen: false,
                frameGeometry: { x: 10, y: 10, width: 300, height: 200 },
                setMaximize: () => {},
                moveTo(out) { if (w.output !== out) { w.output = out; w.outputChanged.emit(); } }
            };
            for (const s of ["minimizedChanged", "fullScreenChanged", "desktopsChanged", "outputChanged",
                "interactiveMoveResizeStarted", "interactiveMoveResizeStepped", "interactiveMoveResizeFinished"]) w[s] = signal();
            wins[id] = w;
            focus(id);
            workspace.windowAdded.emit(w);
        }
    }
    function close(id) { const w = wins[id]; delete wins[id]; w.deleted = true; workspace.windowRemoved.emit(w); }
    function set(id, prop, value) { wins[id][prop] = value; wins[id][prop + "Changed"].emit(); }
    function press(id, ...names) { focus(id); names.forEach(n => shortcuts[n]()); }

    // Grab a window `dx` from its left side and move the cursor to (x, y). KWin hides the outline
    // after every step, and on release gives the window to the monitor its centre is on.
    function grab(id, x, y, dx = 5) {
        const w = wins[id], start = w.frameGeometry;
        w.interactiveMoveResizeStarted.emit();
        workspace.cursorPos = { x, y };
        w.frameGeometry = Object.assign({}, start, { x: x - dx, y: y - 5 });
        w.interactiveMoveResizeStepped.emit(w.frameGeometry);
        workspace.outline = null;
        timers.splice(0).forEach(t => t.timeout.emit());
        return {
            drop() {
                workspace.outline = null;
                const g = w.frameGeometry, centre = { x: g.x + g.width / 2, y: 300 };
                w.moveTo(screens.find(s => inside(s.geometry, centre)) || w.output);
                w.interactiveMoveResizeFinished.emit();
            },
            cancel() { workspace.outline = null; w.frameGeometry = start; w.interactiveMoveResizeFinished.emit(); }
        };
    }
    function drag(id, x, y) { grab(id, x, y).drop(); }
    function resize(id, change) {
        const w = wins[id];
        w.resize = true;
        w.interactiveMoveResizeStarted.emit();
        w.resize = false;
        w.frameGeometry = Object.assign({}, w.frameGeometry, change);
        w.interactiveMoveResizeFinished.emit();
    }
    const rect = id => { const g = wins[id].frameGeometry; return [g.x, g.y, g.width, g.height]; };
    // { A: [x, y, width, height], ... }
    const layout = () => Object.fromEntries(Object.keys(wins).sort().map(id => [id, rect(id)]));

    return { workspace, wins, open, close, set, press, grab, drag, resize, rect, layout };
}

module.exports = { start };
