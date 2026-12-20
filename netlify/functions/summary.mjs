// GET ?code=...&who=p1: small JSON summary for the Scriptable home-screen widget.
import { json, validCode, validWho, loadCouple } from '../lib/firebase.mjs';
import { compute, RANKS, NAMES, dayKey } from '../../public/logic.js';

export default async (req) => {
  const u = new URL(req.url);
  const code = u.searchParams.get('code'), who = u.searchParams.get('who');
  if (!validCode(code) || !validWho(who)) return json({ error: 'bad request' }, 400);
  const couple = await loadCouple(code);
  if (!couple) return json({ error: 'unknown space' }, 404);
  const snap = await couple.ref.collection('entries').orderBy('ts', 'desc').limit(3000).get();
  const entries = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const s = couple.data.settings;
  const c = compute(s, entries, who);
  const me = c.P[who], them = c.P[c.them];
  const today = dayKey(Date.now()), since = Number(s.resetAt) || 0;
  const water = entries.filter((e) => e.kind === 'water' && e.who === who && (e.day || dayKey(e.ts)) === today && (e.ts || 0) >= since)
    .reduce((t, e) => t + (Number(e.ml) || 0), 0);
  return json({
    title: s.solo ? 'magis journal' : who === 'p2' ? 'THE APOTHECARY' : 'TRAINING ARC',
    me: { name: NAMES[who], week: me.week, balance: me.bal, rank: RANKS[me.rank].r, today: s.solo ? (me.todayGain || 0) - (me.todayLoss || 0) : me.todayEarn, checkin: !!me.checkinToday, water, streak: me.streak || 0 },
    them: { name: NAMES[c.them], week: them.week },
  });
};
