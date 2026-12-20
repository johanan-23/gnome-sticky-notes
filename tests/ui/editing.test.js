// Typing in a note: text, keys, undo, the clipboard, and locking.
import assert from 'node:assert/strict';
import {describe, it} from 'node:test';

import {note, store, useShell} from './harness.js';

const ctx = useShell();

async function typingIn(text = '', fields = {}) {
    await ctx.sh.reset({store: store([note({id: 1, x: 200, y: 200, w: 300, h: 220, text, ...fields})])});
    await ctx.sh.run(`
        const v = T.view();
        await T.clickActor(v.text);
        await T.waitFor(() => global.stage.get_key_focus() === v.text, {what: 'focus'});
        // Put the caret at the end, as a person would before typing.
        v.text.cursor_position = -1;
        v.text.selection_bound = -1;
    `);
}

const text = 'return T.view().note.text;';

describe('editing', () => {
    it('types letters, digits and punctuation', async () => {
        await typingIn();
        await ctx.sh.run(`await T.type('Hello, World! 123 (a+b) = [c]; "q" ~ x_y?');`);
        assert.equal(await ctx.sh.run(text), 'Hello, World! 123 (a+b) = [c]; "q" ~ x_y?');
    });

    // The virtual keyboard only has a US keymap, so text outside it comes in
    // through the clipboard, as it would from a compose key or another app.
    it('takes accents, symbols and emoji through paste', async () => {
        await typingIn();
        const r = await ctx.sh.run(`
            T.St.Clipboard.get_default().set_text(T.St.ClipboardType.CLIPBOARD, 'café — ünïcödé ✓ 日本 🙂');
            await T.key('v', ['Control_L']);
            await T.waitFor(() => T.view().note.text.length > 0, {what: 'the paste'});
            return T.view().note.text;
        `);
        assert.equal(r, 'café — ünïcödé ✓ 日本 🙂');
        await ctx.sh.shot('editing-unicode');
    });

    it('starts a new line on Enter and deletes with BackSpace and Delete', async () => {
        await typingIn();
        await ctx.sh.run(`
            await T.type('one');
            await T.key('Return');
            await T.type('twoX');
            await T.key('BackSpace');
            await T.key('Home');
            await T.key('Delete');
        `);
        assert.equal(await ctx.sh.run(text), 'one\nwo');
    });

    it('moves the caret with arrows, Home and End', async () => {
        await typingIn('abc');
        await ctx.sh.run(`
            await T.key('Home');
            await T.type('[');
            await T.key('End');
            await T.type(']');
            await T.key('Left');
            await T.key('Left');
            await T.type('|');
        `);
        assert.equal(await ctx.sh.run(text), '[ab|c]');
    });

    it('undoes back to empty and redoes forward again', async () => {
        await typingIn();
        const r = await ctx.sh.run(`
            await T.type('first');
            await T.wait(1400);
            await T.type(' second');
            const undone = [];
            for (let i = 0; i < 8 && T.view().note.text !== ''; i++) {
                await T.key('z', ['Control_L']);
                undone.push(T.view().note.text);
            }
            const redone = [];
            for (let i = 0; i < 8 && T.view().note.text !== 'first second'; i++) {
                await T.key(i % 2 ? 'y' : 'z', i % 2 ? ['Control_L'] : ['Control_L', 'Shift_L']);
                redone.push(T.view().note.text);
            }
            return {undone, redone};
        `);
        assert.equal(r.undone.at(-1), '', `undo reaches empty: ${JSON.stringify(r.undone)}`);
        assert.ok(r.undone.length >= 2, 'the two typing bursts are separate steps');
        assert.ok(r.undone.every((t, i, a) => i === 0 || t.length <= a[i - 1].length), 'each undo goes back');
        assert.equal(r.redone.at(-1), 'first second', `redo comes back: ${JSON.stringify(r.redone)}`);
    });

    it('selects all, cuts and pastes through the clipboard', {
        todo: 'known bug: after Ctrl+X the next typed character stays selected, so the paste replaces it',
    }, async () => {
        await typingIn('move me');
        const r = await ctx.sh.run(`
            await T.key('a', ['Control_L']);
            await T.key('x', ['Control_L']);
            await T.wait(200);
            const afterCut = T.view().note.text;
            await T.type('>');
            await T.key('v', ['Control_L']);
            await T.waitFor(() => T.view().note.text === '>move me', {what: 'the paste'});
            return {afterCut, now: T.view().note.text};
        `);
        assert.deepEqual(r, {afterCut: '', now: '>move me'});
    });

    it('keeps every character typed right after a cut', {
        todo: 'known bug: after Ctrl+A, Ctrl+X, typing "hello" leaves "ello"',
    }, async () => {
        await typingIn('move me');
        const r = await ctx.sh.run(`
            await T.key('a', ['Control_L']);
            await T.key('x', ['Control_L']);
            await T.wait(200);
            await T.type('hello');
            return T.view().note.text;
        `);
        assert.equal(r, 'hello');
    });

    it('copies without changing the text', async () => {
        await typingIn('copy');
        const r = await ctx.sh.run(`
            await T.key('a', ['Control_L']);
            await T.key('c', ['Control_L']);
            await T.key('End');
            await T.key('v', ['Control_L']);
            await T.waitFor(() => T.view().note.text === 'copycopy', {what: 'the paste'});
            return T.view().note.text;
        `);
        assert.equal(r, 'copycopy');
    });

    it('stops typing on Escape', async () => {
        await typingIn();
        const r = await ctx.sh.run(`
            await T.key('Escape');
            await T.type('lost');
            return {focus: global.stage.get_key_focus() === T.view().text, text: T.view().note.text};
        `);
        assert.deepEqual(r, {focus: false, text: ''});
    });

    it('does not change a locked note', async () => {
        await ctx.sh.reset({store: store([note({id: 1, x: 200, y: 200, text: 'Fixed', locked: true})])});
        const r = await ctx.sh.run(`
            const v = T.view();
            await T.clickActor(v.text);
            await T.type('nope');
            await T.key('BackSpace');
            await T.key('x', ['Control_L']);
            return {text: v.note.text, editable: v.text.editable};
        `);
        assert.deepEqual(r, {text: 'Fixed', editable: false});
    });

    it('grows with its text and scrolls once it is at the size limit', async () => {
        await typingIn('', {h: 120});
        const r = await ctx.sh.run(`
            const v = T.view();
            const start = v.note.h;
            for (let i = 0; i < 6; i++) {
                await T.type('line ' + i);
                await T.key('Return');
            }
            await T.wait(200);
            const grown = v.note.h;
            for (let i = 0; i < 30; i++) {
                await T.type('more ' + i);
                await T.key('Return');
            }
            await T.wait(300);
            const caret = v.text.cursor_position;
            return {start, grown, final: v.note.h, max: T.settings.get_int('max-height'),
                scrolled: v.scroll.vadjustment.value > 0, caret};
        `);
        assert.ok(r.grown > r.start, `the note grew from ${r.start} to ${r.grown}`);
        assert.ok(r.final <= r.max, `it stops at the limit (${r.final} <= ${r.max})`);
        assert.ok(r.scrolled, 'the text scrolled to keep the caret in sight');
        await ctx.sh.shot('editing-long-note');
    });
});
