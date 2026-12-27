// A minimal stand-in for KWin's scripting API, just enough to run main.js in Node.
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const SOURCE = fs.readFileSync(path.join(__dirname, "../contents/code/main.js"), "utf8");

function signal() {
    const fns = [];
    return {
        connect: f => fns.push(f),
        disconnect: f => fns.splice(fns.indexOf(f), 1),
        emit: (...a) => fns.slice().forEach(f => f(...a)),
        count: () => fns.length
    };
}
const inside = (r, p) => p.x >= r.x && p.x < r.x + r.width && p.y >= r.y && p.y < r.y + r.height;

// Screens are 1200x600, side by side. Gaps are 0 unless configured.
function start(opts = {}) {
    const config = Object.assign({ InnerGap: 0, OuterGap: 0 }, opts.config);
    const screens = Array.from({ length: opts.screens || 1 }, (_, i) =>
        ({ name: "S" + i, geometry: { x: i * 1200, y: 0, width: 1200, height: 600 } }));
    const desktop = { id: "d1" }, desktop2 = { id: "d2" };
    const desktopOn = new Map(); // per monitor, when it isn't the first desktop
    const saved = {}; // what the settings dialog wrote; KWin doesn't see it until it reconfigures
    const shortcuts = {}, timers = new Set(), wins = {};
    const options = { electricBorderTiling: true, electricBorderMaximize: true, configChanged: signal() };

    const workspace = {
        screens, desktops: [desktop, desktop2], currentDesktop: desktop, activeScreen: screens[0],
        activeWindow: null, cursorPos: { x: 0, y: 0 },
        panelHeight: 0, screensChanged: signal(), currentDesktopChanged: signal(), windowAdded: signal(), windowRemoved: signal(), windowActivated: signal(),
        clientArea: (_, out) => Object.assign({}, out.geometry, { height: 600 - workspace.panelHeight }),
        currentDesktopForScreen: out => desktopOn.get(out) || desktop,
        slow: false, // an app that hasn't redrawn yet: the window arrives later
        sendClientToScreen: (w, out) => { if (!workspace.slow) w.moveTo(out); }
    };
    Object.defineProperty(workspace, "stackingOrder", { get: () => Object.values(wins) });

    const shown = { outline: null };
    const script = vm.runInNewContext(SOURCE + "\n;({ start })", {});
    const stop = script.start(workspace, options, {
        readConfig: (k, d) => (k in config ? config[k] : d),
        registerShortcut: (name, text, keys, fn) => { shortcuts[name.replace("StellarTiling", "")] = fn; },
        callDBus: (...call) => {
            if (call.join(" ") !== "org.kde.KWin /KWin org.kde.KWin reconfigure") return;
            Object.assign(config, saved);
            options.configChanged.emit();
        },
        timer(ms, fn) {
            const t = { timeout: { emit: fn }, start: () => timers.add(t), stop: () => timers.delete(t) };
            return t;
        },
        outline: r => { shown.outline = r && [r.x, r.y, r.width, r.height]; }
    });

    function focus(id) { workspace.activeWindow = wins[id]; workspace.windowActivated.emit(wins[id]); }

    // Opens a window. KWin focuses it before announcing it.
    function open(...ids) {
        for (const id of ids) {
            const w = {
                internalId: id, normalWindow: true, resizeable: true, moveable: true, maximizable: true,
                desktops: [desktop], output: workspace.activeScreen, resourceClass: id, tile: null, move: false, keepAbove: false, maximizeMode: 0, caption: id, resize: false,
                minimized: false, fullScreen: false,
                frameGeometry: { x: 10, y: 10, width: 300, height: 200 },
                setMaximize(v, h) {
                    const mode = (v ? 1 : 0) + (h ? 2 : 0);
                    if (mode === w.maximizeMode) return;
                    w.maximizeMode = mode;
                    if (mode) w.frameGeometry = Object.assign({}, w.output.geometry);
                    w.maximizedChanged.emit();
                },
                moveTo(out) { // KWin also puts the window on the desktop that monitor shows
                    if (w.output === out) return;
                    if (w.tile && w.desktops[0] !== workspace.currentDesktopForScreen(out)) return; // can't snap on another desktop
                    w.output = out;
                    w.desktops = [workspace.currentDesktopForScreen(out)];
                    w.outputChanged.emit();
                }
            };
            for (const s of ["minimizedChanged", "fullScreenChanged", "desktopsChanged", "outputChanged",
                "requestedTileChanged", "maximizedChanged", "frameGeometryChanged", "frameGeometryAboutToChange", "interactiveMoveResizeStarted", "interactiveMoveResizeStepped", "interactiveMoveResizeFinished"]) w[s] = signal();
            if (/^terminal/.test(id)) { // its size is rounded, and KWin only moves it at once if it needn't change size
                let now = w.frameGeometry;
                const fit = v => Math.floor(v / 16) * 16;
                Object.defineProperty(w, "frameGeometry", {
                    get: () => now,
                    set(r) {
                        if (r.width === now.width && r.height === now.height) now = r;
                        else w.redraw = () => { delete w.redraw; now = { x: r.x, y: r.y, width: fit(r.width), height: fit(r.height) }; };
                    }
                });
            }
            wins[id] = w;
            focus(id);
            workspace.windowAdded.emit(w);
        }
    }
    function close(id) { const w = wins[id]; delete wins[id]; w.deleted = true; workspace.windowRemoved.emit(w); }
    function set(id, prop, value) { wins[id][prop] = value; wins[id][prop + "Changed"].emit(); }
    // Our own shortcuts by name; MoveLeft and so on are Plasma's Meta+arrows.
    function press(id, ...names) {
        focus(id);
        names.forEach(n => n.startsWith("Move") ? snap(id, n.slice(4).toLowerCase()) : shortcuts[n]());
    }

    // Plasma's own Meta+arrow: put the focused window on half the screen.
    function snap(id, dir) {
        focus(id);
        const w = wins[id], o = w.output.geometry;
        if (w.fullScreen) return;
        const r = { left: [0, 0, 0.5, 1], right: [0.5, 0, 0.5, 1], up: [0, 0, 1, 0.5], down: [0, 0.5, 1, 0.5] }[dir];
        w.tile = { relativeGeometry: { x: r[0], y: r[1], width: r[2], height: r[3] } };
        w.frameGeometry = { x: o.x + r[0] * 1200, y: r[1] * 600, width: r[2] * 1200, height: r[3] * 600 };
        w.requestedTileChanged.emit();
    }

    // Grab a window `dx` from its left side and hold it with the cursor at (x, y). On every step KWin puts it
    // back under the cursor, at the same relative place if its size has changed.
    function grab(id, x, y, dx = 5) {
        const w = wins[id], start = w.frameGeometry;
        workspace.cursorPos = { x: start.x + dx, y: start.y + 5 };
        w.move = true;
        w.interactiveMoveResizeStarted.emit();
        const held = {
            sweep(x, y) { // without stopping there
                workspace.cursorPos = { x, y };
                w.frameGeometryAboutToChange.emit();
                const { width, height } = w.frameGeometry;
                w.frameGeometry = {
                    x: Math.round(x - dx / start.width * width), y: Math.round(y - 5 / start.height * height), width, height
                };
                w.frameGeometryChanged.emit();
                w.interactiveMoveResizeStepped.emit(w.frameGeometry);
            },
            over(x, y) {
                held.sweep(x, y);
                tick();
            },
            drop() { // KWin gives the window to the monitor its centre is on
                const g = w.frameGeometry, centre = { x: g.x + g.width / 2, y: 300 };
                w.move = false;
                w.moveTo(screens.find(s => inside(s.geometry, centre)) || w.output);
                w.interactiveMoveResizeFinished.emit();
            },
            cancel() { // KWin asks for the old geometry, but a resize only happens once the app has redrawn
                const g = w.frameGeometry;
                w.move = false;
                w.frameGeometryAboutToChange.emit();
                w.interactiveMoveResizeFinished.emit();
                if (w.frameGeometry === g) w.frameGeometry = start;
            }
        };
        held.over(x, y);
        return held;
    }
    function drag(id, x, y) { grab(id, x, y).drop(); }
    function tick() {
        const due = Array.from(timers);
        timers.clear();
        due.forEach(t => t.timeout.emit());
    }
    // Drag a window's edge. The window itself only follows once the app has redrawn.
    function holdEdge(id) {
        const w = wins[id], start = w.frameGeometry;
        w.resize = true;
        w.interactiveMoveResizeStarted.emit();
        return {
            to(change) { w.interactiveMoveResizeStepped.emit(Object.assign({}, start, change)); },
            drop() { w.resize = false; w.interactiveMoveResizeFinished.emit(); },
            cancel() { w.resize = false; w.frameGeometryAboutToChange.emit(); w.interactiveMoveResizeFinished.emit(); }
        };
    }
    function resize(id, change) { const e = holdEdge(id); e.to(change); e.drop(); }

    // A panel along the bottom of every monitor; 0 removes it.
    const panel = { dock: true, internalId: "panel", frameGeometryChanged: signal() };
    function setPanel(height) {
        const before = workspace.panelHeight;
        workspace.panelHeight = height;
        if (!before) workspace.windowAdded.emit(panel);
        else if (!height) workspace.windowRemoved.emit(panel);
        else panel.frameGeometryChanged.emit();
        tick();
    }

    // Take the second monitor away and bring it back. KWin then returns only some of the windows itself.
    let unplugged = [];
    function unplug() {
        const out = screens.pop();
        unplugged = Object.values(wins).filter(w => w.output === out);
        unplugged.forEach(w => w.moveTo(screens[0]));
        workspace.screensChanged.emit();
        return function replug() {
            screens.push(out);
            unplugged.slice(0, 1).forEach(w => { if (!w.deleted) w.moveTo(out); });
            workspace.screensChanged.emit();
        };
    }
    const rect = id => { const g = wins[id].frameGeometry; return [g.x, g.y, g.width, g.height]; };
    // { A: [x, y, width, height], ... }
    const layout = () => Object.fromEntries(Object.keys(wins).sort().map(id => [id, rect(id)]));

    return { workspace, options, shown, stop, wins, saved, desktopOn, desktop2, focus, snap, tick, holdEdge, setPanel, unplug, open, close, set, press, grab, drag, resize, rect, layout };
}

module.exports = { start };
