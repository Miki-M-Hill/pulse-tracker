# Pulse (פולס) — daily motion & geofence tracker

Hebrew, right-to-left UI. One web app (plain ES modules, no build step) that runs two ways:

- **iPhone app** (`ios/`): a native wrapper that reads the motion and step history iOS records all day, even when the app is closed, and uses iOS region monitoring for the zone. This is the full-day option.
- **Web/PWA** (GitHub Pages): uses the browser's sensors, so it only tracks while open on screen.

## iPhone app
Open `ios/Pulse.xcodeproj` in Xcode. The build copies the web app into the bundle automatically. Motion history only exists on a real iPhone (the simulator has none).

TestFlight: Product → Archive → Distribute App → App Store Connect → Upload, then add testers in App Store Connect → TestFlight.

## Offline
Everything works without a SIM card or internet: the map library (`vendor/leaflet`) and Hebrew font (`vendor/heebo`) are bundled, all data is on the device, and map tiles are cached. Saving a zone downloads ~75 tiles around it (zoom 13–17); the iPhone app keeps tiles on disk, the web app in its service worker. With no connection the zone can be set from the current GPS position.

## Run locally
```bash
python3 tools/devserver.py 5178
```
Open http://localhost:5178. Phones need **HTTPS** for motion sensors and location, so deploy it (GitHub Pages, Netlify, Cloudflare Pages) or use a tunnel, then on the phone choose **Add to Home Screen**.

## Tests
```bash
node tests/run.mjs
```

## Architecture
```
src/
  core/       db (IndexedDB), settings, time, geofence (pure state machine), tracker (orchestrator)
  sensors/    features (pure signal processing + classifier), motion (duty-cycled IMU), location
  analytics/  analyze (pure day analytics), service (load + cache), demo (synthetic days)
  ui/         charts (SVG/HTML), dom, icons, views/{today, insights, zone, settings, pocket}
sw.js         offline shell + runtime cache for map tiles/fonts
```

## How battery is saved
- Sensors run only inside the tracking window (8:00–18:00 by default).
- The accelerometer runs in 5 s bursts, 15–90 s apart, with longer gaps while you're still.
- GPS only runs when the accelerometer shows movement. Fix frequency scales with your distance to the zone edge and your pace. Coarse fixes are used when you're far from the edge.

## Platform limits
Browsers suspend web apps that aren't on screen. Pulse records those gaps as *not observed*. When you come back, it re-checks your location right away, and a zone exit that happened in the gap is logged with an *estimated* time. **Pocket mode** keeps the app awake behind a black screen for continuous tracking.
