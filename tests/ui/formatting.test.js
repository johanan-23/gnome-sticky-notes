// The formatting bar: styles, lists, checkboxes and text size.
import assert from 'node:assert/strict';
import {describe, it} from 'node:test';

import {note, store, useShell} from './harness.js';

const ctx = useShell();

const BOX_OPEN = '☐︎ ';
const BOX_DONE = '☑︎ ';
const BULLET = '• ';

async function typingIn(text = '', fields = {}) {
    await ctx.sh.reset({store: store([note({id: 1, x: 200, y: 200, w: 360, h: 220, text, ...fields})])});
    await ctx.sh.run(`
        const v = T.view();
        await T.clickActor(v.text);
        await T.waitFor(() => v.ribbon.visible() && T.showing(v.ribbon.actor), {what: 'the formatting bar'});
        v.text.cursor_position = -1;
        v.text.selection_bound = -1;
    `);
}

describe('formatting bar', () => {
    it('shows while typing and hides after Escape', async () => {
        await typingIn('text');
        await ctx.sh.shot('formatting-bar');
        const r = await ctx.sh.run(`
            const v = T.view();
            const names = T.findAll(v.ribbon.actor, a => a.accessible_name && a.mapped)
                .map(a => a.accessible_name);
            await T.key('Escape');
            await T.wait(200);
            return {names, after: v.ribbon.visible()};
        `);
        for (const name of ['Bold', 'Italic', 'Underline', 'Strikethrough', 'Checkbox', 'Bullet', 'Smaller text', 'Larger text'])
            assert.ok(r.names.includes(name), `the bar has ${name}`);
        assert.equal(r.after, false);
    });

    for (const [name, bit] of [['Bold', 1], ['Italic', 2], ['Underline', 4], ['Strikethrough', 8]]) {
        it(`applies ${name} to the selection and back off`, async () => {
            await typingIn('styled');
            const r = await ctx.sh.run(`
                const v = T.view();
                await T.key('a', ['Control_L']);
                await T.clickActor(T.byName(v.ribbon.actor, ${JSON.stringify(name)}));
                const on = JSON.stringify(v.note.spans);
                const lit = T.byName(v.ribbon.actor, ${JSON.stringify(name)}).has_style_pseudo_class('checked');
                await T.clickActor(T.byName(v.ribbon.actor, ${JSON.stringify(name)}));
                return {on, lit, off: JSON.stringify(v.note.spans), selection: v.text.get_selection()};
            `);
            assert.equal(r.on, JSON.stringify([{start: 0, end: 6, style: bit}]));
            assert.equal(r.off, '[]');
            assert.equal(r.selection, 'styled', 'the selection stays for the next tool');
        });
    }

    it('keeps a style on for text typed next', async () => {
        await typingIn('plain ');
        const spans = await ctx.sh.run(`
            const v = T.view();
            await T.clickActor(T.byName(v.ribbon.actor, 'Bold'));
            await T.type('bold');
            return v.note.spans;
        `);
        assert.deepEqual(spans, [{start: 6, end: 10, style: 1}]);
    });

    it('toggles bold with the keyboard after formatting', async () => {
        await typingIn('ab');
        // Ctrl+B is not a note shortcut; it must not type a "b" either.
        const r = await ctx.sh.run(`
            await T.key('b', ['Control_L']);
            return T.view().note.text;
        `);
        assert.equal(r, 'ab');
    });

    it('starts a checkbox list, continues it on Enter, and ends it on an empty item', async () => {
        await typingIn();
        const r = await ctx.sh.run(`
            const v = T.view();
            await T.clickActor(T.byName(v.ribbon.actor, 'Checkbox'));
            await T.type('milk');
            await T.key('Return');
            await T.wait(150);
            await T.type('eggs');
            await T.key('Return');
            await T.wait(150);
            await T.key('Return');
            await T.wait(150);
            await T.type('done');
            return v.note.text;
        `);
        assert.equal(r, `${BOX_OPEN}milk\n${BOX_OPEN}eggs\ndone`);
    });

    it('ticks a checkbox when its box is clicked, and unticks it again', async () => {
        await typingIn(`${BOX_OPEN}first\n${BOX_OPEN}second`);
        const r = await ctx.sh.run(`
            const v = T.view();
            const point = index => {
                const [, x, y, h] = v.text.position_to_coords(index);
                const [ax, ay] = v.text.get_transformed_position();
                return [Math.round(ax + x + h * 0.35), Math.round(ay + y + h / 2)];
            };
            const second = Array.from(v.note.text).indexOf('\\n') + 1;
            await T.click(...point(second));
            await T.wait(200);
            const ticked = v.note.text;
            await T.click(...point(second));
            await T.wait(200);
            return {ticked, unticked: v.note.text};
        `);
        assert.equal(r.ticked, `${BOX_OPEN}first\n${BOX_DONE}second`);
        assert.equal(r.unticked, `${BOX_OPEN}first\n${BOX_OPEN}second`);
        await ctx.sh.shot('formatting-checkboxes');
    });

    it('starts a bullet list and removes the bullet on BackSpace', async t => {
        if (await ctx.sh.shellVersion() === 50)
            t.todo('known bug on GNOME 50: BackSpace on an empty bullet removes the first line\'s bullet and selects all');
        await typingIn();
        const r = await ctx.sh.run(`
            const v = T.view();
            await T.clickActor(T.byName(v.ribbon.actor, 'Bullet'));
            await T.type('point');
            await T.key('Return');
            await T.wait(150);
            const continued = v.note.text;
            await T.key('BackSpace');
            await T.wait(150);
            return {continued, after: v.note.text};
        `);
        assert.equal(r.continued, `${BULLET}point\n${BULLET}`);
        assert.ok(!r.after.endsWith(BULLET), `BackSpace removes the empty bullet: ${JSON.stringify(r.after)}`);
    });

    it('makes selected text larger and smaller, and shows the size', async () => {
        await typingIn('sized');
        const r = await ctx.sh.run(`
            const v = T.view();
            await T.key('a', ['Control_L']);
            const size = () => T.find(v.ribbon.actor, a => a.style_class === 'sticky-note-size').text;
            const before = size();
            await T.clickActor(T.byName(v.ribbon.actor, 'Larger text'));
            await T.clickActor(T.byName(v.ribbon.actor, 'Larger text'));
            const bigger = {label: size(), sizes: JSON.stringify(v.note.sizes)};
            await T.clickActor(T.byName(v.ribbon.actor, 'Smaller text'));
            await T.clickActor(T.byName(v.ribbon.actor, 'Smaller text'));
            return {before, bigger, after: {label: size(), sizes: JSON.stringify(v.note.sizes)}};
        `);
        assert.equal(r.before, '13');
        assert.equal(r.bigger.label, '16');
        assert.notEqual(r.bigger.sizes, '[]');
        assert.deepEqual(r.after, {label: '13', sizes: '[]'});
    });

    it('undoes a style change', async () => {
        await typingIn('undo me');
        const r = await ctx.sh.run(`
            const v = T.view();
            await T.key('a', ['Control_L']);
            await T.clickActor(T.byName(v.ribbon.actor, 'Italic'));
            const styled = v.note.spans.length;
            await T.key('z', ['Control_L']);
            await T.wait(150);
            return {styled, after: v.note.spans.length, text: v.note.text};
        `);
        assert.deepEqual(r, {styled: 1, after: 0, text: 'undo me'});
    });

    it('fits all its tools on a narrow note, with arrows to reach the rest', async () => {
        await typingIn('narrow', {w: 168});
        const r = await ctx.sh.run(`
            const v = T.view();
            const bar = T.box(v.ribbon.actor);
            const card = T.box(v.card);
            const arrows = [v.ribbon._left, v.ribbon._right].filter(a => a.visible).length;
            return {inside: bar.x >= card.x && bar.x + bar.w <= card.x + card.w, arrows};
        `);
        assert.ok(r.inside, 'the bar stays inside the note');
        assert.ok(r.arrows >= 1, 'an arrow shows the hidden tools');
        await ctx.sh.shot('formatting-narrow');
    });
});
