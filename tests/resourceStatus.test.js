const test = require('node:test');
const assert = require('node:assert/strict');
const { resourceStatus, statusLine, labelLanguage } = require('../js/resourceStatus');

// SYNTHETIC fixture: invented pantry, hours and holiday. Not a real resource.
const pantry = {
    name: 'SYNTHETIC Test Pantry',
    source: 'https://example.org/synthetic/test-pantry',
    last_verified: '2026-12-01',
    schedule: {
        timezone: 'America/Los_Angeles',
        weekly: { tue: [['09:00', '13:00']], thu: [['14:00', '18:00']] },
        exceptions: [
            { date: '2026-12-22', closed: true, reason: 'SYNTHETIC holiday closure' },
            { date: '2026-12-24', hours: [['10:00', '12:00']], reason: 'SYNTHETIC short hours' }
        ]
    }
};
// Frozen instants (UTC). 18:00Z = 10:00 in Los Angeles in December.
const at = iso => new Date(iso);

test('open on a regular Tuesday during hours', () => {
    assert.deepEqual(resourceStatus(pantry, at('2026-12-15T18:00:00Z')), {
        source: 'https://example.org/synthetic/test-pantry', last_verified: '2026-12-01',
        open: true, reason: 'Regular hours: 09:00–13:00', closedAllDay: false
    });
});

test('a listed holiday Tuesday is closed with reason and source', () => {
    const s = resourceStatus(pantry, at('2026-12-22T18:00:00Z'));
    assert.equal(s.open, false);
    assert.equal(s.reason, 'SYNTHETIC holiday closure');
    assert.equal(s.source, 'https://example.org/synthetic/test-pantry');
    assert.equal(s.last_verified, '2026-12-01');
    assert.equal(s.closedAllDay, true);
});

test('weekday and time come from the resource time zone, not UTC', () => {
    // 2026-12-16T04:00Z is still Tuesday 20:00 in Los Angeles: after hours, not Wednesday
    const s = resourceStatus(pantry, at('2026-12-16T04:00:00Z'));
    assert.equal(s.open, false);
    assert.equal(s.closedAllDay, false);
    assert.equal(resourceStatus(pantry, at('2026-12-15T21:00:00Z')).open, false, '13:00 end is exclusive');
});

test('dated special hours replace weekly hours; days without hours are closed', () => {
    assert.equal(resourceStatus(pantry, at('2026-12-24T19:00:00Z')).open, true); // Thu 11:00, special 10–12
    assert.equal(resourceStatus(pantry, at('2026-12-24T23:00:00Z')).open, false); // Thu 15:00, normally open
    assert.equal(resourceStatus(pantry, at('2026-12-16T18:00:00Z')).reason, 'Not open on this day');
});

test('missing schedule is explicit, never guessed', () => {
    const s = resourceStatus({ name: 'SYNTHETIC no hours' }, at('2026-12-15T18:00:00Z'));
    assert.equal(s.open, null);
    assert.equal(s.source, null);
});

test('status line shows source and last-checked date in English and Nepali', () => {
    const when = at('2026-12-22T18:00:00Z');
    assert.equal(statusLine(pantry, when, 'en'),
        'Closed today · SYNTHETIC holiday closure · Source: https://example.org/synthetic/test-pantry · Last checked: 2026-12-01');
    assert.equal(statusLine(pantry, when, 'ne'),
        'आज बन्द · SYNTHETIC holiday closure · स्रोत: https://example.org/synthetic/test-pantry · पछिल्लो जाँच: 2026-12-01');
    assert.equal(labelLanguage('खाना', 'en-US'), 'ne');
    assert.equal(labelLanguage('food', 'ne-NP'), 'ne');
    assert.equal(labelLanguage('food', 'en-US'), 'en');
});
