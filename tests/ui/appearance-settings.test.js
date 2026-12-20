// Issue #17: the palette, color adjustments, note colors, borders and
// default font size, through the Appearance page and on live notes.
import assert from 'node:assert/strict';
import {after, describe, it} from 'node:test';

import {CLASSIC_PALETTE, DEFAULT_PALETTE, INK, LIGHT_INK, contrastRatio} from '../../extension/colors.js';
import {note, store, useShell} from './harness.js';

const ctx = useShell();
let prefs = null;

async function open() {
    await prefs?.close();
    prefs = await ctx.sh.openPrefs();
    await prefs.page('appearance');
    return prefs;
}

after(async () => {
    await prefs?.close();
});

// The painted background of a note, as '#rrggbb' and alpha 0-255.
const PAINT = `
    const paint = v => {
        const c = v.card.get_theme_node().get_background_color();
        const hex = '#' + [c.red, c.green, c.blue].map(x => x.toString(16).padStart(2, '0')).join('');
        const ink = '#' + [v.text.color.red, v.text.color.green, v.text.color.blue]
            .map(x => x.toString(16).padStart(2, '0')).join('');
        const b = v.card.get_theme_node().get_border_color(T.St.Side.TOP);
        return {hex, alpha: c.alpha, ink, borderAlpha: b.alpha};
    };
`;

describe('appearance settings (#17)', () => {
    it('paints notes with the new, stronger default palette', async () => {
        await ctx.sh.reset({store: store([note({id: 1, color: 0}), note({id: 2, x: 400, color: 10})])});
        const r = await ctx.sh.run(`${PAINT} return T.views().map(v => paint(v).hex);`);
        assert.deepEqual(r, [DEFAULT_PALETTE[0], DEFAULT_PALETTE[10]]);
        await ctx.sh.shot('appearance-default-palette');
    });

    it('adds a color from the window; it shows in the note menu and survives a reload', async () => {
        await ctx.sh.reset({store: store([note({id: 1, x: 300, y: 200})])});
        const p = await open();
        await p.clickGroupButton('Palette', 'Add a color');
        const palette = await ctx.sh.run(`
            await T.waitFor(() => T.settings.get_strv('palette').length === 17, {what: 'the new color'});
            return T.settings.get_strv('palette');
        `);
        assert.equal(palette.length, 17);
        await p.close();
        const swatches = await ctx.sh.run(`
            const v = T.view();
            await T.rightClickActor(v.grip);
            const menu = await T.waitFor(() => T.noteMenu()?.isOpen && T.noteMenu(), {what: 'the note menu'});
            await T.wait(250);
            const all = T.findAll(menu.actor, a => a._paletteIndex !== undefined);
            await T.clickActor(all.find(a => a._paletteIndex === 16));
            await T.wait(200);
            await T.key('Escape');
            return {count: all.length, color: v.note.color};
        `);
        assert.deepEqual(swatches, {count: 17, color: 16});
        await ctx.sh.disable();
        await ctx.sh.enable();
        assert.equal(await ctx.sh.run('await T.quiet(); return T.view().note.color;'), 16,
            'a color past the first 16 is kept on load');
    });

    it('edits a color by typing its hex value, and notes repaint at once', async () => {
        await ctx.sh.reset({store: store([note({id: 1, x: 300, y: 200, color: 0})])});
        const p = await open();
        const row = await p.typeInto('Sand', '#336699');
        assert.equal(row, null, 'the row is renamed after its new color');
        assert.ok((await p.row('#336699')).entryText === '#336699');
        const r = await ctx.sh.run(`${PAINT}
            await T.waitFor(() => T.settings.get_strv('palette')[0] === '#336699', {what: 'the palette'});
            await T.wait(200);
            return {paint: paint(T.view()), color: T.view().note.color};
        `);
        assert.equal(r.paint.hex, '#336699');
        assert.equal(r.color, 0, 'the note keeps its place in the palette');
        assert.equal(r.paint.ink, LIGHT_INK, 'light text on the now dark note');
        await ctx.sh.shot('appearance-edited-color');
    });

    it('refuses a bad hex value and keeps the palette', async () => {
        const p = await open();
        const row = await p.typeInto('Sand', 'zzz');
        assert.equal(row.entryError, true, 'the field is marked as wrong');
        assert.deepEqual(await ctx.sh.run('return T.settings.get_strv("palette");'), DEFAULT_PALETTE);
    });

    it('moving a color keeps every note on its color', async () => {
        await ctx.sh.reset({store: store([note({id: 1, x: 300, y: 200, color: 0}), note({id: 2, x: 600, y: 200, color: 1})])});
        const p = await open();
        await p.click('Sand', 'button:Move down');
        const r = await ctx.sh.run(`${PAINT}
            await T.waitFor(() => T.settings.get_strv('palette')[1] === '${DEFAULT_PALETTE[0]}', {what: 'the move'});
            await T.wait(200);
            return T.views().map(v => ({color: v.note.color, hex: paint(v).hex}));
        `);
        assert.deepEqual(r, [
            {color: 1, hex: DEFAULT_PALETTE[0]},
            {color: 0, hex: DEFAULT_PALETTE[1]},
        ]);
    });

    it('removing a color moves its notes to another, and the last color cannot go', async () => {
        await ctx.sh.reset({
            store: store([note({id: 1, x: 300, y: 200, color: 1})]),
            settings: {palette: ['#f0de96', '#a8d3f5']},
        });
        const p = await open();
        await p.click('Sky', 'button:Remove');
        const r = await ctx.sh.run(`${PAINT}
            await T.waitFor(() => T.settings.get_strv('palette').length === 1, {what: 'the removal'});
            await T.wait(200);
            return {color: T.view().note.color, hex: paint(T.view()).hex};
        `);
        assert.deepEqual(r, {color: 0, hex: '#f0de96'});
        const last = await p.row('Sand');
        assert.equal(last.buttons.find(b => b.name === 'Remove').sensitive, false);
    });

    it('resets the palette, and switches to the classic pastels', async () => {
        await ctx.sh.reset({settings: {palette: ['#111111', '#222222']}});
        const p = await open();
        await p.click('Use the classic pastels', 'rect');
        assert.deepEqual(await ctx.sh.run(`
            await T.waitFor(() => T.settings.get_strv('palette').length === 16, {what: 'the classic palette'});
            return T.settings.get_strv('palette');`), CLASSIC_PALETTE);
        await p.click('Reset to the default colors', 'rect');
        assert.deepEqual(await ctx.sh.run(`
            await T.waitFor(() => T.settings.get_strv('palette')[0] === '${DEFAULT_PALETTE[0]}', {what: 'the reset'});
            return T.settings.get_strv('palette');`), DEFAULT_PALETTE);
    });

    it('saturation and contrast change every note while it runs', async () => {
        await ctx.sh.reset({store: store([note({id: 1, x: 300, y: 200, color: 10})])});
        await ctx.sh.setting('color-saturation', 0.0);
        const grey = await ctx.sh.run(`${PAINT} return paint(T.view()).hex;`);
        assert.equal(grey.slice(1, 3), grey.slice(3, 5), `saturation 0 is grey: ${grey}`);
        await ctx.sh.setting('color-saturation', 1.0);
        await ctx.sh.setting('color-contrast', 1.4);
        const lighter = await ctx.sh.run(`${PAINT} return paint(T.view()).hex;`);
        assert.ok(contrastRatio(lighter, '#000000') > contrastRatio(DEFAULT_PALETTE[10], '#000000'),
            `contrast 1.4 lightens a pastel: ${lighter}`);
    });

    it('opacity makes the background see-through and leaves the text solid', async () => {
        await ctx.sh.reset({store: store([note({id: 1, x: 300, y: 200, text: 'See through'})]),
            settings: {'note-opacity': 50}});
        const r = await ctx.sh.run(`${PAINT} const p = paint(T.view()); return {alpha: p.alpha, text: T.view().text.color.alpha};`);
        assert.ok(Math.abs(r.alpha - 128) <= 1, `background alpha ${r.alpha}`);
        assert.equal(r.text, 255);
        await ctx.sh.shot('appearance-opacity-50');
    });

    it('uses a chosen text color when automatic is off', async () => {
        await ctx.sh.reset({store: store([note({id: 1, x: 300, y: 200, text: 'Blue text'})]),
            settings: {'auto-text-color': false, 'text-color': '#1a5fb4'}});
        assert.equal(await ctx.sh.run(`${PAINT} return paint(T.view()).ink;`), '#1a5fb4');
        await ctx.sh.setting('text-color', '');
        assert.equal(await ctx.sh.run(`${PAINT} return paint(T.view()).ink;`), INK, 'empty means the default ink');
    });

    it('greys out the text color while it is picked automatically', async () => {
        const p = await open();
        assert.equal((await p.row('Text color')).sensitive, false);
        await p.click('Pick the text color automatically');
        assert.equal((await p.row('Text color')).sensitive, true);
    });

    it('hides the border, or draws it in a chosen color', async () => {
        await ctx.sh.reset({store: store([note({id: 1, x: 300, y: 200})]), settings: {'show-border': false}});
        assert.equal(await ctx.sh.run(`${PAINT} return paint(T.view()).borderAlpha;`), 0);
        await ctx.sh.setting('show-border', true);
        await ctx.sh.setting('border-color', '#e01b24');
        const r = await ctx.sh.run(`
            const b = T.view().card.get_theme_node().get_border_color(T.St.Side.TOP);
            return [b.red, b.green, b.blue, b.alpha];`);
        assert.deepEqual(r, [224, 27, 36, 255]);
        await ctx.sh.shot('appearance-red-border');
    });

    it('new notes take the chosen color and text size', async () => {
        await ctx.sh.reset({settings: {'default-color': 4, 'note-font-size': 16}});
        const r = await ctx.sh.run(`
            T.board.create([200, 200]);
            T.board.create([600, 200]);
            await T.waitFor(() => T.views().length === 2, {what: 'two notes'});
            return T.views().map(v => [v.note.color, v.note.size]);
        `);
        assert.deepEqual(r, [[4, 16], [4, 16]]);
    });

    it('the color of new notes is picked from a drop-down of the palette', async () => {
        await ctx.sh.reset({settings: {'default-color': 2}});
        const p = await open();
        const row = await p.row('Color of new notes');
        assert.equal(row.items.length, 17, '"Each color in turn" and the 16 colors');
        assert.equal(row.selected, 3);
        await ctx.sh.setting('default-color', -1);
        assert.equal((await p.row('Color of new notes')).selected, 0);
    });

    it('automatic text stays readable on every default color', async () => {
        await ctx.sh.reset({store: store([note({id: 1, x: 300, y: 200})])});
        const low = await ctx.sh.run(`${PAINT}
            const v = T.view();
            const out = [];
            for (let i = 0; i < 16; i++) {
                T.board._setColor(v, i);
                await T.wait(20);
                const p = paint(v);
                out.push([i, p.hex, p.ink]);
            }
            return out;
        `);
        const bad = low.filter(([, hex, ink]) => contrastRatio(hex, ink) < 4.5);
        assert.deepEqual(bad, []);
    });

    it('the preview redraws as settings change', async () => {
        const p = await open();
        await p.reveal('Saturation');
        await ctx.sh.run('await T.Main.overview.hide(); await T.wait(100);').catch(() => {});
        const before = await ctx.sh.shot('appearance-prefs-preview');
        await ctx.sh.setting('note-opacity', 40);
        await ctx.sh.setting('palette', ['#1e1e2e', '#26a269', '#c01c28']);
        await ctx.sh.run('await T.wait(400);');
        const afterShot = await ctx.sh.shot('appearance-prefs-preview-changed');
        assert.ok(before && afterShot);
        assert.deepEqual(p.problems(), []);
    });
});
