// Note colours: the palette, its adjustments, and readable text on top.
// No Shell or GI imports, so the extension, the preferences window and the
// Node unit tests all share it.

// The default palette, in the index order notes have always stored. These
// are the stronger pastels from issue #17; CLASSIC_PALETTE keeps the first
// release's softer ones.
export const DEFAULT_PALETTE = [
    '#f0de96', '#f5b7c0', '#a9e4c5', '#a8d3f5', '#ceb9f0', '#ffc39f', '#fce780', '#f5e4c4',
    '#ffb986', '#ffafa0', '#f5a4bc', '#ddb5d9', '#bdb0f0', '#a9e1ea', '#b7d6a4', '#98dfd0',
];

export const CLASSIC_PALETTE = [
    '#f4edc4', '#f6d6d8', '#d5f0e2', '#d5e7f8', '#e5dff6', '#fde1ce', '#f7f1b0', '#f8f1e3',
    '#f8d0b0', '#f8d2c8', '#f6c6d0', '#ecd6e8', '#ddd4f6', '#d4eef2', '#d5e6cc', '#c9eee6',
];

const NAMES = [
    'Sand', 'Blossom', 'Mint', 'Sky', 'Lilac', 'Peach', 'Lemon', 'Cream',
    'Apricot', 'Coral', 'Rose', 'Mauve', 'Iris', 'Mist', 'Sage', 'Aqua',
];

// Hue order for the default palette's swatch grid. A palette someone has
// edited shows in its own order instead.
const DEFAULT_SWATCH_ORDER = [0, 6, 7, 5, 8, 9, 1, 10, 11, 4, 12, 3, 13, 2, 14, 15];

export const INK = '#322f38';
export const LIGHT_INK = '#f6f5f4';
export const MAX_COLORS = 32;

const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

// '#abc', 'abc', '#AABBCC' → '#aabbcc'; anything else → null.
export function normalizeHex(value) {
    const match = HEX.exec(String(value ?? '').trim());
    if (!match)
        return null;
    let hex = match[1].toLowerCase();
    if (hex.length === 3)
        hex = [...hex].map(c => c + c).join('');
    return `#${hex}`;
}

export function hexToRgb(hex) {
    const value = normalizeHex(hex) ?? INK;
    return [1, 3, 5].map(i => parseInt(value.slice(i, i + 2), 16));
}

export function rgbToHex([r, g, b]) {
    const part = v => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0');
    return `#${part(r)}${part(g)}${part(b)}`;
}

function rgbToHsl([r, g, b]) {
    r /= 255;
    g /= 255;
    b /= 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const l = (max + min) / 2;
    if (max === min)
        return [0, 0, l];
    const d = max - min;
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    let h;
    if (max === r)
        h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g)
        h = (b - r) / d + 2;
    else
        h = (r - g) / d + 4;
    return [h / 6, s, l];
}

function hslToRgb([h, s, l]) {
    if (s === 0)
        return [l, l, l].map(v => v * 255);
    const hue = t => {
        if (t < 0)
            t += 1;
        if (t > 1)
            t -= 1;
        if (t < 1 / 6)
            return p + (q - p) * 6 * t;
        if (t < 1 / 2)
            return q;
        if (t < 2 / 3)
            return p + (q - p) * (2 / 3 - t) * 6;
        return p;
    };
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    return [hue(h + 1 / 3), hue(h), hue(h - 1 / 3)].map(v => v * 255);
}

const clamp01 = v => Math.min(1, Math.max(0, v));

// Saturation multiplies the colour's saturation. Contrast pushes its
// lightness away from (above 1) or towards (below 1) the middle grey, so at
// 1.2 a pastel gets lighter and a dark colour darker. 1 and 1 change nothing.
export function adjustColor(hex, saturation = 1, contrast = 1) {
    const [h, s, l] = rgbToHsl(hexToRgb(hex));
    return rgbToHex(hslToRgb([h, clamp01(s * saturation), clamp01(0.5 + (l - 0.5) * contrast)]));
}

function channel(v) {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function luminance(hex) {
    const [r, g, b] = hexToRgb(hex);
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

// WCAG 2 contrast ratio, from 1 to 21.
export function contrastRatio(a, b) {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
}

// The dark or light ink, whichever reads better on this background.
export function autoInk(background) {
    return contrastRatio(background, INK) >= contrastRatio(background, LIGHT_INK) ? INK : LIGHT_INK;
}

// The palette from the setting: valid colours only, at most MAX_COLORS,
// and never empty.
export function readPalette(values) {
    const colors = (Array.isArray(values) ? values : [])
        .map(normalizeHex)
        .filter(Boolean)
        .slice(0, MAX_COLORS);
    return colors.length ? colors : [...DEFAULT_PALETTE];
}

export function sameColors(a, b) {
    return a.length === b.length && a.every((c, i) => normalizeHex(c) === normalizeHex(b[i]));
}

// Order of the swatches in the note menu: hue order for the default
// palette, the palette's own order otherwise.
export function swatchOrder(palette) {
    if (sameColors(palette, DEFAULT_PALETTE) || sameColors(palette, CLASSIC_PALETTE))
        return DEFAULT_SWATCH_ORDER;
    return palette.map((_, i) => i);
}

// A readable name: the default name for a default or classic colour,
// otherwise the hex value.
export function colorName(hex) {
    const value = normalizeHex(hex);
    let i = DEFAULT_PALETTE.indexOf(value);
    if (i < 0)
        i = CLASSIC_PALETTE.indexOf(value);
    return i >= 0 ? NAMES[i] : (value ?? 'Color').toUpperCase();
}

// Where a note's colour went when the palette changed. A colour that moved
// keeps its notes; an edited one (same place, new value) keeps them too;
// a removed one hands them to the colour now at that place.
export function remapColor(index, before, after) {
    if (!after.length)
        return 0;
    const old = normalizeHex(before[index]);
    if (old && normalizeHex(after[index]) !== old) {
        const moved = after.findIndex(c => normalizeHex(c) === old);
        const stillHere = before.filter(c => normalizeHex(c) === old).length;
        if (moved >= 0 && stillHere === 1)
            return moved;
    }
    return ((index % after.length) + after.length) % after.length;
}

// The colours one note is painted with.
export function noteColors(palette, index, settings) {
    const {
        saturation = 1, contrast = 1, opacity = 100,
        autoText = true, textColor = '', showBorder = true, borderColor = '',
    } = settings;
    const base = palette[((index % palette.length) + palette.length) % palette.length];
    const background = adjustColor(base, saturation, contrast);
    const ink = autoText ? autoInk(background) : normalizeHex(textColor) ?? INK;
    // Light text on a dark note: the chrome overlays switch to light too.
    const dark = luminance(ink) > luminance(background);
    const border = !showBorder
        ? 'transparent'
        : normalizeHex(borderColor) ?? (dark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(50, 47, 56, 0.10)');
    return {background, alpha: Math.min(100, Math.max(10, opacity)) / 100, ink, border, dark};
}

// CSS for a colour with an alpha, for St inline styles.
export function rgba(hex, alpha = 1) {
    const [r, g, b] = hexToRgb(hex);
    return `rgba(${r}, ${g}, ${b}, ${Number(alpha.toFixed(3))})`;
}
