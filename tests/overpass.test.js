// Overpass flood protection: concurrency cap, shared in-flight requests, per-IP located limit.
const test = require('node:test');
const assert = require('node:assert');
const { app, resetRateLimits } = require('../server');

const realFetch = globalThis.fetch;
let upstream = []; // pending { resolve } per Overpass call

globalThis.fetch = (url, opts) => {
    if (String(url).startsWith('https://overpass-api.de/')) {
        return new Promise(resolve => {
            upstream.push({ resolve: () => resolve({ ok: true, json: async () => ({ elements: [] }) }) });
        });
    }
    return realFetch(url, opts);
};

function listen() {
    return new Promise(resolve => {
        const server = app.listen(0, () => resolve(server));
    });
}

async function until(cond) {
    for (let i = 0; i < 200 && !cond(); i++) await new Promise(r => setTimeout(r, 5));
    assert.ok(cond(), 'condition not reached');
}

test('identical in-flight searches share one upstream request', async () => {
    resetRateLimits();
    upstream = [];
    const server = await listen();
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        const reqs = ['10.001', '10.002', '9.999'].map(lat => realFetch(`${base}/api/resources?lat=${lat}&lng=20`));
        await until(() => upstream.length >= 1);
        await new Promise(r => setTimeout(r, 50));
        assert.strictEqual(upstream.length, 1);
        upstream[0].resolve();
        for (const res of await Promise.all(reqs)) assert.strictEqual(res.status, 200);
    } finally {
        server.close();
        resetRateLimits();
    }
});

test('a fifth concurrent upstream search gets 503 with Retry-After', async () => {
    resetRateLimits();
    upstream = [];
    const server = await listen();
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        const reqs = [1, 2, 3, 4].map(n => realFetch(`${base}/api/resources?lat=${30 + n}&lng=40`));
        await until(() => upstream.length === 4);
        const busy = await realFetch(`${base}/api/resources?lat=35&lng=40`);
        assert.strictEqual(busy.status, 503);
        assert.ok(Number(busy.headers.get('retry-after')) > 0);
        upstream.forEach(u => u.resolve());
        for (const res of await Promise.all(reqs)) assert.strictEqual(res.status, 200);
        // A slot is free again
        const next = realFetch(`${base}/api/resources?lat=36&lng=40`);
        await until(() => upstream.length === 5);
        upstream[4].resolve();
        assert.strictEqual((await next).status, 200);
    } finally {
        server.close();
        resetRateLimits();
    }
});

test('located searches that miss the cache are limited to 30 per minute per IP', async () => {
    resetRateLimits();
    upstream = [];
    const server = await listen();
    const base = `http://127.0.0.1:${server.address().port}`;
    const located = async (lat) => {
        const pending = realFetch(`${base}/api/resources?lat=${lat}&lng=60`);
        const before = upstream.length;
        await until(() => upstream.length > before);
        upstream[upstream.length - 1].resolve();
        return pending;
    };
    try {
        for (let i = 0; i < 30; i++) {
            const res = await located(60 + i / 10);
            assert.strictEqual(res.status, 200, `request ${i + 1}`);
        }
        const res = await realFetch(`${base}/api/resources?lat=70&lng=60`);
        assert.strictEqual(res.status, 429);
        assert.ok(Number(res.headers.get('retry-after')) > 0);
        assert.strictEqual(upstream.length, 30);
        // Unlocated previews are not affected
        assert.strictEqual((await realFetch(`${base}/api/resources`)).status, 200);
    } finally {
        server.close();
        resetRateLimits();
    }
});

test('cached located searches do not use the located budget', async () => {
    resetRateLimits();
    upstream = [];
    const server = await listen();
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        const first = realFetch(`${base}/api/resources?lat=-20&lng=-20&radius=8000`);
        await until(() => upstream.length === 1);
        upstream[0].resolve();
        assert.strictEqual((await first).status, 200);
        for (let i = 0; i < 40; i++) {
            const res = await realFetch(`${base}/api/resources?lat=-20&lng=-20&radius=8000&type=food`);
            assert.strictEqual(res.status, 200, `cached request ${i + 1}`);
        }
        assert.strictEqual(upstream.length, 1);
    } finally {
        server.close();
        resetRateLimits();
    }
});
