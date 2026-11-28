#!/bin/sh
set -eu
extension_dir=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
for file in "$extension_dir"/*.js "$extension_dir"/tests/*.js "$extension_dir"/indicators/*.js "$extension_dir"/indicators/preferences/*.js "$extension_dir"/indicators/tools/*.js; do
    node --check "$file"
done
glib-compile-schemas --strict --dry-run "$extension_dir/schemas"
msgfmt --check "$extension_dir/po/zh_CN.po" -o /dev/null
GSETTINGS_BACKEND=memory gjs -m "$extension_dir/tests/settings-checks.js" "$extension_dir"
python3 -c 'import ast, pathlib, sys; ast.parse(pathlib.Path(sys.argv[1]).read_text())' "$extension_dir/tests/run-integration.py"
