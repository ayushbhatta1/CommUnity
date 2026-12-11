const express = require('express');
const path = require('path');
const dotenv = require('dotenv');
const fs = require('fs');
const crypto = require('crypto');

// Load environment variables
dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

console.log('Starting CommUnity server...');

// Parse JSON request bodies
app.use(express.json({ limit: '20kb' }));
app.disable('x-powered-by');

// Security headers. The CSP lists only what the front end loads: the pinned Leaflet files from unpkg,
// OpenStreetMap tiles, and Nominatim geocoding from the browser.
const CSP = [
    "default-src 'self'",
    "script-src 'self' https://unpkg.com/leaflet@1.9.4/dist/leaflet.js",
    "style-src 'self' https://unpkg.com/leaflet@1.9.4/dist/leaflet.css",
    "img-src 'self' data: https://*.tile.openstreetmap.org https://unpkg.com",
    "connect-src 'self' https://nominatim.openstreetmap.org",
    "font-src 'self' data:",
    "manifest-src 'self'",
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
    "form-action 'self'"
].join('; ');

app.use((req, res, next) => {
    res.set({
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
        'Permissions-Policy': 'camera=(), microphone=(), geolocation=(self)',
        'Content-Security-Policy': CSP
    });
    next();
});

// Fixed-window rate limit for /api: per IP, separate budgets for reads and writes
const RATE_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_READ = Number(process.env.RATE_LIMIT_READ) || 120;
const RATE_LIMIT_WRITE = Number(process.env.RATE_LIMIT_WRITE) || 20;
const rateLimits = new Map(); // "ip|read" -> { count, resetAt }

function resetRateLimits() {
    rateLimits.clear();
}

const RATE_LIMIT_LOCATED = Number(process.env.RATE_LIMIT_LOCATED) || 30;

// Count one request against key; sends 429 and returns true when over the limit
function overLimit(key, limit, res) {
    const now = Date.now();

    if (rateLimits.size > 5000) {
        for (const [k, v] of rateLimits) if (v.resetAt <= now) rateLimits.delete(k);
    }

    let entry = rateLimits.get(key);
    if (!entry || entry.resetAt <= now) {
        entry = { count: 0, resetAt: now + RATE_WINDOW_MS };
        rateLimits.set(key, entry);
    }
    entry.count++;
    if (entry.count > limit) {
        res.set('Retry-After', String(Math.ceil((entry.resetAt - now) / 1000)));
        res.status(429).json({ error: 'Too many requests. Please wait a minute and try again.' });
        return true;
    }
    return false;
}

app.use('/api', (req, res, next) => {
    const write = req.method === 'POST' || req.method === 'PUT';
    const limit = write ? RATE_LIMIT_WRITE : RATE_LIMIT_READ;
    if (overLimit(`${req.ip}|${write ? 'write' : 'read'}`, limit, res)) return;
    next();
});

// Logging middleware
app.use((req, res, next) => {
    console.log(`${new Date().toISOString()} - ${req.method} ${req.path}`);
    next();
});

// --- Overpass API (OpenStreetMap) ---
const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';

// Map OSM tags to our resource types
function classifyOsmElement(tags) {
    if (tags.social_facility === 'food_bank' || tags['social_facility:for'] === 'food' ||
        tags.amenity === 'food_bank') return 'food';
    if (tags.social_facility === 'shelter' ||
        tags.social_facility === 'housing') return 'housing';
    if (tags.amenity === 'clinic' || tags.amenity === 'hospital' ||
        tags.healthcare === 'centre' || tags.healthcare === 'community_health_centre') return 'healthcare';
    if (tags.office === 'employment_agency' || tags.amenity === 'training') return 'employment';
    if (tags.shop === 'charity' || tags.shop === 'second_hand') return 'clothing';
    return null;
}

function osmToResource(element, userLat, userLng) {
    const tags = element.tags || {};
    const type = classifyOsmElement(tags);
    if (!type) return null;

    const lat = element.lat ?? element.center?.lat;
    const lng = element.lon ?? element.center?.lon;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

    // Calculate distance in miles
    const R = 3959;
    const dLat = (lat - userLat) * Math.PI / 180;
    const dLon = (lng - userLng) * Math.PI / 180;
    const a = Math.sin(dLat/2)**2 + Math.cos(userLat*Math.PI/180) * Math.cos(lat*Math.PI/180) * Math.sin(dLon/2)**2;
    const dist = R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));

    const parts = [tags['addr:housenumber'], tags['addr:street'], tags['addr:city'], tags['addr:state']].filter(Boolean);
    const address = parts.length ? parts.join(' ') : (tags.address || `${lat.toFixed(4)}, ${lng.toFixed(4)}`);

    return {
        id: String(element.id),
        // Node and way ids can collide, so clients key saved places by `${osmType}/${id}`
        osmType: element.type === 'way' ? 'way' : 'node',
        name: tags.name || tags.operator || `${type.charAt(0).toUpperCase() + type.slice(1)} Resource`,
        type,
        description: tags.description || tags['service:description'] || tags.note || `Community ${type} resource`,
        address,
        phone: tags.phone || tags['contact:phone'] || 'Not available',
        hours: tags.opening_hours || 'Hours not available',
        services: buildServices(tags, type),
        distance: `${dist.toFixed(1)} miles`,
        location: { lat, lng }
    };
}

function buildServices(tags, type) {
    const services = [];
    if (tags.cuisine) services.push(...tags.cuisine.split(';').map(s => s.trim()));
    if (tags.healthcare) services.push(tags.healthcare);
    if (tags.social_facility) services.push(tags.social_facility.replace(/_/g, ' '));
    if (tags.shelter_type) services.push(tags.shelter_type.replace(/_/g, ' '));
    if (services.length === 0) {
        const defaults = {
            food: ['Food Assistance'], housing: ['Shelter'], healthcare: ['Health Services'],
            employment: ['Job Services'], clothing: ['Clothing']
        };
        services.push(...(defaults[type] || []));
    }
    return services.map(s => s.charAt(0).toUpperCase() + s.slice(1));
}

// Simple in-memory cache: key → { data, timestamp }
const overpassCache = new Map();
const CACHE_TTL = 10 * 60 * 1000; // 10 minutes
const CACHE_MAX_ENTRIES = 500;
const OVERPASS_TIMEOUT_MS = 30 * 1000;
// At most this many upstream requests at once; identical searches share one request
const OVERPASS_MAX_CONCURRENT = 4;
const overpassInFlight = new Map(); // cacheKey -> promise
let overpassActive = 0;

class OverpassBusyError extends Error {}

// Cache by hundredths of a degree.
function overpassKey(lat, lng, radiusMeters) {
    const rLat = Math.round(lat * 100) / 100;
    const rLng = Math.round(lng * 100) / 100;
    return { rLat, rLng, cacheKey: `${rLat},${rLng},${radiusMeters}` };
}

// Fresh cached elements for this search, or undefined on a cache miss
function cachedOverpass(lat, lng, radiusMeters) {
    const cached = overpassCache.get(overpassKey(lat, lng, radiusMeters).cacheKey);
    return cached && Date.now() - cached.timestamp < CACHE_TTL ? cached.data : undefined;
}

async function queryOverpass(lat, lng, radiusMeters) {
    const { rLat, rLng, cacheKey } = overpassKey(lat, lng, radiusMeters);

    const cached = cachedOverpass(lat, lng, radiusMeters);
    if (cached) return cached;

    const pending = overpassInFlight.get(cacheKey);
    if (pending) return pending;
    if (overpassActive >= OVERPASS_MAX_CONCURRENT) throw new OverpassBusyError('Overpass busy');

    overpassActive++;
    const promise = fetchOverpass(rLat, rLng, radiusMeters, cacheKey).finally(() => {
        overpassActive--;
        overpassInFlight.delete(cacheKey);
    });
    overpassInFlight.set(cacheKey, promise);
    return promise;
}

async function fetchOverpass(rLat, rLng, radiusMeters, cacheKey) {
    const query = `
        [out:json][timeout:25];
        (
            node["social_facility"="food_bank"](around:${radiusMeters},${rLat},${rLng});
            node["social_facility:for"="food"](around:${radiusMeters},${rLat},${rLng});
            node["amenity"="social_facility"](around:${radiusMeters},${rLat},${rLng});
            node["social_facility"="shelter"](around:${radiusMeters},${rLat},${rLng});
            node["social_facility"="housing"](around:${radiusMeters},${rLat},${rLng});
            node["amenity"="clinic"](around:${radiusMeters},${rLat},${rLng});
            node["amenity"="hospital"](around:${radiusMeters},${rLat},${rLng});
            node["healthcare"="centre"](around:${radiusMeters},${rLat},${rLng});
            node["healthcare"="community_health_centre"](around:${radiusMeters},${rLat},${rLng});
            node["office"="employment_agency"](around:${radiusMeters},${rLat},${rLng});
            node["shop"="charity"](around:${radiusMeters},${rLat},${rLng});
            node["shop"="second_hand"](around:${radiusMeters},${rLat},${rLng});
            way["amenity"="hospital"](around:${radiusMeters},${rLat},${rLng});
            way["amenity"="clinic"](around:${radiusMeters},${rLat},${rLng});
        );
        out center body;
    `;

    const response = await fetch(OVERPASS_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `data=${encodeURIComponent(query)}`,
        // Limit upstream latency so the resource finder can offer a retry.
        signal: AbortSignal.timeout(OVERPASS_TIMEOUT_MS)
    });

    if (!response.ok) throw new Error(`Overpass API error: ${response.status}`);
    const data = await response.json();
    if (!Array.isArray(data.elements) || data.remark) throw new Error('Incomplete resource response');
    const elements = data.elements;

    // Keep the cache bounded so a stream of different coordinates can't grow memory forever
    if (overpassCache.size >= CACHE_MAX_ENTRIES) {
        overpassCache.delete(overpassCache.keys().next().value);
    }
    overpassCache.set(cacheKey, { data: elements, timestamp: Date.now() });
    return elements;
}

// --- API Routes ---

// Search radius in metres: default 8 km, never below 500 m or above 32 km
function clampRadius(radius) {
    const r = Number(radius);
    if (!Number.isFinite(r) || r <= 0) return 8000;
    return Math.round(Math.min(Math.max(r, 500), 32000));
}

// Turn "$80,000 - $100,000" or "$25 per hour" into a yearly figure so the two can be compared
function annualSalary(salary) {
    const match = String(salary || '').replace(/,/g, '').match(/\d+(\.\d+)?/);
    if (!match) return 0;
    const value = parseFloat(match[0]);
    return /hour|hr/i.test(salary) ? value * 2080 : value;
}

const MAX_TEXT_LENGTH = 2000;
function tooLong(...values) {
    return values.some(v => typeof v !== 'string' || v.length > MAX_TEXT_LENGTH);
}
const mockData = require('./data/mockData');

// Write routes take JSON only; a text/plain or form body would otherwise read as "content is required"
function requireJson(req, res, next) {
    if (req.is('application/json')) return next();
    res.status(415).json({ error: 'Content-Type must be application/json' });
}

// GET /api/resources
app.get('/api/resources', async (req, res) => {
    const { lat, lng, radius, type } = req.query;

    const latNum = Number(lat);
    const lngNum = Number(lng);
    const hasLocation = typeof lat === 'string' && lat.trim() !== '' &&
        typeof lng === 'string' && lng.trim() !== '' &&
        Number.isFinite(latNum) && Number.isFinite(lngNum) &&
        Math.abs(latNum) <= 90 && Math.abs(lngNum) <= 180;

    if ((lat !== undefined || lng !== undefined) && !hasLocation) {
        return res.status(400).json({ error: 'lat and lng must be valid coordinates' });
    }

    // If location provided, query Overpass for real data
    if (hasLocation) {
        const radiusMeters = clampRadius(radius);
        // Only searches that may reach Overpass count against the located budget; cache hits are free
        if (!cachedOverpass(latNum, lngNum, radiusMeters) &&
            overLimit(`${req.ip}|located`, RATE_LIMIT_LOCATED, res)) return;
        try {
            const elements = await queryOverpass(latNum, lngNum, radiusMeters);
            let results = elements.map(el => osmToResource(el, latNum, lngNum)).filter(Boolean);
            if (type) results = results.filter(r => r.type === type);
            results.sort((a, b) => parseFloat(a.distance) - parseFloat(b.distance));
            return res.set('X-Resource-Source', 'openstreetmap').json(results);
        } catch (err) {
            if (err instanceof OverpassBusyError) res.set('Retry-After', '5');
            return res.status(503).json({ error: 'Live resource listings are temporarily unavailable.' });
        }
    }

    // An unlocated request previews the directory using labelled sample listings.
    let results = [...mockData.resources];
    if (type) results = results.filter(r => r.type === type);
    res.set('X-Resource-Source', 'sample').json(results);
});

// GET /api/jobs
app.get('/api/jobs', (req, res) => {
    let results = [...mockData.jobs];
    if (req.query.type) {
        results = results.filter(j => j.type === req.query.type);
    }
    if (req.query.sort === 'recent') {
        results.sort((a, b) => new Date(b.postedDate) - new Date(a.postedDate));
    } else if (req.query.sort === 'salary') {
        results.sort((a, b) => annualSalary(b.salary) - annualSalary(a.salary));
    }
    res.json(results);
});

// Posts and messages live in memory: keep only the newest MAX_STORED of each
const MAX_STORED = 200;
const DEFAULT_LIMIT = 50;
function parseLimit(limit) {
    const n = Number(limit);
    if (!Number.isInteger(n) || n <= 0) return DEFAULT_LIMIT;
    return Math.min(n, MAX_STORED);
}

// GET /api/posts (newest first)
app.get('/api/posts', (req, res) => {
    res.json(mockData.posts.slice(0, parseLimit(req.query.limit)));
});

// Names are unverified (there is no sign-in): only an optional display name is accepted.
const MAX_NAME_LENGTH = 40;
function displayName(name) {
    if (name === undefined || name === null) return 'Guest';
    if (typeof name !== 'string' || name.trim().length > MAX_NAME_LENGTH) return null;
    return name.trim() || 'Guest';
}

// POST /api/posts
app.post('/api/posts', requireJson, (req, res) => {
    const { content } = req.body;
    const author = displayName(req.body.author);
    if (author === null) {
        return res.status(400).json({ error: `author must be text under ${MAX_NAME_LENGTH} characters` });
    }
    if (!content) {
        return res.status(400).json({ error: 'content is required' });
    }
    if (tooLong(content)) {
        return res.status(400).json({ error: `content must be text under ${MAX_TEXT_LENGTH} characters` });
    }
    const newPost = {
        id: crypto.randomUUID(),
        author,
        content,
        date: new Date().toISOString(),
        likes: 0,
        comments: 0
    };
    mockData.posts.unshift(newPost);
    mockData.posts.length = Math.min(mockData.posts.length, MAX_STORED);
    res.status(201).json(newPost);
});

// GET /api/messages (oldest first, the newest `limit` of them)
app.get('/api/messages', (req, res) => {
    res.json(mockData.messages.slice(-parseLimit(req.query.limit)));
});

// POST /api/messages
app.post('/api/messages', requireJson, (req, res) => {
    const { content } = req.body;
    const userName = displayName(req.body.userName);
    if (userName === null) {
        return res.status(400).json({ error: `userName must be text under ${MAX_NAME_LENGTH} characters` });
    }
    if (!content) {
        return res.status(400).json({ error: 'content is required' });
    }
    if (tooLong(content)) {
        return res.status(400).json({ error: `content must be text under ${MAX_TEXT_LENGTH} characters` });
    }
    const newMessage = {
        id: crypto.randomUUID(),
        userName,
        content,
        timestamp: new Date().toISOString()
    };
    mockData.messages.push(newMessage);
    if (mockData.messages.length > MAX_STORED) mockData.messages.splice(0, mockData.messages.length - MAX_STORED);
    res.status(201).json(newMessage);
});

// Wrong method on a known /api route: 405 with Allow. Unknown /api path: JSON 404.
app.use('/api', (req, res) => {
    const pathname = req.originalUrl.split('?')[0];
    const methods = new Set();
    for (const layer of app._router.stack) {
        if (layer.route && layer.regexp.test(pathname)) {
            for (const m of Object.keys(layer.route.methods)) methods.add(m.toUpperCase());
        }
    }
    if (methods.size === 0) return res.status(404).json({ error: 'Not found' });
    if (methods.has('GET')) methods.add('HEAD');
    res.set('Allow', [...methods].join(', ')).status(405).json({ error: 'Method not allowed' });
});

// --- Page Routes ---

// Handle page routes
app.get('/pages/:page', (req, res) => {
    // Express decodes %2F in params, so "/pages/..%2Fserver.js" would otherwise escape the folder
    const pagesDir = path.join(__dirname, 'pages');
    const filePath = path.resolve(pagesDir, req.params.page);

    if (path.dirname(filePath) === pagesDir && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
        res.sendFile(filePath);
    } else {
        res.status(404).send('Page not found');
    }
});

// Serve index.html for root route
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

// Serve static assets from specific directories only (prevents exposing server.js, package.json, etc.)
app.use('/css', express.static(path.join(__dirname, 'css')));
app.use('/js', express.static(path.join(__dirname, 'js')));
app.use('/assets', express.static(path.join(__dirname, 'assets')));

// Serve specific root-level public files
app.get('/sw.js', (req, res) => res.sendFile(path.join(__dirname, 'sw.js')));
app.get('/manifest.json', (req, res) => res.sendFile(path.join(__dirname, 'manifest.json')));

// Handle 404 errors
app.use((req, res) => {
    res.status(404).send('Page not found');
});

// Error handling middleware
// Express needs all four arguments to treat this as an error handler
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
    // Let body-parser errors (413 too large, 400 bad JSON) keep their status; never echo err.message
    const status = err.status >= 400 && err.status < 500 ? err.status : 500;
    if (status === 500) console.error(err.stack);
    const message = status === 500 ? 'Internal server error'
        : status === 413 ? 'Request body too large' : 'Bad request';
    if (req.path.startsWith('/api')) {
        res.status(status).json({ error: message });
    } else {
        res.status(status).type('text/plain').send(message);
    }
});

// Start server (skipped when required by tests)
if (require.main === module) {
    app.listen(PORT, () => {
        console.log(`Server is running on http://localhost:${PORT}`);
    });
}

module.exports = { app, resetRateLimits, rateLimits, overpassCache, annualSalary, clampRadius, classifyOsmElement, osmToResource };
