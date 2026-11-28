// SPDX-License-Identifier: GPL-3.0-or-later
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import * as SystemActions from 'resource:///org/gnome/shell/misc/systemActions.js';
import {MainMenu} from './alignedMenu.js';
import {MenuManager} from './menuManager.js';
import {IndicatorManager} from './indicators/manager.js';
import {PanelLayout} from './panelLayout.js';
import {getPanelSettings} from './settings.js';
import * as Util from 'resource:///org/gnome/shell/misc/util.js';
import {Extension, gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';

const CutecatPanelButton = GObject.registerClass(
class CutecatPanelButton extends PanelMenu.Button {
    _init(extension, settings) {
        super._init(0, _('Main Menu'), true);
        this.setMenu(new MainMenu(this));
        // PopupDummyMenu used by dontCreateMenu sets this delegate to itself.
        this._delegate = this;
        this._settings = settings;
        this._icons = [
            'activities_apple_black.svg',
            'activities_apple_white.svg',
            'activities_gnome_logo.svg',
        ].map(name => new Gio.FileIcon({file: extension.dir.get_child('Resources').get_child(name)}));
        this._icon = new St.Icon({style_class: 'cutecat-panel-icon'});
        this.add_child(this._icon);
        this._settings.connectObject(
            'changed::icon', () => this._syncIcon(),
            'changed::menu-icon-size', () => this._syncIcon(), this);
        this._syncIcon();

        this._systemActions = SystemActions.getDefault();
        this._lockdown = new Gio.Settings({schema_id: 'org.gnome.desktop.lockdown'});

        this._settingsItem = this.menu.addAction(_('Settings'), () => {
            if (!this._userSession() || !Main.sessionMode.allowSettings)
                return;
            Main.overview.hide();
            Util.spawn(['gnome-control-center']);
        });
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        this._restartItem = this.menu.addAction(_('Restart…'), () => {
            if (this._userSession() && this._systemActions.canRestart)
                this._systemActions.activateRestart();
        });
        this._powerOffItem = this.menu.addAction(_('Power Off…'), () => {
            if (this._userSession() && this._systemActions.canPowerOff)
                this._systemActions.activatePowerOff();
        });
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        this._logoutItem = this.menu.addAction(_('Log Out…'), () => {
            if (!this._userSession() || this._lockdown.get_boolean('disable-log-out'))
                return;
            Main.overview.hide();
            // SystemActions.canLogout also hides logout for single-user systems.
            // Keep the requested item usable there, while respecting lockdown
            // and retaining the session manager's normal confirmation dialog.
            Util.spawn(['gnome-session-quit', '--logout']);
        });

        this._systemActions.connectObject(
            'notify::can-restart', () => this._sync(),
            'notify::can-power-off', () => this._sync(), this);
        this._lockdown.connectObject('changed::disable-log-out', () => this._sync(), this);
        Main.sessionMode.connectObject('updated', () => this._sync(), this);
        this.menu.connectObject('open-state-changed', (_menu, open) => {
            if (open) {
                this._sync();
                this._systemActions.forceUpdate();
            }
        }, this);
        this._sync();
    }

    _syncIcon() {
        this._icon.gicon = this._icons[this._settings.get_int('icon')];
        this._icon.icon_size = this._settings.get_int('menu-icon-size');
    }

    _userSession() {
        return !Main.sessionMode.isLocked && !Main.sessionMode.isGreeter;
    }

    _sync() {
        const userSession = this._userSession();
        this._settingsItem.setSensitive(userSession && Main.sessionMode.allowSettings);
        this._restartItem.setSensitive(userSession && this._systemActions.canRestart);
        this._powerOffItem.setSensitive(userSession && this._systemActions.canPowerOff);
        this._logoutItem.setSensitive(userSession && !this._lockdown.get_boolean('disable-log-out'));
    }

    _onDestroy() {
        // Disconnect shared objects before their callbacks can reach dead actors.
        this._systemActions?.disconnectObject(this);
        this._lockdown?.disconnectObject(this);
        this._settings?.disconnectObject(this);
        Main.sessionMode.disconnectObject(this);
        this.menu?.disconnectObject(this);
        this._systemActions = null;
        this._lockdown = null;
        this._settings = null;
        super._onDestroy();
        this.menu = null;
        this._icon = null;
        this._icons = null;
        this._settingsItem = null;
        this._restartItem = null;
        this._powerOffItem = null;
        this._logoutItem = null;
    }
});

export default class CutecatPanelExtension extends Extension {
    enable() {
        if (this._button || this._menuManager) return;
        try {
            const settings = getPanelSettings(this);
            this._button = new CutecatPanelButton(this, settings);
            Main.panel.addToStatusArea(this.uuid, this._button, 0, 'left');
            this._menuManager = new MenuManager(this.uuid);
            this._menuManager.start();
            this._panelLayout = new PanelLayout(settings);
            this._panelLayout.enable();
            this._indicators = new IndicatorManager(this, settings);
            this._indicators.enable();
        } catch (error) {
            this.disable();
            throw error;
        }
    }

    disable() {
        this._indicators?.destroy();
        this._indicators = null;
        this._panelLayout?.disable();
        this._panelLayout = null;
        this._menuManager?.destroy();
        this._menuManager = null;
        this._button?.destroy();
        this._button = null;
    }
}
