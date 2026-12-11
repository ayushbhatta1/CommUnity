# CommUnity

CommUnity helps people search for food, housing, health, employment and clothing services near a location. The resource finder uses community-maintained OpenStreetMap listings. Coverage varies and providers can confirm their hours, eligibility and availability.

## Run locally

Use Node.js 22.13 or later with built-in SQLite and npm. The CI matrix runs Node 22 and 24.

```sh
npm ci
npm start
```

Open [the resource finder](http://localhost:3000/pages/resources.html). Set a city or ZIP code, or explicitly choose **Use My Location**. Search by keyword, service type or distance. The map and list show the same results. Before a location is set, the directory displays labelled examples. If the upstream service fails, the finder offers a retry.

The default port is 3000. Set `PORT` to override it. Local startup requires no API keys. The browser uses Leaflet, map tiles and Nominatim geocoding. Express sends rounded search coordinates to the public Overpass API. External services require network access.

## Architecture and data

The browser requests `GET /api/resources?lat=37.87&lng=-122.27&radius=8000&type=food`. Radius is in meters. Coordinates must be supplied together. Successful responses contain an array of listings with id, OpenStreetMap element type (`osmType`, `node` or `way`), name, service type, contact information and location. Saved places are kept in the browser, keyed by `osmType/id`. The `X-Resource-Source` response header is `openstreetmap` for nearby searches and `sample` for the preview. An invalid coordinate pair returns 400. Failed upstream lookups return 503.

The backend caches successful upstream results in memory. Search coordinates are omitted from application request logs. A chosen location is stored in the browser tab's session storage and the mapping providers receive location data needed to process the search.

The jobs page uses labelled demonstration data. The community board displays real posts created by signed-in members. **Profile → Member access** creates an account using a handle and a password. The private inbox accepts a recipient handle. Posts, messages, members and sessions persist in SQLite. Only participants can read a private message via the API. Saved places are device-local and shared by anyone using that browser profile.

| Workflow | Endpoint | Scope |
|---|---|---|
| Create an account or sign in | POST /api/session/register or /api/session/login | JSON handle and password; returns an HttpOnly cookie |
| Current session / sign out | GET /api/session; POST /api/session/logout | Current browser session |
| Change display name | PUT /api/user/profile | Current member |
| Read / create public updates | GET /api/posts; POST /api/posts | Public read; authenticated write |
| Send / read private messages | POST /api/messages; GET /api/messages | Sender and recipient only |

Posts and messages accept a positive integer `limit` (default 50, up to 200) and `before` cursor. The interface loads 20 rows at a time. The directory matches provider descriptions, addresses and select English, Spanish and Nepali service words. Provider data and most interface text are in their original language.

![Account page before the member feature](docs/screenshots/account-before.png)
![Signed-out member access page](docs/screenshots/account-after.png)


## Development

- `npm test` runs the Node test suite.
- `npm run lint` lints the browser scripts, server, service worker, tests and scripts.
- `npm run build` builds CSS and JavaScript assets.
- `node scripts/check-contrast.js` checks that the colour tokens meet WCAG AA in both themes.
- CI (`.github/workflows/tests.yml`) runs `npm ci` and all four checks above on Node 22 and 24, with read-only repository permissions. `package.json` requires Node 22 or newer.
- `npm audit --omit=dev` checks the production dependency tree.
- `server.js` handles API requests and static files. The resource finder lives in `pages/resources.html`, `js/resources.js`, `js/maps.js` and `css/resources.css`.

The application is licensed under the [MIT License](LICENSE). Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).

## Security and limits

- The server sends a Content Security Policy and other security headers on every response, and does not use inline scripts.
- API requests are rate limited per IP: 120 reads and 20 writes per minute by default. Set `RATE_LIMIT_READ` and `RATE_LIMIT_WRITE` to change them.
- Located resource searches that miss the server cache are limited to 30 per minute per IP (`RATE_LIMIT_LOCATED`); cached results don't count. At most 4 Overpass requests run at once; identical searches share one, and extra ones get 503 with `Retry-After`.
- JSON bodies are capped at 20 KB.

## Design and accessibility

- Light and dark themes follow the device setting, and the header button switches between them. The choice is saved on the device.
- Pages have skip links, labelled controls, visible focus outlines, and loading, empty, error and offline states.
- `npm run check:contrast` checks every colour pair in both themes against WCAG AA.

## Scripts

| Command | What it does |
|---|---|
| `npm start` | Start the server on port 3000 |
| `npm test` | Run the server and helper tests |
| `npm run lint` | Lint the browser, server and test code |
| `npm run build` | Build minified CSS and JS into `dist/` |
| `npm run check:contrast` | Check theme colour contrast |


## Deployment and rollback

1. Run a single app instance under an unprivileged service account on a persistent filesystem. Use `npm ci --omit=dev`. The default database is `var/community.sqlite` beside the server. Set `COMMUNITY_DB` to an absolute path in a private volume to keep data independent of releases. The database, journal and backups must remain outside static directories. SQLite enables foreign keys and write-ahead logging.
2. Set `NODE_ENV=production` and `COMMUNITY_ORIGIN` to the exact HTTPS public origin (no trailing slash). Terminate TLS at a reverse proxy, forward traffic to the server's private port and restrict direct access. Production sessions use a Secure, HttpOnly, SameSite=Strict host cookie. Configure upstream rate limits when several clients share a proxy address.
3. Back up a running database with SQLite's online backup command, or stop the process and copy the entire data directory. Restrict access to backups. Verify restoration with an isolated instance before upgrading. On rollback stop writes, keep the latest database backup, restore the previous application release and its matching pre-upgrade snapshot to a new directory, then point the service there. The older in-memory release cannot read member data.
4. Verify the public directory, register and sign out with a test account, and check two test accounts' inbox isolation. Monitor HTTP 429/503 volume and disk usage. Run the app locally from the repository to follow the same checks. Public deployment was not performed.

The server uses asynchronous, salted scrypt with at most two simultaneous password derivations, hashed opaque session tokens, seven-day expiry, same-origin JSON writes, and a 20-per-minute member posting budget. Messages are private to participants at the application layer. Operators with database access can read the stored text. Password reset, abusive-content moderation, multilingual interface localization and multi-instance storage are outstanding before a broad public launch.

### Browser verification

After `npm ci`, install Python Playwright (`python -m pip install playwright` and `python -m playwright install chromium`), then run `python scripts/member-browser.py`. This test starts a temporary server and database, creates two disposable accounts, verifies a post and private-message exchange, and signs out. The desktop and mobile contexts check layout overflow. To use a system browser set `CHROMIUM_PATH`.
