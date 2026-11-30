import { icon } from '../icons.js';
import { dayRing, activityRiver, hourAxis, lanes, sparkline, COLOR } from '../charts.js';
import { esc, countAll, $ } from '../dom.js';
import { reportFor } from '../../analytics/service.js';
import { settings } from '../../core/settings.js';
import { db } from '../../core/db.js';
import { dayKey, clock, duration, MIN } from '../../core/time.js';
import { CLASS_META } from '../../sensors/features.js';
import { openPocket } from './pocket.js';
import { call } from '../../native/bridge.js';

const greet = () => { const h = new Date().getHours(); return h < 5 ? 'לילה טוב' : h < 12 ? 'בוקר טוב' : h < 17 ? 'צהריים טובים' : h < 21 ? 'ערב טוב' : 'לילה טוב'; };

function statusPill(st) {
  if (!st.armed) return `<span class="pill-status off">${icon('pause')}המעקב כבוי</span>`;
  if (st.native) {
    if (st.motionOk === false) return `<span class="pill-status idle">${icon('info')}חסרה הרשאת תנועה</span>`;
    return `<span class="pill-status on" style="--pc:var(--c-walk)"><i class="pulse"></i>מקליט כל היום</span>`;
  }
  if (!st.inWindow) return `<span class="pill-status idle">${icon('moon')}ממשיך בעוד ${duration(st.nextWindowIn)}</span>`;
  if (!st.active) return `<span class="pill-status idle">${icon('eye')}מושהה ברקע</span>`;
  const cls = st.motion?.cls;
  return `<span class="pill-status on" style="--pc:${cls ? COLOR[cls] : 'var(--c-walk)'}"><i class="pulse"></i>${cls ? CLASS_META[cls].label : 'חש…'}</span>`;
}

const ago = (ms) => (ms < MIN ? 'הרגע' : `לפני ${duration(ms)}`);

export function mountToday(root, { tracker }) {
  let first = true;
  let alive = true;
  let timer;

  async function render() {
    const st = tracker.status;
    const s = settings.get();
    const r = await reportFor(dayKey(), { fresh: true });
    const recent = (await db.byDay('samples', dayKey())).slice(-24);
    const motion = st.motion ?? recent[recent.length - 1];
    const stillFor = st.stillSince ? Date.now() - st.stillSince : null;
    // "Right now" only when the reading is genuinely live; otherwise say when it was taken.
    const fresh = !!motion && (st.native ? st.active && !!st.motion : st.active && Date.now() - motion.t < 3 * MIN);
    if (!alive) return; // view was replaced while we were loading

    root.innerHTML = `
      <header class="top">
        <div>
          <p class="eyebrow">${new Date().toLocaleDateString('he-IL', { weekday: 'long', month: 'long', day: 'numeric' })}</p>
          <h1>${greet()}</h1>
        </div>
        ${statusPill(st)}
      </header>

      ${!st.armed ? `
      <section class="card hero-cta reveal">
        <div class="cta-orb">${icon('sparkle')}</div>
        <h2>בואו נתחיל לעקוב אחרי היום שלך</h2>
        <p>${st.native
          ? `האייפון רושם את התנועה והצעדים שלך כל היום — גם כשפולס סגור. פולס קורא את הנתונים ומציג אותם בין <b>${clock(r.ws)}</b> ל־<b>${clock(r.we)}</b>, בלי לבזבז סוללה.`
          : `פולס דוגם את חיישני התנועה בטלפון בפרצים קצרים וחסכוניים בין <b>${clock(r.ws)}</b> ל־<b>${clock(r.we)}</b>, והופך אותם לתמונה של איך זזת, נחת ויצאת.`}</p>
        <button class="btn primary" id="arm">${icon('play')}התחלת מעקב</button>
        <button class="btn ghost small" id="demo">או לגלות יום לדוגמה</button>
      </section>` : ''}

      <section class="card ring-card reveal">
        <div class="ring-wrap">
          ${dayRing(r)}
          <div class="ring-center">
            <span class="big" data-count="${r.activityScore}">0</span>
            <span class="lbl">ציון פעילות</span>
            ${r.observed && r.observed < 60 && r.elapsedMin > 60 ? `<span class="low-data">מבוסס על ${duration(r.observed * MIN)} בלבד</span>` : ''}
          </div>
        </div>
        <div class="trio">
          <div><b data-count="${r.steps}">0</b><span>${icon('steps')}צעדים</span></div>
          <div><b data-count="${r.activeMin}" data-unit="dur">0</b><span>${icon('walk')}פעיל</span></div>
          <div><b data-count="${r.minutes.still}" data-unit="dur">0</b><span>${icon('still')}במנוחה</span></div>
        </div>
      </section>

      <section class="grid2">
        <div class="card live reveal" style="--pc:${motion ? COLOR[motion.cls] : 'var(--muted)'}">
          <p class="eyebrow">${fresh ? 'עכשיו' : 'נקלט לאחרונה'}</p>
          <div class="live-ic ${motion?.cls ?? ''}">${icon(motion?.cls ?? 'still')}</div>
          <h3>${motion ? CLASS_META[motion.cls].label : '—'}</h3>
          <p class="sub">${!motion ? 'עדיין אין נתונים' : !fresh ? `${clock(motion.t)} · ${ago(Date.now() - motion.t)}` : stillFor && stillFor > 2 * MIN ? `ללא תנועה ${duration(stillFor)}` : motion.cadence ? `${Math.round(motion.cadence * 60)} צעדים לדקה` : `מאז ${clock(motion.t)}`}</p>
          ${sparkline(recent.map((x) => x.intensity), { color: motion ? COLOR[motion.cls] : 'var(--muted)' })}
        </div>
        ${zoneCard(st, r, s)}
      </section>

      <section class="card reveal">
        <div class="card-head">
          <div><p class="eyebrow">היום עד עכשיו</p><h3>צורת היום שלך</h3></div>
          <a class="link" href="#/insights/${r.day}">לדוח המלא ${icon('chevL')}</a>
        </div>
        <div class="river-wrap">${activityRiver(r, { id: 'today' })}</div>
        ${hourAxis(r)}
        ${lanes(r)}
        <div class="legend">${['still', 'light', 'walk', 'run'].map((c) => `<span><i style="background:${COLOR[c]}"></i>${CLASS_META[c].label}</span>`).join('')}</div>
      </section>

      ${st.armed && st.native && st.motionOk === false ? `
      <p class="note warn">${icon('info')}<span>פולס לא יכול לקרוא את נתוני התנועה. יש לאפשר "תנועה וכושר" בהגדרות.<button class="btn small ghost" id="perm">פתיחת הגדרות</button></span></p>` : ''}
      ${st.armed && st.native && s.fence && st.nativeStatus && st.nativeStatus.location !== 'always' ? `
      <p class="note warn">${icon('info')}<span>כדי לזהות יציאות מהאזור כשהאפליקציה סגורה, יש לבחור מיקום "תמיד".<button class="btn small ghost" id="perm2">פתיחת הגדרות</button></span></p>` : ''}
      ${st.armed && !st.native ? `
      <section class="card controls reveal">
        <button class="tile" id="pocket">${icon('pocket')}<b>מצב כיס</b><span>מעקב רציף עם מסך שחור וחסכוני</span></button>
        <button class="tile" id="disarm">${icon('pause')}<b>עצירת מעקב</b><span>השהיית לוח הזמנים היומי</span></button>
      </section>
      ${r.coverage < 0.6 && r.elapsedMin > 30 ? `<p class="note">${icon('info')}<span>בדפדפן, המעקב נעצר כשהמסך כבוי או כשעוברים לאפליקציה אחרת. לכיסוי מלא של היום — אפליקציית האייפון של פולס, או מצב כיס.</span></p>` : ''}
      ${st.motionOk === false ? `<p class="note warn">${icon('info')}לא מתקבלים נתוני תנועה. יש לפתוח את פולס בטלפון (למחשב אין חיישן תאוצה).</p>` : ''}
      ${st.locationError && s.fence ? `<p class="note warn">${icon('info')}מיקום: ${esc(st.locationError)}</p>` : ''}` : ''}
      ${r.coverage ? `<p class="foot">${st.native ? 'האייפון תיעד' : 'נצפו'} ${Math.round(r.coverage * 100)}% מחלון הזמן של היום עד עכשיו</p>` : ''}
    `;

    if (first) {
      root.querySelectorAll('.reveal').forEach((el, i) => { el.style.setProperty('--stagger', i); setTimeout(() => el.classList.add('in'), 20); });
      countAll(root);
      first = false;
    } else {
      root.classList.add('settled');
      root.querySelectorAll('.reveal').forEach((el) => el.classList.add('in'));
      root.querySelectorAll('[data-count]').forEach((el) => {
        const v = Number(el.dataset.count); const u = el.dataset.unit;
        el.textContent = u === 'dur' ? duration(v * MIN) : v.toLocaleString();
      });
    }

    $('#arm', root)?.addEventListener('click', async () => {
      await tracker.arm();
      if (typeof Notification !== 'undefined' && Notification.permission === 'default' && settings.get().fence) Notification.requestPermission();
    });
    $('#demo', root)?.addEventListener('click', () => { location.hash = '#/settings?demo'; });
    $('#disarm', root)?.addEventListener('click', () => tracker.disarm());
    $('#pocket', root)?.addEventListener('click', () => openPocket(tracker));
    root.querySelectorAll('#perm, #perm2').forEach((b) => b.addEventListener('click', () => call('openSettings')));
  }

  let pending = false;
  const schedule = () => { if (pending) return; pending = true; setTimeout(() => { pending = false; render(); }, 250); };
  ['sample', 'fence', 'status'].forEach((e) => tracker.addEventListener(e, schedule));
  timer = setInterval(schedule, 60_000);
  render();
  return () => { alive = false; ['sample', 'fence', 'status'].forEach((e) => tracker.removeEventListener(e, schedule)); clearInterval(timer); };
}

function zoneCard(st, r, s) {
  if (!s.fence) {
    return `<a class="card zone-card empty reveal" href="#/zone">
      <p class="eyebrow">אזור</p>
      <div class="live-ic zone">${icon('target')}</div>
      <h3>הגדרת אזור</h3>
      <p class="sub">מעקב אחרי מתי יוצאים, כמה פעמים ולכמה זמן.</p>
    </a>`;
  }
  const f = r.fence;
  const inside = st.inside ?? (f ? !f.trips.some((t) => t.ongoing) : null);
  const dist = st.distance;
  const exits = f ? (f.exits === 1 ? 'יציאה אחת' : `${f.exits} יציאות`) : '';
  return `<a class="card zone-card reveal ${inside === false ? 'out' : 'in'}" href="#/zone">
    <p class="eyebrow">${esc(s.fence.name || 'אזור')}</p>
    <div class="zone-orb"><i></i><i></i><span>${icon(inside === false ? 'flag' : 'home')}</span></div>
    <h3>${inside == null ? 'מאתר…' : inside ? 'בתוך האזור' : 'מחוץ לאזור'}</h3>
    <p class="sub">${dist != null ? `${dist < 1000 ? Math.round(dist) + ' מ׳' : (dist / 1000).toFixed(1) + ' ק״מ'} מהמרכז · ` : ''}${f ? `${exits} · ${duration(f.outsideMs)} בחוץ` : 'עדיין אין יציאות'}</p>
  </a>`;
}
