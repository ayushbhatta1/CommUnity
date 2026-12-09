const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const {mkdtempSync,rmSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const {randomUUID} = require('node:crypto');
const {memberRoutes} = require('../members');

async function serve(file) {
    const app = express();
    app.use(express.json());
    app.use('/api',memberRoutes(file));
    const server = await new Promise(resolve => {
        const host = app.listen(0,'127.0.0.1',() => resolve(host));
    });
    const base = 'http://127.0.0.1:' + server.address().port + '/api';
    return {
        request: (path,method='GET',body,cookie='',headers={}) => fetch(base+path,{
            method,headers:{'Content-Type':'application/json',Cookie:cookie,...headers},body:JSON.stringify(body)
        }),
        close: () => new Promise(resolve => server.close(resolve))
    };
}

test('accounts persist; posts inherit identity and inboxes isolate participants across restarts',async t => {
    const dir = mkdtempSync(join(tmpdir(),'community-test-'));
    const file=join(dir,'directory.sqlite');
    let api = await serve(file);
    t.after(async () => { await api.close(); rmSync(dir,{recursive:true,force:true}); });
    const password=randomUUID();
    async function register(handle) {
        const res=await api.request('/session/register','POST',{handle,password});
        assert.equal(res.status,201);
        assert.match(res.headers.get('set-cookie'),/HttpOnly/);
        assert.match(res.headers.get('set-cookie'),/SameSite=Strict/);
        return res.headers.get('set-cookie').split(';')[0];
    }
    const ann=await register('ann'),bob=await register('bob'),cam=await register('cam');
    assert.equal((await api.request('/session/login','POST',{handle:'ann',password:randomUUID()})).status,401);
    assert.equal((await api.request('/posts','POST',{content:'test'})).status,401);
    assert.equal((await api.request('/user/profile','PUT',{name:'Ann'},ann)).status,200);
    assert.equal((await api.request('/posts','POST',{content:' '},ann)).status,400);
    assert.equal((await api.request('/posts','POST',{content:'x'.repeat(2001)},ann)).status,400);
    assert.equal((await api.request('/posts','POST',{content:'not from site'},ann,{Origin:'https://another.example'})).status,403);
    const created = await (await api.request('/posts','POST',{author:'Other',content:'Update'},ann)).json();
    assert.equal(created.author,'Ann');
    assert.equal(created.handle,'ann');
    await api.request('/posts','POST',{content:'Second'},ann);
    const page=await (await api.request('/posts?limit=1')).json();
    assert.equal(page[0].content,'Second');
    assert.deepEqual(await (await api.request('/posts?before='+page[0].id)).json(),[created]);
    assert.equal((await api.request('/messages','POST',{content:'Hello',recipient:'bob'},ann)).status,201);
    assert.equal((await api.request('/messages')).status,401);
    assert.equal((await (await api.request('/messages','GET',undefined,bob)).json())[0].sender,'ann');
    assert.deepEqual(await (await api.request('/messages','GET',undefined,cam)).json(),[]);
    await api.close();
    api=await serve(file);
    assert.equal((await (await api.request('/session','GET',undefined,bob)).json()).member.handle,'bob');
    assert.equal((await (await api.request('/messages','GET',undefined,ann)).json()).length,1);
    assert.equal((await api.request('/session/logout','POST',{},ann)).status,204);
    assert.equal((await api.request('/messages','GET',undefined,ann)).status,401);
    assert.equal((await api.request('/session/login','POST',{handle:'ann',password})).status,200);
});
