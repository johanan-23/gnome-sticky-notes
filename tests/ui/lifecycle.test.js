// Enable, disable, first run, saving and loading.
import assert from 'node:assert/strict';
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {describe, it} from 'node:test';

import {note, store, useShell} from './harness.js';

const ctx = useShell();

describe('lifecycle', () => {
    it('shows the welcome note on first run, and saves it', async () => {
        const {sh} = ctx;
        await sh.reset({store: null});
        const state = await sh.run(`
            const v = T.view();
            return {count: T.views().length, showing: T.showing(v.frame), text: v.note.text};
        `);
        assert.equal(state.count, 1);
        assert.ok(state.showing, 'the welcome note is on screen');
        assert.match(state.text, /Drag the top edge to move/);
        assert.ok(existsSync(sh.notesFile), 'the welcome note is written to disk at once');
        await sh.shot('lifecycle-welcome');
    });

    it('does not bring the welcome note back once it is deleted', async () => {
        const {sh} = ctx;
        await sh.reset({store: store([])});
        assert.equal(await sh.run('return T.views().length;'), 0);
    });

    it('loads saved notes where they were left', async () => {
        const {sh} = ctx;
        await sh.reset({store: store([
            note({id: 4, x: 200, y: 150, w: 260, h: 200, text: 'Buy milk', color: 3}),
            note({id: 9, x: 700, y: 300, text: 'Call Sam'}),
        ])});
        const views = await sh.run(`
            return T.views().map(v => ({id: v.note.id, box: T.box(v.frame),
                text: v.text.text, showing: T.showing(v.frame)}));
        `);
        assert.deepEqual(views.map(v => v.id), [4, 9]);
        assert.deepEqual([views[0].box.x, views[0].box.y, views[0].box.w], [200, 150, 260]);
        assert.equal(views[0].text, 'Buy milk');
        assert.ok(views.every(v => v.showing));
    });

    it('removes everything it added when disabled, and comes back the same', async () => {
        const {sh} = ctx;
        await sh.reset({store: store([note({id: 1, text: 'Persist me'})])});
        const before = await sh.run(`
            return {stage: T.findAll(global.stage, () => true).length,
                uiChildren: T.Main.layoutManager.uiGroup.get_n_children(),
                panel: !!T.panelButton()};
        `);
        assert.ok(before.panel);
        await sh.disable();
        const off = await sh.run(`
            return {stage: T.findAll(global.stage, () => true).length,
                uiChildren: T.Main.layoutManager.uiGroup.get_n_children(),
                panel: !!T.Main.panel.statusArea['sticky-notes'],
                keybinding: global.display.get_keybinding_action(0, 0),
                notes: T.findAll(global.stage, a => a.style_class?.includes?.('sticky')).length};
        `);
        assert.equal(off.panel, false, 'the top-bar button is gone');
        assert.equal(off.notes, 0, 'no note actors are left on the stage');
        assert.ok(off.stage < before.stage, 'actors were removed');
        await sh.enable();
        await sh.run('await T.quiet();');
        const after = await sh.run(`
            return {uiChildren: T.Main.layoutManager.uiGroup.get_n_children(),
                text: T.view()?.text.text, panel: !!T.panelButton()};
        `);
        assert.equal(after.uiChildren, before.uiChildren, 'no actors pile up across cycles');
        assert.equal(after.text, 'Persist me');
        assert.ok(after.panel);
    });

    it('survives ten quick disable and enable cycles', async () => {
        const {sh} = ctx;
        await sh.reset({store: store([note({id: 1, text: 'Cycle'})])});
        const start = await sh.run('return T.Main.layoutManager.uiGroup.get_n_children();');
        for (let i = 0; i < 10; i++) {
            await sh.disable();
            await sh.enable();
        }
        await sh.run('await T.quiet();');
        const end = await sh.run(`return {children: T.Main.layoutManager.uiGroup.get_n_children(),
            views: T.views().length};`);
        assert.equal(end.children, start);
        assert.equal(end.views, 1);
    });

    it('saves edits to disk', async () => {
        const {sh} = ctx;
        await sh.reset({store: store([note({id: 1, text: ''})])});
        await sh.run(`
            const v = T.view();
            await T.clickActor(v.text);
            await T.type('Saved text');
        `);
        await sh.run(`await T.waitFor(() => {
            const [, bytes] = T.GLib.file_get_contents(T.board._path);
            return new TextDecoder().decode(bytes).includes('Saved text');
        }, {timeout: 5000, what: 'the edit to be saved'});`);
        const saved = sh.readNotesFile();
        assert.equal(saved.notes[0].text, 'Saved text');
    });

    it('keeps a damaged notes file aside instead of losing it', async () => {
        const {sh} = ctx;
        await sh.reset({store: store([])});
        await sh.disable();
        writeFileSync(sh.notesFile, '{ this is not json');
        await sh.enable();
        await sh.run('await T.quiet();');
        assert.ok(existsSync(`${sh.notesFile}.damaged`), 'a .damaged copy is kept');
        assert.equal(readFileSync(`${sh.notesFile}.damaged`, 'utf8'), '{ this is not json');
        // The warning about the damaged file is expected here.
        sh.markLog();
    });
});
