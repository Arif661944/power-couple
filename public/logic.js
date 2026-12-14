// Power Couple game rules. Pure functions only (no DOM), so the server can reuse them for reminders.

// ---------- dates (device-local) ----------
const pad = (n) => String(n).padStart(2, '0');
export const dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const parseDay = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (k, n) => { const d = parseDay(k); d.setDate(d.getDate() + n); return dayKey(d); };
export const startOfDay = (t = Date.now()) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d; };
export const weekKey = (t) => { const d = startOfDay(t); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return dayKey(d); };
export const weekOfDay = (k) => weekKey(parseDay(k));
export const isWeekend = (k) => { const g = parseDay(k).getDay(); return g === 0 || g === 6; };
export const isFriToSun = (k) => { const g = parseDay(k).getDay(); return g === 0 || g === 5 || g === 6; };
export const fmtMin = (m) => { m = Math.round(m); return `${Math.floor(m / 60)}h${m % 60 ? ' ' + (m % 60) + 'm' : ''}`; };
export const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '±0');
export const other = (p) => (p === 'p1' ? 'p2' : 'p1');
export const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// ---------- ranks & difficulty ----------
export const RANKS = [
  { r: 'E', min: 0, e1: 'Rookie', d: 'Intern', perk: 'The basics: quests, check-ins and the treat shop.' },
  { r: 'D', min: 300, e1: 'Trainee', d: 'Technician', perk: '1 rest token a week: one missed Daily Minimum is forgiven.' },
  { r: 'C', min: 1000, e1: 'Fighter', d: 'Pharmacist', perk: 'Tier-2 treats unlock. Harder: active goal 180 min, less screen time.' },
  { r: 'B', min: 2500, e1: 'Elite', d: 'Senior Pharmacist', perk: 'Quests pay ×1.1. Harder: active goal 210 min.' },
  { r: 'A', min: 4500, e1: 'Master', d: 'Head Pharmacist', perk: '2 rest tokens a week + tier-3 treats. Harder: active goal 240 min.' },
  { r: 'S', min: 7000, e1: 'Legend', d: 'Master Apothecary', perk: 'Quests pay ×1.2. Hardest: active goal 300 min.' },
];
export const rankIdx = (xp) => { let i = 0; while (i + 1 < RANKS.length && xp >= RANKS[i + 1].min) i++; return i; };
export const restTokens = (i) => (i >= 4 ? 2 : i >= 1 ? 1 : 0);
export const questMult = (i) => (i >= 5 ? 1.2 : i >= 3 ? 1.1 : 1);
export const CAT = { body: 'Body', mind: 'Mind', life: 'Life', other: 'Side quest' };

// "Gradually harder": goals tighten as your rank rises (WHO range for activity is 150–300 min/week).
const ACTIVE_ADD = [0, 0, 30, 60, 90, 150];
const SCREEN_CUT_WD = [0, 10, 20, 30, 40, 50];
const SCREEN_CUT_WE = [0, 15, 30, 45, 60, 75];
export function difficulty(settings, rank) {
  const s = settings.screen || { weekday: 120, weekend: 180 };
  const base = Number(settings.activeTarget) || 150;
  if (settings.harder === false) return { activeTarget: base, screenWeekday: s.weekday, screenWeekend: s.weekend };
  return {
    activeTarget: base + ACTIVE_ADD[rank],
    screenWeekday: Math.max(60, s.weekday - SCREEN_CUT_WD[rank]),
    screenWeekend: Math.max(90, s.weekend - SCREEN_CUT_WE[rank]),
  };
}

// ---------- points formulas ----------
// Cardio: vigorous minutes count double (WHO: 75 vigorous ≈ 150 moderate). 30 moderate min = 20 pts, capped at 40 pts a session.
// Strength: flat 20 pts for a 20+ min session (WHO: strength work on 2+ days a week).
export function workoutPoints(questId, minutes, intensity) {
  const m = Math.max(0, Math.round(Number(minutes) || 0));
  if (questId === 'strength') return { eqMin: 0, pts: m >= 20 ? 20 : m >= 10 ? 10 : 0 };
  const eqMin = m * (intensity === 'vigorous' ? 2 : 1);
  return { eqMin, pts: m < 10 ? 0 : Math.min(40, Math.round((eqMin * 2) / 3)) };
}

export function checkinPoints({ screenMin, sleepH, phoneOut, onTime }, allow) {
  const parts = [];
  if (screenMin != null && !Number.isNaN(screenMin)) {
    const diff = allow - screenMin;
    parts.push([`Screen ${fmtMin(screenMin)} vs ${fmtMin(allow)} allowed`, diff >= 0 ? Math.min(10, Math.floor(diff / 10)) : -Math.min(40, 2 * Math.ceil(-diff / 10))]);
  }
  if (sleepH != null && !Number.isNaN(sleepH)) parts.push([`Slept ${sleepH}h`, sleepH >= 7 && sleepH <= 9 ? 5 : 0]);
  parts.push(['Phone out of bed', phoneOut ? 5 : 0]);
  parts.push(['Bed on time (±30 min)', onTime ? 5 : 0]);
  return { parts, pts: parts.reduce((a, [, p]) => a + p, 0) };
}

// ---------- weekly couple challenges (rotate every Monday; reward goes to the visit pot) ----------
export const CHALLENGE_POT = 80;
const SUGAR = ['sweet', 'dessert', 'soda'];
export const CHALLENGES = [
  { id: 'strength2', title: 'Iron couple', desc: 'Both do 2+ strength sessions', kind: 'reach', need: 2, val: (w) => w.strength },
  { id: 'notakeout', title: 'Home kitchen week', desc: 'No takeout for either of you (planned or slipped)', kind: 'avoid', val: (w) => w.takeout },
  { id: 'active', title: 'Full tank', desc: 'Both hit your weekly active-minutes goal', kind: 'reach', need: 'target', val: (w) => w.eq },
  { id: 'screen5', title: 'Unplugged', desc: 'Both stay under your screen allowance on 5 check-ins', kind: 'reach', need: 5, val: (w) => w.under },
  { id: 'plans3', title: 'Plan & execute', desc: 'Both keep 3+ of your if-then plans', kind: 'reach', need: 3, val: (w) => w.plansKept },
  { id: 'steps5', title: 'Long walk home', desc: 'Both reach 7,000 steps on 5 days', kind: 'reach', need: 5, val: (w) => w.steps },
  { id: 'nosugar', title: 'Sugar detox', desc: 'No sugar slips for either of you (planned treats are fine)', kind: 'avoid', val: (w) => w.sugarSlips },
  { id: 'bed5', title: 'Same time, every night', desc: 'Both in bed on time on 5 nights', kind: 'reach', need: 5, val: (w) => w.bed },
];
export const challengeFor = (wk) => CHALLENGES[Math.floor(parseDay(wk).getTime() / (7 * 864e5) + 0.5) % CHALLENGES.length];

// ---------- achievements ----------
export const ACHIEVEMENTS = [
  { id: 'first', name: 'First move', desc: 'Log your first quest', xp: 10, test: (S) => S.questsTotal >= 1 },
  { id: 'clock7', name: 'Clockwork', desc: 'Check in 7 days in a row', xp: 25, test: (S) => S.checkinStreak >= 7 },
  { id: 'active1', name: '150 Club', desc: 'Hit your weekly active-minutes goal', xp: 25, test: (S) => S.activeWeeks >= 1 },
  { id: 'active4', name: 'Engine', desc: 'Hit the active goal in 4 different weeks', xp: 75, test: (S) => S.activeWeeks >= 4 },
  { id: 'iron8', name: 'Iron', desc: 'Finish 8 strength sessions', xp: 40, test: (S) => S.strengthTotal >= 8 },
  { id: 'steps30', name: 'Wanderer', desc: '7,000+ steps on 30 days', xp: 50, test: (S) => S.stepsDays >= 30 },
  { id: 'clean', name: 'Clean week', desc: 'Finish a week with zero slips', xp: 40, test: (S) => S.cleanWeeks >= 1 },
  { id: 'unplug7', name: 'Unplugged', desc: '7 check-ins in a row under your screen allowance', xp: 40, test: (S) => S.underStreak >= 7 },
  { id: 'bed7', name: 'Night owl tamed', desc: 'In bed on time 7 nights in a row', xp: 40, test: (S) => S.bedStreak >= 7 },
  { id: 'plans10', name: 'Strategist', desc: 'Keep 10 if-then plans', xp: 40, test: (S) => S.plansKept >= 10 },
  { id: 'champ', name: 'Champion', desc: 'Win a week', xp: 20, test: (S) => S.champWins >= 1 },
  { id: 'team', name: 'Better together', desc: 'Earn a team bonus', xp: 25, test: (S) => S.teamWins >= 1 },
  { id: 'duo', name: 'Duo quest', desc: 'Complete a weekly couple challenge', xp: 50, test: (S) => S.challengesDone >= 1 },
  { id: 'reunion', name: 'Reunion', desc: 'Fill and claim the visit pot', xp: 100, test: (S) => S.potClaims >= 1 },
  { id: 'habit30', name: 'Halfway there', desc: '30 habit days (Daily Minimum met)', xp: 50, test: (S) => S.metDays >= 30 },
  { id: 'habit66', name: 'Habit formed', desc: '66 habit days', xp: 150, test: (S) => S.metDays >= 66 },
  { id: 'q-japanese', name: '日本語 path', desc: '20 Japanese practice sessions', xp: 40, quest: 'japanese', test: (S) => (S.questCount.japanese || 0) >= 20 },
  { id: 'q-poem', name: 'Poet', desc: 'Write 20 times', xp: 40, quest: 'poem', test: (S) => (S.questCount.poem || 0) >= 20 },
  { id: 'q-book', name: 'Bookworm', desc: 'Read a book 20 times', xp: 40, quest: 'book', test: (S) => (S.questCount.book || 0) >= 20 },
  { id: 'q-cook', name: 'Home chef', desc: 'Cook 20 home meals', xp: 40, quest: 'cook', test: (S) => (S.questCount.cook || 0) >= 20 },
];

const TEAM_BONUS = 30, CHAMP_BONUS = 20, TEAM_DAYS = 5, ACTIVE_BONUS = 25, PLAN_BONUS = 5;
export const BONUS = { TEAM_BONUS, CHAMP_BONUS, TEAM_DAYS, ACTIVE_BONUS, PLAN_BONUS };

function maxStreak(days) {
  const ks = [...days].sort();
  let best = 0, run = 0, prev = null;
  for (const k of ks) { run = prev && addDays(prev, 1) === k ? run + 1 : 1; best = Math.max(best, run); prev = k; }
  return best;
}

// ---------- the big calculation ----------
export function compute(settings, entries, me, now = Date.now()) {
  const them = other(me);
  const today = dayKey(now), thisWeek = weekKey(now);
  const qById = Object.fromEntries((settings.quests || []).map((q) => [q.id, q]));
  const stake = Number(settings.stakePerDay) || 0;
  const startDay = dayKey(settings.createdAt || now);
  const mk = () => ({
    xp: 0, bal: 0, weekly: {}, todayCounts: {}, todayEarn: 0, checkinDays: new Set(), checkinByDay: {}, bodyDays: new Set(),
    treatWeek: {}, checkinToday: null, metDays: 0, eqByDay: {}, strengthByDay: {}, stepsDays: new Set(), stepsByDay: {},
    slipsByWeek: {}, spendsByWeek: {}, questCount: {}, questDays: {}, plans: [], planDone: new Set(), unlocked: [], potGiven: 0,
  });
  const P = { p1: mk(), p2: mk() };
  const addW = (p, wk, v) => { p.weekly[wk] = (p.weekly[wk] || 0) + v; };
  const potContrib = [], claims = [];

  for (const e of entries) {
    const p = P[e.who]; if (!p) continue;
    const pts = Number(e.pts) || 0;
    const day = e.day || dayKey(e.ts), wk = weekOfDay(day);
    switch (e.kind) {
      case 'earn': {
        p.xp += pts; p.bal += pts; addW(p, wk, pts);
        const id = e.questId || e.actId, q = qById[id];
        if ((q && q.cat === 'body') || e.cat === 'body') p.bodyDays.add(day);
        if (id) { p.questCount[id] = (p.questCount[id] || 0) + 1; (p.questDays[id] ||= new Set()).add(day); }
        if (id === 'strength') p.strengthByDay[day] = (p.strengthByDay[day] || 0) + 1;
        if (id === 'steps') p.stepsDays.add(day);
        if (e.eqMin) p.eqByDay[day] = (p.eqByDay[day] || 0) + Number(e.eqMin);
        if (day === today) { p.todayEarn += pts; if (id) p.todayCounts[id] = (p.todayCounts[id] || 0) + 1; }
        break;
      }
      case 'stepcount': p.stepsByDay[day] = Math.max(p.stepsByDay[day] || 0, Number(e.steps) || 0); break;
      case 'checkin':
        p.xp += pts; p.bal += pts; addW(p, wk, pts);
        p.checkinDays.add(day); p.checkinByDay[day] = e;
        if (day === today) p.checkinToday = e;
        break;
      case 'spend':
        p.bal -= pts;
        (p.spendsByWeek[wk] ||= []).push(e.treatId);
        if (wk === thisWeek && e.treatId) p.treatWeek[e.treatId] = (p.treatWeek[e.treatId] || 0) + 1;
        break;
      case 'slip':
        p.xp -= pts; p.bal -= pts; addW(p, wk, -pts);
        (p.slipsByWeek[wk] ||= []).push(e.treatId);
        if (wk === thisWeek && e.treatId) p.treatWeek[e.treatId] = (p.treatWeek[e.treatId] || 0) + 1;
        break;
      case 'pot': p.bal -= pts; p.potGiven += pts; potContrib.push({ who: e.who, pts, ts: e.ts }); break;
      case 'potclaim': claims.push(e.ts); break;
      case 'plan': p.plans.push(e); break;
      case 'plandone': p.planDone.add(`${e.planId}|${e.day}`); break;
      default: break;
    }
  }

  const weeks = [];
  for (let wk = weekKey(parseDay(startDay)); wk <= thisWeek; wk = addDays(wk, 7)) weeks.push(wk);
  const met = (p, k) => p.checkinDays.has(k) && (isWeekend(k) || p.bodyDays.has(k));

  for (const who of ['p1', 'p2']) {
    const p = P[who];
    p.preRank = rankIdx(p.xp);                 // rank from logged points only: sets difficulty & rest tokens
    p.diff = difficulty(settings, p.preRank);
    p.weekStat = {};
    // plans kept (+5 each)
    p.plansByWeek = {};
    for (const pl of p.plans) {
      const st = (p.plansByWeek[pl.week] ||= { planned: 0, kept: 0, list: [] });
      st.list.push(pl);
      for (const d of pl.days || []) {
        const k = addDays(pl.week, d);
        if (k > today) continue;
        st.planned++;
        const kept = pl.questId ? !!p.questDays[pl.questId]?.has(k) : p.planDone.has(`${pl.id}|${k}`);
        if (kept) { st.kept++; p.xp += PLAN_BONUS; p.bal += PLAN_BONUS; addW(p, pl.week, PLAN_BONUS); }
      }
    }
    const tokens = restTokens(p.preRank);
    p.activeWeeks = 0; p.cleanWeeks = 0;
    for (const wk of weeks) {
      // weekly stake (loss-framed)
      let credit = 0, missed = 0, metN = 0;
      const w = { eq: 0, strength: 0, steps: 0, under: 0, bed: 0, sleepSum: 0, sleepN: 0, screenSum: 0, screenN: 0, checkins: 0, days: [] };
      for (let i = 0; i < 7; i++) {
        const k = addDays(wk, i);
        const ci = p.checkinByDay[k];
        w.eq += p.eqByDay[k] || 0; w.strength += p.strengthByDay[k] || 0; w.steps += p.stepsDays.has(k) ? 1 : 0;
        if (ci) {
          w.checkins++;
          if (ci.screenMin != null) { w.screenSum += ci.screenMin; w.screenN++; if (ci.allow != null && ci.screenMin <= ci.allow) w.under++; }
          if (ci.sleepH != null) { w.sleepSum += ci.sleepH; w.sleepN++; }
          if (ci.onTime) w.bed++;
        }
        w.days.push({ k, eq: p.eqByDay[k] || 0, screen: ci?.screenMin ?? null, allow: ci?.allow ?? null, sleep: ci?.sleepH ?? null, met: met(p, k), steps: p.stepsByDay[k] ?? null });
        if (k < startDay) continue;
        credit += stake;
        if (k < today) { if (met(p, k)) metN++; else missed++; } else if (k === today && met(p, k)) metN++;
      }
      const forgiven = Math.min(tokens, missed);
      const kept = credit - (missed - forgiven) * stake;
      p.xp += kept; p.bal += kept; addW(p, wk, kept);
      p.metDays += metN;
      // weekly active-minutes goal
      w.target = p.diff.activeTarget;
      if (w.eq >= w.target) { p.xp += ACTIVE_BONUS; p.bal += ACTIVE_BONUS; addW(p, wk, ACTIVE_BONUS); p.activeWeeks++; w.activeHit = true; }
      const slips = p.slipsByWeek[wk] || [], spends = p.spendsByWeek[wk] || [];
      w.slips = slips; w.spends = spends;
      w.takeout = [...slips, ...spends].filter((t) => t === 'takeout' || t === 'feast').length;
      w.sugarSlips = slips.filter((t) => SUGAR.includes(t)).length;
      w.plansKept = p.plansByWeek[wk]?.kept || 0; w.plansPlanned = p.plansByWeek[wk]?.planned || 0;
      w.stake = { credit, kept, missed, forgiven, metN, tokens };
      if (wk < thisWeek && slips.length === 0 && w.checkins > 0) p.cleanWeeks++;
      p.weekStat[wk] = w;
    }
  }

  // weekly results: champion, team bonus, couple challenge (finished weeks pay out)
  const results = [];
  const potCredits = [];
  let challengesDone = 0;
  const challengeStatus = (wk) => {
    const ch = challengeFor(wk);
    const prog = {};
    let done = true;
    for (const who of ['p1', 'p2']) {
      const w = P[who].weekStat[wk];
      const v = w ? ch.val(w) : 0;
      if (ch.kind === 'avoid') { prog[who] = { v, ok: v === 0, label: v === 0 ? 'clean so far' : `${v} broke it` }; if (v) done = false; }
      else { const need = ch.need === 'target' ? (w?.target || 150) : ch.need; prog[who] = { v, need, ok: v >= need, label: `${Math.round(v)}/${need}` }; if (v < need) done = false; }
    }
    return { ch, prog, done };
  };
  for (const wk of weeks) {
    if (wk >= thisWeek) continue;
    const a = P.p1.weekly[wk] || 0, b = P.p2.weekly[wk] || 0;
    const champ = a > b ? 'p1' : b > a ? 'p2' : null;
    const team = (P.p1.weekStat[wk]?.stake.metN || 0) >= TEAM_DAYS && (P.p2.weekStat[wk]?.stake.metN || 0) >= TEAM_DAYS;
    if (champ) { P[champ].xp += CHAMP_BONUS; P[champ].bal += CHAMP_BONUS; P[champ].champWins = (P[champ].champWins || 0) + 1; }
    if (team) for (const w of ['p1', 'p2']) { P[w].xp += TEAM_BONUS; P[w].bal += TEAM_BONUS; P[w].teamWins = (P[w].teamWins || 0) + 1; }
    const cs = challengeStatus(wk);
    if (cs.done) { challengesDone++; potCredits.push({ pts: CHALLENGE_POT, ts: parseDay(addDays(wk, 7)).getTime(), wk }); }
    results.push({ wk, a, b, champ, team, challenge: cs });
  }

  // visit pot
  const lastClaim = claims.length ? Math.max(...claims) : 0;
  const pot = { amount: 0, byWho: { p1: 0, p2: 0 }, fromChallenges: 0, claims: claims.length, settings: settings.pot || {} };
  for (const c of potContrib) if (c.ts > lastClaim) { pot.amount += c.pts; pot.byWho[c.who] += c.pts; }
  for (const c of potCredits) if (c.ts > lastClaim) { pot.amount += c.pts; pot.fromChallenges += c.pts; }
  pot.full = pot.amount >= (Number(pot.settings.target) || 1000);

  // achievements (one-time XP)
  for (const who of ['p1', 'p2']) {
    const p = P[who];
    const underDays = new Set(Object.entries(p.checkinByDay).filter(([, e]) => e.allow != null && e.screenMin != null && e.screenMin <= e.allow).map(([k]) => k));
    const bedDays = new Set(Object.entries(p.checkinByDay).filter(([, e]) => e.onTime).map(([k]) => k));
    const S = {
      questsTotal: Object.values(p.questCount).reduce((a, b) => a + b, 0), questCount: p.questCount,
      strengthTotal: p.questCount.strength || 0, stepsDays: p.stepsDays.size, checkinStreak: maxStreak(p.checkinDays),
      underStreak: maxStreak(underDays), bedStreak: maxStreak(bedDays), activeWeeks: p.activeWeeks, cleanWeeks: p.cleanWeeks,
      plansKept: Object.values(p.plansByWeek).reduce((a, s) => a + s.kept, 0), champWins: p.champWins || 0, teamWins: p.teamWins || 0,
      challengesDone, potClaims: claims.length, metDays: p.metDays,
    };
    p.stats = S;
    const myQuestIds = new Set((settings.quests || []).filter((q) => q.for === 'both' || q.for === who || !q.for).map((q) => q.id));
    p.badges = ACHIEVEMENTS.filter((a) => !a.quest || myQuestIds.has(a.quest)).map((a) => ({ ...a, got: a.test(S) }));
    for (const b of p.badges) if (b.got) { p.xp += b.xp; p.bal += b.xp; }
  }

  for (const w of ['p1', 'p2']) {
    const p = P[w];
    p.rank = rankIdx(p.xp);
    p.week = p.weekly[thisWeek] || 0;
    p.thisWeek = p.weekStat[thisWeek];
    p.stake = p.thisWeek?.stake || { credit: 0, kept: 0, missed: 0, forgiven: 0, metN: 0, tokens: 0 };
    p.todayMet = met(p, today);
    p.todayPlans = [];
    for (const pl of p.plansByWeek[thisWeek]?.list || []) {
      const d = (parseDay(today).getDay() + 6) % 7;
      if ((pl.days || []).includes(d)) p.todayPlans.push({ ...pl, done: pl.questId ? !!p.questDays[pl.questId]?.has(today) : p.planDone.has(`${pl.id}|${today}`) });
    }
  }
  return {
    me, them, P, today, thisWeek, weeks, results, pot, challenge: challengeStatus(thisWeek), challengeStatus,
    weekend: isWeekend(today), friToSun: isFriToSun(today), chapter: weeks.length,
  };
}

// Did this person meet today's Daily Minimum? (used by the reminder function too)
export function minimumStatus(settings, entries, who, day) {
  const qById = Object.fromEntries((settings.quests || []).map((q) => [q.id, q]));
  const mine = entries.filter((e) => e.who === who && (e.day || dayKey(e.ts)) === day);
  const checkin = mine.some((e) => e.kind === 'checkin');
  const body = mine.some((e) => e.kind === 'earn' && (e.cat === 'body' || qById[e.questId]?.cat === 'body'));
  return { checkin, body, met: checkin && (isWeekend(day) || body) };
}
