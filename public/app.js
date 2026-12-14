import { createStore, newCode, uid, migrateSettings } from './store.js';
import {
  dayKey, parseDay, addDays, fmtMin, signed, other, DAY_NAMES,
  RANKS, questMult, qmax, CAT, screenAllowance, checkinPoints, compute as computeAll, CHAMP_BONUS,
} from './logic.js';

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
let currentCat = 'body';
let reviewWeek = null;
let pendingRender = false;
const onboard = { step: 'side', me: null, myName: '', partnerName: '', joinCode: '' };
const theme = () => document.body.dataset.theme;
const isD = () => theme() === 'd';
const today = () => dayKey(Date.now());
const compute = () => computeAll(data.settings, data.entries, prefs.me);
const nameOf = (p) => (data.settings.names?.[p] || (p === prefs.me ? 'You' : 'Partner'));
const myQuests = () => (data.settings.quests || []).filter((q) => q.for === 'both' || q.for === prefs.me || !q.for);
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
  return { used, price, locked, capped, notToday, poor, slip, canPlan: !locked && !poor };
}

// ================= rendering =================
function render() {
  const a = document.activeElement;
  if (a && a !== document.body && $app.contains(a) && a.matches('input, textarea, select')) { pendingRender = true; return; }
  pendingRender = false;
  document.body.dataset.theme = prefs.theme || (prefs.me === 'p2' ? 'd' : 'e1');
  if (!data) return;
  const c = compute();
  const views = { home: isD() ? homeD : homeE1, cat: screenCategory, slips: screenSlips, badges: screenBadges, ranks: screenRanks, check: screenCheck, shop: screenShop, week: screenWeek, settings: screenSettings, rules: screenRules };
  $app.innerHTML = (views[tab] || views.home)(c) + nav();
  afterRender(c);
}
document.addEventListener('focusout', () => setTimeout(() => { if (pendingRender) render(); }, 0));

function afterRender(c) {
  const my = c.P[c.me];
  // App icon badge: 1 if today's check-in isn't done yet.
  try { if ('setAppBadge' in navigator) (my.checkinToday ? navigator.clearAppBadge() : navigator.setAppBadge(1)).catch(() => {}); } catch { /* unsupported */ }
  // "Achievement unlocked" toasts, once per badge per phone
  try {
    const key = `pc:badges4:${prefs.code}:${prefs.me}`;
    const got = my.badges.filter((b) => b.got).map((b) => b.id);
    const stored = localStorage.getItem(key);
    if (stored === null) { localStorage.setItem(key, JSON.stringify(got)); return; }
    const seen = new Set(JSON.parse(stored));
    const fresh = my.badges.filter((b) => b.got && !seen.has(b.id));
    if (fresh.length) {
      localStorage.setItem(key, JSON.stringify(got));
      setTimeout(() => toast(`Achievement unlocked: ${fresh[0].name} (+${fresh[0].xp} XP)`), 600);
      notifyPartner(`${nameOf(prefs.me)} unlocked "${fresh[0].name}"`);
    }
  } catch { /* storage unavailable */ }
}

function nav() {
  const L = isD()
    ? { home: 'Counter', check: 'Check-up', shop: 'Shelf', week: 'Ledger' }
    : { home: 'ARC', check: 'CHECK-IN', shop: 'SHOP', week: 'WEEK' };
  return `<nav class="nav"><div class="nav-inner">${Object.entries(L).map(([k, v]) =>
    `<button class="nav-btn${tab === k || (['cat', 'slips', 'badges', 'ranks'].includes(tab) && k === 'home') ? ' on' : ''}" data-act="tab" data-tab="${k}" aria-current="${tab === k ? 'page' : 'false'}">${v}</button>`).join('')}</div></nav>`;
}
const gear = () => `<button class="icon-btn" data-act="tab" data-tab="settings" aria-label="Settings"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg></button>`;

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
  slips: '<path d="M12 3l9.5 17h-19z"/><path d="M12 10v4"/><path d="M12 17.5v.01"/>',
  rank: '<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  badges: '<path d="M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8 6.6 19.7l1.1-6.1L3.2 9.4l6.1-.8z"/>',
  other: '<circle cx="12" cy="12" r="8"/>',
};
const catIcon = (k, size = 28) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${CAT_ICONS[k] || CAT_ICONS.other}</svg>`;
function catGroups() {
  const groups = {};
  for (const q of myQuests()) { const k = q.cat === 'life' ? 'home' : (q.cat || 'other'); (groups[k] ||= []).push(q); }
  return ['body', 'mind', 'care', 'home', 'other'].filter((k) => groups[k]).map((k) => [k, groups[k]]);
}
function catTiles(c) {
  const my = c.P[c.me];
  const h1 = isD() ? 'TODAY\'S DOSES' : '今日の修行 · QUESTS';
  const h2 = isD() ? 'SIDE EFFECTS & HONOURS' : '反省と栄光 · SLIPS & BADGES';
  return `<div class="sec-title"><span>${h1}</span></div><section class="cat-tiles four">${catGroups().map(([k, qs]) => {
    const done = qs.filter((q) => (my.todayCounts[q.id] || 0) >= Math.min(qmax(q), 1e9) || (qmax(q) === Infinity && my.todayCounts[q.id])).length;
    return `<button class="cat-tile${done === qs.length ? ' all' : ''}" data-act="open-cat" data-v="${k}">${catIcon(k)}<b>${CAT[k]}</b><small>${done}/${qs.length} today</small></button>`;
  }).join('')}</section>
  <div class="sec-title"><span>${h2}</span></div>
  <section class="cat-tiles two">
  <button class="cat-tile slips-tile" data-act="tab" data-tab="slips">${catIcon('slips')}<b>Slips</b><small>${my.todaySlips ? `${my.todaySlips} today` : 'none today'}</small></button>
  <button class="cat-tile" data-act="tab" data-tab="badges">${catIcon('badges')}<b>Badges</b><small>${my.badges.filter((b) => b.got).length}/${my.badges.length}</small></button>
  </section>`;
}
function questList(c, qs) {
  const my = c.P[c.me], mult = questMult(my.rank);
  if (isD()) return `<div class="doses">${qs.map((q) => {
    const n = my.todayCounts[q.id] || 0, max = qmax(q), full = n >= max;
    const count = max === Infinity ? (n ? ` ×${n}` : '') : max > 1 ? ` ${n}/${max}` : '';
    return `<button class="dose${n ? ' taken' : ''}" data-act="log" data-id="${esc(q.id)}">${pill(q, full || (max === Infinity && n))}<span class="dose-name">${esc(q.label)}</span><span class="dose-pts">${full ? '✓' : `+${Math.round(q.pts * mult)}${count}`}</span></button>`;
  }).join('')}</div>`;
  return `<div class="mgrid">${qs.map((q) => {
    const n = my.todayCounts[q.id] || 0, max = qmax(q), full = n >= max;
    const count = max === Infinity ? (n ? ` · ×${n} today` : ' · no limit') : max > 1 ? ` · ${n}/${max}` : '';
    return `<button class="mp${full ? ' full' : ''}" data-act="log" data-id="${esc(q.id)}"><span class="mp-name">${esc(q.label)}</span><span class="mp-pts">+${Math.round(q.pts * mult)}${count}</span>${full ? '<span class="stamp">CLEAR!</span>' : ''}</button>`;
  }).join('')}</div>`;
}
function screenCategory(c) {
  const g = catGroups().find(([k]) => k === currentCat) || catGroups()[0];
  if (!g) return '<p class="muted">No quests yet.</p>';
  const [k, qs] = g, my = c.P[c.me];
  const earned = qs.reduce((a, q) => a + (my.todayCounts[q.id] || 0) * Math.round(q.pts * questMult(my.rank)), 0);
  return `<div class="cat-head"><button class="icon-btn" data-act="tab" data-tab="home" aria-label="Back">${'<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>'}</button><span class="cat-badge">${catIcon(k, 30)}</span><div><h2 class="screen-title">${isD() ? CAT[k] : CAT[k].toUpperCase()}</h2><span class="muted small">+${earned} today from ${CAT[k].toLowerCase()}</span></div></div>
  ${questList(c, qs)}
  <div class="cat-switch">${catGroups().filter(([x]) => x !== k).map(([x]) => `<button class="link" data-act="open-cat" data-v="${x}">${CAT[x]} →</button>`).join('')}</div>`;
}

const delta = (p) => `<span class="delta">${p.todayGain ? `<i class="g">+${p.todayGain}</i>` : ''}${p.todayLoss ? `<i class="r">−${p.todayLoss}</i>` : ''}${!p.todayGain && !p.todayLoss ? '<i class="z">±0 today</i>' : ''}</span>`;

// ----- E1: Training Arc (dark manga) -----
function homeE1(c) {
  const my = c.P[c.me], th = c.P[c.them];
  const diff = my.week - th.week;
  const bubble = diff < 0 ? `${-diff} behind. Not done yet!` : diff > 0 ? `${diff} ahead. Keep the pressure on!` : 'Dead even. Your move.';
  return `
  <header class="e1-head">
    <div><span class="kicker">修行編 · CHAPTER ${c.chapter}</span><h1>TRAINING ARC</h1></div>
    <div class="head-right">${gear()}</div>
  </header>
  <section class="rival" aria-label="This week's score">
    <div class="rv-left"></div><div class="rv-right"></div>
    <div class="rv-me"><span>${esc(nameOf(c.me)).toUpperCase()}</span><b>${my.week}</b>${delta(my)}</div>
    <div class="bubble">${esc(bubble)}</div>
    <div class="rv-them"><span>${esc(nameOf(c.them)).toUpperCase()} · ${RANKS[th.rank].r}</span><b>${th.week}</b>${delta(th)}</div>
    <span class="sfx" aria-hidden="true">ゴゴゴ</span><span class="vs">VS</span>
    
  </section>
  ${rankBlock(c)}
  ${catTiles(c)}`;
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
      <div><span class="rx-k">${esc(nameOf(c.me)).toUpperCase()}</span><b class="rx-n accent">${my.week}</b>${delta(my)}</div>
      <div><span class="rx-k">${esc(nameOf(c.them)).toUpperCase()} · ${esc(RANKS[th.rank].r)}</span><b class="rx-n">${th.week}</b>${delta(th)}</div>
    </div>
  </section>
  ${rankBlock(c, 'd-meter')}
  ${catTiles(c)}`;
}
const PILL_COLS = ['#C9737F', '#8FA98A', '#9C8FC4', '#E0BE62', '#86A9C9', '#C98A5E', '#7FB8A6', '#D49AB8'];
const hashId = (id) => [...String(id)].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);
function pill(q, taken) {
  const h = hashId(q.id), col = PILL_COLS[h % PILL_COLS.length], shape = (h >> 3) % 6;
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
  return `<h2 class="screen-title">${isD() ? 'Check-up' : 'CHECK-IN'}</h2>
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
  </div>`;
}

// ----- Shop / Shelf -----
function treatTile(t, c, mode) {
  const st = treatState(t, c), my = c.P[c.me];
  if (mode === 'slip') return `<button class="tile slip" data-act="slip" data-id="${esc(t.id)}"><b>${esc(t.label)}</b><span class="tile-pts minus">−${st.slip}</span><small>${st.used}/${t.cap} this week${st.capped ? ' · ×2' : ''}</small></button>`;
  const why = st.locked ? `Rank ${RANKS[t.rank].r}` : st.poor ? `${st.price - my.bal} more` : st.used ? `${st.used}× this week` : 'Tap to plan';
  return `<button class="tile${st.canPlan ? '' : ' locked'}" data-act="plan" data-id="${esc(t.id)}"><b>${esc(t.label)}</b><span class="tile-pts">${st.price}</span><small>${why}</small></button>`;
}
function screenShop(c) {
  const my = c.P[c.me];
  const groups = { food: 'Food', drinks: 'Drinks', fun: 'Downtime', unlock: 'Rank unlocks' };
  const html = Object.entries(groups).map(([g, title]) => {
    const ts = (data.settings.treats || []).filter((t) => (t.group || 'fun') === g);
    return ts.length ? `<div class="sec-title"><span>${title.toUpperCase()}</span></div><div class="tiles">${ts.map((t) => treatTile(t, c)).join('')}</div>` : '';
  }).join('');
  return `<h2 class="screen-title">${isD() ? 'The Shelf' : 'SHOP'}</h2>
  <p class="muted">You have <b>${my.bal}</b> pts. ${c.weekend ? 'Weekend prices are on.' : 'Cheaper on weekends.'}</p>
  ${html}`;
}
const backHead = (icon, title, sub) => `<div class="cat-head"><button class="icon-btn" data-act="tab" data-tab="home" aria-label="Back"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button><span class="cat-badge">${catIcon(icon, 30)}</span><div><h2 class="screen-title">${title}</h2><span class="muted small">${sub}</span></div></div>`;
function screenSlips(c) {
  const my = c.P[c.me];
  const ts = (data.settings.treats || []).filter((t) => t.slip);
  return `${backHead('slips', isD() ? 'Slips' : 'SLIPS', my.todayLoss ? `−${my.todayLoss} today` : 'Be honest. Planning it in the shop first is half the price.')}
  <div class="tiles">${ts.map((t) => treatTile(t, c, 'slip')).join('')}</div>
  <p class="muted small">Over the weekly limit, a slip counts double.</p>`;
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
};
const TIER = (xp) => (xp >= 50 ? 'gold' : xp >= 30 ? 'silver' : 'bronze');
const TIER_COL = { e1: { bronze: '#E09A5B', silver: '#BFD3E6', gold: '#FFD36E' }, d: { bronze: '#A0623A', silver: '#77738A', gold: '#A8842C' } };
const SEAL = (() => { // scalloped wax-seal outline
  let d = ''; const n = 18;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2, r = i % 2 ? 27 : 30;
    d += `${i ? 'L' : 'M'}${(32 + r * Math.cos(a)).toFixed(1)} ${(32 + r * Math.sin(a)).toFixed(1)}`;
  }
  return d + 'Z';
})();
function medal(b) {
  const col = TIER_COL[isD() ? 'd' : 'e1'][TIER(b.xp)];
  const icon = BADGE_ICONS[b.icon] || BADGE_ICONS.spark;
  const ink = b.got ? (isD() ? '#FFFFFF' : '#0D1117') : 'var(--muted)';
  const shape = isD()
    ? `<path d="${SEAL}" fill="${b.got ? col : 'none'}" stroke="${b.got ? col : 'var(--muted)'}" stroke-width="2"${b.got ? '' : ' stroke-dasharray="3 3"'}/>${b.got ? '<circle cx="32" cy="32" r="20" fill="none" stroke="rgba(255,255,255,0.45)" stroke-width="1.5"/>' : ''}`
    : `<polygon points="32,3 57,17.5 57,46.5 32,61 7,46.5 7,17.5" fill="${b.got ? col : 'none'}" stroke="${b.got ? col : 'var(--muted)'}" stroke-width="2.5"${b.got ? '' : ' stroke-dasharray="4 3"'}/>${b.got ? '<polygon points="32,10 51,21 51,43 32,54 13,43 13,21" fill="none" stroke="rgba(13,17,23,0.35)" stroke-width="1.5"/>' : ''}`;
  return `<svg class="medal${b.got ? ' got' : ''}" viewBox="0 0 64 64" width="68" height="68" aria-hidden="true">${shape}<g transform="translate(18 18) scale(1.1667)" fill="none" stroke="${ink}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${icon}</g></svg>`;
}
function screenBadges(c) {
  const my = c.P[c.me], th = c.P[c.them];
  const list = [...my.badges].sort((a, b) => (b.got - a.got) || (b.cur / b.goal - a.cur / a.goal));
  const got = my.badges.filter((b) => b.got);
  const xp = got.reduce((a, b) => a + b.xp, 0);
  return `${backHead('badges', isD() ? 'Badges' : 'BADGES', `${esc(nameOf(c.them))} has ${th.badges.filter((b) => b.got).length}`)}
  <div class="bd-sum"><div><b>${got.length}</b><span>of ${my.badges.length} unlocked</span></div><div><b>+${xp}</b><span>XP from badges</span></div></div>
  <div class="bd-grid">${list.map((b) => `<div class="bd${b.got ? ' got' : ''} tier-${TIER(b.xp)}">
    ${medal(b)}
    <b class="bd-name">${esc(b.name)}</b>
    <small class="bd-desc">${esc(b.desc)}</small>
    ${b.got ? `<span class="bd-xp">+${b.xp} XP</span>` : `<div class="bd-prog"><div class="bar"><i style="width:${Math.round((b.cur / b.goal) * 100)}%"></i></div><small>${b.cur}/${b.goal}</small></div>`}
  </div>`).join('')}</div>`;
}
function screenRanks(c) {
  const my = c.P[c.me];
  return `${backHead('rank', isD() ? 'Titles' : 'RANKS', `${Math.max(0, my.xp)} XP`)}
  <div class="list">${RANKS.map((r, i) => {
    const reached = my.rank >= i, current = my.rank === i;
    return `<div class="rank-row${reached ? ' reached' : ' locked'}${current ? ' current' : ''}"><span class="rank-big">${reached ? r.r : '?'}</span><span class="rank-txt"><b>${reached ? esc(rankName(i)) : '? ? ?'}${current ? ' · you' : ''}</b><small>${reached ? esc(r.perk) : 'Hidden until you reach it'}</small></span><span class="pts">${r.min}</span></div>`;
  }).join('')}</div>
  <p class="muted small">XP = everything you've earned minus slips. Planned treats don't cost XP.</p>`;
}

// ----- WEEK / Ledger: review, badges, history -----
function screenWeek(c) {
  if (!['review', 'history'].includes(weekSub)) weekSub = 'review';
  const subs = { review: isD() ? 'Review' : 'REVIEW', history: isD() ? 'History' : 'LOG' };
  const body = { review: weekReview, history: weekHistory }[weekSub](c);
  return `<div class="title-row"><h2 class="screen-title">${isD() ? 'The Ledger' : 'WEEK'}</h2>${gear()}</div>
  <div class="subtabs two">${Object.entries(subs).map(([k, v]) => `<button class="sub${weekSub === k ? ' on' : ''}" data-act="sub" data-v="${k}">${v}</button>`).join('')}</div>
  ${body}`;
}
function weekReview(c) {
  const lastWk = addDays(c.thisWeek, -7);
  const wk = reviewWeek && c.weeks.includes(reviewWeek) ? reviewWeek : (parseDay(c.today).getDay() === 1 && c.weeks.includes(lastWk) ? lastWk : c.thisWeek);
  const recent = c.weeks.slice(-4);
  const label = (k) => (k === c.thisWeek ? 'This week' : k === lastWk ? 'Last week' : parseDay(k).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }));
  const res = c.results.find((r) => r.wk === wk);
  const qLabel = Object.fromEntries((data.settings.quests || []).map((q) => [q.id, q.label]));
  const col = (who) => {
    const p = c.P[who], w = p.weekStat[wk];
    if (!w) return '';
    const total = Object.values(w.quests).reduce((a, b) => a + b, 0);
    const top = Object.entries(w.quests).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const avgScreen = w.screenN ? Math.round(w.screenSum / w.screenN) : null;
    const avgSleep = w.sleepN ? (w.sleepSum / w.sleepN).toFixed(1) : null;
    const slipNames = w.slips.map((id) => data.settings.treats.find((t) => t.id === id)?.label || id);
    return `<div class="card rv-col"><b>${esc(nameOf(who))}</b><span class="big">${p.weekly[wk] || 0}</span>
      <span>${total} quests done</span>
      ${top.map(([id, n]) => `<span class="muted">${esc(qLabel[id] || id)} ×${n}</span>`).join('')}
      <span>Check-ins ${w.checkins}/7</span>
      <span>Screen ${avgScreen != null ? fmtMin(avgScreen) + ' avg' : '–'}</span>
      <span>Sleep ${avgSleep != null ? avgSleep + 'h avg' : '–'}</span>
      <span class="${slipNames.length ? 'minus' : 'plus'}">${slipNames.length ? `Slips: ${esc(slipNames.join(', '))}` : 'No slips'}</span></div>`;
  };
  const me = c.P[c.me].weekStat[wk];
  const maxPts = Math.max(30, ...(me?.days || []).map((d) => Math.abs(d.pts)));
  const chart = me ? `<div class="card"><h3 class="sub-title">Your points per day</h3><div class="daychart">${me.days.map((d, i) => `<div class="dc-col"><span class="dc-v">${d.pts || ''}</span><div class="dc-bars"><i class="dc-a${d.pts < 0 ? ' neg' : ''}" style="height:${Math.min(100, (Math.abs(d.pts) / maxPts) * 100)}%"></i></div><span>${DAY_NAMES[i][0]}</span></div>`).join('')}</div></div>` : '';
  return `<div class="seg wrap">${recent.map((k) => `<button class="btn small${k === wk ? ' primary' : ''}" data-act="review-week" data-v="${k}">${label(k)}</button>`).join('')}</div>
  <div class="card"><span class="kicker">${res ? 'RESULT' : 'IN PROGRESS'}</span><p class="line-text small">${res ? (res.champ ? `${esc(nameOf(res.champ))} won the week (+${CHAMP_BONUS}).` : 'A tie.') : `The week ends Sunday night. The winner gets +${CHAMP_BONUS}.`}</p></div>
  <div class="rv-grid">${col(c.me)}${col(c.them)}</div>
  ${chart}
  ${notes(c, wk)}`;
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
  if (!out.length) out.push('Strong week. Same again.');
  return `<div class="card"><h3 class="sub-title">${isD() ? 'Pharmacist\'s notes' : 'SENSEI\'S NOTES'}</h3>${out.map((t) => `<div class="sugg"><span>${esc(t)}</span></div>`).join('')}</div>`;
}
function weekHistory(c) {
  const resetAt = Number(data.settings.resetAt) || 0;
  const shown = data.entries.filter((e) => ['earn', 'checkin', 'spend', 'slip'].includes(e.kind) && (e.ts || 0) >= resetAt).slice(0, 400);
  const groups = new Map();
  for (const e of shown) { const k = e.day || dayKey(e.ts); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(e); }
  const t0 = c.today, yest = addDays(t0, -1);
  const label = (k) => (k === t0 ? 'Today' : k === yest ? 'Yesterday' : parseDay(k).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }));
  const tagOf = (e) => ({ earn: e.auto ? 'auto' : 'quest', checkin: 'check-in', spend: 'planned', slip: 'slip' }[e.kind] || '');
  const list = [...groups.entries()].map(([k, es]) => `<h3 class="day">${label(k)}</h3>` + es.map((e) => {
    const mine = e.who === c.me;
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
];
function screenRules() {
  const rules = [
    ['Quests', 'Tap a quest when it\'s done. Each one has a daily limit (brushing teeth counts twice a day, most others once). Around 7,000 steps a day is where most of the health benefit shows up, and the WHO recommends regular exercise plus strength training on 2+ days a week.'],
    ['The morning check-in', 'Screen time under your allowance earns up to +10, and every 10 minutes over costs −2 (max −40). Sleep 7–9h +5. Phone out of bed +5 (each hour of screens in bed was linked to 24 minutes less sleep). Bed at your usual time +5 (regular sleep timing predicted lower mortality better than sleep length). The allowance gets stricter as your rank rises.'],
    ['Treats: plan them, don\'t slip', 'A treat planned in the shop costs about half of what it costs as an unplanned slip. Planned breaks kept people more motivated than rigid rules did. Every treat has a weekly limit, and slips past it cost double. Weekends are cheaper.'],
    ['Why sugar, takeout and drinks cost what they cost', 'The WHO says to keep free sugars around 25 g a day; one soda can be 40 g. Fast food and ultra-processed food were linked to 32 health harms in a 10-million-person review. For alcohol the WHO says no amount is safe, so drinks can only be planned Friday to Sunday.'],
    ['Versus', `Your weekly score resets every Monday. Whoever has more at the end of the week gets +${CHAMP_BONUS}. Friendly competition was the setup that worked best in the STEP UP trial, and people are more likely to stick with a habit when their partner does it too.`],
    ['Ranks & achievements', 'XP is everything earned minus slips (planned treats don\'t cost XP). Ranks raise your quest points and unlock bigger treats. Achievements pay XP once.'],
  ];
  const ranks = RANKS.map((r, i) => `<div class="item static"><span class="item-main">${r.r} · ${esc(rankName(i))}<small>${esc(r.perk)}</small></span><span class="pts">${r.min}</span></div>`).join('');
  return `<div class="title-row"><h2 class="screen-title">${isD() ? 'The Formulary' : 'RULEBOOK'}</h2>${gear()}</div>
  ${rules.map(([t, b]) => `<div class="card"><h3 class="sub-title">${t}</h3><p class="rule">${b}</p></div>`).join('')}
  <h3 class="sub-title">Ranks</h3><div class="list">${ranks}</div>
  <h3 class="sub-title">Sources</h3>
  <ul class="sources">${SOURCES.map(([t, u]) => `<li><a href="${u}" target="_blank" rel="noopener">${esc(t)}</a></li>`).join('')}</ul>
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
  return `<h2 class="screen-title">${isD() ? 'Settings' : 'SETUP'}</h2>
  <div class="card">
    <h3 class="sub-title">Add a quest</h3>
    <input class="input" id="nq-label" maxlength="40" placeholder="e.g. Take vitamins" aria-label="Quest name">
    <span class="field-l">Points</span>
    <div class="chips">${[3, 5, 10, 15, 20].map((n) => chip('pts', n, `+${n}`)).join('')}</div>
    <span class="field-l">For</span>
    <div class="chips">${chip('for', 'both', 'Both of us')}${chip('for', prefs.me, 'Just me')}${chip('for', other(prefs.me), `Just ${esc(nameOf(other(prefs.me)))}`)}</div>
    <span class="field-l">Group</span>
    <div class="chips">${['body', 'mind', 'care', 'home'].map((k) => chip('cat', k, CAT[k])).join('')}</div>
    <button class="btn primary wide" data-act="nq-add">Add quest</button>
    ${custom.length ? `<div class="list">${custom.map((q) => `<div class="item static"><span class="item-main">${esc(q.label)}<small>+${q.pts} · ${q.for === 'both' ? 'both' : esc(nameOf(q.for))}</small></span><button class="x" data-act="nq-del" data-id="${esc(q.id)}" aria-label="Remove ${esc(q.label)}">×</button></div>`).join('')}</div>` : ''}
  </div>
  <div class="card">
    <h3 class="sub-title">Notifications</h3>
    <p class="muted small">10:00 check-in reminder, 21:00 nudge if you haven't logged anything, Sunday 19:00 review, and an alert when ${esc(nameOf(other(prefs.me)))} logs something. Only works in the app opened from the home screen icon.</p>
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
  </div>
  <div class="card">
    <h3 class="sub-title">This phone</h3>
    <div class="seg">
      <button class="btn${theme() === 'e1' ? ' primary' : ''}" data-act="theme" data-theme="e1">Training Arc look</button>
      <button class="btn${theme() === 'd' ? ' primary' : ''}" data-act="theme" data-theme="d">Apothecary look</button>
    </div>
    ${synced ? '' : `<button class="btn" data-act="switch-side">Switch to ${esc(nameOf(other(prefs.me)))}'s side (demo only)</button>`}
    <button class="link" data-act="tab" data-tab="rules">How the points work →</button>
  </div>
  <div class="card">
    <h3 class="sub-title">Pairing</h3>
    <p class="code">${esc(prefs.code)}</p>
    <button class="btn" data-act="copy" data-v="${esc(prefs.code)}">Copy pairing code</button>
    <button class="btn danger" data-act="reset">Log out this phone</button>
  </div>`;
}

// ================= onboarding =================
function renderOnboarding() {
  document.body.dataset.theme = onboard.me === 'p2' ? 'd' : 'e1';
  const synced = !!window.FIREBASE_CONFIG;
  let body = '';
  if (onboard.step === 'side') {
    body = `<h1 class="ob-title">Power Couple</h1>
      <p class="muted">Tap quests to earn points, spend them on treats. Who's holding this phone?</p>
      <button class="ob-card e1card" data-act="ob-side" data-me="p1"><b>Player 1</b><span>Training Arc look · dark manga</span></button>
      <button class="ob-card dcard" data-act="ob-side" data-me="p2"><b>Player 2</b><span>The Apothecary look · vintage pharmacy</span></button>`;
  } else if (onboard.step === 'names') {
    body = `<h1 class="ob-title">Names</h1>
      <label class="field"><span>Your name</span><input class="input" id="ob-my" value="${esc(onboard.myName)}" maxlength="24" autocomplete="given-name"></label>
      <label class="field"><span>Your partner's name</span><input class="input" id="ob-partner" value="${esc(onboard.partnerName)}" maxlength="24"></label>
      <button class="btn primary wide" data-act="ob-names">Next</button>
      <button class="link" data-act="ob-back" data-step="side">← Back</button>`;
  } else {
    body = `<h1 class="ob-title">Your shared space</h1>
      <p class="muted">${synced ? 'One of you creates the space, the other joins with its pairing code.' : 'Demo mode: data stays on this phone.'}</p>
      <button class="btn primary wide" data-act="ob-create">Create a new space</button>
      <div class="or">or join your partner's</div>
      <input class="input" id="ob-code" placeholder="Pairing code" value="${esc(onboard.joinCode)}" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="Pairing code">
      <button class="btn wide" data-act="ob-join">Join with code</button>
      <button class="link" data-act="ob-back" data-step="names">← Back</button>`;
  }
  $app.innerHTML = `<div class="onboard">${body}</div>`;
}
async function finishOnboarding(code) {
  prefs = { me: onboard.me, code, theme: onboard.me === 'p2' ? 'd' : 'e1' };
  savePrefs();
  await connect();
  if (!store) return;
  const names = { ...(store.settings.names || {}) };
  if (onboard.myName) names[prefs.me] = onboard.myName;
  if (onboard.partnerName && !names[other(prefs.me)]) names[other(prefs.me)] = onboard.partnerName;
  store.updateSettings({ names });
}

// ================= modal & toast =================
function openModal({ title, body = '', actions = [] }) {
  $modal.innerHTML = `<div class="modal-bg" data-act="modal-close"></div>
    <div class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <h3>${esc(title)}</h3><div class="modal-body">${body}</div>
      <div class="modal-actions">${actions.map((a, i) => `<button class="btn${a.primary ? ' primary' : ''}${a.danger ? ' danger' : ''}" data-mact="${i}">${esc(a.label)}</button>`).join('')}</div>
    </div>`;
  $modal.onclick = (e) => {
    if (e.target.closest('[data-act="modal-close"]')) return closeModal();
    const b = e.target.closest('[data-mact]'); if (!b) return;
    const a = actions[Number(b.dataset.mact)];
    if (!a.run || a.run() !== false) closeModal();
  };
  const f = $modal.querySelector('textarea, input');
  if (f) setTimeout(() => f.focus(), 50);
}
function closeModal() { $modal.innerHTML = ''; $modal.onclick = null; if (pendingRender) render(); }
let toastTimer = null;
function toast(msg, undo) {
  $toast.innerHTML = `<div class="toast" role="status"><span>${esc(msg)}</span>${undo ? '<button class="btn small" data-undo>Undo</button>' : ''}</div>`;
  const b = $toast.querySelector('[data-undo]');
  if (b) b.onclick = () => { undo(); $toast.innerHTML = ''; };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $toast.innerHTML = ''; }, 4000);
}

// ================= server calls =================
function notifyPartner(body) {
  if (data?.mode !== 'synced') return;
  fetch('/.netlify/functions/notify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: prefs.code, who: prefs.me, title: 'Power Couple', body }) }).catch(() => {});
}
function widgetScript() {
  return `// Power Couple widget for Scriptable
const URL = "${location.origin}/.netlify/functions/summary?code=${prefs.code}&who=${prefs.me}";
const d = await new Request(URL).loadJSON();
const w = new ListWidget();
w.backgroundColor = new Color("${isD() ? '#F6EEE9' : '#0D1117'}");
const ink = new Color("${isD() ? '#3B2A2E' : '#E6EEF7'}"), acc = new Color("${isD() ? '#A2475E' : '#7FD4FF'}");
const t = w.addText(d.title); t.font = Font.boldSystemFont(12); t.textColor = acc;
w.addSpacer(6);
const s = w.addText(d.me.week + "  vs  " + d.them.week); s.font = Font.boldSystemFont(22); s.textColor = ink;
const n = w.addText(d.me.name + " · " + d.them.name); n.font = Font.systemFont(11); n.textColor = ink;
w.addSpacer(6);
const b = w.addText("Rank " + d.me.rank + " · " + d.me.balance + " pts · today " + d.me.today); b.font = Font.systemFont(11); b.textColor = ink;
if (!d.me.checkin) { const c = w.addText("○ Check-in not done"); c.font = Font.systemFont(11); c.textColor = acc; }
w.url = "${location.origin}";
Script.setWidget(w); Script.complete();`;
}
async function copyText(text, okMsg) {
  try { await navigator.clipboard.writeText(text); toast(okMsg); }
  catch { openModal({ title: 'Copy this', body: `<textarea class="input" rows="8" readonly>${esc(text)}</textarea>`, actions: [{ label: 'Done', primary: true }] }); }
}

// ================= actions =================
async function addEntry(e, msg, alert) {
  const id = await store.addEntry({ who: prefs.me, ts: Date.now(), day: today(), ...e });
  if (navigator.vibrate) navigator.vibrate(15);
  toast(msg, () => store.removeEntry(id));
  if (alert) notifyPartner(alert);
  return id;
}

const actions = {
  tab: (d) => { tab = d.tab; render(); window.scrollTo(0, 0); },
  sub: (d) => { weekSub = d.v; render(); },
  'open-cat': (d) => { currentCat = d.v; tab = 'cat'; render(); window.scrollTo(0, 0); },
  'review-week': (d) => { reviewWeek = d.v; render(); },
  log: (d) => {
    const q = (data.settings.quests || []).find((x) => x.id === d.id); if (!q) return;
    const c = compute(), my = c.P[c.me];
    if ((my.todayCounts[q.id] || 0) >= qmax(q)) return toast('Already done today');
    const pts = Math.round(q.pts * questMult(my.rank));
    addEntry({ kind: 'earn', questId: q.id, cat: q.cat, label: q.label, pts }, `+${pts} · ${q.label}`, `${nameOf(prefs.me)}: ${q.label} (+${pts})`);
  },
  'ci-set': (d) => { ci = { ...ci, [d.f]: Number(d.v) }; render(); },
  'ci-toggle': (d) => { ci = { ...ci, [d.f]: !ci[d.f] }; render(); },
  'ci-redo': () => {
    const ex = compute().P[prefs.me].checkinToday;
    if (ex) { ci = { screenMin: ex.screenMin, sleepH: ex.sleepH, phoneOut: !!ex.phoneOut, onTime: !!ex.onTime }; store.removeEntry(ex.id); }
  },
  'save-checkin': (d) => {
    if (ci.screenMin == null) return toast('Pick yesterday\'s screen time');
    if (ci.sleepH == null) return toast('Pick how many hours you slept');
    const allow = Number(d.allow);
    const r = checkinPoints(ci, allow);
    addEntry({ kind: 'checkin', label: `Check-in: ${fmtMin(ci.screenMin)} screen, ${ci.sleepH}h sleep`, pts: r.pts, ...ci, allow }, `${signed(r.pts)} · check-in saved`);
    ci = { screenMin: null, sleepH: null, phoneOut: false, onTime: false };
  },
  slip: (d) => {
    const t = (data.settings.treats || []).find((x) => x.id === d.id); if (!t || !t.slip) return;
    const st = treatState(t, compute());
    addEntry({ kind: 'slip', treatId: t.id, label: t.label, pts: st.slip, over: st.capped }, `−${st.slip} · ${t.label}`, `${nameOf(prefs.me)} slipped: ${t.label} (−${st.slip})`);
  },
  plan: (d) => {
    const t = (data.settings.treats || []).find((x) => x.id === d.id); if (!t) return;
    const c = compute(), st = treatState(t, c);
    if (st.locked) return toast(`Unlocks at rank ${RANKS[t.rank].r}`);
    if (st.poor) return toast(`You need ${st.price - c.P[c.me].bal} more pts`);
    addEntry({ kind: 'spend', treatId: t.id, label: t.label, pts: st.price }, `−${st.price} · ${t.label}. Enjoy!`, `${nameOf(prefs.me)} treated themselves: ${t.label}`);
  },
  del: (d) => {
    const e = data.entries.find((x) => x.id === d.id); if (!e) return;
    openModal({ title: 'Delete this entry?', body: `<p>${esc(e.label)}</p>`,
      actions: [{ label: 'Keep it' }, { label: 'Delete', danger: true, run: () => { store.removeEntry(e.id); } }] });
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
      if (perm !== 'granted') throw new Error('Notifications were not allowed. Turn them on in iPhone Settings → Notifications → Power Couple.');
      const reg = await navigator.serviceWorker.ready;
      await store.savePushToken(prefs.me, reg);
      toast('Notifications are on for this phone');
    } catch (err) { toast(err.message || String(err)); }
  },
  copy: (d) => copyText(d.v, 'Copied'),
  'copy-widget': () => copyText(widgetScript(), 'Widget script copied. Paste it into Scriptable.'),
  theme: (d) => { prefs.theme = d.theme; savePrefs(); render(); },
  'switch-side': () => { prefs.me = other(prefs.me); prefs.theme = prefs.me === 'p2' ? 'd' : 'e1'; savePrefs(); tab = 'home'; render(); },
  reset: () => openModal({ title: 'Log out this phone?', body: '<p>Your shared data stays safe. You can rejoin with the pairing code.</p>',
    actions: [{ label: 'Cancel' }, { label: 'Log out', danger: true, run: () => { localStorage.removeItem(PREFS_KEY); location.hash = ''; location.reload(); } }] }),
  'ob-side': (d) => { onboard.me = d.me; onboard.step = 'names'; renderOnboarding(); },
  'ob-back': (d) => { onboard.step = d.step; renderOnboarding(); },
  'ob-names': () => {
    onboard.myName = $app.querySelector('#ob-my').value.trim();
    onboard.partnerName = $app.querySelector('#ob-partner').value.trim();
    onboard.step = 'space'; renderOnboarding();
  },
  'ob-create': () => finishOnboarding(newCode()),
  'ob-join': () => {
    const code = $app.querySelector('#ob-code').value.trim().toLowerCase().replace(/\s+/g, '');
    if (!/^[a-z0-9]{8,32}$/.test(code)) return toast('That code doesn\'t look right');
    finishOnboarding(code);
  },
};

$app.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || !$app.contains(el) || el.disabled) return;
  const fn = actions[el.dataset.act];
  if (fn) fn(el.dataset);
});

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
  store.subscribe((s) => { data = s; render(); });
}

const join = location.hash.match(/join=([a-z0-9]{8,32})/i);
if (join) onboard.joinCode = join[1].toLowerCase();
if (prefs.code && prefs.me) connect(); else renderOnboarding();

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
