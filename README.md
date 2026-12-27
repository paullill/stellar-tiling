# Stellar Tiling

A COSMIC-inspired automatic tiling script for **KDE Plasma 6 / KWin 6**. New windows tile themselves, and you put them in the order you want by keyboard or by dragging, following the same rules as COSMIC. Tiling is controlled separately on each virtual-desktop-and-monitor workspace.

The goal is to bring a lightweight, keyboard-friendly auto-tiling workflow to KDE without replacing KWin or installing a separate window manager.

> **This is pure AI slop.** Everything added on top of the original script was written by Claude: the code, the tests and this README. paullill said what it should do and tried it out. It works, but judge it accordingly.
>
> Stellar Tiling is based on [Cosmic-style Tiling](https://github.com/cyb3rl00m/cosmic-style-tiling) by cyb3rl00m. It replaces the two-way splits with COSMIC's rows, columns and window ordering, and installs separately.
>
> This is an independent community project inspired by the tiling workflow in the COSMIC desktop. It is not affiliated with or endorsed by System76 or the COSMIC project.

## Features

- **Automatic tiling:** a new window splits the focused tile along its longer side.
- **Rows and columns of any length:** three windows side by side are three equal columns, and stay in proportion when one is added or closed.
- **Move windows anywhere:** by keyboard, step a window along its row, out into its own column, or into a neighbouring group.
- **Drag and drop with a live preview:** drop on a tile's side, between tiles, along a screen edge, or on a tile's middle to swap. The other windows make room as you drag, and an outline marks where the window will land.
- **Windows keep their place:** minimised, floated and fullscreen windows come back where they were. So does the whole layout when you turn tiling off and on, or unplug a monitor and plug it back in.
- **Floating windows stay on top** of the tiles.
- **Per-workspace toggle:** tiling can be turned on or off independently for each virtual desktop and monitor.
- **Resize to rebalance:** resize a tiled window and its neighbour follows as you drag.
- **Directional keyboard control:** focus or move windows in the four cardinal directions.
- **Floating windows:** temporarily exclude the active window from tiling, or exclude applications by window class.
- **Configurable spacing:** set the gap between tiles and the gap around the usable screen area.
- **Multi-monitor aware:** the layout and enabled/disabled state are tracked separately for each monitor and virtual desktop.

## Compatibility

- **Desktop:** KDE Plasma 6.
- **Window manager:** KWin 6, using the Plasma 6 KWin JavaScript scripting API.
- **Distributions:** not tied to CachyOS; it should be usable on Linux distributions that provide KDE Plasma 6 with KWin.
- **Plasma 5:** not supported.
- **Wayland:** tested with KWin 6.8, with one and two monitors, different monitor sizes and scaling, and shared or separate virtual desktops per monitor.
- **X11 session:** the main features were tested with KWin 6.7 on one monitor. The outline is drawn behind the dragged window there.

There are no additional application-level runtime dependencies. For command-line installation, `kpackagetool6` must be available; alternatively, use the KWin Scripts page in System Settings.

## Installation

### Install from a Git clone

```bash
git clone https://github.com/paullill/stellar-tiling.git
cd stellar-tiling
kpackagetool6 --type=KWin/Script --install .
```

Then enable the script:

1. Open **System Settings**.
2. Go to **Window Management → KWin Scripts**.
3. Find **Stellar Tiling** and enable its checkbox.
4. Click **Apply**.

The script is installed for your user account. KWin script packages are stored under `~/.local/share/kwin/scripts/`.

### Update

From the repository directory, run:

```bash
kpackagetool6 --type=KWin/Script --upgrade .
```

KWin keeps running the old version until the script is reloaded. In **System Settings → Window Management → KWin Scripts**, disable it and click **Apply**, then enable it and click **Apply** again. Logging out and back in also works.

### Uninstall

Disable the script in **System Settings → Window Management → KWin Scripts**, then run:

```bash
kpackagetool6 --type=KWin/Script --remove stellartiling
```

### Separate virtual desktops per monitor: take over `Meta+Alt+arrows`

Plasma's own `Meta+Alt+arrows` look for the same desktop number on every monitor. If your monitors show different desktops, they skip the windows you see on the other monitor, or jump to hidden ones. Stellar Tiling has its own version that uses the desktop each monitor is showing. With the script enabled, give it the keys once:

```bash
./focus-shortcuts.sh
```

`./focus-shortcuts.sh undo` gives them back to Plasma. You can also do it by hand in **System Settings → Keyboard → Shortcuts → Window Management**: the actions are called **Stellar Tiling: Focus window left / right / up / down**.

### Optional: use COSMIC's shortcuts

Everything works with Plasma's own shortcuts: `Meta+arrows` move a tile and `Meta+Alt+arrows` change focus. In COSMIC, `Meta+arrows` change focus and `Meta+Shift+arrows` move. To get that instead, reassign them:

1. Open **System Settings → Keyboard → Shortcuts** and select **Window Management** (KWin).
2. For each action below, set the shortcut again and choose to reassign it when Plasma reports the conflict.

| Shortcut | Plasma's action | Reassign to |
| --- | --- | --- |
| `Meta+←` / `→` / `↑` / `↓` | Quick Tile Window | Stellar Tiling: Focus window left / right / up / down |
| `Meta+Shift+←` / `→` | Move Window to Previous / Next Screen | Stellar Tiling: Move window left / right |

## How to use

Tiling is **on by default** on every monitor and virtual desktop. Press `Meta+Y` to float the active window, or `Meta+Shift+Y` to turn tiling off for the current desktop on the active monitor. Press the same keys again to go back.

### Default keyboard shortcuts

| Action | Shortcut | COSMIC's shortcut | Behaviour |
| --- | --- | --- | --- |
| Float or tile a window | `Meta+Y` | | Take the active window out of tiling, or put it back in its place. |
| Toggle workspace tiling | `Meta+Shift+Y` | | Turn tiling on or off for the current desktop on the active monitor. |
| Toggle split orientation | `Meta+O` | `Meta+O` | Turn the focused window's row into a column, or back. |
| Move a tile | `Meta+arrows` | `Meta+Shift+arrows` (*) | Move the focused window one step in that direction (see below). At the edge of the layout it goes to the next monitor. |
| Change focus | `Meta+Alt+arrows` | `Meta+arrows` (*) | Focus the closest window in that direction. Plasma's own action, or ours if you ran `focus-shortcuts.sh`. |

(*) Used by Plasma for something else until you reassign it (see above). `Meta+Shift+↑` / `↓` work right away. Floating windows still snap to half the screen with `Meta+arrows`.

`Meta` is the Super/Windows key on most keyboards.

### Moving windows by keyboard

```text
┌───┬───┐  C right  ┌───┬─┬─┐  C left ×2  ┌──┬──┬──┐
│   │ B │  ──────►  │   │ │ │  ─────────► │  │  │  │
│ A ├───┤           │ A │B│C│             │A │C │B │
│   │ C │           │   │ │ │             │  │  │  │
└───┴───┘           └───┴─┴─┘             └──┴──┴──┘
```

- Moving **out of** a row or column gives the window its own space beside it.
- With **two** tiles, the window swaps with the other one, or moves into it if it is a row or column itself.
- With **three or more**, the window pairs up with its neighbour. Move again to step past it.

### Mouse interaction

Drag a tiled window (by its title bar, or anywhere with `Meta` held). Pause for a moment and the other windows move to where they will be when you let go, with a blue outline where yours will land:

- **On a tile's side:** share that tile, on that side.
- **Close to a tile's side** (within 32 px)**:** go between the two tiles there, or along the whole edge of the screen if there is nothing beyond.
- **On a tile's middle:** swap the two windows.
- **Back on its own tile, or `Esc`:** nothing changes.

To resize, drag a tiled window's edge. The neighbour follows, other tiles keep their size, and `Esc` undoes it. To resize with the keyboard, give Plasma's own **Resize Window** action a shortcut.

Dropping on another monitor works the same way; the one under the cursor counts.

## Configuration

Open **System Settings → Window Management → KWin Scripts**, select **Stellar Tiling**, and open its configuration button.

| Setting | Default | Description |
| --- | ---: | --- |
| Gap between windows (`InnerGap`) | `8 px` | Space between neighbouring tiles. |
| Gap around screen edges (`OuterGap`) | `8 px` | Space between the outer edge of the tiling area and the usable screen area. |
| Turn tiling on for new workspaces (`TileByDefault`) | On | If unticked, workspaces you have not used yet start floating until you press `Meta+Shift+Y`. Workspaces already in use stay as they are. |
| Always float these apps (`FloatClasses`) | Empty | Comma-separated, case-insensitive window classes that should never be tiled. Add part of a title after a colon to float only some of an app's windows. |

The graphical controls allow gaps from 0 to 64 pixels. Changes apply when you click **OK** or leave the settings window.

### Excluding an application from tiling

1. Open the application's window.
2. Right-click its title bar and choose **More Actions → Configure Special Window Settings**.
3. Use **Detect Window Properties** to identify the window class.
4. Add that class to **Always float these apps**, separating multiple entries with commas.

For example:

```text
steam, org.kde.kcalc, thunderbird:write
```

`steam` floats every Steam window; `thunderbird:write` only Thunderbird windows with "write" in the title. The class has to match exactly, the title only in part.

## How it works

The script keeps a tree for each pair of virtual desktop and monitor. A leaf is a window; a group is a row or column of two or more leaves or groups, each with a share of its length. Shares let the layout keep its proportions when the screen changes or a window is resized, added or removed. Keyboard moves follow the rules in COSMIC's own compositor ([`tiling/mod.rs`](https://github.com/pop-os/cosmic-comp/blob/master/src/shell/layout/tiling/mod.rs)).

A new window splits the focused tile in half. If the focused window isn't tiled, it splits the last focused tile, and otherwise the largest one.

The script deliberately leaves several window types floating, including dialogs, transient windows, splash screens, utility windows, popups, special windows, non-resizable/non-movable windows, skip-taskbar windows, and fixed-size windows. Windows on all virtual desktops or on more than one desktop are also not placed in a tiling tree.

## Repository layout

```text
stellar-tiling/
├── LICENSE
├── README.md
├── metadata.json
├── contents/
│   ├── code/main.js     the tiling itself
│   ├── config/main.xml
│   └── ui/
│       ├── config.ui    settings dialog
│       ├── main.qml     loads tiling.qml
│       └── tiling.qml   runs main.js and draws the outline
├── docs/            design notes
├── focus-shortcuts.sh
└── tests/           run with `node --test`; no dependencies
```

This repository root is also the KWin package root, so the install command can be run directly from the cloned repository directory.

## Known limitations

- No tabbed window stacks: KWin scripts can't create them. Dropping on a tile's middle swaps instead.
- No moving of whole groups, keyboard resize mode or layout presets.
- Layouts are not remembered across logout, or when the script is reloaded.
- An app that refuses to get as small as its tile overlaps its neighbour.
- KDE Activities are not supported: windows on another activity still take up their tiles.

## License

Copyright (C) paullill. Based on [Cosmic-style Tiling 1.0](https://github.com/cyb3rl00m/cosmic-style-tiling), copyright (C) cyb3rl00m.

Licensed under **GNU General Public License v3.0 or later**. See [LICENSE](LICENSE) for the full license text.
