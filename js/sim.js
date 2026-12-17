// Brasa: authoritative simulation. Runs on the host (or locally vs bots). No DOM.
import { Nav, prepWalls, pushOut, pointInPoly } from './nav.js';
import { SPELLS, DEFAULT_SPELL, WARD } from './data/spells.js';

export const HZ = 30;
export const DT = 1 / HZ;
export const SCALE = 2.5;          // map data is authored at 2400; the world is SCALE times larger
export const HERO_R = 30;
export const MAX_LEVEL = 12;
const XP_RANGE = 1150;
const ASSIST_WINDOW = 10;
const CHASE_REPATH = 0.3;
const SHOP_PAD = 260;

const HARMFUL = new Set(['damage', 'slow', 'stun', 'root', 'silence', 'knockback', 'pull', 'mark', 'antiheal']);
const CONTAINERS = new Set(['projectile', 'circle', 'cone', 'dash', 'blink', 'zone']);

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);

// Per-rank value. ctx.rank is 1-based; passives map hero level onto the array.
export function rv(v, ctx) {
  if (!Array.isArray(v)) return v;
  if (!v.length) return 0;
  if (ctx && ctx.byLevel) return v[Math.min(v.length - 1, Math.floor(((ctx.level || 1) - 1) * v.length / MAX_LEVEL))];
  const r = ctx && typeof ctx === 'object' ? ctx.rank : ctx;
  return v[clamp((r || 1) - 1, 0, v.length - 1)];
}

// Buff multipliers: heroes write +20% as 0.2, items as 1.2. Both mean x1.2.
export const normMult = (m) => (m > -1 && m < 1 ? 1 + m : m);
function isHarmful(e) {
  if (HARMFUL.has(e.type)) return true;
  if (e.type === 'buff') {
    const m = e.mult !== undefined ? normMult(rv(e.mult, 1)) : undefined, a = e.add !== undefined ? rv(e.add, 1) : undefined;
    return (m !== undefined && m < 1) || (a !== undefined && a < 0);
  }
  return false;
}
function listHarmful(list) {
  for (const e of list || []) {
    if (isHarmful(e)) return true;
    if (e.onHit && listHarmful(e.onHit)) return true;
    if (e.onTick && listHarmful(e.onTick)) return true;
  }
  return false;
}
function listHelpful(list) {
  for (const e of list || []) {
    if (!CONTAINERS.has(e.type) && e.type !== 'nextAttack' && !isHarmful(e)) return true;
    if (e.onHit && listHelpful(e.onHit)) return true;
    if (e.onTick && listHelpful(e.onTick)) return true;
  }
  return false;
}

// ---------------------------------------------------------------- data prep

function sc(p) { return [p[0] * SCALE, p[1] * SCALE]; }
function scPt(o) { return o ? { ...o, x: o.x * SCALE, y: o.y * SCALE, r: o.r !== undefined ? o.r * SCALE : undefined } : o; }

export function prepareMap(MAP) {
  const m = { raw: MAP, size: (MAP.size || 2400) * SCALE };
  m.bases = (MAP.bases || []).map((b) => ({ team: b.team, fountain: scPt(b.fountain), spawn: scPt(b.spawn || b.fountain) }));
  m.cores = (MAP.cores || []).map(scPt);
  m.towers = (MAP.towers || []).map(scPt);
  m.lanes = {};
  for (const k of Object.keys(MAP.lanes || {})) m.lanes[k] = MAP.lanes[k].map(sc);
  m.walls = (MAP.walls || []).map((p) => p.map(sc));
  m.river = MAP.river ? MAP.river.map(sc) : null;
  m.brush = (MAP.brush || []).map((p) => (Array.isArray(p) ? p : p.poly || p.points || []).map(sc));
  m.camps = (MAP.camps || []).map((c) => ({ ...c, x: c.x * SCALE, y: c.y * SCALE }));
  m.W = prepWalls(m.walls);
  m.brushB = prepWalls(m.brush);
  return m;
}

function xpTable(MAP) {
  // Returns cumulative XP needed to reach level i+2.
  let t = MAP.xpToLevel;
  if (!Array.isArray(t) || !t.length) t = [180, 260, 340, 420, 500, 580, 660, 740, 820, 900, 980];
  // Detect per-level vs cumulative: cumulative tables grow much faster than their first value.
  const cumulative = t.length > 2 && t[t.length - 1] > t[0] * (t.length * 0.8);
  const out = [];
  let s = 0;
  for (const v of t) { s = cumulative ? v : s + v; out.push(s); }
  return out;
}

// ---------------------------------------------------------------- game

export function createGame(cfg) {
  const { MAP, HEROES, ITEMS } = cfg;
  prepareHeroes(HEROES);
  const map = prepareMap(MAP);
  const G = {
    t: 0, tick: 0, nextId: 1, ents: [], byId: new Map(), projs: [], zones: [], fx: [],
    map, nav: new Nav(map.W, map.size, 50, HERO_R - 4),
    heroDefs: new Map(HEROES.map((h) => [h.id, h])),
    items: new Map(ITEMS.map((i) => [i.id, i])),
    xpCum: xpTable(MAP),
    players: new Map(),
    score: [0, 0], towersDown: [0, 0],
    over: false, winner: -1, firstBlood: false,
    waves: { firstAt: 30, every: 25, melee: 3, ranged: 2, siegeEvery: 3, ...(MAP.waves || {}) },
    gold: MAP.gold || {}, xpv: MAP.xpValues || {},
    camps: [], waveN: 0, nextWave: 0,
    ai: cfg.ai || null, cfg,
  };
  G.nextWave = num(G.waves.firstAt, 30);
  // Structures.
  for (const tw of map.towers) {
    const hp = num(tw.hp, [0, 2500, 3000, 3500][tw.tier] || 3000);
    addEnt(G, {
      kind: 'tower', team: tw.team, x: tw.x, y: tw.y, r: 46, hp, maxHp: hp, ad: num(G.gold.towerAd, 150), armor: 40, mr: 40,
      as: 0.85, range: 650, ms: 0, lane: tw.lane, tier: tw.tier, shots: 0, lastTgt: 0,
    });
  }
  for (const c of map.cores) addEnt(G, { kind: 'core', team: c.team, x: c.x, y: c.y, r: 80, hp: 4000, maxHp: 4000, armor: 30, mr: 30, ms: 0, regen: 0 });
  // Structures block paths; then close off unreachable pockets.
  for (const e of G.ents) if (e.kind === 'tower' || e.kind === 'core') G.nav.blockCircle(e.x, e.y, e.r);
  { const b0 = map.bases[0]; G.nav.prune(b0.spawn.x, b0.spawn.y); }
  // Camps.
  for (const c of map.camps) {
    const first = num(c.firstSpawn ?? c.spawnAt, c.kind === 'boss' ? 300 : c.kind === 'buff' ? 75 : 60);
    G.camps.push({ def: c, mobs: [], respawnAt: first });
  }
  // Heroes.
  for (const p of cfg.players) addPlayer(G, p);
  return G;
}

export function addEnt(G, e) {
  e.id = G.nextId++;
  e.px = e.x; e.py = e.y;
  e.buffs = e.buffs || []; e.shields = e.shields || [];
  e.face = e.face || 0; e.atkCd = 0; e.wind = 0; e.target = 0;
  e.stunUntil = 0; e.rootUntil = 0; e.silenceUntil = 0; e.disp = null;
  e.dmgBy = {}; e.vis = 3; e.atkT = -9; e.revealUntil = 0;
  e.base0 = { ad: e.ad || 0, armor: e.armor || 0, mr: e.mr || 0, as: e.as || 1, ms: e.ms || 0, ap: e.ap || 0 };
  e.ap = e.ap || 0; e.mana = e.mana || 0; e.maxMana = e.maxMana || 0;
  G.ents.push(e); G.byId.set(e.id, e);
  return e;
}

const SPELL_BY_ID = new Map(SPELLS.map((s) => [s.id, s]));

export function addPlayer(G, p) {
  const def = G.heroDefs.get(p.hero) || [...G.heroDefs.values()][0];
  const base = G.map.bases.find((b) => b.team === p.team) || G.map.bases[0];
  const sp = base.spawn;
  const nTeam = G.ents.filter((e) => e.kind === 'hero' && e.team === p.team).length;
  const a = nTeam * 1.25;
  const h = addEnt(G, {
    kind: 'hero', team: p.team, pid: p.pid, name: p.name, hid: def.id, def, bot: !!p.bot, diff: p.diff || 2,
    x: sp.x + Math.cos(a) * 70, y: sp.y + Math.sin(a) * 70, r: HERO_R,
    level: 1, xp: 0, gold: num(G.gold.start, 500), items: [null, null, null, null, null, null],
    ranks: [0, 0, 0, 0], cds: [0, 0, 0, 0], points: 1, kills: 0, deaths: 0, assists: 0, cs: 0, streak: 0, multi: 0, multiT: -99,
    respawnAt: 0, dead: false, recallUntil: 0, path: null, pendingCast: null, nextAtk: null, atkCount: 0, dash: null,
    lastCmd: 0, dmgDealt: 0, hp: 1, maxHp: 1, mana: 1, maxMana: 1, lane: p.lane || null, castT: -9, castS: -1,
  });
  const second = SPELL_BY_ID.has(p.spell) && !SPELL_BY_ID.get(p.spell).fixed ? p.spell : DEFAULT_SPELL[def.role] || 'folego';
  h.spells = ['pulo', second]; h.spellCd = [0, 0];
  // Match stats for the end screen: damage to heroes / structures, heal+shield given, gold earned, damage taken, wards, crowd control seconds.
  h.st = { dh: 0, ds: 0, hs: 0, gold: 0, taken: 0, wards: 0, cc: 0 };
  h.wardCh = WARD.charges; h.wardNext = 0;
  recalcHero(G, h, true);
  h.hp = h.maxHp; h.mana = h.maxMana;
  G.players.set(p.pid, { ...p, hero: h.id });
  return h;
}

// ---------------------------------------------------------------- stats

export function itemStats(G, h) {
  const s = { ad: 0, ap: 0, hp: 0, mana: 0, armor: 0, mr: 0, as: 0, ms: 0, crit: 0, lifesteal: 0, haste: 0, apen: 0, mpen: 0 };
  for (const id of h.items) {
    const it = id && G.items.get(id);
    if (!it || !it.stats) continue;
    for (const k in it.stats) if (k in s) s[k] += num(it.stats[k], 0);
  }
  return s;
}

export function recalcHero(G, h, init) {
  const b = h.def.base, L = h.level - 1;
  const st = itemStats(G, h);
  const asPer = num(b.asPerLvl, 0.025);
  const asFrac = asPer > 0.5 ? asPer / 100 : asPer;
  const oldMax = h.maxHp, oldMana = h.maxMana;
  let maxHp = num(b.hp, 600) + num(b.hpPerLvl, 90) * L + st.hp;
  let maxMana = num(b.mana, 300) + num(b.manaPerLvl, 40) * L + st.mana;
  let ad = num(b.ad, 55) + num(b.adPerLvl, 3) * L + st.ad;
  let ap = st.ap, armor = num(b.armor, 28) + num(b.armorPerLvl, 3.5) * L + st.armor;
  let mr = num(b.mr, 30) + num(b.mrPerLvl, 1.2) * L + st.mr;
  let asB = asFrac * L + st.as, ms = num(b.ms, 340) + st.ms;
  const mult = { ad: 1, ap: 1, armor: 1, mr: 1, as: 1, ms: 1 };
  let slow = 0;
  for (const bf of h.buffs) {
    if (bf.stat === 'slow') { slow = Math.max(slow, bf.value); continue; }
    if (bf.mult !== undefined && mult[bf.stat] !== undefined) mult[bf.stat] *= bf.mult;
    if (bf.add !== undefined) {
      if (bf.stat === 'ad') ad += bf.add; else if (bf.stat === 'ap') ap += bf.add; else if (bf.stat === 'armor') armor += bf.add;
      else if (bf.stat === 'mr') mr += bf.add; else if (bf.stat === 'ms') ms += bf.add; else if (bf.stat === 'as') asB += bf.add;
      else if (bf.stat === 'haste') st.haste += bf.add;
      else if (bf.stat === 'apen') st.apen += bf.add; else if (bf.stat === 'mpen') st.mpen += bf.add;
    }
  }
  h.baseAd = num(b.ad, 55) + num(b.adPerLvl, 3) * L;
  h.ad = ad * mult.ad; h.ap = ap * mult.ap; h.armor = armor * mult.armor; h.mr = mr * mult.mr;
  h.as = clamp(num(b.as, 0.65) * (1 + asB) * mult.as, 0.2, 2.5);
  h.ms = clamp(ms * mult.ms * (1 - slow), 90, 560);
  h.range = num(b.range, h.def.melee ? 125 : 500);
  h.crit = clamp(st.crit, 0, 1); h.lifesteal = st.lifesteal; h.haste = st.haste;
  h.apen = clamp(st.apen, 0, 0.6); h.mpen = clamp(st.mpen, 0, 0.6);
  h.maxHp = maxHp; h.maxMana = maxMana;
  if (!init) {
    if (maxHp > oldMax) h.hp += maxHp - oldMax;
    if (maxMana > oldMana) h.mana += maxMana - oldMana;
    h.hp = Math.min(h.hp, h.maxHp); h.mana = Math.min(h.mana, h.maxMana);
  }
}

function recalcUnit(u) {
  const b = u.base0;
  let slow = 0;
  const m = { ad: 1, ap: 1, armor: 1, mr: 1, as: 1, ms: 1 }, a = { ad: 0, ap: 0, armor: 0, mr: 0, as: 0, ms: 0 };
  for (const bf of u.buffs) {
    if (bf.stat === 'slow') { slow = Math.max(slow, bf.value); continue; }
    if (bf.mult !== undefined && m[bf.stat] !== undefined) m[bf.stat] *= bf.mult;
    if (bf.add !== undefined && a[bf.stat] !== undefined) a[bf.stat] += bf.add;
  }
  u.ad = (b.ad + a.ad) * m.ad; u.armor = (b.armor + a.armor) * m.armor; u.mr = (b.mr + a.mr) * m.mr;
  u.as = Math.max(0.2, (b.as + a.as) * m.as); u.ms = Math.max(0, (b.ms + a.ms) * m.ms * (1 - slow));
}

function statOf(u, k) {
  switch (k) {
    case 'ad': return u.ad || 0;
    case 'bonusAd': return Math.max(0, (u.ad || 0) - (u.baseAd || u.ad || 0));
    case 'ap': return u.ap || 0;
    case 'hp': case 'maxHp': return u.maxHp || 0;
    case 'bonusHp': return u.def ? Math.max(0, u.maxHp - (num(u.def.base.hp, 600) + num(u.def.base.hpPerLvl, 90) * (u.level - 1))) : 0;
    case 'missingHp': return Math.max(0, (u.maxHp || 0) - (u.hp || 0));
    case 'curHp': return Math.max(0, u.hp || 0);
    case 'armor': return u.armor || 0;
    case 'mr': return u.mr || 0;
    case 'mana': case 'maxMana': return u.maxMana || 0;
    case 'level': return u.level || 1;
    case 'ms': return u.ms || 0;
    default: return 0;
  }
}

// Scale keys read the caster; tMissingHp / tMaxHp / tHp read the unit the effect lands on.
const TARGET_KEYS = { tMissingHp: 'missingHp', tMaxHp: 'maxHp', tHp: 'curHp' };
function amountOf(e, caster, ctx, target) {
  let v = num(rv(e.base ?? e.value ?? e.amount ?? 0, ctx), 0);
  if (e.scale) for (const k in e.scale) {
    const tk = TARGET_KEYS[k];
    v += num(rv(e.scale[k], ctx), 0) * (tk ? (target ? statOf(target, tk) : 0) : statOf(caster, k));
  }
  return v;
}

export const xpForNext = (G, lvl) => (lvl >= MAX_LEVEL ? Infinity : G.xpCum[lvl - 1]);
export const xpForThis = (G, lvl) => (lvl <= 1 ? 0 : G.xpCum[lvl - 2]);

// Every ability has 3 ranks (12 levels = 12 points). Older data with 5 values per rank keeps ranks 1, 3 and 5.
export function prepareHeroes(list) {
  const squeeze = (v) => {
    if (Array.isArray(v)) {
      if (v.length === 5 && v.every((x) => typeof x === 'number')) return [v[0], v[2], v[4]];
      return v.map(squeeze);
    }
    if (v && typeof v === 'object') { const o = {}; for (const k in v) o[k] = squeeze(v[k]); return o; }
    return v;
  };
  for (const h of list) {
    if (!h || !Array.isArray(h.abilities) || h._prepared) continue;
    h.abilities = h.abilities.map((ab, i) => {
      if (!ab) return ab;
      const out = (ab.maxRank || (i === 3 ? 3 : 5)) > 3 ? squeeze(ab) : ab;
      out.maxRank = 3;
      return out;
    });
    h._prepared = true;
  }
  return list;
}

export function canRank(h, s) {
  if (h.points <= 0 || h.dead === undefined) return false;
  const ab = h.def.abilities[s];
  const max = ab.maxRank || 3;
  if (h.ranks[s] >= max) return false;
  if (s === 3) { const allowed = (h.level >= 6) + (h.level >= 9) + (h.level >= 11); return h.ranks[3] < allowed; }
  return h.ranks[s] < Math.ceil(h.level / 2);
}

// ---------------------------------------------------------------- helpers

export const alive = (u) => u && !u.dead && u.hp > 0;
const isUnit = (u) => u.kind === 'hero' || u.kind === 'minion' || u.kind === 'neutral';

function fx(G, o) { G.fx.push(o); }

function inShop(G, h) {
  const b = G.map.bases.find((x) => x.team === h.team);
  return b && dist(h, b.fountain) <= (b.fountain.r || 300) + SHOP_PAD;
}
export { inShop };

function structureOpen(G, s) {
  if (s.kind === 'tower') {
    if (s.tier === 1) return true;
    const mine = G.ents.filter((e) => e.kind === 'tower' && e.team === s.team && !e.dead);
    if (s.tier === 2) return !mine.some((e) => e.tier === 1 && e.lane === s.lane);
    // tier 3: needs any inner tower of this team down
    const inners = G.ents.filter((e) => e.kind === 'tower' && e.team === s.team && e.tier === 2);
    return inners.some((e) => e.dead) || !inners.length;
  }
  if (s.kind === 'core') return !G.ents.some((e) => e.kind === 'tower' && e.team === s.team && e.tier === 3 && !e.dead);
  return true;
}

function visibleTo(u, team) { return u.team === team || (u.vis & (1 << team)) !== 0; }

export function canTarget(G, src, t) {
  if (!alive(t) || t.team === src.team) return false;
  if (t.kind === 'hero' && t.untargetable) return false;
  if (t.kind === 'ward' && src.kind !== 'hero') return false;
  if ((t.kind === 'tower' || t.kind === 'core') && !t.open) return false;
  if (src.kind === 'hero' && t.team !== 2 && !visibleTo(t, src.team)) return false;
  return true;
}

function stunned(u) { return u.stunUntil > 0 && u.stunUntil > u._t; }

// ---------------------------------------------------------------- damage

export function dealDamage(G, src, tgt, amount, kind, opts = {}) {
  if (!alive(tgt) || amount <= 0) return 0;
  if (tgt.kind === 'ward') {
    if (src.kind !== 'hero') return 0;
    tgt.hp -= 1;
    if (tgt.hp <= 0) kill(G, tgt, src);
    return 1;
  }
  if ((tgt.kind === 'tower' || tgt.kind === 'core') && !tgt.open) return 0;
  let d = amount;
  if (kind === 'physical') { let a = tgt.armor || 0; if (a > 0 && src.apen) a *= 1 - src.apen; d *= a >= 0 ? 100 / (100 + a) : 2 - 100 / (100 - a); }
  else if (kind === 'magic') { let a = tgt.mr || 0; if (a > 0 && src.mpen) a *= 1 - src.mpen; d *= a >= 0 ? 100 / (100 + a) : 2 - 100 / (100 - a); }
  if (tgt.kind === 'tower' || tgt.kind === 'core') {
    if (src.kind === 'minion') d *= src.type === 2 ? 2.2 : 1.2;
    if (src.kind === 'hero') {
      // Backdoor protection: structures take far less hero damage without enemy minions nearby.
      const minionsNear = G.ents.some((e) => e.kind === 'minion' && e.team === src.team && !e.dead && dist(e, tgt) < 900);
      if (!minionsNear) d *= 0.35;
    }
  }
  if (src.dmgAmp) d *= src.dmgAmp;
  // Shields.
  let absorbed = 0;
  for (const s of tgt.shields) {
    if (d <= 0) break;
    const take = Math.min(s.v, d); s.v -= take; d -= take; absorbed += take;
  }
  if (absorbed) tgt.shields = tgt.shields.filter((s) => s.v > 0.5);
  tgt.hp -= d;
  const total = d + absorbed;
  if (src.kind === 'hero') {
    src.dmgDealt += total;
    if (src.st && src.team !== tgt.team) { if (tgt.kind === 'hero') src.st.dh += total; else if (tgt.kind === 'tower' || tgt.kind === 'core') src.st.ds += total; }
    if (tgt.kind === 'hero') { tgt.dmgBy[src.id] = G.t; src.aggroT = G.t; src.aggroOn = tgt.id; }
    if (tgt.kind === 'neutral') { aggroCamp(G, tgt, src); if (tgt.camp) { tgt.camp.hitBy = tgt.camp.hitBy || {}; tgt.camp.hitBy[src.id] = G.t; } }
  }
  if (tgt.kind === 'hero') {
    if (tgt.st) tgt.st.taken += total;
    tgt.recallUntil = 0;
    tgt.hurtT = G.t;
    if (src.kind === 'hero') tgt.lastHeroHit = src.id;
  }
  if (tgt.kind === 'neutral' && src.kind === 'hero') tgt.lastHeroHit = src.id;
  tgt.lastAttacker = src.id;
  if ((src.kind === 'hero' || tgt.kind === 'hero') && total >= 1) fx(G, { k: 'dmg', id: tgt.id, s: src.id, v: Math.round(total), c: kind === 'magic' ? 1 : kind === 'true' ? 2 : opts.crit ? 3 : 0 });
  if (tgt.hp <= 0) kill(G, tgt, src);
  return total;
}

function healCut(G, u) { return u.antiheal && u.antiheal.until > G.t ? 1 - u.antiheal.v : 1; }
function heal(G, u, v, src) {
  if (!alive(u) || v <= 0) return;
  v *= healCut(G, u);
  const before = u.hp;
  u.hp = Math.min(u.maxHp, u.hp + v);
  const got = u.hp - before;
  if (src && src.st && got > 0 && src !== u) src.st.hs += got;
  if (got >= 5 && (u.kind === 'hero')) fx(G, { k: 'heal', id: u.id, v: Math.round(got) });
}

function aggroCamp(G, mob, hero) {
  const camp = mob.camp;
  if (!camp) return;
  for (const id of camp.mobs) {
    const m = G.byId.get(id);
    if (alive(m) && !m.resetting) { if (!m.target || !alive(G.byId.get(m.target))) m.target = hero.id; m.aggroAt = G.t; }
  }
}

// ---------------------------------------------------------------- kills, gold, xp

function giveXp(G, h, v) {
  if (!h || h.level >= MAX_LEVEL || v <= 0) return;
  h.xp += v;
  while (h.level < MAX_LEVEL && h.xp >= xpForNext(G, h.level)) {
    h.level++; h.points++;
    recalcHero(G, h);
    fx(G, { k: 'lvl', id: h.id, l: h.level });
  }
}
function giveGold(G, h, v, at) {
  if (!h || v <= 0) return;
  h.gold += v;
  if (h.st) h.st.gold += v;
  fx(G, { k: 'gold', id: h.id, v: Math.round(v), x: Math.round(at ? at.x : h.x), y: Math.round(at ? at.y : h.y) });
}
function heroesNear(G, team, x, y, r) {
  return G.ents.filter((e) => e.kind === 'hero' && e.team === team && !e.dead && Math.hypot(e.x - x, e.y - y) <= r);
}
function minuteOf(G) { return G.t / 60; }

function kill(G, u, src) {
  if (u.dead) return;
  u.dead = true; u.hp = 0; u.deathT = G.t;
  const killerHero = src && src.kind === 'hero' ? src : null;
  if (u.kind === 'minion') {
    const enemyTeam = 1 - u.team;
    const near = heroesNear(G, enemyTeam, u.x, u.y, XP_RANGE);
    const xp = u.xpv;
    if (near.length) { const share = (xp * (1 + 0.15 * (near.length - 1))) / near.length; for (const h of near) giveXp(G, h, share); }
    if (killerHero) { giveGold(G, killerHero, u.gold, u); killerHero.cs++; onKillTrig(G, killerHero, u); }
    u.remove = true;
    fx(G, { k: 'die', id: u.id, x: Math.round(u.x), y: Math.round(u.y), kd: 'minion', t: u.team });
  } else if (u.kind === 'neutral') {
    let h = killerHero || (u.lastHeroHit && G.byId.get(u.lastHeroHit));
    if (h && h.kind === 'hero') {
      giveGold(G, h, u.gold, u); h.cs++;
      giveXp(G, h, u.xpv);
      for (const o of heroesNear(G, h.team, u.x, u.y, XP_RANGE)) if (o !== h) giveXp(G, o, u.xpv * 0.5);
      onKillTrig(G, h, u);
      const camp = u.camp;
      const cleared = camp && camp.mobs.every((id) => { const m = G.byId.get(id); return !m || m.dead; });
      if (cleared && camp.def.teamGold) for (const t of G.ents) if (t.kind === 'hero' && t.team === h.team) giveGold(G, t, camp.def.teamGold, t);
      if (cleared && camp.def.buff) {
        const list = Array.isArray(camp.def.buff) ? camp.def.buff : [camp.def.buff];
        const team = camp.def.kind === 'boss' ? G.ents.filter((e) => e.kind === 'hero' && e.team === h.team && !e.dead) : [h];
        for (const t of team) {
          t.buffs = t.buffs.filter((b) => !(b.key && b.key.startsWith('camp:' + camp.def.id + ':')));
          list.forEach((bd, i) => t.buffs.push({
            stat: bd.stat, mult: bd.mult !== undefined ? normMult(bd.mult) : undefined, add: bd.add, until: G.t + num(bd.duration, 90),
            key: 'camp:' + camp.def.id + ':' + i, name: list[0].name, camp: camp.def.id, icon: i === 0,
          }));
          recalcHero(G, t);
        }
        fx(G, { k: 'feed', m: camp.def.kind === 'boss' ? 'boss' : 'buff', a: h.id, team: h.team, n: camp.def.name, b: list[0].name });
      }
    }
    u.remove = true;
    fx(G, { k: 'die', id: u.id, x: Math.round(u.x), y: Math.round(u.y), kd: 'neutral', t: 2 });
  } else if (u.kind === 'ward') {
    u.remove = true;
    if (killerHero) giveGold(G, killerHero, WARD.gold, u);
    fx(G, { k: 'die', id: u.id, x: Math.round(u.x), y: Math.round(u.y), kd: 'ward', t: u.team });
  } else if (u.kind === 'hero') {
    heroDeath(G, u, src);
  } else if (u.kind === 'tower') {
    const team = 1 - u.team;
    G.towersDown[team]++;
    const g = num(G.gold.tower, 150), xp = num(G.xpv.tower, 150);
    for (const h of G.ents) if (h.kind === 'hero' && h.team === team) { giveGold(G, h, g, h); if (!h.dead) giveXp(G, h, xp); }
    fx(G, { k: 'feed', m: 'tower', team, a: killerHero ? killerHero.id : 0, tier: u.tier, lane: u.lane });
    fx(G, { k: 'die', id: u.id, x: Math.round(u.x), y: Math.round(u.y), kd: 'tower', t: u.team });
    refreshStructures(G);
  } else if (u.kind === 'core') {
    G.over = true; G.winner = 1 - u.team; G.overT = G.t;
    fx(G, { k: 'die', id: u.id, x: Math.round(u.x), y: Math.round(u.y), kd: 'core', t: u.team });
    fx(G, { k: 'over', w: G.winner });
  }
}

function heroDeath(G, v, src) {
  const t = G.t;
  let killer = src && src.kind === 'hero' && src.team !== v.team ? src : null;
  const recent = Object.entries(v.dmgBy).filter(([, at]) => t - at <= ASSIST_WINDOW).map(([id]) => G.byId.get(+id)).filter((h) => h && h.team !== v.team);
  if (!killer && recent.length) killer = recent.sort((a, b) => v.dmgBy[b.id] - v.dmgBy[a.id])[0];
  const assists = recent.filter((h) => h !== killer);
  v.deaths++;
  // Feeding is cheaper: each death in a row without a kill lowers the bounty.
  v.deathRow = (v.deathRow || 0) + 1;
  const feed = v.deathRow >= 3 ? Math.max(0.4, 1 - 0.15 * (v.deathRow - 2)) : 1;
  // Worth less early (about 190 at level 1, 300 from level 10) so lane farming matters.
  const bounty = Math.round((Math.min(300, 180 + 12 * v.level) + Math.min(450, 75 * Math.max(0, v.streak - 2))) * feed);
  let first = false;
  if (killer) {
    G.score[killer.team]++;
    killer.kills++; killer.streak++; killer.deathRow = 0;
    if (!G.firstBlood) { G.firstBlood = true; first = true; }
    giveGold(G, killer, bounty + (first ? 100 : 0), v);
    if (t - killer.multiT <= 10) killer.multi++; else killer.multi = 1;
    killer.multiT = t;
    onKillTrig(G, killer, v);
  }
  if (assists.length) for (const a of assists) { a.assists++; giveGold(G, a, 150 / assists.length + 25, a); }
  // XP to killer and assisters near the victim.
  const xpTot = num(G.xpv.heroKillBase, 120) + num(G.xpv.heroKillPerLevel, 45) * v.level;
  const takers = [killer, ...assists].filter((h) => h && !h.dead && dist(h, v) <= XP_RANGE * 1.4);
  for (const h of takers) giveXp(G, h, xpTot / Math.max(1, takers.length) * (takers.length > 1 ? 1.2 : 1));
  const shutdown = v.streak >= 3;
  v.streak = 0;
  v.dead = true; v.hp = 0; v.path = null; v.target = 0; v.dash = null; v.disp = null; v.recallUntil = 0; v.pendingCast = null; v.wind = 0;
  // Jungle buffs pass to the hero who took them down, with the time they had left.
  if (killer && killer.kind === 'hero' && !killer.dead) {
    const camp = v.buffs.filter((b) => b.key && b.key.startsWith('camp:') && b.until > t);
    if (camp.length) {
      for (const b of camp) { killer.buffs = killer.buffs.filter((x) => x.key !== b.key); killer.buffs.push({ ...b, until: Math.max(b.until, t + 60) }); }
      recalcHero(G, killer);
      if (v.campBuffName) { killer.campBuffName = v.campBuffName; }
      fx(G, { k: 'feed', m: 'steal', a: killer.id, v: v.id, team: killer.team });
    }
  }
  v.buffs = [];
  v.shields = [];
  v.dmgBy = {};
  const wait = 5 + v.level * 2.3 + Math.max(0, minuteOf(G) - 10) * 0.8;
  v.respawnAt = t + wait;
  recalcHero(G, v);
  fx(G, {
    k: 'kill', a: killer ? killer.id : 0, src: src ? src.kind : '', v: v.id, as: assists.map((h) => h.id), first,
    multi: killer ? killer.multi : 0, streak: killer ? killer.streak : 0, shut: shutdown, g: bounty, team: killer ? killer.team : 1 - v.team,
  });
}

function onKillTrig(G, h, victim) {
  runTriggers(G, h, 'onKill', victim);
}

// ---------------------------------------------------------------- passives & items

function triggers(G, h) {
  const out = [];
  if (h.def.passive && h.def.passive.trigger) out.push({ p: h.def.passive, src: 'p' });
  for (let i = 0; i < 6; i++) {
    const it = h.items[i] && G.items.get(h.items[i]);
    if (it && it.passive && it.passive.trigger) out.push({ p: it.passive, src: 'i' + it.id });
  }
  return out;
}

function runTriggers(G, h, trig, target) {
  if (h.kind !== 'hero' || h.dead) return;
  for (const { p, src } of triggers(G, h)) {
    if (p.trigger === trig || (trig === 'onAttack' && p.trigger === 'everyNAttacks')) {
      if (p.trigger === 'everyNAttacks') {
        h.trigN = h.trigN || {};
        h.trigN[src] = (h.trigN[src] || 0) + 1;
        if (h.trigN[src] < (p.n || 3)) continue;
        h.trigN[src] = 0;
      }
      const cdKey = 'pcd' + src;
      if (p.cd && (h[cdKey] || 0) > G.t) continue;
      if (p.cd) h[cdKey] = G.t + num(rv(p.cd, { byLevel: true, level: h.level }), 0);
      const ctx = {
        byLevel: true, level: h.level, rank: 1, x: target ? target.x : h.x, y: target ? target.y : h.y,
        dx: trig === 'onAbility' && h.aim ? h.aim.dx : Math.cos(h.face), dy: trig === 'onAbility' && h.aim ? h.aim.dy : Math.sin(h.face),
        slot: src, ox: h.x, oy: h.y, tgtMode: trig === 'onAttack' ? 'unit' : trig === 'onKill' ? 'point' : 'self', color: h.def.colors && h.def.colors.accent,
      };
      const tg = trig === 'onAttack' && target ? [target] : [h];
      runEffects(G, h, p.effects || [], ctx, tg);
      if (src === 'p') fx(G, { k: 'pas', id: h.id });
    }
  }
}

// ---------------------------------------------------------------- effects engine

function unitsInCircle(G, x, y, rad, caster, helpfulToo) {
  const out = [];
  for (const u of G.ents) {
    if (!isUnit(u) || !alive(u)) continue;
    if (u.kind === 'hero' && u.untargetable && u.team !== caster.team) continue;
    const enemy = u.team !== caster.team;
    if (!enemy && (!helpfulToo || u.kind !== 'hero')) continue;
    if (Math.hypot(u.x - x, u.y - y) <= rad + u.r * 0.8) out.push(u);
  }
  return out;
}

export function runEffects(G, caster, list, ctx, targets) {
  if (!list) return;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (!e || !e.type) continue;
    switch (e.type) {
      case 'projectile': spawnSkillshot(G, caster, e, ctx); break;
      case 'circle': {
        const center = areaCenter(caster, ctx);
        const delay = num(rv(e.delay, ctx), 0), radius = num(rv(e.radius, ctx), 150);
        const help = listHelpful(e.onHit);
        if (delay > 0) {
          G.zones.push({ id: G.nextId++, x: center.x, y: center.y, radius, team: caster.team, caster: caster.id, fireAt: G.t + delay, start: G.t, onHit: e.onHit, ctx: { ...ctx }, help, color: ctx.color, delayed: true, until: G.t + delay + 0.25 });
        } else {
          const us = unitsInCircle(G, center.x, center.y, radius, caster, help);
          fx(G, { k: 'burst', x: Math.round(center.x), y: Math.round(center.y), r: Math.round(radius), c: ctx.color, team: caster.team, h: help && !listHarmful(e.onHit) ? 1 : 0 });
          runEffects(G, caster, e.onHit, { ...ctx, ox: center.x, oy: center.y, area: true }, us);
        }
        break;
      }
      case 'cone': {
        const range = num(rv(e.range, ctx), 300);
        let ang = num(rv(e.angle, ctx), 60);
        if (ang > 6.3) ang = (ang * Math.PI) / 180;
        const dx = ctx.dx, dy = ctx.dy;
        const us = [];
        for (const u of G.ents) {
          if (!isUnit(u) || !alive(u) || u.team === caster.team) continue;
          const vx = u.x - caster.x, vy = u.y - caster.y, d = Math.hypot(vx, vy);
          if (d > range + u.r) continue;
          if (d < u.r + caster.r) { us.push(u); continue; }
          const a = Math.acos(clamp((vx * dx + vy * dy) / d, -1, 1));
          if (a <= ang / 2 + Math.atan2(u.r, d)) us.push(u);
        }
        fx(G, { k: 'cone', x: Math.round(caster.x), y: Math.round(caster.y), a: Math.round(Math.atan2(dy, dx) * 100), w: Math.round(ang * 100), r: Math.round(range), c: ctx.color, team: caster.team });
        runEffects(G, caster, e.onHit, { ...ctx, ox: caster.x, oy: caster.y }, us);
        break;
      }
      case 'dash': {
        const distance = num(rv(e.distance, ctx), 300);
        const len = Math.hypot(ctx.x - caster.x, ctx.y - caster.y);
        const go = ctx.tgtMode === 'unit' && ctx.unit ? Math.max(0, Math.min(distance, len - caster.r - ctx.unit.r)) : Math.min(distance, Math.max(len, distance * (e.fixed ? 1 : 0.35)));
        caster.dash = {
          vx: ctx.dx, vy: ctx.dy, speed: num(rv(e.speed, ctx), 1200), left: go, onHit: e.onHit, hit: new Set(), stop: !!e.stopOnHit,
          rest: list.slice(i + 1), ctx: { ...ctx }, targets,
        };
        caster.path = null; caster.wind = 0;
        fx(G, { k: 'dash', id: caster.id });
        return; // the remaining effects run when the dash ends
      }
      case 'blink': {
        const distance = num(rv(e.distance, ctx), 300);
        const len = Math.hypot(ctx.x - caster.x, ctx.y - caster.y);
        const go = Math.min(distance, len);
        let tx = caster.x + ctx.dx * go, ty = caster.y + ctx.dy * go;
        let tries = 0;
        while (!G.nav.free(tx, ty) && tries++ < 30) { tx -= ctx.dx * 15; ty -= ctx.dy * 15; }
        if (!G.nav.free(tx, ty)) { const f = G.nav.nearestFree(tx, ty); tx = f.x; ty = f.y; }
        fx(G, { k: 'blink', id: caster.id, x: Math.round(caster.x), y: Math.round(caster.y), x2: Math.round(tx), y2: Math.round(ty), c: ctx.color });
        caster.x = tx; caster.y = ty; caster.px = tx; caster.py = ty; caster.path = null; caster.wind = 0;
        break;
      }
      case 'zone': {
        const center = areaCenter(caster, ctx);
        const help = listHelpful(e.onTick || e.onHit);
        G.zones.push({
          id: G.nextId++, x: center.x, y: center.y, radius: num(rv(e.radius, ctx), 200), team: caster.team, caster: caster.id,
          start: G.t, until: G.t + num(rv(e.duration, ctx), 3), tick: Math.max(0.1, num(rv(e.tick, ctx), 0.5)), next: G.t,
          onTick: e.onTick || e.onHit, ctx: { ...ctx }, help, color: ctx.color, follow: ctx.tgtMode === 'self',
        });
        break;
      }
      case 'nextAttack':
        caster.nextAtk = { effects: e.bonus || e.effects || [], ctx: { ...ctx }, until: G.t + 8 };
        caster.atkCd = Math.min(caster.atkCd, 0.05);
        break;
      case 'refund': {
        if (caster.kind !== 'hero') break;
        const slots = e.slots === 'all' || !e.slots ? [0, 1, 2, 3] : [].concat(e.slots);
        const f = clamp(num(rv(e.value, ctx), 0.5), 0, 1);
        for (const k of slots) if (caster.cds[k] > 0) caster.cds[k] *= 1 - f;
        fx(G, { k: 'refund', id: caster.id });
        break;
      }
      default: applyLeaf(G, caster, e, ctx, targets);
    }
  }
}

function areaCenter(caster, ctx) {
  if (ctx.tgtMode === 'self' || ctx.afterDash) return { x: caster.x, y: caster.y };
  return { x: ctx.x, y: ctx.y };
}

function applyLeaf(G, caster, e, ctx, targets) {
  const harm = isHarmful(e);
  if (!targets) { if (!harm) applyOne(G, caster, e, ctx, caster); return; }
  let allyHit = false;
  for (const u of targets) {
    const enemy = u.team !== caster.team;
    if (harm && enemy) applyOne(G, caster, e, ctx, u);
    else if (!harm && !enemy) { applyOne(G, caster, e, ctx, u); allyHit = true; }
  }
  // A self effect inside an enemy-hitting block (e.g. "hit and gain speed") lands on the caster,
  // but an area heal or shield that only caught enemies does nothing.
  if (!harm && !allyHit && targets.length && !(ctx.area && (e.type === 'heal' || e.type === 'shield'))) applyOne(G, caster, e, ctx, caster);
}

// Conditional damage: low HP, crowd-controlled, or carrying one of the caster's marks.
function bonusApplies(G, caster, b, u) {
  const t = G.t;
  if (b.when === 'lowHp') return u.hp / Math.max(1, u.maxHp) < num(b.below, 0.35);
  if (b.when === 'cc') return u.stunUntil > t || u.rootUntil > t || (u.buffs || []).some((x) => x.stat === 'slow' && x.until > t);
  if (b.when === 'marked') {
    const id = String(b.mark || 'm');
    const mk = (u.marks || []).find((m) => m.id === id && m.by === caster.id && m.until > t);
    if (!mk) return false;
    if (b.consume !== false) { u.marks = u.marks.filter((m) => m !== mk); fx(G, { k: 'pop', id: u.id, c: caster.def && caster.def.colors && caster.def.colors.accent }); }
    return true;
  }
  return false;
}

function applyOne(G, caster, e, ctx, u) {
  if (!alive(u)) return;
  const structure = u.kind === 'tower' || u.kind === 'core';
  const t = G.t;
  switch (e.type) {
    case 'damage': {
      const kind = e.kind || 'magic';
      let v = amountOf(e, caster, ctx, u);
      if (e.bonus && bonusApplies(G, caster, e.bonus, u)) v *= num(rv(e.bonus.mult, ctx), 1.5);
      if (u.kind === 'minion' && e.minionMult) v *= e.minionMult;
      dealDamage(G, caster, u, v, kind);
      break;
    }
    case 'heal': heal(G, u, amountOf(e, caster, ctx, u), caster); break;
    case 'shield': {
      const v = amountOf(e, caster, ctx, u);
      u.shields.push({ v, until: t + num(rv(e.duration, ctx), 2.5) });
      if (caster.st && u !== caster) caster.st.hs += v;
      fx(G, { k: 'shield', id: u.id });
      break;
    }
    case 'buff': {
      if (structure) break;
      const key = caster.id + ':' + ctx.slot + ':' + e.stat;
      u.buffs = u.buffs.filter((b) => b.key !== key);
      const m = e.mult !== undefined ? normMult(num(rv(e.mult, ctx), 0)) : undefined, a = e.add !== undefined ? num(rv(e.add, ctx), 0) : undefined;
      u.buffs.push({ stat: e.stat, mult: m, add: a, until: t + num(rv(e.duration, ctx), 3), key });
      if (u.kind === 'hero') recalcHero(G, u); else recalcUnit(u);
      if (u.team !== caster.team && caster.kind === 'hero' && u.kind === 'hero') u.dmgBy[caster.id] = t;
      break;
    }
    case 'slow': {
      if (structure) break;
      const key = caster.id + ':' + ctx.slot + ':slow';
      u.buffs = u.buffs.filter((b) => b.key !== key);
      u.buffs.push({ stat: 'slow', value: clamp(num(rv(e.amount, ctx), 0.3), 0, 0.9), until: t + num(rv(e.duration, ctx), 1.5), key });
      if (u.kind === 'hero') { recalcHero(G, u); if (caster.kind === 'hero') u.dmgBy[caster.id] = t; } else recalcUnit(u);
      break;
    }
    case 'stun': case 'root': case 'silence': {
      if (structure || u.ccImmune) break;
      const d = num(rv(e.duration, ctx), 1);
      if (e.type === 'stun') { u.stunUntil = Math.max(u.stunUntil, t + d); u.wind = 0; u.recallUntil = 0; u.pendingCast = null; u.dash = null; }
      else if (e.type === 'root') { u.rootUntil = Math.max(u.rootUntil, t + d); u.recallUntil = 0; u.dash = null; }
      else { u.silenceUntil = Math.max(u.silenceUntil, t + d); }
      if (u.kind === 'hero' && caster.kind === 'hero') { u.dmgBy[caster.id] = t; if (caster.st && e.type !== 'silence') caster.st.cc += d; }
      fx(G, { k: 'cc', id: u.id, c: e.type, d: Math.round(d * 10) });
      break;
    }
    case 'knockback': case 'pull': {
      if (structure || u.ccImmune || u === caster) break;
      const distance = num(rv(e.distance, ctx), 150);
      let ox = ctx.ox ?? caster.x, oy = ctx.oy ?? caster.y;
      let vx = u.x - ox, vy = u.y - oy, d = Math.hypot(vx, vy);
      if (d < 1) { vx = ctx.dx; vy = ctx.dy; d = 1; } else { vx /= d; vy /= d; }
      if (e.type === 'knockback' && ctx.kdx !== undefined) { vx = ctx.kdx; vy = ctx.kdy; }
      let go;
      if (e.type === 'pull') { go = -Math.min(distance, Math.max(0, d - (u.r + (ctx.ox === undefined ? caster.r : 0) + 12))); }
      else go = distance;
      // Item procs only nudge: no interrupted attack, dash or path.
      if (/^i/.test(String(ctx.slot || ''))) {
        const nx = u.x + vx * go, ny = u.y + vy * go;
        if (u.kind !== 'hero' || G.nav.free(nx, ny)) { u.x = nx; u.y = ny; }
        break;
      }
      const dur = 0.22;
      u.disp = { vx: (vx * go) / dur, vy: (vy * go) / dur, until: t + dur };
      u.wind = 0; u.recallUntil = 0; u.path = null; u.dash = null;
      if (u.kind === 'hero' && caster.kind === 'hero') u.dmgBy[caster.id] = t;
      break;
    }
    case 'nextAttack':
      caster.nextAtk = { effects: e.bonus || e.effects || [], ctx: { ...ctx }, until: t + 8 };
      break;
    case 'mark': {
      if (structure) break;
      const id = String(e.mark || ctx.slot || 'm');
      u.marks = (u.marks || []).filter((m) => !(m.id === id && m.by === caster.id) && m.until > t);
      u.marks.push({ id, by: caster.id, team: caster.team, until: t + num(rv(e.duration, ctx), 4) });
      if (u.kind === 'hero' && caster.kind === 'hero') u.dmgBy[caster.id] = t;
      fx(G, { k: 'mark', id: u.id, c: ctx.color });
      break;
    }
    case 'antiheal': {
      if (structure) break;
      const v = clamp(num(rv(e.value, ctx), 0.4), 0, 0.9), until = t + num(rv(e.duration, ctx), 3);
      if (!u.antiheal || u.antiheal.until < t || u.antiheal.v <= v) u.antiheal = { v, until: Math.max(until, u.antiheal && u.antiheal.v === v ? u.antiheal.until : 0) };
      break;
    }
    default:
      if (CONTAINERS.has(e.type)) runEffects(G, caster, [e], { ...ctx, x: u.x, y: u.y }, [u]);
  }
}

function spawnSkillshot(G, caster, e, ctx) {
  const speed = num(rv(e.speed, ctx), 1400), range = num(rv(e.range, ctx), ctx.range || 900);
  const help = !listHarmful(e.onHit) && listHelpful(e.onHit);
  G.projs.push({
    id: G.nextId++, x: caster.x + ctx.dx * caster.r * 0.6, y: caster.y + ctx.dy * caster.r * 0.6, vx: ctx.dx * speed, vy: ctx.dy * speed,
    left: range, width: num(rv(e.width, ctx), 60), pierce: !!e.pierce, onHit: e.onHit, caster: caster.id, team: caster.team,
    ctx: { ...ctx }, hit: new Set(), style: 'ability', color: ctx.color, help,
  });
}

// ---------------------------------------------------------------- commands

export function command(G, pid, c) {
  const p = G.players.get(pid);
  if (!p) return;
  const h = G.byId.get(p.hero);
  if (!h || !c || typeof c !== 'object') return;
  switch (c.c) {
    case 'move': {
      if (h.dead) return;
      const x = clamp(num(c.x, h.x), 0, G.map.size), y = clamp(num(c.y, h.y), 0, G.map.size);
      h.target = 0; h.pendingCast = null; h.recallUntil = 0; h.amove = false;
      if (h.wind > 0) h.wind = 0;
      setPath(G, h, x, y);
      break;
    }
    case 'atk': {
      if (h.dead) return;
      const t = G.byId.get(c.id | 0);
      if (t && canTarget(G, h, t)) { h.target = t.id; h.pendingCast = null; h.recallUntil = 0; h.path = null; h.amove = false; }
      break;
    }
    case 'amove': {
      if (h.dead) return;
      const x = clamp(num(c.x, h.x), 0, G.map.size), y = clamp(num(c.y, h.y), 0, G.map.size);
      const t = nearestEnemy(G, h, x, y, 400, true);
      h.recallUntil = 0; h.pendingCast = null;
      if (t) { h.target = t.id; h.path = null; } else { h.target = 0; setPath(G, h, x, y); h.amove = { x, y }; }
      break;
    }
    case 'stop': h.path = null; h.target = 0; h.pendingCast = null; h.wind = 0; h.amove = false; break;
    case 'cast': {
      const s = c.s | 0;
      if (s >= 0 && s < 4) tryCast(G, h, s, num(c.x, h.x), num(c.y, h.y), c.id | 0);
      break;
    }
    case 'lvl': {
      const s = c.s | 0;
      if (s >= 0 && s < 4 && canRank(h, s)) { h.ranks[s]++; h.points--; fx(G, { k: 'rank', id: h.id, s }); }
      break;
    }
    case 'buy': buy(G, h, String(c.item || '')); break;
    case 'sell': sell(G, h, c.slot | 0); break;
    case 'use': useItem(G, h, c.slot | 0); break;
    case 'spell': castSpell(G, h, c.k ? 1 : 0, num(c.x, h.x), num(c.y, h.y), c.id | 0); break;
    case 'ward': placeWard(G, h, num(c.x, h.x), num(c.y, h.y)); break;
    case 'recall':
      if (!h.dead && !h.recallUntil && !stunnedAt(h, G.t)) { h.recallUntil = G.t + 4; h.recallStart = G.t; h.path = null; h.target = 0; h.wind = 0; fx(G, { k: 'recall', id: h.id }); }
      break;
    case 'ping': fx(G, { k: 'ping', team: h.team, x: num(c.x, 0) | 0, y: num(c.y, 0) | 0, p: c.p | 0, id: h.id }); break;
    case 'chat': {
      const text = String(c.text || '').slice(0, 120).trim();
      if (text) fx(G, { k: 'chat', id: h.id, team: h.team, all: !!c.all, m: text });
      break;
    }
  }
}
const stunnedAt = (u, t) => u.stunUntil > t;

function nearestEnemy(G, h, x, y, r, heroesFirst) {
  let best = null, bd = Infinity;
  for (const u of G.ents) {
    if (!canTarget(G, h, u)) continue;
    let d = Math.hypot(u.x - x, u.y - y) - u.r;
    if (d > r) continue;
    if (heroesFirst && u.kind === 'hero') d -= 150;
    if (d < bd) { bd = d; best = u; }
  }
  return best;
}

export function setPath(G, h, x, y) {
  h.path = G.nav.path(h.x, h.y, x, y);
  h.dest = { x, y };
}

// ---------------------------------------------------------------- player spells (D/F) and wards (4)

function castSpell(G, h, k, x, y, tid) {
  if (h.dead || h.dash || h.disp || !h.spells) return false;
  const t = G.t;
  if (h.stunUntil > t) return false;
  const id = h.spells[k], sp = SPELL_BY_ID.get(id);
  if (!sp || h.spellCd[k] > 0) return false;
  const L = h.level;
  const pickUnit = (ok, range) => {
    let u = tid ? G.byId.get(tid) : null;
    if (!(u && ok(u) && dist(h, u) - u.r - h.r <= range + 10)) {
      u = null; let bd = 320;
      for (const v of G.ents) { if (!ok(v) || dist(h, v) - v.r - h.r > range + 10) continue; const d = Math.hypot(v.x - x, v.y - y) - v.r; if (d < bd) { bd = d; u = v; } }
    }
    return u;
  };
  switch (id) {
    case 'pulo': {
      let dx = x - h.x, dy = y - h.y, len = Math.hypot(dx, dy);
      if (len < 1) { dx = Math.cos(h.face); dy = Math.sin(h.face); len = 1; } else { dx /= len; dy /= len; }
      const go = Math.min(sp.range, len);
      let tx = h.x + dx * go, ty = h.y + dy * go, tries = 0;
      while (!G.nav.free(tx, ty) && tries++ < 30) { tx -= dx * 15; ty -= dy * 15; }
      if (!G.nav.free(tx, ty)) { const f = G.nav.nearestFree(tx, ty); tx = f.x; ty = f.y; }
      fx(G, { k: 'blink', id: h.id, x: Math.round(h.x), y: Math.round(h.y), x2: Math.round(tx), y2: Math.round(ty), c: '#ffe08a' });
      h.x = tx; h.y = ty; h.px = tx; h.py = ty; h.path = null; h.wind = 0; h.pendingCast = null; h.recallUntil = 0;
      h.face = Math.atan2(dy, dx);
      break;
    }
    case 'folego': {
      const v = sp.heal + sp.healPerLvl * L;
      const ally = G.ents.filter((u) => u.kind === 'hero' && u.team === h.team && u !== h && alive(u) && dist(u, h) < sp.range).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
      for (const u of ally ? [h, ally] : [h]) {
        heal(G, u, v, h);
        u.buffs = u.buffs.filter((b) => b.key !== 'spell:folego');
        u.buffs.push({ stat: 'ms', mult: 1 + sp.ms, until: t + sp.msDur, key: 'spell:folego' });
        recalcHero(G, u);
      }
      break;
    }
    case 'ticao': {
      const u = pickUnit((v) => v.kind === 'hero' && canTarget(G, h, v), sp.range);
      if (!u) return false;
      const per = (sp.dmg + sp.dmgPerLvl * L) / (sp.dur * 2);
      u.dots = (u.dots || []).filter((d) => d.src !== 'ticao' || d.by !== h.id);
      u.dots.push({ by: h.id, team: h.team, per, n: sp.dur * 2, next: t + 0.5, kind: 'true', src: 'ticao' });
      u.antiheal = { v: Math.max(sp.antiheal, u.antiheal && u.antiheal.until > t ? u.antiheal.v : 0), until: t + sp.dur };
      u.dmgBy[h.id] = t; h.aggroT = t; h.aggroOn = u.id;
      u.revealUntil = Math.max(u.revealUntil || 0, t + sp.dur);
      fx(G, { k: 'mark', id: u.id, c: '#ff7a2f' });
      break;
    }
    case 'disparada': {
      h.buffs = h.buffs.filter((b) => b.key !== 'spell:disparada');
      h.buffs.push({ stat: 'ms', mult: 1 + sp.ms, until: t + sp.dur, key: 'spell:disparada', name: sp.name });
      h.ghostUntil = t + sp.dur;
      recalcHero(G, h);
      break;
    }
    case 'couro': {
      h.shields.push({ v: sp.shield + sp.shieldPerLvl * L, until: t + sp.dur });
      fx(G, { k: 'shield', id: h.id });
      break;
    }
    case 'facao': {
      const u = pickUnit((v) => (v.kind === 'neutral' || (v.kind === 'minion' && v.team !== h.team)) && alive(v), sp.range);
      if (!u) return false;
      dealDamage(G, h, u, sp.dmg + sp.dmgPerLvl * L, 'true');
      if (u.kind === 'neutral') heal(G, h, sp.heal + h.maxHp * sp.healPct, h);
      fx(G, { k: 'phit', x: Math.round(u.x), y: Math.round(u.y), c: '#d7ff7a' });
      break;
    }
    default: return false;
  }
  h.spellCd[k] = sp.cd;
  h.revealUntil = Math.max(h.revealUntil || 0, t + 1);
  fx(G, { k: 'spell', id: h.id, s: id });
  return true;
}

function placeWard(G, h, x, y) {
  if (h.dead || h.wardCh < 1) return false;
  let dx = x - h.x, dy = y - h.y;
  const len = Math.hypot(dx, dy);
  if (len > WARD.range) { dx *= WARD.range / len; dy *= WARD.range / len; }
  let wx = h.x + dx, wy = h.y + dy;
  if (!G.nav.free(wx, wy)) { const f = G.nav.nearestFree(wx, wy); wx = f.x; wy = f.y; }
  const mine = G.ents.filter((e) => e.kind === 'ward' && e.owner === h.id && !e.dead).sort((a, b) => a.until - b.until);
  while (mine.length >= WARD.max) { const o = mine.shift(); o.dead = true; o.remove = true; o.deathT = G.t; }
  if (h.st) h.st.wards++;
  addEnt(G, { kind: 'ward', team: h.team, owner: h.id, x: wx, y: wy, r: 14, hp: WARD.hits, maxHp: WARD.hits, until: G.t + WARD.life, ms: 0 });
  h.wardCh--;
  if (!h.wardNext) h.wardNext = G.t + WARD.recharge;
  fx(G, { k: 'ward', id: h.id, x: Math.round(wx), y: Math.round(wy), team: h.team });
  return true;
}

function tryCast(G, h, s, x, y, tid) {
  if (h.dead || h.dash || h.disp) return false;
  const t = G.t;
  if (h.stunUntil > t || h.silenceUntil > t) return false;
  const ab = h.def.abilities[s];
  const rank = h.ranks[s];
  if (!ab || !rank || h.cds[s] > 0.05) return false;
  // Rooted heroes cannot dash or blink.
  if (h.rootUntil > t && (ab.effects || []).some((e) => e.type === 'dash' || e.type === 'blink')) return false;
  const cost = num(rv(ab.mana, rank), 0);
  if (h.maxMana > 0 && h.mana < cost) { fx(G, { k: 'nomana', id: h.id }); return false; }
  const range = num(rv(ab.range, rank), 0);
  let tx = x, ty = y, unit = null;
  const mode = ab.target || 'skillshot';
  if (mode === 'unit') {
    const help = !listHarmful(ab.effects) && listHelpful(ab.effects);
    unit = tid ? G.byId.get(tid) : null;
    const valid = (u) => u && alive(u) && (help ? u.team === h.team && u.kind === 'hero' : canTarget(G, h, u) && u.kind !== 'tower' && u.kind !== 'core');
    if (!valid(unit)) {
      unit = null; let bd = 260;
      for (const u of G.ents) { if (!valid(u)) continue; const d = Math.hypot(u.x - x, u.y - y) - u.r; if (d < bd) { bd = d; unit = u; } }
      if (!unit && help) unit = h;
    }
    if (!unit) return false;
    if (dist(h, unit) - unit.r - h.r > range + 10) { h.pendingCast = { s, id: unit.id }; h.target = 0; h.recallUntil = 0; return false; }
    tx = unit.x; ty = unit.y;
  } else if (mode === 'self') { tx = h.x; ty = h.y; }
  let dx = tx - h.x, dy = ty - h.y, len = Math.hypot(dx, dy);
  if (len < 1) { dx = Math.cos(h.face); dy = Math.sin(h.face); len = 1; } else { dx /= len; dy /= len; }
  if (mode === 'point' && range > 0 && len > range) { tx = h.x + dx * range; ty = h.y + dy * range; }
  if (mode === 'skillshot' && range > 0) { tx = h.x + dx * Math.min(len, range); ty = h.y + dy * Math.min(len, range); }
  if (h.maxMana > 0) h.mana -= cost;
  const haste = h.haste || 0;
  h.cds[s] = num(rv(ab.cd, rank), 8) * 100 / (100 + haste);
  h.cdMax = h.cdMax || [1, 1, 1, 1]; h.cdMax[s] = h.cds[s];
  h.recallUntil = 0; h.pendingCast = null; h.wind = 0;
  if (mode !== 'self') h.face = Math.atan2(dy, dx);
  h.castT = t; h.castS = s;
  // Casting gives away your position (brush included), like attacking.
  h.revealUntil = t + 1.5;
  { const ax = x - h.x, ay = y - h.y, al = Math.hypot(ax, ay); h.aim = al > 1 ? { dx: ax / al, dy: ay / al } : { dx, dy }; }
  const ctx = { rank, x: tx, y: ty, dx, dy, slot: 'a' + s, color: (h.def.colors && h.def.colors.accent) || '#ffd36b', tgtMode: mode, unit, range, ox: h.x, oy: h.y, level: h.level };
  fx(G, { k: 'cast', id: h.id, s, x: Math.round(tx), y: Math.round(ty) });
  const tops = mode === 'unit' ? [unit] : mode === 'self' ? [h] : null;
  runEffects(G, h, ab.effects, ctx, tops);
  runTriggers(G, h, 'onAbility', h);
  return true;
}
export { tryCast };

// Total cost after owned components and which slots get consumed.
export function buyPlan(G, h, id) {
  const it = G.items.get(id);
  if (!it) return null;
  const owned = h.items.map((x, i) => ({ id: x, i })).filter((o) => o.id);
  const used = [];
  let cost = num(it.cost, 0);
  const take = (cid) => {
    const k = owned.findIndex((o) => o.id === cid && !used.includes(o.i));
    if (k >= 0) { used.push(owned[k].i); const c = G.items.get(cid); cost -= num(c && c.cost, 0); return true; }
    return false;
  };
  const walk = (iid) => {
    const x = G.items.get(iid);
    for (const cid of (x && x.from) || []) if (!take(cid)) walk(cid);
  };
  walk(id);
  const freeAfter = 6 - owned.length + used.length;
  return { cost: Math.max(0, cost), used, ok: freeAfter > 0 };
}

function buy(G, h, id) {
  const it = G.items.get(id);
  // Shopping works in the base or while dead (waiting to respawn).
  if (!it || !(h.dead || inShop(G, h))) return false;
  h.charges = h.charges || [0, 0, 0, 0, 0, 0];
  // Consumables stack even when every slot is full, so check that first.
  if (it.use) {
    // Consumables stack in one slot.
    const st = h.items.findIndex((x, i) => x === id && h.charges[i] < num(it.stack, 1));
    if (st >= 0) {
      if (h.gold < num(it.cost, 0)) return false;
      h.gold -= num(it.cost, 0); h.charges[st]++;
      fx(G, { k: 'buy', id: h.id, item: id });
      return true;
    }
  }
  const plan = buyPlan(G, h, id);
  if (!plan || !plan.ok || h.gold < plan.cost) return false;
  if (isBoots(it) && h.items.some((x, i) => x && isBoots(G.items.get(x)) && !plan.used.includes(i))) return false;
  h.gold -= plan.cost;
  for (const i of plan.used) { h.items[i] = null; h.charges[i] = 0; }
  const slot = h.items.indexOf(null);
  h.items[slot] = id;
  h.charges[slot] = it.use ? 1 : 0;
  recalcHero(G, h);
  fx(G, { k: 'buy', id: h.id, item: id });
  return true;
}
let BOOTS = new Set();
export function setBoots(ids) { BOOTS = new Set(ids); }
function isBoots(it) { return !!it && (BOOTS.has(it.id) || !!it.boots); }
export { isBoots };

function sell(G, h, slot) {
  const id = h.items[slot];
  if (!id || !inShop(G, h)) return false;
  const it = G.items.get(id);
  const n = it.use ? Math.max(1, (h.charges && h.charges[slot]) || 1) : 1;
  h.items[slot] = null;
  if (h.charges) h.charges[slot] = 0;
  h.gold += Math.floor(num(it.cost, 0) * 0.6) * n;
  recalcHero(G, h);
  return true;
}

function useItem(G, h, slot) {
  const id = h.items[slot];
  const it = id && G.items.get(id);
  if (!it || h.dead || !it.use) return false;
  h.useCds = h.useCds || {};
  if ((h.useCds[id] || 0) > G.t) return false;
  runEffects(G, h, it.use.effects || [], { rank: 1, x: h.x, y: h.y, dx: Math.cos(h.face), dy: Math.sin(h.face), slot: 'i' + id, tgtMode: 'self', level: h.level }, [h]);
  h.useCds[id] = G.t + num(it.use.cd, 10);
  // Only consumables (items with a stack) are used up; actives on completed items stay.
  if (it.stack) {
    h.charges = h.charges || [0, 0, 0, 0, 0, 0];
    h.charges[slot] = (h.charges[slot] || 1) - 1;
    if (h.charges[slot] <= 0) { h.items[slot] = null; h.charges[slot] = 0; recalcHero(G, h); }
  }
  fx(G, { k: 'use', id: h.id, item: id });
  return true;
}

// ---------------------------------------------------------------- step

export function step(G) {
  if (G.over) { G.t += DT; G.tick++; return; }
  const t = (G.t += DT);
  G.tick++;
  for (const e of G.ents) { e.px = e.x; e.py = e.y; e._t = t; }
  for (const p of G.projs) { p.px = p.x; p.py = p.y; }
  // Waves.
  if (t >= G.nextWave) { spawnWave(G); G.nextWave += num(G.waves.every, 25); }
  if (G.pendingSpawns) spawnQueued(G);
  // Camps.
  for (const c of G.camps) {
    if (c.respawnAt && t >= c.respawnAt) { spawnCamp(G, c); c.respawnAt = 0; }
    else if (!c.respawnAt && c.mobs.length && c.mobs.every((id) => { const m = G.byId.get(id); return !m || m.dead; })) {
      c.respawnAt = t + num(c.def.respawn, c.def.kind === 'boss' ? 240 : 90); c.mobs = [];
    }
  }
  if (G.tick % 3 === 0) computeVision(G);
  refreshStructures(G);
  // Bots think a few times per second.
  if (G.ai) for (const e of G.ents) if (e.kind === 'hero' && e.bot && (G.tick + e.id) % 4 === 0) G.ai(G, e);
  for (const e of G.ents) {
    if (e.dead) { if (e.kind === 'hero' && t >= e.respawnAt) respawn(G, e); continue; }
    tickStatus(G, e);
    if (e.kind === 'hero') heroTick(G, e);
    else if (e.kind === 'minion') minionTick(G, e);
    else if (e.kind === 'tower') towerTick(G, e);
    else if (e.kind === 'neutral') neutralTick(G, e);
    else if (e.kind === 'ward' && t >= e.until) { e.dead = true; e.remove = true; e.deathT = t; fx(G, { k: 'die', id: e.id, x: Math.round(e.x), y: Math.round(e.y), kd: 'ward', t: e.team, exp: 1 }); }
  }
  moveProjectiles(G);
  tickZones(G);
  separate(G);
  // Fountains.
  for (const b of G.map.bases) {
    const f = b.fountain;
    for (const e of G.ents) {
      if (e.kind !== 'hero' || e.dead) continue;
      const d = dist(e, f);
      if (d > (f.r || 300)) continue;
      if (e.team === b.team) { e.hp = Math.min(e.maxHp, e.hp + e.maxHp * 0.09 * DT); e.mana = Math.min(e.maxMana, e.mana + e.maxMana * 0.09 * DT); }
      else dealDamage(G, { kind: 'fountain', team: b.team, id: 0 }, e, 900 * DT, 'true');
    }
  }
  // Passive gold.
  if (t > 15) for (const e of G.ents) if (e.kind === 'hero') e.gold += num(G.gold.passivePerSec ?? G.gold.passive, 2) * DT;
  // Cleanup.
  if (G.tick % 15 === 0) {
    G.ents = G.ents.filter((e) => { if (e.remove && t - (e.deathT || 0) > 1.2) { G.byId.delete(e.id); return false; } return true; });
  }
}

function respawn(G, h) {
  const b = G.map.bases.find((x) => x.team === h.team);
  h.dead = false; h.x = h.px = b.spawn.x; h.y = h.py = b.spawn.y;
  h.hp = h.maxHp; h.mana = h.maxMana; h.path = null; h.target = 0; h.stunUntil = h.rootUntil = h.silenceUntil = 0;
  recalcHero(G, h);
  h.hp = h.maxHp; h.mana = h.maxMana;
  fx(G, { k: 'spawn', id: h.id });
}

function tickStatus(G, e) {
  const t = G.t;
  if (e.buffs.length) {
    const before = e.buffs.length;
    e.buffs = e.buffs.filter((b) => b.until > t);
    if (e.buffs.length !== before) { if (e.kind === 'hero') recalcHero(G, e); else recalcUnit(e); }
  }
  if (e.shields.length) e.shields = e.shields.filter((s) => s.until > t && s.v > 0.5);
  if (e.dots && e.dots.length) {
    for (const d of e.dots) if (t >= d.next && d.n > 0) {
      d.next += 0.5; d.n--;
      dealDamage(G, G.byId.get(d.by) || { kind: 'gone', team: d.team, id: 0 }, e, d.per, d.kind || 'true');
      if (e.dead) break;
    }
    e.dots = e.dead ? [] : e.dots.filter((d) => d.n > 0);
  }
  if (e.marks && e.marks.length && G.tick % 15 === 0) e.marks = e.marks.filter((m) => m.until > t);
  if (e.disp) {
    if (t >= e.disp.until) e.disp = null;
    else {
      const nx = e.x + e.disp.vx * DT, ny = e.y + e.disp.vy * DT;
      if (G.nav.free(nx, ny) || e.kind !== 'hero') { e.x = nx; e.y = ny; } else e.disp = null;
    }
  }
}

// ---------------------------------------------------------------- heroes

function heroTick(G, h) {
  const t = G.t;
  for (let i = 0; i < 4; i++) if (h.cds[i] > 0) h.cds[i] = Math.max(0, h.cds[i] - DT);
  for (let i = 0; i < 2; i++) if (h.spellCd[i] > 0) h.spellCd[i] = Math.max(0, h.spellCd[i] - DT);
  if (h.wardCh < WARD.charges) {
    if (!h.wardNext) h.wardNext = t + WARD.recharge;
    else if (t >= h.wardNext) { h.wardCh++; h.wardNext = h.wardCh < WARD.charges ? t + WARD.recharge : 0; }
  }
  // A wind-up that was cancelled (move, cast, stun, target lost) gives the attack back.
  if (h.atkPend && !(h.wind > 0)) { h.atkPend = false; h.atkCd = 0; }
  if (h.atkCd > 0) h.atkCd -= DT;
  // Regen.
  const lvl = h.level;
  const cut = healCut(G, h);
  h.hp = Math.min(h.maxHp, h.hp + (1.4 + lvl * 0.18) * DT * cut);
  if (h.regenBuff) { if (t < h.regenBuff.until) h.hp = Math.min(h.maxHp, h.hp + h.regenBuff.perSec * DT * cut); else h.regenBuff = null; }
  h.mana = Math.min(h.maxMana, h.mana + (2.2 + lvl * 0.25 + h.maxMana * 0.003) * DT);
  if (h.nextAtk && t > h.nextAtk.until) h.nextAtk = null;
  // Recall.
  if (h.recallUntil) {
    if (t >= h.recallUntil) {
      const b = G.map.bases.find((x) => x.team === h.team);
      fx(G, { k: 'recalled', id: h.id, x: Math.round(h.x), y: Math.round(h.y) });
      h.x = h.px = b.spawn.x; h.y = h.py = b.spawn.y; h.recallUntil = 0;
    }
    h.moving = false;
    return;
  }
  // A stun or root stops a dash in progress.
  if (h.dash && (h.stunUntil > t || h.rootUntil > t)) h.dash = null;
  if (h.dash) { dashTick(G, h); return; }
  if (h.disp) { h.moving = false; return; }
  const stun = h.stunUntil > t, root = h.rootUntil > t;
  if (stun) { h.moving = false; h.wind = 0; return; }
  // Pending targeted cast.
  if (h.pendingCast) {
    const u = G.byId.get(h.pendingCast.id);
    if (!u || !alive(u)) h.pendingCast = null;
    else {
      const ab = h.def.abilities[h.pendingCast.s];
      const range = num(rv(ab.range, h.ranks[h.pendingCast.s]), 0);
      if (dist(h, u) - u.r - h.r <= range + 5) {
        const s = h.pendingCast.s; h.pendingCast = null;
        tryCast(G, h, s, u.x, u.y, u.id);
      } else if (!root) chase(G, h, u);
    }
  }
  // Attacking.
  if (h.wind > 0) {
    h.wind -= DT;
    const tg = G.byId.get(h.windT);
    if (!tg || !alive(tg)) h.wind = 0;
    else if (h.wind <= 0) fireAttack(G, h, tg);
    h.moving = false;
    return;
  }
  let tg = h.target ? G.byId.get(h.target) : null;
  if (tg && !canTarget(G, h, tg)) { h.target = 0; tg = null; }
  if (!tg && h.amove) {
    const n = nearestEnemy(G, h, h.x, h.y, h.range + 250, true);
    if (n) { h.target = n.id; tg = n; }
    else if (!h.path || !h.path.length) h.amove = false;
  }
  if (tg && !h.pendingCast) {
    const d = dist(h, tg) - h.r - tg.r;
    if (d <= h.range) {
      h.path = null; h.moving = false;
      h.face = Math.atan2(tg.y - h.y, tg.x - h.x);
      if (h.atkCd <= 0) startAttack(G, h, tg);
      return;
    }
    if (!root) chase(G, h, tg);
  }
  if (root) { h.moving = false; return; }
  followPath(G, h, h.ms);
}

function chase(G, h, tg) {
  const end = h.path && h.path.length ? h.path[h.path.length - 1] : null;
  if (!end || Math.hypot(end.x - tg.x, end.y - tg.y) > 60 || (h.repathT || 0) < G.t) {
    h.path = G.nav.clear(h.x, h.y, tg.x, tg.y) ? [{ x: tg.x, y: tg.y }] : G.nav.path(h.x, h.y, tg.x, tg.y);
    h.repathT = G.t + CHASE_REPATH;
  }
}

function followPath(G, u, speed) {
  if (!u.path || !u.path.length) { u.moving = false; return; }
  let stepLen = speed * DT;
  u.moving = true;
  while (stepLen > 0 && u.path.length) {
    const p = u.path[0];
    const dx = p.x - u.x, dy = p.y - u.y, d = Math.hypot(dx, dy);
    if (d > 0.5) u.face = Math.atan2(dy, dx);
    if (d <= stepLen) { u.x = p.x; u.y = p.y; stepLen -= d; u.path.shift(); }
    else { u.x += (dx / d) * stepLen; u.y += (dy / d) * stepLen; stepLen = 0; }
  }
  if (!u.path.length) { u.path = null; }
}

function startAttack(G, u, tg) {
  const as = u.as || 1;
  u.wind = Math.min(0.32, 0.27 / as);
  u.windT = tg.id;
  u.atkCd = 1 / as;
  u.atkPend = true;
  u.atkT = G.t;
  if (u.kind === 'hero' && u.team !== 2 && tg.team !== 2) u.revealUntil = G.t + 1.5;
}

function fireAttack(G, u, tg) {
  u.wind = 0; u.atkPend = false;
  const ranged = u.kind === 'hero' ? !u.def.melee : u.kind === 'minion' ? u.type !== 0 : u.kind === 'tower';
  if (ranged) {
    G.projs.push({
      id: G.nextId++, x: u.x + Math.cos(u.face) * u.r * 0.7, y: u.y + Math.sin(u.face) * u.r * 0.7, vx: 0, vy: 0,
      speed: u.kind === 'tower' ? 1300 : u.kind === 'minion' ? 1100 : num(u.def && u.def.base.projSpeed, 1700), homing: tg.id,
      caster: u.id, team: u.team, style: u.kind === 'tower' ? 'tower' : 'attack', color: u.kind === 'hero' ? (u.def.colors && u.def.colors.accent) : null,
    });
  } else attackHit(G, u, tg);
}

function attackHit(G, u, tg) {
  if (!alive(tg)) return;
  if (u.dead && u.kind !== 'tower') { /* projectile from a dead unit still lands */ }
  let dmg = u.ad || 0, crit = false;
  if (u.kind === 'tower') {
    // Physical damage that grows 4% a minute and ramps on the same hero.
    if (tg.kind === 'hero') { dmg *= (1 + 0.04 * minuteOf(G)) * (1 + Math.min(1.2, 0.4 * u.shots)); u.shots++; }
    else if (tg.kind === 'minion') dmg = tg.maxHp * (tg.type === 2 ? 0.14 : 0.36) + 10;
  }
  if (u.kind === 'hero' && u.crit && Math.random() < u.crit) { dmg *= 1.75; crit = true; }
  if (u.kind === 'minion' && tg.kind === 'minion') dmg *= 1;
  const done = dealDamage(G, u, tg, dmg, u.kind === 'tower' && tg.kind !== 'hero' ? 'true' : 'physical', { crit });
  if (u.kind === 'tower' && tg.kind === 'hero') dealDamage(G, u, tg, 0, 'true');
  if (u.kind === 'hero') {
    if (u.lifesteal && done > 0) heal(G, u, done * u.lifesteal, u);
    if (u.nextAtk) {
      const na = u.nextAtk; u.nextAtk = null;
      runEffects(G, u, na.effects, { ...na.ctx, x: tg.x, y: tg.y, ox: u.x, oy: u.y, tgtMode: 'unit' }, [tg]);
    }
    runTriggers(G, u, 'onAttack', tg);
    fx(G, { k: 'hit', id: tg.id, s: u.id, c: crit ? 1 : 0 });
  }
}

function dashTick(G, h) {
  const d = h.dash;
  const stepLen = Math.min(d.left, d.speed * DT);
  const nx = h.x + d.vx * stepLen, ny = h.y + d.vy * stepLen;
  let blocked = !G.nav.free(nx, ny);
  if (!blocked) { h.x = nx; h.y = ny; d.left -= stepLen; }
  h.face = Math.atan2(d.vy, d.vx);
  h.moving = true;
  if (d.onHit) {
    for (const u of G.ents) {
      if (!isUnit(u) || !alive(u) || u.team === h.team || d.hit.has(u.id)) continue;
      if (Math.hypot(u.x - h.x, u.y - h.y) <= u.r + h.r + 8) {
        d.hit.add(u.id);
        runEffects(G, h, d.onHit, { ...d.ctx, x: u.x, y: u.y, ox: h.x, oy: h.y }, [u]);
        if (d.stop) { blocked = true; break; }
      }
    }
  }
  if (blocked || d.left <= 0.5 || !h.dash) {
    h.dash = null; h.path = null;
    if (d.rest.length) runEffects(G, h, d.rest, { ...d.ctx, x: h.x, y: h.y, ox: h.x, oy: h.y, afterDash: true }, d.targets);
  }
}

// ---------------------------------------------------------------- minions

const MINION_DEFAULT = [
  { hp: 420, ad: 19, as: 1.0, range: 110, ms: 325, r: 20, gold: 20, armor: 0, mr: 0 },
  { hp: 280, ad: 27, as: 0.8, range: 450, ms: 325, r: 18, gold: 15, armor: 0, mr: 0 },
  { hp: 850, ad: 48, as: 0.6, range: 300, ms: 325, r: 28, gold: 50, armor: 30, mr: 0 },
];

function minionStats(G, type) {
  const M = G.map.raw.minions;
  const key = ['melee', 'ranged', 'siege'][type];
  const d = MINION_DEFAULT[type];
  const m = (M && (M[key] || M[type])) || {};
  const min = G.t / 60;
  const gw = G.waves.growth || G.waves.scaling || G.map.raw.minionGrowth || {};
  const hpG = num(gw.hpPerMin ?? gw.hp, 0.045), adG = num(gw.adPerMin ?? gw.ad, 0.04), goldG = num(gw.goldPerMin ?? gw.gold, 0.012);
  const hpF = hpG > 2 ? null : 1 + hpG * min, adF = adG > 2 ? null : 1 + adG * min;
  const hp = num(m.hp, d.hp), ad = num(m.ad, d.ad);
  const xpKey = ['minionMelee', 'minionRanged', 'minionSiege'][type];
  return {
    hp: hpF ? hp * hpF : hp + hpG * min, ad: adF ? ad * adF : ad + adG * min,
    as: num(m.as, d.as), range: num(m.range, d.range), ms: num(m.ms, d.ms), r: num(m.r, d.r),
    gold: num(m.gold, num(G.gold[xpKey], d.gold)) * (1 + goldG * min), armor: num(m.armor, d.armor), mr: num(m.mr, d.mr),
    xpv: num(G.xpv[xpKey], [60, 30, 90][type]),
  };
}

function spawnWave(G) {
  G.waveN++;
  const W = G.waves;
  const list = [];
  for (let i = 0; i < num(W.melee, 3); i++) list.push(0);
  if (G.waveN % num(W.siegeEvery, 3) === 0) list.push(2);
  for (let i = 0; i < num(W.ranged, 2); i++) list.push(1);
  G.pendingSpawns = G.pendingSpawns || [];
  list.forEach((type, k) => {
    for (const lane of Object.keys(G.map.lanes)) for (const team of [0, 1]) G.pendingSpawns.push({ at: G.t + k * 0.7, type, lane, team });
  });
}

function spawnQueued(G) {
  const keep = [];
  for (const s of G.pendingSpawns) {
    if (G.t < s.at) { keep.push(s); continue; }
    const wp = G.map.lanes[s.lane];
    const path = s.team === 0 ? wp : [...wp].reverse();
    const st = minionStats(G, s.type);
    // Each enemy base tower down makes this team's minions stronger ("ondas embrasadas").
    const broken = G.ents.filter((e) => e.kind === 'tower' && e.tier === 3 && e.team !== s.team && e.dead).length;
    if (broken) { const f = 1 + 0.35 * broken; st.hp *= f; st.ad *= f; }
    addEnt(G, {
      kind: 'minion', team: s.team, type: s.type, lane: s.lane, wp: path, wi: 1, x: path[0][0], y: path[0][1], r: st.r,
      hp: st.hp, maxHp: st.hp, ad: st.ad, as: st.as, range: st.range, ms: st.ms, armor: st.armor, mr: st.mr, gold: st.gold, xpv: st.xpv, emp: broken,
    });
  }
  G.pendingSpawns = keep;
}

function minionTick(G, m) {
  const t = G.t;
  if (m.atkCd > 0) m.atkCd -= DT;
  if (m.disp) return;
  if (m.stunUntil > t) { m.wind = 0; return; }
  if (m.wind > 0) {
    m.wind -= DT;
    const tg = G.byId.get(m.windT);
    if (!tg || !alive(tg)) m.wind = 0; else if (m.wind <= 0) fireAttack(G, m, tg);
    return;
  }
  let tg = m.target ? G.byId.get(m.target) : null;
  if (tg && (!canTarget(G, m, tg) || dist(m, tg) > 900)) { tg = null; m.target = 0; }
  if ((G.tick + m.id) % 8 === 0 || !tg) {
    const n = minionAcquire(G, m);
    if (n) { m.target = n.id; tg = n; }
  }
  if (tg) {
    const d = dist(m, tg) - m.r - tg.r;
    if (d <= m.range) { m.face = Math.atan2(tg.y - m.y, tg.x - m.x); m.moving = false; if (m.atkCd <= 0) startAttack(G, m, tg); return; }
    if (m.rootUntil > t) return;
    const dx = tg.x - m.x, dy = tg.y - m.y, dd = Math.hypot(dx, dy) || 1;
    m.x += (dx / dd) * m.ms * DT; m.y += (dy / dd) * m.ms * DT; m.face = Math.atan2(dy, dx); m.moving = true;
    return;
  }
  if (m.rootUntil > t) return;
  // Walk the lane.
  if (m.wi >= m.wp.length) { m.moving = false; return; }
  // After a fight, rejoin the lane at the closest upcoming waypoint.
  const p = m.wp[m.wi];
  let dx = p[0] - m.x, dy = p[1] - m.y, d = Math.hypot(dx, dy);
  if (d < 70) { m.wi++; return; }
  if (m.wi + 1 < m.wp.length) {
    const q = m.wp[m.wi + 1];
    if (Math.hypot(q[0] - m.x, q[1] - m.y) < Math.hypot(q[0] - p[0], q[1] - p[1])) { m.wi++; return; }
  }
  m.x += (dx / d) * m.ms * DT; m.y += (dy / d) * m.ms * DT; m.face = Math.atan2(dy, dx); m.moving = true;
}

function minionAcquire(G, m) {
  const R = 560;
  // Call for help: an enemy hero hitting one of our heroes nearby.
  let best = null, bs = Infinity;
  for (const u of G.ents) {
    if (u.team === m.team || u.team === 2 || !alive(u)) continue;
    const d = dist(m, u);
    if (d > R + u.r) continue;
    if (!canTarget(G, m, u)) continue;
    let score;
    if (u.kind === 'hero') {
      const helped = u.aggroT && G.t - u.aggroT < 2 && u.aggroOn && (() => { const v = G.byId.get(u.aggroOn); return v && v.team === m.team && dist(v, m) < 900; })();
      score = helped ? d - 2000 : d + 400;
    } else if (u.kind === 'minion') score = d;
    else score = d + 200;
    if (score < bs) { bs = score; best = u; }
  }
  return best;
}

// ---------------------------------------------------------------- towers

function towerTick(G, tw) {
  if (tw.atkCd > 0) tw.atkCd -= DT;
  tw.firing = false;
  let tg = tw.target ? G.byId.get(tw.target) : null;
  const inRange = (u) => alive(u) && u.team !== tw.team && u.team !== 2 && dist(tw, u) <= tw.range + u.r && !(u.kind === 'hero' && u.untargetable);
  if (tg && !inRange(tg)) tg = null;
  // A hero that attacks an allied hero in range takes priority.
  for (const u of G.ents) {
    if (u.kind !== 'hero' || !inRange(u) || !u.aggroT || G.t - u.aggroT > 1.2) continue;
    const v = G.byId.get(u.aggroOn);
    if (v && v.team === tw.team && dist(v, tw) <= tw.range + 100) { if (!tg || tg.id !== u.id) { tg = u; tw.shots = 0; } break; }
  }
  if (!tg) {
    let bd = Infinity;
    for (const u of G.ents) {
      if (!inRange(u) || (u.kind !== 'minion' && u.kind !== 'hero')) continue;
      const d = dist(tw, u) + (u.kind === 'hero' ? 5000 : 0);
      if (d < bd) { bd = d; tg = u; }
    }
    tw.shots = 0;
  }
  if (tg && tg.id !== tw.target) { tw.shots = 0; }
  tw.target = tg ? tg.id : 0;
  if (tg) {
    tw.face = Math.atan2(tg.y - tw.y, tg.x - tw.x);
    if (tw.atkCd <= 0) { tw.atkCd = 1 / tw.as; tw.atkT = G.t; tw.firing = true; fireAttack(G, tw, tg); }
  }
}

function refreshStructures(G) {
  for (const e of G.ents) if (e.kind === 'tower' || e.kind === 'core') e.open = !e.dead && structureOpen(G, e);
}

// ---------------------------------------------------------------- neutrals

function spawnCamp(G, c) {
  const d = c.def;
  const mobs = d.mobs && d.mobs.length ? d.mobs : [{ hp: 900, ad: 30, armor: 10, mr: 10, r: 36 }];
  const g = num(d.gold, 60), xp = num(d.xp, 80);
  c.mobs = mobs.map((m, i) => {
    const a = (i / mobs.length) * Math.PI * 2 + 0.6, off = mobs.length > 1 ? 55 + num(m.r, 30) * 0.6 : 0;
    const min = G.t / 60;
    const grow = 1 + 0.04 * Math.max(0, min - 2);
    const hp = num(m.hp, 900) * grow;
    const n = addEnt(G, {
      kind: 'neutral', team: 2, nk: d.kind || 'small', camp: c, x: d.x + Math.cos(a) * off, y: d.y + Math.sin(a) * off, r: num(m.r, d.kind === 'boss' ? 60 : 32),
      hp, maxHp: hp, ad: num(m.ad, 30) * grow, armor: num(m.armor, 15), mr: num(m.mr, 15), as: num(m.as, 0.75), range: num(m.range, 140), ms: num(m.ms, 330),
      gold: g / mobs.length, xpv: xp / mobs.length, ccImmune: d.kind === 'boss', name: m.name || d.name, big: i === 0,
    });
    n.home = { x: n.x, y: n.y };
    return n.id;
  });
  fx(G, { k: 'camp', x: Math.round(d.x), y: Math.round(d.y), kd: d.kind, n: d.name });
}

function neutralTick(G, n) {
  const t = G.t;
  if (n.atkCd > 0) n.atkCd -= DT;
  if (n.disp) return;
  const home = n.home;
  const dh = Math.hypot(n.x - home.x, n.y - home.y);
  if (n.resetting) {
    n.hp = Math.min(n.maxHp, n.hp + n.maxHp * 0.25 * DT);
    const dx = home.x - n.x, dy = home.y - n.y, d = Math.hypot(dx, dy);
    if (d < 10) { n.resetting = false; n.moving = false; n.face = 0; return; }
    n.x += (dx / d) * n.ms * 1.4 * DT; n.y += (dy / d) * n.ms * 1.4 * DT; n.face = Math.atan2(dy, dx); n.moving = true;
    return;
  }
  if (n.stunUntil > t) { n.wind = 0; return; }
  if (n.wind > 0) {
    n.wind -= DT;
    const tg = G.byId.get(n.windT);
    if (!tg || !alive(tg)) n.wind = 0; else if (n.wind <= 0) attackHit(G, n, tg);
    return;
  }
  let tg = n.target ? G.byId.get(n.target) : null;
  const leash = n.nk === 'boss' ? 900 : 700;
  if (tg && (!alive(tg) || Math.hypot(tg.x - home.x, tg.y - home.y) > leash + 200 || dh > leash)) {
    // Look for another attacker nearby before giving up.
    const other = G.ents.find((u) => u.kind === 'hero' && alive(u) && Math.hypot(u.x - home.x, u.y - home.y) < leash && n.camp && n.camp.hitBy && G.t - (n.camp.hitBy[u.id] || -99) < 4);
    if (other) { n.target = other.id; tg = other; }
    else { n.target = 0; tg = null; n.resetting = true; n.shields = []; return; }
  }
  if (!tg) {
    n.moving = false;
    if (n.hp < n.maxHp) n.hp = Math.min(n.maxHp, n.hp + n.maxHp * 0.05 * DT);
    return;
  }
  const d = dist(n, tg) - n.r - tg.r;
  if (d <= n.range) { n.face = Math.atan2(tg.y - n.y, tg.x - n.x); n.moving = false; if (n.atkCd <= 0) startAttack(G, n, tg); return; }
  if (n.rootUntil > t) return;
  const dx = tg.x - n.x, dy = tg.y - n.y, dd = Math.hypot(dx, dy) || 1;
  n.x += (dx / dd) * n.ms * DT; n.y += (dy / dd) * n.ms * DT; n.face = Math.atan2(dy, dx); n.moving = true;
}

// ---------------------------------------------------------------- projectiles & zones

function moveProjectiles(G) {
  const keep = [];
  for (const p of G.projs) {
    if (p.homing) {
      const tg = G.byId.get(p.homing);
      if (!tg || tg.dead) continue;
      const dx = tg.x - p.x, dy = tg.y - p.y, d = Math.hypot(dx, dy);
      const stepLen = p.speed * DT;
      p.vx = (dx / (d || 1)) * p.speed; p.vy = (dy / (d || 1)) * p.speed;
      if (d <= stepLen + tg.r * 0.5) {
        const src = G.byId.get(p.caster) || { kind: 'gone', team: p.team, ad: 0 };
        if (src.kind !== 'gone') attackHit(G, src, tg);
        continue;
      }
      p.x += (dx / d) * stepLen; p.y += (dy / d) * stepLen;
      keep.push(p);
      continue;
    }
    const caster = G.byId.get(p.caster);
    const stepLen = Math.min(p.left, Math.hypot(p.vx, p.vy) * DT);
    const ux = p.vx / (Math.hypot(p.vx, p.vy) || 1), uy = p.vy / (Math.hypot(p.vx, p.vy) || 1);
    const ax = p.x, ay = p.y, bx = p.x + ux * stepLen, by = p.y + uy * stepLen;
    let done = false;
    if (caster) {
      // Collect hits along the swept segment, nearest first.
      const hits = [];
      for (const u of G.ents) {
        if (!isUnit(u) || !alive(u) || p.hit.has(u.id)) continue;
        if (p.help ? (u.team !== p.team || u.kind !== 'hero' || u.id === p.caster) : u.team === p.team) continue;
        const ex = bx - ax, ey = by - ay, l2 = ex * ex + ey * ey || 1;
        let k = ((u.x - ax) * ex + (u.y - ay) * ey) / l2; k = clamp(k, 0, 1);
        const cx = ax + ex * k, cy = ay + ey * k;
        if (Math.hypot(u.x - cx, u.y - cy) <= p.width / 2 + u.r) hits.push({ u, k });
      }
      hits.sort((a, b) => a.k - b.k);
      for (const { u } of hits) {
        p.hit.add(u.id);
        runEffects(G, caster, p.onHit, { ...p.ctx, x: u.x, y: u.y, ox: p.x - ux * 40, oy: p.y - uy * 40, dx: ux, dy: uy, kdx: ux, kdy: uy }, [u]);
        fx(G, { k: 'phit', x: Math.round(u.x), y: Math.round(u.y), c: p.color });
        if (!p.pierce) { done = true; break; }
      }
    }
    p.x = bx; p.y = by; p.left -= stepLen;
    if (!done && p.left > 0.5 && caster) keep.push(p);
    else if (!done && p.left <= 0.5 && p.ctx && p.onEnd) runEffects(G, caster, p.onEnd, p.ctx, null);
  }
  G.projs = keep;
}

function tickZones(G) {
  const keep = [];
  for (const z of G.zones) {
    const caster = G.byId.get(z.caster);
    if (z.fireAt !== undefined) {
      if (G.t >= z.fireAt && !z.fired) {
        z.fired = true;
        if (caster) {
          const us = unitsInCircle(G, z.x, z.y, z.radius, caster, z.help);
          fx(G, { k: 'burst', x: Math.round(z.x), y: Math.round(z.y), r: Math.round(z.radius), c: z.color, team: z.team });
          runEffects(G, caster, z.onHit, { ...z.ctx, ox: z.x, oy: z.y, x: z.x, y: z.y, area: true }, us);
        }
      }
      if (G.t < z.until) keep.push(z);
      continue;
    }
    if (!caster || G.t >= z.until) continue;
    if (z.follow && alive(caster)) { z.x = caster.x; z.y = caster.y; }
    if (G.t >= z.next) {
      z.next += z.tick;
      const us = unitsInCircle(G, z.x, z.y, z.radius, caster, z.help);
      const ctx = { ...z.ctx, ox: z.x, oy: z.y, x: z.x, y: z.y, area: true };
      runEffects(G, caster, z.onTick, ctx, us);
    }
    keep.push(z);
  }
  G.zones = keep;
}

// ---------------------------------------------------------------- separation & walls

function separate(G) {
  const us = G.ents.filter((e) => !e.dead && (isUnit(e) || e.kind === 'tower' || e.kind === 'core'));
  const n = us.length;
  // Simple spatial hash.
  const cell = 120, grid = new Map();
  for (let i = 0; i < n; i++) {
    const u = us[i];
    const k = ((u.x / cell) | 0) * 1000 + ((u.y / cell) | 0);
    let a = grid.get(k); if (!a) grid.set(k, (a = [])); a.push(u);
  }
  for (const u of us) {
    if (u.kind === 'tower' || u.kind === 'core') continue;
    if (u.dash || u.ghostUntil > G.t) continue;
    const cx = (u.x / cell) | 0, cy = (u.y / cell) | 0;
    for (let ix = cx - 1; ix <= cx + 1; ix++) for (let iy = cy - 1; iy <= cy + 1; iy++) {
      const a = grid.get(ix * 1000 + iy);
      if (!a) continue;
      for (const v of a) {
        if (v === u || v.dash || v.ghostUntil > G.t) continue;
        const dx = u.x - v.x, dy = u.y - v.y, d = Math.hypot(dx, dy), m = u.r + v.r - 4;
        if (d >= m || d === 0) continue;
        const push = (m - d) * (v.kind === 'tower' || v.kind === 'core' ? 1 : 0.5);
        // Heroes move through friendly minions more easily.
        const soft = u.kind === 'hero' && v.kind === 'minion' && u.team === v.team ? 0.25 : u.kind === 'minion' && v.kind === 'hero' && u.team === v.team ? 1 : 1;
        u.x += (dx / d) * push * soft; u.y += (dy / d) * push * soft;
      }
    }
  }
  for (const u of us) if (u.kind === 'hero' || u.kind === 'minion' || u.kind === 'neutral') pushOut(G.map.W, u, G.map.size);
}

// ---------------------------------------------------------------- vision

const VIS_R = { hero: 1150, minion: 800, tower: 1000, core: 1100, neutral: 0, ward: WARD.vision };

function brushOf(G, u) {
  const B = G.map.brushB;
  for (let i = 0; i < B.length; i++) {
    const b = B[i];
    if (u.x < b.x0 || u.x > b.x1 || u.y < b.y0 || u.y > b.y1) continue;
    if (pointInPoly(u.x, u.y, b.p)) return i;
  }
  return -1;
}

function computeVision(G) {
  const src = [[], []];
  for (const e of G.ents) {
    if (e.dead || e.team > 1) continue;
    const r = VIS_R[e.kind];
    if (r) { e.brush = brushOf(G, e); src[e.team].push(e); }
  }
  for (const b of G.map.bases) src[b.team].push({ x: b.fountain.x, y: b.fountain.y, kind: 'f', brush: -1 });
  for (const u of G.ents) {
    if (u.dead) continue;
    if (u.kind === 'tower' || u.kind === 'core') { u.vis = 3; continue; }
    if (u.kind === 'ward') {
      // A ward is hidden from the enemy unless one of their heroes stands right next to it.
      const foe = 1 - u.team;
      u.vis = (1 << u.team) | (src[foe].some((s) => s.kind === 'hero' && Math.hypot(s.x - u.x, s.y - u.y) < 400) ? 1 << foe : 0);
      continue;
    }
    const ub = u.team === 2 ? -1 : (u.brush !== undefined && VIS_R[u.kind] ? u.brush : brushOf(G, u));
    let vis = 0;
    for (const team of [0, 1]) {
      if (u.team === team) { vis |= 1 << team; continue; }
      const revealed = u.revealUntil > G.t;
      for (const s of src[team]) {
        const r = s.kind === 'f' ? 1300 : VIS_R[s.kind];
        const d = Math.hypot(s.x - u.x, s.y - u.y);
        if (d > r) continue;
        if (ub >= 0 && !revealed && s.brush !== ub && d > 260) continue;
        vis |= 1 << team; break;
      }
    }
    u.vis = vis;
  }
}

// ---------------------------------------------------------------- queries for UI/AI

export function heroOf(G, pid) { const p = G.players.get(pid); return p ? G.byId.get(p.hero) : null; }
export function teamHeroes(G, team) { return G.ents.filter((e) => e.kind === 'hero' && e.team === team); }
