// SPDX-License-Identifier: GPL-2.0-or-later
import Gtk from 'gi://Gtk';
import Gdk from 'gi://Gdk';
import {GeneralPage} from './preferences/generalPage.js';
import {CustomIconPage} from './preferences/customIconPage.js';

export function addIndicatorPreferences(extension, window, settings) {
    const theme = Gtk.IconTheme.get_for_display(Gdk.Display.get_default());
    const path = extension.dir.get_child('indicators').get_child('icons').get_path();
    if (!theme.get_search_path().includes(path)) theme.add_search_path(path);
    window._indicatorSettings = settings;
    const pages = [new GeneralPage(settings, extension.gettext.bind(extension)),
        new CustomIconPage(settings, {CUSTOM_ICONS: 'custom-icons'}, extension.gettext.bind(extension))];
    pages.forEach(page => window.add(page));
    // Gtk.Window.destroy() may keep children rooted until finalisation. Release
    // JS callbacks and bindings while they are still safe to invoke, before GC.
    let released = false;
    const release = () => {
        if (released) return;
        released = true;
        pages.forEach(page => page.release());
        pages.length = 0;
    };
    window.connect('close-request', widget => {
        release();
        widget._indicatorSettings = null;
        return false;
    });
    const destroy = window.destroy;
    window.destroy = function () {
        release();
        this._indicatorSettings = null;
        destroy.call(this);
    };
}
