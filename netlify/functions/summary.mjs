// GET ?code=...&who=p1: small JSON summary for the Scriptable home-screen widget.
import { json, validCode, validWho, loadCouple } from '../lib/firebase.mjs';
import { compute, RANKS, dayKey, parseDay } from '../../public/logic.js';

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
  const left = [!me.checkinToday && 'check-in', !c.weekend && !me.bodyDays.has(c.today) && 'body quest'].filter(Boolean).join(' + ');
  const target = Number(s.pot?.target) || 1000;
  const days = s.pot?.date ? Math.ceil((parseDay(s.pot.date) - parseDay(dayKey(Date.now()))) / 864e5) : null;
  return json({
    title: who === 'p2' ? 'THE APOTHECARY' : 'TRAINING ARC',
    me: { name: s.names?.[who] || 'You', week: me.week, balance: me.bal, rank: RANKS[me.rank].r, minimum: me.todayMet, left: left ? `Left today: ${left}` : '' },
    them: { name: s.names?.[c.them] || 'Partner', week: them.week },
    pot: { name: s.pot?.name || 'Next visit', amount: c.pot.amount, target, days },
  });
};
