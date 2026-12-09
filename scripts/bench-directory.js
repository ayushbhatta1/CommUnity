// Single-client localhost benchmark. No upstream provider calls are made.
const path = require('node:path');
const {performance} = require('node:perf_hooks');
process.env.RATE_LIMIT_READ = '1000';
const {app} = require(path.resolve(process.argv[2] || '.', 'server.js'));
async function run() {
    const server = await new Promise(resolve => {
        const instance = app.listen(0,'127.0.0.1',() => resolve(instance));
    });
    try {
        const samples = [];
        const url = 'http://127.0.0.1:' + server.address().port + '/api/resources';
        for (let i = 0; i < 110; i++) {
            const start = performance.now();
            const response = await fetch(url);
            if (!response.ok) throw new Error('Directory returned ' + response.status);
            await response.json();
            if (i >= 10) samples.push(performance.now() - start);
        }
        samples.sort((a,b) => a-b);
        console.log('Sample directory latency: p50=' + samples[49].toFixed(2) + 'ms, p95=' + samples[94].toFixed(2) + 'ms (100 requests)');
    } finally { server.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
