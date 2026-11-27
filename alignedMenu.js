// SPDX-License-Identifier: GPL-3.0-or-later
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';

// BoxPointer's alignment includes theme corner/arrow offsets. Correct the final
// allocation instead, so the visible menu starts at the button's left edge even
// with a theme that gives the panel button substantial horizontal padding.
export class MainMenu extends PopupMenu.PopupMenu {
    constructor(button) {
        super(button, 0, St.Side.TOP);
        this.actor.add_style_class_name('cutecat-panel-popup');
        this._injections = new InjectionManager();
        this._injections.overrideMethod(this.actor, '_reposition', original => {
            return function (box) {
                original.call(this, box);
                const source = this._sourceActor;
                const monitor = Main.layoutManager.findIndexForActor(source);
                if (monitor < 0)
                    return;
                const area = Main.layoutManager.getWorkAreaForMonitor(monitor);
                const [sourceX] = source.get_transformed_position();
                // Preserve GNOME's vertical positioning and monitor constraints.
                const rightmost = Math.max(area.x, area.x + area.width - box.get_width());
                const stageX = Math.max(area.x, Math.min(sourceX, rightmost));
                const [ok, localX] = this.get_parent().transform_stage_point(stageX, area.y);
                if (ok && Number.isFinite(localX) && Number.isFinite(box.y1))
                    box.set_origin(Math.floor(localX), box.y1);
            };
        });
    }

    open(params = {}) {
        // A freshly enabled button may not have been allocated by the panel yet.
        if (this._destroyed || !this.sourceActor?.has_allocation()) {
            this.sourceActor?.get_parent()?.queue_relayout();
            return false;
        }
        // Scaling around the centre would temporarily move the aligned edge.
        return super.open({...params, fadeOnly: true});
    }

    destroy() {
        if (this._destroyed) return;
        this._destroyed = true;
        this._injections.clear();
        // GNOME 51's panel tracks this JS menu with its long-lived panel actor.
        // PopupMenu.destroy() emits destroy but does not clear that subscription.
        this.disconnectObject(Main.panel);
        super.destroy();
        this.disconnectAll();
        this.sourceActor = null;
        this.focusActor = null;
    }
}

