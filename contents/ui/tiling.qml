/*
 * SPDX-FileCopyrightText: paullill
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import QtQuick
import QtQuick.Window
import org.kde.kwin as K

// Runs code/main.js and gives it what a KWin script only gets from QML.
QtObject { // not an Item, or the outline would wait for the Item's window to show
    id: root

    property var stop: null

    Component.onCompleted: {
        const js = Qt.resolvedUrl("../code/main.js") + "?" + Date.now() + ".js"; // see main.qml
        const main = Qt.createQmlObject(`
            import QtQml
            import "${js}" as Main
            QtObject { function start(...args) { return Main.start(...args); } }`, root);
        stop = main.start(K.Workspace, K.Options, { readConfig, registerShortcut, callDBus, timer, outline: showOutline });
    }
    Component.onDestruction: if (stop) stop()

    function readConfig(key, value) { return KWin.readConfig(key, value); }

    function registerShortcut(name, text, sequence, fn) {
        shortcut.createObject(root, { name, text, sequence }).activated.connect(fn);
    }
    readonly property Component shortcut: K.ShortcutHandler {}

    function callDBus(service, path, dbusInterface, method, ...args) {
        const call = dbusCall.createObject(root, { service, path, dbusInterface, method, arguments: args });
        call.finished.connect(() => call.destroy());
        call.failed.connect(() => call.destroy());
        call.call();
    }
    readonly property Component dbusCall: K.DBusCall {}

    function timer(interval, fn) {
        const t = timerComponent.createObject(root, { interval });
        t.triggered.connect(fn);
        return { start: () => t.restart(), stop: () => t.stop() };
    }
    readonly property Component timerComponent: Timer {}

    function showOutline(rect) {
        if (rect) {
            outline.x = rect.x;
            outline.y = rect.y;
            outline.width = rect.width;
            outline.height = rect.height;
        }
        outline.visible = !!rect;
    }
    readonly property Window outline: Window {
        flags: Qt.FramelessWindowHint | Qt.BypassWindowManagerHint | Qt.WindowTransparentForInput
        color: "transparent"
        visible: false
        property bool __kwin_outline: true // or KWin makes it grow in like an app window

        Rectangle {
            anchors.fill: parent
            color: "transparent"
            border { color: "#3daee9"; width: 3 } // Breeze blue
            radius: 6
        }
    }
}
