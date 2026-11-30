// Pure conversion of iOS Core Motion history into Pulse samples (one per minute), so the
// same analytics run on native and web data. Unit-tested in tests/run.mjs.
//
// Input:  activities: [{ t, type, conf }]  — each starts a segment that lasts until the next
//         steps:      [{ start, end, steps }] — pedometer buckets (10 min)
// Output: { samples: [{ t, cls, intensity, cadence, span, src }], coverage: [{ start, end }] }

const MIN = 60_000;

/** iOS activity → Pulse class. Driving counts as still (you are seated). Unknown = not observed. */
export const TYPE_TO_CLS = { stationary: 'still', automotive: 'still', walking: 'walk', running: 'run', cycling: 'run', unknown: null };

export function toSamples({ activities = [], steps = [] }, from, to) {
  const acts = [...activities].sort((a, b) => a.t - b.t);
  const n = Math.max(0, Math.floor((to - from) / MIN));
  const cls = new Array(n).fill(null);

  // 1. Paint activity segments onto the minute grid (by minute midpoint).
  let k = 0;
  for (let m = 0; m < n; m++) {
    const mid = from + m * MIN + MIN / 2;
    while (k + 1 < acts.length && acts[k + 1].t <= mid) k++;
    const a = acts[k];
    if (!a || a.t > mid) continue;
    cls[m] = TYPE_TO_CLS[a.type] ?? null;
  }

  // 2. Distribute each step bucket over its walking/running minutes. A bucket with steps
  //    but no detected walking means short bouts the classifier missed: we mark that many
  //    of its minutes as light activity so the steps are still counted.
  const cadence = new Array(n).fill(0);
  for (const b of steps) {
    if (!b.steps) continue;
    const m0 = Math.max(0, Math.floor((b.start - from) / MIN));
    const m1 = Math.min(n, Math.ceil((b.end - from) / MIN));
    if (m1 <= m0) continue;
    let moving = [];
    for (let m = m0; m < m1; m++) if (cls[m] === 'walk' || cls[m] === 'run') moving.push(m);
    if (!moving.length) {
      const want = Math.min(m1 - m0, Math.max(1, Math.round(b.steps / 100)));
      for (let m = m0; m < m1 && moving.length < want; m++) { if (cls[m] !== 'walk') cls[m] = 'light'; moving.push(m); }
    }
    const perMin = b.steps / moving.length;
    moving.forEach((m) => { cadence[m] = perMin / 60; });
  }

  // 3. Emit samples + coverage segments.
  const samples = [];
  const coverage = [];
  let seg = null;
  for (let m = 0; m < n; m++) {
    const t = from + m * MIN;
    const c = cls[m];
    if (!c) { seg = null; continue; }
    if (!seg) { seg = { start: t, end: t + MIN }; coverage.push(seg); } else seg.end = t + MIN;
    const cad = cadence[m];
    const intensity = c === 'still' ? 0.06
      : c === 'light' ? Math.min(0.5, 0.3 + cad / 10)
      : c === 'walk' ? Math.min(0.8, 0.5 + cad / 8)
      : Math.min(1, 0.82 + cad / 30);
    samples.push({ t, cls: c, intensity: Math.round(intensity * 1000) / 1000, cadence: Math.round(cad * 1000) / 1000, span: MIN, src: 'cm' });
  }
  return { samples, coverage };
}
