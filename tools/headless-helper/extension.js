// Test-only helper loaded into the throwaway headless GNOME Shell by
// tools/headless-shell.sh. It is never shipped: pack.sh copies extension/ only.
//
// It turns on unsafe mode so org.gnome.Shell.Eval answers, and installs
// globalThis.T: real input through virtual devices, actor lookup, geometry,
// screenshots, and __run(), which runs an async test body and writes its
// result to a JSON file for the Node driver in tests/ui/shell.js.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Config from 'resource:///org/gnome/shell/misc/config.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const UUID = 'sticky-notes@johanan.in';
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
// Virtual input must carry CLUTTER_CURRENT_TIME. Real timestamps made the
// pointer land in the wrong place.
const NOW = Clutter.CURRENT_TIME;

function wait(ms) {
    return new Promise(resolve => {
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
            resolve();
            return GLib.SOURCE_REMOVE;
        });
    });
}

function keyval(name) {
    if (typeof name === 'number')
        return name;
    const value = Clutter[`KEY_${name}`];
    if (value === undefined)
        throw new Error(`unknown key ${name}`);
    return value;
}

function walk(root, visit) {
    if (visit(root))
        return true;
    for (const child of root.get_children()) {
        if (walk(child, visit))
            return true;
    }
    return false;
}

class Tester {
    constructor() {
        const seat = global.stage.context.get_backend().get_default_seat();
        this._pointer = seat.create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
        this._keyboard = seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
        Object.assign(this, {Main, Clutter, Gio, GLib, Meta, Shell, St, UUID});
        // The running GNOME Shell's major version, such as 51.
        this.shellVersion = Number(Config.PACKAGE_VERSION.split('.')[0]);
    }

    // ---- extension state ----

    get extension() {
        return Main.extensionManager.lookup(UUID);
    }

    get ext() {
        return this.extension?.stateObj ?? null;
    }

    get board() {
        return this.ext?._board ?? null;
    }

    get settings() {
        return this.ext?._settings ?? null;
    }

    get store() {
        return this.board._store;
    }

    views() {
        return [...this.board._views.values()];
    }

    // The view of a note by id, or the most recently mounted one.
    view(id) {
        const views = this.views();
        return id === undefined ? views.at(-1) : views.find(v => v.note.id === id);
    }

    focused() {
        return this.board._focused;
    }

    noteMenu() {
        return this.board._menu;
    }

    panelButton() {
        return Main.panel.statusArea['sticky-notes'] ?? null;
    }

    // ---- geometry and lookup ----

    box(actor) {
        const [x, y] = actor.get_transformed_position();
        const [w, h] = actor.get_transformed_size();
        return {
            x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h),
            cx: Math.round(x + w / 2), cy: Math.round(y + h / 2),
        };
    }

    // Whether the actor and all its parents are shown and it is on screen.
    showing(actor) {
        if (!actor?.mapped || actor.opacity === 0)
            return false;
        const {x, y, w, h} = this.box(actor);
        return w > 0 && h > 0 && x + w > 0 && y + h > 0 &&
            x < global.stage.width && y < global.stage.height;
    }

    find(root, predicate) {
        let found = null;
        walk(root, actor => {
            if (predicate(actor)) {
                found = actor;
                return true;
            }
            return false;
        });
        return found;
    }

    findAll(root, predicate) {
        const found = [];
        walk(root, actor => {
            if (predicate(actor))
                found.push(actor);
            return false;
        });
        return found;
    }

    byName(root, name) {
        return this.find(root, a => a.accessible_name === name && a.mapped);
    }

    byLabel(root, text) {
        return this.find(root, a => a instanceof St.Label && a.text === text && a.mapped);
    }

    // The reactive ancestor of a label, such as its menu item or button.
    clickable(actor) {
        let a = actor;
        while (a && !a.reactive)
            a = a.get_parent();
        return a ?? actor;
    }

    // The children of a panel or popup menu, as their visible labels.
    menuLabels(menu) {
        return menu._getMenuItems()
            .filter(item => item.visible)
            .map(item => item.label?.text ?? item.constructor.name);
    }

    // ---- input ----

    move(x, y) {
        this._pointer.notify_absolute_motion(NOW, x, y);
    }

    async click(x, y, button = Clutter.BUTTON_PRIMARY, count = 1) {
        this.move(x, y);
        await wait(30);
        for (let i = 0; i < count; i++) {
            this._pointer.notify_button(NOW, button, Clutter.ButtonState.PRESSED);
            this._pointer.notify_button(NOW, button, Clutter.ButtonState.RELEASED);
        }
        await wait(120);
    }

    async clickActor(actor, button = Clutter.BUTTON_PRIMARY, count = 1) {
        if (!this.showing(actor))
            throw new Error(`cannot click ${actor}: it is not showing`);
        // Menus slide open; aim only once the target has stopped moving.
        let last = '';
        await this.waitFor(async () => {
            const now = JSON.stringify(this.box(actor));
            const still = now === last;
            last = now;
            await wait(40);
            return still;
        }, {what: 'the target to stop moving'});
        const {cx, cy} = this.box(actor);
        await this.click(cx, cy, button, count);
    }

    // Clicks the visible label with this text under root (a menu, say),
    // through its reactive parent, as a person would.
    async clickLabel(root, text, button = Clutter.BUTTON_PRIMARY) {
        const label = await this.waitFor(() => {
            const found = this.byLabel(root, text);
            return found && this.showing(found) ? found : null;
        }, {what: `a label "${text}"`});
        await this.clickActor(this.clickable(label), button);
    }

    async openPanelMenu() {
        const button = this.panelButton();
        if (!button)
            throw new Error('no top-bar button');
        if (!button.menu.isOpen)
            await this.clickActor(button);
        await this.waitFor(() => button.menu.isOpen && button.menu.actor.mapped,
            {what: 'the top-bar menu to open'});
        await wait(250);
        return button.menu;
    }

    async rightClickActor(actor) {
        await this.clickActor(actor, Clutter.BUTTON_SECONDARY);
    }

    // Motion is spread over frames, like a hand would move.
    async drag(x1, y1, x2, y2, {steps = 12, button = Clutter.BUTTON_PRIMARY, hold = 0} = {}) {
        this.move(x1, y1);
        await wait(30);
        this._pointer.notify_button(NOW, button, Clutter.ButtonState.PRESSED);
        await wait(40 + hold);
        for (let i = 1; i <= steps; i++) {
            this.move(x1 + (x2 - x1) * i / steps, y1 + (y2 - y1) * i / steps);
            await wait(16);
        }
        await wait(40);
        this._pointer.notify_button(NOW, button, Clutter.ButtonState.RELEASED);
        await wait(150);
    }

    async scroll(x, y, down = true) {
        this.move(x, y);
        this._pointer.notify_discrete_scroll(NOW,
            down ? Clutter.ScrollDirection.DOWN : Clutter.ScrollDirection.UP,
            Clutter.ScrollSource.WHEEL);
        await wait(100);
    }

    // key('b', ['Control_L']) presses a chord.
    async key(name, modifiers = []) {
        const mods = modifiers.map(keyval);
        for (const m of mods)
            this._keyboard.notify_keyval(NOW, m, Clutter.KeyState.PRESSED);
        this._keyboard.notify_keyval(NOW, keyval(name), Clutter.KeyState.PRESSED);
        this._keyboard.notify_keyval(NOW, keyval(name), Clutter.KeyState.RELEASED);
        for (const m of mods.toReversed())
            this._keyboard.notify_keyval(NOW, m, Clutter.KeyState.RELEASED);
        await wait(60);
    }

    async type(text) {
        for (const ch of text) {
            const value = ch === '\n'
                ? Clutter.KEY_Return
                : Clutter.unicode_to_keysym(ch.codePointAt(0));
            this._keyboard.notify_keyval(NOW, value, Clutter.KeyState.PRESSED);
            this._keyboard.notify_keyval(NOW, value, Clutter.KeyState.RELEASED);
            // Let each key reach the text before the next.
            await wait(8);
        }
        await wait(80);
    }

    // ---- timing ----

    wait(ms) {
        return wait(ms);
    }

    async waitFor(predicate, {timeout = 3000, what = 'condition'} = {}) {
        const end = Date.now() + timeout;
        for (;;) {
            const value = await predicate();
            if (value)
                return value;
            if (Date.now() > end)
                throw new Error(`timed out waiting for ${what}`);
            await wait(25);
        }
    }

    // ---- screen ----

    shot(path) {
        return new Promise((resolve, reject) => {
            const file = Gio.File.new_for_path(path);
            const stream = file.replace(null, false, Gio.FileCreateFlags.NONE, null);
            new Shell.Screenshot().screenshot(false, stream, (shooter, res) => {
                try {
                    shooter.screenshot_finish(res);
                    stream.close(null);
                    resolve(path);
                } catch (error) {
                    reject(error);
                }
            });
        });
    }

    // Puts the Shell back to a quiet desktop: no menus, overview, or
    // notifications, and the pointer parked in a corner.
    async quiet() {
        Main.overview.hide();
        Main.messageTray.getSources().forEach(source => source.destroy());
        this.board?._closeMenu?.();
        this.panelButton()?.menu.close();
        for (const actor of global.get_window_actors())
            actor.meta_window.delete(global.get_current_time());
        global.stage.set_key_focus(null);
        this.move(1279, 799);
        // The overview animates out; notes show once it has fully hidden.
        await this.waitFor(() => !Main.overview.visible && !Main.overview.animationInProgress,
            {what: 'the overview to close'});
        await this.waitFor(() => this.board?._ready, {what: 'the notes to load'});
        await wait(250);
    }
}

function writeResult(path, result) {
    const json = JSON.stringify(result, (_key, value) =>
        value instanceof GLib.Error || value instanceof Error ? String(value) : value);
    GLib.file_set_contents(path, json);
}

export default class HeadlessHelper extends Extension {
    enable() {
        // Eval over D-Bus only answers in unsafe mode.
        global.context.unsafe_mode = true;
        globalThis.Main = Main;
        globalThis.T = new Tester();
        globalThis.__run = (src, out) => {
            let body;
            try {
                body = new AsyncFunction('T', src);
            } catch (error) {
                writeResult(out, {ok: false, error: `${error.name}: ${error.message}`, stack: ''});
                return 'started';
            }
            body(globalThis.T).then(
                value => writeResult(out, {ok: true, value: value ?? null}),
                error => writeResult(out, {
                    ok: false,
                    error: `${error?.name ?? 'Error'}: ${error?.message ?? error}`,
                    stack: error?.stack ?? '',
                }));
            return 'started';
        };
    }

    disable() {
        delete globalThis.T;
        delete globalThis.__run;
    }
}
