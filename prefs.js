// SPDX-License-Identifier: GPL-3.0-or-later
import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {addIndicatorPreferences} from './indicators/preferences.js';
import {getPanelSettings} from './settings.js';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

export default class CutecatPanelPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const _ = this.gettext.bind(this);
        const page = new Adw.PreferencesPage({
            title: _('Appearance'),
            icon_name: 'preferences-desktop-appearance-symbolic',
        });
        const group = new Adw.PreferencesGroup({
            title: _('Panel Icon'),
            description: _('Changes apply immediately.'),
        });
        const iconRow = new Adw.ComboRow({
            title: _('Icon'),
            model: Gtk.StringList.new([_('Black Apple'), _('White Apple'), _('GNOME Logo')]),
        });
        const sizeRow = Adw.SpinRow.new_with_range(16, 32, 1);
        sizeRow.title = _('Icon Size');
        sizeRow.subtitle = _('Logical pixels (default: 28)');
        sizeRow.digits = 0;
        group.add(iconRow);
        group.add(sizeRow);
        page.add(group);
        window.add(page);

        // GSettings bindings are released when their target rows are finalized.
        // Keep settings alive for this window, without process-wide listeners.
        window._settings = getPanelSettings(this);
        window._settings.bind('icon', iconRow, 'selected', Gio.SettingsBindFlags.DEFAULT);
        window._settings.bind('menu-icon-size', sizeRow, 'value', Gio.SettingsBindFlags.DEFAULT);

        const layout = new Adw.PreferencesGroup({title: _('Clock and Workspaces')});
        for (const [key, title, subtitle] of [
            ['iso-format', _('Use ISO Date and Time Format'),
                _('Show the date, hours and minutes, and weekday')],
            ['move-clock-right', _('Move Clock to the Right'),
                _('Place the clock next to Quick Settings')],
            ['move-workspaces-right', _('Move Workspace Indicator to the Right'),
                _('Place it before input source and other status icons')],
        ]) {
            const row = new Adw.SwitchRow({title, subtitle});
            window._settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
            layout.add(row);
        }
        page.add(layout);
        addIndicatorPreferences(this, window, window._settings);
    }
}
