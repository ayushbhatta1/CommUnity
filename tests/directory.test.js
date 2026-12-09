const test = require('node:test');
const assert = require('node:assert/strict');
const { app, classifyOsmElement } = require('../server');

test('housing and food require service-specific map tags', () => {
    assert.equal(classifyOsmElement({ amenity: 'shelter', shelter_type: 'public_transport' }), null);
    assert.equal(classifyOsmElement({ amenity: 'social_facility' }), null);
    assert.equal(classifyOsmElement({ social_facility: 'shelter' }), 'housing');
});

test('the directory distinguishes sample, live, incomplete, unavailable and empty data', async t => {
    const request = global.fetch;
    const server = await new Promise(resolve => {
        const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
    });
    t.after(() => new Promise(resolve => server.close(resolve)));
    const url = `http://127.0.0.1:${server.address().port}/api/resources`;
    let upstream = Response.json({ elements: [{
        type: 'node', id: 12, lat: 0, lon: 0,
        tags: { name: 'Test pantry', social_facility: 'food_bank' }
    }] });
    t.mock.method(global, 'fetch', async () => upstream.clone());

    const sample = await request(url);
    assert.equal(sample.headers.get('X-Resource-Source'), 'sample');
    assert.ok((await sample.json()).length);
    const live = await request(url + '?lat=0&lng=0');
    assert.equal(live.headers.get('X-Resource-Source'), 'openstreetmap');
    assert.deepEqual((await live.json()).map(r => r.name), ['Test pantry']);

    upstream = Response.json({ remark: 'timeout', elements: [] });
    assert.equal((await request(url + '?lat=1&lng=1')).status, 503);
    upstream = new Response(null, { status: 429 });
    assert.equal((await request(url + '?lat=2&lng=2')).status, 503);
    upstream = Response.json({ elements: [] });
    const empty = await request(url + '?lat=3&lng=3');
    assert.equal(empty.status, 200);
    assert.deepEqual(await empty.json(), []);
    assert.equal((await request(url + '?lat=&lng=0')).status, 400);
});
