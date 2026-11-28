// Verify allocated geometry, including startup before any setting is toggled.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

export async function runCompactChecks(button, settings, check, delay, kind = 'SNI') {
    const context = St.ThemeContext.get_for_stage(global.stage);
    const originalScale = context.scale_factor;
    const keys = ['compact-mode-enabled', 'indicator-icon-size'];
    const original = keys.map(key => settings.get_user_value(key));
    const snapshots = [];
    const measure = name => {
        const row = {name, scale: context.scale_factor,
            compact: settings.get_boolean('compact-mode-enabled'),
            userCompactValue: settings.get_user_value('compact-mode-enabled')?.get_boolean() ?? null,
            configuredSize: settings.get_int('indicator-icon-size'),
            iconWidth: button.icon.width, buttonWidth: button.width,
            naturalWidth: button.get_preferred_width(-1)[1]};
        snapshots.push(row);
        return row;
    };
    const close = (a, b) => Math.abs(a - b) <= 1;
    const validSize = row => close(row.iconWidth, (row.configuredSize || 16) * row.scale);
    const reduced = (off, on) => on.naturalWidth < off.naturalWidth &&
        on.buttonWidth <= off.buttonWidth &&
        (off.buttonWidth < off.naturalWidth - 1 || on.buttonWidth < off.buttonWidth);
    const toggle = async enabled => {
        settings.set_boolean('compact-mode-enabled', enabled);
        await delay(120);
        return measure(enabled ? 'compact' : 'expanded');
    };
    try {
        Main.overview.hide();
        await delay(200);
        const initial = measure('initial');
        check(validSize(initial), `${kind} startup icon geometry matches the configured/default size`, JSON.stringify(initial));
        const expanded = await toggle(false);
        const compact = await toggle(true);
        check(validSize(expanded) && validSize(compact) && reduced(expanded, compact),
            `${kind} compact mode reduces actual button width without changing icon size`, JSON.stringify([expanded, compact]));
        const matching = initial.compact ? compact : expanded;
        check(close(initial.buttonWidth, matching.buttonWidth),
            `${kind} startup layout matches the same setting after toggling`, JSON.stringify([initial, matching]));
        for (const scale of [1, 2]) {
            context.scale_factor = scale;
            await delay(150);
            for (const size of [0, 22, 32]) {
                settings.set_int('indicator-icon-size', size);
                await delay(150);
                const off = await toggle(false);
                const on = await toggle(true);
                const again = await toggle(false);
                check([off, on, again].every(validSize) && reduced(off, on) &&
                    close(off.buttonWidth, again.buttonWidth),
                `${kind} compact toggles preserve size ${size} at scale ${scale}`, JSON.stringify([off, on, again]));
            }
        }
        context.scale_factor = originalScale;
        settings.set_int('indicator-icon-size', initial.configuredSize);
        const beforeTheme = await toggle(true);
        Main.loadTheme();
        await delay(250);
        const afterTheme = measure('theme reload');
        check(validSize(afterTheme) && close(beforeTheme.buttonWidth, afterTheme.buttonWidth),
            `${kind} theme reload preserves compact geometry`, JSON.stringify([beforeTheme, afterTheme]));
        const path = GLib.getenv('CUTECAT_PANEL_COMPACT_METRICS');
        if (path) {
            GLib.file_set_contents(path, JSON.stringify(snapshots, null, 2));
            const stream = Gio.File.new_for_path(`${path}.png`).replace(null, false, Gio.FileCreateFlags.NONE, null);
            await new Shell.Screenshot().screenshot(false, stream);
            stream.close(null);
        }
    } finally {
        context.scale_factor = originalScale;
        keys.forEach((key, index) => {
            if (original[index] === null) settings.reset(key);
            else settings.set_value(key, original[index]);
        });
        await delay(150);
    }
}
