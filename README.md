# CommUnity

CommUnity helps people search for food, housing, health, employment and clothing services near a location. The resource finder uses community-maintained OpenStreetMap listings. Coverage varies and providers can confirm their hours, eligibility and availability.

## Run locally

Use Node.js 22 or 24 and npm.

```sh
npm ci
npm start
```

Open [the resource finder](http://localhost:3000/pages/resources.html). Set a city or ZIP code, or explicitly choose **Use My Location**. Search by keyword, service type or distance. The map and list show the same results. Before a location is set, the directory displays labelled examples. If the upstream service fails, the finder offers a retry.

The default port is 3000. Set `PORT` to override it. Local startup requires no API keys. The browser uses Leaflet, map tiles and Nominatim geocoding. Express sends rounded search coordinates to the public Overpass API. External services require network access.

## Architecture and data

The browser requests `GET /api/resources?lat=37.87&lng=-122.27&radius=8000&type=food`. Radius is in meters. Coordinates must be supplied together. Successful responses contain an array of listings with id, OpenStreetMap element type (`osmType`, `node` or `way`), name, service type, contact information and location. Saved places are kept in the browser, keyed by `osmType/id`. The `X-Resource-Source` response header is `openstreetmap` for nearby searches and `sample` for the preview. An invalid coordinate pair returns 400. Failed upstream lookups return 503.

The backend caches successful upstream results in memory. Search coordinates are omitted from application request logs. A chosen location is stored in the browser tab's session storage and the mapping providers receive location data needed to process the search.

The jobs and community pages use demonstration data. Posts and messages are held in shared server memory. Avoid entering personal information. There is no sign-in yet, so display names on posts and messages are unverified. Multi-user accounts, private messaging and durable storage would be needed before public use with real clients.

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

