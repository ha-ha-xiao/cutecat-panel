#!/usr/bin/env python3
"""Exercise the extension in a disposable GNOME Shell 51, never the live desktop."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

source = Path(__file__).resolve().parents[1]
destination = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else Path.cwd() / 'integration-results'
destination.mkdir(parents=True, exist_ok=True)
for name in ['results.json', 'menu.png']:
    (destination / name).unlink(missing_ok=True)
with tempfile.TemporaryDirectory(prefix='cutecat-panel-test-') as temporary:
    root = Path(temporary)
    env = os.environ.copy()
    for name, directory in [('XDG_DATA_HOME', 'data'), ('XDG_CONFIG_HOME', 'config'),
                            ('XDG_CACHE_HOME', 'cache'), ('XDG_RUNTIME_DIR', 'runtime')]:
        path = root / directory
        path.mkdir(mode=0o700)
        env[name] = str(path)
    extension_root = root / 'data/gnome-shell/extensions'
    extension_root.mkdir(parents=True)
    # Avoid Shell's first-start extension update request delaying local tests.
    (extension_root.parent / 'update-check-51').touch()
    shutil.copytree(source, extension_root / 'cutecat-panel@extension', ignore=shutil.ignore_patterns('tests', 'po'))
    driver = extension_root / 'test@cutecat-panel'
    driver.mkdir()
    shutil.copy(source / 'tests/driver.js', driver / 'extension.js')
    shutil.copy(source / 'tests/layout-checks.js', driver / 'layout-checks.js')
    shutil.copy(source / 'tests/indicator-checks.js', driver / 'indicator-checks.js')
    shutil.copy(source / 'tests/legacy-checks.js', driver / 'legacy-checks.js')
    shutil.copy(source / 'tests/text-alignment-checks.js', driver / 'text-alignment-checks.js')
    shutil.copy(source / 'tests/compact-checks.js', driver / 'compact-checks.js')
    (driver / 'metadata.json').write_text(json.dumps({
        'uuid': 'test@cutecat-panel', 'name': 'Disposable test driver',
        'description': 'Main menu integration tests', 'shell-version': ['51'],
    }))
    (root / 'folders').mkdir()
    bindir = root / 'bin'
    bindir.mkdir()
    for name in ['gnome-control-center', 'gnome-session-quit']:
        executable = bindir / name
        executable.write_text('#!/bin/sh\nprintf "%s %s\\n" "${0##*/}" "$*" >> "$CUTECAT_PANEL_TEST_COMMANDS"\n')
        executable.chmod(0o755)
    env.update({
        'GSETTINGS_BACKEND': 'keyfile', 'LIBGL_ALWAYS_SOFTWARE': '1',
        'GVFS_DISABLE_FUSE': '1', 'NO_AT_BRIDGE': '1', 'GTK_IM_MODULE': 'simple',
        'LC_ALL': 'zh_CN.UTF-8', 'LANGUAGE': 'zh_CN',
        'PATH': str(bindir) + os.pathsep + env['PATH'],
        'CUTECAT_PANEL_TEST_RESULT': str(destination / 'results.json'),
        'CUTECAT_PANEL_FONT_METRICS': str(destination / 'font-metrics.json'),
        'CUTECAT_PANEL_FONT_SCREENSHOT': str(destination / 'font-alignment.png'),
        'CUTECAT_PANEL_COMPACT_METRICS': str(destination / 'compact-metrics.json'),
        'CUTECAT_PANEL_TEST_SCREENSHOT': str(destination / 'menu.png'),
        'CUTECAT_PANEL_TEST_COMMANDS': str(root / 'commands.log'),
        'CUTECAT_PANEL_TEST_FOLDER': str(root / 'folders'),
        'CUTECAT_PANEL_LEGACY_SCRIPT': str(source / 'tests/legacy-tray-client.py'),
        'CUTECAT_PANEL_PREFS_TEST_SCRIPT': str(source / 'tests/prefs-smoke.js'),
        'WAYLAND_DISPLAY': 'cutecat-panel-test', 'GDK_BACKEND': 'wayland', 'GSK_RENDERER': 'cairo',
    })
    if env.get('CUTECAT_PANEL_TEST_LEGACY_ONLY'):
        env.pop('DISPLAY', None)
        env.pop('XAUTHORITY', None)
    for key, value in [('enabled-extensions', "['cutecat-panel@extension']"),
                       ('disable-user-extensions', 'false'), ('allow-extension-installation', 'true'),
                       ('welcome-dialog-last-shown-version', "'51.1'")]:
        subprocess.run(['gsettings', 'set', 'org.gnome.shell', key, value], env=env, check=True)
    initial_compact = env.get('CUTECAT_PANEL_TEST_COMPACT_STATE')
    if initial_compact in ('true', 'false'):
        subprocess.run(['gsettings', '--schemadir', str(source / 'schemas'), 'set',
                        'org.gnome.shell.extensions.cutecat-panel', 'compact-mode-enabled', initial_compact],
                       env=env, check=True)
    with (destination / 'shell.log').open('w') as log:
        try:
            completed = subprocess.run([
                'timeout', '--signal=TERM', '--kill-after=5s', '420s', 'dbus-run-session', '--',
                'gnome-shell', '--headless', *([] if env.get('CUTECAT_PANEL_TEST_LEGACY_ONLY') else ['--no-x11']), '--virtual-monitor=1280x800',
                '--wayland-display=cutecat-panel-test',
                '--automation-script=' + str(driver / 'extension.js'),
            ], env=env, stdout=log, stderr=subprocess.STDOUT, timeout=430)
        except subprocess.TimeoutExpired:
            sys.exit('Headless Shell timed out; see shell.log')
    result_file = destination / 'results.json'
    if not result_file.exists():
        sys.exit(f'Test driver did not finish (exit {completed.returncode}); see {destination / "shell.log"}')
    results = json.loads(result_file.read_text())
    errors = [line for line in (destination / 'shell.log').read_text().splitlines()
              if 'CRITICAL' in line or 'JS ERROR' in line]
    print(json.dumps({'checks': len(results), 'failures': [item for item in results if not item['passed']],
                      'criticalOrJSErrorCount': len(errors),
                      'last': results[-1]['name'] if results else None}, ensure_ascii=False, indent=2))
    marker = ('compact suite complete' if env.get('CUTECAT_PANEL_TEST_COMPACT_ONLY') else
              'text alignment suite complete' if env.get('CUTECAT_PANEL_TEST_TEXT_ONLY') else
              'renamed GTypes smoke complete' if env.get('CUTECAT_PANEL_TEST_TYPES_ONLY') else
              'preferences only complete' if env.get('CUTECAT_PANEL_TEST_PREFS_ONLY') else
              'legacy suite complete' if env.get('CUTECAT_PANEL_TEST_LEGACY_ONLY') else
              'real minute boundary updates ISO time and cleanup still succeeds' if env.get('CUTECAT_PANEL_TEST_LAYOUT_ONLY') else
              'indicator suite complete')
    finished = any(item['name'] == marker for item in results)
    sys.exit(0 if completed.returncode == 0 and finished and not errors and all(item['passed'] for item in results) else 1)
