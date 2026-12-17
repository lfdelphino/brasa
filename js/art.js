// Brasa: art.js. The whole visual layer, drawn in code with Canvas 2D (no images).
// Light comes from the top-left, so shadows fall to the bottom-right.
// Per-frame functions use no ctx.filter and no shadowBlur; gradients, Path2D shapes and
// sprites (minions, towers, cores, glows) are built once and cached.

export const TEAM_COLORS = ['#3aa0ff', '#ff4d6d'];

const TAU = Math.PI * 2;
const TEAM_DARK = ['#1b4f95', '#9a1d3e'];
const TEAM_LIGHT = ['#c6e7ff', '#ffc9d4'];
const NEUTRAL = '#f0a63a';
const GOLD = '#ffd35c';
const OUT = '#1f1219';
const OFF = 20000;
const SPR = (typeof devicePixelRatio === 'number' && devicePixelRatio > 1.4) ? 2 : 1.5;

// ------------------------------------------------------------------ utilities
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const fin = (v) => typeof v === 'number' && isFinite(v);
const num = (v, d) => (fin(v) ? v : d);
function teamIdx(t) {
  if (t === 0 || t === 1) return t;
  if (t === 'blue' || t === 'azul' || t === '0') return 0;
  if (t === 'red' || t === 'vermelho' || t === '1') return 1;
  return 2;
}
const teamCol = (t) => { const i = teamIdx(t); return i < 2 ? TEAM_COLORS[i] : NEUTRAL; };
const normTxt = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashStr(s) {
  s = String(s); let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

const _rgb = new Map();
function rgbOf(c) {
  let v = _rgb.get(c);
  if (v) return v;
  let r = 128, g = 128, b = 128;
  if (typeof c === 'string') {
    const s = c.trim();
    if (s[0] === '#') {
      let h = s.slice(1);
      if (h.length === 3 || h.length === 4) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
      const n = parseInt(h.slice(0, 6), 16);
      if (!isNaN(n)) { r = (n >> 16) & 255; g = (n >> 8) & 255; b = n & 255; }
    } else {
      const m = s.match(/-?\d+(\.\d+)?/g);
      if (m && m.length >= 3) { r = +m[0]; g = +m[1]; b = +m[2]; }
    }
  }
  v = [r, g, b];
  _rgb.set(c, v);
  return v;
}
const _mix = new Map();
function mix(a, b, t) {
  const key = a + b + t;
  let v = _mix.get(key);
  if (v) return v;
  const A = rgbOf(a), B = rgbOf(b);
  const r = clamp(Math.round(A[0] + (B[0] - A[0]) * t), 0, 255);
  const g = clamp(Math.round(A[1] + (B[1] - A[1]) * t), 0, 255);
  const bb = clamp(Math.round(A[2] + (B[2] - A[2]) * t), 0, 255);
  v = '#' + ((1 << 24) | (r << 16) | (g << 8) | bb).toString(16).slice(1);
  _mix.set(key, v);
  return v;
}
const shade = (c, k) => (k < 0 ? mix(c, '#140914', -k) : mix(c, '#fff4de', k));
const _rgba = new Map();
function rgba(c, a) {
  const key = c + a;
  let v = _rgba.get(key);
  if (v) return v;
  const A = rgbOf(c);
  v = 'rgba(' + A[0] + ',' + A[1] + ',' + A[2] + ',' + a + ')';
  _rgba.set(key, v);
  return v;
}
const validColor = (c) => (typeof c === 'string' && /^#([0-9a-f]{3,4}|[0-9a-f]{6,8})$/i.test(c.trim()) ? c.trim() : null);

function makeCanvas(w, h) {
  w = Math.max(1, Math.ceil(w)); h = Math.max(1, Math.ceil(h));
  if (typeof document !== 'undefined' && document.createElement) {
    const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
  }
  return new OffscreenCanvas(w, h);
}

// ------------------------------------------------------------------ drawing helpers
function circ(ctx, x, y, r) { ctx.beginPath(); ctx.arc(x, y, Math.max(0, r), 0, TAU); }
function ell(ctx, x, y, rx, ry, rot) { ctx.beginPath(); ctx.ellipse(x, y, Math.max(0, rx), Math.max(0, ry), rot || 0, 0, TAU); }
function rrPath(p, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  p.moveTo(x + r, y); p.arcTo(x + w, y, x + w, y + h, r); p.arcTo(x + w, y + h, x, y + h, r);
  p.arcTo(x, y + h, x, y, r); p.arcTo(x, y, x + w, y, r); p.closePath();
}
function rr(ctx, x, y, w, h, r) { ctx.beginPath(); rrPath(ctx, x, y, w, h, r); }

// Light direction along local x (-1: light from the left). Set before painting a unit.
let LX = -1;
const _sg = new Map();
// Shared shading gradient: light rim top-left, shadow side bottom-right. Fill it over a
// part whose centre is at the current origin.
function sg(ctx, s) {
  s = Math.max(2, Math.round(s));
  const key = LX > 0 ? s : -s;
  let g = _sg.get(key);
  if (!g) {
    g = ctx.createLinearGradient(LX * s * 0.85, -s, -LX * s * 0.85, s);
    g.addColorStop(0, 'rgba(255,240,205,0.42)');
    g.addColorStop(0.3, 'rgba(255,240,205,0)');
    g.addColorStop(0.56, 'rgba(28,8,32,0)');
    g.addColorStop(1, 'rgba(28,8,32,0.55)');
    _sg.set(key, g);
  }
  return g;
}
// Shade the current path, with the gradient centred at (x, y).
function shadeAt(ctx, x, y, s) { ctx.translate(x, y); ctx.fillStyle = sg(ctx, s); ctx.fill(); ctx.translate(-x, -y); }
function shadePathAt(ctx, path, x, y, s) { ctx.translate(x, y); ctx.fillStyle = sg(ctx, s); ctx.fill(path); ctx.translate(-x, -y); }
// Outlined stroke limb with round caps.
function limb(ctx, x0, y0, x1, y1, w, col) {
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1);
  ctx.lineCap = 'round';
  ctx.strokeStyle = OUT; ctx.lineWidth = w + 2.4; ctx.stroke();
  ctx.strokeStyle = col; ctx.lineWidth = w; ctx.stroke();
}
// Outlined, filled and shaded sphere.
function ball(ctx, x, y, r, col, lw) {
  circ(ctx, x, y, r);
  if (lw !== 0) { ctx.lineWidth = lw || 2; ctx.strokeStyle = OUT; ctx.stroke(); }
  ctx.fillStyle = col; ctx.fill();
  shadeAt(ctx, x, y, r);
}
// Outlined, filled and shaded current path.
function solid(ctx, col, cx, cy, s, lw) {
  ctx.lineWidth = lw || 2; ctx.strokeStyle = OUT; ctx.stroke();
  ctx.fillStyle = col; ctx.fill();
  shadeAt(ctx, cx, cy, s);
}

let _star = null;
function starPath() {
  if (_star) return _star;
  const p = new Path2D();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 0.45 : 1;
    i ? p.lineTo(Math.cos(a) * r, Math.sin(a) * r) : p.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  p.closePath();
  return (_star = p);
}
function star(ctx, x, y, s, col, rot) {
  ctx.save(); ctx.translate(x, y); if (rot) ctx.rotate(rot); ctx.scale(s, s);
  ctx.lineWidth = 2.2 / s; ctx.strokeStyle = OUT; ctx.stroke(starPath());
  ctx.fillStyle = col; ctx.fill(starPath());
  ctx.restore();
}

// Soft glow sprite (cached per colour); drawn with 'lighter'.
const _glow = new Map();
function glowSprite(col) {
  let c = _glow.get(col);
  if (c) return c;
  c = makeCanvas(64, 64);
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, rgba(mix(col, '#ffffff', 0.65), 1));
  gr.addColorStop(0.22, rgba(col, 0.85));
  gr.addColorStop(0.55, rgba(col, 0.25));
  gr.addColorStop(1, rgba(col, 0));
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  _glow.set(col, c);
  return c;
}
function glow(ctx, x, y, r, col, a) {
  if (a <= 0.01) return;
  const pa = ctx.globalAlpha, pc = ctx.globalCompositeOperation;
  ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = pa * Math.min(1, a);
  ctx.drawImage(glowSprite(col), x - r, y - r, r * 2, r * 2);
  ctx.globalAlpha = pa; ctx.globalCompositeOperation = pc;
}

function swingCurve(a) {
  if (a <= 0) return 0;
  if (a < 0.3) { const u = a / 0.3; return -u * u; }
  if (a < 0.52) { const u = (a - 0.3) / 0.22; return -1 + (1 - (1 - u) * (1 - u)) * 2.25; }
  const u = (a - 0.52) / 0.48; return 1.25 * (1 - u * u * (3 - 2 * u));
}

// ================================================================== MAP READING
function P(p) {
  if (p == null) return null;
  if (Array.isArray(p)) return p.length >= 2 && fin(+p[0]) && fin(+p[1]) && p[0] !== null ? { x: +p[0], y: +p[1] } : null;
  if (typeof p === 'object') {
    if (fin(p.x) && fin(p.y)) return { x: p.x, y: p.y };
    return P(p.pos || p.position || p.center || null);
  }
  return null;
}
const isPt = (p) => p != null && ((Array.isArray(p) && typeof p[0] === 'number') ||
  (typeof p === 'object' && !Array.isArray(p) && fin(p.x) && fin(p.y) && p.points == null && p.r == null && p.radius == null));
function ptsOf(o) {
  if (!o) return null;
  const arr = Array.isArray(o) ? o : (o.points || o.poly || o.polygon || o.pts || o.path || o.waypoints || o.vertices);
  if (!Array.isArray(arr) || !arr.length) return null;
  const out = [];
  if (typeof arr[0] === 'number') { for (let i = 0; i + 1 < arr.length; i += 2) out.push({ x: +arr[i], y: +arr[i + 1] }); }
  else for (const q of arr) { const v = P(q); if (v) out.push(v); }
  return out.length >= 2 ? out : null;
}
const listOf = (o) => (!o ? [] : Array.isArray(o) ? o : typeof o === 'object' ? Object.values(o) : []);
function shapesOf(o) {
  const out = [];
  const add = (s) => {
    if (!s) return;
    if (typeof s === 'object' && !Array.isArray(s) && (fin(s.r) || fin(s.radius)) && !s.points && P(s)) {
      const c = P(s); out.push({ c: { x: c.x, y: c.y, r: num(s.r, s.radius) } }); return;
    }
    const pts = ptsOf(s); if (pts && pts.length >= 3) out.push({ p: pts });
  };
  if (!o) return out;
  if (Array.isArray(o) && o.length && isPt(o[0])) add(o);
  else if (!Array.isArray(o) && typeof o === 'object' && (o.points || o.poly || o.polygon)) add(o);
  else for (const s of listOf(o)) {
    if (s && typeof s === 'object' && !Array.isArray(s) && Array.isArray(s.polygons)) s.polygons.forEach(add);
    else add(s);
  }
  return out;
}
function lanesOf(o) {
  const out = [];
  if (!o) return out;
  if (Array.isArray(o) && o.length && isPt(o[0])) { const p = ptsOf(o); if (p) out.push(p); return out; }
  for (const l of listOf(o)) {
    const p = ptsOf(l);
    if (p) out.push(p);
    else if (l && typeof l === 'object') for (const v of listOf(l)) { const q = ptsOf(v); if (q) { out.push(q); break; } }
  }
  return out;
}
function readMap(MAP, U) {
  const lanes = lanesOf(MAP.lanes);
  const rv = MAP.river;
  let river = [];
  const riverLines = [];
  if (rv && !Array.isArray(rv) && fin(rv.width || rv.w) && ptsOf(rv)) riverLines.push({ pts: ptsOf(rv), w: rv.width || rv.w });
  else river = shapesOf(rv);
  const walls = shapesOf(MAP.walls || MAP.obstacles);
  const brush = shapesOf(MAP.brush || MAP.bushes || MAP.tallGrass);
  const bases = [];
  listOf(MAP.bases).forEach((b, i) => {
    if (!b) return;
    const f = P(b.fountain) || P(b.spawn) || P(b) || P(b.core);
    if (!f) return;
    let team = teamIdx(b.team); if (team === 2) team = i === 1 ? 1 : 0;
    const fr = (b.fountain && fin(b.fountain.r)) ? b.fountain.r : num(b.r, 130 * U);
    bases.push({ x: f.x, y: f.y, team, r: clamp(fr, 60 * U, 260 * U), core: P(b.core) });
  });
  const cores = [];
  for (const c of listOf(MAP.cores)) { const p = P(c); if (p) cores.push({ x: p.x, y: p.y, team: teamIdx(c.team) }); }
  for (const b of bases) if (b.core && !cores.some((c) => Math.hypot(c.x - b.core.x, c.y - b.core.y) < 5)) cores.push({ x: b.core.x, y: b.core.y, team: b.team });
  const camps = [];
  for (const c of listOf(MAP.camps)) {
    const p = P(c); if (!p) continue;
    const kind = c.kind || c.type || 'small';
    const def = kind === 'boss' ? 70 : kind === 'buff' ? 52 : 44;
    camps.push({ x: p.x, y: p.y, kind, r: num(c.clearing, num(c.radius, def)) * (c.clearing || c.radius ? 1 : U), id: normTxt(c.id || c.name || '') });
  }
  const towers = [];
  for (const t of listOf(MAP.towers)) { const p = P(t); if (p) towers.push(p); }
  return { lanes, river, riverLines, walls, brush, bases, cores, camps, towers, U };
}

// ---- geometry
function pointInPoly(p, x, y) {
  let ins = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const a = p[i], b = p[j];
    if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) ins = !ins;
  }
  return ins;
}
function segDist(px, py, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
  let t = l2 ? ((px - a.x) * dx + (py - a.y) * dy) / l2 : 0;
  t = clamp(t, 0, 1);
  return Math.hypot(px - a.x - dx * t, py - a.y - dy * t);
}
function polyEdgeDist(p, x, y) {
  let d = Infinity;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) d = Math.min(d, segDist(x, y, p[j], p[i]));
  return d;
}
function shapeContains(s, x, y) { return s.c ? (x - s.c.x) ** 2 + (y - s.c.y) ** 2 <= s.c.r * s.c.r : pointInPoly(s.p, x, y); }
// signed distance to the edge, positive inside
function shapeDepth(s, x, y) {
  if (s.c) return s.c.r - Math.hypot(x - s.c.x, y - s.c.y);
  const d = polyEdgeDist(s.p, x, y);
  return pointInPoly(s.p, x, y) ? d : -d;
}
function shapeBBox(s) {
  if (s.c) return { x0: s.c.x - s.c.r, y0: s.c.y - s.c.r, x1: s.c.x + s.c.r, y1: s.c.y + s.c.r };
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const q of s.p) { x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y); }
  return { x0, y0, x1, y1 };
}
function shapePath(ctx, s, dx, dy) {
  dx = dx || 0; dy = dy || 0;
  if (s.c) { ctx.moveTo(s.c.x + dx + s.c.r, s.c.y + dy); ctx.arc(s.c.x + dx, s.c.y + dy, s.c.r, 0, TAU); return; }
  const p = s.p;
  ctx.moveTo(p[0].x + dx, p[0].y + dy);
  for (let i = 1; i < p.length; i++) ctx.lineTo(p[i].x + dx, p[i].y + dy);
  ctx.closePath();
}
// Points along the outline with outward normals.
function shapeEdge(s, step, out) {
  if (s.c) {
    const n = Math.max(6, Math.round((TAU * s.c.r) / step));
    for (let i = 0; i < n; i++) { const a = (i / n) * TAU; out.push({ x: s.c.x + Math.cos(a) * s.c.r, y: s.c.y + Math.sin(a) * s.c.r, nx: Math.cos(a), ny: Math.sin(a) }); }
    return out;
  }
  const p = s.p;
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length];
    const L = Math.hypot(b.x - a.x, b.y - a.y); if (L < 1) continue;
    let nx = (b.y - a.y) / L, ny = -(b.x - a.x) / L;
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    if (pointInPoly(p, mx + nx * 2, my + ny * 2)) { nx = -nx; ny = -ny; }
    const n = Math.max(1, Math.round(L / step));
    for (let k = 0; k < n; k++) { const t = (k + 0.5) / n; out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, nx, ny }); }
  }
  return out;
}
function densify(pts, step) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], L = Math.hypot(b.x - a.x, b.y - a.y), n = Math.max(1, Math.ceil(L / step));
    for (let k = 1; k <= n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
  }
  return out;
}
function roundCorners(pts, rad) {
  if (pts.length < 3) return densify(pts, 8);
  const out = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1], b = pts[i], c = pts[i + 1];
    const l1 = Math.hypot(b.x - a.x, b.y - a.y) || 1, l2 = Math.hypot(c.x - b.x, c.y - b.y) || 1;
    const d = Math.min(rad, l1 / 2, l2 / 2);
    const p0 = { x: b.x + ((a.x - b.x) * d) / l1, y: b.y + ((a.y - b.y) * d) / l1 };
    const p2 = { x: b.x + ((c.x - b.x) * d) / l2, y: b.y + ((c.y - b.y) * d) / l2 };
    out.push(p0);
    for (let k = 1; k < 8; k++) { const t = k / 8, u = 1 - t; out.push({ x: u * u * p0.x + 2 * u * t * b.x + t * t * p2.x, y: u * u * p0.y + 2 * u * t * b.y + t * t * p2.y }); }
    out.push(p2);
  }
  out.push(pts[pts.length - 1]);
  return densify(out, 8);
}
function resample(pts, step, out) {
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], L = Math.hypot(b.x - a.x, b.y - a.y);
    if (L < 1e-6) continue;
    const tx = (b.x - a.x) / L, ty = (b.y - a.y) / L;
    let d = carry;
    while (d < L) { out.push({ x: a.x + tx * d, y: a.y + ty * d, tx, ty }); d += step; }
    carry = d - L;
  }
  return out;
}
function offsetLine(pts, d) {
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    out.push({ x: pts[i].x - ((b.y - a.y) / L) * d, y: pts[i].y + ((b.x - a.x) / L) * d });
  }
  return out;
}
function polyline(ctx, pts) { ctx.moveTo(pts[0].x, pts[0].y); for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y); }
function laneDist(lanes, x, y) {
  let d = Infinity;
  for (const l of lanes) for (let i = 1; i < l.length; i++) d = Math.min(d, segDist(x, y, l[i - 1], l[i]));
  return d;
}
// Draw only the blurred copy of whatever drawFn paints (shape drawn far off-canvas, its
// shadow lands in place). One-time terrain use only.
function blurred(ctx, blur, color, drawFn) {
  ctx.save();
  const m = ctx.getTransform ? ctx.getTransform() : { a: 1, b: 0 };
  const sc = Math.hypot(m.a, m.b) || 1;
  ctx.shadowColor = color; ctx.shadowBlur = blur * sc; ctx.shadowOffsetX = OFF * sc; ctx.shadowOffsetY = 0;
  ctx.translate(-OFF, 0);
  ctx.fillStyle = '#000'; ctx.strokeStyle = '#000';
  drawFn();
  ctx.restore();
}

// ================================================================== TERRAIN
export function renderTerrain(ctx, MAP) {
  if (!ctx) return;
  MAP = MAP || {};
  const W = num(+(MAP.width || MAP.w || MAP.size), 2400) || 2400;
  const H = num(+(MAP.height || MAP.h || MAP.size), 2400) || 2400;
  const U = W / 2400;
  let M;
  try { M = readMap(MAP, U); } catch (err) { M = { lanes: [], river: [], riverLines: [], walls: [], brush: [], bases: [], cores: [], camps: [], towers: [], U }; }
  const steps = [terrainGrass, terrainCamps, terrainLanes, terrainRiver, terrainBases, terrainBrush, terrainWalls, terrainLight];
  for (let i = 0; i < steps.length; i++) {
    ctx.save();
    try { steps[i](ctx, W, H, M, mulberry32(0x5eed + i * 7919)); }
    catch (err) { if (typeof console !== 'undefined') console.warn('[art] terrain step ' + i + ' failed', err); }
    ctx.restore();
  }
}

function terrainGrass(ctx, W, H, M, rnd) {
  const A = (W * H) / 5760000;
  ctx.fillStyle = '#4a8a34'; ctx.fillRect(0, 0, W, H);
  const tones = ['#3b7529', '#5c9e3c', '#6bab44', '#427d31', '#86b24a', '#367040', '#79a73e', '#4e9440', '#9bb84c'];
  for (let i = 0; i < 650 * A; i++) {
    const x = rnd() * W, y = rnd() * H, R = 25 + rnd() * rnd() * 130;
    const c = tones[(rnd() * tones.length) | 0];
    const g = ctx.createRadialGradient(x, y, 0, x, y, R);
    g.addColorStop(0, rgba(c, 0.42)); g.addColorStop(0.55, rgba(c, 0.2)); g.addColorStop(1, rgba(c, 0));
    ctx.fillStyle = g; ctx.fillRect(x - R, y - R, 2 * R, 2 * R);
  }
  const dab = (c, a, n, r0, r1) => {
    ctx.fillStyle = rgba(c, a); ctx.beginPath();
    for (let i = 0; i < n * A; i++) { const x = rnd() * W, y = rnd() * H, r = r0 + rnd() * (r1 - r0); ctx.moveTo(x + r, y); ctx.ellipse(x, y, r, r * 0.72, 0, 0, TAU); }
    ctx.fill();
  };
  dab('#2d5f22', 0.2, 2600, 1.5, 5); dab('#8cc456', 0.16, 2600, 1.2, 4); dab('#b6cf62', 0.12, 900, 1, 3);
  ctx.lineCap = 'round';
  const blades = (c, a, n, lw) => {
    ctx.strokeStyle = rgba(c, a); ctx.lineWidth = lw; ctx.beginPath();
    for (let i = 0; i < n * A; i++) {
      const x = rnd() * W, y = rnd() * H, m = 2 + ((rnd() * 3) | 0);
      for (let j = 0; j < m; j++) {
        const bx = x + (j - m / 2) * 1.1 + rnd() * 0.6, L = 2.2 + rnd() * 3.4, lean = (rnd() - 0.5) * 0.8 + (j - m / 2) * 0.3;
        ctx.moveTo(bx, y); ctx.quadraticCurveTo(bx + lean * L * 0.2, y - L * 0.6, bx + lean * L, y - L);
      }
    }
    ctx.stroke();
  };
  blades('#2a5a1f', 0.5, 6000, 0.9); blades('#3d7a2b', 0.45, 6000, 0.8); blades('#8dcc5a', 0.5, 4500, 0.7); blades('#bfe07a', 0.4, 1800, 0.6);
  const fcols = ['#ffd84a', '#fff4e2', '#ff8fbf', '#ffa23c', '#c59cff', '#ffe066'];
  for (let i = 0; i < 240 * A; i++) {
    const cx = rnd() * W, cy = rnd() * H, col = fcols[(rnd() * fcols.length) | 0], n = 3 + ((rnd() * 7) | 0);
    for (let j = 0; j < n; j++) {
      const x = cx + (rnd() - 0.5) * 24, y = cy + (rnd() - 0.5) * 16, s = 0.9 + rnd() * 0.6;
      ctx.fillStyle = 'rgba(20,40,10,0.35)'; circ(ctx, x + 0.7, y + 0.8, s * 1.6); ctx.fill();
      ctx.fillStyle = col; ctx.beginPath();
      for (let p = 0; p < 5; p++) {
        const a = p * 1.2566 + j, px = x + Math.cos(a) * s * 1.05, py = y + Math.sin(a) * s * 1.05;
        ctx.moveTo(px + s * 0.72, py); ctx.arc(px, py, s * 0.72, 0, TAU);
      }
      ctx.fill();
      ctx.fillStyle = col === '#ffd84a' || col === '#ffe066' ? '#c46a1a' : '#ffd23a'; circ(ctx, x, y, s * 0.55); ctx.fill();
    }
  }
}

function boulder(ctx, x, y, R, rnd, moss) {
  const n = 7, pts = [];
  for (let i = 0; i < n; i++) { const a = (i / n) * TAU + rnd() * 0.5, d = R * (0.78 + rnd() * 0.3); pts.push(Math.cos(a) * d, Math.sin(a) * d * 0.82); }
  const poly = (dx, dy, s) => { ctx.beginPath(); for (let i = 0; i < n; i++) { const px = x + pts[2 * i] * s + dx, py = y + pts[2 * i + 1] * s + dy; i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); } ctx.closePath(); };
  ctx.fillStyle = 'rgba(20,16,24,0.32)'; poly(R * 0.35, R * 0.3, 1.04); ctx.fill();
  ctx.fillStyle = '#57534b'; poly(0, 0, 1); ctx.fill();
  ctx.fillStyle = '#8f8a7d'; poly(-R * 0.07, -R * 0.1, 0.86); ctx.fill();
  ctx.fillStyle = 'rgba(236,230,214,0.5)'; poly(-R * 0.24, -R * 0.28, 0.4); ctx.fill();
  if (moss) { ctx.fillStyle = 'rgba(104,150,52,0.85)'; ell(ctx, x - R * 0.1, y - R * 0.38, R * 0.52, R * 0.22, -0.2); ctx.fill(); }
}
function flatStone(ctx, x, y, R, rnd, col) {
  const n = 6, pts = [];
  for (let i = 0; i < n; i++) { const a = (i / n) * TAU + rnd() * 0.6, d = R * (0.75 + rnd() * 0.3); pts.push(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.8); }
  const poly = (dx, dy) => { ctx.beginPath(); for (let i = 0; i < n; i++) i ? ctx.lineTo(pts[2 * i] + dx, pts[2 * i + 1] + dy) : ctx.moveTo(pts[0] + dx, pts[1] + dy); ctx.closePath(); };
  ctx.fillStyle = 'rgba(40,20,14,0.35)'; poly(R * 0.18, R * 0.2); ctx.fill();
  ctx.fillStyle = col || '#b7a48e'; poly(0, 0); ctx.fill();
  ctx.strokeStyle = 'rgba(255,246,226,0.45)'; ctx.lineWidth = 0.8;
  ctx.beginPath(); ctx.moveTo(pts[6], pts[7]); ctx.lineTo(pts[8], pts[9]); ctx.lineTo(pts[10], pts[11]); ctx.stroke();
}

function terrainCamps(ctx, W, H, M, rnd) {
  for (const c of M.camps) {
    const R = c.r;
    blurred(ctx, R * 0.45, 'rgba(92,62,34,0.7)', () => { ell(ctx, c.x, c.y, R, R * 0.92); ctx.fill(); });
    const g = ctx.createRadialGradient(c.x - R * 0.25, c.y - R * 0.3, R * 0.05, c.x, c.y, R * 0.95);
    g.addColorStop(0, 'rgba(206,162,106,0.92)'); g.addColorStop(0.65, 'rgba(160,112,66,0.6)'); g.addColorStop(1, 'rgba(130,88,50,0)');
    ctx.fillStyle = g; ell(ctx, c.x, c.y, R * 0.95, R * 0.88); ctx.fill();
    ctx.fillStyle = 'rgba(84,52,26,0.45)'; ctx.beginPath();
    for (let i = 0; i < 50; i++) {
      const a = rnd() * TAU, d = Math.sqrt(rnd()) * R * 0.85, x = c.x + Math.cos(a) * d, y = c.y + Math.sin(a) * d * 0.9, s = 0.6 + rnd() * 1.3;
      ctx.moveTo(x + s, y); ctx.arc(x, y, s, 0, TAU);
    }
    ctx.fill();
    ctx.strokeStyle = 'rgba(92,56,30,0.5)'; ctx.lineWidth = 1.1; ctx.lineCap = 'round'; ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const a = rnd() * TAU, d = R * (0.25 + rnd() * 0.4), x = c.x + Math.cos(a) * d, y = c.y + Math.sin(a) * d, ang = rnd() * TAU;
      for (let k = -1; k <= 1; k++) {
        const ox = Math.cos(ang + 1.57) * k * 2.2, oy = Math.sin(ang + 1.57) * k * 2.2;
        ctx.moveTo(x + ox - Math.cos(ang) * 4, y + oy - Math.sin(ang) * 4); ctx.lineTo(x + ox + Math.cos(ang) * 4, y + oy + Math.sin(ang) * 4);
      }
    }
    ctx.stroke();
    if (c.kind === 'boss') {
      ctx.strokeStyle = 'rgba(70,44,24,0.55)'; ctx.lineWidth = 3; ell(ctx, c.x, c.y, R * 0.72, R * 0.66); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,196,110,0.28)'; ctx.lineWidth = 1.2; ell(ctx, c.x - 0.8, c.y - 1, R * 0.72, R * 0.66); ctx.stroke();
      for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; flatStone(ctx, c.x + Math.cos(a) * R * 0.72, c.y + Math.sin(a) * R * 0.66, 3.5, rnd, '#a89a88'); }
    }
    const ring = c.kind === 'boss' ? 14 : 10;
    for (let i = 0; i < ring; i++) if (rnd() < 0.6) {
      const a = (i / ring) * TAU + rnd() * 0.3;
      boulder(ctx, c.x + Math.cos(a) * R * 0.98, c.y + Math.sin(a) * R * 0.9, 2.4 + rnd() * 3.4, rnd, rnd() < 0.45);
    }
    if (c.kind !== 'boss' && rnd() < 0.8) {
      const a = rnd() * TAU, x = c.x + Math.cos(a) * R * 0.75, y = c.y + Math.sin(a) * R * 0.7, ang = rnd() * 3;
      ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
      ctx.fillStyle = 'rgba(20,10,10,0.3)'; rr(ctx, -9, -1, 20, 6, 3); ctx.fill();
      ctx.fillStyle = '#6b4526'; rr(ctx, -10, -3.5, 20, 6, 3); ctx.fill();
      ctx.fillStyle = '#8d6038'; rr(ctx, -10, -3.5, 20, 2.6, 1.3); ctx.fill();
      ctx.fillStyle = '#c99a62'; ell(ctx, 10, -0.5, 1.6, 3); ctx.fill();
      ctx.fillStyle = 'rgba(96,140,50,0.85)'; ell(ctx, -3, -3.5, 4, 1.6); ctx.fill();
      ctx.restore();
    }
  }
}

function terrainLanes(ctx, W, H, M, rnd) {
  if (!M.lanes.length) return;
  const U = M.U, LW = 52 * U;
  const lanes = M.lanes.map((l) => roundCorners(l, 70 * U));
  M.smoothLanes = lanes;
  const pathAll = (c) => { c.beginPath(); for (const l of lanes) polyline(c, l); };
  const strokeAll = (c, w) => { c.lineCap = 'round'; c.lineJoin = 'round'; c.lineWidth = w; pathAll(c); c.stroke(); };
  blurred(ctx, 14 * U, 'rgba(150,140,62,0.5)', () => strokeAll(ctx, LW + 24 * U));
  blurred(ctx, 5 * U, 'rgba(112,52,28,0.85)', () => strokeAll(ctx, LW + 4 * U));
  const lay = makeCanvas(W, H), l = lay.getContext('2d');
  l.strokeStyle = '#a9502c'; strokeAll(l, LW);
  l.globalCompositeOperation = 'source-atop';
  blurred(l, 10 * U, 'rgba(214,130,78,0.8)', () => strokeAll(l, LW * 0.42));
  const S = [];
  for (const ln of lanes) resample(ln, 5 * U, S);
  for (const s of S) {
    if (rnd() < 0.5) continue;
    const off = (rnd() - 0.5) * LW, x = s.x - s.ty * off, y = s.y + s.tx * off, R = (4 + rnd() * 10) * U;
    const c = rnd() < 0.5 ? '#d2834f' : '#7f361c';
    const g = l.createRadialGradient(x, y, 0, x, y, R);
    g.addColorStop(0, rgba(c, 0.32)); g.addColorStop(1, rgba(c, 0));
    l.fillStyle = g; l.fillRect(x - R, y - R, 2 * R, 2 * R);
  }
  l.lineCap = 'round'; l.lineJoin = 'round';
  for (const ln of lanes) for (const d of [-LW * 0.2, LW * 0.2]) {
    l.beginPath(); polyline(l, offsetLine(ln, d)); l.strokeStyle = 'rgba(92,34,18,0.3)'; l.lineWidth = 3 * U; l.stroke();
    l.beginPath(); polyline(l, offsetLine(ln, d + 1.6 * U)); l.strokeStyle = 'rgba(240,164,112,0.22)'; l.lineWidth = 1 * U; l.stroke();
  }
  for (const [c, a, n] of [['#6e2c16', 0.4, 0.5], ['#f0b07a', 0.35, 0.35]]) {
    l.fillStyle = rgba(c, a); l.beginPath();
    for (const s of S) if (rnd() < n) {
      const off = (rnd() - 0.5) * LW, x = s.x - s.ty * off + (rnd() - 0.5) * 4, y = s.y + s.tx * off + (rnd() - 0.5) * 4, r = (0.4 + rnd() * 0.9) * U;
      l.moveTo(x + r, y); l.arc(x, y, r, 0, TAU);
    }
    l.fill();
  }
  ctx.drawImage(lay, 0, 0, W, H);
  // worn stones
  for (const s of S) if (rnd() < 0.05) {
    const off = (rnd() - 0.5) * LW * 0.85;
    flatStone(ctx, s.x - s.ty * off, s.y + s.tx * off, (2 + rnd() * 3.2) * U, rnd, rnd() < 0.5 ? '#b49c86' : '#c2a68a');
  }
  // grass creeping over the edges
  ctx.lineCap = 'round';
  for (const [c, a, lw] of [['#2f6524', 0.85, 1.1], ['#7fbf4e', 0.8, 0.8]]) {
    const r2 = mulberry32(91);
    ctx.strokeStyle = rgba(c, a); ctx.lineWidth = lw * U; ctx.beginPath();
    for (const s of S) {
      if (r2() < 0.45) continue;
      const side = r2() < 0.5 ? -1 : 1, off = side * (LW / 2 + (r2() - 0.65) * 5 * U);
      const x = s.x - s.ty * off, y = s.y + s.tx * off, m = 3 + ((r2() * 3) | 0);
      for (let j = 0; j < m; j++) { const bx = x + (j - m / 2) * 1.1 * U, L = (2.5 + r2() * 3) * U, lean = (r2() - 0.5) * 0.9; ctx.moveTo(bx, y); ctx.lineTo(bx + lean * L, y - L); }
    }
    ctx.stroke();
  }
}

function terrainRiver(ctx, W, H, M, rnd) {
  const U = M.U;
  const shapes = M.river.slice();
  for (const rl of M.riverLines) {
    const pts = roundCorners(rl.pts, 150 * U), L = offsetLine(pts, rl.w / 2), R = offsetLine(pts, -rl.w / 2).reverse();
    shapes.push({ p: L.concat(R) });
  }
  if (!shapes.length) return;
  const pathAll = (c) => { c.beginPath(); for (const s of shapes) shapePath(c, s); };
  // flow axis from the outline (principal direction)
  let mx = 0, my = 0, n = 0;
  for (const s of shapes) if (s.p) for (const q of s.p) { mx += q.x; my += q.y; n++; }
  let fx = 0.7071, fy = 0.7071;
  if (n > 2) {
    mx /= n; my /= n; let sxx = 0, syy = 0, sxy = 0;
    for (const s of shapes) if (s.p) for (const q of s.p) { const dx = q.x - mx, dy = q.y - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
    const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy); fx = Math.cos(ang); fy = Math.sin(ang);
  }
  ctx.lineJoin = 'round';
  blurred(ctx, 18 * U, 'rgba(34,56,22,0.55)', () => { pathAll(ctx); ctx.lineWidth = 30 * U; ctx.stroke(); });
  pathAll(ctx); ctx.lineWidth = 17 * U; ctx.strokeStyle = '#6e5230'; ctx.stroke();
  blurred(ctx, 3 * U, 'rgba(206,172,110,0.95)', () => { pathAll(ctx); ctx.lineWidth = 11 * U; ctx.stroke(); });
  ctx.save();
  pathAll(ctx); ctx.clip();
  ctx.fillStyle = '#137e8f'; ctx.fillRect(0, 0, W, H);
  blurred(ctx, 22 * U, 'rgba(58,196,186,0.95)', () => { pathAll(ctx); ctx.lineWidth = 46 * U; ctx.stroke(); });
  blurred(ctx, 6 * U, 'rgba(150,236,214,0.7)', () => { pathAll(ctx); ctx.lineWidth = 8 * U; ctx.stroke(); });
  let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
  for (const s of shapes) { const b = shapeBBox(s); bx0 = Math.min(bx0, b.x0); by0 = Math.min(by0, b.y0); bx1 = Math.max(bx1, b.x1); by1 = Math.max(by1, b.y1); }
  const inside = (x, y) => shapes.some((s) => shapeContains(s, x, y));
  // flow streaks
  ctx.lineCap = 'round';
  for (const [c, a, lw, cnt] of [['#0a5f70', 0.35, 2.2, 260], ['#d2fff2', 0.3, 1.2, 420]]) {
    ctx.strokeStyle = rgba(c, a); ctx.lineWidth = lw * U; ctx.beginPath();
    for (let i = 0; i < cnt; i++) {
      const x = bx0 + rnd() * (bx1 - bx0), y = by0 + rnd() * (by1 - by0);
      if (!inside(x, y)) continue;
      const L = (8 + rnd() * 20) * U, w = (rnd() - 0.5) * 3 * U;
      ctx.moveTo(x - fx * L, y - fy * L);
      ctx.quadraticCurveTo(x - fy * w * 2, y + fx * w * 2, x + fx * L, y + fy * L);
    }
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(255,255,250,0.8)'; ctx.beginPath();
  for (let i = 0; i < 160; i++) {
    const x = bx0 + rnd() * (bx1 - bx0), y = by0 + rnd() * (by1 - by0);
    if (!inside(x, y)) continue;
    const s = (0.6 + rnd() * 1.1) * U;
    ctx.moveTo(x - s * 2, y); ctx.lineTo(x, y - s * 0.5); ctx.lineTo(x + s * 2, y); ctx.lineTo(x, y + s * 0.5); ctx.closePath();
  }
  ctx.fill();
  pathAll(ctx); ctx.lineWidth = 5 * U; ctx.strokeStyle = 'rgba(10,66,60,0.45)'; ctx.stroke();
  ctx.setLineDash([12 * U, 7 * U, 4 * U, 9 * U]); pathAll(ctx); ctx.lineWidth = 2 * U; ctx.strokeStyle = 'rgba(236,255,250,0.6)';
  ctx.translate(-1.5 * U, -1.5 * U); ctx.stroke(); ctx.setLineDash([]);
  ctx.restore();
  // stepping stones where lanes ford the river
  const lanes = M.smoothLanes || M.lanes.map((l) => roundCorners(l, 70 * U));
  for (const ln of lanes) {
    const S = resample(ln, 15 * U, []);
    for (const s of S) {
      if (!inside(s.x, s.y)) continue;
      for (const side of [-1, 1]) {
        const off = side * (9 + rnd() * 6) * U, x = s.x - s.ty * off + (rnd() - 0.5) * 4, y = s.y + s.tx * off;
        ctx.strokeStyle = 'rgba(210,255,246,0.45)'; ctx.lineWidth = 1.2 * U; ell(ctx, x + 1, y + 1.5, 8 * U, 5.5 * U); ctx.stroke();
        flatStone(ctx, x, y, (5 + rnd() * 2) * U, rnd, rnd() < 0.5 ? '#b9ad99' : '#a99c88');
      }
    }
  }
  const nearLane = (x, y) => laneDist(lanes, x, y) < 42 * U;
  // lily pads (giant water lilies and small ones)
  for (let i = 0, made = 0; i < 400 && made < 26; i++) {
    const x = bx0 + rnd() * (bx1 - bx0), y = by0 + rnd() * (by1 - by0);
    if (!inside(x, y) || nearLane(x, y)) continue;
    const depth = Math.min(...shapes.map((s) => shapeDepth(s, x, y)));
    if (depth < 8 * U) continue;
    made++;
    const big = rnd() < 0.4, R = (big ? 9 + rnd() * 7 : 4 + rnd() * 3) * U;
    ctx.fillStyle = 'rgba(6,50,56,0.35)'; ell(ctx, x + R * 0.18, y + R * 0.22, R * 1.02, R * 0.86); ctx.fill();
    if (big) {
      ctx.fillStyle = '#3f8a34'; ell(ctx, x, y, R, R * 0.85); ctx.fill();
      ctx.strokeStyle = 'rgba(30,80,30,0.7)'; ctx.lineWidth = 0.7 * U; ctx.beginPath();
      for (let k = 0; k < 10; k++) { const a = (k / 10) * TAU; ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * R * 0.9, y + Math.sin(a) * R * 0.76); }
      ctx.stroke();
      ctx.strokeStyle = '#b6514a'; ctx.lineWidth = 2.2 * U; ell(ctx, x, y, R, R * 0.85); ctx.stroke();
      ctx.strokeStyle = 'rgba(220,255,190,0.6)'; ctx.lineWidth = 1 * U; ctx.beginPath(); ctx.ellipse(x, y, R * 0.92, R * 0.78, 0, Math.PI * 1.05, Math.PI * 1.6); ctx.stroke();
    } else {
      const a = rnd() * TAU;
      ctx.fillStyle = '#5aa846'; ctx.beginPath(); ctx.moveTo(x, y); ctx.ellipse(x, y, R, R * 0.85, 0, a + 0.35, a + TAU - 0.35); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(200,255,170,0.35)'; ell(ctx, x - R * 0.3, y - R * 0.3, R * 0.4, R * 0.25); ctx.fill();
      if (rnd() < 0.45) {
        ctx.fillStyle = '#ffb3d1'; ctx.beginPath();
        for (let k = 0; k < 6; k++) { const b = (k / 6) * TAU, px = x + Math.cos(b) * 1.6 * U, py = y - 1 * U + Math.sin(b) * 1.3 * U; ctx.moveTo(px + 1.4 * U, py); ctx.arc(px, py, 1.4 * U, 0, TAU); }
        ctx.fill(); ctx.fillStyle = '#ffe14d'; circ(ctx, x, y - 1 * U, 1 * U); ctx.fill();
      }
    }
  }
  // rocks and reeds on the banks
  const edge = [];
  for (const s of shapes) shapeEdge(s, 18 * U, edge);
  for (const e of edge) {
    if (nearLane(e.x, e.y)) continue;
    const r = rnd();
    if (r < 0.1) boulder(ctx, e.x - e.nx * 3 * U, e.y - e.ny * 3 * U, (3 + rnd() * 4) * U, rnd, rnd() < 0.5);
    else if (r < 0.42) {
      const x = e.x + e.nx * 2 * U, y = e.y + e.ny * 2 * U, m = 4 + ((rnd() * 5) | 0);
      ctx.lineCap = 'round';
      for (const [c, lw] of [['#3e6d22', 1.3], ['#a3c860', 0.7]]) {
        ctx.strokeStyle = c; ctx.lineWidth = lw * U; ctx.beginPath();
        for (let j = 0; j < m; j++) { const bx = x + (j - m / 2) * 1.4 * U, L = (6 + ((j * 7919) % 5)) * U, lean = ((j % 3) - 1) * 0.25; ctx.moveTo(bx, y); ctx.quadraticCurveTo(bx, y - L * 0.6, bx + lean * L, y - L); }
        ctx.stroke();
      }
      if (rnd() < 0.5) { ctx.fillStyle = '#6b4222'; rr(ctx, x - 0.8 * U, y - 9 * U, 1.8 * U, 3.6 * U, 0.9 * U); ctx.fill(); }
    }
  }
}

function plaza(ctx, x, y, R, col, rnd, fountain) {
  blurred(ctx, R * 0.12, 'rgba(26,18,12,0.5)', () => { circ(ctx, x + R * 0.04, y + R * 0.06, R * 1.02); ctx.fill(); });
  ctx.fillStyle = '#857a69'; circ(ctx, x, y, R); ctx.fill();
  const inner = fountain ? R * 0.36 : R * 0.42, ringW = Math.max(9, R * 0.105);
  const stones = ['#b8ad97', '#aa9f88', '#c4baa3', '#a09582', '#b3a58c'];
  for (let r0 = inner; r0 < R - 1; r0 += ringW) {
    const r1 = Math.min(R - 1.2, r0 + ringW), rm = (r0 + r1) / 2, n = Math.max(6, Math.round((TAU * rm) / 17)), off = rnd() * TAU;
    for (let i = 0; i < n; i++) {
      const a0 = off + (i / n) * TAU + 0.035, a1 = off + ((i + 1) / n) * TAU - 0.035;
      ctx.beginPath(); ctx.arc(x, y, r1 - 0.6, a0, a1); ctx.arc(x, y, r0 + 0.6, a1, a0, true); ctx.closePath();
      ctx.fillStyle = stones[(rnd() * stones.length) | 0]; ctx.fill();
      ctx.strokeStyle = 'rgba(255,248,230,0.35)'; ctx.lineWidth = 0.7;
      ctx.beginPath(); ctx.arc(x, y, r1 - 1, a0, a1); ctx.stroke();
    }
  }
  // team mosaic ring
  const mr = fountain ? R * 0.64 : R * 0.7, n = Math.round((TAU * mr) / 9);
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * TAU + 0.05, a1 = ((i + 1) / n) * TAU - 0.05;
    ctx.beginPath(); ctx.arc(x, y, mr + 3, a0, a1); ctx.arc(x, y, mr - 3, a1, a0, true); ctx.closePath();
    ctx.fillStyle = i % 2 ? col : mix(col, '#ffffff', 0.45); ctx.fill();
  }
  // curb
  ctx.strokeStyle = '#6b604f'; ctx.lineWidth = 4; circ(ctx, x, y, R - 1); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,244,220,0.45)'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(x - 0.6, y - 0.8, R - 2.2, Math.PI * 0.95, Math.PI * 1.7); ctx.stroke();
  // lighting across the plaza
  const lg = ctx.createLinearGradient(x - R, y - R, x + R, y + R);
  lg.addColorStop(0, 'rgba(255,236,190,0.18)'); lg.addColorStop(0.5, 'rgba(0,0,0,0)'); lg.addColorStop(1, 'rgba(30,14,30,0.22)');
  ctx.fillStyle = lg; circ(ctx, x, y, R); ctx.fill();
  if (fountain) {
    const fr = inner - 1;
    ctx.fillStyle = 'rgba(20,12,18,0.35)'; circ(ctx, x + 2, y + 3, fr + 2); ctx.fill();
    ctx.fillStyle = '#cfc4ad'; circ(ctx, x, y, fr); ctx.fill();
    ctx.strokeStyle = '#8d8270'; ctx.lineWidth = 1.5; ctx.stroke();
    const wr = fr - 6;
    const wg = ctx.createRadialGradient(x - wr * 0.3, y - wr * 0.3, wr * 0.1, x, y, wr);
    wg.addColorStop(0, mix(col, '#e8fffb', 0.55)); wg.addColorStop(0.6, mix(col, '#1fa7a8', 0.45)); wg.addColorStop(1, mix(col, '#0c4f66', 0.5));
    ctx.fillStyle = wg; circ(ctx, x, y, wr); ctx.fill();
    ctx.strokeStyle = 'rgba(10,30,40,0.5)'; ctx.lineWidth = 2; circ(ctx, x, y, wr); ctx.stroke();
    ctx.strokeStyle = 'rgba(235,255,252,0.5)'; ctx.lineWidth = 1;
    for (const k of [0.45, 0.7]) { circ(ctx, x, y, wr * k); ctx.stroke(); }
    // ember emblem
    ctx.save(); ctx.translate(x, y);
    ctx.fillStyle = rgba('#fff3c4', 0.35); circ(ctx, 0, 0, wr * 0.42); ctx.fill();
    ctx.beginPath();
    for (let i = 0; i < 16; i++) { const a = (i / 16) * TAU - Math.PI / 2, r = i % 2 ? wr * 0.17 : wr * 0.36; i ? ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r) : ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
    ctx.closePath(); ctx.fillStyle = GOLD; ctx.fill(); ctx.strokeStyle = '#8a5a14'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = col; circ(ctx, 0, 0, wr * 0.13); ctx.fill();
    ctx.restore();
    // banners and braziers on the rim
    const items = [];
    for (let i = 0; i < 8; i++) items.push({ a: (i / 8) * TAU + 0.2, kind: i % 2 ? 'brazier' : 'banner' });
    items.sort((p, q) => Math.sin(p.a) - Math.sin(q.a));
    for (const it of items) {
      const px = x + Math.cos(it.a) * (R - 6), py = y + Math.sin(it.a) * (R - 6);
      if (it.kind === 'banner') {
        ctx.fillStyle = 'rgba(20,10,20,0.3)';
        ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + 16, py + 12); ctx.lineTo(px + 22, py + 14); ctx.lineTo(px + 4, py + 3); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#4a2e1a'; ctx.lineWidth = 2.2; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px, py - 24); ctx.stroke();
        ctx.fillStyle = GOLD; circ(ctx, px, py - 25, 1.6); ctx.fill();
        ctx.beginPath(); ctx.moveTo(px + 1, py - 23); ctx.lineTo(px + 11, py - 22); ctx.lineTo(px + 11, py - 9); ctx.lineTo(px + 6, py - 12); ctx.lineTo(px + 1, py - 9); ctx.closePath();
        ctx.fillStyle = col; ctx.fill(); ctx.strokeStyle = OUT; ctx.lineWidth = 0.8; ctx.stroke();
        ctx.fillStyle = 'rgba(30,8,30,0.3)'; ctx.fillRect(px + 7, py - 22.5, 4, 11);
        ctx.fillStyle = GOLD; circ(ctx, px + 6, py - 17, 1.8); ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(20,10,20,0.3)'; ell(ctx, px + 3, py + 3, 6, 3.4); ctx.fill();
        ctx.fillStyle = '#6d6252'; rr(ctx, px - 2, py - 7, 4, 8, 1); ctx.fill();
        ctx.fillStyle = '#8f8472'; ell(ctx, px, py - 8, 5.5, 2.6); ctx.fill();
        const eg = ctx.createRadialGradient(px, py - 9, 0, px, py - 9, 14);
        eg.addColorStop(0, 'rgba(255,190,90,0.6)'); eg.addColorStop(1, 'rgba(255,120,40,0)');
        ctx.fillStyle = eg; circ(ctx, px, py - 9, 14); ctx.fill();
        ctx.fillStyle = '#ff7a2a'; ell(ctx, px, py - 8.6, 4, 1.7); ctx.fill();
        ctx.fillStyle = '#ffe07a'; ell(ctx, px - 0.6, py - 9, 2, 0.9); ctx.fill();
      }
    }
  } else {
    ctx.fillStyle = '#6f6556'; circ(ctx, x, y, inner); ctx.fill();
    ctx.strokeStyle = rgba(col, 0.6); ctx.lineWidth = 2; circ(ctx, x, y, inner - 3); ctx.stroke();
  }
}

function terrainBases(ctx, W, H, M, rnd) {
  const U = M.U;
  for (const b of M.bases) {
    const col = teamCol(b.team), g = ctx.createRadialGradient(b.x, b.y, b.r * 0.6, b.x, b.y, b.r * 3.4);
    g.addColorStop(0, rgba(col, 0.2)); g.addColorStop(1, rgba(col, 0));
    ctx.fillStyle = g; ctx.fillRect(b.x - b.r * 3.4, b.y - b.r * 3.4, b.r * 6.8, b.r * 6.8);
    const core = M.cores.find((c) => c.team === b.team) || (b.core ? { x: b.core.x, y: b.core.y } : null);
    if (core) {
      ctx.lineCap = 'round';
      blurred(ctx, 5, 'rgba(30,20,14,0.45)', () => { ctx.beginPath(); ctx.moveTo(b.x + 3, b.y + 4); ctx.lineTo(core.x + 3, core.y + 4); ctx.lineWidth = 46 * U; ctx.stroke(); });
      ctx.strokeStyle = '#8f846f'; ctx.lineWidth = 44 * U; ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(core.x, core.y); ctx.stroke();
      const L = Math.hypot(core.x - b.x, core.y - b.y), tx = (core.x - b.x) / L, ty = (core.y - b.y) / L;
      for (let d = 0; d < L; d += 11 * U) for (let k = -2; k <= 2; k++) {
        const o = k * 8.6 * U + ((d / 11) % 2 ? 4 : 0), x = b.x + tx * d - ty * o, y = b.y + ty * d + tx * o;
        if (Math.abs(o) > 20 * U) continue;
        ctx.fillStyle = ['#b6ab95', '#a89d87', '#c1b6a0'][(rnd() * 3) | 0];
        rr(ctx, x - 3.8 * U, y - 3.8 * U, 7.6 * U, 7.6 * U, 1.5 * U); ctx.fill();
      }
    }
  }
  for (const c of M.cores) plaza(ctx, c.x, c.y, 58 * U, teamCol(c.team), rnd, false);
  for (const b of M.bases) plaza(ctx, b.x, b.y, b.r, teamCol(b.team), rnd, true);
}

function terrainBrush(ctx, W, H, M, rnd) {
  const U = M.U;
  for (const s of M.brush) {
    blurred(ctx, 8 * U, 'rgba(10,26,6,0.55)', () => { ctx.beginPath(); shapePath(ctx, s, 4 * U, 5 * U); ctx.fill(); });
    blurred(ctx, 4 * U, 'rgba(34,62,14,0.95)', () => { ctx.beginPath(); shapePath(ctx, s); ctx.fill(); });
    const bb = shapeBBox(s), T = [], step = 4.2 * U;
    for (let y = bb.y0 - 2; y <= bb.y1 + 2; y += step) for (let x = bb.x0 - 2; x <= bb.x1 + 2; x += step) {
      const px = x + (rnd() - 0.5) * 3.4 * U, py = y + (rnd() - 0.5) * 3.4 * U;
      if (shapeDepth(s, px, py) > -1.5 * U) T.push(px, py, rnd() * 1000);
    }
    ctx.lineCap = 'round';
    const passes = [['#1d3b0b', 2, 1, 0], ['#4a7a1c', 1.4, 0.9, -0.3], ['#7fa832', 1, 0.5, -0.6], ['#cfe070', 0.6, 0.18, -0.8]];
    for (const [c, lw, lm, dy] of passes) {
      ctx.strokeStyle = c; ctx.lineWidth = lw * U; ctx.beginPath();
      for (let i = 0; i < T.length; i += 3) {
        const x = T[i], y = T[i + 1], r2 = mulberry32(T[i + 2] | 0);
        for (let j = 0; j < 5; j++) {
          const lean = (j - 2) * 0.32 + (r2() - 0.5) * 0.3, L = (8 + r2() * 5) * U;
          const bx = x + (j - 2) * 1.2 * U, tx = bx + lean * L, ty = y - L;
          const sx = bx + (tx - bx) * (1 - lm), sy = y + (ty - y) * (1 - lm) + dy * U;
          ctx.moveTo(sx, sy); ctx.quadraticCurveTo(bx + lean * L * 0.3, y - L * 0.6, tx, ty);
        }
      }
      ctx.stroke();
    }
  }
}

const TREE_PALS = [
  { dark: '#113619', mid: '#25672c', light: '#4f9a3a', hi: '#9ad35e' },
  { dark: '#153c18', mid: '#2f7a30', light: '#62b042', hi: '#b6e36c' },
  { dark: '#0d3022', mid: '#1f5e3e', light: '#3f8f55', hi: '#8fd08a' },
  { dark: '#283d12', mid: '#4d6e22', light: '#82a43a', hi: '#cce27c' },
];
const IPE_PALS = [
  { dark: '#7a5410', mid: '#d9a81c', light: '#f7d34a', hi: '#fff3a8' },
  { dark: '#6a2457', mid: '#c4529a', light: '#ec8fc8', hi: '#ffd6ee' },
];
const _lobes = new Map();
function lobeSprite(pal) {
  let c = _lobes.get(pal);
  if (c) return c;
  c = makeCanvas(96, 96);
  const g = c.getContext('2d'), R = 48;
  g.fillStyle = pal.dark; circ(g, R, R, R); g.fill();
  const gr = g.createRadialGradient(R - R * 0.35, R - R * 0.4, R * 0.05, R, R, R);
  gr.addColorStop(0, pal.light); gr.addColorStop(0.6, pal.mid); gr.addColorStop(1, pal.dark);
  g.fillStyle = gr; circ(g, R - R * 0.08, R - R * 0.09, R * 0.88); g.fill();
  _lobes.set(pal, c);
  return c;
}
function canopy(ctx, x, y, R, pal, rnd) {
  const n = 6 + ((rnd() * 4) | 0), lobes = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + rnd() * 0.5, d = R * (0.42 + rnd() * 0.16);
    lobes.push([x + Math.cos(a) * d, y + Math.sin(a) * d * 0.9, R * (0.4 + rnd() * 0.16)]);
  }
  lobes.push([x - R * 0.05, y - R * 0.08, R * 0.56]);
  lobes.sort((p, q) => p[1] + p[0] * 0.3 - (q[1] + q[0] * 0.3));
  ctx.fillStyle = pal.dark; ctx.beginPath();
  for (const [lx, ly, lr] of lobes) { ctx.moveTo(lx + lr * 1.06, ly); ctx.arc(lx, ly, lr * 1.06, 0, TAU); }
  ctx.fill();
  const spr = lobeSprite(pal);
  for (const [lx, ly, lr] of lobes) ctx.drawImage(spr, lx - lr, ly - lr, lr * 2, lr * 2);
  ctx.fillStyle = rgba(pal.hi, 0.55); ctx.beginPath();
  for (const [lx, ly, lr] of lobes) {
    for (let k = 0; k < 3; k++) {
      const a = Math.PI * 1.25 + (rnd() - 0.5) * 1.2, d = lr * (0.3 + rnd() * 0.4), s = lr * (0.1 + rnd() * 0.08);
      const px = lx + Math.cos(a) * d, py = ly + Math.sin(a) * d;
      ctx.moveTo(px + s, py); ctx.ellipse(px, py, s, s * 0.7, -0.6, 0, TAU);
    }
  }
  ctx.fill();
}
function palm(ctx, x, y, R, rnd) {
  const n = 7 + ((rnd() * 3) | 0), a0 = rnd() * TAU, fr = [];
  for (let i = 0; i < n; i++) fr.push(a0 + (i / n) * TAU + (rnd() - 0.5) * 0.35);
  fr.sort((p, q) => Math.sin(p) - Math.sin(q));
  for (const a of fr) {
    const L = R * (0.85 + rnd() * 0.3), ca = Math.cos(a), sa = Math.sin(a);
    const tx = x + ca * L, ty = y + sa * L * 0.8 + L * 0.14, w = R * 0.24, nx = -sa, ny = ca;
    const cx = x + ca * L * 0.55, cy = y + sa * L * 0.5 - L * 0.12;
    ctx.beginPath(); ctx.moveTo(x, y);
    ctx.quadraticCurveTo(cx + nx * w, cy + ny * w, tx, ty);
    ctx.quadraticCurveTo(cx - nx * w, cy - ny * w, x, y);
    ctx.fillStyle = '#245a1f'; ctx.fill();
    ctx.strokeStyle = 'rgba(150,210,90,0.5)'; ctx.lineWidth = 0.7; ctx.beginPath();
    for (let k = 1; k < 7; k++) {
      const t = k / 7, u = 1 - t, px = u * u * x + 2 * u * t * cx + t * t * tx, py = u * u * y + 2 * u * t * cy + t * t * ty, ww = w * 0.8 * (1 - t * 0.6);
      ctx.moveTo(px, py); ctx.lineTo(px + nx * ww + ca * 2, py + ny * ww + sa * 2);
      ctx.moveTo(px, py); ctx.lineTo(px - nx * ww + ca * 2, py - ny * ww + sa * 2);
    }
    ctx.stroke();
    ctx.strokeStyle = '#8cc85a'; ctx.lineWidth = 0.9; ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(cx, cy, tx, ty); ctx.stroke();
  }
  ctx.fillStyle = '#6b4426'; circ(ctx, x, y, R * 0.14); ctx.fill();
  for (let k = 0; k < 3; k++) { const a = k * 2.1 + a0; ctx.fillStyle = '#7a5a24'; circ(ctx, x + Math.cos(a) * R * 0.1, y + Math.sin(a) * R * 0.1, R * 0.08); ctx.fill(); }
}

function terrainWalls(ctx, W, H, M, rnd) {
  const U = M.U;
  if (!M.walls.length) return;
  for (const s of M.walls) blurred(ctx, 18 * U, 'rgba(14,26,10,0.65)', () => { ctx.beginPath(); shapePath(ctx, s, 9 * U, 12 * U); ctx.fill(); });
  for (const s of M.walls) blurred(ctx, 7 * U, 'rgba(22,44,18,0.9)', () => { ctx.beginPath(); shapePath(ctx, s); ctx.fill(); });
  ctx.fillStyle = '#183b1b';
  for (const s of M.walls) { ctx.beginPath(); shapePath(ctx, s); ctx.fill(); }
  const trees = [], rocks = [], bushes = [];
  for (const s of M.walls) {
    const bb = shapeBBox(s), sp = 15 * U;
    for (let y = bb.y0; y <= bb.y1; y += sp) for (let x = bb.x0; x <= bb.x1; x += sp) {
      const px = x + (rnd() - 0.5) * sp * 0.9, py = y + (rnd() - 0.5) * sp * 0.9;
      const d = shapeDepth(s, px, py);
      if (d < 1 * U) continue;
      const R = Math.min((11 + rnd() * 12) * U, d + 7 * U);
      if (R < 6 * U) continue;
      trees.push({ x: px, y: py, R, k: rnd() });
    }
    const E = shapeEdge(s, 9 * U, []);
    for (const e of E) {
      if (e.x < -5 || e.y < -5 || e.x > W + 5 || e.y > H + 5) continue;
      const r = rnd();
      if (r < 0.12) rocks.push({ x: e.x + e.nx * 2 * U, y: e.y + e.ny * 2 * U, R: (3 + rnd() * 4.5) * U, m: rnd() < 0.55 });
      else if (r < 0.75) bushes.push({ x: e.x + e.nx * 1.5 * U, y: e.y + e.ny * 1.5 * U, R: (4 + rnd() * 4) * U });
    }
  }
  trees.sort((a, b) => a.y - b.y);
  bushes.sort((a, b) => a.y - b.y);
  // ground shadows of the canopies
  ctx.fillStyle = 'rgba(8,22,8,0.35)'; ctx.beginPath();
  for (const t of trees) { ctx.moveTo(t.x + t.R * 0.3 + t.R, t.y + t.R * 0.4); ctx.ellipse(t.x + t.R * 0.3, t.y + t.R * 0.4, t.R, t.R * 0.85, 0, 0, TAU); }
  ctx.fill();
  for (const b of bushes) canopy(ctx, b.x, b.y, b.R, TREE_PALS[1], rnd);
  for (const r of rocks) boulder(ctx, r.x, r.y, r.R, rnd, r.m);
  for (const t of trees) {
    if (t.k < 0.12 && t.R < 17 * U) palm(ctx, t.x, t.y, t.R * 1.25, rnd);
    else if (t.k > 0.955) canopy(ctx, t.x, t.y, t.R, IPE_PALS[t.k > 0.985 ? 1 : 0], rnd);
    else canopy(ctx, t.x, t.y, t.R, TREE_PALS[((t.k * 97) | 0) % TREE_PALS.length], rnd);
  }
}

function terrainLight(ctx, W, H) {
  ctx.globalCompositeOperation = 'soft-light';
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, 'rgba(255,196,120,0.75)'); g.addColorStop(0.5, 'rgba(255,170,100,0.25)'); g.addColorStop(1, 'rgba(70,40,130,0.55)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.globalCompositeOperation = 'source-over';
  const h = ctx.createRadialGradient(0, 0, 0, 0, 0, W * 0.75);
  h.addColorStop(0, 'rgba(255,214,150,0.14)'); h.addColorStop(1, 'rgba(255,214,150,0)');
  ctx.fillStyle = h; ctx.fillRect(0, 0, W, H);
  const e = 60 * (W / 2400);
  for (const [x0, y0, x1, y1, rx, ry, rw, rh] of [[0, 0, e, 0, 0, 0, e, H], [W, 0, W - e, 0, W - e, 0, e, H], [0, 0, 0, e, 0, 0, W, e], [0, H, 0, H - e, 0, H - e, W, e]]) {
    const lg = ctx.createLinearGradient(x0, y0, x1, y1);
    lg.addColorStop(0, 'rgba(8,18,8,0.45)'); lg.addColorStop(1, 'rgba(8,18,8,0)');
    ctx.fillStyle = lg; ctx.fillRect(rx, ry, rw, rh);
  }
}

// ================================================================== MINIMAP
export function renderMinimap(ctx, MAP, size) {
  if (!ctx) return;
  MAP = MAP || {};
  size = size || 200;
  const W = num(+(MAP.width || MAP.w || MAP.size), 2400) || 2400;
  const U = W / 2400;
  let M;
  try { M = readMap(MAP, U); } catch (err) { return; }
  const s = size / W;
  ctx.save();
  try {
    ctx.scale(s, s);
    const g = ctx.createLinearGradient(0, 0, W, W);
    g.addColorStop(0, '#5f9a3c'); g.addColorStop(1, '#3d7431');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, W);
    for (const b of M.bases) {
      const rg = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.r * 3);
      rg.addColorStop(0, rgba(teamCol(b.team), 0.4)); rg.addColorStop(1, rgba(teamCol(b.team), 0));
      ctx.fillStyle = rg; ctx.fillRect(b.x - b.r * 3, b.y - b.r * 3, b.r * 6, b.r * 6);
    }
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = '#c9774a'; ctx.lineWidth = 56 * U; ctx.beginPath();
    for (const l of M.lanes) polyline(ctx, l);
    ctx.stroke();
    ctx.fillStyle = '#2bb3c2'; ctx.beginPath(); for (const r of M.river) shapePath(ctx, r); ctx.fill();
    for (const rl of M.riverLines) { ctx.strokeStyle = '#2bb3c2'; ctx.lineWidth = rl.w; ctx.beginPath(); polyline(ctx, rl.pts); ctx.stroke(); }
    ctx.fillStyle = '#6f9a2c'; ctx.beginPath(); for (const b of M.brush) shapePath(ctx, b); ctx.fill();
    ctx.fillStyle = '#1b4220'; ctx.beginPath(); for (const w of M.walls) shapePath(ctx, w); ctx.fill();
    ctx.strokeStyle = 'rgba(120,180,90,0.35)'; ctx.lineWidth = 6 * U; ctx.beginPath(); for (const w of M.walls) shapePath(ctx, w, -3 * U, -3 * U); ctx.stroke();
    for (const b of M.bases) { ctx.fillStyle = '#b9ae98'; circ(ctx, b.x, b.y, b.r * 0.8); ctx.fill(); ctx.fillStyle = teamCol(b.team); circ(ctx, b.x, b.y, b.r * 0.45); ctx.fill(); }
    for (const c of M.camps) {
      ctx.fillStyle = c.kind === 'boss' ? '#ff9b3a' : c.kind === 'buff' ? '#ffd35c' : '#e6c08a';
      circ(ctx, c.x, c.y, (c.kind === 'boss' ? 30 : c.kind === 'buff' ? 24 : 18) * U); ctx.fill();
      ctx.strokeStyle = 'rgba(30,18,10,0.8)'; ctx.lineWidth = 5 * U; ctx.stroke();
    }
  } catch (err) { if (typeof console !== 'undefined') console.warn('[art] minimap', err); }
  ctx.restore();
  ctx.strokeStyle = 'rgba(20,14,10,0.9)'; ctx.lineWidth = 2; ctx.strokeRect(1, 1, size - 2, size - 2);
  ctx.strokeStyle = 'rgba(255,220,150,0.35)'; ctx.lineWidth = 1; ctx.strokeRect(2.5, 2.5, size - 5, size - 5);
}

// ================================================================== HEROES
const ROLE_MAP = {
  tanque: 'tanque', tank: 'tanque', lutador: 'lutador', lutadora: 'lutador', fighter: 'lutador', bruiser: 'lutador',
  mago: 'mago', maga: 'mago', mage: 'mago', atirador: 'atirador', atiradora: 'atirador', marksman: 'atirador', archer: 'atirador',
  suporte: 'suporte', support: 'suporte', assassino: 'assassino', assassina: 'assassino', assassin: 'assassino',
};
const SKIN = ['#f3d0ab', '#e6b68a', '#d29b6c', '#b97d51', '#95603c', '#74472b', '#58341f'];
const HAIR = ['#17100e', '#2b1810', '#43261a', '#5e3420', '#7e4422', '#1f1712'];
const FALLBACK = [['#e0663a', '#ffd166'], ['#3aa37a', '#f4f1de'], ['#8b5ad6', '#7fd3ff'], ['#d9a52b', '#ff8fab'], ['#2f8fc9', '#b8f28b']];
const ELEM = { fire: '#ff8a2a', water: '#5fd4ff', wind: '#f2d6a2', leaf: '#8fe06a', storm: '#b9f0ff', shadow: '#b48cff' };

const _specW = new WeakMap();
const _specK = new Map();
function heroSpec(def) {
  if (!def || typeof def !== 'object') def = {};
  let s = _specW.get(def);
  if (s) return s;
  const c = def.colors || {};
  const key = [def.id, def.name, def.role, c.main, c.accent, def.look].join('|');
  s = _specK.get(key);
  if (!s) { s = buildSpec(def); _specK.set(key, s); }
  _specW.set(def, s);
  return s;
}

function buildSpec(def) {
  const abil = Array.isArray(def.abilities) ? def.abilities.map((a) => (a && a.name) || '').join(' ') : '';
  const T = normTxt([def.look, def.title, def.name, abil].filter(Boolean).join(' . '));
  const seed = hashStr(normTxt(def.id || def.name || def.look || 'brasa'));
  const rnd = mulberry32(seed);
  const has = (re) => re.test(T);
  const role = ROLE_MAP[normTxt(def.role)] || (def.melee === false ? 'mago' : 'lutador');
  const fb = FALLBACK[seed % FALLBACK.length];
  const main = validColor((def.colors || {}).main) || fb[0];
  const acc = validColor((def.colors || {}).accent) || fb[1];
  const S = { role, main, acc, melee: def.melee != null ? !!def.melee : (role === 'tanque' || role === 'lutador' || role === 'assassino') };
  S.mainD = shade(main, -0.38); S.mainL = shade(main, 0.3); S.accD = shade(acc, -0.35); S.accL = shade(acc, 0.35);
  // skin
  const old = has(/\b(vo|vovo|avo|senhora|idosa?|velh[ao]|anciao?|ancia)\b/);
  if (has(/pele (escura|negra|preta)|dark skin/)) S.skin = SKIN[5 + (seed % 2)];
  else if (has(/pele (clara|branca)|pale skin/)) S.skin = SKIN[seed % 2];
  else if (has(/pele morena|moren/)) S.skin = SKIN[2 + (seed % 3)];
  else S.skin = SKIN[seed % SKIN.length];
  S.skinD = shade(S.skin, -0.25);
  // hair
  S.hair = old || has(/coque branco|cabelo branco|grisalh|prateado/) ? '#ece6da' : has(/ruiv/) ? '#a8431e' : has(/loir/) ? '#d9a94a' : HAIR[(seed >>> 3) % HAIR.length];
  S.hairD = shade(S.hair, -0.35);
  S.hairStyle = has(/careca|calvo/) ? 'bald' : has(/tranca|trancas/) ? 'braid' : has(/coque/) ? 'bun' : has(/cacheado|crespo|afro|cachos/) ? 'curly'
    : has(/rabo de cavalo/) ? 'ponytail' : has(/espetad|moicano/) ? 'spiky' : has(/cabelo (longo|comprido)/) ? 'long'
    : ['short', 'curly', 'ponytail', 'short', 'spiky', 'bun', 'long'][(seed >>> 5) % 7];
  // headgear
  S.gear = 'none';
  if (has(/chapeu (de couro|em meia-lua)|meia-lua amarel|cangace|vaqueir/)) S.gear = 'leather';
  else if (has(/chapeu de plumas|plumas|cocar/)) S.gear = 'plumes';
  else if (has(/chapeu|palha/)) { S.gear = 'straw'; S.wideHat = has(/largo|aba larga/); }
  else if (has(/\bbone\b/)) S.gear = 'cap';
  else if (has(/lenco[^.,]{0,20}cabeca|turbante/)) S.gear = 'kerchief';
  else if (has(/coruja/)) S.gear = 'owl';
  else if (has(/capuz/)) S.gear = 'hood';
  else if (has(/elmo|capacete/)) S.gear = 'helmet';
  else if (has(/bandana|faixa na testa/)) S.gear = 'band';
  else if (role === 'tanque') S.gear = 'helmet';
  else if (role === 'lutador') S.gear = 'band';
  S.hatCol = S.gear === 'straw' ? (has(/amarel/) ? mix(acc, '#e8c070', 0.35) : has(/areia/) ? mix(acc, '#d9b77a', 0.3) : '#dcb86a')
    : S.gear === 'leather' ? (has(/amarel/) ? mix(acc, '#a8743a', 0.25) : '#8f5b2e')
    : S.gear === 'kerchief' ? (has(/lenco branco/) ? '#f3efe6' : acc)
    : S.gear === 'cap' ? main : S.gear === 'owl' ? main : S.gear === 'plumes' ? main : S.gear === 'helmet' ? '#a7b0b8' : main;
  // back / body accessories
  S.back = has(/girandola|rojoes|foguete/) ? 'rockets' : has(/vitoria-regia|vitoria regia/) ? 'leafcape' : has(/vela triangular|\bvela\b/) ? 'sail'
    : has(/\bleques?\b/) ? 'fan' : has(/asas|capa de penas/) ? 'wings' : has(/\bcapa\b|manto/) ? 'cape' : 'none';
  S.kite = has(/\bpipa\b/);
  S.berrante = has(/berrante/);
  S.shawl = has(/\bxale\b|poncho/);
  S.neckScarf = has(/lenco[^.,]{0,25}pescoco|cachecol/);
  S.cord = has(/corda[^.,]{0,25}cintura|capoeira/);
  S.plaid = has(/xadrez/);
  S.shorts = has(/bermuda|short/);
  // build
  const big = has(/parrud|robust|grandalh|forte|enorme/), small = has(/baixinh|magr|pequen|moleque|crianca/);
  // element
  S.element = has(/redemoinho|poeira|ventania|\bvento/) ? 'wind' : has(/fogo|faisca|rojao|brasa|fogueira|chama/) ? 'fire'
    : has(/agua|igapo|\brio\b|chuva|onda/) ? 'water' : has(/folha|arruda|erva|planta|cipo/) ? 'leaf' : has(/raio|trovao/) ? 'storm' : has(/sombra|noite|agouro/) ? 'shadow' : null;
  S.elemCol = S.element ? (S.element === 'wind' && has(/areia|poeira/) ? acc : ELEM[S.element]) : acc;
  // weapon
  let w;
  switch (role) {
    case 'tanque': w = has(/relho|chicote|laco/) ? 'whip' : has(/martelo|marreta/) ? 'hammer' : 'club'; S.shield = true; break;
    case 'lutador': w = has(/capoeira|punho|soco|luva|ginga/) ? 'fists' : has(/machad/) ? 'axe' : has(/lanca|tridente/) ? 'spear' : has(/clava|borduna|tacape|porrete/) ? 'club' : 'machete'; break;
    case 'mago': w = has(/rojao|fogos|fogueteir|faisca|girandola/) ? 'sparkler' : has(/cajado|bastao/) ? 'staff' : 'orb'; break;
    case 'atirador': w = has(/estilingue|baladeira|bodoque|atiradeira/) ? 'sling' : has(/arpao/) ? 'harpoon' : has(/zarabatana/) ? 'blowgun' : 'bow'; break;
    case 'suporte': w = has(/tambor|repique|atabaque|pandeiro|tamborim|bateria/) ? 'drum' : has(/arruda|raminho|ramo|galho/) ? 'sprig' : 'charm'; break;
    default: w = has(/garra|coruja/) ? 'claws' : 'daggers';
  }
  S.weapon = w;
  S.kick = w === 'fists' && has(/capoeira|rasteira|meia-lua|ginga/);
  S.wgroup = role === 'tanque' ? 'tank' : w === 'fists' ? 'fists' : (w === 'harpoon' || w === 'spear') ? 'thrust'
    : (w === 'sling' || w === 'bow' || w === 'blowgun') ? 'aim' : (w === 'orb' || w === 'staff' || w === 'sparkler') ? 'cast'
    : w === 'drum' ? 'drum' : (w === 'charm' || w === 'sprig') ? 'charm' : 'swing';
  if (w === 'bow' && S.back === 'none') S.back = 'quiver';
  // body proportions (local units, hero radius 30)
  const B = {
    tanque: { w: 32, sh: -33, hip: -8, headY: -46, headR: 13.5, armW: 9, legW: 9.5, armL: 12, torso: 'barrel' },
    lutador: { w: 23, sh: -31, hip: -9, headY: -45, headR: 14, armW: 7, legW: 7.5, armL: 12, torso: 'reg' },
    mago: { w: 21, sh: -31, hip: 5, headY: -45, headR: 14.5, armW: 6, legW: 6, armL: 11, torso: 'robe' },
    atirador: { w: 20, sh: -30, hip: -9, headY: -44, headR: 14, armW: 6, legW: 6.5, armL: 11.5, torso: 'reg' },
    suporte: { w: 24, sh: -30, hip: -8, headY: -44, headR: 14.5, armW: 6.5, legW: 7, armL: 11, torso: 'round' },
    assassino: { w: 19, sh: -30, hip: -9, headY: -43.5, headR: 13.5, armW: 5.6, legW: 6.2, armL: 11.5, torso: 'reg' },
  }[role];
  const body = Object.assign({}, B);
  if (big) { body.w *= 1.1; body.armW *= 1.08; body.legW *= 1.08; }
  if (small) { body.w *= 0.9; body.sh += 3; body.headY += 4; body.headR += 0.6; body.armL -= 1; }
  if (role === 'mago' && has(/vestido|saia|robe|tunica longa/)) body.torso = 'robe';
  body.robe = body.torso === 'robe';
  S.body = body;
  S.pants = S.shorts ? main : S.cord ? mix(main, '#ffffff', 0.15) : shade(main, -0.45);
  S.pantsD = shade(S.pants, -0.25);
  S.boots = S.cord || S.shorts ? S.skinD : '#3d2717';
  S.torsoPath = torsoPath(body.torso, body.w, body.hip - body.sh);
  const gearTop = { leather: 2.4, plumes: 2.6, straw: 1.6, cap: 1.25, kerchief: 1.3, owl: 1.75, hood: 1.35, helmet: 1.35, band: 1.15, none: 1.2 }[S.gear] || 1.2;
  S.topY = body.headY - body.headR * gearTop - 2;
  return S;
}

const _torsos = new Map();
function torsoPath(kind, w, h) {
  const key = kind + w.toFixed(1) + h.toFixed(1);
  let p = _torsos.get(key);
  if (p) return p;
  p = new Path2D();
  const hw = w / 2, hh = h / 2;
  if (kind === 'robe') {
    p.moveTo(-hw * 0.7, -hh + 3);
    p.quadraticCurveTo(-hw * 0.72, -hh, -hw * 0.38, -hh);
    p.lineTo(hw * 0.38, -hh);
    p.quadraticCurveTo(hw * 0.72, -hh, hw * 0.7, -hh + 3);
    p.lineTo(hw * 1.18, hh - 2);
    p.quadraticCurveTo(hw * 1.22, hh + 1, hw * 0.9, hh + 1);
    p.quadraticCurveTo(hw * 0.45, hh + 3, 0, hh + 1);
    p.quadraticCurveTo(-hw * 0.45, hh + 3, -hw * 0.9, hh + 1);
    p.quadraticCurveTo(-hw * 1.22, hh + 1, -hw * 1.18, hh - 2);
    p.closePath();
  } else if (kind === 'barrel') {
    p.moveTo(-hw * 0.85, -hh);
    p.lineTo(hw * 0.85, -hh);
    p.bezierCurveTo(hw * 1.12, -hh * 0.6, hw * 1.08, hh * 0.7, hw * 0.78, hh);
    p.lineTo(-hw * 0.78, hh);
    p.bezierCurveTo(-hw * 1.08, hh * 0.7, -hw * 1.12, -hh * 0.6, -hw * 0.85, -hh);
    p.closePath();
  } else if (kind === 'round') {
    p.moveTo(-hw * 0.8, -hh);
    p.lineTo(hw * 0.8, -hh);
    p.bezierCurveTo(hw * 1.1, -hh * 0.4, hw * 1.05, hh, hw * 0.6, hh);
    p.lineTo(-hw * 0.6, hh);
    p.bezierCurveTo(-hw * 1.05, hh, -hw * 1.1, -hh * 0.4, -hw * 0.8, -hh);
    p.closePath();
  } else {
    p.moveTo(-hw, -hh + 4);
    p.quadraticCurveTo(-hw, -hh, -hw + 4, -hh);
    p.lineTo(hw - 4, -hh);
    p.quadraticCurveTo(hw, -hh, hw, -hh + 4);
    p.quadraticCurveTo(hw * 0.95, hh * 0.3, hw * 0.76, hh);
    p.lineTo(-hw * 0.76, hh);
    p.quadraticCurveTo(-hw * 0.95, hh * 0.3, -hw, -hh + 4);
    p.closePath();
  }
  _torsos.set(key, p);
  return p;
}

const POSE = { aim: 0, back: false, moving: false, walk: 0, bob: 0, atk: 0, t: 0, detail: false };
// Still pose used to paint the cached head and torso sprites (bob is applied when drawing).
const STILL = { aim: 0, back: false, moving: false, walk: 0, bob: 0, atk: 0, t: 0, detail: false };
const HSPR = 2;
// Per-hero cached part sprite in body units; box (x, y, w, h) in body coordinates.
function heroPart(S, key, x, y, w, h, paint) {
  const m = S._spr || (S._spr = new Map());
  let c = m.get(key);
  if (!c) {
    c = makeCanvas(w * HSPR, h * HSPR);
    const g = c.getContext('2d');
    if (g) {
      g.scale(HSPR, HSPR); g.translate(-x, -y);
      try { paint(g); } catch (err) { if (typeof console !== 'undefined') console.warn('[art] hero part', err); }
    }
    c._x = x; c._y = y; c._w = w; c._h = h;
    m.set(key, c);
  }
  return c;
}
const ARM = { fa: 0, fl: 12, wa: 0, ba: 0, bl: 12, bwa: 0, pull: 0, smear: 0, s0: 0, s1: 0, glow: 0, ext: 0, flash: 0, kick: -1, lash: 0 };

export function drawHero(ctx, e, def, t) {
  if (!ctx || !e) return;
  t = num(t, 0);
  const S = heroSpec(def);
  const r = e.r > 0 ? e.r : 30, k = r / 30, ti = teamIdx(e.team);
  ctx.save();
  ctx.translate(num(e.x, 0), num(e.y, 0));
  heroGround(ctx, e, S, r, ti, t);
  if (e.dead) {
    ctx.scale(k, k);
    ctx.globalAlpha *= 0.55;
    ctx.fillStyle = 'rgba(20,10,20,0.3)'; ell(ctx, 4, 4, 18, 7); ctx.fill();
    ctx.fillStyle = '#8d8a84'; rr(ctx, -9, -26, 18, 30, 8); ctx.fill();
    ctx.strokeStyle = OUT; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#b4b0a6'; rr(ctx, -9, -26, 9, 30, 6); ctx.fill();
    ctx.strokeStyle = '#4b4842'; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.moveTo(0, -20); ctx.lineTo(0, -6); ctx.moveTo(-5, -15); ctx.lineTo(5, -15); ctx.stroke();
    ctx.fillStyle = ti < 2 ? TEAM_COLORS[ti] : NEUTRAL; circ(ctx, 0, -38 - Math.sin(t * 2) * 3, 4); ctx.fill();
    ctx.restore();
    return;
  }
  const face = num(e.face, 0), fc = Math.cos(face), fs = Math.sin(face), flip = fc < 0 ? -1 : 1;
  const Pz = POSE;
  Pz.aim = Math.atan2(fs, Math.abs(fc));
  Pz.back = fs < -0.62;
  Pz.moving = !!e.moving;
  const ph = typeof e.id === 'number' ? e.id * 1.7 : 0;
  Pz.walk = t * 10.5 + ph;
  Pz.bob = Pz.moving ? Math.abs(Math.sin(Pz.walk)) * 2.2 : Math.sin(t * 2.4 + ph) * 0.7;
  Pz.atk = e.atk > 0 ? Math.min(1, e.atk) : 0;
  Pz.t = t + ph; Pz.detail = false;
  if (e.stun) { Pz.moving = false; Pz.atk = 0; Pz.bob = 0.8; }
  ctx.scale(k * flip, k);
  LX = -flip;
  paintHero(ctx, S, Pz);
  ctx.restore();
  heroStatus(ctx, e, S, k, ti, t);
}

const _ground = new Map();
function groundSprite(ti, me, r) {
  const key = ti * 2 + (me ? 1 : 0) + '|' + Math.round(r);
  let c = _ground.get(key);
  if (!c) {
    const col = ti < 2 ? TEAM_COLORS[ti] : NEUTRAL, R = r + 3;
    c = makeCanvas(R * 4, R * 4);
    const g = c.getContext('2d');
    g.scale(2, 2); g.translate(R, R);
    g.fillStyle = rgba(col, 0.14); circ(g, 0, 0, r); g.fill();
    g.fillStyle = 'rgba(18,8,22,0.16)'; ell(g, r * 0.22, r * 0.24, r * 0.9, r * 0.5); g.fill();
    g.fillStyle = 'rgba(18,8,22,0.24)'; ell(g, r * 0.12, r * 0.2, r * 0.58, r * 0.3); g.fill();
    circ(g, 0, 0, r);
    if (me) {
      g.lineWidth = 3.4; g.strokeStyle = GOLD; g.stroke();
      g.lineWidth = 1.4; g.strokeStyle = rgba(col, 0.95); circ(g, 0, 0, r - 3.4); g.stroke();
    } else { g.lineWidth = 2.4; g.strokeStyle = rgba(col, 0.92); g.stroke(); }
    c._R = R;
    _ground.set(key, c);
  }
  return c;
}
function heroGround(ctx, e, S, r, ti, t) {
  const col = ti < 2 ? TEAM_COLORS[ti] : NEUTRAL;
  const gs = groundSprite(ti, !!e.me, r);
  ctx.drawImage(gs, -gs._R, -gs._R, gs._R * 2, gs._R * 2);
  if (e.recall) {
    const pr = (t * 0.8) % 1;
    ctx.strokeStyle = rgba(col, 0.7 * (1 - pr)); ctx.lineWidth = 2; circ(ctx, 0, 0, r * (0.4 + pr * 0.9)); ctx.stroke();
  }
  const f = num(e.face, 0), cx = Math.cos(f), cy = Math.sin(f), R0 = r + 1.5, R1 = r + 8;
  ctx.fillStyle = e.me ? GOLD : col;
  ctx.beginPath(); ctx.moveTo(cx * R1, cy * R1); ctx.lineTo(cx * R0 - cy * 5, cy * R0 + cx * 5); ctx.lineTo(cx * R0 + cy * 5, cy * R0 - cx * 5); ctx.closePath(); ctx.fill();
  if (S.element === 'wind') {
    ctx.strokeStyle = rgba(S.elemCol, 0.55); ctx.lineWidth = 2.2; ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) { const a = t * 6 + i * 2.1; ctx.beginPath(); ctx.ellipse(0, 2, r * (0.75 + i * 0.12), r * (0.4 + i * 0.06), 0, a, a + 1.6); ctx.stroke(); }
  }
  if (e.slow) {
    ctx.fillStyle = 'rgba(170,228,255,0.45)'; ell(ctx, 0, 6, r * 0.85, r * 0.42); ctx.fill();
    ctx.strokeStyle = 'rgba(235,252,255,0.9)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = '#e8fbff'; ctx.strokeStyle = '#4fa8d6'; ctx.lineWidth = 1;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU + 0.3, x = Math.cos(a) * r * 0.75, y = 6 + Math.sin(a) * r * 0.36, h = 5 + (i % 3) * 2;
      ctx.beginPath(); ctx.moveTo(x - 2.4, y); ctx.lineTo(x, y - h); ctx.lineTo(x + 2.4, y); ctx.lineTo(x, y + 1.5); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
  }
}

let _shieldG = null, _recallC = [];
function heroStatus(ctx, e, S, k, ti, t) {
  const x = num(e.x, 0), y = num(e.y, 0), B = S.body;
  if (e.recall) {
    const col = ti < 2 ? TEAM_COLORS[ti] : NEUTRAL;
    let c = _recallC[ti];
    if (!c) {
      c = makeCanvas(48, 192); const g = c.getContext('2d');
      const lg = g.createLinearGradient(0, 0, 0, 192);
      lg.addColorStop(0, rgba(col, 0)); lg.addColorStop(0.55, rgba(col, 0.35)); lg.addColorStop(1, rgba(mix(col, '#ffffff', 0.55), 0.95));
      g.fillStyle = lg;
      for (let i = 0; i < 6; i++) { const w = 48 * (1 - i / 6); g.globalAlpha = 0.3; g.fillRect(24 - w / 2, 0, w, 192); }
      _recallC[ti] = c;
    }
    const pa = ctx.globalAlpha, pc = ctx.globalCompositeOperation;
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = pa * (0.75 + Math.sin(t * 8) * 0.2);
    ctx.drawImage(c, x - 26 * k, y - 150 * k, 52 * k, 158 * k);
    ctx.fillStyle = mix(col, '#ffffff', 0.5);
    for (let i = 0; i < 5; i++) { const p = (t * 0.7 + i * 0.2) % 1; ctx.fillRect(x + Math.sin(i * 2.3 + t) * 14 * k - 1.5, y - p * 120 * k, 3, 3); }
    ctx.globalAlpha = pa; ctx.globalCompositeOperation = pc;
  }
  if (e.shield) {
    if (!_shieldG) {
      _shieldG = ctx.createRadialGradient(-0.3, -0.35, 0.1, 0, 0, 1);
      _shieldG.addColorStop(0, 'rgba(255,255,240,0.04)'); _shieldG.addColorStop(0.75, 'rgba(255,246,200,0.1)'); _shieldG.addColorStop(1, 'rgba(255,240,180,0.42)');
    }
    const cy = y + (B.headY * 0.5) * k, R = 38 * k;
    ctx.save(); ctx.translate(x, cy); ctx.scale(R, R * 1.08);
    ctx.fillStyle = _shieldG; circ(ctx, 0, 0, 1); ctx.fill();
    ctx.lineWidth = 1.6 / R; ctx.strokeStyle = 'rgba(255,246,206,0.85)'; ctx.stroke();
    ctx.lineWidth = 2.6 / R; ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    const a = t * 1.5; ctx.beginPath(); ctx.arc(0, 0, 0.9, a, a + 0.7); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, 0.78, Math.PI * 1.1, Math.PI * 1.4); ctx.stroke();
    ctx.restore();
  }
  if (e.stun) {
    const sy = y + (S.topY - 5) * k;
    for (let i = 0; i < 3; i++) {
      const a = t * 4 + (i * TAU) / 3, sx = x + Math.cos(a) * 15 * k, syy = sy + Math.sin(a) * 4.5 * k;
      star(ctx, sx, syy, (3.6 + Math.sin(a) * 0.8) * k, i === 1 ? '#fff6b0' : GOLD, a);
    }
  }
}

function computeArms(S, Pz) {
  const A = ARM, a = Pz.atk, aim = Pz.aim, B = S.body;
  const sway = Pz.moving ? Math.sin(Pz.walk) * 0.3 : Math.sin(Pz.t * 2.2) * 0.05;
  A.fl = B.armL; A.bl = B.armL; A.pull = 0; A.smear = 0; A.glow = 0; A.ext = 0; A.flash = 0; A.kick = -1; A.lash = 0;
  A.ba = 1.7 - sway; A.bwa = 0;
  switch (S.wgroup) {
    case 'swing': {
      const s = swingCurve(a);
      A.fa = 0.85 + aim * 0.4 + sway * 0.6 + s * 1.0;
      A.wa = aim - 0.8 + s * 1.55;
      if (S.weapon === 'daggers' || S.weapon === 'claws') { A.ba = 1.3 - sway - (a > 0.5 ? Math.sin((a - 0.5) * 2 * Math.PI) * 1.4 : 0); A.bwa = A.ba - 1.2; }
      if (a > 0.3 && a < 0.82) { A.smear = 1 - Math.abs(a - 0.52) / 0.3; A.s0 = aim - 0.8 - 1.55; A.s1 = A.wa; }
      break;
    }
    case 'thrust': {
      const th = a > 0 ? (a < 0.35 ? (-a / 0.35) * 5 : a < 0.55 ? -5 + ((a - 0.35) / 0.2) * 15 : 10 * (1 - (a - 0.55) / 0.45)) : 0;
      A.fa = aim + 0.55 + sway * 0.3; A.wa = aim; A.ext = th; A.ba = aim + 0.9; A.flash = a > 0.45 && a < 0.7 ? 1 : 0;
      break;
    }
    case 'fists': {
      const p = a > 0 ? Math.sin(Math.min(1, a / 0.6) * Math.PI) : 0;
      A.fa = 0.9 + sway * 0.8 - p * (0.9 - aim * 0.5); A.fl = B.armL + p * 4; A.ba = 1.2 - sway * 0.8; A.wa = 0;
      if (S.kick && a > 0) { A.kick = a; A.fa = -0.6 - p * 0.4; A.ba = -2.4 + p * 0.3; A.fl = B.armL; }
      break;
    }
    case 'aim': {
      A.fa = aim; A.wa = aim; A.fl = B.armL + 1.5;
      A.pull = a > 0 && a < 0.55 ? (a / 0.55) * 9 : 0;
      A.ba = aim; A.bl = B.armL;
      A.flash = a > 0.5 && a < 0.72 ? 1 - Math.abs(a - 0.6) / 0.12 : 0;
      break;
    }
    case 'cast': {
      const c = a > 0 ? Math.sin(Math.min(1, a / 0.55) * Math.PI * 0.5) * (a > 0.8 ? (1 - a) / 0.2 : 1) : 0;
      const rest = S.weapon === 'staff' ? 1.25 : S.weapon === 'sparkler' ? 0.3 : 0.7, wrest = S.weapon === 'staff' ? -1.4 : S.weapon === 'sparkler' ? -1.1 : 0;
      A.fa = rest * (1 - c) + (aim - 0.1) * c + sway * 0.4;
      A.wa = wrest * (1 - c) + aim * c;
      A.glow = a > 0 ? Math.sin(a * Math.PI) : 0;
      A.ba = 1.5 - sway - c * 0.6;
      break;
    }
    case 'drum': {
      const s = a > 0 ? (a < 0.4 ? -a / 0.4 : a < 0.55 ? -1 + ((a - 0.4) / 0.15) * 2 : 1 - (a - 0.55) / 0.45) : Math.sin(Pz.t * 6) * 0.15;
      A.fa = 0.6 + s * 0.55; A.wa = -0.4 + s * 0.8; A.fl = B.armL - 1;
      A.ba = 0.9 - s * 0.4; A.bwa = -0.2 - s * 0.6; A.bl = B.armL - 1;
      A.glow = a > 0.5 ? Math.max(0, 1 - (a - 0.5) / 0.4) : 0;
      break;
    }
    case 'charm': {
      const c = a > 0 ? Math.sin(a * Math.PI) : 0;
      A.fa = 0.45 + aim * 0.3 - c * 1.3 + sway * 0.4; A.wa = Math.PI / 2; A.glow = c; A.ba = 1.6 - sway;
      break;
    }
    case 'tank': {
      const s = swingCurve(a);
      A.fa = 0.3 + aim * 0.35 + sway * 0.25; A.ext = a > 0.3 && a < 0.75 ? Math.sin(((a - 0.3) / 0.45) * Math.PI) * 4 : 0;
      A.ba = -2.15 + (s > 0 ? s * 1.75 : s * 0.45); A.bwa = A.ba + 0.55 + (s > 0 ? s * 0.4 : 0);
      if (S.weapon === 'whip') { A.lash = a > 0.3 && a < 0.85 ? Math.sin(((a - 0.3) / 0.55) * Math.PI) : 0; A.bwa = A.ba + 0.9; }
      if (a > 0.3 && a < 0.82 && S.weapon !== 'whip') { A.smear = 1 - Math.abs(a - 0.52) / 0.3; A.s0 = -2.4; A.s1 = A.ba; }
      break;
    }
  }
}

function paintHero(ctx, S, Pz) {
  const a = Pz.atk;
  let dx = 0;
  if (a > 0) {
    if (S.melee) { if (a > 0.3 && a < 0.8) dx = Math.sin(((a - 0.3) / 0.5) * Math.PI) * 3; }
    else if (a > 0.5 && a < 0.9) dx = -Math.sin(((a - 0.5) / 0.4) * Math.PI) * 2;
  }
  if (dx) ctx.translate(dx, 0);
  computeArms(S, Pz);
  if (Pz.back) heroFront(ctx, S, Pz);
  else heroBackGear(ctx, S, Pz);
  heroLegs(ctx, S, Pz);
  heroBackArm(ctx, S, Pz);
  if (Pz.detail) heroTorso(ctx, S, Pz);
  else {
    const B = S.body, hw = B.w / 2;
    const c = heroPart(S, 't' + LX, -hw - 16, B.sh - 12, B.w + 32, B.hip - B.sh + 28, (g) => heroTorso(g, S, STILL, 1));
    ctx.drawImage(c, c._x, c._y - Pz.bob, c._w, c._h);
    if (S.neckScarf) heroTorso(ctx, S, Pz, 2);
  }
  if (Pz.back) heroBackGear(ctx, S, Pz);
  if (Pz.detail) heroHead(ctx, S, Pz);
  else {
    const B = S.body, R = B.headR, hx = S.role === 'assassino' ? 2.5 : 0;
    STILL.back = Pz.back;
    const c = heroPart(S, 'h' + LX + (Pz.back ? 'b' : 'f'), hx - 2.6 * R, B.headY - 3.1 * R, 5 * R, 5.9 * R, (g) => heroHead(g, S, STILL));
    ctx.drawImage(c, c._x, c._y - Pz.bob, c._w, c._h);
  }
  if (!Pz.back) heroFront(ctx, S, Pz);
  if (dx) ctx.translate(-dx, 0);
}

function heroLegs(ctx, S, Pz) {
  const B = S.body;
  const st = Pz.moving ? Math.sin(Pz.walk) : 0;
  if (B.robe) {
    const o = st * 3;
    ctx.lineWidth = 1.6; ctx.strokeStyle = OUT;
    ctx.fillStyle = shade(S.boots, -0.2); ell(ctx, -4 - o, 6, 4.4, 2.6); ctx.fill(); ctx.stroke();
    ctx.fillStyle = S.boots; ell(ctx, 5 + o, 6, 4.4, 2.6); ctx.fill(); ctx.stroke();
    return;
  }
  const hy = B.hip - Pz.bob * 0.5;
  const l1 = Pz.moving ? Math.max(0, Math.cos(Pz.walk)) * 2.4 : 0, l2 = Pz.moving ? Math.max(0, -Math.cos(Pz.walk)) * 2.4 : 0;
  const bx = -4 - st * 5, by = 6 - l2;
  let fx = 4 + st * 5, fy = 6 - l1;
  if (A_kick(S)) {
    const p = Math.sin(Math.min(1, ARM.kick / 0.7) * Math.PI);
    const ang = Math.PI / 2 - p * (Math.PI / 2 + 0.5 - Pz.aim * 0.5), L = 16;
    fx = 3.5 + Math.cos(ang) * L; fy = hy + Math.sin(ang) * L;
    if (p > 0.2) {
      ctx.fillStyle = rgba(S.acc, 0.45 * p);
      ctx.beginPath(); ctx.arc(3.5, hy, L + 5, Math.PI / 2, ang, true); ctx.arc(3.5, hy, L - 4, ang, Math.PI / 2); ctx.closePath(); ctx.fill();
    }
  }
  limb(ctx, -3.5, hy, bx, by, B.legW, S.pantsD);
  ctx.fillStyle = shade(S.boots, -0.15); ell(ctx, bx + 1.5, by + 0.5, B.legW * 0.72, B.legW * 0.46); ctx.lineWidth = 1.5; ctx.strokeStyle = OUT; ctx.stroke(); ctx.fill();
  limb(ctx, 3.5, hy, fx, fy, B.legW, S.pants);
  if (S.shorts) limb(ctx, fx + (3.5 - fx) * 0.45, fy + (hy - fy) * 0.45, fx, fy, B.legW * 0.8, S.skin);
  ctx.fillStyle = S.boots; ell(ctx, fx + 1.5, fy + 0.5, B.legW * 0.72, B.legW * 0.46); ctx.lineWidth = 1.5; ctx.strokeStyle = OUT; ctx.stroke(); ctx.fill();
}
const A_kick = (S) => S.kick && ARM.kick > 0;

const STATIC_BACK = { fan: 1, leafcape: 1, quiver: 1, sail: 1, rockets: 1 };
function heroBackGear(ctx, S, Pz, still) {
  const B = S.body, sh = B.sh - Pz.bob, t = Pz.t;
  if (!still && !Pz.detail && STATIC_BACK[S.back]) {
    if (S.kite && !Pz.back) heroKite(ctx, S, sh, t);
    const c = heroPart(S, 'g' + LX, -44, B.sh - 40, 76, 80, (g) => heroBackGear(g, S, STILL, true));
    ctx.drawImage(c, c._x, c._y - Pz.bob, c._w, c._h);
    if (S.back === 'rockets') {
      for (let i = -2; i <= 2; i++) {
        const a = -Math.PI / 2 + i * 0.38 - 0.25, L = 25 + (i % 2) * 3, fl = Math.sin(t * 20 + i * 3) * 0.5 + 0.5;
        ctx.fillStyle = rgba('#ffe58a', 0.6 + fl * 0.4); circ(ctx, -7 + Math.cos(a) * L, sh + 6 + Math.sin(a) * L, 1.2 + fl * 1.2); ctx.fill();
      }
    }
    return;
  }
  if (S.kite && !Pz.back && !still) heroKite(ctx, S, sh, t);
  heroBackGearBody(ctx, S, Pz, B, sh, t, still);
}
function heroKite(ctx, S, sh, t) {
  {
    const kx = -34 + Math.sin(t * 1.3) * 4, ky = -78 + Math.sin(t * 1.9) * 5;
    ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 0.9;
    ctx.beginPath(); ctx.moveTo(10, sh + 14); ctx.quadraticCurveTo(-10, -50, kx, ky + 9); ctx.stroke();
    ctx.save(); ctx.translate(kx, ky); ctx.rotate(Math.sin(t * 2.3) * 0.15);
    ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(7.5, 0); ctx.lineTo(0, 10); ctx.lineTo(-7.5, 0); ctx.closePath();
    solid(ctx, S.acc, 0, 0, 10, 1.6);
    ctx.strokeStyle = rgba(S.accD, 0.9); ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(0, 10); ctx.moveTo(-7.5, 0); ctx.lineTo(7.5, 0); ctx.stroke();
    ctx.strokeStyle = S.main; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(0, 10);
    for (let i = 1; i <= 4; i++) ctx.lineTo(Math.sin(t * 5 + i) * 3, 10 + i * 4.5);
    ctx.stroke();
    ctx.restore();
  }
}
function heroBackGearBody(ctx, S, Pz, B, sh, t, still) {
  switch (S.back) {
    case 'rockets': {
      for (let i = -2; i <= 2; i++) {
        const a = -Math.PI / 2 + i * 0.38 - 0.25, x0 = -7, y0 = sh + 6, L = 22 + (i % 2) * 3;
        const x1 = x0 + Math.cos(a) * L, y1 = y0 + Math.sin(a) * L;
        limb(ctx, x0, y0, x1, y1, 3.6, i % 2 ? S.acc : S.main);
        ctx.fillStyle = S.mainD; ctx.beginPath(); ctx.arc(x1, y1, 2.2, 0, TAU); ctx.fill();
        if (!still) { const fl = Math.sin(t * 20 + i * 3) * 0.5 + 0.5; ctx.fillStyle = rgba('#ffe58a', 0.6 + fl * 0.4); circ(ctx, x1 + Math.cos(a) * 3, y1 + Math.sin(a) * 3, 1.2 + fl * 1.2); ctx.fill(); }
      }
      ctx.fillStyle = '#6a4426'; circ(ctx, -7, sh + 6, 3); ctx.fill();
      break;
    }
    case 'leafcape': {
      const cx = -5, cy = sh + 14 + Pz.bob * 0.5, R = 19;
      ctx.beginPath(); ctx.ellipse(cx, cy, R * 0.85, R, 0.1, 0, TAU);
      ctx.lineWidth = 2.2; ctx.strokeStyle = OUT; ctx.stroke(); ctx.fillStyle = S.main; ctx.fill();
      ctx.strokeStyle = rgba(S.mainL, 0.6); ctx.lineWidth = 0.9; ctx.beginPath();
      for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * R * 0.78, cy + Math.sin(a) * R * 0.9); }
      ctx.stroke();
      ctx.strokeStyle = '#b6514a'; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.ellipse(cx, cy, R * 0.85, R, 0.1, 0, TAU); ctx.stroke();
      shadeAt(ctx, cx, cy, R);
      break;
    }
    case 'sail': {
      const x0 = -8, y0 = sh + 2;
      ctx.strokeStyle = '#5a3a22'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x0, y0 + 16); ctx.lineTo(x0, y0 - 22); ctx.stroke();
      const flap = Math.sin(t * 3) * 1.5;
      ctx.beginPath(); ctx.moveTo(x0, y0 - 21); ctx.quadraticCurveTo(x0 - 10 + flap, y0 - 4, x0 - 15, y0 + 10); ctx.lineTo(x0, y0 + 10); ctx.closePath();
      solid(ctx, mix(S.acc, '#ffffff', 0.3), x0 - 6, y0 - 4, 14, 1.6);
      ctx.strokeStyle = S.main; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(x0 - 3, y0 - 12); ctx.lineTo(x0 - 3, y0 + 9); ctx.stroke();
      break;
    }
    case 'fan': {
      const cx = -4, cy = sh + 4;
      for (let i = 0; i < 9; i++) {
        const a = -Math.PI / 2 + (i - 4) * 0.33 + Math.sin(t * 2 + i) * 0.03, L = 24 + (i % 2) * 3;
        ctx.save(); ctx.translate(cx, cy); ctx.rotate(a);
        ctx.beginPath(); ctx.ellipse(L * 0.55, 0, L * 0.5, 4.2, 0, 0, TAU);
        ctx.lineWidth = 1.5; ctx.strokeStyle = OUT; ctx.stroke(); ctx.fillStyle = i % 2 ? S.acc : S.accL; ctx.fill();
        ctx.strokeStyle = S.accD; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo(4, 0); ctx.lineTo(L, 0); ctx.stroke();
        ctx.fillStyle = S.main; circ(ctx, L * 0.86, 0, 1.8); ctx.fill();
        ctx.restore();
      }
      break;
    }
    case 'wings': {
      for (const side of [-1, 1]) {
        const x0 = side * 6, y0 = sh + 5, flap = Math.sin(t * 2.5) * 0.08 + (Pz.atk > 0 ? Math.sin(Pz.atk * Math.PI) * 0.25 : 0);
        ctx.save(); ctx.translate(x0, y0); ctx.scale(side, 1); ctx.rotate(-flap);
        ctx.beginPath(); ctx.moveTo(0, -3); ctx.quadraticCurveTo(16, -14, 30, -6); ctx.lineTo(24, -2); ctx.lineTo(28, 3); ctx.lineTo(21, 4); ctx.lineTo(23, 10); ctx.lineTo(15, 8); ctx.quadraticCurveTo(8, 14, 0, 10); ctx.closePath();
        ctx.lineWidth = 2; ctx.strokeStyle = OUT; ctx.stroke(); ctx.fillStyle = S.mainD; ctx.fill();
        ctx.strokeStyle = rgba(S.mainL, 0.55); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(3, 0); ctx.quadraticCurveTo(14, -6, 26, -4); ctx.moveTo(3, 4); ctx.quadraticCurveTo(12, 3, 20, 4); ctx.stroke();
        ctx.restore();
      }
      break;
    }
    case 'cape': {
      const sw = Pz.moving ? Math.sin(Pz.walk) * 2 : Math.sin(t * 2) * 0.8;
      ctx.beginPath(); ctx.moveTo(-B.w * 0.45, sh + 2); ctx.lineTo(B.w * 0.2, sh + 2); ctx.lineTo(-2 + sw, 6); ctx.lineTo(-B.w * 0.7 - 4 + sw, 4); ctx.closePath();
      solid(ctx, S.mainD, -6, -12, 16, 2);
      break;
    }
    case 'quiver': {
      ctx.save(); ctx.translate(-7, sh + 10); ctx.rotate(-0.45);
      rr(ctx, -3.2, -14, 6.4, 18, 2.5); solid(ctx, '#7a4a28', 0, -5, 10, 1.6);
      ctx.fillStyle = S.acc; ctx.fillRect(-3.2, -6, 6.4, 2);
      for (let i = -1; i <= 1; i++) { ctx.fillStyle = i ? S.accL : S.acc; ctx.beginPath(); ctx.moveTo(i * 1.8, -14); ctx.lineTo(i * 1.8 - 1.6, -20); ctx.lineTo(i * 1.8 + 1.6, -20); ctx.closePath(); ctx.fill(); }
      ctx.restore();
      break;
    }
  }
}

function heroBackArm(ctx, S, Pz) {
  const B = S.body, A = ARM;
  const sx = -B.w * 0.34, sy = B.sh + 4 - Pz.bob;
  let ang = A.ba, len = A.bl;
  if (S.wgroup === 'aim') {
    // string hand reaches the bow string / sling pouch
    const fsx = B.w * 0.34, fsy = B.sh + 4 - Pz.bob, hx = fsx + Math.cos(A.fa) * A.fl, hy = fsy + Math.sin(A.fa) * A.fl;
    const back = S.weapon === 'blowgun' ? -6 : -(A.pull + 3);
    const tx = hx + Math.cos(A.wa) * back, ty = hy + Math.sin(A.wa) * back;
    ang = Math.atan2(ty - sy, tx - sx); len = Math.min(B.armL + 4, Math.hypot(tx - sx, ty - sy));
  }
  const col = S.role === 'lutador' && !S.cord ? S.skinD : S.mainD;
  const hx = sx + Math.cos(ang) * len, hy = sy + Math.sin(ang) * len;
  if (S.wgroup === 'tank') paintWeapon(ctx, S, Pz, hx, hy, A.bwa, true);
  limb(ctx, sx, sy, hx, hy, B.armW * 0.92, col);
  ctx.fillStyle = S.skinD; circ(ctx, hx, hy, B.armW * 0.58); ctx.fill();
  if (S.weapon === 'daggers' || S.weapon === 'claws') paintWeapon(ctx, S, Pz, hx, hy, A.bwa, true);
  if (S.weapon === 'drum') paintWeapon(ctx, S, Pz, hx, hy, A.bwa, true);
}

function heroTorso(ctx, S, Pz, part) {
  const B = S.body, cy = (B.sh + B.hip) / 2 - Pz.bob, h = B.hip - B.sh, hw = B.w / 2, p = S.torsoPath;
  ctx.translate(0, cy);
  const top = -h / 2, bot = h / 2;
  if (part === 2) { neckScarf(ctx, S, Pz, top, hw); ctx.translate(0, -cy); return; }
  ctx.lineWidth = 2.4; ctx.strokeStyle = OUT; ctx.stroke(p);
  ctx.fillStyle = S.main; ctx.fill(p);
  switch (S.role) {
    case 'tanque':
      ctx.fillStyle = S.mainL; rr(ctx, -hw * 0.55, top + 3, hw * 1.1, h * 0.45, 4); ctx.fill();
      ctx.strokeStyle = rgba(S.mainD, 0.8); ctx.lineWidth = 1; ctx.setLineDash(DASH_STITCH); rr(ctx, -hw * 0.5, top + 4.5, hw, h * 0.4, 3); ctx.stroke(); ctx.setLineDash(NO_DASH);
      ctx.fillStyle = '#3b2414'; ctx.fillRect(-hw * 0.92, bot - 7, hw * 1.84, 4.5);
      ctx.fillStyle = S.acc; rr(ctx, -3, bot - 8, 6, 6.5, 1.5); ctx.fill();
      break;
    case 'lutador':
      if (S.cord) {
        ctx.strokeStyle = S.acc; ctx.lineWidth = 3.4; ctx.beginPath(); ctx.moveTo(-hw * 0.8, bot - 4); ctx.lineTo(hw * 0.8, bot - 4); ctx.stroke();
        ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(hw * 0.3, bot - 4); ctx.quadraticCurveTo(hw * 0.5, bot + 3, hw * 0.2 + Math.sin(Pz.t * 6) * 1.5, bot + 7); ctx.stroke();
        ctx.strokeStyle = rgba(S.mainD, 0.35); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(-2, top + 3); ctx.lineTo(0, top + 9); ctx.lineTo(2, top + 3); ctx.stroke();
      } else {
        ctx.fillStyle = S.skin; ctx.beginPath(); ctx.moveTo(-4, top); ctx.lineTo(0, top + h * 0.55); ctx.lineTo(4, top); ctx.closePath(); ctx.fill();
        ctx.fillStyle = S.acc; ctx.fillRect(-hw * 0.78, bot - 6, hw * 1.56, 4);
      }
      break;
    case 'mago':
      if (S.plaid) {
        ctx.save(); ctx.clip(p);
        ctx.strokeStyle = 'rgba(255,240,220,0.38)'; ctx.lineWidth = 1.6; ctx.beginPath();
        for (let x = -hw * 1.3; x < hw * 1.3; x += 5) { ctx.moveTo(x, top); ctx.lineTo(x, bot + 4); }
        for (let y = top + 2; y < bot + 4; y += 5) { ctx.moveTo(-hw * 1.3, y); ctx.lineTo(hw * 1.3, y); }
        ctx.stroke();
        ctx.strokeStyle = 'rgba(60,0,10,0.25)'; ctx.lineWidth = 1; ctx.beginPath();
        for (let x = -hw * 1.3 + 2.5; x < hw * 1.3; x += 5) { ctx.moveTo(x, top); ctx.lineTo(x, bot + 4); }
        ctx.stroke(); ctx.restore();
        ctx.fillStyle = '#fff4e2'; rr(ctx, -hw * 0.5, top, hw, 4, 2); ctx.fill();
      } else {
        ctx.fillStyle = S.acc; ctx.fillRect(-1.5, top + 2, 3, h - 4);
        ctx.strokeStyle = S.acc; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-hw * 1.1, bot - 1); ctx.quadraticCurveTo(0, bot + 2, hw * 1.1, bot - 1); ctx.stroke();
      }
      ctx.fillStyle = S.accD; ctx.fillRect(-hw * 0.72, top + h * 0.3, hw * 1.44, 3);
      break;
    case 'atirador':
      ctx.strokeStyle = '#5a3820'; ctx.lineWidth = 2.6; ctx.beginPath(); ctx.moveTo(-hw * 0.8, top + 2); ctx.lineTo(hw * 0.7, bot - 3); ctx.stroke();
      ctx.fillStyle = S.acc; ctx.fillRect(-hw * 0.76, bot - 5, hw * 1.52, 3);
      break;
    case 'suporte':
      ctx.fillStyle = S.acc; ctx.beginPath();
      for (let x = -hw * 0.9; x < hw * 0.9; x += 4) { ctx.moveTo(x, bot - 6); ctx.lineTo(x + 2, bot - 9); ctx.lineTo(x + 4, bot - 6); }
      ctx.lineTo(hw * 0.9, bot - 4); ctx.lineTo(-hw * 0.9, bot - 4); ctx.closePath(); ctx.fill();
      break;
    default:
      ctx.fillStyle = S.acc; ctx.beginPath(); ctx.moveTo(-hw * 0.9, top + 3); ctx.lineTo(hw * 0.8, bot - 6); ctx.lineTo(hw * 0.8, bot - 2); ctx.lineTo(-hw * 0.9, top + 7); ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = sg(ctx, h * 0.6); ctx.fill(p);
  if (S.shawl) {
    ctx.beginPath(); ctx.moveTo(-hw * 1.05, top + 1); ctx.quadraticCurveTo(0, top - 3, hw * 1.05, top + 1); ctx.lineTo(hw * 0.7, top + h * 0.55); ctx.lineTo(0, top + h * 0.7); ctx.lineTo(-hw * 0.8, top + h * 0.5); ctx.closePath();
    solid(ctx, S.main, 0, top + 6, 12, 1.8);
    ctx.strokeStyle = rgba(S.mainL, 0.7); ctx.lineWidth = 0.9; ctx.beginPath();
    for (let x = -hw * 0.7; x < hw * 0.6; x += 3) { ctx.moveTo(x, top + h * 0.5 + Math.abs(x) * -0.2 + 3); ctx.lineTo(x, top + h * 0.5 + Math.abs(x) * -0.2 + 6); }
    ctx.stroke();
  }
  if (S.neckScarf && part !== 1) neckScarf(ctx, S, Pz, top, hw);
  if (S.berrante) {
    ctx.save(); ctx.translate(-hw * 0.6, bot - 7); ctx.rotate(0.35);
    ctx.beginPath(); ctx.moveTo(-2, -2); ctx.quadraticCurveTo(8, -6, 15, 2); ctx.lineTo(17, 6); ctx.lineTo(11, 6); ctx.quadraticCurveTo(7, 1, -2, 2); ctx.closePath();
    solid(ctx, '#efe2c4', 7, 1, 9, 1.6);
    ctx.fillStyle = '#4a2e1a'; ctx.fillRect(3, -3.6, 2, 5.4); ctx.fillRect(9, -2.8, 2, 6);
    ctx.restore();
  }
  ctx.translate(0, -cy);
}
const DASH_STITCH = [2, 2], NO_DASH = [];
function neckScarf(ctx, S, Pz, top, hw) {
  const fl = Pz.moving ? Math.sin(Pz.walk * 1.3) * 2 : Math.sin(Pz.t * 4) * 1;
  ctx.beginPath(); ctx.moveTo(-2, top + 1); ctx.quadraticCurveTo(-12, top + 2 + fl, -22, top - 2 + fl * 2); ctx.lineTo(-20, top + 4 + fl * 2); ctx.quadraticCurveTo(-11, top + 6, -3, top + 5); ctx.closePath();
  solid(ctx, S.main === S.acc ? '#d92e2e' : S.main, -10, top + 3, 8, 1.6);
  rr(ctx, -hw * 0.75, top - 2, hw * 1.5, 6, 3); solid(ctx, S.main, 0, top + 1, 6, 1.6);
}

function heroHead(ctx, S, Pz) {
  const B = S.body, R = B.headR;
  let hx = 0, hy = B.headY - Pz.bob;
  if (S.role === 'assassino') hx = 2.5;
  ctx.translate(hx, hy);
  hairBack(ctx, S, R, Pz);
  gearBack(ctx, S, R, Pz);
  circ(ctx, 0, 0, R);
  ctx.lineWidth = 2.4; ctx.strokeStyle = OUT; ctx.stroke();
  ctx.fillStyle = S.skin; ctx.fill();
  ctx.fillStyle = sg(ctx, R); ctx.fill();
  if (!Pz.back) paintFace(ctx, S, R, Pz);
  else if (S.gear === 'owl') { /* hood covers */ }
  hairFront(ctx, S, R, Pz);
  gearFront(ctx, S, R, Pz);
  ctx.translate(-hx, -hy);
}

function paintFace(ctx, S, R, Pz) {
  if (S.gear === 'owl') return;
  const ey = R * 0.12, e1 = R * 0.16, e2 = R * 0.62;
  if (Pz.detail) {
    ctx.fillStyle = 'rgba(255,110,110,0.25)'; ell(ctx, R * 0.12, R * 0.48, R * 0.18, R * 0.1); ctx.fill(); ell(ctx, R * 0.78, R * 0.46, R * 0.12, R * 0.09); ctx.fill();
    ctx.fillStyle = '#fffaf2'; ell(ctx, e1, ey, R * 0.17, R * 0.24); ctx.fill(); ell(ctx, e2, ey, R * 0.13, R * 0.22); ctx.fill();
  }
  ctx.fillStyle = '#1d1420';
  ell(ctx, e1 + (Pz.detail ? 1.2 : 0), ey + 0.5, R * 0.115, R * 0.175); ctx.fill();
  ell(ctx, e2 + (Pz.detail ? 1 : 0), ey + 0.5, R * 0.09, R * 0.16); ctx.fill();
  ctx.fillStyle = '#ffffff';
  circ(ctx, e1 + 0.2, ey - R * 0.06, R * 0.045); ctx.fill(); circ(ctx, e2 + 0.1, ey - R * 0.06, R * 0.04); ctx.fill();
  ctx.strokeStyle = S.hairD; ctx.lineWidth = 1.5; ctx.lineCap = 'round';
  const angry = S.role === 'assassino' || S.role === 'lutador' || S.role === 'tanque' ? 0.9 : -0.3;
  ctx.beginPath(); ctx.moveTo(e1 - R * 0.14, ey - R * 0.32 - angry * 0.5); ctx.lineTo(e1 + R * 0.12, ey - R * 0.3 + angry * 0.5);
  ctx.moveTo(e2 - R * 0.1, ey - R * 0.3 + angry * 0.5); ctx.lineTo(e2 + R * 0.12, ey - R * 0.32 - angry * 0.5); ctx.stroke();
  if (Pz.detail) {
    ctx.strokeStyle = shade(S.skin, -0.45); ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(R * 0.95, ey + R * 0.15); ctx.lineTo(R * 1.02, ey + R * 0.3); ctx.lineTo(R * 0.9, ey + R * 0.32); ctx.stroke();
    ctx.beginPath(); ctx.arc(R * 0.5, R * 0.52, R * 0.16, 0.3, 2.6); ctx.stroke();
  }
}

function hairBack(ctx, S, R, Pz) {
  if (S.gear === 'owl' || S.gear === 'hood') return;
  const st = S.hairStyle, sway = Pz.moving ? Math.sin(Pz.walk) * 0.12 : Math.sin(Pz.t * 2) * 0.04;
  ctx.fillStyle = S.hair; ctx.lineWidth = 2.2; ctx.strokeStyle = OUT;
  if (st === 'long') {
    ctx.beginPath(); ctx.moveTo(-R * 0.6, -R * 0.75); ctx.quadraticCurveTo(-R * 1.35, R * 0.2, -R * 1.1 + sway * 10, R * 1.55); ctx.lineTo(-R * 0.15, R * 1.2); ctx.quadraticCurveTo(-R * 0.3, R * 0.3, 0, -R * 0.4); ctx.closePath();
    ctx.stroke(); ctx.fill(); shadeAt(ctx, -R * 0.6, R * 0.4, R);
  } else if (st === 'braid') {
    let x = -R * 0.85, y = R * 0.05;
    for (let i = 0; i < 7; i++) {
      const s = R * (0.28 - i * 0.018);
      x += -R * 0.05 + Math.sin(sway * 6 + i * 0.5) * 0.6; y += R * 0.26;
      ell(ctx, x, y, s * 1.05, s * 0.8, 0.4); ctx.stroke(); ctx.fill();
    }
    ctx.fillStyle = S.acc; circ(ctx, x, y + R * 0.2, R * 0.1); ctx.fill();
  } else if (st === 'ponytail') {
    ctx.beginPath(); ctx.moveTo(-R * 0.7, -R * 0.55); ctx.quadraticCurveTo(-R * 1.6, -R * 0.4, -R * 1.5 + sway * 12, R * 0.9); ctx.quadraticCurveTo(-R * 1.1, R * 0.1, -R * 0.6, -R * 0.1); ctx.closePath();
    ctx.stroke(); ctx.fill();
  } else if (st === 'bun' && S.gear !== 'kerchief') {
    ball(ctx, -R * 0.55, -R * 0.88, R * 0.42, S.hair, 2.2);
  } else if (st === 'curly') {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) { const a = Math.PI * 0.55 + i * 0.32, x = Math.cos(a) * R * 0.95, y = Math.sin(a) * R * 0.75 - R * 0.05; ctx.moveTo(x + R * 0.42, y); ctx.arc(x, y, R * 0.42, 0, TAU); }
    ctx.stroke(); ctx.fill();
  }
}

const _hairCaps = new Map();
function hairCap(style, R, back) {
  const key = style + R + back;
  let p = _hairCaps.get(key);
  if (p) return p;
  p = new Path2D();
  if (back) {
    p.moveTo(R * 0.98, R * 0.25); p.arc(0, 0, R * 1.05, 0.25, Math.PI - 0.25, true);
    p.quadraticCurveTo(0, R * 0.75, R * 0.98, R * 0.25); p.closePath();
  } else if (style === 'spiky') {
    p.moveTo(-R * 0.98, R * 0.25);
    const n = 6;
    for (let i = 0; i <= n; i++) { const a = Math.PI * 1.02 + (i / n) * Math.PI * 0.85, r = i % 2 ? R * 1.45 : R * 1.02; p.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    p.lineTo(R * 0.75, -R * 0.35); p.lineTo(R * 0.45, -R * 0.15); p.lineTo(R * 0.3, -R * 0.42); p.lineTo(0, -R * 0.2);
    p.quadraticCurveTo(-R * 0.35, -R * 0.1, -R * 0.45, R * 0.3); p.closePath();
  } else if (style === 'curly') {
    for (let i = 0; i < 7; i++) {
      const a = Math.PI * 1.0 + i * 0.36, x = Math.cos(a) * R * 0.82, y = Math.sin(a) * R * 0.82 - R * 0.05, rr0 = R * (0.38 + (i % 2) * 0.06);
      p.moveTo(x + rr0, y); p.arc(x, y, rr0, 0, TAU);
    }
  } else {
    p.moveTo(-R * 0.98, R * 0.25);
    p.bezierCurveTo(-R * 1.15, -R * 0.6, -R * 0.55, -R * 1.2, R * 0.1, -R * 1.1);
    p.bezierCurveTo(R * 0.7, -R * 1.05, R * 1.08, -R * 0.6, R * 0.98, -R * 0.18);
    p.lineTo(R * 0.72, -R * 0.34); p.lineTo(R * 0.6, -R * 0.08); p.lineTo(R * 0.4, -R * 0.4); p.lineTo(R * 0.18, -R * 0.16); p.lineTo(0, -R * 0.44);
    p.quadraticCurveTo(-R * 0.35, -R * 0.2, -R * 0.45, R * 0.28);
    p.quadraticCurveTo(-R * 0.7, R * 0.45, -R * 0.98, R * 0.25);
    p.closePath();
  }
  _hairCaps.set(key, p);
  return p;
}
function hairFront(ctx, S, R, Pz) {
  if (S.hairStyle === 'bald' || S.gear === 'owl' || S.gear === 'hood' || S.gear === 'kerchief' || S.gear === 'helmet') return;
  const p = hairCap(S.hairStyle === 'curly' || S.hairStyle === 'spiky' ? S.hairStyle : 'short', R, Pz.back);
  ctx.lineWidth = 2.2; ctx.strokeStyle = OUT; ctx.stroke(p);
  ctx.fillStyle = S.hair; ctx.fill(p);
  ctx.fillStyle = sg(ctx, R); ctx.fill(p);
  ctx.strokeStyle = rgba(shade(S.hair, 0.5), 0.5); ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.arc(0, 0, R * 0.82, Math.PI * 1.15, Math.PI * 1.45); ctx.stroke();
}

function gearBack(ctx, S, R, Pz) {
  if (S.gear === 'plumes') {
    for (let i = 0; i < 7; i++) {
      const a = -Math.PI / 2 + (i - 3) * 0.3 - 0.2 + Math.sin(Pz.t * 3 + i) * 0.04, L = R * (1.7 + (i % 2) * 0.35);
      ctx.save(); ctx.translate(-R * 0.1, -R * 0.75); ctx.rotate(a);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(L * 0.5, -R * 0.42, L, 0); ctx.quadraticCurveTo(L * 0.5, R * 0.42, 0, 0);
      ctx.lineWidth = 1.5; ctx.strokeStyle = OUT; ctx.stroke(); ctx.fillStyle = i % 2 ? S.acc : S.accL; ctx.fill();
      ctx.strokeStyle = S.accD; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo(2, 0); ctx.lineTo(L * 0.95, 0); ctx.stroke();
      ctx.restore();
    }
  } else if (S.gear === 'owl') {
    for (const sx of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(sx * R * 0.3, -R * 0.8); ctx.lineTo(sx * R * 0.85, -R * 1.65); ctx.lineTo(sx * R * 0.95, -R * 0.55); ctx.closePath();
      solid(ctx, S.hatCol, sx * R * 0.7, -R, R * 0.6, 1.8);
    }
  }
}

function gearFront(ctx, S, R, Pz) {
  const g = S.gear, col = S.hatCol;
  switch (g) {
    case 'straw': {
      const w = S.wideHat ? 1.95 : 1.62;
      ell(ctx, 0, -R * 0.52, R * w, R * 0.5); solid(ctx, col, 0, -R * 0.52, R * w, 2);
      ctx.strokeStyle = rgba(shade(col, -0.35), 0.5); ctx.lineWidth = 0.9;
      ell(ctx, 0, -R * 0.52, R * w * 0.72, R * 0.36); ctx.stroke(); ell(ctx, 0, -R * 0.52, R * w * 0.88, R * 0.44); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-R * 0.8, -R * 0.55); ctx.bezierCurveTo(-R * 0.82, -R * 1.5, R * 0.82, -R * 1.5, R * 0.8, -R * 0.55); ctx.quadraticCurveTo(0, -R * 0.36, -R * 0.8, -R * 0.55);
      solid(ctx, shade(col, 0.08), 0, -R * 0.9, R, 2);
      ctx.strokeStyle = S.wideHat ? S.main : S.role === 'mago' ? S.main : S.acc; ctx.lineWidth = R * 0.2;
      ctx.beginPath(); ctx.moveTo(-R * 0.78, -R * 0.68); ctx.quadraticCurveTo(0, -R * 0.48, R * 0.78, -R * 0.68); ctx.stroke();
      break;
    }
    case 'leather': {
      ctx.beginPath(); ctx.moveTo(-R * 0.75, -R * 0.5); ctx.bezierCurveTo(-R * 0.78, -R * 1.35, R * 0.78, -R * 1.35, R * 0.75, -R * 0.5); ctx.closePath();
      solid(ctx, shade(col, -0.25), 0, -R * 0.85, R, 2);
      ctx.beginPath(); ctx.moveTo(-R * 1.6, -R * 0.3); ctx.quadraticCurveTo(0, -R * 3.0, R * 1.6, -R * 0.3); ctx.quadraticCurveTo(0, -R * 1.45, -R * 1.6, -R * 0.3); ctx.closePath();
      solid(ctx, col, 0, -R * 1.2, R * 1.4, 2.2);
      ctx.strokeStyle = rgba(shade(col, -0.45), 0.8); ctx.lineWidth = 0.9; ctx.setLineDash(DASH_STITCH);
      ctx.beginPath(); ctx.moveTo(-R * 1.35, -R * 0.42); ctx.quadraticCurveTo(0, -R * 2.6, R * 1.35, -R * 0.42); ctx.stroke(); ctx.setLineDash(NO_DASH);
      for (let i = -1; i <= 1; i++) star(ctx, i * R * 0.55, -R * (i ? 1.35 : 1.62), R * (i ? 0.16 : 0.24), i ? '#fff3cf' : '#e8483c', 0);
      ctx.strokeStyle = '#3b2414'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(R * 0.7, -R * 0.4); ctx.quadraticCurveTo(R * 0.9, R * 0.6, R * 0.3, R * 0.95); ctx.stroke();
      break;
    }
    case 'plumes': {
      ctx.beginPath(); ctx.moveTo(-R * 0.82, -R * 0.55); ctx.lineTo(-R * 0.62, -R * 1.25); ctx.quadraticCurveTo(0, -R * 1.45, R * 0.62, -R * 1.25); ctx.lineTo(R * 0.82, -R * 0.55); ctx.quadraticCurveTo(0, -R * 0.35, -R * 0.82, -R * 0.55);
      solid(ctx, col, 0, -R * 0.9, R, 2);
      ctx.strokeStyle = S.acc; ctx.lineWidth = R * 0.18; ctx.beginPath(); ctx.moveTo(-R * 0.78, -R * 0.72); ctx.quadraticCurveTo(0, -R * 0.52, R * 0.78, -R * 0.72); ctx.stroke();
      ctx.fillStyle = '#fff6d0'; for (let i = -2; i <= 2; i++) { circ(ctx, i * R * 0.3, -R * 0.66 + Math.abs(i) * -R * 0.04, R * 0.06); ctx.fill(); }
      break;
    }
    case 'cap': {
      ctx.beginPath(); ctx.ellipse(-R * 0.95, -R * 0.42, R * 0.72, R * 0.26, -0.15, 0, TAU); solid(ctx, S.acc, -R * 0.95, -R * 0.42, R * 0.7, 1.8);
      ctx.beginPath(); ctx.moveTo(-R * 0.98, -R * 0.3); ctx.bezierCurveTo(-R * 1.08, -R * 1.25, R * 1.05, -R * 1.25, R * 0.96, -R * 0.3); ctx.quadraticCurveTo(0, -R * 0.55, -R * 0.98, -R * 0.3);
      solid(ctx, col, 0, -R * 0.7, R, 2);
      ctx.fillStyle = S.acc; circ(ctx, 0, -R * 1.0, R * 0.11); ctx.fill();
      ctx.strokeStyle = rgba(shade(col, -0.4), 0.6); ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo(0, -R * 0.98); ctx.quadraticCurveTo(R * 0.5, -R * 0.75, R * 0.6, -R * 0.42); ctx.stroke();
      break;
    }
    case 'kerchief': {
      ctx.beginPath(); ctx.moveTo(R * 0.92, -R * 0.2); ctx.bezierCurveTo(R * 1.1, -R * 1.35, -R * 1.25, -R * 1.35, -R * 1.05, R * 0.35); ctx.quadraticCurveTo(-R * 0.4, R * 0.1, -R * 0.1, -R * 0.35); ctx.quadraticCurveTo(R * 0.4, -R * 0.45, R * 0.92, -R * 0.2);
      solid(ctx, col, 0, -R * 0.6, R, 2);
      ctx.beginPath(); ctx.moveTo(-R * 1.0, R * 0.2); ctx.lineTo(-R * 1.45, R * 0.75); ctx.lineTo(-R * 1.0, R * 0.62); ctx.closePath(); solid(ctx, col, -R * 1.1, R * 0.5, R * 0.4, 1.6);
      if (S.hairStyle === 'bun') ball(ctx, -R * 0.2, -R * 1.12, R * 0.36, S.hair, 2);
      ctx.strokeStyle = rgba(shade(col, -0.3), 0.6); ctx.lineWidth = 0.9; ctx.beginPath(); ctx.moveTo(R * 0.6, -R * 0.38); ctx.quadraticCurveTo(-R * 0.2, -R * 0.9, -R * 0.9, -R * 0.1); ctx.stroke();
      break;
    }
    case 'owl': {
      ctx.beginPath(); ctx.arc(0, 0, R * 1.12, 0, TAU); solid(ctx, col, 0, 0, R * 1.1, 2.2);
      ctx.strokeStyle = rgba(S.mainL, 0.45); ctx.lineWidth = 1;
      for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(0, -R * 0.1, R * (0.6 + i * 0.18), Math.PI * 1.15, Math.PI * 1.85); ctx.stroke(); }
      if (!Pz.back) {
        const fx = R * 0.42, fy = R * 0.12, s = R * 0.72;
        ctx.beginPath(); ctx.moveTo(fx, fy + s * 0.95); ctx.bezierCurveTo(fx - s * 1.25, fy + s * 0.1, fx - s * 0.75, fy - s * 0.95, fx, fy - s * 0.45);
        ctx.bezierCurveTo(fx + s * 0.75, fy - s * 0.95, fx + s * 1.25, fy + s * 0.1, fx, fy + s * 0.95); ctx.closePath();
        solid(ctx, S.acc, fx, fy, s, 1.8);
        for (const ex of [fx - s * 0.36, fx + s * 0.36]) {
          ctx.fillStyle = '#1d1420'; circ(ctx, ex, fy - s * 0.05, s * 0.22); ctx.fill();
          ctx.fillStyle = '#ffb526'; circ(ctx, ex, fy - s * 0.05, s * 0.13); ctx.fill();
          ctx.fillStyle = '#1d1420'; circ(ctx, ex, fy - s * 0.05, s * 0.06); ctx.fill();
        }
        ctx.fillStyle = '#c98a2e'; ctx.beginPath(); ctx.moveTo(fx - s * 0.1, fy + s * 0.2); ctx.lineTo(fx + s * 0.1, fy + s * 0.2); ctx.lineTo(fx, fy + s * 0.48); ctx.closePath(); ctx.fill();
      }
      break;
    }
    case 'hood': {
      ctx.beginPath(); ctx.arc(-R * 0.05, -R * 0.05, R * 1.18, 0, TAU);
      if (!Pz.back) ctx.ellipse(R * 0.42, R * 0.18, R * 0.62, R * 0.7, 0, 0, TAU, true);
      ctx.lineWidth = 2.2; ctx.strokeStyle = OUT; ctx.stroke(); ctx.fillStyle = S.mainD; ctx.fill('evenodd');
      ctx.fillStyle = sg(ctx, R); ctx.fill('evenodd');
      if (!Pz.back) { ctx.fillStyle = 'rgba(20,6,20,0.35)'; ctx.beginPath(); ctx.ellipse(R * 0.42, R * 0.18, R * 0.62, R * 0.7, 0, Math.PI, TAU); ctx.fill(); }
      if (S.role === 'assassino' && !Pz.back) { ctx.beginPath(); ctx.moveTo(-R * 0.1, R * 0.35); ctx.lineTo(R * 1.02, R * 0.28); ctx.lineTo(R * 0.8, R * 0.95); ctx.lineTo(0, R * 0.85); ctx.closePath(); ctx.fillStyle = S.acc; ctx.fill(); }
      break;
    }
    case 'helmet': {
      ctx.beginPath(); ctx.arc(0, 0, R * 1.08, Math.PI + 0.12, -0.1); ctx.quadraticCurveTo(R * 0.6, -R * 0.05, R * 0.2, -R * 0.15); ctx.lineTo(-R * 1.06, -R * 0.05); ctx.closePath();
      solid(ctx, col, 0, -R * 0.5, R, 2);
      ctx.fillStyle = col; rr(ctx, R * 0.5, -R * 0.25, R * 0.22, R * 0.65, 2); ctx.fill(); ctx.lineWidth = 1.4; ctx.strokeStyle = OUT; ctx.stroke();
      ctx.lineCap = 'round'; ctx.strokeStyle = OUT; ctx.lineWidth = R * 0.42; ctx.beginPath(); ctx.moveTo(R * 0.5, -R * 1.0); ctx.quadraticCurveTo(-R * 0.3, -R * 1.55, -R * 1.2, -R * 0.9); ctx.stroke();
      ctx.strokeStyle = S.acc; ctx.lineWidth = R * 0.3; ctx.stroke();
      ctx.strokeStyle = rgba('#ffffff', 0.55); ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(0, 0, R * 0.85, Math.PI * 1.15, Math.PI * 1.4); ctx.stroke();
      break;
    }
    case 'band': {
      ctx.strokeStyle = OUT; ctx.lineWidth = R * 0.32; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-R * 0.98, -R * 0.15); ctx.quadraticCurveTo(0, -R * 0.75, R * 0.98, -R * 0.35); ctx.stroke();
      ctx.strokeStyle = S.acc; ctx.lineWidth = R * 0.22; ctx.stroke();
      const w = Math.sin(Pz.t * 9) * R * 0.15;
      ctx.lineWidth = R * 0.16; ctx.beginPath(); ctx.moveTo(-R * 0.95, -R * 0.2); ctx.quadraticCurveTo(-R * 1.4, -R * 0.1 + w, -R * 1.8, R * 0.1 - w); ctx.stroke();
      break;
    }
  }
}

// Weapons are painted in hand space: origin at the hand, +x along the weapon.
function paintWeapon(ctx, S, Pz, x, y, ang, backHand) {
  const A = ARM, w = S.weapon;
  ctx.save();
  ctx.translate(x, y); ctx.rotate(ang);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const steel = '#d6dde4';
  switch (backHand && S.wgroup === 'tank' ? w : (backHand ? 'off-' + w : w)) {
    case 'machete': {
      rr(ctx, -6, -2, 9, 4, 1.5); solid(ctx, '#4a2b18', -1, 0, 5, 1.5);
      ctx.fillStyle = S.acc; ctx.fillRect(-4.5, -2, 1.4, 4); ctx.fillRect(-1.5, -2, 1.4, 4);
      ctx.beginPath(); ctx.moveTo(3, -2.4); ctx.lineTo(20, -3.6); ctx.quadraticCurveTo(28, -4, 29, -0.4); ctx.quadraticCurveTo(27, 3, 20, 2.8); ctx.lineTo(3, 2.4); ctx.closePath();
      solid(ctx, steel, 15, 0, 12, 1.6);
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 0.9; ctx.beginPath(); ctx.moveTo(5, 1.6); ctx.lineTo(21, 1.8); ctx.stroke();
      break;
    }
    case 'axe': case 'club': case 'hammer': {
      if (w === 'club') {
        ctx.beginPath(); ctx.moveTo(-6, -2); ctx.lineTo(10, -3); ctx.quadraticCurveTo(22, -7, 26, -3.5); ctx.quadraticCurveTo(28, 0, 26, 3.5); ctx.quadraticCurveTo(22, 7, 10, 3); ctx.lineTo(-6, 2); ctx.closePath();
        solid(ctx, '#7a4a28', 12, 0, 12, 1.8);
        ctx.strokeStyle = S.acc; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(14, -4.5); ctx.lineTo(14, 4.5); ctx.moveTo(19, -5.5); ctx.lineTo(19, 5.5); ctx.stroke();
        ctx.fillStyle = '#2b1a10'; for (const [px, py] of [[23, -2.5], [23, 2.5], [17, 0]]) { circ(ctx, px, py, 0.9); ctx.fill(); }
      } else {
        limb(ctx, -6, 0, 24, 0, 2.8, '#7a4a28');
        if (w === 'axe') { ctx.beginPath(); ctx.moveTo(15, -1.5); ctx.lineTo(15, -4.5); ctx.quadraticCurveTo(18, -12, 26, -13); ctx.quadraticCurveTo(22, -6, 26, 2); ctx.quadraticCurveTo(20, 0, 18, 1.5); ctx.closePath(); solid(ctx, steel, 20, -5, 8, 1.6); }
        else { rr(ctx, 18, -7, 9, 14, 2); solid(ctx, '#8e8a80', 22, 0, 8, 1.8); ctx.fillStyle = S.acc; ctx.fillRect(20.5, -7, 2, 14); }
      }
      break;
    }
    case 'whip': {
      limb(ctx, -4, 0, 7, 0, 3, '#4a2b18');
      ctx.fillStyle = S.acc; ctx.fillRect(4, -1.6, 1.5, 3.2);
      const L = 14 + A.lash * 30, bend = (1 - A.lash) * 10;
      ctx.strokeStyle = OUT; ctx.lineWidth = 2.6; ctx.beginPath(); ctx.moveTo(7, 0); ctx.quadraticCurveTo(7 + L * 0.5, bend + 6, 7 + L, bend * 1.6); ctx.stroke();
      ctx.strokeStyle = '#8a5a2e'; ctx.lineWidth = 1.5; ctx.stroke();
      if (A.lash > 0.7) { ctx.fillStyle = '#fff3cf'; circ(ctx, 7 + L, bend * 1.6, 2.4 * A.lash); ctx.fill(); }
      break;
    }
    case 'off-daggers': case 'daggers': {
      rr(ctx, -4, -1.6, 6, 3.2, 1.2); solid(ctx, '#2b1d2a', -1, 0, 4, 1.3);
      ctx.fillStyle = S.acc; ctx.fillRect(-2.5, -1.6, 1.2, 3.2);
      ctx.beginPath(); ctx.moveTo(2, -2); ctx.quadraticCurveTo(10, -5, 15, -1); ctx.quadraticCurveTo(10, 0, 2, 2); ctx.closePath();
      solid(ctx, steel, 8, -1, 7, 1.4);
      break;
    }
    case 'off-claws': case 'claws': {
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath(); ctx.moveTo(1, i * 2.6 - 0.9); ctx.quadraticCurveTo(9, i * 3.4 - 2, 13, i * 3.6 + 1); ctx.quadraticCurveTo(8, i * 3 + 0.2, 1, i * 2.6 + 0.9); ctx.closePath();
        solid(ctx, '#eee6d4', 7, i * 3, 6, 1.3);
      }
      break;
    }
    case 'spear': case 'harpoon': {
      ctx.translate(A.ext, 0);
      limb(ctx, -16, 0, 30, 0, 2.6, '#7a5230');
      ctx.fillStyle = S.acc; ctx.fillRect(-2, -1.8, 3, 3.6);
      if (w === 'harpoon') {
        ctx.beginPath(); ctx.moveTo(29, -2); ctx.lineTo(40, 0); ctx.lineTo(29, 2); ctx.lineTo(31, 0); ctx.closePath(); solid(ctx, steel, 34, 0, 6, 1.5);
        ctx.beginPath(); ctx.moveTo(33, -1); ctx.lineTo(30, -5); ctx.lineTo(32, -1); ctx.moveTo(33, 1); ctx.lineTo(30, 5); ctx.lineTo(32, 1); ctx.strokeStyle = OUT; ctx.lineWidth = 1.2; ctx.stroke();
        ctx.strokeStyle = '#f0e6c8'; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo(-16, 0); ctx.quadraticCurveTo(-24, 8, -18, 14); ctx.stroke();
      } else {
        ctx.beginPath(); ctx.moveTo(29, -3); ctx.quadraticCurveTo(36, -2.5, 41, 0); ctx.quadraticCurveTo(36, 2.5, 29, 3); ctx.closePath(); solid(ctx, steel, 34, 0, 6, 1.5);
      }
      if (A.flash) { ctx.strokeStyle = rgba('#ffffff', 0.7 * A.flash); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(10, -4); ctx.lineTo(36, -4); ctx.moveTo(14, 4); ctx.lineTo(34, 4); ctx.stroke(); }
      break;
    }
    case 'fists': break;
    case 'staff': case 'orb': case 'sparkler': {
      const gl = A.glow, ec = S.elemCol;
      if (w === 'staff') {
        limb(ctx, -14, 0, 32, 0, 3, '#5e3a22');
        ctx.fillStyle = S.acc; ctx.fillRect(18, -1.5, 2.5, 3); ctx.fillRect(-2, -1.5, 2.5, 3);
        ctx.strokeStyle = OUT; ctx.lineWidth = 3.4; ctx.beginPath(); ctx.moveTo(31, 0); ctx.quadraticCurveTo(34, -7, 39, -6); ctx.moveTo(31, 0); ctx.quadraticCurveTo(34, 7, 39, 6); ctx.stroke();
        ctx.strokeStyle = '#5e3a22'; ctx.lineWidth = 2; ctx.stroke();
        glow(ctx, 37, 0, 14 + gl * 12, ec, 0.65 + gl * 0.35);
        ball(ctx, 37, 0, 4.6, S.acc, 1.4);
        ctx.fillStyle = '#ffffff'; circ(ctx, 35.6, -1.6, 1.3); ctx.fill();
      } else if (w === 'sparkler') {
        limb(ctx, -3, 0, 15, 0, 3.6, S.main);
        ctx.fillStyle = S.acc; ctx.fillRect(4, -1.8, 2, 3.6); ctx.fillRect(9, -1.8, 2, 3.6);
        ctx.fillStyle = '#4a2e1a'; ctx.beginPath(); ctx.moveTo(15, -2.2); ctx.lineTo(20, 0); ctx.lineTo(15, 2.2); ctx.closePath(); ctx.fill();
        glow(ctx, 21, 0, 12 + gl * 14, '#ffb23a', 0.75 + gl * 0.25);
        ctx.strokeStyle = '#fff2a8'; ctx.lineWidth = 1; ctx.beginPath();
        for (let i = 0; i < 7; i++) { const a = i * 0.9 + Pz.t * 14, L = 4 + ((i * 37 + ((Pz.t * 30) | 0)) % 5) * (1 + gl); ctx.moveTo(21, 0); ctx.lineTo(21 + Math.cos(a) * L, Math.sin(a) * L); }
        ctx.stroke();
      } else {
        const ox = 9, oy = -5 + Math.sin(Pz.t * 3) * 1.2;
        glow(ctx, ox, oy, 16 + gl * 12, ec, 0.7 + gl * 0.3);
        ctx.beginPath(); ctx.arc(ox, oy, 6 + gl * 1.5, 0, TAU);
        ctx.fillStyle = rgba(S.acc, 0.85); ctx.fill(); ctx.lineWidth = 1.4; ctx.strokeStyle = rgba(shade(S.acc, -0.4), 0.9); ctx.stroke();
        ctx.fillStyle = '#ffffff'; circ(ctx, ox - 2, oy - 2.2, 1.7); ctx.fill();
        ctx.strokeStyle = rgba('#e8fbff', 0.8); ctx.lineWidth = 1; ctx.beginPath(); ctx.ellipse(ox, oy, 9, 3.4, Pz.t * 2, 0, TAU); ctx.stroke();
      }
      break;
    }
    case 'sling': {
      limb(ctx, -2, 0, 7, 0, 2.8, '#6b4426');
      ctx.strokeStyle = OUT; ctx.lineWidth = 3.4; ctx.beginPath(); ctx.moveTo(7, 0); ctx.lineTo(11, -5.5); ctx.moveTo(7, 0); ctx.lineTo(11, 5.5); ctx.stroke();
      ctx.strokeStyle = '#6b4426'; ctx.lineWidth = 2.2; ctx.stroke();
      const px = 8 - A.pull - 3;
      ctx.strokeStyle = '#c8452c'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(11, -5.5); ctx.lineTo(px, 0); ctx.lineTo(11, 5.5); ctx.stroke();
      if (A.pull > 0 || Pz.atk === 0) { ctx.fillStyle = '#9fd8ff'; circ(ctx, px, 0, 1.9); ctx.fill(); ctx.strokeStyle = OUT; ctx.lineWidth = 0.8; ctx.stroke(); }
      if (A.flash > 0) { ctx.fillStyle = rgba('#ffffff', 0.7 * A.flash); circ(ctx, 14, 0, 3 + A.flash * 2); ctx.fill(); }
      break;
    }
    case 'bow': {
      ctx.strokeStyle = OUT; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(-2, -19); ctx.quadraticCurveTo(10, -11, 3, 0); ctx.quadraticCurveTo(10, 11, -2, 19); ctx.stroke();
      ctx.strokeStyle = '#7a4a24'; ctx.lineWidth = 3; ctx.stroke();
      ctx.strokeStyle = '#f4ead2'; ctx.lineWidth = 0.9; ctx.beginPath(); ctx.moveTo(-2, -19); ctx.lineTo(-A.pull - 1, 0); ctx.lineTo(-2, 19); ctx.stroke();
      ctx.fillStyle = S.acc; ctx.fillRect(1, -2.5, 3, 5);
      if (A.pull > 0 || Pz.atk === 0) {
        const ax = -A.pull - 1;
        ctx.strokeStyle = '#e8d8b8'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(ax, 0); ctx.lineTo(ax + 22, 0); ctx.stroke();
        ctx.fillStyle = steel; ctx.beginPath(); ctx.moveTo(ax + 25, 0); ctx.lineTo(ax + 21, -2); ctx.lineTo(ax + 21, 2); ctx.closePath(); ctx.fill();
        ctx.fillStyle = S.acc; ctx.beginPath(); ctx.moveTo(ax, 0); ctx.lineTo(ax + 4, -2); ctx.lineTo(ax + 4, 2); ctx.closePath(); ctx.fill();
      }
      break;
    }
    case 'blowgun': {
      limb(ctx, -10, 0, 28, 0, 2.6, '#5a3d22');
      ctx.fillStyle = S.acc; ctx.fillRect(4, -1.4, 2, 2.8); ctx.fillRect(16, -1.4, 2, 2.8);
      if (A.flash > 0) { ctx.fillStyle = rgba('#ffffff', 0.6 * A.flash); circ(ctx, 31, 0, 2 + A.flash * 3); ctx.fill(); }
      break;
    }
    case 'drum': case 'off-drum': {
      limb(ctx, -1, 0, 11, 0, 1.6, '#e8d9b8');
      ctx.fillStyle = '#e8d9b8'; circ(ctx, 11.5, 0, 1.8); ctx.fill(); ctx.strokeStyle = OUT; ctx.lineWidth = 1; ctx.stroke();
      break;
    }
    case 'charm': case 'sprig': {
      const sw = Math.sin(Pz.t * 3) * 0.25;
      ctx.rotate(-ang + Math.PI / 2 + sw);
      if (w === 'sprig') {
        ctx.rotate(Math.PI);
        limb(ctx, 0, 0, 0, -14, 1.4, '#5b7a2a');
        ctx.fillStyle = '#5fae3a'; ctx.strokeStyle = OUT; ctx.lineWidth = 1;
        for (let i = 0; i < 6; i++) { const y = -4 - i * 2, s = i % 2 ? 1 : -1; ell(ctx, s * 2.6, y, 2.4, 1.2, s * 0.5); ctx.stroke(); ctx.fill(); }
        glow(ctx, 0, -10, 10 + A.glow * 14, S.elemCol, 0.3 + A.glow * 0.6);
      } else {
        ctx.strokeStyle = '#e8d8b0'; ctx.lineWidth = 0.9; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 7); ctx.stroke();
        glow(ctx, 0, 10, 11 + A.glow * 12, S.acc, 0.5 + A.glow * 0.5);
        ctx.beginPath(); ctx.moveTo(0, 6); ctx.lineTo(3.4, 10); ctx.lineTo(0, 14.5); ctx.lineTo(-3.4, 10); ctx.closePath();
        solid(ctx, S.acc, 0, 10, 4, 1.3);
      }
      break;
    }
  }
  ctx.restore();
}

function heroFront(ctx, S, Pz) {
  const B = S.body, A = ARM;
  const sx = B.w * 0.34, sy = B.sh + 4 - Pz.bob;
  if (S.weapon === 'drum') {
    const dx = B.w * 0.12, dy = (B.sh + B.hip) / 2 + 3 - Pz.bob;
    ctx.beginPath(); ctx.moveTo(dx - 9, dy - 3); ctx.lineTo(dx - 9, dy + 6); ctx.ellipse(dx, dy + 6, 9, 3.6, 0, Math.PI, 0, true); ctx.lineTo(dx + 9, dy - 3); ctx.closePath();
    solid(ctx, S.acc, dx, dy + 2, 10, 2);
    ctx.strokeStyle = S.accD; ctx.lineWidth = 0.9; ctx.beginPath();
    for (let i = 0; i < 6; i++) { const x = dx - 8 + i * 3.2; ctx.moveTo(x, dy - 2); ctx.lineTo(x + 1.6, dy + 7); }
    ctx.stroke();
    ell(ctx, dx, dy - 3, 9, 3.6); ctx.lineWidth = 1.6; ctx.strokeStyle = OUT; ctx.stroke(); ctx.fillStyle = '#f4ead2'; ctx.fill();
    if (A.glow > 0) { ctx.strokeStyle = rgba(S.acc, A.glow * 0.8); ctx.lineWidth = 2; ell(ctx, dx, dy - 3, 9 + (1 - A.glow) * 16, 3.6 + (1 - A.glow) * 7); ctx.stroke(); }
  }
  if (S.wgroup === 'tank') {
    const hx = sx + Math.cos(A.fa) * A.fl + A.ext, hy = sy + Math.sin(A.fa) * A.fl;
    limb(ctx, sx, sy, hx, hy, B.armW, S.main);
    const shx = hx + 3, shy = hy - 4;
    ctx.beginPath(); ctx.ellipse(shx, shy, 10, 15, 0.08, 0, TAU);
    solid(ctx, S.mainD, shx, shy, 15, 2.4);
    ctx.lineWidth = 2.6; ctx.strokeStyle = S.acc; ctx.beginPath(); ctx.ellipse(shx, shy, 7.8, 12.6, 0.08, 0, TAU); ctx.stroke();
    ctx.fillStyle = S.acc; ctx.beginPath();
    for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; ctx.moveTo(shx + Math.cos(a) * 7.8 + 1, shy + Math.sin(a) * 12.6); ctx.arc(shx + Math.cos(a) * 7.8, shy + Math.sin(a) * 12.6, 1, 0, TAU); }
    ctx.fill();
    star(ctx, shx, shy, 4.2, S.acc, 0);
    return;
  }
  const len = A.fl, hx = sx + Math.cos(A.fa) * len, hy = sy + Math.sin(A.fa) * len;
  if (A.smear > 0) {
    const R1 = len + 24, R0 = len + 6, a0 = Math.min(A.s0, A.s1), a1 = Math.max(A.s0, A.s1);
    ctx.fillStyle = rgba(mix(S.acc, '#ffffff', 0.6), 0.55 * A.smear);
    ctx.beginPath(); ctx.arc(sx, sy, R1, a0, a1); ctx.arc(sx, sy, R0, a1, a0, true); ctx.closePath(); ctx.fill();
  }
  const bare = (S.role === 'lutador' && !S.cord) || S.role === 'atirador' && S.shorts;
  if (S.wgroup !== 'fists' || true) {
    if (S.weapon !== 'fists' && S.wgroup !== 'charm') paintWeapon(ctx, S, Pz, hx, hy, A.wa, false);
    limb(ctx, sx, sy, hx, hy, B.armW, bare ? S.skin : S.main);
    if (S.cord) limb(ctx, sx + (hx - sx) * 0.55, sy + (hy - sy) * 0.55, hx, hy, B.armW * 0.92, S.skin);
    ball(ctx, hx, hy, B.armW * (S.weapon === 'fists' ? 0.78 : 0.62), S.skin, 1.5);
    if (S.wgroup === 'charm') paintWeapon(ctx, S, Pz, hx, hy, A.wa, false);
    if (S.weapon === 'fists' && Pz.atk > 0 && !S.kick) { const p = Math.sin(Math.min(1, Pz.atk / 0.6) * Math.PI); if (p > 0.5) { ctx.fillStyle = rgba('#ffffff', (p - 0.5) * 1.4); circ(ctx, hx + 4, hy, 4 + p * 3); ctx.fill(); } }
  }
  if (S.element === 'fire' && S.wgroup === 'cast') {
    ctx.fillStyle = '#ffd36a';
    for (let i = 0; i < 4; i++) { const p = (Pz.t * 1.3 + i * 0.25) % 1; ctx.globalAlpha = 1 - p; circ(ctx, hx + Math.sin(i * 2.7 + Pz.t * 3) * 8, hy - 10 - p * 22, 1.3); ctx.fill(); }
    ctx.globalAlpha = 1;
  } else if (S.element === 'water') {
    ctx.strokeStyle = rgba(S.elemCol, 0.7); ctx.lineWidth = 1.4;
    for (let i = 0; i < 2; i++) { const a = Pz.t * (1.5 + i * 0.7); ctx.beginPath(); ctx.ellipse(0, -18, 24 + i * 5, 8 + i * 2, 0, a, a + 2.2); ctx.stroke(); }
  }
}

// ---------------------------------------------------------------- portraits
export function heroPortrait(ctx, def, size) {
  if (!ctx) return;
  size = num(size, 128);
  const S = heroSpec(def);
  ctx.save();
  try {
    const bg = ctx.createRadialGradient(size * 0.32, size * 0.25, size * 0.05, size * 0.5, size * 0.55, size * 0.9);
    bg.addColorStop(0, mix(S.main, '#ffe3a8', 0.5)); bg.addColorStop(0.5, mix(S.main, '#3a2030', 0.25)); bg.addColorStop(1, shade(S.main, -0.7));
    ctx.fillStyle = bg; ctx.fillRect(0, 0, size, size);
    ctx.save(); ctx.translate(size * 0.15, size * 0.12); ctx.fillStyle = rgba('#fff3d0', 0.08);
    for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU; ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, size * 1.4, a, a + 0.16); ctx.closePath(); ctx.fill(); }
    ctx.restore();
    ctx.fillStyle = rgba(shade(S.main, -0.6), 0.45);
    for (let i = 0; i < 5; i++) { const x = (i / 4) * size, y = size * (0.86 + (i % 2) * 0.06); ell(ctx, x, y, size * 0.18, size * 0.07, (i - 2) * 0.4); ctx.fill(); }
    const top = S.topY, bottom = S.body.sh + 15, sc = (size * 0.94) / (bottom - top);
    ctx.translate(size * 0.47, size * 0.04 - top * sc);
    ctx.scale(sc, sc);
    LX = -1;
    const Pz = POSE;
    Pz.aim = 0.3; Pz.back = false; Pz.moving = false; Pz.walk = 0; Pz.bob = 0; Pz.atk = 0; Pz.t = 0.7; Pz.detail = true;
    paintHero(ctx, S, Pz);
    Pz.detail = false;
  } catch (err) { if (typeof console !== 'undefined') console.warn('[art] portrait', err); }
  ctx.restore();
  const vg = ctx.createRadialGradient(size * 0.5, size * 0.45, size * 0.35, size * 0.5, size * 0.5, size * 0.75);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(10,4,12,0.55)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = rgba(S.acc, 0.8); ctx.lineWidth = Math.max(1, size / 64); ctx.strokeRect(size / 128 + 0.5, size / 128 + 0.5, size - size / 64 - 1, size - size / 64 - 1);
}

// ================================================================== MINIONS (cached sprites)
const _minion = new Map();
function minionSprite(ti, type, r, flip, frame) {
  const rr0 = clamp(Math.round(r), 6, 60);
  const key = ((((ti * 3 + type) * 64 + rr0) * 2 + (flip > 0 ? 1 : 0)) * 16) + frame;
  let s = _minion.get(key);
  if (s) return s;
  const w = rr0 * 4.8, h = rr0 * 5.2, ax = w / 2, ay = rr0 * 3.7;
  const c = makeCanvas(w * SPR, h * SPR), g = c.getContext('2d');
  g.scale(SPR, SPR); g.translate(ax, ay);
  try { paintMinion(g, ti, type, rr0, flip, frame); } catch (err) { if (typeof console !== 'undefined') console.warn('[art] minion', err); }
  s = { c, ax, ay, w, h };
  _minion.set(key, s);
  return s;
}

export function drawMinion(ctx, e, t) {
  if (!ctx || !e) return;
  t = num(t, 0);
  const ti = teamIdx(e.team) === 1 ? 1 : 0, type = clamp(e.type | 0, 0, 2);
  const r = e.r > 0 ? e.r : (type === 2 ? 28 : type === 1 ? 18 : 20);
  const flip = Math.cos(num(e.face, 0)) < 0 ? -1 : 1;
  let frame = 0;
  if (e.atk > 0) frame = 7 + Math.min(4, (e.atk * 5) | 0);
  else if (e.moving) { const ph = typeof e.id === 'number' ? e.id * 0.37 : 0; frame = 1 + ((((t * 9 + ph * 6) % 6) + 6) % 6 | 0); }
  const s = minionSprite(ti, type, r, flip, frame);
  ctx.drawImage(s.c, num(e.x, 0) - s.ax, num(e.y, 0) - s.ay, s.w, s.h);
}

function paintMinion(g, ti, type, r, flip, frame) {
  const tc = TEAM_COLORS[ti], td = TEAM_DARK[ti], tl = TEAM_LIGHT[ti];
  const walk = frame >= 1 && frame <= 6 ? ((frame - 1) / 6) * TAU : null;
  const atk = frame >= 7 ? (frame - 7 + 0.5) / 5 : 0;
  g.fillStyle = rgba(tc, 0.2); ell(g, 0, 0, r * 0.95, r * 0.95 * 0.62); g.fill();
  g.strokeStyle = rgba(tc, 0.65); g.lineWidth = 1.3; g.stroke();
  g.fillStyle = 'rgba(18,8,22,0.3)'; ell(g, r * 0.16, r * 0.14, r * 0.78, r * 0.36); g.fill();
  const k = type === 2 ? r / 24 : r / 16;
  g.scale(k * flip, k);
  LX = -flip;
  const clay = '#c8703f', clayD = '#8c4626';
  const st = walk != null ? Math.sin(walk) : 0, bob = walk != null ? Math.abs(Math.cos(walk)) * 1.2 : 0;
  if (type === 2) {
    // ox-cart siege with an ember mortar
    const rec = atk > 0.3 && atk < 0.8 ? Math.sin(((atk - 0.3) / 0.5) * Math.PI) * 2.5 : 0;
    g.translate(-rec, -bob * 0.5);
    const spin = walk != null ? walk : 0;
    ball(g, 1, -13, 9, '#5a3a22', 1.8);
    g.beginPath(); g.moveTo(-19, -24); g.lineTo(15, -24); g.lineTo(18, -10); g.lineTo(-17, -8); g.closePath(); solid(g, '#8a5a32', 0, -16, 16, 2);
    g.strokeStyle = 'rgba(40,20,10,0.6)'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(-18, -19); g.lineTo(16, -19); g.moveTo(-17.5, -14); g.lineTo(17, -14); g.stroke();
    g.beginPath(); g.moveTo(-15, -24); g.lineTo(12, -24); g.lineTo(10, -15); g.lineTo(-1, -17); g.lineTo(-13, -15); g.closePath(); solid(g, tc, -2, -20, 12, 1.6);
    g.fillStyle = tl; g.fillRect(-13, -22, 23, 1.6);
    g.save(); g.translate(18, -20);
    g.beginPath(); g.ellipse(4, 0, 5, 4, 0, 0, TAU); solid(g, '#a8733e', 4, 0, 5, 1.6);
    g.strokeStyle = OUT; g.lineWidth = 2.6; g.beginPath(); g.moveTo(2, -3); g.quadraticCurveTo(-1, -9, 3, -12); g.moveTo(6, -3); g.quadraticCurveTo(10, -9, 7, -12); g.stroke();
    g.strokeStyle = '#efe2c4'; g.lineWidth = 1.5; g.stroke();
    g.fillStyle = '#1d1420'; circ(g, 6, -1, 0.9); g.fill();
    g.restore();
    g.beginPath(); g.moveTo(-8, -24); g.lineTo(-10, -36); g.quadraticCurveTo(-3, -40, 4, -36); g.lineTo(2, -24); g.closePath(); solid(g, '#6f675c', -3, -30, 8, 1.8);
    const hot = atk > 0.35 && atk < 0.7 ? 1 : 0.4;
    glow(g, -3, -37, 9 + hot * 10, tc, 0.6 + hot * 0.4);
    g.fillStyle = mix(tc, '#ffffff', 0.5); ell(g, -3, -36.5, 5.5, 1.8); g.fill();
    if (atk > 0.35 && atk < 0.8) { g.fillStyle = rgba('#e8e2d8', 0.7 * (1 - atk)); circ(g, -1, -44 - atk * 8, 4 + atk * 4); g.fill(); }
    g.strokeStyle = '#4a2e1a'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(-17, -22); g.lineTo(-17, -42); g.stroke();
    g.beginPath(); g.moveTo(-16.5, -42); g.quadraticCurveTo(-9, -40 + st * 1.5, -5, -38); g.lineTo(-16.5, -35); g.closePath(); solid(g, tc, -12, -39, 5, 1.2);
    ball(g, -3, -4, 9.5, '#7a4e2c', 1.8);
    g.strokeStyle = '#3b2414'; g.lineWidth = 1.3; g.beginPath();
    for (let i = 0; i < 4; i++) { const a = spin + (i * Math.PI) / 4; g.moveTo(-3 + Math.cos(a) * 8, -4 + Math.sin(a) * 8); g.lineTo(-3 - Math.cos(a) * 8, -4 - Math.sin(a) * 8); }
    g.stroke();
    g.strokeStyle = '#a7a39b'; g.lineWidth = 1.4; circ(g, -3, -4, 8.6); g.stroke();
    ball(g, -3, -4, 2.2, tc, 1);
    return;
  }
  // legs
  limb(g, -3.5, -5, -3.5 - st * 3, 2.5, 4.6, clayD);
  limb(g, 3.5, -5, 3.5 + st * 3, 2.5, 4.6, clay);
  g.translate(0, -bob);
  if (type === 0) {
    const s = swingCurve(atk);
    const ba = -2.2 + (s > 0 ? s * 1.9 : s * 0.4);
    const hx = -5 + Math.cos(ba) * 8, hy = -16 + Math.sin(ba) * 8;
    g.save(); g.translate(hx, hy); g.rotate(ba + 0.5 + (s > 0 ? s * 0.4 : 0));
    g.beginPath(); g.moveTo(-3, -1.4); g.lineTo(8, -2.2); g.quadraticCurveTo(14, -3.6, 14, 0); g.quadraticCurveTo(14, 3.6, 8, 2.2); g.lineTo(-3, 1.4); g.closePath(); solid(g, '#7a4a28', 6, 0, 8, 1.6);
    g.fillStyle = tl; g.fillRect(9, -2.6, 1.4, 5.2);
    g.restore();
    limb(g, -5, -16, hx, hy, 4, clayD);
    if (s > 0.2) { g.fillStyle = rgba('#ffffff', 0.4 * Math.min(1, s)); g.beginPath(); g.arc(-5, -16, 22, -2.2, ba + 0.3); g.arc(-5, -16, 12, ba + 0.3, -2.2, true); g.closePath(); g.fill(); }
    rr(g, -8.5, -20, 17, 15, 6); solid(g, clay, 0, -12, 10, 2);
    g.beginPath(); g.moveTo(-8.4, -13); g.lineTo(8.4, -13); g.lineTo(8, -7); g.quadraticCurveTo(0, -4, -8, -7); g.closePath(); g.fillStyle = tc; g.fill();
    g.fillStyle = '#3b2414'; g.fillRect(-8.4, -14, 16.8, 2); g.fillStyle = GOLD; g.fillRect(-1.2, -14.4, 2.4, 2.8);
    rr(g, -8.5, -20, 17, 15, 6); shadeAt(g, 0, -12, 10);
    ball(g, 1.5, -25.5, 7.6, clay, 2);
    g.fillStyle = '#1d1420'; ell(g, 3.6, -25, 1, 1.5); g.fill(); ell(g, 7, -25, 0.9, 1.4); g.fill();
    g.fillStyle = 'rgba(200,40,40,0.55)'; circ(g, 2.5, -22.2, 1.2); g.fill();
    g.beginPath(); g.arc(1.5, -25.5, 8.4, Math.PI + 0.15, -0.1); g.lineTo(9.3, -27); g.lineTo(-6.6, -27); g.closePath(); solid(g, tc, 1.5, -29, 8, 1.8);
    g.beginPath(); g.moveTo(-3, -33); g.quadraticCurveTo(2, -38, 6, -33); g.closePath(); g.fillStyle = tl; g.fill(); g.lineWidth = 1; g.strokeStyle = OUT; g.stroke();
    const push = atk > 0.3 && atk < 0.75 ? 2 : 0;
    g.beginPath(); g.ellipse(9 + push, -12, 5.2, 7, 0, 0, TAU); solid(g, td, 9 + push, -12, 7, 1.8);
    g.strokeStyle = tc; g.lineWidth = 1.6; g.beginPath(); g.ellipse(9 + push, -12, 3.8, 5.4, 0, 0, TAU); g.stroke();
    g.fillStyle = tl; circ(g, 9 + push, -12, 1.6); g.fill();
  } else {
    const c = atk > 0 ? Math.sin(Math.min(1, atk / 0.55) * Math.PI * 0.5) * (atk > 0.8 ? (1 - atk) / 0.2 : 1) : 0;
    rr(g, -7, -19, 14, 14, 5.5); solid(g, clay, 0, -12, 9, 2);
    g.beginPath(); g.moveTo(-8, -18); g.lineTo(8, -18); g.lineTo(6.5, -9); g.lineTo(3, -11); g.lineTo(0, -8.5); g.lineTo(-3, -11); g.lineTo(-6.5, -9); g.closePath(); solid(g, tc, 0, -14, 8, 1.6);
    g.fillStyle = tl; g.fillRect(-7, -16.5, 14, 1.4);
    limb(g, -4.5, -15, -6, -8, 3.6, clayD);
    ball(g, 1, -24, 7.2, clay, 2);
    g.fillStyle = '#1d1420'; ell(g, 3, -23.5, 1, 1.4); g.fill(); ell(g, 6.3, -23.5, 0.9, 1.3); g.fill();
    g.fillStyle = 'rgba(200,40,40,0.55)'; circ(g, 2, -21, 1.1); g.fill();
    g.beginPath(); g.moveTo(-10, -27); g.quadraticCurveTo(1, -24, 12, -27); g.lineTo(2, -41); g.closePath(); solid(g, tc, 1, -31, 9, 1.8);
    g.strokeStyle = tl; g.lineWidth = 1.4; g.beginPath(); g.moveTo(-7.5, -28.5); g.quadraticCurveTo(1, -26.5, 9.5, -28.5); g.stroke();
    const sa = -1.35 * (1 - c) + -0.3 * c, hx = 4.5 + Math.cos(0.6 - c * 0.9) * 7, hy = -15 + Math.sin(0.6 - c * 0.9) * 7;
    g.save(); g.translate(hx, hy); g.rotate(sa);
    limb(g, -5, 0, 17, 0, 2, '#6b4426');
    glow(g, 19, 0, 8 + c * 10, tc, 0.7 + c * 0.3);
    ball(g, 19, 0, 3, mix(tc, '#ffffff', 0.35), 1.2);
    g.restore();
    limb(g, 4.5, -15, hx, hy, 3.6, clay);
  }
}

// ================================================================== TOWERS
const _towers = new Map(), _crystal = [];
function towerSprite(ti, tier, dmg, R, dead) {
  const key = ti + '|' + tier + '|' + (dmg ? 1 : 0) + '|' + Math.round(R) + '|' + (dead ? 1 : 0);
  let s = _towers.get(key);
  if (s) return s;
  const u = R / 46, w = 260 * u, h = 330 * u, ax = 110 * u, ay = 290 * u;
  const c = makeCanvas(w * SPR, h * SPR), g = c.getContext('2d');
  g.scale(SPR, SPR); g.translate(ax, ay); g.scale(u, u);
  let top = -150;
  try { top = paintTower(g, ti, tier, dmg, dead); } catch (err) { if (typeof console !== 'undefined') console.warn('[art] tower', err); }
  s = { c, ax, ay, w, h, top: top * u };
  _towers.set(key, s);
  return s;
}
function crystalSprite(ti) {
  if (_crystal[ti]) return _crystal[ti];
  const c = makeCanvas(40 * SPR, 64 * SPR), g = c.getContext('2d');
  g.scale(SPR, SPR); g.translate(20, 34);
  const tc = ti < 2 ? TEAM_COLORS[ti] : NEUTRAL, tl = ti < 2 ? TEAM_LIGHT[ti] : '#ffe2a8', td = ti < 2 ? TEAM_DARK[ti] : '#9a5a14';
  g.lineJoin = 'round';
  g.beginPath(); g.moveTo(0, -30); g.lineTo(11, -6); g.lineTo(0, 26); g.lineTo(-11, -6); g.closePath();
  g.lineWidth = 2.4; g.strokeStyle = OUT; g.stroke(); g.fillStyle = tc; g.fill();
  g.fillStyle = tl; g.beginPath(); g.moveTo(0, -30); g.lineTo(-11, -6); g.lineTo(-2, -4); g.closePath(); g.fill();
  g.fillStyle = mix(tc, '#ffffff', 0.25); g.beginPath(); g.moveTo(0, -30); g.lineTo(-2, -4); g.lineTo(3, -5); g.closePath(); g.fill();
  g.fillStyle = td; g.beginPath(); g.moveTo(11, -6); g.lineTo(0, 26); g.lineTo(3, -5); g.closePath(); g.fill();
  g.fillStyle = shade(tc, -0.15); g.beginPath(); g.moveTo(-11, -6); g.lineTo(-2, -4); g.lineTo(0, 26); g.closePath(); g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(-1, -25); g.lineTo(-8, -7); g.stroke();
  return (_crystal[ti] = c);
}

function towerSeg(g, y0, h, w0, w1, col, colD) {
  const y1 = y0 - h;
  g.beginPath(); g.moveTo(-w0 / 2, y0); g.lineTo(-w1 / 2, y1); g.lineTo(w1 / 2, y1); g.lineTo(w0 / 2, y0);
  g.ellipse(0, y0, w0 / 2, w0 * 0.2, 0, 0, Math.PI, false); g.closePath();
  const lg = g.createLinearGradient(-w0 / 2, 0, w0 / 2, 0);
  lg.addColorStop(0, shade(col, 0.25)); lg.addColorStop(0.35, col); lg.addColorStop(1, colD);
  g.lineWidth = 2.6; g.strokeStyle = OUT; g.stroke(); g.fillStyle = lg; g.fill();
  ell(g, 0, y1, w1 / 2, w1 * 0.2); g.fillStyle = shade(col, 0.15); g.fill(); g.lineWidth = 2; g.stroke();
  return y1;
}
function paintTower(g, ti, tier, dmg, dead) {
  const tc = ti < 2 ? TEAM_COLORS[ti] : NEUTRAL, td = ti < 2 ? TEAM_DARK[ti] : '#9a5a14', tl = ti < 2 ? TEAM_LIGHT[ti] : '#ffe2a8';
  LX = -1;
  const H = dead ? 40 : 120 + tier * 35;
  g.save(); g.rotate(0.55); g.fillStyle = 'rgba(24,10,30,0.18)'; rr(g, -12, -30, H * 0.95 + 30, 60, 30); g.fill();
  g.fillStyle = 'rgba(24,10,30,0.14)'; rr(g, -10, -22, H * 0.7 + 20, 44, 22); g.fill(); g.restore();
  // plinth
  g.beginPath(); g.moveTo(-54, -12); g.lineTo(-54, -2); g.ellipse(0, -2, 54, 26, 0, Math.PI, 0, true); g.lineTo(54, -12); g.closePath();
  g.lineWidth = 2.4; g.strokeStyle = OUT; g.stroke(); g.fillStyle = '#6a6254'; g.fill();
  g.strokeStyle = 'rgba(30,20,20,0.45)'; g.lineWidth = 1; g.beginPath();
  for (let i = -4; i <= 4; i++) { const x = i * 12; g.moveTo(x, -12 + Math.sqrt(Math.max(0, 1 - (x / 54) ** 2)) * 26); g.lineTo(x, -2 + Math.sqrt(Math.max(0, 1 - (x / 54) ** 2)) * 26); }
  g.stroke();
  ell(g, 0, -12, 54, 26); g.fillStyle = '#a69d8b'; g.fill(); g.lineWidth = 2.2; g.strokeStyle = OUT; g.stroke();
  g.strokeStyle = 'rgba(70,60,50,0.5)'; g.lineWidth = 1; ell(g, 0, -12, 42, 20); g.stroke();
  g.beginPath(); for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; g.moveTo(Math.cos(a) * 42, -12 + Math.sin(a) * 20); g.lineTo(Math.cos(a) * 54, -12 + Math.sin(a) * 26); } g.stroke();
  g.strokeStyle = rgba(tc, 0.85); g.lineWidth = 3; ell(g, 0, -12, 34, 15.5); g.stroke();
  g.strokeStyle = rgba(tl, 0.7); g.lineWidth = 1; ell(g, 0, -12, 34, 15.5); g.stroke();
  g.fillStyle = 'rgba(255,244,220,0.25)'; g.beginPath(); g.ellipse(0, -12, 52, 24, 0, Math.PI * 1.05, Math.PI * 1.6); g.ellipse(0, -12, 44, 19, 0, Math.PI * 1.6, Math.PI * 1.05, true); g.fill();
  g.fillStyle = 'rgba(110,150,60,0.8)'; for (const [x, y] of [[-46, -4], [40, 6], [-20, 12]]) { ell(g, x, y, 7, 3); g.fill(); }
  if (dead) {
    const rnd = mulberry32(ti * 13 + tier);
    towerSeg(g, -14, 22, 58, 52, '#8f877a', '#555048');
    g.fillStyle = '#3a3530'; g.beginPath(); g.moveTo(-26, -36); g.lineTo(-12, -44); g.lineTo(0, -34); g.lineTo(14, -46); g.lineTo(26, -36); g.closePath(); g.fill();
    for (let i = 0; i < 9; i++) boulder(g, (rnd() - 0.5) * 100, -6 + (rnd() - 0.3) * 30, 5 + rnd() * 7, rnd, false);
    return -40;
  }
  // body
  const stone = '#9a9282', stoneD = '#504a42', wood = '#8a5a34', woodD = '#4a2e1c';
  let y = -14;
  const faceH = tier === 3 ? 64 : 56;
  const yFace = y;
  y = towerSeg(g, y, faceH, 60, 52, stone, stoneD);
  // carved guardian face
  const fy = yFace - faceH * 0.55;
  g.fillStyle = 'rgba(40,30,30,0.55)'; rr(g, -22, fy - 14, 44, 7, 3); g.fill();
  for (const sx of [-1, 1]) {
    g.beginPath(); g.moveTo(sx * 4, fy - 3); g.quadraticCurveTo(sx * 12, fy - 10, sx * 19, fy - 4); g.quadraticCurveTo(sx * 12, fy + 1, sx * 4, fy - 3); g.closePath();
    g.fillStyle = '#2a2224'; g.fill();
    g.beginPath(); g.moveTo(sx * 7, fy - 3.5); g.quadraticCurveTo(sx * 12, fy - 7, sx * 16, fy - 4); g.quadraticCurveTo(sx * 12, fy - 1.5, sx * 7, fy - 3.5); g.fillStyle = tc; g.fill();
  }
  g.fillStyle = 'rgba(40,30,30,0.5)'; g.beginPath(); g.moveTo(-3, fy); g.lineTo(3, fy); g.lineTo(5, fy + 9); g.lineTo(-5, fy + 9); g.closePath(); g.fill();
  rr(g, -16, fy + 12, 32, 9, 2); g.fillStyle = '#2a2224'; g.fill();
  g.fillStyle = '#d8d0c0'; for (let i = -3; i <= 3; i++) g.fillRect(i * 4.4 - 1.6, fy + 12.5, 3.2, 4);
  g.strokeStyle = 'rgba(255,250,235,0.35)'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(-28, yFace - 4); g.lineTo(-25, y + 6); g.stroke();
  if (tier === 3) { g.strokeStyle = GOLD; g.lineWidth = 2.4; g.beginPath(); g.ellipse(0, y + 8, 27, 8, 0, 0.1, Math.PI - 0.1); g.stroke(); }
  const wings = tier >= 2 ? tier - 1 : 0;
  for (let k = 0; k < wings; k++) {
    const y0 = y;
    y = towerSeg(g, y, 40, 50, 44, wood, woodD);
    g.strokeStyle = rgba(tc, 0.9); g.lineWidth = 3; g.beginPath();
    for (let i = 0; i < 6; i++) { const x = -21 + i * 8; g.lineTo(x, y0 - 12 - (i % 2) * 7); }
    g.stroke();
    g.fillStyle = GOLD; for (const x of [-14, 0, 14]) { circ(g, x, y0 - 28, 2.2); g.fill(); }
    for (const sx of [-1, 1]) {
      g.save(); g.translate(sx * 22, y0 - 26); g.scale(sx, 1);
      for (let i = 0; i < 4; i++) {
        g.save(); g.rotate(-0.5 + i * 0.32);
        g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(12, -6, 26 - i * 2, 0); g.quadraticCurveTo(12, 5, 0, 0);
        g.lineWidth = 1.8; g.strokeStyle = OUT; g.stroke(); g.fillStyle = i % 2 ? tc : tl; g.fill();
        g.restore();
      }
      g.restore();
    }
    for (const sx of [-1, 1]) {
      const bx = sx * 18;
      g.beginPath(); g.moveTo(bx - 5, y0 - 6); g.lineTo(bx + 5, y0 - 6); g.lineTo(bx + 5, y0 + 18); g.lineTo(bx, y0 + 13); g.lineTo(bx - 5, y0 + 18); g.closePath();
      g.lineWidth = 1.6; g.strokeStyle = OUT; g.stroke(); g.fillStyle = td; g.fill();
      g.fillStyle = tl; circ(g, bx, y0 + 4, 2); g.fill();
    }
  }
  // cradle
  y = towerSeg(g, y, 24, tier === 1 ? 44 : 40, 32, wood, woodD);
  g.fillStyle = tc; g.fillRect(-20, y + 10, 40, 3);
  g.lineCap = 'round';
  for (const [sx, ex] of [[-14, -20], [14, 20], [-6, -8], [6, 8]]) {
    g.beginPath(); g.moveTo(sx, y + 2); g.quadraticCurveTo(ex * 1.25, y - 18, ex * 0.55, y - 34);
    g.strokeStyle = OUT; g.lineWidth = 6.5; g.stroke(); g.strokeStyle = sx < 0 ? '#a8784a' : woodD; g.lineWidth = 4; g.stroke();
  }
  if (tier === 3) { g.fillStyle = GOLD; for (const sx of [-1, 1]) { circ(g, sx * 11, y - 34, 2.6); g.fill(); } }
  if (dmg) {
    g.strokeStyle = '#1e1716'; g.lineWidth = 2.2; g.lineJoin = 'miter';
    g.beginPath(); g.moveTo(-26, yFace - 8); g.lineTo(-14, yFace - 22); g.lineTo(-18, yFace - 34); g.lineTo(-6, yFace - 46); g.moveTo(-14, yFace - 22); g.lineTo(-4, yFace - 24);
    g.moveTo(20, y + 50); g.lineTo(12, y + 36); g.lineTo(18, y + 24); g.stroke();
    g.strokeStyle = 'rgba(255,240,220,0.4)'; g.lineWidth = 1; g.beginPath(); g.moveTo(-25, yFace - 6); g.lineTo(-13, yFace - 20); g.stroke();
    g.globalCompositeOperation = 'destination-out';
    g.beginPath(); g.moveTo(16, y + 2); g.lineTo(26, y + 6); g.lineTo(27, y + 28); g.lineTo(19, y + 20); g.lineTo(21, y + 10); g.closePath(); g.fill();
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = 'rgba(20,10,10,0.35)'; ell(g, 6, -4, 30, 8); g.fill();
    const rnd = mulberry32(tier * 17 + ti);
    for (let i = 0; i < 6; i++) boulder(g, 20 + rnd() * 40, -2 + rnd() * 18, 3 + rnd() * 5, rnd, false);
    g.fillStyle = 'rgba(30,20,20,0.35)'; ell(g, -10, yFace - 30, 10, 6); g.fill();
  }
  return y - 30;
}

export function drawTower(ctx, e, t) {
  if (!ctx || !e) return;
  t = num(t, 0);
  const ti = teamIdx(e.team), tier = clamp(num(e.tier, 1) | 0, 1, 3), R = e.r > 0 ? e.r : 46, u = R / 46;
  const x = num(e.x, 0), y = num(e.y, 0), tc = ti < 2 ? TEAM_COLORS[ti] : NEUTRAL;
  const maxHp = num(e.maxHp, 1) || 1, hp = num(e.hp, maxHp), dead = hp <= 0, dmg = hp < maxHp * 0.5;
  if (e.showRange && !dead) {
    const rg = num(e.range, 650);
    ctx.fillStyle = rgba(tc, 0.05); circ(ctx, x, y, rg); ctx.fill();
    ctx.setLineDash(DASH_RANGE); ctx.lineDashOffset = -t * 20;
    ctx.strokeStyle = rgba(tc, 0.5); ctx.lineWidth = 3; ctx.stroke();
    ctx.setLineDash(NO_DASH);
  }
  const s = towerSprite(ti, tier, dmg, R, dead);
  ctx.drawImage(s.c, x - s.ax, y - s.ay, s.w, s.h);
  if (dead) return;
  const flick = dmg ? (Math.sin(t * 23) > 0.6 ? 0.5 : 1) : 1;
  const bob = Math.sin(t * 2.2 + x * 0.01) * 4 * u, cy = y + s.top + bob + (dmg ? 6 * u : 0);
  const fire = e.firing ? 1 : 0;
  glow(ctx, x, cy, (42 + fire * 30 + Math.sin(t * 3) * 4) * u, tc, (0.55 + fire * 0.45) * flick);
  const sc = (tier === 3 ? 1.15 : 1) * u, cs = crystalSprite(ti);
  if (dmg) { ctx.save(); ctx.translate(x, cy); ctx.rotate(0.18); ctx.drawImage(cs, -20 * sc, -34 * sc, 40 * sc, 64 * sc); ctx.restore(); }
  else ctx.drawImage(cs, x - 20 * sc, cy - 34 * sc, 40 * sc, 64 * sc);
  ctx.fillStyle = rgba(mix(tc, '#ffffff', 0.6), 0.9);
  for (let i = 0; i < 3; i++) { const a = t * 1.8 + i * 2.09; ctx.fillRect(x + Math.cos(a) * 22 * u - 1.5, cy + Math.sin(a) * 7 * u - 1.5, 3, 3); }
  if (fire) {
    ctx.strokeStyle = rgba('#ffffff', 0.8); ctx.lineWidth = 2; ell(ctx, x, cy, 24 * u, 10 * u); ctx.stroke();
    star(ctx, x, cy - 4 * u, 7 * u, '#ffffff', t * 3);
  }
  if (dmg) {
    for (let i = 0; i < 3; i++) {
      const p = (t * 0.35 + i / 3) % 1;
      ctx.fillStyle = rgba('#3a3236', 0.35 * (1 - p)); circ(ctx, x + 14 * u + Math.sin(p * 5 + i) * 6 * u, y + s.top * 0.45 - p * 60 * u, (6 + p * 12) * u); ctx.fill();
    }
  }
}
const DASH_RANGE = [18, 12];

// ================================================================== CORE
const _cores = new Map();
function coreSprite(ti, R, dmg) {
  const key = ti + '|' + Math.round(R) + '|' + (dmg ? 1 : 0);
  let s = _cores.get(key);
  if (s) return s;
  const u = R / 80, w = 300 * u, h = 330 * u, ax = 140 * u, ay = 220 * u;
  const c = makeCanvas(w * SPR, h * SPR), g = c.getContext('2d');
  g.scale(SPR, SPR); g.translate(ax, ay); g.scale(u, u);
  try { paintCore(g, ti, dmg); } catch (err) { if (typeof console !== 'undefined') console.warn('[art] core', err); }
  s = { c, ax, ay, w, h };
  _cores.set(key, s);
  return s;
}
function crystalShape(g, x, y, w, h, tc, tl, td, lean) {
  g.save(); g.translate(x, y); g.rotate(lean || 0);
  g.beginPath(); g.moveTo(-w / 2, 0); g.lineTo(-w / 2, -h * 0.72); g.lineTo(0, -h); g.lineTo(w / 2, -h * 0.72); g.lineTo(w / 2, 0); g.closePath();
  g.lineWidth = 2.6; g.strokeStyle = OUT; g.stroke(); g.fillStyle = tc; g.fill();
  g.fillStyle = tl; g.beginPath(); g.moveTo(-w / 2, 0); g.lineTo(-w / 2, -h * 0.72); g.lineTo(0, -h); g.lineTo(-w * 0.12, -h * 0.7); g.lineTo(-w * 0.12, 0); g.closePath(); g.fill();
  g.fillStyle = td; g.beginPath(); g.moveTo(w / 2, 0); g.lineTo(w / 2, -h * 0.72); g.lineTo(0, -h); g.lineTo(w * 0.15, -h * 0.7); g.lineTo(w * 0.15, 0); g.closePath(); g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(-w * 0.32, -h * 0.1); g.lineTo(-w * 0.32, -h * 0.68); g.stroke();
  g.restore();
}
function paintCore(g, ti, dmg) {
  const tc = ti < 2 ? TEAM_COLORS[ti] : NEUTRAL, td = ti < 2 ? TEAM_DARK[ti] : '#9a5a14', tl = ti < 2 ? TEAM_LIGHT[ti] : '#ffe2a8';
  LX = -1;
  g.save(); g.rotate(0.55); g.fillStyle = 'rgba(24,10,30,0.2)'; rr(g, -30, -60, 210, 120, 60); g.fill(); g.restore();
  for (const [rx, ry, hh, col] of [[104, 50, 12, '#7d7464'], [82, 39, 12, '#958b78'], [60, 28, 10, '#aaa08c']]) {
    const base = -(rx === 104 ? 0 : rx === 82 ? 12 : 24);
    g.beginPath(); g.moveTo(-rx, base - hh); g.lineTo(-rx, base); g.ellipse(0, base, rx, ry, 0, Math.PI, 0, true); g.lineTo(rx, base - hh); g.closePath();
    g.lineWidth = 2.4; g.strokeStyle = OUT; g.stroke(); g.fillStyle = shade(col, -0.3); g.fill();
    ell(g, 0, base - hh, rx, ry); g.fillStyle = col; g.fill(); g.stroke();
    g.fillStyle = 'rgba(255,244,220,0.22)'; g.beginPath(); g.ellipse(0, base - hh, rx - 3, ry - 2, 0, Math.PI * 1.05, Math.PI * 1.6); g.ellipse(0, base - hh, rx - 12, ry - 7, 0, Math.PI * 1.6, Math.PI * 1.05, true); g.fill();
  }
  g.strokeStyle = rgba(tc, 0.9); g.lineWidth = 3; ell(g, 0, -12, 92, 44); g.stroke();
  g.fillStyle = tl;
  for (let i = 0; i < 16; i++) { const a = (i / 16) * TAU; g.save(); g.translate(Math.cos(a) * 92, -12 + Math.sin(a) * 44); g.rotate(a); g.fillRect(-2, -1.2, 4, 2.4); g.restore(); }
  for (const a of [Math.PI * 0.8, Math.PI * 0.2, Math.PI * 1.2, Math.PI * 1.8].sort((p, q) => Math.sin(p) - Math.sin(q))) {
    const x = Math.cos(a) * 96, y = Math.sin(a) * 46 - 4;
    g.fillStyle = 'rgba(20,10,20,0.25)'; ell(g, x + 6, y + 4, 9, 4); g.fill();
    rr(g, x - 5, y - 28, 10, 28, 2); g.lineWidth = 2; g.strokeStyle = OUT; g.stroke(); g.fillStyle = '#8d8472'; g.fill();
    g.fillStyle = '#b3a993'; g.fillRect(x - 5, y - 28, 4, 28);
    ell(g, x, y - 29, 7.5, 3.4); g.fillStyle = '#6d6252'; g.fill(); g.stroke();
    g.fillStyle = '#ff8a2a'; ell(g, x, y - 29.5, 5.5, 2.2); g.fill(); g.fillStyle = '#ffe07a'; ell(g, x - 1, y - 30, 2.6, 1); g.fill();
  }
  const by = -34;
  crystalShape(g, -34, by + 4, 20, 58, tc, tl, td, -0.42);
  crystalShape(g, 34, by + 6, 18, 52, tc, tl, td, 0.45);
  crystalShape(g, -18, by + 12, 18, 80, tc, tl, td, -0.18);
  crystalShape(g, 20, by + 14, 16, 70, tc, tl, td, 0.2);
  crystalShape(g, 0, by + 16, 34, 150, tc, tl, td, 0);
  crystalShape(g, -6, by + 26, 14, 40, tc, tl, td, -0.6);
  crystalShape(g, 10, by + 28, 12, 34, tc, tl, td, 0.6);
  if (dmg) {
    g.strokeStyle = '#120a14'; g.lineWidth = 2.4; g.lineJoin = 'miter';
    g.beginPath(); g.moveTo(-8, by - 60); g.lineTo(2, by - 84); g.lineTo(-4, by - 98); g.moveTo(6, by - 20); g.lineTo(14, by - 44); g.lineTo(9, by - 56); g.moveTo(-60, -8); g.lineTo(-40, -2); g.lineTo(-30, 8); g.stroke();
  }
}

export function drawCore(ctx, e, t) {
  if (!ctx || !e) return;
  t = num(t, 0);
  const ti = teamIdx(e.team), R = e.r > 0 ? e.r : 80, u = R / 80, x = num(e.x, 0), y = num(e.y, 0);
  const tc = ti < 2 ? TEAM_COLORS[ti] : NEUTRAL;
  const maxHp = num(e.maxHp, 1) || 1, hp = num(e.hp, maxHp), dmg = hp < maxHp * 0.5;
  const pulse = 0.5 + 0.5 * Math.sin(t * 2.6);
  glow(ctx, x, y - 60 * u, (150 + pulse * 25) * u, tc, 0.32 + pulse * 0.18);
  const s = coreSprite(ti, R, dmg);
  ctx.drawImage(s.c, x - s.ax, y - s.ay, s.w, s.h);
  glow(ctx, x, y - 95 * u, (55 + pulse * 18) * u, mix(tc, '#ffffff', 0.4), 0.55 + pulse * 0.4);
  glow(ctx, x, y - 95 * u, 22 * u, '#ffffff', 0.5 + pulse * 0.3);
  for (let i = 0; i < 4; i++) {
    const a = t * 0.9 + (i * TAU) / 4, ox = x + Math.cos(a) * 70 * u, oy = y - 70 * u + Math.sin(a) * 24 * u + Math.sin(t * 2 + i) * 6 * u;
    if (Math.sin(a) < 0) { glow(ctx, ox, oy, 14 * u, tc, 0.7); }
    ball(ctx, ox, oy, 5 * u, '#7a7264', 1.4);
    ctx.fillStyle = tc; circ(ctx, ox - 1 * u, oy - 1 * u, 2 * u); ctx.fill();
  }
  ctx.fillStyle = mix(tc, '#ffffff', 0.55);
  for (let i = 0; i < 6; i++) { const p = (t * 0.45 + i / 6) % 1; ctx.globalAlpha = 1 - p; ctx.fillRect(x + Math.sin(i * 2.4 + t) * 34 * u - 1.5, y - 40 * u - p * 160 * u, 3, 3); }
  ctx.globalAlpha = 1;
}

// ================================================================== NEUTRALS
const _nkind = new Map();
function neutralSpecies(e) {
  let src = e.name || e.species || e.mob || (e.camp && (e.camp.def ? e.camp.def.id || e.camp.def.name : e.camp.id || e.camp)) || e.campId || '';
  if (typeof src !== 'string') src = '';
  let sp = _nkind.get(src);
  if (sp) return sp;
  const n = normTxt(src);
  sp = /onca|jaguar/.test(n) ? 'jaguar' : /capivar/.test(n) ? 'capybara' : /quati/.test(n) ? 'coati' : /ipe|arvore|tree/.test(n) ? 'ipe'
    : /fogareu|fogo|fire|brasa/.test(n) ? 'fire' : /mapinguari|boss/.test(n) ? 'mapinguari' : /besouro|beetle/.test(n) ? 'beetle' : '';
  _nkind.set(src, sp);
  return sp;
}

export function drawNeutral(ctx, e, t) {
  if (!ctx || !e) return;
  t = num(t, 0);
  const kind = e.kind === 'small' || e.kind === 'buff' || e.kind === 'boss' ? e.kind : (e.nk || 'small');
  let sp = neutralSpecies(e);
  if (!sp) sp = kind === 'boss' ? 'mapinguari' : kind === 'buff' ? 'fire' : 'capybara';
  const r = e.r > 0 ? e.r : (kind === 'boss' ? 72 : kind === 'buff' ? 48 : 28);
  const x = num(e.x, 0), y = num(e.y, 0), flip = Math.cos(num(e.face, 0)) < 0 ? -1 : 1;
  const atk = e.atk > 0 ? Math.min(1, e.atk) : 0, moving = !!e.moving;
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = 'rgba(240,166,58,0.12)'; circ(ctx, 0, 0, r); ctx.fill();
  ctx.strokeStyle = 'rgba(240,166,58,0.55)'; ctx.lineWidth = 1.6; ctx.stroke();
  ctx.fillStyle = 'rgba(18,8,22,0.26)'; ell(ctx, r * 0.15, r * 0.18, r * 0.85, r * 0.4); ctx.fill();
  const ph = typeof e.id === 'number' ? e.id : 0;
  ctx.scale(flip, 1);
  LX = -flip;
  const lunge = atk > 0.25 && atk < 0.75 ? Math.sin(((atk - 0.25) / 0.5) * Math.PI) : 0;
  try {
    if (sp === 'fire') paintFireSpirit(ctx, r, t + ph, lunge);
    else if (sp === 'mapinguari') paintMapinguari(ctx, r, t + ph, lunge, moving);
    else if (sp === 'ipe') paintIpe(ctx, r, t + ph, lunge, moving);
    else if (sp === 'beetle') paintBeetle(ctx, r, t + ph, lunge, moving);
    else paintQuadruped(ctx, sp, r, t + ph, lunge, moving);
  } catch (err) { /* keep drawing other entities */ }
  ctx.restore();
}

const BEASTS = {
  capybara: { body: '#8b5d38', belly: '#b98a5c', dark: '#5a3a22', snout: 0.55, ear: 'round', tail: 'none', spots: false, moss: true, legs: 0.32 },
  coati: { body: '#9a6438', belly: '#d8b07a', dark: '#4a2e1c', snout: 0.85, ear: 'round', tail: 'ringed', spots: false, moss: false, legs: 0.4 },
  jaguar: { body: '#e2a23e', belly: '#f6dcae', dark: '#3a2414', snout: 0.5, ear: 'round', tail: 'spotted', spots: true, moss: false, legs: 0.45 },
};
function paintQuadruped(ctx, sp, r, t, lunge, moving) {
  const D = BEASTS[sp] || BEASTS.capybara, k = r / 24;
  ctx.scale(k, k);
  const st = moving ? Math.sin(t * 11) : 0, bob = moving ? Math.abs(Math.cos(t * 11)) * 1.2 : Math.sin(t * 2) * 0.4;
  const L = 7 + D.legs * 10;
  ctx.translate(lunge * 4, 0);
  limb(ctx, -10, -8, -10 - st * 3, 3, 4.5, D.dark);
  limb(ctx, 8, -8, 8 + st * 3, 3, 4.5, D.dark);
  if (D.tail !== 'none') {
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-17, -12 - bob); ctx.quadraticCurveTo(-30, -14 + Math.sin(t * 3) * 3, -30, -30);
    ctx.strokeStyle = OUT; ctx.lineWidth = 6; ctx.stroke(); ctx.strokeStyle = D.body; ctx.lineWidth = 4; ctx.stroke();
    ctx.setLineDash(D.tail === 'ringed' ? [3, 3] : [1.5, 4]); ctx.strokeStyle = D.dark; ctx.lineWidth = 4; ctx.stroke(); ctx.setLineDash(NO_DASH);
  }
  ctx.translate(0, -bob);
  ctx.beginPath(); ctx.ellipse(-1, -L - 4, 18, 10.5, 0, 0, TAU); solid(ctx, D.body, -1, -L - 4, 16, 2.2);
  ctx.fillStyle = rgba(D.belly, 0.8); ell(ctx, 0, -L + 1.5, 12, 3.6); ctx.fill();
  if (D.spots) {
    ctx.strokeStyle = D.dark; ctx.lineWidth = 1.3;
    for (const [sx, sy] of [[-10, -L - 7], [-3, -L - 10], [5, -L - 7], [-7, -L - 1], [2, -L - 2], [11, -L - 4]]) { circ(ctx, sx, sy, 2); ctx.stroke(); }
  }
  if (D.moss) {
    ctx.fillStyle = '#5f8f2e'; ctx.beginPath(); ctx.ellipse(-3, -L - 12, 12, 4.2, -0.05, 0, TAU); ctx.fill();
    ctx.fillStyle = '#8fc04a'; ell(ctx, -6, -L - 13.5, 6, 1.8); ctx.fill();
    ctx.fillStyle = '#ff9fc8'; circ(ctx, 2, -L - 13, 1.4); ctx.fill(); ctx.fillStyle = '#ffe14d'; circ(ctx, -8, -L - 12, 1.2); ctx.fill();
    limb(ctx, 4, -L - 14, 6, -L - 19, 1, '#5f8f2e'); ctx.fillStyle = '#8fc04a'; ell(ctx, 7.5, -L - 19, 2.2, 1.2, 0.4); ctx.fill();
  }
  limb(ctx, -12, -L + 1, -12 + st * 3, 3, 5, shade(D.body, -0.1));
  limb(ctx, 9, -L + 1, 9 - st * 3, 3, 5, shade(D.body, -0.1));
  const hx = 17 + lunge * 3, hy = -L - 8;
  ctx.save(); ctx.translate(hx, hy); ctx.rotate(-lunge * 0.25);
  if (D.ear === 'round') { ball(ctx, -4, -7.5, 3, D.body, 1.6); }
  if (sp === 'jaguar') { ball(ctx, 3, -8, 2.8, D.body, 1.6); }
  const sn = D.snout * 12;
  ctx.beginPath(); ctx.ellipse(1, 0, 7.5, 6.5, 0, 0, TAU); solid(ctx, D.body, 1, 0, 7, 2);
  ctx.beginPath(); ctx.ellipse(4 + sn * 0.5, 1.5, sn * 0.65 + 2, 4.2, 0.08, 0, TAU); solid(ctx, sp === 'jaguar' ? D.belly : shade(D.body, -0.12), 4 + sn * 0.5, 1.5, 5, 1.8);
  ctx.fillStyle = '#1d1420'; ell(ctx, 4 + sn * 1.1, 0.4, 1.6, 1.2); ctx.fill();
  circ(ctx, 3, -2.2, 1.5); ctx.fill(); ctx.fillStyle = '#ffffff'; circ(ctx, 2.6, -2.8, 0.6); ctx.fill();
  if (sp === 'jaguar') { ctx.fillStyle = D.dark; for (const [sx, sy] of [[-3, -3], [-1, 3]]) { circ(ctx, sx, sy, 1); ctx.fill(); } }
  if (lunge > 0.3) { ctx.fillStyle = '#5a1420'; ell(ctx, 5 + sn * 0.6, 5, sn * 0.45 + 1, 2 * lunge); ctx.fill(); ctx.fillStyle = '#ffffff'; ctx.fillRect(4 + sn * 0.4, 3.6, 1.2, 1.6); ctx.fillRect(6.5 + sn * 0.5, 3.6, 1.2, 1.6); }
  ctx.restore();
}

function paintBeetle(ctx, r, t, lunge, moving) {
  const k = r / 24; ctx.scale(k, k);
  const st = moving ? Math.sin(t * 14) : 0;
  ctx.translate(lunge * 4, 0);
  ctx.strokeStyle = OUT; ctx.lineWidth = 2; ctx.beginPath();
  for (let i = 0; i < 3; i++) { const x = -8 + i * 8, s = (i % 2 ? st : -st) * 3; ctx.moveTo(x, -8); ctx.lineTo(x + 3 + s, 3); }
  ctx.stroke();
  ctx.beginPath(); ctx.ellipse(-1, -12, 16, 11, 0, 0, TAU); solid(ctx, '#1f6f6a', -1, -12, 15, 2.2);
  ctx.strokeStyle = 'rgba(10,30,30,0.6)'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(-1, -23); ctx.lineTo(-1, -1); ctx.stroke();
  ctx.fillStyle = 'rgba(140,255,220,0.45)'; ell(ctx, -7, -17, 5, 2.4, -0.4); ctx.fill();
  ball(ctx, 15 + lunge * 2, -11, 6, '#1d2a2a', 1.8);
  ctx.beginPath(); ctx.moveTo(18, -14); ctx.quadraticCurveTo(26, -18, 27 + lunge * 4, -28); ctx.quadraticCurveTo(24, -18, 17, -10); ctx.closePath(); solid(ctx, '#2a3a38', 22, -18, 6, 1.6);
  ctx.fillStyle = '#ff9a2a'; circ(ctx, 18, -12, 1.4); ctx.fill();
}

function paintFireSpirit(ctx, r, t, lunge) {
  const k = r / 48; ctx.scale(k, k);
  const hov = Math.sin(t * 2.4) * 3, y0 = -40 + hov;
  glow(ctx, 0, y0, 70 + lunge * 20, '#ff8a2a', 0.65 + lunge * 0.3);
  ctx.translate(lunge * 8, 0);
  const layers = [['#c8321c', 1], ['#ff7a1e', 0.78], ['#ffc23a', 0.55], ['#fff2b0', 0.3]];
  for (const [col, s] of layers) {
    ctx.beginPath();
    const w = 26 * s, h = 52 * s;
    ctx.moveTo(-w, y0 + 10 * s);
    ctx.bezierCurveTo(-w * 1.15, y0 - h * 0.3, -w * 0.5, y0 - h * 0.55, -w * 0.45 + Math.sin(t * 7) * 3, y0 - h * 0.95);
    ctx.quadraticCurveTo(-w * 0.1, y0 - h * 0.55, 0, y0 - h * 0.6);
    ctx.quadraticCurveTo(w * 0.15, y0 - h * 0.9, w * 0.3 + Math.sin(t * 9 + 1) * 4, y0 - h * 1.25);
    ctx.bezierCurveTo(w * 0.8, y0 - h * 0.6, w * 1.2, y0 - h * 0.25, w, y0 + 10 * s);
    ctx.quadraticCurveTo(0, y0 + 26 * s, -w, y0 + 10 * s);
    if (s === 1) { ctx.lineWidth = 2.6; ctx.strokeStyle = '#5a1008'; ctx.stroke(); }
    ctx.fillStyle = col; ctx.fill();
  }
  ctx.fillStyle = '#3a0c08';
  ell(ctx, 4, y0 - 4, 4, 5.5); ctx.fill(); ell(ctx, 15, y0 - 4, 3.4, 5); ctx.fill();
  ctx.fillStyle = '#ffffff'; circ(ctx, 4.8, y0 - 6, 1.5); ctx.fill(); circ(ctx, 15.6, y0 - 6, 1.3); ctx.fill();
  ctx.fillStyle = '#3a0c08'; ell(ctx, 10, y0 + 6, 4 + lunge * 3, 1.5 + lunge * 4); ctx.fill();
  for (let i = 0; i < 5; i++) {
    const a = t * 1.6 + (i * TAU) / 5, ex = Math.cos(a) * 34, ey = y0 + Math.sin(a) * 10 - 8;
    ball(ctx, ex, ey, 3.2, '#4a3a34', 1.2);
    ctx.fillStyle = '#ff9a3a'; circ(ctx, ex - 0.5, ey - 0.5, 1.5); ctx.fill();
  }
}

function paintIpe(ctx, r, t, lunge, moving) {
  const k = r / 50; ctx.scale(k, k);
  const sw = moving ? Math.sin(t * 6) * 0.06 : Math.sin(t * 1.5) * 0.02;
  ctx.translate(lunge * 6, 0);
  ctx.rotate(sw + lunge * 0.08);
  for (const [x0, x1] of [[-8, -20], [8, 20], [0, 4]]) limb(ctx, x0, -6, x1, 3, 6, '#5a3a22');
  ctx.beginPath(); ctx.moveTo(-14, -4); ctx.quadraticCurveTo(-16, -40, -8, -62); ctx.lineTo(10, -62); ctx.quadraticCurveTo(16, -40, 14, -4); ctx.closePath();
  solid(ctx, '#7a5232', 0, -32, 20, 2.4);
  ctx.strokeStyle = 'rgba(40,24,12,0.6)'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(-6, -8); ctx.quadraticCurveTo(-9, -30, -4, -50); ctx.moveTo(6, -10); ctx.quadraticCurveTo(8, -26, 4, -44); ctx.stroke();
  ctx.fillStyle = '#2a1a10'; ell(ctx, 1, -36, 3.2, 4.2); ctx.fill(); ell(ctx, 9, -36, 2.8, 3.8); ctx.fill();
  ctx.fillStyle = '#ffe14d'; circ(ctx, 1.5, -36.5, 1.5); ctx.fill(); circ(ctx, 9.4, -36.5, 1.3); ctx.fill();
  ctx.fillStyle = '#2a1a10'; ell(ctx, 5, -26, 5, 1.6 + lunge * 3); ctx.fill();
  const arm = -0.4 - lunge * 1.1;
  ctx.save(); ctx.translate(12, -44); ctx.rotate(arm); limb(ctx, 0, 0, 20, 0, 5, '#6a4428'); limb(ctx, 18, 0, 24, -5, 3, '#6a4428'); ctx.restore();
  limb(ctx, -12, -44, -26, -58, 5, '#6a4428');
  const blobs = [[-26, -78, 18], [0, -88, 22], [24, -76, 17], [-12, -66, 15], [14, -64, 15], [-30, -60, 11], [32, -58, 10]];
  ctx.fillStyle = '#7a5410'; ctx.beginPath(); for (const [bx, by, br] of blobs) { ctx.moveTo(bx + br + 1.5, by); ctx.arc(bx, by, br + 1.5, 0, TAU); } ctx.fill();
  for (const [bx, by, br] of blobs) ball(ctx, bx, by, br, '#f2c230', 0);
  ctx.fillStyle = '#fff3a8'; ctx.beginPath();
  for (let i = 0; i < 26; i++) { const a = i * 2.39, d = 8 + (i % 7) * 4.5, bx = Math.cos(a) * d * 1.3, by = -76 + Math.sin(a) * d * 0.7; ctx.moveTo(bx + 1.6, by); ctx.arc(bx, by, 1.6, 0, TAU); }
  ctx.fill();
  ctx.fillStyle = '#d9881c';
  for (let i = 0; i < 4; i++) { const p = (t * 0.4 + i / 4) % 1; ctx.globalAlpha = 1 - p; ell(ctx, -20 + i * 13 + Math.sin(t + i) * 5, -60 + p * 60, 2.2, 1.2, t + i); ctx.fill(); }
  ctx.globalAlpha = 1;
}

function paintMapinguari(ctx, r, t, lunge, moving) {
  const k = r / 72; ctx.scale(k, k);
  const st = moving ? Math.sin(t * 5) : 0, br = Math.sin(t * 1.8) * 1.5;
  ctx.translate(lunge * 8, 0);
  limb(ctx, -20, -20, -24 - st * 6, 6, 18, '#4a2a18');
  limb(ctx, 20, -20, 24 + st * 6, 6, 18, '#5a321e');
  ctx.fillStyle = '#e8dcc2'; for (const fx of [-24 - st * 6, 24 + st * 6]) for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.moveTo(fx + i * 5 + 2, 8); ctx.lineTo(fx + i * 5 + 7, 12); ctx.lineTo(fx + i * 5 + 4, 7); ctx.fill(); }
  const fur = '#7a3f22', furD = '#4a2414';
  ctx.beginPath(); ctx.moveTo(-40, -30); ctx.bezierCurveTo(-48, -90 - br, -26, -128, 2, -128); ctx.bezierCurveTo(32, -128, 48, -90 - br, 40, -30); ctx.quadraticCurveTo(0, -4, -40, -30);
  solid(ctx, fur, 0, -70, 50, 2.8);
  ctx.strokeStyle = rgba(furD, 0.8); ctx.lineWidth = 1.6; ctx.beginPath();
  for (let i = 0; i < 26; i++) { const x = -34 + (i % 9) * 8.5, y = -110 + ((i / 9) | 0) * 26 + (i % 2) * 6; ctx.moveTo(x, y); ctx.quadraticCurveTo(x + 2, y + 6, x - 1, y + 11); }
  ctx.stroke();
  ctx.strokeStyle = rgba('#c2794a', 0.6); ctx.lineWidth = 1.2; ctx.beginPath();
  for (let i = 0; i < 8; i++) { const x = -30 + i * 6, y = -118 + Math.abs(i - 4) * 3; ctx.moveTo(x, y); ctx.quadraticCurveTo(x + 2, y + 5, x, y + 9); }
  ctx.stroke();
  const mo = 4 + lunge * 10;
  ctx.beginPath(); ctx.ellipse(4, -52, 15, mo, 0, 0, TAU); ctx.fillStyle = '#3a0a10'; ctx.fill(); ctx.lineWidth = 2.4; ctx.strokeStyle = OUT; ctx.stroke();
  ctx.fillStyle = '#efe6cf';
  for (let i = -3; i <= 3; i++) { ctx.beginPath(); ctx.moveTo(4 + i * 4 - 1.8, -52 - mo); ctx.lineTo(4 + i * 4, -52 - mo + 4 + lunge * 2); ctx.lineTo(4 + i * 4 + 1.8, -52 - mo); ctx.fill(); ctx.beginPath(); ctx.moveTo(4 + i * 4 - 1.8, -52 + mo); ctx.lineTo(4 + i * 4, -52 + mo - 4 - lunge * 2); ctx.lineTo(4 + i * 4 + 1.8, -52 + mo); ctx.fill(); }
  const ex = 10, ey = -106;
  glow(ctx, ex, ey, 26, '#ff7a2a', 0.6 + lunge * 0.4);
  ctx.beginPath(); ctx.ellipse(ex, ey, 9, 8, 0, 0, TAU); ctx.fillStyle = '#fff1c0'; ctx.fill(); ctx.lineWidth = 2.2; ctx.strokeStyle = OUT; ctx.stroke();
  ctx.fillStyle = '#ff7a1a'; circ(ctx, ex + 2, ey, 5); ctx.fill(); ctx.fillStyle = '#1d0a06'; ell(ctx, ex + 2.5, ey, 1.6, 4); ctx.fill();
  ctx.strokeStyle = furD; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(ex - 12, ey - 12); ctx.lineTo(ex + 12, ey - 8); ctx.stroke();
  const aa = -0.6 + st * 0.2 - lunge * 1.2;
  for (const [sx, col] of [[-1, furD], [1, fur]]) {
    ctx.save(); ctx.translate(sx * 36, -82); ctx.rotate(sx > 0 ? aa : -2.4 - st * 0.2);
    limb(ctx, 0, 0, 34, 0, 13, col);
    ctx.fillStyle = '#efe6cf'; ctx.strokeStyle = OUT; ctx.lineWidth = 1.4;
    for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.moveTo(38, i * 4 - 1.5); ctx.quadraticCurveTo(48, i * 5 - 3, 52, i * 6 + 3); ctx.quadraticCurveTo(45, i * 5 + 1, 38, i * 4 + 1.5); ctx.closePath(); ctx.stroke(); ctx.fill(); }
    ctx.restore();
  }
}

// ================================================================== PROJECTILES
const _trail = new Map();
function trailSprite(col) {
  let c = _trail.get(col);
  if (c) return c;
  c = makeCanvas(128, 32); const g = c.getContext('2d');
  const lg = g.createLinearGradient(0, 0, 128, 0);
  lg.addColorStop(0, rgba(col, 0)); lg.addColorStop(0.7, rgba(col, 0.55)); lg.addColorStop(1, rgba(mix(col, '#ffffff', 0.5), 0.95));
  g.fillStyle = lg; g.beginPath(); g.moveTo(0, 16); g.quadraticCurveTo(90, 4, 128, 4); g.lineTo(128, 28); g.quadraticCurveTo(90, 28, 0, 16); g.closePath(); g.fill();
  _trail.set(col, c);
  return c;
}
export function drawProjectile(ctx, p, t) {
  if (!ctx || !p) return;
  t = num(t, 0);
  const col = validColor(p.color) || teamCol(p.team), style = p.style || 'attack';
  const vx = num(p.vx, 0), vy = num(p.vy, 0), sp = Math.hypot(vx, vy), ang = sp > 0.01 ? Math.atan2(vy, vx) : 0;
  const size = style === 'tower' ? 11 : style === 'ability' ? 13 : 7;
  const len = clamp(18 + sp * 0.07, 24, 95) * (style === 'attack' ? 0.75 : 1);
  ctx.save();
  ctx.translate(num(p.x, 0), num(p.y, 0)); ctx.rotate(ang);
  const pc = ctx.globalCompositeOperation;
  ctx.globalCompositeOperation = 'lighter';
  ctx.drawImage(trailSprite(col), -len, -size * 0.8, len + 2, size * 1.6);
  ctx.drawImage(glowSprite(col), -size * 2.2, -size * 2.2, size * 4.4, size * 4.4);
  ctx.globalCompositeOperation = pc;
  if (style === 'tower') {
    ctx.rotate(t * 8);
    ctx.beginPath(); ctx.moveTo(0, -size * 0.7); ctx.lineTo(size * 0.45, 0); ctx.lineTo(0, size * 0.7); ctx.lineTo(-size * 0.45, 0); ctx.closePath();
    ctx.fillStyle = mix(col, '#ffffff', 0.55); ctx.fill(); ctx.strokeStyle = rgba('#ffffff', 0.9); ctx.lineWidth = 1.2; ctx.stroke();
  } else if (style === 'ability') {
    ctx.fillStyle = mix(col, '#ffffff', 0.35); circ(ctx, 0, 0, size * 0.55); ctx.fill();
    ctx.strokeStyle = rgba('#ffffff', 0.8); ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(0, 0, size * 0.75, t * 9, t * 9 + 2); ctx.stroke();
    ctx.fillStyle = '#ffffff'; circ(ctx, -size * 0.15, -size * 0.15, size * 0.22); ctx.fill();
  } else {
    ctx.fillStyle = '#ffffff'; ell(ctx, 0, 0, size * 0.75, size * 0.32); ctx.fill();
  }
  ctx.restore();
}

// ================================================================== ZONES
const _zoneG = new Map();
function zoneGrad(ctx, col) {
  let g = _zoneG.get(col);
  if (!g) {
    g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, rgba(col, 0.12)); g.addColorStop(0.7, rgba(col, 0.22)); g.addColorStop(0.95, rgba(col, 0.42)); g.addColorStop(1, rgba(col, 0.05));
    _zoneG.set(col, g);
  }
  return g;
}
const DASH_ZONE = [14, 9];
export function drawZone(ctx, z, t) {
  if (!ctx || !z) return;
  t = num(t, 0);
  const col = validColor(z.color) || teamCol(z.team), R = Math.max(1, num(z.radius, num(z.r, 100)));
  ctx.save();
  ctx.translate(num(z.x, 0), num(z.y, 0));
  if (z.delayed) {
    const pr = clamp(num(z.progress, 0), 0, 1);
    ctx.fillStyle = rgba(col, 0.1); circ(ctx, 0, 0, R); ctx.fill();
    ctx.fillStyle = rgba(col, 0.18 + pr * 0.17); circ(ctx, 0, 0, R * pr); ctx.fill();
    ctx.setLineDash(DASH_ZONE); ctx.lineDashOffset = -t * 30;
    ctx.strokeStyle = rgba(col, 0.9); ctx.lineWidth = 2.5; circ(ctx, 0, 0, R); ctx.stroke();
    ctx.setLineDash(NO_DASH);
    ctx.strokeStyle = rgba('#140a14', 0.5); ctx.lineWidth = 7; ctx.beginPath(); ctx.arc(0, 0, R - 5, 0, TAU); ctx.stroke();
    ctx.strokeStyle = mix(col, '#ffffff', 0.45); ctx.lineWidth = 4.5; ctx.beginPath(); ctx.arc(0, 0, R - 5, -Math.PI / 2, -Math.PI / 2 + TAU * pr); ctx.stroke();
    if (pr > 0.85) { ctx.strokeStyle = rgba('#ffffff', (pr - 0.85) * 5); ctx.lineWidth = 2; circ(ctx, 0, 0, R * pr); ctx.stroke(); }
  } else {
    ctx.save(); ctx.scale(R, R); ctx.fillStyle = zoneGrad(ctx, col); circ(ctx, 0, 0, 1); ctx.fill(); ctx.restore();
    ctx.strokeStyle = rgba(mix(col, '#ffffff', 0.35), 0.8); ctx.lineWidth = 2.2;
    const a = t * 0.8;
    for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.arc(0, 0, R - 3, a + (i * TAU) / 4, a + (i * TAU) / 4 + 1.1); ctx.stroke(); }
    ctx.strokeStyle = rgba(col, 0.5); ctx.lineWidth = 1.4;
    for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(0, 0, R * 0.62, -a * 1.3 + (i * TAU) / 3, -a * 1.3 + (i * TAU) / 3 + 1.4); ctx.stroke(); }
    ctx.fillStyle = mix(col, '#ffffff', 0.5);
    for (let i = 0; i < 6; i++) { const p = (t * 0.6 + i / 6) % 1, aa = i * 2.4 + t * 0.3, d = R * (0.2 + ((i * 37) % 7) / 10); ctx.globalAlpha = 1 - p; ctx.fillRect(Math.cos(aa) * d - 1.5, Math.sin(aa) * d - p * 26 - 1.5, 3, 3); }
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

// ================================================================== BARS
// Text is pre-rendered once per label (fillText and font changes are slow per frame).
const _lbl = new Map(), LSPR = 2;
function nameSprite(text, color) {
  const key = 'n' + color + text;
  let c = _lbl.get(key);
  if (!c) {
    const font = 'bold 13px system-ui, sans-serif';
    const mg = makeCanvas(1, 1).getContext('2d'); mg.font = font;
    const w = Math.ceil(mg.measureText(text).width) + 6;
    c = makeCanvas(w * LSPR, 20 * LSPR);
    const g = c.getContext('2d');
    g.scale(LSPR, LSPR); g.font = font; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    g.fillStyle = 'rgba(10,5,12,0.85)'; g.fillText(text, w / 2 + 1, 15);
    g.fillStyle = color; g.fillText(text, w / 2, 14);
    c._w = w;
    if (_lbl.size > 400) _lbl.clear();
    _lbl.set(key, c);
  }
  return c;
}
function badgeSprite(text, color) {
  const key = 'b' + color + text;
  let c = _lbl.get(key);
  if (!c) {
    c = makeCanvas(22 * LSPR, 22 * LSPR);
    const g = c.getContext('2d');
    g.scale(LSPR, LSPR);
    g.fillStyle = '#1a1220'; circ(g, 11, 11, 9); g.fill();
    g.strokeStyle = color; g.lineWidth = 2; g.stroke();
    g.fillStyle = '#ffffff'; g.font = 'bold 11px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, 11, 11.5);
    if (_lbl.size > 400) _lbl.clear();
    _lbl.set(key, c);
  }
  return c;
}
export function drawBar(ctx, e, o) {
  if (!ctx || !e) return;
  o = o || {};
  const w = num(o.w, 60), hero = o.level != null || !!o.name;
  const maxHp = Math.max(1, num(o.maxHp, num(e.maxHp, 1))), hp = clamp(num(o.hp, num(e.hp, maxHp)), 0, maxHp);
  const shield = Math.max(0, num(o.shield, 0)), total = Math.max(maxHp, hp + shield);
  const maxMana = num(o.maxMana, 0), mana = num(o.mana, 0), hasMana = hero && maxMana > 0;
  const h = hero ? 9 : 5, mh = 3.5;
  const x = num(e.x, 0) - w / 2, y = num(e.y, 0) - num(o.y, 40);
  const ti = teamIdx(o.team != null ? o.team : e.team), col = ti < 2 ? TEAM_COLORS[ti] : NEUTRAL;
  const fullH = h + (hasMana ? mh + 1 : 0);
  ctx.fillStyle = 'rgba(14,9,18,0.88)'; ctx.fillRect(x - 1.5, y - 1.5, w + 3, fullH + 3);
  const hw = (w * hp) / total;
  ctx.fillStyle = col; ctx.fillRect(x, y, hw, h);
  ctx.fillStyle = 'rgba(255,255,255,0.3)'; ctx.fillRect(x, y, hw, h * 0.38);
  ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.fillRect(x, y + h * 0.7, hw, h * 0.3);
  if (shield > 0) { ctx.fillStyle = '#f2efe6'; ctx.fillRect(x + hw, y, (w * shield) / total, h); }
  if (hero) {
    ctx.fillStyle = 'rgba(10,6,14,0.75)'; ctx.beginPath();
    for (let v = 100; v < total; v += 100) { const tx = x + (w * v) / total, big = v % 1000 === 0; ctx.rect(tx - 0.5, y, big ? 1.6 : 0.9, big ? h : h * 0.55); }
    ctx.fill();
  }
  if (hasMana) {
    ctx.fillStyle = '#2a2140'; ctx.fillRect(x, y + h + 1, w, mh);
    ctx.fillStyle = '#5b7cff'; ctx.fillRect(x, y + h + 1, (w * clamp(mana, 0, maxMana)) / maxMana, mh);
  }
  if (o.isMe) { ctx.strokeStyle = GOLD; ctx.lineWidth = 1.5; ctx.strokeRect(x - 2.25, y - 2.25, w + 4.5, fullH + 4.5); }
  if (hero) {
    if (o.level != null) {
      const c = badgeSprite(String(o.level), o.isMe ? GOLD : col);
      ctx.drawImage(c, x - 21, y + fullH / 2 - 11, 22, 22);
    }
    if (o.name) {
      const c = nameSprite(String(o.name), o.isMe ? GOLD : '#ffffff');
      ctx.drawImage(c, x + w / 2 - c._w / 2, y - 19, c._w, 20);
    }
  }
}
