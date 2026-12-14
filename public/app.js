import { createStore, newCode, uid, migrateSettings } from './store.js';
import {
  dayKey, parseDay, addDays, weekKey, isWeekend, fmtMin, signed, other, DAY_NAMES,
  RANKS, questMult, CAT, workoutPoints, checkinPoints, compute as computeAll, BONUS, CHALLENGE_POT,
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
let reviewWeek = null;
let planWeek = null;
let pendingRender = false;
const onboard = { step: 'side', me: null, myName: '', partnerName: '', joinCode: '' };
const theme = () => document.body.dataset.theme;
const isD = () => theme() === 'd';
const today = () => dayKey(Date.now());
const compute = () => computeAll(data.settings, data.entries, prefs.me);
const nameOf = (p) => (data.settings.names?.[p] || (p === prefs.me ? 'You' : 'Partner'));
const myQuests = () => (data.settings.quests || []).filter((q) => q.for === 'both' || q.for === prefs.me || !q.for);
const rankName = (i) => (isD() ? RANKS[i].d : RANKS[i].e1);
const bar = (v, max, cls = '') => `<div class="bar ${cls}"><i style="width:${Math.max(0, Math.min(100, (v / Math.max(1, max)) * 100))}%"></i></div>`;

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
  const views = { home: isD() ? homeD : homeE1, quests: screenQuests, check: screenCheck, shop: screenShop, week: screenWeek, settings: screenSettings, rules: screenRules };
  $app.innerHTML = (views[tab] || views.home)(c) + nav();
  afterRender(c);
}
document.addEventListener('focusout', () => setTimeout(() => { if (pendingRender) render(); }, 0));

function afterRender(c) {
  const my = c.P[c.me];
  // App icon badge = what's left of today's Daily Minimum (iPhone home-screen apps with notifications on).
  const left = (my.checkinToday ? 0 : 1) + (c.weekend || my.bodyDays.has(c.today) ? 0 : 1);
  try { if ('setAppBadge' in navigator) (left ? navigator.setAppBadge(left) : navigator.clearAppBadge()).catch(() => {}); } catch { /* unsupported */ }
  // "Achievement unlocked" toasts, once per badge per phone
  try {
    const key = `pc:badges:${prefs.code}:${prefs.me}`;
    const seen = new Set(JSON.parse(localStorage.getItem(key) || '[]'));
    const got = my.badges.filter((b) => b.got).map((b) => b.id);
    const fresh = my.badges.filter((b) => b.got && !seen.has(b.id));
    if (seen.size === 0 && !localStorage.getItem(key)) { localStorage.setItem(key, JSON.stringify(got)); return; }
    if (fresh.length) {
      localStorage.setItem(key, JSON.stringify(got));
      setTimeout(() => toast(`Achievement unlocked: ${fresh[0].name} (+${fresh[0].xp} XP)`), 600);
      notifyPartner(`${nameOf(prefs.me)} unlocked "${fresh[0].name}"`);
    }
  } catch { /* storage unavailable */ }
}

function nav() {
  const L = isD()
    ? { home: 'Counter', quests: 'Doses', check: 'Check-up', shop: 'Shelf', week: 'Ledger' }
    : { home: 'ARC', quests: 'QUESTS', check: 'CHECK-IN', shop: 'SHOP', week: 'WEEK' };
  return `<nav class="nav"><div class="nav-inner">${Object.entries(L).map(([k, v]) =>
    `<button class="nav-btn${tab === k ? ' on' : ''}" data-act="tab" data-tab="${k}" aria-current="${tab === k ? 'page' : 'false'}">${v}</button>`).join('')}</div></nav>`;
}
const gear = () => `<button class="icon-btn" data-act="tab" data-tab="settings" aria-label="Settings"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg></button>`;

// ---------- shared home cards ----------
function minimumCard(c) {
  const my = c.P[c.me], st = my.stake;
  const ck = !!my.checkinToday, body = my.bodyDays.has(c.today);
  const rows = [
    [ck, isD() ? 'Morning check-up' : 'Morning check-in', 'check'],
    c.weekend ? [true, isD() ? 'Weekend: rest is part of the treatment' : 'Weekend: rest day allowed', null] : [body, isD() ? 'One body dose (workout, strength or 7k steps)' : 'One body quest (workout, strength or 7k steps)', 'quests'],
  ];
  const atRisk = st.credit - st.kept;
  return `<section class="card minimum${my.todayMet ? ' done' : ''}">
    <div class="sec-title"><span>${isD() ? 'TODAY\'S MINIMUM DOSE' : '今日のノルマ · DAILY MINIMUM'}</span><span class="tag">${c.weekend ? 'WEEKEND' : 'WEEKDAY'}</span></div>
    ${rows.map(([ok, label, go]) => `<button class="min-row" ${go && !ok ? `data-act="tab" data-tab="${go}"` : 'disabled'}><span class="tick${ok ? ' ok' : ''}" aria-hidden="true">${ok ? '✓' : ''}</span><span>${label}</span>${go && !ok ? '<span class="go">→</span>' : ''}</button>`).join('')}
    <p class="muted small">Weekly stake: <b>${st.kept}</b> of ${st.credit} kept${atRisk ? ` (−${atRisk} for missed days)` : ''}${st.forgiven ? ` · ${st.forgiven} rest token used` : ''}. Miss today and you lose ${data.settings.stakePerDay}.</p>
  </section>`;
}
function activeCard(c) {
  const w = c.P[c.me].thisWeek;
  return `<section class="card">
    <div class="sec-title"><span>${isD() ? 'ACTIVE MINUTES · THIS WEEK' : '運動 · ACTIVE MINUTES'}</span><span class="tag">${Math.round(w.eq)}/${w.target}</span></div>
    ${bar(w.eq, w.target, w.activeHit ? 'ok' : '')}
    <p class="muted small">${w.activeHit ? `Goal hit: +${BONUS.ACTIVE_BONUS}. ` : `${w.target - Math.round(w.eq)} min to go for +${BONUS.ACTIVE_BONUS}. `}Vigorous minutes count double. Strength sessions this week: ${w.strength}.</p>
  </section>`;
}
function challengeCard(c) {
  const { ch, prog } = c.challenge;
  return `<section class="card challenge">
    <div class="sec-title"><span>${isD() ? 'THIS WEEK\'S JOINT PRESCRIPTION' : '二人の試練 · COUPLE CHALLENGE'}</span><span class="tag">+${CHALLENGE_POT} POT</span></div>
    <b class="ch-title">${esc(ch.title)}</b><span class="muted small">${esc(ch.desc)}</span>
    ${['p1', 'p2'].map((w) => `<div class="ch-row"><span>${esc(nameOf(w))}</span><span class="${prog[w].ok ? 'plus' : ''}">${prog[w].ok ? '✓ ' : ''}${esc(prog[w].label)}</span></div>`).join('')}
    <p class="muted small">${ch.kind === 'avoid' ? 'Checked when the week ends.' : 'Both need to finish.'} The reward goes into the visit pot on Monday.</p>
  </section>`;
}
function potCard(c) {
  const p = c.pot, s = p.settings, target = Number(s.target) || 1000;
  const daysTo = s.date ? Math.ceil((parseDay(s.date) - parseDay(c.today)) / 864e5) : null;
  return `<section class="card pot">
    <div class="sec-title"><span>${isD() ? 'THE VISIT JAR' : '再会 · VISIT POT'}</span>${daysTo != null ? `<span class="tag">${daysTo > 0 ? `${daysTo} DAYS` : daysTo === 0 ? 'TODAY' : 'PAST'}</span>` : ''}</div>
    <b class="ch-title">${esc(s.name || 'Next visit')}</b>
    ${bar(p.amount, target, p.full ? 'ok' : '')}
    <div class="ch-row"><span>${p.amount} / ${target}</span><span class="muted small">${esc(nameOf('p1'))} ${p.byWho.p1} · ${esc(nameOf('p2'))} ${p.byWho.p2}${p.fromChallenges ? ` · challenges ${p.fromChallenges}` : ''}</span></div>
    <p class="muted small">Unlocks: ${esc(s.reward || 'a reward for the visit')}</p>
    <div class="seg">${p.full ? `<button class="btn primary" data-act="pot-claim">Claim it</button>` : `<button class="btn" data-act="pot-add">Add points</button>`}<button class="btn" data-act="tab" data-tab="settings">Edit</button></div>
  </section>`;
}
function plansToday(c) {
  const list = c.P[c.me].todayPlans;
  if (!list.length) return `<button class="link" data-act="go-plans">${isD() ? 'Write this week\'s if-then plans →' : 'Write your if-then plans for the week →'}</button>`;
  return `<section class="card"><div class="sec-title"><span>${isD() ? 'TODAY\'S PLANS' : '作戦 · TODAY\'S PLANS'}</span><span class="tag">+${BONUS.PLAN_BONUS} EACH</span></div>
    ${list.map((pl) => `<div class="plan-row${pl.done ? ' done' : ''}"><span class="tick${pl.done ? ' ok' : ''}" aria-hidden="true">${pl.done ? '✓' : ''}</span><span class="plan-txt"><small>If ${esc(pl.ifText)}</small>then ${esc(pl.thenText)}</span>${!pl.done && !pl.questId ? `<button class="btn small" data-act="plan-done" data-id="${esc(pl.id)}">Done</button>` : ''}</div>`).join('')}
    <p class="muted small">Plans linked to a quest tick themselves when you log it.</p></section>`;
}
function rankBlock(c, cls = '') {
  const my = c.P[c.me], i = my.rank, next = RANKS[i + 1];
  const segs = next ? Math.max(0, Math.min(10, Math.floor(((my.xp - RANKS[i].min) / (next.min - RANKS[i].min)) * 10))) : 10;
  return `<section class="meter-wrap ${cls}">
    <div class="meter-top"><span>${next ? `${isD() ? 'NEXT TITLE' : 'POWER TO RANK'} ${next.r} · ${esc(rankName(i + 1)).toUpperCase()}` : 'MAX RANK'}</span><span>${Math.max(0, my.xp)}${next ? ' / ' + next.min : ''} XP</span></div>
    <div class="meter">${Array.from({ length: 10 }, (_, k) => `<i class="${k < segs ? 'f' : ''}${k === segs - 1 ? ' last' : ''}"></i>`).join('')}</div>
    <div class="meter-sub"><span>${next ? `Next perk: ${esc(next.perk)}` : esc(RANKS[i].perk)}</span></div>
    <div class="meter-sub"><span>${my.bal} pts to spend</span><span>Habit days: ${my.metDays} / 66</span></div>
  </section>`;
}
function questTiles(c) {
  const my = c.P[c.me];
  return myQuests().filter((q) => q.cat === 'body' || q.cat === 'mind').slice(0, 6).map((q) => ({ q, n: my.todayCounts[q.id] || 0, mult: questMult(my.rank) }));
}

// ----- E1: Training Arc (dark manga) -----
function homeE1(c) {
  const my = c.P[c.me], th = c.P[c.them];
  const diff = my.week - th.week;
  const bubble = diff < 0 ? `${-diff} behind. Not done yet!` : diff > 0 ? `${diff} ahead. Keep the pressure on!` : 'Dead even. Your move.';
  const tints = ['var(--tint2)', 'var(--tint3)', 'var(--tint4)'];
  const panels = questTiles(c).map(({ q, n, mult }, i) => {
    const span = (i % 4 === 0 || i % 4 === 3) ? ' span2' : '';
    return `<button class="mp${span}" style="background:${n ? 'var(--tint1)' : tints[i % 3]}" data-act="log" data-id="${esc(q.id)}">
      <span class="mp-cat">${CAT[q.cat] || ''}</span><span class="mp-name">${esc(q.label)}</span><span class="mp-pts">${q.type === 'minutes' ? (q.id === 'strength' ? '+20' : 'by minutes') : '+' + Math.round(q.pts * mult)}</span>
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
  ${plansToday(c)}
  ${activeCard(c)}
  ${challengeCard(c)}
  ${potCard(c)}
  ${rankBlock(c)}
  <section><div class="sec-title"><span>今日の修行 · TODAY'S QUESTS</span><button class="link" data-act="tab" data-tab="quests">ALL →</button></div>
    <div class="mgrid">${panels}</div></section>
  <div class="links-row"><button class="link" data-act="go-badges">Achievements →</button><button class="link" data-act="tab" data-tab="rules">Rulebook →</button></div>`;
}

// ----- D: The Apothecary -----
function homeD(c) {
  const my = c.P[c.me], th = c.P[c.them];
  const line = data.settings.lines?.[c.them];
  const doses = questTiles(c).map(({ q, n, mult }) =>
    `<button class="dose${n ? ' taken' : ''}" data-act="log" data-id="${esc(q.id)}">${capsule(n)}<span class="dose-name">${esc(q.label)}</span><span class="dose-pts">${n ? '✓' : q.type === 'minutes' ? (q.id === 'strength' ? '+20' : 'min') : '+' + Math.round(q.pts * mult)}</span></button>`).join('');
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
  ${plansToday(c)}
  ${activeCard(c)}
  ${challengeCard(c)}
  ${potCard(c)}
  ${rankBlock(c, 'd-meter')}
  <section><div class="sec-title"><span>TODAY'S DOSES · EARN</span><button class="link" data-act="tab" data-tab="quests">All →</button></div><div class="doses">${doses}</div></section>
  <div class="links-row"><button class="link" data-act="go-badges">Achievements →</button><button class="link" data-act="tab" data-tab="rules">The Formulary →</button></div>`;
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
      const ptsLabel = q.type === 'minutes' ? (q.id === 'strength' ? '+20' : 'min') : `+${Math.round(q.pts * m)}`;
      const sub = full ? 'Done for today' : q.type === 'minutes' ? (q.id === 'strength' ? '20+ min session · once a day' : 'Log minutes: 30 moderate = 20 pts, vigorous counts double') : q.id === 'steps' ? 'Can log itself from iPhone Health (Settings → Automatic steps)' : n ? `${n}/${max} today` : max > 1 ? `Up to ${max}× a day` : 'Once a day';
      return `<button class="item${full ? ' locked' : ''}" data-act="log" data-id="${esc(q.id)}"><span class="item-main">${esc(q.label)}<small>${sub}</small></span><span class="pts plus">${ptsLabel}</span></button>`;
    }).join('')}</div>`;
  }).join('');
  return `<h2 class="screen-title">${isD() ? 'Doses' : 'QUESTS'}</h2>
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
function checkinTarget(c) {
  // Missed yesterday? You can still fill it in until noon.
  const my = c.P[c.me], y = addDays(c.today, -1);
  const canBackfill = new Date().getHours() < 12 && !my.checkinDays.has(y) && y >= dayKey(data.settings.createdAt || Date.now());
  return { canBackfill, y };
}
function screenCheck(c) {
  const my = c.P[c.me];
  const { canBackfill, y } = checkinTarget(c);
  const forDay = canBackfill && checkinFor === 'yesterday' ? y : c.today;
  const ex = my.checkinByDay[forDay];
  const screenDay = addDays(forDay, -1);
  const allow = isWeekend(screenDay) ? my.diff.screenWeekend : my.diff.screenWeekday;
  const base = isWeekend(screenDay) ? data.settings.screen.weekend : data.settings.screen.weekday;
  const v = ex || { screenMin: null, sleepH: null, phoneOut: false, onTime: false };
  const h = v.screenMin != null ? Math.floor(v.screenMin / 60) : '', mm = v.screenMin != null ? v.screenMin % 60 : '';
  const slips = (data.settings.treats || []).filter((t) => t.slip).map((t) => {
    const st = treatState(t, c);
    return `<button class="item slip-item" data-act="slip" data-id="${esc(t.id)}"><span class="item-main">${esc(t.label)}<small>${st.used}/${t.cap} this week${st.capped ? ' · over the limit: double penalty' : ''}</small></span><span class="pts minus">−${st.slip}</span></button>`;
  }).join('');
  return `<h2 class="screen-title">${isD() ? 'Check-up' : 'CHECK-IN'}</h2>
  ${canBackfill ? `<div class="seg"><button class="btn${checkinFor !== 'yesterday' ? ' primary' : ''}" data-act="ci-for" data-v="today">Today</button><button class="btn${checkinFor === 'yesterday' ? ' primary' : ''}" data-act="ci-for" data-v="yesterday">Yesterday (until 12:00)</button></div>
  <p class="muted small">You missed yesterday's check-in. Fill it in before noon to save that day's stake.</p>` : ''}
  <div class="card" id="checkin-form" data-allow="${allow}">
    <h3 class="sub-title">${ex ? 'Check-in done (you can edit it)' : forDay === c.today ? 'Morning check-in' : 'Yesterday\'s check-in'}</h3>
    <p class="muted small">Screen time for ${parseDay(screenDay).toLocaleDateString('en-GB', { weekday: 'long' })}: allowance ${fmtMin(allow)}${allow !== base ? ` (your rank makes it ${base - allow} min stricter)` : ''}. Use iPhone Settings → Screen Time, and leave out calls and FaceTime with each other.</p>
    <div class="field"><span>Phone screen time</span>
      <div class="row-form"><input class="input pts-in" id="ci-h" type="number" inputmode="numeric" min="0" max="24" value="${h}" placeholder="h" aria-label="Hours"><span>h</span><input class="input pts-in" id="ci-m" type="number" inputmode="numeric" min="0" max="59" value="${mm}" placeholder="min" aria-label="Minutes"><span>min</span></div></div>
    <label class="field"><span>Hours slept</span><input class="input pts-in" id="ci-sleep" type="number" inputmode="decimal" step="0.5" min="0" max="16" value="${v.sleepH ?? ''}"></label>
    <label class="check"><input type="checkbox" id="ci-phone"${v.phoneOut ? ' checked' : ''}><span>Phone stayed out of bed</span></label>
    <label class="check"><input type="checkbox" id="ci-ontime"${v.onTime ? ' checked' : ''}><span>Went to bed within 30 min of my usual time</span></label>
    <div id="ci-preview" class="preview">${previewHtml(v, allow)}</div>
    <button class="btn primary wide" data-act="save-checkin" data-day="${forDay}">${ex ? 'Update check-in' : 'Save check-in'}</button>
  </div>
  <h3 class="sub-title">${isD() ? 'Side effects · log a slip' : 'SLIPS · be honest'}</h3>
  <p class="muted small">Happened without planning it? Log it here. Slips cost about double the planned price in the ${isD() ? 'Shelf' : 'shop'}, and double again once you're over the weekly limit.</p>
  <div class="list">${slips}</div>`;
}
let checkinFor = 'today';
function readCheckin() {
  const q = (id) => $app.querySelector(id);
  const hh = q('#ci-h')?.value, mm = q('#ci-m')?.value, sl = q('#ci-sleep')?.value;
  const screenMin = hh === '' && mm === '' ? null : (Number(hh) || 0) * 60 + (Number(mm) || 0);
  return { screenMin, sleepH: sl === '' ? null : Number(sl), phoneOut: !!q('#ci-phone')?.checked, onTime: !!q('#ci-ontime')?.checked };
}
function previewHtml(v, allow) {
  const r = checkinPoints(v, allow);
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
  return `<h2 class="screen-title">${isD() ? 'The Shelf' : 'SHOP'}</h2>
  <p class="muted">Plan a treat ahead and it's cheaper than slipping. You have <b>${my.bal}</b> pts. ${c.weekend ? 'Weekend prices are on.' : 'Weekend prices start Saturday.'}</p>
  ${potCard(c)}
  ${html}`;
}

// ----- WEEK / Ledger: review, plans, achievements, history -----
function screenWeek(c) {
  const subs = { review: isD() ? 'Review' : 'REVIEW', plans: isD() ? 'Plans' : 'PLANS', badges: isD() ? 'Badges' : 'BADGES', history: isD() ? 'History' : 'LOG' };
  const body = { review: weekReview, plans: weekPlans, badges: weekBadges, history: weekHistory }[weekSub](c);
  return `<div class="title-row"><h2 class="screen-title">${isD() ? 'The Ledger' : 'WEEK'}</h2>${gear()}</div>
  <div class="subtabs">${Object.entries(subs).map(([k, v]) => `<button class="sub${weekSub === k ? ' on' : ''}" data-act="sub" data-v="${k}">${v}</button>`).join('')}</div>
  ${body}`;
}

function weekReview(c) {
  const lastWk = addDays(c.thisWeek, -7);
  const wk = reviewWeek && c.weeks.includes(reviewWeek) ? reviewWeek : (parseDay(c.today).getDay() === 1 && c.weeks.includes(lastWk) ? lastWk : c.thisWeek);
  const recent = c.weeks.slice(-4);
  const label = (k) => (k === c.thisWeek ? 'This week' : k === addDays(c.thisWeek, -7) ? 'Last week' : parseDay(k).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }));
  const res = c.results.find((r) => r.wk === wk);
  const cs = c.challengeStatus(wk);
  const col = (who) => {
    const p = c.P[who], w = p.weekStat[wk];
    if (!w) return '';
    const avgScreen = w.screenN ? Math.round(w.screenSum / w.screenN) : null;
    const avgSleep = w.sleepN ? (w.sleepSum / w.sleepN).toFixed(1) : null;
    const slipNames = w.slips.map((id) => data.settings.treats.find((t) => t.id === id)?.label || id);
    return `<div class="card rv-col"><b>${esc(nameOf(who))}</b><span class="big">${p.weekly[wk] || 0} XP</span>
      <span>Active ${Math.round(w.eq)}/${w.target} min</span>${bar(w.eq, w.target, w.activeHit ? 'ok' : '')}
      <span>Strength ${w.strength}× · 7k steps ${w.steps}d</span>
      <span>Minimum met ${w.stake.metN}/7</span>
      <span>Screen ${avgScreen != null ? fmtMin(avgScreen) + ' avg' : '–'} · under ${w.under}×</span>
      <span>Sleep ${avgSleep != null ? avgSleep + 'h avg' : '–'} · on time ${w.bed}×</span>
      <span>Plans kept ${w.plansKept}/${w.plansPlanned}</span>
      <span class="${slipNames.length ? 'minus' : 'plus'}">${slipNames.length ? `Slips: ${esc(slipNames.join(', '))}` : 'No slips'}</span></div>`;
  };
  const me = c.P[c.me].weekStat[wk];
  const chart = me ? `<div class="card"><h3 class="sub-title">Your days</h3><div class="daychart">${me.days.map((d, i) => `<div class="dc-col"><div class="dc-bars"><i class="dc-a" style="height:${Math.min(100, (d.eq / 60) * 100)}%" title="${Math.round(d.eq)} active min"></i><i class="dc-s${d.screen != null && d.allow != null && d.screen > d.allow ? ' over' : ''}" style="height:${d.screen != null ? Math.min(100, (d.screen / 300) * 100) : 0}%" title="screen ${d.screen ?? '–'} min"></i></div><span class="${d.met ? 'plus' : ''}">${DAY_NAMES[i][0]}</span></div>`).join('')}</div>
    <p class="muted small"><span class="key a"></span> active minutes <span class="key s"></span> screen time (red = over allowance). Green day letter = minimum met.</p></div>` : '';
  return `<div class="seg wrap">${recent.map((k) => `<button class="btn small${k === wk ? ' primary' : ''}" data-act="review-week" data-v="${k}">${label(k)}</button>`).join('')}</div>
  ${res ? `<div class="card"><span class="kicker">RESULT</span><p class="line-text small">${res.champ ? `${esc(nameOf(res.champ))} won the week (+${BONUS.CHAMP_BONUS}).` : 'A tie.'} ${res.team ? `Team bonus: +${BONUS.TEAM_BONUS} each.` : `No team bonus (needs ${BONUS.TEAM_DAYS}+ minimum days each).`} Challenge "${esc(res.challenge.ch.title)}": ${res.challenge.done ? `done, +${CHALLENGE_POT} to the pot.` : 'missed.'}</p></div>`
    : `<div class="card"><span class="kicker">IN PROGRESS</span><p class="line-text small">Challenge "${esc(cs.ch.title)}": ${esc(nameOf('p1'))} ${esc(cs.prog.p1.label)}, ${esc(nameOf('p2'))} ${esc(cs.prog.p2.label)}. Results land on Monday.</p></div>`}
  <div class="rv-grid">${col(c.me)}${col(c.them)}</div>
  ${chart}
  ${suggestions(c, wk)}`;
}
function suggestions(c, wk) {
  const p = c.P[c.me], w = p.weekStat[wk];
  if (!w) return '';
  const out = [];
  const counts = {};
  for (const id of w.slips) counts[id] = (counts[id] || 0) + 1;
  for (const [id, n] of Object.entries(counts)) {
    const t = data.settings.treats.find((x) => x.id === id);
    if (t && n >= 2 && t.cap > 1) out.push([`${t.label} slipped ${n}× this week.`, `Lower its weekly limit to ${t.cap - 1}`, `cap|${id}|${t.cap - 1}`]);
  }
  if (w.eq < w.target) out.push([`${Math.round(w.target - w.eq)} active minutes short.`, 'Write an if-then plan for cardio', 'plans']);
  if (w.screenN && w.under < Math.ceil(w.screenN / 2)) out.push(['Screen time went over the allowance on most days.', 'Set an iPhone Screen Time limit on your top app (Settings → Screen Time → App Limits)', null]);
  if (w.checkins && w.bed < Math.ceil(w.checkins / 2)) out.push(['Bedtimes were irregular.', 'Pick one fixed bedtime and add it as a plan', 'plans']);
  if (!w.plansPlanned) out.push(['No if-then plans this week.', 'Write 2–3 for next week', 'plans']);
  if (!out.length) out.push(['Strong week.', 'Keep the same plan', null]);
  return `<div class="card"><h3 class="sub-title">${isD() ? 'Pharmacist\'s notes' : 'SENSEI\'S NOTES'}</h3>${out.map(([t, a, act]) => `<div class="sugg"><span>${esc(t)}</span>${act ? `<button class="btn small" data-act="sugg" data-v="${esc(act)}">${esc(a)}</button>` : `<small class="muted">${esc(a)}</small>`}</div>`).join('')}</div>`;
}

function weekPlans(c) {
  const next = addDays(c.thisWeek, 7);
  const wk = planWeek || (c.weekend ? next : c.thisWeek);
  const mine = c.P[c.me].plans.filter((p) => p.week === wk);
  const theirs = c.P[c.them].plans.filter((p) => p.week === wk);
  const st = c.P[c.me].plansByWeek[wk];
  const row = (pl, own) => `<div class="item static"><span class="item-main"><small>${pl.days.map((d) => DAY_NAMES[d]).join(' · ')}</small>If ${esc(pl.ifText)}, then ${esc(pl.thenText)}</span>${own ? `<button class="x" data-act="del" data-id="${esc(pl.id)}" aria-label="Delete plan">×</button>` : ''}</div>`;
  return `<div class="seg"><button class="btn small${wk === c.thisWeek ? ' primary' : ''}" data-act="plan-week" data-v="${c.thisWeek}">This week</button><button class="btn small${wk === next ? ' primary' : ''}" data-act="plan-week" data-v="${next}">Next week</button></div>
  <p class="muted small">Plans that say exactly when and where ("If it's 7:30 on a weekday, then I run before work") work far better than "I'll exercise more". Each one you keep pays +${BONUS.PLAN_BONUS}. Max 5 a week.</p>
  ${st && wk === c.thisWeek ? `<p class="muted small">Kept so far: ${st.kept}/${st.planned}</p>` : ''}
  <div class="list">${mine.map((p) => row(p, true)).join('') || '<p class="muted small">No plans yet for this week.</p>'}</div>
  ${mine.length < 5 ? `<div class="card" id="plan-form">
    <h3 class="sub-title">New plan</h3>
    <label class="field"><span>If… (when and where)</span><input class="input" id="pl-if" maxlength="80" placeholder="it's 7:30 on a weekday"></label>
    <label class="field"><span>then I will…</span><select class="input" id="pl-q">${myQuests().map((q) => `<option value="${esc(q.id)}">${esc(q.label)}</option>`).join('')}<option value="">Something else (type it)</option></select></label>
    <input class="input" id="pl-then" maxlength="80" placeholder="Only if 'something else': what will you do?">
    <div class="days">${DAY_NAMES.map((d, i) => `<label class="day-chip"><input type="checkbox" value="${i}"${i < 5 ? ' checked' : ''}><span>${d}</span></label>`).join('')}</div>
    <button class="btn primary wide" data-act="plan-add" data-week="${wk}">Add plan</button>
  </div>` : ''}
  <h3 class="sub-title">${esc(nameOf(c.them))}'s plans</h3>
  <div class="list">${theirs.map((p) => row(p, false)).join('') || '<p class="muted small">None yet.</p>'}</div>`;
}

function weekBadges(c) {
  const my = c.P[c.me], th = c.P[c.them];
  const got = my.badges.filter((b) => b.got).length;
  return `<p class="muted">${got}/${my.badges.length} unlocked · ${esc(nameOf(c.them))}: ${th.badges.filter((b) => b.got).length}/${th.badges.length}. Each one gives XP once.</p>
  <div class="badges">${my.badges.map((b) => `<div class="badge${b.got ? ' got' : ''}"><span class="b-icon" aria-hidden="true">${b.got ? '★' : '☆'}</span><b>${esc(b.name)}</b><small>${esc(b.desc)}</small><span class="b-xp">+${b.xp} XP</span></div>`).join('')}</div>`;
}

function weekHistory(c) {
  const theirLine = data.settings.lines?.[c.them], myLine = data.settings.lines?.[c.me];
  const groups = new Map();
  const shown = data.entries.filter((e) => !['plan', 'plandone', 'stepcount'].includes(e.kind)).slice(0, 400);
  for (const e of shown) {
    const k = e.day || dayKey(e.ts);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(e);
  }
  const t0 = c.today, yest = addDays(t0, -1);
  const label = (k) => (k === t0 ? 'Today' : k === yest ? 'Yesterday' : parseDay(k).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }));
  const tagOf = (e) => ({ earn: e.auto ? 'auto' : 'quest', checkin: 'check-in', spend: 'planned', slip: 'slip', pot: 'visit pot', potclaim: 'pot claimed' }[e.kind] || '');
  const list = [...groups.entries()].map(([k, es]) => `<h3 class="day">${label(k)}</h3>` + es.map((e) => {
    const mine = e.who === c.me;
    const time = new Date(e.ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    const negKinds = ['spend', 'slip', 'pot'];
    const val = e.kind === 'potclaim' ? 0 : negKinds.includes(e.kind) ? -Math.abs(e.pts) : Number(e.pts);
    return `<div class="item static ${mine ? 'mine' : 'theirs'}"><span class="item-main"><small>${time} · ${esc(nameOf(e.who))} · ${tagOf(e)}</small>${esc(e.label)}</span>
      <span class="pts ${val < 0 ? 'minus' : 'plus'}">${e.kind === 'potclaim' ? '★' : signed(val)}</span>
      ${mine ? `<button class="x" data-act="del" data-id="${esc(e.id)}" aria-label="Delete entry">×</button>` : ''}</div>`;
  }).join('')).join('');
  return `<div class="card lines">
    <span class="kicker">FROM ${esc(nameOf(c.them)).toUpperCase()}</span>
    <p class="line-text">${theirLine?.text ? esc(theirLine.text) : 'Nothing yet.'}</p>
    <span class="kicker">YOUR LINE</span>
    <p class="line-text small">${myLine?.text ? esc(myLine.text) : 'You haven\'t left one yet.'}</p>
    <button class="btn" data-act="write-line">${myLine?.text ? 'Write a new line' : 'Leave a line'}</button>
  </div>
  <p class="muted small">Stake, bonuses, plans and achievements are added to your totals automatically and don't appear here.</p>
  ${list || '<p class="muted">Nothing logged yet.</p>'}`;
}

// ----- Rulebook -----
const SOURCES = [
  ['Patel et al. 2016, Annals of Internal Medicine: loss-framed incentives', 'https://pubmed.ncbi.nlm.nih.gov/26881417/'],
  ['Patel et al. 2019, JAMA Internal Medicine: STEP UP trial (competition)', 'https://pubmed.ncbi.nlm.nih.gov/31498375/'],
  ['Jackson et al. 2015, JAMA Internal Medicine: partners change together', 'https://discovery-pp.ucl.ac.uk/1460730/2/Jackson.2015_-_The_influence_of_partner%27s_behaviour...-1.pdf'],
  ['Coelho do Vale et al. 2016, J. Consumer Psychology: planned hedonic deviations', 'https://research.tilburguniversity.edu/en/publications/the-benefits-of-behaving-badly-on-occasion-successful-regulation-/'],
  ['Lally et al. 2010, Eur. J. Social Psychology: how habits form', 'https://core.ac.uk/download/70653523.pdf'],
  ['Gollwitzer & Sheeran 2006: implementation intentions (if-then plans) meta-analysis', 'https://search.worldcat.org/title/Implementation-Intentions-and-Goal-Achievement:-A-Metaanalysis-of-Effects-and-Processes/oclc/4922448186'],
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
    ['The weekly stake', `Every Monday you both get ${s.stakePerDay * 7} pts up front (${s.stakePerDay} a day). Each day you miss your Daily Minimum, you lose that day's ${s.stakePerDay}. In a 281-person trial, a "lose it if you miss" incentive beat a "win it if you hit" one, and only the loss version clearly worked.`],
    ['The Daily Minimum', 'Weekdays: the check-in plus one body quest (cardio, strength or 7,000 steps). Weekends: just the check-in, because getting your weekly exercise in one or two days gives similar health benefits. Missed the check-in? You can fill in yesterday until noon.'],
    ['Exercise in minutes', `Cardio is logged in minutes: 30 moderate minutes = 20 pts, vigorous minutes count double (WHO counts 75 vigorous ≈ 150 moderate), up to 40 pts a session. Strength is a flat 20 for a 20+ minute session (WHO: 2+ days a week). Hitting your weekly active goal pays +${BONUS.ACTIVE_BONUS}. Around 7,000 steps a day is where most of the health benefit shows up, so that's the steps quest.`],
    ['Gradually harder', 'As your rank rises, the game tightens: the weekly active goal climbs from 150 to 300 minutes (the WHO range) and your screen-time allowance shrinks. You can switch this off in Settings.'],
    ['The morning check-in', 'Screen time under your allowance earns up to +10; every 10 minutes over costs −2 (max −40). Sleep 7–9h +5. Phone out of bed +5 (each hour of screens in bed was linked to 24 minutes less sleep). Bed within 30 min of your usual time +5 (regular sleep timing predicted lower mortality better than sleep length).'],
    ['If-then plans', `Write up to 5 plans a week like "If it's 7:30 on a weekday, then I run". Each one you keep pays +${BONUS.PLAN_BONUS}. Across 94 studies, if-then plans had a medium-to-large effect on actually reaching goals.`],
    ['Treats: plan them, don\'t slip', 'Planned treats cost about half of what an unplanned slip costs. Planned breaks kept people more motivated and in control than rigid rules did. Every treat has a weekly limit, and slips past the limit cost double.'],
    ['Why sugar, takeout and drinks cost what they cost', 'The WHO says to keep free sugars under 10% of energy, ideally about 25 g a day; one soda can be 40 g. Fast food and ultra-processed food were linked to 32 health harms in a 10-million-person review. For alcohol the WHO says no amount is safe, so drinks can only be planned Friday to Sunday, max 4 a week.'],
    ['Doing it together', `Each finished week, the higher score gets +${BONUS.CHAMP_BONUS}, and if you both hit your minimum on ${BONUS.TEAM_DAYS}+ days you each get +${BONUS.TEAM_BONUS}. Every week there's a new couple challenge, and finishing it puts +${CHALLENGE_POT} into your shared visit pot. Competition was the setup that worked best in the STEP UP trial, and people are more likely to change a habit when their partner changes it too.`],
    ['Ranks & achievements', 'XP is everything earned minus slips (planned treats don\'t cost XP). Ranks unlock rest tokens, bigger treats and multipliers, and make the goals harder. Achievements pay XP once. The habit counter aims for 66 days, the average time for a daily habit to become automatic; missing a single day didn\'t undo progress, which is why rest tokens exist.'],
  ];
  const ranks = RANKS.map((r, i) => `<div class="item static"><span class="item-main">${r.r} · ${esc(rankName(i))}<small>${esc(r.perk)}</small></span><span class="pts">${r.min}</span></div>`).join('');
  return `<div class="title-row"><h2 class="screen-title">${isD() ? 'The Formulary' : 'RULEBOOK'}</h2>${gear()}</div>
  ${rules.map(([t, b]) => `<div class="card"><h3 class="sub-title">${t}</h3><p class="rule">${b}</p></div>`).join('')}
  <h3 class="sub-title">Ranks</h3><div class="list">${ranks}</div>
  <h3 class="sub-title">Sources</h3>
  <ul class="sources">${SOURCES.map(([t, u]) => `<li><a href="${u}" target="_blank" rel="noopener">${esc(t)}</a></li>`).join('')}</ul>
  <p class="muted small">All the numbers can be changed in Settings. This is a motivation tool, not medical advice.</p>`;
}

// ----- Settings -----
function screenSettings(c) {
  const s = data.settings;
  const forSel = (v) => `<select class="input sel" data-f="for" aria-label="Who it's for">${['both', 'p1', 'p2'].map((o) => `<option value="${o}"${(v || 'both') === o ? ' selected' : ''}>${o === 'both' ? 'Both' : esc(nameOf(o))}</option>`).join('')}</select>`;
  const catSel = (v) => `<select class="input sel" data-f="cat" aria-label="Category">${['body', 'mind', 'life'].map((o) => `<option value="${o}"${(v || 'life') === o ? ' selected' : ''}>${CAT[o]}</option>`).join('')}</select>`;
  const quests = (s.quests || []).map((q) => `<div class="edit-row q-row" data-id="${esc(q.id)}" data-max="${q.max || 1}" data-type="${esc(q.type || '')}">
      <input class="input" data-f="label" value="${esc(q.label)}" maxlength="60" aria-label="Quest name">
      ${q.type === 'minutes' ? '<span class="muted small pts-in">by min</span>' : `<input class="input pts-in" data-f="pts" type="number" inputmode="numeric" min="1" max="200" value="${q.pts}" aria-label="Points">`}
      ${catSel(q.cat)}${forSel(q.for)}
      <button class="x" data-act="del-row" data-list="quests" data-id="${esc(q.id)}" aria-label="Remove ${esc(q.label)}">×</button></div>`).join('');
  const num = (f, v, lab) => `<label class="mini"><span>${lab}</span><input class="input pts-in" data-f="${f}" type="number" inputmode="numeric" min="0" max="2000" value="${v ?? ''}"></label>`;
  const treats = (s.treats || []).map((t) => `<div class="edit-row t-row" data-id="${esc(t.id)}" data-group="${esc(t.group || 'fun')}" data-rank="${t.rank || 0}" data-wo="${t.weekendOnly ? 1 : 0}">
      <input class="input" data-f="label" value="${esc(t.label)}" maxlength="60" aria-label="Treat name">
      ${num('price', t.price, 'Price')}${num('weekend', t.weekend, 'Weekend')}${num('slip', t.slip, 'Slip')}${num('cap', t.cap, 'Per week')}
      <button class="x" data-act="del-row" data-list="treats" data-id="${esc(t.id)}" aria-label="Remove ${esc(t.label)}">×</button></div>`).join('');
  const pot = s.pot || {};
  const synced = data.mode === 'synced';
  const myTokens = (data.push?.[prefs.me] || []).length;
  const origin = location.origin;
  return `<h2 class="screen-title">${isD() ? 'Settings' : 'SETUP'}</h2>
  <div class="card">
    <h3 class="sub-title">Notifications</h3>
    <p class="muted small">Reminders (10:00 check-in, 11:00 "yesterday's check-in closes at noon", 21:00 Daily Minimum, Sunday 19:00 review) and alerts when ${esc(nameOf(other(prefs.me)))} logs something. On iPhone this only works in the app opened from the home screen icon.</p>
    <p class="muted small">${!synced ? 'Needs the synced version (Firebase).' : myTokens ? `On for ${myTokens} device${myTokens > 1 ? 's' : ''} of yours.` : 'Off on this phone.'}</p>
    <button class="btn" data-act="push-on"${synced ? '' : ' disabled'}>Turn on notifications on this phone</button>
  </div>
  <div class="card">
    <h3 class="sub-title">Automatic steps (iPhone Shortcut)</h3>
    <p class="muted small">Logs the 7,000-steps quest from Apple Health every evening, without opening the app.</p>
    <ol class="steps-howto">
      <li>Open the <b>Shortcuts</b> app → <b>Automation</b> → <b>+</b> → <b>Time of Day</b>: 21:30, Daily, <b>Run Immediately</b> → Next → <b>New Blank Automation</b>.</li>
      <li>Add <b>Find Health Samples</b>: Type <b>Steps</b>, Start Date <b>is today</b>.</li>
      <li>Add <b>Calculate Statistics</b>: <b>Sum</b> of the Health Samples.</li>
      <li>Add <b>Get Contents of URL</b>: URL <code>${esc(origin)}/.netlify/functions/steps</code>, Method <b>POST</b>, Request Body <b>JSON</b> with three Text fields: <code>code</code> = <code>${esc(prefs.code)}</code>, <code>who</code> = <code>${prefs.me}</code>, <code>steps</code> = the <b>Statistics</b> result.</li>
      <li>Done. Allow Health access when it asks the first time.</li>
    </ol>
    <button class="btn" data-act="copy" data-v="${esc(`${origin}/.netlify/functions/steps`)}">Copy URL</button>
  </div>
  <div class="card">
    <h3 class="sub-title">Home screen widget</h3>
    <p class="muted small">iPhone doesn't allow widgets for web apps, so the widget runs in the free <b>Scriptable</b> app and shows your weekly scores, Daily Minimum and pot. The app icon also shows a number for what's left of today's minimum once notifications are on.</p>
    <ol class="steps-howto">
      <li>Install <b>Scriptable</b> from the App Store, tap <b>+</b>, and paste the widget script (button below).</li>
      <li>Long-press the home screen → <b>+</b> → <b>Scriptable</b> → small or medium widget → tap it → <b>Script</b>: the one you made.</li>
    </ol>
    <button class="btn" data-act="copy-widget"${synced ? '' : ' disabled'}>Copy widget script</button>
  </div>
  <div class="card">
    <h3 class="sub-title">Visit pot</h3>
    <label class="field"><span>Name</span><input class="input" id="pot-name" value="${esc(pot.name || '')}" maxlength="40"></label>
    <div class="row-form wrap">
      <label class="mini"><span>Target pts</span><input class="input pts-in" id="pot-target" type="number" min="50" max="20000" value="${pot.target || 1000}"></label>
      <label class="mini"><span>Visit date</span><input class="input" id="pot-date" type="date" value="${esc(pot.date || '')}"></label>
    </div>
    <label class="field"><span>Reward when it's full</span><input class="input" id="pot-reward" value="${esc(pot.reward || '')}" maxlength="80"></label>
  </div>
  <div class="card">
    <h3 class="sub-title">Names</h3>
    <label class="field"><span>Player 1</span><input class="input" id="name-p1" value="${esc(s.names?.p1 || '')}" maxlength="24"></label>
    <label class="field"><span>Player 2</span><input class="input" id="name-p2" value="${esc(s.names?.p2 || '')}" maxlength="24"></label>
  </div>
  <div class="card">
    <h3 class="sub-title">Rules</h3>
    <div class="row-form wrap">
      <label class="mini"><span>Stake / day</span><input class="input pts-in" id="set-stake" type="number" min="0" max="100" value="${s.stakePerDay}"></label>
      <label class="mini"><span>Active goal / wk</span><input class="input pts-in" id="set-active" type="number" min="30" max="600" value="${s.activeTarget || 150}"></label>
      <label class="mini"><span>Screen weekday</span><input class="input pts-in" id="set-swd" type="number" min="0" max="1440" value="${s.screen.weekday}"></label>
      <label class="mini"><span>Screen weekend</span><input class="input pts-in" id="set-swe" type="number" min="0" max="1440" value="${s.screen.weekend}"></label>
    </div>
    <label class="check"><input type="checkbox" id="set-harder"${s.harder !== false ? ' checked' : ''}><span>Gradually harder as ranks go up</span></label>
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
    <p class="muted">${synced ? 'Sync is on. Both phones share this space.' : 'Demo mode: data stays on this phone only. Add Firebase (see README) to sync with your partner.'}</p>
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
function openModal({ title, body = '', actions = [], onInput }) {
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
  $modal.oninput = onInput || null;
  $modal.onchange = onInput || null;
  const f = $modal.querySelector('textarea, input');
  if (f) setTimeout(() => f.focus(), 50);
}
function closeModal() { $modal.innerHTML = ''; $modal.onclick = null; $modal.oninput = null; $modal.onchange = null; if (pendingRender) render(); }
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
w.addSpacer(4);
const s = w.addText(d.me.name + " " + d.me.week + "  vs  " + d.them.week + " " + d.them.name); s.font = Font.boldSystemFont(16); s.textColor = ink;
w.addSpacer(4);
const m = w.addText(d.me.minimum ? "✓ Daily Minimum done" : "○ " + d.me.left); m.font = Font.systemFont(12); m.textColor = d.me.minimum ? new Color("#7CE3A8") : ink;
const b = w.addText(d.me.balance + " pts · rank " + d.me.rank); b.font = Font.systemFont(11); b.textColor = ink;
if (config.widgetFamily !== "small") { const p = w.addText("Pot " + d.pot.amount + "/" + d.pot.target + (d.pot.days != null ? " · " + d.pot.days + " days" : "")); p.font = Font.systemFont(11); p.textColor = ink; }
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
  const old = Object.fromEntries((s.quests || []).map((q) => [q.id, q]));
  const quests = readRows('.q-row', ['pts']).map(({ row, o }) => ({ ...old[o.id], ...o, pts: Math.max(1, o.pts || old[o.id]?.pts || 10), max: Number(row.dataset.max) || 1, ...(row.dataset.type ? { type: row.dataset.type } : {}) }));
  const treats = readRows('.t-row', ['price', 'weekend', 'slip', 'cap']).map(({ row, o }) => ({
    ...o, price: o.price ?? 0, weekend: o.weekend ?? o.price ?? 0, slip: o.slip || null, cap: Math.max(1, o.cap || 1),
    group: row.dataset.group, rank: Number(row.dataset.rank) || 0, weekendOnly: row.dataset.wo === '1',
  }));
  const q = (id) => $app.querySelector(id);
  const n = (id, d) => { const v = q(id)?.value; return v === undefined || v === '' ? d : Math.max(0, Math.round(Number(v))); };
  return {
    names: { p1: (q('#name-p1')?.value ?? s.names?.p1 ?? '').trim(), p2: (q('#name-p2')?.value ?? s.names?.p2 ?? '').trim() },
    stakePerDay: n('#set-stake', s.stakePerDay),
    activeTarget: n('#set-active', s.activeTarget || 150),
    harder: q('#set-harder') ? q('#set-harder').checked : s.harder !== false,
    screen: { weekday: n('#set-swd', s.screen.weekday), weekend: n('#set-swe', s.screen.weekend) },
    pot: { name: (q('#pot-name')?.value ?? s.pot?.name ?? '').trim() || 'Next visit', target: n('#pot-target', s.pot?.target || 1000), date: q('#pot-date')?.value ?? s.pot?.date ?? '', reward: (q('#pot-reward')?.value ?? s.pot?.reward ?? '').trim() },
    quests: quests.length || !q('.q-row') ? quests : s.quests,
    treats: treats.length || !q('.t-row') ? treats : s.treats,
  };
}

function logWorkout(q, c) {
  const strength = q.id === 'strength';
  const body = `<label class="field"><span>Minutes</span><input class="input pts-in" id="wo-min" type="number" inputmode="numeric" min="1" max="300" value="${strength ? 30 : 30}"></label>
    ${strength ? '' : `<div class="seg"><label class="check"><input type="radio" name="wo-int" value="moderate" checked><span>Moderate (can talk)</span></label><label class="check"><input type="radio" name="wo-int" value="vigorous"><span>Vigorous (can't talk)</span></label></div>`}
    <p class="muted" id="wo-pv"></p>`;
  const read = () => ({ min: Number($modal.querySelector('#wo-min')?.value) || 0, int: $modal.querySelector('input[name="wo-int"]:checked')?.value || 'moderate' });
  const pv = () => {
    const { min, int } = read(), r = workoutPoints(q.id, min, int), pts = Math.round(r.pts * questMult(c.P[c.me].rank));
    const el = $modal.querySelector('#wo-pv');
    if (el) el.textContent = pts ? `+${pts} pts${r.eqMin ? ` · ${r.eqMin} active min toward your weekly goal` : ''}` : strength ? 'At least 10 minutes to count (20+ for the full 20 pts).' : 'At least 10 minutes to count.';
  };
  openModal({ title: q.label, body, onInput: pv, actions: [{ label: 'Cancel' }, { label: 'Log it', primary: true, run: () => {
    const { min, int } = read(), r = workoutPoints(q.id, min, int), pts = Math.round(r.pts * questMult(c.P[c.me].rank));
    if (!pts) { toast('At least 10 minutes to count'); return false; }
    const label = strength ? `${q.label} · ${min} min` : `${q.label} · ${min} min ${int}`;
    addEntry({ kind: 'earn', questId: q.id, cat: q.cat, label, pts, minutes: min, intensity: strength ? null : int, eqMin: r.eqMin }, `+${pts} · ${label}`, `${nameOf(prefs.me)}: ${label} (+${pts})`);
    return true;
  } }] });
  setTimeout(pv, 0);
}

const actions = {
  tab: (d) => { tab = d.tab; render(); window.scrollTo(0, 0); },
  sub: (d) => { weekSub = d.v; render(); },
  'go-plans': () => { tab = 'week'; weekSub = 'plans'; render(); window.scrollTo(0, 0); },
  'go-badges': () => { tab = 'week'; weekSub = 'badges'; render(); window.scrollTo(0, 0); },
  'review-week': (d) => { reviewWeek = d.v; render(); },
  'plan-week': (d) => { planWeek = d.v; render(); },
  log: (d) => {
    const q = (data.settings.quests || []).find((x) => x.id === d.id); if (!q) return;
    const c = compute(), my = c.P[c.me];
    if ((my.todayCounts[q.id] || 0) >= (q.max || 1)) return toast('Already done today. Come back tomorrow.');
    if (q.type === 'minutes') return logWorkout(q, c);
    const pts = Math.round(q.pts * questMult(my.rank));
    addEntry({ kind: 'earn', questId: q.id, cat: q.cat, label: q.label, pts }, `+${pts} · ${q.label}`, `${nameOf(prefs.me)}: ${q.label} (+${pts})`);
  },
  'custom-log': () => {
    const label = $app.querySelector('#custom-label').value.trim();
    const pts = Math.round(Number($app.querySelector('#custom-pts').value));
    if (!label || !(pts > 0)) return toast('Add a description and points');
    document.activeElement?.blur();
    addEntry({ kind: 'earn', questId: null, cat: 'other', label, pts: Math.min(pts, 30) }, `+${Math.min(pts, 30)} · ${label}`, `${nameOf(prefs.me)}: ${label} (+${Math.min(pts, 30)})`);
  },
  'ci-for': (d) => { checkinFor = d.v; render(); },
  'save-checkin': (d) => {
    const v = readCheckin();
    if (v.screenMin == null) return toast('Add the screen time first');
    if (v.sleepH == null) return toast('Add how many hours you slept');
    const day = d.day, screenDay = addDays(day, -1);
    const allow = Number($app.querySelector('#checkin-form').dataset.allow);
    const r = checkinPoints(v, allow);
    const ex = compute().P[prefs.me].checkinByDay[day];
    if (ex) store.removeEntry(ex.id);
    document.activeElement?.blur();
    checkinFor = 'today';
    addEntry({ kind: 'checkin', day, label: `Check-in: ${fmtMin(v.screenMin)} screen, ${v.sleepH}h sleep`, pts: r.pts, ...v, allow, screenDay },
      `${signed(r.pts)} · check-in saved`);
  },
  slip: (d) => {
    const t = (data.settings.treats || []).find((x) => x.id === d.id); if (!t || !t.slip) return;
    const st = treatState(t, compute());
    openModal({ title: `Log a slip: −${st.slip}`, body: `<p>${esc(t.label)}. ${st.capped ? 'You\'re over this week\'s limit, so it counts double. ' : ''}Planned ahead, it would have cost ${t.price}. Honesty keeps the game fair.</p>`,
      actions: [{ label: 'Cancel' }, { label: `Log −${st.slip}`, danger: true, run: () => { addEntry({ kind: 'slip', treatId: t.id, label: t.label, pts: st.slip, over: st.capped }, `−${st.slip} · ${t.label}`, `${nameOf(prefs.me)} slipped: ${t.label} (−${st.slip})`); } }] });
  },
  plan: (d) => {
    const t = (data.settings.treats || []).find((x) => x.id === d.id); if (!t) return;
    const c = compute(), st = treatState(t, c);
    if (st.locked) return toast(`Unlocks at rank ${RANKS[t.rank].r}`);
    if (st.capped) return toast(`Weekly limit reached (${t.cap})`);
    if (st.notToday) return toast('Drinks can only be planned Friday to Sunday');
    if (st.poor) return toast(`You need ${st.price - c.P[c.me].bal} more pts`);
    openModal({ title: `Plan it for ${st.price} pts?`, body: `<p>${esc(t.label)}. You'll have ${c.P[c.me].bal - st.price} left, and ${t.cap - st.used - 1} more of these allowed this week. Enjoy it, no guilt.</p>`,
      actions: [{ label: 'Cancel' }, { label: 'Plan it', primary: true, run: () => { addEntry({ kind: 'spend', treatId: t.id, label: t.label, pts: st.price }, `−${st.price} · ${t.label} (planned)`, `${nameOf(prefs.me)} planned a treat: ${t.label}`); } }] });
  },
  'pot-add': () => {
    const c = compute(), bal = c.P[c.me].bal;
    if (bal <= 0) return toast('No points to add yet');
    openModal({ title: `Add to "${c.pot.settings.name || 'Next visit'}"`, body: `<p class="muted">You have ${bal} pts. Points in the pot are shared and can't be taken back out.</p><input class="input" id="pot-amt" type="number" inputmode="numeric" min="1" max="${bal}" value="${Math.min(50, bal)}">`,
      actions: [{ label: 'Cancel' }, { label: 'Add', primary: true, run: () => {
        const n = Math.round(Number($modal.querySelector('#pot-amt').value));
        if (!(n > 0) || n > bal) { toast(`Choose 1–${bal}`); return false; }
        addEntry({ kind: 'pot', label: `Added to the visit pot`, pts: n }, `−${n} · into the visit pot`, `${nameOf(prefs.me)} put ${n} pts in the visit pot`);
        return true;
      } }] });
  },
  'pot-claim': () => {
    const c = compute();
    openModal({ title: 'Claim the visit pot?', body: `<p>Unlocks: ${esc(c.pot.settings.reward || 'your visit reward')}. The pot starts again from zero.</p>`,
      actions: [{ label: 'Not yet' }, { label: 'Claim', primary: true, run: () => { addEntry({ kind: 'potclaim', label: `Visit pot claimed: ${c.pot.settings.reward || ''}`, pts: c.pot.amount }, 'Pot claimed. Enjoy the visit!', `${nameOf(prefs.me)} claimed the visit pot!`); } }] });
  },
  'plan-add': (d) => {
    const ifText = $app.querySelector('#pl-if').value.trim();
    const questId = $app.querySelector('#pl-q').value;
    const q = (data.settings.quests || []).find((x) => x.id === questId);
    const thenText = q ? q.label.toLowerCase() : $app.querySelector('#pl-then').value.trim();
    const days = [...$app.querySelectorAll('.days input:checked')].map((i) => Number(i.value));
    if (!ifText) return toast('Write the "if" part: when and where');
    if (!thenText) return toast('Pick a quest or type what you\'ll do');
    if (!days.length) return toast('Pick at least one day');
    document.activeElement?.blur();
    addEntry({ kind: 'plan', week: d.week, ifText, thenText, questId: q ? q.id : null, days, label: `Plan: if ${ifText}, then ${thenText}`, pts: 0 }, 'Plan added');
  },
  'plan-done': (d) => addEntry({ kind: 'plandone', planId: d.id, label: 'Plan kept', pts: 0 }, `Plan kept: +${BONUS.PLAN_BONUS}`),
  sugg: (d) => {
    if (d.v === 'plans') { weekSub = 'plans'; planWeek = addDays(compute().thisWeek, 7); return render(); }
    const [kind, id, n] = d.v.split('|');
    if (kind === 'cap') {
      store.updateSettings({ treats: data.settings.treats.map((t) => (t.id === id ? { ...t, cap: Number(n) } : t)) });
      toast(`Weekly limit set to ${n}`);
    }
  },
  del: (d) => {
    const e = data.entries.find((x) => x.id === d.id); if (!e) return;
    openModal({ title: e.kind === 'plan' ? 'Delete this plan?' : 'Delete this entry?', body: `<p>${esc(e.label)}. This can't be undone.</p>`,
      actions: [{ label: 'Keep it' }, { label: 'Delete', danger: true, run: () => { store.removeEntry(e.id); } }] });
  },
  'write-line': () => {
    const cur = data.settings.lines?.[prefs.me]?.text || '';
    openModal({ title: `A line for ${nameOf(other(prefs.me))}`, body: `<textarea class="input" id="line-in" rows="4" maxlength="240" placeholder="A line of a poem, a note, anything…">${esc(cur)}</textarea>`,
      actions: [{ label: 'Cancel' }, { label: 'Leave it', primary: true, run: () => {
        const text = $modal.querySelector('#line-in').value.trim();
        store.updateSettings({ lines: { ...(data.settings.lines || {}), [prefs.me]: text ? { text, ts: Date.now() } : null } });
        toast('Line left');
        if (text) notifyPartner(`${nameOf(prefs.me)} left you a line`);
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
const refreshPreview = () => {
  const form = $app.querySelector('#checkin-form'), pv = $app.querySelector('#ci-preview');
  if (form && pv) pv.innerHTML = previewHtml(readCheckin(), Number(form.dataset.allow));
};
$app.addEventListener('input', (e) => { if (e.target.closest('#checkin-form')) refreshPreview(); });
$app.addEventListener('change', (e) => { if (e.target.closest('#checkin-form')) refreshPreview(); });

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
