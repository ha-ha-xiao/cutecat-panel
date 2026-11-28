#!/bin/sh
set -eu
extension_dir=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
"$extension_dir/tests/check.sh"
glib-compile-schemas --strict "$extension_dir/schemas"
msgfmt --check "$extension_dir/po/zh_CN.po" -o "$extension_dir/locale/zh_CN/LC_MESSAGES/cutecat-panel.mo"
gnome-extensions pack "$extension_dir" --extra-source=Resources --extra-source=indicators \
    --extra-source=alignedMenu.js --extra-source=menuManager.js \
    --extra-source=folderOperations.js --extra-source=panelLayout.js --extra-source=settings.js \
    --extra-source=NOTICE --extra-source=README.md --extra-source=LICENSE \
    --out-dir="$(dirname -- "$extension_dir")" --force
