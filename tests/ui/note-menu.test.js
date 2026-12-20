// The menu a right-click opens on a note.
import assert from 'node:assert/strict';
import {describe, it} from 'node:test';

import {note, store, useShell} from './harness.js';

const ctx = useShell();

async function withNote(fields = {}) {
    await ctx.sh.reset({store: store([note({id: 1, x: 200, y: 200, w: 260, h: 200, text: 'Menu note', ...fields})])});
}

// Opens the menu on note `id` (the last one by default) and returns nothing;
// T.noteMenu() is the open menu inside the next run.
const OPEN = `
    const v = T.view();
    await T.rightClickActor(v.grip);
    const menu = await T.waitFor(() => T.noteMenu()?.isOpen && T.noteMenu(), {what: 'the note menu'});
    await T.wait(250);
`;

describe('note menu', () => {
    it('offers colors, edit tools and note actions', async () => {
        await withNote();
        const r = await ctx.sh.run(`${OPEN}
            const swatches = T.findAll(menu.actor, a => a.style_class?.startsWith?.('sticky-swatch ')).length;
            const tools = T.findAll(menu.actor, a => a.style_class === 'sticky-menu-tool').map(a => a.accessible_name);
            return {swatches, tools, labels: T.menuLabels(menu).filter(Boolean)};
        `);
        assert.equal(r.swatches, 16);
        assert.deepEqual(r.tools, ['Cut (Ctrl+X)', 'Copy (Ctrl+C)', 'Paste (Ctrl+V)', 'Undo (Ctrl+Z)', 'Redo (Ctrl+Shift+Z)']);
        assert.deepEqual(r.labels, ['New note', 'Duplicate', 'Lock', 'Always on top', 'Smaller text', 'Larger text', 'Delete']);
        await ctx.sh.shot('note-menu');
    });

    it('stays on screen for a note in the bottom-right corner', async () => {
        await withNote({x: 1040, y: 600});
        const r = await ctx.sh.run(`${OPEN}
            const b = T.box(menu.actor);
            return {right: b.x + b.w, bottom: b.y + b.h};
        `);
        assert.ok(r.right <= 1280 && r.bottom <= 800, `menu fits: ${JSON.stringify(r)}`);
    });

    it('changes the color, marks it, and saves it', async () => {
        await withNote({color: 0});
        const r = await ctx.sh.run(`${OPEN}
            const swatches = T.findAll(menu.actor, a => a.style_class?.startsWith?.('sticky-swatch '));
            const target = swatches[5];
            await T.clickActor(target);
            await T.wait(150);
            const current = swatches.filter(s => s.style_class.includes('current'));
            return {color: v.note.color, current: current.length, marked: current[0] === target,
                card: v.card.style_class};
        `);
        assert.notEqual(r.color, 0);
        assert.equal(r.current, 1, 'exactly one swatch is marked');
        assert.ok(r.marked, 'the clicked swatch is the marked one');
        await ctx.sh.shot('note-menu-color');
    });

    it('gives each of the 16 colors a distinct look', async () => {
        await withNote();
        const colors = await ctx.sh.run(`
            const v = T.view();
            const seen = [];
            for (let i = 0; i < 16; i++) {
                T.board._setColor(v, i);
                await T.wait(30);
                const c = v.card.get_theme_node().get_background_color();
                seen.push([c.red, c.green, c.blue, c.alpha].join(','));
            }
            return seen;
        `);
        assert.equal(new Set(colors).size, 16, `colors: ${colors.join(' | ')}`);
        assert.ok(colors.every(c => !c.endsWith(',0')), 'no color is transparent');
    });

    it('duplicates a note next to it, with the same text and color', async () => {
        await withNote({color: 3, text: 'Twin'});
        const r = await ctx.sh.run(`${OPEN}
            await T.clickLabel(menu.actor, 'Duplicate');
            await T.waitFor(() => T.views().length === 2, {what: 'the copy'});
            const [a, b] = T.views();
            const overlap = !(b.note.x >= a.note.x + a.note.w || a.note.x >= b.note.x + b.note.w ||
                b.note.y >= a.note.y + a.note.h || a.note.y >= b.note.y + b.note.h);
            return {text: b.note.text, color: b.note.color, overlap};
        `);
        assert.deepEqual(r, {text: 'Twin', color: 3, overlap: false});
    });

    it('the duplicate takes the typing', {
        todo: 'known bug: a new note is not focused while another note is focused (_focusLater)',
    }, async () => {
        await withNote({text: 'Twin'});
        const r = await ctx.sh.run(`${OPEN}
            await T.clickLabel(menu.actor, 'Duplicate');
            await T.waitFor(() => T.views().length === 2, {what: 'the copy'});
            const b = T.view();
            await T.wait(400);
            await T.type('!');
            return {copy: b.note.text, original: v.note.text};
        `);
        assert.deepEqual(r, {copy: 'Twin!', original: 'Twin'});
    });

    it('locks and unlocks a note', async () => {
        await withNote();
        const locked = await ctx.sh.run(`${OPEN}
            await T.clickLabel(menu.actor, 'Lock');
            await T.wait(250);
            return {locked: v.note.locked, editable: v.text.editable};
        `);
        assert.deepEqual(locked, {locked: true, editable: false});
        await ctx.sh.shot('note-menu-locked');
        const unlocked = await ctx.sh.run(`${OPEN}
            await T.clickLabel(menu.actor, 'Unlock');
            await T.wait(250);
            return v.note.locked;
        `);
        assert.equal(unlocked, false);
    });

    it('keeps one note above windows with "Always on top"', async () => {
        await withNote();
        const r = await ctx.sh.run(`${OPEN}
            await T.clickLabel(menu.actor, 'Always on top');
            await T.wait(300);
            return {onTop: v.note.on_top, layer: v.frame.get_parent() === T.board._desktop.top};
        `);
        assert.deepEqual(r, {onTop: true, layer: true});
    });

    it('changes the note text size within 11 to 16', async () => {
        await withNote({size: 13});
        const sizes = await ctx.sh.run(`
            const out = [];
            for (const label of ['Larger text', 'Larger text', 'Larger text', 'Larger text',
                'Smaller text', 'Smaller text', 'Smaller text', 'Smaller text', 'Smaller text', 'Smaller text', 'Smaller text']) {
                const v = T.view();
                await T.rightClickActor(v.grip);
                const menu = await T.waitFor(() => T.noteMenu()?.isOpen && T.noteMenu(), {what: 'the note menu'});
                await T.clickLabel(menu.actor, label);
                await T.wait(150);
                out.push(v.note.size);
            }
            return out;
        `);
        assert.deepEqual(sizes, [14, 15, 16, 16, 15, 14, 13, 12, 11, 11, 11]);
    });

    it('deletes a note to the recycle bin', async () => {
        await withNote({text: 'Bin me'});
        const r = await ctx.sh.run(`${OPEN}
            await T.clickLabel(menu.actor, 'Delete');
            await T.waitFor(() => T.views().length === 0, {what: 'the note to go'});
            return T.store.trash.map(n => n.text);
        `);
        assert.deepEqual(r, ['Bin me']);
    });

    it('creates a new note from the menu', async () => {
        await withNote();
        const count = await ctx.sh.run(`${OPEN}
            await T.clickLabel(menu.actor, 'New note');
            await T.waitFor(() => T.views().length === 2, {what: 'a new note'});
            return T.views().length;
        `);
        assert.equal(count, 2);
    });

    it('copies the selection from the menu and pastes it', async () => {
        await withNote({text: 'clip'});
        const r = await ctx.sh.run(`
            const v = T.view();
            await T.clickActor(v.text);
            await T.key('a', ['Control_L']);
            await T.rightClickActor(v.text);
            let menu = await T.waitFor(() => T.noteMenu()?.isOpen && T.noteMenu(), {what: 'the note menu'});
            await T.clickActor(T.byName(menu.actor, 'Copy (Ctrl+C)'));
            await T.wait(200);
            await T.clickActor(v.text);
            v.text.cursor_position = -1;
            v.text.selection_bound = -1;
            await T.rightClickActor(v.text);
            menu = await T.waitFor(() => T.noteMenu()?.isOpen && T.noteMenu(), {what: 'the note menu'});
            await T.clickActor(T.byName(menu.actor, 'Paste (Ctrl+V)'));
            await T.waitFor(() => v.note.text === 'clipclip', {what: 'the paste'});
            return v.note.text;
        `);
        assert.equal(r, 'clipclip');
    });

    it('greys out Cut and Copy with nothing selected, and Undo with nothing to undo', async () => {
        await withNote();
        const r = await ctx.sh.run(`${OPEN}
            const tool = name => T.byName(menu.actor, name).reactive;
            return {cut: tool('Cut (Ctrl+X)'), copy: tool('Copy (Ctrl+C)'), paste: tool('Paste (Ctrl+V)'),
                undo: tool('Undo (Ctrl+Z)')};
        `);
        assert.deepEqual(r, {cut: false, copy: false, paste: true, undo: false});
    });
});
