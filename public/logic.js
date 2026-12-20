// Fixed player names (always lowercase). Shared with the server functions.
export const NAMES = { p1: 'magis', p2: 'carmenita' };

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
export const CAT = { body: 'Body', mind: 'Mind', care: 'Self-care', home: 'Home', life: 'Home', us: 'Together', other: 'Other' };
export const CAT_ORDER = ['body', 'mind', 'care', 'home', 'us', 'life', 'other'];
export const HABIT_DAYS = 66; // median days to automaticity in Lally et al. 2010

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
// Each badge has 5 levels (tiers = the count needed for each). Every level pays its XP once, and a badge
// tied to quests adds +5% points per level to those quests (level V: +25%). desc: {n} = the next goal.
export const BADGE_BONUS = 0.05;
// Badges that only make sense for two people; hidden in the single-person journal.
const SOLO_SKIP = ['champ', 'team10', 'team4', 'goal1', 'meet4'];
export const LEVEL_NAMES = ['', 'I', 'II', 'III', 'IV', 'V'];
export const ACHIEVEMENTS = [
  { id: 'first', icon: 'spark', name: 'On the board', desc: 'Log {n} quests', xp: 10, tiers: [1, 50, 200, 500, 1000], count: (S) => S.questsTotal },
  { id: 'clock7', icon: 'clock', name: 'Clockwork', desc: 'Check in {n} days in a row', xp: 25, tiers: [7, 14, 30, 60, 100], count: (S) => S.checkinStreak },
  { id: 'sweat20', icon: 'dumbbell', name: 'Sweat', desc: '{n} workouts', xp: 40, tiers: [20, 50, 100, 200, 365], quests: ['cardio'], count: q('cardio') },
  { id: 'iron8', icon: 'iron', name: 'Iron', desc: '{n} strength sessions', xp: 40, tiers: [8, 25, 50, 100, 200], quests: ['strength'], count: q('strength') },
  { id: 'steps30', icon: 'steps', name: 'Wanderer', desc: '7,000+ steps on {n} days', xp: 40, tiers: [30, 60, 100, 200, 365], quests: ['steps'], count: q('steps') },
  { id: 'scholar', icon: 'book', name: 'Scholar', desc: '{n} hours of deep study', xp: 50, tiers: [50, 100, 250, 500, 1000], quests: ['deepwork'], count: q('deepwork') },
  { id: 'reader', icon: 'book', name: 'Bookworm', desc: 'Read on {n} days', xp: 30, tiers: [10, 30, 75, 150, 300], quests: ['book', 'samebook'], count: sumQ(['book', 'samebook']) },
  { id: 'hobbyist', icon: 'note', name: 'Hobbyist', desc: '{n} sessions of journaling, music, puzzles or card tricks', xp: 30, tiers: [20, 50, 100, 200, 400], quests: ['journal', 'music', 'puzzle', 'cardtrick'], count: sumQ(['journal', 'music', 'puzzle', 'cardtrick']) },
  { id: 'zen', icon: 'moon', name: 'Calm mind', desc: '{n} times meditating, phone-free or writing 3 good things', xp: 30, tiers: [15, 40, 100, 200, 400], quests: ['meditate', 'nophone', 'gratitude'], count: sumQ(['meditate', 'nophone', 'gratitude']) },
  { id: 'planner', icon: 'flag', name: 'Planner', desc: 'Plan your day or week {n} times', xp: 30, tiers: [10, 30, 75, 150, 300], quests: ['plantomorrow', 'planweek'], count: sumQ(['plantomorrow', 'planweek']) },
  { id: 'clean', icon: 'shield', name: 'Clean week', desc: '{n} full weeks with zero debuffs', xp: 40, tiers: [1, 3, 6, 12, 26], count: (S) => S.cleanWeeks },
  { id: 'unplug7', icon: 'phone', name: 'Unplugged', desc: '{n} check-ins in a row under your screen allowance', xp: 40, tiers: [7, 14, 30, 60, 100], count: (S) => S.underStreak },
  { id: 'bed7', icon: 'moon', name: 'Night owl tamed', desc: 'In bed on time {n} nights in a row', xp: 40, tiers: [7, 14, 30, 60, 100], count: (S) => S.bedStreak },
  { id: 'smile', icon: 'smile', name: 'Bright smile', desc: 'Brush or floss {n} times', xp: 25, tiers: [50, 150, 300, 600, 1000], quests: ['teeth', 'floss'], count: sumQ(['teeth', 'floss']) },
  { id: 'glow', icon: 'drop', name: 'Glow up', desc: 'Skincare {n} times', xp: 25, tiers: [30, 90, 180, 365, 730], quests: ['skincare'], count: q('skincare') },
  { id: 'wellbeing', icon: 'heart', name: 'Well kept', desc: '{n} self-care habits done', xp: 25, tiers: [30, 100, 250, 500, 1000], quests: ['shower', 'bed', 'vitamins', 'breakfast', 'veg', 'stretch', 'outside', 'groom', 'outfit'], count: sumQ(['shower', 'bed', 'vitamins', 'breakfast', 'veg', 'stretch', 'outside', 'groom', 'outfit']) },
  { id: 'water20', icon: 'drop', name: 'Hydrated', desc: 'Reach 2 L of water on {n} days', xp: 30, tiers: [20, 60, 120, 240, 365], quests: ['water'], count: q('water') },
  { id: 'spotless', icon: 'home', name: 'Spotless', desc: '{n} cleaning chores', xp: 35, tiers: [10, 40, 100, 250, 500], quests: ['bathroom', 'vacuum', 'mop', 'dust', 'kitchen', 'tidy', 'trash', 'fridge'], count: sumQ(['bathroom', 'vacuum', 'mop', 'dust', 'kitchen', 'tidy', 'trash', 'fridge']) },
  { id: 'laundry', icon: 'check', name: 'Fresh linen', desc: '{n} laundry chores', xp: 25, tiers: [10, 30, 75, 150, 300], quests: ['laundry', 'fold', 'iron', 'sheets', 'dishes'], count: sumQ(['laundry', 'fold', 'iron', 'sheets', 'dishes']) },
  { id: 'q-cook', icon: 'pan', name: 'Home chef', desc: 'Cook or meal prep {n} times', xp: 35, tiers: [20, 50, 100, 200, 365], quests: ['cook', 'mealprep', 'groceries'], count: sumQ(['cook', 'mealprep']) },
  { id: 'q-poem', icon: 'quill', name: 'Poet', desc: 'Write {n} poems', xp: 35, quest: 'poem', tiers: [20, 50, 100, 200, 365], quests: ['poem'], count: q('poem') },
  { id: 'champ', icon: 'trophy', name: 'Champion', desc: 'Win {n} weeks', xp: 30, tiers: [1, 3, 5, 10, 20], count: (S) => S.champWins },
  { id: 'team10', icon: 'heart', name: 'Team player', desc: '{n} things done together', xp: 40, tiers: [10, 30, 75, 150, 300], count: (S) => S.togetherCount },
  { id: 'novel5', icon: 'spark', name: 'Explorers', desc: '{n} long-distance date nights', xp: 40, tiers: [5, 15, 30, 60, 100], count: q('ldate') },
  { id: 'thanks10', icon: 'letter', name: 'Grateful', desc: 'Send a thank-you note on {n} days', xp: 30, tiers: [10, 30, 60, 120, 250], quests: ['thanks'], count: q('thanks') },
  { id: 'meet4', icon: 'table', name: 'Round table', desc: 'Hold {n} weekly meetings', xp: 40, tiers: [4, 12, 26, 52, 104], count: q('meeting') },
  { id: 'chores25', icon: 'check', name: 'Errand runner', desc: 'Finish {n} tasks', xp: 40, tiers: [25, 75, 150, 300, 600], count: (S) => S.tasksDone },
  { id: 'goal1', icon: 'flag', name: 'Goal getters', desc: 'Reach {n} shared goals', xp: 50, tiers: [1, 3, 5, 10, 20], count: (S) => S.goalsReached },
  { id: 'team4', icon: 'crown', name: 'Dream team', desc: 'Hit the team target {n} weeks', xp: 50, tiers: [4, 10, 20, 40, 80], count: (S) => S.teamWins },
];

export const TEAM_BONUS = 15;
export const GOAL_BONUS = 50;
export const MEETING_PTS = 15;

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
  // Oldest first, so both phones count the same entry when two were saved for the same thing.
  const entries = allEntries.filter((e) => (e.ts || 0) >= resetAt).sort((a, b) => (a.ts || 0) - (b.ts || 0) || String(a.id).localeCompare(String(b.id)));
  const startDay = dayKey(Math.max(resetAt, settings.createdAt || 0) || now);
  const mk = () => ({
    xp: 0, bal: 0, weekly: {}, todayCounts: {}, todayEarn: 0, checkinDays: new Set(), checkinByDay: {}, treatWeek: {},
    checkinToday: null, slipsByWeek: {}, questCount: {}, questByWeek: {}, earnByDay: {}, champWins: 0, todayGain: 0, todayLoss: 0, todaySlips: 0,
    questDays: {}, dayQ: {}, capPts: 0, togetherCount: 0, tasksDone: 0, taskPtsWeek: 0, homePtsWeek: 0, teamWins: 0, notesSent: 0,
  });
  const P = { p1: mk(), p2: mk() };
  const addW = (p, wk, v) => { p.weekly[wk] = (p.weekly[wk] || 0) + v; };

  const goalProgress = {}, goalBonus = new Set(), notes = [], cheers = {};
  const qdef = new Map((settings.quests || []).map((q) => [q.id, q]));
  for (const e of entries) {
    const day = e.day || dayKey(e.ts), wk = weekOfDay(day);
    if (e.kind === 'progress') { goalProgress[e.goalId] = (goalProgress[e.goalId] || 0) + (Number(e.amount) || 0); continue; }
    if (e.kind === 'note') { notes.push(e); if (P[e.who]) P[e.who].notesSent++; continue; }
    if (e.kind === 'cheer') { (cheers[e.noteId] ||= []).push(e); continue; }
    const whos = e.who === 'both' ? ['p1', 'p2'] : [e.who];
    for (const who of whos) {
    const p = P[who]; if (!p) continue;
    const pts = Number(e.pts) || 0;
    // One check-in a day and one weekly meeting a week count, even if two got saved (two phones, a slow network).
    if (e.kind === 'checkin' && p.checkinByDay[day]) continue;
    if (e.kind === 'earn' && e.questId === 'meeting' && p.questByWeek[wk]?.meeting) continue;
    if (e.kind === 'earn') {
      // Each quest has a daily cap for rank XP. Past it, taps still earn points but not XP.
      let xpOk = true;
      if (e.questId && qdef.has(e.questId)) {
        const k = day + '|' + e.questId;
        p.dayQ[k] = (p.dayQ[k] || 0) + 1;
        if (p.dayQ[k] > qmax(qdef.get(e.questId))) xpOk = false;
      }
      if (xpOk) p.xp += pts; else p.capPts += pts;
      p.bal += pts; addW(p, wk, pts);
      p.earnByDay[day] = (p.earnByDay[day] || 0) + pts;
      const id = e.questId || e.actId;
      if (id) {
        p.questCount[id] = (p.questCount[id] || 0) + 1;
        const qw = (p.questByWeek[wk] ||= {}); qw[id] = (qw[id] || 0) + 1;
        (p.questDays[id] ||= new Set()).add(day);
      }
      if (e.who === 'both' || e.cat === 'us') p.togetherCount++;
      if (e.goalId && e.bonus) goalBonus.add(e.goalId);
      if (e.taskId) { p.tasksDone++; if (wk === thisWeek) p.taskPtsWeek += pts; }
      if (wk === thisWeek && (e.taskId || e.cat === 'home')) p.homePtsWeek += pts;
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
  const team = settings.team || {};
  const teamTarget = Number(team.target) || 0;
  const results = [];
  for (const wk of weeks) {
    if (wk >= thisWeek) continue;
    const a = P.p1.weekly[wk] || 0, b = P.p2.weekly[wk] || 0;
    const champ = a > b ? 'p1' : b > a ? 'p2' : null;
    if (champ && !settings.solo) { P[champ].xp += CHAMP_BONUS; P[champ].bal += CHAMP_BONUS; P[champ].champWins++; } // no weekly winner in the single-person journal
    // Team target: counts only from the week it was switched on.
    const teamHit = !!(teamTarget && team.since && wk >= team.since && a + b >= teamTarget);
    if (teamHit) for (const who of ['p1', 'p2']) { P[who].xp += TEAM_BONUS; P[who].bal += TEAM_BONUS; P[who].teamWins++; }
    results.push({ wk, a, b, champ, teamHit });
  }
  const teamNow = { target: teamTarget, sum: (P.p1.weekly[thisWeek] || 0) + (P.p2.weekly[thisWeek] || 0), on: !!(teamTarget && team.since) };

  // shared goals
  const goals = Object.entries(settings.goals || {}).filter(([, g]) => g && typeof g === 'object').map(([id, g]) => {
    const got = goalProgress[id] || 0, target = Number(g.target) || 1;
    return { ...g, id, got, target, pct: Math.min(100, Math.round((got / target) * 100)), reached: got >= target, bonusPaid: goalBonus.has(id) };
  }).sort((x, y) => (x.reached - y.reached) || String(x.due || '9999').localeCompare(String(y.due || '9999')));
  const goalsReached = goals.filter((g) => g.bonusPaid).length;

  // achievements (one-time XP)
  for (const who of ['p1', 'p2']) {
    const p = P[who];
    const underDays = new Set(Object.entries(p.checkinByDay).filter(([, e]) => e.allow != null && e.screenMin != null && e.screenMin <= e.allow).map(([k]) => k));
    const bedDays = new Set(Object.entries(p.checkinByDay).filter(([, e]) => e.onTime).map(([k]) => k));
    const S = {
      questsTotal: Object.values(p.questCount).reduce((a, b) => a + b, 0), questCount: p.questCount,
      checkinStreak: maxStreak(p.checkinDays), underStreak: maxStreak(underDays), bedStreak: maxStreak(bedDays),
      cleanWeeks: p.cleanWeeks, champWins: p.champWins,
      togetherCount: p.togetherCount, tasksDone: p.tasksDone, goalsReached, teamWins: p.teamWins,
    };
    const mine = new Set((settings.quests || []).filter((x) => x.for === 'both' || x.for === who || !x.for).map((x) => x.id));
    p.qBonus = {};
    p.badges = ACHIEVEMENTS.filter((a) => (!a.quest || mine.has(a.quest)) && !(settings.solo && SOLO_SKIP.includes(a.id))).map((a) => {
      const cur = Math.max(0, a.count(S) || 0);
      const level = a.tiers.filter((t) => cur >= t).length, maxed = level >= a.tiers.length;
      const goal = maxed ? a.tiers[a.tiers.length - 1] : a.tiers[level];
      const from = level ? a.tiers[level - 1] : 0;
      for (const id of (level ? a.quests || [] : [])) p.qBonus[id] = (p.qBonus[id] || 0) + BADGE_BONUS * level;
      return { ...a, cur, goal, from, level, maxed, got: level > 0, earned: a.xp * level, desc: a.desc.replace('{n}', goal.toLocaleString('en-GB')) };
    });
    for (const b of p.badges) { p.xp += b.earned; p.bal += b.earned; }
    p.rank = rankIdx(p.xp);
    p.week = p.weekly[thisWeek] || 0;
    // Current streak: days in a row with a quest or a check-in, ending today (or yesterday if today is still empty).
    const active = new Set(p.checkinDays); for (const set of Object.values(p.questDays)) for (const d of set) active.add(d);
    let k = active.has(today) ? today : addDays(today, -1), run = 0;
    while (active.has(k)) { run++; k = addDays(k, -1); }
    p.streak = run;
  }
  notes.sort((a, b) => (b.ts || 0) - (a.ts || 0));
  return { me, them, P, today, thisWeek, weeks, results, weekend: isWeekend(today), friToSun: isFriToSun(today), chapter: weeks.length, teamNow, goals, notes, cheers };
}

