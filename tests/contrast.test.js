const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { contrastRatio, hexToRgb, readTokens, checkCss } = require('../scripts/check-contrast');

test('contrast math matches known WCAG values', () => {
    assert.deepEqual(hexToRgb('#fff'), [255, 255, 255]);
    assert.equal(contrastRatio('#000000', '#ffffff').toFixed(2), '21.00');
    assert.equal(contrastRatio('#ffffff', '#ffffff'), 1);
    assert.equal(contrastRatio('#767676', '#ffffff').toFixed(2), '4.54');
    assert.equal(contrastRatio('#ffffff', '#767676'), contrastRatio('#767676', '#ffffff'));
    assert.throws(() => hexToRgb('teal'));
});

test('a failing pair is reported', () => {
    const css = [':root { --color-text: #777777; --color-bg: #888888; }',
        ':root[data-theme="dark"] { --color-text: #ffffff; --color-bg: #000000; }',
        ':root:not([data-theme="light"]) { --color-text: #ffffff; --color-bg: #000000; }'].join('\n');
    assert.equal(readTokens(css, ':root')['--color-bg'], '#888888');
    const textOnBg = checkCss(css).filter(r => r.fg === '--color-text' && r.bg === '--color-bg');
    assert.deepEqual(textOnBg.map(r => r.pass), [false, true, true]);
});

test('every token pair in css/styles.css meets WCAG AA in both themes', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'styles.css'), 'utf8');
    const failures = checkCss(css).filter(r => !r.pass);
    assert.deepEqual(failures, []);
});
