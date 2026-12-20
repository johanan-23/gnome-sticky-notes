// Moving and resizing notes with the pointer, and what clicks do.
import assert from 'node:assert/strict';
import {describe, it} from 'node:test';

import {note, store, useShell} from './harness.js';

const ctx = useShell();

// Starts a board with one note at 200,200 sized 240x180.
async function oneNote(fields = {}) {
    await ctx.sh.reset({store: store([note({id: 1, x: 200, y: 200, w: 240, h: 180, ...fields})])});
}

describe('pointer', () => {
    it('moves a note by dragging its top edge, and saves the place', async () => {
        await oneNote();
        const r = await ctx.sh.run(`
            const v = T.view();
            const g = T.box(v.grip);
            await T.drag(g.cx, g.cy, g.cx + 300, g.cy + 150);
            await T.wait(300);
            return {box: T.box(v.frame), x: v.note.x, y: v.note.y};
        `);
        assert.deepEqual([r.x, r.y], [500, 350]);
        assert.deepEqual([r.box.x, r.box.y], [500, 350], 'the actor follows the note');
        await ctx.sh.shot('pointer-moved');
    });

    it('keeps a dragged note on the screen', async () => {
        await oneNote();
        const r = await ctx.sh.run(`
            const v = T.view();
            const g = T.box(v.grip);
            await T.drag(g.cx, g.cy, 1279, 799);
            await T.wait(200);
            const b = T.box(v.frame);
            const top = T.Main.panel.height;
            return {right: b.x + b.w, bottom: b.y + b.h, top: b.y, panel: top};
        `);
        assert.ok(r.right <= 1280, `right edge ${r.right} stays on screen`);
        assert.ok(r.bottom <= 800, `bottom edge ${r.bottom} stays on screen`);
        const l = await ctx.sh.run(`
            const v = T.view();
            const g = T.box(v.grip);
            await T.drag(g.cx, g.cy, 0, 0);
            await T.wait(200);
            return {box: T.box(v.frame), panel: T.Main.panel.height};
        `);
        assert.ok(l.box.x >= 0, 'left edge stays on screen');
        assert.ok(l.box.y >= l.panel, 'the note stays below the top bar');
    });

    it('resizes from the corner', async () => {
        await oneNote();
        const r = await ctx.sh.run(`
            const v = T.view();
            const c = T.box(v.resize);
            await T.drag(c.cx, c.cy, c.cx + 100, c.cy + 80);
            await T.wait(300);
            return {w: v.note.w, h: v.note.h, box: T.box(v.frame)};
        `);
        assert.deepEqual([r.w, r.h], [340, 260]);
        assert.deepEqual([r.box.w, r.box.h], [340, 260]);
        await ctx.sh.shot('pointer-resized');
    });

    it('does not shrink below the smallest note or grow past the size limit', async () => {
        await oneNote();
        const small = await ctx.sh.run(`
            const v = T.view();
            const c = T.box(v.resize);
            await T.drag(c.cx, c.cy, c.cx - 400, c.cy - 400);
            await T.wait(200);
            return {w: v.note.w, h: v.note.h};
        `);
        assert.ok(small.w >= 168 && small.h >= 112, `min size kept: ${JSON.stringify(small)}`);
        const big = await ctx.sh.run(`
            const v = T.view();
            const c = T.box(v.resize);
            await T.drag(c.cx, c.cy, 1270, 790);
            await T.wait(200);
            return {w: v.note.w, h: v.note.h,
                maxW: T.settings.get_int('max-width'), maxH: T.settings.get_int('max-height')};
        `);
        assert.ok(big.w <= big.maxW, `width ${big.w} <= ${big.maxW}`);
        assert.ok(big.h <= big.maxH, `height ${big.h} <= ${big.maxH}`);
    });

    it('brings a clicked note in front of the others', async () => {
        await ctx.sh.reset({store: store([
            note({id: 1, x: 200, y: 200, text: 'Back'}),
            note({id: 2, x: 260, y: 240, text: 'Front'}),
        ])});
        const r = await ctx.sh.run(`
            const back = T.view(1);
            const front = T.view(2);
            const parent = back.frame.get_parent();
            const before = parent.get_children().indexOf(back.frame) < parent.get_children().indexOf(front.frame);
            // A part of the back note the front one does not cover.
            const b = T.box(back.frame);
            await T.click(b.x + 20, b.y + 60);
            const after = parent.get_children().indexOf(back.frame) > parent.get_children().indexOf(front.frame);
            return {before, after, focused: T.focused() === back};
        `);
        assert.deepEqual(r, {before: true, after: true, focused: true});
    });

    it('opens the note menu on right-click, on the top edge and on the text', async () => {
        await oneNote({text: 'Right-click me'});
        for (const part of ['grip', 'text']) {
            const open = await ctx.sh.run(`
                const v = T.view();
                await T.rightClickActor(v.${part});
                await T.waitFor(() => T.noteMenu()?.isOpen, {what: 'the note menu'});
                const open = T.noteMenu().isOpen;
                await T.key('Escape');
                await T.wait(250);
                return open && !T.noteMenu()?.isOpen;
            `);
            assert.equal(open, true, `right-click on ${part} opens it and Escape closes it`);
        }
    });

    it('drops keyboard focus when the desktop is clicked', async () => {
        await oneNote();
        const r = await ctx.sh.run(`
            const v = T.view();
            await T.clickActor(v.text);
            const typing = global.stage.get_key_focus() === v.text;
            await T.click(1000, 700);
            await T.wait(150);
            return {typing, after: global.stage.get_key_focus() === v.text};
        `);
        assert.deepEqual(r, {typing: true, after: false});
    });
});
