import { icon } from '../icons.js';
import { activityRiver, hourAxis, lanes, hourlyBars, donut, weekBars, heatmap, scoreGauge, COLOR } from '../charts.js';
import { reveal, $, $$ } from '../dom.js';
import { reportFor, recentSummaries, daysWithData } from '../../analytics/service.js';
import { settings } from '../../core/settings.js';
import { dayKey, shiftDay, prettyDay, clock, duration, MIN } from '../../core/time.js';
import { CLASS_META } from '../../sensors/features.js';

function headline(r) {
  if (!r.observed) return ['אין נתונים ליום הזה', 'אפשר להתחיל מעקב או לטעון יום לדוגמה מההגדרות.'];
  const s = r.activityScore;
  const tone = s >= 80 ? 'יום תוסס ומלא תנועה' : s >= 60 ? 'יום מאוזן' : s >= 40 ? 'יום יציב, בעיקר ליד השולחן' : 'יום שקט ורגוע';
  const bits = [];
  if (r.peakWindow) bits.push(`שיא סביב ${clock(r.peakWindow.start)}`);
  if (r.fence?.exits) bits.push(r.fence.exits === 1 ? 'יציאה אחת' : `${r.fence.exits} יציאות`);
  if (r.rests.length) bits.push(r.rests.length === 1 ? 'מנוחה אחת' : `${r.rests.length} מנוחות`);
  return [tone, bits.length ? bits.join(' · ') : ''];
}

export function mountInsights(root, { params }) {
  let alive = true;
  let metric = 'score';
  const day = params[0] && /^\d{4}-\d{2}-\d{2}$/.test(params[0]) ? params[0] : dayKey();

  (async () => {
    const s = settings.get();
    const [r, week, fortnight, days] = await Promise.all([reportFor(day), recentSummaries(day, 7), recentSummaries(day, 14), daysWithData()]);
    if (!alive) return;
    const [title, sub] = headline(r);
    const isToday = day === dayKey();
    const chips = [...new Set([dayKey(), ...days])].sort().reverse().slice(0, 21);
    const total = r.observed || 1;

    root.innerHTML = `
      <header class="top">
        <div><p class="eyebrow">${isToday ? 'דוח חי · מתעדכן לאורך היום' : 'דוח יומי'}</p><h1>תובנות</h1></div>
      </header>

      <nav class="day-nav">
        <a class="round" href="#/insights/${shiftDay(day, -1)}" aria-label="היום הקודם">${icon('chevR')}</a>
        <div class="chips">${chips.map((d) => `<a class="chip ${d === day ? 'on' : ''}" href="#/insights/${d}">${d === dayKey() ? 'היום' : new Date(d + 'T12:00').toLocaleDateString('he-IL', { weekday: 'short', day: 'numeric' })}</a>`).join('')}</div>
        <a class="round ${isToday ? 'disabled' : ''}" href="#/insights/${isToday ? day : shiftDay(day, 1)}" aria-label="היום הבא">${icon('chevL')}</a>
      </nav>

      <section class="card hero reveal">
        <div class="gauge-wrap">
          ${scoreGauge(r.activityScore)}
          <div class="gauge-center"><span class="big" data-count="${r.activityScore}">0</span><span class="lbl">ציון</span></div>
        </div>
        <p class="eyebrow">${prettyDay(day)}</p>
        <h2>${title}</h2>
        <p class="sub">${sub}</p>
      </section>

      ${r.observed ? `
      <section class="kpis reveal">
        ${kpi('steps', 'צעדים', r.steps, '', 'walk')}
        ${kpi('walk', 'פעילות', r.activeMin, 'dur', 'walk')}
        ${kpi('light', 'על הרגליים', r.minutes.light, 'dur', 'light')}
        ${kpi('still', 'במנוחה', r.minutes.still, 'dur', 'still')}
        ${kpi('couch', 'מנוחות', r.rests.length, '', 'still')}
        ${kpi('stand', 'קימות', r.moveBreaks, '', 'light')}
      </section>

      ${r.insights.length ? `
      <section class="reveal">
        <h3 class="sec">${icon('sparkle')} עיקרי היום</h3>
        <div class="insights">${r.insights.map((x, i) => `
          <article class="insight" style="--tone:${toneColor(x.tone)};--i:${i}">
            <span class="in-ic">${icon(x.icon)}</span><b>${x.title}</b><p>${x.text}</p>
          </article>`).join('')}</div>
      </section>` : ''}

      <section class="card reveal">
        <div class="card-head"><div><p class="eyebrow">ציר זמן</p><h3>צורת היום שלך</h3></div></div>
        <div class="river-wrap tall">${activityRiver(r, { id: 'ins', height: 180 })}</div>
        ${hourAxis(r)}
        ${lanes(r)}
        <div class="legend">${['still', 'light', 'walk', 'run'].map((c) => `<span><i style="background:${COLOR[c]}"></i>${CLASS_META[c].label}</span>`).join('')}<span><i class="hatch-sw"></i>לא נצפה</span></div>
      </section>

      <section class="card reveal">
        <div class="card-head"><div><p class="eyebrow">שעה אחר שעה</p><h3>מתי זזת</h3></div>
        ${r.peakHour ? `<span class="tag" style="--pc:var(--c-walk)">שיא ${clock(new Date(2000, 0, 1, r.peakHour.hour).getTime())}</span>` : ''}</div>
        ${hourlyBars(r)}
      </section>

      <section class="grid2">
        <div class="card reveal">
          <p class="eyebrow">הרכב</p><h3>התמהיל שלך</h3>
          <div class="donut-wrap">${donut(r.minutes)}<div class="donut-center"><b>${duration(r.observed * MIN, { short: true })}</b><span>נצפו</span></div></div>
          <ul class="mix">${['walk', 'run', 'light', 'still'].filter((c) => r.minutes[c]).map((c) => `<li><i style="background:${COLOR[c]}"></i>${CLASS_META[c].label}<b>${Math.round((r.minutes[c] / total) * 100)}%</b></li>`).join('')}</ul>
        </div>
        <div class="card reveal">
          <p class="eyebrow">קצב יומי</p><h3>תנועה לשעה</h3>
          <div class="rhythm">${rhythm(r)}</div>
          <p class="sub small">כיסוי ${Math.round(r.coverage * 100)}% מתוך ${duration(r.elapsedMin * MIN, { short: true })}</p>
        </div>
      </section>

      <section class="card reveal">
        <div class="card-head"><div><p class="eyebrow">התאוששות</p><h3>מנוחות</h3></div><span class="tag" style="--pc:var(--c-still)">${s.restMinutes} ד׳ ומעלה ללא תנועה</span></div>
        ${r.rests.length ? `<ol class="rests">${r.rests.map((p, i) => {
          const len = p.end - p.start;
          const max = Math.max(...r.rests.map((x) => x.end - x.start));
          return `<li style="--i:${i}"><span class="t">${clock(p.start)}</span><span class="bar"><i class="grow-x" style="width:${(len / max) * 100}%;--i:${i}"></i></span><b>${duration(len, { short: true })}</b></li>`;
        }).join('')}</ol>` : '<p class="empty">עדיין אין מנוחות ארוכות מספיק.</p>'}
      </section>

      ${zoneSection(r, s)}
      ` : `
      <section class="card empty-state reveal">
        <div class="cta-orb">${icon('insights')}</div>
        <h3>${isToday ? 'עדיין לא נרשם כלום' : 'לא נרשם כלום'}</h3>
        <p class="sub">${isToday ? 'אחרי זמן קצר של מעקב, הדוח יתמלא כאן בזמן אמת.' : 'פולס לא קלט נתונים ביום הזה.'}</p>
        <a class="btn ghost" href="#/settings?demo">${icon('sparkle')}טעינת ימים לדוגמה</a>
      </section>`}

      <section class="card reveal">
        <div class="card-head"><div><p class="eyebrow">מגמה</p><h3>7 הימים האחרונים</h3></div>
          <div class="seg" role="tablist">${[['score', 'ציון'], ['steps', 'צעדים'], ['activeMin', 'פעילות']].map(([k, l]) => `<button data-m="${k}" class="${k === metric ? 'on' : ''}">${l}</button>`).join('')}</div>
        </div>
        <div id="week">${weekBars(week, day, { metric })}</div>
        <p class="sub small" id="week-sum">${weekSummary(week, metric)}</p>
      </section>

      <section class="card reveal">
        <div class="card-head"><div><p class="eyebrow">דפוסים</p><h3>מתי את/ה בדרך כלל פעיל/ה</h3></div></div>
        ${heatmap(fortnight, s.startHour, s.endHour)}
        <p class="sub small">${patternText(fortnight, s.startHour)}</p>
      </section>
    `;

    reveal(root);
    $$('.seg button', root).forEach((b) => b.addEventListener('click', () => {
      metric = b.dataset.m;
      $$('.seg button', root).forEach((x) => x.classList.toggle('on', x === b));
      $('#week', root).innerHTML = weekBars(week, day, { metric });
      $('#week-sum', root).textContent = weekSummary(week, metric);
    }));
    $('.chip.on', root)?.scrollIntoView({ inline: 'center', block: 'nearest' });
  })();

  return () => { alive = false; };
}

const toneColor = (t) => ({ walk: 'var(--c-walk)', still: 'var(--c-still)', light: 'var(--c-light)', zone: 'var(--c-zone)', run: 'var(--c-run)' }[t] ?? 'var(--muted)');

function kpi(ic, label, value, unit, tone) {
  return `<div class="kpi" style="--pc:var(--c-${tone})"><span class="k-ic">${icon(ic)}</span><b data-count="${value}" ${unit ? `data-unit="${unit}"` : ''}>0</b><span>${label}</span></div>`;
}

function rhythm(r) {
  const rates = r.rhythm.map((p) => ({ ...p, rate: p.value / Math.max(1, p.to - p.from) }));
  const max = Math.max(1, ...rates.map((p) => p.rate));
  return rates.map((p, i) => `<div class="rh"><span>${p.key}</span><div class="rh-bar"><i class="grow-x" style="width:${(p.rate / max) * 100}%;--i:${i}"></i></div><b>${Math.round(p.rate)} ד׳</b></div>`).join('');
}

function zoneSection(r, s) {
  if (!s.fence && !r.fence) {
    return `<a class="card zone-empty reveal" href="#/zone">${icon('target')}<div><h3>הוספת אזור</h3><p class="sub">הגדרת אזור תראה כמה פעמים ולכמה זמן יוצאים ממנו.</p></div>${icon('chevL')}</a>`;
  }
  const f = r.fence;
  if (!f) return `<section class="card reveal"><p class="eyebrow">אזור</p><h3>${s.fence?.name || 'האזור שלך'}</h3><p class="empty">לא נרשמו נתוני מיקום ביום הזה.</p></section>`;
  const span = r.elapsedEnd - r.ws;
  return `
    <section class="card zone-report reveal">
      <div class="card-head"><div><p class="eyebrow">אזור · ${s.fence?.name || 'אזור'}</p><h3>יציאות וחזרות</h3></div></div>
      <div class="zone-split">
        <div class="split-bar"><i class="in" style="width:${(f.insideMs / span) * 100}%"></i><i class="out" style="width:${(f.outsideMs / span) * 100}%"></i></div>
        <div class="split-legend"><span><i class="in"></i>בפנים ${duration(f.insideMs, { short: true })}</span><span><i class="out"></i>בחוץ ${duration(f.outsideMs, { short: true })}</span></div>
      </div>
      <div class="zstats">
        <div><b data-count="${f.exits}">0</b><span>יציאות</span></div>
        <div><b>${f.longest ? duration(f.longest.duration, { short: true }) : '—'}</b><span>הארוכה</span></div>
        <div><b>${f.trips.length ? duration(f.avgTrip, { short: true }) : '—'}</b><span>ממוצע</span></div>
        <div><b>${f.firstExit ? clock(f.firstExit) : '—'}</b><span>יציאה ראשונה</span></div>
      </div>
      <ol class="trips">${f.trips.map((t, i) => `
        <li style="--i:${i}">
          <span class="dot ${t.ongoing ? 'live' : ''}"></span>
          <div><b>${t.startedOutside ? 'הגעה' : clock(t.start)} ← ${t.ongoing ? 'עדיין בחוץ' : t.untilWindowEnd ? 'סוף היום' : clock(t.end)}</b>
          <span class="sub">${duration(t.duration)} בחוץ${t.activeMin ? ` · ${t.activeMin} ד׳ הליכה` : ''}${t.startedOutside ? ' · היום התחיל בחוץ' : ''}${t.untilWindowEnd ? ' · עדיין בחוץ בסוף המעקב' : ''}${t.inferredStart || t.inferredEnd ? ' · <em>זמן משוער</em>' : ''}</span></div>
          <span class="tbar"><i class="grow-x" style="width:${Math.max(4, (t.duration / (f.longest?.duration || 1)) * 100)}%;--i:${i}"></i></span>
        </li>`).join('')}</ol>
    </section>`;
}

function weekSummary(week, metric) {
  const obs = week.filter((w) => w.observed);
  if (!obs.length) return 'עדיין אין ימים מתועדים השבוע.';
  const avg = obs.reduce((a, w) => a + w[metric], 0) / obs.length;
  const best = obs.reduce((b, w) => (w[metric] > b[metric] ? w : b));
  const name = metric === 'steps' ? 'צעדים' : metric === 'activeMin' ? 'דקות פעילות' : 'ציון';
  return `ממוצע ${Math.round(avg).toLocaleString()} ${name} · הכי טוב ב${new Date(best.day + 'T12:00').toLocaleDateString('he-IL', { weekday: 'long' })}. הקו המקווקו = ממוצע.`;
}

function patternText(sums, startHour) {
  const cols = sums[0]?.hours.length ?? 0;
  const avg = Array.from({ length: cols }, (_, i) => {
    const v = sums.map((s) => s.hours[i]).filter((x) => x != null);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  });
  const valid = avg.map((v, i) => [v, i]).filter(([v]) => v != null);
  if (valid.length < 2) return 'דפוסים יופיעו אחרי כמה ימי מעקב.';
  const hi = valid.reduce((b, x) => (x[0] > b[0] ? x : b));
  const lo = valid.reduce((b, x) => (x[0] < b[0] ? x : b));
  const h = (i) => clock(new Date(2000, 0, 1, startHour + i).getTime());
  return `לאורך ${sums.filter((s) => s.observed).length} ימים, את/ה הכי פעיל/ה בדרך כלל סביב ${h(hi[1])} והכי רגוע/ה סביב ${h(lo[1])}.`;
}
