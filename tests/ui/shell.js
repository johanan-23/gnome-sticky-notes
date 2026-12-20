// Node side of the UI tests: talks to the headless GNOME Shell started by
// tools/headless-shell.sh. Test bodies run inside the Shell with the helper
// object T (tools/headless-helper/extension.js); results come back as JSON.
import {execFile, execFileSync, spawn} from 'node:child_process';
import {existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {createInterface} from 'node:readline';
import {join, resolve} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {promisify} from 'node:util';

const run = promisify(execFile);

export const ROOT = resolve(import.meta.dirname, '../..');
export const SCRIPT = join(ROOT, 'tools/headless-shell.sh');
export const UUID = JSON.parse(readFileSync(join(ROOT, 'extension/metadata.json'), 'utf8')).uuid;
export const OUTPUT = join(ROOT, 'tests/ui/output');
const INSTANCE = process.env.SNH_ID ?? '0';
const STATE = join(process.env.TMPDIR || '/tmp', `sticky-notes-headless-${INSTANCE}.path`);

// Lines in the Shell log that mean the extension misbehaved.
const BAD_LOG = /JS ERROR|JS WARNING|Sticky Notes:|sticky-notes@|Gjs-CRITICAL|Clutter-CRITICAL|St-CRITICAL|Mutter-CRITICAL/;
// Lines from the test machinery or the bare headless session, not from us.
const IGNORED_LOG = /headless-helper|unsafe mode|AuthenticationAgent|accessibility bus|portal|camera monitor/;

export function isRunning() {
    if (!existsSync(STATE))
        return false;
    const dir = readFileSync(STATE, 'utf8').trim();
    try {
        process.kill(Number(readFileSync(join(dir, 'pid'), 'utf8')), 0);
        return true;
    } catch {
        return false;
    }
}

export function startShell() {
    execFileSync(SCRIPT, ['start'], {stdio: 'inherit'});
}

export function stopShell() {
    if (existsSync(STATE))
        execFileSync(SCRIPT, ['stop'], {stdio: 'inherit'});
}

export class Shell {
    constructor() {
        if (!existsSync(STATE))
            throw new Error('no test shell; run tools/headless-shell.sh start, or npm run test:ui');
        this.dir = readFileSync(STATE, 'utf8').trim();
        this.bus = readFileSync(join(this.dir, 'bus'), 'utf8').trim();
        this.log = join(this.dir, 'shell.log');
        this._logStart = 0;
        this._seq = 0;
        mkdirSync(join(this.dir, 'results'), {recursive: true});
    }

    get env() {
        return {
            ...process.env,
            DBUS_SESSION_BUS_ADDRESS: this.bus,
            XDG_DATA_HOME: join(this.dir, 'data'),
            XDG_CONFIG_HOME: join(this.dir, 'config'),
            XDG_CACHE_HOME: join(this.dir, 'cache'),
            XDG_RUNTIME_DIR: join(this.dir, 'run'),
            GSETTINGS_BACKEND: 'keyfile',
        };
    }

    async _call(method, ...args) {
        const {stdout} = await run('gdbus', [
            'call', '--session', '-d', 'org.gnome.Shell', '-o', '/org/gnome/Shell',
            '-m', method, ...args,
        ], {env: this.env});
        return stdout.trim();
    }

    // Runs an async function body inside the Shell with `T` in scope and
    // returns what it returns. Throws with the in-Shell stack on failure.
    async run(body, {timeout = 30000} = {}) {
        const out = join(this.dir, 'results', `${process.pid}-${++this._seq}.json`);
        rmSync(out, {force: true});
        // gdbus parses arguments as GVariant text; a JSON string is one.
        const reply = await this._call('org.gnome.Shell.Eval',
            JSON.stringify(`__run(${JSON.stringify(body)}, ${JSON.stringify(out)})`));
        if (!reply.startsWith('(true,'))
            throw new Error(`Eval refused: ${reply}`);
        const end = Date.now() + timeout;
        while (!existsSync(out) || statSync(out).size === 0) {
            if (Date.now() > end)
                throw new Error(`no result after ${timeout} ms for:\n${body}`);
            await sleep(20);
        }
        const result = JSON.parse(readFileSync(out, 'utf8'));
        rmSync(out, {force: true});
        if (!result.ok) {
            const error = new Error(`${result.error}\n--- in shell ---\n${result.stack}`);
            error.shellError = result.error;
            throw error;
        }
        return result.value;
    }

    // The major version of the GNOME Shell under test.
    async shellVersion() {
        this._version ??= await this.run('return T.shellVersion;');
        return this._version;
    }

    async enable() {
        await this._call('org.gnome.Shell.Extensions.EnableExtension', UUID);
        await this.run(`await T.waitFor(() => T.extension.state === 1 && T.board?._ready,
            {what: 'the extension to enable'});`);
    }

    async disable() {
        await this._call('org.gnome.Shell.Extensions.DisableExtension', UUID);
        await this.run(`await T.waitFor(() => T.extension.state !== 1,
            {what: 'the extension to disable'});`);
    }

    get notesFile() {
        return join(this.dir, 'data/sticky-notes/notes.json');
    }

    readNotesFile() {
        return JSON.parse(readFileSync(this.notesFile, 'utf8'));
    }

    // Puts everything back to a known state: default settings, the given
    // notes file (null: none, so the welcome note appears; omitted: an empty
    // board), no menus, windows or overview.
    async reset({store = {version: 1, hidden: false, next_id: 1, notes: [], trash: []}, settings = {}} = {}) {
        await this.disable();
        rmSync(join(this.dir, 'data/sticky-notes'), {recursive: true, force: true});
        if (store) {
            mkdirSync(join(this.dir, 'data/sticky-notes'), {recursive: true});
            writeFileSync(this.notesFile, JSON.stringify(store));
        }
        await this.run(`
            // The instance outlives disable(), so its settings are reachable.
            const s = T.extension.stateObj.getSettings();
            for (const key of s.settings_schema.list_keys())
                s.reset(key);
            const values = ${JSON.stringify(settings)};
            for (const [key, value] of Object.entries(values)) {
                const type = s.settings_schema.get_key(key).get_value_type().dup_string();
                s.set_value(key, new T.GLib.Variant(type, value));
            }
            T.Gio.Settings.sync();
        `);
        await this.enable();
        await this.run('await T.quiet();');
        this.markLog();
    }

    async setting(key, value) {
        return this.run(`
            const s = T.settings;
            const type = s.settings_schema.get_key(${JSON.stringify(key)}).get_value_type().dup_string();
            s.set_value(${JSON.stringify(key)}, new T.GLib.Variant(type, ${JSON.stringify(value)}));
            await T.wait(150);
        `);
    }

    async shot(name) {
        mkdirSync(OUTPUT, {recursive: true});
        const path = join(OUTPUT, `${name}.png`);
        await this.run(`return await T.shot(${JSON.stringify(path)});`);
        // An empty file means the PNG encoder failed (in a container: glycin
        // could not start its bubblewrap sandbox). Screenshots are part of
        // the review, so that is an error, not a skipped picture.
        if (!existsSync(path) || statSync(path).size === 0)
            throw new Error(`screenshot ${path} is empty; is the PNG encoder (glycin/bubblewrap) working?`);
        return path;
    }

    markLog() {
        this._logStart = existsSync(this.log) ? statSync(this.log).size : 0;
    }

    // Errors and warnings the Shell logged since markLog().
    logProblems() {
        if (!existsSync(this.log))
            return [];
        const text = readFileSync(this.log, 'utf8').slice(this._logStart);
        return text.split('\n').filter(line => BAD_LOG.test(line) && !IGNORED_LOG.test(line));
    }

    // Opens the real preferences UI in a GTK window on the test display.
    async openPrefs() {
        const prefs = new Prefs(this);
        await prefs.open();
        return prefs;
    }
}

// GNOME Shell keeps the Shew typelib its prefs base class needs in a
// private folder.
function shellTypelibDir() {
    for (const lib of ['/usr/lib64', '/usr/lib', '/usr/lib/x86_64-linux-gnu', '/usr/lib/aarch64-linux-gnu']) {
        const dir = join(lib, 'gnome-shell/girepository-1.0');
        if (existsSync(dir) && readdirSync(dir).some(name => name.startsWith('Shew-')))
            return [dir, join(lib, 'gnome-shell')];
    }
    throw new Error('cannot find the Shew typelib of GNOME Shell');
}

export const PREFS_TITLE = 'Sticky Notes Prefs Test';

export class Prefs {
    constructor(shell) {
        this.shell = shell;
        this.stderr = '';
        this._waiting = [];
    }

    async open() {
        const [typelibs, libs] = shellTypelibDir();
        const extensionDir = join(this.shell.dir, 'data/gnome-shell/extensions', UUID);
        this.proc = spawn('gjs', ['-m', join(ROOT, 'tests/ui/prefs-host.js'), extensionDir], {
            env: {
                ...this.shell.env,
                WAYLAND_DISPLAY: `wayland-snh-${INSTANCE}`,
                GDK_BACKEND: 'wayland',
                GTK_A11Y: 'none',
                GI_TYPELIB_PATH: [typelibs, process.env.GI_TYPELIB_PATH].filter(Boolean).join(':'),
                LD_LIBRARY_PATH: [libs, process.env.LD_LIBRARY_PATH].filter(Boolean).join(':'),
            },
            stdio: ['pipe', 'pipe', 'pipe'],
        });
        this.proc.stderr.on('data', chunk => {
            this.stderr += chunk;
        });
        this._lines = createInterface({input: this.proc.stdout});
        this._lines.on('line', line => {
            let value;
            try {
                value = JSON.parse(line);
            } catch {
                this.stderr += `${line}\n`;
                return;
            }
            this._waiting.shift()?.(value);
        });
        let ready;
        try {
            ready = await this._next(20000);
        } catch (error) {
            this.proc.kill('SIGKILL');
            throw error;
        }
        if (!ready.ready) {
            this.proc.kill('SIGKILL');
            throw new Error(`preferences failed to open: ${ready.error}\n${this.stderr}`);
        }
        // Make the window tall and put it at a known place, out of the overview.
        this.frame = await this.shell.run(`
            const actor = await T.waitFor(() => global.get_window_actors()
                .find(a => a.meta_window.get_title() === ${JSON.stringify(PREFS_TITLE)}),
            {timeout: 10000, what: 'the preferences window'});
            T.Main.overview.hide();
            await T.waitFor(() => !T.Main.overview.visible, {what: 'the overview to close'});
            const w = actor.meta_window;
            w.move_resize_frame(true, 340, 40, 600, 760);
            w.activate(global.get_current_time());
            await T.wait(700);
            const r = w.get_buffer_rect();
            return {x: r.x, y: r.y, w: r.width, h: r.height};
        `);
        return this;
    }

    _next(timeout = 10000) {
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error(`preferences host did not answer\n${this.stderr}`)), timeout);
            this._waiting.push(value => {
                clearTimeout(timer);
                resolve(value);
            });
        });
    }

    async _ask(command) {
        const answer = this._next();
        this.proc.stdin.write(`${JSON.stringify(command)}\n`);
        const value = await answer;
        if (value.error)
            throw new Error(value.error);
        return value;
    }

    async state() {
        return this._ask({cmd: 'rows'});
    }

    async row(title) {
        const {rows} = await this.state();
        const row = rows.find(r => r.title === title);
        if (!row)
            throw new Error(`no preferences row titled ${JSON.stringify(title)}; rows: ${rows.map(r => r.title).join(', ')}`);
        return row;
    }

    // Scrolls the row titled `title` into view and returns its state.
    async reveal(title) {
        await this._ask({cmd: 'reveal', title});
        return this.row(title);
    }

    // Shows a page of the window: 'general' or 'appearance'.
    async page(name) {
        await this._ask({cmd: 'page', name});
    }

    // Clicks a button in a group's header, such as the palette's "Add a color".
    async clickGroupButton(group, name, retried = false) {
        const {groups} = await this.state();
        const found = groups.find(g => g.title === group);
        if (!found)
            throw new Error(`no group ${group}`);
        if (!found.buttons.length && !retried) {
            await this.page(found.page);
            return this.clickGroupButton(group, name, true);
        }
        const button = found.buttons.find(b => b.name === name);
        if (!button)
            throw new Error(`group ${group} has no button ${name}`);
        const [x, y] = this._screen(button.rect);
        await this.shell.run(`await T.click(${x}, ${y}); await T.wait(300);`);
    }

    // Clicks a row's text field, replaces its text by typing, and presses Enter.
    async typeInto(title, text) {
        await this.click(title, 'entry');
        await this.shell.run(`
            await T.key('a', ['Control_L']);
            await T.type(${JSON.stringify(text)});
            await T.key('Return');
            await T.wait(300);
        `);
        const {rows} = await this.state();
        return rows.find(r => r.title === title) ?? null;
    }

    // Screen point of a rect the host reported in surface pixels.
    _screen(rect) {
        return [this.frame.x + rect.cx, this.frame.y + rect.cy];
    }

    // Scrolls a row into view and clicks one of its parts with real input.
    async click(title, part = 'control') {
        let row = await this.row(title);
        if (!row.visible)
            row = await this.reveal(title);
        let rect = row[part] ?? row.rect;
        if (part.startsWith('button:')) {
            const name = part.slice('button:'.length);
            const button = row.buttons.find(b => b.name === name);
            if (!button)
                throw new Error(`row ${title} has no button ${name}; it has ${row.buttons.map(b => b.name).join(', ')}`);
            rect = button.rect;
        }
        if (!rect)
            throw new Error(`row ${title} has no ${part}`);
        const [x, y] = this._screen(rect);
        await this.shell.run(`await T.click(${x}, ${y}); await T.wait(250);`);
        // A click can rename or remove its own row (a palette color).
        const {rows} = await this.state();
        return rows.find(r => r.title === title) ?? null;
    }

    async close() {
        if (!this.proc || this.proc.exitCode !== null)
            return;
        const exited = new Promise(resolve => this.proc.once('exit', resolve));
        this.proc.stdin.write('{"cmd": "quit"}\n');
        const timer = setTimeout(() => this.proc.kill('SIGKILL'), 5000);
        await exited;
        clearTimeout(timer);
    }

    // GTK and GJS complaints from the preferences process.
    problems() {
        return this.stderr.split('\n')
            .filter(line => /JS ERROR|JS WARNING|CRITICAL|Error:/.test(line))
            .filter(line => !/accessibility bus|GITypeInfo/.test(line));
    }
}
