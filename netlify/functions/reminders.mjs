// Runs every hour. Sends reminders in Turkish time:
//   10:00 check-in · 11:00 yesterday's check-in closes at noon · 21:00 Daily Minimum · Sunday 19:00 review & plans
import { db, loadCouple, pushTo, TZ } from '../lib/firebase.mjs';
import { dayKey, addDays, minimumStatus } from '../../public/logic.js';

export const config = { schedule: '@hourly' };

export default async () => {
  const now = new Date();
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hour12: false }).format(now)) % 24;
  const weekday = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'short' }).format(now);
  if (![10, 11, 19, 21].includes(hour)) return;
  const today = dayKey(now), yesterday = addDays(today, -1);
  const couples = await db().collection('couples').get();
  for (const doc of couples.docs) {
    const couple = await loadCouple(doc.id);
    const s = couple?.data.settings;
    if (!s || !couple.data.push) continue;
    const snap = await couple.ref.collection('entries').where('day', 'in', [today, yesterday]).get();
    const entries = snap.docs.map((d) => d.data());
    for (const who of ['p1', 'p2']) {
      if (!(couple.data.push[who] || []).length) continue;
      const st = minimumStatus(s, entries, who, today);
      let msg = null;
      if (hour === 10 && !st.checkin) msg = 'Morning check-in: 30 seconds, and it keeps today\'s stake safe.';
      if (hour === 11 && !minimumStatus(s, entries, who, yesterday).checkin && yesterday >= dayKey(s.createdAt || 0)) msg = 'You missed yesterday\'s check-in. You can still fill it in until 12:00.';
      if (hour === 21 && !st.met) msg = `Daily Minimum not done yet: ${[!st.checkin && 'check-in', !st.body && 'one body quest'].filter(Boolean).join(' + ')}. 3 hours left.`;
      if (hour === 19 && weekday === 'Sun') msg = 'Sunday review is ready. Take 5 minutes to look back and write next week\'s if-then plans.';
      if (msg) await pushTo(couple, who, 'Power Couple', msg).catch((e) => console.error('push failed', e.message));
    }
  }
};
