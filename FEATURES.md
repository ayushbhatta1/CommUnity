# CommUnity Features

See [README.md](README.md) for setup, architecture and limits.

## What the app does

- **Resource finder**: search food, housing, health, employment and clothing services near a city, ZIP code or your device location. Listings come live from OpenStreetMap through the Overpass API and appear on a Leaflet map with OpenStreetMap tiles and in a list. Before a location is set, labelled example listings are shown.
- **Saved places**: save a listing from the finder. Saved places are listed on the profile page, stay on this device and can be removed.
- **Community board**: read and create posts on a shared board.
- **Message board**: one shared message board for everyone using the server. Names are unverified because there is no sign-in.
- **Job listings (demo)**: fictional job listings that can be filtered by type and sorted by date or salary.
- **Profile on this device**: a display name used on posts and messages, with Export and Clear data actions. There is no server account.
- **Light and dark themes**: follow the device setting, with a header toggle that remembers the choice.
- **Offline support**: a service worker caches pages and assets so they open offline, and a banner says when you're offline.

## Limits

- Posts and messages are held in server memory and are lost when the server restarts.
- Job listings and the example resource listings are fictional.
- OpenStreetMap coverage varies. Confirm hours and eligibility with each provider.
