// Verify the real Pango/Clutter allocation, including fallback-font metrics.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

export async function runTextAlignmentChecks(extension, check, delay) {
    const {createMenuLabel} = await import(extension.dir.get_child('menuManager.js').get_uri());
    const context = St.ThemeContext.get_for_stage(global.stage);
    const previousScale = context.scale_factor;
    const cache = new Map();
    const samples = ['Nautilus', 'nautilus', 'File', 'Help', '扩展', '文件', 'Cat 猫'];
    const row = new St.BoxLayout({style_class: 'panel-button', height: 28});
    const labels = samples.map(text => createMenuLabel(text, cache));
    labels.forEach(label => {
        label.set_style('padding: 0 12px');
        row.add_child(label);
    });
    Main.uiGroup.add_child(row);
    row.set_position(10, Main.panel.height + 8);
    row.width = 1260;
    const metrics = [];
    for (let attempt = 0; attempt < 100; attempt++) {
        if (extension._menuManager._buttons.slice(0, 2).every(button =>
            button.get_first_child().has_allocation() &&
            Number.isFinite(button.get_first_child().get_transformed_position()[1]))) break;
        await delay(20);
    }
    const native = extension._menuManager._buttons.slice(0, 2).map(button => {
        const label = button.get_first_child(), text = label.clutter_text, layout = text.get_layout();
        const [ink] = layout.get_pixel_extents();
        const [, y] = text.get_transformed_position();
        return {text: label.text, shift: text.translation_y, inkCentre: y + ink.y + ink.height / 2};
    });
    if (/\p{Script=Latin}/u.test(native[0].text) && /\p{Script=Han}/u.test(native[1].text)) {
        const before = Math.abs(native[0].inkCentre - native[0].shift - native[1].inkCentre);
        const after = Math.abs(native[0].inkCentre - native[1].inkCentre);
        check(after <= 1 && after <= before, 'actual panel English caption aligns with Chinese menu', JSON.stringify(native));
    }

    try {
        for (const scale of [1, 2]) {
            context.scale_factor = scale;
            row.height = 28 * scale;
            for (const family of ['Sans', 'Droid Sans']) {
                row.set_style(`font-family: ${family}; font-size: 14px; font-weight: bold; color: black; background-color: white;`);
                await delay(160);
                const current = labels.map(label => {
                    const text = label.clutter_text;
                    const layout = text.get_layout();
                    const [ink, logical] = layout.get_pixel_extents();
                    const [, y] = text.get_transformed_position();
                    return {text: label.text, font: layout.get_font_description()?.to_string(),
                        inkY: ink.y, inkHeight: ink.height, logicalY: logical.y, logicalHeight: logical.height,
                        shift: text.translation_y, inkCentre: y + ink.y + ink.height / 2,
                        baseline: y + layout.get_baseline() / 1024};
                });
                metrics.push({scale, family, current});
                const english = current[0], chinese = current[4];
                const oldDistance = Math.abs((english.inkCentre - english.shift) - chinese.inkCentre);
                const newDistance = Math.abs(english.inkCentre - chinese.inkCentre);
                check(newDistance <= oldDistance + 0.5 && newDistance <= 1.5 * scale,
                    `Latin/CJK visual alignment scale=${scale} font=${family}`, JSON.stringify(current));
                check(Math.abs(current[2].baseline - current[3].baseline) <= 0.5,
                    `Latin descenders preserve a common baseline scale=${scale} font=${family}`);
                check(current[4].shift === 0 && current[5].shift === 0 && current[6].shift === 0,
                    `Chinese and mixed labels keep their original positioning scale=${scale} font=${family}`);
            }
        }
        check(cache.size <= 8, 'font metrics cache remains bounded');
        context.scale_factor = previousScale;
        row.set_style('font-family: Sans; font-size: 14px; font-weight: bold; color: black; background-color: white;');
        row.height = 28;
        await delay(100);
        const resultPath = GLib.getenv('CUTECAT_PANEL_FONT_METRICS');
        if (resultPath) GLib.file_set_contents(resultPath, JSON.stringify(metrics, null, 2));
        const screenshotPath = GLib.getenv('CUTECAT_PANEL_FONT_SCREENSHOT');
        if (screenshotPath) {
            const stream = Gio.File.new_for_path(screenshotPath).replace(null, false, Gio.FileCreateFlags.NONE, null);
            await new Shell.Screenshot().screenshot(false, stream);
            stream.close(null);
        }
    } finally {
        context.scale_factor = previousScale;
        row.destroy();
        cache.clear();
    }
}
