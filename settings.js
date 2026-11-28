// SPDX-License-Identifier: GPL-3.0-or-later
import Gio from 'gi://Gio';

export function getPanelSettings(extension) {
    const settings = extension.getSettings();
    if (settings.get_boolean('settings-migrated') && settings.get_boolean('clock-key-migrated') &&
        settings.get_boolean('unified-settings-migrated'))
        return settings;

    const source = Gio.SettingsSchemaSource.new_from_directory(
        extension.dir.get_child('schemas').get_path(),
        Gio.SettingsSchemaSource.get_default(), false);
    const previousPanel = Gio.Settings.new_full(
        source.lookup('org.gnome.shell.extensions.cutecat-panel.legacy', false),
        null, '/org/gnome/shell/extensions/cutecat-panel/');
    const copy = (previous, oldKey, key) => {
        const value = previous.get_user_value(oldKey);
        if (value !== null && settings.get_user_value(key) === null)
            settings.set_value(key, value);
    };
    if (!settings.get_boolean('unified-settings-migrated')) {
        // Prefer this extension's most recent value over older main-menu values.
        copy(previousPanel, 'icon-size', 'menu-icon-size');
        const previousIndicators = Gio.Settings.new_full(
            source.lookup('org.gnome.shell.extensions.cutecat-panel.legacy-indicators', false),
            null, '/org/gnome/shell/extensions/appindicator/');
        for (const oldKey of previousIndicators.settings_schema.list_keys())
            copy(previousIndicators, oldKey, oldKey === 'icon-size' ? 'indicator-icon-size' : oldKey);
        settings.set_boolean('unified-settings-migrated', true);
    }
    if (!settings.get_boolean('clock-key-migrated')) {
        copy(previousPanel, 'move-right', 'move-clock-right');
        settings.set_boolean('clock-key-migrated', true);
    }
    if (!settings.get_boolean('settings-migrated')) {
        const schema = source.lookup('org.gnome.shell.extensions.cutecat-panel.legacy', false);
        for (const [path, keys] of [
            ['/org/gnome/shell/extensions/main-menu/', [['icon', 'icon'], ['icon-size', 'menu-icon-size']]],
            ['/org/gnome/shell/extensions/iso-panel-clock/', [
                ['iso-format', 'iso-format'], ['move-right', 'move-clock-right'],
                ['move-workspaces-right', 'move-workspaces-right']]],
        ]) {
            const previous = Gio.Settings.new_full(schema, null, path);
            for (const [oldKey, key] of keys) copy(previous, oldKey, key);
        }
        settings.set_boolean('settings-migrated', true);
    }
    return settings;
}
