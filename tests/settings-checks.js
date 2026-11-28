// Isolated memory backend: never reads or writes desktop preferences.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const directory = Gio.File.new_for_path(ARGV[0]);
const {getPanelSettings} = await import(directory.get_child('settings.js').get_uri());
const source = Gio.SettingsSchemaSource.new_from_directory(
    directory.get_child('schemas').get_path(), Gio.SettingsSchemaSource.get_default(), false);
const schema = source.lookup('org.gnome.shell.extensions.cutecat-panel', false);
const legacy = source.lookup('org.gnome.shell.extensions.cutecat-panel.legacy', false);
const legacyApp = source.lookup('org.gnome.shell.extensions.cutecat-panel.legacy-indicators', false);
const settings = Gio.Settings.new_full(schema, null, null);
const extension = {dir: directory, getSettings: () => settings};
const at = (definition, path) => Gio.Settings.new_full(definition, null, path);
const menu = at(legacy, '/org/gnome/shell/extensions/main-menu/');
const clock = at(legacy, '/org/gnome/shell/extensions/iso-panel-clock/');
const oldPanel = at(legacy, '/org/gnome/shell/extensions/cutecat-panel/');
const oldApp = at(legacyApp, '/org/gnome/shell/extensions/appindicator/');
const check = (condition, message) => { if (!condition) throw new Error(message); print(`PASS ${message}`); };
check(settings.get_int('menu-icon-size') === 28 && settings.get_int('indicator-icon-size') === 0 &&
    settings.get_int('icon') === 0 && settings.get_boolean('move-clock-right') &&
    settings.get_boolean('iso-format') && settings.get_boolean('move-workspaces-right'), 'unified defaults include menu size 28 and independent tray size');
check(!schema.has_key('icon-size') && !schema.has_key('move-right') && !source.lookup('org.gnome.shell.extensions.appindicator', false),
    'old conflicting keys and independent active indicator schema removed');
check(schema.get_key('menu-icon-size').range_check(new GLib.Variant('i', 32)) &&
    !schema.get_key('menu-icon-size').range_check(new GLib.Variant('i', 33)) &&
    !schema.get_key('menu-icon-size').range_check(new GLib.Variant('i', 15)), 'menu icon size accepts 16-32 and rejects out-of-range values');
menu.set_int('icon', 2);
menu.set_int('icon-size', 16);
oldPanel.set_int('icon-size', 27);
oldPanel.set_boolean('move-right', false);
clock.set_boolean('move-right', true);
clock.set_boolean('iso-format', false);
const oldValues = {
    'legacy-tray-enabled': new GLib.Variant('b', false),
    'compact-mode-enabled': new GLib.Variant('b', false),
    'icon-opacity': new GLib.Variant('i', 127),
    'icon-saturation': new GLib.Variant('d', 0.7),
    'icon-brightness': new GLib.Variant('d', 0.2),
    'icon-contrast': new GLib.Variant('d', -0.25),
    'icon-size': new GLib.Variant('i', 18),
    'tray-pos': new GLib.Variant('s', 'left'),
    'tray-order': new GLib.Variant('i', 4),
    'custom-icons': new GLib.Variant('a(sss)', [['test', 'normal', 'attention']]),
};
for (const [key, value] of Object.entries(oldValues)) oldApp.set_value(key, value);
check(getPanelSettings(extension) === settings, 'migration returns the shared settings object');
check(settings.get_int('menu-icon-size') === 27 && settings.get_int('icon') === 2 &&
    !settings.get_boolean('move-clock-right') && !settings.get_boolean('iso-format'),
    'current panel preferences take precedence over older extension preferences');
check(Object.entries(oldValues).every(([key, value]) =>
    settings.get_value(key === 'icon-size' ? 'indicator-icon-size' : key).equal(value)),
    'all ten original AppIndicator values migrate without type or value changes');
check(Object.entries(oldValues).every(([key, value]) => oldApp.get_value(key).equal(value)) &&
    oldPanel.get_int('icon-size') === 27 && menu.get_int('icon-size') === 16,
    'migration never writes old paths');
settings.set_int('menu-icon-size', 31);
settings.set_int('indicator-icon-size', 21);
settings.set_boolean('unified-settings-migrated', false);
oldPanel.set_int('icon-size', 28);
oldApp.set_int('icon-size', 26);
getPanelSettings(extension);
check(settings.get_int('menu-icon-size') === 31 && settings.get_int('indicator-icon-size') === 21,
    'explicit unified values win independently for both renamed keys');
settings.reset('menu-icon-size');
settings.reset('indicator-icon-size');
getPanelSettings(extension);
check(settings.get_int('menu-icon-size') === 28 && settings.get_int('indicator-icon-size') === 0,
    'reset uses new defaults instead of repeatedly importing old values');
check(['settings-migrated', 'clock-key-migrated', 'unified-settings-migrated'].every(key => settings.get_boolean(key)),
    'all migrations are marked complete');
for (const key of schema.list_keys()) settings.reset(key);
settings.set_boolean('settings-migrated', true);
settings.set_boolean('clock-key-migrated', true);
getPanelSettings(extension);
check(settings.get_int('menu-icon-size') === 28 && settings.get_int('indicator-icon-size') === 26,
    'upgrading an already-migrated 2.1 installation still imports the new unified keys');
check(source.list_schemas(false)[0].length === 1, 'exactly one non-relocatable active schema');
check(settings.settings_schema.get_id() === 'org.gnome.shell.extensions.cutecat-panel',
    'menu and indicator controls share one active schema');
