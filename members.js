const express = require('express');
const { DatabaseSync } = require('node:sqlite');
const { createHash, randomBytes, scrypt, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');
const { mkdirSync, openSync, closeSync } = require('node:fs');
const path = require('node:path');

const derive = promisify(scrypt);
const ttl = 7 * 24 * 3600 * 1000;
const hash = value => createHash('sha256').update(value).digest('hex');
const handleOf = value => typeof value === 'string' ? value.trim().toLowerCase() : '';
const sessionCookie = process.env.NODE_ENV === 'production' ? '__Host-community' : 'community';
const cookieOptions = { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', path: '/' };
// Secure everywhere except plain-HTTP local development, so a deploy without NODE_ENV=production still gets it
const localHost = host => ['localhost', '127.0.0.1', '[::1]', '::1'].includes(host);
const cookieOptionsFor = req => ({ ...cookieOptions, secure: cookieOptions.secure || !localHost(req.hostname) });

function memberRoutes(filename) {
    if (filename !== ':memory:') {
        mkdirSync(path.dirname(filename), { recursive: true, mode: 0o700 });
        closeSync(openSync(filename, 'a', 0o600));
    }
    const db = new DatabaseSync(filename);
    db.exec(`
        PRAGMA journal_mode=WAL;
        PRAGMA foreign_keys=ON;
        PRAGMA busy_timeout=3000;
        CREATE TABLE IF NOT EXISTS members (
            id INTEGER PRIMARY KEY, handle TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
            salt TEXT NOT NULL, digest TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS sessions (
            token TEXT PRIMARY KEY, member INTEGER NOT NULL REFERENCES members(id), expires INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires);
        CREATE TABLE IF NOT EXISTS posts (
            id INTEGER PRIMARY KEY AUTOINCREMENT, member INTEGER NOT NULL REFERENCES members(id),
            content TEXT NOT NULL, date TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT, sender INTEGER NOT NULL REFERENCES members(id),
            recipient INTEGER NOT NULL REFERENCES members(id), content TEXT NOT NULL, timestamp TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS post_writer ON posts(member,date);
        CREATE INDEX IF NOT EXISTS message_writer ON messages(sender,timestamp);
        CREATE INDEX IF NOT EXISTS inbox ON messages(recipient,id);
        CREATE INDEX IF NOT EXISTS outbox ON messages(sender,id);
    `);
    const router = express.Router();
    const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
    const publicMember = member => ({ name: member.name, handle: member.handle });
    let hashing = 0;
    const dummySalt = randomBytes(16).toString('hex');
    function tokenFor(req) {
        const match = (req.headers.cookie || '').split(';').map(x => x.trim())
            .find(part => part.startsWith(sessionCookie + '='));
        const token = match && match.slice(sessionCookie.length + 1);
        return token && /^[a-f0-9]{64}$/.test(token) ? hash(token) : null;
    }
    router.use((req, res, next) => {
        const allowed = new Set();
        for (const layer of router.stack) {
            if (layer.route && layer.regexp.test(req.path)) {
                for (const method of Object.keys(layer.route.methods)) allowed.add(method.toUpperCase());
            }
        }
        if (!allowed.size) return next('router');
        if (allowed.has('GET')) allowed.add('HEAD');
        if (!allowed.has(req.method)) {
            return res.set('Allow', [...allowed].join(', ')).status(405).json({ error: 'Method not allowed' });
        }
        res.set('Cache-Control', 'no-store');
        if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
            if (req.get('Sec-Fetch-Site') === 'cross-site') return res.sendStatus(403);
            if (!req.is('application/json')) return res.status(415).json({ error: 'Content-Type must be application/json' });
            const origin = req.get('Origin');
            if (origin && origin !== (process.env.COMMUNITY_ORIGIN || req.protocol + '://' + req.get('Host'))) {
                return res.sendStatus(403);
            }
        }
        const token = tokenFor(req);
        if (token) req.member = db.prepare('SELECT m.id,m.handle,m.name FROM sessions s JOIN members m ON m.id=s.member WHERE s.token=? AND s.expires>?').get(token, Date.now());
        next();
    });

    function signedIn(req, res, next) {
        if (!req.member) return res.status(401).json({ error: 'Sign in to use your account.' });
        next();
    }
    router.get('/session', (req, res) => res.json({ member: req.member ? publicMember(req.member) : null }));
    router.post(['/session/register','/session/login'], wrap(async (req, res) => {
        const registration = req.path.endsWith('/register');
        const handle = handleOf(req.body.handle);
        const password = req.body.password;
        if (!/^[a-z0-9_]{3,32}$/.test(handle) || typeof password !== 'string' ||
                password.length < 12 || password.length > 128) {
            return res.status(400).json({ error: 'Use a 3–32 character handle and a 12–128 character password.' });
        }
        if (hashing >= 2) return res.status(429).set('Retry-After','2').json({ error: 'Please retry shortly.' });
        const member = db.prepare('SELECT * FROM members WHERE handle=?').get(handle);
        const salt = registration ? randomBytes(16).toString('hex') : member?.salt || dummySalt;
        hashing++;
        let digest;
        try {
            digest = await derive(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });
        } finally { hashing--; }
        let id = member?.id;
        if (registration) {
            const result = db.prepare('INSERT INTO members(handle,name,salt,digest) VALUES(?,?,?,?) ON CONFLICT(handle) DO NOTHING')
                .run(handle, handle, salt, digest.toString('hex'));
            if (!result.changes) return res.status(409).json({ error: 'That handle is unavailable.' });
            id = Number(result.lastInsertRowid);
        } else if (!member || !timingSafeEqual(digest, Buffer.from(member.digest, 'hex'))) {
            return res.status(401).json({ error: 'Handle or password is incorrect.' });
        }
        const token = randomBytes(32).toString('hex');
        db.prepare('DELETE FROM sessions WHERE expires<=? OR token=?').run(Date.now(), tokenFor(req));
        db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(hash(token), id, Date.now() + ttl);
        res.cookie(sessionCookie, token, { ...cookieOptionsFor(req), maxAge: ttl });
        res.status(registration ? 201 : 200).json({ member: { handle, name: registration ? handle : member.name } });
    }));
    router.post('/session/logout', (req,res) => {
        db.prepare('DELETE FROM sessions WHERE token=?').run(tokenFor(req));
        res.clearCookie(sessionCookie,cookieOptionsFor(req)).sendStatus(204);
    });
    router.put('/user/profile', signedIn, (req,res) => {
        const name = typeof req.body.name === 'string' && req.body.name.trim();
        if (!name || name.length > 40) return res.status(400).json({ error: 'Choose a display name of up to 40 characters.' });
        db.prepare('UPDATE members SET name=? WHERE id=?').run(name,req.member.id);
        res.json({ name, handle: req.member.handle });
    });
    function page(req,res,next) {
        const before = req.query.before === undefined ? Number.MAX_SAFE_INTEGER : Number(req.query.before);
        if (!Number.isSafeInteger(before) || before < 1) return res.status(400).json({error:'Invalid page cursor.'});
        const limit = Number(req.query.limit);
        req.page = { before, limit: Number.isInteger(limit) && limit > 0 ? Math.min(limit,200) : 50 };
        next();
    }
    function content(req,res,next) {
        const value = typeof req.body.content === 'string' && req.body.content.trim();
        if (!value || value.length > 2000) return res.status(400).json({ error: 'Enter 1–2000 characters.' });
        req.content = value;
        next();
    }
    function writeBudget(req,res,next) {
        const since = new Date(Date.now() - 60000).toISOString();
        const written = db.prepare(`SELECT
            (SELECT count(*) FROM posts WHERE member=? AND date>=?) +
            (SELECT count(*) FROM messages WHERE sender=? AND timestamp>=?) AS total`)
            .get(req.member.id,since,req.member.id,since);
        if (written.total >= 20) return res.status(429).set('Retry-After','60').json({error:'Member posting limit reached. Try again in a minute.'});
        next();
    }
    router.get('/posts', page, (req,res) => {
        const rows = db.prepare('SELECT p.id,p.content,p.date,m.name author,m.handle FROM posts p JOIN members m ON m.id=p.member WHERE p.id<? ORDER BY p.id DESC LIMIT ?')
            .all(req.page.before, req.page.limit);
        res.json(rows);
    });
    router.post('/posts', signedIn, content, writeBudget, (req,res) => {
        const date = new Date().toISOString();
        const { lastInsertRowid } = db.prepare('INSERT INTO posts(member,content,date) VALUES(?,?,?)').run(req.member.id,req.content,date);
        res.status(201).json({id:Number(lastInsertRowid),content:req.content,date,author:req.member.name,handle:req.member.handle});
    });
    router.get('/messages', signedIn, page, (req,res) => {
        const sql = `SELECT x.id,x.content,x.timestamp,s.handle sender,r.handle recipient,s.name userName
            FROM messages x JOIN members s ON s.id=x.sender JOIN members r ON r.id=x.recipient
            WHERE (x.sender=? OR x.recipient=?) AND x.id<? ORDER BY x.id DESC LIMIT ?`;
        res.json(db.prepare(sql).all(req.member.id,req.member.id,req.page.before,req.page.limit).reverse());
    });
    router.post('/messages', signedIn, content, writeBudget, (req,res) => {
        const handle = handleOf(req.body.recipient);
        const recipient = db.prepare('SELECT id FROM members WHERE handle=?').get(handle);
        if (!recipient) return res.status(400).json({error:'Enter an existing recipient handle.'});
        const timestamp = new Date().toISOString();
        const {lastInsertRowid} = db.prepare('INSERT INTO messages(sender,recipient,content,timestamp) VALUES(?,?,?,?)')
            .run(req.member.id,recipient.id,req.content,timestamp);
        res.status(201).json({id:Number(lastInsertRowid),userName:req.member.name,sender:req.member.handle,recipient:handle,content:req.content,timestamp});
    });
    return router;
}
module.exports = { memberRoutes };
