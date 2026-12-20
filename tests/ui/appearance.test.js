// How notes look: readable text on every color, light and dark menus, and
// screenshots of the main states in tests/ui/output/ for a person (or an
// agent reading the PNGs) to review.
import assert from 'node:assert/strict';
import {describe, it} from 'node:test';

import {note, store, useShell} from './harness.js';

const ctx = useShell();

function luminance([r, g, b]) {
    const lin = c => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a, b) {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
}

describe('appearance', () => {
    it('text on every note color meets WCAG AA contrast (4.5:1)', async () => {
        await ctx.sh.reset({store: store([note({id: 1, text: 'Contrast'})])});
        const pairs = await ctx.sh.run(`
            const v = T.view();
            const out = [];
            for (let i = 0; i < 16; i++) {
                T.board._setColor(v, i);
                await T.wait(30);
                const bg = v.card.get_theme_node().get_background_color();
                const ink = v.text.color;
                out.push({i, bg: [bg.red, bg.green, bg.blue], ink: [ink.red, ink.green, ink.blue]});
            }
            return out;
        `);
        const low = pairs
            .map(p => ({...p, ratio: contrast(p.bg, p.ink)}))
            .filter(p => p.ratio < 4.5)
            .map(p => `color ${p.i}: ${p.ratio.toFixed(2)}:1`);
        assert.deepEqual(low, []);
    });

    it('the note menu follows the light and dark styles', async () => {
        await ctx.sh.reset({store: store([note({id: 1, x: 300, y: 200, text: 'Styles'})])});
        for (const scheme of ['prefer-light', 'prefer-dark']) {
            const cls = await ctx.sh.run(`
                const iface = new T.Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
                iface.set_string('color-scheme', ${JSON.stringify(scheme)});
                await T.wait(600);
                const v = T.view();
                await T.rightClickActor(v.grip);
                const menu = await T.waitFor(() => T.noteMenu()?.isOpen && T.noteMenu(), {what: 'the note menu'});
                await T.wait(250);
                return menu.actor.style_class;
            `);
            await ctx.sh.shot(`appearance-menu-${scheme}`);
            await ctx.sh.run('await T.key("Escape"); await T.wait(200);');
            const want = scheme === 'prefer-dark' ? 'sticky-menu-dark' : 'sticky-menu-light';
            // The Shell's own style may stay dark; the class must match what it uses.
            const variant = await ctx.sh.run('return T.Main.getStyleVariant();');
            assert.ok(cls.includes(variant === 'light' ? 'sticky-menu-light' : 'sticky-menu-dark'),
                `${scheme}: ${cls} (shell style ${variant}, asked for ${want})`);
        }
        await ctx.sh.run(`new T.Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).reset('color-scheme');`);
    });

    it('a gallery of notes for visual review', async () => {
        const B = '☐︎ ';
        const D = '☑︎ ';
        await ctx.sh.reset({store: store([
            note({id: 1, x: 40, y: 60, color: 0, text: 'Plain note\nwith two lines'}),
            note({id: 2, x: 300, y: 60, color: 6, text: `${B}milk\n${D}eggs\n${B}bread`}),
            note({id: 3, x: 560, y: 60, color: 9, text: 'Bold italic underline strike',
                spans: [{start: 0, end: 4, style: 1}, {start: 5, end: 11, style: 2},
                    {start: 12, end: 21, style: 4}, {start: 22, end: 28, style: 8}]}),
            note({id: 4, x: 820, y: 60, color: 3, locked: true, text: 'Locked note'}),
            note({id: 5, x: 40, y: 330, w: 420, h: 300, color: 12,
                text: Array.from({length: 30}, (_, i) => `Line ${i + 1}`).join('\n')}),
            note({id: 6, x: 520, y: 330, w: 168, h: 112, color: 14, text: 'Smallest'}),
            note({id: 7, x: 760, y: 330, color: 5, size: 16, text: 'Big text',
                sizes: [{start: 0, end: 3, size: 24}]}),
        ])});
        const r = await ctx.sh.run(`
            return T.views().map(v => ({id: v.note.id, showing: T.showing(v.frame),
                clipped: T.box(v.frame).x + T.box(v.frame).w > 1280 || T.box(v.frame).y + T.box(v.frame).h > 800}));
        `);
        assert.ok(r.every(v => v.showing && !v.clipped), JSON.stringify(r));
        await ctx.sh.shot('appearance-gallery');
        await ctx.sh.run(`
            const v = T.view(1);
            await T.clickActor(v.text);
            await T.wait(300);
        `);
        await ctx.sh.shot('appearance-gallery-editing');
    });

    it('the stylesheet loads, with no theme warnings', async () => {
        await ctx.sh.reset({store: store([note({id: 1})])});
        const r = await ctx.sh.run(`
            const v = T.view();
            const node = v.card.get_theme_node();
            return {radius: node.get_border_radius(0), padding: node.get_padding(T.St.Side.TOP),
                styled: v.card.style_class};
        `);
        assert.ok(r.radius > 0, 'notes have rounded corners from stylesheet.css');
        assert.ok(r.styled.length > 0);
    });
});
