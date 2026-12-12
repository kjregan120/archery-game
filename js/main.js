/*
 * Steppe Archer: horseback archery for phones (portrait).
 * Built on the Archery Game by Adnan Zawad Toky (MIT).
 * No external assets: every sprite is drawn on the canvas and every sound is synthesized.
 *
 * The world is a simple 3D scene: x is left/right, y is height, z is distance ahead.
 * The camera rides with the horse, so the ground and the animals slide toward it.
 */
(() => {
'use strict';

/* ================================================================== utils */
const TAU = Math.PI * 2, DEG = Math.PI / 180;
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const pick = arr => arr[(Math.random() * arr.length) | 0];
const smooth = t => t * t * (3 - 2 * t);
const wrap01 = v => v - Math.floor(v);
const FONT = '"Trebuchet MS", "Segoe UI", system-ui, -apple-system, Roboto, sans-serif';
const INK = '#1d2452';
const $ = id => document.getElementById(id);

function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function weighted(list) {
  let tot = 0;
  for (const [, w] of list) tot += w;
  let r = Math.random() * tot;
  for (const [k, w] of list) { r -= w; if (r <= 0) return k; }
  return list[0][0];
}

const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } },
};

function buzz(ms) { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) { /* unsupported */ } }

/* ============================================================== tuning */
const G = 12;                 // gravity, m/s² (a little heavier than real, so arrows fly fast)
const CAM_H = 4;              // camera height, m (just above and behind the rider)
const Z_NEAR = 8;             // ground distance seen at the bottom edge of the screen
const Z_FAR = 150;            // draw distance
const LAUNCH_EL = 8 * DEG;    // bow elevation
const V_MIN = 20, V_MAX = 52; // arrow speed at no draw / full draw
const MAX_YAW = 32 * DEG;     // how far left/right you can aim
const STRIDE = 0.62;          // seconds per gallop stride
const BEATS = [0, 0.12, 0.24];// hoofbeats in a stride; then the horse is airborne
const STEADY_AT = 0.63;       // middle of the airborne moment
const SIZE = 1.3;             // animals are drawn a little larger than life
const QUIVER_START = 15, QUIVER_MAX = 25;

/* ================================================================== audio */
const Sound = (() => {
  let ac = null, master, sfx, music, wind, noiseBuf;
  let muted = store.get('steppe.muted', false);
  let musicOn = false, nextNote = 0, step = 0, mi = 5;

  function init() {
    if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ac = new AC();
    master = ac.createGain(); master.gain.value = muted ? 0 : 1; master.connect(ac.destination);
    sfx = ac.createGain(); sfx.gain.value = 0.8; sfx.connect(master);
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1500; lp.connect(master);
    music = ac.createGain(); music.gain.value = 0; music.connect(lp);
    noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // steppe wind
    const src = ac.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
    const wf = ac.createBiquadFilter(); wf.type = 'lowpass'; wf.frequency.value = 360;
    wind = ac.createGain(); wind.gain.value = 0;
    src.connect(wf); wf.connect(wind); wind.connect(master); src.start();
    setInterval(schedule, 60);
  }

  function tone(freq, dur, o = {}) {
    if (!ac) return;
    const t = o.at !== undefined ? o.at : ac.currentTime + (o.delay || 0);
    const osc = ac.createOscillator(), g = ac.createGain();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(freq, t);
    if (o.slideTo) osc.frequency.exponentialRampToValueAtTime(o.slideTo, t + dur);
    if (o.vib) {
      const lfo = ac.createOscillator(), lg = ac.createGain();
      lfo.frequency.value = 5.2; lg.gain.value = freq * 0.012;
      lfo.connect(lg); lg.connect(osc.frequency); lfo.start(t); lfo.stop(t + dur + 0.05);
    }
    const vol = o.vol || 0.3;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + (o.attack || 0.005));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g); g.connect(o.dest || sfx);
    osc.start(t); osc.stop(t + dur + 0.05);
  }

  function noise(dur, o = {}) {
    if (!ac) return;
    const t = o.at !== undefined ? o.at : ac.currentTime + (o.delay || 0);
    const src = ac.createBufferSource(); src.buffer = noiseBuf;
    const f = ac.createBiquadFilter();
    f.type = o.type || 'bandpass';
    f.frequency.setValueAtTime(o.freq || 1000, t);
    if (o.freqTo) f.frequency.exponentialRampToValueAtTime(o.freqTo, t + dur);
    f.Q.value = o.q || 1;
    const g = ac.createGain();
    g.gain.setValueAtTime(o.vol || 0.3, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(o.dest || sfx);
    src.start(t, Math.random()); src.stop(t + dur + 0.05);
  }

  // A drone and a wandering pentatonic fiddle line, in time with the gallop.
  const STEP = STRIDE / 2;
  const SCALE = [57, 60, 62, 64, 67, 69, 72, 74, 76, 79, 81];
  const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
  function schedule() {
    if (!ac || !musicOn) return;
    while (nextNote < ac.currentTime + 0.3) {
      if (step % 32 === 0) {
        tone(mtof(45), STEP * 33, { type: 'sawtooth', vol: 0.06, attack: 1.4, at: nextNote, dest: music });
        tone(mtof(52), STEP * 33, { type: 'sawtooth', vol: 0.035, attack: 1.8, at: nextNote, dest: music });
      }
      const s = step % 8;
      if ((s === 0 || s === 3 || s === 5) && Math.random() < 0.8) {
        mi = clamp(mi + pick([-2, -1, -1, 0, 1, 1, 2]), 2, SCALE.length - 1);
        tone(mtof(SCALE[mi]), STEP * rand(1.3, 2.6), { type: 'sawtooth', vol: 0.045, attack: 0.06, at: nextNote, dest: music, vib: true });
      }
      nextNote += STEP;
      step++;
    }
  }

  return {
    init,
    get muted() { return muted; },
    setMuted(m) {
      muted = m; store.set('steppe.muted', m);
      if (master) master.gain.setTargetAtTime(m ? 0 : 1, ac.currentTime, 0.02);
    },
    music(on) {
      if (!ac) return;
      if (on && !musicOn) { nextNote = ac.currentTime + 0.1; step = 0; }
      musicOn = on;
      music.gain.setTargetAtTime(on ? 1 : 0, ac.currentTime, 0.3);
      wind.gain.setTargetAtTime(on ? 0.05 : 0, ac.currentTime, 0.5);
    },
    hoof(v) { tone(rand(60, 74), 0.11, { vol: 0.3 * v, slideTo: 40 }); noise(0.05, { type: 'lowpass', freq: 450, vol: 0.18 * v }); },
    creak(p) { noise(0.07, { freq: 420 + p * 700, q: 14, vol: 0.16 }); },
    nock() { tone(1200, 0.03, { type: 'square', vol: 0.03 }); noise(0.03, { type: 'highpass', freq: 4000, vol: 0.06 }); },
    twang(p) {
      tone(150 + p * 70, 0.26, { type: 'triangle', vol: 0.36, slideTo: 85 });
      noise(0.05, { type: 'highpass', freq: 3000, vol: 0.14 });
      noise(0.45, { freq: 2000, freqTo: 380, q: 0.7, vol: 0.12, delay: 0.03 });
    },
    steady() { tone(1568, 0.12, { vol: 0.1 }); tone(2093, 0.16, { vol: 0.08, delay: 0.05 }); },
    thunk() { tone(150, 0.16, { vol: 0.5, slideTo: 55 }); noise(0.08, { type: 'lowpass', freq: 1100, vol: 0.35 }); },
    score(m) {
      const n = [880, 1047, 1175, 1319, 1568, 1760];
      for (let i = 0; i < Math.min(2 + m, 6); i++) tone(n[i], 0.22, { type: 'triangle', vol: 0.16, delay: 0.06 + i * 0.06 });
    },
    ground() { noise(0.1, { type: 'lowpass', freq: 650, vol: 0.14 }); },
    baa() { tone(420, 0.18, { type: 'sawtooth', vol: 0.06, slideTo: 380, vib: true }); tone(400, 0.3, { type: 'sawtooth', vol: 0.06, slideTo: 330, vib: true, delay: 0.17 }); },
    level() { [440, 523, 587, 659, 784, 880].forEach((f, i) => tone(f, 0.25, { type: 'triangle', vol: 0.14, delay: i * 0.08 })); },
    over() { [587, 523, 440, 392, 330].forEach((f, i) => tone(f, 0.45, { type: 'triangle', vol: 0.2, delay: i * 0.16 })); },
    fanfare() { [440, 587, 659, 880, 659, 880].forEach((f, i) => tone(f, 0.32, { type: 'square', vol: 0.07, delay: i * 0.12 })); },
    start() { [440, 523, 659, 880].forEach((f, i) => tone(f, 0.18, { type: 'triangle', vol: 0.2, delay: i * 0.07 })); },
  };
})();

/* ======================================================= canvas & layout */
const stage = $('stage');
const canvas = $('game');
const ctx = canvas.getContext('2d');
const skyCv = document.createElement('canvas');
const skx = skyCv.getContext('2d');
const probe = $('safeProbe');

let W = 0, H = 0, DPR = 1;
let HZ = 0;          // horizon line, px
let F = 1;           // focal length, px
let RS = 1;          // rider sprite scale, px per unit
let maxPull = 150;   // drag distance for a full draw, px
let safe = { t: 0, r: 0, b: 0, l: 0 };
let groundGrad, hazeGrad;

function resize() {
  const r = stage.getBoundingClientRect();
  W = Math.max(200, r.width); H = Math.max(300, r.height);
  DPR = Math.min(window.devicePixelRatio || 1, 2.5);
  canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
  const cs = getComputedStyle(probe);
  safe = { t: parseFloat(cs.paddingTop) || 0, r: parseFloat(cs.paddingRight) || 0,
           b: parseFloat(cs.paddingBottom) || 0, l: parseFloat(cs.paddingLeft) || 0 };

  HZ = Math.round(H * 0.31);
  F = (H - HZ) * Z_NEAR / CAM_H;
  RS = Math.min(H * 0.00105, W / 330);
  maxPull = clamp(H * 0.24, 120, 260);

  groundGrad = ctx.createLinearGradient(0, HZ, 0, H);
  groundGrad.addColorStop(0, '#d9dc8c');
  groundGrad.addColorStop(0.12, '#b6d662');
  groundGrad.addColorStop(0.45, '#7fc24a');
  groundGrad.addColorStop(1, '#3f9440');
  hazeGrad = ctx.createLinearGradient(0, HZ - 8, 0, HZ + 34);
  hazeGrad.addColorStop(0, 'rgba(255,244,214,0)');
  hazeGrad.addColorStop(0.25, 'rgba(255,244,214,0.55)');
  hazeGrad.addColorStop(1, 'rgba(255,244,214,0)');

  buildSky();
  makeClouds();
}

const halfW = z => (W / 2) * z / F;
function proj(x, y, z) {
  const s = F / z;
  return { x: W / 2 + (x - cam.x) * s, y: HZ + (cam.y - y) * s, s };
}

/* ================================================================== sky */
function buildSky() {
  skyCv.width = Math.round(W * DPR); skyCv.height = Math.round((HZ + 2) * DPR);
  const c = skx;
  c.setTransform(DPR, 0, 0, DPR, 0, 0);
  const g = c.createLinearGradient(0, 0, 0, HZ);
  g.addColorStop(0, '#2a63d4');
  g.addColorStop(0.45, '#58a8f0');
  g.addColorStop(0.8, '#a9dcf6');
  g.addColorStop(1, '#ffe2ad');
  c.fillStyle = g; c.fillRect(0, 0, W, HZ + 2);

  // sun
  const sx = W * 0.78, sy = HZ * 0.4, sr = Math.max(18, W * 0.065);
  const sg = c.createRadialGradient(sx, sy, sr * 0.6, sx, sy, sr * 3.4);
  sg.addColorStop(0, 'rgba(255,246,200,0.85)');
  sg.addColorStop(1, 'rgba(255,246,200,0)');
  c.fillStyle = sg; c.fillRect(0, 0, W, HZ);
  c.fillStyle = '#fff6cf'; c.beginPath(); c.arc(sx, sy, sr, 0, TAU); c.fill();

  // Altai peaks
  const rng = mulberry32(7);
  const peaks = [];
  for (let x = -W * 0.1; x < W * 1.1; x += W * (0.07 + rng() * 0.08)) {
    peaks.push({ x, h: HZ * (0.12 + rng() * 0.2), w: W * (0.1 + rng() * 0.1) });
  }
  for (const p of peaks) {
    const top = HZ - p.h;
    c.fillStyle = '#8fa3dc';
    c.beginPath(); c.moveTo(p.x - p.w, HZ); c.lineTo(p.x, top); c.lineTo(p.x + p.w, HZ); c.fill();
    c.fillStyle = '#a9b9e8';                                      // sunlit face
    c.beginPath(); c.moveTo(p.x, top); c.lineTo(p.x + p.w, HZ); c.lineTo(p.x + p.w * 0.2, HZ); c.fill();
    const f = 0.3;                                                // snow cap
    c.fillStyle = '#f4f8ff';
    c.beginPath();
    c.moveTo(p.x - p.w * f, top + p.h * f);
    c.lineTo(p.x, top);
    c.lineTo(p.x + p.w * f, top + p.h * f);
    c.lineTo(p.x + p.w * f * 0.4, top + p.h * f * 0.75);
    c.lineTo(p.x, top + p.h * f * 1.05);
    c.lineTo(p.x - p.w * f * 0.5, top + p.h * f * 0.8);
    c.fill();
  }
  // rolling foothills
  const hill = (col, base, amp, f1, f2, ph) => {
    c.fillStyle = col; c.beginPath(); c.moveTo(0, HZ + 2);
    for (let x = 0; x <= W + 4; x += 4) {
      c.lineTo(x, HZ - base - amp * (0.6 * Math.sin(x * f1 + ph) + 0.4 * Math.sin(x * f2 + ph * 2)));
    }
    c.lineTo(W, HZ + 2); c.fill();
  };
  hill('#9cc3a0', HZ * 0.07, HZ * 0.035, 0.011, 0.027, 1);
  hill('#b4cf7c', HZ * 0.025, HZ * 0.02, 0.017, 0.041, 3);
}

let clouds = [];
function makeClouds() {
  clouds = [];
  for (let i = 0; i < 5; i++) {
    clouds.push({ x: rand(0, W), y: rand(HZ * 0.12, HZ * 0.6), s: rand(0.6, 1.2) * Math.max(0.7, W / 420), v: rand(3, 9) });
  }
}
function drawCloud(x, y, s) {
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.beginPath();
  ctx.ellipse(x, y, 46 * s, 14 * s, 0, 0, TAU);
  ctx.ellipse(x - 18 * s, y - 8 * s, 20 * s, 14 * s, 0, 0, TAU);
  ctx.ellipse(x + 10 * s, y - 13 * s, 24 * s, 18 * s, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = 'rgba(190,215,245,0.6)';
  ctx.beginPath(); ctx.ellipse(x, y + 6 * s, 40 * s, 6 * s, 0, 0, TAU); ctx.fill();
}

/* ================================================================ state */
const cam = { x: 0, y: CAM_H, lean: 0 };
const gal = { phase: 0 };
const aim = { active: false, id: null, sx: 0, sy: 0, cx: 0, cy: 0, pull: 0, yaw: 0, nocked: true, reload: 0, creak: 0, steady: 0 };
const wob = { yaw: 0, el: 0 };

let mode = 'menu';
let gt = 0, travel = 0, horseSpeed = 6.5;
let animals = [], arrows = [], decor = [], parts = [], texts = [], marks = [];
let score = 0, best = store.get('steppe.best', 0), quiver = QUIVER_START, level = 1;
let kills = 0, shots = 0, hits = 0, combo = 0, maxCombo = 0, longest = 0;
let P, spawnT = 1, endT = 0, banner = null, overReady = false, steadyTip = 0;

function params(l) {
  const pool = [['deer', 4], ['gazelle', 2.4]];
  if (l >= 2) pool.push(['hare', 2.2]);
  if (l >= 3) pool.push(['crane', 1.8], ['sheep', 1.2]);
  if (l >= 4) pool.push(['wolf', 2.2]);
  return {
    pool,
    spawn: Math.max(0.8, 2.3 - 0.16 * (l - 1)),
    maxAlive: Math.min(8, 3 + Math.floor(l / 2)),
    speed: Math.min(1.8, 1 + 0.08 * (l - 1)),
    wob: (1.7 + Math.min(2.6, 0.26 * (l - 1))) * DEG,
    horse: Math.min(9.5, 6.5 + 0.3 * (l - 1)),
  };
}
const UNLOCK = { 2: 'Hares join the hunt', 3: 'Cranes overhead. Spare the sheep!', 4: 'Wolves on the run' };
P = params(1);

function resetGame() {
  score = 0; quiver = QUIVER_START; level = 1; kills = 0; shots = 0; hits = 0;
  combo = 0; maxCombo = 0; longest = 0; endT = 0; banner = null;
  P = params(1); horseSpeed = P.horse; spawnT = 1.2;
  animals = []; arrows = []; parts = []; texts = []; marks = [];
  aim.active = false; aim.pull = 0; aim.nocked = true; aim.reload = 0;
  steadyTip = store.get('steppe.steadyTip', 0);
}

/* ============================================================= gallop */
function bobv(ph) {
  return ph >= 0.24 ? Math.sin(Math.PI * (ph - 0.24) / 0.76) : -0.3 * Math.sin(Math.PI * ph / 0.24);
}
function steadiness(ph) {
  let d = Math.abs(ph - STEADY_AT); d = Math.min(d, 1 - d);
  return smooth(clamp(1 - (d - 0.07) / 0.12, 0, 1));
}
// 0 while the hoof is planted between s and e, then a lift arc until it lands again
function legLift(ph, s, e) {
  const span = wrap01(e - s), into = wrap01(ph - s);
  return into <= span ? 0 : Math.sin(Math.PI * (into - span) / (1 - span));
}

/* ============================================================== species */
// box: hit box in unscaled metres (hx = half length, y0..y1 = height band)
const SP = {
  deer:    { name: 'Red deer', pts: 10, speed: 3.2, gait: 1.5, refund: 1, box: { hx: 0.95, y0: 0.15, y1: 1.95 }, vz: [-1, 2] },
  gazelle: { name: 'Gazelle', pts: 15, speed: 5.0, gait: 2.1, refund: 1, box: { hx: 0.7, y0: 0.12, y1: 1.35 }, vz: [1, 4] },
  wolf:    { name: 'Wolf', pts: 20, speed: 3.8, gait: 1.9, refund: 1, box: { hx: 0.85, y0: 0.1, y1: 1.1 }, vz: [-2.5, 0.5] },
  hare:    { name: 'Hare', pts: 25, speed: 4.0, gait: 2.6, refund: 1, box: { hx: 0.45, y0: 0, y1: 0.75 }, vz: [-0.5, 0.5] },
  crane:   { name: 'Crane', pts: 30, speed: 4.4, gait: 1.5, refund: 2, box: { hx: 0.85, y0: -0.4, y1: 0.4 }, vz: [-1, 1], fly: true },
  sheep:   { name: 'Sheep', pts: 0, speed: 0.45, gait: 0.7, refund: 0, box: { hx: 0.65, y0: 0.08, y1: 1.0 }, vz: [0, 0] },
};

function spawnAnimal(type, o = {}) {
  const sp = SP[type];
  const side = o.side || (Math.random() < 0.5 ? -1 : 1);
  const z = o.z || rand(32, 84);
  const x = o.x !== undefined ? o.x : cam.x + side * (halfW(z) + 2.5);
  const dir = o.dir || -side;
  const speed = sp.speed * rand(0.85, 1.15) * (type === 'sheep' ? 1 : P.speed);
  animals.push({
    type, x, z, vx: dir * speed, vz: rand(sp.vz[0], sp.vz[1]), face: dir,
    alt: sp.fly ? rand(4, 7) : 0, baseAlt: 0, ph: Math.random(), t: 0, seed: rand(0, 10),
    state: 'alive', fall: 0, alpha: 1, entered: false, hit: null, graze: Math.random() < 0.5,
  });
  const a = animals[animals.length - 1];
  a.baseAlt = a.alt;
  return a;
}

function spawn() {
  const type = weighted(P.pool);
  if (type === 'sheep') {
    const z = rand(48, 78), x = cam.x + rand(-3, 3);
    const n = 3 + (Math.random() < 0.5 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const s = spawnAnimal('sheep', { z: z + rand(-4, 4), x: x + rand(-3, 3), dir: Math.random() < 0.5 ? -1 : 1 });
      s.entered = true;
    }
  } else {
    spawnAnimal(type);
  }
}

/* ================================================================ decor */
const FLOWERS = ['#ffd23f', '#ff6fb5', '#ffffff', '#b07cff', '#ff8a3d'];
function newDecor(z) {
  const r = Math.random();
  const type = r < 0.58 ? 'tuft' : r < 0.78 ? 'flower' : r < 0.87 ? 'rock' : r < 0.955 ? 'bush' : r < 0.98 ? 'ovoo' : 'ger';
  let x;
  if (type === 'ger' || type === 'ovoo') {
    x = cam.x + (Math.random() < 0.5 ? -1 : 1) * rand(halfW(z) * 0.35 + 5, halfW(z) * 1.05 + 6);
  } else {
    const spread = halfW(z) * 1.25 + 2;
    x = cam.x + rand(-spread, spread);
  }
  return { type, x, z, k: rand(0.75, 1.3), col: pick(FLOWERS), v: Math.random() };
}
function makeDecor() {
  decor = [];
  for (let i = 0; i < 80; i++) decor.push(newDecor(rand(9, Z_FAR)));
}

/* ============================================================ effects */
function burst(x, y, n, colors, o = {}) {
  for (let i = 0; i < n; i++) {
    const a = rand(0, TAU), sp = rand(o.min || 60, o.max || 240);
    parts.push({
      x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - (o.up || 60), g: o.g === undefined ? 380 : o.g,
      life: 0, max: rand(0.45, 0.9), r: rand(o.rmin || 2, o.rmax || 4.5), col: pick(colors),
      kind: o.kind || 'dot', rot: rand(0, TAU), vr: rand(-8, 8),
    });
  }
}
function dust(x, y, s) {
  parts.push({ x, y, vx: rand(-30, 30), vy: rand(10, 40), g: 0, life: 0, max: rand(0.5, 0.8), r: s, col: 'rgba(214,190,130,', kind: 'dust', rot: 0, vr: 0 });
}
function addText(str, x, y, o = {}) {
  texts.push({ str, x, y, life: 0, max: o.max || 1.2, size: o.size || 26, color: o.color || '#fff', sub: o.sub || '', subColor: o.subColor || '#ffe58a' });
}
function showBanner(title, sub) { banner = { title, sub, t: 0 }; }

/* ============================================================== shooting */
function riderPose() {
  const u = RS;
  const bob = bobv(gal.phase);
  const aimX = aim.yaw / MAX_YAW;
  const lean = clamp(cam.lean, -2, 2);
  const dx = aimX * 8 + lean * 3;
  const ox = W / 2 + 12 * u + lean * 4 * u;
  const oy = H - 150 * u - safe.b * 0.5 - bob * 9 * u;
  const shake = aim.active ? wob.yaw / MAX_YAW * 80 : 0;
  const B = { x: -12 + aimX * 82 + shake, y: -262 - aim.pull * 6 - (aim.active ? wob.el / DEG * 6 : 0) };
  return { u, ox, oy, dx, aimX, B, bob };
}
const toScreen = (p, pose) => ({ x: pose.ox + p.x * pose.u, y: pose.oy + p.y * pose.u });

function launch() {
  const pose = riderPose();
  const b = toScreen(pose.B, pose);
  const y0 = 2.4;
  const z0 = clamp((cam.y - y0) * F / Math.max(20, b.y - HZ), 3, 14);
  const x0 = cam.x + (b.x - W / 2) * z0 / F;
  const v = Math.sqrt(lerp(V_MIN * V_MIN, V_MAX * V_MAX, aim.pull));
  const yaw = aim.yaw + wob.yaw, el = LAUNCH_EL + wob.el;
  return {
    x: x0, y: y0, z: z0,
    vx: v * Math.cos(el) * Math.sin(yaw), vy: v * Math.sin(el), vz: v * Math.cos(el) * Math.cos(yaw),
  };
}
const flightTime = L => (L.vy + Math.sqrt(L.vy * L.vy + 2 * G * L.y)) / G;
// time at which the arrow drops through body height, where the reticle is drawn
const AIM_Y = 0.8;
const aimTime = L => (L.vy + Math.sqrt(Math.max(0, L.vy * L.vy + 2 * G * (L.y - AIM_Y)))) / G;

function fire() {
  const L = launch();
  const steady = aim.steady >= 0.5;
  quiver--; shots++;
  arrows.push({ ...L, state: 'fly', t: 0, steady });
  // ground marker where the arrow is due to land (moves with the ground)
  const tl = aimTime(L);
  marks.push({ x: L.x + L.vx * tl, z: L.z + L.vz * tl + horseSpeed * tl, t: 0, max: tl + 0.3, steady });
  Sound.twang(aim.pull);
  buzz(12);
  if (steady) {
    Sound.steady();
    const b = toScreen(riderPose().B, riderPose());
    addText('STEADY', b.x, b.y - 30, { size: 18, color: '#ffd23f', max: 0.8 });
    if (steadyTip < 3) { steadyTip++; store.set('steppe.steadyTip', steadyTip); }
  }
  aim.nocked = false;
  aim.reload = 0.3;
  aim.pull = 0;
}

function release() {
  if (!aim.active) return;
  aim.active = false;
  aim.id = null;
  if (mode === 'play' && aim.nocked && aim.pull >= 0.12 && quiver > 0) fire();
}

function comboMult(c) { return Math.min(4, 1 + Math.floor((c - 1) / 2)); }

function onHit(an, a) {
  const sp = SP[an.type];
  const top = proj(an.x, an.alt + sp.box.y1 * SIZE, an.z);
  if (an.type === 'sheep') {
    const lost = Math.min(quiver, 2);
    quiver -= lost; combo = 0;
    an.state = 'flee'; an.vx = (an.x > cam.x ? 1 : -1) * 6; an.face = Math.sign(an.vx); an.vz = 3;
    Sound.baa(); buzz([20, 40, 20]);
    addText('BAA!', top.x, top.y - 10, { size: 24, color: '#ffffff', sub: lost ? `-${lost} arrows` : 'the herder frowns', subColor: '#ff8f8f' });
    burst(top.x, top.y + 10, 10, ['#ffffff', '#f2efe6'], { min: 30, max: 120, g: 80, up: 20 });
    return;
  }
  const dist = Math.round(an.z);
  an.state = 'down'; an.t = 0;
  an.hit = { x: (a.x - an.x) / SIZE * an.face, y: -(a.y - an.alt) / SIZE };
  hits++; kills++; combo++;
  maxCombo = Math.max(maxCombo, combo);
  longest = Math.max(longest, dist);
  const mult = comboMult(combo);
  const distBonus = 1 + Math.max(0, dist - 30) / 50;
  const pts = Math.round(sp.pts * distBonus) * mult * (a.steady ? 2 : 1);
  score += pts;
  quiver = Math.min(QUIVER_MAX, quiver + sp.refund);
  const bits = [dist + ' m'];
  if (a.steady) bits.push('steady ×2');
  if (mult > 1) bits.push('streak ×' + mult);
  addText('+' + pts, top.x, top.y - 8, { size: 30, color: a.steady ? '#ffd23f' : '#ffffff', sub: bits.join(' · ') });
  const c = proj(an.x, an.alt + (sp.box.y0 + sp.box.y1) * 0.5 * SIZE, an.z);
  burst(c.x, c.y, 16, ['#ffd23f', '#ffffff', '#ff9f43'], { kind: 'star', rmin: 2.5, rmax: 5 });
  if (an.type === 'crane') burst(c.x, c.y, 10, ['#e8edf3', '#c8cfd8', '#20242c'], { kind: 'feather', g: 120, min: 40, max: 140 });
  Sound.thunk(); Sound.score(mult); buzz(25);
  const nl = 1 + Math.floor(kills / 5);
  if (nl > level) {
    level = nl; P = params(level); horseSpeed = P.horse;
    showBanner('LEVEL ' + level, UNLOCK[level] || 'Faster, wilder, further');
    Sound.level();
  }
}

function onMiss(a) {
  if (combo >= 3) {
    const p = proj(a.x, 0.5, Math.max(a.z, 10));
    addText('streak lost', p.x, p.y - 20, { size: 16, color: '#ffb3b3', max: 0.9 });
  }
  combo = 0;
}

/* ================================================================ update */
function update(dt) {
  if (mode === 'paused') return;
  gt += dt;

  // gallop & camera
  const prev = gal.phase;
  gal.phase = wrap01(gal.phase + dt / STRIDE);
  for (let i = 0; i < BEATS.length; i++) {
    const b = BEATS[i];
    const db = wrap01(b - prev);
    const crossed = db > 0 && db <= wrap01(gal.phase - prev);
    if (crossed) {
      if (mode === 'play') Sound.hoof([0.8, 1, 0.7][i]);
      const pose = riderPose();
      dust(pose.ox + rand(-60, 60) * pose.u, H - safe.b - rand(0, 20), rand(10, 18) * pose.u);
    }
  }
  cam.y = CAM_H + 0.12 * bobv(gal.phase);
  cam.x = 2.6 * Math.sin(gt * 0.37) + 0.8 * Math.sin(gt * 0.83 + 1);
  cam.lean = 2.6 * 0.37 * Math.cos(gt * 0.37) + 0.8 * 0.83 * Math.cos(gt * 0.83 + 1);
  travel += horseSpeed * dt;

  for (const c of clouds) { c.x -= c.v * dt; if (c.x < -80 * c.s) { c.x = W + 80 * c.s; c.y = rand(HZ * 0.12, HZ * 0.6); } }

  // scenery
  for (let i = 0; i < decor.length; i++) {
    const d = decor[i];
    d.z -= horseSpeed * dt;
    if (d.z < 7) decor[i] = newDecor(Z_FAR - rand(0, 12));
  }

  updateAim(dt);
  updateAnimals(dt);
  updateArrows(dt);

  for (const m of marks) { m.t += dt; m.z -= horseSpeed * dt; }
  marks = marks.filter(m => m.t < m.max);

  for (const p of parts) {
    p.life += dt; p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
    if (p.kind === 'dust') p.r += 30 * dt;
  }
  parts = parts.filter(p => p.life < p.max);
  for (const t of texts) t.life += dt;
  texts = texts.filter(t => t.life < t.max);
  if (banner) { banner.t += dt; if (banner.t > 2.4) banner = null; }

  // spawn
  spawnT -= dt;
  const alive = animals.reduce((n, a) => n + (a.state === 'alive' && a.type !== 'sheep' ? 1 : 0), 0);
  if (spawnT <= 0) {
    if (alive < (mode === 'play' ? P.maxAlive : 3)) spawn();
    spawnT = (mode === 'play' ? P.spawn : 2.5) * rand(0.7, 1.3);
  }

  // out of arrows?
  if (mode === 'play' && quiver <= 0 && !arrows.some(a => a.state === 'fly')) {
    endT += dt;
    if (endT > 1.1) endGame();
  }
}

function updateAim(dt) {
  if (aim.reload > 0) {
    aim.reload -= dt;
    if (aim.reload <= 0 && quiver > 0) { aim.nocked = true; Sound.nock(); }
  }
  aim.steady = steadiness(gal.phase);
  if (aim.active && mode === 'play') {
    const dx = aim.sx - aim.cx, dy = aim.cy - aim.sy;
    const target = aim.nocked ? clamp(Math.hypot(dx, dy) / maxPull, 0, 1) : 0;
    aim.pull = lerp(aim.pull, target, Math.min(1, dt * 22));
    aim.yaw = clamp(Math.atan2(dx, Math.max(dy, 24)) * 1.1, -MAX_YAW, MAX_YAW);
    const notch = Math.floor(aim.pull * 5);
    if (notch > aim.creak) Sound.creak(aim.pull);
    aim.creak = notch;
  } else {
    aim.pull = Math.max(0, aim.pull - dt * 6);
    aim.yaw *= Math.max(0, 1 - dt * 3);
    aim.creak = 0;
  }
  // the gallop shakes your aim, except in the airborne moment
  const amp = P.wob * (1 - 0.88 * aim.steady) * (0.4 + 0.6 * aim.pull);
  wob.yaw = amp * (0.65 * Math.sin(TAU * gal.phase * 2 + 0.4) + 0.35 * Math.sin(gt * 5.3));
  wob.el = amp * 0.55 * (0.6 * Math.cos(TAU * gal.phase * 2) + 0.4 * Math.sin(gt * 4.1 + 1));
}

function updateAnimals(dt) {
  for (const a of animals) {
    a.t += dt;
    const sp = SP[a.type];
    if (a.state === 'alive' || a.state === 'flee') {
      const moving = a.type !== 'sheep' || a.state === 'flee' || !a.graze;
      if (moving) a.ph = wrap01(a.ph + dt * sp.gait * (a.state === 'flee' ? 2.5 : 1));
      if (a.type === 'sheep' && a.state === 'alive' && Math.random() < dt * 0.3) a.graze = !a.graze;
      let vz = a.vz;
      if (a.type === 'hare') vz += 3.2 * Math.sin(a.t * 3 + a.seed);
      if (a.type === 'crane') a.alt = a.baseAlt + 0.4 * Math.sin(a.t * 1.6 + a.seed);
      const mv = a.type === 'sheep' && a.graze && a.state === 'alive' ? 0 : 1;
      a.x += a.vx * dt * mv;
      a.z += (vz * mv - horseSpeed) * dt;
    } else {
      // down: tumble, slide, fade
      a.fall = Math.min(1, a.t / 0.35);
      a.vx *= Math.max(0, 1 - dt * 3);
      a.x += a.vx * dt;
      a.z -= horseSpeed * dt;
      if (a.alt > 0) a.alt = Math.max(0, a.alt - dt * (4 + a.t * 14));
      if (a.t > 0.9) a.alpha = Math.max(0, 1 - (a.t - 0.9) / 0.5);
    }
    const hw = halfW(a.z);
    if (Math.abs(a.x - cam.x) < hw - 1) a.entered = true;
    a.gone = a.z < 9 || a.z > Z_FAR + 10 || a.alpha <= 0 ||
      (a.entered && Math.abs(a.x - cam.x) > hw + 4 && Math.sign(a.x - cam.x) === Math.sign(a.vx)) ||
      (!a.entered && a.t > 14);
  }
  animals = animals.filter(a => !a.gone);
}

function hitTest(an, a) {
  const b = SP[an.type].box;
  return Math.abs(a.z - an.z) < 0.6 &&
    Math.abs(a.x - an.x) < b.hx * SIZE &&
    a.y > an.alt + b.y0 * SIZE && a.y < an.alt + b.y1 * SIZE;
}

function updateArrows(dt) {
  for (const a of arrows) {
    if (a.state === 'fly') {
      a.t += dt;
      const N = 6, h = dt / N;
      for (let i = 0; i < N && a.state === 'fly'; i++) {
        a.vy -= G * h;
        a.x += a.vx * h; a.y += a.vy * h; a.z += a.vz * h;
        for (const an of animals) {
          if ((an.state === 'alive' || an.state === 'flee') && hitTest(an, a)) {
            a.state = 'gone';
            onHit(an, a);
            break;
          }
        }
        if (a.state !== 'fly') break;
        if (a.y <= 0) {
          a.y = 0; a.state = 'ground'; a.t = 0;
          onMiss(a);
          if (a.z < 60) { Sound.ground(); }
          const p = proj(a.x, 0, a.z);
          for (let k = 0; k < 3; k++) dust(p.x + rand(-6, 6), p.y, rand(3, 6) * p.s * 0.08 + 2);
        } else if (a.z > Z_FAR) { a.state = 'gone'; onMiss(a); }
      }
    } else if (a.state === 'ground') {
      a.t += dt;
      a.z -= horseSpeed * dt;
      if (a.z < 7) a.state = 'gone';
    }
  }
  arrows = arrows.filter(a => a.state !== 'gone');
}

/* ================================================================ render */
function render() {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.drawImage(skyCv, 0, 0, W, HZ + 2);
  for (const c of clouds) drawCloud(c.x, c.y, c.s);
  drawEagle();
  drawGround();

  // world objects, far to near
  const list = [];
  for (const d of decor) if (d.z > 6 && d.z < Z_FAR) list.push({ z: d.z, d, f: drawDecor });
  for (const m of marks) if (m.z > 6) list.push({ z: m.z + 0.5, d: m, f: drawMark });
  for (const a of animals) list.push({ z: a.z, d: a, f: drawAnimal });
  for (const a of arrows) if (a.z > 2.5) list.push({ z: a.z - 0.3, d: a, f: drawArrow });
  list.sort((p, q) => q.z - p.z);
  for (const it of list) it.f(it.d);

  drawAim();
  drawRider(riderPose());
  drawParts();
  drawTexts();
  if (mode === 'play' || mode === 'paused') drawHUD();
  drawBanner();
}

function farFade(z) { return clamp((Z_FAR - z) / 30, 0, 1); }

function drawGround() {
  ctx.fillStyle = groundGrad;
  ctx.fillRect(0, HZ, W, H - HZ);
  // mowing stripes rushing toward you
  const BL = 7, off = travel % (2 * BL);
  ctx.fillStyle = 'rgba(30,90,20,0.09)';
  for (let z = -off; z < Z_FAR; z += 2 * BL) {
    const z1 = Math.max(z, 4), z2 = z + BL;
    if (z2 <= 4) continue;
    const y1 = HZ + cam.y * F / z2, y2 = HZ + cam.y * F / z1;
    ctx.fillRect(0, y1, W, Math.min(H, y2) - y1);
  }
  ctx.fillStyle = hazeGrad;
  ctx.fillRect(0, HZ - 8, W, 42);
}

function drawEagle() {
  const t = gt * 0.35;
  const x = W * 0.32 + Math.cos(t) * W * 0.16, y = HZ * 0.34 + Math.sin(t) * HZ * 0.08;
  const s = Math.max(0.8, W / 420), flap = Math.sin(gt * 3) > 0.6 ? Math.sin(gt * 14) * 3 : 0;
  ctx.strokeStyle = 'rgba(40,30,40,0.75)'; ctx.lineWidth = 2.2 * s; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x - 13 * s, y - 2 * s + flap);
  ctx.quadraticCurveTo(x - 6 * s, y - 6 * s - flap, x, y);
  ctx.quadraticCurveTo(x + 6 * s, y - 6 * s - flap, x + 13 * s, y - 2 * s + flap);
  ctx.stroke();
}

/* ----------------------------------------------------------- scenery */
function drawDecor(d) {
  const p = proj(d.x, 0, d.z);
  if (p.x < -300 || p.x > W + 300) return;
  const s = p.s * d.k;
  ctx.save();
  ctx.globalAlpha = farFade(d.z);
  ctx.translate(p.x, p.y);
  ctx.scale(s, s);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  switch (d.type) {
    case 'tuft': {
      ctx.lineWidth = 0.05;
      const cols = ['#4f9a33', '#6db43c', '#3f8a2e'];
      for (let i = 0; i < 5; i++) {
        ctx.strokeStyle = cols[i % 3];
        const bx = (i - 2) * 0.06, lean = (i - 2) * 0.07 + (d.v - 0.5) * 0.1;
        ctx.beginPath(); ctx.moveTo(bx, 0); ctx.quadraticCurveTo(bx + lean * 0.3, -0.2, bx + lean, -0.32 - (i % 2) * 0.08); ctx.stroke();
      }
      break;
    }
    case 'flower': {
      ctx.strokeStyle = '#4f9a33'; ctx.lineWidth = 0.03;
      for (let i = 0; i < 3; i++) {
        const fx = (i - 1) * 0.12, fy = -0.18 - (i % 2) * 0.08;
        ctx.beginPath(); ctx.moveTo(fx, 0); ctx.lineTo(fx, fy); ctx.stroke();
        ctx.fillStyle = d.col; ctx.beginPath(); ctx.arc(fx, fy, 0.065, 0, TAU); ctx.fill();
        ctx.fillStyle = '#fff2a8'; ctx.beginPath(); ctx.arc(fx, fy, 0.025, 0, TAU); ctx.fill();
      }
      break;
    }
    case 'rock': {
      ctx.fillStyle = '#8a8f99';
      ctx.beginPath(); ctx.ellipse(0, -0.18, 0.5, 0.26, 0, Math.PI, TAU); ctx.lineTo(0.5, 0); ctx.lineTo(-0.5, 0); ctx.fill();
      ctx.fillStyle = '#b5bac4';
      ctx.beginPath(); ctx.ellipse(-0.12, -0.28, 0.22, 0.1, -0.2, 0, TAU); ctx.fill();
      break;
    }
    case 'bush': {
      ctx.fillStyle = '#3d7d2c';
      ctx.beginPath(); ctx.arc(-0.35, -0.35, 0.35, 0, TAU); ctx.arc(0.3, -0.38, 0.38, 0, TAU); ctx.arc(0, -0.6, 0.4, 0, TAU); ctx.fill();
      ctx.fillStyle = '#58a03b';
      ctx.beginPath(); ctx.arc(-0.1, -0.72, 0.22, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffd23f';
      for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.arc(Math.cos(i * 2.1) * 0.45, -0.5 + Math.sin(i * 1.7) * 0.25, 0.05, 0, TAU); ctx.fill(); }
      break;
    }
    case 'ovoo': {
      ctx.fillStyle = '#9aa0a8';
      ctx.beginPath(); ctx.moveTo(-0.9, 0); ctx.lineTo(0, -1.3); ctx.lineTo(0.9, 0); ctx.fill();
      ctx.fillStyle = '#c3c8cf';
      for (let i = 0; i < 7; i++) { ctx.beginPath(); ctx.arc(-0.5 + (i % 4) * 0.33, -0.2 - Math.floor(i / 4) * 0.4, 0.17, 0, TAU); ctx.fill(); }
      ctx.strokeStyle = '#6b4a2b'; ctx.lineWidth = 0.07;
      ctx.beginPath(); ctx.moveTo(0, -1.1); ctx.lineTo(0, -2.4); ctx.stroke();
      const wv = Math.sin(gt * 6 + d.v * 9) * 0.12;
      ctx.lineWidth = 0.09;
      ['#2f7bff', '#ffffff', '#2f7bff', '#ffd23f'].forEach((col, i) => {
        ctx.strokeStyle = col;
        ctx.beginPath(); ctx.moveTo(0, -2.3 + i * 0.12); ctx.quadraticCurveTo(0.4, -2.2 + i * 0.12 + wv, 0.8, -2.05 + i * 0.15 - wv); ctx.stroke();
      });
      break;
    }
    case 'ger': {
      ctx.fillStyle = '#f7f1e3';
      ctx.fillRect(-2.6, -1.7, 5.2, 1.7);
      ctx.fillStyle = '#e04646'; ctx.fillRect(-2.6, -1.45, 5.2, 0.16);
      ctx.fillStyle = '#2d5bd3'; ctx.fillRect(-2.6, -1.29, 5.2, 0.08);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.moveTo(-2.8, -1.65); ctx.quadraticCurveTo(-1.2, -2.9, 0, -3.05); ctx.quadraticCurveTo(1.2, -2.9, 2.8, -1.65); ctx.fill();
      ctx.strokeStyle = '#e04646'; ctx.lineWidth = 0.07;
      for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(i * 0.5, -3.0); ctx.lineTo(i * 1.25, -1.7); ctx.stroke(); }
      ctx.fillStyle = '#ff8a1f'; ctx.fillRect(-0.45, -1.25, 0.9, 1.25);
      ctx.strokeStyle = '#2d5bd3'; ctx.lineWidth = 0.1; ctx.strokeRect(-0.45, -1.25, 0.9, 1.25);
      ctx.fillStyle = '#6b6f78'; ctx.fillRect(0.9, -3.5, 0.14, 0.7);
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      const sm = (gt * 0.6 + d.v) % 1;
      ctx.beginPath(); ctx.arc(1.0 - sm * 0.6, -3.7 - sm * 1.2, 0.18 + sm * 0.3, 0, TAU); ctx.fill();
      break;
    }
  }
  ctx.restore();
}

function drawMark(m) {
  const p = proj(m.x, AIM_Y, m.z);
  const k = 1 - m.t / m.max;
  const rx = Math.max(7, 0.55 * p.s), ry = rx;
  ctx.globalAlpha = 0.6 * k * farFade(m.z);
  ctx.strokeStyle = m.steady ? '#ffd23f' : '#ffffff';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.ellipse(p.x, p.y, rx, ry, 0, 0, TAU); ctx.stroke();
  ctx.globalAlpha = 1;
}

/* ------------------------------------------------------------- arrows */
function drawArrow(a) {
  const sp = Math.hypot(a.vx, a.vy, a.vz) || 1;
  const dx = a.vx / sp, dy = a.vy / sp, dz = a.vz / sp;
  const LEN = 1.4;
  const tz = a.z - dz * LEN;
  if (tz < 2) return;
  const tip = proj(a.x, a.y, a.z), tail = proj(a.x - dx * LEN, a.y - dy * LEN, tz);
  ctx.globalAlpha = farFade(a.z);
  if (a.state === 'fly') {
    // shadow on the grass
    const sh = proj(a.x, 0, a.z);
    ctx.fillStyle = 'rgba(20,60,20,0.25)';
    ctx.beginPath(); ctx.ellipse(sh.x, sh.y, Math.max(2, 0.4 * sh.s), Math.max(1, 0.06 * sh.s), 0, 0, TAU); ctx.fill();
  }
  const w = clamp(0.06 * tip.s, 1.6, 5);
  ctx.lineCap = 'round';
  ctx.strokeStyle = INK; ctx.lineWidth = w + 1.6;
  ctx.beginPath(); ctx.moveTo(tail.x, tail.y); ctx.lineTo(tip.x, tip.y); ctx.stroke();
  ctx.strokeStyle = '#f4dfb0'; ctx.lineWidth = w;
  ctx.beginPath(); ctx.moveTo(tail.x, tail.y); ctx.lineTo(tip.x, tip.y); ctx.stroke();
  // fletching
  const ang = Math.atan2(tip.y - tail.y, tip.x - tail.x);
  const fl = clamp(0.25 * tail.s, 4, 14);
  ctx.fillStyle = '#e63946';
  for (const sgn of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(tail.x, tail.y);
    ctx.lineTo(tail.x + Math.cos(ang + sgn * 0.5) * fl * 0.4 - Math.cos(ang) * fl * 0.4, tail.y + Math.sin(ang + sgn * 0.5) * fl * 0.4 - Math.sin(ang) * fl * 0.4 + sgn * fl * 0.35 * Math.cos(ang));
    ctx.lineTo(tail.x + Math.cos(ang) * fl, tail.y + Math.sin(ang) * fl);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/* ------------------------------------------------------------ animals */
const LEG_OFF = [0, 0.08, 0.45, 0.53];   // hind far, hind near, fore far, fore near
function legs(c, q, near) {
  c.lineCap = 'round'; c.lineJoin = 'round';
  c.lineWidth = q.w; c.strokeStyle = near ? q.near : q.far;
  for (let i = near ? 1 : 0; i < 4; i += 2) {
    const fore = i >= 2;
    const p = TAU * (q.ph + LEG_OFF[i]);
    const a = q.amp * Math.sin(p);
    const bend = q.amp ? (fore ? -1 : 0.7) * Math.max(0, Math.cos(p)) * 1.1 : 0;
    const x = fore ? q.fx : q.hx, y = q.y, L = q.len * 0.5;
    const kx = x + Math.sin(a) * L, ky = y + Math.cos(a) * L;
    const fx = kx + Math.sin(a + bend) * L, fy = ky + Math.cos(a + bend) * L;
    c.beginPath(); c.moveTo(x, y); c.lineTo(kx, ky); c.lineTo(fx, fy); c.stroke();
    if (q.hoof) { c.fillStyle = q.hoof; c.beginPath(); c.arc(fx, fy, q.w * 0.55, 0, TAU); c.fill(); }
  }
}
function ell(c, x, y, rx, ry, r = 0) { c.beginPath(); c.ellipse(x, y, Math.max(0.001, rx), Math.max(0.001, ry), r, 0, TAU); c.fill(); }
function dot(c, x, y, r) { c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); }

const DRAW = {
  deer(c, a, run) {
    const bob = Math.sin(a.ph * TAU * 2) * 0.04 * run;
    const by = -1.12 + bob;
    const q = { ph: a.ph, amp: 0.6 * run, hx: -0.5, fx: 0.5, y: by + 0.12, len: 1.04, w: 0.1, near: '#a85d27', far: '#6e3814', hoof: '#2b1a10' };
    legs(c, q, false);
    c.fillStyle = '#b8642a'; ell(c, 0, by, 0.76, 0.3);
    c.fillStyle = '#f3d9ae'; ell(c, 0.05, by + 0.17, 0.5, 0.1);
    c.fillStyle = '#f6e6c8'; ell(c, -0.7, by - 0.04, 0.12, 0.18);
    const nod = Math.sin(a.ph * TAU * 2) * 0.08 * run;
    c.strokeStyle = '#b0602a'; c.lineWidth = 0.26; c.lineCap = 'round';
    c.beginPath(); c.moveTo(0.52, by - 0.08); c.lineTo(0.8, by - 0.56 + nod); c.stroke();
    c.save(); c.translate(0.84, by - 0.62 + nod); c.rotate(0.35);
    c.strokeStyle = '#d9c39a'; c.lineWidth = 0.045;
    c.beginPath(); c.moveTo(-0.02, -0.08); c.quadraticCurveTo(-0.25, -0.35, -0.12, -0.62);
    c.moveTo(-0.12, -0.25); c.lineTo(0.06, -0.34); c.moveTo(-0.17, -0.45); c.lineTo(0.0, -0.55);
    c.moveTo(-0.15, -0.6); c.lineTo(-0.32, -0.68); c.stroke();
    c.fillStyle = '#b8642a'; ell(c, 0.18, 0, 0.26, 0.12);
    c.fillStyle = '#8a4a1e';
    c.beginPath(); c.moveTo(-0.04, -0.06); c.lineTo(-0.2, -0.24); c.lineTo(0.06, -0.1); c.fill();
    c.fillStyle = '#20140c'; dot(c, 0.42, 0.02, 0.045); dot(c, 0.1, -0.04, 0.03);
    c.restore();
    legs(c, q, true);
  },
  gazelle(c, a, run) {
    const bob = Math.sin(a.ph * TAU * 2) * 0.05 * run;
    const by = -0.88 + bob;
    const q = { ph: a.ph, amp: 0.7 * run, hx: -0.36, fx: 0.38, y: by + 0.08, len: 0.82, w: 0.065, near: '#c98e4a', far: '#8e5a26', hoof: '#2b1a10' };
    legs(c, q, false);
    c.fillStyle = '#dca35c'; ell(c, 0, by, 0.56, 0.22);
    c.fillStyle = '#ffffff'; ell(c, 0.03, by + 0.12, 0.4, 0.09); ell(c, -0.52, by - 0.02, 0.09, 0.14);
    c.fillStyle = '#9a5b2a'; ell(c, 0.02, by + 0.03, 0.42, 0.035);
    const nod = Math.sin(a.ph * TAU * 2) * 0.06 * run;
    c.strokeStyle = '#d39b55'; c.lineWidth = 0.15; c.lineCap = 'round';
    c.beginPath(); c.moveTo(0.4, by - 0.06); c.lineTo(0.58, by - 0.46 + nod); c.stroke();
    c.save(); c.translate(0.62, by - 0.5 + nod); c.rotate(0.4);
    c.strokeStyle = '#2a1a10'; c.lineWidth = 0.035;
    c.beginPath(); c.moveTo(0, -0.06); c.quadraticCurveTo(-0.05, -0.3, -0.2, -0.36); c.stroke();
    c.fillStyle = '#dca35c'; ell(c, 0.12, 0, 0.18, 0.08);
    c.fillStyle = '#ffffff'; ell(c, 0.15, 0.03, 0.12, 0.035);
    c.fillStyle = '#c28a46';
    c.beginPath(); c.moveTo(-0.02, -0.04); c.lineTo(-0.14, -0.18); c.lineTo(0.04, -0.07); c.fill();
    c.fillStyle = '#20140c'; dot(c, 0.06, -0.03, 0.025);
    c.restore();
    legs(c, q, true);
  },
  wolf(c, a, run) {
    const bob = Math.sin(a.ph * TAU * 2) * 0.04 * run;
    const by = -0.72 + bob;
    const q = { ph: a.ph, amp: 0.7 * run, hx: -0.42, fx: 0.42, y: by + 0.06, len: 0.68, w: 0.08, near: '#8e8c96', far: '#5d5a66' };
    legs(c, q, false);
    const tw = Math.sin(a.ph * TAU) * 0.08 * run;      // tail
    c.fillStyle = '#76737f'; ell(c, -0.78, by + 0.1 + tw, 0.3, 0.1, 0.45);
    c.fillStyle = '#f0eef4'; ell(c, -1.0, by + 0.22 + tw, 0.08, 0.05, 0.45);
    c.fillStyle = '#8e8c96'; ell(c, 0, by, 0.6, 0.22);
    c.fillStyle = '#5d5a66'; ell(c, -0.05, by - 0.14, 0.45, 0.08);
    c.fillStyle = '#e2dfe7'; ell(c, 0.1, by + 0.14, 0.4, 0.07);
    c.fillStyle = '#8e8c96'; ell(c, 0.52, by - 0.12, 0.2, 0.2);
    c.save(); c.translate(0.72, by - 0.22 + bob);
    c.fillStyle = '#8e8c96'; ell(c, 0, 0, 0.17, 0.13);
    c.beginPath(); c.moveTo(0.08, -0.08); c.lineTo(0.38, 0.02); c.lineTo(0.36, 0.08); c.lineTo(0.06, 0.1); c.fill();
    c.fillStyle = '#e2dfe7'; ell(c, 0.2, 0.08, 0.14, 0.035);
    c.fillStyle = '#5d5a66';
    c.beginPath(); c.moveTo(-0.08, -0.08); c.lineTo(-0.04, -0.3); c.lineTo(0.06, -0.1); c.fill();
    c.fillStyle = '#20140c'; dot(c, 0.38, 0.04, 0.035);
    c.fillStyle = '#ffcf3f'; dot(c, 0.08, -0.03, 0.03);
    c.restore();
    legs(c, q, true);
  },
  hare(c, a, run) {
    const hop = Math.abs(Math.sin(a.ph * Math.PI)) * 0.25 * run;
    const tilt = Math.cos(a.ph * TAU) * 0.25 * run;
    c.save(); c.translate(0, -hop); c.rotate(-tilt * 0.6);
    const by = -0.32;
    c.fillStyle = '#8f6a42'; ell(c, -0.12, by + 0.12, 0.22, 0.12, 0.3 - tilt);       // hind leg
    c.fillStyle = '#b98b5c'; ell(c, 0, by, 0.32, 0.18);
    c.fillStyle = '#efe2cc'; ell(c, 0.05, by + 0.09, 0.22, 0.07);
    c.fillStyle = '#ffffff'; dot(c, -0.32, by - 0.04, 0.07);
    c.strokeStyle = '#a57a4d'; c.lineWidth = 0.05; c.lineCap = 'round';
    c.beginPath(); c.moveTo(0.22, by + 0.1); c.lineTo(0.3 + tilt * 0.3, by + 0.3); c.stroke();
    c.fillStyle = '#b98b5c'; ell(c, 0.3, by - 0.12, 0.12, 0.1);
    c.save(); c.translate(0.26, by - 0.2); c.rotate(-0.5 - tilt * 0.4);
    c.fillStyle = '#b98b5c'; ell(c, 0, -0.18, 0.05, 0.2);
    c.fillStyle = '#f2a6a6'; ell(c, 0, -0.18, 0.02, 0.14);
    c.fillStyle = '#2a1a10'; ell(c, 0, -0.36, 0.035, 0.04);
    c.restore();
    c.fillStyle = '#20140c'; dot(c, 0.35, by - 0.15, 0.025);
    c.restore();
  },
  crane(c, a, run) {
    const flap = Math.sin(a.ph * TAU) * run;
    const wing = (col, tip, k) => {
      c.fillStyle = col;
      c.beginPath(); c.moveTo(0.15, -0.02); c.lineTo(-0.2, -0.02);
      c.lineTo(-0.38, -0.78 * flap * k); c.lineTo(0.05, -0.8 * flap * k); c.fill();
      c.fillStyle = tip;
      c.beginPath(); c.moveTo(-0.3, -0.62 * flap * k); c.lineTo(-0.38, -0.78 * flap * k); c.lineTo(0.05, -0.8 * flap * k); c.lineTo(0.02, -0.64 * flap * k); c.fill();
    };
    wing('#9aa2ae', '#20242c', 0.85);
    c.strokeStyle = '#3a3a40'; c.lineWidth = 0.03;
    c.beginPath(); c.moveTo(-0.25, 0.02); c.lineTo(-0.85, 0.06); c.stroke();
    c.fillStyle = '#c8cfd8'; ell(c, 0, 0, 0.33, 0.11);
    c.strokeStyle = '#20242c'; c.lineWidth = 0.06; c.lineCap = 'round';
    c.beginPath(); c.moveTo(0.25, -0.02); c.lineTo(0.62, -0.06); c.stroke();
    c.strokeStyle = '#ffffff'; c.lineWidth = 0.02;
    c.beginPath(); c.moveTo(0.4, -0.06); c.lineTo(0.58, -0.08); c.stroke();
    c.fillStyle = '#20242c'; dot(c, 0.66, -0.07, 0.055);
    c.fillStyle = '#e63946'; dot(c, 0.66, -0.11, 0.03);
    c.fillStyle = '#c9b26a';
    c.beginPath(); c.moveTo(0.7, -0.09); c.lineTo(0.86, -0.06); c.lineTo(0.7, -0.05); c.fill();
    wing('#e8edf3', '#20242c', 1);
  },
  sheep(c, a, run) {
    const walk = a.state === 'flee' ? 1 : a.graze ? 0 : 0.5;
    const by = -0.62 + Math.sin(a.ph * TAU * 2) * 0.02 * walk;
    const q = { ph: a.ph, amp: 0.5 * walk * run, hx: -0.32, fx: 0.32, y: by + 0.1, len: 0.5, w: 0.07, near: '#2a2a30', far: '#15151a' };
    legs(c, q, false);
    c.fillStyle = '#e9e4d8';
    for (const [x, y, r] of [[-0.4, 0.02, 0.2], [-0.15, -0.12, 0.22], [0.15, -0.1, 0.22], [0.38, 0.0, 0.18], [0, 0.08, 0.25]]) dot(c, x, by + y, r);
    c.fillStyle = '#ffffff';
    for (const [x, y, r] of [[-0.2, -0.16, 0.12], [0.12, -0.16, 0.12]]) dot(c, x, by + y, r);
    const hy = a.graze && a.state === 'alive' ? 0.42 : 0;
    c.fillStyle = '#26262c'; ell(c, 0.55, by - 0.08 + hy, 0.12, 0.15, 0.5);
    ell(c, 0.47, by - 0.14 + hy, 0.08, 0.04, -0.4);
    c.fillStyle = '#ffffff'; dot(c, 0.58, by - 0.12 + hy, 0.02);
    legs(c, q, true);
  },
};

function drawAnimal(a) {
  const p = proj(a.x, a.alt, a.z);
  if (p.x < -250 || p.x > W + 250) return;
  const s = p.s * SIZE;
  const sp = SP[a.type];
  ctx.globalAlpha = a.alpha * farFade(a.z);
  const g = proj(a.x, 0, a.z);
  ctx.fillStyle = 'rgba(25,60,20,0.25)';
  ell(ctx, g.x, g.y, sp.box.hx * s * 0.85, Math.max(1.5, sp.box.hx * s * 0.12));
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.scale(s * a.face, s);
  if (a.state === 'down') ctx.rotate(-a.fall * (a.type === 'crane' ? 2.2 : 1.35));
  DRAW[a.type](ctx, a, a.state === 'down' ? 0 : 1);
  if (a.hit) {
    const { x, y } = a.hit;
    ctx.strokeStyle = '#f4dfb0'; ctx.lineWidth = 0.05; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 0.18, y + 0.3); ctx.stroke();
    ctx.fillStyle = '#e63946';
    ctx.beginPath(); ctx.moveTo(x - 0.12, y + 0.2); ctx.lineTo(x - 0.28, y + 0.27); ctx.lineTo(x - 0.2, y + 0.38); ctx.lineTo(x - 0.06, y + 0.3); ctx.fill();
  }
  ctx.restore();
  ctx.globalAlpha = 1;
}

/* ------------------------------------------------------- horse & rider */
function drawRider(pose) {
  const { u, ox, oy, dx, B } = pose;
  const ph = gal.phase;
  const c = ctx;
  c.save();
  c.translate(ox, oy);
  c.scale(u, u);
  c.lineCap = 'round'; c.lineJoin = 'round';

  const HORSE = '#9a552a', HORSE_D = '#6e3a1a', HORSE_L = '#c07a43', MANE = '#2a1a12';

  // hind legs (left hind lands on beat 1, right hind on beat 2)
  [[-1, legLift(ph, 0.92, 0.1)], [1, legLift(ph, 0.04, 0.2)]].forEach(([s, lift]) => {
    const hipX = s * 44, kneeY = 168 - lift * 30, footY = 245 - lift * 70, footX = s * (40 - lift * 8);
    c.strokeStyle = HORSE_D; c.lineWidth = 34;
    c.beginPath(); c.moveTo(hipX, 95); c.lineTo(s * 48, kneeY); c.stroke();
    c.lineWidth = 19;
    c.beginPath(); c.moveTo(s * 48, kneeY); c.lineTo(footX, footY); c.stroke();
    c.fillStyle = '#2b2420'; ell(c, footX, footY + 8, 14, 10);
  });

  // neck & head, angled off to the left
  const nod = Math.sin(TAU * ph) * 6;
  c.strokeStyle = HORSE; c.lineWidth = 50;
  c.beginPath(); c.moveTo(-8, -10); c.quadraticCurveTo(-30, -100, -68, -160 + nod); c.stroke();
  c.strokeStyle = MANE; c.lineWidth = 14;
  c.beginPath(); c.moveTo(4, -20); c.quadraticCurveTo(-14, -105, -56, -170 + nod); c.stroke();
  c.fillStyle = HORSE; ell(c, -74, -170 + nod, 26, 30, -0.4);
  c.fillStyle = HORSE_D;
  c.beginPath(); c.moveTo(-90, -186 + nod); c.lineTo(-96, -222 + nod); c.lineTo(-78, -196 + nod); c.fill();
  c.beginPath(); c.moveTo(-64, -192 + nod); c.lineTo(-58, -226 + nod); c.lineTo(-52, -190 + nod); c.fill();
  c.fillStyle = MANE; ell(c, -72, -194 + nod, 12, 8, -0.3);

  // rider's legs down the horse's sides
  for (const s of [-1, 1]) {
    c.strokeStyle = '#2d5bd3'; c.lineWidth = 30;
    c.beginPath(); c.moveTo(s * 38, -4); c.lineTo(s * 70, 38); c.stroke();
    c.strokeStyle = '#b8322a'; c.lineWidth = 26;
    c.beginPath(); c.moveTo(s * 72, 44); c.lineTo(s * 76, 92); c.stroke();
    c.fillStyle = '#2a1a12'; ell(c, s * 77, 104, 15, 8);
    c.strokeStyle = '#ffc93c'; c.lineWidth = 4;
    c.beginPath(); c.moveTo(s * 62, 56); c.lineTo(s * 90, 56); c.stroke();
  }

  // rump
  const rg = c.createRadialGradient(-30, 20, 10, 0, 50, 120);
  rg.addColorStop(0, HORSE_L); rg.addColorStop(0.55, HORSE); rg.addColorStop(1, HORSE_D);
  c.fillStyle = rg;
  c.beginPath(); c.arc(-40, 52, 60, 0, TAU); c.arc(40, 52, 60, 0, TAU); c.fill();
  ell(c, 0, 40, 96, 62);
  c.strokeStyle = 'rgba(70,30,10,0.35)'; c.lineWidth = 4;
  c.beginPath(); c.moveTo(0, 30); c.lineTo(0, 110); c.stroke();

  // tail
  const sw = Math.sin(TAU * ph + 1.2) * 0.8 + clamp(cam.lean, -2, 2) * 0.3;
  c.strokeStyle = MANE;
  for (const [w, o] of [[26, 0], [12, -10], [10, 12]]) {
    c.lineWidth = w;
    c.beginPath(); c.moveTo(o * 0.3, 14); c.quadraticCurveTo(sw * 22 + o, 80, sw * 48 + o * 1.5, 150 + Math.abs(o)); c.stroke();
  }

  // saddle blanket & cantle
  c.fillStyle = '#e63946';
  c.beginPath(); c.roundRect ? c.roundRect(-74, -20, 148, 40, 10) : c.rect(-74, -20, 148, 40); c.fill();
  c.strokeStyle = '#ffc93c'; c.lineWidth = 5;
  c.beginPath(); c.roundRect ? c.roundRect(-68, -15, 136, 30, 7) : c.rect(-68, -15, 136, 30); c.stroke();
  c.fillStyle = '#2d5bd3';
  for (let i = -2; i <= 2; i++) { c.beginPath(); c.moveTo(i * 26, -8); c.lineTo(i * 26 + 7, 0); c.lineTo(i * 26, 8); c.lineTo(i * 26 - 7, 0); c.fill(); }

  // robe skirt and torso
  c.fillStyle = '#1f43a8';
  c.beginPath(); c.moveTo(-40, -14); c.lineTo(-66, 24); c.quadraticCurveTo(0, 34, 66, 24); c.lineTo(40, -14); c.fill();
  c.strokeStyle = '#ffc93c'; c.lineWidth = 5;
  c.beginPath(); c.moveTo(-66, 22); c.quadraticCurveTo(0, 32, 66, 22); c.stroke();
  const tg = c.createLinearGradient(-50, 0, 60, 0);
  tg.addColorStop(0, '#1f43a8'); tg.addColorStop(0.45, '#2d5bd3'); tg.addColorStop(1, '#2149b8');
  c.fillStyle = tg;
  c.beginPath();
  c.moveTo(-40, -10);
  c.quadraticCurveTo(-54 + dx, -60, -52 + dx, -96);
  c.quadraticCurveTo(dx, -112, 52 + dx, -96);
  c.quadraticCurveTo(54 + dx, -60, 40, -10);
  c.fill();
  c.fillStyle = '#ff8a1f';                                  // sash
  c.beginPath(); c.moveTo(-42, -30); c.lineTo(42, -30); c.lineTo(41, -10); c.lineTo(-41, -10); c.fill();
  const flut = Math.sin(gt * 9) * 4;
  c.strokeStyle = '#ff8a1f'; c.lineWidth = 7;
  c.beginPath(); c.moveTo(30, -16); c.quadraticCurveTo(42, 4, 50 + flut, 22); c.moveTo(34, -18); c.quadraticCurveTo(52, -4, 62 + flut, 10); c.stroke();
  c.strokeStyle = '#ffc93c'; c.lineWidth = 4;
  c.beginPath(); c.arc(dx, -100, 20, Math.PI * 1.1, Math.PI * 1.9); c.stroke();

  // bow arm
  const LS = { x: -44 + dx, y: -90 };
  c.strokeStyle = '#2149b8'; c.lineWidth = 22;
  c.beginPath(); c.moveTo(LS.x, LS.y); c.lineTo(lerp(LS.x, B.x, 0.82), lerp(LS.y, B.y, 0.82)); c.stroke();
  c.strokeStyle = '#ffc93c'; c.lineWidth = 22;
  c.beginPath(); c.moveTo(lerp(LS.x, B.x, 0.8), lerp(LS.y, B.y, 0.8)); c.lineTo(lerp(LS.x, B.x, 0.86), lerp(LS.y, B.y, 0.86)); c.stroke();

  // the bow: a horn-and-sinew recurve, held nearly flat
  const pull = aim.pull;
  const rot = -0.12 + pose.aimX * 0.22;
  const cr = Math.cos(rot), sr = Math.sin(rot);
  const loc = (x, y) => ({ x: B.x + x * cr - y * sr, y: B.y + x * sr + y * cr });
  const tips = [-1, 1].map(s => loc(s * (90 - 8 * pull), 18 + 20 * pull));
  c.save(); c.translate(B.x, B.y); c.rotate(rot);
  for (const s of [-1, 1]) {
    const tx = s * (90 - 8 * pull), ty = 18 + 20 * pull;
    c.strokeStyle = '#3a1f10'; c.lineWidth = 11;
    c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(s * 50, -22 + pull * 6, tx, ty); c.stroke();
    c.strokeStyle = '#8a4a20'; c.lineWidth = 6;
    c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(s * 50, -22 + pull * 6, tx, ty); c.stroke();
    c.strokeStyle = '#3a1f10'; c.lineWidth = 7;                       // siyah, the stiff recurved tip
    c.beginPath(); c.moveTo(tx, ty); c.lineTo(tx + s * 12, ty - 14); c.stroke();
    c.strokeStyle = '#ffc93c'; c.lineWidth = 3;
    c.beginPath(); c.moveTo(s * 30, -12 + pull * 3); c.lineTo(s * 38, -14 + pull * 3); c.stroke();
  }
  c.fillStyle = '#ffc93c'; c.fillRect(-7, -7, 14, 14);
  c.restore();
  c.fillStyle = '#d9945e'; dot(c, B.x, B.y + 2, 10);

  // head and hat
  const hx = dx * 1.1;
  c.fillStyle = '#c98552'; c.fillRect(hx - 9, -118, 18, 16);
  c.fillStyle = '#2a1a12'; dot(c, hx, -130, 25);
  c.fillStyle = '#d9945e'; ell(c, hx - 24, -128, 5, 8); ell(c, hx + 24, -128, 5, 8);
  c.fillStyle = '#d62828';
  c.beginPath(); c.moveTo(hx - 27, -142); c.quadraticCurveTo(hx - 24, -184, hx, -194); c.quadraticCurveTo(hx + 24, -184, hx + 27, -142); c.fill();
  c.strokeStyle = '#ffc93c'; c.lineWidth = 3;
  c.beginPath(); c.moveTo(hx, -192); c.lineTo(hx, -146); c.moveTo(hx - 12, -186); c.lineTo(hx - 18, -146); c.moveTo(hx + 12, -186); c.lineTo(hx + 18, -146); c.stroke();
  c.fillStyle = '#ffc93c'; dot(c, hx, -196, 6);
  c.fillStyle = '#6b4226'; ell(c, hx, -141, 36, 13);
  c.fillStyle = '#8a5a35'; ell(c, hx - 8, -145, 20, 5);

  // string and arrow
  const drawLen = 34 + 84 * pull;
  let dir = { x: 0, y: -1 };
  if (aim.active && aim.nocked) {
    const L = launch(), tl = Math.min(0.12, flightTime(L));
    const p = proj(L.x + L.vx * tl, L.y + L.vy * tl - 0.5 * G * tl * tl, L.z + L.vz * tl);
    const bs = toScreen(B, pose);
    const vx = p.x - bs.x, vy = p.y - bs.y, m = Math.hypot(vx, vy);
    if (m > 1) dir = { x: vx / m, y: vy / m };
  }
  const D = { x: B.x - dir.x * drawLen + 36 * pull, y: B.y - dir.y * drawLen + 4 };
  c.strokeStyle = '#fff6dc'; c.lineWidth = 2.5;
  c.beginPath(); c.moveTo(tips[0].x, tips[0].y); c.lineTo(D.x, D.y); c.lineTo(tips[1].x, tips[1].y); c.stroke();
  if (aim.nocked && quiver > 0) {
    const tip = { x: B.x + dir.x * 34, y: B.y + dir.y * 34 };
    c.strokeStyle = INK; c.lineWidth = 6;
    c.beginPath(); c.moveTo(D.x, D.y); c.lineTo(tip.x, tip.y); c.stroke();
    c.strokeStyle = '#f4dfb0'; c.lineWidth = 3.5;
    c.beginPath(); c.moveTo(D.x, D.y); c.lineTo(tip.x, tip.y); c.stroke();
    c.fillStyle = '#c9d2de';
    c.beginPath(); c.moveTo(tip.x + dir.x * 12, tip.y + dir.y * 12); c.lineTo(tip.x - dir.y * 6, tip.y + dir.x * 6); c.lineTo(tip.x + dir.y * 6, tip.y - dir.x * 6); c.fill();
    c.fillStyle = '#e63946';
    for (const s of [-1, 1]) {
      c.beginPath(); c.moveTo(D.x + dir.x * 4, D.y + dir.y * 4);
      c.lineTo(D.x + dir.x * 22 - dir.y * 8 * s, D.y + dir.y * 22 + dir.x * 8 * s);
      c.lineTo(D.x + dir.x * 26, D.y + dir.y * 26); c.fill();
    }
  }

  // draw arm, elbow high
  const RSH = { x: 44 + dx, y: -90 };
  const E = { x: lerp(66 + dx, 104 + dx, pull), y: lerp(-56, -116, pull) };
  c.strokeStyle = '#2d5bd3'; c.lineWidth = 22;
  c.beginPath(); c.moveTo(RSH.x, RSH.y); c.lineTo(E.x, E.y); c.stroke();
  c.lineWidth = 19;
  c.beginPath(); c.moveTo(E.x, E.y); c.lineTo(lerp(E.x, D.x, 0.85), lerp(E.y, D.y, 0.85)); c.stroke();
  c.fillStyle = '#d9945e'; dot(c, D.x, D.y, 10);

  // hat ribbons streaming back
  c.lineWidth = 5;
  for (let i = 0; i < 2; i++) {
    c.strokeStyle = i ? '#2d5bd3' : '#d62828';
    const w1 = Math.sin(gt * 11 + i * 1.7) * 8, w2 = Math.sin(gt * 13 + i * 2.3) * 12;
    c.beginPath(); c.moveTo(hx + 6 + i * 6, -134);
    c.quadraticCurveTo(hx + 26 + i * 8 + w1, -104, hx + 30 + i * 12 + w2, -70); c.stroke();
  }
  c.restore();
}

/* ------------------------------------------------------------ aiming */
function drawAim() {
  if (!(mode === 'play' && aim.active)) return;
  // drag guide
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 2; ctx.setLineDash([5, 6]);
  ctx.beginPath(); ctx.moveTo(aim.sx, aim.sy); ctx.lineTo(aim.cx, aim.cy); ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath(); ctx.arc(aim.sx, aim.sy, 16, 0, TAU); ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.8)'; dot(ctx, aim.cx, aim.cy, 6);
  ctx.restore();
  if (!aim.nocked || aim.pull < 0.04) return;

  const L = launch(), tl = aimTime(L);
  const n = 24;
  for (let i = 1; i <= n; i++) {
    const t = tl * i / n;
    const z = L.z + L.vz * t + horseSpeed * t;
    if (z < 8) continue;
    const p = proj(L.x + L.vx * t, L.y + L.vy * t - 0.5 * G * t * t, z);
    ctx.fillStyle = `rgba(255,255,255,${0.35 + 0.55 * i / n})`;
    dot(ctx, p.x, p.y, clamp(0.08 * p.s, 1.6, 4));
  }
  const lz = L.z + L.vz * tl + horseSpeed * tl, lx = L.x + L.vx * tl;
  const g = proj(lx, 0, lz);
  ctx.fillStyle = 'rgba(20,50,20,0.3)';
  ell(ctx, g.x, g.y, Math.max(6, 0.5 * g.s), Math.max(2, 0.12 * g.s));
  const p = proj(lx, AIM_Y, lz);
  const rx = Math.max(10, 0.6 * p.s), ry = rx;
  const st = aim.steady;
  const col = st >= 0.5 ? '#ffd23f' : '#ffffff';
  if (st > 0) {
    ctx.fillStyle = `rgba(255,210,63,${0.35 * st})`;
    ell(ctx, p.x, p.y, rx * (1.5 + 0.3 * st), ry * (1.5 + 0.3 * st));
  }
  ctx.strokeStyle = INK; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.ellipse(p.x, p.y, rx, ry, 0, 0, TAU); ctx.stroke();
  ctx.strokeStyle = col; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.ellipse(p.x, p.y, rx, ry, 0, 0, TAU); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(p.x - rx * 1.4, p.y); ctx.lineTo(p.x - rx * 0.5, p.y); ctx.moveTo(p.x + rx * 0.5, p.y); ctx.lineTo(p.x + rx * 1.4, p.y); ctx.stroke();
  txt(Math.round(lz) + ' m', p.x, p.y + ry + 13, 13, col);
  if (st >= 0.5) txt('STEADY', p.x, p.y - ry - 12, 12, '#ffd23f');
}

/* ----------------------------------------------------------- effects */
function drawParts() {
  for (const p of parts) {
    const k = 1 - p.life / p.max;
    if (p.kind === 'dust') {
      ctx.fillStyle = p.col + (0.45 * k).toFixed(3) + ')';
      dot(ctx, p.x, p.y, p.r);
      continue;
    }
    ctx.globalAlpha = Math.min(1, k * 1.6);
    ctx.fillStyle = p.col;
    if (p.kind === 'star') star(p.x, p.y, p.r * (0.6 + k * 0.6), p.rot);
    else if (p.kind === 'feather') { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ell(ctx, 0, 0, p.r * 1.6, p.r * 0.5); ctx.restore(); }
    else dot(ctx, p.x, p.y, p.r);
  }
  ctx.globalAlpha = 1;
}
function star(x, y, r, rot) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = rot + i * Math.PI / 4, rr = i % 2 ? r * 0.4 : r;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.fill();
}

function txt(str, x, y, size, color = '#fff', align = 'center', stroke = true) {
  ctx.font = `900 ${size}px ${FONT}`;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  if (stroke) { ctx.lineJoin = 'round'; ctx.strokeStyle = INK; ctx.lineWidth = Math.max(3, size * 0.2); ctx.strokeText(str, x, y); }
  ctx.fillStyle = color; ctx.fillText(str, x, y);
}

function drawTexts() {
  for (const t of texts) {
    const k = t.life / t.max;
    const pop = k < 0.15 ? 0.6 + (k / 0.15) * 0.4 : 1;
    ctx.globalAlpha = k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
    const y = t.y - k * 40;
    txt(t.str, t.x, y, t.size * pop, t.color);
    if (t.sub) txt(t.sub, t.x, y + t.size * 0.8, 13, t.subColor);
  }
  ctx.globalAlpha = 1;
}

function drawBanner() {
  if (!banner) return;
  const t = banner.t;
  const a = t < 0.3 ? t / 0.3 : t > 1.9 ? 1 - (t - 1.9) / 0.5 : 1;
  const y = HZ * 0.62 - (1 - Math.min(1, t / 0.3)) * 30;
  ctx.globalAlpha = clamp(a, 0, 1);
  txt(banner.title, W / 2, y, Math.min(44, W * 0.11), '#ffd23f');
  txt(banner.sub, W / 2, y + 34, Math.min(17, W * 0.045), '#ffffff');
  ctx.globalAlpha = 1;
}

/* ---------------------------------------------------------------- HUD */
function drawHUD() {
  const top = safe.t + 12, left = safe.l + 14;
  txt(String(score), left, top + 20, 34, '#ffffff', 'left');
  txt('BEST ' + Math.max(best, score), left, top + 46, 12, '#ffe58a', 'left');
  if (combo >= 2) {
    const m = comboMult(combo);
    txt(`${combo} in a row${m > 1 ? '  ×' + m : ''}`, left, top + 66, 14, m > 1 ? '#ff9f43' : '#ffffff', 'left');
  }
  // level pill
  const lw = 84, lh = 24, lx = W / 2 - lw / 2, ly = top + 8;
  ctx.fillStyle = 'rgba(29,36,82,0.55)';
  ctx.beginPath(); ctx.roundRect ? ctx.roundRect(lx, ly, lw, lh, 12) : ctx.rect(lx, ly, lw, lh); ctx.fill();
  txt('LEVEL ' + level, W / 2, ly + lh / 2 + 1, 13, '#ffffff', 'center', false);

  // quiver, bottom left
  const qx = left + 6, qy = H - safe.b - 18;
  ctx.save();
  ctx.translate(qx, qy); ctx.rotate(-0.25);
  const shown = Math.min(quiver, 10);
  for (let i = 0; i < shown; i++) {
    const ax = 6 + (i % 5) * 5, ay = -54 - (i % 2) * 5;
    ctx.strokeStyle = '#f4dfb0'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(ax, -30); ctx.lineTo(ax, ay); ctx.stroke();
    ctx.fillStyle = '#e63946'; ctx.fillRect(ax - 2.5, ay - 2, 5, 9);
  }
  ctx.fillStyle = '#7a3f1c';
  ctx.beginPath(); ctx.roundRect ? ctx.roundRect(0, -42, 34, 44, 6) : ctx.rect(0, -42, 34, 44); ctx.fill();
  ctx.strokeStyle = INK; ctx.lineWidth = 2.5; ctx.stroke();
  ctx.fillStyle = '#ffc93c'; ctx.fillRect(0, -34, 34, 4); ctx.fillRect(0, -10, 34, 4);
  ctx.restore();
  txt(String(quiver), qx + 50, qy - 20, 26, quiver <= 3 ? '#ff6b6b' : '#ffffff', 'left');

  // gallop rhythm: the gold window is the airborne, steady moment
  const bw = Math.min(120, W * 0.3), bh = 12;
  const bx = W - safe.r - 14 - bw, by = H - safe.b - 26;
  ctx.fillStyle = 'rgba(29,36,82,0.6)';
  ctx.beginPath(); ctx.roundRect ? ctx.roundRect(bx - 4, by - 4, bw + 8, bh + 8, 9) : ctx.rect(bx - 4, by - 4, bw + 8, bh + 8); ctx.fill();
  const seg = 40;
  for (let i = 0; i < seg; i++) {
    const st = steadiness((i + 0.5) / seg);
    if (st <= 0) continue;
    ctx.fillStyle = `rgba(255,210,63,${0.25 + 0.75 * st})`;
    ctx.fillRect(bx + i * bw / seg, by, bw / seg + 0.5, bh);
  }
  ctx.fillStyle = '#ffffff';
  for (const b of BEATS) { ctx.beginPath(); ctx.arc(bx + b * bw + 4, by + bh / 2, 3, 0, TAU); ctx.fill(); }
  const cx = bx + gal.phase * bw, on = aim.steady >= 0.5;
  ctx.fillStyle = on ? '#ffd23f' : '#ffffff';
  ctx.strokeStyle = INK; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.roundRect ? ctx.roundRect(cx - 3, by - 5, 6, bh + 10, 3) : ctx.rect(cx - 3, by - 5, 6, bh + 10); ctx.fill(); ctx.stroke();
  txt('STEADY', bx + STEADY_AT * bw, by - 13, 11, on ? '#ffd23f' : 'rgba(255,255,255,0.75)');

  drawHints();
}

function drawHints() {
  if (shots === 0 && !aim.active) {
    // ghost hand dragging down
    const t = (gt % 1.8) / 1.8;
    const k = smooth(clamp((t - 0.15) / 0.55, 0, 1));
    const hx = W * 0.5, hy = H * 0.5 + k * Math.min(120, H * 0.14);
    ctx.globalAlpha = t > 0.85 ? (1 - t) / 0.15 : 1;
    ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 3; ctx.setLineDash([5, 6]);
    ctx.beginPath(); ctx.moveTo(hx, H * 0.5); ctx.lineTo(hx, hy); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = '#ffffff'; ctx.strokeStyle = INK; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(hx, hy, 14, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.globalAlpha = 1;
    txt('Drag down to draw · let go to shoot', W / 2, H * 0.5 - 30, Math.min(17, W * 0.045), '#ffffff');
  } else if (shots > 0 && shots < 6 && steadyTip < 1 && aim.active && aim.nocked) {
    txt('Let go when the bar hits gold', W / 2, H * 0.5 - 30, Math.min(16, W * 0.042), '#ffd23f');
    txt('steady shots score ×2', W / 2, H * 0.5 - 10, Math.min(13, W * 0.036), '#ffffff');
  }
}

/* ================================================================== UI */
const ui = {
  menu: $('menu'), pause: $('pause'), over: $('over'), rotate: $('rotate'),
  btnPause: $('btnPause'), btnMute: $('btnMute'),
};
function show(el, on) { el.classList.toggle('show', on); }

const ICON_ON = '<svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round"/></svg>';
const ICON_OFF = '<svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16 9l6 6M22 9l-6 6" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';
function refreshMute() { ui.btnMute.innerHTML = Sound.muted ? ICON_OFF : ICON_ON; }

function buildBestiary() {
  const box = $('bestiary');
  const order = ['deer', 'gazelle', 'hare', 'wolf', 'crane', 'sheep'];
  for (const k of order) {
    const sp = SP[k];
    const el = document.createElement('div');
    el.className = 'beast' + (k === 'sheep' ? ' bad' : '');
    const cv = document.createElement('canvas');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = 64 * dpr; cv.height = 44 * dpr;
    const c = cv.getContext('2d');
    const scale = { deer: 15, gazelle: 20, hare: 34, wolf: 21, crane: 30, sheep: 26 }[k];
    c.setTransform(dpr * scale, 0, 0, dpr * scale, 32 * dpr, (k === 'crane' ? 24 : 42) * dpr);
    DRAW[k](c, { ph: 0.15, state: 'alive', graze: false, t: 0 }, 1);
    el.appendChild(cv);
    const name = document.createElement('span'); name.textContent = sp.name;
    const pts = document.createElement('b'); pts.textContent = k === 'sheep' ? "don't!" : sp.pts + ' pts';
    el.appendChild(name); el.appendChild(pts);
    box.appendChild(el);
  }
}

function startGame() {
  Sound.init();
  Sound.start();
  Sound.music(true);
  resetGame();
  mode = 'play';
  show(ui.menu, false); show(ui.over, false); show(ui.pause, false);
  ui.btnPause.classList.remove('hidden');
}

function pauseGame() {
  if (mode !== 'play') return;
  mode = 'paused';
  aim.active = false;
  Sound.music(false);
  show(ui.pause, true);
}

function resumeGame() {
  if (mode !== 'paused' || ui.rotate.classList.contains('show')) return;
  Sound.init();
  mode = 'play';
  Sound.music(true);
  show(ui.pause, false);
}

function toMenu() {
  mode = 'menu';
  Sound.music(false);
  arrows = []; texts = []; marks = []; banner = null;
  aim.active = false; aim.pull = 0; aim.nocked = true;
  show(ui.pause, false); show(ui.over, false); show(ui.menu, true);
  ui.btnPause.classList.add('hidden');
  $('menuBest').textContent = best;
}

function endGame() {
  mode = 'over';
  aim.active = false;
  Sound.music(false);
  const newBest = score > best;
  if (newBest) { best = score; store.set('steppe.best', best); }
  newBest && score > 0 ? Sound.fanfare() : Sound.over();
  $('finalScore').textContent = score;
  $('newBest').classList.toggle('hidden', !(newBest && score > 0));
  $('stHunted').textContent = kills;
  $('stAcc').textContent = (shots ? Math.round((hits / shots) * 100) : 0) + '%';
  $('stLong').textContent = longest + ' m';
  $('stCombo').textContent = maxCombo;
  ui.btnPause.classList.add('hidden');
  overReady = false;
  $('btnAgain').disabled = true;
  setTimeout(() => { overReady = true; $('btnAgain').disabled = false; }, 700);
  show(ui.over, true);
}

/* ------------------------------------------------------------- input */
function localPoint(e) {
  const r = stage.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}
stage.addEventListener('pointerdown', e => {
  if (mode !== 'play' || aim.active || quiver <= 0) return;
  e.preventDefault();
  Sound.init();
  const p = localPoint(e);
  aim.active = true; aim.id = e.pointerId;
  aim.sx = aim.cx = p.x; aim.sy = aim.cy = p.y;
  aim.pull = 0; aim.creak = 0;
  try { stage.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
});
stage.addEventListener('pointermove', e => {
  if (!aim.active || e.pointerId !== aim.id) return;
  const p = localPoint(e);
  aim.cx = p.x; aim.cy = p.y;
});
const endPointer = e => { if (aim.active && e.pointerId === aim.id) release(); };
stage.addEventListener('pointerup', endPointer);
stage.addEventListener('pointercancel', e => { if (aim.active && e.pointerId === aim.id) { aim.active = false; aim.id = null; } });
document.addEventListener('gesturestart', e => e.preventDefault());
document.addEventListener('dblclick', e => e.preventDefault());
document.addEventListener('contextmenu', e => e.preventDefault());

window.addEventListener('keydown', e => {
  if (e.repeat) return;
  if (e.code === 'Enter' || e.code === 'Space') {
    if (mode === 'menu') { e.preventDefault(); startGame(); }
    else if (mode === 'paused') { e.preventDefault(); resumeGame(); }
    else if (mode === 'over' && overReady) { e.preventDefault(); startGame(); }
  } else if (e.code === 'KeyP' || e.code === 'Escape') {
    if (mode === 'play') pauseGame(); else if (mode === 'paused') resumeGame();
  } else if (e.code === 'KeyM') {
    Sound.setMuted(!Sound.muted); refreshMute();
  }
});

$('btnPlay').addEventListener('click', startGame);
$('btnAgain').addEventListener('click', () => { if (overReady) startGame(); });
$('btnMenu').addEventListener('click', toMenu);
$('btnResume').addEventListener('click', resumeGame);
$('btnQuit').addEventListener('click', toMenu);
ui.btnPause.addEventListener('click', pauseGame);
ui.btnMute.addEventListener('click', () => { Sound.init(); Sound.setMuted(!Sound.muted); refreshMute(); });
for (const b of document.querySelectorAll('button')) b.addEventListener('pointerdown', e => e.stopPropagation());

const sideways = window.matchMedia('(orientation: landscape) and (max-height: 500px) and (pointer: coarse)');
function checkOrientation() {
  ui.rotate.classList.toggle('show', sideways.matches);
  if (sideways.matches) pauseGame();
}
if (sideways.addEventListener) sideways.addEventListener('change', checkOrientation);
else if (sideways.addListener) sideways.addListener(checkOrientation);

document.addEventListener('visibilitychange', () => { if (document.hidden) pauseGame(); });
window.addEventListener('blur', pauseGame);
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 150));
if (screen.orientation && screen.orientation.lock) screen.orientation.lock('portrait').catch(() => {});

/* ================================================================ boot */
resize();
resetGame();
makeDecor();
for (let i = 0; i < 2; i++) spawnAnimal(i ? 'gazelle' : 'deer', { z: rand(40, 70) });
refreshMute();
buildBestiary();
checkOrientation();
$('menuBest').textContent = best;

// ?debug exposes a few internals for testing in the console
if (/[?&]debug\b/.test(location.search)) {
  window.steppe = { get animals() { return animals; }, get arrows() { return arrows; }, aim, cam, spawnAnimal, launch, flightTime,
    get score() { return score; }, set quiver(v) { quiver = v; }, get horseSpeed() { return horseSpeed; } };
}

let last = performance.now();
function frame(now) {
  const dt = clamp((now - last) / 1000, 0, 0.05);
  last = now;
  update(dt);
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

})();
