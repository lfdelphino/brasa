// Brasa: the view of the world that rendering and HUD use, built from the live sim (host) or from snapshots (clients).
const NK = ['small', 'buff', 'boss'];
import { MAP } from './data/map.js';
const CAMP_NAMES = Object.fromEntries((MAP.camps || []).map((c) => [c.id, c.name]));
const r1 = (v) => Math.round(v);
const r10 = (v) => Math.round(v * 10) / 10;

function flags(e, t, team) {
  let f = 0;
  if (e.dead) f |= 1;
  if (e.moving) f |= 2;
  if (e.stunUntil > t) f |= 4;
  if (e.buffs && e.buffs.some((b) => b.stat === 'slow')) f |= 8;
  if (e.rootUntil > t) f |= 64;
  if (e.silenceUntil > t) f |= 128;
  if (e.open) f |= 256;
  if (e.atkT !== undefined && t - e.atkT < 0.2 && e.kind === 'tower') f |= 512;
  if (e.disp) f |= 1024;
  if (e.dash) f |= 2048;
  if (e.nextAtk) f |= 4096;
  // Only marks your own team placed matter to you (and they're only drawn on enemies).
  if (e.marks && e.marks.some((m) => m.until > t && (team === undefined || team < 0 || m.team === team))) f |= 16;
  if (e.antiheal && e.antiheal.until > t) f |= 32;
  if (e.dots && e.dots.length) f |= 8192;
  if (e.ghostUntil > t) f |= 16384;
  return f;
}
const atkPhase = (e, t) => { const d = t - (e.atkT ?? -9); return d >= 0 && d < 0.4 ? Math.max(1, Math.round((d / 0.4) * 9)) : 0; };
const shieldOf = (e) => (e.shields ? e.shields.reduce((s, x) => s + x.v, 0) : 0);

function heroPacket(G, h, full, team) {
  const t = G.t;
  const o = {
    i: h.id, tm: h.team, x: r1(h.x), y: r1(h.y), hp: r1(h.hp), mh: r1(h.maxHp), mp: r1(h.mana), mm: r1(h.maxMana),
    f: r1(h.face * 100), fl: flags(h, t, team), a: atkPhase(h, t), sh: r1(shieldOf(h)), lv: h.level, h: h.hid, n: h.name, p: h.pid, b: h.bot ? 1 : 0,
    k: h.kills, d: h.deaths, as: h.assists, cs: h.cs, it: h.items.map((x) => x || ''), v: h.vis,
    rc: h.recallUntil ? r10(Math.max(0, h.recallUntil - t)) : 0, rs: h.dead ? r10(Math.max(0, h.respawnAt - t)) : 0,
    ct: r10(t - h.castT), cs2: h.castS, sp: h.spells || ['pulo', 'folego'],
  };
  if (full) {
    o.g = Math.floor(h.gold); o.rk = h.ranks; o.cd = h.cds.map(r10); o.cm = (h.cdMax || [1, 1, 1, 1]).map(r10); o.pt = h.points;
    o.xp = h.xp; o.ln = h.aiLane || h.lane || ''; o.ch = h.charges || [0, 0, 0, 0, 0, 0];
    o.sc = (h.spellCd || [0, 0]).map(r10); o.wc = h.wardCh || 0; o.wn = h.wardNext ? r10(Math.max(0, h.wardNext - t)) : 0;
    o.st = [r1(h.ad), r1(h.ap), r1(h.armor), r1(h.mr), Math.round(h.as * 100) / 100, r1(h.ms), Math.round(h.crit * 100), Math.round((h.lifesteal || 0) * 100), r1(h.haste || 0), h.range];
    o.bf = h.buffs.filter((b) => b.name || b.camp).filter((b, i, a) => a.findIndex((x) => x.name === b.name) === i).map((b) => [b.name || '', r1(b.until - t)]);
    o.uc = h.useCds ? Object.fromEntries(Object.entries(h.useCds).map(([k, v]) => [k, r10(Math.max(0, v - t))])) : {};
  } else o.g = Math.floor(h.gold);
  // Final stats ride along once the match is over.
  if (G.over && h.st) { const s = h.st; o.ss = [s.dh, s.ds, s.hs, s.gold, s.taken, s.wards, s.cc].map(r1); }
  return o;
}

// Snapshot for one team: enemies only when that team can see them.
export function encodeSnap(G, team, acks) {
  const t = G.t;
  const e = [], H = [];
  const seen = (u) => team < 0 || u.team === team || (u.vis & (1 << team)) !== 0;
  for (const u of G.ents) {
    if (u.kind === 'hero') { H.push(heroPacket(G, u, team < 0 || u.team === team, team)); if (!seen(u) && !u.dead) H[H.length - 1].hid = 1; continue; }
    if (u.dead && u.kind !== 'tower' && u.kind !== 'core') continue;
    if (!seen(u)) continue;
    const base = [u.id, u.team, r1(u.x), r1(u.y), r1(u.hp), r1(u.maxHp), r1((u.face || 0) * 100), flags(u, t, team), atkPhase(u, t)];
    if (u.kind === 'minion') e.push([2, ...base, u.type]);
    else if (u.kind === 'tower') e.push([3, ...base, u.tier]);
    else if (u.kind === 'core') e.push([4, ...base, 0]);
    else if (u.kind === 'neutral') e.push([5, ...base, NK.indexOf(u.nk), u.r, u.camp && u.camp.def ? u.camp.def.id : '']);
    else if (u.kind === 'ward') e.push([6, ...base, Math.ceil(Math.max(0, u.until - t))]);
  }
  const P = [];
  for (const p of G.projs) {
    if (team >= 0 && p.team !== team) {
      // Only send enemy projectiles near something we can see.
      let near = false;
      for (const u of G.ents) if (u.team === team && !u.dead && Math.abs(u.x - p.x) < 1300 && Math.abs(u.y - p.y) < 1300) { near = true; break; }
      if (!near) continue;
    }
    P.push([p.id, r1(p.x), r1(p.y), r1(p.vx), r1(p.vy), p.style === 'tower' ? 2 : p.style === 'attack' ? 1 : 0, p.team, p.color || '']);
  }
  const Z = G.zones.map((z) => [z.id, r1(z.x), r1(z.y), r1(z.radius), z.team, z.fireAt !== undefined ? 1 : 0, z.fireAt !== undefined ? r10((t - z.start) / Math.max(0.01, z.fireAt - z.start)) : r10((t - z.start) / Math.max(0.01, z.until - z.start)), z.color || '', z.help ? 1 : 0]);
  return { T: Math.round(t * 1000) / 1000, s: G.score, td: G.towersDown, ov: G.over ? G.winner : -1, e, h: H, p: P, z: Z, ack: acks || null };
}

// ---------------------------------------------------------------- decoding into view entities

export function decodeSnap(s, heroDefs) {
  const ents = [];
  for (const o of s.h) {
    const fl = o.fl;
    ents.push({
      kind: 'hero', id: o.i, team: o.tm, x: o.x, y: o.y, r: 30, hp: o.hp, maxHp: o.mh, mana: o.mp, maxMana: o.mm, face: o.f / 100,
      dead: !!(fl & 1), moving: !!(fl & 2), stun: !!(fl & 4), slow: !!(fl & 8), root: !!(fl & 64), silence: !!(fl & 128), dash: !!(fl & 2048), empowered: !!(fl & 4096),
      marked: !!(fl & 16), antiheal: !!(fl & 32), burning: !!(fl & 8192), ghost: !!(fl & 16384), spells: o.sp, spellCd: o.sc, wardCh: o.wc, wardNext: o.wn,
      atk: o.a / 9, shield: o.sh, level: o.lv, hid: o.h, def: heroDefs.get(o.h), name: o.n, pid: o.p, bot: !!o.b, kills: o.k, deaths: o.d, assists: o.as, cs: o.cs,
      items: o.it.map((x) => x || null), vis: o.v, hidden: !!o.hid, recall: o.rc, respawn: o.rs, castAgo: o.ct, castS: o.cs2, gold: o.g,
      ranks: o.rk, ss: o.ss, lane: o.ln, cds: o.cd, cdMax: o.cm, points: o.pt, xp: o.xp, charges: o.ch, stats: o.st, buffsUi: o.bf, useCds: o.uc,
    });
  }
  for (const a of s.e) {
    const [k, id, team, x, y, hp, maxHp, f, fl, at, extra, r, cid] = a;
    const o = { id, team, x, y, hp, maxHp, face: f / 100, dead: !!(fl & 1), moving: !!(fl & 2), stun: !!(fl & 4), slow: !!(fl & 8), open: !!(fl & 256), firing: !!(fl & 512), atk: at / 9, vis: 3, marked: !!(fl & 16), antiheal: !!(fl & 32), burning: !!(fl & 8192) };
    if (k === 2) { o.kind = 'minion'; o.type = extra; o.r = [20, 18, 28][extra] || 20; }
    else if (k === 3) { o.kind = 'tower'; o.tier = extra; o.r = 46; }
    else if (k === 4) { o.kind = 'core'; o.r = 80; }
    else if (k === 6) { o.kind = 'ward'; o.r = 14; o.life = extra; }
    else { o.kind = 'neutral'; o.nk = NK[extra] || 'small'; o.r = r || 32; o.name = cid || ''; o.campName = CAMP_NAMES[cid] || ''; }
    ents.push(o);
  }
  const projs = s.p.map(([id, x, y, vx, vy, st, team, color]) => ({ id, x, y, vx, vy, style: st === 2 ? 'tower' : st === 1 ? 'attack' : 'ability', team, color: color || null }));
  const zones = s.z.map(([id, x, y, radius, team, delayed, progress, color, help]) => ({ id, x, y, radius, team, delayed: !!delayed, progress, color: color || null, help: !!help }));
  return { t: s.T, score: s.s, towersDown: s.td, over: s.ov, ents, projs, zones };
}

// Live view for the host: the same shape, straight from the sim, interpolated between ticks.
export function simView(G, alpha, myTeam) {
  const snap = encodeSnap(G, myTeam, null);
  const v = decodeSnap(snap, G.heroDefs);
  // Interpolate positions between the previous and the current tick.
  for (const e of v.ents) {
    const s = G.byId.get(e.id);
    if (s && s.px !== undefined && Math.hypot(s.x - s.px, s.y - s.py) < 200) { e.x = s.px + (s.x - s.px) * alpha; e.y = s.py + (s.y - s.py) * alpha; }
  }
  for (const p of v.projs) {
    const s = G.projs.find((q) => q.id === p.id);
    if (s && s.px !== undefined) { p.x = s.px + (s.x - s.px) * alpha; p.y = s.py + (s.y - s.py) * alpha; }
  }
  return v;
}

export function lerpView(a, b, k) {
  const byId = new Map(a.ents.map((e) => [e.id, e]));
  const ents = b.ents.map((e) => {
    const o = byId.get(e.id);
    if (!o || Math.hypot(o.x - e.x, o.y - e.y) > 250) return e;
    let df = e.face - o.face; while (df > Math.PI) df -= Math.PI * 2; while (df < -Math.PI) df += Math.PI * 2;
    return { ...e, x: o.x + (e.x - o.x) * k, y: o.y + (e.y - o.y) * k, face: o.face + df * k };
  });
  const pa = new Map(a.projs.map((p) => [p.id, p]));
  const projs = b.projs.map((p) => { const o = pa.get(p.id); return o ? { ...p, x: o.x + (p.x - o.x) * k, y: o.y + (p.y - o.y) * k } : p; });
  return { ...b, t: a.t + (b.t - a.t) * k, ents, projs };
}
