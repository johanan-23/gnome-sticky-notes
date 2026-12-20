import assert from 'node:assert/strict';
import {describe, it} from 'node:test';

import {
    CLASSIC_PALETTE, DEFAULT_PALETTE, INK, LIGHT_INK, MAX_COLORS,
    adjustColor, autoInk, colorName, contrastRatio, noteColors, normalizeHex,
    readPalette, remapColor, rgba, swatchOrder,
} from '../extension/colors.js';

describe('normalizeHex', () => {
    it('accepts short and long forms, with or without #, any case', () => {
        assert.equal(normalizeHex('#ABC'), '#aabbcc');
        assert.equal(normalizeHex('f0de96'), '#f0de96');
        assert.equal(normalizeHex('  #F0DE96 '), '#f0de96');
    });

    it('rejects anything else', () => {
        for (const bad of ['', 'red', '#12', '#1234567', null, undefined, '#ggg'])
            assert.equal(normalizeHex(bad), null, String(bad));
    });
});

describe('palettes', () => {
    it('has 16 default and 16 classic colours, all valid and distinct', () => {
        for (const palette of [DEFAULT_PALETTE, CLASSIC_PALETTE]) {
            assert.equal(palette.length, 16);
            assert.equal(new Set(palette).size, 16);
            assert.ok(palette.every(c => normalizeHex(c) === c));
        }
    });

    it('the default palette is the stronger set from issue 17', () => {
        assert.equal(DEFAULT_PALETTE[0], '#f0de96');
        assert.equal(DEFAULT_PALETTE[15], '#98dfd0');
    });

    it('dark ink on every default and classic colour meets WCAG AA', () => {
        for (const c of [...DEFAULT_PALETTE, ...CLASSIC_PALETTE])
            assert.ok(contrastRatio(c, INK) >= 4.5, `${c}: ${contrastRatio(c, INK).toFixed(2)}`);
    });

    it('readPalette drops bad entries, caps the length, and never returns empty', () => {
        assert.deepEqual(readPalette(['#abc', 'nope', 'ffffff']), ['#aabbcc', '#ffffff']);
        assert.deepEqual(readPalette([]), DEFAULT_PALETTE);
        assert.deepEqual(readPalette(['x']), DEFAULT_PALETTE);
        assert.equal(readPalette(Array(50).fill('#123456')).length, MAX_COLORS);
    });

    it('names default and classic colours, and shows hex for custom ones', () => {
        assert.equal(colorName('#f0de96'), 'Sand');
        assert.equal(colorName('#F4EDC4'), 'Sand');
        assert.equal(colorName('#123456'), '#123456');
    });

    it('orders swatches by hue only for the built-in palettes', () => {
        assert.deepEqual(swatchOrder(DEFAULT_PALETTE).slice(0, 3), [0, 6, 7]);
        assert.deepEqual(swatchOrder(['#111111', '#222222', '#333333']), [0, 1, 2]);
    });
});

describe('adjustColor', () => {
    it('changes nothing at 1 and 1', () => {
        for (const c of DEFAULT_PALETTE)
            assert.equal(adjustColor(c, 1, 1), c);
    });

    it('saturation 0 makes grey, contrast above 1 lightens a pastel', () => {
        const grey = adjustColor('#f5a4bc', 0, 1);
        assert.equal(grey.slice(1, 3), grey.slice(3, 5));
        assert.ok(contrastRatio(adjustColor('#f5a4bc', 1, 1.4), '#000000') >
            contrastRatio('#f5a4bc', '#000000'));
    });
});

describe('text colour', () => {
    it('picks dark ink on light notes and light ink on dark ones', () => {
        assert.equal(autoInk('#f0de96'), INK);
        assert.equal(autoInk('#1e1e2e'), LIGHT_INK);
    });

    it('noteColors uses the chosen text colour when automatic is off', () => {
        const c = noteColors(DEFAULT_PALETTE, 0, {autoText: false, textColor: '#0000ff'});
        assert.equal(c.ink, '#0000ff');
        assert.equal(noteColors(DEFAULT_PALETTE, 0, {autoText: false, textColor: ''}).ink, INK);
    });

    it('noteColors wraps the index, applies opacity and border settings', () => {
        const c = noteColors(['#111111', '#eeeeee'], 3, {opacity: 60, showBorder: false});
        assert.equal(c.background, '#eeeeee');
        assert.equal(c.alpha, 0.6);
        assert.equal(c.border, 'transparent');
        assert.equal(noteColors(['#111111'], 0, {}).dark, true);
        assert.equal(noteColors(['#111111'], 0, {borderColor: '#ff0000'}).border, '#ff0000');
    });

    it('rgba writes St-friendly CSS', () => {
        assert.equal(rgba('#ff8000', 0.5), 'rgba(255, 128, 0, 0.5)');
    });
});

describe('remapColor', () => {
    const before = ['#aa0000', '#00aa00', '#0000aa'];

    it('follows a colour that moved', () => {
        assert.equal(remapColor(0, before, ['#00aa00', '#0000aa', '#aa0000']), 2);
    });

    it('keeps the place of a colour that was edited', () => {
        assert.equal(remapColor(1, before, ['#aa0000', '#123456', '#0000aa']), 1);
    });

    it('wraps onto the remaining colours when one is removed', () => {
        assert.equal(remapColor(2, before, ['#aa0000', '#00aa00']), 0);
    });

    it('leaves notes alone when a colour is added', () => {
        assert.equal(remapColor(2, before, [...before, '#ffffff']), 2);
    });
});
