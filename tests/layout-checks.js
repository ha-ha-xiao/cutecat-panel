// Exercise the merged extension, including its menus, in a disposable Shell.
import GObject from 'gi://GObject';
import GLib from 'gi://GLib';
import St from 'gi://St';
import System from 'system';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

export async function runLayoutChecks(extension, check, delay) {
    extension.disable();
    const settings = extension.getSettings();
    const {panel} = Main;
    const right = panel._rightBox;
    const activitiesButton = panel.statusArea.activities;
    const activities = activitiesButton.container;
    const dateMenu = panel.statusArea.dateMenu;
    const clock = dateMenu.container;
    const originalClock = dateMenu._clockDisplay;
    const originalLabelActor = dateMenu.label_actor;
    const originalParent = activities.get_parent();
    const originalIndex = originalParent.get_children().indexOf(activities);
    const clockParent = clock.get_parent();
    const clockIndex = clockParent.get_children().indexOf(clock);
    const originalVisible = originalClock.visible;
    const bannerAlignment = Main.messageTray.bannerAlignment;
    const baselineChildren = originalClock.get_parent().get_n_children();
    const baselineLeft = panel._leftBox.get_n_children();
    const baselineRight = right.get_n_children();
    const assert = (value, message) => { if (!value) throw new Error(message); };
    function restored() {
        assert(activities.get_parent() === originalParent, 'workspace parent not restored');
        assert(originalParent.get_children().indexOf(activities) === originalIndex, 'workspace index not restored');
        assert(clock.get_parent() === clockParent, 'clock parent not restored');
        assert(clockParent.get_children().indexOf(clock) === clockIndex, 'clock index not restored');
        assert(originalClock.visible === originalVisible, 'clock visibility not restored');
        assert(dateMenu.label_actor === originalLabelActor, 'accessibility actor not restored');
        assert(originalClock.get_parent().get_n_children() === baselineChildren, 'clock actor leak');
        assert(Main.messageTray.bannerAlignment === bannerAlignment, 'banner alignment not restored');
        assert(panel._leftBox.get_n_children() === baselineLeft && right.get_n_children() === baselineRight,
            'panel child leak');
        assert(!extension._panelLayout && !extension._button && !extension._menuManager, 'extension retained resources');
    }
    function stop() {
        const layout = extension._panelLayout;
        const ids = [layout._formatId, layout._positionId, layout._workspacePositionId];
        const ownSettings = layout._settings;
        const modeId = layout._modeId;
        const childId = layout._rightChildId;
        const clockIds = [layout._clockId, layout._timezoneId].filter(Boolean);
        const idleId = layout._placementId;
        let destroyed = !layout._label;
        layout._label?.connect('destroy', () => { destroyed = true; });
        extension.disable();
        assert(destroyed, 'custom clock label was not destroyed');
        for (const id of ids)
            assert(!GObject.signal_handler_is_connected(ownSettings, id), 'settings signal leak');
        assert(!Main.sessionMode.signalHandlerIsConnected(modeId), 'session signal leak');
        assert(!GObject.signal_handler_is_connected(right, childId), 'panel signal leak');
        for (const id of clockIds)
            assert(!GObject.signal_handler_is_connected(dateMenu._clock, id), 'wall clock signal leak');
        if (idleId)
            assert(!GLib.MainContext.default().find_source_by_id(idleId), 'GLib idle leak');
        assert(!layout._state && !layout._settings && !layout._label && !layout._workspaceState,
            'layout retained actors or settings');
        restored();
    }
    for (const format of [false, true]) {
        for (const move of [false, true]) {
            for (const workspaces of [false, true]) {
                settings.set_boolean('iso-format', format);
                settings.set_boolean('move-clock-right', move);
                settings.set_boolean('move-workspaces-right', workspaces);
                extension.enable();
                const layout = extension._panelLayout;
                assert(activities.get_parent() === (workspaces ? right : originalParent), 'workspace placement');
                if (workspaces) assert(right.get_first_child() === activities, 'workspace order');
                assert(clock.get_parent() === (move ? right : clockParent), 'clock placement');
                if (move) assert(clock.get_next_sibling() === panel.statusArea.quickSettings.container, 'clock order');
                assert(Boolean(layout._label) === format, 'format setting');
                if (format) assert(/\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(layout._label.text), 'ISO text');
                const state = layout._state;
                const id = layout._clockId;
                layout.enable();
                extension.enable();
                assert(layout._state === state && layout._clockId === id, 'repeated enable changed resource ownership');
                stop();
            }
        }
    }
    check(true, 'all 8 merged settings combinations restore exact layout and accessibility');
    settings.set_boolean('iso-format', true);
    settings.set_boolean('move-clock-right', true);
    settings.set_boolean('move-workspaces-right', true);
    extension.enable();
    settings.set_boolean('move-clock-right', false);
    assert(clock.get_parent() === clockParent, 'renamed clock setting did not restore clock immediately');
    settings.set_boolean('move-clock-right', true);
    assert(clock.get_parent() === right, 'renamed clock setting did not move clock immediately');
    check(true, 'renamed clock key applies both live positions immediately');
    for (let i = 0; i < 50; i++) {
        for (const key of ['iso-format', 'move-clock-right', 'move-workspaces-right']) {
            settings.set_boolean(key, false);
            settings.set_boolean(key, true);
        }
        // Rebuild the menus while Activities is moved, exposing index errors.
        extension._menuManager.clear();
        extension._menuManager.updateMenuForWindow(null);
    }
    assert(right.get_first_child() === activities, 'live toggle ordering');
    const extra = new St.Widget();
    right.insert_child_at_index(extra, 0);
    assert(extension._panelLayout._placementId > 0, 'status icon placement not queued');
    await delay(50);
    check(right.get_first_child() === activities, 'dynamic workspace placement', JSON.stringify({
        children: right.get_children().map(child => ({name: child.toString(), activities: child === activities, extra: child === extra})),
        settings: settings.get_boolean('move-workspaces-right'), idle: extension._panelLayout._placementId,
        workspaceParent: activities.get_parent()?.toString(),
    }));
    extra.destroy();
    check(true, '150 live settings toggles with application menu rebuilds and new status icon');
    const between = new St.Widget();
    right.insert_child_below(between, panel.statusArea.quickSettings.container);
    await delay(50);
    assert(clock.get_next_sibling() === panel.statusArea.quickSettings.container,
        'later status icon displaced clock from Quick Settings');
    between.destroy();
    check(true, 'later status icons preserve clock adjacency to Quick Settings');

    const settleCalendar = async () => {
        const deadline = GLib.get_monotonic_time() + 3000000;
        while (dateMenu._eventSource?._dbusProxy && !dateMenu._eventSource._initialized &&
               GLib.get_monotonic_time() < deadline) await delay(20);
        await delay(250);
    };
    await settleCalendar();
    for (let i = 0; i < 20; i++) {
        Main.sessionMode.emit('updated');
        assert(right.get_first_child() === activities && clock.get_parent() === right, 'session rebuild placement');
        // Let native calendar D-Bus initialisation finish before replacing it.
        await settleCalendar();
    }
    stop();
    check(true, '20 actual session panel rebuilds and restoration');
    delete panel.statusArea.activities;
    try {
        extension.enable();
        assert(!extension._panelLayout._workspaceState, 'missing workspace was created');
        panel.statusArea.activities = activitiesButton;
        extension._panelLayout._updateWorkspacePosition(true);
        assert(right.get_first_child() === activities, 'late workspace placement');
        stop();
    } finally {
        panel.statusArea.activities = activitiesButton;
    }
    check(true, 'missing and late workspace indicator');
    const {PanelLayout} = await import(extension.dir.get_child('panelLayout.js').get_uri());
    const update = PanelLayout.prototype._updateWorkspacePosition;
    PanelLayout.prototype._updateWorkspacePosition = function (...args) {
        update.apply(this, args);
        throw new Error('injected merged enable failure');
    };
    let caught = false;
    try { extension.enable(); } catch (error) { caught = error.message === 'injected merged enable failure'; }
    finally { PanelLayout.prototype._updateWorkspacePosition = update; }
    assert(caught, 'failure injection did not run');
    restored();
    extension.disable();
    check(true, 'partial layout enable failure rolls back menus, clock and workspaces');
    extension.enable();
    const pending = new St.Widget();
    right.insert_child_at_index(pending, 0);
    // This extra actor belongs to the test and must not enter baseline counts.
    const layout = extension._panelLayout;
    const idleId = layout._placementId;
    extension.disable();
    assert(idleId && !GLib.MainContext.default().find_source_by_id(idleId), 'pending placement was not removed');
    pending.destroy();
    await delay(50);
    restored();
    check(true, 'disable cancels pending workspace placement');
    // The system clock emits for wall time/timezone changes and resume as well
    // as minute boundaries; force stale markup to prove both notifications work.
    extension.enable();
    const active = extension._panelLayout;
    active._label.text = 'stale';
    active._lastMarkup = null;
    dateMenu._clock.notify('clock');
    assert(active._label.text !== 'stale', 'system clock notification ignored');
    active._label.text = 'stale timezone';
    active._lastMarkup = null;
    dateMenu._clock.notify('timezone');
    assert(active._label.text !== 'stale timezone', 'timezone notification ignored');
    let updates = 0;
    const markupMethod = active._label.clutter_text.set_markup;
    active._label.clutter_text.set_markup = function (...args) {
        updates++;
        return markupMethod.apply(this, args);
    };
    for (let i = 0; i < 20; i++) dateMenu._clock.notify('clock');
    assert(updates === 0, 'same-minute notifications trigger unnecessary label updates');
    stop();
    check(true, 'system clock/timezone updates reuse existing clock and skip identical markup');
    extension.enable();
    const retiring = extension._panelLayout;
    const clockIds = [retiring._clockId, retiring._timezoneId];
    retiring._label.destroy();
    assert(retiring._label === null && !retiring._clockId && !retiring._timezoneId &&
        clockIds.every(id => !GObject.signal_handler_is_connected(dateMenu._clock, id)),
    'destroyed clock label retained a notification handler');
    dateMenu._clock.notify('clock');
    dateMenu._clock.notify('timezone');
    retiring._tick();
    settings.set_boolean('iso-format', false);
    assert(dateMenu.label_actor === originalLabelActor, 'native clock accessibility was not restored');
    settings.set_boolean('iso-format', true);
    assert(retiring._label && /\d{4}-\d{2}-\d{2}/.test(retiring._label.text), 'clock did not recover after label destruction');
    stop();
    check(true, 'external clock label destruction disconnects notifications and permits safe recovery');
    const memory = [];
    const sample = async cycles => {
        System.gc();
        await delay(100);
        System.gc();
        await delay(100);
        const [, bytes] = GLib.file_get_contents('/proc/self/status');
        memory.push({cycles, rssKiB: Number(new TextDecoder().decode(bytes).match(/VmRSS:\s+(\d+)/)[1])});
    };
    // Every cycle creates the full system menu, seven app menus and the clock.
    for (let i = 0; i < 100; i++) { extension.enable(); stop(); }
    await delay(100);
    await sample(0);
    const weak = [];
    for (let batch = 1; batch <= 4; batch++) {
        for (let i = 0; i < 250; i++) {
            extension.enable();
            weak.push(new WeakRef(extension._panelLayout));
            weak.push(new WeakRef(extension._panelLayout._label));
            stop();
        }
        await delay(100);
        await sample(batch * 250);
    }
    await delay(100);
    System.gc();
    assert(weak.every(ref => ref.deref() === undefined), 'layout controller or label retained after cycles');
    check(true, '1000 measured merged lifecycle cycles release all layout signals, sources and actors', JSON.stringify(memory));
    extension.enable();
    const initial = extension._panelLayout._label.text;
    const now = GLib.DateTime.new_now_local();
    await delay((61 - now.get_second()) * 1000);
    assert(extension._panelLayout._label.text !== initial, 'real minute update did not run');
    stop();
    check(true, 'real minute boundary updates ISO time and cleanup still succeeds');
    for (const key of ['iso-format', 'move-clock-right', 'move-workspaces-right']) settings.reset(key);
    extension.enable();
}
