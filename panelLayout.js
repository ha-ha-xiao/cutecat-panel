// SPDX-License-Identifier: GPL-3.0-or-later
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const COMPACT_CLASS = 'cutecat-panel-clock';

export class PanelLayout {
    constructor(settings) {
        this._settings = settings;
    }

    enable() {
        if (this._state)
            return;
        const panel = Main.panel;
        const dateMenu = panel.statusArea.dateMenu;
        const quickSettings = panel.statusArea.quickSettings?.container;
        const original = dateMenu?._clockDisplay;
        const box = original?.get_parent();
        const parent = dateMenu?.container.get_parent();

        if (!box || !parent || !dateMenu._clock || quickSettings?.get_parent() !== panel._rightBox)
            throw new Error('GNOME 51 panel clock or Quick Settings could not be found');

        const children = box.get_children();
        const index = children.indexOf(original);
        // The centered clock balances its notification icon with an empty actor.
        const spacer = index === 1 && children[2] === dateMenu._indicator
            ? children[0] : null;

        this._state = {
            panel, dateMenu, quickSettings, original, box, parent, spacer,
            index: parent.get_children().indexOf(dateMenu.container),
            labelActor: dateMenu.label_actor,
            visible: original.visible,
        };

        try {
            this._formatId = this._settings.connect('changed::iso-format', () => this._updateFormat());
            this._positionId = this._settings.connect('changed::move-clock-right', () => this._updatePosition());
            this._workspacePositionId = this._settings.connect('changed::move-workspaces-right',
                () => this._updateWorkspacePosition());
            // The panel registers its handler before extensions are enabled.
            this._modeId = Main.sessionMode.connect('updated', () => {
                this._updatePosition(true);
                this._updateWorkspacePosition(true);
            });
            this._rightChildId = panel._rightBox.connect('child-added', () => {
                // child-added can run before insert_child_at_index completes.
                // Always check ordering after insertion, including when the
                // workspace is still first at signal time. Default priority
                // prevents redraws starving the placement after menu rebuilds.
                if ((!this._moved && !this._workspaceState) || this._placementId)
                    return;
                this._placementId = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                    this._placementId = 0;
                    this._updatePosition();
                    this._updateWorkspacePosition();
                    return GLib.SOURCE_REMOVE;
                });
            });
            this._updateFormat();
            this._updatePosition();
            this._updateWorkspacePosition();
        } catch (error) {
            this.disable();
            throw error;
        }
    }

    _updateWorkspacePosition(sessionUpdated = false) {
        if (!this._settings.get_boolean('move-workspaces-right')) {
            this._restoreWorkspacePosition();
            return;
        }

        const {panel} = this._state;
        const actor = panel.statusArea.activities?.container;
        const parent = actor?.get_parent();
        // Activities is absent in some session modes. Never create or show it.
        if (!parent)
            return;

        if (this._workspaceState?.actor !== actor ||
            (sessionUpdated && parent !== panel._rightBox)) {
            this._workspaceState = {
                actor, parent, index: parent.get_children().indexOf(actor),
            };
        }

        if (parent !== panel._rightBox) {
            parent.remove_child(actor);
            panel._rightBox.insert_child_at_index(actor, 0);
        } else if (panel._rightBox.get_first_child() !== actor) {
            panel._rightBox.set_child_at_index(actor, 0);
        }
    }

    _restoreWorkspacePosition() {
        if (!this._workspaceState)
            return;

        const {actor, parent, index} = this._workspaceState;
        this._workspaceState = null;
        // A session rebuild or another extension may already have moved it.
        if (actor.get_parent() !== this._state.panel._rightBox)
            return;
        if (parent !== this._state.panel._rightBox) {
            this._state.panel._rightBox.remove_child(actor);
            parent.insert_child_at_index(actor, Math.min(index, parent.get_n_children()));
        } else {
            parent.set_child_at_index(actor, Math.min(index, parent.get_n_children() - 1));
        }
    }

    _updateFormat() {
        if (!this._settings.get_boolean('iso-format')) {
            this._restoreFormat();
            return;
        }
        if (this._label)
            return;

        const {dateMenu, original, box} = this._state;
        const label = new St.Label({style_class: 'clock'});
        this._label = label;
        this._formatActive = true;
        label.connect('destroy', () => {
            if (this._label !== label)
                return;
            // Shell can destroy panel actors before the extension is disabled.
            this._disconnectClock();
            this._label = null;
            this._lastMarkup = null;
        });
        label.clutter_text.y_align = Clutter.ActorAlign.CENTER;
        label.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
        this._clockId = dateMenu._clock.connect('notify::clock', () => this._tick());
        this._timezoneId = dateMenu._clock.connect('notify::timezone', () => this._tick());
        this._tick();
        box.insert_child_above(label, original);
        original.hide();
        dateMenu.label_actor = label;
    }

    _updatePosition(sessionUpdated = false) {
        if (!this._settings.get_boolean('move-clock-right')) {
            this._restorePosition();
            return;
        }

        const {dateMenu, box, spacer} = this._state;
        if (!this._moved || sessionUpdated) {
            const parent = dateMenu.container.get_parent();
            if (parent && parent !== this._state.panel._rightBox) {
                this._state.parent = parent;
                this._state.index = parent.get_children().indexOf(dateMenu.container);
            }
        }
        this._moved = true;
        if (spacer?.get_parent() === box)
            box.remove_child(spacer);
        dateMenu.add_style_class_name(COMPACT_CLASS);
        this._placeClock(sessionUpdated);
    }

    _placeClock(sessionUpdated) {
        const {panel, dateMenu, quickSettings} = this._state;
        const right = panel._rightBox;
        if (quickSettings.get_parent() !== right)
            return;

        const clock = dateMenu.container;
        if (clock.get_parent() === right) {
            if (clock.get_next_sibling() !== quickSettings)
                right.set_child_below_sibling(clock, quickSettings);
        } else {
            clock.get_parent()?.remove_child(clock);
            right.insert_child_below(clock, quickSettings);
        }

        // GNOME resets banner alignment when it rebuilds the panel.
        const tray = Main.messageTray;
        if (sessionUpdated || this._previousBannerAlignment === undefined)
            this._previousBannerAlignment = tray.bannerAlignment;
        tray.bannerAlignment = Clutter.ActorAlign.END;
    }

    _tick() {
        if (!this._label)
            return;
        const now = GLib.DateTime.new_now_local();
        const dateTime = GLib.markup_escape_text(now.format('%Y-%m-%d    %H:%M'), -1);
        const weekday = GLib.markup_escape_text(now.format('%A'), -1);
        // The weekday glyphs sit higher than the digits at a shared baseline.
        const dateTimeRise = -1.5 * Pango.SCALE;
        const weekdayRise = -2 * Pango.SCALE;
        const markup = (
            `<span rise="${dateTimeRise}">${dateTime}</span>    ` +
            `<span rise="${weekdayRise}">${weekday}</span>`);
        // Reuse GNOME's wall clock (including clock/timezone changes and resume).
        // With system seconds enabled, avoid relayout when our minute is unchanged.
        if (markup !== this._lastMarkup) {
            this._label.clutter_text.set_markup(markup);
            this._lastMarkup = markup;
        }
    }

    _disconnectClock() {
        if (!this._clockId && !this._timezoneId)
            return;
        const wallClock = this._state.dateMenu._clock;
        if (this._clockId)
            wallClock.disconnect(this._clockId);
        if (this._timezoneId)
            wallClock.disconnect(this._timezoneId);
        this._clockId = this._timezoneId = 0;
    }

    _restoreFormat() {
        if (!this._formatActive)
            return;
        this._formatActive = false;
        this._disconnectClock();
        this._lastMarkup = null;
        const {dateMenu, original, labelActor, visible} = this._state;
        dateMenu.label_actor = labelActor;
        this._label?.destroy();
        this._label = null;
        original.visible = visible;
    }

    _restorePosition() {
        if (!this._moved)
            return;
        this._moved = false;
        const tray = Main.messageTray;
        if (this._previousBannerAlignment !== undefined &&
            tray.bannerAlignment === Clutter.ActorAlign.END)
            tray.bannerAlignment = this._previousBannerAlignment;
        this._previousBannerAlignment = undefined;

        const {panel, dateMenu, box, spacer, parent, index} = this._state;
        dateMenu.remove_style_class_name(COMPACT_CLASS);
        if (spacer && !spacer.get_parent())
            box.insert_child_at_index(spacer, 0);

        const clock = dateMenu.container;
        if (clock.get_parent() === panel._rightBox && parent !== panel._rightBox) {
            panel._rightBox.remove_child(clock);
            parent.insert_child_at_index(clock, Math.min(index, parent.get_n_children()));
        } else if (parent === panel._rightBox && clock.get_parent() === parent) {
            parent.set_child_at_index(clock, Math.min(index, parent.get_n_children() - 1));
        }
    }

    disable() {
        if (this._placementId) {
            GLib.Source.remove(this._placementId);
            this._placementId = 0;
        }
        if (!this._state)
            return;

        if (this._modeId) {
            Main.sessionMode.disconnect(this._modeId);
            this._modeId = 0;
        }
        if (this._formatId)
            this._settings.disconnect(this._formatId);
        if (this._positionId)
            this._settings.disconnect(this._positionId);
        if (this._workspacePositionId)
            this._settings.disconnect(this._workspacePositionId);
        if (this._rightChildId) {
            this._state.panel._rightBox.disconnect(this._rightChildId);
            this._rightChildId = 0;
        }
        this._formatId = this._positionId = this._workspacePositionId = 0;
        this._settings = null;

        this._restoreFormat();
        this._restorePosition();
        this._restoreWorkspacePosition();
        this._state = null;
    }
}
