#!/bin/sh
set -eu
extension_dir=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
for file in "$extension_dir"/*.js "$extension_dir"/tests/*.js "$extension_dir"/indicators/*.js "$extension_dir"/indicators/preferences/*.js "$extension_dir"/indicators/tools/*.js; do
    node --check "$file"
done
schema_dir=$(mktemp -d)
trap 'rm -rf -- "$schema_dir"' EXIT HUP INT TERM
cp "$extension_dir"/schemas/*.xml "$schema_dir/"
glib-compile-schemas --strict "$schema_dir"
msgfmt --check "$extension_dir/po/zh_CN.po" -o /dev/null
GSETTINGS_BACKEND=memory gjs -m "$extension_dir/tests/settings-checks.js" "$schema_dir"
python3 -c 'import ast, pathlib, sys; ast.parse(pathlib.Path(sys.argv[1]).read_text())' "$extension_dir/tests/run-integration.py"
