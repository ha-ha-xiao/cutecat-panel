// Run only inside the disposable headless Shell created by run-integration.py.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';
import System from 'system';
import {runLegacyChecks} from './legacy-checks.js';
import {runIndicatorChecks} from './indicator-checks.js';
import {runTextAlignmentChecks} from './text-alignment-checks.js';
import {runLayoutChecks} from './layout-checks.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import * as SignalTracker from 'resource:///org/gnome/shell/misc/signalTracker.js';
import {Extension, InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';

const delay = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
    resolve();
    return GLib.SOURCE_REMOVE;
}));
async function openMenu(button) {
    for (let attempt = 0; attempt < 100; attempt++) {
        if (button.has_allocation()) {
            button.menu.open({animate: false});
            if (button.menu.isOpen) {
                await delay(150);
                return;
            }
        }
        await delay(20);
    }
    throw new Error('Panel button did not finish allocation before menu opening');
}
const results = [];
let started = false;
export function init() {
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1500, () => {
        console.log('CUTECAT_PANEL_TEST_INIT', JSON.stringify({
            installed: [...Main.extensionManager._extensions.keys()],
            state: Main.extensionManager.lookup('cutecat-panel@extension')?.state,
            errors: Main.extensionManager.lookup('cutecat-panel@extension')?.errors,
        }));
        run();
        return GLib.SOURCE_REMOVE;
    });
}
export async function run() {
    if (started)
        return new Promise(() => {});
    started = true;
    await delay(1500);
    try {
        results.push({name: 'test environment', passed: true, details: JSON.stringify({
            mode: Main.sessionMode.currentMode, userdatadir: global.userdatadir,
            enabled: global.settings.get_strv('enabled-extensions'),
            allowInstall: global.settings.get_boolean('allow-extension-installation'),
            userData: GLib.get_user_data_dir(),
            extensions: [...Main.extensionManager._extensions.keys()],
        })});
        await TestDriver.prototype.run.call({});
    } catch (error) {
        results.push({name: 'uncaught', passed: false, details: `${error}\n${error.stack}`});
    } finally {
        GLib.file_set_contents(GLib.getenv('CUTECAT_PANEL_TEST_RESULT'), JSON.stringify(results, null, 2));
        global.context.terminate();
    }
    await new Promise(() => {});
}

function check(condition, name, details = '') {
    results.push({name, passed: !!condition, details});
    console.log('CUTECAT_PANEL_TEST', name, !!condition, details);
    GLib.file_set_contents(GLib.getenv('CUTECAT_PANEL_TEST_RESULT'), JSON.stringify(results, null, 2));
    if (!condition)
        throw new Error(`${name}: ${details}`);
}

export default class TestDriver extends Extension {
    enable() {
        this._source = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 2500, () => {
            this._source = 0;
            this.run().catch(error => {
                results.push({name: 'uncaught', passed: false, details: error.stack});
            }).finally(() => {
                GLib.file_set_contents(GLib.getenv('CUTECAT_PANEL_TEST_RESULT'), JSON.stringify(results, null, 2));
                global.context.terminate();
            });
            return GLib.SOURCE_REMOVE;
        });
    }

    disable() {
        if (this._source)
            GLib.source_remove(this._source);
    }

    async run() {
        const loaded = Main.extensionManager.lookup('cutecat-panel@extension');
        check(loaded?.stateObj?._button, 'GNOME 51 extension loaded', JSON.stringify(loaded?.errors));
        const extension = loaded.stateObj;
        if (GLib.getenv('CUTECAT_PANEL_TEST_THEME')) {
            Main.setThemeStylesheet(GLib.getenv('CUTECAT_PANEL_TEST_THEME'));
            Main.loadTheme();
            await delay(200);
        }
        if (GLib.getenv('CUTECAT_PANEL_TEST_TEXT_ONLY')) {
            await runTextAlignmentChecks(extension, check, delay);
            check(true, 'text alignment suite complete');
            return;
        }
        if (GLib.getenv('CUTECAT_PANEL_TEST_LEGACY_ONLY')) {
            await runLegacyChecks(extension, check, delay);
            check(true, 'legacy suite complete');
            return;
        }
        if (GLib.getenv('CUTECAT_PANEL_TEST_PREFS_ONLY')) {
            const launcher = new Gio.SubprocessLauncher({flags: Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE});
            launcher.setenv('GI_TYPELIB_PATH', '/usr/lib/gnome-shell/girepository-1.0', true);
            launcher.setenv('LD_LIBRARY_PATH', '/usr/lib/gnome-shell', true);
            const process = launcher.spawnv(['gjs', '-m', GLib.getenv('CUTECAT_PANEL_PREFS_TEST_SCRIPT'), extension.path]);
            const [ok, output, errors] = await new Promise((resolve, reject) => {
                process.communicate_utf8_async(null, null, (subprocess, result) => {
                    try { resolve(subprocess.communicate_utf8_finish(result)); } catch (error) { reject(error); }
                });
            });
            check(ok && process.get_successful() && !/CRITICAL|JS ERROR/.test(errors), 'preferences only complete', `${output}\n${errors}`);
            return;
        }

        if (GLib.getenv('CUTECAT_PANEL_TEST_INDICATORS_ONLY') || GLib.getenv('CUTECAT_PANEL_TEST_COMPACT_ONLY')) {
            await runIndicatorChecks(extension, check, delay);
            check(true, GLib.getenv('CUTECAT_PANEL_TEST_COMPACT_ONLY') ? 'compact suite complete' : 'indicator suite complete');
            return;
        }
        for (const legacyName of ['Gjs_MainMenuButton', 'Gjs_TopLevelMenuButton']) {
            check(!GObject.type_from_name(legacyName), `renamed extension does not occupy ${legacyName}`);
            GObject.registerClass({GTypeName: legacyName}, class LegacyFixture extends St.Widget {});
        }
        if (GLib.getenv('CUTECAT_PANEL_TEST_TYPES_ONLY')) {
            for (let cycle = 0; cycle < 20; cycle++) {
                extension.disable();
                extension.enable();
                check(extension._menuManager._buttons.length === 7,
                    `new extension can enable alongside registered legacy types ${cycle}`);
            }
            await openMenu(extension._button);
            extension.disable();
            check(!Main.panel.statusArea[extension.uuid], 'renamed GTypes smoke complete');
            return;
        }

        if (GLib.getenv('CUTECAT_PANEL_TEST_LAYOUT_ONLY')) {
            await runLayoutChecks(extension, check, delay);
            results.push({name: 'cycle timing', passed: true, details: 'layout-only run'});
            return;
        }
        Main.overview.hide();
        await delay(300);
        let button = extension._button;
        const manager = extension._menuManager;
        const originalFocusId = manager._focusId;
        extension.enable();
        manager.start();
        check(extension._menuManager === manager && manager._focusId === originalFocusId,
            'repeated enable and start preserve a single UI and focus listener');
        manager.updateMenuForWindow(null);
        check(manager._buttons.length === 7, 'seven application menu buttons');
        check(JSON.stringify(manager._buttons.map(b => b.get_first_child().text)) ===
            JSON.stringify(['Nautilus', '文件', '编辑', '查看', '前往', '窗口', '帮助']), 'global menu labels and order');
        for (const globalButton of manager._buttons) {
            await openMenu(globalButton);
            check(Math.abs(globalButton.menu.box.get_transformed_position()[0] - globalButton.get_transformed_position()[0]) <= 1,
                `global popup aligned ${globalButton.get_first_child().text}`);
            globalButton.menu.close({animate: false});
        }
        let closed = 0, minimized = 0, maximized = 0, unmaximized = 0, newWindows = 0;
        const target = {
            get_window_type: () => 0, get_wm_class: () => 'MenuTest', get_title: () => 'Test Window',
            get_id: () => 42, activate() { throw new Error('Menu actions must not refocus a stale target'); }, delete: () => closed++, minimize: () => minimized++,
            is_maximized: () => false, maximize: () => maximized++, unmaximize: () => unmaximized++,
        };
        const app = {get_id: () => 'org.example.MenuTest.desktop', get_name: () => 'Menu Test',
            get_windows: () => [target], open_new_window: () => newWindows++};
        const injection = new InjectionManager();
        injection.overrideMethod(Shell.WindowTracker.get_default(), 'get_window_app', () => () => app);
        injection.overrideMethod(global.display, 'get_focus_window', () => () => target);
        try {
            manager.updateMenuForWindow(target);
            check(manager._buttons[0].get_first_child().text === 'Menu Test', 'focused application name updates');
            target.get_title = () => 'notes about nautilus and mutter';
            manager.updateMenuForWindow({...target});
            check(manager._buttons[0].get_first_child().text === 'Menu Test', 'document title cannot blacklist an application');
            manager.updateMenuForWindow(target);
            const cached = manager._buttons[0];
            manager.updateMenuForWindow(target);
            check(manager._buttons[0] === cached, 'unchanged focus does not rebuild menus');
            const executor = manager._buttons[1];
            const keys = [];
            executor._virtualDevice = {notify_key: (time, key, state) => keys.push({key, state})};
            executor._executeNativeAction('new-tab');
            check(JSON.stringify(keys.map(e => e.key)) === JSON.stringify([29, 20, 20, 29]) &&
                keys[0].state === Clutter.KeyState.PRESSED && keys[3].state === Clutter.KeyState.RELEASED,
                'new tab sends balanced Ctrl T after closing menu');
            const expectedErrors = [];
            const failedKeys = [];
            {
                check(!executor._sendKeys({notify_key: (time, key, state) => {
                    failedKeys.push({key, state});
                    if (key === 20 && state === Clutter.KeyState.PRESSED) throw new Error('injected input failure');
                }}, [29, 20], message => expectedErrors.push(String(message))), 'input failure is handled');
                check(failedKeys.some(e => e.key === 29 && e.state === Clutter.KeyState.RELEASED) &&
                    failedKeys.some(e => e.key === 20 && e.state === Clutter.KeyState.RELEASED) && expectedErrors.length === 1,
                    'input failure releases all attempted keys');
            }
            executor._executeNativeAction('close');
            executor._executeNativeAction('minimize');
            executor._executeNativeAction('maximize');
            target.is_maximized = () => true;
            executor._executeNativeAction('maximize');
            executor._executeNativeAction('new-app-window');
            check(closed === 1 && minimized === 1 && maximized === 1 && unmaximized === 1 && newWindows === 1,
                'window and application action dispatch');
            injection.restoreMethod(global.display, 'get_focus_window');
            injection.overrideMethod(global.display, 'get_focus_window', () => () => null);
            const previousKeys = keys.length;
            check(!executor._executeNativeAction('copy') && keys.length === previousKeys,
                'shortcuts are not sent to a different focused window');
            injection.restoreMethod(global.display, 'get_focus_window');
            injection.overrideMethod(global.display, 'get_focus_window', () => () => target);
            executor._executeNativeAction('native-open-with');
            const scheduledKeys = keys.length;
            check(executor._timeoutIds.length === 1, 'context menu follow-up scheduled');
            executor._onTargetUnmanaged();
            check(executor._targetWindow === null && executor._timeoutIds.length === 0,
                'closing target window drops context and cancels delayed keys');
            const ioRequest = new Gio.Cancellable();
            executor._folderRequest = ioRequest;
            manager.updateMenuForWindow(null);
            check(ioRequest.is_cancelled(), 'menu destruction cancels pending directory IO');
            check(executor._executeNativeAction('copy') === false, 'destroyed button rejects activation');
            check(executor._destroyed && executor.menu === null, 'destroyed button drops popup references');
            const focusWeak = [];
            const labelWeak = [];
            for (let cycle = 0; cycle < 300; cycle++) {
                manager.updateMenuForWindow({...target, get_id: () => 100 + cycle});
                focusWeak.push(...manager._buttons.map(b => new WeakRef(b)));
                labelWeak.push(...manager._buttons.flatMap(b =>
                    [new WeakRef(b.get_first_child()), new WeakRef(b.get_first_child().clutter_text)]));
            }
            manager.updateMenuForWindow(null);
            injection.restoreMethod(global.display, 'get_focus_window');
            injection.restoreMethod(Shell.WindowTracker.get_default(), 'get_window_app');
            const idleIds = [];
            for (let cycle = 0; cycle < 100; cycle++) {
                manager._queueUpdate();
                idleIds.push(manager._updateSource);
            }
            check(new Set(idleIds).size === 1 && !!idleIds[0], 'focus bursts share one pending idle update');
            await delay(100);
            check(manager._updateSource === 0, 'focus idle update finishes');
            System.gc();
            await delay(100);
            System.gc();
            check(focusWeak.length === 2100 && focusWeak.every(ref => ref.deref() === undefined),
                '2100 menu buttons collected after 300 context switches');
            check(labelWeak.length === 4200 && labelWeak.every(ref => ref.deref() === undefined),
                '4200 menu labels and Clutter text actors collected after focus changes');
            const initialActors = Main.uiGroup.get_n_children();
            const partialInjection = new InjectionManager();
            partialInjection.overrideMethod(Shell.WindowTracker.get_default(), 'get_window_app', () => () => app);
            partialInjection.overrideMethod(Main.panel, 'addToStatusArea', original => function(role, ...args) {
                if (role === `${extension.uuid}-3`) throw new Error('injected panel insertion failure');
                return original.call(this, role, ...args);
            });
            let insertionFailed = false;
            try { manager.updateMenuForWindow({...target}); } catch { insertionFailed = true; }
            finally { partialInjection.clear(); }
            check(insertionFailed && manager._buttons.length === 0 && Main.uiGroup.get_n_children() === initialActors - 7,
                'partial menu insertion failure leaves no popup actors');
            manager.updateMenuForWindow(null);
            check(manager._buttons.length === 7, 'menu rebuild recovers after insertion failure');
            await delay(200);
            check(executor._timeoutIds.length === 0 && keys.length === scheduledKeys,
                'focus change cancels pending context menu keys');
        } finally {
            injection.clear();
            manager.updateMenuForWindow(global.display.get_focus_window());
        }
        const {createUniqueFolder} = await import(extension.dir.get_child('folderOperations.js').get_uri());
        const directory = Gio.File.new_for_path(GLib.getenv('CUTECAT_PANEL_TEST_FOLDER'));
        const created = await Promise.all(Array.from({length: 12}, () =>
            createUniqueFolder(directory, 'Concurrent Folder', new Gio.Cancellable())));
        check(new Set(created.map(file => file.get_basename())).size === 12 && created.every(file => file.query_exists(null)),
            'concurrent asynchronous directory creation chooses unique names');
        const cancelled = new Gio.Cancellable();
        cancelled.cancel();
        check(await createUniqueFolder(directory, 'Cancelled', cancelled) === null && !directory.get_child('Cancelled').query_exists(null),
            'cancelled directory request creates nothing');
        let directoryError = false;
        try { await createUniqueFolder(directory.get_child('Missing Parent'), 'Child', new Gio.Cancellable()); }
        catch (error) { directoryError = error.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND); }
        check(directoryError, 'directory error propagates without escaping into Shell callback');
        let ioFinished = false;
        const slowDirectory = {get_child: () => ({
            make_directory_async(priority, cancellable, callback) {
                GLib.timeout_add(GLib.PRIORITY_DEFAULT, 80, () => {
                    callback({make_directory_finish() {}}, null);
                    return GLib.SOURCE_REMOVE;
                });
            },
        })};
        const slowIO = createUniqueFolder(slowDirectory, 'Slow', new Gio.Cancellable()).then(() => { ioFinished = true; });
        await delay(10);
        check(!ioFinished, 'main loop remains responsive while directory IO is pending');
        await slowIO;
        const iconSettings = extension.getSettings();
        const iconNames = ['activities_apple_black.svg', 'activities_apple_white.svg', 'activities_gnome_logo.svg'];
        check(iconSettings.get_int('icon') === 0 && iconSettings.get_int('menu-icon-size') === 28 &&
            button._icon.icon_size === 28 && button._icon.gicon.get_file().get_basename() === iconNames[0],
            'default bundled black Apple at 28 logical pixels');
        for (let index = 0; index < 3; index++) {
            iconSettings.set_int('icon', index);
            await delay(80);
            check(button._icon.gicon.get_file().get_basename() === iconNames[index],
                `live icon selection ${index}`);
        }
        for (const size of [16, 28, 32]) {
            iconSettings.set_int('menu-icon-size', size);
            await delay(100);
            const [width, height] = button._icon.get_transformed_size();
            const [, naturalHeight] = button._icon.get_preferred_height(-1);
            const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
            check(button._icon.icon_size === size && Math.abs(width - size * scale) <= 1 &&
                Math.abs(naturalHeight - size * scale) <= 1 && height >= Math.min(naturalHeight, button.get_transformed_size()[1]) - 1,
                `live icon size ${size}`, JSON.stringify({width, height, naturalHeight}));
        }
        check(!iconSettings.settings_schema.get_key('icon').range_check(new GLib.Variant('i', 3)) &&
            !iconSettings.settings_schema.get_key('menu-icon-size').range_check(new GLib.Variant('i', 15)) &&
            !iconSettings.settings_schema.get_key('menu-icon-size').range_check(new GLib.Variant('i', 33)),
            'schema rejects invalid icon and size values');
        iconSettings.reset('icon');
        iconSettings.reset('menu-icon-size');
        await delay(100);

        const launcher = new Gio.SubprocessLauncher({flags: Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE});
        launcher.setenv('GI_TYPELIB_PATH', '/usr/lib/gnome-shell/girepository-1.0', true);
        launcher.setenv('LD_LIBRARY_PATH', '/usr/lib/gnome-shell', true);
        const realWindows = new Set();
        const focusObserver = new InjectionManager();
        focusObserver.overrideMethod(manager, 'updateMenuForWindow', original => function(window) {
            if (window) realWindows.add(window.get_stable_sequence());
            return original.call(this, window);
        });
        const process = launcher.spawnv(['gjs', '-m', GLib.getenv('CUTECAT_PANEL_PREFS_TEST_SCRIPT'), extension.path]);
        const [communicated, output, errors] = await new Promise((resolve, reject) => {
            process.communicate_utf8_async(null, null, (subprocess, result) => {
                try {
                    resolve(subprocess.communicate_utf8_finish(result));
                } catch (error) {
                    reject(error);
                }
            });
        });
        focusObserver.clear();
        check(communicated && process.get_successful(), 'native GTK preferences process', `${output}\n${errors}`);
        check(realWindows.size >= 2, 'actual GTK window focus changes rebuild application menus');
        for (const result of JSON.parse(output))
            check(result.passed, result.name, result.details ?? '');
        check(!/CRITICAL|JS ERROR/.test(errors), 'GTK preferences log has no errors', errors);
        launcher.setenv('LC_ALL', 'en_US.UTF-8', true);
        launcher.setenv('LANGUAGE', 'en_US', true);
        const english = launcher.spawnv(['gjs', '-m', GLib.getenv('CUTECAT_PANEL_PREFS_TEST_SCRIPT'), extension.path]);
        const [englishOK, englishOutput, englishErrors] = await new Promise((resolve, reject) => {
            english.communicate_utf8_async(null, null, (subprocess, result) => {
                try { resolve(subprocess.communicate_utf8_finish(result)); }
                catch (error) { reject(error); }
            });
        });
        check(englishOK && english.get_successful() && !/CRITICAL|JS ERROR/.test(englishErrors),
            'English GTK preferences, bindings and 50-window collection', `${englishOutput}\n${englishErrors}`);
        await delay(100);
        const items = button.menu._getMenuItems();
        check(items.length === 6 && items[1] instanceof PopupMenu.PopupSeparatorMenuItem &&
            items[4] instanceof PopupMenu.PopupSeparatorMenuItem, 'four items and two separators');
        const labels = [0, 2, 3, 5].map(i => items[i].label.text);
        check(JSON.stringify(labels) === JSON.stringify(['设置', '重启…', '关机…', '注销…']),
            'Chinese labels and order', JSON.stringify(labels));

        const geometry = [];
        const popup = button.menu.actor;
        await openMenu(button);
        await delay(300);
        check(button.menu.isOpen && popup.mapped && popup.visible && popup.opacity === 255,
            'menu fully visible for screenshot');
        const screenshot = new Shell.Screenshot();
        const file = Gio.File.new_for_path(GLib.getenv('CUTECAT_PANEL_TEST_SCREENSHOT'));
        const stream = file.replace(null, false, Gio.FileCreateFlags.NONE, null);
        await screenshot.screenshot(false, stream);
        stream.close(null);
        button.menu.close({animate: false});
        const originalButtonStyle = button.style;
        const originalMenuStyle = popup.style;
        const originalDirection = popup.text_direction;
        const context = St.ThemeContext.get_for_stage(global.stage);
        const originalScale = context.scale_factor;
        for (const scale of [1, 2]) {
            context.scale_factor = scale;
            await delay(250);
            for (const rtl of [false, true]) {
            popup.text_direction = rtl ? Clutter.TextDirection.RTL : Clutter.TextDirection.LTR;
            for (const padding of [0, 24, 48]) {
                button.set_style(`-minimum-hpadding: ${padding}px; -natural-hpadding: ${padding}px;`);
                await delay(100);
                await openMenu(button);
                await delay(60);
                const [bx, by] = button.get_transformed_position();
                const [, bh] = button.get_transformed_size();
                const [mx, my] = popup.get_transformed_position();
                const [visibleX, visibleY] = button.menu.box.get_transformed_position();
                geometry.push({scale, rtl, padding, bx, mx, bottom: by + bh, my, visibleX, visibleY});
                check(Math.abs(bx - mx) <= 1 && Math.abs(my - (by + bh)) <= 1 &&
                    Math.abs(visibleX - bx) <= 1 && Math.abs(visibleY - (by + bh)) <= 1,
                    `aligned scale=${scale} RTL=${rtl} padding=${padding}`, JSON.stringify(geometry.at(-1)));
                button.menu.close({animate: false});
            }
            }
        }
        context.scale_factor = originalScale;
        popup.text_direction = originalDirection;
        button.set_style(originalButtonStyle);
        popup.set_style(originalMenuStyle);
        await delay(100);

        // Ensure the correction also works away from the monitor's left edge.
        const spacer = new St.Widget({width: 180, height: 1});
        Main.panel._leftBox.insert_child_at_index(spacer, 0);
        await delay(80);
        await openMenu(button);
        await delay(80);
        check(Math.abs(button.get_transformed_position()[0] - popup.get_transformed_position()[0]) <= 1,
            'alignment with preceding panel content', JSON.stringify({
                buttonX: button.get_transformed_position()[0], menuX: popup.get_transformed_position()[0],
            }));
        button.menu.close({animate: false});
        spacer.destroy();

        const rightSpacer = new St.Widget({width: 1240, height: 1});
        Main.panel._leftBox.insert_child_at_index(rightSpacer, 0);
        await delay(80);
        await openMenu(button);
        await delay(80);
        const [edgeX] = popup.get_transformed_position();
        const [edgeWidth] = popup.get_transformed_size();
        const area = Main.layoutManager.getWorkAreaForMonitor(Main.layoutManager.findIndexForActor(button));
        check(edgeX >= area.x && edgeX + edgeWidth <= area.x + area.width + 1,
            'menu remains inside monitor near right edge', JSON.stringify({edgeX, edgeWidth, area}));
        button.menu.close({animate: false});
        rightSpacer.destroy();
        await delay(100);

        const keyboard = global.stage.context.get_backend().get_default_seat()
            .create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
        const pressKey = async key => {
            keyboard.notify_keyval(GLib.get_monotonic_time(), key, Clutter.KeyState.PRESSED);
            keyboard.notify_keyval(GLib.get_monotonic_time(), key, Clutter.KeyState.RELEASED);
            await delay(80);
        };
        button.grab_key_focus();
        await pressKey(Clutter.KEY_Return);
        check(button.menu.isOpen, 'keyboard Enter opens menu');
        await pressKey(Clutter.KEY_Down);
        check(popup.contains(global.stage.get_key_focus()), 'keyboard arrow enters menu');
        await pressKey(Clutter.KEY_Escape);
        check(!button.menu.isOpen, 'keyboard Escape closes menu');
        // Allow the stock asynchronous Escape closing animation to finish.
        await delay(250);


        const actions = button._systemActions;
        const oldRestart = actions.activateRestart;
        const oldPower = actions.activatePowerOff;
        let restartCalls = 0;
        let powerCalls = 0;
        actions.activateRestart = () => restartCalls++;
        actions.activatePowerOff = () => powerCalls++;
        try {
            for (const [id, property] of [['restart', 'can-restart'], ['power-off', 'can-power-off']]) {
                actions._actions.get(id).available = true;
                actions.notify(property);
            }
            check(items[2].sensitive && items[3].sensitive, 'power availability enables actions');
            items[0].activate(null);
            items[2].activate(null);
            items[3].activate(null);
            button._lockdown.set_boolean('disable-log-out', false);
            items[5].activate(null);
            await delay(100);
            check(restartCalls === 1 && powerCalls === 1, 'native restart and power-off dispatch');
            const [ok, data] = GLib.file_get_contents(GLib.getenv('CUTECAT_PANEL_TEST_COMMANDS'));
            const commands = new TextDecoder().decode(data).trim().split('\n');
            check(ok && commands.includes('gnome-control-center ') && commands.includes('gnome-session-quit --logout'),
                'settings and confirmed logout dispatch', JSON.stringify(commands));
            for (const [id, property] of [['restart', 'can-restart'], ['power-off', 'can-power-off']]) {
                actions._actions.get(id).available = false;
                actions.notify(property);
            }
            check(!items[2].sensitive && !items[3].sensitive, 'unavailable actions disabled');
            button._lockdown.set_boolean('disable-log-out', true);
            await delay(20);
            check(!items[5].sensitive, 'logout lockdown respected');
            // Also exercise the callback's race guard directly through the signal.
            items[2].emit('activate', null);
            items[3].emit('activate', null);
            items[5].emit('activate', null);
            await delay(20);
            const [, after] = GLib.file_get_contents(GLib.getenv('CUTECAT_PANEL_TEST_COMMANDS'));
            check(restartCalls === 1 && powerCalls === 1 && new TextDecoder().decode(after) === new TextDecoder().decode(data),
                'stale activation cannot bypass capability or logout lockdown');
            const sessionGuard = new InjectionManager();
            sessionGuard.overrideMethod(button, '_userSession', () => () => false);
            try {
                for (const [id, property] of [['restart', 'can-restart'], ['power-off', 'can-power-off']]) {
                    actions._actions.get(id).available = true;
                    actions.notify(property);
                }
                button._lockdown.set_boolean('disable-log-out', false);
                for (const index of [0, 2, 3, 5]) items[index].emit('activate', null);
                await delay(30);
                const [, guarded] = GLib.file_get_contents(GLib.getenv('CUTECAT_PANEL_TEST_COMMANDS'));
                check(restartCalls === 1 && powerCalls === 1 &&
                    new TextDecoder().decode(guarded) === new TextDecoder().decode(data),
                    'all system actions reject stale activation outside user session');
            } finally {
                sessionGuard.clear();
                button._sync();
            }

        } finally {
            actions.activateRestart = oldRestart;
            actions.activatePowerOff = oldPower;
            button._lockdown.set_boolean('disable-log-out', false);
        }

        // Disable while open: no popup actor, panel container or modal grab may remain.
        await openMenu(button);
        await delay(60);
        const oldMenu = button.menu;
        extension.disable();
        check(!Main.panel.statusArea['cutecat-panel@extension'] && !extension._button && !oldMenu.isOpen,
            'disable while menu is open');
        check(!Object.hasOwn(popup, '_reposition') || popup._reposition === Object.getPrototypeOf(popup)._reposition,
            'position override restored');
        manager.start();
        manager._queueUpdate();
        check(!manager._focusId && !manager._updateSource, 'destroyed manager cannot recreate listeners or idle sources');
        check(oldMenu.open({animate: false}) === false, 'destroyed popup cannot reopen');
        oldMenu.destroy();
        check(oldMenu.sourceActor === null, 'repeated popup destruction is harmless');
        const failureBaseline = Main.uiGroup.get_n_children();
        const failureInjection = new InjectionManager();
        failureInjection.overrideMethod(extension, 'getSettings', () => () => { throw new Error('injected schema error'); });
        let failedInit = false;
        try { extension.enable(); } catch { failedInit = true; }
        finally { failureInjection.clear(); }
        check(failedInit && !extension._button && Main.uiGroup.get_n_children() === failureBaseline,
            'schema failure creates no orphan UI');
        const baseline = Main.uiGroup.get_n_children();
        const panelBaseline = Main.panel._leftBox.get_n_children();
        const modalBaseline = Main.modalCount;
        const weak = [];
        const weakManagers = [];
        const weakGlobalMenus = [];
        const weakIcons = [];
        const weakSettings = [];
        button = null;
        System.gc();
        const started = GLib.get_monotonic_time();
        for (let i = 0; i < 200; i++) {
            extension.enable();
            weak.push(new WeakRef(extension._button));
            weakManagers.push(new WeakRef(extension._menuManager));
            extension._menuManager._queueUpdate();
            weakGlobalMenus.push(...extension._menuManager._buttons.map(b => new WeakRef(b)));
            weakIcons.push(new WeakRef(extension._button._icon));
            weakSettings.push(new WeakRef(extension._button._settings));
            iconSettings.set_int('icon', i % 3);
            iconSettings.set_int('menu-icon-size', 16 + i % 17);
            if (i % 10 === 0) {
                extension._button.menu.open({animate: false});
                await delay(10);
            }
            extension.disable();
            iconSettings.set_int('icon', (i + 1) % 3);
            // Emit signals after destruction to expose stale subscriptions.
            actions.notify('can-restart');
            actions.notify('can-power-off');
            if (i % 20 === 0)
                await delay(10);
        }
        await delay(200);
        System.gc();
        await delay(100);
        System.gc();
        const retained = weak.filter(ref => ref.deref() !== undefined).length;
        check(![...SignalTracker.debugGetSignalTrackers().keys()].some(obj => obj.constructor.name === 'MainMenu'),
            'destroyed menus leave no signal trackers');
        check(Main.uiGroup.get_n_children() <= baseline && Main.panel._leftBox.get_n_children() === panelBaseline &&
            Main.modalCount === modalBaseline, '200 lifecycle cycles leave no actors or modal grabs',
            JSON.stringify({baseline, actual: Main.uiGroup.get_n_children(), panelBaseline,
                panelActual: Main.panel._leftBox.get_n_children(), modalBaseline, modalActual: Main.modalCount}));
        check(weakGlobalMenus.length === 1400 && weakGlobalMenus.every(ref => ref.deref() === undefined),
            '1400 global menu buttons collected after 200 enable disable cycles');
        check(weakManagers.every(ref => ref.deref() === undefined), '200 managers and pending focus sources collected');
        check(retained === 0, '200 destroyed buttons garbage collected', `retained=${retained}`);
        check(weakIcons.every(ref => ref.deref() === undefined), '200 destroyed icon actors collected');
        check(weakSettings.every(ref => ref.deref() === undefined), '200 extension settings objects collected');
        results.push({name: 'cycle timing', passed: true,
            details: `${Math.round((GLib.get_monotonic_time() - started) / 1000)} ms, including scheduled waits`});
        extension.enable();
        check(extension._button._icon.gicon.get_file().get_basename() === iconNames[iconSettings.get_int('icon')] &&
            extension._button._icon.icon_size === iconSettings.get_int('menu-icon-size'), 'icon choice and size survive re-enable');
        iconSettings.reset('icon');
        iconSettings.reset('menu-icon-size');
        await runTextAlignmentChecks(extension, check, delay);
        await runLayoutChecks(extension, check, delay);
        await runIndicatorChecks(extension, check, delay);
        check(true, 'indicator suite complete');
    }
}
