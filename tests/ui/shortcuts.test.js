// The global keyboard shortcuts, pressed on a virtual keyboard.
import assert from 'node:assert/strict';
import {describe, it} from 'node:test';

import {note, store, useShell} from './harness.js';

const ctx = useShell();

describe('shortcuts', () => {
    it('Ctrl+Super+N makes a note at the pointer, ready for typing', async () => {
        const r = await ctx.sh.run(`
            T.move(600, 400);
            await T.wait(100);
            await T.key('n', ['Control_L', 'Super_L']);
            const v = await T.waitFor(() => T.view(), {what: 'a note'});
            await T.waitFor(() => global.stage.get_key_focus() === v.text, {what: 'focus'});
            await T.type('quick');
            const b = T.box(v.frame);
            return {near: Math.abs(b.x - 600) < 300 && Math.abs(b.y - 400) < 300, text: v.note.text};
        `);
        assert.deepEqual(r, {near: true, text: 'quick'});
    });

    it('Ctrl+Super+N while typing in a note moves the typing to the new note', {
        todo: 'known bug: keyboard focus stays in the old note, so text goes there',
    }, async () => {
        await ctx.sh.reset({store: store([note({id: 1, x: 100, y: 100, text: 'old'})])});
        const r = await ctx.sh.run(`
            const old = T.view(1);
            await T.clickActor(old.text);
            T.move(700, 400);
            await T.key('n', ['Control_L', 'Super_L']);
            await T.waitFor(() => T.views().length === 2, {what: 'a note'});
            await T.wait(400);
            await T.type('new');
            return {old: old.note.text, fresh: T.view().note.text};
        `);
        assert.deepEqual(r, {old: 'old', fresh: 'new'});
    });

    it('"New note" in the top-bar menu works from the overview and closes it', async () => {
        const r = await ctx.sh.run(`
            T.Main.overview.show();
            await T.waitFor(() => T.Main.overview.visible && !T.Main.overview.animationInProgress, {what: 'the overview'});
            const menu = await T.openPanelMenu();
            await T.clickLabel(menu.actor, 'New note');
            await T.waitFor(() => !T.Main.overview.visible && !T.Main.overview.animationInProgress,
                {what: 'the overview to close'});
            const v = await T.waitFor(() => T.view(), {what: 'a note'});
            await T.waitFor(() => T.showing(v.frame), {what: 'the note to show'});
            return true;
        `);
        assert.equal(r, true);
    });

    it('Ctrl+Super+H hides and shows every note', async () => {
        await ctx.sh.reset({store: store([note({id: 1}), note({id: 2, x: 600})])});
        const r = await ctx.sh.run(`
            await T.key('h', ['Control_L', 'Super_L']);
            await T.waitFor(() => T.views().every(v => !v.frame.visible), {what: 'notes to hide'});
            const hidden = T.store.hidden;
            await T.key('h', ['Control_L', 'Super_L']);
            await T.waitFor(() => T.views().every(v => T.showing(v.frame)), {what: 'notes to show'});
            return {hidden, shown: !T.store.hidden};
        `);
        assert.deepEqual(r, {hidden: true, shown: true});
    });

    it('a new shortcut takes effect at once, and the old one stops', async () => {
        await ctx.sh.setting('new-note', ['<Control><Alt>j']);
        const r = await ctx.sh.run(`
            T.move(500, 400);
            await T.key('n', ['Control_L', 'Super_L']);
            await T.wait(300);
            const old = T.views().length;
            await T.key('j', ['Control_L', 'Alt_L']);
            await T.waitFor(() => T.views().length === 1, {what: 'a note from the new shortcut'});
            return {old, now: T.views().length};
        `);
        assert.deepEqual(r, {old: 0, now: 1});
    });

    it('a disabled shortcut does nothing', async () => {
        await ctx.sh.setting('toggle-notes', []);
        await ctx.sh.reset({store: store([note({id: 1})]), settings: {'toggle-notes': []}});
        const hidden = await ctx.sh.run(`
            await T.key('h', ['Control_L', 'Super_L']);
            await T.wait(400);
            return T.store.hidden;
        `);
        assert.equal(hidden, false);
    });
});
