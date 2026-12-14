// Data layer. Two interchangeable stores with the same interface:
//   LocalStore    – demo mode, data lives in this browser only
//   FirebaseStore – real sync between both phones (Firestore)
//
// Interface: init(), subscribe(cb) -> unsubscribe, addEntry(e) -> id,
//            removeEntry(id), updateSettings(patch), settings, mode

const FIREBASE_VERSION = '10.12.2';

// Point values come from the research summarised in the app's Rulebook screen.
export const DEFAULT_QUESTS = () => [
  // BODY: any one of these meets the weekday Daily Minimum
  { id: 'cardio', label: 'Cardio / sport', pts: 20, cat: 'body', for: 'both', max: 3, type: 'minutes' },
  { id: 'strength', label: 'Strength training', pts: 20, cat: 'body', for: 'both', max: 1, type: 'minutes' },
  { id: 'steps', label: '7,000+ steps', pts: 10, cat: 'body', for: 'both', max: 1 },
  // MIND
  { id: 'deepwork', label: 'Deep study 60 min (phone in another room)', pts: 15, cat: 'mind', for: 'both', max: 2 },
  { id: 'japanese', label: '日本語 practice 15 min', pts: 10, cat: 'mind', for: 'p1', max: 1 },
  { id: 'cardtrick', label: 'Card trick practice 15 min', pts: 5, cat: 'mind', for: 'p1', max: 1 },
  { id: 'poem', label: 'Write 15 min (poem / journal)', pts: 10, cat: 'mind', for: 'p2', max: 1 },
  { id: 'book', label: 'Read a book 20 min (not on the phone)', pts: 5, cat: 'mind', for: 'both', max: 1 },
  // LIFE
  { id: 'cook', label: 'Cooked a home meal', pts: 10, cat: 'life', for: 'both', max: 2 },
];

// price = planned weekday price, weekend = planned Sat/Sun price,
// slip = penalty if it happened unplanned (doubled once over the weekly cap),
// cap = max per week, rank = minimum rank index to unlock, weekendOnly = can only be planned Fri-Sun
export const DEFAULT_TREATS = () => [
  { id: 'sweet', label: 'Small sweet (a cookie, a bit of chocolate)', group: 'food', price: 10, weekend: 10, slip: 20, cap: 5, rank: 0 },
  { id: 'dessert', label: 'Dessert', group: 'food', price: 25, weekend: 15, slip: 50, cap: 2, rank: 0 },
  { id: 'soda', label: 'Sugary drink (soda, sweet coffee)', group: 'food', price: 15, weekend: 15, slip: 30, cap: 2, rank: 0 },
  { id: 'takeout', label: 'Takeout / fast food meal', group: 'food', price: 50, weekend: 35, slip: 100, cap: 2, rank: 0 },
  { id: 'beer', label: 'Beer / drink (each)', group: 'drinks', price: 15, weekend: 10, slip: 30, cap: 4, rank: 0, weekendOnly: true },
  { id: 'gaming', label: 'Gaming session (2h)', group: 'fun', price: 30, weekend: 15, slip: 45, cap: 4, rank: 0 },
  { id: 'show', label: 'Show / anime night (2 episodes)', group: 'fun', price: 25, weekend: 15, slip: 40, cap: 4, rank: 0 },
  { id: 'lazy', label: 'Lazy morning (sleep in)', group: 'fun', price: 40, weekend: 25, slip: 60, cap: 1, rank: 0 },
  { id: 'feast', label: 'Takeout + dessert night', group: 'unlock', price: 70, weekend: 55, slip: null, cap: 1, rank: 2 },
  { id: 'marathon', label: 'Movie / anime marathon day', group: 'unlock', price: 90, weekend: 70, slip: null, cap: 1, rank: 2 },
  { id: 'favor', label: 'Your partner owes you a favor', group: 'unlock', price: 80, weekend: 80, slip: null, cap: 1, rank: 2 },
  { id: 'gift', label: 'A small gift from your partner', group: 'unlock', price: 250, weekend: 250, slip: null, cap: 1, rank: 4 },
  { id: 'visitday', label: 'You plan a whole day of the next visit', group: 'unlock', price: 300, weekend: 300, slip: null, cap: 1, rank: 4 },
];

export const DEFAULT_POT = () => ({ name: 'Next visit', target: 1000, date: '', reward: 'Something special together on the visit' });

export const DEFAULT_SETTINGS = () => ({
  version: 3,
  createdAt: Date.now(),
  names: { p1: '', p2: '' },
  lines: { p1: null, p2: null },
  stakePerDay: 10,
  screen: { weekday: 120, weekend: 180 },
  activeTarget: 150,
  harder: true,
  tz: 'Europe/Istanbul',
  pot: DEFAULT_POT(),
  quests: DEFAULT_QUESTS(),
  treats: DEFAULT_TREATS(),
});

// Upgrade settings saved by older versions of the app. Returns null when nothing changes.
export function migrateSettings(s) {
  if (s && s.version >= 3) return null;
  const d = DEFAULT_SETTINGS();
  if (!s || !s.version || s.version < 2) {
    return { ...d, createdAt: s?.createdAt || d.createdAt, names: s?.names || d.names, lines: s?.lines || d.lines };
  }
  // v2 -> v3: workouts become minutes-based; add pot, active target, difficulty.
  const quests = (s.quests || d.quests).map((q) => {
    if (q.id === 'cardio') return { ...q, label: 'Cardio / sport', type: 'minutes', max: 3 };
    if (q.id === 'strength') return { ...q, label: 'Strength training', type: 'minutes', max: 1 };
    return q;
  });
  return { ...s, version: 3, quests, activeTarget: s.activeTarget || 150, harder: s.harder ?? true, tz: s.tz || 'Europe/Istanbul', pot: s.pot || DEFAULT_POT() };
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
