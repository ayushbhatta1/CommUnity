// Security checklist regressions: sessions, private routes, CSRF, XSS, rate limits, static paths, service worker.
// All handles, passwords and text are SYNTHETIC test values.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const vm = require('node:vm');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { randomUUID } = require('node:crypto');
const { app, resetRateLimits } = require('../server');

const XSS = '<img src=x onerror=alert(1)>';

async function start() {
    resetRateLimits();
    const server = await new Promise(resolve => {
        const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const port = server.address().port;
    const base = `http://127.0.0.1:${port}/api`;
    const request = (path, method = 'GET', body, cookie = '', headers = {}) => fetch(base + path, {
        method,
        headers: { 'Content-Type': 'application/json', Cookie: cookie, ...headers },
        body: body === undefined ? undefined : JSON.stringify(body)
    });
    // Raw request so the path and Host header are sent exactly as written
    const raw = (path, { method = 'GET', headers = {}, body } = {}) => new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port, path, method, headers }, res => {
            let text = '';
            res.on('data', d => { text += d; });
            res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
        });
        req.on('error', reject);
        req.end(body);
    });
    return { port, request, raw, close: () => new Promise(r => { server.close(r); resetRateLimits(); }) };
}

const cookieOf = res => res.headers.get('set-cookie').split(';')[0];

async function register(api, handle, password) {
    const res = await api.request('/session/register', 'POST', { handle, password });
    assert.equal(res.status, 201, handle);
    return cookieOf(res);
}

test('session cookie is Secure for a non-localhost host and rotates on login', async t => {
    const api = await start();
    t.after(api.close);
    const password = randomUUID();
    const body = JSON.stringify({ handle: 'synthetic_secure', password });
    const remote = await api.raw('/api/session/register', {
        method: 'POST',
        headers: { Host: 'community.example', 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
        body
    });
    assert.equal(remote.status, 201);
    const setCookie = remote.headers['set-cookie'][0];
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Strict/);
    assert.match(setCookie, /Secure/);

    const local = await api.request('/session/register', 'POST', { handle: 'synthetic_local', password });
    assert.doesNotMatch(local.headers.get('set-cookie'), /Secure/, 'plain-HTTP localhost dev keeps working');

    const before = cookieOf(local);
    const login = await api.request('/session/login', 'POST', { handle: 'synthetic_local', password }, before);
    const after = cookieOf(login);
    assert.notEqual(after, before, 'login issues a new session id');
    assert.equal((await (await api.request('/session', 'GET', undefined, before)).json()).member, null, 'old session is gone');
    assert.equal((await (await api.request('/session', 'GET', undefined, after)).json()).member.handle, 'synthetic_local');
    assert.equal((await api.request('/session/logout', 'POST', {}, after)).status, 204);
    assert.equal((await (await api.request('/session', 'GET', undefined, after)).json()).member, null, 'logout is server-side');
});

test('members cannot read or change another member\'s inbox, profile or posts', async t => {
    const api = await start();
    t.after(api.close);
    const password = randomUUID();
    const ann = await register(api, 'syn_ann', password);
    const bob = await register(api, 'syn_bob', password);
    const cam = await register(api, 'syn_cam', password);
    const forged = 'community=' + 'a'.repeat(64);

    assert.equal((await api.request('/messages', 'POST', { recipient: 'syn_cam', content: 'private to cam' }, ann)).status, 201);
    const annPost = await (await api.request('/posts', 'POST', { content: 'ann post' }, ann)).json();

    // Logged-out and forged sessions are refused on every private route
    for (const cookie of ['', forged]) {
        assert.equal((await api.request('/messages', 'GET', undefined, cookie)).status, 401);
        assert.equal((await api.request('/messages?before=999999', 'GET', undefined, cookie)).status, 401);
        assert.equal((await api.request('/messages', 'POST', { recipient: 'syn_ann', content: 'x' }, cookie)).status, 401);
        assert.equal((await api.request('/posts', 'POST', { content: 'x' }, cookie)).status, 401);
        assert.equal((await api.request('/user/profile', 'PUT', { name: 'x' }, cookie)).status, 401);
    }

    // Bob is not a participant in ann -> cam
    assert.deepEqual(await (await api.request('/messages', 'GET', undefined, bob)).json(), []);
    assert.deepEqual(await (await api.request('/messages?before=999999&limit=200', 'GET', undefined, bob)).json(), []);

    // Bob cannot send as ann or rename ann
    const spoof = await (await api.request('/messages', 'POST', { sender: 'syn_ann', recipient: 'syn_cam', content: 'hi' }, bob)).json();
    assert.equal(spoof.sender, 'syn_bob');
    assert.equal((await api.request('/user/profile', 'PUT', { name: 'Bob', handle: 'syn_ann' }, bob)).status, 200);
    const camInbox = await (await api.request('/messages', 'GET', undefined, cam)).json();
    assert.deepEqual(camInbox.map(m => m.sender), ['syn_ann', 'syn_bob']);
    assert.equal(camInbox[0].userName, 'syn_ann', 'ann\'s display name is unchanged');

    // There are no edit/delete routes for posts; attempts change nothing
    for (const [path, method] of [['/posts', 'PUT'], ['/posts', 'DELETE'], [`/posts/${annPost.id}`, 'PUT'], [`/posts/${annPost.id}`, 'DELETE']]) {
        const status = (await api.request(path, method, { content: 'hijack' }, bob)).status;
        assert.ok(status === 404 || status === 405, `${method} ${path} -> ${status}`);
    }
    const posts = await (await api.request('/posts')).json();
    assert.deepEqual(posts.map(p => [p.content, p.handle]), [['ann post', 'syn_ann']]);
});

test('state-changing routes reject cross-site requests and non-JSON bodies', async t => {
    const api = await start();
    t.after(api.close);
    const ann = await register(api, 'syn_csrf', randomUUID());
    const routes = [['/posts', 'POST', { content: 'x' }], ['/messages', 'POST', { recipient: 'syn_csrf', content: 'x' }],
        ['/user/profile', 'PUT', { name: 'x' }], ['/session/logout', 'POST', {}]];
    for (const [path, method, body] of routes) {
        assert.equal((await api.request(path, method, body, ann, { 'Sec-Fetch-Site': 'cross-site' })).status, 403, path);
        assert.equal((await api.request(path, method, body, ann, { Origin: 'https://evil.example' })).status, 403, path);
        assert.equal((await api.request(path, method, body, ann, { 'Content-Type': 'text/plain' })).status, 415, path);
    }
    assert.equal((await (await api.request('/session', 'GET', undefined, ann)).json()).member.handle, 'syn_csrf');
});

test('login and signup are rate limited per client', async t => {
    const api = await start();
    t.after(api.close);
    for (const path of ['/session/login', '/session/register']) {
        resetRateLimits();
        let res;
        for (let i = 0; i < 21; i++) res = await api.request(path, 'POST', { handle: 'x', password: 'short' });
        assert.equal(res.status, 429, path);
        assert.ok(Number(res.headers.get('retry-after')) > 0);
    }
});

test('API errors are JSON without stack traces', async t => {
    const api = await start();
    t.after(api.close);
    const bad = await api.raw('/api/posts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad' });
    assert.equal(bad.status, 400);
    assert.deepEqual(JSON.parse(bad.text), { error: 'Bad request' });
    assert.doesNotMatch(bad.text, /at |node_modules|SyntaxError/);
});

test('static serving cannot escape the web root', async t => {
    const api = await start();
    t.after(api.close);
    const paths = ['/../server.js', '/%2e%2e/server.js', '/..%2fserver.js', '/js/../server.js', '/js/..%2fserver.js',
        '/js/%2e%2e%2fserver.js', '/css/..%5cserver.js', '/assets/%2e%2e/members.js', '/js/%252e%252e/server.js',
        '/pages/..%2fmembers.js', '/server.js', '/members.js', '/package.json', '/var/community.sqlite'];
    for (const p of paths) {
        const res = await api.raw(p);
        assert.equal(res.status, 404, p);
        assert.doesNotMatch(res.text, /require\(/, p);
    }
});

test('posts render user text escaped', () => {
    const container = { innerHTML: '', setAttribute() {} };
    const element = () => ({ addEventListener() {}, setAttribute() {}, textContent: '' });
    const document = {
        querySelector: element, querySelectorAll: () => [], createElement: element, addEventListener() {},
        getElementById: id => (id === 'posts-list' ? container : element())
    };
    const context = vm.createContext({ document, window: { addEventListener() {} }, navigator: {}, localStorage: { getItem: () => null }, console });
    for (const file of ['utils.js', 'app.js']) vm.runInContext(readFileSync(join(__dirname, '..', 'js', file), 'utf8'), context);
    context.displayPosts([{ author: XSS, handle: XSS, content: XSS, date: '2026-01-01T00:00:00Z' }]);
    assert.ok(container.innerHTML.includes('&lt;img src=x onerror=alert(1)&gt;'));
    assert.ok(!container.innerHTML.includes('<img'));
    // The inbox builds message elements with textContent only
    assert.doesNotMatch(readFileSync(join(__dirname, '..', 'js', 'chat.js'), 'utf8'), /innerHTML|insertAdjacentHTML|outerHTML/);
});

test('service worker never handles /api requests', () => {
    const listeners = {};
    const self = { addEventListener: (type, fn) => { listeners[type] = fn; }, location: { origin: 'https://community.example' }, skipWaiting() {} };
    vm.runInContext(readFileSync(join(__dirname, '..', 'sw.js'), 'utf8'), vm.createContext({ self, caches: {}, console, URL }));
    const handled = (url, method = 'GET') => {
        let responded = false;
        listeners.fetch({ request: { url, method, mode: 'cors' }, respondWith: () => { responded = true; } });
        return responded;
    };
    for (const p of ['/api/messages', '/api/session', '/api/posts?limit=20', '/api/user/profile']) {
        assert.equal(handled('https://community.example' + p), false, p);
    }
    assert.equal(handled('https://community.example/js/app.js', 'POST'), false);
});
