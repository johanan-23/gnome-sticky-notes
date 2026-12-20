// The top-bar icon and its menu, clicked like a person would.
import assert from 'node:assert/strict';
import {describe, it} from 'node:test';

import {note, store, useShell} from './harness.js';

const ctx = useShell();

describe('top-bar menu', () => {
    it('lists its actions in order', async () => {
        const labels = await ctx.sh.run(`
            const menu = await T.openPanelMenu();
            return T.menuLabels(menu).filter(Boolean);
        `);
        assert.deepEqual(labels, [
            'New note', 'Hide notes', 'Keep all notes on top', 'Delete all notes',
            'Recycle bin', 'Settings',
        ]);
        await ctx.sh.shot('panel-menu-open');
    });

    it('creates a focused, empty note from "New note"', async () => {
        const result = await ctx.sh.run(`
            const menu = await T.openPanelMenu();
            await T.clickLabel(menu.actor, 'New note');
            await T.waitFor(() => T.views().length === 1, {what: 'a note'});
            const v = T.view();
            await T.waitFor(() => global.stage.get_key_focus() === v.text, {what: 'focus in the new note'});
            await T.type('typed right away');
            return {open: menu.isOpen, showing: T.showing(v.frame), text: v.note.text,
                w: v.note.w, h: v.note.h};
        `);
        assert.equal(result.open, false, 'the menu closes');
        assert.ok(result.showing);
        assert.equal(result.text, 'typed right away', 'the new note takes typing at once');
        assert.deepEqual([result.w, result.h], [230, 180], 'uses the default new-note size');
    });

    it('hides and shows every note, and the label follows', async () => {
        const {sh} = ctx;
        await sh.reset({store: store([note({id: 1}), note({id: 2, x: 500})])});
        const hidden = await sh.run(`
            let menu = await T.openPanelMenu();
            await T.clickLabel(menu.actor, 'Hide notes');
            await T.waitFor(() => T.views().every(v => !v.frame.visible), {what: 'notes to hide'});
            menu = await T.openPanelMenu();
            const label = T.byLabel(menu.actor, 'Show notes') !== null;
            return {label, stored: T.store.hidden};
        `);
        assert.ok(hidden.label, 'the item now says "Show notes"');
        assert.equal(hidden.stored, true, 'hidden is saved');
        const shown = await sh.run(`
            const menu = await T.openPanelMenu();
            await T.clickLabel(menu.actor, 'Show notes');
            await T.waitFor(() => T.views().every(v => T.showing(v.frame)), {what: 'notes to show'});
            return T.store.hidden;
        `);
        assert.equal(shown, false);
    });

    it('turns "Keep all notes on top" on and off', async () => {
        const {sh} = ctx;
        await sh.reset({store: store([note({id: 1})])});
        const on = await sh.run(`
            const menu = await T.openPanelMenu();
            await T.clickLabel(menu.actor, 'Keep all notes on top');
            await T.wait(200);
            return {setting: T.settings.get_boolean('always-on-top'),
                layer: T.view().frame.get_parent() === T.board._desktop.top};
        `);
        assert.deepEqual(on, {setting: true, layer: true});
        const off = await sh.run(`
            const menu = await T.openPanelMenu();
            await T.clickLabel(menu.actor, 'Keep all notes on top');
            await T.wait(200);
            return T.settings.get_boolean('always-on-top');
        `);
        assert.equal(off, false);
    });

    it('moves every note to the recycle bin and restores them', async () => {
        const {sh} = ctx;
        await sh.reset({store: store([note({id: 1, text: 'First'}), note({id: 2, x: 500, text: 'Second'})])});
        const deleted = await sh.run(`
            let menu = await T.openPanelMenu();
            await T.clickLabel(menu.actor, 'Delete all notes');
            await T.clickLabel(menu.actor, 'Move every note to the recycle bin');
            await T.waitFor(() => T.views().length === 0, {what: 'notes to go'});
            menu = await T.openPanelMenu();
            const bin = T.byLabel(menu.actor, 'Recycle bin (2)') !== null;
            return {bin, trash: T.store.trash.map(n => n.text)};
        `);
        assert.ok(deleted.bin, 'the bin counts two notes');
        assert.deepEqual(deleted.trash, ['First', 'Second']);
        await sh.shot('panel-menu-bin');
        const restored = await sh.run(`
            const menu = await T.openPanelMenu();
            await T.clickLabel(menu.actor, 'Recycle bin (2)');
            await T.clickLabel(menu.actor, 'Restore all');
            await T.waitFor(() => T.views().length === 2, {what: 'notes to return'});
            return {texts: T.views().map(v => v.note.text).sort(), trash: T.store.trash.length};
        `);
        assert.deepEqual(restored, {texts: ['First', 'Second'], trash: 0});
    });

    it('restores one note, and empties the bin', async () => {
        const {sh} = ctx;
        await sh.reset({store: store([], {trash: [note({id: 1, text: 'Keep me'}), note({id: 2, text: 'Drop me'})], next_id: 3})});
        const result = await sh.run(`
            let menu = await T.openPanelMenu();
            await T.clickLabel(menu.actor, 'Recycle bin (2)');
            await T.clickLabel(menu.actor, 'Keep me');
            await T.waitFor(() => T.views().length === 1, {what: 'the note to return'});
            const back = T.view().note.text;
            menu = await T.openPanelMenu();
            await T.clickLabel(menu.actor, 'Recycle bin (1)');
            await T.clickLabel(menu.actor, 'Empty recycle bin');
            await T.wait(200);
            menu = await T.openPanelMenu();
            await T.clickLabel(menu.actor, 'Recycle bin');
            const empty = T.byLabel(menu.actor, 'Nothing deleted') !== null;
            return {back, trash: T.store.trash.length, empty};
        `);
        assert.deepEqual(result, {back: 'Keep me', trash: 0, empty: true});
    });

    it('greys out "Delete all notes" when there are none', async () => {
        const sensitive = await ctx.sh.run(`
            await T.openPanelMenu();
            return T.Main.panel.statusArea['sticky-notes'] && T.ext._menu._deleteAll.reactive;
        `);
        assert.equal(sensitive, false);
    });

    it('hides the icon when "show-indicator" is off, and notes keep working', async () => {
        const {sh} = ctx;
        await sh.setting('show-indicator', false);
        const off = await sh.run(`
            const gone = !T.panelButton();
            T.board.create(null);
            await T.waitFor(() => T.views().length === 1, {what: 'a note'});
            return gone;
        `);
        assert.equal(off, true);
        await sh.setting('show-indicator', true);
        assert.equal(await sh.run('return T.showing(T.panelButton());'), true);
    });
});
