/*
 * SPDX-FileCopyrightText: paullill
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import QtQuick

// KWin caches QML and JavaScript files until you log out. A new address each time makes
// disabling and enabling the script enough to load an updated version.
Loader {
    readonly property string version: "?" + Date.now()
    source: Qt.resolvedUrl("tiling.qml") + version
}
