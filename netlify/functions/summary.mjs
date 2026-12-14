// GET ?code=...&who=p1: small JSON summary for the Scriptable home-screen widget.
import { json, validCode, validWho, loadCouple } from '../lib/firebase.mjs';
import { compute, RANKS } from '../../public/logic.js';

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
  return json({
    title: who === 'p2' ? 'THE APOTHECARY' : 'TRAINING ARC',
    me: { name: s.names?.[who] || 'You', week: me.week, balance: me.bal, rank: RANKS[me.rank].r, today: me.todayEarn, checkin: !!me.checkinToday },
    them: { name: s.names?.[c.them] || 'Partner', week: them.week },
  });
};
