// Runs every hour. Sends reminders in Turkish time:
//   10:00 check-in · 21:00 nudge if nothing logged today · Sunday 19:00 weekly review
import { db, loadCouple, pushTo, TZ } from '../lib/firebase.mjs';
import { dayKey } from '../../public/logic.js';

export const config = { schedule: '@hourly' };

export default async () => {
  const now = new Date();
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hour12: false }).format(now)) % 24;
  const weekday = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'short' }).format(now);
  if (![10, 19, 21].includes(hour)) return;
  const today = dayKey(now);
  const couples = await db().collection('couples').get();
  for (const doc of couples.docs) {
    const couple = await loadCouple(doc.id);
    const s = couple?.data.settings;
    if (!s || !couple.data.push) continue;
    const snap = await couple.ref.collection('entries').where('day', '==', today).get();
    const entries = snap.docs.map((d) => d.data());
    for (const who of s.solo ? ['p1'] : ['p1', 'p2']) {
      if (!(couple.data.push[who] || []).length) continue;
      const mine = entries.filter((e) => e.who === who && (s.resetAt ? e.ts >= s.resetAt : true));
      const checkin = mine.some((e) => e.kind === 'checkin');
      const any = mine.some((e) => e.kind === 'earn' || e.kind === 'checkin');
      let msg = null;
      if (hour === 10 && !checkin) msg = 'Morning check-in: 10 seconds, up to +25.';
      if (hour === 21 && !any) msg = 'Nothing logged today yet. A quick quest before bed?';
      if (hour === 19 && weekday === 'Sun') msg = s.solo ? 'Sunday: a good time to look back at your week (Trackers → Week) and carry open tasks over.' : 'Last day of the week! Check the versus and your weekly review.';
      if (msg) await pushTo(couple, who, s.solo ? 'magis journal' : 'Power Couple', msg).catch((e) => console.error('push failed', e.message));
    }
  }
};
