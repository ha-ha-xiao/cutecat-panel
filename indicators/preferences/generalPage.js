// SPDX-License-Identifier: GPL-2.0-or-later
// AppIndicator settings keep their original schema, values and types.
import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';

export const GeneralPage = GObject.registerClass({
    Properties: {
        'tray-position': GObject.ParamSpec.string('tray-position', '', '',
            GObject.ParamFlags.READWRITE | GObject.ParamFlags.EXPLICIT_NOTIFY, 'right'),
    },
}, class CutecatIndicatorGeneralPage extends Adw.PreferencesPage {
    _init(settings, _) {
        super._init({title: _('AppIndicators'), icon_name: 'general-preferences-symbolic'});
        const group = new Adw.PreferencesGroup();
        this._boundRows = [];
        for (const [key, title, subtitle] of [
            ['legacy-tray-enabled', _('Enable Legacy Tray Icons support'), _('Add X11 legacy tray icons to the panel area')],
            ['compact-mode-enabled', _('Compact Mode'), _('Puts tray indicators closer together')],
        ]) {
            const row = new Adw.SwitchRow({title, subtitle});
            settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
            this._boundRows.push([row, 'active']);
            group.add(row);
        }
        for (const [key, title, from, to, step, digits] of [
            ['icon-opacity', _('Opacity'), 0, 255, 1, 0],
            ['icon-saturation', _('Desaturation'), 0, 1, 0.1, 1],
            ['icon-brightness', _('Brightness'), -1, 1, 0.1, 1],
            ['icon-contrast', _('Contrast'), -1, 1, 0.1, 1],
            ['indicator-icon-size', _('Icon Size'), 0, 96, 2, 0],
            ['tray-order', _('Tray Order'), 0, 100, 1, 0],
        ]) {
            const row = Adw.SpinRow.new_with_range(from, to, step);
            row.title = title;
            row.digits = digits;
            settings.bind(key, row, 'value', Gio.SettingsBindFlags.DEFAULT);
            this._boundRows.push([row, 'value']);
            group.add(row);
        }
        this._positions = ['center', 'left', 'right'];
        this._position = new Adw.ComboRow({title: _('Tray Horizontal Alignment'),
            model: Gtk.StringList.new([_('Center'), _('Left'), _('Right')])});
        this._positionId = this._position.connect('notify::selected', () => {
            if (!this._syncing) this.tray_position = this._positions[this._position.selected];
        });
        settings.bind('tray-pos', this, 'tray-position', Gio.SettingsBindFlags.DEFAULT);
        group.add(this._position);
        this.add(group);
    }

    release() {
        if (this._positionId) {
            this._position.disconnect(this._positionId);
            this._positionId = 0;
        }
        Gio.Settings.unbind(this, 'tray-position');
        Gio.Settings.unbind(this, 'sensitive');
        for (const [row, property] of this._boundRows ?? []) {
            Gio.Settings.unbind(row, property);
            Gio.Settings.unbind(row, 'sensitive');
        }
        this._boundRows = [];
    }

    get tray_position() { return this._trayPosition ?? 'right'; }
    set tray_position(value) {
        if (this._trayPosition === value) return;
        this._trayPosition = value;
        this._syncing = true;
        this._position.selected = Math.max(0, this._positions.indexOf(value));
        this._syncing = false;
        this.notify('tray-position');
    }
});
