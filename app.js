import { createStore, newCode, uid, migrateSettings } from './store.js';

// ================= helpers =================
const $app = document.getElementById('app');
const $modal = document.getElementById('modal-root');
const $toast = document.getElementById('toast-root');
const PREFS_KEY = 'pc:prefs';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const other = (p) => (p === 'p1' ? 'p2' : 'p1');
const pad = (n) => String(n).padStart(2, '0');
const dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const parseDay = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (k, n) => { const d = parseDay(k); d.setDate(d.getDate() + n); return dayKey(d); };
const startOfDay = (t = Date.now()) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d; };
const weekKey = (t) => { const d = startOfDay(t); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return dayKey(d); };
const isWeekend = (k) => { const g = parseDay(k).getDay(); return g === 0 || g === 6; };
const isFriToSun = (k) => { const g = parseDay(k).getDay(); return g === 0 || g === 5 || g === 6; };
const fmtMin = (m) => `${Math.floor(m / 60)}h${m % 60 ? ' ' + (m % 60) + 'm' : ''}`;
const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '±0');

function loadPrefs() { try { return JSON.parse(localStorage.getItem(PREFS_KEY)) || {}; } catch { return {}; } }
function savePrefs() { try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* private mode */ } }

let prefs = loadPrefs();          // { me: 'p1'|'p2', code, theme: 'e1'|'d' }
let store = null;
let data = null;                  // { settings, entries, mode }
let tab = 'home';
let pendingRender = false;
const onboard = { step: 'side', me: null, myName: '', partnerName: '', joinCode: '' };
const theme = () => document.body.dataset.theme;

// ================= rules =================
const RANKS = [
  { r: 'E', min: 0, e1: 'Rookie', d: 'Intern', perk: 'The basics: quests, check-ins and the treat shop.' },
  { r: 'D', min: 300, e1: 'Trainee', d: 'Technician', perk: '1 rest token a week: one missed Daily Minimum is forgiven.' },
  { r: 'C', min: 1000, e1: 'Fighter', d: 'Pharmacist', perk: 'Unlocks tier-2 treats: feast night, marathon day, a favor.' },
  { r: 'B', min: 2500, e1: 'Elite', d: 'Senior Pharmacist', perk: 'Quests pay ×1.1.' },
  { r: 'A', min: 4500, e1: 'Master', d: 'Head Pharmacist', perk: '2 rest tokens a week + tier-3 treats: a gift, plan a visit day.' },
  { r: 'S', min: 7000, e1: 'Legend', d: 'Master Apothecary', perk: 'Quests pay ×1.2.' },
];
const rankIdx = (xp) => { let i = 0; while (i + 1 < RANKS.length && xp >= RANKS[i + 1].min) i++; return i; };
const restTokens = (i) => (i >= 4 ? 2 : i >= 1 ? 1 : 0);
const questMult = (i) => (i >= 5 ? 1.2 : i >= 3 ? 1.1 : 1);
const rankName = (i) => (theme() === 'd' ? RANKS[i].d : RANKS[i].e1);
const CAT = { body: 'Body', mind: 'Mind', life: 'Life', other: 'Side quest' };
const TEAM_BONUS = 30, CHAMP_BONUS = 20, TEAM_DAYS = 5;

function checkinPoints({ screenMin, sleepH, phoneOut, onTime }, screenDayKey) {
  const s = data.settings.screen || { weekday: 120, weekend: 180 };
  const allow = isWeekend(screenDayKey) ? s.weekend : s.weekday;
  const parts = [];
  if (screenMin != null && !Number.isNaN(screenMin)) {
    const diff = allow - screenMin;
    const p = diff >= 0 ? Math.min(10, Math.floor(diff / 10)) : -Math.min(40, 2 * Math.ceil(-diff / 10));
    parts.push([`Screen ${fmtMin(screenMin)} vs ${fmtMin(allow)} allowed`, p]);
  }
  if (sleepH != null && !Number.isNaN(sleepH)) parts.push([`Slept ${sleepH}h`, sleepH >= 7 && sleepH <= 9 ? 5 : 0]);
  parts.push(['Phone out of bed', phoneOut ? 5 : 0]);
  parts.push(['Bed on time (±30 min)', onTime ? 5 : 0]);
  return { parts, pts: parts.reduce((a, [, p]) => a + p, 0), allow };
}

// ================= derived numbers =================
function compute() {
  const { settings, entries } = data;
  const me = prefs.me, them = other(me);
  const today = dayKey(Date.now()), thisWeek = weekKey(Date.now());
  const questById = Object.fromEntries((settings.quests || []).map((q) => [q.id, q]));
  const stake = Number(settings.stakePerDay) || 0;
  const startDay = dayKey(settings.createdAt || Date.now());
  const mk = () => ({ xp: 0, bal: 0, weekly: {}, todayCounts: {}, todayEarn: 0, checkinDays: new Set(), bodyDays: new Set(), treatWeek: {}, checkinToday: null, metDays: 0 });
  const P = { p1: mk(), p2: mk() };
  const addWeekly = (p, k, v) => { p.weekly[k] = (p.weekly[k] || 0) + v; };

  for (const e of entries) {
    const p = P[e.who]; if (!p) continue;
    const pts = Number(e.pts) || 0;
    const day = e.day || dayKey(e.ts), wk = weekKey(parseDay(day));
    if (e.kind === 'earn') {
      p.xp += pts; p.bal += pts; addWeekly(p, wk, pts);
      const q = questById[e.questId || e.actId];
      if ((q && q.cat === 'body') || e.cat === 'body') p.bodyDays.add(day);
      if (day === today) { p.todayEarn += pts; const id = e.questId || e.actId; if (id) p.todayCounts[id] = (p.todayCounts[id] || 0) + 1; }
    } else if (e.kind === 'checkin') {
      p.xp += pts; p.bal += pts; addWeekly(p, wk, pts);
      p.checkinDays.add(day);
      if (day === today) p.checkinToday = e;
    } else if (e.kind === 'spend') {
      p.bal -= pts;
      if (wk === thisWeek && e.treatId) p.treatWeek[e.treatId] = (p.treatWeek[e.treatId] || 0) + 1;
    } else if (e.kind === 'slip') {
      p.xp -= pts; p.bal -= pts; addWeekly(p, wk, -pts);
      if (wk === thisWeek && e.treatId) p.treatWeek[e.treatId] = (p.treatWeek[e.treatId] || 0) + 1;
    }
  }

  // Weekly stake (loss-framed): credited each Monday, 1 day's worth lost per missed Daily Minimum.
  const met = (p, k) => p.checkinDays.has(k) && (isWeekend(k) || p.bodyDays.has(k));
  const weeks = [];
  for (let wk = weekKey(parseDay(startDay)); wk <= thisWeek; wk = addDays(wk, 7)) weeks.push(wk);
  const weekStats = {};
  for (const who of ['p1', 'p2']) {
    const p = P[who];
    const tokens = restTokens(rankIdx(p.xp));
    for (const wk of weeks) {
      let credit = 0, missed = 0, metN = 0;
      for (let i = 0; i < 7; i++) {
        const k = addDays(wk, i);
        if (k < startDay) continue;
        credit += stake;
        if (k < today) { if (met(p, k)) metN++; else missed++; }
        else if (k === today && met(p, k)) metN++;
      }
      const forgiven = Math.min(tokens, missed);
      const kept = credit - (missed - forgiven) * stake;
      p.xp += kept; p.bal += kept; addWeekly(p, wk, kept);
      p.metDays += metN;
      (weekStats[wk] ||= {})[who] = { credit, kept, missed, forgiven, metN, tokens };
    }
  }
  // Weekly bonuses for finished weeks: champion (+20 to the higher score) and team bonus (+30 each if both met 5+ days).
  const results = [];
  for (const wk of weeks) {
    if (wk >= thisWeek) continue;
    const a = P.p1.weekly[wk] || 0, b = P.p2.weekly[wk] || 0;
    const champ = a > b ? 'p1' : b > a ? 'p2' : null;
    const team = (weekStats[wk].p1?.metN || 0) >= TEAM_DAYS && (weekStats[wk].p2?.metN || 0) >= TEAM_DAYS;
    if (champ) { P[champ].xp += CHAMP_BONUS; P[champ].bal += CHAMP_BONUS; }
    if (team) for (const w of ['p1', 'p2']) { P[w].xp += TEAM_BONUS; P[w].bal += TEAM_BONUS; }
    results.push({ wk, a, b, champ, team });
  }
  for (const w of ['p1', 'p2']) {
    P[w].rank = rankIdx(P[w].xp);
    P[w].week = P[w].weekly[thisWeek] || 0;
    P[w].stake = weekStats[thisWeek]?.[w] || { credit: 0, kept: 0, missed: 0, forgiven: 0, metN: 0, tokens: 0 };
    P[w].todayMet = met(P[w], today);
  }
  const chapter = weeks.length;
  return { me, them, P, today, thisWeek, chapter, results, weekend: isWeekend(today), friToSun: isFriToSun(today) };
}

const nameOf = (p) => (data.settings.names?.[p] || (p === prefs.me ? 'You' : 'Partner'));
const myQuests = () => (data.settings.quests || []).filter((q) => q.for === 'both' || q.for === prefs.me || !q.for);
function treatState(t, c) {
  const my = c.P[c.me];
  const used = my.treatWeek[t.id] || 0;
  const price = c.weekend ? (t.weekend ?? t.price) : t.price;
  const locked = my.rank < (t.rank || 0);
  const capped = used >= t.cap;
  const notToday = t.weekendOnly && !c.friToSun;
  const poor = my.bal < price;
  const slip = t.slip ? (capped ? t.slip * 2 : t.slip) : null;
  return { used, price, locked, capped, notToday, poor, slip, canPlan: !locked && !capped && !notToday && !poor };
}

// ================= rendering =================
function render() {
  const a = document.activeElement;
  if (a && a !== document.body && $app.contains(a) && a.matches('input, textarea, select')) { pendingRender = true; return; }
  pendingRender = false;
  document.body.dataset.theme = prefs.theme || (prefs.me === 'p2' ? 'd' : 'e1');
  if (!data) return;
  const c = compute();
  const views = { home: theme() === 'd' ? homeD : homeE1, quests: screenQuests, check: screenCheck, shop: screenShop, feed: screenFeed, settings: screenSettings, rules: screenRules };
  $app.innerHTML = (views[tab] || views.home)(c) + nav();
}
document.addEventListener('focusout', () => setTimeout(() => { if (pendingRender) render(); }, 0));

function nav() {
  const L = theme() === 'd'
    ? { home: 'Counter', quests: 'Doses', check: 'Check-up', shop: 'Shelf', feed: 'Ledger' }
    : { home: 'ARC', quests: 'QUESTS', check: 'CHECK-IN', shop: 'SHOP', feed: 'LOG' };
  return `<nav class="nav"><div class="nav-inner">${Object.entries(L).map(([k, v]) =>
    `<button class="nav-btn${tab === k ? ' on' : ''}" data-act="tab" data-tab="${k}" aria-current="${tab === k ? 'page' : 'false'}">${v}</button>`).join('')}</div></nav>`;
}
const gear = () => `<button class="icon-btn" data-act="tab" data-tab="settings" aria-label="Settings"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg></button>`;

// ---- shared home blocks ----
function minimumCard(c) {
  const my = c.P[c.me], st = my.stake;
  const ck = !!my.checkinToday, body = my.bodyDays.has(c.today);
  const d = theme() === 'd';
  const rows = [
    [ck, d ? 'Morning check-up' : 'Morning check-in', 'check'],
    c.weekend ? [true, d ? 'Weekend: rest is part of the treatment' : 'Weekend: rest day allowed', null] : [body, d ? 'One body dose (workout, strength or 7k steps)' : 'One body quest (workout, strength or 7k steps)', 'quests'],
  ];
  const atRisk = st.credit - st.kept;
  return `<section class="card minimum${my.todayMet ? ' done' : ''}">
    <div class="sec-title"><span>${d ? 'TODAY\'S MINIMUM DOSE' : '今日のノルマ · DAILY MINIMUM'}</span><span class="tag">${c.weekend ? 'WEEKEND' : 'WEEKDAY'}</span></div>
    ${rows.map(([ok, label, go]) => `<button class="min-row" ${go && !ok ? `data-act="tab" data-tab="${go}"` : 'disabled'}><span class="tick${ok ? ' ok' : ''}" aria-hidden="true">${ok ? '✓' : ''}</span><span>${label}</span>${go && !ok ? '<span class="go">→</span>' : ''}</button>`).join('')}
    <p class="muted small">Weekly stake: <b>${st.kept}</b> of ${st.credit} kept${atRisk ? ` (−${atRisk} for missed days)` : ''}${st.forgiven ? ` · ${st.forgiven} rest token used` : ''}. Miss today's minimum and you lose ${data.settings.stakePerDay}.</p>
  </section>`;
}
function rankBlock(c, cls = '') {
  const my = c.P[c.me], i = my.rank, next = RANKS[i + 1];
  const segs = next ? Math.max(0, Math.min(10, Math.floor(((my.xp - RANKS[i].min) / (next.min - RANKS[i].min)) * 10))) : 10;
  return `<section class="meter-wrap ${cls}">
    <div class="meter-top"><span>${next ? `${theme() === 'd' ? 'NEXT TITLE' : 'POWER TO RANK'} ${next.r} · ${esc(rankName(i + 1)).toUpperCase()}` : 'MAX RANK'}</span><span>${Math.max(0, my.xp)}${next ? ' / ' + next.min : ''} XP</span></div>
    <div class="meter">${Array.from({ length: 10 }, (_, k) => `<i class="${k < segs ? 'f' : ''}${k === segs - 1 ? ' last' : ''}"></i>`).join('')}</div>
    <div class="meter-sub"><span>${next ? `Next perk: ${esc(next.perk)}` : esc(RANKS[i].perk)}</span></div>
    <div class="meter-sub"><span>${my.bal} pts to spend</span><span>Habit days: ${my.metDays} / 66</span></div>
  </section>`;
}

// ----- E1: Training Arc (dark manga) -----
function homeE1(c) {
  const my = c.P[c.me], th = c.P[c.them];
  const diff = my.week - th.week;
  const bubble = diff < 0 ? `${-diff} behind. Not done yet!` : diff > 0 ? `${diff} ahead. Keep the pressure on!` : 'Dead even. Your move.';
  const qs = myQuests().filter((q) => q.cat === 'body' || q.cat === 'mind').slice(0, 6);
  const tints = ['var(--tint2)', 'var(--tint3)', 'var(--tint4)'];
  const panels = qs.map((q, i) => {
    const n = my.todayCounts[q.id] || 0, full = n >= (q.max || 1);
    const span = (i % 4 === 0 || i % 4 === 3) ? ' span2' : '';
    return `<button class="mp${span}" style="background:${n ? 'var(--tint1)' : tints[i % 3]}" data-act="log" data-id="${esc(q.id)}"${full ? ' aria-disabled="true"' : ''}>
      <span class="mp-cat">${CAT[q.cat] || ''}</span><span class="mp-name">${esc(q.label)}</span><span class="mp-pts">+${Math.round(q.pts * questMult(my.rank))}</span>
      ${n ? '<span class="stamp">CLEAR!</span>' : ''}</button>`;
  }).join('');
  return `
  <header class="e1-head">
    <div><span class="kicker">修行編 · CHAPTER ${c.chapter}</span><h1>TRAINING ARC</h1></div>
    <div class="head-right"><span class="rank-badge">RANK ${RANKS[my.rank].r}</span>${gear()}</div>
  </header>
  <section class="rival" aria-label="This week's score">
    <div class="rv-left"></div><div class="rv-right"></div>
    <div class="rv-me"><span>${esc(nameOf(c.me)).toUpperCase()}</span><b>${my.week}</b></div>
    <div class="bubble">${esc(bubble)}</div>
    <div class="rv-them"><span>${esc(nameOf(c.them)).toUpperCase()} · ${RANKS[th.rank].r}</span><b>${th.week}</b></div>
    <span class="sfx" aria-hidden="true">ゴゴゴ</span><span class="vs">VS</span>
    <span class="rv-week">THIS WEEK · XP</span>
  </section>
  ${minimumCard(c)}
  ${rankBlock(c)}
  <section><div class="sec-title"><span>今日の修行 · TODAY'S QUESTS</span><button class="link" data-act="tab" data-tab="quests">ALL →</button></div>
    <div class="mgrid">${panels}</div></section>
  <button class="link" data-act="tab" data-tab="rules">How the points work (and the science) →</button>`;
}

// ----- D: The Apothecary -----
function homeD(c) {
  const my = c.P[c.me], th = c.P[c.them];
  const line = data.settings.lines?.[c.them];
  const qs = myQuests().filter((q) => q.cat === 'body' || q.cat === 'mind').slice(0, 6);
  const doses = qs.map((q) => {
    const n = my.todayCounts[q.id] || 0;
    return `<button class="dose${n ? ' taken' : ''}" data-act="log" data-id="${esc(q.id)}">${capsule(n)}<span class="dose-name">${esc(q.label)}</span><span class="dose-pts">${n ? '✓' : '+' + Math.round(q.pts * questMult(my.rank))}</span></button>`;
  }).join('');
  const date = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }).toUpperCase();
  return `
  <header class="d-head"><div class="d-top">${gear()}</div><span class="kicker">EST. ${new Date(data.settings.createdAt || Date.now()).getFullYear()} · A DISPENSARY FOR TWO</span><h1>The Apothecary</h1></header>
  <section class="rx">
    <div class="rx-top"><span>℞ PRESCRIPTION NO. ${String(c.chapter).padStart(3, '0')}</span><span>${date}</span></div>
    <div class="rx-grid">
      <div><span class="rx-k">${esc(nameOf(c.me)).toUpperCase()} · ${esc(rankName(my.rank)).toUpperCase()}</span><b class="rx-n accent">${my.week}</b><span class="rx-s">this week · ${my.bal} to spend</span></div>
      <div><span class="rx-k">${esc(nameOf(c.them)).toUpperCase()} · ${esc(rankName(th.rank)).toUpperCase()}</span><b class="rx-n">${th.week}</b><span class="rx-s">this week · ${th.bal} to spend</span></div>
    </div>
    <div class="rx-foot"><span>DIRECTIONS: take your minimum dose daily. Planned treats cost less than slips. Refills every Monday.</span>${barcode()}</div>
  </section>
  ${minimumCard(c)}
  <section class="line-box">
    <span class="kicker">TODAY'S LINE · LEFT BY ${esc(nameOf(c.them)).toUpperCase()}</span>
    <p class="line-text">${line?.text ? esc(line.text) : `No line yet. When ${esc(nameOf(c.them))} writes one, it appears here.`}</p>
    <button class="link" data-act="write-line">Leave a line for ${esc(nameOf(c.them))} →</button>
  </section>
  ${rankBlock(c, 'd-meter')}
  <section><div class="sec-title"><span>TODAY'S DOSES · EARN</span><button class="link" data-act="tab" data-tab="quests">All →</button></div><div class="doses">${doses}</div></section>
  <button class="link" data-act="tab" data-tab="rules">How the points work (and the science) →</button>`;
}
const capsule = (filled) => `<svg aria-hidden="true" width="24" height="12" viewBox="0 0 24 12"><rect x=".75" y=".75" width="22.5" height="10.5" rx="5.25" fill="${filled ? 'var(--accent)' : 'var(--panel)'}" stroke="var(--ink)" stroke-width="1.5"/><path d="M6 .75h6v10.5H6A5.25 5.25 0 0 1 6 .75z" fill="var(--accent)"/></svg>`;
function barcode() {
  let x = 2, d = '';
  for (let i = 0; i < 38; i++) { d += `M${x} 0v18`; x += [2, 3, 4, 5][(i * 7) % 4]; }
  return `<svg aria-hidden="true" width="160" height="18" viewBox="0 0 160 18"><path d="${d}" stroke="var(--ink)" stroke-width="1.6"/></svg>`;
}

// ----- Quests / Doses -----
function screenQuests(c) {
  const my = c.P[c.me], m = questMult(my.rank);
  const groups = ['body', 'mind', 'life'].map((cat) => {
    const qs = myQuests().filter((q) => (q.cat || 'other') === cat);
    if (!qs.length) return '';
    return `<h3 class="sub-title">${CAT[cat]}${cat === 'body' ? ' · counts for the Daily Minimum' : ''}</h3><div class="list">${qs.map((q) => {
      const n = my.todayCounts[q.id] || 0, max = q.max || 1, full = n >= max;
      return `<button class="item${full ? ' locked' : ''}" data-act="log" data-id="${esc(q.id)}"><span class="item-main">${esc(q.label)}<small>${full ? 'Done for today' : n ? `${n}/${max} today` : max > 1 ? `Up to ${max}× a day` : 'Once a day'}</small></span><span class="pts plus">+${Math.round(q.pts * m)}</span></button>`;
    }).join('')}</div>`;
  }).join('');
  return `<h2 class="screen-title">${theme() === 'd' ? 'Doses' : 'QUESTS'}</h2>
  <p class="muted">Tap when it's done. Today: +${my.todayEarn}.${m > 1 ? ` Your rank pays ×${m}.` : ''}</p>
  ${groups}
  <h3 class="sub-title">${CAT.other}</h3>
  <p class="muted small">Something good that isn't on the list. Max 30 pts; your partner sees it in the log.</p>
  <div class="row-form">
    <input class="input" id="custom-label" placeholder="What did you do?" maxlength="60" aria-label="Activity">
    <input class="input pts-in" id="custom-pts" type="number" inputmode="numeric" min="1" max="30" value="10" aria-label="Points">
    <button class="btn primary" data-act="custom-log">Log</button>
  </div>`;
}

// ----- Check-in / Check-up (+ slips) -----
function screenCheck(c) {
  const my = c.P[c.me], ex = my.checkinToday;
  const yKey = addDays(c.today, -1);
  const s = data.settings.screen;
  const v = ex || { screenMin: null, sleepH: null, phoneOut: false, onTime: false };
  const h = v.screenMin != null ? Math.floor(v.screenMin / 60) : '', mm = v.screenMin != null ? v.screenMin % 60 : '';
  const slips = (data.settings.treats || []).filter((t) => t.slip).map((t) => {
    const st = treatState(t, c);
    return `<button class="item slip-item" data-act="slip" data-id="${esc(t.id)}"><span class="item-main">${esc(t.label)}<small>${st.used}/${t.cap} this week${st.capped ? ' · over the limit: double penalty' : ''}</small></span><span class="pts minus">−${st.slip}</span></button>`;
  }).join('');
  return `<h2 class="screen-title">${theme() === 'd' ? 'Check-up' : 'CHECK-IN'}</h2>
  <div class="card" id="checkin-form">
    <h3 class="sub-title">${ex ? 'Today\'s check-in (done, you can edit it)' : 'Morning check-in'}</h3>
    <p class="muted small">About yesterday (${parseDay(yKey).toLocaleDateString('en-GB', { weekday: 'long' })}): allowance ${fmtMin(isWeekend(yKey) ? s.weekend : s.weekday)} (${isWeekend(yKey) ? 'weekend' : 'weekday'}). Use iPhone Settings → Screen Time, and leave out calls and FaceTime with each other.</p>
    <div class="field"><span>Phone screen time yesterday</span>
      <div class="row-form"><input class="input pts-in" id="ci-h" type="number" inputmode="numeric" min="0" max="24" value="${h}" placeholder="h" aria-label="Hours"><span>h</span><input class="input pts-in" id="ci-m" type="number" inputmode="numeric" min="0" max="59" value="${mm}" placeholder="min" aria-label="Minutes"><span>min</span></div></div>
    <label class="field"><span>Hours slept last night</span><input class="input pts-in" id="ci-sleep" type="number" inputmode="decimal" step="0.5" min="0" max="16" value="${v.sleepH ?? ''}"></label>
    <label class="check"><input type="checkbox" id="ci-phone"${v.phoneOut ? ' checked' : ''}><span>Phone stayed out of bed</span></label>
    <label class="check"><input type="checkbox" id="ci-ontime"${v.onTime ? ' checked' : ''}><span>Went to bed within 30 min of my usual time</span></label>
    <div id="ci-preview" class="preview">${previewHtml(readCheckin(v), yKey)}</div>
    <button class="btn primary wide" data-act="save-checkin">${ex ? 'Update check-in' : 'Save check-in'}</button>
  </div>
  <h3 class="sub-title">${theme() === 'd' ? 'Side effects · log a slip' : 'SLIPS · be honest'}</h3>
  <p class="muted small">Happened without planning it? Log it here. Slips cost about double the planned price in the ${theme() === 'd' ? 'Shelf' : 'shop'}, and double again once you're over the weekly limit.</p>
  <div class="list">${slips}</div>`;
}
function readCheckin(v) {
  if (v) return v;
  const q = (id) => $app.querySelector(id);
  const hh = q('#ci-h')?.value, mm = q('#ci-m')?.value, sl = q('#ci-sleep')?.value;
  const screenMin = hh === '' && mm === '' ? null : (Number(hh) || 0) * 60 + (Number(mm) || 0);
  return { screenMin, sleepH: sl === '' ? null : Number(sl), phoneOut: !!q('#ci-phone')?.checked, onTime: !!q('#ci-ontime')?.checked };
}
function previewHtml(v, yKey) {
  const r = checkinPoints(v, yKey);
  return `${r.parts.map(([l, p]) => `<div class="pv-row"><span>${esc(l)}</span><b class="${p < 0 ? 'minus' : p > 0 ? 'plus' : ''}">${signed(p)}</b></div>`).join('')}<div class="pv-row total"><span>Total</span><b>${signed(r.pts)}</b></div>`;
}

// ----- Shop / Shelf -----
function screenShop(c) {
  const my = c.P[c.me];
  const groups = { food: 'Food', drinks: 'Drinks', fun: 'Downtime', unlock: 'Rank unlocks' };
  const html = Object.entries(groups).map(([g, title]) => {
    const ts = (data.settings.treats || []).filter((t) => (t.group || 'fun') === g);
    if (!ts.length) return '';
    return `<h3 class="sub-title">${title}</h3><div class="list">${ts.map((t) => {
      const st = treatState(t, c);
      const why = st.locked ? `Unlocks at rank ${RANKS[t.rank].r} (${esc(rankName(t.rank))})` : st.capped ? `Weekly limit reached (${t.cap})` : st.notToday ? 'Can only be planned Fri–Sun' : st.poor ? `${st.price - my.bal} more pts needed` : `${st.used}/${t.cap} this week`;
      const priceNote = t.weekend !== t.price && t.weekend != null ? `<small>${c.weekend ? `weekday ${t.price}` : `weekend ${t.weekend}`}</small>` : '';
      return `<button class="item${st.canPlan ? '' : ' locked'}" data-act="plan" data-id="${esc(t.id)}"><span class="item-main">${esc(t.label)}<small>${why}${t.slip ? ` · unplanned slip −${t.slip}` : ''}</small></span><span class="price"><span class="pts">${st.price}</span>${priceNote}</span></button>`;
    }).join('')}</div>`;
  }).join('');
  return `<h2 class="screen-title">${theme() === 'd' ? 'The Shelf' : 'SHOP'}</h2>
  <p class="muted">Plan a treat ahead and it's cheaper than slipping. You have <b>${my.bal}</b> pts. ${c.weekend ? 'Weekend prices are on.' : 'Weekend prices start Saturday.'}</p>
  ${html}`;
}

// ----- Log / Ledger -----
function screenFeed(c) {
  const theirLine = data.settings.lines?.[c.them], myLine = data.settings.lines?.[c.me];
  const last = c.results[c.results.length - 1];
  const summary = last ? `<div class="card"><span class="kicker">LAST WEEK</span>
    <p class="line-text small">${esc(nameOf('p1'))} ${last.a} · ${esc(nameOf('p2'))} ${last.b}. ${last.champ ? `${esc(nameOf(last.champ))} won the week (+${CHAMP_BONUS}).` : 'A tie.'} ${last.team ? `Team bonus earned: +${TEAM_BONUS} each.` : `No team bonus (needs ${TEAM_DAYS}+ minimum days each).`}</p></div>` : '';
  const groups = new Map();
  for (const e of data.entries.slice(0, 400)) {
    const k = e.day || dayKey(e.ts);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(e);
  }
  const today = c.today, yest = addDays(today, -1);
  const label = (k) => (k === today ? 'Today' : k === yest ? 'Yesterday' : parseDay(k).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }));
  const tagOf = (e) => ({ earn: 'quest', checkin: 'check-in', spend: 'planned', slip: 'slip' }[e.kind] || '');
  const list = [...groups.entries()].map(([k, es]) => `<h3 class="day">${label(k)}</h3>` + es.map((e) => {
    const mine = e.who === c.me;
    const time = new Date(e.ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    const neg = e.kind === 'spend' || e.kind === 'slip' || (e.kind === 'checkin' && e.pts < 0);
    const val = e.kind === 'spend' || e.kind === 'slip' ? -Math.abs(e.pts) : Number(e.pts);
    return `<div class="item static ${mine ? 'mine' : 'theirs'}"><span class="item-main"><small>${time} · ${esc(nameOf(e.who))} · ${tagOf(e)}</small>${esc(e.label)}</span>
      <span class="pts ${neg ? 'minus' : 'plus'}">${signed(val)}</span>
      ${mine ? `<button class="x" data-act="del" data-id="${esc(e.id)}" aria-label="Delete entry">×</button>` : ''}</div>`;
  }).join('')).join('');
  return `<div class="title-row"><h2 class="screen-title">${theme() === 'd' ? 'The Ledger' : 'LOG'}</h2>${gear()}</div>
  ${summary}
  <div class="card lines">
    <span class="kicker">FROM ${esc(nameOf(c.them)).toUpperCase()}</span>
    <p class="line-text">${theirLine?.text ? esc(theirLine.text) : 'Nothing yet.'}</p>
    <span class="kicker">YOUR LINE</span>
    <p class="line-text small">${myLine?.text ? esc(myLine.text) : 'You haven\'t left one yet.'}</p>
    <button class="btn" data-act="write-line">${myLine?.text ? 'Write a new line' : 'Leave a line'}</button>
  </div>
  <p class="muted small">Weekly stake, rest tokens and bonuses are calculated automatically and show up in your totals, not here.</p>
  ${list || '<p class="muted">Nothing logged yet.</p>'}`;
}

// ----- Rulebook -----
const SOURCES = [
  ['Patel et al. 2016, Annals of Internal Medicine: loss-framed incentives', 'https://pubmed.ncbi.nlm.nih.gov/26881417/'],
  ['Patel et al. 2019, JAMA Internal Medicine: STEP UP trial (competition)', 'https://pubmed.ncbi.nlm.nih.gov/31498375/'],
  ['Jackson et al. 2015, JAMA Internal Medicine: partners change together', 'https://discovery-pp.ucl.ac.uk/1460730/2/Jackson.2015_-_The_influence_of_partner%27s_behaviour...-1.pdf'],
  ['Coelho do Vale et al. 2016, J. Consumer Psychology: planned hedonic deviations', 'https://research.tilburguniversity.edu/en/publications/the-benefits-of-behaving-badly-on-occasion-successful-regulation-/'],
  ['Lally et al. 2010, Eur. J. Social Psychology: how habits form', 'https://core.ac.uk/download/70653523.pdf'],
  ['Ding et al. 2025, Lancet Public Health: daily steps and health', 'https://pubmed.ncbi.nlm.nih.gov/40713949/'],
  ['Bull et al. 2020: WHO physical activity guidelines', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC7719906/'],
  ['dos Santos et al. 2022, JAMA Internal Medicine: weekend warriors', 'https://pubmed.ncbi.nlm.nih.gov/35788615/'],
  ['Windred et al. 2023, Sleep: sleep regularity vs duration', 'https://www.ukbiobank.ac.uk/publications/sleep-regularity-is-a-stronger-predictor-of-mortality-risk-than-sleep-duration-a-prospective-cohort-study/'],
  ['Hjetland et al. 2025, Frontiers in Psychiatry: screens in bed', 'https://www.frontiersin.org/journals/psychiatry/articles/10.3389/fpsyt.2025.1548273/full'],
  ['Hunt et al. 2018, J. Social & Clinical Psychology: limiting social media', 'https://penntoday.upenn.edu/news/social-media-use-increases-depression-and-loneliness'],
  ['Castelo et al. 2025, PNAS Nexus: blocking mobile internet', 'https://academic.oup.com/pnasnexus/article/4/2/pgaf017/8016017'],
  ['WHO 2015: sugars guideline', 'https://www.who.int/news/item/04-03-2015-who-calls-on-countries-to-reduce-sugars-intake-among-adults-and-children'],
  ['WHO 2023, Lancet Public Health: no safe level of alcohol', 'https://www.who.int/europe/news/item/04-01-2023-no-level-of-alcohol-consumption-is-safe-for-our-health'],
  ['Lane et al. 2024, BMJ: ultra-processed food umbrella review', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC10899807'],
];
function screenRules() {
  const s = data.settings;
  const rules = [
    ['The weekly stake', `Every Monday you both get ${s.stakePerDay * 7} pts up front (${s.stakePerDay} a day). Each day you miss your Daily Minimum, you lose that day's ${s.stakePerDay}. People are more motivated to avoid losing something they already have than to earn the same amount: in a 281-person trial, a "lose it if you miss" setup beat a "win it if you hit" setup, and only the loss version worked.`],
    ['The Daily Minimum', 'Weekdays: the morning check-in plus one body quest (workout, strength or 7,000 steps). Weekends: just the check-in. Rest is allowed, because people who fit their weekly exercise into one or two days get similar health benefits to people who spread it out.'],
    ['Why these body quests', 'Around 7,000 steps a day is linked to much lower risk of early death, heart disease, dementia and depression, with smaller gains after that. The WHO recommends 150–300 minutes of moderate exercise a week plus strength training on 2+ days, so cardio and strength are separate quests.'],
    ['The morning check-in', `Screen time: under your allowance (${fmtMin(s.screen.weekday)} weekdays, ${fmtMin(s.screen.weekend)} weekends) earns up to +10. Every 10 minutes over costs −2, capped at −40. In trials, cutting social media to about 30 minutes a day reduced loneliness and depression, and blocking mobile internet for two weeks improved mental health and attention. Sleep: 7–9 hours +5. Keeping the phone out of bed +5: each hour of screen use in bed was linked to 24 minutes less sleep. Bed within 30 minutes of your usual time +5: regular sleep timing predicted lower mortality better than sleep length did.`],
    ['Treats: plan them, don\'t slip', 'Anything planned in the shop costs about half of what it costs as an unplanned slip. Planned breaks ("cheat days") kept people more motivated and in control than rigid rules did. Every treat has a weekly limit, and slips past the limit cost double.'],
    ['Why sugar, takeout and drinks cost what they cost', 'The WHO says to keep free sugars under 10% of energy, ideally around 25 g a day; one soda can be 40 g. Fast food and ultra-processed food were linked to 32 health harms in a 10-million-person review. For alcohol the WHO says no amount is safe, so drinks can only be planned Friday to Sunday and are capped at 4 a week.'],
    ['Weekday vs weekend', 'Weekends: more screen time allowed, no body quest required, cheaper planned downtime and food treats. Weekdays are for building the habits.'],
    ['Doing it together', `Each finished week, the higher score gets +${CHAMP_BONUS}. If you both hit your minimum on ${TEAM_DAYS}+ days, you each get +${TEAM_BONUS}. In the STEP UP trial, competition was the setup that worked best and the only one whose effect lasted. People are also far more likely to build a healthy habit when their partner builds it at the same time.`],
    ['Ranks', 'XP counts everything you earned or lost, minus slips, but not planned purchases (planned treats are fine). Each rank unlocks something. The "habit days" counter aims for 66 because that was the average time for a daily habit to become automatic, and missing a single day didn\'t undo progress. That\'s why rest tokens exist.'],
  ];
  const ranks = RANKS.map((r, i) => `<div class="item static"><span class="item-main">${r.r} · ${esc(rankName(i))}<small>${esc(r.perk)}</small></span><span class="pts">${r.min}</span></div>`).join('');
  return `<div class="title-row"><h2 class="screen-title">${theme() === 'd' ? 'The Formulary' : 'RULEBOOK'}</h2>${gear()}</div>
  ${rules.map(([t, b]) => `<div class="card"><h3 class="sub-title">${t}</h3><p class="rule">${b}</p></div>`).join('')}
  <h3 class="sub-title">Ranks</h3><div class="list">${ranks}</div>
  <h3 class="sub-title">Sources</h3>
  <ul class="sources">${SOURCES.map(([t, u]) => `<li><a href="${u}" target="_blank" rel="noopener">${esc(t)}</a></li>`).join('')}</ul>
  <p class="muted small">All the numbers can be changed in Settings. This is a motivation tool, not medical advice.</p>`;
}

// ----- Settings -----
function screenSettings() {
  const s = data.settings;
  const forSel = (v) => `<select class="input sel" data-f="for" aria-label="Who it's for">${['both', 'p1', 'p2'].map((o) => `<option value="${o}"${(v || 'both') === o ? ' selected' : ''}>${o === 'both' ? 'Both' : esc(nameOf(o))}</option>`).join('')}</select>`;
  const catSel = (v) => `<select class="input sel" data-f="cat" aria-label="Category">${['body', 'mind', 'life'].map((o) => `<option value="${o}"${(v || 'life') === o ? ' selected' : ''}>${CAT[o]}</option>`).join('')}</select>`;
  const quests = (s.quests || []).map((q) => `<div class="edit-row q-row" data-id="${esc(q.id)}" data-max="${q.max || 1}">
      <input class="input" data-f="label" value="${esc(q.label)}" maxlength="60" aria-label="Quest name">
      <input class="input pts-in" data-f="pts" type="number" inputmode="numeric" min="1" max="200" value="${q.pts}" aria-label="Points">
      ${catSel(q.cat)}${forSel(q.for)}
      <button class="x" data-act="del-row" data-list="quests" data-id="${esc(q.id)}" aria-label="Remove ${esc(q.label)}">×</button></div>`).join('');
  const num = (f, v, lab) => `<label class="mini"><span>${lab}</span><input class="input pts-in" data-f="${f}" type="number" inputmode="numeric" min="0" max="2000" value="${v ?? ''}"></label>`;
  const treats = (s.treats || []).map((t) => `<div class="edit-row t-row" data-id="${esc(t.id)}" data-group="${esc(t.group || 'fun')}" data-rank="${t.rank || 0}" data-wo="${t.weekendOnly ? 1 : 0}">
      <input class="input" data-f="label" value="${esc(t.label)}" maxlength="60" aria-label="Treat name">
      ${num('price', t.price, 'Price')}${num('weekend', t.weekend, 'Weekend')}${num('slip', t.slip, 'Slip')}${num('cap', t.cap, 'Per week')}
      <button class="x" data-act="del-row" data-list="treats" data-id="${esc(t.id)}" aria-label="Remove ${esc(t.label)}">×</button></div>`).join('');
  return `<h2 class="screen-title">${theme() === 'd' ? 'Settings' : 'SETUP'}</h2>
  <div class="card">
    <h3 class="sub-title">Names</h3>
    <label class="field"><span>Player 1</span><input class="input" id="name-p1" value="${esc(s.names?.p1 || '')}" maxlength="24"></label>
    <label class="field"><span>Player 2</span><input class="input" id="name-p2" value="${esc(s.names?.p2 || '')}" maxlength="24"></label>
  </div>
  <div class="card">
    <h3 class="sub-title">Rules</h3>
    <div class="row-form wrap">
      <label class="mini"><span>Stake / day</span><input class="input pts-in" id="set-stake" type="number" min="0" max="100" value="${s.stakePerDay}"></label>
      <label class="mini"><span>Screen weekday (min)</span><input class="input pts-in" id="set-swd" type="number" min="0" max="1440" value="${s.screen.weekday}"></label>
      <label class="mini"><span>Screen weekend (min)</span><input class="input pts-in" id="set-swe" type="number" min="0" max="1440" value="${s.screen.weekend}"></label>
    </div>
    <button class="link" data-act="tab" data-tab="rules">Read the rulebook →</button>
  </div>
  <div class="card"><h3 class="sub-title">Quests</h3>${quests}<button class="btn" data-act="add-row" data-list="quests">+ Add quest</button></div>
  <div class="card"><h3 class="sub-title">Treats & slips</h3><p class="muted small">Slip = penalty if it happened unplanned (leave empty for treats that can't be slipped).</p>${treats}<button class="btn" data-act="add-row" data-list="treats">+ Add treat</button></div>
  <button class="btn primary wide" data-act="save-settings">Save changes</button>
  <div class="card">
    <h3 class="sub-title">This phone</h3>
    <p class="muted">You are <b>${esc(nameOf(prefs.me))}</b> (${prefs.me === 'p1' ? 'Player 1' : 'Player 2'}).</p>
    <div class="seg">
      <button class="btn${theme() === 'e1' ? ' primary' : ''}" data-act="theme" data-theme="e1">Training Arc look</button>
      <button class="btn${theme() === 'd' ? ' primary' : ''}" data-act="theme" data-theme="d">Apothecary look</button>
    </div>
    <button class="btn" data-act="switch-side">Switch to ${esc(nameOf(other(prefs.me)))}'s side (for testing)</button>
  </div>
  <div class="card">
    <h3 class="sub-title">Pairing</h3>
    <p class="muted">${data.mode === 'synced' ? 'Sync is on. Both phones share this space.' : 'Demo mode: data stays on this phone only. Add Firebase (see README) to sync with your partner.'}</p>
    <p class="code">${esc(prefs.code)}</p>
    <button class="btn" data-act="copy-code">Copy pairing code</button>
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
      <p class="muted">Earn points for habits that actually matter, lose them for slips, and spend them on planned treats. Who's holding this phone?</p>
      <button class="ob-card e1card" data-act="ob-side" data-me="p1"><b>Player 1</b><span>Training Arc look · dark manga</span></button>
      <button class="ob-card dcard" data-act="ob-side" data-me="p2"><b>Player 2</b><span>The Apothecary look · vintage pharmacy</span></button>
      <p class="muted small">Each phone can switch looks later in settings.</p>`;
  } else if (onboard.step === 'names') {
    body = `<h1 class="ob-title">Names</h1>
      <label class="field"><span>Your name</span><input class="input" id="ob-my" value="${esc(onboard.myName)}" maxlength="24" autocomplete="given-name"></label>
      <label class="field"><span>Your partner's name</span><input class="input" id="ob-partner" value="${esc(onboard.partnerName)}" maxlength="24"></label>
      <button class="btn primary wide" data-act="ob-names">Next</button>
      <button class="link" data-act="ob-back" data-step="side">← Back</button>`;
  } else {
    body = `<h1 class="ob-title">Your shared space</h1>
      <p class="muted">${synced ? 'One of you creates the space, the other joins with its pairing code.' : 'Demo mode: Firebase isn\'t set up yet, so data stays on this phone. You can still try everything.'}</p>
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

// ================= actions =================
const today = () => dayKey(Date.now());
async function addEntry(e, msg) {
  const id = await store.addEntry({ who: prefs.me, ts: Date.now(), day: today(), ...e });
  if (navigator.vibrate) navigator.vibrate(15);
  toast(msg, () => store.removeEntry(id));
  return id;
}
function readRows(sel, nums) {
  return [...$app.querySelectorAll(sel)].map((row) => {
    const o = { id: row.dataset.id };
    row.querySelectorAll('[data-f]').forEach((el) => {
      const f = el.dataset.f;
      if (nums.includes(f)) o[f] = el.value === '' ? null : Math.max(0, Math.round(Number(el.value) || 0)); else o[f] = el.value.trim();
    });
    return { row, o };
  }).filter(({ o }) => o.label);
}
function settingsFromForm() {
  const s = data.settings;
  const quests = readRows('.q-row', ['pts']).map(({ row, o }) => ({ ...o, pts: Math.max(1, o.pts || 1), max: Number(row.dataset.max) || 1 }));
  const treats = readRows('.t-row', ['price', 'weekend', 'slip', 'cap']).map(({ row, o }) => ({
    ...o, price: o.price ?? 0, weekend: o.weekend ?? o.price ?? 0, slip: o.slip || null, cap: Math.max(1, o.cap || 1),
    group: row.dataset.group, rank: Number(row.dataset.rank) || 0, weekendOnly: row.dataset.wo === '1',
  }));
  const n = (id, d) => { const v = $app.querySelector(id)?.value; return v === undefined || v === '' ? d : Math.max(0, Math.round(Number(v))); };
  return {
    names: { p1: ($app.querySelector('#name-p1')?.value ?? s.names?.p1 ?? '').trim(), p2: ($app.querySelector('#name-p2')?.value ?? s.names?.p2 ?? '').trim() },
    stakePerDay: n('#set-stake', s.stakePerDay),
    screen: { weekday: n('#set-swd', s.screen.weekday), weekend: n('#set-swe', s.screen.weekend) },
    quests: quests.length || !$app.querySelector('.q-row') ? quests : s.quests,
    treats: treats.length || !$app.querySelector('.t-row') ? treats : s.treats,
  };
}

const actions = {
  tab: (d) => { tab = d.tab; render(); window.scrollTo(0, 0); },
  log: (d) => {
    const q = (data.settings.quests || []).find((x) => x.id === d.id); if (!q) return;
    const c = compute(), my = c.P[c.me];
    if ((my.todayCounts[q.id] || 0) >= (q.max || 1)) return toast('Already done today. Come back tomorrow.');
    const pts = Math.round(q.pts * questMult(my.rank));
    addEntry({ kind: 'earn', questId: q.id, cat: q.cat, label: q.label, pts }, `+${pts} · ${q.label}`);
  },
  'custom-log': () => {
    const label = $app.querySelector('#custom-label').value.trim();
    const pts = Math.round(Number($app.querySelector('#custom-pts').value));
    if (!label || !(pts > 0)) return toast('Add a description and points');
    document.activeElement?.blur();
    addEntry({ kind: 'earn', questId: null, cat: 'other', label, pts: Math.min(pts, 30) }, `+${Math.min(pts, 30)} · ${label}`);
  },
  'save-checkin': () => {
    const v = readCheckin();
    if (v.screenMin == null) return toast('Add yesterday\'s screen time first');
    if (v.sleepH == null) return toast('Add how many hours you slept');
    const yKey = addDays(today(), -1);
    const r = checkinPoints(v, yKey);
    const ex = compute().P[prefs.me].checkinToday;
    if (ex) store.removeEntry(ex.id);
    document.activeElement?.blur();
    addEntry({ kind: 'checkin', label: `Check-in: ${fmtMin(v.screenMin)} screen, ${v.sleepH}h sleep`, pts: r.pts, screenMin: v.screenMin, sleepH: v.sleepH, phoneOut: v.phoneOut, onTime: v.onTime, screenDay: yKey },
      `${signed(r.pts)} · check-in saved`);
  },
  slip: (d) => {
    const t = (data.settings.treats || []).find((x) => x.id === d.id); if (!t || !t.slip) return;
    const st = treatState(t, compute());
    openModal({ title: `Log a slip: −${st.slip}`, body: `<p>${esc(t.label)}. ${st.capped ? 'You\'re over this week\'s limit, so it counts double. ' : ''}Planned ahead, it would have cost ${t.price}. Honesty keeps the game fair.</p>`,
      actions: [{ label: 'Cancel' }, { label: `Log −${st.slip}`, danger: true, run: () => { addEntry({ kind: 'slip', treatId: t.id, label: t.label, pts: st.slip, over: st.capped }, `−${st.slip} · ${t.label}`); } }] });
  },
  plan: (d) => {
    const t = (data.settings.treats || []).find((x) => x.id === d.id); if (!t) return;
    const c = compute(), st = treatState(t, c);
    if (st.locked) return toast(`Unlocks at rank ${RANKS[t.rank].r}`);
    if (st.capped) return toast(`Weekly limit reached (${t.cap})`);
    if (st.notToday) return toast('Drinks can only be planned Friday to Sunday');
    if (st.poor) return toast(`You need ${st.price - c.P[c.me].bal} more pts`);
    openModal({ title: `Plan it for ${st.price} pts?`, body: `<p>${esc(t.label)}. You'll have ${c.P[c.me].bal - st.price} left, and ${t.cap - st.used - 1} more of these allowed this week. Enjoy it, no guilt.</p>`,
      actions: [{ label: 'Cancel' }, { label: 'Plan it', primary: true, run: () => { addEntry({ kind: 'spend', treatId: t.id, label: t.label, pts: st.price }, `−${st.price} · ${t.label} (planned)`); } }] });
  },
  del: (d) => {
    const e = data.entries.find((x) => x.id === d.id); if (!e) return;
    openModal({ title: 'Delete this entry?', body: `<p>${esc(e.label)}. This can't be undone.</p>`,
      actions: [{ label: 'Keep it' }, { label: 'Delete', danger: true, run: () => { store.removeEntry(e.id); } }] });
  },
  'write-line': () => {
    const cur = data.settings.lines?.[prefs.me]?.text || '';
    openModal({ title: `A line for ${nameOf(other(prefs.me))}`, body: `<textarea class="input" id="line-in" rows="4" maxlength="240" placeholder="A line of a poem, a note, anything…">${esc(cur)}</textarea>`,
      actions: [{ label: 'Cancel' }, { label: 'Leave it', primary: true, run: () => {
        const text = $modal.querySelector('#line-in').value.trim();
        store.updateSettings({ lines: { ...(data.settings.lines || {}), [prefs.me]: text ? { text, ts: Date.now() } : null } });
        toast('Line left');
      } }] });
  },
  'save-settings': () => { store.updateSettings(settingsFromForm()); document.activeElement?.blur(); toast('Saved'); },
  'add-row': (d) => {
    const f = settingsFromForm();
    if (d.list === 'quests') f.quests.push({ id: uid(), label: 'New quest', pts: 10, cat: 'life', for: 'both', max: 1 });
    else f.treats.push({ id: uid(), label: 'New treat', group: 'fun', price: 20, weekend: 15, slip: 40, cap: 2, rank: 0 });
    store.updateSettings(f);
  },
  'del-row': (d) => { const f = settingsFromForm(); f[d.list] = f[d.list].filter((x) => x.id !== d.id); store.updateSettings(f); },
  theme: (d) => { prefs.theme = d.theme; savePrefs(); render(); },
  'switch-side': () => { prefs.me = other(prefs.me); prefs.theme = prefs.me === 'p2' ? 'd' : 'e1'; savePrefs(); tab = 'home'; render(); },
  'copy-code': async () => {
    try { await navigator.clipboard.writeText(prefs.code); toast('Pairing code copied. Send it to your partner.'); }
    catch { openModal({ title: 'Pairing code', body: `<p class="code">${esc(prefs.code)}</p>`, actions: [{ label: 'Done', primary: true }] }); }
  },
  reset: () => openModal({ title: 'Log out this phone?', body: '<p>Your shared data stays safe in the space. You can rejoin with the pairing code.</p>',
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
  const f = document.activeElement;
  if (f && f !== el && f.matches && f.matches('input, textarea, select') && !el.matches('input, textarea, select') && !el.closest('label')) f.blur();
});
// live points preview on the check-in form
$app.addEventListener('input', (e) => {
  if (!e.target.closest('#checkin-form')) return;
  const pv = $app.querySelector('#ci-preview');
  if (pv) pv.innerHTML = previewHtml(readCheckin(), addDays(today(), -1));
});
$app.addEventListener('change', (e) => {
  if (e.target.matches('#checkin-form input[type="checkbox"]')) {
    const pv = $app.querySelector('#ci-preview');
    if (pv) pv.innerHTML = previewHtml(readCheckin(), addDays(today(), -1));
  }
});

// ================= boot =================
async function connect() {
  $app.innerHTML = '<div class="loading">Loading…</div>';
  try {
    store = await createStore(prefs.code);
  } catch (err) {
    console.error(err);
    store = null;
    $app.innerHTML = `<div class="onboard"><h1 class="ob-title">Can't connect</h1><p class="muted">Check your internet connection, or the Firebase setup in config.js.</p><p class="muted small">${esc(err.message || err)}</p><button class="btn primary wide" onclick="location.reload()">Try again</button></div>`;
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
