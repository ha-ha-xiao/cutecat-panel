// SPDX-License-Identifier: GPL-2.0-or-later
// Adapted from AppIndicator Support v66; scoped to CuteCat Panel's lifecycle.
import * as Watcher from './statusNotifierWatcher.js';
import * as Interfaces from './interfaces.js';
import {TrayIconsManager} from './trayIconsManager.js';
import {NameWatcher} from './util.js';
import {Logger} from './logger.js';
import {SettingsManager} from './settingsManager.js';

export class IndicatorManager {
    constructor(extension, settings) {
        this._extension = extension;
        this._settings = settings;
    }

    enable() {
        if (this._watchDog)
            return;
        const extension = this._extension;
        this._context = {
            metadata: extension.metadata,
            dir: extension.dir.get_child('indicators'),
            path: extension.dir.get_child('indicators').get_path(),
            getSettings: () => this._settings,
        };
        try {
            Logger.init(extension);
            Interfaces.initialize(this._context);
            SettingsManager.initialize(this._context);
            this._watchDog = new NameWatcher(Watcher.WATCHER_BUS_NAME);
            this._watchDogId = this._watchDog.connect('vanished', () => {
                if (!this._watcher)
                    this._watcher = new Watcher.StatusNotifierWatcher(this._context, this._watchDog);
            });
            this._tray = TrayIconsManager.initialize();
        } catch (error) {
            this.destroy();
            throw error;
        }
    }

    destroy() {
        this._tray?.destroy();
        this._tray = null;
        this._watcher?.destroy();
        this._watcher = null;
        if (this._watchDog) {
            this._watchDog.disconnect(this._watchDogId);
            this._watchDog.destroy();
            this._watchDog = null;
        }
        this._watchDogId = 0;
        SettingsManager.destroy();
        Interfaces.destroy();
        Logger.destroy();
        this._context = null;
        this._extension = null;
        this._settings = null;
    }
}
