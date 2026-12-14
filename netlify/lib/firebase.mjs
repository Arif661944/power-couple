// Shared server helpers. Needs these Netlify environment variables:
//   FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY  (from a Firebase service account key)
//   FIREBASE_PROJECT_ID (optional, defaults to the project in config.js)
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';

export const TZ = 'Europe/Istanbul';
process.env.TZ = TZ; // so the shared game logic computes days in Turkish time

export function db() {
  if (!getApps().length) {
    const email = process.env.FIREBASE_CLIENT_EMAIL, key = process.env.FIREBASE_PRIVATE_KEY;
    if (!email || !key) throw new Error('Server is missing FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY');
    initializeApp({ credential: cert({ projectId: process.env.FIREBASE_PROJECT_ID || 'coupleapp-ae6f2', clientEmail: email, privateKey: key.replace(/\\n/g, '\n') }) });
  }
  return getFirestore();
}

export const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } });
export const validCode = (c) => typeof c === 'string' && /^[a-z0-9]{8,32}$/.test(c);
export const validWho = (w) => w === 'p1' || w === 'p2';

export async function readBody(req) {
  const text = await req.text();
  try { return JSON.parse(text); } catch { return Object.fromEntries(new URLSearchParams(text)); }
}

export async function loadCouple(code) {
  const ref = db().collection('couples').doc(code);
  const snap = await ref.get();
  if (!snap.exists) return null;
  return { ref, data: snap.data() };
}

// Send a push notification to every device registered for `who`. Drops tokens that no longer work.
export async function pushTo(couple, who, title, body) {
  const tokens = couple.data.push?.[who] || [];
  if (!tokens.length) return { sent: 0 };
  const res = await getMessaging().sendEachForMulticast({
    tokens,
    webpush: { notification: { title, body, icon: '/icon-192.png' }, fcmOptions: { link: '/' } },
    data: { title, body },
  });
  const dead = res.responses.map((r, i) => (!r.success && /registration-token-not-registered|invalid-argument|invalid-registration-token/.test(r.error?.code || '') ? tokens[i] : null)).filter(Boolean);
  if (dead.length) await couple.ref.set({ push: { [who]: FieldValue.arrayRemove(...dead) } }, { merge: true });
  return { sent: res.successCount };
}
