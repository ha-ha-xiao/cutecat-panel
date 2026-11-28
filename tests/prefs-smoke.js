// Exercise the real GTK preferences inside the disposable test compositor.
import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import System from 'system';
import {runIndicatorPrefsChecks} from './indicator-prefs-checks.js';

Gio.Resource.load('/usr/share/gnome-shell/org.gnome.Shell.Extensions.src.gresource')._register();
const {default: Preferences} = await import(Gio.File.new_for_path(`${ARGV[0]}/prefs.js`).get_uri());
Adw.init();
const directory = Gio.File.new_for_path(ARGV[0]);
const [, bytes] = directory.get_child('metadata.json').load_contents(null);
const metadata = {...JSON.parse(new TextDecoder().decode(bytes)), dir: directory, path: ARGV[0]};
const preferences = new Preferences(metadata);
const settings = preferences.getSettings();
const originalIcon = settings.get_int('icon');
const originalSize = settings.get_int('menu-icon-size');
const results = [];
const chinese = GLib.get_language_names()[0].startsWith('zh');
function check(condition, name) {
    results.push({name, passed: !!condition});
    if (!condition)
        throw new Error(name);
}
function find(widget, type) {
    if (widget instanceof type)
        return widget;
    for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
        const found = find(child, type);
        if (found)
            return found;
    }
    return null;
}
const delay = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
    resolve();
    return GLib.SOURCE_REMOVE;
}));
async function runPreferencesChecks() {
    let window;
    try {
        window = new Adw.PreferencesWindow();
        preferences.fillPreferencesWindow(window);
        window.present();
        await delay(100);
        const combo = find(window, Adw.ComboRow);
        const spin = find(window, Adw.SpinRow);
        check(combo?.model.get_n_items() === 3 && spin !== null, 'GTK preferences expose three icons and size control');
        check(JSON.stringify([0, 1, 2].map(i => combo.model.get_string(i))) ===
            JSON.stringify(chinese ? ['黑苹果', '白苹果', 'GNOME 标志'] : ['Black Apple', 'White Apple', 'GNOME Logo']), 'GTK preferences translated labels');
        for (const index of [1, 2, 0]) {
            combo.selected = index;
            check(settings.get_int('icon') === index, `GTK icon selection writes setting ${index}`);
        }
        settings.set_int('icon', 2);
        check(combo.selected === 2, 'external icon setting updates GTK selection');
        for (const size of [16, 28, 32]) {
            spin.value = size;
            check(settings.get_int('menu-icon-size') === size, `GTK size writes setting ${size}`);
        }
        settings.set_int('menu-icon-size', 28);
        check(spin.value === 28, 'external size setting updates GTK control');
        check(spin.adjustment.lower === 16 && spin.adjustment.upper === 32,
            'GTK size bounds match schema');
        function switches(widget, result = []) {
            if (widget instanceof Adw.SwitchRow) result.push(widget);
            for (let child = widget.get_first_child(); child; child = child.get_next_sibling())
                switches(child, result);
            return result;
        }
        const rows = switches(window).slice(0, 3);
        check(rows.length === 3, 'GTK preferences expose all three clock and workspace switches');
        check(JSON.stringify(rows.map(row => row.title)) === JSON.stringify(chinese ? [
            '使用 ISO 日期时间格式', '将时钟移到面板右侧', '将虚拟桌面指示器移到面板右侧',
        ] : ['Use ISO Date and Time Format', 'Move Clock to the Right', 'Move Workspace Indicator to the Right']), 'merged preferences switches translated');
        for (const [index, key] of ['iso-format', 'move-clock-right', 'move-workspaces-right'].entries()) {
            const original = settings.get_boolean(key);
            rows[index].active = !original;
            check(settings.get_boolean(key) === !original, `GTK switch writes ${key}`);
            settings.set_boolean(key, original);
            check(rows[index].active === original, `external setting updates GTK switch ${key}`);
        }
        window.destroy();
        window = null;

        const weak = [];
        const weakSettings = [];
        const weakIndicatorSettings = [];
        for (let i = 0; i < 50; i++) {
            const transient = new Adw.PreferencesWindow();
            preferences.fillPreferencesWindow(transient);
            weak.push(new WeakRef(transient));
            weakSettings.push(new WeakRef(transient._settings));
            weakIndicatorSettings.push(new WeakRef(transient._indicatorSettings));
            if (i < 10) { transient.present(); await delay(40); }
            transient.destroy();
        }
        await delay(100);
        System.gc();
        await delay(100);
        System.gc();
        check(weak.every(ref => ref.deref() === undefined), '50 closed GTK preferences windows collected');
        check(weakSettings.every(ref => ref.deref() === undefined), '50 GTK settings bindings released');
        check(weakIndicatorSettings.every(ref => ref.deref() === undefined), '50 AppIndicator GTK settings and page bindings released');
        await runIndicatorPrefsChecks(preferences, check, delay);
    } catch (error) {
        results.push({name: 'preferences error', passed: false, details: `${error}\n${error.stack}`});
    } finally {
        window?.destroy();
        settings.set_int('icon', originalIcon);
        settings.set_int('menu-icon-size', originalSize);
        Gio.Settings.sync();
        print(JSON.stringify(results));
    }
}
await runPreferencesChecks();
System.exit(results.every(result => result.passed) ? 0 : 1);
