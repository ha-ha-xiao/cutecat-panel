// SPDX-License-Identifier: GPL-3.0-or-later
import Gio from 'gi://Gio';

// A relocatable schema reads the previous paths through the active GSettings
// backend, even after both old extensions and their schemas have been removed.
export function getPanelSettings(extension) {
    const settings = extension.getSettings();
    if (settings.get_boolean('settings-migrated'))
        return settings;

    const source = Gio.SettingsSchemaSource.new_from_directory(
        extension.dir.get_child('schemas').get_path(),
        Gio.SettingsSchemaSource.get_default(), false);
    const schema = source.lookup('org.gnome.shell.extensions.cutecat-panel.legacy', false);
    for (const [path, keys] of [
        ['/org/gnome/shell/extensions/main-menu/', ['icon', 'icon-size']],
        ['/org/gnome/shell/extensions/iso-panel-clock/',
            ['iso-format', 'move-right', 'move-workspaces-right']],
    ]) {
        const legacy = Gio.Settings.new_full(schema, null, path);
        for (const key of keys) {
            const value = legacy.get_user_value(key);
            if (value !== null && settings.get_user_value(key) === null)
                settings.set_value(key, value);
        }
    }
    settings.set_boolean('settings-migrated', true);
    return settings;
}
