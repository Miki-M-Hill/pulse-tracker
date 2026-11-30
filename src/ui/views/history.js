// History: a month calendar coloured by daily score, month totals, and a list of every
// recorded day. Tapping any day opens its full report in Insights.
import { icon } from '../icons.js';
import { reveal, $ } from '../dom.js';
import { reportFor, daysWithData } from '../../analytics/service.js';
import { summarize } from '../../analytics/analyze.js';
import { dayKey, duration, MIN } from '../../core/time.js';
import { COLOR } from '../charts.js';

const pad = (n) => String(n).padStart(2, '0');
const monthKey = (d) => d.slice(0, 7);
const shiftMonth = (m, k) => { const [y, mo] = m.split('-').map(Number); const d = new Date(y, mo - 1 + k, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
const monthDays = (m) => { const [y, mo] = m.split('-').map(Number); const n = new Date(y, mo, 0).getDate(); return Array.from({ length: n }, (_, i) => `${m}-${pad(i + 1)}`); };

/** Mini score ring for list rows and calendar cells. */
function miniRing(score, size = 44, stroke = 4) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, score)) / 100;
  return `<svg class="mini-ring" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" class="mr-track" stroke-width="${stroke}"/>
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" class="mr-val" stroke-width="${stroke}" stroke-dasharray="${(c * v).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 ${size / 2} ${size / 2})"/>
  </svg>`;
}

function mixBar(mix) {
  const total = Object.values(mix).reduce((a, b) => a + b, 0) || 1;
  return `<span class="mixbar">${['walk', 'run', 'light', 'still'].filter((k) => mix[k]).map((k) => `<i style="width:${(mix[k] / total) * 100}%;background:${COLOR[k]}"></i>`).join('')}</span>`;
}

export function mountHistory(root, { params }) {
  let alive = true;
  const today = dayKey();
  const month = /^\d{4}-\d{2}$/.test(params[0] || '') ? params[0] : monthKey(today);

  (async () => {
    const recorded = new Set(await daysWithData());
    const days = monthDays(month).filter((d) => d <= today);
    const sums = await Promise.all(days.map(async (d) => (recorded.has(d) ? summarize(await reportFor(d)) : null)));
    if (!alive) return;
    const byDay = Object.fromEntries(days.map((d, i) => [d, sums[i]]));
    const tracked = sums.filter((s) => s && s.observed);
    const avg = (k) => (tracked.length ? tracked.reduce((a, s) => a + s[k], 0) / tracked.length : 0);
    const best = tracked.reduce((b, s) => (!b || s.score > b.score ? s : b), null);
    const totalSteps = tracked.reduce((a, s) => a + s.steps, 0);
    const totalAway = tracked.reduce((a, s) => a + s.outsideMs, 0);

    const [y, mo] = month.split('-').map(Number);
    const first = new Date(y, mo - 1, 1);
    const lead = (first.getDay() + 6) % 7; // Monday-first calendar
    const monthName = first.toLocaleDateString([], { month: 'long', year: 'numeric' });
    const isCurrent = month === monthKey(today);
    const allDays = [...recorded].sort().reverse();
    const earliest = allDays[allDays.length - 1];

    const cells = [
      ...Array.from({ length: lead }, () => '<span class="cal-cell blank"></span>'),
      ...monthDays(month).map((d) => {
        const s = byDay[d];
        const n = Number(d.slice(8));
        if (d > today) return `<span class="cal-cell future"><b>${n}</b></span>`;
        if (!s || !s.observed) return `<span class="cal-cell empty ${d === today ? 'today' : ''}"><b>${n}</b></span>`;
        return `<a class="cal-cell has ${d === today ? 'today' : ''}" href="#/insights/${d}" style="--s:${s.score / 100}" data-tip="<b>${new Date(d + 'T12:00').toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}</b><br>Score ${s.score} · ${s.steps.toLocaleString()} steps<br>${Math.round(s.coverage * 100)}% observed">${miniRing(s.score, 34, 3)}<b>${n}</b></a>`;
      }),
    ].join('');

    const list = [...days].reverse().filter((d) => byDay[d]?.observed).map((d, i) => {
      const s = byDay[d];
      return `<a class="hist-row" href="#/insights/${d}" style="--i:${i}">
        <span class="hr-ring">${miniRing(s.score)}<em>${s.score}</em></span>
        <span class="hr-main">
          <b>${d === today ? 'Today' : new Date(d + 'T12:00').toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' })}</b>
          <span class="hr-stats"><span>${icon('steps')}${s.steps.toLocaleString()}</span><span>${icon('walk')}${duration(s.activeMin * MIN, { short: true })}</span>${s.exits || s.outsideMs ? `<span>${icon('zone')}${duration(s.outsideMs, { short: true })}</span>` : ''}</span>
          ${mixBar(s.mix)}
        </span>
        <span class="hr-cov ${s.coverage < 0.6 ? 'low' : ''}">${Math.round(s.coverage * 100)}%<small>seen</small></span>
      </a>`;
    }).join('');

    root.innerHTML = `
      <header class="top"><div><p class="eyebrow">${allDays.length} day${allDays.length === 1 ? '' : 's'} recorded</p><h1>History</h1></div></header>

      <section class="card reveal">
        <div class="cal-head">
          <a class="round ${earliest && month <= monthKey(earliest) ? 'disabled' : ''}" href="#/history/${shiftMonth(month, -1)}" aria-label="Previous month">${icon('chevL')}</a>
          <h3>${monthName}</h3>
          <a class="round ${isCurrent ? 'disabled' : ''}" href="#/history/${shiftMonth(month, 1)}" aria-label="Next month">${icon('chevR')}</a>
        </div>
        <div class="cal">
          ${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((w) => `<span class="cal-dow">${w}</span>`).join('')}
          ${cells}
        </div>
        <p class="sub small cal-key">Ring = activity score. Tap a day for its full report.</p>
      </section>

      ${tracked.length ? `
      <section class="kpis reveal">
        <div class="kpi" style="--pc:var(--c-walk)"><span class="k-ic">${icon('calendar')}</span><b data-count="${tracked.length}">0</b><span>days tracked</span></div>
        <div class="kpi" style="--pc:var(--c-walk)"><span class="k-ic">${icon('sparkle')}</span><b data-count="${Math.round(avg('score'))}">0</b><span>avg score</span></div>
        <div class="kpi" style="--pc:var(--c-walk)"><span class="k-ic">${icon('steps')}</span><b data-count="${Math.round(avg('steps'))}">0</b><span>avg steps</span></div>
        <div class="kpi" style="--pc:var(--c-light)"><span class="k-ic">${icon('walk')}</span><b data-count="${Math.round(avg('activeMin'))}" data-unit="dur">0</b><span>avg active</span></div>
        <div class="kpi" style="--pc:var(--c-zone)"><span class="k-ic">${icon('zone')}</span><b>${duration(totalAway, { short: true })}</b><span>away in total</span></div>
        <div class="kpi" style="--pc:var(--c-run)"><span class="k-ic">${icon('bolt')}</span><b>${best ? new Date(best.day + 'T12:00').toLocaleDateString([], { month: 'short', day: 'numeric' }) : '—'}</b><span>best day${best ? ` · ${best.score}` : ''}</span></div>
      </section>
      <p class="sub small month-steps">${totalSteps.toLocaleString()} steps in ${monthName.split(' ')[0]}</p>

      <section class="card reveal">
        <p class="eyebrow">Every day</p><h3>${monthName.split(' ')[0]} at a glance</h3>
        <div class="hist-list">${list}</div>
      </section>` : `
      <section class="card empty-state reveal">
        <div class="cta-orb">${icon('calendar')}</div>
        <h3>No days recorded in ${monthName.split(' ')[0]}</h3>
        <p class="sub">${allDays.length ? 'Use the arrows to browse other months.' : 'Your history builds up automatically as Pulse tracks each day.'}</p>
      </section>`}
    `;
    reveal(root);
  })();

  return () => { alive = false; };
}
