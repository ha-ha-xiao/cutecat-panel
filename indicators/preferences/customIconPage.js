/* exported  GeneralPage*/

import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';
import GObject from 'gi://GObject';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const IconData = GObject.registerClass({
    GTypeName: 'CutecatIndicatorIconData',
    Properties: {
        'id': GObject.ParamSpec.string(
            'id',
            'Id',
            'A read and write string property',
            GObject.ParamFlags.READWRITE,
            ''
        ),
        'name': GObject.ParamSpec.string(
            'name',
            'Name',
            'A read and write string property',
            GObject.ParamFlags.READWRITE,
            ''
        ),
        'at-name': GObject.ParamSpec.string(
            'at-name',
            'At Name',
            'A read and write string property',
            GObject.ParamFlags.READWRITE,
            ''
        ),

    },
}, class IconData extends GObject.Object {
    constructor(props = {}) {
        super(props);
    }

    get id() {
        if (this._id === undefined)
            this._id = null;
        return this._id;
    }

    set id(value) {
        if (this.id === value)
            return;

        this._id = value;
        this.notify('id');
    }

    get name() {
        if (this._name === undefined)
            this._name = null;
        return this._name;
    }

    set name(value) {
        if (this.name === value)
            return;

        this._name = value;
        this.notify('name');
    }

    get atName() {
        if (this._atName === undefined)
            this._atName = null;
        return this._atName;
    }

    set atName(value) {
        if (this.atName === value)
            return;

        this._atName = value;
        this.notify('at-name');
    }
});

export var CustomIconPage = GObject.registerClass(
class CutecatIndicatorCustomIconPage extends Adw.PreferencesPage {
    _init(settings, settingsKey, _) {
        super._init({
            title: _('Custom Icons'),
            icon_name: 'custom-icons-symbolic',
            name: 'Custom Icons Page',
        });
        this._settings = settings;
        this._settingsKey = settingsKey;

        this.group = new Adw.PreferencesGroup();

        this.container = new Gtk.Box({
            halign: Gtk.Align.FILL,
            hexpand: true,
            orientation: Gtk.Orientation.VERTICAL,
        });

        this.listStore = new Gio.ListStore({
            item_type: IconData,
        });

        const initList = this._settings.get_value(this._settingsKey.CUSTOM_ICONS).deep_unpack();
        initList.forEach(pair => {
            let data = new IconData({
                id: pair[0],
                name: pair[1],
                atName: pair[2],
            });
            this.listStore.append(data);
        });

        this.listStore.append(new IconData({id: '', name: '', atName: ''}));

        this.selectionModel = new Gtk.SingleSelection({
            model: this.listStore,
        });

        this.columnView = new Gtk.ColumnView({
            hexpand: true,
            model: this.selectionModel,
            reorderable: false,
        });

        const columnTitles =  [
            _('Indicator ID'),
            _('Icon Name'),
            _('Attention Icon Name'),
        ];
        const indicatorIdColumn = new Gtk.ColumnViewColumn({
            title: columnTitles[0],
            expand: true,
        });
        const iconNameColumn = new Gtk.ColumnViewColumn({
            title: columnTitles[1],
            expand: true,
        });
        const attentionIconNameColumn = new Gtk.ColumnViewColumn({
            title: columnTitles[2],
            expand: true,
        });


        // Recycled rows get exactly one edit handler and no accumulating
        // GBindings to previous model objects.
        this._labels = new Set();
        const factory = property => {
            const result = new Gtk.SignalListItemFactory();
            result._cutecatIds = [];
            result._cutecatIds.push(result.connect('setup', (_factory, item) => {
                const label = new Gtk.EditableLabel({text: ''});
                this._labels.add(label);
                label._cutecatIds = [];
                label._cutecatIds.push(label.connect('changed', () => {
                    if (!label._boundData) return;
                    label._boundData[property === 'at-name' ? 'atName' : property] = label.text;
                    this._autoSave(item);
                }));
                label._cutecatIds.push(label.connect('notify::editing', () => {
                    if (label._boundData && !label.editing) this._autoDelete(item);
                }));
                item.set_child(label);
            }));
            result._cutecatIds.push(result.connect('bind', (_factory, item) => {
                const label = item.get_child();
                label._boundData = null;
                const data = item.get_item();
                label.text = data[property === 'at-name' ? 'atName' : property] ?? '';
                label._boundData = data;
            }));
            result._cutecatIds.push(result.connect('unbind', (_factory, item) => { item.get_child()._boundData = null; }));
            return result;
        };
        const factoryId = factory('id');
        const factoryName = factory('name');
        const factoryItName = factory('at-name');

        indicatorIdColumn.set_factory(factoryId);
        iconNameColumn.set_factory(factoryName);
        attentionIconNameColumn.set_factory(factoryItName);

        this.columnView.append_column(indicatorIdColumn);
        this.columnView.append_column(iconNameColumn);
        this.columnView.append_column(attentionIconNameColumn);

        this.container.append(this.columnView);

        this.group.add(this.container);
        this.add(this.group);
    }

    release() {
        this._settings = null;
        for (const label of this._labels) {
            label._boundData = null;
            for (const id of label._cutecatIds) label.disconnect(id);
            label._cutecatIds = [];
        }
        this._labels.clear();
        this.columnView.model = null;
        const columns = this.columnView.get_columns();
        for (let index = 0; index < columns.get_n_items(); index++) {
            const column = columns.get_item(index);
            const factory = column.factory;
            for (const id of factory?._cutecatIds ?? []) factory.disconnect(id);
            if (factory) factory._cutecatIds = [];
            column.factory = null;
        }
        this.selectionModel.model = null;
        this.listStore.remove_all();
        this._settings = null;
    }

    _autoSave(item) {
        if (!this._settings) return;
        const storeLength = this.listStore.get_n_items();
        const newStore = [];

        for (let i = 0; i < storeLength; i++) {
            const currentItem = this.listStore.get_item(i);
            const id = currentItem.id;
            const name = currentItem.name;
            const atName = currentItem.atName;
            if (id && name)
                newStore.push([id, name, atName || '']);
        }

        this._settings.set_value(this._settingsKey.CUSTOM_ICONS,
            new GLib.Variant('a(sss)', newStore));

        const id = item.get_item().id;
        const name = item.get_item().name;

        /* dynamic new entry*/
        if (storeLength === 1 && (id || name))
            this.listStore.append(new IconData({id: '', name: '', atName: ''}));

        if (storeLength > 1) {
            if ((id || name) && item.get_position() >= storeLength - 1)
                this.listStore.append(new IconData({id: '', name: '', atName: ''}));
        }
    }

    _autoDelete(item) {
        const storeLength = this.listStore.get_n_items();
        const id = item.get_item().id;
        const name = item.get_item().name;
        if (storeLength > 1 && !id && !name &&
            item.get_position() < storeLength - 1)
            this.listStore.remove(item.get_position());
    }
});
