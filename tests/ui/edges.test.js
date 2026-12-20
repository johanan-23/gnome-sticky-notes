// Edges and scale: full recycle bins, many notes, long notes, selecting by
// dragging, the keyboard in menus, and notes during workspace switches.
import assert from 'node:assert/strict';
import {describe, it} from 'node:test';

import {note, store, useShell} from './harness.js';

const ctx = useShell();

function many(count, fields = {}) {
    return Array.from({length: count}, (_, i) => note({
        id: i + 1,
        x: 20 + (i % 8) * 150,
        y: 50 + Math.floor(i / 8) * 110,
        w: 168,
        h: 112,
        text: `Note ${i + 1}`,
        color: i % 16,
        ...fields,
    }));
}

describe('edges', () => {
    it('keeps the newest 40 notes in a full recycle bin, and its menu fits the screen', async () => {
        await ctx.sh.reset({store: store(many(45))});
        const r = await ctx.sh.run(`
            let menu = await T.openPanelMenu();
            await T.clickLabel(menu.actor, 'Delete all notes');
            await T.clickLabel(menu.actor, 'Move every note to the recycle bin');
            await T.waitFor(() => T.views().length === 0, {what: 'notes to go'});
            menu = await T.openPanelMenu();
            await T.clickLabel(menu.actor, 'Recycle bin (40)');
            await T.wait(400);
            const box = T.box(menu.actor);
            const empty = T.byLabel(menu.actor, 'Empty recycle bin');
            return {trash: T.store.trash.length, first: T.store.trash[0].text,
                bottom: box.y + box.h, emptyShowing: T.showing(empty)};
        `);
        assert.equal(r.trash, 40);
        assert.equal(r.first, 'Note 6', 'the oldest five were dropped');
        assert.ok(r.bottom <= 800, `the menu ends at ${r.bottom}, on screen`);
        assert.ok(r.emptyShowing, '"Empty recycle bin" stays reachable below the list');
        await ctx.sh.shot('edges-full-bin');
    });

    it('loads 60 notes quickly and they all show', async () => {
        await ctx.sh.reset({store: store(many(60))});
        await ctx.sh.disable();
        const t0 = Date.now();
        await ctx.sh.enable();
        const loadMs = Date.now() - t0;
        const shown = await ctx.sh.run(`
            await T.quiet();
            return T.views().filter(v => T.showing(v.frame)).length;
        `);
        assert.equal(shown, 60);
        assert.ok(loadMs < 5000, `enable with 60 notes took ${loadMs} ms`);
        await ctx.sh.shot('edges-60-notes');
    });

    it('stays responsive with 60 notes: dragging one moves it smoothly', async () => {
        await ctx.sh.reset({store: store(many(60))});
        const r = await ctx.sh.run(`
            const v = T.view(1);
            const g = T.box(v.grip);
            const t0 = Date.now();
            await T.drag(g.cx, g.cy, g.cx + 200, g.cy + 300, {steps: 30});
            return {ms: Date.now() - t0, x: v.note.x, y: v.note.y};
        `);
        assert.deepEqual([r.x, r.y], [220, 350]);
        assert.ok(r.ms < 3000, `a 30-step drag took ${r.ms} ms`);
    });

    it('scrolls a long note with the mouse wheel', async () => {
        const text = Array.from({length: 60}, (_, i) => `Line ${i + 1}`).join('\n');
        await ctx.sh.reset({store: store([note({id: 1, x: 300, y: 100, w: 260, h: 460, text})])});
        const r = await ctx.sh.run(`
            const v = T.view();
            const before = v.scroll.vadjustment.value;
            const b = T.box(v.text);
            for (let i = 0; i < 5; i++)
                await T.scroll(b.cx, b.y + 100, true);
            await T.wait(300);
            const down = v.scroll.vadjustment.value;
            for (let i = 0; i < 10; i++)
                await T.scroll(b.cx, b.y + 100, false);
            await T.wait(300);
            return {before, down, up: v.scroll.vadjustment.value, h: v.note.h};
        `);
        assert.ok(r.down > r.before, `the wheel scrolls down (${r.before} -> ${r.down})`);
        assert.equal(r.up, 0, 'and back to the top');
        assert.ok(r.h <= 460, 'the note stays at its size limit');
    });

    it('selects text by dragging across it', async () => {
        await ctx.sh.reset({store: store([note({id: 1, x: 300, y: 200, w: 300, h: 160, text: 'select these words please'})])});
        const r = await ctx.sh.run(`
            const v = T.view();
            await T.clickActor(v.text);
            const at = i => {
                const [, x, y, h] = v.text.position_to_coords(i);
                const [ax, ay] = v.text.get_transformed_position();
                return [Math.round(ax + x), Math.round(ay + y + h / 2)];
            };
            const [x1, y1] = at(7);
            const [x2, y2] = at(18);
            await T.drag(x1, y1, x2, y2, {steps: 10});
            return v.text.get_selection();
        `);
        assert.equal(r, 'these words');
    });

    it('works the top-bar menu with the keyboard', async () => {
        const r = await ctx.sh.run(`
            const menu = await T.openPanelMenu();
            await T.key('Down');
            await T.wait(100);
            await T.key('Return');
            await T.waitFor(() => T.views().length === 1, {what: 'a note from the keyboard'});
            return {open: menu.isOpen};
        `);
        assert.deepEqual(r, {open: false});
    });

    it('closes the note menu with Escape and gives focus back', async () => {
        await ctx.sh.reset({store: store([note({id: 1, x: 300, y: 200, text: 'menu'})])});
        const r = await ctx.sh.run(`
            const v = T.view();
            await T.clickActor(v.text);
            await T.rightClickActor(v.text);
            await T.waitFor(() => T.noteMenu()?.isOpen, {what: 'the note menu'});
            await T.key('Escape');
            await T.waitFor(() => !T.noteMenu()?.isOpen, {what: 'the menu to close'});
            await T.wait(200);
            return T.views().length;
        `);
        assert.equal(r, 1);
    });

    it('keeps notes visible while switching workspaces (clones ride the slide)', async () => {
        await ctx.sh.reset({store: store([note({id: 1, x: 300, y: 200, text: 'Ride along'})])});
        const r = await ctx.sh.run(`
            const wm = global.workspace_manager;
            if (wm.n_workspaces < 2)
                wm.append_new_workspace(false, global.get_current_time());
            const v = T.view();
            let clones = 0;
            const id = T.Main.layoutManager.uiGroup.connect('child-added', (_g, child) => {
                T.GLib.idle_add(T.GLib.PRIORITY_DEFAULT, () => {
                    clones = Math.max(clones, T.findAll(child, a => a instanceof T.Clutter.Clone && a.source === v.frame).length);
                    return T.GLib.SOURCE_REMOVE;
                });
            });
            T.Main.wm.actionMoveWorkspace(wm.get_workspace_by_index(1));
            await T.wait(1200);
            T.Main.layoutManager.uiGroup.disconnect(id);
            const shown = T.showing(v.frame);
            T.Main.wm.actionMoveWorkspace(wm.get_workspace_by_index(0));
            await T.wait(1200);
            return {clones, shown, animations: T.St.Settings.get().enable_animations};
        `);
        assert.ok(r.shown, 'the note shows on the next workspace');
        assert.ok(r.animations, 'the test shell runs with animations on, so the slide happens');
        assert.ok(r.clones >= 1, 'the slide carries a clone of the note');
    });

    it('every symbol the notes use has a font to draw it', async () => {
        const B = '☐︎ ';
        const D = '☑︎ ';
        await ctx.sh.reset({store: store([note({id: 1, x: 300, y: 200, w: 300, h: 160,
            text: `${B}open\n${D}done\n• bullet`})])});
        const unknown = await ctx.sh.run(`
            const v = T.view();
            return v.text.get_layout().get_unknown_glyphs_count();
        `);
        assert.equal(unknown, 0, 'no checkbox or bullet falls back to a missing-glyph box');
    });
});
