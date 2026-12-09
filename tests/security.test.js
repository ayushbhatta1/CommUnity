// Security headers, rate limiting and body size limits.
const test = require('node:test');
const assert = require('node:assert');
const { app, resetRateLimits } = require('../server');

function listen() {
    return new Promise(resolve => {
        const server = app.listen(0, () => resolve(server));
    });
}

test('security headers are set on pages and API responses', async () => {
    resetRateLimits();
    const server = await listen();
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        for (const p of ['/', '/api/jobs']) {
            const res = await fetch(base + p);
            assert.strictEqual(res.status, 200, p);
            assert.strictEqual(res.headers.get('x-content-type-options'), 'nosniff', p);
            assert.strictEqual(res.headers.get('x-frame-options'), 'DENY', p);
            assert.strictEqual(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin', p);
            assert.ok(res.headers.get('permissions-policy').includes('geolocation=(self)'), p);
            const csp = res.headers.get('content-security-policy');
            assert.ok(csp && csp.includes("default-src 'self'") && csp.includes("frame-ancestors 'none'"), p);
            assert.strictEqual(res.headers.get('x-powered-by'), null, p);
        }
    } finally {
        server.close();
        resetRateLimits();
    }
});

test('21st POST within a minute is rate limited', async () => {
    resetRateLimits();
    const server = await listen();
    const base = `http://127.0.0.1:${server.address().port}`;
    const post = () => fetch(`${base}/api/posts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ author: 'a', content: 'hello' })
    });
    try {
        for (let i = 0; i < 20; i++) {
            const res = await post();
            assert.strictEqual(res.status, 201, `request ${i + 1}`);
        }
        const res = await post();
        assert.strictEqual(res.status, 429);
        assert.ok(Number(res.headers.get('retry-after')) > 0);
        assert.match((await res.json()).error, /Too many requests/);
    } finally {
        server.close();
        resetRateLimits();
    }
});

test('oversized JSON body is rejected with 413', async () => {
    resetRateLimits();
    const server = await listen();
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        const res = await fetch(`${base}/api/posts`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ author: 'a', content: 'x'.repeat(25 * 1024) })
        });
        assert.strictEqual(res.status, 413);
        assert.deepStrictEqual(await res.json(), { error: 'Request body too large' });
    } finally {
        server.close();
        resetRateLimits();
    }
});

test('profile is client-only: no shared server profile route', async () => {
    resetRateLimits();
    const server = await listen();
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        let res = await fetch(`${base}/api/user/profile`);
        assert.strictEqual(res.status, 404);
        res = await fetch(`${base}/api/user/profile`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: 'x' })
        });
        assert.strictEqual(res.status, 404);
        const src = require('fs').readFileSync(require('path').join(__dirname, '../js/profile.js'), 'utf8');
        assert.ok(!src.includes('/api/user'));
        assert.ok(src.includes("'community-profile'"));
    } finally {
        server.close();
        resetRateLimits();
    }
});

test('posts and messages ignore client identity and ids', async () => {
    resetRateLimits();
    const server = await listen();
    const base = `http://127.0.0.1:${server.address().port}`;
    const post = (path, body) => fetch(base + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });
    try {
        let res = await post('/api/messages', { id: '1', userId: '1', userName: '  Ann  ', content: 'hi' });
        assert.strictEqual(res.status, 201);
        let body = await res.json();
        assert.strictEqual(body.userName, 'Ann');
        assert.strictEqual(body.userId, undefined);
        assert.notStrictEqual(body.id, '1');
        const first = body.id;

        res = await post('/api/messages', { content: 'hi again' });
        body = await res.json();
        assert.strictEqual(body.userName, 'Guest');
        assert.notStrictEqual(body.id, first);

        res = await post('/api/messages', { userName: 'x'.repeat(41), content: 'hi' });
        assert.strictEqual(res.status, 400);
        res = await post('/api/messages', { userName: { a: 1 }, content: 'hi' });
        assert.strictEqual(res.status, 400);

        res = await post('/api/posts', { id: 'p1', author: '', content: 'post' });
        assert.strictEqual(res.status, 201);
        body = await res.json();
        assert.strictEqual(body.author, 'Guest');
        assert.notStrictEqual(body.id, 'p1');
        res = await post('/api/posts', { author: 'y'.repeat(41), content: 'post' });
        assert.strictEqual(res.status, 400);
    } finally {
        server.close();
        resetRateLimits();
    }
});
