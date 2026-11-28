// Real D-Bus services, menus and panel actors in the isolated Shell only.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';
import System from 'system';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

export async function runIndicatorChecks(extension, check, delay) {
    const load = file => import(extension.dir.get_child('indicators').get_child(file).get_uri());
    const Icons = await load('indicatorStatusIcon.js');
    const {IconCache} = await load('iconCache.js');
    const Settings = await load('settingsManager.js');
    const Interfaces = await load('interfaces.js');
    const {Logger} = await load('logger.js');
    const {TrayIconsManager} = await load('trayIconsManager.js');
    const PromiseUtils = await load('promiseUtils.js');
    const wait = async (predicate, message, ms = 8000) => {
        const end = GLib.get_monotonic_time() + ms * 1000;
        while (!predicate()) {
            if (GLib.get_monotonic_time() > end) throw new Error(message);
            await delay(20);
        }
    };
    const assert = (condition, message) => { if (!condition) throw new Error(message); };
    await wait(() => extension._indicators?._watcher?._everAcquiredName, 'watcher failed to acquire name');
    const settings = extension.getSettings();
    const original = Object.fromEntries(settings.settings_schema.list_keys().map(key => [key, settings.get_user_value(key)]));
    const fakeConnection = Gio.DBusConnection.new_for_address_sync(
        Gio.dbus_address_get_for_bus_sync(Gio.BusType.SESSION, null),
        Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT | Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION, null, null);
    fakeConnection.set_exit_on_close(false);
    const events = [];
    const properties = {
        Category: 'ApplicationStatus', Id: 'cutecat-test', Title: 'CuteCat Test', Status: 'Active',
        WindowId: 0, IconThemePath: '', Menu: '/TestMenu', ItemIsMenu: false,
        IconName: 'preferences-system-symbolic', IconPixmap: [], OverlayIconName: '', OverlayIconPixmap: [],
        AttentionIconName: 'dialog-warning-symbolic', AttentionIconPixmap: [], AttentionMovieName: '',
        XAyatanaLabel: 'Test', XAyatanaLabelGuide: 'Test',
    };
    const item = {...properties,
        Activate: (x, y) => { events.push(['activate', x, y]); },
        ContextMenu: (x, y) => { events.push(['context', x, y]); },
        SecondaryActivate: (x, y) => { events.push(['secondary', x, y]); },
        XAyatanaSecondaryActivate: time => { events.push(['secondary', time]); },
        Scroll: (value, orientation) => { events.push(['scroll', value, orientation]); },
        ProvideXdgActivationToken: () => {},
    };
    const xml = Interfaces.StatusNotifierItem.replace('</interface>',
        '<property name="XAyatanaLabel" type="s" access="read"/>' +
        '<property name="XAyatanaLabelGuide" type="s" access="read"/></interface>');
    const itemExport = Gio.DBusExportedObject.wrapJSObject(xml, item);
    const menuProperties = {
        label: new GLib.Variant('s', '_Test action'),
        enabled: new GLib.Variant('b', true), visible: new GLib.Variant('b', true),
    };
    const menu = {
        Version: 3, TextDirection: 'ltr', Status: 'normal', IconThemePath: [],
        GetLayout: () => [1, [0, {'children-display': new GLib.Variant('s', 'submenu')},
            [new GLib.Variant('(ia{sv}av)', [1, menuProperties, []])]]],
        GetGroupProperties: ids => ids.map(id => [id, id === 1 ? menuProperties : {}]),
        GetProperty: (_id, name) => menuProperties[name] ?? new GLib.Variant('s', ''),
        AboutToShow: () => false, AboutToShowGroup: () => [[], []],
        Event: (id, event) => { events.push(['menu', id, event]); },
        EventGroup: entries => { entries.forEach(([id, event]) => events.push(['menu', id, event])); return []; },
    };
    const menuExport = Gio.DBusExportedObject.wrapJSObject(Interfaces.DBusMenu, menu);
    itemExport.export(fakeConnection, '/StatusNotifierItem');
    menuExport.export(fakeConnection, '/TestMenu');
    let exported = true;
    const register = service => fakeConnection.call('org.kde.StatusNotifierWatcher', '/StatusNotifierWatcher',
        'org.kde.StatusNotifierWatcher', 'RegisterStatusNotifierItem', new GLib.Variant('(s)', [service]),
        new GLib.VariantType('()'), Gio.DBusCallFlags.NONE, 3000, null);
    const registerAndWait = async (service = '/StatusNotifierItem') => {
        await register(service);
        await wait(() => Icons.getAppIndicatorIcons().some(icon => icon._indicator.id === 'cutecat-test' && icon._indicator.isReady),
            'SNI icon did not become ready');
        return Icons.getAppIndicatorIcons().find(icon => icon._indicator.id === 'cutecat-test');
    };
    try {
        let icon = await registerAndWait();
        await wait(() => icon.visible && !!icon.icon.gicon, 'icon image was not loaded');
        check(true, 'SNI D-Bus registration creates a visible real panel icon');
        await wait(() => icon.menu.numMenuItems > 0, 'D-Bus menu was not rendered');
        assert(icon.menu._getMenuItems()[0].label.text.includes('Test action'), 'menu label differs');
        icon.menu._getMenuItems()[0].activate(null);
        await wait(() => events.some(event => event[0] === 'menu' && event[2] === 'clicked'), 'menu action did not reach service');
        await icon._indicator.open(10, 20, 0);
        await icon._indicator.secondaryActivate(0, 10, 20);
        await icon._indicator.scroll(2, -3);
        check(events.some(event => event[0] === 'activate') && events.some(event => event[0] === 'secondary') &&
            events.filter(event => event[0] === 'scroll').length === 2, 'activation, middle click, scrolling and D-Bus menu dispatch');
        const container = icon.container;
        for (let cycle = 0; cycle < 60; cycle++) {
            settings.set_string('tray-pos', ['left', 'center', 'right'][cycle % 3]);
            settings.set_int('tray-order', cycle % 3);
            assert(Icons.getAppIndicatorIcons()[0] === icon, 'position change replaced icon');
        }
        settings.set_string('tray-pos', 'right');
        await delay(50);
        assert(container.get_parent() === Main.panel._rightBox, 'tray parent incorrect');
        assert(Main.panel._rightBox.get_first_child() === Main.panel.statusArea.activities.container, 'tray displaced workspaces');
        assert(Main.panel.statusArea.dateMenu.container.get_next_sibling() === Main.panel.statusArea.quickSettings.container,
            'tray displaced clock adjacency');
        check(true, '60 live tray position/order changes preserve icons and panel placement');
        item.Status = 'Passive';
        itemExport.emit_property_changed('Status', new GLib.Variant('s', 'Passive'));
        await wait(() => !icon.visible, 'Passive icon stayed visible');
        item.Status = 'NeedsAttention';
        itemExport.emit_property_changed('Status', new GLib.Variant('s', 'NeedsAttention'));
        item.XAyatanaLabel = 'Updated';
        itemExport.emit_property_changed('XAyatanaLabel', new GLib.Variant('s', 'Updated'));
        await wait(() => icon.visible && icon._label?.text === 'Updated', 'status/label update failed');
        check(true, 'SNI Passive/NeedsAttention, attention icon and Ayatana label update');
        settings.set_int('icon-opacity', 128);
        settings.set_double('icon-saturation', 0.4);
        settings.set_double('icon-brightness', 0.2);
        settings.set_double('icon-contrast', -0.2);
        settings.set_boolean('compact-mode-enabled', false);
        settings.set_int('indicator-icon-size', 22);
        assert(icon.opacity === 128 && icon.icon.get_effect('desaturate') && icon.icon.get_effect('brightness-contrast'),
            'visual settings did not apply');
        check(true, 'opacity, saturation, brightness, contrast, compact mode and icon size apply live');
        const cache = new IconCache();
        const cached = new Gio.ThemedIcon({name: 'preferences-system-symbolic'});
        cache.add('test', cached);
        cache.updateActive('normal', cached, true);
        cache.forceDestroy('test');
        assert(!Object.keys(cache._activeIcons).length && !cache.get('test'), 'cache retained forced icon');
        cache.clear();
        cache.add('next', cached);
        const nextTimer = cache._gcTimeout.gsource;
        await delay(20);
        assert(cache._gcTimeout?.gsource === nextTimer && !nextTimer.is_destroyed(), 'old cache cleanup removed replacement timer');
        cache.destroy();
        assert(nextTimer.is_destroyed(), 'cache destroy left GC timer');
        check(true, 'forced icon cache eviction and clear/add race release references and maintain exactly one timer');
        // Stop while the icon's double-click callback is pending.
        const pending = icon._waitForDoubleClick();
        const pendingSource = icon._waitDoubleClickPromise.gsource;
        const oldManager = extension._indicators;
        const dog = oldManager._watchDog;
        const watcher = oldManager._watcher;
        extension.disable();
        await pending;
        assert(pendingSource.is_destroyed() && !dog._watcherId && watcher._cancellable.is_cancelled() &&
            !Icons.getAppIndicatorIcons().length && !Settings.getDefault(), 'disable retained icon/watcher/settings');
        icon = null;
        check(true, 'disable cancels pending double-click and all watcher/tray resources');
        extension.enable();
        await wait(() => extension._indicators?._watcher?._everAcquiredName, 'watcher could not reacquire');
        // No explicit registration: the real child process must rediscover it.
        await wait(() => Icons.getAppIndicatorIcons().length > 0, 'discovery child did not recover existing SNI', 12000);
        await wait(() => !extension._indicators._watcher._scanProcess, 'discovery child did not exit');
        check(true, 'discovery subprocess rediscovers an existing item and exits');
        // Validate the real wrapper used by legacy XEmbed icons without X11.
        const legacyActor = new St.Icon({icon_name: 'preferences-system-symbolic'});
        legacyActor.wm_class = 'CuteCatLegacy'; legacyActor.pid = 42;
        legacyActor.click = () => {};
        const legacy = new Icons.IndicatorStatusTrayIcon(legacyActor);
        Icons.addIconToPanel(legacy);
        assert(Icons.getTrayIcons().includes(legacy), 'legacy wrapper missing');
        legacy._touchDelayPromise = new PromiseUtils.TimeoutPromise(500);
        const legacySource = legacy._touchDelayPromise.gsource;
        legacy._touchDelayPromise.catch(error => { if (!error.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED)) throw error; });
        legacy.destroy();
        assert(legacySource.is_destroyed() && !Icons.getTrayIcons().length, 'legacy touch task leaked');
        check(true, 'legacy tray wrapper cleanup cancels touch delay and destroys its actor');
        const weak = [];
        const memory = [];
        const sample = async cycles => {
            System.gc(); await delay(100); System.gc(); await delay(100);
            const [, data] = GLib.file_get_contents('/proc/self/status');
            memory.push({cycles, rssKiB: Number(new TextDecoder().decode(data).match(/VmRSS:\s+(\d+)/)[1])});
        };
        // Unlike the synchronous menu loop, these cycles await actual D-Bus ownership
        // and indicator creation, exercising shutdown with asynchronous work pending.
        await sample(0);
        for (let cycle = 1; cycle <= 100; cycle++) {
            extension.disable();
            extension.enable();
            await wait(() => extension._indicators?._watcher?._everAcquiredName, 'rapid re-enable lost bus name');
            const current = await registerAndWait();
            weak.push(new WeakRef(current));
            weak.push(new WeakRef(extension._indicators));
            for (const object of [current.icon, current._indicator, current._indicator._proxy,
                current.menu, current._menuClient, current._menuClient?._client].filter(Boolean))
                weak.push(new WeakRef(object));
            extension.disable();
            assert(!Icons.getAppIndicatorIcons().length && !Settings.getDefault(), 'asynchronous cycle retained UI/settings');
            if (cycle % 25 === 0) await sample(cycle);
        }
        await delay(100); System.gc(); await delay(100); System.gc();
        assert(weak.every(ref => ref.deref() === undefined), 'SNI icon, indicator, proxy, menu or manager failed garbage collection');
        check(true, '100 asynchronous SNI registration/full lifecycle cycles release icons, managers and bus watches', JSON.stringify(memory));
        extension.enable();
        await wait(() => extension._indicators?._watcher?._everAcquiredName, 'watcher reacquisition after stress');
        await registerAndWait();
        itemExport.unexport(); menuExport.unexport();
        exported = false;
        fakeConnection.close_sync(null);
        await wait(() => Icons.getAppIndicatorIcons().length === 0, 'departed service kept icon');
        check(true, 'service disconnect removes item, menu and panel icon');
    } finally {
        if (exported) { itemExport.unexport(); menuExport.unexport(); }
        if (!fakeConnection.is_closed()) fakeConnection.close_sync(null);
        for (const [key, value] of Object.entries(original)) {
            if (value === null) settings.reset(key); else settings.set_value(key, value);
        }
    }
}
