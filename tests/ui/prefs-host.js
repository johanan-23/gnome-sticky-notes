// Runs the extension's real prefs.js in its own GTK window on the headless
// test display, and answers JSON commands on stdin, one per line:
//
//   {"cmd": "rows"}               every preferences row with its state and
//                                 where its control is, in surface pixels
//   {"cmd": "reveal", "title": T} scroll the row titled T into view
//   {"cmd": "quit"}
//
// tests/ui/shell.js starts it with the test session's environment, then asks
// the Shell to click at the reported places, so clicks are real input.
// Usage: gjs -m prefs-host.js <installed extension dir>
import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GioUnix from 'gi://GioUnix';
import GLib from 'gi://GLib';
import Graphene from 'gi://Graphene';
import Gtk from 'gi://Gtk';

const [extensionDir] = ARGV;
const SHELL_RESOURCE = '/usr/share/gnome-shell/org.gnome.Shell.Extensions.src.gresource';
Gio.Resource.load(SHELL_RESOURCE)._register();

const dir = Gio.File.new_for_path(extensionDir);
const [, bytes] = dir.get_child('metadata.json').load_contents(null);
const metadata = JSON.parse(new TextDecoder().decode(bytes));
metadata.path = extensionDir;
metadata.dir = dir;

const {default: Preferences} = await import(dir.get_child('prefs.js').get_uri());

// print() is block-buffered on a pipe, so answers would sit unread.
const stdout = new GioUnix.OutputStream({fd: 1, close_fd: false});

function reply(value) {
    stdout.write_all(new TextEncoder().encode(`${JSON.stringify(value)}\n`), null);
    stdout.flush(null);
}

function rectOf(widget, window) {
    if (!widget || !widget.get_mapped())
        return null;
    const [ok, point] = widget.compute_point(window, new Graphene.Point({x: 0, y: 0}));
    if (!ok)
        return null;
    const [sx, sy] = window.get_surface_transform();
    const x = Math.round(point.x + sx), y = Math.round(point.y + sy);
    const w = widget.get_width(), h = widget.get_height();
    return {x, y, w, h, cx: x + Math.round(w / 2), cy: y + Math.round(h / 2)};
}

// Whether the widget is inside the visible part of its scrolled window.
function inView(widget, window) {
    const rect = rectOf(widget, window);
    if (!rect)
        return false;
    const [, sy] = window.get_surface_transform();
    return rect.y >= sy && rect.y + rect.h <= sy + window.get_height();
}

function* descendants(widget) {
    for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
        yield child;
        yield* descendants(child);
    }
}

function findChild(widget, type) {
    for (const child of descendants(widget)) {
        if (child instanceof type)
            return child;
    }
    return null;
}

function describe(row, window) {
    const base = {
        title: row.title,
        subtitle: row.subtitle ?? '',
        sensitive: row.get_sensitive() && (row.get_parent()?.get_sensitive() ?? true),
        visible: inView(row, window),
        rect: rectOf(row, window),
    };
    if (row instanceof Adw.SwitchRow) {
        const control = findChild(row, Gtk.Switch);
        return {...base, type: 'switch', active: row.active, control: rectOf(control, window)};
    }
    if (row instanceof Adw.SpinRow) {
        const buttons = [...descendants(row)].filter(c => c instanceof Gtk.Button);
        return {
            ...base, type: 'spin', value: row.value,
            minus: rectOf(buttons.at(-2), window), plus: rectOf(buttons.at(-1), window),
        };
    }
    const shortcut = findChild(row, Gtk.ShortcutLabel);
    if (shortcut)
        return {...base, type: 'shortcut', accelerator: shortcut.accelerator};
    const font = findChild(row, Gtk.FontDialogButton);
    if (font)
        return {...base, type: 'font', font: font.font_desc?.to_string() ?? '', control: rectOf(font, window)};
    return {...base, type: 'row'};
}

function rows(window) {
    return [...descendants(window)]
        .filter(w => w instanceof Adw.PreferencesRow && w.get_visible())
        .map(row => describe(row, window));
}

function groups(window) {
    return [...descendants(window)]
        .filter(w => w instanceof Adw.PreferencesGroup)
        .map(g => ({title: g.title, description: g.description ?? ''}));
}

const app = new Adw.Application({
    application_id: 'org.gnome.StickyNotes.PrefsTestHost',
    flags: Gio.ApplicationFlags.NON_UNIQUE,
});

// app.run() is reached during the module's top-level await, and promise
// jobs do not run inside that nested loop, so nothing below may await.
app.connect('activate', () => {
    const window = new Adw.PreferencesWindow({application: app, title: 'Sticky Notes Prefs Test'});
    try {
        const prefs = new Preferences(metadata);
        prefs.fillPreferencesWindow(window);
    } catch (error) {
        reply({ready: false, error: `${error}\n${error.stack}`});
        app.quit();
        return;
    }
    const input = new Gio.DataInputStream({
        base_stream: new GioUnix.InputStream({fd: 0, close_fd: false}),
    });
    const next = () => input.read_line_async(GLib.PRIORITY_DEFAULT, null, (stream, res) => {
        const [line] = stream.read_line_finish_utf8(res);
        if (line === null) {
            app.quit();
            return;
        }
        let command;
        try {
            command = JSON.parse(line);
        } catch {
            reply({error: `bad command ${line}`});
            next();
            return;
        }
        if (command.cmd === 'quit') {
            window.close();
            app.quit();
            return;
        }
        try {
            if (command.cmd === 'rows') {
                reply({rows: rows(window), groups: groups(window), size: [window.get_width(), window.get_height()]});
            } else if (command.cmd === 'reveal') {
                const row = [...descendants(window)].find(w =>
                    w instanceof Adw.PreferencesRow && w.title === command.title);
                if (!row)
                    throw new Error(`no row titled ${command.title}`);
                // Scroll its page so the row sits in the middle of the view.
                let scroller = row.get_parent();
                while (scroller && !(scroller instanceof Gtk.ScrolledWindow))
                    scroller = scroller.get_parent();
                if (scroller) {
                    const [, point] = row.compute_point(scroller.get_child(), new Graphene.Point({x: 0, y: 0}));
                    const adj = scroller.vadjustment;
                    const target = point.y - (adj.page_size - row.get_height()) / 2;
                    adj.value = Math.max(adj.lower, Math.min(target, adj.upper - adj.page_size));
                }
                GLib.timeout_add(GLib.PRIORITY_DEFAULT, 300, () => {
                    reply({ok: true});
                    return GLib.SOURCE_REMOVE;
                });
                next();
                return;
            } else {
                throw new Error(`unknown command ${command.cmd}`);
            }
        } catch (error) {
            reply({error: String(error)});
        }
        next();
    });
    // Wait for the first frames, so sizes and positions are real.
    window.connect('map', () => GLib.timeout_add(GLib.PRIORITY_DEFAULT, 500, () => {
        reply({ready: true});
        next();
        return GLib.SOURCE_REMOVE;
    }));
    window.present();
});

app.run([]);
