import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Clutter from 'gi://Clutter';
import System from 'system';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {runCompactChecks} from './compact-checks.js';

export async function runLegacyChecks(extension, check, delay) {
    Main.overview.hide();
    await delay(200);
    const Icons = await import(extension.dir.get_child('indicators').get_child('indicatorStatusIcon.js').get_uri());
    const wait = async (predicate, message) => {
        const until = GLib.get_monotonic_time() + 8000000;
        while (!predicate()) {
            if (GLib.get_monotonic_time() > until) throw new Error(message);
            await delay(50);
        }
    };
    const settings = extension.getSettings();
    settings.set_boolean('legacy-tray-enabled', true);
    const launcher = new Gio.SubprocessLauncher({flags: Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE});
    launcher.setenv('GDK_BACKEND', 'x11', true);
    const child = launcher.spawnv(['python3', GLib.getenv('CUTECAT_PANEL_LEGACY_SCRIPT')]);
    try {
        await wait(() => Icons.getTrayIcons().length > 0, `real XEmbed icon missing; DISPLAY=${GLib.getenv('DISPLAY')}`);
        check(Icons.getTrayIcons()[0].icon.constructor.name.includes('TrayIcon'), 'real GTK3 XEmbed client embeds into native Shell TrayIcon');
        await delay(200);
        await runCompactChecks(Icons.getTrayIcons()[0], settings, check, delay, 'XEmbed');
        settings.set_int('indicator-icon-size', 22);
        await delay(100);
        check(Icons.getTrayIcons()[0].icon.width >= 22, 'legacy XEmbed icon size updates live');
        await delay(200);
        settings.set_boolean('legacy-tray-enabled', false);
        await wait(() => Icons.getTrayIcons().length === 0, 'legacy toggle failed to remove icon');
        await delay(100);
        settings.set_boolean('legacy-tray-enabled', true);
        await wait(() => Icons.getTrayIcons().length === 1, 'legacy toggle failed to recover icon');
        check(true, 'legacy support switch detaches and re-embeds existing XEmbed client');
        await delay(500);
        const button = Icons.getTrayIcons()[0];
        await wait(() => button.has_allocation(), 'legacy icon never allocated');
        const [x, y] = button.get_transformed_position();
        const [width, height] = button.get_transformed_size();
        let presses = 0, releases = 0;
        const capture = global.stage.connect('captured-event', (_stage, event) => {
            if ([Clutter.EventType.BUTTON_PRESS, Clutter.EventType.BUTTON_RELEASE].includes(event.type()))
                console.log('LEGACY_CAPTURE', event.type(), event.get_button(), JSON.stringify(event.get_coords()));
            return Clutter.EVENT_PROPAGATE;
        });
        button.connect('button-press-event', () => { presses++; });
        button.connect('button-release-event', () => { releases++; });
        const target = global.stage.get_actor_at_pos(Clutter.PickMode.REACTIVE, x + width / 2, y + height / 2);
        console.log('LEGACY_CLICK_GEOMETRY', JSON.stringify({x,y,width,height,mapped:button.mapped,target:target?.toString(),contains:button.contains(target),display:GLib.getenv('DISPLAY')}));
        const pointer = global.stage.context.get_backend().get_default_seat().create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
        // Move out of the GNOME hot-corner barrier before traversing the panel.
        pointer.notify_relative_motion(GLib.get_monotonic_time(), 0, 100);
        await delay(100);
        let [pointerX, pointerY] = global.get_pointer();
        pointer.notify_relative_motion(GLib.get_monotonic_time(), x + width / 2 - pointerX, 0);
        await delay(100);
        [pointerX, pointerY] = global.get_pointer();
        pointer.notify_relative_motion(GLib.get_monotonic_time(), 0, y + height / 2 - pointerY);
        await delay(100);
        console.log('LEGACY_POINTER', JSON.stringify(global.get_pointer()));
        pointer.notify_button(GLib.get_monotonic_time(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.PRESSED);
        await delay(100);
        pointer.notify_button(GLib.get_monotonic_time(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.RELEASED);
        await delay(400);
        console.log('LEGACY_CLICK_COUNTS', presses, releases);
        global.stage.disconnect(capture);
        child.force_exit();
        const [ok, output, errors] = await new Promise((resolve, reject) => child.communicate_utf8_async(null, null, (process, result) => {
            try { resolve(process.communicate_utf8_finish(result)); } catch (error) { reject(error); }
        }));
        check(ok && output.includes('"activated": true'), 'legacy panel pointer click reaches real GTK3 client', `${output}\n${errors}`);
        await wait(() => Icons.getTrayIcons().length === 0, 'legacy client exit kept icon');
        check(true, 'real legacy client exit removes native panel icon');
        const weak = [];
        for (let cycle = 0; cycle < 20; cycle++) {
            weak.push(new WeakRef(extension._indicators._tray._tray));
            settings.set_boolean('legacy-tray-enabled', false);
            settings.set_boolean('legacy-tray-enabled', true);
        }
        System.gc(); await delay(100); System.gc(); await delay(100);
        check(weak.every(ref => ref.deref() === undefined), '20 native legacy tray managers collected after setting toggles');
    } finally {
        child.force_exit();
        settings.reset('indicator-icon-size');
        settings.reset('legacy-tray-enabled');
    }
}
