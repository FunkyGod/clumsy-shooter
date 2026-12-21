(() => {
'use strict';

// ============================================================
// 常量 & 配置
// ============================================================
const VW = 390;
let VH = 844;

// 点位与动作风格：hold 持球下沉 / crouch 蓄力下蹲 / jump 起跳高度 / twist 转肩 / lean 前倾
// follow 随手时长(s) / watchArm 随手后举臂保留 / out 肘外张 / spread 出手双手间距
const SPOTS = [
  { key:'ft',    name:'罚球线',   short:'罚球',   points:1, dist:4.3, bonus:1, color:'#5ad1ff',
    hold:4,  crouch:4,  jump:4,  twist:0,     lean:0,    follow:0.30, watchArm:0.88, out:20, spread:10, moveA:0.24, moveT:3.8 },
  { key:'two',   name:'2 分线内', short:'2 分球', points:2, dist:5.6, bonus:2, color:'#7ef0a4',
    hold:18, crouch:12, jump:26, twist:-0.18, lean:0.05, follow:0.40, watchArm:0.62, out:34, spread:16, moveA:0.40, moveT:3.3 },
  { key:'three', name:'三分线外', short:'3 分球', points:3, dist:6.9, bonus:3, color:'#ffcf5c',
    hold:22, crouch:24, jump:56, twist:-0.10, lean:0.11, follow:0.54, watchArm:0.94, out:26, spread:14, moveA:0.52, moveT:2.9 },
];

const G = 9.8;
const THETA = 50 * Math.PI / 180;
const SIN = Math.sin(THETA), COS = Math.cos(THETA), TAN = Math.tan(THETA);
const RELEASE_Y = 2.0;               // 出手高度（米）
const HOOP_Y = 3.05;                 // 篮筐高度（米）
const HOOP_R = 0.228;                // 篮筐半径（米）
const RIM_VISUAL = 1.32;             // 篮筐视觉放大系数
const R_SCORE = 0.36;                // 命中判定半径（米，水平面）
const R_RIM = 0.64;                  // 打铁判定半径（米）
const P_MIN = 0.70, P_MAX = 1.25;    // 力度映射范围
const P_SLOPE = 0.0025;              // 每像素拖拽增加的力度（拉 120px 正好 1.0）
const PULL_SIDE = 220;               // 横向拉满对应的像素
const LATERAL_SPAN = 1.30;           // 横向最大初速度（m/s）
const DRAG_B = 0.24;                 // 线性空气阻力系数（1/s）
const MAGNUS_K = 0.040;              // 背旋升力系数：升力 = K × 转速 × 前向初速
const SPIN_BASE = 2.2, SPIN_P = 1.2; // 背旋转速（rev/s）= base + P × 力度
const GAME_TIME = 60;
const RARITY_TIME_CAP = 99;

// ============================================================
// DOM
// ============================================================
const $ = id => document.getElementById(id);
const stage = $('stage');
const canvas = $('c');
const ctx = canvas.getContext('2d');
const el = {
  score:$('scoreVal'), streak:$('streakVal'), time:$('timeVal'), timeFill:$('timeFill'),
  timeBonus:$('timeBonus'), chip:$('spotChip'), spotDot:$('spotDot'), spotName:$('spotName'),
  spotNext:$('spotNext'), btnMute:$('btnMute'), start:$('startScreen'), end:$('endScreen'),
  bestStart:$('bestStart'), bestEnd:$('bestEnd'), finalScore:$('finalScore'), newBest:$('newBest'),
  breakdown:$('breakdown'), btnStart:$('btnStart'), btnAgain:$('btnAgain'), btnHome:$('btnHome'),
  careerLine:$('careerLine'), danger:$('dangerVig'), btnFx:$('btnFx'), fxTip:$('fxTip'),
};

function syncMuteUI() {
  el.btnMute.classList.toggle('muted', store.muted);
  el.btnMute.setAttribute('aria-label', store.muted ? '打开声音' : '关闭声音');
  if (el.btnFx) {
    el.btnFx.classList.toggle('muted', store.lowFx);
    el.btnFx.setAttribute('aria-label', store.lowFx ? '恢复完整动态效果' : '降低动态效果');
    el.btnFx.setAttribute('title', store.lowFx ? '恢复完整动态效果' : '降低动态效果');
  }
  document.body.classList.toggle('lowfx', store.lowFx);
}

let fxTipTimer = 0;
function showFxTip(ms) {
  if (!el.fxTip) return;
  el.fxTip.classList.add('show');
  clearTimeout(fxTipTimer);
  fxTipTimer = setTimeout(() => el.fxTip.classList.remove('show'), ms || 4800);
}
function hideFxTip() {
  clearTimeout(fxTipTimer);
  if (el.fxTip) el.fxTip.classList.remove('show');
}

// ============================================================
// 本地存储
// ============================================================
const prefersReduced = (() => {
  try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; }
})();
const store = {
  best: 0, muted: false,
  lowFx: prefersReduced,   // 降低动态效果：默认跟随系统 prefers-reduced-motion，可手动切换
  // 生涯统计：g 局数 / s 总出手 / m 总命中 / bs 最高连击 / per 每点位 [出手, 命中]
  career: { g: 0, s: 0, m: 0, bs: 0, per: [[0, 0], [0, 0], [0, 0]] },
};
try {
  store.best = parseInt(localStorage.getItem('bbshot_best') || '0', 10) || 0;
  store.muted = localStorage.getItem('bbshot_mute') === '1';
  const lf = localStorage.getItem('bbshot_lowfx');
  if (lf === '1') store.lowFx = true;
  else if (lf === '0') store.lowFx = false;
  const c = JSON.parse(localStorage.getItem('bbshot_career') || 'null');
  if (c && typeof c === 'object') {
    store.career.g = Math.max(0, Number(c.g) || 0);
    store.career.s = Math.max(0, Number(c.s) || 0);
    store.career.m = Math.max(0, Number(c.m) || 0);
    store.career.bs = Math.max(0, Number(c.bs) || 0);
    if (Array.isArray(c.per)) {
      for (let i = 0; i < 3; i++) {
        const row = c.per[i];
        if (Array.isArray(row)) {
          store.career.per[i] = [Math.max(0, Number(row[0]) || 0), Math.max(0, Number(row[1]) || 0)];
        }
      }
    }
  }
} catch (e) {}

// ============================================================
// 音效（Web Audio 合成，无外部资源）
// ============================================================
const Sfx = (() => {
  let ac = null;
  function ensure() {
    if (store.muted) return null;
    try {
      if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)();
      if (ac.state === 'suspended') ac.resume().catch(() => {});
      return ac;
    } catch (e) { return null; }
  }
  function tone(freq, dur, opt = {}) {
    const c = ensure(); if (!c) return;
    const { type = 'sine', gain = 0.12, slide = null, delay = 0 } = opt;
    const t0 = c.currentTime + delay;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, slide), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(c.destination);
    o.start(t0); o.stop(t0 + dur + 0.03);
  }
  function noise(dur, opt = {}) {
    const c = ensure(); if (!c) return;
    const { freq = 1500, freqEnd = null, q = 1.2, gain = 0.18, type = 'bandpass', delay = 0 } = opt;
    const t0 = c.currentTime + delay;
    const len = Math.max(1, Math.floor(c.sampleRate * dur));
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource(); src.buffer = buf;
    const flt = c.createBiquadFilter(); flt.type = type; flt.Q.value = q;
    flt.frequency.setValueAtTime(freq, t0);
    if (freqEnd) flt.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), t0 + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(flt); flt.connect(g); g.connect(c.destination);
    src.start(t0); src.stop(t0 + dur + 0.02);
  }
  return {
    unlock() { ensure(); },
    shoot() { noise(0.15, { freq: 480, freqEnd: 2400, q: 0.8, gain: 0.09, type: 'bandpass' }); },
    swish() {
      noise(0.26, { freq: 2800, freqEnd: 900, q: 0.9, gain: 0.2, type: 'bandpass' });
      tone(1320, 0.1, { type: 'triangle', gain: 0.05, delay: 0.02 });
    },
    clank() {
      tone(185, 0.13, { type: 'square', gain: 0.09, slide: 120 });
      noise(0.08, { freq: 1900, q: 2.2, gain: 0.15 });
      tone(150, 0.09, { type: 'square', gain: 0.05, slide: 100, delay: 0.09 });
    },
    air() { noise(0.14, { freq: 620, freqEnd: 280, gain: 0.06 }); },
    score(pts, streak) {
      const pitch = 1 + Math.min(streak - 1, 4) * 0.05;
      const notes = pts >= 3 ? [523, 659, 784, 1047] : [523, 659, 784];
      notes.forEach((f, i) => tone(f * pitch, 0.13, { type: 'triangle', gain: 0.09, delay: i * 0.06 }));
    },
    cheer() {
      noise(0.55, { freq: 950, freqEnd: 600, q: 0.6, gain: 0.07, type: 'bandpass', delay: 0.03 });
      noise(0.4, { freq: 2100, freqEnd: 1400, q: 0.8, gain: 0.04, type: 'bandpass', delay: 0.05 });
    },
    gong() {
      tone(196, 0.55, { type: 'triangle', gain: 0.07, delay: 0.02 });
      tone(392, 0.4, { type: 'sine', gain: 0.04, delay: 0.03 });
      tone(587, 0.3, { type: 'sine', gain: 0.025, delay: 0.05 });
    },
    buzzer() {
      tone(150, 0.9, { type: 'sawtooth', gain: 0.13 });
      tone(152, 0.9, { type: 'sawtooth', gain: 0.09 });
    },
    tick() { tone(1250, 0.045, { type: 'square', gain: 0.045 }); },
    click() { tone(660, 0.06, { type: 'triangle', gain: 0.09 }); },
  };
})();

// ============================================================
// 状态
// ============================================================
const S = {
  mode: 'start',        // start | playing | over
  phase: 'ready',       // ready | aim | fly | done
  time: GAME_TIME, score: 0, streak: 0, maxStreak: 0,
  spotIdx: 0, targetD: SPOTS[0].dist, curD: SPOTS[0].dist,
  attempts: [0, 0, 0], makes: [0, 0, 0],
  aim: { active:false, id:null, sx:0, sy:0, x:0, y:0, len:0, dx:0, p:P_MIN, vx:0, green:null, moved:false },
  ball: { mode:'hand', sub:'', t:0, t2:0, shot:null },
  pops: [], sparks: [], rings: [], shake: 0, netSwing: 0, netT: 0,
  hintT: 0, followT: 0, lastSec: 6,
  react: null, rimShake: 0, rimShakeT: 0, flash: 0,
  buzzerShot: false, buzzerPlayed: false, timeUpFx: 0, aimInGreen: false,
  stepT: 0, watchT: 0, followDur: 0.34, lastDip: 0,
  hoopClock: 0, hoopX: 0,
};

// ============================================================
// 相机 & 投影
// ============================================================
const CAM = { back: 5.5, eye: 4.6, f: 0, horizon: 0, handX: VW / 2, handY: 0, handR: 0 };
let scaleX = 1;
let bgCanvas = null;

function computeCam() {
  const kFT = (0.745 - 0.300) * VH / HOOP_Y;      // 罚球位篮筐平面的 像素/米
  CAM.f = kFT * (CAM.back + SPOTS[0].dist);
  CAM.horizon = 0.745 * VH - CAM.eye * kFT;
  const handK = CAM.f / CAM.back;
  CAM.handX = VW / 2;
  CAM.handY = CAM.horizon + (CAM.eye - RELEASE_Y) * handK;
  CAM.handR = 0.121 * handK;
}

function project(x, y, d, D) {
  const k = CAM.f / (CAM.back + D - d);
  return { x: VW / 2 + x * k, y: CAM.horizon + (CAM.eye - y) * k, k };
}

// ============================================================
// 物理：重力 + 空气阻力 + 背旋马格努斯升力 + 篮筐横向运动
// ============================================================
function spinFor(p) { return SPIN_BASE + SPIN_P * p; }

// 篮筐横向位移（米）：以本次投篮时钟为相位，从中心出发左右正弦摆动
function hoopXAt(spotIdx, clock) {
  const sp = SPOTS[spotIdx] || SPOTS[0];
  return sp.moveA * Math.sin(2 * Math.PI * clock / sp.moveT);
}

// 解析积分：线性空气阻尼 + 背旋升力（有效重力 ge = G - lift），返回下降段穿过篮筐高度时的状态
function flightAt(D, p, vx, v0) {
  const vf0 = v0 * COS;
  const vv0 = v0 * SIN;
  const spin = spinFor(p);
  const lift = Math.max(0, Math.min(G * 0.35, MAGNUS_K * spin * vf0));
  const ge = G - lift;
  const b = DRAG_B;
  const k = ge / b;
  const tp = Math.log(1 + vv0 * b / ge) / b;
  const yAt = t => RELEASE_Y + ((vv0 + k) / b) * (1 - Math.exp(-b * t)) - k * t;
  const vyAt = t => (vv0 + k) * Math.exp(-b * t) - k;
  if (yAt(tp) < HOOP_Y) return null;
  let t = tp + 0.25;
  for (let i = 0; i < 24; i++) {
    const f = yAt(t) - HOOP_Y;
    const dv = vyAt(t);
    if (Math.abs(dv) < 1e-7) break;
    t -= f / dv;
    if (t < tp + 1e-4) t = tp + 1e-4;
  }
  const eb = Math.exp(-b * t);
  const latFactor = (1 - eb) / b;
  return {
    D, p, vx0: vx, v0, vf0, vv0, spin, lift, ge, b,
    tH: t, latFactor,
    xH: vx * latFactor,
    dH: D - vf0 * latFactor,
    vyH: vyAt(t), vfH: vf0 * eb, vxH: vx * eb,
    apex: yAt(tp),
  };
}

// 理想初速：力度=1.0、横向=0 时正好穿过篮筐中心（按点位数值求解并缓存）
const V0_CACHE = [null, null, null];
function v0For(D, spotIdx) {
  const idx = (spotIdx != null && SPOTS[spotIdx]) ? spotIdx : SPOTS.findIndex(sp => sp.dist === D);
  if (idx >= 0 && V0_CACHE[idx] != null) return V0_CACHE[idx];
  let lo = 6, hi = 16;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    const r = flightAt(D, 1, 0, mid);
    if (!r || r.dH > 0) lo = mid; else hi = mid;
  }
  const v = (lo + hi) / 2;
  if (idx >= 0) V0_CACHE[idx] = v;
  return v;
}

// 给定距离 D、力度 p、横向初速度 vx：返回穿过篮筐高度时的位置与物理量（不含移动篮筐）
function ballistic(D, p, vx, spotIdx) {
  const v0 = v0For(D, spotIdx) * p;
  const r = flightAt(D, p, vx, v0);
  if (!r) {
    const vf0 = v0 * COS, vv0 = v0 * SIN;
    return {
      D, p, vx0: vx, v0, vf0, vv0, ge: G, b: DRAG_B, vxH: vx, vfH: vf0, vyH: -2, apex: RELEASE_Y,
      tH: 0, latFactor: 0, xH: 0, dH: D, offset: 9, tCross: D / Math.max(0.1, vf0),
    };
  }
  r.tCross = r.tH;
  return r;
}

// 轨迹上 t 时刻的位置（与飞行物理一致的解析解；用于预览）
function posOnFlight(b, t) {
  const eb = Math.exp(-b.b * t);
  const lf = (1 - eb) / b.b;
  return {
    x: b.vx0 * lf,
    y: RELEASE_Y + ((b.vv0 + b.ge / b.b) / b.b) * (1 - eb) - (b.ge / b.b) * t,
    d: b.D - b.vf0 * lf,
  };
}

function makeShot(spotIdx, p, vx) {
  const spot = SPOTS[spotIdx];
  const D = spot.dist;
  const b = ballistic(D, p, vx, spotIdx);
  const clockNow = S.hoopClock;
  let crossHoopAt = clockNow, crossHx = hoopXAt(spotIdx, clockNow), offset = 9;
  if (b.tH > 0) {
    crossHoopAt = clockNow + b.tH;
    crossHx = hoopXAt(spotIdx, crossHoopAt);
    offset = Math.hypot(b.xH - crossHx, b.dH);
  }
  const result = b.tH > 0 ? (offset <= R_SCORE ? 'make' : (offset <= R_RIM ? 'rim' : 'air')) : 'air';
  const ffT = b.tH > 0 ? b.tH : Math.max(0.3, b.tCross || 0.9);
  const latF = (1 - Math.exp(-DRAG_B * ffT)) / DRAG_B;
  const spinNow = spinFor(p);
  const sh = {
    spotIndex: spotIdx, spot, D, p, vx,
    v0: b.v0, tH: b.tH, tCross: b.tCross || ffT,
    xH: b.xH, dH: b.dH, offset, result,
    crossHx, crossHoopAt,
    vv0: b.vv0 || 0, ge: b.ge || G, lift: b.lift || 0, apex: b.apex || RELEASE_Y,
    spin: spinNow, spinRate: -(spinNow * 3.2), spinAt: 0,
    vxVis: b.vx0 || 0, vfVis: b.vf0 || 0,
    vxH: b.vxH || 0, vfH: b.vfH || 0, vyH: b.vyH || 0,
    mx: 0, md: 0,
  };
  if (result === 'make') {
    // 轻微“磁吸”：让命中球真正穿过移动后的篮筐中心附近
    const targetX = b.xH * 0.35 + crossHx * 0.65;
    const targetS = D - b.dH * 0.35;
    sh.vxVis = targetX / latF;
    sh.vfVis = targetS / latF;
    sh.mx = targetX;
    sh.md = targetS;
  }
  return sh;
}

// 当前横向速度、当前时刻下，能命中的力度区间（预测篮筐在球到达时的位置）
function greenRange(D, vx, spotIdx, clockNow) {
  const si = (spotIdx == null) ? S.spotIdx : spotIdx;
  const c0 = (clockNow == null) ? S.hoopClock : clockNow;
  let lo = null, hi = null;
  for (let p = P_MIN; p <= P_MAX + 1e-9; p += 0.002) {
    const b = ballistic(D, p, vx, si);
    if (b.tH > 0) {
      const hx = hoopXAt(si, c0 + b.tH);
      if (Math.hypot(b.xH - hx, b.dH) <= R_SCORE) {
        if (lo === null) lo = p;
        hi = p;
      }
    }
  }
  return lo === null ? null : { lo, hi };
}

// ============================================================
// 通用绘图工具
// ============================================================
function rr(c, x, y, w, h, r) {
  const rad = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  c.beginPath();
  c.moveTo(x + rad, y);
  c.arcTo(x + w, y, x + w, y + h, rad);
  c.arcTo(x + w, y + h, x, y + h, rad);
  c.arcTo(x, y + h, x, y, rad);
  c.arcTo(x, y, x + w, y, rad);
  c.closePath();
}
function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
function lerp(a, b, t) { return a + (b - a) * t; }

function drawPill(c, text, cx, cy, alpha, color) {
  c.save();
  c.globalAlpha = alpha;
  c.font = '800 14px "PingFang SC","Microsoft YaHei",sans-serif';
  const w = c.measureText(text).width + 38;
  const h = 33;
  rr(c, cx - w / 2, cy - h / 2, w, h, 8);
  c.fillStyle = 'rgba(6,11,24,0.88)';
  c.fill();
  c.strokeStyle = INK;
  c.lineWidth = 3.5;
  c.stroke();
  rr(c, cx - w / 2, cy - h / 2, w, h, 8);
  c.strokeStyle = color || 'rgba(255,255,255,0.35)';
  c.lineWidth = 1.6;
  c.stroke();
  c.fillStyle = color || '#fff';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(text, cx, cy + 0.5);
  c.restore();
}

// ============================================================
// 美术：原创热血篮球漫画（墨线 / 赛璐璐 / 半调）
// ============================================================
const INK = '#050b18';
const PAL = {
  skin:'#f9b47c', skinHi:'#ffd6a8', skinSh:'#cc8554', skinDk:'#8f4e2e',
  hair:'#0c1730',
  navy:'#162f65', navyHi:'#2f5aab', navySh:'#0b1c40', navyDk:'#060f24',
  orange:'#ff7f24', orangeHi:'#ffc46c', orangeSh:'#c44e12',
  cream:'#fff4e0', steel:'#2e4674',
};

// ============================================================
// 背景缓存：球馆 / 看台 / 木地板
// ============================================================
function buildBackground() {
  bgCanvas = document.createElement('canvas');
  bgCanvas.width = canvas.width;
  bgCanvas.height = canvas.height;
  const b = bgCanvas.getContext('2d');
  b.setTransform(scaleX, 0, 0, scaleX, 0, 0);

  const hz = CAM.horizon;

  // 深空球馆底色
  let g = b.createLinearGradient(0, 0, 0, VH);
  g.addColorStop(0, '#060d20');
  g.addColorStop(0.5, '#0b1834');
  g.addColorStop(1, '#050912');
  b.fillStyle = g;
  b.fillRect(0, 0, VW, VH);

  // ---- 顶棚聚光灯束 ----
  function beam(x0, tx, spread, rgb, a) {
    const lg = b.createLinearGradient(x0, 0, tx, VH * 0.6);
    lg.addColorStop(0, 'rgba(' + rgb + ',' + a + ')');
    lg.addColorStop(0.55, 'rgba(' + rgb + ',' + (a * 0.35) + ')');
    lg.addColorStop(1, 'rgba(' + rgb + ',0)');
    b.fillStyle = lg;
    b.beginPath();
    b.moveTo(x0 - 9, -12);
    b.lineTo(x0 + 9, -12);
    b.lineTo(tx + spread, VH * 0.62);
    b.lineTo(tx - spread, VH * 0.62);
    b.closePath();
    b.fill();
  }
  beam(38, VW * 0.40, 120, '150,210,255', 0.20);
  beam(VW - 38, VW * 0.60, 120, '255,200,130', 0.22);
  beam(VW * 0.5, VW * 0.5, 100, '190,225,255', 0.13);

  // ---- 看台（地平线以上）----
  let seed = 23;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const standTop = Math.max(0, hz - 168);
  b.fillStyle = '#09142c';
  b.fillRect(0, standTop, VW, hz - standTop + 2);

  for (let r = 0; r < 8; r++) {
    const y0 = hz - (r + 1) * 20;
    if (y0 < standTop - 20) break;
    b.fillStyle = r % 2 ? 'rgba(19,39,82,0.95)' : 'rgba(13,28,62,0.95)';
    b.fillRect(0, y0, VW, 20);
    // 观众剪影
    for (let x = -6 + (r % 2) * 8; x < VW + 8; x += 12.5) {
      if (rnd() < 0.2) continue;
      const px = x + (rnd() - 0.5) * 6;
      const py = y0 + 11 + (rnd() - 0.5) * 3;
      const hr = 2.9 + rnd() * 1.6;
      b.fillStyle = ['#13264e', '#1c3560', '#0e2246', '#223a62', '#192d50'][Math.floor(rnd() * 5)];
      b.beginPath(); b.arc(px, py - 2.5, hr, 0, Math.PI * 2); b.fill();
      rr(b, px - hr * 1.7, py + 0.4, hr * 3.4, 12, 4); b.fill();
      if (rnd() < 0.10) {
        b.fillStyle = ['#ffb054', '#8fdcff', '#fff3df', '#ff8a6a'][Math.floor(rnd() * 4)];
        b.beginPath(); b.arc(px, py - 2.5, 1.2, 0, Math.PI * 2); b.fill();
      }
    }
  }

  // 场边 LED 广告带（抽象条纹）
  b.fillStyle = '#06101f';
  b.fillRect(0, hz - 13, VW, 14);
  for (let x = 0; x < VW; x += 30) {
    b.fillStyle = 'rgba(255,138,46,0.85)';
    b.beginPath();
    b.moveTo(x + 2, hz - 9); b.lineTo(x + 12, hz - 9); b.lineTo(x + 8, hz - 3); b.lineTo(x - 2, hz - 3);
    b.closePath(); b.fill();
    b.fillStyle = 'rgba(88,214,255,0.55)';
    b.fillRect(x + 17, hz - 7.5, 10, 3);
  }

  // 悬挂锦旗（写着 7 / 3）
  function banner(x, w, h, label, col) {
    b.save();
    b.beginPath();
    b.moveTo(x - w / 2, 0); b.lineTo(x + w / 2, 0);
    b.lineTo(x + w / 2, h); b.lineTo(x, h + 11); b.lineTo(x - w / 2, h);
    b.closePath();
    b.fillStyle = '#122a58'; b.fill();
    b.lineWidth = 2.4; b.strokeStyle = INK; b.stroke();
    b.beginPath();
    b.moveTo(x - w / 2 + 3, 0); b.lineTo(x + w / 2 - 3, 0);
    b.lineTo(x + w / 2 - 3, h - 3); b.lineTo(x, h + 6); b.lineTo(x - w / 2 + 3, h - 3);
    b.closePath();
    b.strokeStyle = col; b.lineWidth = 1.6; b.stroke();
    b.fillStyle = col; b.font = 'italic 900 ' + (w * 0.62).toFixed(0) + 'px "Arial Black","Microsoft YaHei",sans-serif';
    b.textAlign = 'center'; b.textBaseline = 'middle';
    b.fillText(label, x, h * 0.5 + 1);
    b.restore();
  }
  banner(56, 34, 56, '7', '#ffb054');
  banner(VW - 56, 34, 56, '3', '#8fdcff');

  // 地平线亮边
  const hg = b.createLinearGradient(0, hz - 2, 0, hz + 4);
  hg.addColorStop(0, 'rgba(255,220,170,0)');
  hg.addColorStop(0.5, 'rgba(255,214,160,0.55)');
  hg.addColorStop(1, 'rgba(255,160,80,0)');
  b.fillStyle = hg;
  b.fillRect(0, hz - 2, VW, 6);

  // ---- 木地板 ----
  const fg = b.createLinearGradient(0, hz, 0, VH);
  fg.addColorStop(0, '#6d4629');
  fg.addColorStop(0.28, '#6a4124');
  fg.addColorStop(0.62, '#472a1c');
  fg.addColorStop(1, '#1b1118');
  b.fillStyle = fg;
  b.fillRect(0, hz, VW, VH - hz + 1);

  // 木地板透视条板
  const VPx = VW / 2, VPy = hz - 34;
  const yB = VH + 70;
  const strip = 47;
  b.save();
  b.beginPath(); b.rect(0, hz, VW, VH - hz + 1); b.clip();
  for (let i = -14; i <= 14; i++) {
    const xb0 = VW / 2 + i * strip, xb1 = xb0 + strip;
    const kTop = (hz - VPy) / (yB - VPy);
    const xt0 = VPx + (xb0 - VPx) * kTop, xt1 = VPx + (xb1 - VPx) * kTop;
    b.beginPath();
    b.moveTo(xt0, hz); b.lineTo(xt1, hz); b.lineTo(xb1, yB); b.lineTo(xb0, yB);
    b.closePath();
    const tone = i % 2 === 0 ? 0.07 : -0.05;
    b.fillStyle = tone > 0 ? 'rgba(255,205,140,0.075)' : 'rgba(20,8,4,0.14)';
    b.fill();
    // 板缝
    b.strokeStyle = 'rgba(8,6,12,0.42)';
    b.lineWidth = 1.3;
    b.beginPath(); b.moveTo(xt0, hz); b.lineTo(xb0, yB); b.stroke();
    // 木纹
    const midt = 0.35 + rnd() * 0.5;
    const gx = xt0 + (xb0 - xt0) * midt + (rnd() - 0.5) * strip * 0.25;
    const gy0 = hz + (yB - hz) * (0.35 + rnd() * 0.25);
    b.strokeStyle = 'rgba(255,210,150,0.07)'; b.lineWidth = 1;
    b.beginPath(); b.moveTo(gx, gy0); b.lineTo(gx - (gx - VPx) * 0.06, gy0 + 44 + rnd() * 60); b.stroke();
  }
  // 木地板高光反射（球馆灯带映在木板上）
  const sheen = b.createRadialGradient(VW / 2, VH * 0.58, 20, VW / 2, VH * 0.58, VH * 0.62);
  sheen.addColorStop(0, 'rgba(255,205,150,0.20)');
  sheen.addColorStop(0.5, 'rgba(255,170,100,0.07)');
  sheen.addColorStop(1, 'rgba(0,0,0,0)');
  b.fillStyle = sheen;
  b.fillRect(0, hz, VW, VH - hz);
  // 竖向反光条
  for (const [rx, rw, al] of [[VW * 0.18, 22, 0.055], [VW * 0.52, 30, 0.07], [VW * 0.82, 18, 0.045]]) {
    const rg = b.createLinearGradient(0, hz, 0, VH);
    rg.addColorStop(0, 'rgba(220,235,255,0)');
    rg.addColorStop(0.35, 'rgba(220,235,255,' + al + ')');
    rg.addColorStop(1, 'rgba(220,235,255,0.01)');
    b.fillStyle = rg;
    b.fillRect(rx - rw / 2, hz, rw, VH - hz);
  }
  // 暗角
  const vg = b.createRadialGradient(VW / 2, VH * 0.52, VH * 0.24, VW / 2, VH * 0.52, VH * 0.85);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(0.72, 'rgba(0,0,0,0.26)');
  vg.addColorStop(1, 'rgba(0,0,0,0.64)');
  b.fillStyle = vg;
  b.fillRect(0, 0, VW, VH);
  b.restore();
}

// ============================================================
// 场景绘制
// ============================================================
function groundLine(c, pts, D) {
  c.beginPath();
  let ok = false;
  for (const [x, d] of pts) {
    const s = CAM.back + D - d;
    if (s < 1.2) { ok = false; continue; }
    const q = project(x, 0, d, D);
    if (q.y > VH + 40 || q.y < CAM.horizon - 2 || q.x < -80 || q.x > VW + 80) { ok = false; continue; }
    if (!ok) { c.moveTo(q.x, q.y); ok = true; } else { c.lineTo(q.x, q.y); }
  }
  c.stroke();
}

function drawCourt(c) {
  const D = S.curD;

  // 篮下暖光池（木地板反光核心）
  const base = project(S.hoopX, 0, 0.9, D);
  c.save();
  c.translate(base.x, base.y);
  c.scale(1, 0.40);
  const pr = VH * 0.42;
  const lg = c.createRadialGradient(0, 0, 6, 0, 0, pr);
  lg.addColorStop(0, 'rgba(255,215,155,0.42)');
  lg.addColorStop(0.36, 'rgba(255,160,80,0.16)');
  lg.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = lg;
  c.beginPath();
  c.arc(0, 0, pr, 0, Math.PI * 2);
  c.fill();
  c.restore();

  // 三秒区：深海军蓝油漆区
  c.save();
  const k0 = project(-2.45, 0, -0.9, D), k1 = project(2.45, 0, -0.9, D);
  const k2 = project(2.45, 0, 3.55, D), k3 = project(-2.45, 0, 3.55, D);
  c.beginPath();
  c.moveTo(k0.x, k0.y); c.lineTo(k1.x, k1.y); c.lineTo(k2.x, k2.y); c.lineTo(k3.x, k3.y);
  c.closePath();
  const kg = c.createLinearGradient(0, k2.y, 0, k0.y);
  kg.addColorStop(0, 'rgba(22,50,108,0.86)');
  kg.addColorStop(0.6, 'rgba(14,32,72,0.86)');
  kg.addColorStop(1, 'rgba(9,20,48,0.90)');
  c.fillStyle = kg;
  c.fill();
  // 油漆区里的木纹透视
  c.save();
  c.clip();
  c.globalAlpha = 0.16;
  c.strokeStyle = '#03060e';
  c.lineWidth = 1.2;
  for (let i = -5; i <= 5; i++) {
    const a = project(i * 0.5, 0, -0.9, D), b2 = project(i * 0.5, 0, 3.55, D);
    c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b2.x, b2.y); c.stroke();
  }
  // 油漆区高光
  const khl = c.createLinearGradient(k3.x, k3.y, k3.x, k0.y);
  khl.addColorStop(0, 'rgba(110,170,255,0.22)');
  khl.addColorStop(1, 'rgba(110,170,255,0)');
  c.globalAlpha = 1;
  c.fillStyle = khl;
  c.fillRect(0, k3.y, VW, k0.y - k3.y);
  c.restore();
  c.restore();

  // 场线：先墨线打底再亮色，漫画硬边
  const line = (pts, col, w, inkAdd, glowCol) => {
    c.save();
    c.lineCap = 'round';
    c.lineJoin = 'round';
    if (glowCol) { c.shadowColor = glowCol; c.shadowBlur = 9; }
    c.strokeStyle = 'rgba(4,8,16,0.85)';
    c.lineWidth = w + inkAdd;
    groundLine(c, pts, D);
    c.shadowBlur = 0;
    c.strokeStyle = col;
    c.lineWidth = w;
    groundLine(c, pts, D);
    c.restore();
  };

  // 三秒区边线
  line([[-2.45, -0.9], [2.45, -0.9]], '#f6efdf', 2.8, 2.6);
  line([[-2.45, -0.9], [-2.45, 3.55]], '#f6efdf', 2.8, 2.6);
  line([[2.45, -0.9], [2.45, 3.55]], '#f6efdf', 2.8, 2.6);
  line([[-2.45, 3.55], [2.45, 3.55]], '#f6efdf', 2.8, 2.6);

  // 罚球圈（前半圆）
  const arcFT = [];
  for (let a = -90; a <= 90; a += 5) {
    const r = 1.8, rad = a * Math.PI / 180;
    arcFT.push([Math.sin(rad) * r, 3.55 + Math.cos(rad) * r]);
  }
  line(arcFT, '#f6efdf', 2.2, 2.2);

  // 三分线弧（橙色发光）
  const arc3 = [];
  for (let a = -90; a <= 90; a += 2) {
    const r = 6.75, rad = a * Math.PI / 180;
    arc3.push([Math.sin(rad) * r, Math.cos(rad) * r]);
  }
  line(arc3, '#ffb054', 3.0, 3.0, 'rgba(255,150,60,0.65)');

  // 罚球线两端标记（橙色短横）
  line([[-2.6, 3.55], [-2.45, 3.55]], '#ff8a2e', 4, 2.4);
  line([[2.45, 3.55], [2.6, 3.55]], '#ff8a2e', 4, 2.4);

  // 斜向地板反光带（漫画高光）
  c.save();
  c.globalAlpha = 0.06;
  c.fillStyle = '#fff4e0';
  c.beginPath();
  c.moveTo(VW * 0.14, CAM.horizon); c.lineTo(VW * 0.26, CAM.horizon);
  c.lineTo(VW * 0.06, VH); c.lineTo(-VW * 0.16, VH); c.closePath(); c.fill();
  c.restore();
}

function drawNet(c, D, front) {
  const hc = project(S.hoopX, HOOP_Y, 0, D);
  const kH = CAM.f / (CAM.back + D);
  const rx = HOOP_R * RIM_VISUAL * kH;
  const ry = rx * 0.30;
  const len = 0.46 * kH;
  const swing = S.netSwing;
  const sway = swing * Math.sin(S.netT * 17) * 0.16 * rx;
  const flare = 1 + 0.14 * swing;
  const shake = S.rimShake > 0 ? S.rimShake : 0;
  const ox = Math.sin(S.rimShakeT * 52) * 2.2 * shake;
  const oy = Math.abs(Math.cos(S.rimShakeT * 44)) * 2.0 * shake;
  const cx = hc.x + ox, cy = hc.y + oy;
  const N = 14;

  c.save();
  c.lineCap = 'round';
  c.lineJoin = 'round';

  for (let i = 0; i < N; i++) {
    const a0 = (i / N) * Math.PI * 2;
    const a1 = ((i + 0.5) / N) * Math.PI * 2;
    if (front && Math.sin(a0) < 0.12) continue;
    const tx = cx + Math.cos(a0) * rx;
    const ty = cy + Math.sin(a0) * ry;
    const bx = cx + Math.cos(a1) * rx * 0.58 * flare + sway;
    const by = cy + len + Math.abs(Math.cos(a1)) * 2;
    const mx = cx + Math.cos((a0 + a1) / 2) * rx * 0.84 + sway * 0.4;
    const my = cy + len * 0.52 + Math.sin((a0 + a1) / 2) * ry * 0.55;
    const trace = () => {
      c.beginPath();
      c.moveTo(tx, ty);
      c.quadraticCurveTo(mx, my, bx, by);
    };
    if (front) {
      c.strokeStyle = 'rgba(6,11,24,0.86)';
      c.lineWidth = Math.max(2.4, 0.032 * kH);
      trace(); c.stroke();
    }
    c.strokeStyle = front ? '#fff7ea' : (S.phase === 'aim' ? 'rgba(196,212,240,0.58)' : 'rgba(226,238,255,0.78)');
    c.lineWidth = Math.max(1.3, 0.017 * kH);
    trace(); c.stroke();
  }

  for (const r of [0.48, 1.0]) {
    if (front && r < 0.8) continue;
    const rr2 = rx * (1 - 0.42 * r) * flare;
    const yy = cy + len * r;
    c.strokeStyle = 'rgba(6,11,24,0.75)';
    c.lineWidth = Math.max(2.2, 0.028 * kH);
    c.beginPath();
    c.ellipse(cx + sway * r, yy, rr2, rr2 * 0.30, 0, 0, Math.PI * 2);
    c.stroke();
    c.strokeStyle = front ? '#fff7ea' : 'rgba(226,238,255,0.72)';
    c.lineWidth = Math.max(1.2, 0.015 * kH);
    c.beginPath();
    c.ellipse(cx + sway * r, yy, rr2, rr2 * 0.30, 0, 0, Math.PI * 2);
    c.stroke();
  }
  c.restore();
}

function drawRim(c, D) {
  const hc = project(S.hoopX, HOOP_Y, 0, D);
  const kH = CAM.f / (CAM.back + D);
  const rx = HOOP_R * RIM_VISUAL * kH;
  const ry = rx * 0.30;
  const shake = S.rimShake > 0 ? S.rimShake : 0;
  const ox = Math.sin(S.rimShakeT * 52) * 2.4 * shake;
  const oy = Math.abs(Math.cos(S.rimShakeT * 44)) * 2.0 * shake;

  c.save();
  c.translate(hc.x + ox, hc.y + oy);

  // 篮筐与篮板的连接件
  c.lineCap = 'round';
  c.strokeStyle = INK;
  c.lineWidth = Math.max(6, 0.06 * kH);
  c.beginPath();
  c.moveTo(0, -ry);
  c.lineTo(0, -ry - 0.15 * kH);
  c.stroke();
  c.strokeStyle = '#ff7f24';
  c.lineWidth = Math.max(3, 0.034 * kH);
  c.beginPath();
  c.moveTo(0, -ry);
  c.lineTo(0, -ry - 0.14 * kH);
  c.stroke();

  // 篮筐：墨线底 + 橙色圈
  c.shadowColor = 'rgba(255,130,60,0.85)';
  c.shadowBlur = S.phase === 'aim' ? 4 : 9;
  c.strokeStyle = INK;
  c.lineWidth = Math.max(8, 0.075 * kH);
  c.beginPath();
  c.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  c.stroke();
  c.strokeStyle = '#ff7f24';
  c.lineWidth = Math.max(4.4, 0.05 * kH);
  c.beginPath();
  c.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  c.stroke();
  c.shadowBlur = 0;

  // 金属高光
  c.strokeStyle = 'rgba(255,228,186,0.92)';
  c.lineWidth = Math.max(1.4, 0.019 * kH);
  c.beginPath();
  c.ellipse(0, 0, rx, ry, 0, Math.PI * 1.05, Math.PI * 1.9);
  c.stroke();
  c.restore();
}

function drawHoop(c, D) {
  const kBoard = CAM.f / (CAM.back + D + 0.32);
  const cx = VW / 2 + S.hoopX * kBoard;
  const boardW = 1.86 * kBoard, boardH = 1.08 * kBoard;
  const bx = cx - boardW / 2;
  const by = CAM.horizon + (CAM.eye - 3.97) * kBoard;
  const boardBottom = by + boardH;

  // ---- 吊挂式篮架：顶部承重梁 + 双吊索，把主支撑移出中央视线 ----
  const beamW = boardW * 0.94;
  const beamH = Math.max(10, 0.135 * kBoard);
  const beamX = cx - beamW / 2;
  const beamY = Math.max(2, by - beamH - 0.04 * kBoard);
  c.save();
  // 承重梁
  const bg = c.createLinearGradient(0, beamY, 0, beamY + beamH);
  bg.addColorStop(0, '#3a5a90');
  bg.addColorStop(0.45, '#172c54');
  bg.addColorStop(1, '#091227');
  rr(c, beamX, beamY, beamW, beamH, beamH * 0.35);
  c.fillStyle = bg;
  c.fill();
  c.strokeStyle = INK;
  c.lineWidth = 3;
  c.stroke();
  // 横梁两端橙色识别块（中间保持深色，不形成横条干扰）
  c.fillStyle = 'rgba(255,138,46,0.9)';
  const segW = beamW * 0.13;
  rr(c, beamX + beamW * 0.075, beamY + beamH * 0.35, segW, Math.max(2.5, beamH * 0.2), 2);
  c.fill();
  rr(c, beamX + beamW * 0.925 - segW, beamY + beamH * 0.35, segW, Math.max(2.5, beamH * 0.2), 2);
  c.fill();
  // 横梁向上延伸的两根吊杆（出画面上缘，不经过场地）
  for (const side of [-1, 1]) {
    const hx2 = cx + side * beamW * 0.26;
    c.strokeStyle = INK;
    c.lineWidth = 5;
    c.lineCap = 'round';
    c.beginPath(); c.moveTo(hx2, beamY + 1); c.lineTo(hx2 + side * 5, -10); c.stroke();
    c.strokeStyle = '#6f8fc8';
    c.lineWidth = 1.8;
    c.beginPath(); c.moveTo(hx2, beamY + 1); c.lineTo(hx2 + side * 5, -10); c.stroke();
  }
  // 双吊索：横梁下缘 → 篮板上角（在篮板后方）
  for (const side of [-1, 1]) {
    const xTop = cx + side * beamW * 0.40;
    const xBot = cx + side * boardW * 0.34;
    const yTop = beamY + beamH * 0.6;
    const yBot = by + 0.045 * kBoard;
    c.strokeStyle = INK;
    c.lineWidth = Math.max(4.4, 0.052 * kBoard);
    c.lineCap = 'round';
    c.beginPath(); c.moveTo(xTop, yTop); c.lineTo(xBot, yBot); c.stroke();
    c.strokeStyle = '#7d9bd2';
    c.lineWidth = Math.max(1.5, 0.016 * kBoard);
    c.beginPath(); c.moveTo(xTop, yTop); c.lineTo(xBot, yBot); c.stroke();
  }
  // 顶部卷扬机小盒（梁中点，增加结构可信度）
  const winW = Math.max(14, 0.30 * kBoard), winH = Math.max(9, 0.14 * kBoard);
  rr(c, cx - winW / 2, beamY - winH * 0.72, winW, winH * 0.78, 3);
  c.fillStyle = '#16294e';
  c.fill();
  c.strokeStyle = INK;
  c.lineWidth = 2.4;
  c.stroke();
  c.fillStyle = '#ffb054';
  c.beginPath(); c.arc(cx, beamY - winH * 0.33, Math.max(1.8, winH * 0.17), 0, Math.PI * 2); c.fill();
  c.restore();

  // ---- 篮板 ----
  c.save();
  rr(c, bx, by, boardW, boardH, 0.06 * kBoard);
  const bgGrad = c.createLinearGradient(bx, by, bx + boardW, by + boardH);
  bgGrad.addColorStop(0, 'rgba(150,205,255,0.28)');
  bgGrad.addColorStop(0.45, 'rgba(70,120,200,0.14)');
  bgGrad.addColorStop(1, 'rgba(20,50,110,0.24)');
  c.fillStyle = bgGrad;
  c.fill();

  // 玻璃反光斜带
  c.save();
  rr(c, bx, by, boardW, boardH, 0.06 * kBoard);
  c.clip();
  c.fillStyle = 'rgba(255,255,255,0.16)';
  c.beginPath();
  c.moveTo(bx + boardW * 0.10, by + boardH); c.lineTo(bx + boardW * 0.32, by);
  c.lineTo(bx + boardW * 0.45, by); c.lineTo(bx + boardW * 0.23, by + boardH);
  c.closePath(); c.fill();
  c.fillStyle = 'rgba(255,255,255,0.09)';
  c.beginPath();
  c.moveTo(bx + boardW * 0.62, by + boardH); c.lineTo(bx + boardW * 0.79, by);
  c.lineTo(bx + boardW * 0.85, by); c.lineTo(bx + boardW * 0.68, by + boardH);
  c.closePath(); c.fill();
  // 球馆灯光透过玻璃
  c.fillStyle = 'rgba(255,220,160,0.38)';
  for (let i = 0; i < 7; i++) {
    c.beginPath();
    c.arc(bx + boardW * (0.12 + 0.11 * i), by + boardH * (0.22 + 0.55 * ((i * 37) % 10) / 10), 1.4, 0, Math.PI * 2);
    c.fill();
  }
  c.restore();

  // 外框：墨线 + 金属亮边
  rr(c, bx, by, boardW, boardH, 0.06 * kBoard);
  c.strokeStyle = INK;
  c.lineWidth = Math.max(5, 0.06 * kBoard);
  c.stroke();
  rr(c, bx, by, boardW, boardH, 0.06 * kBoard);
  c.strokeStyle = '#e2ecff';
  c.lineWidth = Math.max(1.8, 0.018 * kBoard);
  c.stroke();

  // 内框小方框
  const sqW = 0.62 * kBoard, sqH = 0.46 * kBoard;
  const sqX = cx - sqW / 2;
  const sqY = CAM.horizon + (CAM.eye - 3.52) * kBoard;
  c.strokeStyle = INK;
  c.lineWidth = Math.max(6, 0.07 * kBoard);
  c.strokeRect(sqX, sqY, sqW, sqH);
  c.strokeStyle = '#fff6e6';
  c.lineWidth = Math.max(3, 0.04 * kBoard);
  c.strokeRect(sqX, sqY, sqW, sqH);

  // 篮板上角吊耳（遮住吊索末端）
  for (const side of [-1, 1]) {
    const lx = cx + side * boardW * 0.34;
    const ly = by + 0.045 * kBoard;
    rr(c, lx - 0.07 * kBoard, ly - 0.035 * kBoard, 0.14 * kBoard, 0.115 * kBoard, 0.03 * kBoard);
    c.fillStyle = '#ff8a2e';
    c.fill();
    c.strokeStyle = INK;
    c.lineWidth = 2.6;
    c.stroke();
    c.fillStyle = '#0b142b';
    c.beginPath();
    c.arc(lx, ly + 0.03 * kBoard, Math.max(1.6, 0.022 * kBoard), 0, Math.PI * 2);
    c.fill();
  }

  // 顶部橙色防撞条
  const padTop = by + 0.07 * kBoard;
  const tg = c.createLinearGradient(0, padTop, 0, padTop + 0.12 * kBoard);
  tg.addColorStop(0, '#ffd08a');
  tg.addColorStop(0.5, '#ff8a2e');
  tg.addColorStop(1, '#c44e12');
  rr(c, bx + 0.04 * kBoard, padTop, boardW - 0.08 * kBoard, 0.115 * kBoard, 0.03 * kBoard);
  c.fillStyle = tg;
  c.fill();
  c.strokeStyle = INK;
  c.lineWidth = 3.2;
  c.stroke();
  c.restore();

  // ---- 篮网后层 & 篮筐 ----
  drawNet(c, D, false);
  drawRim(c, D);
}

// ============================================================
// 角色（7号 · 背面 / 背侧 · 赛璐璐 + 墨线）
// ============================================================
function quadPoint(p0, p1, p2, t) {
  const u = 1 - t;
  return { x: u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x, y: u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y };
}
function quadTangent(p0, p1, p2, t) {
  const dx = 2 * (1 - t) * (p1.x - p0.x) + 2 * t * (p2.x - p1.x);
  const dy = 2 * (1 - t) * (p1.y - p0.y) + 2 * t * (p2.y - p1.y);
  const l = Math.hypot(dx, dy) || 1;
  return { x: dx / l, y: dy / l };
}

// 根据游戏状态解出角色姿势参数（导出脚本也可覆盖 S 状态后调用 drawPlayer）
function playerScale() {
  return clamp((VH - CAM.handY) / 211, 0.84, 1.06);
}
// 持球手/球的下沉量（准备与蓄力时球在胸前/额前，而不是悬在出手点；释放后回到物理出手点）
function carryY() {
  const sp = SPOTS[S.spotIdx];
  const ps = playerScale();
  let c0 = sp.hold * ps;
  if (S.phase === 'aim' && S.aim.active && S.aim.moved) {
    c0 += clamp(S.aim.len / 140, 0, 1) * sp.crouch * 0.72 * ps;
  }
  return c0;
}

function playerPose() {
  const sp = SPOTS[S.spotIdx];
  const ps = playerScale();
  const now = performance.now();
  const pose = {
    ps, r: CAM.handR,
    crouch: 0, jump: 0, twist: 0, lean: 0, armUp: 0, dip: 0,
    pump: 0, bothUp: 0, slump: 0, land: 0, step: 0,
    spread: sp.spread, watchArm: sp.watchArm, out: sp.out,
    bob: Math.sin(now / 540) * 1.3 * ps,
    flutter: Math.sin(now / 130) * 0.6 + Math.sin(now / 97 + 1.3) * 0.4,
  };
  const stance = sp.key === 'three' ? 5 : (sp.key === 'two' ? 1.5 : 0);

  if (S.phase === 'ready' || S.phase === 'done') {
    pose.crouch = stance * ps;
    pose.step = S.stepT > 0 ? Math.sin(clamp(S.stepT / 0.30, 0, 1) * Math.PI) * 6 * ps : 0;
    pose.lean = sp.key === 'three' ? 0.022 : 0;
    pose.dip = sp.hold * ps;
  } else if (S.phase === 'aim' && S.aim.active && S.aim.moved) {
    const t = clamp(S.aim.len / 140, 0, 1);
    pose.crouch = (stance + t * sp.crouch) * ps;
    pose.dip = (sp.hold + t * sp.crouch * 0.72) * ps;
    pose.twist = sp.twist * (0.55 + 0.45 * t);
    pose.lean = sp.lean * (0.5 + 0.5 * t);
  } else if (S.phase === 'fly') {
    const dur = S.followDur || 0.34;
    if (S.followT > 0) {
      const f = clamp(1 - S.followT / dur, 0, 1);
      pose.jump = Math.sin(Math.pow(f, 0.82) * Math.PI) * sp.jump * ps;
      pose.armUp = 1 - Math.pow(1 - clamp(f / 0.5, 0, 1), 2.2);
      pose.twist = sp.twist * (1 - 0.25 * f);
      pose.lean = sp.lean * (1 - f) * 0.7;
      pose.crouch = stance * ps * 0.6;
      pose.dip = (S.lastDip || 0) * Math.max(0, 1 - f / 0.14);
    } else {
      const wt = S.watchT || 0;
      const landK = sp.jump / 56;
      pose.land = Math.sin(clamp(wt / 0.30, 0, 1) * Math.PI) * (3 + 11 * landK) * ps;
      pose.armUp = sp.watchArm;
      pose.twist = sp.twist * 0.7;
      pose.lean = sp.lean * 0.32;
      pose.crouch = stance * ps * 0.7;
      pose.dip = 0;
    }
  }

  if (S.react) {
    const rt = clamp(S.react.t / S.react.dur, 0, 1);
    const pulse = Math.sin(Math.min(1, rt * 1.35) * Math.PI);
    if (S.react.type === 'buzzer') {
      pose.bothUp = Math.abs(pulse);
      pose.jump += pulse * 20 * ps;
      pose.armUp = 1;
    } else if (S.react.type === 'make') {
      pose.pump = pulse;
      pose.jump += pulse * 6 * ps;
    } else {
      pose.slump = pulse;
    }
  }
  return pose;
}

function drawPlayer(c) {
  const p = playerPose();
  const ps = p.ps, r = p.r, sp = SPOTS[S.spotIdx];
  const hx = CAM.handX, hy = CAM.handY, now = performance.now();

  const dropY = p.crouch + p.step + p.land + p.slump * 10 * ps;
  const lift = p.jump + p.bob;
  // 球衣肩线顶端（相对球出手点 hy）
  const topY = hy + 104 * ps + dropY - lift;
  const armSY = topY + 15 * ps;
  const hipY = topY + 250 * ps;
  const headY = topY - 32 * ps + p.slump * 4 * ps;
  const bottomY = VH + 170;

  // 肩关节在“转肩 + 前倾”后的世界坐标
  const shoulderWorld = side => {
    let x = hx + side * 57 * ps, y = armSY;
    if (p.twist) {
      const dx = x - hx, dy = y - armSY, cs = Math.cos(p.twist), sn = Math.sin(p.twist);
      x = hx + dx * cs - dy * sn; y = armSY + dx * sn + dy * cs;
    }
    if (p.lean) {
      const dx = x - hx, dy = y - hipY, cs = Math.cos(p.lean), sn = Math.sin(p.lean);
      x = hx + dx * cs - dy * sn; y = hipY + dx * sn + dy * cs;
    }
    return { x, y };
  };
  const SL = shoulderWorld(-1), SR = shoulderWorld(1);

  c.save();
  if (p.lean) { c.translate(hx, hipY); c.rotate(p.lean); c.translate(-hx, -hipY); }
  if (p.twist) { c.translate(hx, armSY); c.rotate(p.twist); c.translate(-hx, -armSY); }

  // ---------- 颈部 / 斜方肌（皮肤） ----------
  c.beginPath();
  c.moveTo(hx - 13 * ps, headY + 18 * ps);
  c.lineTo(hx - 15 * ps, headY + 27 * ps);
  c.lineTo(hx - 25 * ps, topY - 2 * ps);
  c.quadraticCurveTo(hx - 35 * ps, topY + 1 * ps, hx - 46 * ps, topY + 8 * ps);
  c.lineTo(hx - 34 * ps, topY + 40 * ps);
  c.lineTo(hx + 34 * ps, topY + 40 * ps);
  c.lineTo(hx + 46 * ps, topY + 8 * ps);
  c.quadraticCurveTo(hx + 35 * ps, topY + 1 * ps, hx + 25 * ps, topY - 2 * ps);
  c.lineTo(hx + 15 * ps, headY + 27 * ps);
  c.lineTo(hx + 13 * ps, headY + 18 * ps);
  c.closePath();
  const nkG = c.createLinearGradient(hx - 26 * ps, headY, hx + 30 * ps, topY + 34 * ps);
  nkG.addColorStop(0, PAL.skinHi);
  nkG.addColorStop(0.55, PAL.skin);
  nkG.addColorStop(1, PAL.skinSh);
  c.fillStyle = nkG;
  c.fill();
  c.strokeStyle = INK; c.lineWidth = 4.2 * ps; c.lineJoin = 'round'; c.stroke();
  // 后颈发际投影
  c.fillStyle = 'rgba(110,55,30,0.45)';
  c.beginPath(); c.ellipse(hx, headY + 24 * ps, 15 * ps, 7.5 * ps, 0, 0, Math.PI * 2); c.fill();
  // 斜方肌 / 肩胛肌线
  c.strokeStyle = 'rgba(90,45,25,0.55)';
  c.lineWidth = 2.2 * ps;
  c.lineCap = 'round';
  c.beginPath(); c.moveTo(hx - 32 * ps, topY + 4 * ps); c.quadraticCurveTo(hx - 21 * ps, topY + 12 * ps, hx - 11 * ps, topY + 16 * ps); c.stroke();
  c.beginPath(); c.moveTo(hx + 32 * ps, topY + 4 * ps); c.quadraticCurveTo(hx + 21 * ps, topY + 12 * ps, hx + 11 * ps, topY + 16 * ps); c.stroke();

  // ---------- 三角肌（无袖球衣袖口外的肩头） ----------
  for (const side of [-1, 1]) {
    const dx = hx + side * 59 * ps, dy = armSY + 2 * ps;
    c.beginPath();
    c.ellipse(dx, dy, 22 * ps, 24 * ps, side * 0.25, 0, Math.PI * 2);
    const dg = c.createLinearGradient(dx - 18 * ps, dy - 16 * ps, dx + 16 * ps, dy + 18 * ps);
    dg.addColorStop(0, side < 0 ? '#ffe0b8' : PAL.skinHi);
    dg.addColorStop(0.5, PAL.skin);
    dg.addColorStop(1, side < 0 ? PAL.skinSh : '#a9693f');
    c.fillStyle = dg;
    c.fill();
    c.strokeStyle = INK; c.lineWidth = 4.8 * ps; c.stroke();
    // 肩头高光与肌肉暗部
    c.save();
    c.beginPath(); c.ellipse(dx, dy, 22 * ps, 24 * ps, side * 0.25, 0, Math.PI * 2); c.clip();
    c.fillStyle = 'rgba(255,240,215,0.55)';
    c.beginPath(); c.ellipse(dx - 7 * ps, dy - 8 * ps, 10 * ps, 7 * ps, -0.5, 0, Math.PI * 2); c.fill();
    c.fillStyle = 'rgba(140,75,40,0.35)';
    c.beginPath(); c.ellipse(dx + 12 * ps, dy + 12 * ps, 17 * ps, 14 * ps, 0, 0, Math.PI * 0.9); c.fill();
    c.restore();
    // 肌肉分界线
    c.strokeStyle = 'rgba(90,45,25,0.5)';
    c.lineWidth = 2 * ps;
    c.beginPath();
    c.moveTo(dx + side * 4 * ps, dy - 4 * ps);
    c.quadraticCurveTo(dx + side * 10 * ps, dy + 2 * ps, dx + side * 7 * ps, dy + 10 * ps);
    c.stroke();
  }

  // ---------- 球衣 ----------
  const jerseyPath = () => {
    c.beginPath();
    c.moveTo(hx - 19 * ps, topY);
    c.quadraticCurveTo(hx - 34 * ps, topY - 4 * ps, hx - 46 * ps, topY + 8 * ps);
    c.quadraticCurveTo(hx - 61 * ps, topY + 22 * ps, hx - 52 * ps, topY + 50 * ps);
    c.quadraticCurveTo(hx - 62 * ps, topY + 116 * ps, hx - 68 * ps, bottomY);
    c.lineTo(hx + 68 * ps, bottomY);
    c.quadraticCurveTo(hx + 62 * ps, topY + 116 * ps, hx + 52 * ps, topY + 50 * ps);
    c.quadraticCurveTo(hx + 61 * ps, topY + 22 * ps, hx + 46 * ps, topY + 8 * ps);
    c.quadraticCurveTo(hx + 34 * ps, topY - 4 * ps, hx + 19 * ps, topY);
    c.quadraticCurveTo(hx, topY + 16 * ps, hx - 19 * ps, topY);
    c.closePath();
  };

  c.save();
  jerseyPath();
  const jg = c.createLinearGradient(hx - 68 * ps, topY, hx + 68 * ps, topY + 150 * ps);
  jg.addColorStop(0, '#2a529b');
  jg.addColorStop(0.4, '#173268');
  jg.addColorStop(1, '#091a3d');
  c.fillStyle = jg;
  c.fill();

  c.save();
  jerseyPath();
  c.clip();

  // 左侧受光块（赛璐璐）
  c.fillStyle = 'rgba(104,158,242,0.34)';
  c.beginPath();
  c.moveTo(hx - 48 * ps, topY - 2 * ps);
  c.quadraticCurveTo(hx - 38 * ps, topY + 30 * ps, hx - 44 * ps, topY + 92 * ps);
  c.lineTo(hx - 84 * ps, topY + 190 * ps);
  c.lineTo(hx - 84 * ps, topY + 2 * ps);
  c.closePath();
  c.fill();
  // 右侧深影
  c.fillStyle = 'rgba(4,10,26,0.56)';
  c.beginPath();
  c.moveTo(hx + 38 * ps, topY - 4 * ps);
  c.quadraticCurveTo(hx + 42 * ps, topY + 34 * ps, hx + 50 * ps, topY + 92 * ps);
  c.lineTo(hx + 86 * ps, topY + 190 * ps);
  c.lineTo(hx + 86 * ps, topY + 2 * ps);
  c.closePath();
  c.fill();
  // 腋下深影
  for (const side of [-1, 1]) {
    c.fillStyle = 'rgba(4,10,26,0.4)';
    c.beginPath();
    c.moveTo(hx + side * 52 * ps, topY + 48 * ps);
    c.quadraticCurveTo(hx + side * 44 * ps, topY + 62 * ps, hx + side * 36 * ps, topY + 58 * ps);
    c.quadraticCurveTo(hx + side * 44 * ps, topY + 72 * ps, hx + side * 54 * ps, topY + 80 * ps);
    c.closePath();
    c.fill();
  }

  // 橙色侧面板（带白边与暗部）
  for (const side of [-1, 1]) {
    c.beginPath();
    c.moveTo(hx + side * 50 * ps, topY + 34 * ps);
    c.quadraticCurveTo(hx + side * 57 * ps, topY + 92 * ps, hx + side * 62 * ps, topY + 220 * ps);
    c.lineTo(hx + side * 80 * ps, topY + 220 * ps);
    c.lineTo(hx + side * 74 * ps, topY + 80 * ps);
    c.quadraticCurveTo(hx + side * 66 * ps, topY + 44 * ps, hx + side * 59 * ps, topY + 24 * ps);
    c.closePath();
    c.fillStyle = side < 0 ? '#ff9338' : '#dd671c';
    c.fill();
    // 侧条内白细边
    c.strokeStyle = 'rgba(250,244,230,0.9)';
    c.lineWidth = 2.4 * ps;
    c.beginPath();
    c.moveTo(hx + side * 50 * ps, topY + 34 * ps);
    c.quadraticCurveTo(hx + side * 57 * ps, topY + 92 * ps, hx + side * 62 * ps, topY + 220 * ps);
    c.stroke();
    // 侧条暗面
    c.fillStyle = 'rgba(70,20,0,0.24)';
    c.beginPath();
    c.moveTo(hx + side * 64 * ps, topY + 120 * ps);
    c.lineTo(hx + side * 82 * ps, topY + 222 * ps);
    c.lineTo(hx + side * 70 * ps, topY + 222 * ps);
    c.closePath();
    c.fill();
  }

  // 肩部拼接线
  c.strokeStyle = 'rgba(4,10,26,0.5)';
  c.lineWidth = 2.6 * ps;
  for (const side of [-1, 1]) {
    c.beginPath();
    c.moveTo(hx + side * 47 * ps, topY + 6 * ps);
    c.quadraticCurveTo(hx + side * 26 * ps, topY + 2 * ps, hx + side * 4 * ps, topY + 10 * ps);
    c.stroke();
  }

  // 领口与袖口：橙白滚边
  const piping = (trace) => {
    c.lineCap = 'round';
    c.lineJoin = 'round';
    trace(); c.strokeStyle = INK; c.lineWidth = 12.5 * ps; c.stroke();
    trace(); c.strokeStyle = PAL.orange; c.lineWidth = 8 * ps; c.stroke();
    trace(); c.strokeStyle = '#fff1d8'; c.lineWidth = 2.2 * ps; c.stroke();
  };
  piping(() => {
    c.beginPath();
    c.moveTo(hx - 19 * ps, topY);
    c.quadraticCurveTo(hx, topY + 15 * ps, hx + 19 * ps, topY);
  });
  for (const side of [-1, 1]) {
    piping(() => {
      c.beginPath();
      c.moveTo(hx + side * 45 * ps, topY + 8 * ps);
      c.quadraticCurveTo(hx + side * 60 * ps, topY + 24 * ps, hx + side * 51 * ps, topY + 50 * ps);
    });
  }

  // 背部褶皱（深 + 浅）
  c.lineCap = 'round';
  c.strokeStyle = 'rgba(4,10,26,0.52)';
  c.lineWidth = 3.4 * ps;
  c.beginPath(); c.moveTo(hx - 44 * ps, topY + 46 * ps); c.quadraticCurveTo(hx - 34 * ps, topY + 62 * ps, hx - 20 * ps, topY + 66 * ps); c.stroke();
  c.beginPath(); c.moveTo(hx + 44 * ps, topY + 46 * ps); c.quadraticCurveTo(hx + 36 * ps, topY + 60 * ps, hx + 24 * ps, topY + 64 * ps); c.stroke();
  c.beginPath(); c.moveTo(hx - 55 * ps, topY + 96 * ps); c.quadraticCurveTo(hx - 38 * ps, topY + 104 * ps, hx - 24 * ps, topY + 100 * ps); c.stroke();
  c.beginPath(); c.moveTo(hx + 52 * ps, topY + 104 * ps); c.quadraticCurveTo(hx + 38 * ps, topY + 112 * ps, hx + 22 * ps, topY + 108 * ps); c.stroke();
  c.strokeStyle = 'rgba(160,205,255,0.3)';
  c.lineWidth = 2.6 * ps;
  c.beginPath(); c.moveTo(hx - 32 * ps, topY + 26 * ps); c.quadraticCurveTo(hx - 40 * ps, topY + 48 * ps, hx - 36 * ps, topY + 66 * ps); c.stroke();
  c.beginPath(); c.moveTo(hx + 26 * ps, topY + 28 * ps); c.lineTo(hx + 30 * ps, topY + 42 * ps); c.stroke();
  c.beginPath(); c.moveTo(hx + 14 * ps, topY + 84 * ps); c.lineTo(hx + 18 * ps, topY + 100 * ps); c.stroke();

  // 背号 7（斜体粗块字 + 墨线 + 橙色投影）
  const numY = topY + 49 * ps;
  const numF = (66 * ps).toFixed(1);
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = '900 italic ' + numF + 'px "Arial Black","Impact","Microsoft YaHei",sans-serif';
  c.fillStyle = PAL.orange;
  c.fillText('7', hx + 4 * ps, numY + 4.5 * ps);
  c.lineJoin = 'round';
  c.strokeStyle = INK;
  c.lineWidth = 5.4 * ps;
  c.strokeText('7', hx, numY);
  const ng = c.createLinearGradient(0, numY - 30 * ps, 0, numY + 30 * ps);
  ng.addColorStop(0, '#ffffff');
  ng.addColorStop(0.55, '#f5f1e6');
  ng.addColorStop(1, '#c6d2e6');
  c.fillStyle = ng;
  c.fillText('7', hx, numY);

  // 背部汗水高光点
  c.fillStyle = 'rgba(220,242,255,0.75)';
  c.beginPath(); c.ellipse(hx - 30 * ps, topY + 36 * ps, 1.8 * ps, 3.2 * ps, -0.4, 0, Math.PI * 2); c.fill();
  c.beginPath(); c.ellipse(hx + 31 * ps, topY + 70 * ps, 1.5 * ps, 2.6 * ps, 0.3, 0, Math.PI * 2); c.fill();

  c.restore(); // end clip

  // 球衣墨线轮廓
  jerseyPath();
  c.strokeStyle = INK;
  c.lineWidth = 5.2 * ps;
  c.lineJoin = 'round';
  c.stroke();
  c.restore();

  // ---------- 头部（背面 / 背侧） ----------
  c.save();
  // 耳朵
  for (const side of [-1, 1]) {
    c.beginPath();
    c.ellipse(hx + side * 27.5 * ps, headY + 4 * ps, 5.8 * ps, 9 * ps, side * 0.15, 0, Math.PI * 2);
    c.fillStyle = side < 0 ? PAL.skin : PAL.skinSh;
    c.fill();
    c.strokeStyle = INK; c.lineWidth = 3.4 * ps; c.stroke();
    c.fillStyle = 'rgba(120,60,35,0.35)';
    c.beginPath(); c.ellipse(hx + side * 28.2 * ps, headY + 5 * ps, 2.4 * ps, 4.6 * ps, side * 0.15, 0, Math.PI * 2); c.fill();
  }
  // 头型
  c.beginPath();
  c.ellipse(hx, headY, 25.5 * ps, 29 * ps, 0, 0, Math.PI * 2);
  const hg = c.createLinearGradient(hx - 24 * ps, headY - 26 * ps, hx + 28 * ps, headY + 30 * ps);
  hg.addColorStop(0, PAL.skinHi);
  hg.addColorStop(0.45, PAL.skin);
  hg.addColorStop(1, PAL.skinSh);
  c.fillStyle = hg;
  c.fill();
  c.strokeStyle = INK; c.lineWidth = 4.4 * ps; c.stroke();
  // 头部暗面
  c.save();
  c.beginPath(); c.ellipse(hx, headY, 25.5 * ps, 29 * ps, 0, 0, Math.PI * 2); c.clip();
  c.fillStyle = 'rgba(150,80,40,0.42)';
  c.beginPath(); c.ellipse(hx + 23 * ps, headY + 13 * ps, 17 * ps, 25 * ps, 0, 0, Math.PI * 2); c.fill();
  c.restore();

  // 后脑短发（顶部刺状 + 冷蓝高光）
  const hair = () => {
    c.beginPath();
    c.moveTo(hx - 24 * ps, headY + 18 * ps);
    c.quadraticCurveTo(hx - 30 * ps, headY + 2 * ps, hx - 26 * ps, headY - 10 * ps);
    c.quadraticCurveTo(hx - 29 * ps, headY - 24 * ps, hx - 20 * ps, headY - 33 * ps);
    c.lineTo(hx - 16 * ps, headY - 47 * ps);
    c.lineTo(hx - 9 * ps, headY - 37 * ps);
    c.lineTo(hx - 2 * ps, headY - 51 * ps);
    c.lineTo(hx + 4 * ps, headY - 39 * ps);
    c.lineTo(hx + 13 * ps, headY - 47 * ps);
    c.lineTo(hx + 15 * ps, headY - 35 * ps);
    c.lineTo(hx + 24 * ps, headY - 38 * ps);
    c.quadraticCurveTo(hx + 31 * ps, headY - 20 * ps, hx + 26 * ps, headY - 8 * ps);
    c.quadraticCurveTo(hx + 29 * ps, headY + 6 * ps, hx + 24 * ps, headY + 18 * ps);
    c.lineTo(hx + 16 * ps, headY + 25 * ps);
    c.lineTo(hx + 8 * ps, headY + 20 * ps);
    c.lineTo(hx, headY + 27 * ps);
    c.lineTo(hx - 8 * ps, headY + 21 * ps);
    c.lineTo(hx - 16 * ps, headY + 25 * ps);
    c.closePath();
  };
  hair();
  const hairG = c.createLinearGradient(0, headY - 50 * ps, 0, headY + 28 * ps);
  hairG.addColorStop(0, '#213866');
  hairG.addColorStop(0.45, '#0e1a39');
  hairG.addColorStop(1, '#060d20');
  c.fillStyle = hairG;
  c.fill();
  c.strokeStyle = INK; c.lineWidth = 4.4 * ps; c.lineJoin = 'round'; c.stroke();
  // 发丝高光
  c.strokeStyle = 'rgba(112,172,255,0.74)';
  c.lineWidth = 2.8 * ps;
  c.lineCap = 'round';
  c.beginPath(); c.moveTo(hx - 20 * ps, headY - 24 * ps); c.quadraticCurveTo(hx - 11 * ps, headY - 34 * ps, hx - 4 * ps, headY - 30 * ps); c.stroke();
  c.beginPath(); c.moveTo(hx - 14 * ps, headY - 40 * ps); c.lineTo(hx - 10 * ps, headY - 35 * ps); c.stroke();
  c.beginPath(); c.moveTo(hx + 7 * ps, headY - 39 * ps); c.lineTo(hx + 11 * ps, headY - 35 * ps); c.stroke();
  c.strokeStyle = 'rgba(70,110,190,0.42)';
  c.lineWidth = 2.4 * ps;
  c.beginPath(); c.moveTo(hx - 15 * ps, headY + 11 * ps); c.quadraticCurveTo(hx - 7 * ps, headY + 7 * ps, hx + 3 * ps, headY + 9 * ps); c.stroke();
  c.beginPath(); c.moveTo(hx + 10 * ps, headY + 12 * ps); c.lineTo(hx + 18 * ps, headY + 9 * ps); c.stroke();

  // 橙色发带
  c.lineCap = 'butt';
  const band = (lw, col, a0, a1) => {
    c.beginPath();
    c.ellipse(hx, headY + 3 * ps, 27.5 * ps, 25.5 * ps, 0, Math.PI * a0, Math.PI * a1);
    c.strokeStyle = col;
    c.lineWidth = lw * ps;
    c.stroke();
  };
  band(13, INK, 1.10, 1.90);
  band(8.5, PAL.orange, 1.11, 1.89);
  band(2.2, '#ffe9c8', 1.15, 1.85);

  // 发带结与飘带（左侧）
  const knotX = hx - 28.5 * ps, knotY = headY - 5 * ps;
  c.lineCap = 'round';
  for (let i = 0; i < 2; i++) {
    const len = (32 - i * 9) * ps;
    const wob = p.flutter * (8 - i * 3) * ps;
    const ex = knotX - len, ey = knotY + (9 + i * 8) * ps + wob;
    c.beginPath();
    c.moveTo(knotX, knotY - 3.6 * ps + i * 4.5 * ps);
    c.quadraticCurveTo(knotX - len * 0.45, knotY - 10 * ps + i * 5 * ps - wob * 0.6, ex, ey);
    c.quadraticCurveTo(knotX - len * 0.55, knotY + 6 * ps + i * 7 * ps - wob * 0.3, knotX, knotY + 4.5 * ps + i * 3.6 * ps);
    c.closePath();
    c.fillStyle = i ? PAL.orangeSh : PAL.orange;
    c.fill();
    c.strokeStyle = INK;
    c.lineWidth = 3 * ps;
    c.lineJoin = 'round';
    c.stroke();
  }
  c.beginPath();
  c.arc(knotX, knotY, 5.6 * ps, 0, Math.PI * 2);
  c.fillStyle = PAL.orange;
  c.fill();
  c.strokeStyle = INK; c.lineWidth = 2.8 * ps; c.stroke();

  // 汗珠高光
  c.fillStyle = 'rgba(232,246,255,0.9)';
  c.beginPath(); c.ellipse(hx - 21 * ps, headY + 7 * ps, 2.1 * ps, 3.4 * ps, -0.4, 0, Math.PI * 2); c.fill();
  c.beginPath(); c.ellipse(hx + 21 * ps, headY + 10 * ps, 1.8 * ps, 2.9 * ps, 0.3, 0, Math.PI * 2); c.fill();
  // 滑落汗珠
  const sf = (now / 1500 + 0.3) % 1;
  if (sf < 0.7) {
    const sx = hx - 25 * ps - sf * 8 * ps, sy = headY - 2 * ps + sf * 38 * ps;
    c.save();
    c.globalAlpha = (1 - sf / 0.7) * 0.9;
    c.fillStyle = 'rgba(214,242,255,0.92)';
    c.beginPath(); c.ellipse(sx, sy, 1.9 * ps, 3.4 * ps, 0, 0, Math.PI * 2); c.fill();
    c.restore();
  }
  c.restore(); // head

  c.restore(); // body transform (lean + twist)

  // ---------- 手部目标 ----------
  const bY = hy + 10 * ps + p.dip;
  let hL = { x: hx - (r + 2.6 * ps), y: bY };
  let hR = { x: hx + (r + 2.6 * ps), y: bY };
  const up = p.armUp;
  if (up > 0) {
    const e = clamp(up, 0, 1);
    // 左手（辅助手）稍外稍低、右手（投篮手）稍高：更接近真实投篮手型
    const lx2 = lerp(r + 2.6 * ps, p.spread * 1.12 * ps, e);
    const ly2 = lerp(bY - hy, -37 * ps, e);
    const rx2 = lerp(r + 2.6 * ps, p.spread * 0.88 * ps, e);
    const ry2 = lerp(bY - hy, -50 * ps, e);
    hL = { x: hx - lx2, y: hy + ly2 };
    hR = { x: hx + rx2, y: hy + ry2 };
  }
  let fistL = false, fistR = false;
  if (p.pump > 0) {
    hR = { x: SR.x + 17 * ps, y: SR.y - 22 * ps - 16 * ps * p.pump };
    hL = { x: SL.x - 14 * ps, y: SL.y + 58 * ps };
    fistL = true; fistR = true;
  }
  if (p.bothUp > 0) {
    const yy = Math.min(SL.y, SR.y) - 24 * ps - 26 * ps * p.bothUp;
    hL = { x: SL.x - 4 * ps, y: yy };
    hR = { x: SR.x + 4 * ps, y: yy };
    fistL = true; fistR = true;
  }
  if (p.slump > 0) {
    const yy = hy + 10 * ps + p.dip + p.slump * 18 * ps;
    hL = { x: hx - (r + 5 * ps), y: yy };
    hR = { x: hx + (r + 5 * ps), y: yy };
  }

  // ---------- 手臂（两段式 + IK 肘部） ----------
  function drawArm(side, S, H, fist) {
    const L1 = 63 * ps, L2 = 60 * ps;
    const dx = H.x - S.x, dy = H.y - S.y;
    const dl = Math.hypot(dx, dy) || 1;
    const ux = dx / dl, uy = dy / dl;
    const dcl = Math.min(dl, L1 + L2 - 1.5);
    const aa = (L1 * L1 - L2 * L2 + dcl * dcl) / (2 * dcl);
    const hh = Math.sqrt(Math.max(0, L1 * L1 - aa * aa));
    let px = -uy, py = ux;
    if (px * side < 0) { px = -px; py = -py; }
    const E = { x: S.x + ux * aa + px * hh, y: S.y + uy * aa + py * hh };
    const seg = (A, B) => { c.beginPath(); c.moveTo(A.x, A.y); c.lineTo(B.x, B.y); };

    c.save();
    c.lineCap = 'round';
    c.lineJoin = 'round';
    // 墨线轮廓
    seg(S, E); c.strokeStyle = INK; c.lineWidth = 30 * ps; c.stroke();
    seg(E, H); c.strokeStyle = INK; c.lineWidth = 24 * ps; c.stroke();
    // 肤色底
    const base = side < 0 ? PAL.skin : PAL.skinSh;
    seg(S, E); c.strokeStyle = base; c.lineWidth = 22.5 * ps; c.stroke();
    seg(E, H); c.strokeStyle = base; c.lineWidth = 16.5 * ps; c.stroke();
    // 受光面
    c.save();
    c.translate(-2.3 * ps, -2.7 * ps);
    seg(S, E); c.strokeStyle = side < 0 ? PAL.skinHi : PAL.skin; c.lineWidth = 9.5 * ps; c.stroke();
    seg(E, H); c.lineWidth = 6.2 * ps; c.stroke();
    c.restore();
    // 背光暗线
    c.save();
    c.translate(2.4 * ps, 2.6 * ps);
    seg(S, E); c.strokeStyle = 'rgba(120,60,35,0.34)'; c.lineWidth = 5 * ps; c.stroke();
    seg(E, H); c.lineWidth = 3.4 * ps; c.stroke();
    c.restore();
    // 肘部肌理
    c.strokeStyle = 'rgba(90,45,25,0.55)';
    c.lineWidth = 1.8 * ps;
    c.beginPath();
    c.arc(E.x, E.y, 5.5 * ps, 0.2, 1.6);
    c.stroke();

    // 手腕护腕
    const tW = 0.76;
    const wp = { x: E.x + (H.x - E.x) * tW, y: E.y + (H.y - E.y) * tW };
    const fx = H.x - E.x, fy = H.y - E.y, fl = Math.hypot(fx, fy) || 1;
    const nx = -fy / fl, ny = fx / fl;
    const bandLine = (lw, col) => {
      c.beginPath();
      c.moveTo(wp.x - nx * 8.4 * ps, wp.y - ny * 8.4 * ps);
      c.lineTo(wp.x + nx * 8.4 * ps, wp.y + ny * 8.4 * ps);
      c.strokeStyle = col;
      c.lineWidth = lw;
      c.lineCap = 'butt';
      c.stroke();
    };
    bandLine(15 * ps, INK);
    bandLine(9.5 * ps, PAL.orange);
    bandLine(2 * ps, '#ffe9c8');
    c.lineCap = 'round';

    // 手：握拳或张开贴球
    if (fist) {
      c.beginPath();
      c.arc(H.x, H.y, 9.6 * ps, 0, Math.PI * 2);
      c.fillStyle = side < 0 ? PAL.skin : PAL.skinSh;
      c.fill();
      c.strokeStyle = INK; c.lineWidth = 4 * ps; c.stroke();
      c.fillStyle = 'rgba(255,224,185,0.8)';
      c.beginPath(); c.arc(H.x - 2.8 * ps, H.y - 3 * ps, 3.4 * ps, 0, Math.PI * 2); c.fill();
      c.strokeStyle = 'rgba(90,45,25,0.6)'; c.lineWidth = 1.8 * ps;
      c.beginPath(); c.arc(H.x, H.y, 4.8 * ps, 0.2, 1.8); c.stroke();
    } else {
      const ang = Math.atan2(fy, fx);
      c.save();
      c.translate(H.x, H.y);
      c.rotate(ang);
      c.beginPath();
      c.ellipse(0, 0, 12 * ps, 9 * ps, 0, 0, Math.PI * 2);
      c.fillStyle = side < 0 ? PAL.skinHi : PAL.skin;
      c.fill();
      c.strokeStyle = INK; c.lineWidth = 3.8 * ps; c.stroke();
      c.strokeStyle = 'rgba(90,45,25,0.55)'; c.lineWidth = 1.5 * ps;
      for (const ky of [-3.4, 0, 3.4]) {
        c.beginPath(); c.moveTo(2.4 * ps, ky * ps); c.lineTo(8.2 * ps, ky * ps); c.stroke();
      }
      // 拇指
      c.beginPath();
      c.ellipse(-1.5 * ps, side * 6.8 * ps, 4.8 * ps, 3.1 * ps, side * 0.5, 0, Math.PI * 2);
      c.fillStyle = PAL.skin;
      c.fill();
      c.strokeStyle = INK; c.lineWidth = 3 * ps; c.stroke();
      c.restore();
    }
    c.restore();
  }
  drawArm(-1, SL, hL, fistL);
  drawArm(1, SR, hR, fistR);

  // 出手瞬间的漫画速度线（三分更强）
  if (S.phase === 'fly' && S.followT > 0.02 && !store.lowFx) {
    const dur = S.followDur || 0.34;
    const ff = clamp(1 - S.followT / dur, 0, 1);
    const a = Math.sin(ff * Math.PI) * (sp.key === 'three' ? 0.95 : 0.6);
    if (a > 0.06) {
      c.save();
      c.globalAlpha = a;
      c.strokeStyle = '#fff6e6';
      c.lineWidth = 2.8 * ps;
      c.lineCap = 'round';
      const lx = hx, ly = hy - 26 * ps;
      const count = sp.key === 'three' ? 10 : 6;
      for (let i = 0; i < count; i++) {
        const ang = -Math.PI * 0.5 + (i - (count - 1) / 2) * 0.2;
        const r0 = (50 + (i % 2) * 14) * ps;
        const r1 = r0 + (24 + (i % 3) * 12) * ps;
        c.beginPath();
        c.moveTo(lx + Math.cos(ang) * r0, ly + Math.sin(ang) * r0);
        c.lineTo(lx + Math.cos(ang) * r1, ly + Math.sin(ang) * r1);
        c.stroke();
      }
      c.restore();
    }
  }

  c.restore();
}

function drawBall(c, x, y, r, rot) {
  c.save();
  c.translate(x, y);
  // 墨线外圈
  c.beginPath();
  c.arc(0, 0, r + Math.max(2, r * 0.09), 0, Math.PI * 2);
  c.fillStyle = INK;
  c.fill();
  c.rotate(rot);
  // 底色
  const g = c.createRadialGradient(-r * 0.36, -r * 0.42, r * 0.06, 0, 0, r * 1.06);
  g.addColorStop(0, '#ffd890');
  g.addColorStop(0.36, '#ff9a3c');
  g.addColorStop(0.78, '#e06a1a');
  g.addColorStop(1, '#9a3d0c');
  c.beginPath();
  c.arc(0, 0, r, 0, Math.PI * 2);
  c.fillStyle = g;
  c.fill();
  // 赛璐璐暗部
  c.save();
  c.beginPath();
  c.arc(0, 0, r, 0, Math.PI * 2);
  c.clip();
  c.fillStyle = 'rgba(110,35,6,0.42)';
  c.beginPath();
  c.arc(r * 0.62, r * 0.62, r * 1.02, 0, Math.PI * 2);
  c.fill();
  c.restore();
  // 球缝
  c.strokeStyle = 'rgba(50,20,8,0.92)';
  c.lineWidth = Math.max(1.4, r * 0.10);
  c.lineCap = 'round';
  c.beginPath(); c.moveTo(-r * 0.98, 0); c.lineTo(r * 0.98, 0); c.stroke();
  c.beginPath(); c.moveTo(0, -r * 0.98); c.lineTo(0, r * 0.98); c.stroke();
  c.beginPath(); c.ellipse(-r * 0.98, 0, r * 0.64, r * 0.94, 0, -0.86, 0.86); c.stroke();
  c.beginPath(); c.ellipse(r * 0.98, 0, r * 0.64, r * 0.94, 0, Math.PI - 0.86, Math.PI + 0.86); c.stroke();
  // 高光
  c.beginPath();
  c.arc(0, 0, r * 0.66, -2.46, -1.3);
  c.strokeStyle = 'rgba(255,246,225,0.72)';
  c.lineWidth = Math.max(1.4, r * 0.13);
  c.lineCap = 'round';
  c.stroke();
  c.fillStyle = 'rgba(255,255,255,0.85)';
  c.beginPath();
  c.arc(-r * 0.42, -r * 0.44, Math.max(1.2, r * 0.10), 0, Math.PI * 2);
  c.fill();
  c.restore();
}

// 飞行渲染位置：与物理一致的阻尼+升力解析解（命中时使用微调后的 vxVis/vfVis 做轻微磁吸）
function shotPos(sh, t) {
  const eb = Math.exp(-DRAG_B * t);
  const lf = (1 - eb) / DRAG_B;
  return {
    x: sh.vxVis * lf,
    y: RELEASE_Y + ((sh.vv0 + sh.ge / DRAG_B) / DRAG_B) * (1 - eb) - (sh.ge / DRAG_B) * t,
    d: sh.D - sh.vfVis * lf,
  };
}

function bounceHeight(py, vy, t2) {
  // 重力下落后触地：按恢复系数 0.48 弹起一次（视觉物理）
  const yRaw = py + vy * t2 - 0.5 * G * t2 * t2;
  if (yRaw >= 0.08) return yRaw;
  const disc = vy * vy + 2 * G * py;
  const tf = (vy + Math.sqrt(Math.max(0, disc))) / G;
  const t2b = Math.max(0, t2 - tf);
  const vf = Math.abs(vy - G * tf) * 0.48;
  return 0.08 + Math.max(0, vf * t2b - 0.5 * G * t2b * t2b);
}

function ballState(b) {
  const sh = b.shot;
  if (b.sub === 'fly') {
    const t = b.t;
    const p = shotPos(sh, t);
    return {
      x: p.x, y: p.y, d: p.d,
      rot: 0.4 + sh.spinRate * t,
      shadow: true,
    };
  }
  if (b.sub === 'made') {
    const t2 = b.t2;
    const k = Math.min(t2 / 0.15, 1);
    const e = 1 - (1 - k) * (1 - k);
    return {
      x: sh.mx * (1 - 0.72 * e),
      y: HOOP_Y - 0.55 * t2 - 3.4 * t2 * t2,
      d: sh.md - 0.32 * e - 0.08 * t2,
      rot: sh.spinAt + 9 * t2,
      shadow: false,
    };
  }
  const t2 = b.t2;
  return {
    x: b.px + b.vx * t2,
    y: bounceHeight(b.py, b.vy, t2),
    d: b.pd + b.vd * t2,
    rot: sh.spinAt + 7 * t2,
    shadow: true,
  };
}

function drawBallLayer(c) {
  const b = S.ball;
  if (b.mode === 'hand') {
    drawBall(c, CAM.handX, CAM.handY + carryY(), CAM.handR, 0.45 + Math.sin(performance.now() / 700) * 0.06);
    return;
  }
  const sh = b.shot;
  const st = ballState(b);
  const q = project(st.x, st.y, st.d, sh.D);
  const r = 0.121 * q.k;
  // 释放初段：球从持球位置平滑升到弹道起点（不改物理）
  const dipOff = (b.sub === 'fly' && sh.dip0) ? sh.dip0 * (1 - clamp(b.t / 0.12, 0, 1)) : 0;
  q.y -= dipOff;

  // 飞行拖尾（漫画速度感）
  if (b.sub === 'fly') {
    for (let i = 4; i >= 1; i--) {
      const tt = b.t - i * 0.032;
      if (tt <= 0) continue;
      const tp = shotPos(sh, tt);
      const g = project(tp.x, tp.y, tp.d, sh.D);
      c.save();
      c.globalAlpha = 0.04 + 0.16 * (5 - i) / 4;
      c.fillStyle = sh.spot.color;
      c.beginPath();
      c.arc(g.x, g.y, r * (0.92 - i * 0.13), 0, Math.PI * 2);
      c.fill();
      c.restore();
    }
  }

  if (st.shadow) {
    const g = project(st.x, 0, st.d, sh.D);
    c.save();
    c.globalAlpha = 0.42 * clamp(1 - st.y / 6.0, 0.18, 1);
    c.fillStyle = '#050810';
    c.beginPath();
    c.ellipse(g.x, g.y, r * 1.15, r * 0.40, 0, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }
  drawBall(c, q.x, q.y, r, st.rot);
}

// ============================================================
// 瞄准预览 / 力度条 / 提示
// ============================================================
let barGeom = { x: VW - 27, top: 0, h: 0, w: 13 };

function drawAim(c) {
  const a = S.aim;
  if (S.phase !== 'aim' || !a.active || !a.moved) return;
  const D = SPOTS[S.spotIdx].dist;
  const b = ballistic(D, a.p, a.vx, S.spotIdx);
  const inGreen = !!(a.green && a.p >= a.green.lo - 0.001 && a.p <= a.green.hi + 0.001);
  S.aimInGreen = inGreen;

  // ---- 轨迹预览：只画前半段并渐隐，把焦点留给真实篮筐 ----
  const N = 13;
  const endT = b.tH > 0 ? b.tH * 0.99 : b.tCross;
  const showT = endT * 0.66;
  c.save();
  // 极淡的短引导线（仅前 36%）
  c.beginPath();
  let started = false;
  for (let i = 1; i <= N; i++) {
    const f = i / N;
    if (f > 0.36) break;
    const t = (f / 0.36) * showT * 0.55;
    const pr = posOnFlight(b, t);
    const q = project(pr.x, pr.y, pr.d, S.curD);
    if (!started) { c.moveTo(q.x, q.y); started = true; } else c.lineTo(q.x, q.y);
  }
  c.strokeStyle = inGreen ? 'rgba(126,240,164,0.28)' : 'rgba(255,255,255,0.16)';
  c.lineWidth = 1.4;
  c.lineCap = 'round';
  c.setLineDash([4, 8]);
  c.stroke();
  c.setLineDash([]);
  c.restore();

  // 渐隐圆点
  c.save();
  for (let i = 1; i <= N; i++) {
    const f = i / N;
    const t = f * showT;
    const pr = posOnFlight(b, t);
    const q = project(pr.x, pr.y, pr.d, S.curD);
    if (q.y < -30 || q.x < -20 || q.x > VW + 20) continue;
    const alpha = Math.pow(1 - f, 1.15) * (inGreen ? 0.92 : 0.8) + 0.04;
    const rad = 3.6 - 1.9 * f;
    c.globalAlpha = 1;
    c.beginPath();
    c.arc(q.x, q.y, Math.max(1.1, rad), 0, Math.PI * 2);
    c.fillStyle = inGreen ? 'rgba(190,255,214,' + alpha.toFixed(3) + ')' : 'rgba(255,255,255,' + alpha.toFixed(3) + ')';
    c.fill();
  }
  c.restore();

  // ---- 预测落点：与“移动后的篮筐位置”比较后的细环 ----
  let predHoopOff = 9;
  if (b.tH > 0) {
    const predHx = hoopXAt(S.spotIdx, S.hoopClock + b.tH);
    predHoopOff = Math.hypot(b.xH - predHx, b.dH);
  }
  if (b.tH > 0 && predHoopOff < 0.72) {
    const qh = project(b.xH, HOOP_Y, b.dH, S.curD);
    const rr2 = 0.235 * qh.k;
    c.save();
    c.globalAlpha = inGreen ? 0.68 : 0.34;
    c.strokeStyle = inGreen ? '#8cf5b0' : 'rgba(255,255,255,0.9)';
    c.lineWidth = 1.7;
    c.beginPath();
    c.ellipse(qh.x, qh.y, rr2, rr2 * 0.30, 0, 0, Math.PI * 2);
    c.stroke();
    c.restore();
  }

  // ---- 手指位置指示圈（轻量） ----
  if (a.y > a.sy + 4) {
    c.save();
    c.globalAlpha = 0.85;
    c.beginPath();
    c.arc(a.x, a.y, 17, 0, Math.PI * 2);
    c.strokeStyle = 'rgba(6,11,24,0.7)';
    c.lineWidth = 3.2;
    c.stroke();
    c.strokeStyle = 'rgba(255,243,223,0.85)';
    c.lineWidth = 1.5;
    c.stroke();
    c.beginPath();
    c.arc(a.x, a.y, 3.4, 0, Math.PI * 2);
    c.fillStyle = inGreen ? '#8cf5b0' : '#ffb054';
    c.fill();
    c.restore();
  }

  // ---- 力度条（漫画仪表盘，刻度可读） ----
  const barX = barGeom.x;
  const barTop = barGeom.top;
  const barH = barGeom.h;
  const barW = barGeom.w;
  const pToY = p => barTop + barH - (clamp(p, P_MIN, P_MAX) - P_MIN) / (P_MAX - P_MIN) * barH;
  const py = pToY(a.p);

  c.save();
  // 面板
  rr(c, barX - barW / 2 - 7, barTop - 14, barW + 14, barH + 28, 12);
  c.fillStyle = 'rgba(7,15,34,0.86)';
  c.fill();
  c.strokeStyle = INK;
  c.lineWidth = 3.2;
  c.stroke();
  rr(c, barX - barW / 2 - 7, barTop - 14, barW + 14, barH + 28, 12);
  c.strokeStyle = 'rgba(160,200,255,0.30)';
  c.lineWidth = 1.2;
  c.stroke();

  // 底槽
  rr(c, barX - barW / 2, barTop, barW, barH, barW / 2);
  c.fillStyle = '#182242';
  c.fill();
  c.strokeStyle = INK;
  c.lineWidth = 2.4;
  c.stroke();

  // 刻度
  c.strokeStyle = 'rgba(255,255,255,0.38)';
  c.lineWidth = 1.3;
  for (const p of [0.9, 1.0, 1.1]) {
    const y = pToY(p);
    c.beginPath(); c.moveTo(barX - barW / 2 - 3.5, y); c.lineTo(barX - barW / 2 - 0.5, y); c.stroke();
    c.beginPath(); c.moveTo(barX + barW / 2 + 0.5, y); c.lineTo(barX + barW / 2 + 3.5, y); c.stroke();
  }

  // 绿区（唯一高饱和发光区）
  if (a.green) {
    const y1 = pToY(a.green.hi);
    const y2 = pToY(a.green.lo);
    c.save();
    c.shadowColor = 'rgba(111,240,164,0.9)';
    c.shadowBlur = inGreen ? 10 : 6;
    const gg = c.createLinearGradient(0, y1, 0, y2);
    gg.addColorStop(0, '#b6ffce');
    gg.addColorStop(0.5, '#52e58f');
    gg.addColorStop(1, '#8ef7b4');
    rr(c, barX - barW / 2, y1, barW, Math.max(6, y2 - y1), barW / 2);
    c.fillStyle = gg;
    c.fill();
    c.restore();
  }

  // 当前力度填充（橙金 + 半调）
  const fillH = barTop + barH - py;
  if (fillH > 2) {
    c.save();
    c.beginPath();
    c.rect(barX - barW / 2, py, barW, fillH);
    c.clip();
    const fg = c.createLinearGradient(0, barTop + barH, 0, barTop);
    fg.addColorStop(0, '#e8741f');
    fg.addColorStop(0.6, '#ffab4f');
    fg.addColorStop(1, '#ffe08a');
    c.fillStyle = fg;
    c.fillRect(barX - barW / 2, py - 2, barW, fillH + 4);
    c.fillStyle = 'rgba(80,25,0,0.2)';
    for (let y = barTop + barH; y > py; y -= 6) c.fillRect(barX - barW / 2, y, barW, 2);
    c.restore();
  }

  // 滑块
  c.beginPath();
  c.arc(barX, py, 11, 0, Math.PI * 2);
  c.fillStyle = INK;
  c.fill();
  c.beginPath();
  c.arc(barX, py, 8.2, 0, Math.PI * 2);
  c.fillStyle = inGreen ? '#7ef0a4' : '#ffb054';
  c.shadowColor = inGreen ? 'rgba(111,240,164,0.9)' : 'rgba(255,150,60,0.8)';
  c.shadowBlur = 8;
  c.fill();
  c.shadowBlur = 0;
  c.beginPath();
  c.arc(barX - 2.4, py - 2.4, 2.6, 0, Math.PI * 2);
  c.fillStyle = 'rgba(255,255,255,0.85)';
  c.fill();

  // 刻度文字（360 宽设备约 11.5px CSS）
  c.font = '900 italic 12.5px "Arial Black","PingFang SC","Microsoft YaHei",sans-serif';
  c.fillStyle = '#ffb054';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText('MAX', barX, barTop - 23);
  c.fillStyle = '#b9c8e8';
  c.fillText('MIN', barX, barTop + barH + 24);

  // 竖排说明（带深色底板，木地板上也清晰）
  c.save();
  const capCY = barTop + barH / 2;
  rr(c, barX - 35.5, capCY - 68, 15.5, 136, 6);
  c.fillStyle = 'rgba(7,15,34,0.86)';
  c.fill();
  c.strokeStyle = INK;
  c.lineWidth = 2.6;
  c.stroke();
  rr(c, barX - 35.5, capCY - 68, 15.5, 136, 6);
  c.strokeStyle = 'rgba(160,200,255,0.30)';
  c.lineWidth = 1.1;
  c.stroke();
  c.restore();
  c.save();
  c.translate(barX - 27.8, capCY);
  c.rotate(-Math.PI / 2);
  c.font = '800 13.5px "PingFang SC","Microsoft YaHei",sans-serif';
  c.fillStyle = 'rgba(255,238,208,0.92)';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText('力度 · 绿区最佳', 0, 0);
  c.restore();
  c.restore();

  // ---- 底部状态提示 ----
  if (inGreen) {
    drawPill(c, '正是手感区 · 松手投篮', VW / 2, VH * 0.935, 0.98, 'rgba(126,240,164,0.95)');
  } else if (!a.green) {
    drawPill(c, '横向调整 · 等篮筐进入射程', VW / 2, VH * 0.935, 0.95, 'rgba(255,170,90,0.95)');
  } else {
    drawPill(c, '对准篮筐落点 · 力度条进绿区', VW / 2, VH * 0.935, 0.92, 'rgba(255,255,255,0.35)');
  }
}

function drawHint(c) {
  if (S.mode !== 'playing' || S.phase !== 'ready' || S.hintT <= 0) return;
  const fade = Math.min(1, S.hintT / 0.8);
  const hx = CAM.handX + 74, hy = CAM.handY - 6;
  const cyc = store.lowFx ? 0.45 : (performance.now() % 2200) / 2200;
  const pull = cyc < 0.55 ? (cyc / 0.55) : 1 - (cyc - 0.55) / 0.45;
  const eased = pull * pull * (3 - 2 * pull);
  const dy = 86 * eased;

  c.save();
  c.globalAlpha = fade * 0.85;
  // 虚线下拉线
  c.strokeStyle = 'rgba(255,255,255,0.55)';
  c.lineWidth = 2.5;
  c.setLineDash([5, 6]);
  c.beginPath();
  c.moveTo(hx, hy);
  c.lineTo(hx, hy + 8 + dy);
  c.stroke();
  c.setLineDash([]);
  // 提示手指
  const gy = hy + 14 + dy;
  c.beginPath();
  c.arc(hx, gy, 16, 0, Math.PI * 2);
  c.fillStyle = 'rgba(255,255,255,0.20)';
  c.fill();
  c.lineWidth = 2.5;
  c.strokeStyle = 'rgba(255,255,255,0.85)';
  c.stroke();
  // 向下箭头
  c.beginPath();
  c.moveTo(hx - 33, gy - 6);
  c.lineTo(hx - 33, gy + 10);
  c.lineTo(hx - 39, gy + 4);
  c.moveTo(hx - 33, gy + 10);
  c.lineTo(hx - 27, gy + 4);
  c.stroke();
  c.restore();

  drawPill(c, '按住屏幕向下拉 · 松手投篮', VW / 2, VH * 0.935, fade * 0.95, 'rgba(255,255,255,0.22)');
}

// ============================================================
// 粒子 / 冲击圈 / 速度线 / 飘字
// ============================================================
function setFlash(v) {
  if (!store.lowFx) S.flash = Math.max(S.flash, v);
}

function spawnSparkBurst(hc, n, palette, opts) {
  if (store.lowFx) n = Math.min(n, 4);
  const o = opts || {};
  const spreadX = o.spreadX || 30, spreadY = o.spreadY || 6;
  const spMin = o.spMin || 46, spMax = o.spMax || 140;
  const grav = o.grav == null ? 420 : o.grav;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = spMin + Math.random() * (spMax - spMin);
    S.sparks.push({
      x: hc.x + (Math.random() - 0.5) * spreadX,
      y: hc.y + (Math.random() - 0.5) * spreadY,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp * (o.vyScale || 0.75) - (o.up || 0),
      t: 0, life: (o.life || 0.3) + Math.random() * (o.lifeVar == null ? 0.2 : o.lifeVar),
      r: (o.rMin || 1.3) + Math.random() * (o.rVar || 1.7),
      color: palette[Math.floor(Math.random() * palette.length)],
      grav,
      shape: o.shape || 'dot',
      rot: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 10,
    });
  }
}

function spawnRing(hc, k, opt) {
  if (store.lowFx) {
    const w0 = opt.w || 4;
    opt = Object.assign({}, opt, { w: Math.min(w0, 2.2), alpha: (opt.alpha == null ? 1 : opt.alpha) * 0.5 });
  }
  S.rings.push({
    x: hc.x, y: hc.y, k: k || 1,
    t: 0, delay: opt.delay || 0, life: opt.life || 0.45,
    from: opt.from, to: opt.to,
    color: opt.color || '#ffd166',
    w: opt.w || 4,
    alpha: opt.alpha == null ? 1 : opt.alpha,
    kind: 'ring',
  });
}

function spawnRays(x, y, n, opt) {
  if (store.lowFx) return;
  const angles = [];
  for (let i = 0; i < n; i++) angles.push((i / n) * Math.PI * 2 + (Math.random() - 0.5) * 0.22);
  S.rings.push({
    x, y, k: opt.k || 1, t: 0, delay: opt.delay || 0, life: opt.life || 0.5,
    from: opt.from || 30, to: opt.to || 150,
    color: opt.color || '#ffe08a', w: opt.w || 4,
    alpha: opt.alpha == null ? 1 : opt.alpha,
    kind: 'rays', angles,
  });
}

// 时间归零瞬间：蜂鸣 + 冲击圈 + 压哨标记
function onTimeUp() {
  if (S.buzzerPlayed) return;
  S.buzzerPlayed = true;
  S.timeUpFx = 1;
  Sfx.buzzer();
  if (S.phase === 'fly' && S.ball.shot && S.ball.sub === 'fly') S.buzzerShot = true;
  const hc = project(S.hoopX, HOOP_Y, 0, S.curD);
  const k = CAM.f / (CAM.back + S.curD);
  setFlash(0.18);
  spawnRing(hc, k, { from: 0.4, to: 2.4, life: 0.42, color: 'rgba(255,110,70,0.95)', w: store.lowFx ? 2.4 : 5 });
  spawnRays(VW / 2, VH * 0.42, 16, { from: VH * 0.28, to: VH * 0.62, life: 0.48, color: '#ff8a4c', w: 3.6, alpha: 0.68 });
}

function drawRings(c) {
  for (const r of S.rings) {
    if (r.delay > 0) continue;
    const f = clamp(r.t / r.life, 0, 1);
    const e = 1 - Math.pow(1 - f, 3);
    const a = (1 - f * f) * r.alpha;
    c.save();
    c.globalAlpha = Math.max(0, a);
    if (r.kind === 'rays') {
      c.strokeStyle = r.color;
      c.lineCap = 'round';
      const r0 = lerp(r.from, r.to * 0.35, e);
      const r1 = lerp(r.from, r.to, e);
      for (const ang of r.angles) {
        const x0 = r.x + Math.cos(ang) * r0;
        const y0 = r.y + Math.sin(ang) * r0 * 0.72;
        const x1 = r.x + Math.cos(ang) * r1;
        const y1 = r.y + Math.sin(ang) * r1 * 0.72;
        c.lineWidth = r.w * (1 - f * 0.7);
        c.beginPath();
        c.moveTo(x0, y0);
        c.lineTo(x1, y1);
        c.stroke();
      }
    } else {
      const rm = lerp(r.from, r.to, e);
      const rx = rm * r.k;
      const ry = rx * 0.30;
      c.shadowColor = r.color;
      c.shadowBlur = 12;
      c.strokeStyle = r.color;
      c.lineWidth = r.w * (1 - f * 0.65);
      c.beginPath();
      c.ellipse(r.x, r.y, rx, ry, 0, 0, Math.PI * 2);
      c.stroke();
    }
    c.restore();
  }
}

function drawSparks(c) {
  for (const s of S.sparks) {
    const f = clamp(s.t / s.life, 0, 1);
    c.save();
    c.globalAlpha = (1 - f) * 0.95;
    c.translate(s.x, s.y);
    c.fillStyle = s.color;
    c.shadowColor = s.color;
    c.shadowBlur = 6;
    if (s.shape === 'star') {
      c.rotate(s.rot + s.t * s.spin);
      const rr2 = s.r * (1.7 - f * 0.6);
      c.beginPath();
      for (let i = 0; i < 4; i++) {
        const a1 = (i * Math.PI) / 2;
        const a2 = a1 + Math.PI / 4;
        c.lineTo(Math.cos(a1) * rr2, Math.sin(a1) * rr2);
        c.lineTo(Math.cos(a2) * rr2 * 0.36, Math.sin(a2) * rr2 * 0.36);
      }
      c.closePath();
      c.fill();
    } else {
      c.beginPath();
      c.arc(0, 0, s.r * (1 - 0.5 * f), 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
  }
}

// 低时间 / 超时边缘速度线
function drawDangerLines(c) {
  if (store.lowFx || S.mode !== 'playing') return;
  const t = S.time;
  if (t > 10) return;
  const k = 1 - clamp(t / 10, 0, 1);
  const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 150);
  const a = (0.10 + 0.24 * k) * (0.6 + 0.4 * pulse) + S.timeUpFx * 0.25;
  const cx = VW / 2, cy = VH * 0.46;
  c.save();
  c.globalAlpha = clamp(a, 0, 0.85);
  c.strokeStyle = t <= 5 ? '#ff5a3c' : '#ff9a5c';
  c.lineCap = 'round';
  const N = 22;
  for (let i = 0; i < N; i++) {
    const ang = (i / N) * Math.PI * 2 + 0.13;
    const r0 = VH * (0.44 + 0.05 * ((i * 7) % 5) / 4);
    const r1 = VH * 0.66;
    const cos = Math.cos(ang), sin = Math.sin(ang);
    c.lineWidth = 2 + 4 * k * ((i % 3) / 2);
    c.beginPath();
    c.moveTo(cx + cos * r0, cy + sin * r0 * 1.05);
    c.lineTo(cx + cos * r1, cy + sin * r1 * 1.05);
    c.stroke();
  }
  c.restore();
}

function drawFlash(c) {
  if (store.lowFx || S.flash <= 0.01) return;
  const hc = project(S.hoopX, HOOP_Y, 0, S.curD);
  const a = clamp(S.flash, 0, 1);
  c.save();
  c.globalAlpha = a * 0.85;
  const g = c.createRadialGradient(hc.x, hc.y, 4, hc.x, hc.y, VH * 0.52);
  g.addColorStop(0, 'rgba(255,250,230,0.95)');
  g.addColorStop(0.28, 'rgba(255,214,140,0.55)');
  g.addColorStop(1, 'rgba(255,170,80,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, VW, VH);
  c.restore();
}

function pushPop(p) {
  S.pops.push({
    text: p.text, sub: p.sub || '', x: p.x, y: p.y, color: p.color || '#fff',
    dur: p.dur || 0.9, size: p.size || 32, t: 0, delay: p.delay || 0,
    burst: p.burst !== false && (p.size || 32) >= 32 && !store.lowFx,
  });
}

function drawPops(c) {
  for (const p of S.pops) {
    if (p.delay > 0) continue;
    const f = clamp(p.t / p.dur, 0, 1);
    const e = 1 - Math.pow(1 - f, 3);
    const y = p.y - 54 * e;
    const alpha = f < 0.72 ? 1 : Math.max(0, 1 - (f - 0.72) / 0.28);
    const sc = f < 0.14 ? 0.62 + (f / 0.14) * 0.38 : 1;

    c.save();
    c.globalAlpha = alpha;
    c.translate(p.x, y);

    // 漫画爆发线底
    if (p.burst) {
      const grow = 0.62 + 0.38 * e;
      c.save();
      c.translate(0, 4);
      c.rotate(-0.12 + Math.sin(p.t * 9) * 0.03);
      c.scale(grow, grow * 0.72);
      c.fillStyle = p.color;
      c.globalAlpha = alpha * 0.3;
      const spikes = 14;
      c.beginPath();
      for (let i = 0; i < spikes; i++) {
        const a0 = (i / spikes) * Math.PI * 2;
        const a1 = a0 + Math.PI / spikes;
        const rOut = p.size * 1.5 + (i % 2) * 0.28 * p.size;
        const rIn = p.size * 0.86;
        c.lineTo(Math.cos(a0) * rOut, Math.sin(a0) * rOut * 0.72);
        c.lineTo(Math.cos(a1) * rIn, Math.sin(a1) * rIn * 0.72);
      }
      c.closePath();
      c.fill();
      c.restore();
    }

    c.scale(sc, sc);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = 'italic 900 ' + p.size + 'px "Arial Black","PingFang SC","Microsoft YaHei",sans-serif';
    c.lineJoin = 'round';
    const lw = Math.max(4.5, p.size * 0.18);
    c.strokeStyle = 'rgba(4,8,18,0.92)';
    c.lineWidth = lw + 2;
    c.strokeText(p.text, 0, 0);
    c.fillStyle = p.color;
    c.fillText(p.text, 0, 0);
    if (p.size >= 36) {
      c.strokeStyle = 'rgba(255,255,255,0.55)';
      c.lineWidth = Math.max(1.4, p.size * 0.028);
      c.beginPath();
      c.moveTo(-p.size * 0.62, -p.size * 0.34);
      c.lineTo(p.size * 0.42, -p.size * 0.40);
      c.stroke();
    }

    if (p.sub) {
      const ss = Math.max(11.5, p.size * 0.34);
      c.font = '800 ' + ss + 'px "PingFang SC","Microsoft YaHei",sans-serif';
      c.lineWidth = 4.6;
      c.strokeStyle = 'rgba(4,8,18,0.88)';
      const sy = p.size * 0.68;
      c.strokeText(p.sub, 0, sy);
      c.fillStyle = 'rgba(255,247,234,0.97)';
      c.fillText(p.sub, 0, sy);
    }
    c.restore();
  }
}

// ============================================================
// 游戏流程
// ============================================================
function startGame() {
  Sfx.unlock();
  S.mode = 'playing';
  S.phase = 'ready';
  S.time = GAME_TIME;
  S.score = 0;
  S.streak = 0;
  S.maxStreak = 0;
  S.spotIdx = 0;
  S.targetD = SPOTS[0].dist;
  S.curD = SPOTS[0].dist;
  S.attempts = [0, 0, 0];
  S.makes = [0, 0, 0];
  S.ball = { mode: 'hand', sub: '', t: 0, t2: 0, shot: null };
  S.aim = { active: false, id: null, sx: 0, sy: 0, x: 0, y: 0, len: 0, dx: 0, p: P_MIN, vx: 0, green: null, moved: false };
  S.pops.length = 0;
  S.sparks.length = 0;
  S.rings.length = 0;
  S.shake = 0;
  S.netSwing = 0;
  S.react = null;
  S.rimShake = 0;
  S.rimShakeT = 0;
  S.flash = 0;
  S.buzzerShot = false;
  S.buzzerPlayed = false;
  S.timeUpFx = 0;
  S.aimInGreen = false;
  S.stepT = 0;
  S.watchT = 0;
  S.followDur = 0.34;
  S.lastDip = 0;
  S.hoopClock = 0;
  S.hoopX = 0;
  S.hintT = store.career.s > 0 ? 4.5 : 6.5;
  S.followT = 0;
  S.lastSec = 6;

  el.start.classList.add('hidden');
  el.end.classList.add('hidden');
  lastTimeText = '';
  updateSpotChip();
  updateHUD(false);
  updateTimeHUD();
  syncMuteUI();
  // 首次开局提示闪电按钮含义（只提示一次）
  let tipSeen = true;
  try { tipSeen = localStorage.getItem('bbshot_fxtip') === '1'; } catch (e) { tipSeen = false; }
  if (!tipSeen) {
    showFxTip(4800);
    try { localStorage.setItem('bbshot_fxtip', '1'); } catch (e) {}
  }
}

function goHome() {
  S.mode = 'start';
  S.phase = 'ready';
  S.time = GAME_TIME;
  S.score = 0;
  S.streak = 0;
  S.maxStreak = 0;
  S.spotIdx = 0;
  S.targetD = SPOTS[0].dist;
  S.curD = SPOTS[0].dist;
  S.attempts = [0, 0, 0];
  S.makes = [0, 0, 0];
  S.ball = { mode: 'hand', sub: '', t: 0, t2: 0, shot: null };
  S.aim.active = false;
  S.pops.length = 0;
  S.sparks.length = 0;
  S.rings.length = 0;
  S.react = null;
  S.rimShake = 0;
  S.flash = 0;
  S.buzzerShot = false;
  S.buzzerPlayed = false;
  S.timeUpFx = 0;
  S.stepT = 0;
  S.watchT = 0;
  S.followDur = 0.34;
  S.lastDip = 0;
  S.hoopClock = 0;
  S.hoopX = 0;
  S.hintT = 0;
  hideFxTip();
  el.end.classList.add('hidden');
  el.start.classList.remove('hidden');
  el.bestStart.textContent = String(store.best);
  renderCareerLine();
  updateSpotChip();
  updateHUD(false);
  updateTimeHUD();
}

function nextSpot() {
  S.spotIdx = (S.spotIdx + 1) % SPOTS.length;
  S.targetD = SPOTS[S.spotIdx].dist;
  // 新一球：篮筐运动重新从中心出发，按新点位幅度/周期摆动
  S.hoopClock = 0;
  S.hoopX = 0;
  updateSpotChip();
}

function finishAttempt() {
  S.ball = { mode: 'hand', sub: '', t: 0, t2: 0, shot: null };
  S.react = null;
  // 清掉上一球的重特效，避免残留干扰下一球瞄准
  S.rings.length = 0;
  S.sparks.length = 0;
  S.flash = 0;
  S.rimShake = 0;
  S.followT = 0;
  S.watchT = 0;
  for (const p of S.pops) {
    if (p.delay > 0) p.delay = Math.min(p.delay, 0.04);
    if (p.t < p.dur - 0.2) p.t = p.dur - 0.2;
  }
  if (S.mode !== 'playing') return;
  if (S.time <= 0) { endGame(); return; }
  nextSpot();
  S.stepT = 0.30;
  S.phase = 'ready';
}

function resolveCross(b) {
  const sh = b.shot;
  sh.spinAt = sh.spinRate * sh.tH;

  if (sh.result === 'make') {
    b.sub = 'made';
    b.t2 = 0;
    onMake(sh);
  } else if (sh.result === 'rim') {
    b.sub = 'rimOut';
    b.t2 = 0;
    b.px = sh.xH; b.py = HOOP_Y; b.pd = sh.dH;
    // 弹性碰撞：沿撞击点相对筐心的水平法线反弹，恢复系数 0.55
    const dx = sh.xH - sh.crossHx;
    const dd = sh.dH;
    const len = Math.hypot(dx, dd) || 1e-4;
    const nx = dx / len, nf = -dd / len;      // nf 为前向方向分量
    const vxH = sh.vxH || 0, vfH = sh.vfH || 0;
    const vn = vxH * nx + vfH * nf;
    const e = 0.55;
    const rvx = vxH - (1 + e) * vn * nx;
    const rvf = vfH - (1 + e) * vn * nf;
    b.vx = clamp(rvx * 0.9 + (Math.random() - 0.5) * 0.25, -2.6, 2.6);
    b.vd = clamp(-rvf * 0.85 + 0.35, 0.2, 3.2);   // 向回弹（d 增大）
    b.vy = Math.max(1.8, Math.abs(sh.vyH || -3) * 0.35 + 1.1 + Math.random() * 0.4);
    onMiss(sh, 'rim');
  } else {
    b.sub = 'airOut';
    b.t2 = 0;
    b.px = sh.xH; b.py = HOOP_Y; b.pd = sh.dH;
    b.vx = sh.vxH || 0;
    b.vy = sh.vyH || -3;
    b.vd = -(sh.vfH || 2);
    onMiss(sh, 'air');
  }
}

function updateBall(dt) {
  const b = S.ball;
  if (b.mode === 'hand') return;
  const sh = b.shot;

  if (b.sub === 'fly') {
    b.t += dt;
    if (sh.tH === 0) {
      // 力度太小，弧线到不了篮筐高度：落地即结束
      const pp = shotPos(sh, b.t);
      if (pp.y <= 0.04 || b.t > 2.2) {
        onMiss(sh, 'air');
        finishAttempt();
      }
      return;
    }
    if (b.t >= sh.tH) resolveCross(b);
  } else {
    b.t2 += dt;
    if (b.sub === 'made') {
      if (b.t2 >= 0.76) finishAttempt();
    } else {
      const limit = b.sub === 'rimOut' ? 1.05 : 1.25;
      const y = b.py + b.vy * b.t2 - 0.5 * G * b.t2 * b.t2;
      if (b.t2 >= limit || y <= 0.03) finishAttempt();
    }
  }
}

function onMake(sh) {
  S.streak++;
  S.maxStreak = Math.max(S.maxStreak, S.streak);
  S.attempts[sh.spotIndex]++;
  S.makes[sh.spotIndex]++;

  const comboBonus = Math.min(S.streak - 1, 3);
  const gained = sh.spot.points + comboBonus;
  S.score += gained;
  S.time = Math.min(RARITY_TIME_CAP, S.time + sh.spot.bonus);

  const buzzer = S.buzzerShot;
  S.netSwing = 1;
  S.netT = 0;
  S.followDur = sh.spot.follow;
  S.followT = S.followDur;
  S.watchT = 0;
  S.shake = store.lowFx ? 0 : (sh.spot.points === 3 ? 6 : 2.5) + (buzzer ? 4 : 0);
  setFlash((sh.spot.points === 3 ? 0.30 : 0.16) + (buzzer ? 0.18 : 0));
  S.react = { type: buzzer ? 'buzzer' : 'make', t: 0, dur: buzzer ? 1.0 : 0.72 };

  const swish = sh.offset <= 0.155;
  const hc = project(S.hoopX, HOOP_Y, 0, sh.D);
  const k = CAM.f / (CAM.back + sh.D);
  const parts = [swish ? '空心入网' : '擦框入网'];
  if (buzzer) parts.push('压哨命中续命');
  if (S.streak >= 2) parts.push('连击 ×' + S.streak);
  pushPop({ text: '+' + gained, sub: parts.join(' · '), x: hc.x, y: hc.y - 34, color: sh.spot.color, dur: 0.84, size: 40 });

  // 金色穿网冲击圈 + 星芒（收短时长，压哨保留更强反馈）
  const golds = ['#ffe08a', '#ffc24d', '#fff3c4'];
  spawnRing(hc, k, { from: 0.22, to: 1.65, life: 0.28, color: '#ffe08a', w: 4.6 });
  if (!buzzer && !store.lowFx) spawnRing(hc, k, { from: 0.3, to: 2.15, life: 0.34, delay: 0.04, color: '#ffb84d', w: 2.6, alpha: 0.7 });
  if ((sh.spot.points === 3 || buzzer) && !store.lowFx) {
    spawnRing(hc, k, { from: 0.45, to: buzzer ? 3.2 : 2.6, life: buzzer ? 0.5 : 0.36, delay: 0.02, color: sh.spot.color, w: 3.2, alpha: 0.7 });
    spawnRays(hc.x, hc.y, buzzer ? 12 : 9, { k, from: 14, to: buzzer ? 120 : 92, life: buzzer ? 0.48 : 0.32, color: sh.spot.color, w: 3.2, alpha: 0.7 });
  }
  spawnSparkBurst(hc, 6 + sh.spot.points * 2, golds, { spreadX: 24, spreadY: 6, spMin: 32, spMax: 108, life: 0.24, grav: 240, shape: 'star', up: 18, rMin: 1.5, rVar: 1.6 });

  Sfx.swish();
  Sfx.score(gained, S.streak);
  if (sh.spot.points === 3 || buzzer) Sfx.gong();
  Sfx.cheer();
  showTimeBonus('+' + sh.spot.bonus + 's');
  updateHUD(true);
}

function missReason(sh) {
  if (sh.tH === 0) return { rim: '差一点', air: '力度太小了' };
  const lat = Math.abs(sh.xH), dep = Math.abs(sh.dH);
  if (lat >= dep * 0.85) {
    const d = sh.xH > 0 ? '偏右' : '偏左';
    return { rim: '差一点 · ' + d, air: d + '了一点' };
  }
  return sh.dH > 0
    ? { rim: '差一点 · 太短', air: '力度不够（太短）' }
    : { rim: '差一点 · 太长', air: '力度太大（太长）' };
}

function onMiss(sh, type) {
  S.streak = 0;
  S.attempts[sh.spotIndex]++;
  S.followDur = sh.spot.follow;
  S.followT = S.followDur;
  S.watchT = 0;
  S.react = { type: 'miss', t: 0, dur: 0.6 };
  const hc = project(S.hoopX, HOOP_Y, 0, sh.D);
  const k = CAM.f / (CAM.back + sh.D);
  const reason = missReason(sh);
  if (type === 'rim') {
    S.shake = store.lowFx ? 0 : 2.2;
    S.netSwing = 0.25;
    S.netT = 0;
    S.rimShake = 1;
    S.rimShakeT = 0;
    setFlash(0.08);
    // 冷白火花 + 冷白冲击圈
    spawnSparkBurst(hc, 9, ['#ffffff', '#eaf4ff', '#9fd4ff'], { spreadX: 30, spreadY: 6, spMin: 44, spMax: 122, life: 0.22, grav: 430, shape: 'dot', up: 16, rMin: 1.1, rVar: 1.4 });
    spawnRing(hc, k, { from: 0.3, to: 1.0, life: 0.22, color: '#eaf4ff', w: 2.6, alpha: 0.85 });
    pushPop({ text: '打铁', sub: reason.rim, x: hc.x, y: hc.y - 24, color: '#ffd7c8', dur: 0.7, size: 25, burst: false });
    Sfx.clank();
  } else {
    pushPop({ text: '没进', sub: reason.air, x: hc.x, y: hc.y - 18, color: '#c9d8f2', dur: 0.68, size: 23, burst: false });
    Sfx.air();
  }
  updateHUD(false);
}

function endGame() {
  if (S.mode === 'over') return;
  S.mode = 'over';
  S.phase = 'done';
  S.aim.active = false;
  S.aim.id = null;
  S.react = null;
  if (!S.buzzerPlayed) Sfx.buzzer();
  el.danger.classList.remove('on');

  const isNew = S.score > store.best;
  if (isNew) {
    store.best = S.score;
    try { localStorage.setItem('bbshot_best', String(store.best)); } catch (e) {}
  }

  // 记录生涯统计（自测参数不记入）
  if (!(Q && Q.has('demo'))) {
    const c = store.career;
    c.g++;
    for (let i = 0; i < 3; i++) {
      c.per[i][0] += S.attempts[i];
      c.per[i][1] += S.makes[i];
    }
    c.s += S.attempts[0] + S.attempts[1] + S.attempts[2];
    c.m += S.makes[0] + S.makes[1] + S.makes[2];
    c.bs = Math.max(c.bs, S.maxStreak);
    try { localStorage.setItem('bbshot_career', JSON.stringify(c)); } catch (e) {}
  }

  el.finalScore.textContent = String(S.score);
  el.newBest.classList.toggle('hidden', !(isNew && S.score > 0));
  el.bestEnd.textContent = String(store.best);
  syncMuteUI();

  let html = '<div class="bd-row bd-head"><span class="bd-name">投篮点</span><span>命中 / 出手</span><span>命中率</span></div>';
  SPOTS.forEach((sp, i) => {
    const a = S.attempts[i], m = S.makes[i];
    html += '<div class="bd-row"><span class="bd-name" style="color:' + sp.color + '"><i class="dot" style="background:' + sp.color + '"></i>' + sp.short + '</span><span>' + m + ' / ' + a + '</span><span>' + (a ? Math.round(m / a * 100) : 0) + '%</span></div>';
  });
  html += '<div class="bd-row bd-foot"><span class="bd-name">最高连击</span><span>×' + S.maxStreak + '</span><span></span></div>';
  el.breakdown.innerHTML = html;
  renderCareerLine();
  el.end.classList.remove('hidden');
}

function renderCareerLine() {
  const c = store.career;
  if (!c.s) { el.careerLine.innerHTML = ''; return; }
  const rate = Math.round(c.m / c.s * 100);
  el.careerLine.innerHTML = '生涯 ' + c.g + ' 局 · 出手 ' + c.s + ' 次 · 命中率 <b>' + rate + '%</b> · 最高连击 <b>×' + c.bs + '</b>';
}

// ============================================================
// HUD 更新
// ============================================================
let lastTimeText = '';
function updateHUD(bump) {
  el.score.textContent = String(S.score);
  el.streak.textContent = String(S.streak);
  el.streak.classList.toggle('hot', S.streak >= 2);
  if (bump) {
    el.score.classList.remove('bump');
    void el.score.offsetWidth;
    el.score.classList.add('bump');
  }
}

function updateTimeHUD() {
  const t = Math.max(0, S.time);
  const txt = t >= 10 ? String(Math.ceil(t)) : t.toFixed(1);
  if (txt !== lastTimeText) {
    lastTimeText = txt;
    el.time.textContent = txt;
  }
  const pct = clamp(t / GAME_TIME * 100, 0, 100);
  el.timeFill.style.width = pct.toFixed(1) + '%';
  el.timeFill.dataset.lv = t <= 10 ? 'danger' : (t <= 20 ? 'warn' : '');
  el.time.classList.toggle('low', t <= 10);
  el.danger.classList.toggle('on', S.mode === 'playing' && t <= 10 && t > 0);
}

function updateSpotChip() {
  const sp = SPOTS[S.spotIdx];
  const nx = SPOTS[(S.spotIdx + 1) % SPOTS.length];
  el.spotName.textContent = sp.name + ' · ' + sp.points + ' 分';
  el.spotNext.textContent = '下一球 ' + nx.short;
  el.spotDot.style.background = sp.color;
  el.spotDot.style.boxShadow = '0 0 10px ' + sp.color;
  el.chip.style.setProperty('--spot', sp.color);
}

function showTimeBonus(text) {
  el.timeBonus.textContent = text;
  el.timeBonus.classList.remove('show');
  void el.timeBonus.offsetWidth;
  el.timeBonus.classList.add('show');
}

// ============================================================
// 输入
// ============================================================
function toVirtual(e) {
  const r = canvas.getBoundingClientRect();
  return {
    x: (e.clientX - r.left) / r.width * VW,
    y: (e.clientY - r.top) / r.width * VW,
  };
}

function computeAim() {
  const a = S.aim;
  const dx = a.x - a.sx;
  const dy = a.y - a.sy;
  const len = Math.hypot(dx, dy);
  a.dx = dx;
  a.len = len;
  a.moved = len > 9 || dy > 7;
  a.p = clamp(P_MIN + P_SLOPE * len, P_MIN, P_MAX);
  a.vx = clamp(-(dx / PULL_SIDE) * LATERAL_SPAN, -LATERAL_SPAN, LATERAL_SPAN);
  const sp = SPOTS[S.spotIdx];
  a.green = greenRange(sp.dist, a.vx, S.spotIdx, S.hoopClock);
}

function cancelAim() {
  const a = S.aim;
  a.active = false;
  a.id = null;
  a.moved = false;
  if (S.phase === 'aim') S.phase = 'ready';
}

function onDown(e) {
  if (S.mode !== 'playing') return;
  if (e.target && e.target.closest && e.target.closest('button')) return;
  if (!e.isPrimary) return;
  // 球已出结果（穿网/打铁/落地中）：允许提前开始下一球，不等回弹动画放完
  if (S.phase === 'fly' && S.ball.shot && S.ball.sub !== 'fly') {
    e.preventDefault();
    finishAttempt();
    if (S.mode !== 'playing' || S.phase !== 'ready') return;
    S.curD = S.targetD;
  }
  if (S.phase !== 'ready') return;
  e.preventDefault();
  Sfx.unlock();
  const v = toVirtual(e);
  const a = S.aim;
  a.active = true;
  a.id = e.pointerId;
  a.sx = v.x; a.sy = v.y;
  a.x = v.x; a.y = v.y;
  a.len = 0; a.dx = 0;
  a.p = P_MIN; a.vx = 0;
  a.green = null; a.moved = false;
  S.phase = 'aim';
  try { stage.setPointerCapture(e.pointerId); } catch (err) {}
}

function onMove(e) {
  if (!S.aim.active || e.pointerId !== S.aim.id) return;
  e.preventDefault();
  const v = toVirtual(e);
  S.aim.x = v.x;
  S.aim.y = v.y;
  computeAim();
}

function onUp(e) {
  if (!S.aim.active || e.pointerId !== S.aim.id) return;
  e.preventDefault();
  const a = S.aim;
  if (S.phase !== 'aim') { cancelAim(); return; }

  const valid = a.moved && (a.y - a.sy) > 12 && a.len > 20;
  if (!valid) { cancelAim(); return; }

  const p = a.p, vx = a.vx;
  a.active = false;
  a.id = null;

  const sp = SPOTS[S.spotIdx];
  const dip0 = carryY();
  S.lastDip = dip0;
  S.followDur = sp.follow;
  S.phase = 'fly';
  S.hintT = 0;
  S.buzzerShot = false;
  S.react = null;
  S.aimInGreen = false;
  S.watchT = 0;
  const sh = makeShot(S.spotIdx, p, vx);
  sh.dip0 = dip0;
  S.ball = { mode: 'fly', sub: 'fly', t: 0, t2: 0, shot: sh };
  S.followT = sp.follow;
  Sfx.shoot();
}

function onCancel(e) {
  if (!S.aim.active || e.pointerId !== S.aim.id) return;
  cancelAim();
}

stage.addEventListener('pointerdown', onDown, { passive: false });
stage.addEventListener('pointermove', onMove, { passive: false });
stage.addEventListener('pointerup', onUp, { passive: false });
stage.addEventListener('pointercancel', onCancel, { passive: false });
// 阻止长按菜单 / 双击缩放 / 滚轮
stage.addEventListener('contextmenu', e => e.preventDefault());
stage.addEventListener('touchstart', e => {
  if (e.target && e.target.closest && e.target.closest('button, .overlay')) return;
  if (e.cancelable) e.preventDefault();
}, { passive: false });
stage.addEventListener('wheel', e => e.preventDefault(), { passive: false });

// 按钮
el.btnStart.addEventListener('click', () => { Sfx.unlock(); Sfx.click(); startGame(); });
el.btnAgain.addEventListener('click', () => { Sfx.unlock(); Sfx.click(); startGame(); });
el.btnHome.addEventListener('click', () => { Sfx.click(); goHome(); });
el.btnMute.addEventListener('click', e => {
  e.stopPropagation();
  store.muted = !store.muted;
  try { localStorage.setItem('bbshot_mute', store.muted ? '1' : '0'); } catch (err) {}
  syncMuteUI();
  if (!store.muted) { Sfx.unlock(); Sfx.click(); }
});
el.btnFx.addEventListener('click', e => {
  e.stopPropagation();
  hideFxTip();
  store.lowFx = !store.lowFx;
  try { localStorage.setItem('bbshot_lowfx', store.lowFx ? '1' : '0'); } catch (err) {}
  syncMuteUI();
  if (store.lowFx) { S.flash = 0; S.shake = 0; }
  Sfx.unlock(); Sfx.click();
});

// 键盘（桌面端调试 / 可访问性）
window.addEventListener('keydown', e => {
  if (e.key === 'Enter' || e.key === ' ') {
    if (S.mode === 'start') { e.preventDefault(); el.btnStart.click(); }
    else if (S.mode === 'over') { e.preventDefault(); el.btnAgain.click(); }
  }
});

// ============================================================
// 更新 & 渲染
// ============================================================
function update(dt) {
  // 飘字
  for (let i = S.pops.length - 1; i >= 0; i--) {
    const p = S.pops[i];
    if (p.delay > 0) { p.delay -= dt; continue; }
    p.t += dt;
    if (p.t >= p.dur) S.pops.splice(i, 1);
  }
  // 冲击圈 / 射线
  for (let i = S.rings.length - 1; i >= 0; i--) {
    const r = S.rings[i];
    if (r.delay > 0) { r.delay -= dt; continue; }
    r.t += dt;
    if (r.t >= r.life) S.rings.splice(i, 1);
  }
  // 火花 / 星芒粒子
  for (let i = S.sparks.length - 1; i >= 0; i--) {
    const s = S.sparks[i];
    s.t += dt;
    if (s.t >= s.life) { S.sparks.splice(i, 1); continue; }
    s.vy += (s.grav == null ? 420 : s.grav) * dt;
    s.x += s.vx * dt;
    s.y += s.vy * dt;
  }
  if (S.react) { S.react.t += dt; if (S.react.t >= S.react.dur) S.react = null; }
  if (S.shake > 0.05) S.shake *= Math.exp(-dt * 9); else S.shake = 0;
  S.netSwing *= Math.exp(-dt * 5.2);
  S.netT += dt;
  S.rimShake *= Math.exp(-dt * 7);
  S.rimShakeT += dt;
  S.flash *= Math.exp(-dt * 10);
  S.timeUpFx *= Math.exp(-dt * 3.5);
  if (S.stepT > 0) S.stepT = Math.max(0, S.stepT - dt);
  if (S.followT > 0) S.followT = Math.max(0, S.followT - dt);
  if (S.phase === 'fly' && S.followT <= 0) S.watchT += dt; else if (S.phase !== 'fly') S.watchT = 0;

  // 机位平滑过渡
  const diff = S.targetD - S.curD;
  if (Math.abs(diff) > 0.0006) {
    S.curD += diff * (1 - Math.exp(-dt * 10.5));
  } else {
    S.curD = S.targetD;
  }

  if (S.mode !== 'playing') return;

  // 篮筐左右摆动时钟（本球内连续；飞行期间仍在运动）
  S.hoopClock += dt;
  S.hoopX = hoopXAt(S.spotIdx, S.hoopClock);
  if (S.phase === 'aim' && S.aim.active && S.aim.moved) {
    S.aim.green = greenRange(SPOTS[S.spotIdx].dist, S.aim.vx, S.spotIdx, S.hoopClock);
  }

  // 计时
  const was = S.time;
  S.time = Math.max(0, S.time - dt);
  if (S.time <= 0) {
    if (was > 0) onTimeUp();
    if (S.phase === 'aim') cancelAim();
    if (S.phase === 'ready') { endGame(); return; }
  } else if (S.time <= 5) {
    const sec = Math.ceil(S.time);
    if (sec !== S.lastSec && sec >= 1) {
      S.lastSec = sec;
      Sfx.tick();
    }
  }

  if (S.hintT > 0) S.hintT -= dt;

  if (S.phase === 'fly') updateBall(dt);
  updateTimeHUD();
}

function render() {
  ctx.setTransform(scaleX, 0, 0, scaleX, 0, 0);
  if (bgCanvas) ctx.drawImage(bgCanvas, 0, 0, VW, VH);

  ctx.save();
  if (S.shake > 0.05 && !store.lowFx) {
    ctx.translate((Math.random() - 0.5) * S.shake, (Math.random() - 0.5) * S.shake);
  }

  drawCourt(ctx);
  drawHoop(ctx, S.curD);
  drawRings(ctx);
  drawPlayer(ctx);
  drawBallLayer(ctx);

  // 进球瞬间，让球从网前穿过
  if (S.ball.mode === 'fly' && S.ball.sub === 'made') drawNet(ctx, S.curD, true);

  drawSparks(ctx);
  drawAim(ctx);
  drawPops(ctx);
  drawDangerLines(ctx);
  drawHint(ctx);
  drawFlash(ctx);

  ctx.restore();
}

let lastNow = 0;
function frame(now) {
  requestAnimationFrame(frame);
  if (!lastNow) lastNow = now;
  let dt = (now - lastNow) / 1000;
  lastNow = now;
  if (dt > 0.06) dt = 0.06;
  if (!document.hidden) update(dt);
  render();
}

// ============================================================
// 尺寸
// ============================================================
function resize() {
  const r = stage.getBoundingClientRect();
  const w = Math.max(1, r.width), h = Math.max(1, r.height);
  VH = VW * h / w;
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  scaleX = (w * dpr) / VW;
  stage.style.fontSize = (w / VW * 16) + 'px';
  computeCam();
  buildBackground();
  barGeom.x = VW - 27;
  barGeom.top = VH * 0.42;
  barGeom.h = VH * 0.33;
  barGeom.w = 13;
}

window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 120));
if (window.ResizeObserver) new ResizeObserver(resize).observe(stage);

// ============================================================
// 初始化
// ============================================================
resize();
el.bestStart.textContent = String(store.best);
renderCareerLine();
syncMuteUI();
updateSpotChip();
updateHUD(false);
updateTimeHUD();
requestAnimationFrame(frame);

// ---- 调试参数（仅用于截图/自测，不影响正常游玩）----
const Q = new URLSearchParams(location.search);
if (Q.has('debug')) {
  window.__bb = { S, store, makeShot, ballistic, missReason, drawPlayer, drawHoop, drawCourt, drawBall, drawRings, drawSparks, drawPops, render, playerPose, SPOTS, CAM, G, RELEASE_Y, HOOP_Y, project, hoopXAt, greenRange, flightAt, v0For, posOnFlight };
}
if (Q.has('autostart')) {
  startGame();
}
if (Q.has('t') && S.mode === 'playing') {
  S.time = Math.max(0.5, Number(Q.get('t')) || 3);
  lastTimeText = '';
}
if (Q.get('demo') === 'aim') {
  startGame();
  const dx = Number(Q.get('dx') || 0);
  S.hintT = 0;
  S.phase = 'aim';
  S.aim = {
    active: true, id: 99, sx: 195, sy: 420,
    x: 195 + dx, y: 420 + 120,
    len: Math.hypot(dx, 120), dx,
    p: P_MIN, vx: 0, green: null, moved: true,
  };
  computeAim();
}
if (Q.get('demo') === 'end') {
  startGame();
  S.score = 27; S.maxStreak = 4; S.attempts = [4, 4, 4]; S.makes = [3, 2, 2];
  endGame();
}
if (Q.has('autoshot')) {
  // 自动出手一球：autoshot=0 为正中，其余值为横向偏移像素
  const dx = Number(Q.get('autoshot')) || 0;
  setTimeout(() => {
    if (S.mode === 'playing' && S.phase === 'ready') {
      S.phase = 'fly';
      S.hintT = 0;
      const vx = clamp(-(dx / PULL_SIDE) * LATERAL_SPAN, -LATERAL_SPAN, LATERAL_SPAN);
      S.ball = { mode: 'fly', sub: 'fly', t: 0, t2: 0, shot: makeShot(S.spotIdx, Number(Q.get('p') || 1), vx) };
      S.followT = 0.34;
    }
  }, 350);
}

})();
