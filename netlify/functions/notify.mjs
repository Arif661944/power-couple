// POST {code, who, title, body}: the app calls this so your partner gets an alert when you log something.
import { json, readBody, validCode, validWho, loadCouple, pushTo } from '../lib/firebase.mjs';

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const { code, who, title, body } = await readBody(req);
  if (!validCode(code) || !validWho(who) || !body) return json({ error: 'bad request' }, 400);
  const couple = await loadCouple(code);
  if (!couple) return json({ error: 'unknown space' }, 404);
  if (couple.data.settings?.solo) return json({ ok: true, sent: 0, skipped: 'single-person journal' });
  const to = who === 'p1' ? 'p2' : 'p1';
  const r = await pushTo(couple, to, String(title || 'Power Couple').slice(0, 60), String(body).slice(0, 180));
  return json({ ok: true, ...r });
};
