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
            assert.strictEqual(res.status, 401, `request ${i + 1}`);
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

test('every service worker precache path is served', async () => {
    resetRateLimits();
    const server = await listen();
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        const src = require('fs').readFileSync(require('path').join(__dirname, '../sw.js'), 'utf8');
        const list = src.match(/ASSETS_TO_CACHE = \[([\s\S]*?)\]/)[1].match(/'[^']+'/g).map(s => s.slice(1, -1));
        assert.ok(list.length > 5);
        for (const p of list) {
            const res = await fetch(base + p);
            assert.strictEqual(res.status, 200, p);
        }
    } finally {
        server.close();
        resetRateLimits();
    }
});

test('CSP allows only the pinned Leaflet files from unpkg', async () => {
    resetRateLimits();
    const server = await listen();
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        const csp = (await fetch(base + '/')).headers.get('content-security-policy');
        const directive = name => csp.split(';').map(d => d.trim()).find(d => d.startsWith(name + ' '));
        assert.strictEqual(directive('script-src'), "script-src 'self' https://unpkg.com/leaflet@1.9.4/dist/leaflet.js");
        assert.strictEqual(directive('style-src'), "style-src 'self' 'unsafe-inline' https://unpkg.com/leaflet@1.9.4/dist/leaflet.css");
    } finally {
        server.close();
        resetRateLimits();
    }
});

test('escapeHTML coerces non-strings before escaping', () => {
    const { escapeHTML } = require('../js/utils');
    assert.strictEqual(escapeHTML(null), '');
    assert.strictEqual(escapeHTML(undefined), '');
    assert.strictEqual(escapeHTML(42), '42');
    assert.strictEqual(escapeHTML(['<b>', 'x']), '&lt;b&gt;,x');
    assert.strictEqual(escapeHTML({ toString: () => '<img onerror=x>' }), '&lt;img onerror=x&gt;');
    assert.strictEqual(escapeHTML(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&#039;&amp;&#039;&lt;/a&gt;');
});

test('server-side data files are not served', async () => {
    const server = await listen();
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        const res = await fetch(`${base}/data/mockData.js`);
        assert.strictEqual(res.status, 404);
    } finally {
        server.close();
    }
});
