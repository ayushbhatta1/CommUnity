// API method/content-type errors, jobs filters, validation and in-memory eviction.
const test = require('node:test');
const assert = require('node:assert/strict');
const { app, resetRateLimits, rateLimits, overpassCache } = require('../server');

async function withServer(t) {
    resetRateLimits();
    const server = await new Promise(resolve => {
        const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
    });
    t.after(() => {
        resetRateLimits();
        return new Promise(resolve => server.close(resolve));
    });
    return `http://127.0.0.1:${server.address().port}`;
}

const postJson = (url, body, cookie) => fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify(body)
});

test('wrong method on an API route gets 405 JSON with Allow', async t => {
    const base = await withServer(t);
    for (const [method, p, allow] of [
        ['DELETE', '/api/posts', 'GET, POST, HEAD'],
        ['PUT', '/api/posts', 'GET, POST, HEAD'],
        ['POST', '/api/jobs', 'GET, HEAD'],
        ['PATCH', '/api/messages', 'GET, POST, HEAD'],
        ['DELETE', '/api/resources?lat=1', 'GET, HEAD']
    ]) {
        const res = await fetch(base + p, { method });
        assert.equal(res.status, 405, `${method} ${p}`);
        assert.equal(res.headers.get('allow'), allow, `${method} ${p}`);
        assert.deepEqual(await res.json(), { error: 'Method not allowed' });
    }
});

test('unknown API paths get 404 JSON; other paths keep the plain-text 404', async t => {
    const base = await withServer(t);
    for (const [method, p] of [['GET', '/api/nope'], ['PUT', '/api/user/missing'], ['DELETE', '/api/posts/1']]) {
        const res = await fetch(base + p, { method });
        assert.equal(res.status, 404, `${method} ${p}`);
        assert.match(res.headers.get('content-type'), /application\/json/);
        assert.deepEqual(await res.json(), { error: 'Not found' });
    }
    const res = await fetch(`${base}/nope`);
    assert.equal(res.status, 404);
    assert.match(res.headers.get('content-type'), /text\/html|text\/plain/);
    assert.equal(await res.text(), 'Page not found');
});

test('non-JSON bodies on write routes get 415', async t => {
    const base = await withServer(t);
    for (const p of ['/api/posts', '/api/messages']) {
        let res = await fetch(base + p, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain' },
            body: JSON.stringify({ content: 'hi' })
        });
        assert.equal(res.status, 415, p);
        assert.deepEqual(await res.json(), { error: 'Content-Type must be application/json' });
        res = await fetch(base + p, { method: 'POST', body: new URLSearchParams({ content: 'hi' }) });
        assert.equal(res.status, 415, p);
        res = await fetch(base + p, { method: 'POST' });
        assert.equal(res.status, 415, p);
        res = await fetch(base + p, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
            body: JSON.stringify({ content: 'hi' })
        });
        assert.equal(res.status, 401, p);
    }
});

test('jobs filter by type and sort by recent or salary', async t => {
    const base = await withServer(t);
    let jobs = await (await fetch(`${base}/api/jobs?type=contract`)).json();
    assert.ok(jobs.length > 0);
    assert.ok(jobs.every(j => j.type === 'contract'));
    assert.deepEqual(await (await fetch(`${base}/api/jobs?type=nope`)).json(), []);

    jobs = await (await fetch(`${base}/api/jobs?sort=recent`)).json();
    const dates = jobs.map(j => new Date(j.postedDate).getTime());
    assert.deepEqual(dates, [...dates].sort((a, b) => b - a));

    jobs = await (await fetch(`${base}/api/jobs?sort=salary`)).json();
    assert.deepEqual(jobs.map(j => j.salary), ['$60 - $80 per hour', '$80,000 - $100,000', '$25 per hour']);
});

test('posts and messages require content and cap its length', async t => {
    const base = await withServer(t);
    const member = await postJson(base + '/api/session/register', { handle: 'api_writer', password: 'api fixture password' });
    assert.equal(member.status, 201);
    const cookie = member.headers.get('set-cookie').split(';')[0];
    const peer = await postJson(base + '/api/session/register', { handle: 'api_peer', password: 'other fixture password' });
    assert.equal(peer.status, 201);
    for (const p of ['/api/posts', '/api/messages']) {
        for (const body of [{}, { content: '' }]) {
            const res = await postJson(base + p, body, cookie);
            assert.equal(res.status, 400, p);
            assert.deepEqual(await res.json(), { error: 'Enter 1–2000 characters.' });
        }
    }
    const res = await postJson(`${base}/api/messages`, { content: 'x'.repeat(2001) }, cookie);
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { error: 'Enter 1–2000 characters.' });
    assert.equal((await postJson(`${base}/api/messages`, { content: 'x'.repeat(2000), recipient: 'api_peer' }, cookie)).status, 201);
});

test('bad JSON gets a plain-text error outside /api and JSON inside it', async t => {
    const base = await withServer(t);
    const bad = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad' };
    let res = await fetch(`${base}/pages/x`, bad);
    assert.equal(res.status, 400);
    assert.match(res.headers.get('content-type'), /text\/plain/);
    assert.equal(await res.text(), 'Bad request');
    res = await fetch(`${base}/api/posts`, bad);
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { error: 'Bad request' });
});

test('rate-limit table drops expired entries once it grows past 5000', async t => {
    const base = await withServer(t);
    const past = Date.now() - 1000;
    for (let i = 0; i < 5001; i++) rateLimits.set(`10.0.${i}|read`, { count: 1, resetAt: past });
    rateLimits.set('10.9.9.9|read', { count: 1, resetAt: Date.now() + 60000 });
    assert.equal((await fetch(`${base}/api/jobs`)).status, 200);
    assert.equal(rateLimits.size, 2);
    assert.ok(rateLimits.has('10.9.9.9|read'));
});

test('overpass cache stays at 500 entries, dropping the oldest', async t => {
    const base = await withServer(t);
    const request = globalThis.fetch;
    t.mock.method(globalThis, 'fetch', async () => Response.json({ elements: [] }));
    overpassCache.clear();
    for (let i = 0; i < 500; i++) overpassCache.set(`old${i}`, { data: [], timestamp: Date.now() });
    const res = await request(`${base}/api/resources?lat=1.5&lng=2.5`);
    assert.equal(res.status, 200);
    assert.equal(overpassCache.size, 500);
    assert.ok(!overpassCache.has('old0'));
    assert.ok(overpassCache.has('1.5,2.5,8000'));
    assert.equal(globalThis.fetch.mock.callCount(), 1);
    overpassCache.clear();
});
