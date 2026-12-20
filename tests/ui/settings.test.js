// Every setting changes what the notes do, at once, without a restart.
import assert from 'node:assert/strict';
import {describe, it} from 'node:test';

import {note, store, useShell} from './harness.js';

const ctx = useShell();

describe('settings', () => {
    it('new notes use the chosen width and height', async () => {
        await ctx.sh.reset({settings: {'note-width': 320, 'note-height': 240}});
        const r = await ctx.sh.run(`
            T.board.create(null);
            const v = await T.waitFor(() => T.view(), {what: 'a note'});
            await T.wait(150);
            return [v.note.w, v.note.h];
        `);
        assert.deepEqual(r, [320, 240]);
    });

    it('a lower size limit shrinks notes that are larger at once', async () => {
        await ctx.sh.reset({store: store([note({id: 1, w: 420, h: 400})])});
        await ctx.sh.setting('max-width', 300);
        await ctx.sh.setting('max-height', 250);
        const r = await ctx.sh.run('const v = T.view(); return [v.note.w, v.note.h, T.box(v.frame).w];');
        assert.deepEqual(r, [300, 250, 300]);
    });

    it('a custom font is used in every note, and the system font comes back', async () => {
        await ctx.sh.reset({store: store([note({id: 1, text: 'Font'})])});
        await ctx.sh.setting('font-name', 'Serif Bold');
        await ctx.sh.setting('use-system-font', false);
        const custom = await ctx.sh.run('return T.view().text.font_name;');
        assert.match(custom, /Serif/);
        assert.match(custom, /Bold/);
        await ctx.sh.shot('settings-custom-font');
        await ctx.sh.setting('use-system-font', true);
        const system = await ctx.sh.run('return T.view().text.font_name;');
        assert.doesNotMatch(system, /Serif Bold/);
    });

    it('"always on top" moves every note above windows and back', async () => {
        await ctx.sh.reset({store: store([note({id: 1}), note({id: 2, x: 600})])});
        await ctx.sh.setting('always-on-top', true);
        const on = await ctx.sh.run('return T.views().every(v => v.frame.get_parent() === T.board._desktop.top);');
        await ctx.sh.setting('always-on-top', false);
        const off = await ctx.sh.run('return T.views().every(v => v.frame.get_parent() !== T.board._desktop.top);');
        assert.deepEqual([on, off], [true, true]);
    });

    it('notes show on every workspace, or only on their own', async () => {
        await ctx.sh.reset({store: store([note({id: 1, workspace: 0})])});
        const r = await ctx.sh.run(`
            const wm = global.workspace_manager;
            const go = async i => {
                const ws = wm.get_workspace_by_index(i) ?? wm.append_new_workspace(false, global.get_current_time());
                ws.activate(global.get_current_time());
                await T.waitFor(() => wm.get_active_workspace_index() === i, {what: 'the workspace switch'});
                await T.wait(600);
            };
            if (wm.n_workspaces < 2)
                wm.append_new_workspace(false, global.get_current_time());
            await go(1);
            const stuck = T.showing(T.view().frame);
            T.settings.set_boolean('stick', false);
            await T.wait(200);
            const own = T.showing(T.view().frame);
            await go(0);
            const home = T.showing(T.view().frame);
            return {stuck, own, home};
        `);
        assert.deepEqual(r, {stuck: true, own: false, home: true});
    });

    it('raises the note being typed in only when "sink-unfocused" is on', async () => {
        for (const [sink, raised] of [[true, true], [false, false]]) {
            await ctx.sh.reset({
                store: store([note({id: 1, x: 200, y: 200}), note({id: 2, x: 260, y: 240})]),
                settings: {'sink-unfocused': sink},
            });
            const r = await ctx.sh.run(`
                const back = T.view(1), front = T.view(2);
                const b = T.box(back.frame);
                await T.click(b.x + 20, b.y + 60);
                const kids = back.frame.get_parent().get_children();
                return kids.indexOf(back.frame) > kids.indexOf(front.frame);
            `);
            assert.equal(r, raised, `sink-unfocused=${sink}`);
        }
    });

    it('fades notes when hiding only while "fade-notes" is on', async () => {
        for (const fade of [true, false]) {
            await ctx.sh.reset({store: store([note({id: 1})]), settings: {'fade-notes': fade}});
            const r = await ctx.sh.run(`
                const v = T.view();
                const animations = T.St.Settings.get().enable_animations;
                T.board.toggle();
                const fading = !!v.frame.get_transition('opacity');
                await T.waitFor(() => !v.frame.visible, {what: 'the note to hide'});
                T.board.toggle();
                await T.waitFor(() => T.showing(v.frame) && v.frame.opacity === 255, {what: 'the note to show'});
                return {fading, animations};
            `);
            assert.equal(r.fading, fade && r.animations, `fade-notes=${fade}`);
        }
    });
});
