// Data layer. Two interchangeable stores with the same interface:
//   LocalStore    – demo mode, data lives in this browser only
//   FirebaseStore – real sync between both phones (Firestore)
//
// Interface: init(), subscribe(cb) -> unsubscribe, addEntry(e) -> id,
//            removeEntry(id), updateSettings(patch), settings, mode

const FIREBASE_VERSION = '10.12.2';

// Point values come from the research summarised in the app's Rulebook screen.
export const DEFAULT_QUESTS = () => [
  // BODY
  { id: 'cardio', label: 'Workout 30+ min', pts: 20, cat: 'body', for: 'both', max: 1 },
  { id: 'strength', label: 'Strength training', pts: 20, cat: 'body', for: 'both', max: 1 },
  { id: 'steps', label: '7,000+ steps', pts: 10, cat: 'body', for: 'both', max: 1 },
  // MIND (max: 0 = no daily limit)
  { id: 'deepwork', label: 'Deep study 1h', pts: 15, cat: 'mind', for: 'both', max: 0 },
  { id: 'book', label: 'Read a book 20 min', pts: 5, cat: 'mind', for: 'both', max: 1 },
  { id: 'journal', label: 'Journal', pts: 5, cat: 'mind', for: 'both', max: 1 },
  { id: 'music', label: 'Play an instrument', pts: 5, cat: 'mind', for: 'both', max: 1 },
  { id: 'puzzle', label: 'Puzzle', pts: 5, cat: 'mind', for: 'both', max: 1 },
  { id: 'cardtrick', label: 'Card trick practice', pts: 5, cat: 'mind', for: 'p1', max: 1 },
  { id: 'poem', label: 'Write a poem', pts: 10, cat: 'mind', for: 'p2', max: 1 },
  // SELF-CARE
  { id: 'teeth', label: 'Brush teeth', pts: 3, cat: 'care', for: 'both', max: 2 },
  { id: 'skincare', label: 'Skincare', pts: 3, cat: 'care', for: 'both', max: 2 },
  { id: 'bed', label: 'Make the bed', pts: 3, cat: 'care', for: 'both', max: 1 },
  // HOME
  { id: 'clean', label: 'Clean the house', pts: 15, cat: 'home', for: 'both', max: 1 },
  { id: 'dishes', label: 'Do the dishes', pts: 5, cat: 'home', for: 'both', max: 2 },
  { id: 'laundry', label: 'Do the laundry', pts: 5, cat: 'home', for: 'both', max: 1 },
  { id: 'cook', label: 'Cook a home meal', pts: 10, cat: 'home', for: 'both', max: 2 },
];

// price = planned weekday price, weekend = planned Sat/Sun price,
// slip = penalty if it happened unplanned (doubled once over the weekly cap),
// cap = max per week, rank = minimum rank index to unlock, weekendOnly = can only be planned Fri-Sun
export const DEFAULT_TREATS = () => [
  { id: 'sweet', label: 'Small sweet', group: 'food', price: 10, weekend: 10, slip: 20, cap: 5, rank: 0 },
  { id: 'dessert', label: 'Dessert', group: 'food', price: 25, weekend: 15, slip: 50, cap: 2, rank: 0 },
  { id: 'soda', label: 'Sugary drink', group: 'food', price: 15, weekend: 15, slip: 30, cap: 2, rank: 0 },
  { id: 'takeout', label: 'Takeout', group: 'food', price: 50, weekend: 35, slip: 100, cap: 2, rank: 0 },
  { id: 'beer', label: 'Beer / drink', group: 'drinks', price: 15, weekend: 10, slip: 30, cap: 4, rank: 0, weekendOnly: true },
  { id: 'gaming', label: 'Gaming 2h', group: 'fun', price: 30, weekend: 15, slip: 45, cap: 4, rank: 0 },
  { id: 'show', label: 'Show night', group: 'fun', price: 25, weekend: 15, slip: 40, cap: 4, rank: 0 },
  { id: 'lazy', label: 'Lazy morning', group: 'fun', price: 40, weekend: 25, slip: 60, cap: 1, rank: 0 },
  { id: 'feast', label: 'Feast night', group: 'unlock', price: 70, weekend: 55, slip: null, cap: 1, rank: 2 },
  { id: 'marathon', label: 'Marathon day', group: 'unlock', price: 90, weekend: 70, slip: null, cap: 1, rank: 2 },
  { id: 'favor', label: 'A favor', group: 'unlock', price: 80, weekend: 80, slip: null, cap: 1, rank: 2 },
  { id: 'gift', label: 'A small gift', group: 'unlock', price: 250, weekend: 250, slip: null, cap: 1, rank: 4 },
  { id: 'visitday', label: 'Plan a visit day', group: 'unlock', price: 300, weekend: 300, slip: null, cap: 1, rank: 4 },
];

export const DEFAULT_SETTINGS = () => ({
  version: 7,
  createdAt: Date.now(),
  resetAt: 0,
  names: { p1: '', p2: '' },
  lines: { p1: null, p2: null },
  screen: { weekday: 120, weekend: 180 },
  harder: true,
  tz: 'Europe/Istanbul',
  quests: DEFAULT_QUESTS(),
  treats: DEFAULT_TREATS(),
});

// Upgrade settings saved by older versions. Returns null when nothing changes.
// v4: points reset + new quest list · v5: short treat names · v6: hobbies, unlimited deep study, no 日本語
// v7: trimmed Mind list (journal, puzzle, instrument)
export function migrateSettings(s) {
  if (s && s.version >= 7) return null;
  if (s && s.version === 6) return { ...s, version: 7, quests: trimMind(s.quests || []) };
  if (s && (s.version === 4 || s.version === 5)) {
    const defs = DEFAULT_QUESTS();
    const mind = defs.filter((q) => q.cat === 'mind');
    const kept = (s.quests || []).filter((q) => q.id !== 'japanese' && (q.custom || q.cat !== 'mind'));
    const customMind = (s.quests || []).filter((q) => q.custom && q.cat === 'mind');
    const quests = [...kept.filter((q) => q.cat === 'body'), ...mind, ...customMind, ...kept.filter((q) => q.cat !== 'body' && !(q.custom && q.cat === 'mind'))];
    return { ...s, version: 7, quests: trimMind(quests), treats: s.version === 4 ? DEFAULT_TREATS() : s.treats };
  }
  const d = DEFAULT_SETTINGS();
  const now = Date.now();
  return { ...d, createdAt: now, resetAt: now, names: s?.names || d.names };
}

// Keep custom quests and the user's order; swap the built-in Mind quests for the current defaults.
function trimMind(quests) {
  const mind = DEFAULT_QUESTS().filter((q) => q.cat === 'mind');
  const out = [];
  let placed = false;
  for (const q of quests) {
    if (q.cat === 'mind' && !q.custom) { if (!placed) { out.push(...mind); placed = true; } continue; }
    out.push(q);
  }
  if (!placed) out.push(...mind);
  return out;
}

const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
export function newCode(len = 16) {
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
}
export const uid = () => newCode(12);

export async function createStore(code) {
  const cfg = window.FIREBASE_CONFIG;
  const store = cfg ? new FirebaseStore(code, cfg) : new LocalStore(code);
  await store.init();
  return store;
}

class LocalStore {
  constructor(code) {
    this.mode = 'demo';
    this.key = 'pc:data:' + code;
    this.listeners = new Set();
    window.addEventListener('storage', (e) => { if (e.key === this.key) this.emit(); });
  }
  read() {
    try { return JSON.parse(localStorage.getItem(this.key)); } catch { return null; }
  }
  write(d) {
    try { localStorage.setItem(this.key, JSON.stringify(d)); } catch { this.mem = d; }
    this.mem = d;
    this.emit();
  }
  data() { return this.read() || this.mem; }
  async init() {
    if (!this.data()) this.write({ settings: DEFAULT_SETTINGS(), entries: [] });
  }
  get settings() { return this.data().settings; }
  snapshot() {
    const d = this.data();
    return { settings: d.settings, entries: [...d.entries].sort((a, b) => b.ts - a.ts), mode: this.mode, push: {} };
  }
  subscribe(cb) {
    this.listeners.add(cb);
    cb(this.snapshot());
    return () => this.listeners.delete(cb);
  }
  emit() { const s = this.snapshot(); this.listeners.forEach((f) => f(s)); }
  async addEntry(e) {
    const d = this.data();
    const id = uid();
    d.entries.push({ ...e, id });
    this.write(d);
    return id;
  }
  async removeEntry(id) {
    const d = this.data();
    d.entries = d.entries.filter((e) => e.id !== id);
    this.write(d);
  }
  async savePushToken() { throw new Error('Notifications need the synced version (Firebase).'); }
  async updateSettings(patch) {
    const d = this.data();
    d.settings = { ...d.settings, ...patch };
    this.write(d);
  }
}

class FirebaseStore {
  constructor(code, cfg) {
    this.mode = 'synced';
    this.code = code;
    this.cfg = cfg;
    this.listeners = new Set();
    this._settings = null;
    this.entries = [];
  }
  async init() {
    const base = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}`;
    const [appMod, authMod, fs] = await Promise.all([
      import(`${base}/firebase-app.js`),
      import(`${base}/firebase-auth.js`),
      import(`${base}/firebase-firestore.js`),
    ]);
    this.fs = fs;
    const app = appMod.initializeApp(this.cfg);
    this.app = app;
    this.base = base;
    await authMod.signInAnonymously(authMod.getAuth(app));
    let db;
    try {
      db = fs.initializeFirestore(app, { localCache: fs.persistentLocalCache() });
    } catch {
      db = fs.getFirestore(app);
    }
    this.db = db;
    this.root = fs.doc(db, 'couples', this.code);
    const snap = await fs.getDoc(this.root);
    if (!snap.exists() || !snap.data().settings) {
      await fs.setDoc(this.root, { settings: DEFAULT_SETTINGS() }, { merge: true });
      this._settings = DEFAULT_SETTINGS();
    } else {
      this._settings = snap.data().settings;
    }
    fs.onSnapshot(this.root, (s) => {
      if (s.exists() && s.data().settings) { this._settings = s.data().settings; this.push = s.data().push || {}; this.emit(); }
    });
    const q = fs.query(fs.collection(this.root, 'entries'), fs.orderBy('ts', 'desc'), fs.limit(2000));
    fs.onSnapshot(q, (qs) => {
      this.entries = qs.docs.map((d) => ({ id: d.id, ...d.data() }));
      this.emit();
    });
  }
  get settings() { return this._settings; }
  snapshot() { return { settings: this._settings, entries: this.entries, mode: this.mode, push: this.push || {} }; }
  // Web push: get this device's FCM token and remember it under push.<who> in the couple's document.
  async savePushToken(who, registration) {
    const vapidKey = window.FIREBASE_VAPID_KEY;
    if (!vapidKey) throw new Error('Notifications aren\'t set up yet (missing VAPID key in config.js).');
    const m = await import(`${this.base}/firebase-messaging.js`);
    if (!(await m.isSupported())) throw new Error('This browser can\'t receive notifications. On iPhone, open the app from the home screen icon.');
    const token = await m.getToken(m.getMessaging(this.app), { vapidKey, serviceWorkerRegistration: registration });
    if (!token) throw new Error('No notification token was issued.');
    await this.fs.setDoc(this.root, { push: { [who]: this.fs.arrayUnion(token) } }, { merge: true });
    return token;
  }
  subscribe(cb) {
    this.listeners.add(cb);
    cb(this.snapshot());
    return () => this.listeners.delete(cb);
  }
  emit() { const s = this.snapshot(); this.listeners.forEach((f) => f(s)); }
  async addEntry(e) {
    // Create the id locally so it works instantly, even offline; Firestore syncs it later.
    const ref = this.fs.doc(this.fs.collection(this.root, 'entries'));
    this.fs.setDoc(ref, e).catch((err) => console.error('[sync] add failed', err));
    return ref.id;
  }
  async removeEntry(id) {
    this.fs.deleteDoc(this.fs.doc(this.root, 'entries', id)).catch((err) => console.error('[sync] delete failed', err));
  }
  async updateSettings(patch) {
    this._settings = { ...this._settings, ...patch };
    this.emit();
    this.fs.setDoc(this.root, { settings: this._settings }, { merge: true })
      .catch((err) => console.error('[sync] settings failed', err));
  }
}
