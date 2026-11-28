#!/usr/bin/env python3
"""An XEmbed client for the isolated Xwayland only."""
import gi
import json

gi.require_version('Gtk', '3.0')
from gi.repository import Gtk, GLib
GLib.set_prgname('cutecat-legacy-test')
GLib.set_application_name('CuteCat Legacy Test')
icon = Gtk.StatusIcon.new_from_icon_name('preferences-system')
icon.set_title('CuteCat Legacy Test')
icon.set_visible(True)
icon.connect('activate', lambda *_: print(json.dumps({'activated': True}), flush=True))
print(json.dumps({'ready': True}), flush=True)
GLib.timeout_add_seconds(30, lambda: (Gtk.main_quit(), False)[1])
Gtk.main()
