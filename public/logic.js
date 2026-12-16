// Fixed player names
export const NAMES = { p1: 'Magis', p2: 'Carmenita' };

// Power Couple game rules. Pure functions only (no DOM), so the server can reuse them.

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

// ---------- ranks ----------
export const RANKS = [
  { r: 'E', min: 0, e1: 'Rookie', d: 'Intern', perk: 'Quests, check-ins and the treat shop.' },
  { r: 'D', min: 300, e1: 'Trainee', d: 'Technician', perk: 'Quests pay ×1.05. Screen allowance 10 min stricter.' },
  { r: 'C', min: 1000, e1: 'Fighter', d: 'Pharmacist', perk: 'Bigger treats unlock: feast night, marathon day, a favor.' },
  { r: 'B', min: 2500, e1: 'Elite', d: 'Senior Pharmacist', perk: 'Quests pay ×1.1. Screen allowance 30 min stricter.' },
  { r: 'A', min: 4500, e1: 'Master', d: 'Head Pharmacist', perk: 'Top treats unlock: a gift, plan a visit day.' },
  { r: 'S', min: 7000, e1: 'Legend', d: 'Master Apothecary', perk: 'Quests pay ×1.2.' },
];
export const rankIdx = (xp) => { let i = 0; while (i + 1 < RANKS.length && xp >= RANKS[i + 1].min) i++; return i; };
export const qmax = (q) => (q.max === 0 ? Infinity : q.max || 1);
export const questMult = (i) => (i >= 5 ? 1.2 : i >= 3 ? 1.1 : i >= 1 ? 1.05 : 1);
export const CAT = { body: 'Body', mind: 'Mind', care: 'Self-care', home: 'Home', life: 'Home', other: 'Other' };
export const CAT_ORDER = ['body', 'mind', 'care', 'home', 'life', 'other'];

// Gradually harder: the screen-time allowance shrinks as your rank rises.
const SCREEN_CUT_WD = [0, 10, 20, 30, 40, 50];
const SCREEN_CUT_WE = [0, 15, 30, 45, 60, 75];
export function screenAllowance(settings, rank, day) {
  const s = settings.screen || { weekday: 120, weekend: 180 };
  const we = isWeekend(day);
  if (settings.harder === false) return we ? s.weekend : s.weekday;
  return we ? Math.max(90, s.weekend - SCREEN_CUT_WE[rank]) : Math.max(60, s.weekday - SCREEN_CUT_WD[rank]);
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

// ---------- achievements ----------
const q = (id) => (S) => S.questCount[id] || 0;
const sumQ = (ids) => (S) => ids.reduce((a, id) => a + (S.questCount[id] || 0), 0);
// Each badge: prog(S) -> [current, goal]. Unlocked when current >= goal.
export const ACHIEVEMENTS = [
  { id: 'first', icon: 'spark', name: 'First move', desc: 'Log your first quest', xp: 10, prog: (S) => [S.questsTotal, 1] },
  { id: 'clock7', icon: 'clock', name: 'Clockwork', desc: 'Check in 7 days in a row', xp: 25, prog: (S) => [S.checkinStreak, 7] },
  { id: 'sweat20', icon: 'dumbbell', name: 'Sweat', desc: '20 workouts', xp: 40, prog: (S) => [q('cardio')(S), 20] },
  { id: 'iron8', icon: 'iron', name: 'Iron', desc: '8 strength sessions', xp: 40, prog: (S) => [q('strength')(S), 8] },
  { id: 'steps30', icon: 'steps', name: 'Wanderer', desc: '7,000+ steps on 30 days', xp: 50, prog: (S) => [q('steps')(S), 30] },
  { id: 'scholar', icon: 'book', name: 'Scholar', desc: '50 hours of deep study', xp: 60, prog: (S) => [q('deepwork')(S), 50] },
  { id: 'hobbyist', icon: 'note', name: 'Hobbyist', desc: '20 sessions of journaling, music, puzzles, reading or card tricks', xp: 40, prog: (S) => [sumQ(['journal', 'music', 'puzzle', 'cardtrick', 'book'])(S), 20] },
  { id: 'clean', icon: 'shield', name: 'Clean week', desc: 'A full week with zero slips', xp: 40, prog: (S) => [S.cleanWeeks, 1] },
  { id: 'unplug7', icon: 'phone', name: 'Unplugged', desc: '7 check-ins in a row under your screen allowance', xp: 40, prog: (S) => [S.underStreak, 7] },
  { id: 'bed7', icon: 'moon', name: 'Night owl tamed', desc: 'In bed on time 7 nights in a row', xp: 40, prog: (S) => [S.bedStreak, 7] },
  { id: 'smile', icon: 'smile', name: 'Bright smile', desc: 'Brush your teeth 50 times', xp: 30, prog: (S) => [q('teeth')(S), 50] },
  { id: 'glow', icon: 'drop', name: 'Glow up', desc: 'Skincare 30 times', xp: 30, prog: (S) => [q('skincare')(S), 30] },
  { id: 'spotless', icon: 'home', name: 'Spotless', desc: 'Clean the house 10 times', xp: 40, prog: (S) => [q('clean')(S), 10] },
  { id: 'champ', icon: 'trophy', name: 'Champion', desc: 'Win a week', xp: 20, prog: (S) => [S.champWins, 1] },
  { id: 'champ5', icon: 'crown', name: 'Dynasty', desc: 'Win 5 weeks', xp: 60, prog: (S) => [S.champWins, 5] },
  { id: 'q-poem', icon: 'quill', name: 'Poet', desc: 'Write 20 poems', xp: 40, quest: 'poem', prog: (S) => [q('poem')(S), 20] },
  { id: 'q-cook', icon: 'pan', name: 'Home chef', desc: 'Cook 20 home meals', xp: 40, quest: 'cook', prog: (S) => [q('cook')(S), 20] },
];

export const CHAMP_BONUS = 20;

function maxStreak(days) {
  const ks = [...days].sort();
  let best = 0, run = 0, prev = null;
  for (const k of ks) { run = prev && addDays(prev, 1) === k ? run + 1 : 1; best = Math.max(best, run); prev = k; }
  return best;
}

// ---------- the calculation ----------
export function compute(settings, allEntries, me, now = Date.now()) {
  const them = other(me);
  const today = dayKey(now), thisWeek = weekKey(now);
  const resetAt = Number(settings.resetAt) || 0;
  const entries = allEntries.filter((e) => (e.ts || 0) >= resetAt);
  const startDay = dayKey(Math.max(resetAt, settings.createdAt || 0) || now);
  const mk = () => ({
    xp: 0, bal: 0, weekly: {}, todayCounts: {}, todayEarn: 0, checkinDays: new Set(), checkinByDay: {}, treatWeek: {},
    checkinToday: null, slipsByWeek: {}, questCount: {}, questByWeek: {}, earnByDay: {}, champWins: 0, todayGain: 0, todayLoss: 0, todaySlips: 0,
  });
  const P = { p1: mk(), p2: mk() };
  const addW = (p, wk, v) => { p.weekly[wk] = (p.weekly[wk] || 0) + v; };

  for (const e of entries) {
    const p = P[e.who]; if (!p) continue;
    const pts = Number(e.pts) || 0;
    const day = e.day || dayKey(e.ts), wk = weekOfDay(day);
    if (e.kind === 'earn') {
      p.xp += pts; p.bal += pts; addW(p, wk, pts);
      p.earnByDay[day] = (p.earnByDay[day] || 0) + pts;
      const id = e.questId || e.actId;
      if (id) {
        p.questCount[id] = (p.questCount[id] || 0) + 1;
        const qw = (p.questByWeek[wk] ||= {}); qw[id] = (qw[id] || 0) + 1;
      }
      if (day === today) { p.todayEarn += pts; p.todayGain += pts; if (id) p.todayCounts[id] = (p.todayCounts[id] || 0) + 1; }
    } else if (e.kind === 'checkin') {
      p.xp += pts; p.bal += pts; addW(p, wk, pts);
      p.earnByDay[day] = (p.earnByDay[day] || 0) + pts;
      p.checkinDays.add(day); p.checkinByDay[day] = e;
      if (day === today) { p.checkinToday = e; p.todayEarn += pts; if (pts >= 0) p.todayGain += pts; else p.todayLoss += -pts; }
    } else if (e.kind === 'spend') {
      p.bal -= pts;
      if (wk === thisWeek && e.treatId) p.treatWeek[e.treatId] = (p.treatWeek[e.treatId] || 0) + 1;
    } else if (e.kind === 'slip') {
      p.xp -= pts; p.bal -= pts; addW(p, wk, -pts);
      p.earnByDay[day] = (p.earnByDay[day] || 0) - pts;
      (p.slipsByWeek[wk] ||= []).push(e.treatId);
      if (wk === thisWeek && e.treatId) p.treatWeek[e.treatId] = (p.treatWeek[e.treatId] || 0) + 1;
      if (day === today) { p.todayLoss += pts; p.todaySlips++; }
    }
  }

  const weeks = [];
  for (let wk = weekKey(parseDay(startDay)); wk <= thisWeek; wk = addDays(wk, 7)) weeks.push(wk);

  // weekly stats (for the Sunday review)
  for (const who of ['p1', 'p2']) {
    const p = P[who];
    p.weekStat = {};
    p.cleanWeeks = 0;
    for (const wk of weeks) {
      const w = { under: 0, bed: 0, sleepSum: 0, sleepN: 0, screenSum: 0, screenN: 0, checkins: 0, days: [] };
      for (let i = 0; i < 7; i++) {
        const k = addDays(wk, i);
        const ci = p.checkinByDay[k];
        if (ci) {
          w.checkins++;
          if (ci.screenMin != null) { w.screenSum += ci.screenMin; w.screenN++; if (ci.allow != null && ci.screenMin <= ci.allow) w.under++; }
          if (ci.sleepH != null) { w.sleepSum += ci.sleepH; w.sleepN++; }
          if (ci.onTime) w.bed++;
        }
        w.days.push({ k, pts: p.earnByDay[k] || 0, screen: ci?.screenMin ?? null, allow: ci?.allow ?? null });
      }
      w.slips = p.slipsByWeek[wk] || [];
      w.quests = p.questByWeek[wk] || {};
      if (wk < thisWeek && w.slips.length === 0 && (w.checkins > 0 || Object.keys(w.quests).length)) p.cleanWeeks++;
      p.weekStat[wk] = w;
    }
  }

  // finished weeks: the higher score wins +20
  const results = [];
  for (const wk of weeks) {
    if (wk >= thisWeek) continue;
    const a = P.p1.weekly[wk] || 0, b = P.p2.weekly[wk] || 0;
    const champ = a > b ? 'p1' : b > a ? 'p2' : null;
    if (champ) { P[champ].xp += CHAMP_BONUS; P[champ].bal += CHAMP_BONUS; P[champ].champWins++; }
    results.push({ wk, a, b, champ });
  }

  // achievements (one-time XP)
  for (const who of ['p1', 'p2']) {
    const p = P[who];
    const underDays = new Set(Object.entries(p.checkinByDay).filter(([, e]) => e.allow != null && e.screenMin != null && e.screenMin <= e.allow).map(([k]) => k));
    const bedDays = new Set(Object.entries(p.checkinByDay).filter(([, e]) => e.onTime).map(([k]) => k));
    const S = {
      questsTotal: Object.values(p.questCount).reduce((a, b) => a + b, 0), questCount: p.questCount,
      checkinStreak: maxStreak(p.checkinDays), underStreak: maxStreak(underDays), bedStreak: maxStreak(bedDays),
      cleanWeeks: p.cleanWeeks, champWins: p.champWins,
    };
    const mine = new Set((settings.quests || []).filter((x) => x.for === 'both' || x.for === who || !x.for).map((x) => x.id));
    p.badges = ACHIEVEMENTS.filter((a) => !a.quest || mine.has(a.quest)).map((a) => { const [cur, goal] = a.prog(S); return { ...a, cur: Math.min(cur, goal), goal, got: cur >= goal }; });
    for (const b of p.badges) if (b.got) { p.xp += b.xp; p.bal += b.xp; }
    p.rank = rankIdx(p.xp);
    p.week = p.weekly[thisWeek] || 0;
  }
  return { me, them, P, today, thisWeek, weeks, results, weekend: isWeekend(today), friToSun: isFriToSun(today), chapter: weeks.length };
}
