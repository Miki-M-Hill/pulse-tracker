import { icon } from '../icons.js';
import { toast, $ } from '../dom.js';
import { settings } from '../../core/settings.js';
import { db } from '../../core/db.js';
import { seedDemo } from '../../analytics/demo.js';
import { invalidate } from '../../analytics/service.js';
import { clock, dayStart, dayKey, span } from '../../core/time.js';
import { isNative, call } from '../../native/bridge.js';
import { resetNativeSync } from '../../native/sync.js';

const hourOpts = (sel, from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i)
  .map((h) => `<option value="${h}" ${h === sel ? 'selected' : ''}>${h === 24 ? '24:00' : clock(dayStart(dayKey()) + h * 3600000)}</option>`).join('');

const PERM = { granted: 'מאושר', always: 'תמיד', whenInUse: 'רק בזמן שימוש', denied: 'נדחה', restricted: 'מוגבל', prompt: 'טרם נשאל', unavailable: 'לא זמין' };

export async function mountSettings(root, { tracker, query }) {
  const s = settings.get();
  const native = isNative ? await call('status').catch(() => null) : null;
  const notif = native ? native.notifications : typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const win = `${span(clock(dayStart(dayKey()) + s.startHour * 3600000), s.endHour === 24 ? '24:00' : clock(dayStart(dayKey()) + s.endHour * 3600000))}`;

  root.innerHTML = `
    <header class="top"><div><p class="eyebrow">העדפות</p><h1>הגדרות</h1></div></header>

    <section class="card list">
      <h3 class="list-h">${icon('clock')} חלון המעקב</h3>
      <div class="row-item"><span>התחלה</span><select id="sh">${hourOpts(s.startHour, 0, 23)}</select></div>
      <div class="row-item"><span>סיום</span><select id="eh">${hourOpts(s.endHour, 1, 24)}</select></div>
      <div class="row-item"><span>מנוחה = ללא תנועה לפחות</span><select id="rm">${[10, 15, 20, 30, 45, 60].map((m) => `<option value="${m}" ${m === s.restMinutes ? 'selected' : ''}>${m} דקות</option>`).join('')}</select></div>
    </section>

    ${native ? `
    <section class="card list">
      <h3 class="list-h">${icon('shield')} הרשאות</h3>
      <div class="row-item"><span>תנועה וכושר</span><em class="${native.motion === 'granted' ? 'ok' : ''}">${PERM[native.motion] ?? native.motion}</em></div>
      <div class="row-item"><span>מיקום (לאזור)</span><em class="${native.location === 'always' ? 'ok' : ''}">${PERM[native.location] ?? native.location}</em></div>
      <div class="row-item"><span>התראות על יציאה וחזרה</span><em class="${notif === 'granted' ? 'ok' : ''}">${PERM[notif] ?? notif}</em></div>
      <button class="row-item btnrow" id="ios-settings">${icon('settings')}<span>שינוי הרשאות בהגדרות האייפון</span>${icon('chevL')}</button>
    </section>` : `
    <section class="card list">
      <h3 class="list-h">${icon('bell')} התראות</h3>
      <div class="row-item"><span>התראות על יציאה וחזרה לאזור</span>
        ${notif === 'granted' ? '<em class="ok">פעיל</em>' : notif === 'unsupported' ? `<em>${standalone ? 'לא נתמך' : 'יש להוסיף למסך הבית'}</em>` : '<button class="btn small ghost" id="notif">הפעלה</button>'}</div>
    </section>`}

    <section class="card list">
      <h3 class="list-h">${icon('sparkle')} נתונים</h3>
      ${native ? '' : `
      <button class="row-item btnrow" id="demo">${icon('insights')}<span>טעינת שבועיים של נתונים לדוגמה</span>${icon('chevL')}</button>
      <button class="row-item btnrow" id="export">${icon('download')}<span>ייצוא הנתונים שלי (JSON)</span>${icon('chevL')}</button>`}
      <button class="row-item btnrow danger" id="wipe">${icon('trash')}<span>מחיקת כל הנתונים</span>${icon('chevL')}</button>
      <p class="sub small">הכול נשמר על המכשיר הזה בלבד. שום דבר לא נשלח לשרת.</p>
    </section>

    <section class="card how">
      ${native ? `
      <h3 class="list-h">${icon('battery')} איך פולס עוקב כל היום</h3>
      <ul>
        <li><b>האייפון רושם, פולס קורא.</b> שבב התנועה של האייפון מתעד הליכה, ריצה, נסיעה ומנוחה, וסופר צעדים — כל הזמן, גם כשפולס סגור. פולס קורא את ההיסטוריה הזו (עד 7 ימים אחורה) בכל פתיחה.</li>
        <li><b>כמעט בלי סוללה.</b> פולס לא מפעיל חיישנים בעצמו; הנתונים כבר נאספים על ידי iOS.</li>
        <li><b>אזור ברקע.</b> iOS מנטר את האזור ברמת המערכת ומעיר את פולס בכל יציאה או חזרה, גם כשהאפליקציה סגורה. iOS מדווח בדרך כלל תוך דקה–שלוש מהיציאה, לכן מומלץ רדיוס של 150 מ׳ לפחות.</li>
        <li><b>נסיעה נספרת כמנוחה,</b> כי בזמן נסיעה יושבים.</li>
      </ul>
      <p class="sub small">מוצג רק חלון הזמן ${win}.</p>` : `
      <h3 class="list-h">${icon('battery')} איך פולס חוסך בסוללה</h3>
      <ul>
        <li><b>רק בחלון הזמן.</b> החיישנים כבויים לגמרי מחוץ ל־${win}.</li>
        <li><b>דגימה בפרצים.</b> חיישן התאוצה פועל 5 שניות ואז נח 15–90 שניות — יותר כשאין תנועה.</li>
        <li><b>GPS לפי תנועה.</b> אין בקשות מיקום כשלא זזים; בזמן תנועה פולס בודק רק בתדירות שנדרשת כדי לתפוס יציאה מהאזור.</li>
      </ul>
      <h3 class="list-h">${icon('info')} מה אפליקציית רשת יכולה ולא יכולה</h3>
      <ul>
        <li>דפדפנים עוצרים אפליקציות שלא מוצגות על המסך. פולס מסמן את הפערים כ<em>לא נצפה</em> במקום לנחש, ובודק מיקום מיד כשחוזרים — יציאות שקרו בינתיים נרשמות עם זמן <em>משוער</em>.</li>
        <li>למעקב רציף: <b>אפליקציית האייפון</b> של פולס, או <b>מצב כיס</b> — מסך שחור ששומר את האפליקציה ערה.</li>
      </ul>`}
    </section>
    <p class="foot">פולס · ${native ? 'אפליקציית אייפון' : 'גרסת רשת'} 1.0</p>
  `;

  const num = (id) => Number($(id, root).value);
  const windowChanged = async () => { invalidate(); if (native) await resetNativeSync(); toast('חלון הזמן עודכן'); };
  $('#sh', root).addEventListener('change', async () => {
    if (num('#sh') >= s.endHour) { toast('ההתחלה חייבת להיות לפני הסיום'); $('#sh', root).value = s.startHour; return; }
    await settings.set({ startHour: num('#sh') }); s.startHour = num('#sh'); windowChanged();
  });
  $('#eh', root).addEventListener('change', async () => {
    if (num('#eh') <= s.startHour) { toast('הסיום חייב להיות אחרי ההתחלה'); $('#eh', root).value = s.endHour; return; }
    await settings.set({ endHour: num('#eh') }); s.endHour = num('#eh'); windowChanged();
  });
  $('#rm', root).addEventListener('change', async () => { await settings.set({ restMinutes: num('#rm') }); invalidate(); toast('נשמר'); });
  $('#notif', root)?.addEventListener('click', async () => { await Notification.requestPermission(); mountSettings(root, { tracker, query: '' }); });
  $('#ios-settings', root)?.addEventListener('click', () => call('openSettings'));

  const loadDemo = async () => {
    toast('יוצר ימים לדוגמה…');
    const fence = await seedDemo(db, 14);
    if (!settings.get().fence) await settings.set({ fence });
    invalidate();
    toast('הנתונים לדוגמה נטענו');
    location.hash = `#/insights/${dayKey()}`;
  };
  const askDemo = () => confirm('לטעון שבועיים של נתונים לדוגמה כדי לגלות את הניתוחים? זה יחליף כל מה שנרשם ב־14 הימים האחרונים.');
  $('#demo', root)?.addEventListener('click', () => { if (askDemo()) loadDemo(); });
  $('#export', root)?.addEventListener('click', async () => {
    const days = await db.days('samples');
    const out = { exported: new Date().toISOString(), settings: settings.get(), days: {} };
    for (const d of days) out.days[d] = { samples: await db.byDay('samples', d), fixes: await db.byDay('fixes', d), fence: await db.byDay('fence', d), coverage: await db.byDay('coverage', d) };
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(out)], { type: 'application/json' }));
    a.download = `pulse-export-${dayKey()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  });
  $('#wipe', root).addEventListener('click', async () => {
    const msg = native
      ? 'למחוק את כל הנתונים השמורים בפולס? אי אפשר לבטל. נתוני התנועה של 7 הימים האחרונים יקראו מחדש מהאייפון.'
      : 'למחוק את כל הפעילות והיציאות מהאזור מהמכשיר הזה? אי אפשר לבטל.';
    if (!confirm(msg)) return;
    await db.clearAll(); invalidate();
    if (native) { await db.setKV('nativeFenceSince', Date.now()); await resetNativeSync(); }
    toast('כל הנתונים נמחקו');
  });

  if (query === 'demo' && !native) {
    if (askDemo()) loadDemo(); else history.replaceState(null, '', '#/settings');
  }
}
