// Pulls motion history and zone crossings from the iOS app into IndexedDB, replacing the
// web-sensor data for those days (the phone's own history is complete and more accurate).
import { call, isNative } from './bridge.js';
import { toSamples } from './coremotion.js';
import { db } from '../core/db.js';
import { settings } from '../core/settings.js';
import { dayKey, shiftDay, windowFor } from '../core/time.js';
import { invalidate } from '../analytics/service.js';

const HISTORY_DAYS = 7; // iOS keeps 7 days of motion history

let running = null;

export function syncNative() {
  if (!isNative) return Promise.resolve(false);
  running ??= doSync().finally(() => { running = null; });
  return running;
}

async function doSync() {
  const { startHour, endHour } = settings.get();
  const now = Date.now();
  const today = dayKey(now);
  const done = await db.getKV('nativeSynced', {});
  let changed = false;

  for (let i = HISTORY_DAYS - 1; i >= 0; i--) {
    const day = shiftDay(today, -i);
    const [ws, we] = windowFor(day, startHour, endHour);
    const to = Math.min(we, now);
    if (to <= ws) continue;
    const key = `${startHour}-${endHour}`;
    if (done[day] === key) continue; // finished days only need importing once

    const hist = await call('motionHistory', { from: ws, to });
    if (hist.auth !== 'granted') break;
    const { samples, coverage } = toSamples(hist, ws, to);
    await db.deleteDayStore('samples', day);
    await db.deleteDayStore('coverage', day);
    await db.putMany('samples', samples.map((s) => ({ ...s, day })));
    await db.putMany('coverage', coverage.map((c) => ({ ...c, id: c.start, day, mode: 'iphone' })));
    if (to >= we) done[day] = key;
    changed = true;
  }
  await db.setKV('nativeSynced', done);

  // Zone crossings recorded by iOS region monitoring.
  const since = await db.getKV('nativeFenceSince', 0);
  const events = await call('fenceEvents', { since });
  if (events.length) {
    const fence = settings.get().fence;
    for (const e of events) {
      const day = dayKey(e.t);
      if (e.type === 'state') {
        // Initial inside/outside state when the zone was set: stored as a fix.
        await db.put('fixes', { t: e.t, day, lat: fence?.lat ?? 0, lng: fence?.lng ?? 0, acc: 0, inside: !!e.inside });
      } else {
        await db.put('fence', { t: e.t, day, type: e.type, inferred: false, lat: fence?.lat ?? 0, lng: fence?.lng ?? 0, src: 'ios' });
      }
    }
    await db.setKV('nativeFenceSince', Math.max(...events.map((e) => e.t)));
    changed = true;
  }
  if (changed) invalidate();
  return changed;
}

/** Re-import everything (e.g. after the tracking window changed). */
export async function resetNativeSync() {
  await db.setKV('nativeSynced', {});
  return syncNative();
}
