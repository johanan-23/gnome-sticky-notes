// The Appearance page of the preferences window: a live preview, the
// palette editor, color adjustments, note colors and borders, and fonts.
import Adw from 'gi://Adw';
import Cairo from 'cairo';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk';
import Pango from 'gi://Pango';
import PangoCairo from 'gi://PangoCairo';

import {
    CLASSIC_PALETTE,
    DEFAULT_PALETTE,
    INK,
    MAX_COLORS,
    colorName,
    hexToRgb,
    noteColors,
    normalizeHex,
    readPalette,
    rgbToHex,
} from '../colors.js';

// Every key the preview draws from; a change to any of them redraws it.
const PREVIEW_KEYS = [
    'palette', 'color-saturation', 'color-contrast', 'default-color', 'note-opacity',
    'auto-text-color', 'text-color', 'show-border', 'border-color', 'note-font-size',
    'use-system-font', 'font-name',
];

function rgbaOf(hex) {
    const rgba = new Gdk.RGBA();
    rgba.parse(normalizeHex(hex) ?? INK);
    return rgba;
}

function hexOf(rgba) {
    return rgbToHex([rgba.red, rgba.green, rgba.blue].map(v => v * 255));
}

function iconButton(icon, tooltip, onClick) {
    const button = new Gtk.Button({
        icon_name: icon,
        tooltip_text: tooltip,
        valign: Gtk.Align.CENTER,
        css_classes: ['flat'],
    });
    button.update_property([Gtk.AccessibleProperty.LABEL], [tooltip]);
    button.connect('clicked', onClick);
    return button;
}

function looksOf(settings) {
    return {
        saturation: settings.get_double('color-saturation'),
        contrast: settings.get_double('color-contrast'),
        opacity: settings.get_int('note-opacity'),
        autoText: settings.get_boolean('auto-text-color'),
        textColor: settings.get_string('text-color'),
        showBorder: settings.get_boolean('show-border'),
        borderColor: settings.get_string('border-color'),
    };
}

// Three notes over a stand-in wallpaper, drawn the way the extension paints
// them, so opacity, borders and text color can be judged before closing.
const NotePreview = GObject.registerClass(class NotePreview extends Gtk.DrawingArea {
    constructor(settings) {
        super({content_height: 170, hexpand: true, margin_top: 6, margin_bottom: 6});
        this._settings = settings;
        this._interface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        this.update_property([Gtk.AccessibleProperty.LABEL], ['Preview of notes with these settings']);
        this.set_draw_func((_area, cr, width, height) => this._draw(cr, width, height));
    }

    _font() {
        const custom = this._settings.get_boolean('use-system-font')
            ? ''
            : this._settings.get_string('font-name').trim();
        const desc = Pango.FontDescription.from_string(custom || this._interface.get_string('font-name') || 'Sans');
        desc.set_size(this._settings.get_int('note-font-size') * Pango.SCALE);
        return desc;
    }

    _draw(cr, width, height) {
        // A wallpaper-like gradient, so a see-through note shows it.
        const sky = new Cairo.LinearGradient(0, 0, width, height);
        sky.addColorStopRGB(0, 0.20, 0.38, 0.66);
        sky.addColorStopRGB(1, 0.86, 0.52, 0.36);
        cr.setSource(sky);
        cr.rectangle(0, 0, width, height);
        cr.fill();

        const palette = readPalette(this._settings.get_strv('palette'));
        const looks = looksOf(this._settings);
        const first = Math.max(0, this._settings.get_int('default-color'));
        const samples = [
            ['Shopping', '☐ milk', '☑ eggs'],
            ['Plain text', 'reads like this'],
            ['Note', ''],
        ];
        const noteW = Math.min(180, (width - 48) / 3);
        samples.forEach((lines, i) => {
            const colors = noteColors(palette, first + i, looks);
            const x = 12 + i * (noteW + 12);
            this._note(cr, x, 18, noteW, height - 36, colors, lines);
        });
    }

    _note(cr, x, y, w, h, colors, lines) {
        const r = 12;
        const path = () => {
            cr.newSubPath();
            cr.arc(x + w - r, y + r, r, -Math.PI / 2, 0);
            cr.arc(x + w - r, y + h - r, r, 0, Math.PI / 2);
            cr.arc(x + r, y + h - r, r, Math.PI / 2, Math.PI);
            cr.arc(x + r, y + r, r, Math.PI, 3 * Math.PI / 2);
            cr.closePath();
        };
        const [br, bg, bb] = hexToRgb(colors.background).map(c => c / 255);
        path();
        cr.setSourceRGBA(br, bg, bb, colors.alpha);
        cr.fill();
        if (colors.border !== 'transparent') {
            const match = /rgba\((\d+), (\d+), (\d+), ([\d.]+)\)/.exec(colors.border);
            const [cr0, cg0, cb0, ca0] = match
                ? [match[1] / 255, match[2] / 255, match[3] / 255, Number(match[4])]
                : [...hexToRgb(colors.border).map(c => c / 255), 1];
            path();
            cr.setSourceRGBA(cr0, cg0, cb0, ca0);
            cr.setLineWidth(1);
            cr.stroke();
        }
        const [ir, ig, ib] = hexToRgb(colors.ink).map(c => c / 255);
        const layout = PangoCairo.create_layout(cr);
        layout.set_font_description(this._font());
        layout.set_width((w - 24) * Pango.SCALE);
        layout.set_wrap(Pango.WrapMode.WORD_CHAR);
        let top = y + 22;
        lines.forEach((line, i) => {
            const done = line.startsWith('☑');
            layout.set_text(line, -1);
            cr.moveTo(x + 12, top);
            cr.setSourceRGBA(ir, ig, ib, done ? 0.45 : 1);
            PangoCairo.show_layout(cr, layout);
            if (i === 0)
                top += 4;
            top += layout.get_pixel_extents()[1].height + 2;
        });
    }
});

// The palette editor: one row per color, with a picker, a hex field, and
// buttons to move or remove it. The list is the "palette" setting.
const PaletteGroup = GObject.registerClass(class PaletteGroup extends Adw.PreferencesGroup {
    constructor(settings) {
        super({
            title: 'Palette',
            description: `The colors notes can take, up to ${MAX_COLORS}. A note keeps its color when the color moves.`,
        });
        this._settings = settings;
        this._rows = [];
        this._add = iconButton('list-add-symbolic', 'Add a color', () => {
            const palette = this._palette();
            if (palette.length < MAX_COLORS)
                this._set([...palette, DEFAULT_PALETTE[palette.length % DEFAULT_PALETTE.length]]);
        });
        this.set_header_suffix(this._add);

        this._reset = new Adw.ButtonRow({title: 'Reset to the default colors', start_icon_name: 'edit-undo-symbolic'});
        this._reset.connect('activated', () => settings.reset('palette'));
        this._classic = new Adw.ButtonRow({title: 'Use the classic pastels'});
        this._classic.connect('activated', () => this._set([...CLASSIC_PALETTE]));

        this._changedId = settings.connect('changed::palette', () => this._rebuild());
        this._rebuild();
    }

    _palette() {
        return readPalette(this._settings.get_strv('palette'));
    }

    _set(palette) {
        this._settings.set_strv('palette', palette);
    }

    _rebuild() {
        for (const row of this._rows)
            this.remove(row);
        this._rows = [];
        if (this._reset.get_parent())
            this.remove(this._reset);
        if (this._classic.get_parent())
            this.remove(this._classic);
        const palette = this._palette();
        palette.forEach((hex, i) => {
            const row = this._row(palette, hex, i);
            this._rows.push(row);
            this.add(row);
        });
        this._add.sensitive = palette.length < MAX_COLORS;
        this.add(this._reset);
        this.add(this._classic);
    }

    _row(palette, hex, i) {
        const row = new Adw.ActionRow({title: colorName(hex), subtitle: `Color ${i + 1}`});
        const picker = new Gtk.ColorDialogButton({
            dialog: new Gtk.ColorDialog({title: 'Note Color', with_alpha: false}),
            rgba: rgbaOf(hex),
            valign: Gtk.Align.CENTER,
        });
        picker.connect('notify::rgba', () => {
            const next = hexOf(picker.rgba);
            if (next !== hex)
                this._replace(i, next);
        });
        row.add_prefix(picker);

        const entry = new Gtk.Entry({
            text: hex,
            width_chars: 8,
            max_width_chars: 8,
            max_length: 7,
            valign: Gtk.Align.CENTER,
        });
        entry.update_property([Gtk.AccessibleProperty.LABEL], [`Hex value of color ${i + 1}`]);
        const commit = () => {
            const next = normalizeHex(entry.text);
            if (!next) {
                entry.add_css_class('error');
                return;
            }
            entry.remove_css_class('error');
            if (next !== hex)
                this._replace(i, next);
        };
        entry.connect('activate', commit);
        const focus = new Gtk.EventControllerFocus();
        focus.connect('leave', commit);
        entry.add_controller(focus);
        row.add_suffix(entry);

        const up = iconButton('go-up-symbolic', 'Move up', () => this._move(i, -1));
        up.sensitive = i > 0;
        const down = iconButton('go-down-symbolic', 'Move down', () => this._move(i, 1));
        down.sensitive = i < palette.length - 1;
        const remove = iconButton('user-trash-symbolic', 'Remove', () => {
            const next = this._palette();
            next.splice(i, 1);
            this._set(next);
        });
        remove.sensitive = palette.length > 1;
        for (const button of [up, down, remove])
            row.add_suffix(button);
        return row;
    }

    _replace(i, hex) {
        const next = this._palette();
        next[i] = hex;
        this._set(next);
    }

    _move(i, delta) {
        const next = this._palette();
        const j = i + delta;
        if (j < 0 || j >= next.length)
            return;
        [next[i], next[j]] = [next[j], next[i]];
        this._set(next);
    }

    disconnectSettings() {
        this._settings.disconnect(this._changedId);
    }
});

// A color setting stored as hex, where empty means "the default".
const ColorRow = GObject.registerClass(class ColorRow extends Adw.ActionRow {
    constructor(settings, key, title, subtitle, fallback) {
        super({title, subtitle});
        this._settings = settings;
        this._key = key;
        this._fallback = fallback;
        this._syncing = false;
        this._button = new Gtk.ColorDialogButton({
            dialog: new Gtk.ColorDialog({title, with_alpha: false}),
            valign: Gtk.Align.CENTER,
        });
        this._button.connect('notify::rgba', () => {
            if (!this._syncing)
                settings.set_string(key, hexOf(this._button.rgba));
        });
        this.add_suffix(this._button);
        this._default = iconButton('edit-undo-symbolic', 'Use the default', () => settings.reset(key));
        this.add_suffix(this._default);
        this.activatable_widget = this._button;
        this._changedId = settings.connect(`changed::${key}`, () => this._sync());
        this._sync();
    }

    _sync() {
        const value = this._settings.get_string(this._key);
        this._syncing = true;
        this._button.rgba = rgbaOf(normalizeHex(value) ?? this._fallback());
        this._syncing = false;
        this._default.sensitive = value !== '';
        this.subtitle = value ? value : 'Default';
    }

    disconnectSettings() {
        this._settings.disconnect(this._changedId);
    }
});

function numberRow(settings, key, title, subtitle, lower, upper, step, digits = 0) {
    const row = new Adw.SpinRow({
        title,
        subtitle,
        digits,
        adjustment: new Gtk.Adjustment({lower, upper, step_increment: step, page_increment: step * 4}),
    });
    settings.bind(key, row, 'value', Gio.SettingsBindFlags.DEFAULT);
    return row;
}

export const AppearancePage = GObject.registerClass(class AppearancePage extends Adw.PreferencesPage {
    constructor(settings, {switchRow, fontRow}) {
        super({
            name: 'appearance',
            title: 'Appearance',
            icon_name: 'applications-graphics-symbolic',
        });
        this._settings = settings;
        this._ids = [];

        const preview = new Adw.PreferencesGroup({title: 'Preview'});
        this._preview = new NotePreview(settings);
        preview.add(this._preview);
        this.add(preview);
        for (const key of PREVIEW_KEYS)
            this._ids.push(settings.connect(`changed::${key}`, () => this._preview.queue_draw()));

        this._palette = new PaletteGroup(settings);
        this.add(this._palette);

        const adjust = new Adw.PreferencesGroup({
            title: 'Colors',
            description: 'Change every palette color at once, and pick the color of new notes.',
        });
        adjust.add(numberRow(settings, 'color-saturation', 'Saturation',
            '1 keeps the colors as they are. 0 is grey.', 0, 2, 0.05, 2));
        adjust.add(numberRow(settings, 'color-contrast', 'Contrast',
            'Above 1 makes light colors lighter; below 1 moves them towards grey.', 0.5, 1.5, 0.05, 2));
        this._newColor = new Adw.ComboRow({title: 'Color of new notes'});
        this._newColor.connect('notify::selected', () => {
            if (this._syncingCombo)
                return;
            settings.set_int('default-color', this._newColor.selected - 1);
        });
        adjust.add(this._newColor);
        this._syncCombo();
        this._ids.push(settings.connect('changed::palette', () => this._syncCombo()));
        this._ids.push(settings.connect('changed::default-color', () => this._syncCombo()));
        this.add(adjust);

        const note = new Adw.PreferencesGroup({title: 'Notes'});
        note.add(numberRow(settings, 'note-opacity', 'Background opacity',
            'Percent. The text stays solid.', 40, 100, 5));
        note.add(switchRow(settings, 'auto-text-color', 'Pick the text color automatically',
            'Dark text on light notes, light text on dark ones'));
        this._text = new ColorRow(settings, 'text-color', 'Text color', '', () => INK);
        settings.bind('auto-text-color', this._text, 'sensitive',
            Gio.SettingsBindFlags.GET | Gio.SettingsBindFlags.INVERT_BOOLEAN);
        note.add(this._text);
        note.add(switchRow(settings, 'show-border', 'Draw a border', 'A thin line around each note'));
        this._border = new ColorRow(settings, 'border-color', 'Border color', '', () => '#d0cdc8');
        settings.bind('show-border', this._border, 'sensitive', Gio.SettingsBindFlags.GET);
        note.add(this._border);
        this.add(note);

        const font = new Adw.PreferencesGroup({
            title: 'Font',
            description: 'Typeface and size used in notes. The style picked with the font sets weight and slant.',
        });
        font.add(switchRow(settings, 'use-system-font', 'Use system font',
            'Follow the GNOME desktop interface font'));
        font.add(fontRow);
        font.add(numberRow(settings, 'note-font-size', 'Text size of new notes',
            'Points. Each note can change its own from its menu.', 11, 16, 1));
        this.add(font);
    }

    _syncCombo() {
        const palette = readPalette(this._settings.get_strv('palette'));
        const names = ['Each color in turn', ...palette.map((hex, i) => `${i + 1}. ${colorName(hex)}`)];
        this._syncingCombo = true;
        this._newColor.model = Gtk.StringList.new(names);
        const chosen = this._settings.get_int('default-color');
        this._newColor.selected = chosen < 0 || chosen >= palette.length ? 0 : chosen + 1;
        this._syncingCombo = false;
    }

    disconnectSettings() {
        for (const id of this._ids)
            this._settings.disconnect(id);
        this._palette.disconnectSettings();
        this._text.disconnectSettings();
        this._border.disconnectSettings();
    }
});
