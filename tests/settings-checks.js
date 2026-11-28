// Isolated memory backend: never reads or writes desktop preferences.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const source = Gio.SettingsSchemaSource.new_from_directory(
    ARGV[0], Gio.SettingsSchemaSource.get_default(), false);
const schema = source.lookup('org.gnome.shell.extensions.cutecat-panel', false);
const settings = Gio.Settings.new_full(schema, null, null);
const check = (condition, message) => { if (!condition) throw new Error(message); print(`PASS ${message}`); };
const [fixed, relocatable] = source.list_schemas(false);
check(fixed.length === 1 && fixed[0] === schema.get_id() && relocatable.length === 0,
    'exactly one schema, without obsolete migration schemas');
check(schema.list_keys().length === 15 && !schema.list_keys().some(key => key.endsWith('-migrated')) &&
    !schema.has_key('icon-size') && !schema.has_key('move-right'),
    'only 15 active settings remain; obsolete names and migration flags are absent');
check(settings.get_int('menu-icon-size') === 28 && settings.get_int('indicator-icon-size') === 0 &&
    settings.get_int('icon') === 0 && settings.get_boolean('move-clock-right') &&
    settings.get_boolean('iso-format') && settings.get_boolean('move-workspaces-right'),
    'current panel defaults are unchanged');
check(schema.list_keys().every(key => settings.get_user_value(key) === null),
    'loading settings does not create migration flags or write user values');
check([16, 28, 32].every(size => schema.get_key('menu-icon-size').range_check(new GLib.Variant('i', size))) &&
    [15, 33].every(size => !schema.get_key('menu-icon-size').range_check(new GLib.Variant('i', size))),
    'menu icon size accepts 16-32 and rejects out-of-range values');
const values = {
    'icon': new GLib.Variant('i', 2),
    'menu-icon-size': new GLib.Variant('i', 31),
    'iso-format': new GLib.Variant('b', false),
    'move-clock-right': new GLib.Variant('b', false),
    'move-workspaces-right': new GLib.Variant('b', false),
    'legacy-tray-enabled': new GLib.Variant('b', false),
    'compact-mode-enabled': new GLib.Variant('b', false),
    'icon-opacity': new GLib.Variant('i', 127),
    'icon-saturation': new GLib.Variant('d', 0.7),
    'icon-brightness': new GLib.Variant('d', 0.2),
    'icon-contrast': new GLib.Variant('d', -0.25),
    'indicator-icon-size': new GLib.Variant('i', 18),
    'tray-pos': new GLib.Variant('s', 'left'),
    'tray-order': new GLib.Variant('i', 4),
    'custom-icons': new GLib.Variant('a(sss)', [['test', 'normal', 'attention']]),
};
for (const [key, value] of Object.entries(values)) settings.set_value(key, value);
check(Object.entries(values).every(([key, value]) => settings.get_value(key).equal(value)),
    'all 15 current settings retain their types and explicit values');
const reloaded = Gio.Settings.new_full(schema, null, null);
check(Object.entries(values).every(([key, value]) => reloaded.get_user_value(key)?.equal(value)),
    'existing unified settings survive loading without migration code');
settings.set_int('menu-icon-size', 32);
check(reloaded.get_int('menu-icon-size') === 32 && reloaded.get_int('indicator-icon-size') === 18,
    'menu and tray icon sizes remain independent with shared live updates');
settings.reset('menu-icon-size');
settings.reset('indicator-icon-size');
check(settings.get_int('menu-icon-size') === 28 && settings.get_int('indicator-icon-size') === 0,
    'reset uses current defaults without importing old values');
for (const key of schema.list_keys()) settings.reset(key);
check(schema.list_keys().every(key => reloaded.get_user_value(key) === null),
    'reset removes every explicit value without leaving hidden flags');
