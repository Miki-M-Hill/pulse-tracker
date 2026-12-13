import { icon } from '../icons.js';
import { esc, toast, $ } from '../dom.js';
import { settings } from '../../core/settings.js';
import { getFix } from '../../sensors/location.js';
import { isNative, call } from '../../native/bridge.js';
import { reportFor } from '../../analytics/service.js';
import { dayKey, duration, clock } from '../../core/time.js';

// Leaflet 1.9.4 is bundled in vendor/ so the map works with no internet connection.
const LEAFLET = 'vendor/leaflet/';
// Tiles: in the iPhone app they go through a native disk cache (see ios/Pulse/WebContainer.swift);
// on the web the service worker caches every tile it has fetched.
const TILE_URL = isNative ? 'tiles/{z}/{x}/{y}.png' : 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

const tileXY = (lat, lng, z) => {
  const n = 2 ** z;
  const r = (lat * Math.PI) / 180;
  return [Math.floor(((lng + 180) / 360) * n), Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n)];
};

/** Download the map around the zone once (~75 tiles, zoom 13–17) so it shows offline later. */
async function prefetchTiles(lat, lng) {
  if (!navigator.onLine) return;
  const urls = [];
  for (let z = 13; z <= 17; z++) {
    const [x, y] = tileXY(lat, lng, z);
    const r = z >= 16 ? 2 : 1;
    for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
      urls.push(TILE_URL.replace('{z}', z).replace('{x}', x + dx).replace('{y}', y + dy));
    }
  }
  const queue = [...urls];
  const worker = async () => { while (queue.length) { await fetch(queue.shift(), isNative ? {} : { mode: 'no-cors' }).catch(() => {}); } };
  await Promise.all([worker(), worker(), worker()]);
}
let leafletP;
function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  leafletP ??= new Promise((res, rej) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = LEAFLET + 'leaflet.css';
    document.head.append(css);
    const s = document.createElement('script');
    s.src = LEAFLET + 'leaflet.js';
    s.onload = () => res(window.L);
    s.onerror = () => rej(new Error('המפה לא נטענה (אין חיבור?)'));
    document.head.append(s);
  });
  return leafletP;
}

const STEPS = [50, 75, 100, 150, 200, 250, 300, 400, 500, 750, 1000, 1500, 2000, 3000, 5000];
const fmtR = (m) => (m >= 1000 ? `${(m / 1000).toFixed(m % 1000 ? 1 : 0)} ק״מ` : `${m} מ׳`);

export function mountZone(root, { tracker }) {
  const s = settings.get();
  const draft = { ...(s.fence ?? { radius: 200, name: 'בית' }) };
  let map, circle, marker, me;

  root.innerHTML = `
    <header class="top"><div><p class="eyebrow">גידור גיאוגרפי</p><h1>האזור שלך</h1></div></header>
    <section class="card map-card">
      <div id="map" class="map"><div class="map-loading">${icon('zone')}<span>טוען מפה…</span></div></div>
      <button class="fab" id="locate" aria-label="מרכוז למיקום שלי">${icon('crosshair')}</button>
      <div class="map-badge" id="rbadge">${fmtR(draft.radius)}</div>
    </section>
    <section class="card form">
      <label class="field"><span>שם</span><input id="zname" maxlength="32" value="${esc(draft.name || '')}" placeholder="בית, משרד…"></label>
      <label class="field"><span>רדיוס <b id="rval">${fmtR(draft.radius)}</b></span>
        <input id="zrad" type="range" min="0" max="${STEPS.length - 1}" step="1" value="${nearest(draft.radius)}">
        <span class="ticks"><i>50 מ׳</i><i>500 מ׳</i><i>5 ק״מ</i></span>
      </label>
      <button class="btn ghost" id="here">${icon('crosshair')}קביעת האזור לפי המיקום הנוכחי שלי</button>
      <p class="note offline-note" id="offline" hidden>${icon('info')}<span>אין חיבור לאינטרנט. המפה מציגה רק אזורים שכבר נצפו, אבל אפשר לקבוע את האזור לפי המיקום הנוכחי — ה־GPS עובד גם בלי אינטרנט.</span></p>
      <p class="sub small">${icon('info')} ${isNative ? 'הקישו על המפה כדי להזיז את המרכז. iOS מזהה יציאה בדרך כלל אחרי 100–200 מ׳ מעבר לגבול ותוך דקה–שלוש, לכן מומלץ רדיוס של 150 מ׳ ומעלה.' : 'הקישו על המפה כדי להזיז את המרכז. אזורים גדולים (150 מ׳ ומעלה) מזהים יציאות בצורה אמינה יותר — דיוק ה־GPS בטלפון הוא בדרך כלל 5–30 מ׳ בחוץ.'}</p>
      <div class="row">
        <button class="btn primary" id="save">${icon('target')}${s.fence ? 'עדכון האזור' : 'שמירת האזור'}</button>
        ${s.fence ? `<button class="btn ghost" id="remove">${icon('trash')}הסרה</button>` : ''}
      </div>
    </section>
    <section id="zone-today"></section>
  `;

  const setRadius = (m) => {
    draft.radius = m;
    $('#rval', root).textContent = fmtR(m);
    $('#rbadge', root).textContent = fmtR(m);
    circle?.setRadius(m);
  };
  $('#zrad', root).addEventListener('input', (e) => setRadius(STEPS[+e.target.value]));

  const center = (lat, lng, zoom) => {
    draft.lat = lat; draft.lng = lng;
    marker?.setLatLng([lat, lng]);
    circle?.setLatLng([lat, lng]);
    if (map && zoom) map.setView([lat, lng], zoom);
    if (map) map.fitBounds(circle.getBounds(), { padding: [30, 30], maxZoom: 17 });
  };

  async function locate(useAsCenter) {
    try {
      $('#locate', root).classList.add('busy');
      const f = isNative ? await call('currentLocation') : await getFix({ high: true, timeout: 15000, maxAge: 5000 });
      if (me) me.setLatLng([f.lat, f.lng]).setRadius(f.acc);
      if (useAsCenter || draft.lat == null) center(f.lat, f.lng, 16);
    } catch (e) {
      toast(e.code === 1 ? 'אין הרשאת מיקום' : 'לא הצלחנו לאתר את המיקום שלך');
    } finally { $('#locate', root)?.classList.remove('busy'); }
  }

  loadLeaflet().then((L) => {
    if (!root.isConnected) return;
    const start = draft.lat != null ? [draft.lat, draft.lng] : [31.6, 34.9];
    map = L.map($('#map', root), { zoomControl: false, attributionControl: true }).setView(start, draft.lat != null ? 16 : 7);
    L.tileLayer(TILE_URL, {
      maxZoom: 19,
      className: 'dark-tiles',
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map);
    circle = L.circle(start, { radius: draft.radius, color: '#4CC9F0', weight: 2, fillColor: '#4CC9F0', fillOpacity: 0.12, className: 'fence-circle' }).addTo(map);
    marker = L.marker(start, { draggable: true, icon: L.divIcon({ className: 'fence-pin', html: '<i></i>', iconSize: [26, 26] }) }).addTo(map);
    me = L.circle(start, { radius: 0, color: '#fff', weight: 1, fillColor: '#fff', fillOpacity: 0.15, interactive: false }).addTo(map);
    marker.on('drag', (e) => { const p = e.target.getLatLng(); draft.lat = p.lat; draft.lng = p.lng; circle.setLatLng(p); });
    map.on('click', (e) => center(e.latlng.lat, e.latlng.lng));
    $('.map-loading', root)?.remove();
    if (draft.lat != null) map.fitBounds(circle.getBounds(), { padding: [30, 30], maxZoom: 17 });
    const lf = tracker.status.lastFix;
    if (lf) me.setLatLng([lf.lat, lf.lng]).setRadius(lf.acc);
    else locate(draft.lat == null);
  }).catch((e) => { $('.map-loading span', root).textContent = e.message; });

  $('#locate', root).addEventListener('click', () => locate(true));
  $('#here', root).addEventListener('click', async () => { await locate(true); if (draft.lat != null) toast('המרכז נקבע למיקום הנוכחי שלך'); });
  const showOnline = () => { const el = $('#offline', root); if (el) el.hidden = navigator.onLine; };
  showOnline();
  window.addEventListener('online', showOnline);
  window.addEventListener('offline', showOnline);
  $('#save', root).addEventListener('click', async () => {
    if (draft.lat == null) return toast('יש לבחור מרכז על המפה קודם');
    draft.name = $('#zname', root).value.trim() || 'האזור שלי';
    await settings.set({ fence: { lat: draft.lat, lng: draft.lng, radius: draft.radius, name: draft.name } });
    toast(`האזור „${draft.name}” נשמר`);
    prefetchTiles(draft.lat, draft.lng); // keep the map of this area for offline use
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
    if (!settings.get().armed) setTimeout(() => { location.hash = '#/today'; }, 600);
  });
  $('#remove', root)?.addEventListener('click', async () => {
    await settings.set({ fence: null });
    toast('האזור הוסר');
    mountZone(root, { tracker });
  });

  (async () => {
    if (!s.fence) return;
    const r = await reportFor(dayKey(), { fresh: true });
    const f = r.fence;
    const el = $('#zone-today', root);
    if (!el || !f) return;
    el.innerHTML = `<div class="card">
      <p class="eyebrow">היום</p><h3>${f.exits === 1 ? 'יציאה אחת' : `${f.exits} יציאות`} · ${duration(f.outsideMs)} בחוץ</h3>
      <ol class="trips compact">${f.trips.map((t) => `<li><span class="dot ${t.ongoing ? 'live' : ''}"></span><div><b>${t.startedOutside ? 'התחלה' : clock(t.start)} ← ${t.ongoing ? 'עכשיו' : clock(t.end)}</b><span class="sub">${duration(t.duration)}</span></div></li>`).join('') || '<li class="empty">אין יציאות היום עדיין.</li>'}</ol>
    </div>`;
  })();

  return () => { map?.remove(); window.removeEventListener('online', showOnline); window.removeEventListener('offline', showOnline); };
}

function nearest(m) {
  let best = 0;
  STEPS.forEach((v, i) => { if (Math.abs(v - m) < Math.abs(STEPS[best] - m)) best = i; });
  return best;
}
