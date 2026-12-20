// The preferences window: the real prefs.js in a GTK window, clicked with
// real input, checked against the settings and the running extension.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {after, describe, it} from 'node:test';

import {note, store, useShell} from './harness.js';
import {ROOT} from './shell.js';

const ctx = useShell();
let prefs = null;

async function open() {
    await prefs?.close();
    prefs = await ctx.sh.openPrefs();
    return prefs;
}

after(async () => {
    await prefs?.close();
});

const SWITCHES = {
    'Show on all workspaces': 'stick',
    'Keep the note you are typing in front of the other notes': 'sink-unfocused',
    'Keep all notes on top': 'always-on-top',
    'Fade notes in and out': 'fade-notes',
    'Use system font': 'use-system-font',
    'Show top-bar icon': 'show-indicator',
    'Pick the text color automatically': 'auto-text-color',
    'Draw a border': 'show-border',
};

function schemaKeys() {
    const xml = readFileSync(join(ROOT, 'extension/schemas/org.gnome.shell.extensions.sticky-notes.gschema.xml'), 'utf8');
    return [...xml.matchAll(/<key name="([^"]+)"/g)].map(m => m[1]);
}

describe('preferences window', () => {
    it('opens without errors and shows every group', async () => {
        const p = await open();
        const {groups, rows} = await p.state();
        assert.deepEqual(groups.map(g => g.title).filter(Boolean),
            ['Desktop', 'New notes', 'Size limit', 'Top bar', 'Shortcuts',
                'Preview', 'Palette', 'Colors', 'Notes', 'Font']);
        assert.ok(rows.length >= 12, `${rows.length} rows`);
        assert.deepEqual(p.problems(), []);
        await ctx.sh.shot('prefs-top');
    });

    it('has a control for every setting', async () => {
        const p = await open();
        const {rows} = await p.state();
        const titles = rows.map(r => r.title);
        const covered = new Set([
            ...Object.entries(SWITCHES).filter(([t]) => titles.includes(t)).map(([, k]) => k),
            ...(titles.includes('Custom font') ? ['font-name'] : []),
            ...(titles.includes('Width') ? ['note-width'] : []),
            ...(titles.includes('Height') ? ['note-height'] : []),
            ...(titles.includes('Maximum width') ? ['max-width'] : []),
            ...(titles.includes('Maximum height') ? ['max-height'] : []),
            ...(titles.includes('New note at the pointer') ? ['new-note'] : []),
            ...(titles.includes('Show or hide every note') ? ['toggle-notes'] : []),
            ...(titles.includes('Reset to the default colors') ? ['palette'] : []),
            ...(titles.includes('Saturation') ? ['color-saturation'] : []),
            ...(titles.includes('Contrast') ? ['color-contrast'] : []),
            ...(titles.includes('Color of new notes') ? ['default-color'] : []),
            ...(titles.includes('Background opacity') ? ['note-opacity'] : []),
            ...(titles.includes('Pick the text color automatically') ? ['auto-text-color'] : []),
            ...(titles.includes('Text color') ? ['text-color'] : []),
            ...(titles.includes('Draw a border') ? ['show-border'] : []),
            ...(titles.includes('Border color') ? ['border-color'] : []),
            ...(titles.includes('Text size of new notes') ? ['note-font-size'] : []),
        ]);
        const missing = schemaKeys().filter(key => !covered.has(key));
        assert.deepEqual(missing, [], 'every schema key has a row in the preferences');
    });

    for (const [title, key] of Object.entries(SWITCHES)) {
        it(`clicking "${title}" flips ${key} and back`, async () => {
            const p = await open();
            const before = await ctx.sh.run(`return T.settings.get_boolean(${JSON.stringify(key)});`);
            const row = await p.click(title);
            assert.equal(row.active, !before, 'the switch moved');
            const now = await ctx.sh.run(`
                await T.waitFor(() => T.settings.get_boolean(${JSON.stringify(key)}) === ${!before},
                    {what: 'the extension to see the change'});
                return T.settings.get_boolean(${JSON.stringify(key)});
            `);
            assert.equal(now, !before);
            await p.click(title);
            const back = await ctx.sh.run(`
                await T.waitFor(() => T.settings.get_boolean(${JSON.stringify(key)}) === ${before},
                    {what: 'the setting to return'});
                return true;
            `);
            assert.equal(back, true);
        });
    }

    it('turning the top-bar icon off in the window removes it from the top bar', async () => {
        const p = await open();
        await p.click('Show top-bar icon');
        assert.equal(await ctx.sh.run(`
            await T.waitFor(() => !T.panelButton(), {what: 'the icon to go'});
            return !T.panelButton();
        `), true);
        await ctx.sh.shot('prefs-icon-hidden');
        await p.click('Show top-bar icon');
        assert.equal(await ctx.sh.run(`
            await T.waitFor(() => T.panelButton(), {what: 'the icon to return'});
            return T.showing(T.panelButton());
        `), true);
    });

    it('greys out the custom font while the system font is used', async () => {
        const p = await open();
        assert.equal((await p.row('Custom font')).sensitive, false);
        await p.click('Use system font');
        assert.equal((await p.row('Custom font')).sensitive, true);
        await p.click('Use system font');
    });

    it('the + and - buttons change the new-note width, and new notes follow', async () => {
        await ctx.sh.reset({store: store([note({id: 1, x: 900, y: 500})])});
        const p = await open();
        await p.click('Width', 'plus');
        await p.click('Width', 'plus');
        const row = await p.row('Width');
        assert.equal(row.value, 250);
        const w = await ctx.sh.run(`
            await T.waitFor(() => T.settings.get_int('note-width') === 250, {what: 'the setting'});
            T.board.create([100, 100]);
            await T.waitFor(() => T.views().length === 2, {what: 'a note'});
            return T.view().note.w;
        `);
        assert.equal(w, 250);
        await p.click('Width', 'minus');
        await p.click('Width', 'minus');
        assert.equal((await p.row('Width')).value, 230);
    });

    it('shows the shortcuts the extension uses', async () => {
        const p = await open();
        assert.equal((await p.row('New note at the pointer')).accelerator, '<Control><Super>n');
        assert.equal((await p.row('Show or hide every note')).accelerator, '<Control><Super>h');
    });

    it('scrolls to the bottom and everything is reachable', async () => {
        const p = await open();
        const row = await p.reveal('Show or hide every note');
        assert.ok(row.visible, 'the last row can be brought into view');
        await ctx.sh.shot('prefs-bottom');
        assert.deepEqual(p.problems(), []);
    });
});
