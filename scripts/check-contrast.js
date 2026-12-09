#!/usr/bin/env node
// Checks WCAG contrast for every colour-token pair the UI uses.
// Token values are read from css/styles.css so this can't drift from the CSS.
// Usage: npm run check:contrast   (exits 1 if any pair fails)

const fs = require('fs');
const path = require('path');

const AA_TEXT = 4.5; // body text
const AA_UI = 3; // large text, icons, borders of controls, focus rings

function hexToRgb(hex) {
    let h = String(hex).trim().replace(/^#/, '');
    if (h.length === 3) h = h.split('').map(c => c + c).join('');
    if (!/^[0-9a-f]{6}$/i.test(h)) throw new Error(`Not a hex colour: ${hex}`);
    return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
}

function relativeLuminance(hex) {
    const [r, g, b] = hexToRgb(hex).map(v => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(a, b) {
    const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
}

// Pull "--name: #hex;" declarations out of the first block that follows `selector {`
function readTokens(css, selector) {
    const start = css.indexOf(`${selector} {`);
    if (start === -1) throw new Error(`Selector not found in CSS: ${selector}`);
    const body = css.slice(start, css.indexOf('}', start));
    const tokens = {};
    for (const [, name, value] of body.matchAll(/(--color-[\w-]+)\s*:\s*(#[0-9a-fA-F]{3,6})\s*;/g)) {
        tokens[name] = value;
    }
    return tokens;
}

// [foreground, background, minimum ratio]
const PAIRS = [
    ...['--color-bg', '--color-surface', '--color-surface-raised'].flatMap(bg => [
        ['--color-text', bg, AA_TEXT],
        ['--color-text-muted', bg, AA_TEXT],
        ['--color-primary', bg, AA_TEXT],
        ['--color-accent-text', bg, AA_TEXT],
        ['--color-danger', bg, AA_TEXT],
        ['--color-success', bg, AA_TEXT],
        ['--color-accent', bg, AA_UI],
        ['--color-focus', bg, AA_UI],
        ['--color-border-strong', bg, AA_UI]
    ]),
    ['--color-primary', '--color-primary-soft', AA_TEXT],
    ['--color-text', '--color-primary-soft', AA_TEXT],
    ['--color-text', '--color-accent-soft', AA_TEXT],
    ['--color-text', '--color-danger-soft', AA_TEXT],
    ['--color-danger', '--color-danger-soft', AA_TEXT],
    ['--color-primary-contrast', '--color-primary', AA_TEXT],
    ['--color-primary-contrast', '--color-primary-hover', AA_TEXT],
    ['--color-on-status', '--color-success', AA_TEXT],
    ['--color-on-status', '--color-warning', AA_TEXT],
    ['--color-on-status', '--color-danger', AA_TEXT],
    ['--color-on-status', '--color-danger-hover', AA_TEXT]
];

const THEMES = {
    light: ':root',
    dark: ':root[data-theme="dark"]',
    'dark (system)': ':root:not([data-theme="light"])'
};

function checkCss(css) {
    const results = [];
    for (const [theme, selector] of Object.entries(THEMES)) {
        const tokens = readTokens(css, selector);
        for (const [fg, bg, min] of PAIRS) {
            if (!tokens[fg] || !tokens[bg]) {
                results.push({ theme, fg, bg, min, ratio: 0, pass: false, error: 'token missing' });
                continue;
            }
            const ratio = contrastRatio(tokens[fg], tokens[bg]);
            results.push({ theme, fg, bg, min, ratio, pass: ratio >= min });
        }
    }
    return results;
}

function main() {
    const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'styles.css'), 'utf8');
    const results = checkCss(css);
    let failed = 0;
    for (const r of results) {
        if (!r.pass) failed++;
        const mark = r.pass ? 'ok  ' : 'FAIL';
        const note = r.error ? ` (${r.error})` : '';
        console.log(`${mark} ${r.theme.padEnd(13)} ${r.fg} on ${r.bg}: ${r.ratio.toFixed(2)} (min ${r.min})${note}`);
    }
    console.log(`\n${results.length - failed}/${results.length} pairs pass WCAG AA`);
    process.exitCode = failed ? 1 : 0;
}

if (require.main === module) main();

module.exports = { hexToRgb, relativeLuminance, contrastRatio, readTokens, checkCss, PAIRS };
