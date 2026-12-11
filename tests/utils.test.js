// Client utilities that run without a browser: phone links, error messages, stored location, bookmarks.
const test = require('node:test');
const assert = require('node:assert/strict');
const { telDigits, messageForStatus, RATE_LIMIT_MESSAGE, storedLocation, bookmarkResource } = require('../js/utils');

test('telDigits keeps the first number and its leading +, and rejects short values', () => {
    assert.equal(telDigits('+44 20 7946 0958, +44 20 7946 0959'), '+442079460958');
    assert.equal(telDigits('510-555-0100 / 510-555-0199'), '5105550100');
    assert.equal(telDigits('  +1 (415) 555-0100'), '+14155550100');
    assert.equal(telDigits('1 415 555 0100'), '14155550100');
    assert.equal(telDigits('911'), '');
    assert.equal(telDigits('123456'), '');
    assert.equal(telDigits('1234567'), '1234567');
    assert.equal(telDigits('12; 5105550100'), '');
    assert.equal(telDigits(undefined), '');
});

test('messageForStatus covers 429, offline and fallback', t => {
    assert.equal(messageForStatus(429), RATE_LIMIT_MESSAGE);
    assert.equal(messageForStatus(undefined, 'fb'), 'fb');
    const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', { value: { onLine: false }, configurable: true });
    t.after(() => Object.defineProperty(globalThis, 'navigator', original));
    assert.equal(messageForStatus(undefined, 'fb'), "You're offline. Check your internet connection and try again.");
    assert.equal(messageForStatus(429), RATE_LIMIT_MESSAGE);
    assert.equal(messageForStatus(500, 'fb'), 'fb');
    assert.equal(messageForStatus(500), 'Something went wrong. Please try again.');
});

test('storedLocation returns only finite coordinates', t => {
    let raw = null;
    globalThis.sessionStorage = { getItem: () => raw };
    t.after(() => { delete globalThis.sessionStorage; });
    assert.equal(storedLocation(), null);
    raw = '{"lat":37.8,"lng":-122.27}';
    assert.deepEqual(storedLocation(), { lat: 37.8, lng: -122.27 });
    for (const bad of ['{"lat":1e999,"lng":0}', '{"lat":"37","lng":"-122"}', '{"lat":null,"lng":1}',
        '{"lat":1}', 'not json', '42']) {
        raw = bad;
        assert.equal(storedLocation(), null, bad);
    }
    globalThis.sessionStorage = { getItem: () => { throw new Error('blocked'); } };
    assert.equal(storedLocation(), null);
});

test('bookmarkResource reports saved, already saved and failed', t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const notes = [];
    // Minimal DOM: the notification's first child span carries the message text
    globalThis.document = {
        createElement: () => {
            const node = { setAttribute() {}, addEventListener() {}, remove() {} };
            node.appendChild = child => { node.text ??= child.textContent; };
            return node;
        },
        body: { appendChild: n => notes.push({ type: n.className.split(' ')[1], text: n.text }) }
    };
    let store = '[]';
    let writable = true;
    globalThis.localStorage = {
        getItem: () => store,
        setItem: (k, v) => { if (!writable) throw new Error('quota'); store = v; }
    };
    t.after(() => { delete globalThis.document; delete globalThis.localStorage; });

    const place = { id: '7', osmType: 'node', name: 'Pantry', address: '1 Main St', type: 'food' };
    bookmarkResource(place);
    bookmarkResource(place);
    writable = false;
    bookmarkResource({ ...place, id: '8' });
    bookmarkResource({ ...place, id: 'bad' });
    assert.deepEqual(notes, [
        { type: 'success', text: 'Saved Pantry to your places' },
        { type: 'success', text: 'Pantry is already saved' },
        { type: 'error', text: "Couldn't save Pantry on this device." },
        { type: 'error', text: "Couldn't save Pantry on this device." }
    ]);
    assert.equal(JSON.parse(store).length, 1);
});
