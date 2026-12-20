// Sound effects, synthesised with the Web Audio API (no audio files, works offline).
// Two packs: 'e1' (Training Arc: punchy 8-bit / manga hits) and 'd' (Apothecary: glass, bells, paper).
// Browsers only allow sound after a tap, so play() is always called from a click handler.

const PREF_KEY = 'pc:sound';
let ctx = null, master = null, noiseBuf = null, vary = 0;
const lastPlayed = {};
let opts = loadOpts();

function loadOpts() {
  try { return { on: true, vol: 0.6, night: true, ...(JSON.parse(localStorage.getItem(PREF_KEY)) || {}) }; } catch { return { on: true, vol: 0.6, night: true }; }
}
export const soundOpts = () => ({ ...opts });
export function setSound(patch) {
  opts = { ...opts, ...patch };
  try { localStorage.setItem(PREF_KEY, JSON.stringify(opts)); } catch { /* private mode */ }
  if (master) master.gain.value = opts.vol;
}

function ac() {
  if (!ctx) {
    // 'ambient' follows the iPhone silent switch and mixes with music instead of pausing it.
    try { if (navigator.audioSession) navigator.audioSession.type = 'ambient'; } catch { /* not supported */ }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try { ctx = new AC(); } catch { return null; }
    master = ctx.createGain();
    master.gain.value = opts.vol;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4;
    master.connect(comp).connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const ch = noiseBuf.getChannelData(0);
    for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

// ---------- building blocks ----------
function tone(t, { f = 440, f2 = null, type = 'sine', dur = 0.15, vol = 0.3, attack = 0.004, curve = 'exp', detune = 0 }) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.detune.value = detune + vary;
  o.frequency.setValueAtTime(f, t);
  if (f2) o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + attack);
  if (curve === 'exp') g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  else { g.gain.setValueAtTime(vol, t + dur * 0.7); g.gain.linearRampToValueAtTime(0.0001, t + dur); }
  o.connect(g).connect(master);
  o.start(t); o.stop(t + dur + 0.05);
}
function noise(t, { dur = 0.1, vol = 0.2, type = 'bandpass', f = 2000, f2 = null, q = 1, attack = 0.003 }) {
  const s = ctx.createBufferSource(), fl = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noiseBuf;
  fl.type = type; fl.frequency.setValueAtTime(f, t); fl.Q.value = q;
  if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(fl).connect(g).connect(master);
  s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
}
// A struck bell / glass: a few inharmonic partials that ring out.
function bell(t, f, { dur = 1.2, vol = 0.18, partials = [1, 2.76, 5.4], decay = [1, 0.5, 0.25] } = {}) {
  partials.forEach((p, i) => tone(t, { f: f * p, dur: dur * decay[i], vol: vol / (i + 1), attack: 0.002 }));
}
const N = (n) => 440 * 2 ** ((n - 69) / 12); // MIDI note -> Hz

// ---------- the two packs ----------
const PACKS = {
  // Training Arc: shonen-manga energy. Square-wave blips, impact thuds, power-up arpeggios.
  e1: {
    tap: (t) => tone(t, { f: 1400, type: 'triangle', dur: 0.03, vol: 0.07 }),
    nav: (t) => { tone(t, { f: 900, f2: 1300, type: 'square', dur: 0.05, vol: 0.05 }); },
    log: (t) => { // punch: noise crack + falling body thud + rising blip
      noise(t, { dur: 0.07, vol: 0.2, type: 'highpass', f: 1800 });
      tone(t, { f: 190, f2: 55, type: 'sine', dur: 0.18, vol: 0.38 });
      tone(t + 0.07, { f: N(76), type: 'square', dur: 0.07, vol: 0.09 });
      tone(t + 0.13, { f: N(83), type: 'square', dur: 0.1, vol: 0.09 });
    },
    clear: (t) => { // "CLEAR!" stamp: impact + bright triad
      noise(t, { dur: 0.12, vol: 0.4, type: 'lowpass', f: 900 });
      tone(t, { f: 120, f2: 45, dur: 0.25, vol: 0.5 });
      [N(72), N(76), N(79), N(84)].forEach((f, i) => tone(t + 0.06 + i * 0.06, { f, type: 'square', dur: 0.14, vol: 0.08 }));
      tone(t + 0.3, { f: N(84), type: 'triangle', dur: 0.4, vol: 0.12 });
    },
    checkin: (t) => { // whoosh + two-note chime
      noise(t, { dur: 0.35, vol: 0.25, type: 'bandpass', f: 400, f2: 4000, q: 2 });
      tone(t + 0.25, { f: N(79), type: 'triangle', dur: 0.25, vol: 0.14 });
      tone(t + 0.36, { f: N(86), type: 'triangle', dur: 0.4, vol: 0.14 });
    },
    spend: (t) => { // retro coin
      tone(t, { f: N(83), type: 'square', dur: 0.07, vol: 0.1, curve: 'lin' });
      tone(t + 0.07, { f: N(88), type: 'square', dur: 0.3, vol: 0.1 });
    },
    slip: (t) => { // taking damage
      tone(t, { f: 420, f2: 90, type: 'sawtooth', dur: 0.35, vol: 0.14 });
      noise(t, { dur: 0.2, vol: 0.3, type: 'lowpass', f: 600 });
      tone(t + 0.05, { f: 70, f2: 40, dur: 0.3, vol: 0.45 });
    },
    badge: (t) => { // power-up arpeggio
      [60, 64, 67, 72, 76, 79, 84].forEach((n, i) => tone(t + i * 0.05, { f: N(n), type: 'square', dur: 0.12, vol: 0.08 }));
      tone(t + 0.38, { f: N(84), type: 'triangle', dur: 0.6, vol: 0.15 });
    },
    rankup: (t) => { // gong + fanfare
      tone(t, { f: 65, f2: 60, dur: 2.2, vol: 0.4 }); noise(t, { dur: 0.6, vol: 0.2, type: 'bandpass', f: 300, q: 0.8 });
      [[67, 0.15], [67, 0.28], [67, 0.41], [72, 0.6], [76, 0.95], [79, 1.1]].forEach(([n, d]) => tone(t + d, { f: N(n), type: 'square', dur: n === 79 ? 0.8 : 0.16, vol: 0.09 }));
      tone(t + 1.1, { f: N(67), type: 'triangle', dur: 0.8, vol: 0.12 });
    },
    undo: (t) => { tone(t, { f: 900, f2: 300, type: 'square', dur: 0.12, vol: 0.06 }); },
    done: (t) => { // task done: sword "shing"
      noise(t, { dur: 0.25, vol: 0.18, type: 'highpass', f: 5000 });
      tone(t, { f: 2400, f2: 3200, type: 'sine', dur: 0.3, vol: 0.06 });
      tone(t + 0.05, { f: N(79), type: 'square', dur: 0.12, vol: 0.08 });
    },
    note: (t) => { // message: speed lines whoosh up
      noise(t, { dur: 0.25, vol: 0.2, type: 'bandpass', f: 800, f2: 6000, q: 3 });
      tone(t + 0.15, { f: N(81), type: 'triangle', dur: 0.2, vol: 0.12 });
    },
    cheer: (t) => { [N(84), N(88)].forEach((f, i) => tone(t + i * 0.08, { f, type: 'square', dur: 0.1, vol: 0.08 })); noise(t, { dur: 0.15, vol: 0.15, type: 'highpass', f: 3000 }); },
    win: (t) => { [60, 64, 67, 72, 67, 72, 76, 79].forEach((n, i) => tone(t + i * 0.09, { f: N(n), type: 'square', dur: 0.12, vol: 0.09 })); tone(t + 0.75, { f: N(84), type: 'triangle', dur: 1, vol: 0.15 }); },
    error: (t) => { tone(t, { f: 330, type: 'triangle', dur: 0.1, vol: 0.12 }); tone(t + 0.12, { f: 247, type: 'triangle', dur: 0.16, vol: 0.12 }); },
  },
  // The Apothecary: glass vials, a brass counter bell, paper and wax.
  d: {
    tap: (t) => { noise(t, { dur: 0.025, vol: 0.12, type: 'bandpass', f: 2500, q: 4 }); tone(t, { f: 620, type: 'triangle', dur: 0.04, vol: 0.05 }); },
    nav: (t) => { noise(t, { dur: 0.18, vol: 0.12, type: 'bandpass', f: 1800, f2: 3500, q: 1.5 }); }, // page turn
    log: (t) => { // pill drops into a glass vial: clink-clink
      bell(t, 2350, { dur: 0.35, vol: 0.16, partials: [1, 2.32, 3.9], decay: [1, 0.5, 0.3] });
      bell(t + 0.09, 2900, { dur: 0.3, vol: 0.1, partials: [1, 2.32], decay: [1, 0.4] });
      noise(t, { dur: 0.03, vol: 0.12, type: 'highpass', f: 4000 });
    },
    clear: (t) => { // a full bottle: soft bell chord
      bell(t, N(79), { dur: 1.4, vol: 0.14 });
      bell(t + 0.12, N(83), { dur: 1.3, vol: 0.12 });
      bell(t + 0.24, N(86), { dur: 1.6, vol: 0.12 });
    },
    checkin: (t) => { // rubber stamp thump + quill scratch
      tone(t, { f: 140, f2: 70, dur: 0.12, vol: 0.4 }); noise(t, { dur: 0.06, vol: 0.25, type: 'lowpass', f: 700 });
      [0.18, 0.26, 0.33].forEach((d) => noise(t + d, { dur: 0.06, vol: 0.08, type: 'bandpass', f: 5000, q: 6 }));
      bell(t + 0.45, N(84), { dur: 0.9, vol: 0.1 });
    },
    spend: (t) => { // brass counter bell
      bell(t, 1567, { dur: 1.6, vol: 0.2, partials: [1, 2.0, 2.76, 5.4], decay: [1, 0.7, 0.5, 0.2] });
      noise(t, { dur: 0.04, vol: 0.15, type: 'highpass', f: 3000 });
    },
    slip: (t) => { // a cork pops, low "tut-tut"
      noise(t, { dur: 0.05, vol: 0.3, type: 'bandpass', f: 900, q: 3 }); tone(t, { f: 500, f2: 200, dur: 0.08, vol: 0.2 });
      tone(t + 0.15, { f: N(50), type: 'triangle', dur: 0.25, vol: 0.2 });
      tone(t + 0.42, { f: N(46), type: 'triangle', dur: 0.4, vol: 0.2 });
    },
    badge: (t) => { // wax seal pressed + music-box notes
      tone(t, { f: 110, f2: 60, dur: 0.15, vol: 0.4 });
      [76, 79, 83, 88].forEach((n, i) => bell(t + 0.15 + i * 0.12, N(n), { dur: 0.9, vol: 0.1, partials: [1, 3.0], decay: [1, 0.3] }));
    },
    rankup: (t) => { // music box waltz up
      [72, 76, 79, 84, 79, 84, 88, 91].forEach((n, i) => bell(t + i * 0.16, N(n), { dur: 1.1, vol: 0.11, partials: [1, 3.0], decay: [1, 0.3] }));
      bell(t + 1.4, N(72), { dur: 2.2, vol: 0.14 });
    },
    undo: (t) => { noise(t, { dur: 0.22, vol: 0.12, type: 'bandpass', f: 3500, f2: 1200, q: 1.5 }); },
    done: (t) => { // ticked off the list: pen tick + glass
      noise(t, { dur: 0.05, vol: 0.12, type: 'bandpass', f: 4500, q: 5 });
      bell(t + 0.06, N(88), { dur: 0.6, vol: 0.1, partials: [1, 2.32], decay: [1, 0.4] });
    },
    note: (t) => { // envelope sealed
      noise(t, { dur: 0.2, vol: 0.12, type: 'bandpass', f: 2200, f2: 900, q: 1.2 });
      tone(t + 0.2, { f: 130, f2: 70, dur: 0.12, vol: 0.35 });
    },
    cheer: (t) => { bell(t, N(84), { dur: 0.7, vol: 0.12 }); bell(t + 0.1, N(91), { dur: 0.8, vol: 0.1 }); },
    win: (t) => { [72, 76, 79, 84].forEach((n, i) => bell(t + i * 0.14, N(n), { dur: 1.4, vol: 0.13 })); bell(t + 0.7, N(96), { dur: 2, vol: 0.1 }); },
    error: (t) => { tone(t, { f: N(57), type: 'triangle', dur: 0.15, vol: 0.15 }); tone(t + 0.16, { f: N(53), type: 'triangle', dur: 0.25, vol: 0.15 }); },
  },
};

export const SOUND_NAMES = Object.keys(PACKS.e1);

// Quiet hours: from 22:00 to 07:00 sounds stay off unless 'Quiet at night' is turned off.
export const quietNow = (d = new Date()) => opts.night && (d.getHours() >= 22 || d.getHours() < 7);

// play('log') in the current look's pack. Never throws. force: the Settings sample, which ignores quiet hours.
export function play(name, pack = document.body.dataset.theme, { force = false } = {}) {
  if (!opts.on || document.hidden || (!force && quietNow())) return;
  const now = Date.now();
  if (!force && now - (lastPlayed[name] || 0) < 90) return; // a double tap doesn't stack two sounds
  lastPlayed[name] = now;
  vary = (Math.random() * 2 - 1) * 18; // a few cents of variation so repeats don't sound mechanical
  try {
    if (!ac()) return;
    const p = PACKS[pack] || PACKS.e1;
    (p[name] || p.tap)(ctx.currentTime + 0.01);
  } catch { /* audio unavailable */ }
}
