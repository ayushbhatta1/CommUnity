# CommUnity Features

See [README.md](README.md) for setup, architecture and limits.

## What the app does

- **Resource finder**: search food, housing, health, employment and clothing services near a city, ZIP code or your device location. Listings come live from OpenStreetMap through the Overpass API and appear on a Leaflet map with OpenStreetMap tiles and in a list. Before a location is set, labelled example listings are shown.
- **Saved places**: save a listing from the finder. Saved places are listed on the profile page, stay on this device and can be removed.
- **Community board**: read public updates and sign in to post using your handle.
- **Private inbox**: signed-in members can send messages by handle. Only the sender and recipient can retrieve a message through the API.
- **Job listings (demo)**: fictional job listings that can be filtered by type and sorted by date or salary.
- **Member profile**: update your account display name or sign out. Export and Clear actions apply to places saved on the current device.
- **Light and dark themes**: follow the device setting, with a header toggle that remembers the choice.
- **Offline support**: a service worker caches pages and assets so they open offline, and a banner says when you're offline.

## Limits

- Accounts and conversations use a single persistent SQLite database. Its host must provide durable disk storage.
- Job listings and the example resource listings are fictional.
- OpenStreetMap coverage varies. Confirm hours and eligibility with each provider.
