#!/bin/sh
# Puts Stellar Tiling's focus actions on Meta+Alt+arrows, which Plasma uses for its own.
# The script must be enabled. Run with "undo" to give the keys back to Plasma.

assign() { # unique name, text, number of keys, key
    busctl --user call org.kde.kglobalaccel /kglobalaccel org.kde.KGlobalAccel setForeignShortcut \
        asai 4 kwin "$1" KWin "$2" "$3" $4 >/dev/null
}

for entry in "Left:to the Left:left:419430418" "Up:Above:up:419430419" "Right:to the Right:right:419430420" "Down:Below:down:419430421"; do
    IFS=: read -r name plasma ours key <<EOF
$entry
EOF
    if [ "$1" = undo ]; then
        assign "StellarTilingFocusWindow$name" "Stellar Tiling: Focus window $ours" 0
        assign "Switch Window $name" "Switch to Window $plasma" 1 "$key"
    else
        assign "Switch Window $name" "Switch to Window $plasma" 0
        assign "StellarTilingFocusWindow$name" "Stellar Tiling: Focus window $ours" 1 "$key"
    fi || exit 1
done
echo "Meta+Alt+arrows now belong to $([ "$1" = undo ] && echo Plasma || echo "Stellar Tiling")."
