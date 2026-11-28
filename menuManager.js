// SPDX-License-Identifier: GPL-3.0-only
// Adapted from Global Menu for GNOME by ShiroOSL (installed version 15).
// https://github.com/ShiroOSL/global-menu-for-gnome
import GObject from 'gi://GObject';
import St from 'gi://St';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Shell from 'gi://Shell';
import * as PanelMenu from "resource:///org/gnome/shell/ui/panelMenu.js";
import * as PopupMenu from "resource:///org/gnome/shell/ui/popupMenu.js";
import {createUniqueFolder} from './folderOperations.js';
import {MainMenu} from './alignedMenu.js';
import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from "resource:///org/gnome/shell/ui/main.js";

function logError(message) { console.error(message); }

// Spawn a command safely using an argv array so no shell parsing/injection
// can occur, and so arguments with spaces or special characters are passed
// through intact.
function spawnCommand(argv) {
    try {
        GLib.spawn_async(
            null,
            argv,
            null,
            GLib.SpawnFlags.SEARCH_PATH,
            null
        );
    } catch (e) {
        logError(`[cutecat-panel] Failed to spawn '${argv.join(' ')}': ${e}`);
    }
}

// Visually centre Latin capitals without changing the font, font size or
// baseline between words (including descenders). St.Label centres the Pango
// logical line, which leaves Latin caps higher than adjacent CJK glyphs.
export function createMenuLabel(text, metricsCache = new Map()) {
    const title = new St.Label({text, y_align: Clutter.ActorAlign.CENTER,
        style_class: 'cutecat-panel-global-label'});
    const sync = () => {
        if (!/\p{Script=Latin}/u.test(text) ||
            /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(text)) {
            title.clutter_text.translation_y = 0;
            return;
        }
        const layout = title.clutter_text.get_layout();
        const key = `${layout.get_font_description()?.to_string() ?? title.clutter_text.font_name}:` +
            `${layout.get_context().get_language()?.to_string() ?? ''}`;
        let offset = metricsCache.get(key);
        if (offset === undefined) {
            const reference = layout.copy();
            reference.set_width(-1);
            const centre = sample => {
                reference.set_text(sample, -1);
                const [ink, logical] = reference.get_pixel_extents();
                return ink.y + ink.height / 2 - logical.y - logical.height / 2;
            };
            offset = Math.round(-centre('H'));
            if (metricsCache.size >= 8) metricsCache.clear();
            metricsCache.set(key, offset);
        }
        title.clutter_text.translation_y = offset;
    };
    title.connect_after('style-changed', sync);
    title.clutter_text.connectObject('notify::font-name', sync, title);
    sync();
    return title;
}

const CutecatAppMenuButton = GObject.registerClass(
  class CutecatAppMenuButton extends PanelMenu.Button {
    _init(label, children, appInstance = null, targetWindow = null, metricsCache = new Map()) {
      super._init(0, label, true);
      this.setMenu(new MainMenu(this));
      this._delegate = this;
      this._appInstance = appInstance;
      this._targetWindow = targetWindow;
      this._virtualDevice = null;
      this._timeoutIds = [];
      this._folderRequest = null;
      this._destroyed = false;
      targetWindow?.connectObject?.('unmanaged', () => this._onTargetUnmanaged(), this);

      const title = createMenuLabel(label, metricsCache);
      this.add_child(title);
      
      this._buildSubMenu(children, this.menu);

    }

    _executeNativeAction(action) {
        if (this._destroyed || Main.sessionMode.isLocked || Main.sessionMode.isGreeter) return false;
        let window = this._targetWindow;
        this.menu.close({animate: false});

        if (action === "close") {
            if (window) window.delete(global.get_current_time());
            return true;
        } else if (action === "minimize") {
            if (window) window.minimize();
            return true;
        } else if (action === "maximize") {
            if (window) {
                if (window.is_maximized()) window.unmaximize();
                else window.maximize();
            }
            return true;
        }

        if (action.startsWith("activate-window:")) {
            let winId = action.split(":")[1];
            if (this._appInstance) {
                let appWindows = this._appInstance.get_windows();
                let targetWin = appWindows.find(w => w.get_id().toString() === winId);
                if (targetWin) {
                    targetWin.activate(global.get_current_time());
                    return true;
                }
            }
            return false;
        }

        if (action === "new-app-window") {
            if (this._appInstance) {
                this._appInstance.open_new_window(-1);
                return true;
            }
            return false;
        }

        if (action.startsWith("app-details:")) {
            let appId = action.split(":")[1];
            if (appId) {
                spawnCommand(['gnome-software', `--details=${appId}`]);
                return true;
            }
        }

        try {
            if (action === "open-file-manager" || action === "new-file-manager-win" || action === "go-home") {
                spawnCommand(['xdg-open', GLib.get_home_dir()]);
                return true;
            } else if (action === "new-folder") {
                this._createNewFolder();
                return true;
            } else if (action === "open-settings") {
                spawnCommand(['gnome-control-center']);
                return true;
            } else if (action === "empty-bin") {
                spawnCommand(['gio', 'trash', '--empty']);
                return true;
            } else if (action === "open-system-help") {
                spawnCommand(['yelp']);
                return true;
            } else if (action === "go-recents") {
                spawnCommand(['xdg-open', 'recent:///']);
                return true;
            } else if (action === "go-documents") {
                let path = GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_DOCUMENTS) || `${GLib.get_home_dir()}/Documents`;
                spawnCommand(['xdg-open', path]);
                return true;
            } else if (action === "go-desktop") {
                let path = GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_DESKTOP) || `${GLib.get_home_dir()}/Desktop`;
                spawnCommand(['xdg-open', path]);
                return true;
            } else if (action === "go-downloads") {
                let path = GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_DOWNLOAD) || `${GLib.get_home_dir()}/Downloads`;
                spawnCommand(['xdg-open', path]);
                return true;
            }
        } catch (e) {
            logError(`[cutecat-panel] Process execution error: ${e}`);
        }

        try {
            if (!window || global.display.get_focus_window() !== window) return false;
            const seat = global.stage.context.get_backend().get_default_seat();
            this._virtualDevice ??= seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
            const virtualDevice = this._virtualDevice;
            
            if (virtualDevice) {
                if (action === "native-open-with") {
                    const hScanCode = 35;
                    if (!this._sendKeys(virtualDevice, [42, 68])) return false;

                    // 2. This button owns the timeout it creates and is responsible for
                    // clearing it in destroy().
                    let timeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 150, () => {
                        this._timeoutIds = this._timeoutIds.filter(id => id !== timeoutId);
                        if (this._destroyed || Main.sessionMode.isLocked || Main.sessionMode.isGreeter || global.display.get_focus_window() !== window) return GLib.SOURCE_REMOVE;
                        this._sendKeys(virtualDevice, [hScanCode]);
                        return GLib.SOURCE_REMOVE;
                    });

                    this._timeoutIds.push(timeoutId);

                    return true;
                }

                let modifierScanCode = 29; // Ctrl
                let actionScanCode = 0;
                let useModifier = true;
                
                if (action === "copy") actionScanCode = 46;       
                else if (action === "paste") actionScanCode = 47;  
                else if (action === "cut") actionScanCode = 45;    
                else if (action === "undo") actionScanCode = 44;   
                else if (action === "redo") actionScanCode = 21;   
                else if (action === "select-all") actionScanCode = 30; 
                else if (action === "new-tab") actionScanCode = 20;    
                else if (action === "print") actionScanCode = 25; // Ctrl + P
                else if (action === "emoji-picker") actionScanCode = 52; // Ctrl + . (Period)
                else if (action === "toggle-fullscreen") {
                    useModifier = false;
                    actionScanCode = 87; // F11 key
                }
                else if (action === "go-back") {
                    modifierScanCode = 56; 
                    actionScanCode = 105;  
                }
                else if (action === "go-forward") {
                    modifierScanCode = 56; 
                    actionScanCode = 106;  
                }
                else if (action === "delete-item") {
                    useModifier = false;
                    actionScanCode = 111; // Delete key
                }
                else if (action === "virtual-open") {
                    useModifier = false;
                    actionScanCode = 28;   
                }
                else if (action === "properties") {
                    modifierScanCode = 56; // Alt + Enter (Get Info)
                    actionScanCode = 28;   
                }

                if (actionScanCode !== 0) {
                    return this._sendKeys(virtualDevice, useModifier
                        ? [modifierScanCode, actionScanCode] : [actionScanCode]);
                }
            }
        } catch (e) {
            logError(`[cutecat-panel] Virtual Keyboard error: ${e}`);
        }

        return false;
    }

    _onTargetUnmanaged() {
        if (this._destroyed) return;
        this._targetWindow = null;
        this.menu.close({animate: false});
        this._timeoutIds.forEach(id => GLib.source_remove(id));
        this._timeoutIds = [];
    }

    _sendKeys(device, keys, reportError = logError) {
        let success = true;
        const pressed = [];
        let time = GLib.get_monotonic_time();
        try {
            for (const key of keys) {
                pressed.push(key);
                device.notify_key(time++, key, Clutter.KeyState.PRESSED);
            }
        } catch (error) {
            success = false;
            reportError(`[cutecat-panel] Key press failed: ${error}`);
        } finally {
            for (const key of pressed.reverse()) {
                try {
                    device.notify_key(time++, key, Clutter.KeyState.RELEASED);
                } catch (error) {
                    success = false;
                    reportError(`[cutecat-panel] Key release failed: ${error}`);
                }
            }
        }
        return success;
    }

    _createNewFolder() {
        if (this._folderRequest || this._destroyed) return;
        const path = GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_DESKTOP)
            || `${GLib.get_home_dir()}/Desktop`;
        const request = new Gio.Cancellable();
        this._folderRequest = request;
        createUniqueFolder(Gio.File.new_for_path(path), _('Untitled Folder'), request)
            .catch(error => {
                if (!request.is_cancelled()) logError(`[cutecat-panel] New folder failed: ${error}`);
            }).finally(() => {
                if (this._folderRequest === request) this._folderRequest = null;
            });
    }

    _buildSubMenu(menuItems, parentMenu) {
      for (const item of menuItems) {
        if (item.type === "separator") {
          parentMenu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        } else if (item.type === "section-header") {
          let headerItem = new PopupMenu.PopupMenuItem(item.label, { activate: false });
          headerItem.setSensitive(false);
          headerItem.label.add_style_class_name('popup-subtitle-menu-item');
          parentMenu.addMenuItem(headerItem);
        } else if (item.type === "submenu") {
          const subMenu = new PopupMenu.PopupSubMenuMenuItem(item.label);
          this._buildSubMenu(item.children, subMenu.menu);
          parentMenu.addMenuItem(subMenu);
        } else {
          const menuItem = new PopupMenu.PopupMenuItem(item.label);
          if (item.enabled === false) {
            // Unimplemented placeholder item.
            menuItem.setSensitive(false);
          } else if (item.action) {
            menuItem.connect("activate", () => {
              this._executeNativeAction(item.action);
            });
          }
          parentMenu.addMenuItem(menuItem);
        }
      }
    }

    destroy() {
        if (this._destroyed) return;
        this._destroyed = true;
        this._folderRequest?.cancel();
        this._folderRequest = null;
        if (this._timeoutIds && this._timeoutIds.length > 0) {
            this._timeoutIds.forEach(id => GLib.source_remove(id));
            this._timeoutIds = [];
        }
        super.destroy();
        this.menu = null;
        this._appInstance = null;
        this._targetWindow = null;
        this._virtualDevice = null;
    }
  }
);

export class MenuManager {
    constructor(uuid) {
        this.uuid = uuid;
        this._buttons = [];
        this._labelMetrics = new Map();
        this._blacklist = ['gjs', 'org.gnome.gjs', 'gnome-shell', 'mutter', 'nautilus', 'org.gnome.nautilus'];

        this._window = undefined;
    }

    start() {
        if (this._destroyed || this._focusId) return;
        this._focusId = global.display.connect('notify::focus-window', () => this._queueUpdate());
        this.updateMenuForWindow(global.display.get_focus_window());
    }

    _queueUpdate() {
        if (this._destroyed || this._updateSource) return;
        this._updateSource = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._updateSource = 0;
            try {
                this.updateMenuForWindow(global.display.get_focus_window());
            } catch (error) {
                logError(`[cutecat-panel] Menu update failed: ${error}`);
            }
            return GLib.SOURCE_REMOVE;
        });
    }

    updateMenuForWindow(window) {
        if (this._destroyed || window === this._window) return;
        let appName = 'Nautilus';
        let isAppFocused = false;
        let desktopId = "";
        let detectedApp = null;

        if (window) {
            let windowType = window.get_window_type();

            if (windowType === 0) {
                let tracker = Shell.WindowTracker.get_default();
                detectedApp = tracker.get_window_app(window);

                let checkId = detectedApp ? (detectedApp.get_id() || "") : "";
                let checkName = detectedApp ? (detectedApp.get_name() || "") : "";
                let wmClass = window.get_wm_class() || "";
                const identifiers = [checkId.replace(/\.desktop$/, ''), checkName, wmClass]
                    .map(id => id.toLowerCase());
                const isBlacklisted = this._blacklist.some(id => identifiers.includes(id));

                if (!isBlacklisted && (detectedApp || wmClass)) {
                    if (detectedApp) {
                        appName = detectedApp.get_name();
                        desktopId = detectedApp.get_id();
                        isAppFocused = true;
                    } else if (wmClass) {
                        appName = wmClass.split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
                        desktopId = wmClass.toLowerCase() + ".desktop";
                        isAppFocused = true;
                    }
                } else {
                    detectedApp = null;
                }
            }
        }

        let desktopAppName = 'Nautilus';

        let firstMenuChildren = [];
        if (isAppFocused) {
            if (detectedApp) {
                let openWindows = detectedApp.get_windows();
                if (openWindows.length > 0) {
                    firstMenuChildren.push({ type: "section-header", label: _('Open Windows') });
                    openWindows.forEach(win => {
                        firstMenuChildren.push({
                            label: win.get_title() || appName,
                            action: `activate-window:${win.get_id()}`
                        });
                    });
                    firstMenuChildren.push({ type: "separator" });
                }
            }
            firstMenuChildren.push(
                { label: _('New Window'), action: "new-app-window" },
                { type: "separator" },
                { label: _('App Details'), action: `app-details:${desktopId}` },
                { type: "separator" },
                { label: _('Quit %s').replace('%s', appName), action: "close" }
            );
        } else {
            firstMenuChildren = [
                { label: _('About %s').replace('%s', desktopAppName), enabled: false },
                { type: "separator" },
                { label: _('Open %s').replace('%s', desktopAppName), action: "open-file-manager" },
                { label: _('Settings'), action: "open-settings" },
                { type: "separator" },
                { label: _('Empty Bin...'), action: "empty-bin" }
            ];
        }

        const fileMenu = {
            type: "submenu",
            label: _('File'),
            children: [
                { label: _('New %s Window').replace('%s', desktopAppName), action: "new-file-manager-win" },
                { label: _('New Folder'), action: "new-folder" },
                { label: _('New Tab'), action: "new-tab" },
                { label: _('Open'), action: "virtual-open" },
                { label: _('Open With'), action: "native-open-with" },
                { label: _('Print'), action: "print" },
                { type: "separator" },
                { label: _('Get Info'), action: "properties" },
                { label: _('Compress'), enabled: false },
                { label: _('Duplicate'), enabled: false },
                { type: "separator" },
                { label: _('Move to Trash'), action: "delete-item" },
                { type: "separator" },
                { label: _('Close Window'), action: "close" }
            ]
        };

        const editMenu = {
            type: "submenu",
            label: _('Edit'),
            children: [
                { label: _('Undo'), action: "undo" },
                { label: _('Redo'), action: "redo" },
                { type: "separator" },
                { label: _('Cut'), action: "cut" },
                { label: _('Copy'), action: "copy" },
                { label: _('Paste'), action: "paste" },
                { label: _('Delete'), action: "delete-item" },
                { type: "separator" },
                { label: _('Select All'), action: "select-all" },
                { type: "separator" },
                { label: _('Emoji & Symbols'), action: "emoji-picker" }
            ]
        };

        const viewMenu = {
            type: "submenu",
            label: _('View'),
            children: [
                { label: _('as Icons'), enabled: false },
                { label: _('as List'), enabled: false },
                { type: "separator" },
                { label: _('Enter Full Screen'), action: "toggle-fullscreen" }
            ]
        };

        const goMenu = {
            type: "submenu",
            label: _('Go'),
            children: [
                { label: _('Back'), action: "go-back" },
                { label: _('Forward'), action: "go-forward" },
                { type: "separator" },
                { label: _('Recents'), action: "go-recents" },
                { label: _('Documents'), action: "go-documents" },
                { label: _('Desktop'), action: "go-desktop" },
                { label: _('Downloads'), action: "go-downloads" },
                { label: _('Home'), action: "go-home" }
            ]
        };

        const windowMenu = {
            type: "submenu",
            label: _('Window'),
            children: [
                { label: _('Minimize'), action: "minimize" },
                { label: _('Maximize'), action: "maximize" },
                { type: "separator" },
                { label: _('Close'), action: "close" }
            ]
        };

        const helpMenu = {
            type: "submenu",
            label: _('Help'),
            children: [
                { label: _('GNOME Help'), action: "open-system-help" }
            ]
        };

        const menuData = [{label: appName, children: firstMenuChildren}, fileMenu, editMenu, viewMenu, goMenu, windowMenu, helpMenu];

        this.clear();

        try {
            menuData.forEach((item, index) => {
                const button = new CutecatAppMenuButton(item.label, item.children, detectedApp, window, this._labelMetrics);
                this._buttons.push(button);
                Main.panel.addToStatusArea(`${this.uuid}-${index}`, button, index + 1, 'left');
            });
            this._window = window;
        } catch (error) {
            this.clear();
            throw error;
        }
    }

    clear() {
        this._window = undefined;
        this._buttons.forEach(btn => btn.destroy());
        this._buttons = [];
    }

    destroy() {
        if (this._destroyed) return;
        this._destroyed = true;
        if (this._updateSource) GLib.source_remove(this._updateSource);
        this._updateSource = 0;
        if (this._focusId) global.display.disconnect(this._focusId);
        this._focusId = 0;
        this._window = null;
        this.clear();
        this._labelMetrics.clear();
    }
}
