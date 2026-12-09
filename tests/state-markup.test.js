const test = require('node:test');
const assert = require('node:assert/strict');
const { buildStateMarkup, messageForStatus, RATE_LIMIT_MESSAGE } = require('../js/utils');

test('loading state renders three skeleton cards and a screen-reader label', () => {
    const html = buildStateMarkup({ type: 'loading', title: 'Loading jobs…' });
    assert.equal(html.match(/class="skeleton-card"/g).length, 3);
    assert.match(html, /<p class="sr-only">Loading jobs…<\/p>/);
    assert.doesNotMatch(html, /<button/);
});

test('empty and error states escape all text', () => {
    const html = buildStateMarkup({
        type: 'error',
        title: '<img src=x onerror=alert(1)>',
        message: 'Tom & "Jerry"',
        actionLabel: '<b>Retry</b>'
    });
    assert.match(html, /class="state state-error"/);
    assert.ok(!html.includes('<img'));
    assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
    assert.ok(html.includes('Tom &amp; &quot;Jerry&quot;'));
    assert.ok(html.includes('<button type="button" class="state-action">&lt;b&gt;Retry&lt;/b&gt;</button>'));
});

test('empty state without an action has no button', () => {
    const html = buildStateMarkup({ type: 'empty', title: 'No posts yet', message: 'Be the first.' });
    assert.match(html, /class="state state-empty"/);
    assert.match(html, /<p class="state-title">No posts yet<\/p>/);
    assert.doesNotMatch(html, /<button/);
});

test('429 responses get the rate-limit message', () => {
    assert.equal(messageForStatus(429, 'fallback'), RATE_LIMIT_MESSAGE);
    assert.equal(RATE_LIMIT_MESSAGE, "You're doing that a lot. Please wait a minute and try again.");
    assert.equal(messageForStatus(500, 'fallback'), 'fallback');
});

test('phone numbers become tel: links and other values stay text', () => {
    const { telDigits, detailLine } = require('../js/utils');
    assert.equal(telDigits('(555) 123-4567'), '5551234567');
    assert.equal(telDigits('+1 415-555-0100; +1 415-555-0101'), '+14155550100');
    assert.equal(telDigits('Not available'), '');
    assert.match(detailLine('phone', 'Phone', '(555) 123-4567'), /<a href="tel:5551234567">\(555\) 123-4567<\/a>/);
    const hours = detailLine('hours', 'Hours', '<b>24/7</b>');
    assert.match(hours, /aria-hidden="true"/);
    assert.match(hours, /<span class="detail-label">Hours:<\/span> &lt;b&gt;24\/7&lt;\/b&gt;/);
    assert.doesNotMatch(detailLine('phone', 'Phone', 'Not available'), /<a /);
});

test('saved places keep the new shape, key by OSM type and id, and drop old entries', () => {
    const store = new Map();
    globalThis.localStorage = {
        getItem: k => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: k => store.delete(k)
    };
    try {
        const { savedPlaces, savePlace, removeSavedPlace } = require('../js/utils');
        store.set('savedResources', '{not json');
        assert.deepEqual(savedPlaces(), []);
        const kept = { id: '12', osmType: 'node', name: 'Pantry', address: '1 Main St', type: 'food' };
        store.set('savedResources', JSON.stringify(['Community Food Bank', '12', 7, kept]));
        assert.deepEqual(savedPlaces(), [kept]);
        const clinic = { id: '12', osmType: 'way', name: 'Clinic', address: '2 Oak St', type: 'healthcare', phone: 'x' };
        assert.equal(savePlace(clinic), 'saved');
        assert.equal(savePlace({ ...clinic, id: 12 }), 'exists');
        assert.equal(savePlace({ id: '1', name: 'Sample' }), 'failed');
        assert.equal(savePlace({ ...clinic, id: 'Hope Pantry' }), 'failed');
        assert.deepEqual(JSON.parse(store.get('savedResources')), [
            kept,
            { id: '12', osmType: 'way', name: 'Clinic', address: '2 Oak St', type: 'healthcare' }
        ]);
        assert.equal(removeSavedPlace('node/12'), true);
        assert.deepEqual(savedPlaces().map(p => p.osmType), ['way']);
    } finally {
        delete globalThis.localStorage;
    }
});
