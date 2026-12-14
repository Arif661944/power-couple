// POST {code, who, steps}: called by the iPhone Shortcut every evening with today's step count from Apple Health.
// Records the count, and logs the 7,000+ steps quest automatically (once a day).
import { json, readBody, validCode, validWho, loadCouple, pushTo } from '../lib/firebase.mjs';
import { dayKey } from '../../public/logic.js';

export function parseSteps(v) {
  let s = String(v ?? '').trim();
  s = s.replace(/[.,]\d{1,2}$/, '');   // drop a decimal part like "8123.0" or "8123,5"
  const digits = s.replace(/[^\d]/g, '');
  const n = digits ? Number(digits) : NaN;
  return Number.isFinite(n) ? n : NaN;
}

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const { code, who, steps } = await readBody(req);
  const n = parseSteps(steps);
  if (!validCode(code) || !validWho(who) || !(n >= 0) || n > 200000) return json({ error: 'bad request' }, 400);
  const couple = await loadCouple(code);
  if (!couple) return json({ error: 'unknown space' }, 404);
  const day = dayKey(Date.now()), ts = Date.now();
  const entries = couple.ref.collection('entries');
  await entries.doc(`stepcount-${who}-${day}`).set({ who, kind: 'stepcount', steps: n, day, ts, pts: 0, label: `Steps: ${n.toLocaleString('en-US')}` });
  let logged = false;
  if (n >= 7000) {
    const today = await entries.where('day', '==', day).get();
    const already = today.docs.some((d) => { const e = d.data(); return e.who === who && e.kind === 'earn' && e.questId === 'steps'; });
    if (!already) {
      const q = (couple.data.settings?.quests || []).find((x) => x.id === 'steps');
      const pts = q?.pts || 10;
      await entries.doc(`autosteps-${who}-${day}`).set({ who, kind: 'earn', questId: 'steps', cat: 'body', auto: true, steps: n, label: `7,000+ steps (auto: ${n.toLocaleString('en-US')})`, pts, day, ts });
      logged = true;
      const name = couple.data.settings?.names?.[who] || 'Your partner';
      await pushTo(couple, who === 'p1' ? 'p2' : 'p1', 'Power Couple', `${name}: ${n.toLocaleString('en-US')} steps today (+${pts})`).catch(() => {});
    }
  }
  return json({ ok: true, steps: n, logged, message: n >= 7000 ? (logged ? 'Steps quest logged!' : 'Already logged today.') : `${7000 - n} steps to go.` });
};
