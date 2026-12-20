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
  { id: 'cardio', label: 'Workout 30+ min', pts: 30, cat: 'body', for: 'both', max: 1 },
  { id: 'strength', label: 'Strength training', pts: 30, cat: 'body', for: 'both', max: 1 },
  { id: 'steps', label: '7,000+ steps', pts: 15, cat: 'body', for: 'both', max: 1 },
  // MIND
  // max = taps a day that count toward your rank (XP). Past it you can keep tapping: points, no XP.
  { id: 'deepwork', label: 'Deep study 1h', pts: 15, cat: 'mind', for: 'both', max: 4 },
  { id: 'book', label: 'Read a book 20 min', pts: 5, cat: 'mind', for: 'both', max: 1 },
  { id: 'journal', label: 'Journal', pts: 10, cat: 'mind', for: 'both', max: 1 },
  { id: 'gratitude', label: 'Write 3 good things', pts: 8, cat: 'mind', for: 'both', max: 1 },
  { id: 'meditate', label: 'Meditate 10 min', pts: 10, cat: 'mind', for: 'both', max: 1 },
  { id: 'nophone', label: 'Phone-free hour', pts: 10, cat: 'mind', for: 'both', max: 2 },
  { id: 'podcast', label: 'Podcast or documentary', pts: 8, cat: 'mind', for: 'both', max: 1 },
  { id: 'plantomorrow', label: 'Plan tomorrow', pts: 8, cat: 'mind', for: 'both', max: 1 },
  { id: 'planweek', label: 'Plan the week', pts: 12, cat: 'mind', for: 'both', max: 1 },
  { id: 'music', label: 'Play an instrument', pts: 12, cat: 'mind', for: 'both', max: 1 },
  { id: 'puzzle', label: 'Puzzle', pts: 10, cat: 'mind', for: 'both', max: 1 },
  { id: 'cardtrick', label: 'Card trick practice', pts: 12, cat: 'mind', for: 'p1', max: 1 },
  { id: 'poem', label: 'Write a poem', pts: 20, cat: 'mind', for: 'p2', max: 1 },
  // SELF-CARE
  { id: 'teeth', label: 'Brush teeth', pts: 5, cat: 'care', for: 'both', max: 2 },
  { id: 'floss', label: 'Floss', pts: 5, cat: 'care', for: 'both', max: 1 },
  { id: 'skincare', label: 'Skincare', pts: 6, cat: 'care', for: 'both', max: 2 },
  { id: 'shower', label: 'Shower', pts: 5, cat: 'care', for: 'both', max: 1 },
  { id: 'bed', label: 'Make the bed', pts: 6, cat: 'care', for: 'both', max: 1 },
  { id: 'vitamins', label: 'Vitamins / meds', pts: 5, cat: 'care', for: 'both', max: 1 },
  { id: 'breakfast', label: 'Proper breakfast', pts: 8, cat: 'care', for: 'both', max: 1 },
  { id: 'veg', label: 'Fruit & veg', pts: 6, cat: 'care', for: 'both', max: 2 },
  { id: 'stretch', label: 'Stretch 10 min', pts: 8, cat: 'care', for: 'both', max: 1 },
  { id: 'outside', label: 'Fresh air & daylight', pts: 8, cat: 'care', for: 'both', max: 1 },
  { id: 'groom', label: 'Nails & hair care', pts: 6, cat: 'care', for: 'both', max: 1 },
  { id: 'outfit', label: 'Lay out tomorrow’s clothes', pts: 5, cat: 'care', for: 'both', max: 1 },
  // HOME (living alone: it's all on you)
  { id: 'dishes', label: 'Do the dishes', pts: 10, cat: 'home', for: 'both', max: 2 },
  { id: 'cook', label: 'Cook a home meal', pts: 20, cat: 'home', for: 'both', max: 2 },
  { id: 'mealprep', label: 'Meal prep', pts: 20, cat: 'home', for: 'both', max: 1 },
  { id: 'groceries', label: 'Grocery shopping', pts: 12, cat: 'home', for: 'both', max: 1 },
  { id: 'tidy', label: 'Tidy up 10 min', pts: 8, cat: 'home', for: 'both', max: 2 },
  { id: 'trash', label: 'Take out the trash', pts: 6, cat: 'home', for: 'both', max: 1 },
  { id: 'kitchen', label: 'Wipe the kitchen', pts: 10, cat: 'home', for: 'both', max: 1 },
  { id: 'laundry', label: 'Do the laundry', pts: 12, cat: 'home', for: 'both', max: 1 },
  { id: 'fold', label: 'Fold & put away clothes', pts: 8, cat: 'home', for: 'both', max: 1 },
  { id: 'iron', label: 'Iron clothes', pts: 8, cat: 'home', for: 'both', max: 1 },
  { id: 'vacuum', label: 'Vacuum', pts: 12, cat: 'home', for: 'both', max: 1 },
  { id: 'mop', label: 'Mop the floors', pts: 12, cat: 'home', for: 'both', max: 1 },
  { id: 'dust', label: 'Dust', pts: 8, cat: 'home', for: 'both', max: 1 },
  { id: 'bathroom', label: 'Clean the bathroom', pts: 20, cat: 'home', for: 'both', max: 1 },
  { id: 'sheets', label: 'Change the bed sheets', pts: 12, cat: 'home', for: 'both', max: 1 },
  { id: 'fridge', label: 'Clean out the fridge', pts: 12, cat: 'home', for: 'both', max: 1 },
  // TOGETHER, from a distance (joint: one tap counts for both of you)
  { id: 'call', label: 'Video call 20+ min', pts: 15, cat: 'us', for: 'both', max: 1, joint: true },
  { id: 'game', label: 'Play a game together', pts: 20, cat: 'us', for: 'both', max: 1, joint: true },
  { id: 'movie', label: 'Watch a movie together', pts: 25, cat: 'us', for: 'both', max: 1, joint: true },
  { id: 'episode', label: 'Watch an episode together', pts: 10, cat: 'us', for: 'both', max: 2, joint: true },
  { id: 'ldate', label: 'Long-distance date night', pts: 35, cat: 'us', for: 'both', max: 1, joint: true },
  { id: 'callmeal', label: 'Eat together on call', pts: 15, cat: 'us', for: 'both', max: 2, joint: true },
  { id: 'cookcall', label: 'Cook the same recipe on call', pts: 25, cat: 'us', for: 'both', max: 1, joint: true },
  { id: 'workcall', label: 'Work out together on call', pts: 25, cat: 'us', for: 'both', max: 1, joint: true },
  { id: 'studycall', label: 'Study together on call', pts: 15, cat: 'us', for: 'both', max: 1, joint: true },
  { id: 'walkcall', label: 'Walk while on the phone', pts: 15, cat: 'us', for: 'both', max: 1, joint: true },
  { id: 'album', label: 'Listen to an album together', pts: 10, cat: 'us', for: 'both', max: 1, joint: true },
  { id: 'deeptalk', label: 'Deep-talk questions', pts: 20, cat: 'us', for: 'both', max: 1, joint: true },
  { id: 'samebook', label: 'Read the same book', pts: 10, cat: 'us', for: 'both', max: 1, joint: true },
  { id: 'planvisit', label: 'Plan the next visit', pts: 20, cat: 'us', for: 'both', max: 1, joint: true },
  { id: 'thanks', label: 'Send a thank-you note', pts: 10, cat: 'us', for: 'both', max: 1, action: 'note' },
  { id: 'surprise', label: 'Send a surprise or letter', pts: 25, cat: 'us', for: 'both', max: 1 },
];
// Built-in quests added in v8 (added to existing spaces by the migration).
const V8_QUESTS = ['date', 'talk', 'walk', 'cooktogether', 'thanks'];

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
  version: 11,
  solo: true,
  createdAt: Date.now(),
  resetAt: 0,
  names: { p1: '', p2: '' },
  lines: { p1: null, p2: null },
  screen: { weekday: 120, weekend: 180 },
  harder: true,
  tz: 'Europe/Istanbul',
  quests: DEFAULT_QUESTS(),
  treats: DEFAULT_TREATS(),
  tasks: {},            // id -> shared to-do / chore (a map so two phones can edit different tasks at once)
  goals: {},            // id -> shared goal
  team: { target: 500, since: '' }, // weekly combined target; since '' = switched off
  list: {},             // id -> shopping list item
});

// Upgrade settings saved by older versions. Returns null when nothing changes.
// v4: points reset + new quest list · v5: short treat names · v6: hobbies, unlimited deep study, no 日本語
// v7: trimmed Mind list (journal, puzzle, instrument)
// v8: Together quests, shared tasks & goals, team target
// v9: long-distance Together quests, full chore lists for living alone (Home, Self-care, Mind)
// v10: more points, daily XP caps on every quest, water moved to its own tracker, fewer chores
// v11: single-person bullet journal (no partner, no weekly winner)
export function migrateSettings(s) {
  if (s && s.version >= 11) return null;
  if (s && s.version === 10) return toV11(s);
  if (s && s.version === 9) return toV11(toV10(s));
  if (s && s.version === 8) return toV11(toV10(toV9(s)));
  if (s && s.version === 7) return toV11(toV10(toV9(toV8(s))));
  if (s && s.version === 6) return toV11(toV10(toV9(toV8({ ...s, version: 7, quests: trimMind(s.quests || []) }))));
  if (s && (s.version === 4 || s.version === 5)) {
    const defs = DEFAULT_QUESTS();
    const mind = defs.filter((q) => q.cat === 'mind');
    const kept = (s.quests || []).filter((q) => q.id !== 'japanese' && (q.custom || q.cat !== 'mind'));
    const customMind = (s.quests || []).filter((q) => q.custom && q.cat === 'mind');
    const quests = [...kept.filter((q) => q.cat === 'body'), ...mind, ...customMind, ...kept.filter((q) => q.cat !== 'body' && !(q.custom && q.cat === 'mind'))];
    return toV11(toV10(toV9(toV8({ ...s, version: 7, quests: trimMind(quests), treats: s.version === 4 ? DEFAULT_TREATS() : s.treats }))));
  }
  const d = DEFAULT_SETTINGS();
  const now = Date.now();
  return { ...d, createdAt: now, resetAt: now, names: s?.names || d.names };
}

function toV8(s) {
  const have = new Set((s.quests || []).map((q) => q.id));
  const add = DEFAULT_QUESTS().filter((q) => V8_QUESTS.includes(q.id) && !have.has(q.id));
  return { ...s, version: 8, quests: [...(s.quests || []), ...add], tasks: s.tasks || {}, goals: s.goals || {}, team: s.team || { target: 500, since: '' }, list: s.list || {}, currency: s.currency || '₺' };
}

// Swap in the new built-in Mind, Self-care, Home and Together lists. Keeps Body, custom quests,
// and edits to built-ins that are still in the list (points, hidden). Old in-person Together quests go.
function toV9(s) {
  const old = s.quests || [];
  const byId = new Map(old.map((q) => [q.id, q]));
  const defs = DEFAULT_QUESTS();
  const key = (q) => (q.cat === 'life' ? 'home' : q.cat);
  const out = old.filter((q) => key(q) === 'body');
  for (const k of ['mind', 'care', 'home', 'us']) {
    for (const d of defs.filter((q) => q.cat === k)) out.push(k === 'us' ? d : { ...d, ...(byId.get(d.id) || {}), cat: k });
    out.push(...old.filter((q) => q.custom && key(q) === k));
  }
  out.push(...old.filter((q) => !['body', 'mind', 'care', 'home', 'us'].includes(key(q))));
  return { ...s, version: 9, quests: out };
}

function toV11(s) { return { ...s, version: 11, solo: true }; }

// New points and daily XP caps for the built-in quests; drops the removed ones. Custom quests stay as they are.
const V10_DROP = ['voicenote', 'goodnight', 'water', 'windows', 'clean', 'plants', 'bills'];
function toV10(s) {
  const defs = new Map(DEFAULT_QUESTS().map((q) => [q.id, q]));
  const quests = (s.quests || []).filter((q) => q.custom || !V10_DROP.includes(q.id))
    .map((q) => (!q.custom && defs.has(q.id) ? { ...q, pts: defs.get(q.id).pts, max: defs.get(q.id).max } : q));
  return { ...s, version: 10, quests };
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

// ---------- which backend ----------
// 1. Firebase, when config.js has a project (the self-hosted install).
// 2. The artifact's shared database, when the page runs on claude.ai and the database is switched on:
//    both phones see the same data, live.
// 3. This browser only (demo mode).
let dbPromise = null;
const hasClaude = () => !!(window.claude && typeof window.claude.use === 'function');
// The page's helper object may be added a moment after the page starts, so wait up to 1.5 s for it.
const waitForClaude = () => new Promise((resolve) => {
  if (hasClaude()) return resolve(true);
  let n = 0;
  const t = setInterval(() => { if (hasClaude() || ++n > 30) { clearInterval(t); resolve(hasClaude()); } }, 50);
});
export function claudeDb(timeout = 10000) {
  if (dbPromise) return dbPromise;
  dbPromise = waitForClaude().then((ok) => (!ok ? null : Promise.race([
    Promise.resolve().then(() => window.claude.use('db')).catch(() => null),
    new Promise((r) => setTimeout(() => r(null), timeout)),
  ])));
  return dbPromise;
}
export async function backendKind() {
  if (window.FIREBASE_CONFIG) return 'synced';
  return (await claudeDb()) ? 'shared' : 'demo';
}

export async function createStore(code) {
  const cfg = window.FIREBASE_CONFIG;
  let store;
  if (cfg) store = new FirebaseStore(code, cfg);
  else {
    const db = await claudeDb();
    let shared = false; try { shared = localStorage.getItem(SHARED_FLAG) === '1'; } catch { /* storage off */ }
    // A phone that used the shared space never falls back to a separate local copy: that would split your data.
    if (!db && shared) return OfflineStore.open('The shared data can\'t be reached right now.');
    store = db ? new DbStore(db, code) : new LocalStore(code);
  }
  try { await store.init(); } catch (err) {
    if (store instanceof DbStore) { try { store.unsubSettings?.(); } catch { /* already gone */ } return OfflineStore.open(err.message); }
    throw err;
  }
  return store;
}

const mapPatch = (cur, id, value) => {
  const next = { ...(cur || {}) };
  if (value == null) delete next[id]; else next[id] = value;
  return next;
};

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
    const id = e.id || uid();
    d.entries.push({ ...e, id });
    this.write(d);
    return id;
  }
  async addEntries(list) {
    const d = this.data();
    const have = new Set(d.entries.map((e) => e.id));
    for (const e of list) if (!have.has(e.id)) d.entries.push({ ...e, id: e.id || uid() });
    this.write(d);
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
  async patchMap(field, id, value) {
    const d = this.data();
    d.settings = { ...d.settings, [field]: mapPatch(d.settings[field], id, value) };
    this.write(d);
  }
}

// Old single-phone data for this pairing code, if any (used to move it into the shared database).
export function localDemoData(code) {
  try { const d = JSON.parse(localStorage.getItem('pc:data:' + code)); return d && d.settings ? d : null; } catch { return null; }
}

const SHARED_FLAG = 'pc:used-shared', MIRROR_KEY = 'pc:mirror';
// Read-only view of the last copy saved on this phone, used while the shared data can't be reached.
class OfflineStore {
  static open(reason) {
    let m = null;
    try { m = JSON.parse(localStorage.getItem(MIRROR_KEY) || 'null'); } catch { m = null; }
    if (!m || !m.settings) throw new Error(reason);
    return new OfflineStore(m);
  }
  constructor(m) { this.mode = 'offline'; this.at = m.at; this._settings = m.settings; this.entries = m.entries || []; this.listeners = new Set(); this.status = 'offline'; this.error = null; }
  get settings() { return this._settings; }
  snapshot() { return { settings: this._settings, entries: this.entries, mode: this.mode, savedAt: this.at, push: {}, status: this.status, error: null }; }
  subscribe(cb) { this.listeners.add(cb); cb(this.snapshot()); return () => this.listeners.delete(cb); }
  // Runs after the caller's own message, so the 'not saved' message is the one left on screen.
  refuse() { const err = Object.assign(new Error('offline'), { code: 'offline' }); setTimeout(() => { const s = { ...this.snapshot(), writeError: err }; this.listeners.forEach((f) => f(s)); }, 60); }
  async updateSettings() { this.refuse(); }
  async patchMap() { this.refuse(); }
  async addEntry() { this.refuse(); return null; }
  async addEntries() { this.refuse(); }
  async removeEntry() { this.refuse(); }
  async savePushToken() { throw new Error('offline'); }
}

// ---------- the artifact's shared database ----------
// Layout:  meta/settings            one document: names, quests, treats, tasks{}, goals{}, team
//          log/<week>_<writer>      one document per person per week: { wk, who, items: { <id>: entry } }
// Entries are written into the writer's own weekly bucket with a nested merge, so the two phones never
// overwrite each other, and a year of use is about a hundred documents.
const weekOf = (day) => { const [y, m, d] = day.split('-').map(Number); const t = new Date(y, m - 1, d); t.setDate(t.getDate() - ((t.getDay() + 6) % 7)); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; };

class DbStore {
  constructor(db, code) {
    this.mode = 'shared';
    this.db = db;
    this.code = code;
    this.listeners = new Set();
    this._settings = null;
    this.buckets = new Map();  // doc id -> items
    this.where = new Map();    // entry id -> doc id
    this.mine = new Map();
    this.pendingAdds = new Map(); // id -> { entry, docId, at }     // entries this phone added, kept even before the server confirms them (for Undo)
    this.entries = [];
    this.queues = new Map();
    this.status = 'connecting';
    this.error = null;
    this.logLoaded = false; // true once the entries have arrived; until then the screen would show zeros
  }
  async init() {
    const db = this.db;
    this.settingsRef = db.doc('meta/settings');
    // Wait for a definitive answer about the settings document before deciding anything (max ~12 s).
    const first = await new Promise((resolve) => {
      let cached = null;
      const timer = setTimeout(() => resolve(cached ? { snap: cached, stale: true } : null), 12000);
      this.unsubSettings = this.settingsRef.onSnapshot((snap) => {
        if (snap.metadata.fromCache) { cached = snap; } else { clearTimeout(timer); resolve({ snap, stale: false }); }
        if (snap.exists) { this._settings = { ...snap.data() }; this.emit(); }
      }, (err) => { clearTimeout(timer); this.error = err; this.status = 'error'; this.emit(); resolve(cached ? { snap: cached, stale: true } : { err }); });
    });
    if (!first || first.err) throw new Error(first?.err?.message || 'The shared data can\'t be reached right now.');
    if (!first.snap.exists) {
      if (first.stale) throw new Error('The shared data can\'t be reached right now.');
      // Truly empty: show defaults (or this phone's old settings) but save nothing until someone changes something.
      const local = localDemoData(this.code);
      this._settings = local ? local.settings : DEFAULT_SETTINGS();
      const up = migrateSettings(this._settings);
      if (up) this._settings = { ...this._settings, ...up };
      this.needsCreate = true;
    }
    this.status = 'live';
    try { localStorage.setItem(SHARED_FLAG, '1'); } catch { /* storage off */ }
    setTimeout(() => this.compact(), 4000);
    this.unsubLog = db.collection('log').limit(1000).onSnapshot((qs) => {
      this.logLoaded = true;
      this.buckets.clear(); this.where.clear();
      const all = [];
      for (const d of qs.docs) {
        const items = d.data()?.items || {};
        this.buckets.set(d.id, items);
        for (const [id, e] of Object.entries(items)) {
          if (!e || typeof e !== 'object') continue;
          this.where.set(id, d.id);
          all.push({ ...e, id });
        }
      }
      // Keep this phone's newest entries on screen until the server's copy includes them.
      const seen = new Set(all.map((e) => e.id));
      for (const [id, p] of this.pendingAdds) {
        if (seen.has(id) || Date.now() - p.at > 60000) { this.pendingAdds.delete(id); continue; }
        all.push({ ...p.entry, id }); this.where.set(id, p.docId);
      }
      all.sort((a, b) => (b.ts || 0) - (a.ts || 0));
      this.entries = all;
      this.pending = qs.metadata.hasPendingWrites;
      this.emit();
    }, (err) => { this.error = err; this.status = 'error'; this.emit(); });
  }
  get settings() { return this._settings; }
  snapshot() { return { settings: this._settings, entries: this.entries, mode: this.mode, push: {}, status: this.status, error: this.error, loaded: this.logLoaded }; }
  subscribe(cb) {
    this.listeners.add(cb);
    cb(this.snapshot());
    return () => this.listeners.delete(cb);
  }
  emit() { if (!this._settings) return; const s = this.snapshot(); this.listeners.forEach((f) => f(s)); this.saveMirror(); }
  // Keep a recent copy on this phone, so the app can still be read when the shared data can't be reached.
  saveMirror() {
    clearTimeout(this.mirrorTimer);
    this.mirrorTimer = setTimeout(() => {
      if (this.status !== 'live' || !this.logLoaded) return;
      const from = Date.now() - 120 * 864e5;
      try { localStorage.setItem(MIRROR_KEY, JSON.stringify({ at: Date.now(), settings: this._settings, entries: this.entries.filter((e) => (e.ts || 0) > from) })); } catch { /* full or off: skip */ }
    }, 3000);
  }
  // One write at a time per document.
  queue(docId, fn) {
    const prev = this.queues.get(docId) || Promise.resolve();
    const next = prev.catch(() => {}).then(fn);
    this.queues.set(docId, next);
    return next;
  }
  report(err) { console.error('[sync]', err); this.lastWriteError = err; this.listeners.forEach((f) => f({ ...this.snapshot(), writeError: err })); }
  async writeItems(docId, meta, items) {
    const ref = this.db.doc('log/' + docId);
    return this.queue(docId, async () => {
      try { await ref.update({ items }); } catch (err) {
        if (err && err.code === 'invalid_argument' && !this.buckets.has(docId)) {
          // The bucket may not exist yet. Check first: a set on an existing week would replace its entries.
          const snap = await ref.get();
          if (snap.exists) throw err;
          await ref.set({ ...meta, items: Object.fromEntries(Object.entries(items).filter(([, v]) => v)) });
        } else throw err;
      }
    }).catch((err) => this.report(err));
  }
  bucketFor(e) { const writer = e.by || e.who; return `${weekOf(e.day)}_${writer}`; }
  async addEntry(e) {
    const id = e.id || uid();
    const entry = { ...e }; delete entry.id;
    const docId = this.bucketFor(entry);
    // show it at once
    this.entries = [{ ...entry, id }, ...this.entries]; this.where.set(id, docId); this.mine.set(id, docId);
    this.pendingAdds.set(id, { entry, docId, at: Date.now() }); this.emit();
    this.writeItems(docId, { wk: weekOf(entry.day), who: entry.by || entry.who }, { [id]: entry });
    return id;
  }
  async addEntries(list) {
    const groups = new Map();
    for (const e of list) {
      const day = e.day || dayFromTs(e.ts);
      const entry = { ...e, day }; const id = entry.id || uid(); delete entry.id;
      const docId = this.bucketFor(entry);
      if (!groups.has(docId)) groups.set(docId, { meta: { wk: weekOf(day), who: entry.by || entry.who }, items: {} });
      groups.get(docId).items[id] = entry;
    }
    for (const [docId, g] of groups) await this.writeItems(docId, g.meta, g.items);
  }
  async removeEntry(id) {
    const docId = this.where.get(id) || this.mine.get(id); if (!docId) return;
    this.pendingAdds.delete(id);
    this.entries = this.entries.filter((e) => e.id !== id); this.emit();
    this.writeItems(docId, {}, { [id]: null });
  }
  async savePushToken() { throw new Error('Notifications need the self-hosted version (Firebase).'); }
  // The first save in an empty space writes the whole settings document; later saves only send changes.
  // Both phones can make their first save at the same moment, so creating takes a short lease
  // on a separate lock document: only one phone creates, the other then merges into it.
  async withLock(fn) {
    const lock = this.db.doc('meta/lock');
    if (typeof lock.acquire !== 'function') return fn();
    const holder = this.holder || (this.holder = uid());
    for (let i = 0; i < 20; i++) {
      let r = null;
      try { r = await lock.acquire({ holder, ttlMs: 5000 }); } catch { return fn(); }
      if (r && r.acquired) return fn();
      await new Promise((res) => setTimeout(res, 250 + Math.random() * 250));
    }
    return fn();
  }
  createOr(patch) {
    if (!this.needsCreate) return this.settingsRef.update(patch);
    return this.withLock(async () => {
      const snap = await this.settingsRef.get();
      if (snap.exists) await this.settingsRef.update(patch); else await this.settingsRef.set(this._settings);
    }).then(() => { this.needsCreate = false; });
  }
  // Deleted items stay behind as null keys (a merge can't remove keys), and a document is capped
  // at 256 KiB. Once in a while, rewrite the settings without them, under the same lock.
  async compact() {
    if (this.compacted || this.needsCreate) return;
    this.compacted = true;
    const MAPS = ['tasks', 'goals', 'list', 'listRecent', 'meals'];
    const st = this._settings || {};
    const nulls = MAPS.reduce((n, f) => n + Object.values(st[f] || {}).filter((v) => v == null).length, 0);
    const doneCut = Date.now() - 180 * 864e5;
    const old = Object.keys(st.meals || {}).filter((k) => k < dayFromTs(Date.now() - 120 * 864e5)).length
      + Object.values(st.tasks || {}).filter((t) => t && t.done && Number(t.done) < doneCut).length;
    if (nulls + old < 300 && JSON.stringify(st).length < 150000) return;
    await this.queue('meta/settings', () => this.withLock(async () => {
      const snap = await this.settingsRef.get();
      if (!snap.exists || snap.metadata?.fromCache) return;
      const cur = { ...snap.data() };
      const cutoff = dayFromTs(Date.now() - 120 * 864e5);
      for (const f of MAPS) {
        if (!cur[f] || typeof cur[f] !== 'object') continue;
        // Also drops one-off tasks finished more than 180 days ago.
        cur[f] = Object.fromEntries(Object.entries(cur[f]).filter(([k, v]) => v != null && !(f === 'meals' && k < cutoff) && !(f === 'tasks' && v.done && Number(v.done) < doneCut)));
      }
      await this.settingsRef.set(cur);
    })).catch((err) => console.error('[sync] tidy-up failed', err));
  }
  async updateSettings(patch) {
    this._settings = { ...this._settings, ...patch };
    this.emit();
    // Arrays replace, nested objects merge: send whole top-level fields.
    return this.queue('meta/settings', () => this.createOr(patch)).catch((err) => this.report(err));
  }
  async patchMap(field, id, value) {
    this._settings = { ...this._settings, [field]: mapPatch(this._settings[field], id, value) };
    if (this.needsCreate) return this.updateSettings({ [field]: this._settings[field] });
    this.emit();
    // A nested merge touches only this one item, so both phones can edit different items at once.
    // Deleting: store null (merge can't remove keys); readers skip nulls.
    return this.queue('meta/settings', () => this.settingsRef.update({ [field]: { [id]: value == null ? null : value } })).catch((err) => this.report(err));
  }
}
const dayFromTs = (t) => { const d = new Date(t || Date.now()); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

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
  async patchMap(field, id, value) {
    // Touch only this one item, so a delete really removes it and the other phone's edits survive.
    this._settings = { ...this._settings, [field]: mapPatch(this._settings[field], id, value) };
    this.emit();
    const fs = this.fs;
    if (!fs.updateDoc || !fs.deleteField || !fs.FieldPath) return this.updateSettings({ [field]: this._settings[field] });
    fs.updateDoc(this.root, new fs.FieldPath('settings', field, id), value == null ? fs.deleteField() : value)
      .catch((err) => console.error('[sync] settings failed', err));
  }
  async addEntries(list) {
    const have = new Set(this.entries.map((e) => e.id));
    for (const e of list) {
      if (have.has(e.id)) continue;
      const { id, ...rest } = e;
      const ref = id ? this.fs.doc(this.root, 'entries', id) : this.fs.doc(this.fs.collection(this.root, 'entries'));
      this.fs.setDoc(ref, rest).catch((err) => console.error('[sync] add failed', err));
    }
  }
}
