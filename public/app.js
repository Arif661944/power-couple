import { createStore, newCode, uid, migrateSettings, backendKind, claudeDb, localDemoData, DEFAULT_QUESTS, DEFAULT_TREATS } from './store.js';
import {
  dayKey, parseDay, addDays, fmtMin, signed, other, DAY_NAMES, weekOfDay,
  RANKS, questMult, qmax, CAT, screenAllowance, checkinPoints, compute as computeAll, CHAMP_BONUS,
  HABIT_DAYS, TEAM_BONUS, GOAL_BONUS, MEETING_PTS, LEVEL_NAMES,
} from './logic.js';
import { play, soundOpts, setSound, SOUND_NAMES, quietNow } from './sfx.js';

// ================= state & helpers =================
const $app = document.getElementById('app');
const $modal = document.getElementById('modal-root');
const $toast = document.getElementById('toast-root');
const PREFS_KEY = 'pc:prefs';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function loadPrefs() { try { return JSON.parse(localStorage.getItem(PREFS_KEY)) || {}; } catch { return {}; } }
function savePrefs() { try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* private mode */ } }

let prefs = loadPrefs();          // { me: 'p1'|'p2', code, theme: 'e1'|'d' }
let store = null;
let data = null;                  // { settings, entries, mode, push }
let tab = 'home';
let weekSub = 'review';
let usSub = 'tasks';
let homeCat = 'body'; // which quest group the home screen shows
// Journal state
let logDay = null, logView = 'day', logKind = 'task', calMonth = null, trackMonth = null, openList = null;
let seenSince = 0;                 // when this phone last opened the app (ms)
let backend = null;               // 'synced' | 'shared' | 'demo'
let interacted = false;           // sounds only after the first tap
const drafts = {};                // text typed into on-page fields, kept across re-renders
let currentCat = 'body';
let reviewWeek = null;
let pendingRender = false;
const onboard = { step: 'side', me: null, joinCode: '' };
const theme = () => document.body.dataset.theme;
const isD = () => theme() === 'd';
const today = () => dayKey(Date.now());
const compute = () => computeAll(data.settings, data.entries, prefs.me);
const NAMES = { p1: 'magis', p2: 'carmenita' }; // fixed names, always lowercase
const nameOf = (p) => (p === 'both' ? 'Both of you' : NAMES[p] || 'Partner');
const myQuests = () => (data.settings.quests || []).filter((q) => !q.hidden && (q.for === 'both' || q.for === prefs.me || !q.for));
const liveTreats = () => (data.settings.treats || []).filter((t) => !t.hidden);
const sound = (n) => { if (interacted) play(n, theme()); };
// Guards against an accidental double tap saving the same thing twice.
const lastTap = new Map();
const tooSoon = (key, ms = 700) => { const now = Date.now(), was = lastTap.get(key) || 0; lastTap.set(key, now); return now - was < ms; };
const vals = (m) => Object.entries(m || {}).filter(([, v]) => v && typeof v === 'object').map(([id, v]) => ({ ...v, id }));
const shortDay = (k) => { const t0 = today(); if (k === t0) return 'today'; if (k === addDays(t0, 1)) return 'tomorrow'; if (k === addDays(t0, -1)) return 'yesterday'; return parseDay(k).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }); };
// A row of choice chips inside a modal. Read the choice back with chipVal(name).
const chipGroup = (name, opts, sel) => `<div class="chips" data-group="${name}">${opts.map(([v, l]) => `<button type="button" class="chip${String(v) === String(sel) ? ' on' : ''}" data-chip="${esc(v)}" aria-pressed="${String(v) === String(sel)}">${esc(l)}</button>`).join('')}</div>`;
const chipVal = (name) => $modal.querySelector(`[data-group="${name}"] .chip.on`)?.dataset.chip ?? null;
const fieldVal = (id) => ($modal.querySelector('#' + id)?.value || '').trim();
const rankName = (i) => (isD() ? RANKS[i].d : RANKS[i].e1);

function treatState(t, c) {
  const my = c.P[c.me];
  const used = my.treatWeek[t.id] || 0;
  const price = c.weekend ? (t.weekend ?? t.price) : t.price;
  const locked = my.rank < (t.rank || 0);
  const capped = used >= t.cap;
  const notToday = t.weekendOnly && !c.friToSun;
  const poor = my.bal < price;
  const slip = t.slip ? (capped ? t.slip * 2 : t.slip) : null;
  return { used, price, locked, capped, notToday, poor, slip, canPlan: !locked && !poor && !notToday };
}

// ================= rendering =================
function render() {
  const a = document.activeElement;
  if (a && a !== document.body && $app.contains(a) && a.matches('input, textarea, select')) { pendingRender = true; return; }
  pendingRender = false;
  document.body.dataset.theme = 'e1'; // single-person journal: one look
  if (!data) return;
  const c = compute();
  const views = { home: homeE1, log: screenJournal, track: screenTrackers, lists: screenLists, cat: screenCategory, slips: screenSlips, badges: screenBadges, ranks: screenRanks, check: screenCheck, shop: screenShop, week: screenWeek, settings: screenSettings, rules: screenRules, us: screenUs, manage: screenManage };
  const offline = data.mode === 'offline' ? `<div class="offline-bar" role="status"><span>Offline: this is the copy saved on this phone${data.savedAt ? ` at ${esc(backTxt(data.savedAt).replace(/^at /, ''))}` : ''}. Changes won't save until you're back.</span><button class="btn small" data-act="reload">Try again</button></div>` : '';
  $app.innerHTML = offline + (views[tab] || views.home)(c) + nav();
  afterRender(c);
}
document.addEventListener('focusout', () => setTimeout(() => { if (pendingRender) render(); }, 0));

function afterRender(c) {
  const my = c.P[c.me];
  // App icon badge: 1 if today's check-in isn't done yet.
  try { if ('setAppBadge' in navigator) (my.checkinToday ? navigator.clearAppBadge() : navigator.setAppBadge(1)).catch(() => {}); } catch { /* unsupported */ }
  // Rank, last week's result and badges are judged only on the full data, not on the first quick screen.
  if (data.loaded === false) return;
  celebrate(c);
  // "Achievement unlocked" toasts, once per badge per phone
  try {
    const key = `pc:badges5:${prefs.code}:${prefs.me}`;
    const levels = Object.fromEntries(my.badges.map((b) => [b.id, b.level]));
    const stored = localStorage.getItem(key);
    if (stored === null) { localStorage.setItem(key, JSON.stringify(levels)); return; }
    const seen = JSON.parse(stored) || {};
    const fresh = my.badges.filter((b) => b.level > (seen[b.id] || 0));
    if (fresh.length) {
      localStorage.setItem(key, JSON.stringify(levels));
      const b = fresh[0], lv = LEVEL_NAMES[b.level];
      const perk = b.quests?.length ? `, +${b.level * 5}% points` : '';
      setTimeout(() => { toast(b.level === 1 ? `Badge unlocked: ${b.name} (+${b.xp} XP${perk})` : `${b.name} leveled up to ${lv} (+${b.xp} XP${perk})`); sound('badge'); }, 600);
      notifyPartner(b.level === 1 ? `${nameOf(prefs.me)} unlocked "${b.name}"` : `${nameOf(prefs.me)}'s "${b.name}" badge reached level ${lv}`);
    }
  } catch { /* storage unavailable */ }
}

// Rank-ups, won weeks and team targets: noticed once per phone, with a sound.
function celebrate(c) {
  const my = c.P[c.me];
  try {
    const rk = `pc:rank:${prefs.code}:${prefs.me}`;
    const was = localStorage.getItem(rk);
    if (was === null || Number(was) > my.rank) localStorage.setItem(rk, String(my.rank));
    else if (my.rank > Number(was)) {
      localStorage.setItem(rk, String(my.rank));
      setTimeout(() => { sound('rankup'); openModal({ title: `Rank ${RANKS[my.rank].r}: ${rankName(my.rank)}`, body: `<p>${esc(RANKS[my.rank].perk)}</p>`, actions: [{ label: isD() ? 'Splendid' : 'LET\'S GO', primary: true }] }); }, 300);
      notifyPartner(`${nameOf(prefs.me)} reached rank ${RANKS[my.rank].r}`);
      return;
    }
    const last = c.results[c.results.length - 1];
    const wk = `pc:seenwk:${prefs.code}:${prefs.me}`;
    const seen = localStorage.getItem(wk);
    // With no finished week yet, note that this phone has been here, so the first week's result still gets its message.
    if (!last && seen === null) localStorage.setItem(wk, '');
    if (last && seen !== last.wk) {
      localStorage.setItem(wk, last.wk);
      if (seen !== null) {
        const bits = [];
        if (last.champ === c.me) bits.push(`You won last week (+${CHAMP_BONUS})`);
        else if (last.champ) bits.push(`${nameOf(last.champ)} won last week`);
        if (last.teamHit) bits.push(`team target hit (+${TEAM_BONUS} each)`);
        if (bits.length && !SOLO) setTimeout(() => { toast(bits.join(', ') + '. Fresh week, fresh start.'); if (last.champ === c.me || last.teamHit) sound('win'); }, 500);
      }
    }
  } catch { /* storage unavailable */ }
}

function nav() {
  const L = isD()
    ? { home: 'Counter', check: 'Check-up', us: 'Together', shop: 'Shelf', week: 'Ledger' }
    : { home: 'Today', log: 'Journal', track: 'Trackers', lists: 'Lists', shop: 'Shop' };
  return `<nav class="nav"><div class="nav-inner">${Object.entries(L).map(([k, v]) =>
    `<button class="nav-btn${tab === k || (['cat', 'slips'].includes(tab) && k === 'home') || (['check', 'week', 'badges', 'ranks'].includes(tab) && k === 'track') ? ' on' : ''}" data-act="tab" data-tab="${k}" aria-current="${tab === k ? 'page' : 'false'}" aria-label="${v}">${isD() ? '' : navIcon(k)}<span class="nv-t">${v}</span>${k === 'us' && usBadge() ? '<i class="dot" aria-label="new"></i>' : ''}</button>`).join('')}</div></nav>`;
}
const gear = () => `<button class="icon-btn" data-act="tab" data-tab="settings" aria-label="Settings"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg></button>`;

// Your rank as a slim strip under the score panel; tap for all ranks.
function rankStrip(c) {
  const my = c.P[c.me], i = my.rank, next = RANKS[i + 1];
  const segs = next ? Math.max(0, Math.min(10, Math.floor(((my.xp - RANKS[i].min) / (next.min - RANKS[i].min)) * 10))) : 10;
  return `<button class="rank-strip" data-act="tab" data-tab="ranks" aria-label="Rank ${RANKS[i].r}, ${esc(rankName(i))}, ${Math.max(0, my.xp)} XP, ${my.bal} points to spend. See all ranks">
    <span class="rs-letter">${RANKS[i].r}</span>
    <span class="rs-mid"><span class="rs-name"><b>${esc(rankName(i))}</b> · ${Math.max(0, my.xp)} XP</span>
      <span class="meter rs-meter">${Array.from({ length: 10 }, (_, k) => `<i class="${k < segs ? 'f' : ''}${k === segs - 1 ? ' last' : ''}"></i>`).join('')}</span>
      <span class="rs-next">${next ? `Next: ${next.r} at ${next.min} XP` : 'Max rank'}</span></span>
    <span class="rs-bal"><b>${my.bal}</b><small>pts to spend</small></span><span class="go">›</span>
  </button>`;
}
function rankBlock(c, cls = '') {
  const my = c.P[c.me], i = my.rank, next = RANKS[i + 1];
  const segs = next ? Math.max(0, Math.min(10, Math.floor(((my.xp - RANKS[i].min) / (next.min - RANKS[i].min)) * 10))) : 10;
  return `<button class="meter-wrap rank-card ${cls}" data-act="tab" data-tab="ranks" aria-label="See all ranks">
    <span class="rank-line"><span class="rank-big">${RANKS[i].r}</span><span class="rank-txt"><b>${esc(rankName(i))}</b><span class="muted small">${Math.max(0, my.xp)} XP · ${my.bal} pts to spend</span></span><span class="go">›</span></span>
    <span class="meter">${Array.from({ length: 10 }, (_, k) => `<i class="${k < segs ? 'f' : ''}${k === segs - 1 ? ' last' : ''}"></i>`).join('')}</span>
    <span class="meter-sub"><span>${next ? `Next: rank ${next.r} at ${next.min} XP` : 'Max rank.'}</span></span>
  </button>`;
}
const CAT_ICONS = {
  body: '<path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11"/>',
  mind: '<path d="M12 5a3 3 0 0 0-5.9.8A3 3 0 0 0 4 11a3 3 0 0 0 1.5 5.2A3 3 0 0 0 12 18m0-13a3 3 0 0 1 5.9.8A3 3 0 0 1 20 11a3 3 0 0 1-1.5 5.2A3 3 0 0 1 12 18m0-13v13"/>',
  care: '<path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M18.5 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>',
  home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-5h4v5"/>',
  us: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
  tasks: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2"/>',
  goal: '<path d="M5 21V4"/><path d="M5 4h12l-2 4 2 4H5"/>',
  note: '<path d="M4 6h16v12H4z"/><path d="M4 6l8 7 8-7"/>',
  slips: '<path d="M12 3l9.5 17h-19z"/><path d="M12 10v4"/><path d="M12 17.5v.01"/>',
  rank: '<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  badges: '<path d="M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8 6.6 19.7l1.1-6.1L3.2 9.4l6.1-.8z"/>',
  other: '<circle cx="12" cy="12" r="8"/>',
};
const catIcon = (k, size = 28) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${CAT_ICONS[k] || CAT_ICONS.other}</svg>`;
function catGroups() {
  const groups = {};
  for (const q of myQuests()) { const k = q.cat === 'life' ? 'home' : (q.cat || 'other'); (groups[k] ||= []).push(q); }
  return ['body', 'mind', 'care', 'home', 'us', 'other'].filter((k) => groups[k] && !(SOLO && k === 'us')).map((k) => [k, groups[k]]);
}
// One-tap row for the quests this person logged on at least 3 of the last 14 days and hasn't finished today.
function usualQuests(c) {
  const my = c.P[c.me], from = addDays(c.today, -14);
  return myQuests().map((q) => [q, [...(my.questDays[q.id] || [])].filter((d) => d >= from && d < c.today).length])
    .filter(([q, n]) => n >= 3 && (my.todayCounts[q.id] || 0) < qmax(q))
    .sort((a, b) => b[1] - a[1]).slice(0, 3).map(([q]) => q);
}
function catTiles(c) {
  const my = c.P[c.me];
  const h1 = isD() ? 'TODAY\'S DOSES' : '今日の修行 · QUESTS';
  const gs = catGroups(), usual = usualQuests(c);
  return `${usual.length >= 2 ? `<div class="sec-title"><span>${isD() ? 'YOUR USUAL DOSES' : 'YOUR USUAL · ONE TAP'}</span></div>${questList(c, usual)}` : ''}<div class="sec-title"><span>${h1}</span></div><section class="cat-tiles ${gs.length === 5 ? 'five' : 'four'}">${gs.map(([k, qs]) => {
    const done = qs.filter((q) => (my.todayCounts[q.id] || 0) >= Math.min(qmax(q), 1e9) || (qmax(q) === Infinity && my.todayCounts[q.id])).length;
    return `<button class="cat-tile${done === qs.length ? ' all' : ''}" data-act="open-cat" data-v="${k}">${catIcon(k)}<b>${CAT[k]}</b><small>${done}/${qs.length} today</small></button>`;
  }).join('')}</section>`;
}
function extraTiles(c) {
  const my = c.P[c.me];
  const h2 = isD() ? 'SIDE EFFECTS & HONOURS' : '反省と栄光 · DEBUFFS & BADGES';
  return `<div class="sec-title"><span>${h2}</span></div>
  <section class="cat-tiles two">
  <button class="cat-tile slips-tile" data-act="tab" data-tab="slips">${catIcon('slips')}<b>${isD() ? 'Side effects' : 'Debuffs'}</b><small>${my.todaySlips ? `${my.todaySlips} today` : 'none today'}</small></button>
  <button class="cat-tile" data-act="tab" data-tab="badges">${catIcon('badges')}<b>Badges</b><small>${((n) => `${n} level${n === 1 ? '' : 's'}`)(my.badges.reduce((a, b) => a + b.level, 0))}</small></button>
  </section>`;
}
// Rank multiplier x badge bonus (+5% per level of each badge tied to the quest). Together quests score the same for both.
const questPts = (q, my) => (q.joint ? q.pts : Math.round(q.pts * questMult(my.rank) * (1 + (my.qBonus?.[q.id] || 0))));
// Under each quest: its if-then plan, or how far along the 66-day habit curve it is.
// Apothecary flavour: each quest and treat gets a real active ingredient, and the daily cap reads as a sig.
const RX = {
  cardio: 'Epinephrine', strength: 'Creatine 5 g', steps: 'Endorphins',
  deepwork: 'Caffeine 100 mg', book: 'Ginkgo biloba', journal: 'Lavandula oil', gratitude: 'Oxytocin', meditate: 'GABA',
  nophone: 'Acetylcysteine (antidote)', podcast: 'Piracetam', plantomorrow: 'Choline', planweek: 'Omega-3', music: 'Dopamine', puzzle: 'Acetylcholine',
  cardtrick: 'Pyridoxine (B6)', poem: 'Serotonin',
  teeth: 'Sodium fluoride', floss: 'Chlorhexidine 0.12%', skincare: 'Niacinamide 10%', shower: 'Aqua purificata', bed: 'Melatonin',
  vitamins: 'Ascorbic acid', breakfast: 'Glucose', veg: 'Folic acid', stretch: 'Diclofenac gel', outside: 'Cholecalciferol (D3)',
  groom: 'Biotin', outfit: 'Cyanocobalamin (B12)',
  dishes: 'Sodium lauryl sulfate', cook: 'Capsaicin', mealprep: 'Multivitamin', groceries: 'Potassium', tidy: 'Methylcellulose',
  trash: 'Activated charcoal', kitchen: 'Ethanol 70%', laundry: 'Sodium percarbonate', fold: 'Lavender', iron: 'Menthol',
  vacuum: 'Loratadine', mop: 'Benzalkonium chloride', dust: 'Cetirizine 10 mg', bathroom: 'Sodium hypochlorite', sheets: 'Melatonin', fridge: 'Lactobacillus',
  call: 'Oxytocin', game: 'Dopamine', movie: 'Dopamine', episode: 'Serotonin', ldate: 'Phenylethylamine', callmeal: 'Oxytocin',
  cookcall: 'Capsaicin', workcall: 'Endorphins', studycall: 'Caffeine', walkcall: 'Endorphins', album: 'Dopamine', deeptalk: 'Oxytocin',
  samebook: 'Ginkgo biloba', planvisit: 'Phenylethylamine', thanks: 'Serotonin', surprise: 'Dopamine',
};
const RX_TREAT = {
  sweet: 'Sucrose', dessert: 'Sucrose + lipids', soda: 'Sucrose + caffeine', takeout: 'Sodium chloride', beer: 'Ethanol 5%',
  gaming: 'Dopamine', show: 'Dopamine', lazy: 'Melatonin', feast: 'Lipids', marathon: 'Dopamine', favor: 'Oxytocin', gift: 'Oxytocin', visitday: 'Phenylethylamine',
};
const SIG = (q) => { const m = qmax(q); return m === Infinity ? 'p.r.n.' : ['', 'q.d.', 'b.i.d.', 't.i.d.', 'q.i.d.'][m] || `${m}× daily`; };
const rxLine = (q) => (isD() && RX[q.id] ? `<small class="rx-line">℞ ${esc(RX[q.id])} · ${SIG(q)}</small>` : '');
function questSub(q, my) {
  const days = my.questDays[q.id]?.size || 0;
  if (q.plan) return `<small class="q-plan">${esc(q.plan)}</small>`;
  if (q.joint) return `<small class="q-plan">Together: counts for both</small>`;
  if (q.action === 'note') return `<small class="q-plan">Opens a note to ${esc(nameOf(other(prefs.me)))}</small>`;
  return days ? `<small class="q-plan">Habit: day ${Math.min(days, HABIT_DAYS)}/${HABIT_DAYS}</small>` : '';
}
// Each quest shows its points big. max = taps a day that count toward rank; past it, points only.
function questList(c, qs) {
  const my = c.P[c.me];
  const meta = (q) => {
    const n = my.todayCounts[q.id] || 0, max = qmax(q), full = n >= max;
    const count = full ? (isD() ? 'pts only' : 'pts only') : max > 1 && max !== Infinity ? `${n}/${max}` : '';
    return { n, full, count, pts: questPts(q, my) };
  };
  if (isD()) return `<div class="doses">${qs.map((q) => {
    const m = meta(q);
    return `<button class="dose${m.n ? ' taken' : ''}${m.full ? ' full' : ''}" data-act="log" data-id="${esc(q.id)}" aria-label="${esc(q.label)}, plus ${m.pts} points${m.full ? ', rank maxed today' : ''}">${pill(q, m.full)}<span class="dose-name">${esc(q.label)}${rxLine(q) || questSub(q, my)}</span><span class="dose-pts"><b>+${m.pts}</b>${m.count ? `<small>${m.count}</small>` : ''}</span></button>`;
  }).join('')}</div>`;
  return `<div class="mgrid">${qs.map((q) => {
    const m = meta(q);
    return `<button class="mp${m.full ? ' full' : ''}" data-act="log" data-id="${esc(q.id)}" aria-label="${esc(q.label)}, plus ${m.pts} points${m.full ? ', rank maxed today' : ''}"><span class="mp-name">${esc(q.label)}</span>${questSub(q, my)}<span class="mp-pts">${itemSvg(q.id, q.cat)}<b>+${m.pts}</b>${m.full ? '<span class="stamp">XP MAX</span>' : m.count ? `<small>${m.count}</small>` : ''}</span></button>`;
  }).join('')}</div>`;
}
function screenCategory(c) {
  const g = catGroups().find(([k]) => k === currentCat) || catGroups()[0];
  if (!g) return '<p class="muted">No quests yet.</p>';
  const [k, qs] = g, my = c.P[c.me];
  const earned = qs.reduce((a, q) => a + (my.todayCounts[q.id] || 0) * questPts(q, my), 0);
  return `<div class="cat-head"><button class="icon-btn" data-act="tab" data-tab="home" aria-label="Back">${'<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>'}</button><span class="cat-badge">${catIcon(k, 30)}</span><div><h2 class="screen-title">${CAT[k]}</h2><span class="muted small">+${earned} today from ${CAT[k].toLowerCase()}</span></div></div>
  ${questList(c, qs)}
  ${k === 'us' ? `<p class="muted small">Trying new things together keeps a relationship from going stale, and saying thanks lifts both of you the next day. See the Rulebook for the studies.</p>` : ''}
  <div class="cat-switch">${catGroups().filter(([x]) => x !== k).map(([x]) => `<button class="link" data-act="open-cat" data-v="${x}">${CAT[x]} →</button>`).join('')}</div>`;
}

const delta = (p) => `<span class="delta">${p.todayGain ? `<i class="g">+${p.todayGain}</i>` : ''}${p.todayLoss ? `<i class="r">−${p.todayLoss}</i>` : ''}${!p.todayGain && !p.todayLoss ? '<i class="z">±0 today</i>' : ''}</span>`;

// ----- E1: Training Arc (dark manga) -----

// ======================================================================
// Personal bullet journal (single person: magis)
// ======================================================================
const SOLO = true;
const confirmDelete = (msg) => { try { return window.confirm(msg); } catch { return true; } };
const SOLO_HIDE_BADGES = ['champ', 'team10', 'team4', 'goal1', 'meet4'];
const MOODS = [
  { v: 1, e: '😞', t: 'Awful', c: '#7D8BA6' },
  { v: 2, e: '😕', t: 'Meh', c: '#AFC2DD' },
  { v: 3, e: '😐', t: 'Okay', c: '#FFD98A' },
  { v: 4, e: '🙂', t: 'Good', c: '#8FE3C6' },
  { v: 5, e: '😄', t: 'Great', c: '#4FD0EA' },
];
const moodOf = (dk) => Number(data.settings.moods?.[dk]) || 0;
const moodC = (v) => MOODS.find((m) => m.v === v)?.c || '';
const BULLET = { task: '•', event: '○', note: '–' };
const KIND_LABEL = { task: 'Task', event: 'Event', note: 'Note' };
const logItems = (dk) => vals(data.settings.bujo).filter((x) => x.day === dk).sort((a, b) => (a.ts || 0) - (b.ts || 0));
const openBefore = (dk) => vals(data.settings.bujo).filter((x) => x.kind === 'task' && x.state === 'open' && x.day < dk);
const monthKeyOf = (dk) => dk.slice(0, 7);
const monthName = (mk) => parseDay(mk + '-01').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
const addMonths = (mk, n) => { const d = parseDay(mk + '-01'); d.setMonth(d.getMonth() + n); return dayKey(d).slice(0, 7); };
const daysIn = (mk) => { const d = parseDay(mk + '-01'); return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); };
const longDay = (dk) => parseDay(dk).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
const ICON = (d, w = 18) => `<svg width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const IC = {
  check: '<path d="M5 12l5 5 9-10"/>', move: '<path d="M5 12h12M13 6l6 6-6 6"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>',
  left: '<path d="M15 5l-7 7 7 7"/>', right: '<path d="M9 5l7 7-7 7"/>', plus: '<path d="M12 5v14M5 12h14"/>', star: '<path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6-5.3-3-5.3 3 1.2-6L3.4 9.3l6-.7z"/>',
};
function moodPicker(dk, cls = '') {
  const cur = moodOf(dk);
  return `<div class="mood-pick ${cls}" role="group" aria-label="Mood">${MOODS.map((m) => `<button class="mood-b${cur === m.v ? ' on' : ''}" data-act="mood-set" data-day="${dk}" data-v="${m.v}" aria-label="${m.t}" aria-pressed="${cur === m.v}" style="--mc:${m.c}"><span>${m.e}</span><small>${m.t}</small></button>`).join('')}</div>`;
}
function logRow(x) {
  const st = x.state || 'open';
  const sym = x.kind === 'task' ? (st === 'done' ? '×' : st === 'moved' ? '>' : st === 'cancelled' ? '•' : '•') : BULLET[x.kind];
  return `<div class="lg-row k-${x.kind} s-${st}${x.pri ? ' pri' : ''}">
    <button class="lg-b" ${x.kind === 'task' && st !== 'moved' ? `data-act="log-tick" data-id="${esc(x.id)}" aria-label="${st === 'done' ? 'Mark not done' : 'Mark done'}"` : 'disabled aria-hidden="true"'}>${sym}</button>
    <span class="lg-t">${esc(x.text)}${st === 'moved' ? ' <small>moved to tomorrow</small>' : ''}</span>
    <span class="lg-acts">
      <button data-act="log-pri" data-id="${esc(x.id)}" aria-label="Priority" class="${x.pri ? 'on' : ''}">${ICON(IC.star, 16)}</button>
      ${x.kind === 'task' && st === 'open' ? `<button data-act="log-move" data-id="${esc(x.id)}" aria-label="Move to tomorrow">${ICON(IC.move, 16)}</button>` : ''}
      <button data-act="log-del" data-id="${esc(x.id)}" aria-label="Delete">${ICON(IC.x, 16)}</button>
    </span>
  </div>`;
}
function logAddBar(dk, id = 'log-text') {
  return `<div class="lg-add">
    <div class="lg-kinds">${Object.keys(BULLET).map((k) => `<button class="lg-kind${logKind === k ? ' on' : ''}" data-act="log-kind" data-v="${k}"><b>${BULLET[k]}</b> ${KIND_LABEL[k]}</button>`).join('')}</div>
    <form class="lg-form" data-submit="log-add" data-day="${dk}" data-input="${id}"><input class="input" id="${id}" placeholder="${logKind === 'task' ? 'Something to do…' : logKind === 'event' ? 'Something that happens…' : 'A thought, an idea…'}" autocomplete="off" maxlength="140"><button class="btn primary" type="submit" aria-label="Add">${ICON(IC.plus, 20)}</button></form>
  </div>`;
}

// ---- Journal tab: Day / Month ----
function screenJournal(c) {
  const t = today();
  if (!logDay) logDay = t;
  if (!calMonth) calMonth = monthKeyOf(t);
  const subs = { day: 'Day', month: 'Month' };
  const head = `<div class="title-row"><h2 class="screen-title">Journal</h2>${gear()}</div>
  <div class="subtabs two">${Object.entries(subs).map(([k, v]) => `<button class="sub${logView === k ? ' on' : ''}" data-act="log-view" data-v="${k}">${v}</button>`).join('')}</div>`;
  return head + (logView === 'month' ? journalMonth(c) : journalDay(c));
}
function journalDay(c) {
  const t = today(), dk = logDay, items = logItems(dk);
  const carry = dk === t ? openBefore(t) : [];
  const earned = Math.max(0, c.P[c.me].earnByDay[dk] || 0);
  const tasks = items.filter((x) => x.kind === 'task'), done = tasks.filter((x) => x.state === 'done').length;
  return `
  <div class="jr-date">
    <button class="icon-btn" data-act="log-day" data-v="-1" aria-label="Previous day">${ICON(IC.left, 22)}</button>
    <div><b>${esc(longDay(dk))}</b><small>${dk === t ? 'Today' : dk < t ? 'Past day' : 'Upcoming'} · ${done}/${tasks.length} tasks · +${earned} pts</small></div>
    <button class="icon-btn" data-act="log-day" data-v="1" aria-label="Next day">${ICON(IC.right, 22)}</button>
  </div>
  ${dk !== t ? '<button class="link jr-today" data-act="log-day" data-v="today">Back to today</button>' : ''}
  <div class="card jr-mood"><span class="kicker">Mood</span>${moodPicker(dk)}</div>
  ${carry.length ? `<div class="card jr-carry"><span><b>${plural(carry.length, 'open task')}</b> from earlier days</span><button class="btn small primary" data-act="log-migrate">Move to today</button></div>` : ''}
  <div class="card jr-log">
    ${items.length ? items.map(logRow).join('') : `<p class="muted small jr-empty">Nothing logged yet. Jot down tasks (•), events (○) and notes (–) as the day goes.</p>`}
  </div>
  ${logAddBar(dk)}
  <p class="muted small jr-key">Key: • task · × done · > moved · ○ event · – note · ★ priority</p>`;
}
function journalMonth(c) {
  const mk = calMonth, n = daysIn(mk), first = (parseDay(mk + '-01').getDay() + 6) % 7, t = today();
  const all = vals(data.settings.bujo).filter((x) => monthKeyOf(x.day || '') === mk);
  const byDay = {}; for (const x of all) (byDay[x.day] ||= []).push(x);
  const cells = [];
  for (let i = 0; i < first; i++) cells.push('<span class="cal-c empty"></span>');
  for (let d = 1; d <= n; d++) {
    const dk = `${mk}-${String(d).padStart(2, '0')}`, xs = byDay[dk] || [], m = moodOf(dk);
    const ev = xs.some((x) => x.kind === 'event'), op = xs.some((x) => x.kind === 'task' && x.state === 'open');
    cells.push(`<button class="cal-c${dk === t ? ' today' : ''}${m ? ' mood' : ''}" style="${m ? `--mc:${moodC(m)}` : ''}" data-act="log-open-day" data-v="${dk}" aria-label="${esc(longDay(dk))}"><b>${d}</b><span class="cal-dots">${ev ? '<i class="ev"></i>' : ''}${op ? '<i class="op"></i>' : ''}${xs.length && !ev && !op ? '<i></i>' : ''}</span></button>`);
  }
  const tasks = all.filter((x) => x.kind === 'task').sort((a, b) => a.day.localeCompare(b.day));
  const events = all.filter((x) => x.kind === 'event').sort((a, b) => a.day.localeCompare(b.day));
  const dayLbl = (dk) => parseDay(dk).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  return `
  <div class="jr-date">
    <button class="icon-btn" data-act="cal-month" data-v="-1" aria-label="Previous month">${ICON(IC.left, 22)}</button>
    <div><b>${esc(monthName(mk))}</b><small>${plural(events.length, 'event')} · ${tasks.filter((x) => x.state === 'done').length}/${tasks.length} tasks done</small></div>
    <button class="icon-btn" data-act="cal-month" data-v="1" aria-label="Next month">${ICON(IC.right, 22)}</button>
  </div>
  <div class="card cal">
    <div class="cal-h">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((x) => `<span>${x}</span>`).join('')}</div>
    <div class="cal-g">${cells.join('')}</div>
    <div class="cal-leg"><span><i class="ev"></i>event</span><span><i class="op"></i>open task</span><span><i class="md"></i>mood</span></div>
  </div>
  ${events.length ? `<div class="card"><h3 class="sub-title">Events</h3>${events.map((x) => `<button class="cal-li" data-act="log-open-day" data-v="${x.day}"><span class="cal-d">${dayLbl(x.day)}</span><span>○ ${esc(x.text)}</span></button>`).join('')}</div>` : ''}
  <div class="card"><h3 class="sub-title">Tasks this month</h3>${tasks.length ? tasks.map((x) => `<button class="cal-li s-${x.state || 'open'}" data-act="log-open-day" data-v="${x.day}"><span class="cal-d">${dayLbl(x.day)}</span><span>${x.state === 'done' ? '×' : x.state === 'moved' ? '>' : '•'} ${esc(x.text)}</span></button>`).join('') : '<p class="muted small">No tasks this month yet. Add them in the Day view.</p>'}</div>`;
}

// ---- Trackers tab ----
function screenTrackers(c) {
  const t = today(), my = c.P[c.me];
  if (!trackMonth) trackMonth = monthKeyOf(t);
  const y = t.slice(0, 4);
  // Year in Pixels: months as columns, days as rows
  let grid = '<div class="yip-h"><span></span>' + 'JFMAMJJASOND'.split('').map((m) => `<span>${m}</span>`).join('') + '</div>';
  for (let d = 1; d <= 31; d++) {
    grid += `<div class="yip-r"><span class="yip-d">${d % 5 === 0 || d === 1 ? d : ''}</span>`;
    for (let m = 1; m <= 12; m++) {
      const mk = `${y}-${String(m).padStart(2, '0')}`;
      if (d > daysIn(mk)) { grid += '<i class="na"></i>'; continue; }
      const dk = `${mk}-${String(d).padStart(2, '0')}`, v = moodOf(dk);
      grid += `<i class="${dk === t ? 'today' : ''}${dk > t ? ' fut' : ''}" style="${v ? `background:${moodC(v)}` : ''}"></i>`;
    }
    grid += '</div>';
  }
  const counts = MOODS.map((m) => Object.entries(data.settings.moods || {}).filter(([k, v]) => k.startsWith(y) && Number(v) === m.v).length);
  // Habit table: quests done this month, one row each
  const mk = trackMonth, n = daysIn(mk);
  const qs = myQuests(), done = {};
  for (const e of data.entries) {
    if (e.kind !== 'earn' || !e.questId || (e.ts || 0) < resetTs()) continue;
    if (e.who !== c.me && e.who !== 'both') continue;
    const dk = e.day || dayKey(e.ts); if (monthKeyOf(dk) !== mk) continue;
    ((done[e.questId] ||= {})[dk] = true);
  }
  const rows = qs.filter((q) => done[q.id]).concat(qs.filter((q) => !done[q.id]).slice(0, Math.max(0, 6 - qs.filter((q) => done[q.id]).length)));
  const habit = rows.map((q) => {
    const cnt = Object.keys(done[q.id] || {}).length;
    return `<div class="ht-row"><div class="ht-l"><span>${esc(q.label)}</span><small>${cnt}/${n}</small></div><div class="ht-cells" style="--n:${n}">${Array.from({ length: n }, (_, i) => { const dk = `${mk}-${String(i + 1).padStart(2, '0')}`; return `<i class="${done[q.id]?.[dk] ? 'on' : ''}${dk === t ? ' today' : ''}"></i>`; }).join('')}</div></div>`;
  }).join('');
  return `<div class="title-row"><h2 class="screen-title">Trackers</h2>${gear()}</div>
  <div class="card"><div class="tr-h"><h3 class="sub-title">How was today?</h3></div>${moodPicker(t)}</div>
  <div class="card yip"><div class="tr-h"><h3 class="sub-title">Year in Pixels</h3><span class="muted small">${y}</span></div>
    <div class="yip-g">${grid}</div>
    <div class="yip-leg">${MOODS.map((m, i) => `<span><i style="background:${m.c}"></i>${m.t} <b>${counts[i]}</b></span>`).join('')}</div></div>
  <div class="card"><div class="tr-h"><h3 class="sub-title">Habits</h3><span class="tr-mn"><button class="icon-btn" data-act="track-month" data-v="-1" aria-label="Previous month">${ICON(IC.left, 18)}</button><b>${esc(monthName(mk))}</b><button class="icon-btn" data-act="track-month" data-v="1" aria-label="Next month">${ICON(IC.right, 18)}</button></span></div>
    ${habit || '<p class="muted small">Tap quests on the Today screen and they fill in here, day by day.</p>'}</div>
  <div class="tr-links">
    <button class="rf-stat" data-act="tab" data-tab="check"><span class="rf-ic sky">${ICON('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2"/>', 18)}</span><b>Check-in</b><small>${my.checkinToday ? 'done today' : 'sleep & screen time'}</small></button>
    <button class="rf-stat" data-act="tab" data-tab="week"><span class="rf-ic blue">${ICON('<path d="M6 20V10M12 20V4M18 20v-7"/>', 18)}</span><b>Week</b><small>review & log</small></button>
    <button class="rf-stat" data-act="tab" data-tab="badges"><span class="rf-ic gold">${catIcon('badges', 18)}</span><b>Badges</b><small>${plural(my.badges.reduce((a, b) => a + b.level, 0), 'level')}</small></button>
    <button class="rf-stat" data-act="tab" data-tab="ranks"><span class="rf-ic violet">${RANKS[my.rank].r}</span><b>Ranks</b><small>${Math.max(0, my.xp)} XP</small></button>
  </div>`;
}

// ---- Lists tab (collections) ----
const DEFAULT_LISTS = [
  ['books', '📚', 'Books to read'], ['watch', '🎬', 'To watch'], ['goals', '🎯', 'Goals'], ['wish', '🎁', 'Wishlist'], ['dump', '🧠', 'Brain dump'],
];
const listsAll = () => {
  const m = data.settings.lists || {};
  const base = DEFAULT_LISTS.filter(([id]) => !(m[id] && m[id].gone)).map(([id, icon, name]) => ({ id, icon, name, ...(m[id] || {}) }));
  const extra = vals(m).filter((l) => !DEFAULT_LISTS.some(([id]) => id === l.id) && !l.gone);
  return base.concat(extra.sort((a, b) => (a.ts || 0) - (b.ts || 0)));
};
const listItems = (lid) => vals(data.settings.litems).filter((x) => x.list === lid).sort((a, b) => (a.done - b.done) || ((a.ts || 0) - (b.ts || 0)));
function screenLists(c) {
  const ls = listsAll();
  if (openList && ls.some((l) => l.id === openList)) {
    const l = ls.find((x) => x.id === openList), items = listItems(l.id);
    return `<div class="cat-head"><button class="icon-btn" data-act="list-close" aria-label="Back">${ICON(IC.left, 24)}</button><span class="cat-badge emoji">${esc(l.icon || '📝')}</span><div><h2 class="screen-title">${esc(l.name)}</h2><span class="muted small">${items.filter((x) => !x.done).length} open · ${items.filter((x) => x.done).length} done</span></div></div>
    <form class="lg-form li-form" data-submit="litem-add" data-list="${esc(l.id)}" data-input="li-text"><input class="input" id="li-text" placeholder="Add to ${esc(l.name.toLowerCase())}…" autocomplete="off" maxlength="140"><button class="btn primary" type="submit" aria-label="Add">${ICON(IC.plus, 20)}</button></form>
    <div class="card li-card">${items.length ? items.map((x) => `<div class="li-row${x.done ? ' done' : ''}"><button class="li-tick" data-act="litem-tick" data-id="${esc(x.id)}" aria-label="${x.done ? 'Mark not done' : 'Mark done'}">${x.done ? ICON(IC.check, 14) : ''}</button><span>${esc(x.text)}</span><button class="li-del" data-act="litem-del" data-id="${esc(x.id)}" aria-label="Delete">${ICON(IC.x, 16)}</button></div>`).join('') : '<p class="muted small">Empty for now.</p>'}</div>
    <button class="link danger-link" data-act="list-del" data-id="${esc(l.id)}">Delete this list</button>`;
  }
  openList = null;
  return `<div class="title-row"><h2 class="screen-title">Lists</h2>${gear()}</div>
  <p class="muted small">Your collections: anything worth keeping in one place.</p>
  <section class="ls-grid">${ls.map((l) => { const it = listItems(l.id); return `<button class="ls-card" data-act="list-open" data-id="${esc(l.id)}"><span class="ls-ic">${esc(l.icon || '📝')}</span><b>${esc(l.name)}</b><small>${it.filter((x) => !x.done).length} open${it.some((x) => x.done) ? ` · ${it.filter((x) => x.done).length} done` : ''}</small></button>`; }).join('')}</section>
  <form class="lg-form" data-submit="list-new" data-input="ls-name"><input class="input" id="ls-name" placeholder="New list name…" autocomplete="off" maxlength="40"><button class="btn primary" type="submit" aria-label="Create list">${ICON(IC.plus, 20)}</button></form>`;
}

// ================= magis home: light turquoise, "daily challenge" layout =================
const catDone = (my, qs) => qs.filter((q) => (my.todayCounts[q.id] || 0) >= Math.min(qmax(q), 1e9) || (qmax(q) === Infinity && my.todayCounts[q.id])).length;
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const homeData = (c) => {
  const my = c.P[c.me], th = c.P[c.them], i = my.rank, next = RANKS[i + 1];
  const diff = my.week - th.week;
  return {
    my, th, i, next,
    pct: next ? Math.max(0, Math.min(100, Math.round(((my.xp - RANKS[i].min) / (next.min - RANKS[i].min)) * 100))) : 100,
    lead: diff < 0 ? `${-diff} behind. Your move!` : diff > 0 ? `${diff} ahead. Keep going!` : 'Dead even. Your move.',
    qToday: Object.values(my.todayCounts).reduce((a, n) => a + n, 0),
    water: waterOf(c.me), gs: catGroups(),
  };
};

// ---- Reference style ("Daily challenge" app), in blue ----
const NAV_IC = {
  log: '<path d="M6 3h11a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6z"/><path d="M6 3v18M10 8h5M10 12h5M10 16h3"/>',
  track: '<rect x="4" y="4" width="6" height="6" rx="1.5"/><rect x="14" y="4" width="6" height="6" rx="1.5"/><rect x="4" y="14" width="6" height="6" rx="1.5"/><rect x="14" y="14" width="6" height="6" rx="1.5"/>',
  lists: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1.2"/><circle cx="4.5" cy="12" r="1.2"/><circle cx="4.5" cy="18" r="1.2"/>',
  home: '<path d="M4 11l8-7 8 7v9a1 1 0 0 1-1 1h-4v-6h-6v6H5a1 1 0 0 1-1-1z"/>',
  check: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  us: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
  shop: '<path d="M5 8h14l-1 12H6z"/><path d="M9 8a3 3 0 0 1 6 0"/>',
  week: '<path d="M6 20V10M12 20V4M18 20v-7"/>',
};
const navIcon = (k) => `<svg class="nv-ic" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${NAV_IC[k] || ''}</svg>`;
function refHome(c) {
  const d = homeData(c), { my } = d;
  const t = today(), now = new Date(), dow = (now.getDay() + 6) % 7;
  const week = Array.from({ length: 7 }, (_, k) => dayKey(Date.now() + (k - dow) * 864e5));
  const dn = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const active = (dk) => (my.earnByDay[dk] || 0) > 0 || !!my.checkinByDay[dk] || logItems(dk).length > 0;
  const gs = d.gs; if (!gs.some(([k]) => k === homeCat)) homeCat = gs[0]?.[0] || 'body';
  const qs = (gs.find(([k]) => k === homeCat) || [, []])[1];
  const dateTxt = now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' });
  const GOAL = 100, net = my.todayGain - my.todayLoss, pct = Math.max(0, Math.min(100, Math.round((Math.max(0, my.todayGain) / GOAL) * 100)));
  const items = logItems(t), tasks = items.filter((x) => x.kind === 'task');
  const hour = now.getHours(), hi = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  return `
  <header class="rf-head">
    <span class="rf-av">${esc(nameOf(c.me)[0].toUpperCase())}</span>
    <div class="rf-hi"><b>${hi}, ${esc(nameOf(c.me))}</b><small>${esc(dateTxt)}</small></div>
    <div class="head-right">${gear()}</div>
  </header>
  <section class="rf-hero">
    <div class="rf-hero-txt">
      <span class="rf-kick">Today</span>
      <h2><span class="${net < 0 ? 'neg' : ''}">${net > 0 ? '+' : ''}${net}</span> <small>pts</small></h2>
      <p>${my.todayLoss ? `+${my.todayGain} earned · <span class="neg">−${my.todayLoss}</span> debuffs` : `${plural(d.qToday, 'quest')} done · ${tasks.filter((x) => x.state === 'done').length}/${tasks.length} tasks`}</p>
      <div class="rf-mini-stats"><span>🔥 ${plural(my.streak || 0, 'day')}</span><span>Week ${my.week}</span></div>
    </div>
    <div class="rf-ring" style="--p:${pct}" aria-label="Daily goal: ${Math.max(0, my.todayGain)} of ${GOAL} points"><span><b>${pct}%</b><small>of ${GOAL}</small></span></div>
  </section>
  <div class="card rf-mood"><span class="kicker">How's today going?</span>${moodPicker(t, 'sm')}</div>
  <section class="rf-week" aria-label="This week">${week.map((dk, k) => {
    const isToday = k === dow, done = active(dk), past = k < dow;
    const m = moodOf(dk);
    return `<button class="rf-day${isToday ? ' today' : ''}${done ? ' done' : ''}${past ? ' past' : ''}" data-act="log-open-day" data-v="${dk}" aria-label="${esc(longDay(dk))}"><span>${dn[k]}</span><i style="${m && !isToday ? `background:${moodC(m)};border-color:${moodC(m)}` : ''}">${done ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5 9-10"/></svg>' : isToday ? 'Today' : ''}</i></button>`;
  }).join('')}</section>
  ${my.checkinToday ? '' : `<button class="rf-check" data-act="tab" data-tab="check"><span><b>Morning check-in</b><small>Screen time, sleep, bed · up to +25</small></span><span class="rf-go">Start</span></button>`}
  <div class="rf-sec"><b>Today's log</b><button class="rf-all" data-act="tab" data-tab="log">Journal <span>›</span></button></div>
  <div class="card jr-log">${items.length ? items.slice(-6).map(logRow).join('') : '<p class="muted small jr-empty">Rapid log your day: tasks, events, notes.</p>'}</div>
  ${logAddBar(t, 'home-log')}
  <div class="rf-sec"><b>Quests</b><button class="rf-all" data-act="open-cat" data-v="${homeCat}">See all <span>›</span></button></div>
  <div class="rf-chips">${gs.map(([k, list]) => `<button class="rf-chip${k === homeCat ? ' on' : ''}" data-act="home-cat" data-v="${k}">${CAT[k]} <small>${catDone(my, list)}/${list.length}</small></button>`).join('')}</div>
  ${questList(c, qs)}
  <div class="rf-sec"><b>Your stats</b></div>
  <section class="rf-stats">
    <button class="rf-stat" data-act="tab" data-tab="shop"><span class="rf-ic blue">💎</span><b>${my.bal}</b><small>pts to spend</small></button>
    <button class="rf-stat" data-act="tab" data-tab="slips"><span class="rf-ic red">${catIcon('slips', 18)}</span><b>${my.todaySlips || 0}</b><small>debuffs today</small></button>
    <button class="rf-stat" data-act="tab" data-tab="ranks"><span class="rf-ic violet">${RANKS[d.i].r}</span><b>${esc(rankName(d.i))}</b><small>${d.next ? `${d.next.min - my.xp} XP to ${d.next.r}` : 'Max rank'}</small></button>
    <button class="rf-stat" data-act="tab" data-tab="check"><span class="rf-ic sky">💧</span><b>${litres(d.water)} L</b><small>of 2 L water</small></button>
  </section>`;
}
function homeE1(c) {
  return refHome(c);
}
function homeE1Battle(c) {
  const my = c.P[c.me], th = c.P[c.them];
  const diff = my.week - th.week;
  const bubble = diff < 0 ? `${-diff} behind. Not done yet!` : diff > 0 ? `${diff} ahead. Keep the pressure on!` : 'Dead even. Your move.';
  return `
  <header class="e1-head">
    <div><span class="kicker">修行編 · CHAPTER ${c.chapter}</span><h1>TRAINING ARC</h1></div>
    <div class="head-right">${gear()}</div>
  </header>
  <div class="vs-wrap">
  <section class="rival" aria-label="This week's score">
    <div class="rv-left"></div><div class="rv-right"></div>
    <span class="rv-sprite them">${spriteSvg(c.them)}</span><span class="rv-sprite me">${spriteSvg(c.me)}</span>
    <span class="rv-kanji" aria-hidden="true">修</span>
    <div class="rv-me"><span>${esc(nameOf(c.me))} · ${RANKS[my.rank].r}</span><div class="rv-score"><b>${my.week}</b><div class="rv-stats">${((n) => `<span><i>${n}</i> quest${n === 1 ? '' : 's'} today</span>`)(Object.values(my.todayCounts).reduce((a, n) => a + n, 0))}${((n) => `<span><i>${n}</i> day${n === 1 ? '' : 's'} streak</span>`)(my.streak || 0)}</div></div>${delta(my)}</div>
    <div class="bubble">${esc(bubble)}</div>
    <div class="rv-them"><span>${esc(nameOf(c.them))} · ${RANKS[th.rank].r}</span><b>${th.week}</b>${delta(th)}</div>
    <span class="sfx" aria-hidden="true">ゴゴゴ</span><span class="vs">VS</span>
  </section>
  ${rankStrip(c)}
  </div>
  ${checkinCard(c)}
  ${catTiles(c)}
  ${teamCard(c)}
  ${extraTiles(c)}`;
}

// ----- Water: 8 glasses of 250 ml; reaching 2 L earns points once a day -----
const GLASS_ML = 250, WATER_GOAL = 2000, WATER_PTS = 15;
const resetTs = () => Number(data.settings.resetAt) || 0;
const waterEntries = (who, day) => data.entries.filter((e) => e.kind === 'water' && e.who === who && (e.day || dayKey(e.ts)) === day && (e.ts || 0) >= resetTs());
const waterOf = (who, day = today()) => waterEntries(who, day).reduce((t, e) => t + (Number(e.ml) || 0), 0);
const waterBonus = (who, day = today()) => data.entries.find((e) => e.kind === 'earn' && e.questId === 'water' && e.who === who && (e.day || dayKey(e.ts)) === day && (e.ts || 0) >= resetTs());
const litres = (ml) => (ml / 1000).toFixed(ml % 1000 === 0 ? 0 : ml % 500 === 0 ? 1 : 2);
const glassSvg = (full) => `<svg class="glass${full ? ' full' : ''}" aria-hidden="true" width="22" height="28" viewBox="0 0 22 28"><path d="M3 3h16l-2.2 21.2a2 2 0 0 1-2 1.8H7.2a2 2 0 0 1-2-1.8z" class="g-body"/>${full ? '<path d="M4.1 9h13.8l-1.6 15a1.2 1.2 0 0 1-1.2 1.1H6.9a1.2 1.2 0 0 1-1.2-1.1z" class="g-water"/>' : ''}</svg>`;
function waterCard(c) {
  const ml = waterOf(c.me), them = waterOf(c.them), glasses = Math.round(ml / GLASS_ML), done = ml >= WATER_GOAL;
  const head = isD() ? 'Hydration' : 'Water';
  return `<section class="card water${done ? ' done' : ''}" id="water" aria-label="Water today">
    <div class="w-top"><span class="kicker">${head}</span><span class="w-amt"><b>${litres(ml)}</b> / ${litres(WATER_GOAL)} L</span></div>
    <div class="w-glasses">${Array.from({ length: Math.max(8, glasses) }, (_, i) => glassSvg(i < glasses)).join('')}</div>
    <div class="w-row">
      <button class="btn small w-minus" data-act="water-undo" aria-label="Remove a glass"${ml ? '' : ' disabled'}>−</button>
      <button class="btn primary w-plus" data-act="water-add">+ Glass <small>250 ml</small></button>
    </div>
    <p class="w-foot muted small">${done ? `<span class="plus">+${WATER_PTS} earned</span>` : `Reach 2 L for <b class="plus">+${WATER_PTS}</b>`} · ${esc(nameOf(c.them))} ${litres(them)} L</p>
  </section>`;
}

// ----- D: The Apothecary -----
function homeD(c) {
  const my = c.P[c.me], th = c.P[c.them];
  const date = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }).toUpperCase();
  return `
  <header class="d-head"><div class="d-top">${gear()}</div><span class="kicker">A DISPENSARY FOR TWO</span><h1>The Apothecary</h1></header>
  <section class="rx">
    <div class="rx-top"><span>℞ THIS WEEK</span><span>${date}</span></div>
    <div class="rx-grid">
      <div><span class="rx-k">${esc(nameOf(c.me))}</span><b class="rx-n accent">${my.week}</b>${delta(my)}</div>
      <div><span class="rx-k">${esc(nameOf(c.them))} · ${esc(RANKS[th.rank].r)}</span><b class="rx-n">${th.week}</b>${delta(th)}</div>
    </div>
    ${rankStrip(c)}
  </section>
  ${checkinCard(c)}
  ${catTiles(c)}
  ${teamCard(c)}
  ${extraTiles(c)}`;
}
const PILL_COLS = ['#C9737F', '#8FA98A', '#9C8FC4', '#E0BE62', '#86A9C9', '#C98A5E', '#7FB8A6', '#D49AB8'];
const hashId = (id) => [...String(id)].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);
// ----- Training Arc: original pixel art (characters and RPG items), drawn as crisp SVG rects -----
const PIX = {"sprites":{"magis":{"grid":["................","................",".....OOOOOO.....","....OHHHHHHO....","...OHHHHHhHHO...","...OHhHHHHHhO...","...OHSSSSSSHO...","...OSESSSSESO...","...OSsSSSSsSO...","...OSSSMMSSSO...","....OSSSSSSO....",".....OOSSOO.....","..OOTTTOOTTTOO..",".OTTTTTTTTTTTTO.","OTTTtTTTTTTtTTTO","OSSOtTTTTTTtOSSO","OSSOTTTTTTTTOSSO",".OOOTTTTTTTTOOO.","...OwwwwwwwwO...","...OPPPPPPPPO...","...OPPPppPPPO...","...OPPPOOPPPO...","...OPPPOOPPPO...","...OpppOOpppO...","...OFFFOOFFFO...","...OOOOO.OOOOO.."],"pal":{"O":"#383838","S":"#F3C9A2","s":"#D9A57E","E":"#2A2A2A","M":"#B8665A","H":"#F4D46A","h":"#CFA83C","T":"#9FD3F0","t":"#6FAED6","P":"#A0A0A8","p":"#7E7E88","w":"#D6D6DC","F":"#F2F2F2"}},"carm":{"grid":["................",".....OOOOOO.....","....OHHHlHHO....","...OHHHlHHHHO...","..OHHHlHHHHHcO..","..OHHhHHhHHhcO..","..OHhSShSShShO..","..OHSOSSSSOSHO..","..OHSESSSSESHO..","..OHbSSSSSSbHO..",".OHlSSSMMSSSlHO.",".OHHlSSSSSSlHHO.",".OHHHOSSSSOHHHO.",".OHlOWKKKKWOlHO.",".OHOWWWKKWWWOHO.",".OHOWWWWWWWCWOHO","..OWwWWWWWWwWO..","..OSwWWWWWWwSO..","..OSOWWWWWWOSO..","...O.OWWWWO.O...",".....ORRRRO.....",".....OPPPPO.....",".....OPOOPO.....",".....OPOOPO.....",".....OFOOFO.....",".....OOO.OOO...."],"pal":{"O":"#383838","S":"#F3C9A2","s":"#D9A57E","E":"#2A2A2A","M":"#D85A7A","H":"#7A4A2A","h":"#5A3218","l":"#A86E40","c":"#F08AB0","b":"#F4A8A8","G":"#8E5A5A","g":"#DDF1FA","W":"#FFFFFF","w":"#D6D6D6","K":"#F4A6C4","C":"#6FB7E0","R":"#C04870","P":"#4A4050","F":"#7A3A4A"}}},"items":{"potion":["....OOOO....","....OkkO....","....OkkO....","...OOGGOO...","...OGWGGO...","..OGAAAAGO..",".OAALAAAAaO.",".OALAAAAAaO.",".OAAAAAAAaO.",".OAAAAAAAaO.","..OaaaaaaO..","...OOOOOO..."],"berry":[".....OO.....","....OggO....","...OOgOO....","..OAAAAAO...",".OALAAAAaO..",".OALAAAAAaO.",".OAAAAAAAaO.",".OAAAAAAAaO.","..OAAAAAaO..","...OaaaaO...","....OOOO....","............"],"candy":["............","............","............","O.O.OOOO.O.O","OAOOALAAOOAO","OAAOLAAAOAAO","OAAOAAAaOAAO","OAOOAAaaOOAO","O.O.OOOO.O.O","............","............","............"],"scroll":["............","..OOOOOOOO..",".OkWkkkkkkO.",".OOOOOOOOOO.","..OPPPPPPO..","..OPAAAAPO..","..OPPPPPPO..","..OPAAAPPO..","..OPPPPPPO..",".OOOOOOOOOO.",".OkkkkkkkWO.","..OOOOOOOO.."],"gem":["............","............","...OOOOOO...","..OLLAAAaO..",".OLAAAAAAaO.",".OOOOOOOOOO.","..OAAAAAaO..","...OAAAaO...","....OAaO....",".....OO.....","............","............"],"egg":["....OOOO....","...OLLAAO...","..OLAAAAaO..","..OAAPAAaO..",".OAAPPAAAaO.",".OAAAAAPAaO.",".OAAAAAAAaO.",".OAPAAAAAaO.","..OAAAAAaO..","...OaaaaO...","....OOOO....","............"],"mug":["............","..OOOOOOO...",".OWWWWWWWO..",".OAAAAAAAOO.",".OALAAAAAOAO",".OALAAAAAO.O",".OAAAAAAAOAO",".OAAAAAAAOO.",".OaAAAAAaO..",".OaaaaaaaO..","..OOOOOOO...","............"],"chest":["............","............","..OOOOOOOO..",".OAAAAAAAAO.",".OALAAAAAaO.","OOOOOyyOOOOO","OAAAOyyOAAaO","OAAAAOOAAAaO","OAAAAAAAAAaO","OaaaaaaaaaaO","OOOOOOOOOOOO","............"],"book":["............",".OOOOOOOOO..",".OAAAAAAAOO.",".OALAAAAAOWO",".OAAWWWAAOWO",".OAAAAAAAOWO",".OAAAAAAAOWO",".OAAAAAAAOWO",".OaaaaaaaOWO",".OOOOOOOOOO.","............","............"]},"fixed":{"O":"#383838","k":"#A87040","G":"#CFE8F0","W":"#FFFFFF","P":"#F4EAC8","g":"#48A048","y":"#B8B8C0"},"colors":{"red":["#E0403A","#A82820","#FF9C90"],"orange":["#F08030","#B85818","#FFC090"],"yellow":["#F0C030","#B88E10","#FFE890"],"green":["#48B048","#2E7E2E","#A8E8A0"],"teal":["#38A8A0","#227A74","#A0E8E0"],"blue":["#3890F8","#2060B8","#A8D0FF"],"purple":["#8058D0","#583898","#C8B0F8"],"pink":["#E070A0","#A84878","#FFC0D8"],"brown":["#A87040","#784820","#E0B890"]}};
const pxSvg = (grid, pal, px, cls) => {
  let r = '';
  grid.forEach((row, y) => {
    for (let x = 0; x < row.length;) {
      const ch = row[x];
      if (ch === '.') { x++; continue; }
      let w = 1; while (row[x + w] === ch) w++;
      r += `<rect x="${x}" y="${y}" width="${w}" height="1" fill="${pal[ch]}"/>`;
      x += w;
    }
  });
  const W = grid[0].length, H = grid.length;
  return `<svg class="${cls}" viewBox="0 0 ${W} ${H}" width="${W * px}" height="${H * px}" shape-rendering="crispEdges" aria-hidden="true">${r}</svg>`;
};
const SPRITE_OF = { p1: 'magis', p2: 'carm' };
const spriteSvg = (who, px = 3) => { const s = PIX.sprites[SPRITE_OF[who]]; return pxSvg(s.grid, s.pal, px, 'sprite'); };
const ITEM_COLORS = Object.keys(PIX.colors);
const CAT_ITEM = { body: 'potion', mind: 'scroll', care: 'berry', home: 'chest', us: 'egg', food: 'candy', drinks: 'mug', fun: 'gem', unlock: 'chest' };
const ITEM_OF = {
  cardio: ['potion', 'red'], strength: ['potion', 'orange'], steps: ['potion', 'green'],
  deepwork: ['book', 'blue'], book: ['book', 'green'], journal: ['scroll', 'brown'], gratitude: ['scroll', 'pink'], meditate: ['gem', 'purple'],
  nophone: ['gem', 'teal'], podcast: ['gem', 'blue'], plantomorrow: ['scroll', 'blue'], planweek: ['scroll', 'green'], music: ['gem', 'pink'],
  puzzle: ['gem', 'orange'], cardtrick: ['gem', 'red'], poem: ['scroll', 'purple'],
  teeth: ['candy', 'teal'], floss: ['candy', 'blue'], skincare: ['berry', 'pink'], shower: ['potion', 'blue'], bed: ['egg', 'blue'],
  vitamins: ['candy', 'orange'], breakfast: ['berry', 'yellow'], veg: ['berry', 'green'], stretch: ['potion', 'teal'], outside: ['berry', 'orange'],
  groom: ['candy', 'purple'], outfit: ['egg', 'purple'],
  dishes: ['potion', 'blue'], cook: ['berry', 'red'], mealprep: ['chest', 'green'], groceries: ['chest', 'orange'], tidy: ['gem', 'teal'],
  trash: ['egg', 'green'], kitchen: ['potion', 'teal'], laundry: ['scroll', 'blue'], fold: ['scroll', 'pink'], iron: ['gem', 'orange'],
  vacuum: ['chest', 'purple'], mop: ['potion', 'green'], dust: ['candy', 'yellow'], bathroom: ['potion', 'purple'], sheets: ['scroll', 'yellow'],
  fridge: ['chest', 'teal'],
  call: ['gem', 'blue'], game: ['gem', 'purple'], movie: ['chest', 'brown'], episode: ['candy', 'red'], ldate: ['egg', 'pink'],
  callmeal: ['berry', 'red'], cookcall: ['berry', 'orange'], workcall: ['potion', 'red'], studycall: ['book', 'blue'], walkcall: ['potion', 'green'],
  album: ['gem', 'pink'], deeptalk: ['scroll', 'purple'], samebook: ['book', 'pink'], planvisit: ['egg', 'yellow'], thanks: ['scroll', 'pink'],
  surprise: ['chest', 'pink'],
  sweet: ['candy', 'pink'], dessert: ['candy', 'brown'], soda: ['mug', 'red'], takeout: ['chest', 'red'], beer: ['mug', 'yellow'],
  gaming: ['gem', 'purple'], show: ['gem', 'blue'], lazy: ['egg', 'yellow'],
  feast: ['chest', 'orange'], marathon: ['gem', 'teal'], favor: ['scroll', 'pink'], gift: ['chest', 'pink'], visitday: ['egg', 'pink'],
};
const itemSvg = (id, cat, px = 2) => {
  const [shape, col] = ITEM_OF[id] || [CAT_ITEM[cat] || 'gem', ITEM_COLORS[hashId(id) % ITEM_COLORS.length]];
  const [A, a, L] = PIX.colors[col];
  return pxSvg(PIX.items[shape], { ...PIX.fixed, A, a, L }, px, 'px-item');
};
function pill(q, taken) {
  const h = hashId(q.id), col = PILL_COLS[h % PILL_COLS.length], shape = (h >>> 3) % 6;
  const ink = 'var(--ink)', sw = 1.4;
  const shapes = [
    `<rect x="4" y="5" width="32" height="14" rx="7" fill="#FFFDF9" stroke="${ink}" stroke-width="${sw}"/><path d="M11 5h9v14h-9a7 7 0 0 1 0-14z" fill="${col}" stroke="${ink}" stroke-width="${sw}"/>`,
    `<circle cx="20" cy="12" r="9" fill="${col}" stroke="${ink}" stroke-width="${sw}"/><path d="M13 12h14" stroke="${ink}" stroke-width="1" opacity="0.6"/>`,
    `<ellipse cx="20" cy="12" rx="15" ry="7.5" fill="${col}" stroke="${ink}" stroke-width="${sw}"/><path d="M8 12h24" stroke="${ink}" stroke-width="1" opacity="0.5"/>`,
    `<ellipse cx="20" cy="12" rx="12" ry="8.5" fill="${col}" stroke="${ink}" stroke-width="${sw}"/><ellipse cx="16" cy="9" rx="4" ry="2" fill="#FFFFFF" opacity="0.55"/>`,
    `<path d="M20 3l11 9-11 9-11-9z" fill="${col}" stroke="${ink}" stroke-width="${sw}" stroke-linejoin="round"/>`,
    `<rect x="9" y="4" width="22" height="16" rx="5" fill="${col}" stroke="${ink}" stroke-width="${sw}"/><path d="M20 6v12" stroke="${ink}" stroke-width="1" opacity="0.5"/>`,
  ];
  return `<svg class="pill${taken ? ' taken' : ''}" aria-hidden="true" width="40" height="24" viewBox="0 0 40 24">${shapes[shape]}${taken ? `<circle cx="33" cy="18" r="5.5" fill="var(--plus)"/><path d="M30.5 18l1.8 1.8 3.2-3.4" fill="none" stroke="#FFFFFF" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>` : ''}</svg>`;
}
const capsule = (filled) => `<svg aria-hidden="true" width="24" height="12" viewBox="0 0 24 12"><rect x=".75" y=".75" width="22.5" height="10.5" rx="5.25" fill="${filled ? 'var(--accent)' : 'var(--panel)'}" stroke="var(--ink)" stroke-width="1.5"/><path d="M6 .75h6v10.5H6A5.25 5.25 0 0 1 6 .75z" fill="var(--accent)"/></svg>`;

// ----- Check-in / Check-up (+ slips) -----
let ci = { screenMin: null, sleepH: null, phoneOut: false, onTime: false };
const SCREEN_OPTS = [30, 60, 90, 120, 150, 180, 210, 240, 300, 360];
const SLEEP_OPTS = [5, 6, 7, 8, 9, 10];
function screenCheck(c) {
  const my = c.P[c.me];
  const ex = my.checkinToday;
  const screenDay = addDays(c.today, -1);
  const allow = screenAllowance(data.settings, my.rank, screenDay);
  const v = ex || ci;
  const chip = (field, val, label) => `<button class="chip${v[field] === val ? ' on' : ''}" data-act="ci-set" data-f="${field}" data-v="${val}" aria-pressed="${v[field] === val}"${ex ? ' disabled' : ''}>${label}</button>`;
  const toggle = (field, label) => `<button class="min-row" data-act="ci-toggle" data-f="${field}"${ex ? ' disabled' : ''}><span class="tick${v[field] ? ' ok' : ''}" aria-hidden="true">${v[field] ? '✓' : ''}</span><span>${label}</span></button>`;
  const r = checkinPoints(v, allow);
  return `<h2 class="screen-title">${isD() ? 'Check-up' : 'Check-in'}</h2>
  <div class="card">
    <h3 class="sub-title">${ex ? `Done today: ${signed(ex.pts)}` : 'Morning check-in'}</h3>
    <span class="field-l">Phone screen time yesterday (allowed ${fmtMin(allow)})</span>
    <div class="chips">${SCREEN_OPTS.map((m) => chip('screenMin', m, m >= 360 ? '6h+' : fmtMin(m))).join('')}</div>
    <span class="field-l">Hours slept</span>
    <div class="chips">${SLEEP_OPTS.map((h) => chip('sleepH', h, h === 5 ? '≤5' : h === 10 ? '10+' : String(h))).join('')}</div>
    ${toggle('phoneOut', 'Phone stayed out of bed')}
    ${toggle('onTime', 'Went to bed at my usual time')}
    <div class="preview">${r.parts.map(([l, p]) => `<div class="pv-row"><span>${esc(l)}</span><b class="${p < 0 ? 'minus' : p > 0 ? 'plus' : ''}">${signed(p)}</b></div>`).join('')}<div class="pv-row total"><span>Total</span><b>${signed(r.pts)}</b></div></div>
    ${ex ? '<button class="btn wide" data-act="ci-redo">Redo today\'s check-in</button>' : `<button class="btn primary wide" data-act="save-checkin" data-allow="${allow}">Save check-in</button>`}
    <p class="muted small">Screen time is in iPhone Settings → Screen Time. Don't count calls with each other.</p>
  </div>
  ${waterCard(c)}`;
}

// ----- Shop / Shelf -----
function treatTile(t, c, mode) {
  const st = treatState(t, c), my = c.P[c.me];
  const rx = isD() ? (RX_TREAT[t.id] ? `<i class="rx-t">℞ ${esc(RX_TREAT[t.id])}</i>` : '') : `<span class="t-item">${itemSvg(t.id, t.group)}</span>`;
  if (mode === 'slip') return `<button class="tile slip" data-act="slip" data-id="${esc(t.id)}"><b>${esc(t.label)}</b>${rx}<span class="tile-pts minus">−${st.slip}</span><small>${st.used}/${t.cap} this week${st.capped ? ' · ×2' : ''}</small></button>`;
  const why = st.locked ? `Rank ${RANKS[t.rank].r}` : st.notToday ? 'Fri to Sun' : st.poor ? `${st.price - my.bal} more` : st.used ? `${st.used}× this week` : '';
  return `<button class="tile${st.canPlan ? '' : ' locked'}" data-act="plan" data-id="${esc(t.id)}"><b>${esc(t.label)}</b>${rx}<span class="tile-pts">${st.price}</span>${why ? `<small>${why}</small>` : ''}</button>`;
}
function screenShop(c) {
  const my = c.P[c.me];
  const groups = { food: 'Food', drinks: 'Drinks', fun: 'Downtime', unlock: 'Rank unlocks' };
  const html = Object.entries(groups).map(([g, title]) => {
    const ts = liveTreats().filter((t) => (t.group || 'fun') === g);
    return ts.length ? `<div class="sec-title"><span>${isD() ? title.toUpperCase() : title}</span></div><div class="tiles">${ts.map((t) => treatTile(t, c)).join('')}</div>` : '';
  }).join('');
  return `<h2 class="screen-title">${isD() ? 'The Shelf' : 'Shop'}</h2>
  <p class="muted">You have <b>${my.bal}</b> pts. ${c.weekend ? 'Weekend prices are on.' : 'Cheaper on weekends.'}</p>
  ${html}`;
}
const backHead = (icon, title, sub) => `<div class="cat-head"><button class="icon-btn" data-act="tab" data-tab="home" aria-label="Back"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button><span class="cat-badge">${catIcon(icon, 30)}</span><div><h2 class="screen-title">${title}</h2><span class="muted small">${sub}</span></div></div>`;
function screenSlips(c) {
  const my = c.P[c.me];
  const ts = liveTreats().filter((t) => t.slip);
  return `${backHead('slips', isD() ? 'Side effects' : 'Debuffs', my.todayLoss ? `−${my.todayLoss} today` : 'Be honest. Planning it in the shop first is half the price.')}
  <div class="tiles">${ts.map((t) => treatTile(t, c, 'slip')).join('')}</div>
  <p class="muted small">Over the weekly limit, a ${isD() ? 'side effect' : 'debuff'} counts double.</p>`;
}
const BADGE_ICONS = {
  spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6"/>',
  clock: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>',
  dumbbell: '<path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11"/>',
  iron: '<path d="M8 9a4 4 0 0 1 8 0"/><path d="M7 9h10l1.5 10h-13z"/>',
  steps: '<path d="M7 16c-1.5 0-2-1.5-2-3s.5-4 2-4 2 2.5 2 4-.5 3-2 3z"/><path d="M17 11c-1.5 0-2-1.5-2-3s.5-4 2-4 2 2.5 2 4-.5 3-2 3z"/><path d="M6 19h2M16 14h2"/>',
  book: '<path d="M4 5h6a2 2 0 0 1 2 2v12a2 2 0 0 0-2-2H4zM20 5h-6a2 2 0 0 0-2 2v12a2 2 0 0 1 2-2h6z"/>',
  note: '<path d="M9 18V6l10-2v12"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="16" r="2"/>',
  shield: '<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  phone: '<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M4 4l16 16"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  smile: '<circle cx="12" cy="12" r="8"/><path d="M8.5 14a4 4 0 0 0 7 0"/><path d="M9 10h.01M15 10h.01"/>',
  drop: '<path d="M12 3c3 4 6 7 6 10.5A6 6 0 0 1 6 13.5C6 10 9 7 12 3z"/>',
  home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-5h4v5"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4"/><path d="M12 13v4M8 20h8"/>',
  crown: '<path d="M4 8l4 4 4-7 4 7 4-4-2 10H6z"/>',
  quill: '<path d="M20 4C12 4 7 10 6 18l-2 2"/><path d="M8 14c4 0 8-3 9-7"/>',
  pan: '<circle cx="10" cy="13" r="6"/><path d="M16 13h6"/>',
  heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
  letter: '<path d="M4 6h16v12H4z"/><path d="M4 6l8 7 8-7"/>',
  table: '<path d="M4 10h16M6 10v8M18 10v8"/><circle cx="8" cy="6" r="2"/><circle cx="16" cy="6" r="2"/>',
  check: '<circle cx="12" cy="12" r="8"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/>',
  flag: '<path d="M5 21V4"/><path d="M5 4h12l-2 4 2 4H5"/>',
};
const TIERS = ['locked', 'bronze', 'silver', 'gold', 'platinum', 'diamond'];
const TIER = (b) => TIERS[b.level || 0];
const TIER_COL = {
  e1: { bronze: '#D9935A', silver: '#C9CED6', gold: '#F2C94C', platinum: '#E8E4D8', diamond: '#B9E3F0' },
  d: { bronze: '#A0623A', silver: '#77738A', gold: '#A8842C', platinum: '#5E7F7A', diamond: '#4F6FA8' },
};
const SEAL = (() => { // scalloped wax-seal outline
  let d = ''; const n = 18;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2, r = i % 2 ? 27 : 30;
    d += `${i ? 'L' : 'M'}${(32 + r * Math.cos(a)).toFixed(1)} ${(32 + r * Math.sin(a)).toFixed(1)}`;
  }
  return d + 'Z';
})();
function medal(b) {
  const col = TIER_COL[isD() ? 'd' : 'e1'][TIER(b)];
  const icon = BADGE_ICONS[b.icon] || BADGE_ICONS.spark;
  const ink = b.got ? (isD() ? '#FFFFFF' : '#0D1117') : 'var(--muted)';
  const shape = isD()
    ? `<path d="${SEAL}" fill="${b.got ? col : 'none'}" stroke="${b.got ? col : 'var(--muted)'}" stroke-width="2"${b.got ? '' : ' stroke-dasharray="3 3"'}/>${b.got ? '<circle cx="32" cy="32" r="20" fill="none" stroke="rgba(255,255,255,0.45)" stroke-width="1.5"/>' : ''}`
    : `<polygon points="32,3 57,17.5 57,46.5 32,61 7,46.5 7,17.5" fill="${b.got ? col : 'none'}" stroke="${b.got ? col : 'var(--muted)'}" stroke-width="2.5"${b.got ? '' : ' stroke-dasharray="4 3"'}/>${b.got ? '<polygon points="32,10 51,21 51,43 32,54 13,43 13,21" fill="none" stroke="rgba(13,17,23,0.35)" stroke-width="1.5"/>' : ''}`;
  return `<svg class="medal${b.got ? ' got' : ''}" viewBox="0 0 64 64" width="68" height="68" aria-hidden="true">${shape}<g transform="translate(18 18) scale(1.1667)" fill="none" stroke="${ink}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${icon}</g></svg>`;
}
function screenBadges(c) {
  const my = c.P[c.me], th = c.P[c.them];
  const list = [...my.badges].sort((a, b) => (b.level - a.level) || ((b.cur - b.from) / (b.goal - b.from) - (a.cur - a.from) / (a.goal - a.from)));
  const levels = my.badges.reduce((a, b) => a + b.level, 0), maxLv = my.badges.length * 5;
  const xp = my.badges.reduce((a, b) => a + b.earned, 0);
  const qName = (id) => (data.settings.quests || []).find((x) => x.id === id)?.label || (id === 'water' ? 'Water' : id);
  return `${backHead('badges', isD() ? 'Badges' : 'Badges', SOLO ? `${levels} level${levels === 1 ? '' : 's'} earned` : `${esc(nameOf(c.them))}: ${th.badges.reduce((a, b) => a + b.level, 0)} levels`)}
  <div class="bd-sum"><div><b>${levels}</b><span>of ${maxLv} levels</span></div><div><b>+${xp}</b><span>XP from badges</span></div></div>
  <p class="muted small">Each badge has 5 levels: bronze, silver, gold, platinum, diamond. Every level pays XP, and badges tied to quests give those quests +5% points per level.</p>
  <div class="bd-grid">${list.map((b) => {
    const pct = b.maxed ? 100 : Math.round(((b.cur - b.from) / (b.goal - b.from)) * 100);
    const perk = b.quests?.length ? `<small class="bd-perk${b.level ? ' on' : ''}">${b.level ? `+${b.level * 5}%` : '+5% per level'} on ${esc(b.quests.slice(0, 2).map(qName).join(', '))}${b.quests.length > 2 ? ` +${b.quests.length - 2}` : ''}</small>` : '';
    return `<div class="bd${b.got ? ' got' : ''} tier-${TIER(b)}">
    <div class="bd-medal">${medal(b)}${b.level ? `<span class="bd-lv">${LEVEL_NAMES[b.level]}</span>` : ''}</div>
    <b class="bd-name">${esc(b.name)}</b>
    <small class="bd-desc">${b.maxed ? 'Max level' : esc(b.desc)}</small>
    <div class="bd-prog"><div class="bar"><i style="width:${pct}%"></i></div><small>${b.maxed ? `${b.cur.toLocaleString('en-GB')} · MAX` : `${b.cur.toLocaleString('en-GB')}/${b.goal.toLocaleString('en-GB')} → ${LEVEL_NAMES[b.level + 1]}`}</small></div>
    ${perk}
  </div>`;
  }).join('')}</div>`;
}
function screenRanks(c) {
  const my = c.P[c.me];
  return `${backHead('rank', isD() ? 'Titles' : 'Ranks', `${Math.max(0, my.xp)} XP`)}
  <div class="list">${RANKS.map((r, i) => {
    const reached = my.rank >= i, current = my.rank === i;
    return `<div class="rank-row${reached ? ' reached' : ' locked'}${current ? ' current' : ''}"><span class="rank-big">${reached ? r.r : '?'}</span><span class="rank-txt"><b>${reached ? esc(rankName(i)) : '? ? ?'}${current ? ' · you' : ''}</b><small>${reached ? esc(r.perk) : 'Hidden until you reach it'}</small></span><span class="pts">${r.min}</span></div>`;
  }).join('')}</div>
  <p class="muted small">XP = everything you've earned minus ${isD() ? 'side effects' : 'debuffs'}. Planned treats don't cost XP.</p>`;
}

// ----- WEEK / Ledger: review, badges, history -----
function screenWeek(c) {
  if (!['review', 'meeting', 'history'].includes(weekSub) || (SOLO && weekSub === 'meeting')) weekSub = 'review';
  const subs = SOLO ? { review: 'Review', history: 'History' } : { review: 'Review', meeting: 'Meeting', history: isD() ? 'History' : 'Log' };
  const body = { review: weekReview, meeting: weekMeeting, history: weekHistory }[weekSub](c);
  return `<div class="title-row"><h2 class="screen-title">${isD() ? 'The Ledger' : 'Week'}</h2>${gear()}</div>
  <div class="subtabs ${SOLO ? 'two' : 'three'}">${Object.entries(subs).map(([k, v]) => `<button class="sub${weekSub === k ? ' on' : ''}" data-act="sub" data-v="${k}">${v}</button>`).join('')}</div>
  ${body}`;
}
function weekReview(c) {
  const lastWk = addDays(c.thisWeek, -7);
  const wk = reviewWeek && c.weeks.includes(reviewWeek) ? reviewWeek : (parseDay(c.today).getDay() === 1 && c.weeks.includes(lastWk) ? lastWk : c.thisWeek);
  const recent = c.weeks.slice(-4);
  const label = (k) => (k === c.thisWeek ? 'This week' : k === lastWk ? 'Last week' : parseDay(k).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }));
  const res = c.results.find((r) => r.wk === wk);
  const qLabel = { meeting: 'Weekly meeting', ...Object.fromEntries((data.settings.quests || []).map((q) => [q.id, q.label])) };
  const col = (who) => {
    const p = c.P[who], w = p.weekStat[wk];
    if (!w) return '';
    const total = Object.values(w.quests).reduce((a, b) => a + b, 0);
    const top = Object.entries(w.quests).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const avgScreen = w.screenN ? Math.round(w.screenSum / w.screenN) : null;
    const avgSleep = w.sleepN ? (w.sleepSum / w.sleepN).toFixed(1) : null;
    const slipNames = w.slips.map((id) => data.settings.treats.find((t) => t.id === id)?.label || id);
    return `<div class="card rv-col"><b>${esc(nameOf(who))}</b><span class="big">${p.weekly[wk] || 0}</span>
      <span>${total} quest${total === 1 ? '' : 's'} done</span>
      ${top.map(([id, n]) => `<span class="muted">${esc(qLabel[id] || id)} ×${n}</span>`).join('')}
      <span>Check-ins ${w.checkins}/7</span>
      <span>Screen ${avgScreen != null ? fmtMin(avgScreen) + ' avg' : '–'}</span>
      <span>Sleep ${avgSleep != null ? avgSleep + 'h avg' : '–'}</span>
      <span class="${slipNames.length ? 'minus' : 'plus'}">${slipNames.length ? `${isD() ? 'Side effects' : 'Debuffs'}: ${esc(slipNames.join(', '))}` : (isD() ? 'No side effects' : 'No debuffs')}</span></div>`;
  };
  const me = c.P[c.me].weekStat[wk];
  const maxPts = Math.max(30, ...(me?.days || []).map((d) => Math.abs(d.pts)));
  const chart = me ? `<div class="card"><h3 class="sub-title">Your points per day</h3><div class="daychart">${me.days.map((d, i) => `<div class="dc-col"><span class="dc-v">${d.pts || ''}</span><div class="dc-bars"><i class="dc-a${d.pts < 0 ? ' neg' : ''}" style="height:${Math.min(100, (Math.abs(d.pts) / maxPts) * 100)}%"></i></div><span>${DAY_NAMES[i][0]}</span></div>`).join('')}</div></div>` : '';
  return `<div class="seg wrap">${recent.map((k) => `<button class="btn small${k === wk ? ' primary' : ''}" data-act="review-week" data-v="${k}">${label(k)}</button>`).join('')}</div>
  ${SOLO ? soloWeekCard(c, wk) : `<div class="card"><span class="kicker">${res ? 'RESULT' : 'IN PROGRESS'}</span><p class="line-text small">${res ? (res.champ ? `${esc(nameOf(res.champ))} won the week (+${CHAMP_BONUS}).` : 'A tie.') + (res.teamHit ? ` Team target hit: +${TEAM_BONUS} each.` : '') : `The week ends Sunday night. The winner gets +${CHAMP_BONUS}.${c.teamNow.on ? ` Together you're at ${c.teamNow.sum}/${c.teamNow.target}.` : ''}`}</p></div>
  <div class="rv-grid">${col(c.me)}${col(c.them)}</div>`}
  ${chart}
  ${notes(c, wk)}`;
}
function soloWeekCard(c, wk) {
  const w = c.P[c.me].weekStat[wk];
  const days = Array.from({ length: 7 }, (_, i) => addDays(wk, i));
  const its = vals(data.settings.bujo || {}).filter((x) => days.includes(x.day) && x.kind === 'task');
  const done = its.filter((x) => x.state === 'done').length;
  const ms = days.map((d) => (data.settings.moods || {})[d]).filter(Boolean);
  const avg = ms.length ? ms.reduce((a, b) => a + b, 0) / ms.length : 0;
  if (!w) return `<div class="card"><p class="muted small">Nothing logged this week yet.</p></div>`;
  const total = Object.values(w.quests).reduce((a, b) => a + b, 0);
  const qLabel = Object.fromEntries((data.settings.quests || []).map((q) => [q.id, q.label]));
  const top = Object.entries(w.quests).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const slipNames = w.slips.map((id) => data.settings.treats.find((t) => t.id === id)?.label || id);
  const avgScreen = w.screenN ? Math.round(w.screenSum / w.screenN) : null;
  const avgSleep = w.sleepN ? (w.sleepSum / w.sleepN).toFixed(1) : null;
  const pts = c.P[c.me].weekly[wk] || 0;
  return `<div class="card sw-card">
    <div class="sw-top"><div><span class="kicker">${wk === c.thisWeek ? 'THIS WEEK SO FAR' : 'WEEK TOTAL'}</span><b class="sw-pts${pts < 0 ? ' neg' : ''}">${signed(pts)} <small>pts</small></b></div>
    ${ms.length ? `<span class="sw-mood" style="--mc:${MOODS[Math.round(avg) - 1].c}">${MOODS[Math.round(avg) - 1].e}<small>avg mood</small></span>` : ''}</div>
    <div class="sw-grid">
      <span><b>${total}</b>quests</span><span><b>${done}/${its.length}</b>tasks</span><span><b>${w.checkins}/7</b>check-ins</span><span class="${slipNames.length ? 'minus' : ''}"><b>${slipNames.length}</b>debuffs</span>
    </div>
    ${top.length ? `<p class="muted small">Most done: ${top.map(([id, n]) => `${esc(qLabel[id] || id)} ×${n}`).join(', ')}</p>` : ''}
    <p class="muted small">Screen ${avgScreen != null ? fmtMin(avgScreen) + ' avg' : '–'} · Sleep ${avgSleep != null ? avgSleep + 'h avg' : '–'}${slipNames.length ? ` · <span class="minus">${esc(slipNames.join(', '))}</span>` : ''}</p>
  </div>`;
}
function notes(c, wk) {
  const w = c.P[c.me].weekStat[wk];
  if (!w) return '';
  const out = [];
  const counts = {};
  for (const id of w.slips) counts[id] = (counts[id] || 0) + 1;
  for (const [id, n] of Object.entries(counts)) {
    const t = data.settings.treats.find((x) => x.id === id);
    if (t && n >= 2) out.push(`${t.label} slipped ${n}×. Next time, plan it in the ${isD() ? 'Shelf' : 'shop'} first: it's half the price.`);
  }
  if (w.screenN && w.under < Math.ceil(w.screenN / 2)) out.push('Screen time went over the allowance on most days. Try an App Limit in iPhone Settings → Screen Time.');
  if (w.checkins && w.bed < Math.ceil(w.checkins / 2)) out.push('Bedtimes were all over the place. A fixed bedtime helps sleep more than extra hours do.');
  if (w.checkins < 4) out.push('Fewer than 4 check-ins. They take 10 seconds and are worth up to +25.');
  const together = Object.entries(w.quests).filter(([id]) => (data.settings.quests || []).find((q) => q.id === id)?.cat === 'us' || id === 'meeting').reduce((a, [, n]) => a + n, 0);
  if (!together && !SOLO) out.push('Nothing done together this week. Try one new thing as a couple: novelty is what keeps it fun.');
  if (!SOLO && wk === c.thisWeek && !meetingsOf().some((m) => weekOfDay(m.day || dayKey(m.ts)) === wk) && parseDay(c.today).getDay() % 6 === 0) out.push('Weekend: a good time for the weekly meeting (Week → Meeting).');
  if (!out.length) out.push('Strong week. Same again.');
  return `<div class="card"><h3 class="sub-title">${isD() ? 'Pharmacist\'s notes' : 'Coach\'s notes'}</h3>${out.map((t) => `<div class="sugg"><span>${esc(t)}</span></div>`).join('')}</div>`;
}
function weekHistory(c) {
  const resetAt = Number(data.settings.resetAt) || 0;
  const shown = data.entries.filter((e) => ['earn', 'checkin', 'spend', 'slip'].includes(e.kind) && (e.ts || 0) >= resetAt).slice(0, 400);
  const groups = new Map();
  for (const e of shown) { const k = e.day || dayKey(e.ts); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(e); }
  const t0 = c.today, yest = addDays(t0, -1);
  const label = (k) => (k === t0 ? 'Today' : k === yest ? 'Yesterday' : parseDay(k).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }));
  const tagOf = (e) => (e.kind === 'earn' ? (e.auto ? 'auto' : e.taskId ? 'task' : e.goalId ? 'goal' : e.who === 'both' ? 'together' : 'quest') : { checkin: 'check-in', spend: 'planned', slip: isD() ? 'side effect' : 'debuff' }[e.kind] || '');
  const list = [...groups.entries()].map(([k, es]) => `<h3 class="day">${label(k)}</h3>` + es.map((e) => {
    const mine = (e.by || e.who) === c.me;
    const time = new Date(e.ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    const val = e.kind === 'spend' || e.kind === 'slip' ? -Math.abs(e.pts) : Number(e.pts);
    return `<div class="item static ${mine ? 'mine' : 'theirs'}"><span class="item-main"><small>${time} · ${esc(nameOf(e.who))} · ${tagOf(e)}</small>${esc(e.label)}</span>
      <span class="pts ${val < 0 ? 'minus' : 'plus'}">${signed(val)}</span>
      ${mine ? `<button class="x" data-act="del" data-id="${esc(e.id)}" aria-label="Delete entry">×</button>` : ''}</div>`;
  }).join('')).join('');
  return `${list || '<p class="muted">Nothing logged yet.</p>'}`;
}

// ----- Rulebook -----
const SOURCES = [
  ['Patel et al. 2019, JAMA Internal Medicine: STEP UP trial (competition)', 'https://pubmed.ncbi.nlm.nih.gov/31498375/'],
  ['Jackson et al. 2015, JAMA Internal Medicine: partners change together', 'https://discovery-pp.ucl.ac.uk/1460730/2/Jackson.2015_-_The_influence_of_partner%27s_behaviour...-1.pdf'],
  ['Coelho do Vale et al. 2016, J. Consumer Psychology: planned hedonic deviations', 'https://research.tilburguniversity.edu/en/publications/the-benefits-of-behaving-badly-on-occasion-successful-regulation-/'],
  ['Ding et al. 2025, Lancet Public Health: daily steps and health', 'https://pubmed.ncbi.nlm.nih.gov/40713949/'],
  ['Bull et al. 2020: WHO physical activity guidelines', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC7719906/'],
  ['Windred et al. 2023, Sleep: sleep regularity vs duration', 'https://www.ukbiobank.ac.uk/publications/sleep-regularity-is-a-stronger-predictor-of-mortality-risk-than-sleep-duration-a-prospective-cohort-study/'],
  ['Hjetland et al. 2025, Frontiers in Psychiatry: screens in bed', 'https://www.frontiersin.org/journals/psychiatry/articles/10.3389/fpsyt.2025.1548273/full'],
  ['Hunt et al. 2018, J. Social & Clinical Psychology: limiting social media', 'https://penntoday.upenn.edu/news/social-media-use-increases-depression-and-loneliness'],
  ['Castelo et al. 2025, PNAS Nexus: blocking mobile internet', 'https://academic.oup.com/pnasnexus/article/4/2/pgaf017/8016017'],
  ['WHO 2015: sugars guideline', 'https://www.who.int/news/item/04-03-2015-who-calls-on-countries-to-reduce-sugars-intake-among-adults-and-children'],
  ['WHO 2023, Lancet Public Health: no safe level of alcohol', 'https://www.who.int/europe/news/item/04-01-2023-no-level-of-alcohol-consumption-is-safe-for-our-health'],
  ['Lane et al. 2024, BMJ: ultra-processed food umbrella review', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC10899807'],
  ['Gollwitzer & Sheeran 2006: if-then plans, 94 studies', 'https://cancercontrol.cancer.gov/brp/research/constructs/implementation-intentions'],
  ['Harkin et al. 2016, Psychological Bulletin: monitoring goal progress', 'https://www.apa.org/news/press/releases/2015/10/progress-goals'],
  ['Lally et al. 2010: how long habits take to form', 'https://www.ucl.ac.uk/news/2009/aug/how-long-does-it-take-form-habit'],
  ['Aron et al. 2000, JPSP: new and exciting activities as a couple', 'https://pubmed.ncbi.nlm.nih.gov/10707334/'],
  ['Algoe, Gable & Maisel 2010, Personal Relationships: gratitude as a booster shot', 'https://www.sciencedaily.com/releases/2010/05/100524072912.htm'],
  ['Gable et al. 2004, JPSP: responding to a partner\'s good news', 'https://pubmed.ncbi.nlm.nih.gov/15301629/'],
  ['Cordova et al. 2014, J. Consulting & Clinical Psychology: Marriage Checkup trial', 'https://pubmed.ncbi.nlm.nih.gov/24932565/'],
    ['Silverman & Barasch 2023, J. Consumer Research: how broken streaks affect people', 'https://www.colorado.edu/business/faculty-research/2023/04/19/or-track-how-broken-streaks-affect-consumer-decisions'],
  ['Gottman Institute: managing conflict, taking a break when flooded', 'https://www.gottman.com/blog/manage-conflict-part-4/'],
  ['Ducrot et al. 2017, IJBNPA: meal planning and diet quality (40,554 adults)', 'https://pubmed.ncbi.nlm.nih.gov/28153017/']
];
function screenRules() {
  const rules = [
    ['Quests', 'Tap a quest when it\'s done. Each one has a daily cap for your rank: up to the cap, points also count as XP. Past it you can keep tapping and still earn points, but your rank doesn\'t move. Water has its own tracker on the home screen: reach 2 L for +15. Around 7,000 steps a day is where most of the health benefit shows up, and the WHO recommends regular exercise plus strength training on 2+ days a week.'],
    ['The morning check-in', 'Screen time under your allowance earns up to +10, and every 10 minutes over costs −2 (max −40). Sleep 7–9h +5. Phone out of bed +5 (each hour of screens in bed was linked to 24 minutes less sleep). Bed at your usual time +5 (regular sleep timing predicted lower mortality better than sleep length). The allowance gets stricter as your rank rises.'],
    ['Treats: plan them, don\'t slip', 'A treat planned in the shop costs about half of what it costs as an unplanned slip. Planned breaks kept people more motivated than rigid rules did. Every treat has a weekly limit, and slips past it cost double. Weekends are cheaper.'],
    ['Why sugar, takeout and drinks cost what they cost', 'The WHO says to keep free sugars around 25 g a day; one soda can be 40 g. Fast food and ultra-processed food were linked to 32 health harms in a 10-million-person review. For alcohol the WHO says no amount is safe, so drinks can only be planned Friday to Sunday.'],
    ['Versus', `Your weekly score resets every Monday. Whoever has more at the end of the week gets +${CHAMP_BONUS}. Friendly competition was the setup that worked best in the STEP UP trial, and people are more likely to stick with a habit when their partner does it too.`],
    ['Together', `Some quests count for both of you with one tap, all things you can do from a distance: a video call, a game, a movie, a long-distance date night, cooking the same recipe on a call. Couples who did new and exciting things together reported higher relationship quality than couples who did pleasant but familiar things. Saying a specific thank-you raised both partners' feelings about the relationship the next day. The "Both showed up" strip counts days in this week, not an endless streak: when a long streak breaks, people tend to stop altogether.`],
    ['Pause', `In Notes, "Talk getting heated?" sends your partner a pause with a time to come back. When a heart races during an argument, listening gets hard. Breaks of at least 20 minutes and no more than a day, spent calming down rather than rehearsing the argument, help couples return to the talk.`],
    ['Tasks', `Errands and chores go in Together → Tasks, with a date, who does it and how often it repeats. Planning the week's meals went with a more varied, better diet in a study of 40,000 adults.`],
    ['Goals and if-then plans', `Shared goals have a number and a date, and you add progress as you go: monitoring progress made reaching goals more likely, more so when it was written down or shared. Give a quest an if-then plan ("If it's 7:30 after breakfast, then I…"): across 94 studies these plans had a medium-to-large effect on follow-through. A new habit took about 66 days on average to become automatic, and missing a single day didn't break it.`],
    ['The weekly meeting', `Once a week, 20 minutes: what went well, what you appreciated, one thing to improve, and a plan. A short yearly relationship check-up improved intimacy and lowered distress in a 215-couple trial; this is a lighter weekly version. Worth +${MEETING_PTS} each. With a team target on, your two scores also count together for +${TEAM_BONUS} each.`],
    ['Journal', 'The Journal tab is a rapid log in bullet-journal style: • a task, ○ an event, – a note. Tick a task when it\'s done, star what matters, and push what didn\'t happen to tomorrow with →. Open tasks from earlier days show up for you to carry over, so nothing slips through. Trackers has a mood for each day (Year in Pixels) and a habit table built from your quests; Lists keeps books, films, goals and anything else.'],
    ['Ranks & badges', 'XP is everything earned minus debuffs / side effects (planned treats don\'t cost XP). Ranks raise your quest points and unlock bigger treats. Badges have 5 levels (bronze, silver, gold, platinum, diamond): each level pays XP once, and a badge tied to quests adds +5% points to them per level, up to +25% at level V.'],
  ];
  const SOLO_RULES = ['Versus', 'Together', 'Pause', 'The weekly meeting'];
  if (SOLO) for (let i = rules.length - 1; i >= 0; i--) if (SOLO_RULES.includes(rules[i][0])) rules.splice(i, 1);
  if (SOLO) { const t = rules.find((r) => r[0] === 'Tasks'); if (t) t[1] = 'Errands go in the Journal as tasks. Planning the week\'s meals went with a more varied, better diet in a study of 40,000 adults.'; const g = rules.find((r) => r[0] === 'Goals and if-then plans'); if (g) g[1] = g[1].replace('Shared goals', 'Goals').replace(', more so when it was written down or shared', ', more so when it was written down'); }
  const ranks = RANKS.map((r, i) => `<div class="item static"><span class="item-main">${r.r} · ${esc(rankName(i))}<small>${esc(r.perk)}</small></span><span class="pts">${r.min}</span></div>`).join('');
  return `<div class="title-row"><h2 class="screen-title">${isD() ? 'The Formulary' : 'Rulebook'}</h2>${gear()}</div>
  ${rules.map(([t, b]) => `<div class="card"><h3 class="sub-title">${t}</h3><p class="rule">${b}</p></div>`).join('')}
  <h3 class="sub-title">Ranks</h3><div class="list">${ranks}</div>
  <h3 class="sub-title">Sources</h3>
  <ul class="sources">${SOURCES.filter(([t]) => !SOLO || !/partner|couple|Marriage|gratitude|Gottman/i.test(t)).map(([t, u]) => `<li><a href="${u}" target="_blank" rel="noopener">${esc(t)}</a></li>`).join('')}</ul>
  <p class="muted small">This is a motivation tool, not medical advice.</p>`;
}

// ----- Settings: add quests + phone setup -----
let newQ = { pts: 5, for: 'both', cat: 'home' };
function screenSettings() {
  const synced = data.mode === 'synced';
  const myTokens = (data.push?.[prefs.me] || []).length;
  const origin = location.origin;
  const custom = (data.settings.quests || []).filter((q) => q.custom);
  const chip = (field, val, label) => `<button class="chip${newQ[field] === val ? ' on' : ''}" data-act="nq-set" data-f="${field}" data-v="${val}" aria-pressed="${newQ[field] === val}">${label}</button>`;
  const so = soundOpts();
  const mode = data.mode;
  const modeText = SOLO && mode === 'shared' ? '<b>Saved online.</b> Your journal lives with this page, so it\'s the same on every device you open it on.' : mode === 'shared'
    ? `<b>Shared.</b> Your data lives with this page, so you both see the same thing from your own phones. To let ${esc(nameOf(other(prefs.me)))} log things too, share the page with them with edit access (Contributor or Editor).`
    : mode === 'synced' ? '<b>Synced</b> through your own server.' : '<b>This phone only.</b> Your journal is saved on this phone.';
  return `<h2 class="screen-title">${isD() ? 'Settings' : 'Settings'}</h2>
  <div class="card">
    <h3 class="sub-title">Sync</h3>
    <p class="muted small">${modeText}${data.status === 'error' ? ' <span class="minus">Can\'t reach the shared data right now; changes may not save.</span>' : ''}</p>
    ${oldLocalCount() ? '<button class="btn" data-act="move-local">Move this phone\'s old entries into the shared space</button>' : ''}
  </div>
  <div class="card">
    <h3 class="sub-title">Sound</h3>
    <div class="chips"><button class="chip${so.on ? ' on' : ''}" data-act="snd-on" data-v="1" aria-pressed="${so.on}">On</button><button class="chip${!so.on ? ' on' : ''}" data-act="snd-on" data-v="0" aria-pressed="${!so.on}">Off</button></div>
    ${so.on ? `<span class="field-l">Volume</span><div class="chips">${[[0.3, 'Quiet'], [0.6, 'Normal'], [1, 'Loud']].map(([v, l]) => `<button class="chip${so.vol === v ? ' on' : ''}" data-act="snd-vol" data-v="${v}" aria-pressed="${so.vol === v}">${l}</button>`).join('')}</div>
    <span class="field-l">Quiet at night (22:00 to 07:00)</span><div class="chips"><button class="chip${so.night ? ' on' : ''}" data-act="snd-night" data-v="1" aria-pressed="${!!so.night}">On</button><button class="chip${!so.night ? ' on' : ''}" data-act="snd-night" data-v="0" aria-pressed="${!so.night}">Off</button></div>
    <button class="btn" data-act="snd-test">Play a sample</button>` : ''}
    <p class="muted small">${SOLO ? 'Soft taps and chimes.' : isD() ? 'The Apothecary plays soft bells and paper.' : 'Training Arc plays punchy hits and fanfares.'} Sounds follow the silent switch on iPhone${so.on && quietNow() ? ', and stay off now because it is night' : ''}.</p>
  </div>
  <div class="card">
    <h3 class="sub-title">Quests, treats and plans</h3>
    <p class="muted small">Rename, re-price, hide or add if-then plans${SOLO ? '' : ' or make a quest count for both of you'}.</p>
    <button class="btn" data-act="tab" data-tab="manage">Edit quests and treats →</button>
  </div>
  ${synced ? `<div class="card">
    <h3 class="sub-title">Notifications</h3>
    <p class="muted small">10:00 check-in reminder, 21:00 nudge if you haven't logged anything, Sunday 19:00 review${SOLO ? '' : `, and an alert when ${esc(nameOf(other(prefs.me)))} logs something`}. Only works in the app opened from the home screen icon.</p>
    <p class="muted small">${!synced ? 'Needs the synced version.' : myTokens ? `On (${myTokens} device${myTokens > 1 ? 's' : ''}).` : 'Off on this phone.'}</p>
    <button class="btn" data-act="push-on"${synced ? '' : ' disabled'}>Turn on notifications</button>
  </div>
  <div class="card">
    <h3 class="sub-title">Automatic steps (iPhone Shortcut)</h3>
    <ol class="steps-howto">
      <li><b>Shortcuts</b> app → <b>Automation</b> → <b>+</b> → <b>Time of Day</b>: 21:30, Daily, <b>Run Immediately</b> → <b>New Blank Automation</b>.</li>
      <li>Add <b>Find Health Samples</b>: Type <b>Steps</b>, Start Date <b>is today</b>.</li>
      <li>Add <b>Calculate Statistics</b>: <b>Sum</b>.</li>
      <li>Add <b>Get Contents of URL</b>: the URL below, Method <b>POST</b>, Request Body <b>JSON</b>: <code>code</code> = <code>${esc(prefs.code)}</code>, <code>who</code> = <code>${prefs.me}</code>, <code>steps</code> = <b>Statistics</b>.</li>
    </ol>
    <button class="btn" data-act="copy" data-v="${esc(`${origin}/.netlify/functions/steps`)}">Copy URL</button>
  </div>
  <div class="card">
    <h3 class="sub-title">Home screen widget</h3>
    <p class="muted small">Install the free <b>Scriptable</b> app, tap <b>+</b>, paste the script, then add a Scriptable widget to your home screen and pick the script.</p>
    <button class="btn" data-act="copy-widget"${synced ? '' : ' disabled'}>Copy widget script</button>
  </div>` : ''}
  <div class="card">
    <h3 class="sub-title">Backup</h3>
    <p class="muted small">Copy everything (settings, tasks, goals, history) as text, and paste it back to restore.</p>
    <div class="seg"><button class="btn" data-act="backup-copy">Copy backup</button><button class="btn" data-act="backup-restore">Restore</button></div>
  </div>
  ${SOLO ? `<div class="card"><h3 class="sub-title">Rules</h3><button class="link" data-act="tab" data-tab="rules">How the points work →</button></div>` : `<div class="card">
    <h3 class="sub-title">This phone</h3>
    <div class="seg">
      <button class="btn${theme() === 'e1' ? ' primary' : ''}" data-act="theme" data-theme="e1">Training Arc look</button>
      <button class="btn${theme() === 'd' ? ' primary' : ''}" data-act="theme" data-theme="d">Apothecary look</button>
    </div>
    ${synced ? '' : `<button class="btn" data-act="switch-side">Switch to ${esc(nameOf(other(prefs.me)))}'s side${mode === 'shared' ? '' : ' (demo only)'}</button>`}
    <button class="link" data-act="tab" data-tab="rules">How the points work →</button>
  </div>`}
  <div class="card">
    <h3 class="sub-title">${SOLO ? 'Other devices' : mode === 'shared' ? 'This phone' : 'Pairing'}</h3>
    ${mode === 'shared' ? '' : `${SOLO ? '<p class="muted small">Open the journal on another device with this sync code.</p>' : ''}<p class="code">${esc(prefs.code)}</p>
    <button class="btn" data-act="copy" data-v="${esc(prefs.code)}">Copy ${SOLO ? 'sync' : 'pairing'} code</button>`}
    <button class="btn danger" data-act="reset">Log out this phone</button>
  </div>`;
}

// ================= Today card (home) =================
const taskList = () => vals(data.settings.tasks);
const openTasks = () => taskList().filter((t) => !t.done);
const mineTask = (t) => !t.who || t.who === 'any' || t.who === 'both' || t.who === prefs.me;
const whoLabel = (w) => (w === 'both' ? 'Both of you' : w === 'any' || !w ? 'Either of you' : nameOf(w));
const REPEAT_L = { 0: 'Once', 1: 'Daily', 3: 'Every 3 days', 7: 'Weekly', 14: 'Every 2 weeks', 30: 'Monthly', 365: 'Yearly' };
const NOTE_TONES = { thanks: 'Thank you', news: 'Good news', note: 'Note' };
const TONE_L = { ...NOTE_TONES, pause: 'Pause' };
const hhmm = (ts) => new Date(ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const backTxt = (ts) => (dayKey(ts) === today() ? `at ${hhmm(ts)}` : `${shortDay(dayKey(ts))} at ${hhmm(ts)}`);
// A pause in an argument: at least 20 minutes, at most a day, with a time to come back (Gottman Institute).
const PAUSES = [['20', '20 minutes'], ['60', '1 hour'], ['180', '3 hours'], ['tm', 'Next morning, 10:00']];
function pauseModal() {
  openModal({ title: 'Take a pause', body: `
    <p class="muted small">When a talk gets too heated to listen, stop for at least 20 minutes and calm down: walk, music, slow breathing. Try not to rehearse the argument. Then come back at the time you set.</p>
    <div class="field"><span>Back to talk in</span><div class="chips" data-group="pz">${PAUSES.map(([k, l], i) => `<button class="chip${i === 0 ? ' on' : ''}" data-chip="${k}" aria-pressed="${i === 0}">${l}</button>`).join('')}</div></div>
    <p class="muted small">${esc(nameOf(other(prefs.me)))} gets a short note with the time. No reason needed.</p>`,
  actions: [{ label: 'Cancel' }, { label: 'Send pause', primary: true, run: () => {
    const v = chipVal('pz') || '20';
    let back;
    if (v === 'tm') { const d = new Date(); d.setHours(10, 0, 0, 0); if (d.getTime() < Date.now() + 2 * 3600e3) d.setDate(d.getDate() + 1); back = d.getTime(); } else back = Date.now() + Number(v) * 60000;
    const text = `I need a pause to calm down. I'm not leaving the talk: let's come back to it ${backTxt(back)}.`;
    addEntry({ kind: 'note', tone: 'pause', back, text, label: 'Pause', pts: 0 }, `Pause sent. Back ${backTxt(back)}`, `${nameOf(prefs.me)} asked for a pause`);
  } }] });
}
const notesSeenKey = () => `pc:notesSeen:${prefs.code}:${prefs.me}`;
function oldLocalCount() {
  if (data.mode !== 'shared') return 0;
  try { if (localStorage.getItem('pc:moved:' + prefs.code)) return 0; } catch { return 0; }
  const have = new Set(data.entries.map((e) => e.id));
  return (localDemoData(prefs.code)?.entries || []).filter((e) => !have.has(e.id)).length;
}
function usBadge() { return unseenNotes() || openTasks().some((t) => mineTask(t) && t.due && t.due < today()); }
function unseenNotes() {
  let seen = 0; try { seen = Number(localStorage.getItem(notesSeenKey())) || 0; } catch { /* storage off */ }
  return data.entries.some((e) => e.kind === 'note' && e.who === other(prefs.me) && (e.ts || 0) > seen);
}
function taskRow(t, c) {
  const late = t.due && t.due < c.today;
  const bits = [whoLabel(t.who), t.due ? (late ? `was due ${shortDay(t.due)}` : `due ${shortDay(t.due)}`) : 'no date', Number(t.repeat) ? REPEAT_L[t.repeat] || `every ${t.repeat} days` : '', `+${t.pts}`].filter(Boolean);
  return `<div class="item task${late ? ' late' : ''}"><button class="tick-btn" data-act="task-done" data-id="${esc(t.id)}" aria-label="Mark done: ${esc(t.title)}"><span class="tick" aria-hidden="true"></span></button>
    <button class="item-main as-btn" data-act="task-edit" data-id="${esc(t.id)}">${esc(t.title)}<small>${esc(bits.join(' · '))}</small></button>${t.due && t.due <= c.today ? `<button class="btn small snooze" data-act="task-snooze" data-id="${esc(t.id)}" aria-label="Move to tomorrow: ${esc(t.title)}">Tomorrow</button>` : ''}</div>`;
}
// Days this week each of you logged anything. A week view, not an all-or-nothing streak:
// breaking a streak tends to make people give up (Silverman & Barasch 2023).
function showedUp(c) {
  const days = [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(c.thisWeek, i));
  const who = {}; for (const d of days) who[d] = new Set();
  for (const e of data.entries) {
    if (e.kind !== 'earn' && e.kind !== 'checkin') continue;
    const d = e.day || dayKey(e.ts); if (!who[d]) continue;
    if (e.who === 'both') { who[d].add('p1'); who[d].add('p2'); } else who[d].add(e.who);
  }
  const both = days.filter((d) => who[d].size === 2 && d <= c.today).length;
  const dots = days.map((d) => {
    const n = d > c.today ? -1 : who[d].size;
    const lab = parseDay(d).toLocaleDateString('en-GB', { weekday: 'short' });
    return `<span class="sd${n === 2 ? ' both' : n === 1 ? ' one' : n < 0 ? ' later' : ''}${d === c.today ? ' now' : ''}" title="${lab}"><i></i><small>${lab[0]}</small></span>`;
  }).join('');
  return `<div class="showed"><div class="team-l"><span>Both showed up</span><b>${both} of 7 days</b></div><div class="sd-row" aria-hidden="true">${dots}</div></div>`;
}
// First days: a short setup list on Today until it's done or dismissed.
function setupCard() {
  const k = `pc:setup-off:${prefs.code}:${prefs.me}`;
  try { if (localStorage.getItem(k)) return ''; } catch { return ''; }
  const st = data.settings;
  const steps = [
    ['Pick your weekly meeting day', st.meetDay != null, 'go-meeting', ''],
    ['Set one shared goal', vals(st.goals).length > 0, 'go-us', 'goals'],
    ['Plan a meal or start the list', vals(st.list).length > 0 || Object.values(st.meals || {}).some(Boolean) || Object.keys(st.listRecent || {}).length > 0, 'go-us', 'list'],
  ];
  const left = steps.filter((x) => !x[1]);
  if (!left.length) return '';
  // One line: the next step only, with a way to hide it.
  const [t, , act, v] = left[0];
  return `<div class="setup-row"><button class="item as-btn setup-one" data-act="${act}" data-v="${v}"><span class="item-main"><small class="kicker">GETTING STARTED · ${steps.length - left.length}/${steps.length}</small>${esc(t)}</span><span class="go">›</span></button><button class="x" data-act="setup-off" aria-label="Hide getting started">×</button></div>
    ${backend === 'shared' && !prefs.joined ? `<p class="small muted">For both phones to save, share this page with ${esc(nameOf(other(prefs.me)))} as Contributor or Editor.</p>` : ''}`;
}
// What the partner did since this phone last opened the app (max 3 days back).
function sinceCard(c) {
  if (!seenSince) return '';
  const from = Math.max(seenSince, Date.now() - 3 * 864e5);
  const theirs = data.entries.filter((e) => (e.by || e.who) === c.them && (e.ts || 0) > from);
  if (!theirs.length) return '';
  const tasks = theirs.filter((e) => e.kind === 'earn' && e.taskId).map((e) => e.label);
  const quests = theirs.filter((e) => e.kind === 'earn' && !e.taskId).length;
  const pts = theirs.filter((e) => e.kind === 'earn' || e.kind === 'checkin').reduce((t, e) => t + (Number(e.pts) || 0), 0);
  const bits = [];
  if (tasks.length) bits.push(`did ${tasks.slice(0, 3).map(esc).join(', ')}${tasks.length > 3 ? ` and ${tasks.length - 3} more` : ''}`);
  if (quests) bits.push(`logged ${quests} quest${quests === 1 ? '' : 's'}`);
  if (!bits.length) return '';
  return `<div class="note-mini since"><span class="kicker">SINCE YOU LAST LOOKED</span><p>${esc(nameOf(c.them))} ${bits.join(', ')}${pts > 0 ? ` (+${pts})` : ''}.</p><button class="btn small" data-act="go-thanks">Say thanks</button></div>`;
}
// Team target sits below the quests: it is progress to glance at, not something to do.
function teamCard(c) {
  const team = c.teamNow;
  if (!team.on) return '';
  const pct = Math.min(100, Math.round((team.sum / team.target) * 100));
  return `<section class="card"><div class="team"><div class="team-l"><span>Team target</span><b>${team.sum}/${team.target}</b></div><div class="bar"><i style="width:${pct}%"></i></div><small class="muted">${team.sum >= team.target ? `Hit! +${TEAM_BONUS} each on Monday.` : `${team.target - team.sum} to go together for +${TEAM_BONUS} each.`}</small></div></section>`;
}
// Home: until today's check-in is done, a card for it. After that, nothing.
function checkinCard(c) {
  if (c.P[c.me].checkinToday) return '';
  return `<button class="ci-card" data-act="tab" data-tab="check">
    <span class="ci-ic" aria-hidden="true">${isD() ? '℞' : '朝'}</span>
    <span class="ci-txt"><b>${isD() ? 'Morning check-up' : 'Morning check-in'}</b><small>Screen time, sleep, bed · 10 seconds · up to +25</small></span>
    <span class="go">›</span></button>`;
}
function todayCard(c) {
  const due = openTasks().filter((t) => mineTask(t) && t.due && t.due <= c.today).sort((a, b) => a.due.localeCompare(b.due)).slice(0, 4);
  const note = c.notes.find((n) => n.who === c.them && n.tone !== 'pause' && (Date.now() - (n.ts || 0)) < 3 * 864e5);
  const cheered = note && (c.cheers[note.id] || []).some((x) => x.who === c.me);
  const my = c.P[c.me];
  const parts = [];
  if (oldLocalCount()) parts.push(`<div class="note-mini"><span class="kicker">EARLIER ENTRIES</span><p class="small">${oldLocalCount()} entries from before are saved only on this phone.</p><button class="btn small primary" data-act="move-local">Move them into the shared space</button></div>`);
  if (!my.checkinToday) parts.push(`<button class="item as-btn nudge" data-act="tab" data-tab="check"><span class="item-main">${isD() ? 'Morning check-up not taken' : 'Check-in not done'}<small>10 seconds, up to +25</small></span><span class="go">›</span></button>`);
  if (due.length) parts.push(`<div class="list">${due.map((t) => taskRow(t, c)).join('')}</div>`);
  const setup = setupCard(); if (setup) parts.push(setup);
  const since = sinceCard(c); if (since) parts.push(since);
  if (!setup) parts.push(showedUp(c)); // one thing at a time in the first days

  const meet = meetingsOf()[0];
  const heldThisWeek = meet && weekOfDay(meet.day || dayKey(meet.ts)) === c.thisWeek;
  const md = data.settings.meetDay, dow = (parseDay(c.today).getDay() + 6) % 7;
  if (!heldThisWeek && (md == null ? dow >= 5 : dow >= md)) parts.push(`<button class="item as-btn nudge" data-act="go-meeting"><span class="item-main">Weekly meeting not held yet<small>20 minutes together, +${MEETING_PTS} each</small></span><span class="go">›</span></button>`);
  if (meet?.meeting?.plan && Date.now() - meet.ts < 8 * 864e5) parts.push(`<div class="note-mini plan"><span class="kicker">OUR PLAN THIS WEEK</span><p>${esc(meet.meeting.plan)}</p></div>`);
  const pz = c.notes.find((n) => n.tone === 'pause' && n.back && Date.now() < n.back + 2 * 3600e3);
  if (pz) parts.push(`<div class="note-mini pause"><span class="kicker">PAUSE · ${esc(nameOf(pz.who))}</span><p>${Date.now() < pz.back ? `Taking a break. Back to talk ${esc(backTxt(pz.back))}.` : 'Time to come back to the talk. Start gently.'}</p></div>`);
  if (note && note !== pz) parts.push(`<div class="note-mini"><span class="kicker">${esc(TONE_L[note.tone] || 'Note').toUpperCase()} FROM ${esc(nameOf(note.who))}</span><p>${esc(note.text)}</p>${cheered ? '<small class="muted">You cheered this</small>' : `<button class="btn small" data-act="note-cheer" data-id="${esc(note.id)}">${note.tone === 'news' ? 'Celebrate it' : 'Cheer'}</button>`}</div>`);
  const meal = (data.settings.meals || {})[today()];
  if (meal?.text) parts.push(`<button class="item as-btn" data-act="go-us" data-v="list"><span class="item-main">On the menu today<small>${esc(meal.text)}</small></span><span class="go">›</span></button>`);
  const listN = vals(data.settings.list).filter((i) => !i.done).length;
  if (listN) parts.push(`<button class="item as-btn" data-act="go-us" data-v="list"><span class="item-main">Shopping list<small>${listN} item${listN === 1 ? '' : 's'} to get</small></span><span class="go">›</span></button>`);
  // In the evening, a look at tomorrow so nothing catches you out in the morning.
  if (new Date().getHours() >= 18) {
    const tmr = addDays(c.today, 1);
    const tTasks = openTasks().filter((t) => mineTask(t) && t.due === tmr).map((t) => t.title);
    const tMeal = (data.settings.meals || {})[tmr]?.text;
    const bits = [...tTasks.slice(0, 3), ...(tTasks.length > 3 ? [`${tTasks.length - 3} more`] : []), ...(tMeal ? [`menu: ${tMeal}`] : [])];
    if (bits.length) parts.push(`<button class="item as-btn" data-act="go-us" data-v="tasks"><span class="item-main">Tomorrow<small>${esc(bits.join(' · '))}</small></span><span class="go">›</span></button>`);
  }
  if (!parts.length) parts.push(`<p class="muted small">Nothing due today. <button class="link" data-act="go-us" data-v="tasks">Plan a task →</button></p>`);
  return `<section class="card today"><div class="today-h"><h3 class="sub-title">${isD() ? 'Today\'s prescription' : 'TODAY'}</h3><button class="link" data-act="go-us" data-v="tasks">All tasks →</button></div>${parts.join('')}</section>`;
}

// ================= Together: tasks, goals, notes =================
function screenUs(c) {
  if (!['tasks', 'list', 'goals', 'notes'].includes(usSub)) usSub = 'tasks';
  const subs = isD() ? { tasks: 'Errands', list: 'List', goals: 'Goals', notes: 'Notes' } : { tasks: 'Tasks', list: 'List', goals: 'Goals', notes: 'Notes' };
  const body = { tasks: usTasks, list: usList, goals: usGoals, notes: usNotes }[usSub](c);
  return `<div class="title-row"><h2 class="screen-title">${isD() ? 'Together' : 'Us'}</h2>${gear()}</div>
  <div class="subtabs four">${Object.entries(subs).map(([k, v]) => `<button class="sub${usSub === k ? ' on' : ''}" data-act="us-sub" data-v="${k}">${v}${k === 'notes' && usSub !== 'notes' && unseenNotes() ? ' •' : ''}</button>`).join('')}</div>
  ${body}`;
}
function usTasks(c) {
  const open = openTasks();
  const t0 = c.today, wkEnd = addDays(t0, 7);
  const sortDue = (a, b) => String(a.due || '').localeCompare(String(b.due || '')) || String(a.title).localeCompare(String(b.title));
  const groups = [
    ['Overdue', open.filter((t) => t.due && t.due < t0)],
    ['Today', open.filter((t) => t.due === t0)],
    ['Next 7 days', open.filter((t) => t.due && t.due > t0 && t.due <= wkEnd)],
    ['Later', open.filter((t) => t.due && t.due > wkEnd)],
    ['Any time', open.filter((t) => !t.due)],
  ];
  const done = taskList().filter((t) => t.done && Date.now() - t.done < 14 * 864e5).sort((a, b) => b.done - a.done).slice(0, 8);
  const a = c.P[c.me].homePtsWeek, b = c.P[c.them].homePtsWeek, tot = a + b;
  const share = tot ? Math.round((a / tot) * 100) : 50;
  return `<button class="btn primary wide" data-act="task-new">+ New task</button>
  <div class="card share"><div class="team-l"><span>Chores this week</span><b>${esc(nameOf(c.me))} ${a} · ${esc(nameOf(c.them))} ${b}</b></div>
    <div class="bar split"><i style="width:${share}%"></i></div>
    <small class="muted">${tot ? (Math.abs(share - 50) <= 15 ? 'Fairly even. Nice.' : `${esc(nameOf(share > 50 ? c.me : c.them))} is carrying more this week. A sense that chores are uneven is one of the bigger sources of friction for couples.`) : 'Chores and home quests show up here.'}</small></div>
  ${groups.filter(([, ts]) => ts.length).map(([h, ts]) => `<h3 class="day">${h}</h3><div class="list">${ts.sort(sortDue).map((t) => taskRow(t, c)).join('')}</div>`).join('') || '<p class="muted">No open tasks. Add errands and chores here, with a date and who does it.</p>'}
  ${done.length ? `<h3 class="day">Done lately</h3><div class="list">${done.map((t) => `<div class="item static done"><span class="item-main">${esc(t.title)}<small>${esc(nameOf(t.doneBy))} · ${shortDay(dayKey(t.done))}</small></span><button class="link" data-act="task-reopen" data-id="${esc(t.id)}">Reopen</button></div>`).join('')}</div>` : ''}`;
}
// What it takes to reach a dated goal in time, in the goal's own unit.
function goalPace(g) {
  if (g.reached || !g.due) return '';
  const left = g.target - g.got, u = g.unit ? ` ${g.unit}` : '';
  const days = Math.round((parseDay(g.due) - parseDay(today())) / 864e5);
  if (days < 0) return 'The date has passed. Pick a new one or keep going.';
  if (days < 14) return `${fmtNum(left)}${u} to go in ${days} day${days === 1 ? '' : 's'}.`;
  const per = left / (days / 7);
  return `About ${fmtNum(per >= 10 ? Math.ceil(per) : per)}${u} a week gets you there.`;
}
function usGoals(c) {
  const team = c.teamNow;
  const goal = (g) => `<div class="card goal${g.reached ? ' reached' : ''}">
    <div class="team-l"><b>${esc(g.title)}</b><span>${g.pct}%</span></div>
    <div class="bar"><i style="width:${g.pct}%"></i></div>
    <small class="muted">${fmtNum(g.got)} of ${fmtNum(g.target)} ${esc(g.unit || '')}${g.due ? ` · by ${shortDay(g.due)}` : ''}${g.why ? ` · ${esc(g.why)}` : ''}</small>
    ${goalPace(g) ? `<small class="muted">${esc(goalPace(g))}</small>` : ''}
    ${g.reached ? (g.bonusPaid ? `<small class="plus">Reached. +${GOAL_BONUS} each was paid.</small>` : `<button class="btn small primary" data-act="goal-claim" data-id="${esc(g.id)}">Claim +${GOAL_BONUS} each</button>`) : ''}
    <div class="seg">${g.reached ? '' : `<button class="btn small primary" data-act="goal-prog" data-id="${esc(g.id)}">+ Add progress</button>`}<button class="btn small" data-act="goal-edit" data-id="${esc(g.id)}">Edit</button></div>
  </div>`;
  return `<button class="btn primary wide" data-act="goal-new">+ New shared goal</button>
  ${c.goals.map(goal).join('') || '<p class="muted">Savings, a trip, a race, books read together: give it a number and a date, then add progress as you go.</p>'}
  <div class="card"><h3 class="sub-title">Team target</h3>
    ${team.on ? `<div class="team-l"><span>This week together</span><b>${team.sum}/${team.target}</b></div><div class="bar"><i style="width:${Math.min(100, Math.round((team.sum / team.target) * 100))}%"></i></div>` : ''}
    <p class="muted small">${team.on ? `If your two weekly scores add up to ${team.target}, you both get +${TEAM_BONUS}. You still compete for the win, but you also play on the same side.` : `Add a shared weekly target: if your scores add up to it, you both get +${TEAM_BONUS}.`}</p>
    <button class="btn" data-act="team-edit">${team.on ? 'Change target' : 'Set a team target'}</button></div>
  <p class="muted small">Writing goals down and checking progress often makes reaching them more likely, especially when the progress is shared with someone.</p>`;
}
const fmtNum = (n) => Number(n || 0).toLocaleString('en-GB', { maximumFractionDigits: 1 });
function usNotes(c) {
  const tone = drafts['note-tone'] || 'thanks';
  const list = c.notes.slice(0, 40);
  try { localStorage.setItem(notesSeenKey(), String(Date.now())); } catch { /* storage off */ }
  return `<div class="card compose">
    <h3 class="sub-title">Write to ${esc(nameOf(c.them))}</h3>
    <div class="chips">${Object.entries(NOTE_TONES).map(([k, l]) => `<button class="chip${tone === k ? ' on' : ''}" data-act="note-tone" data-v="${k}" aria-pressed="${tone === k}">${l}</button>`).join('')}</div>
    <textarea class="input" id="note-text" data-draft="note-text" aria-label="Your note" rows="3" maxlength="400" placeholder="${tone === 'thanks' ? 'Thanks for… (something specific they did)' : tone === 'news' ? 'Something good that happened to you' : 'A note, a reminder, a plan'}">${esc(drafts['note-text'] || '')}</textarea>
    <button class="btn primary wide" data-act="note-send">Send</button>
    <p class="muted small">${tone === 'thanks' ? 'Specific thanks works best: name what they did and what it meant.' : tone === 'news' ? 'When your partner shares good news, an excited reply ("tell me everything") strengthens the bond.' : ''}</p>
  </div>
  <button class="item as-btn" data-act="pause"><span class="item-main">Talk getting heated?<small>Send a pause with a time to come back</small></span><span class="go">›</span></button>
  ${list.map((n) => {
    const ch = c.cheers[n.id] || [];
    const mine = n.who === c.me, iCheered = ch.some((x) => x.who === c.me);
    return `<div class="card note ${mine ? 'mine' : 'theirs'}"><span class="kicker">${esc(TONE_L[n.tone] || 'Note').toUpperCase()} · ${esc(nameOf(n.who))} · ${shortDay(n.day || dayKey(n.ts))}</span><p>${esc(n.text)}</p>
      <div class="note-foot">${ch.length ? `<small class="plus">${ch.map((x) => esc(nameOf(x.who))).join(', ')} cheered</small>` : '<span></span>'}
      ${!mine && !iCheered && n.tone !== 'pause' ? `<button class="btn small" data-act="note-cheer" data-id="${esc(n.id)}">${n.tone === 'news' ? 'Celebrate it' : 'Cheer'}</button>` : ''}
      ${mine ? `<button class="x" data-act="del" data-id="${esc(n.id)}" aria-label="Delete note">×</button>` : ''}</div></div>`;
  }).join('') || '<p class="muted">No notes yet.</p>'}`;
}

// ================= Together: shopping list =================
const recentKey = (t) => String(t || '').trim().toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, '_').slice(0, 40);
function usList() {
  const items = vals(data.settings.list).sort((a, b) => (!!a.done - !!b.done) || (a.ts || 0) - (b.ts || 0));
  const open = items.filter((i) => !i.done), got = items.filter((i) => i.done);
  const onList = new Set(items.map((i) => recentKey(i.text)));
  const again = Object.entries(data.settings.listRecent || {}).filter(([k, v]) => v && v.text && !onList.has(k))
    .sort((a, b) => (Number(b[1].n) || 0) - (Number(a[1].n) || 0) || (b[1].ts || 0) - (a[1].ts || 0)).slice(0, 10);
  return `<div class="card add-row"><input class="input" id="list-text" data-draft="list-text" maxlength="60" placeholder="Add to the list: milk, bin bags…" value="${esc(drafts['list-text'] || '')}" enterkeyhint="done" aria-label="New list item"><button class="btn primary" data-act="list-add">Add</button></div>
  ${again.length ? `<div class="again"><span class="field-l">Buy again</span><div class="chips">${again.map(([k, v]) => `<button class="chip" data-act="list-again" data-k="${esc(k)}">+ ${esc(v.text)}</button>`).join('')}</div></div>` : ''}
  ${open.length ? `<div class="list">${open.map((i) => `<button class="item as-btn li" data-act="list-tick" data-id="${esc(i.id)}"><span class="tick" aria-hidden="true"></span><span class="item-main">${esc(i.text)}<small>${esc(nameOf(i.by))}</small></span></button>`).join('')}</div>` : '<p class="muted">The list is empty. Anything either of you adds shows up on both phones.</p>'}
  ${got.length ? `<div class="today-h"><h3 class="day">In the basket</h3><button class="link" data-act="list-clear">Clear ${got.length}</button></div><div class="list">${got.map((i) => `<button class="item as-btn li done" data-act="list-tick" data-id="${esc(i.id)}"><span class="tick ok" aria-hidden="true">✓</span><span class="item-main">${esc(i.text)}</span></button>`).join('')}</div>` : ''}
  ${mealsBlock()}`;
}
// Meals for this week (Mon to Sun), one line per day, shared on both phones.
function mealsBlock() {
  const wk = weekOfDay(today()), meals = data.settings.meals || {}, t0 = today();
  const rows = [0, 1, 2, 3, 4, 5, 6].map((i) => {
    const k = addDays(wk, i), m = meals[k];
    const day = parseDay(k).toLocaleDateString('en-GB', { weekday: 'short' });
    return `<button class="item as-btn meal${k === t0 ? ' now' : ''}${k < t0 ? ' past' : ''}" data-act="meal-edit" data-day="${k}"><span class="meal-d">${esc(day)}</span><span class="item-main">${m?.text ? esc(m.text) : '<span class="muted">Plan a meal</span>'}${m?.text && m.by ? `<small>${esc(nameOf(m.by))}</small>` : ''}</span><span class="go">›</span></button>`;
  }).join('');
  return `<div class="today-h"><h3 class="day">Meals this week</h3></div><div class="list meals">${rows}</div>
  <p class="muted small">Planning meals ahead went with a more varied, better diet in a study of 40,000 adults. Add what you need for a meal and it goes on the list.</p>`;
}
function mealModal(k) {
  const m = (data.settings.meals || {})[k] || {};
  const day = parseDay(k).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' });
  openModal({ title: `Meal for ${day}`, body: `
    <label class="field"><span>What we'll eat</span><input class="input" id="m-text" maxlength="60" placeholder="e.g. Lentil soup and salad" value="${esc(m.text || '')}"></label>
    <label class="field"><span>Need to buy (optional)</span><input class="input" id="m-need" maxlength="200" placeholder="lentils, lemons, parsley"></label>
    <p class="muted small">Items here go straight onto the shared list, separated by commas.</p>`,
  actions: [
    ...(m.text ? [{ label: 'Clear', danger: true, run: () => { store.patchMap('meals', k, null); toast('Meal cleared'); } }] : [{ label: 'Cancel' }]),
    { label: 'Save', primary: true, run: () => {
      const text = fieldVal('m-text'), need = fieldVal('m-need');
      if (!text && !need) { toast('Type a meal first'); return false; }
      if (text) store.patchMap('meals', k, { text: text.slice(0, 60), by: prefs.me, ts: Date.now() });
      const parts = need.split(/\s*[,;]\s*/).filter(Boolean).slice(0, 20);
      for (const p of parts) store.patchMap('list', uid(), { text: p.slice(0, 60), by: prefs.me, ts: Date.now(), done: false });
      sound('log'); toast(parts.length ? `Saved, ${parts.length} added to the list` : 'Meal saved');
    } }] });
}
// ================= Weekly meeting (in the Week tab) =================
const MEET_FIELDS = [
  ['well', 'What went well this week?', 'One thing each'],
  ['appreciate', 'What did you appreciate about each other?', 'Be specific'],
  ['fix', 'One thing to do better', 'About the situation, not the person'],
  ['plan', 'Plan for next week', 'If it is [time/place], then we will [action]'],
  ['date', 'Something to do together from afar', 'A game, a movie, a recipe to cook on call'],
];
function meetingsOf() { return data.entries.filter((e) => e.kind === 'earn' && e.questId === 'meeting' && e.meeting).sort((a, b) => b.ts - a.ts); }
function weekMeeting(c) {
  const held = meetingsOf().find((m) => weekOfDay(m.day || dayKey(m.ts)) === c.thisWeek);
  const my = c.P[c.me], th = c.P[c.them];
  const doneTasks = taskList().filter((t) => t.done && weekOfDay(dayKey(t.done)) === c.thisWeek).length;
  const dueSoon = openTasks().filter((t) => t.due && t.due <= addDays(c.today, 7)).length;
  const summary = `<div class="card"><span class="kicker">THIS WEEK SO FAR</span>
    <p class="line-text small">${esc(nameOf(c.me))} ${my.week} · ${esc(nameOf(c.them))} ${th.week}${c.teamNow.on ? ` · together ${c.teamNow.sum}/${c.teamNow.target}` : ''}</p>
    <p class="muted small">${doneTasks} task${doneTasks === 1 ? '' : 's'} done · ${dueSoon} due in the next 7 days${c.goals.filter((g) => !g.reached).length ? ` · goals: ${c.goals.filter((g) => !g.reached).map((g) => `${esc(g.title)} ${g.pct}%`).join(', ')}` : ''}</p></div>`;
  const past = meetingsOf().filter((m) => m !== held).slice(0, 8);
  const show = (m) => MEET_FIELDS.filter(([k]) => m.meeting[k]).map(([k, q]) => `<p class="small"><b>${esc(q)}</b><br>${esc(m.meeting[k])}</p>`).join('') || '<p class="muted small">No notes.</p>';
  const form = held ? `<div class="card"><span class="kicker">HELD ${esc(shortDay(held.day || dayKey(held.ts)).toUpperCase())} · +${held.pts} EACH</span>${show(held)}</div>`
    : `<div class="card"><h3 class="sub-title">${isD() ? 'Weekly consultation' : 'Weekly meeting'}</h3>
      <p class="muted small">20 minutes, once a week, phones away. Start with what went well. Worth +${MEETING_PTS} each.</p>
      ${MEET_FIELDS.map(([k, q, ph]) => `<label class="field"><span>${esc(q)}</span><textarea class="input" rows="2" data-draft="meet-${k}" id="meet-${k}" maxlength="400" placeholder="${esc(ph)}">${esc(drafts['meet-' + k] || '')}</textarea></label>`).join('')}
      <button class="btn primary wide" data-act="meet-save">Save the meeting</button></div>`;
  // Open with last time's plan, so the meeting starts by checking how it went.
  const prev = past[0]?.meeting;
  const lastTime = !held && prev && (prev.plan || prev.date || prev.fix)
    ? `<div class="card"><span class="kicker">LAST TIME YOU SAID</span>${[['plan', 'Plan'], ['fix', 'To do better'], ['date', 'To do together']].filter(([k]) => prev[k]).map(([k, l]) => `<p class="small"><b>${l}:</b> ${esc(prev[k])}</p>`).join('')}<p class="muted small">Take a minute on how that went.</p></div>`
    : '';
  const md = data.settings.meetDay;
  const dayPick = `<div class="card"><span class="field-l">Our meeting day</span><div class="chips">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((n, i) => `<button class="chip${md === i ? ' on' : ''}" data-act="meet-day" data-v="${i}" aria-pressed="${md === i}">${n}</button>`).join('')}</div>
    <p class="muted small">${md == null ? 'Pick a day and Today will remind you both from that day until it\'s held.' : `Today reminds you both from ${['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][md]} until it's held.`}</p></div>`;
  return `${summary}${lastTime}${form}${held ? '' : dayPick}
  ${past.length ? `<h3 class="sub-title">Past meetings</h3>${past.map((m) => `<details class="card"><summary>${esc(shortDay(m.day || dayKey(m.ts)))}</summary>${show(m)}</details>`).join('')}` : ''}`;
}

// ================= Edit quests & treats =================
function screenManage() {
  const qs = data.settings.quests || [];
  const ts = data.settings.treats || [];
  const qRow = (q) => `<button class="item as-btn${q.hidden ? ' off' : ''}" data-act="q-edit" data-id="${esc(q.id)}"><span class="item-main">${esc(q.label)}<small>+${q.pts} · ${q.joint ? 'together' : q.for === 'both' || !q.for ? 'both' : esc(nameOf(q.for))} · ${qmax(q) === Infinity ? 'no limit' : `${qmax(q)}/day`}${q.plan ? ' · has a plan' : ''}${q.hidden ? ' · hidden' : ''}</small></span><span class="go">›</span></button>`;
  const tRow = (t) => `<button class="item as-btn${t.hidden ? ' off' : ''}" data-act="tr-edit" data-id="${esc(t.id)}"><span class="item-main">${esc(t.label)}<small>${t.price} pts${t.weekend != null && t.weekend !== t.price ? ` (${t.weekend} at weekends)` : ''} · ${t.cap}/week${t.slip ? ` · slip −${t.slip}` : ''}${t.hidden ? ' · hidden' : ''}</small></span><span class="go">›</span></button>`;
  return `<div class="cat-head"><button class="icon-btn" data-act="tab" data-tab="settings" aria-label="Back"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button><div><h2 class="screen-title">${isD() ? 'Edit the formulary' : 'EDIT QUESTS'}</h2><span class="muted small">Changes show on both phones.</span></div></div>
  <button class="btn primary wide" data-act="q-edit" data-id="">+ New quest</button>
  <p class="muted small">Tip: give a quest an if-then plan ("If it's 7:30 after breakfast, then I…"). Across 94 studies, plans like that made people clearly more likely to follow through.</p>
  ${['body', 'mind', 'care', 'home', 'us', 'other'].filter((k) => !(SOLO && k === 'us')).map((k) => { const g = qs.filter((q) => (CAT_ORDER_KEY(q.cat)) === k); return g.length ? `<h3 class="day">${CAT[k]}</h3><div class="list">${g.map(qRow).join('')}</div>` : ''; }).join('')}
  <div class="sec-title"><span>${isD() ? 'THE SHELF' : 'Shop'}</span></div>
  <button class="btn wide" data-act="tr-edit" data-id="">+ New treat</button>
  <div class="list">${ts.map(tRow).join('')}</div>`;
}
const CAT_ORDER_KEY = (k) => (k === 'life' ? 'home' : ['body', 'mind', 'care', 'home', 'us'].includes(k) ? k : 'other');

// ================= modals: task, goal, quest, treat =================
// [title, repeat days, points]
const TASK_TEMPLATES = [['Pay rent', 30, 5], ['Pay the bills', 30, 5], ['Big grocery shop', 7, 10], ['Clean the bathroom', 7, 15], ['Take out the trash', 3, 3], ['Change the sheets', 14, 5], ['Water the plants', 3, 3], ['Call family', 7, 5], ['Plan the week\'s meals', 7, 5], ['Book a check-up', 0, 5], ['Pay the credit card', 30, 5], ['Vacuum', 7, 10], ['Our anniversary', 365, 5], ['Renew insurance', 365, 5]];
// Monthly and yearly tasks (bills, rent, anniversaries) keep their date; others repeat from the day they were done.
function addMonth(k, dom) { const d = parseDay(k), day = dom || d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + 1); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); return dayKey(d); }
function nextDue(t, rep) {
  const t0 = today();
  if (rep !== 30 && rep !== 365) return addDays(t0, rep);
  const dom = t.due ? parseDay(t.dom || t.due).getDate() : 0, step = rep === 365 ? 12 : 1;
  const jump = k => { for (let i = 0; i < step; i++) k = addMonth(k, dom); return k; };
  let k = jump(t.due || t0);
  while (k <= t0) k = jump(k);
  return k;
}
function nextSat(k) { const g = parseDay(k).getDay(); return addDays(k, ((6 - g + 7) % 7) || 7); }
function taskModal(t) {
  const isNew = !t;
  t = t || { title: '', who: 'any', due: today(), repeat: 0, pts: 5 };
  const t0 = today();
  const dueSel = !t.due ? 'none' : t.due === t0 ? '0' : t.due === addDays(t0, 1) ? '1' : 'date';
  openModal({ title: isNew ? 'New task' : 'Edit task', body: `
    <input class="input" id="t-title" maxlength="60" placeholder="What needs doing?" value="${esc(t.title)}" aria-label="Task">
    ${isNew ? `<div class="chips tpl">${TASK_TEMPLATES.map(([x, r, p]) => `<button type="button" class="chip" data-fill="t-title" data-v="${esc(x)}" data-rep="${r}" data-pts="${p}">${esc(x)}</button>`).join('')}</div>` : ''}
    <span class="field-l">Who</span>${chipGroup('who', [['any', 'Either'], [prefs.me, nameOf(prefs.me)], [other(prefs.me), nameOf(other(prefs.me))], ['both', 'Together']], t.who || 'any')}
    <span class="field-l">When</span>${chipGroup('due', [['none', 'No date'], ['0', 'Today'], ['1', 'Tomorrow'], ['sat', 'Saturday'], ['7', 'In a week'], ['date', 'Pick a date']], dueSel)}
    <input class="input" id="t-date" type="date" value="${esc(t.due || '')}" aria-label="Due date">
    <span class="field-l">Repeat</span>${chipGroup('rep', Object.entries(REPEAT_L), String(Number(t.repeat) || 0))}
    <span class="field-l">Points</span>${chipGroup('pts', [[3, '+3'], [5, '+5'], [10, '+10'], [15, '+15'], [20, '+20']], t.pts)}
`,
  actions: [
    ...(isNew ? [{ label: 'Cancel' }] : [{ label: 'Delete', danger: true, run: () => { store.patchMap('tasks', t.id, null); toast('Task deleted'); } }]),
    { label: 'Save', primary: true, run: () => {
      const title = fieldVal('t-title');
      if (!title) { toast('Give the task a name'); return false; }
      const ds = chipVal('due'), pick = fieldVal('t-date');
      const due = ds === 'none' ? '' : ds === '0' ? t0 : ds === '1' ? addDays(t0, 1) : ds === 'sat' ? nextSat(t0) : ds === '7' ? addDays(t0, 7) : (/^\d{4}-\d{2}-\d{2}$/.test(pick) ? pick : t0);
      const id = t.id || uid();
      const { id: _drop, ...keep } = t;
      store.patchMap('tasks', id, { ...keep, amount: null, title, who: chipVal('who') || 'any', due, dom: due !== t.due ? null : (t.dom || null), repeat: Number(chipVal('rep')) || 0, pts: Number(chipVal('pts')) || 5, created: t.created || Date.now(), by: t.by || prefs.me });
      sound('log');
      toast(isNew ? `Added: ${title}` : 'Saved');
      if (isNew) notifyPartner(`${nameOf(prefs.me)} added a task: ${title}`);
    } }] });
  // picking a date means "Pick a date"
  $modal.querySelector('#t-date')?.addEventListener('change', () => { $modal.querySelectorAll('[data-group="due"] .chip').forEach((b) => { const on = b.dataset.chip === 'date'; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }); });
}
function goalModal(g) {
  const isNew = !g;
  g = g || { title: '', target: '', unit: '', due: '', why: '' };
  openModal({ title: isNew ? 'New shared goal' : 'Edit goal', body: `
    <label class="field"><span>Goal</span><input class="input" id="g-title" maxlength="50" placeholder="e.g. Holiday fund" value="${esc(g.title)}"></label>
    <div class="two-col"><label class="field"><span>Target</span><input class="input" id="g-target" type="number" inputmode="decimal" step="any" value="${esc(g.target)}" placeholder="20000"></label>
    <label class="field"><span>Unit</span><input class="input" id="g-unit" maxlength="12" value="${esc(g.unit)}" placeholder="₺, km, books"></label></div>
    <label class="field"><span>By (optional)</span><input class="input" id="g-due" type="date" value="${esc(g.due)}"></label>
    <label class="field"><span>Why it matters (optional)</span><input class="input" id="g-why" maxlength="80" value="${esc(g.why)}" placeholder="So we can go to Japan in May"></label>
    <p class="muted small">When you reach it, you both get +${GOAL_BONUS}.</p>`,
  actions: [
    ...(isNew ? [{ label: 'Cancel' }] : [{ label: 'Delete', danger: true, run: () => { store.patchMap('goals', g.id, null); toast('Goal deleted'); } }]),
    { label: 'Save', primary: true, run: () => {
      const title = fieldVal('g-title'), target = Number(fieldVal('g-target').replace(',', '.'));
      if (!title) { toast('Name the goal'); return false; }
      if (!(target > 0)) { toast('Set a target above 0'); return false; }
      const id = g.id || uid();
      const { id: _drop, ...keep } = g;
      store.patchMap('goals', id, { ...keep, title, target, unit: fieldVal('g-unit'), due: fieldVal('g-due'), why: fieldVal('g-why'), created: g.created || Date.now(), by: g.by || prefs.me });
      sound('log'); toast(isNew ? `Goal set: ${title}` : 'Saved');
      if (isNew) notifyPartner(`${nameOf(prefs.me)} set a shared goal: ${title}`);
    } }] });
}
function payGoal(g) {
  const c = compute(); if (c.goals.find((x) => x.id === g.id)?.bonusPaid) return;
  addEntry({ who: 'both', kind: 'earn', goalId: g.id, bonus: true, cat: 'us', label: `Goal reached: ${g.title}`, pts: GOAL_BONUS }, `Goal reached! +${GOAL_BONUS} each`, `Goal reached: ${g.title}!`, 'win');
}
function questModal(q) {
  const isNew = !q;
  q = q || { label: '', pts: 5, for: 'both', cat: 'home', max: 1, plan: '' };
  const maxSel = q.max === 0 ? 0 : (q.max || 1);
  openModal({ title: isNew ? 'New quest' : 'Edit quest', body: `
    <label class="field"><span>Name</span><input class="input" id="q-label" maxlength="40" value="${esc(q.label)}" placeholder="e.g. Take vitamins"></label>
    <label class="field"><span>If-then plan (optional)</span><input class="input" id="q-plan" maxlength="90" value="${esc(q.plan || '')}" placeholder="If it's after breakfast, then I take them with water"></label>
    <span class="field-l">Points</span>${chipGroup('pts', [[3, '+3'], [5, '+5'], [10, '+10'], [15, '+15'], [20, '+20']], q.pts)}
    <span class="field-l">Counts for rank (times a day)</span>${chipGroup('max', [[1, '1'], [2, '2'], [3, '3'], [4, '4'], [0, 'No cap']], maxSel)}
    <span class="field-l">For</span>${chipGroup('for', [['both', 'Both of us'], [prefs.me, nameOf(prefs.me)], [other(prefs.me), nameOf(other(prefs.me))], ['joint', 'Together (one tap, both score)']], q.joint ? 'joint' : q.for || 'both')}
    <span class="field-l">Group</span>${chipGroup('cat', ['body', 'mind', 'care', 'home', ...(SOLO ? [] : ['us'])].map((k) => [k, CAT[k]]), CAT_ORDER_KEY(q.cat) === 'other' ? 'home' : CAT_ORDER_KEY(q.cat))}`,
  actions: [
    ...(isNew ? [{ label: 'Cancel' }] : q.custom
      ? [{ label: 'Delete', danger: true, run: () => { store.updateSettings({ quests: data.settings.quests.filter((x) => x.id !== q.id) }); toast('Quest deleted'); } }]
      : [{ label: q.hidden ? 'Show again' : 'Hide', run: () => { saveQuest(q.id, { hidden: !q.hidden }); toast(q.hidden ? 'Shown again' : 'Hidden. You can show it again here.'); } }]),
    { label: 'Save', primary: true, run: () => {
      const label = fieldVal('q-label');
      if (!label) { toast('Give the quest a name'); return false; }
      const f = chipVal('for');
      const patch = { label, plan: fieldVal('q-plan'), pts: Number(chipVal('pts')) || 5, max: Number(chipVal('max')), for: f === 'joint' ? 'both' : f, joint: f === 'joint', cat: chipVal('cat') || 'home' };
      if (isNew) { store.updateSettings({ quests: [...(data.settings.quests || []), { id: uid(), custom: true, ...patch }] }); notifyPartner(`${nameOf(prefs.me)} added a new quest: ${label}`); }
      else saveQuest(q.id, patch);
      sound('log'); toast(isNew ? `Added: ${label}` : 'Saved');
    } }] });
}
function saveQuest(id, patch) { store.updateSettings({ quests: (data.settings.quests || []).map((x) => (x.id === id ? { ...x, ...patch } : x)) }); }
function treatModal(t) {
  const isNew = !t;
  t = t || { label: '', price: 30, cap: 2, group: 'fun' };
  const num = (id, label, v, ph = '') => `<label class="field"><span>${label}</span><input class="input" id="${id}" type="number" inputmode="numeric" min="0" value="${v ?? ''}" placeholder="${ph}"></label>`;
  openModal({ title: isNew ? 'New treat' : 'Edit treat', body: `
    <label class="field"><span>Name</span><input class="input" id="tr-label" maxlength="40" value="${esc(t.label)}" placeholder="e.g. Movie night snacks"></label>
    <div class="two-col">${num('tr-price', 'Price (planned)', t.price)}${num('tr-weekend', 'Weekend price', t.weekend, 'same')}</div>
    <div class="two-col">${num('tr-cap', 'Times a week', t.cap)}${num('tr-slip', 'Slip cost (unplanned)', t.slip, 'none')}</div>
    <span class="field-l">Shelf</span>${chipGroup('grp', [['food', 'Food'], ['drinks', 'Drinks'], ['fun', 'Downtime'], ['unlock', 'Rank unlocks']], t.group || 'fun')}
    <p class="muted small">A slip should cost about twice the planned price: planning the treat is the point.</p>`,
  actions: [
    ...(isNew ? [{ label: 'Cancel' }] : t.custom
      ? [{ label: 'Delete', danger: true, run: () => { store.updateSettings({ treats: data.settings.treats.filter((x) => x.id !== t.id) }); toast('Treat deleted'); } }]
      : [{ label: t.hidden ? 'Show again' : 'Hide', run: () => { saveTreat(t.id, { hidden: !t.hidden }); toast(t.hidden ? 'Shown again' : 'Hidden'); } }]),
    { label: 'Save', primary: true, run: () => {
      const label = fieldVal('tr-label');
      const n = (id) => { const v = fieldVal(id); return v === '' ? null : Math.max(0, Math.round(Number(v))); };
      if (!label) { toast('Give the treat a name'); return false; }
      const price = n('tr-price'), cap = n('tr-cap');
      if (price == null || !cap) { toast('Set a price and how many times a week'); return false; }
      const patch = { label, price, weekend: n('tr-weekend'), cap, slip: n('tr-slip') || null, group: chipVal('grp') || 'fun' };
      if (isNew) store.updateSettings({ treats: [...(data.settings.treats || []), { id: uid(), custom: true, ...patch }] });
      else saveTreat(t.id, patch);
      sound('log'); toast(isNew ? `Added: ${label}` : 'Saved');
    } }] });
}
function saveTreat(id, patch) { store.updateSettings({ treats: (data.settings.treats || []).map((x) => (x.id === id ? { ...x, ...patch } : x)) }); }

// ================= onboarding =================
function renderOnboarding() {
  document.body.dataset.theme = 'e1';
  const synced = !!window.FIREBASE_CONFIG;
  let body = '';
  if (onboard.step === 'side' && backend === 'shared' && onboard.names === undefined) {
    // Shared space: if it already has both names, let each person just pick who they are.
    onboard.names = null;
    claudeDb().then((db) => db && db.doc('meta/settings').get()).then((snap) => { onboard.names = snap?.exists ? true : null; }).catch(() => {}).finally(() => { if (!prefs.code) renderOnboarding(); });
  }
  // In a shared space that already exists, picking a side joins it.
  const act = backend === 'shared' && onboard.names ? 'ob-who' : 'ob-side';
  if (onboard.step === 'side') {
    body = `<h1 class="ob-title">Hello, ${NAMES.p1}</h1>
      <p class="muted">Your bullet journal: a daily log, a calendar, mood and habit trackers, your lists, and points for the good stuff (minus points for the foods you're avoiding).</p>
      <button class="btn primary wide ob-start" data-act="${act}" data-me="p1">Start my journal</button>`;
  } else {
    body = `<h1 class="ob-title">Your journal</h1>
      <p class="muted">${synced ? 'Create it here, or use its sync code from Settings on your other device.' : 'Demo mode: data stays on this phone.'}</p>
      <button class="btn primary wide" data-act="ob-create">Create my journal</button>
      <div class="or">or continue one from another device</div>
      <input class="input" id="ob-code" placeholder="Sync code" value="${esc(onboard.joinCode)}" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="Sync code">
      <button class="btn wide" data-act="ob-join">Continue with code</button>
      <button class="link" data-act="ob-back" data-step="side">← Back</button>`;
  }
  $app.innerHTML = `<div class="onboard">${body}</div>`;
}
async function finishOnboarding(code) {
  prefs = { me: onboard.me, code, theme: onboard.me === 'p2' ? 'd' : 'e1', ...(onboard.joined ? { joined: true } : {}) };
  savePrefs();
  await connect();
  if (!store) return;
  store.updateSettings({ names: { ...NAMES } }); // makes sure the shared settings exist
}

// ================= modal & toast =================
function openModal({ title, body = '', actions = [] }) {
  modalOpener = document.activeElement;
  $modal.innerHTML = `<div class="modal-bg" data-act="modal-close"></div>
    <div class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <h3>${esc(title)}</h3><div class="modal-body">${body}</div>
      <div class="modal-actions">${actions.map((a, i) => `<button class="btn${a.primary ? ' primary' : ''}${a.danger ? ' danger' : ''}" data-mact="${i}">${esc(a.label)}</button>`).join('')}</div>
    </div>`;
  $modal.onclick = (e) => {
    if (e.target.closest('[data-act="modal-close"]')) return closeModal();
    const fill = e.target.closest('[data-fill]');
    if (fill) {
      const f = $modal.querySelector('#' + fill.dataset.fill); if (f) f.value = fill.dataset.v;
      // A template also picks its usual repeat and points.
      for (const [g, v] of [['rep', fill.dataset.rep], ['pts', fill.dataset.pts]]) if (v != null) $modal.querySelectorAll(`[data-group="${g}"] [data-chip]`).forEach((x) => { x.classList.toggle('on', x.dataset.chip === v); x.setAttribute('aria-pressed', x.dataset.chip === v); });
      sound('tap'); return;
    }
    const chip = e.target.closest('[data-group] [data-chip]');
    if (chip) { chip.parentElement.querySelectorAll('[data-chip]').forEach((x) => { x.classList.toggle('on', x === chip); x.setAttribute('aria-pressed', x === chip); }); sound('tap'); return; }
    const b = e.target.closest('[data-mact]'); if (!b) return;
    const a = actions[Number(b.dataset.mact)];
    if (!a.run || a.run() !== false) closeModal();
  };
  const f = $modal.querySelector('textarea, input');
  if (f) setTimeout(() => f.focus(), 50);
}
let modalOpener = null;
function closeModal() {
  $modal.innerHTML = ''; $modal.onclick = null; if (pendingRender) render();
  // Put keyboard and screen reader focus back where it was, if that button is still there.
  if (modalOpener?.isConnected) modalOpener.focus?.(); modalOpener = null;
}
let toastTimer = null;
// Plain news (a badge, last week's result) waits its turn instead of wiping out the message before it.
let toastQ = [], toastAt = 0;
function toast(msg, undo) {
  if (!undo && $toast.innerHTML && !$toast.querySelector('[data-undo]') && Date.now() - toastAt < 3000) {
    if (toastQ.length < 3 && !toastQ.includes(msg)) toastQ.push(msg);
    return;
  }
  toastAt = Date.now();
  $toast.innerHTML = `<div class="toast" role="status"><span>${esc(msg)}</span>${undo ? '<button class="btn small" data-undo>Undo</button>' : ''}</div>`;
  const b = $toast.querySelector('[data-undo]');
  if (b) b.onclick = () => { undo(); $toast.innerHTML = ''; };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $toast.innerHTML = ''; const next = toastQ.shift(); if (next) toast(next); }, toastQ.length ? 2600 : 4000);
}

// ================= server calls =================
function notifyPartner(body) {
  if (SOLO || data?.mode !== 'synced') return; // nobody else to tell in the single-person journal
  fetch('/.netlify/functions/notify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: prefs.code, who: prefs.me, title: 'magis journal', body }) }).catch(() => {});
}
function widgetScript() {
  return `// magis journal widget for Scriptable
const URL = "${location.origin}/.netlify/functions/summary?code=${prefs.code}&who=${prefs.me}";
const d = await new Request(URL).loadJSON();
const w = new ListWidget();
w.backgroundColor = new Color("${SOLO ? '#EFF9FC' : isD() ? '#F6EEE9' : '#0B0B0B'}");
const ink = new Color("${SOLO ? '#0F2E3D' : isD() ? '#3B2A2E' : '#F2F2F2'}"), acc = new Color("${SOLO ? '#0F8FAD' : isD() ? '#A2475E' : '#FFFFFF'}");
const t = w.addText(d.title); t.font = Font.boldSystemFont(12); t.textColor = acc;
w.addSpacer(6);
${SOLO ? `const s = w.addText((d.me.today > 0 ? "+" : "") + d.me.today + " today"); s.font = Font.boldSystemFont(22); s.textColor = ink;
const n = w.addText("Week " + d.me.week + " pts · 🔥 " + d.me.streak + " days"); n.font = Font.systemFont(11); n.textColor = ink;` : `const s = w.addText(d.me.week + "  vs  " + d.them.week); s.font = Font.boldSystemFont(22); s.textColor = ink;
const n = w.addText(d.me.name + " · " + d.them.name); n.font = Font.systemFont(11); n.textColor = ink;`}
w.addSpacer(6);
const b = w.addText("Rank " + d.me.rank + " · " + d.me.balance + " pts · today " + d.me.today); b.font = Font.systemFont(11); b.textColor = ink;
if (d.me.water != null) {
  w.addSpacer(6);
  const g = Math.round(d.me.water / 250);
  const wt = w.addText("💧 " + "●".repeat(Math.min(g, 8)) + "○".repeat(Math.max(0, 8 - g)) + "  " + (d.me.water / 1000) + " / 2 L");
  wt.font = Font.boldSystemFont(12); wt.textColor = acc;
}
if (!d.me.checkin) { const c = w.addText("○ Check-in not done"); c.font = Font.systemFont(11); c.textColor = acc; }
w.url = "${location.origin}/#water";
Script.setWidget(w); Script.complete();`;
}
async function copyText(text, okMsg) {
  try { await navigator.clipboard.writeText(text); toast(okMsg); }
  catch { openModal({ title: 'Copy this', body: `<textarea class="input" rows="8" readonly aria-label="Text to copy">${esc(text)}</textarea>`, actions: [{ label: 'Done', primary: true }] }); }
}

// ================= actions =================
const KIND_SOUND = { earn: 'log', checkin: 'checkin', spend: 'spend', slip: 'slip', note: 'note', cheer: 'cheer', progress: 'log' };
async function addEntry(e, msg, alert, snd) {
  const id = await store.addEntry({ who: prefs.me, by: prefs.me, ts: Date.now(), day: today(), ...e });
  if (navigator.vibrate) navigator.vibrate(15);
  sound(snd || KIND_SOUND[e.kind] || 'log');
  toast(msg, () => { store.removeEntry(id); sound('undo'); });
  if (alert) notifyPartner(alert);
  return id;
}

const actions = {
  'home-cat': (d) => { homeCat = d.v; render(); },
  // ---- journal ----
  'mood-set': (d) => { const v = Number(d.v); store.patchMap('moods', d.day, moodOf(d.day) === v ? null : v); sound('tap'); },
  'log-kind': (d) => { logKind = d.v; render(); },
  'log-add': (d) => {
    if (!d.text) return;
    const id = uid();
    store.patchMap('bujo', id, { day: d.day, kind: logKind, text: d.text.slice(0, 140), state: 'open', ts: Date.now() });
    sound('tap');
  },
  'log-tick': (d) => { const x = data.settings.bujo?.[d.id]; if (!x) return; const done = x.state !== 'done'; store.patchMap('bujo', d.id, { ...x, state: done ? 'done' : 'open' }); sound(done ? 'log' : 'undo'); },
  'log-pri': (d) => { const x = data.settings.bujo?.[d.id]; if (x) store.patchMap('bujo', d.id, { ...x, pri: !x.pri }); },
  'log-move': (d) => {
    const x = data.settings.bujo?.[d.id]; if (!x) return;
    store.patchMap('bujo', d.id, { ...x, state: 'moved' });
    store.patchMap('bujo', uid(), { day: addDays(x.day, 1), kind: 'task', text: x.text, pri: !!x.pri, state: 'open', ts: Date.now() });
    toast('Moved to tomorrow'); sound('tap');
  },
  'log-del': (d) => { const x = data.settings.bujo?.[d.id]; if (!x) return; store.patchMap('bujo', d.id, null); toast('Deleted', () => store.patchMap('bujo', d.id, x)); },
  'log-migrate': () => {
    const t = today(), xs = openBefore(t);
    for (const x of xs) { store.patchMap('bujo', x.id, { ...x, state: 'moved' }); store.patchMap('bujo', uid(), { day: t, kind: 'task', text: x.text, pri: !!x.pri, state: 'open', ts: Date.now() }); }
    toast(`${plural(xs.length, 'task')} moved to today`); sound('log');
  },
  'log-view': (d) => { logView = d.v; render(); },
  'log-day': (d) => { logDay = d.v === 'today' ? today() : addDays(logDay || today(), Number(d.v)); render(); },
  'log-open-day': (d) => { logDay = d.v; logView = 'day'; tab = 'log'; render(); window.scrollTo(0, 0); },
  'cal-month': (d) => { calMonth = addMonths(calMonth || monthKeyOf(today()), Number(d.v)); render(); },
  'track-month': (d) => { trackMonth = addMonths(trackMonth || monthKeyOf(today()), Number(d.v)); render(); },
  // ---- lists ----
  'list-open': (d) => { openList = d.id; render(); window.scrollTo(0, 0); },
  'list-close': () => { openList = null; render(); },
  'list-new': (d) => { if (!d.text) return; const id = uid(); store.patchMap('lists', id, { name: d.text.slice(0, 40), icon: '📝', ts: Date.now() }); openList = id; sound('tap'); },
  'list-del': (d) => {
    const l = listsAll().find((x) => x.id === d.id); if (!l) return;
    if (!confirmDelete(`Delete "${l.name}" and its items?`)) return;
    for (const x of listItems(d.id)) store.patchMap('litems', x.id, null);
    store.patchMap('lists', d.id, DEFAULT_LISTS.some(([id]) => id === d.id) ? { gone: true } : null);
    openList = null; render();
  },
  'litem-add': (d) => { if (!d.text) return; store.patchMap('litems', uid(), { list: d.list, text: d.text.slice(0, 140), done: false, ts: Date.now() }); sound('tap'); },
  'litem-tick': (d) => { const x = data.settings.litems?.[d.id]; if (x) { store.patchMap('litems', d.id, { ...x, done: !x.done }); sound(x.done ? 'undo' : 'log'); } },
  'litem-del': (d) => { const x = data.settings.litems?.[d.id]; if (!x) return; store.patchMap('litems', d.id, null); toast('Deleted', () => store.patchMap('litems', d.id, x)); },
  'meal-edit': (d) => mealModal(d.day),
  tab: (d) => { if (tab !== d.tab) sound('nav'); tab = d.tab; render(); window.scrollTo(0, 0); },
  sub: (d) => { weekSub = d.v; sound('tap'); render(); },
  'meet-day': (d) => { const v = Number(d.v); store.updateSettings({ meetDay: data.settings.meetDay === v ? null : v }); sound('tap'); },
  'setup-off': () => { try { localStorage.setItem(`pc:setup-off:${prefs.code}:${prefs.me}`, '1'); } catch { /* storage off */ } sound('tap'); render(); },
  'go-thanks': () => { drafts['note-tone'] = 'thanks'; usSub = 'notes'; tab = 'us'; sound('nav'); render(); window.scrollTo(0, 0); setTimeout(() => $app.querySelector('#note-text')?.focus(), 60); },
  'go-meeting': () => { tab = 'week'; weekSub = 'meeting'; sound('nav'); render(); window.scrollTo(0, 0); },
  'open-cat': (d) => { currentCat = d.v; tab = 'cat'; sound('nav'); render(); window.scrollTo(0, 0); },
  'review-week': (d) => { reviewWeek = d.v; render(); },
  'water-add': async () => {
    if (tooSoon('water', 350)) return;
    const before = waterOf(prefs.me), after = before + GLASS_ML;
    const id = await store.addEntry({ who: prefs.me, by: prefs.me, ts: Date.now(), day: today(), kind: 'water', ml: GLASS_ML });
    if (navigator.vibrate) navigator.vibrate(10);
    if (before < WATER_GOAL && after >= WATER_GOAL && !waterBonus(prefs.me)) {
      const wp = Math.round(WATER_PTS * (1 + (compute().P[prefs.me].qBonus?.water || 0)));
      addEntry({ kind: 'earn', questId: 'water', cat: 'care', label: 'Water: 2 L', pts: wp }, `+${wp} · 2 L of water. Nice!`, `${nameOf(prefs.me)} drank 2 L of water`, 'clear');
    } else { sound('tap'); toast(`${litres(after)} L today`, () => { store.removeEntry(id); sound('undo'); }); }
  },
  'water-undo': () => {
    if (tooSoon('water-undo', 350)) return;
    const mine = waterEntries(prefs.me, today()).sort((a, b) => (b.ts || 0) - (a.ts || 0));
    if (!mine.length) return;
    store.removeEntry(mine[0].id);
    const left = waterOf(prefs.me) - (Number(mine[0].ml) || 0), bonus = waterBonus(prefs.me);
    if (left < WATER_GOAL && bonus) store.removeEntry(bonus.id);
    sound('undo'); toast(`${litres(left)} L today`);
  },
  log: (d) => {
    const q = (data.settings.quests || []).find((x) => x.id === d.id); if (!q || tooSoon(`q:${q.id}`, 500)) return;
    const c = compute(), my = c.P[c.me];
    const n = my.todayCounts[q.id] || 0;
    const capped = n >= qmax(q); // past today's cap: points still count, rank XP doesn't
    if (q.action === 'note' && !d.quiet) { drafts['note-tone'] = 'thanks'; usSub = 'notes'; tab = 'us'; sound('nav'); render(); window.scrollTo(0, 0); setTimeout(() => $app.querySelector('#note-text')?.focus(), 60); return toast('Write a specific thank-you. It counts when you send it.'); }
    const pts = questPts(q, my);
    const full = !capped && n + 1 >= qmax(q);
    const note = capped ? ' (points only, rank maxed today)' : '';
    if (q.joint) addEntry({ who: 'both', kind: 'earn', questId: q.id, cat: q.cat, label: q.label, pts }, `+${pts} each · ${q.label}${note}`, `${nameOf(prefs.me)} logged ${q.label} for both of you (+${pts})`, full ? 'clear' : 'log');
    else addEntry({ kind: 'earn', questId: q.id, cat: q.cat, label: q.label, pts }, `+${pts} · ${q.label}${note}`, `${nameOf(prefs.me)}: ${q.label} (+${pts})`, full ? 'clear' : 'log');
  },
  'ci-set': (d) => { ci = { ...ci, [d.f]: Number(d.v) }; sound('tap'); render(); },
  'ci-toggle': (d) => { ci = { ...ci, [d.f]: !ci[d.f] }; sound('tap'); render(); },
  'ci-redo': () => {
    const ex = compute().P[prefs.me].checkinToday;
    if (ex) { ci = { screenMin: ex.screenMin, sleepH: ex.sleepH, phoneOut: !!ex.phoneOut, onTime: !!ex.onTime }; store.removeEntry(ex.id); }
  },
  'save-checkin': (d) => {
    if (ci.screenMin == null) { sound('error'); return toast('Pick yesterday\'s screen time'); }
    if (ci.sleepH == null) { sound('error'); return toast('Pick how many hours you slept'); }
    if (tooSoon('checkin', 1500)) return;
    const allow = Number(d.allow);
    const r = checkinPoints(ci, allow);
    addEntry({ kind: 'checkin', label: `Check-in: ${fmtMin(ci.screenMin)} screen, ${ci.sleepH}h sleep`, pts: r.pts, ...ci, allow }, `${signed(r.pts)} · check-in saved`);
    ci = { screenMin: null, sleepH: null, phoneOut: false, onTime: false };
  },
  slip: (d) => {
    const t = (data.settings.treats || []).find((x) => x.id === d.id); if (!t || !t.slip || tooSoon(`s:${t.id}`, 1000)) return;
    const st = treatState(t, compute());
    addEntry({ kind: 'slip', treatId: t.id, label: t.label, pts: st.slip, over: st.capped }, `−${st.slip} · ${t.label}`, `${nameOf(prefs.me)} took a ${isD() ? 'side effect' : 'debuff'}: ${t.label} (−${st.slip})`);
  },
  plan: (d) => {
    const t = (data.settings.treats || []).find((x) => x.id === d.id); if (!t || tooSoon(`p:${t.id}`, 1000)) return;
    const c = compute(), st = treatState(t, c);
    if (st.locked) { sound('error'); return toast(`Unlocks at rank ${RANKS[t.rank].r}`); }
    if (st.poor) { sound('error'); return toast(`You need ${st.price - c.P[c.me].bal} more pts`); }
    if (st.notToday) { sound('error'); return toast('Only Friday to Sunday'); }
    addEntry({ kind: 'spend', treatId: t.id, label: t.label, pts: st.price }, `−${st.price} · ${t.label}. Enjoy!`, `${nameOf(prefs.me)} treated themselves: ${t.label}`);
  },
  del: (d) => {
    const e = data.entries.find((x) => x.id === d.id); if (!e) return;
    openModal({ title: 'Delete this entry?', body: `<p>${esc(e.label)}</p>`,
      actions: [{ label: 'Keep it' }, { label: 'Delete', danger: true, run: () => { store.removeEntry(e.id); sound('undo'); } }] });
  },
  'nq-set': (d) => { newQ = { ...newQ, [d.f]: d.f === 'pts' ? Number(d.v) : d.v }; const keep = $app.querySelector('#nq-label')?.value || ''; render(); const el = $app.querySelector('#nq-label'); if (el) el.value = keep; },
  'nq-add': () => {
    const label = $app.querySelector('#nq-label').value.trim();
    if (!label) return toast('Give the quest a name');
    store.updateSettings({ quests: [...(data.settings.quests || []), { id: uid(), label, pts: newQ.pts, cat: newQ.cat, for: newQ.for, max: 1, custom: true }] });
    document.activeElement?.blur();
    toast(`Added: ${label}`);
    notifyPartner(`${nameOf(prefs.me)} added a new quest: ${label}`);
  },
  'nq-del': (d) => {
    const q = (data.settings.quests || []).find((x) => x.id === d.id && x.custom); if (!q) return;
    openModal({ title: 'Remove this quest?', body: `<p>${esc(q.label)}</p>`, actions: [{ label: 'Keep it' }, { label: 'Remove', danger: true, run: () => { store.updateSettings({ quests: data.settings.quests.filter((x) => x.id !== q.id) }); } }] });
  },
  'push-on': async () => {
    try {
      if (!('serviceWorker' in navigator)) throw new Error('Open the app from the home screen icon first.');
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') throw new Error('Notifications were not allowed. Turn them on in iPhone Settings → Notifications → magis journal.');
      const reg = await navigator.serviceWorker.ready;
      await store.savePushToken(prefs.me, reg);
      toast('Notifications are on for this phone');
    } catch (err) { toast(err.message || String(err)); }
  },
  copy: (d) => copyText(d.v, 'Copied'),
  'copy-widget': () => copyText(widgetScript(), 'Widget script copied. Paste it into Scriptable.'),
  theme: (d) => { prefs.theme = d.theme; savePrefs(); render(); },
  'switch-side': () => { prefs.me = other(prefs.me); prefs.theme = prefs.me === 'p2' ? 'd' : 'e1'; savePrefs(); tab = 'home'; render(); },
  reset: () => openModal({ title: 'Log out this phone?', body: `<p>${SOLO ? 'Your journal stays safe. You can come back with your sync code.' : backend === 'shared' ? 'Your shared data stays safe. Open the page again and pick who you are.' : 'Your shared data stays safe. You can rejoin with the pairing code.'}</p>`,
    actions: [{ label: 'Cancel' }, { label: 'Log out', danger: true, run: () => { localStorage.removeItem(PREFS_KEY); location.hash = ''; location.reload(); } }] }),
  'us-sub': (d) => { usSub = d.v; render(); },
  'go-us': (d) => { usSub = d.v; tab = 'us'; render(); window.scrollTo(0, 0); },
  // ----- tasks -----
  'task-new': () => taskModal(null),
  'task-edit': (d) => taskModal(data.settings.tasks?.[d.id] ? { ...data.settings.tasks[d.id], id: d.id } : null),
  'task-done': (d) => {
    const t = data.settings.tasks?.[d.id]; if (!t || t.done || tooSoon(`t:${d.id}`, 1500)) return;
    // Shared saves merge field by field, so cleared fields are written as null, not left out.
    const before = { done: null, doneBy: null, last: null, lastBy: null, ...t };
    const rep = Number(t.repeat) || 0;
    const next = rep ? { ...t, due: nextDue(t, rep), dom: rep === 30 || rep === 365 ? (t.dom || t.due || today()) : (t.dom || null), last: today(), lastBy: prefs.me } : { ...t, done: Date.now(), doneBy: prefs.me };
    store.patchMap('tasks', d.id, next);
    const pts = Number(t.pts) || 0;
    Promise.all([store.addEntry({ who: t.who === 'both' ? 'both' : prefs.me, by: prefs.me, ts: Date.now(), day: today(), kind: 'earn', taskId: d.id, cat: 'home', label: t.title, pts })]).then(([id]) => {
      if (navigator.vibrate) navigator.vibrate(15);
      sound('done');
      toast(`+${pts} · ${t.title}${rep ? ` · next ${shortDay(next.due)}` : ''}`, () => { store.removeEntry(id); store.patchMap('tasks', d.id, before); sound('undo'); });
      notifyPartner(`${nameOf(prefs.me)} did: ${t.title}`);
    });
  },
  'task-snooze': (d) => {
    const t = data.settings.tasks?.[d.id]; if (!t || t.done) return;
    const was = t.due, to = addDays(today(), 1);
    store.patchMap('tasks', d.id, { ...t, due: to });
    sound('tap');
    toast(`Moved to tomorrow: ${t.title}`, () => { const now = data.settings.tasks?.[d.id]; if (now) store.patchMap('tasks', d.id, { ...now, due: was }); sound('undo'); });
  },
  'task-reopen': (d) => { const t = data.settings.tasks?.[d.id]; if (!t) return; store.patchMap('tasks', d.id, { ...t, done: null, doneBy: null }); sound('undo'); },
  'list-add': () => {
    const el = $app.querySelector('#list-text'); const text = (el?.value || '').trim();
    if (!text) return toast('Type an item first');
    const parts = text.split(/\s*[,;]\s*/).filter(Boolean).slice(0, 20);
    for (const p of parts) store.patchMap('list', uid(), { text: p.slice(0, 60), by: prefs.me, ts: Date.now(), done: false });
    drafts['list-text'] = ''; if (el) el.value = '';
    sound('log');
    if (el) el.focus();
    render();
  },
  'list-tick': (d) => { const i = data.settings.list?.[d.id]; if (!i) return; store.patchMap('list', d.id, { ...i, done: !i.done }); sound(i.done ? 'undo' : 'tap'); },
  'list-clear': () => {
    const got = vals(data.settings.list).filter((i) => i.done);
    const rec = data.settings.listRecent || {};
    for (const i of got) {
      store.patchMap('list', i.id, null);
      const k = recentKey(i.text); if (!k) continue;
      const old = rec[k];
      store.patchMap('listRecent', k, { text: i.text, ts: Date.now(), n: (Number(old?.n) || 0) + 1 });
    }
    // keep the 40 most recent
    const all = Object.entries(rec).filter(([, v]) => v).sort((a, b) => (b[1].ts || 0) - (a[1].ts || 0));
    for (const [k] of all.slice(40)) store.patchMap('listRecent', k, null);
    sound('clear'); toast(`Cleared ${got.length}`);
  },
  'list-again': (d) => {
    const r = (data.settings.listRecent || {})[d.k]; if (!r) return;
    store.patchMap('list', uid(), { text: String(r.text).slice(0, 60), by: prefs.me, ts: Date.now(), done: false });
    sound('log');
  },
  // ----- goals -----
  'goal-new': () => goalModal(null),
  'goal-edit': (d) => goalModal(data.settings.goals?.[d.id] ? { ...data.settings.goals[d.id], id: d.id } : null),
  'goal-prog': (d) => {
    const g = compute().goals.find((x) => x.id === d.id); if (!g) return;
    openModal({ title: `Add progress: ${g.title}`, body: `<p class="muted small">${fmtNum(g.got)} of ${fmtNum(g.target)} ${esc(g.unit || '')} so far.</p>
      <label class="field"><span>How much${g.unit ? ` (${esc(g.unit)})` : ''}</span><input class="input" id="g-amt" type="number" inputmode="decimal" step="any"></label>`,
      actions: [{ label: 'Cancel' }, { label: 'Add', primary: true, run: () => {
        const amt = Number(fieldVal('g-amt').replace(',', '.'));
        if (!amt) { toast('Enter an amount'); return false; }
        addEntry({ kind: 'progress', goalId: g.id, amount: amt, label: `${g.title}: ${amt > 0 ? '+' : ''}${amt} ${g.unit || ''}`.trim(), pts: 0 }, `${amt > 0 ? '+' : ''}${fmtNum(amt)} ${g.unit || ''} · ${g.title}`, `${nameOf(prefs.me)} added progress to ${g.title}`);
        if (!g.bonusPaid && g.got < g.target && g.got + amt >= g.target) setTimeout(() => payGoal(g), 400);
      } }] });
  },
  'goal-claim': (d) => { const g = compute().goals.find((x) => x.id === d.id); if (g && g.reached && !g.bonusPaid) payGoal(g); },
  'team-edit': () => {
    const cur = compute().teamNow;
    openModal({ title: 'Team target', body: `<p class="muted small">Your two weekly scores added together. Pick something you reach in a good week, not every week.</p>${chipGroup('team', [[0, 'Off'], [300, '300'], [400, '400'], [500, '500'], [600, '600'], [800, '800']], cur.on ? cur.target : 0)}`,
      actions: [{ label: 'Cancel' }, { label: 'Save', primary: true, run: () => {
        const v = Number(chipVal('team')) || 0;
        const c = compute();
        store.updateSettings({ team: { target: v || (data.settings.team?.target || 500), since: v ? (data.settings.team?.since && cur.on ? data.settings.team.since : c.thisWeek) : '' } });
        toast(v ? `Team target: ${v} a week` : 'Team target off');
      } }] });
  },
  // ----- notes -----
  pause: () => pauseModal(),
  reload: () => location.reload(),
  'note-tone': (d) => { drafts['note-tone'] = d.v; render(); },
  'note-send': () => {
    const text = ($app.querySelector('#note-text')?.value || '').trim();
    if (!text) return toast('Write something first');
    if (tooSoon('note', 1500)) return;
    const tone = drafts['note-tone'] || 'thanks';
    addEntry({ kind: 'note', tone, text, label: text.slice(0, 60), pts: 0 }, 'Sent', `${nameOf(prefs.me)} sent you a note`);
    drafts['note-text'] = '';
    document.activeElement?.blur?.();
    const my = compute().P[prefs.me], q = (data.settings.quests || []).find((x) => x.id === 'thanks' && !x.hidden);
    if (tone === 'thanks' && q && (my.todayCounts.thanks || 0) < qmax(q)) setTimeout(() => actions.log({ id: 'thanks', quiet: '1' }), 300);
    render();
  },
  'note-cheer': (d) => {
    const n = data.entries.find((e) => e.id === d.id); if (!n) return;
    if ((compute().cheers[n.id] || []).some((x) => x.who === prefs.me)) return;
    addEntry({ kind: 'cheer', noteId: n.id, label: 'Cheer', pts: 0 }, n.tone === 'news' ? 'Celebrated!' : 'Cheered', `${nameOf(prefs.me)} cheered your note`);
  },
  // ----- weekly meeting -----
  'meet-save': () => {
    const c = compute();
    if (meetingsOf().some((m) => weekOfDay(m.day || dayKey(m.ts)) === c.thisWeek)) return toast('This week\'s meeting is already saved');
    const meeting = {};
    for (const [k] of MEET_FIELDS) { const v = ($app.querySelector('#meet-' + k)?.value || '').trim(); if (v) meeting[k] = v; }
    if (!Object.keys(meeting).length) return toast('Write at least one answer');
    if (tooSoon('meeting', 3000)) return;
    addEntry({ who: 'both', kind: 'earn', questId: 'meeting', cat: 'us', label: 'Weekly meeting', pts: MEETING_PTS, meeting }, `+${MEETING_PTS} each · meeting saved`, `${nameOf(prefs.me)} saved this week's meeting`, 'win');
    for (const [k] of MEET_FIELDS) delete drafts['meet-' + k];
    document.activeElement?.blur?.();
    render();
  },
  // ----- edit quests & treats -----
  'q-edit': (d) => questModal(d.id ? (data.settings.quests || []).find((q) => q.id === d.id) : null),
  'tr-edit': (d) => treatModal(d.id ? (data.settings.treats || []).find((t) => t.id === d.id) : null),
  // ----- sound, sync, backup -----
  'snd-on': (d) => { setSound({ on: d.v === '1' }); interacted = true; if (d.v === '1') play('badge', theme(), { force: true }); render(); },
  'snd-night': (d) => { setSound({ night: d.v === '1' }); render(); },
  'snd-vol': (d) => { setSound({ vol: Number(d.v) }); interacted = true; play('log', theme(), { force: true }); render(); },
  'snd-test': () => { interacted = true; const seq = ['tap', 'log', 'clear', 'done', 'rankup']; seq.forEach((n, i) => setTimeout(() => play(n, theme(), { force: true }), i * 450)); },
  'backup-copy': () => copyText(JSON.stringify({ app: 'power-couple', v: 8, at: new Date().toISOString(), settings: data.settings, entries: data.entries }), 'Backup copied. Paste it into a note or a file.'),
  'backup-restore': () => openModal({ title: 'Restore a backup', body: '<p class="muted small">Paste a backup. Nothing you have now is changed or removed: whatever is in the backup but missing here is added back.</p><textarea class="input" id="bk-text" rows="6" spellcheck="false"></textarea>',
    actions: [{ label: 'Cancel' }, { label: 'Restore', primary: true, run: () => {
      let b; try { b = JSON.parse(fieldVal('bk-text')); } catch { toast('That isn\'t a backup'); sound('error'); return false; }
      if (!b || b.app !== 'power-couple' || !Array.isArray(b.entries) || !b.settings) { toast('That isn\'t a magis journal backup'); sound('error'); return false; }
      const have = new Set(data.entries.map((e) => e.id));
      const add = b.entries.filter((e) => e && e.id && !have.has(e.id));
      store.addEntries(add);
      // Only fills gaps, so an old backup can't undo newer changes: what's here now always wins.
      const cur = data.settings, bs = b.settings, merged = {};
      const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
      for (const [k, v] of Object.entries(bs)) {
        if (Array.isArray(v)) { const ids = new Set((cur[k] || []).map((x) => x?.id)); merged[k] = [...(cur[k] || []), ...v.filter((x) => x?.id && !ids.has(x.id))]; }
        else if (isObj(v) && isObj(cur[k])) merged[k] = { ...v, ...cur[k] };
        else if (cur[k] == null || cur[k] === '') merged[k] = v;
      }
      store.updateSettings(merged);
      toast(`Restored. ${add.length} entr${add.length === 1 ? 'y' : 'ies'} added back.`);
    } }] }),
  'move-local': async () => {
    const local = localDemoData(prefs.code);
    if (!local?.entries?.length) return toast('Nothing saved on this phone from before');
    const have = new Set(data.entries.map((e) => e.id));
    const add = local.entries.filter((e) => !have.has(e.id));
    await store.addEntries(add);
    store.updateSettings({ names: data.settings.names || {} }); // makes sure the shared settings exist too
    try { localStorage.setItem('pc:moved:' + prefs.code, String(Date.now())); } catch { /* storage off */ }
    toast(`${add.length} old entr${add.length === 1 ? 'y' : 'ies'} moved to the shared space`);
    render();
  },
  'ob-who': (d) => { onboard.me = d.me; onboard.joined = true; finishOnboarding('shared'); },
  'ob-side': (d) => {
    onboard.me = d.me;
    if (backend === 'shared') return finishOnboarding('shared');
    onboard.step = 'space'; renderOnboarding();
  },
  'ob-back': (d) => { onboard.step = d.step; renderOnboarding(); },
  'ob-create': () => finishOnboarding(newCode()),
  'ob-join': () => {
    const code = $app.querySelector('#ob-code').value.trim().toLowerCase().replace(/\s+/g, '');
    if (!/^[a-z0-9]{8,32}$/.test(code)) return toast('That code doesn\'t look right');
    finishOnboarding(code);
  },
};

// Sounds can only start after a tap, so remember the first one.
const firstTouch = () => { interacted = true; };
document.addEventListener('pointerdown', firstTouch, { capture: true, passive: true });
document.addEventListener('keydown', firstTouch, { capture: true });
// Keep text typed into on-page fields (notes, meeting) across re-renders.
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $modal.firstChild) closeModal(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target?.id === 'list-text') { e.preventDefault(); actions['list-add'](); } });
document.addEventListener('input', (e) => { const k = e.target?.dataset?.draft; if (k) drafts[k] = e.target.value; });

// Journal forms: Enter or the + button submits; the text comes from the form's input.
$app.addEventListener('submit', (e) => {
  const f = e.target.closest('form[data-submit]');
  if (!f) return;
  e.preventDefault();
  const inp = f.querySelector('input');
  const fn = actions[f.dataset.submit];
  if (!fn) return;
  const id = inp?.id;
  fn({ ...f.dataset, text: (inp?.value || '').trim() });
  if (inp) { inp.value = ''; inp.blur(); } // the screen only redraws once the field lets go
  setTimeout(() => { if (id) document.getElementById(id)?.focus({ preventScroll: true }); }, 60);
});
$app.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || !$app.contains(el) || el.disabled) return;
  const fn = actions[el.dataset.act];
  if (fn) fn(el.dataset);
});

// Shared data comes from the other phone too: numbers are forced to numbers before they reach the page.
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const numOrNull = (v) => (v == null || v === '' ? null : num(v));
function cleanSettings(st) {
  if (!st) return st;
  const quests = (st.quests || []).filter((q) => q && q.id).map((q) => ({ ...q, pts: num(q.pts, 5), max: num(q.max ?? 1, 1) }));
  const treats = (st.treats || []).filter((t) => t && t.id).map((t) => ({ ...t, price: num(t.price), cap: num(t.cap, 1), rank: num(t.rank), slip: numOrNull(t.slip), ...(t.weekend != null ? { weekend: num(t.weekend, num(t.price)) } : {}) }));
  const tasks = {}; for (const [k, t] of Object.entries(st.tasks || {})) if (t && typeof t === 'object') tasks[k] = { ...t, title: String(t.title || ''), pts: num(t.pts, 5), repeat: num(t.repeat), amount: t.amount ? num(t.amount) : null, done: t.done ? num(t.done) : null };
  const goals = {}; for (const [k, g] of Object.entries(st.goals || {})) if (g && typeof g === 'object') goals[k] = { ...g, title: String(g.title || ''), target: num(g.target, 1) };
  const list = {}; for (const [k, i] of Object.entries(st.list || {})) if (i && typeof i === 'object') list[k] = { ...i, text: String(i.text || '') };
  const listRecent = {}; for (const [k, r] of Object.entries(st.listRecent || {})) if (r && typeof r === 'object') listRecent[k] = { text: String(r.text || ''), ts: num(r.ts), n: num(r.n, 1) };
  const meals = {}; for (const [k, m] of Object.entries(st.meals || {})) if (m && typeof m === 'object' && /^\d{4}-\d\d-\d\d$/.test(k)) meals[k] = { ...m, text: String(m.text || '') };
  return { ...st, meetDay: st.meetDay == null || st.meetDay === '' ? null : Math.min(6, Math.max(0, num(st.meetDay))), quests, treats, tasks, goals, list, listRecent, meals, currency: String(st.currency || '₺').slice(0, 4) };
}

// ================= boot =================
async function connect() {
  $app.innerHTML = '<div class="loading">Loading…</div>';
  try {
    store = await createStore(prefs.code);
  } catch (err) {
    console.error(err);
    store = null;
    $app.innerHTML = `<div class="onboard"><h1 class="ob-title">Can't connect</h1><p class="muted">Check your internet connection.</p><p class="muted small">${esc(err.message || err)}</p><button class="btn primary wide" onclick="location.reload()">Try again</button></div>`;
    return;
  }
  const up = migrateSettings(store.settings);
  if (up) store.updateSettings(up);
  // Remember when this phone last opened the app, to show what the partner did since.
  try { const k = `pc:seen:${prefs.code}:${prefs.me}`; seenSince = Number(localStorage.getItem(k)) || 0; localStorage.setItem(k, String(Date.now())); } catch { seenSince = 0; }
  let lastErr = null, waited = false;
  // Give the entries up to 4 s to arrive before showing a screen full of zeros.
  setTimeout(() => { waited = true; if (data && data.loaded === false) render(); }, 4000);
  store.subscribe((s) => {
    data = { ...s, settings: cleanSettings(s.settings) };
    if (s.loaded === false && !waited) return;
    if (s.writeError && s.writeError !== lastErr) { lastErr = s.writeError; sound('error'); const code = s.writeError?.code;
      toast(code === 'offline' ? 'Not saved: you\'re offline. Try again when you\'re back online.' : code === 'invalid_argument' ? 'That change didn\'t save. This page may be shared with you as view-only: ask for Contributor or Editor access.'
        : code === 'quota_exceeded' ? 'That change didn\'t save: the shared space is full. Clear done items and old entries, then try again.'
        : 'That change didn\'t save. Check your connection and try again.'); }
    render();
  });
}

const join = location.hash.match(/join=([a-z0-9]{8,32})/i);
// The home screen widget opens #water: land on the check-in page with the water card in view.
if (location.hash === '#water') setTimeout(() => { tab = 'check'; if (store) render(); document.getElementById('water')?.scrollIntoView({ block: 'center' }); }, 1200);
if (join) onboard.joinCode = join[1].toLowerCase();
(async () => {
  $app.innerHTML = '<div class="loading">Loading…</div>';
  backend = await backendKind();
  if (prefs.code && prefs.me) connect(); else renderOnboarding();
})();

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
