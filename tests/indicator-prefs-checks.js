import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';
import GLib from 'gi://GLib';

export async function runIndicatorPrefsChecks(preferences, check, delay) {
    const settings = preferences.getSettings();
    const original = Object.fromEntries(settings.settings_schema.list_keys().map(key => [key, settings.get_user_value(key)]));
    const values = {
        'legacy-tray-enabled': new GLib.Variant('b', false),
        'compact-mode-enabled': new GLib.Variant('b', false),
        'icon-opacity': new GLib.Variant('i', 137),
        'icon-saturation': new GLib.Variant('d', 0.4),
        'icon-brightness': new GLib.Variant('d', 0.2),
        'icon-contrast': new GLib.Variant('d', -0.3),
        'indicator-icon-size': new GLib.Variant('i', 18),
        'tray-pos': new GLib.Variant('s', 'left'),
        'tray-order': new GLib.Variant('i', 2),
        'custom-icons': new GLib.Variant('a(sss)', [['test-id', 'preferences-system-symbolic', 'dialog-warning-symbolic']]),
    };
    const all = (widget, type, result = []) => {
        if (widget instanceof type) result.push(widget);
        for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) all(child, type, result);
        return result;
    };
    let window;
    try {
        for (const [key, value] of Object.entries(values)) settings.set_value(key, value);
        window = new Adw.PreferencesWindow();
        preferences.fillPreferencesWindow(window);
        window.present();
        await delay(100);
        check(Object.entries(values).every(([key, value]) => settings.get_value(key).equal(value)),
            'opening merged GTK preferences preserves all ten AppIndicator values');
        const _ = preferences.gettext.bind(preferences);
        const spins = all(window, Adw.SpinRow);
        for (const [key, label, value] of [
            ['icon-saturation', 'Desaturation', 0.6], ['icon-brightness', 'Brightness', -0.4],
            ['icon-contrast', 'Contrast', 0.5], ['icon-opacity', 'Opacity', 142], ['indicator-icon-size', 'Icon Size', 20],
        ]) {
            const row = spins.find(candidate => candidate.title === _(label) &&
                (label !== 'Icon Size' || candidate.adjustment.lower === 0));
            check(!!row, `AppIndicator GTK row exists ${key}`);
            row.value = value;
            const actual = settings.get_value(key).unpack();
            check(Math.abs(actual - value) < 1e-6, `AppIndicator GTK binding writes correct numeric type ${key}`);
            settings.set_value(key, values[key]);
            check(Math.abs(row.value - values[key].unpack()) < 1e-6, `AppIndicator external numeric setting updates row ${key}`);
        }
        const position = all(window, Adw.ComboRow).find(row => row.title === _('Tray Horizontal Alignment'));
        position.selected = 2;
        check(settings.get_string('tray-pos') === 'right', 'tray alignment GTK control writes setting');
        settings.set_string('tray-pos', 'left');
        check(position.selected === 1, 'external tray alignment updates GTK control');
        const {CustomIconPage} = await import(preferences.dir.get_child('indicators').get_child('preferences').get_child('customIconPage.js').get_uri());
        const custom = all(window, CustomIconPage)[0];
        check(custom?.listStore.get_n_items() === 2, 'custom icon model loads existing override and one insertion row');
        const data = custom.listStore.get_item(0);
        data.id = 'edited-id';
        custom._autoSave({get_item: () => data, get_position: () => 0});
        check(settings.get_value('custom-icons').deep_unpack()[0][0] === 'edited-id', 'custom icon overrides save without duplicate row bindings');
    } finally {
        window?.destroy();
        for (const [key, value] of Object.entries(original)) {
            if (value === null) settings.reset(key); else settings.set_value(key, value);
        }
    }
}
