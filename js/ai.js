// Brasa: bot heroes. They play through the same commands as people, see only what their team sees.
import { command, rv, canRank, buyPlan, inShop, alive, HZ } from './sim.js';

const LANE_PREF = { atirador: 'bot', suporte: 'bot', mago: 'mid', assassino: 'jungle', lutador: 'top', tanque: 'top' };
const FILL = ['mid', 'bot', 'top', 'jungle', 'bot'];

const d2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const visible = (u, team) => u.team === team || (u.vis & (1 << team)) !== 0;

export function makeAI(data) {
  const { RECOMMENDED, ITEMS, BUILDS } = data;
  const byId = new Map(ITEMS.map((i) => [i.id, i]));

  function assignLanes(G, team) {
    const hs = G.ents.filter((e) => e.kind === 'hero' && e.team === team);
    const taken = { top: 0, mid: 0, bot: 0, jungle: 0 };
    const cap = hs.length >= 5 ? { top: 1, mid: 1, bot: 2, jungle: 1 } : hs.length === 4 ? { top: 1, mid: 1, bot: 2, jungle: 0 } : { top: 1, mid: 1, bot: 1, jungle: 0 };
    const RP = { atirador: 0, suporte: 1, mago: 2, assassino: 3, tanque: 4, lutador: 5 };
    const order = [...hs].sort((a, b) => (a.bot - b.bot) || (RP[a.def.role] - RP[b.def.role]) || (a.id - b.id));
    for (const h of order) {
      let lane = h.lane && cap[h.lane] > taken[h.lane] ? h.lane : null;
      const pref = LANE_PREF[h.def.role];
      if (!lane && cap[pref] > taken[pref]) lane = pref;
      if (!lane) lane = FILL.find((l) => cap[l] > taken[l]) || 'mid';
      taken[lane]++;
      h.aiLane = lane;
    }
    for (const h of hs) if (h.aiLane === 'jungle' && !hs.some((x) => x !== h && x.aiLane === 'bot' && x.def.role === 'suporte')) h.jungle = true; else h.jungle = h.aiLane === 'jungle';
    // Bot junglers take Facão da Mata at the start.
    for (const h of hs) if (h.jungle && h.bot && G.t < 10 && h.spells) h.spells[1] = 'facao';
  }

  function cmd(G, h, c) { command(G, h.pid, c); }

  function moveTo(G, h, x, y) {
    const a = h.ai;
    if (a.mx !== undefined && Math.hypot(a.mx - x, a.my - y) < 70 && (h.path || Math.hypot(h.x - x, h.y - y) < 60)) return;
    a.mx = x; a.my = y;
    cmd(G, h, { c: 'move', x, y });
  }
  function attack(G, h, u) {
    if (h.target === u.id) return;
    h.ai.mx = undefined;
    cmd(G, h, { c: 'atk', id: u.id });
  }

  // A hero's own build when the data has one, else the role's.
  function buildOf(h) {
    const own = BUILDS && BUILDS[h.def.id];
    return (own && own.length ? own : RECOMMENDED[h.def.role] || RECOMMENDED.lutador).filter((id) => byId.has(id));
  }

  // ------------------------------------------------------------ shopping & leveling
  function levelUp(G, h) {
    let guard = 4;
    while (h.points > 0 && guard--) {
      let s = -1;
      if (canRank(h, 3)) s = 3;
      else {
        for (const k of [0, 1, 2]) if (h.ranks[k] === 0 && canRank(h, k)) { s = k; break; }
        if (s < 0) for (const k of h.ai.maxOrder) if (canRank(h, k)) { s = k; break; }
      }
      if (s < 0) break;
      cmd(G, h, { c: 'lvl', s });
    }
  }

  function shop(G, h) {
    const build = buildOf(h);
    for (let guard = 0; guard < 6; guard++) {
      const next = build.find((id) => !h.items.includes(id));
      let bought = false;
      if (next) {
        const plan = buyPlan(G, h, next);
        if (plan && plan.ok && h.gold >= plan.cost) { cmd(G, h, { c: 'buy', item: next }); bought = h.items.includes(next); }
        else {
          // Buy the priciest affordable missing component.
          const comps = [];
          const walk = (id) => { const it = byId.get(id); for (const c of (it && it.from) || []) { comps.push(c); walk(c); } };
          walk(next);
          const have = h.items.filter(Boolean);
          const missing = comps.filter((c) => { const i = have.indexOf(c); if (i >= 0) { have.splice(i, 1); return false; } return true; });
          missing.sort((a, b) => byId.get(b).cost - byId.get(a).cost);
          for (const c of missing) {
            const p = buyPlan(G, h, c);
            if (p && p.ok && h.gold >= p.cost && h.items.filter(Boolean).length < 6) { cmd(G, h, { c: 'buy', item: c }); bought = true; break; }
          }
        }
      }
      if (!bought) break;
    }
    // Potions early.
    const pot = h.items.indexOf('garrafada');
    const charges = pot >= 0 && h.charges ? h.charges[pot] : 0;
    if (G.t < 600 && charges < 2 && h.gold >= 50 && h.items.filter(Boolean).length < 6) cmd(G, h, { c: 'buy', item: 'garrafada' });
  }

  // ------------------------------------------------------------ ability helpers
  function abilityInfo(h, s) {
    const ab = h.def.abilities[s];
    const rank = h.ranks[s] || 1;
    const effs = ab.effects || [];
    const harm = JSON.stringify(effs).match(/"type":"(damage|stun|root|slow|silence|knockback|pull|mark|antiheal)"/);
    const help = JSON.stringify(effs).match(/"type":"(heal|shield|buff)"/);
    const mobility = effs.some((e) => e.type === 'dash' || e.type === 'blink');
    let reach = rv(ab.range, rank) || 0;
    for (const e of effs) {
      if (e.type === 'projectile') reach = Math.max(reach * 0, rv(e.range, rank) || reach);
      if (e.type === 'cone') reach = rv(e.range, rank) || reach;
      if (e.type === 'circle' && ab.target === 'self') reach = rv(e.radius, rank) || reach;
      if (e.type === 'zone' && ab.target === 'self') reach = rv(e.radius, rank) || reach;
      if (e.type === 'circle' && ab.target !== 'self') reach = (rv(ab.range, rank) || 0) + (rv(e.radius, rank) || 0) * 0.5;
    }
    const proj = effs.find((e) => e.type === 'projectile');
    const delay = effs.find((e) => e.type === 'circle' && e.delay);
    return { ab, harm: !!harm, help: !!help, mobility, reach: reach || 300, speed: proj ? rv(proj.speed, rank) : 0, delay: delay ? rv(delay.delay, rank) : 0, mode: ab.target || 'skillshot' };
  }

  function ready(G, h, s) {
    const ab = h.def.abilities[s];
    if (!h.ranks[s] || h.cds[s] > 0) return false;
    const cost = rv(ab.mana, h.ranks[s]) || 0;
    return h.maxMana <= 0 || h.mana >= cost;
  }

  function predict(G, h, u, info) {
    const vx = (u.x - u.px) * HZ, vy = (u.y - u.py) * HZ;
    let t = info.delay || 0;
    if (info.speed) t += d2(h, u) / info.speed;
    const err = [0, 0.45, 0.2, 0.05][h.diff || 2];
    t *= 1 - err * Math.random();
    return { x: u.x + vx * t, y: u.y + vy * t };
  }

  function castAt(G, h, s, u, info) {
    const p = info.mode === 'self' ? { x: h.x, y: h.y } : predict(G, h, u, info);
    cmd(G, h, { c: 'cast', s, x: p.x, y: p.y, id: u.id });
    h.ai.lastCast = G.t;
  }

  // Offensive abilities at an enemy hero. Returns true if something was cast.
  function useCombo(G, h, tgt, allIn) {
    const dist = d2(h, tgt) - tgt.r;
    const order = allIn ? [3, 2, 0, 1] : [0, 2, 1];
    for (const s of order) {
      if (!ready(G, h, s)) continue;
      const info = abilityInfo(h, s);
      if (!info.harm) continue;
      if (s === 3 && !allIn) continue;
      if (info.mobility && !allIn) continue;
      const reach = info.reach + (info.mode === 'self' ? 0 : 20);
      if (dist > reach) continue;
      castAt(G, h, s, tgt, info);
      return true;
    }
    return false;
  }

  function useSupport(G, h, allies) {
    for (const s of [1, 2, 0, 3]) {
      if (!ready(G, h, s)) continue;
      const info = abilityInfo(h, s);
      if (!info.help || info.harm) continue;
      const hurt = allies.filter((a) => a.hp < a.maxHp * 0.6 && d2(a, h) < Math.max(info.reach, 300) + 50).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
      if (hurt) {
        const tgt = info.mode === 'self' ? h : hurt;
        if (info.mode === 'self' && d2(hurt, h) > Math.max(info.reach, 250)) continue;
        cmd(G, h, { c: 'cast', s, x: tgt.x, y: tgt.y, id: tgt.id });
        return true;
      }
    }
    return false;
  }

  // Shields and buffs on yourself during a fight.
  function useSelf(G, h, hpR) {
    for (const s of [1, 2, 0, 3]) {
      if (!ready(G, h, s)) continue;
      const info = abilityInfo(h, s);
      if (!info.help || info.harm || info.mobility) continue;
      if (info.mode !== 'self' && info.mode !== 'unit') continue;
      const t = JSON.stringify(info.ab.effects);
      const defensive = /"type":"(shield|heal)"/.test(t);
      if (defensive && hpR > 0.75) continue;
      if (s === 3 && hpR > 0.5) continue;
      cmd(G, h, { c: 'cast', s, x: h.x, y: h.y, id: h.id });
      h.ai.lastCast = G.t;
      return true;
    }
    return false;
  }
  // Close the gap on a target with a dash or blink.
  function engage(G, h, tgt) {
    if (d2(h, tgt) - tgt.r - h.r <= h.range + 60) return false;
    for (const s of [2, 1, 0]) {
      if (!ready(G, h, s)) continue;
      const info = abilityInfo(h, s);
      if (!info.mobility) continue;
      const reach = Math.max(info.reach, 250);
      if (d2(h, tgt) > reach + h.range) continue;
      cmd(G, h, { c: 'cast', s, x: tgt.x, y: tgt.y, id: tgt.id });
      h.ai.lastCast = G.t;
      return true;
    }
    return false;
  }

  function useEscape(G, h, toward) {
    for (const s of [2, 1, 0, 3]) {
      if (!ready(G, h, s)) continue;
      const info = abilityInfo(h, s);
      if (!info.mobility) continue;
      cmd(G, h, { c: 'cast', s, x: toward.x, y: toward.y });
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------ player spells and wards
  function spellReady(h, id) { const k = h.spells ? h.spells.indexOf(id) : -1; return k >= 0 && !(h.spellCd[k] > 0) ? k : -1; }
  function useSpell(G, h, id, x, y, uid) {
    const k = spellReady(h, id);
    if (k < 0) return false;
    cmd(G, h, { c: 'spell', k, x, y, id: uid || 0 });
    return true;
  }
  // Defensive spells when about to die.
  function saveMe(G, h, hpR, enemies, fountain) {
    if (hpR > 0.4 || !enemies.length) return false;
    // Active items (not potions) first.
    for (let i = 0; i < 6; i++) {
      const it = h.items[i] && byId.get(h.items[i]);
      if (!it || !it.use || it.stack || (h.useCds && h.useCds[it.id] > G.t)) continue;
      cmd(G, h, { c: 'use', slot: i });
      return true;
    }
    if (hpR > 0.28) return false;
    if (useSpell(G, h, 'couro', h.x, h.y) || useSpell(G, h, 'folego', h.x, h.y)) return true;
    const chaser = enemies.find((e) => d2(e, h) < 420);
    if (chaser && hpR < 0.18 && (h.diff || 2) >= 2) {
      if (useSpell(G, h, 'disparada', h.x, h.y)) return true;
      if (useSpell(G, h, 'pulo', fountain.x, fountain.y)) return true;
    }
    return false;
  }
  // Offensive spells on a target we are going for.
  function finishOff(G, h, tgt) {
    const burn = 60 + 25 * h.level;
    if (d2(h, tgt) < 620 && tgt.hp < burn + h.ad * 2 + h.ap && useSpell(G, h, 'ticao', tgt.x, tgt.y, tgt.id)) return true;
    const gap = d2(h, tgt) - tgt.r - h.r - h.range;
    if ((h.diff || 2) >= 2 && gap > 80 && gap < 400 && tgt.hp < h.ad * 3 + h.ap && useSpell(G, h, 'pulo', tgt.x, tgt.y)) return true;
    if (gap > 150 && tgt.hp < tgt.maxHp * 0.35 && useSpell(G, h, 'disparada', h.x, h.y)) return true;
    return false;
  }
  // Smite a monster that is about to die (buffs and the boss first).
  function smite(G, h) {
    const k = spellReady(h, 'facao');
    if (k < 0) return false;
    const dmg = 450 + 25 * h.level;
    for (const m of G.ents) {
      if (m.kind !== 'neutral' || m.dead || d2(m, h) > 520) continue;
      if (m.hp <= dmg && (m.nk !== 'small' || m.hp > dmg * 0.5)) { cmd(G, h, { c: 'spell', k, x: m.x, y: m.y, id: m.id }); return true; }
    }
    return false;
  }
  // Drop a ward in a nearby brush that our team cannot see yet.
  function placeWard(G, h) {
    if (!(h.wardCh > 0) || G.t < 75) return false;
    const a = h.ai;
    if (G.t - (a.lastWard || -99) < (h.def.role === 'suporte' || h.jungle ? 20 : 45)) return false;
    if (!G.aiBrush) G.aiBrush = G.map.brush.map((p) => ({ x: p.reduce((s, q) => s + q[0], 0) / p.length, y: p.reduce((s, q) => s + q[1], 0) / p.length }));
    const wards = G.ents.filter((e) => e.kind === 'ward' && e.team === h.team && !e.dead);
    const spot = G.aiBrush.filter((b) => d2(b, h) < 650 && !wards.some((w) => d2(w, b) < 900)).sort((x, y) => d2(x, h) - d2(y, h))[0];
    if (!spot) return false;
    cmd(G, h, { c: 'ward', x: spot.x, y: spot.y });
    a.lastWard = G.t;
    return true;
  }

  // ------------------------------------------------------------ world queries
  function laneFront(G, h, lane) {
    // Most advanced allied minion on this lane, measured as progress along the lane.
    const wp = G.map.lanes[lane];
    const path = h.team === 0 ? wp : [...wp].reverse();
    let best = null, bp = -1;
    for (const m of G.ents) {
      if (m.kind !== 'minion' || m.team !== h.team || m.dead || m.lane !== lane) continue;
      const p = progress(path, m);
      if (p > bp) { bp = p; best = m; }
    }
    return { m: best, path };
  }
  function progress(path, u) {
    let best = Infinity, acc = 0, out = 0;
    for (let i = 0; i + 1 < path.length; i++) {
      const [ax, ay] = path[i], [bx, by] = path[i + 1], ex = bx - ax, ey = by - ay, L = Math.hypot(ex, ey);
      let t = ((u.x - ax) * ex + (u.y - ay) * ey) / (L * L); t = Math.max(0, Math.min(1, t));
      const d = Math.hypot(u.x - ax - ex * t, u.y - ay - ey * t);
      if (d < best) { best = d; out = acc + t * L; }
      acc += L;
    }
    return out;
  }
  function pointAt(path, dist) {
    let acc = 0;
    for (let i = 0; i + 1 < path.length; i++) {
      const [ax, ay] = path[i], [bx, by] = path[i + 1], L = Math.hypot(bx - ax, by - ay);
      if (acc + L >= dist) { const t = (dist - acc) / L; return { x: ax + (bx - ax) * t, y: ay + (by - ay) * t }; }
      acc += L;
    }
    const e = path[path.length - 1]; return { x: e[0], y: e[1] };
  }
  function outerTower(G, h, lane) {
    const ts = G.ents.filter((t) => t.kind === 'tower' && t.team === h.team && !t.dead && (t.lane === lane || t.lane === 'base'));
    if (!ts.length) return null;
    const wp = G.map.lanes[lane], path = h.team === 0 ? wp : [...wp].reverse();
    return ts.sort((a, b) => progress(path, b) - progress(path, a))[0];
  }
  // HP a minion will have after tLand seconds, counting minion/tower hits already on the way.
  function predictHp(G, m, tLand) {
    let hp = m.hp;
    const per = (u) => (u.kind === 'tower' ? m.maxHp * (m.type === 2 ? 0.14 : 0.36) + 10 : (u.ad || 0) * 100 / (100 + (m.armor || 0)));
    for (const p of G.projs) {
      if (p.homing !== m.id) continue;
      const c = G.byId.get(p.caster);
      if (!c || c.kind === 'hero') continue;
      if (Math.hypot(p.x - m.x, p.y - m.y) / (p.speed || 1100) < tLand) hp -= per(c);
    }
    for (const u of G.ents) {
      if (u.dead || u.team === m.team || (u.kind !== 'minion' && u.kind !== 'tower')) continue;
      const winding = u.wind > 0 && u.windT === m.id;
      if (!winding && (u.target !== m.id || Math.hypot(u.x - m.x, u.y - m.y) - u.r - m.r > (u.range || 0) + 20)) continue;
      const as = u.as || 1, ranged = u.kind === 'tower' || u.type !== 0;
      const travel = ranged ? Math.hypot(u.x - m.x, u.y - m.y) / (u.kind === 'tower' ? 1300 : 1100) : 0;
      const first = (u.wind > 0 ? u.wind : Math.max(0, u.atkCd || 0) + (u.kind === 'tower' ? 0 : Math.min(0.32, 0.27 / as))) + travel;
      if (first < tLand) hp -= per(u) * (1 + Math.floor((tLand - first) * as));
    }
    return hp;
  }
  function landTime(G, h, m) {
    const wait = h.wind > 0 ? h.wind + 0.05 : Math.max(0, h.atkCd || 0);
    const d = Math.max(0, Math.hypot(h.x - m.x, h.y - m.y) - h.r - m.r);
    const walk = Math.max(0, d - h.range) / Math.max(1, h.ms);
    const travel = h.def.melee ? 0 : Math.min(d, h.range) / ((h.def.base && h.def.base.projSpeed) || 1700);
    return wait + walk + Math.min(0.32, 0.27 / (h.as || 1)) + travel;
  }
  function enemyTowerCovering(G, h, x, y) {
    for (const t of G.ents) if (t.kind === 'tower' && t.team !== h.team && !t.dead && Math.hypot(t.x - x, t.y - y) < t.range + h.r + 30) return t;
    return null;
  }

  // Mid/late game: the team groups on one lane, the one whose next enemy tower is weakest.
  const GROUP_AT = 780;
  function groupLane(G, team) {
    G.aiGroup = G.aiGroup || {};
    const cur = G.aiGroup[team];
    if (cur && G.t < cur.until) return cur.lane;
    let best = 'mid', bv = Infinity;
    for (const lane of Object.keys(G.map.lanes)) {
      const ts = G.ents.filter((t) => t.kind === 'tower' && t.team !== team && !t.dead && t.lane === lane).sort((a, b) => a.tier - b.tier);
      // A lane with no towers left leads straight to the base.
      const v = ts.length ? ts[0].tier * 10 + ts[0].hp / ts[0].maxHp * 5 : 0;
      if (v < bv - 0.01 || (Math.abs(v - bv) < 0.01 && lane === 'mid')) { bv = v; best = lane; }
    }
    G.aiGroup[team] = { lane: best, until: G.t + 25 };
    return best;
  }

  // The team goes for the Mapinguari when it is up and the team has the numbers.
  function objective(G, team) {
    G.aiObj = G.aiObj || {};
    const cur = G.aiObj[team];
    const bossCamp = G.camps.find((c) => c.def.kind === 'boss' && c.mobs.some((id) => { const m = G.byId.get(id); return m && !m.dead; }));
    if (!bossCamp) { G.aiObj[team] = null; return null; }
    if (cur && G.t < cur.until) return bossCamp;
    if (cur && G.t >= cur.until) { G.aiObj[team] = { until: 0, cool: G.t + 60 }; return null; }
    if (G.aiObj[team] && G.t < (G.aiObj[team].cool || 0)) return null;
    if (G.t < 600) return null;
    const mine = G.ents.filter((u) => u.kind === 'hero' && u.team === team && !u.dead && u.hp > u.maxHp * 0.55);
    const theirs = G.ents.filter((u) => u.kind === 'hero' && u.team !== team && !u.dead);
    if (mine.length >= 4 && (theirs.length <= 3 || (G.t > GROUP_AT && mine.length >= theirs.length))) {
      G.aiObj[team] = { until: G.t + 45 };
      return bossCamp;
    }
    return null;
  }

  // Step out of the way of an enemy skillshot heading at us.
  function dodge(G, h, a) {
    const skill = [0, 0, 0.35, 0.7][h.diff || 2];
    if (!skill) return false;
    a.dodged = a.dodged || new Map();
    for (const p of G.projs) {
      if (p.homing || p.team === h.team || p.help || p.style !== 'ability') continue;
      const sp = Math.hypot(p.vx, p.vy) || 1, ux = p.vx / sp, uy = p.vy / sp;
      const rx = h.x - p.x, ry = h.y - p.y, along = rx * ux + ry * uy;
      if (along < 0 || along > Math.min(p.left, 900)) continue;
      const side = rx * uy - ry * ux, perp = Math.abs(side);
      if (perp > p.width / 2 + h.r + 15) continue;
      if (!a.dodged.has(p.id)) a.dodged.set(p.id, Math.random() < skill);
      if (!a.dodged.get(p.id)) continue;
      const sgn = side >= 0 ? 1 : -1, need = p.width / 2 + h.r + 40 - perp;
      moveTo(G, h, h.x - uy * sgn * (need + 40), h.y + ux * sgn * (need + 40));
      a.br = 'dodge';
      if (a.dodged.size > 60) a.dodged.clear();
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------ main
  return function think(G, h) {
    if (!h.ai) {
      h.ai = { maxOrder: [0, 1, 2], camp: 0, nextBuyCheck: 0 };
      const E = h.def.abilities;
      // Max the main damage ability first.
      const dmg = (s) => { const t = JSON.stringify(E[s].effects); return /"damage"/.test(t) ? 1 : 0; };
      h.ai.maxOrder = [0, 1, 2].sort((a, b) => dmg(b) - dmg(a));
      assignLanes(G, h.team);
    }
    const a = h.ai;
    levelUp(G, h);
    if (inShop(G, h) && G.t >= (a.nextBuyCheck || 0)) { shop(G, h); a.nextBuyCheck = G.t + 1; }
    if (h.dead) return;
    // Slower reactions on easy.
    if (h.diff === 1 && Math.random() < 0.35) return;
    const team = h.team;
    const base = G.map.bases.find((b) => b.team === team);
    const fountain = base.fountain;
    const hpR = h.hp / h.maxHp;
    const enemies = [], allies = [];
    for (const u of G.ents) {
      if (u.kind !== 'hero' || u.dead) continue;
      if (u.team === team) { if (d2(u, h) < 1100) allies.push(u); }
      else if (visible(u, team) && d2(u, h) < 1300) enemies.push(u);
    }
    // Potion.
    const pot = h.items.indexOf('garrafada');
    if (pot >= 0 && hpR < 0.5 && !(h.useCds && h.useCds.garrafada > G.t)) cmd(G, h, { c: 'use', slot: pot });

    if (saveMe(G, h, hpR, enemies, fountain)) return;
    if (h.jungle && smite(G, h)) return;
    if (!enemies.length && !h.recallUntil) placeWard(G, h);

    a.br = 'recalling';
    if (h.recallUntil) { if (enemies.some((e) => d2(e, h) < 700)) cmd(G, h, { c: 'stop' }); else return; }

    // Going home to heal or shop.
    if (a.home) {
      a.br = 'home';
      if (inShop(G, h) && hpR > 0.95 && h.mana > h.maxMana * 0.8) a.home = false;
      else {
        // Only start the recall when nothing has hit us for a moment; otherwise keep walking home.
        if (!enemies.some((e) => d2(e, h) < 900) && !h.recallUntil && d2(h, fountain) > 900 && G.t - (h.hurtT || -99) > 2.5) { cmd(G, h, { c: 'recall' }); return; }
        moveTo(G, h, fountain.x, fountain.y);
        return;
      }
    }
    const nextItem = buildOf(h).find((id) => !h.items.includes(id));
    const plan = nextItem ? buyPlan(G, h, nextItem) : null;
    const rich = !inShop(G, h) && ((plan && h.gold >= plan.cost + 100) || h.gold >= 1300);
    const lowMana = h.maxMana > 0 && h.mana < h.maxMana * 0.15;
    if (hpR < 0.28 || (hpR < 0.45 && enemies.length > allies.length) || ((rich || lowMana) && !enemies.length && hpR < 0.8) || (rich && h.gold > 2400 && !enemies.length)) {
      a.home = true; a.br = 'retreat';
      if (enemies.length) {
        // Run toward the fountain, using mobility if chased.
        const chaser = enemies.find((e) => d2(e, h) < 500);
        if (chaser && useEscape(G, h, fountain)) return;
        if (chaser && (h.def.role === 'tanque' || h.def.role === 'suporte')) { for (const s of [0, 1, 2]) if (ready(G, h, s) && abilityInfo(h, s).harm && d2(chaser, h) < abilityInfo(h, s).reach) { castAt(G, h, s, chaser, abilityInfo(h, s)); break; } }
      }
      moveTo(G, h, fountain.x, fountain.y);
      return;
    }

    // ---- Dodge skillshots coming our way (better bots dodge more).
    if (dodge(G, h, a)) return;

    // ---- Fighting heroes.
    if (enemies.length) {
      const power = (list) => list.reduce((s, u) => s + (u.hp + u.shields.reduce((x, y) => x + y.v, 0)) * (1 + u.level * 0.12) * (u.ad / 60 + u.ap / 120 + 0.6), 0);
      const mine = power(allies) * (h.diff === 3 ? 1.05 : 1), theirs = power(enemies);
      const tgt = enemies.slice().sort((x, y) => (x.hp / x.maxHp + d2(x, h) / 2500) - (y.hp / y.maxHp + d2(y, h) / 2500))[0];
      const tower = enemyTowerCovering(G, h, tgt.x, tgt.y);
      const allyMinionsAtTower = tower && G.ents.some((m) => m.kind === 'minion' && m.team === team && !m.dead && d2(m, tower) < tower.range);
      const killable = tgt.hp < tgt.maxHp * 0.3 || tgt.hp < h.ad * 4 + h.ap * 2;
      // Early on, bots farm and trade carefully instead of brawling from level 1.
      const early = G.t < 300 ? (h.diff === 3 ? 1.12 : h.diff === 1 ? 1.45 : 1.3) : G.t < 480 ? 1.1 : 1;
      const favorable = mine > theirs * 1.15 * early || (killable && mine > theirs * 0.7 * early);
      const safe = !tower || (allyMinionsAtTower && tower.target !== h.id && killable) || (killable && hpR > 0.6 && mine > theirs * 1.6);
      if (h.def.role === 'suporte' && useSupport(G, h, allies)) return;
      if (favorable && safe) {
        a.br = 'allin';
        if (finishOff(G, h, tgt)) return;
        if (useCombo(G, h, tgt, true)) return;
        if ((killable || mine > theirs * 1.4) && engage(G, h, tgt)) return;
        if (useSelf(G, h, hpR)) return;
        attack(G, h, tgt);
        return;
      }
      if (hpR < 0.6 && useSelf(G, h, hpR)) return;
      // Poke when it's cheap.
      a.br = 'poke';
      if (G.t - (a.lastCast || 0) > (early > 1 ? 4.5 : 2.5) && h.mana > h.maxMana * (early > 1 ? 0.6 : 0.45) && !tower && useCombo(G, h, tgt, false)) return;
      a.br = 'trade';
      // Trade back if they walk into our range while we're healthy.
      if (hpR > 0.55 && d2(h, tgt) - tgt.r - h.r <= h.range && !tower && mine > theirs * 0.8 * early) { attack(G, h, tgt); return; }
      // Step back only when someone can actually hit us and the fight is bad.
      const danger = enemies.find((e) => d2(e, h) < e.range + e.r + h.r + 90 && (e.target === h.id || e.hp > h.hp));
      a.br = 'fightpass';
      if (danger && !favorable) {
        a.br = 'kite';
        const dx = h.x - danger.x, dy = h.y - danger.y, dd = Math.hypot(dx, dy) || 1;
        const fx = (fountain.x - h.x) / Math.max(1, d2(h, fountain)), fy = (fountain.y - h.y) / Math.max(1, d2(h, fountain));
        moveTo(G, h, h.x + (dx / dd) * 160 + fx * 160, h.y + (dy / dd) * 160 + fy * 160);
        return;
      }
    }

    // ---- Team objective: the Mapinguari.
    const boss = objective(G, team);
    if (boss) {
      a.br = 'boss';
      const mobs = boss.mobs.map((id) => G.byId.get(id)).filter((m) => m && !m.dead);
      const m = mobs[0];
      if (m) {
        if (d2(h, m) < 800) { if (ready(G, h, 0) && h.mana > h.maxMana * 0.4) { const info = abilityInfo(h, 0); if (info.harm && d2(h, m) < info.reach) { castAt(G, h, 0, m, info); return; } } attack(G, h, m); return; }
        moveTo(G, h, m.x, m.y);
        return;
      }
    }

    // ---- Jungler ganks a lane when an enemy is weak or overextended.
    if (h.jungle && G.t > 150 && hpR > 0.6 && h.level >= 3) {
      if (!a.gank || G.t > a.gank.until || !G.byId.get(a.gank.id) || G.byId.get(a.gank.id).dead || !visible(G.byId.get(a.gank.id), team)) {
        a.gank = null;
        const ours = (u) => d2(u, fountain) < d2(u, G.map.bases.find((b) => b.team !== team).fountain);
        const prey = G.ents.filter((u) => u.kind === 'hero' && u.team !== team && !u.dead && visible(u, team) && d2(u, h) < 3200 && !enemyTowerCovering(G, h, u.x, u.y) && (u.hp < u.maxHp * 0.55 || ours(u)))
          .sort((x, y) => d2(x, h) - d2(y, h))[0];
        if (prey && G.t > (a.nextGank || 0)) { a.gank = { id: prey.id, until: G.t + 14 }; a.nextGank = G.t + 40; }
      }
      if (a.gank) { const u = G.byId.get(a.gank.id); a.br = 'gank'; moveTo(G, h, u.x, u.y); return; }
    }

    // ---- Jungle.
    const grouping = G.t > GROUP_AT;
    if (h.jungle && G.t > 40 && !grouping) {
      a.br = 'jungle';
      const camps = G.camps.filter((c) => c.mobs.some((id) => { const m = G.byId.get(id); return m && !m.dead; }));
      const mineSide = camps.filter((c) => Math.sign((c.def.y - c.def.x)) === (team === 0 ? 1 : -1) || c.def.kind === 'buff' && Math.abs(c.def.x - c.def.y) < 100);
      const choice = (mineSide.length ? mineSide : camps).filter((c) => c.def.kind !== 'boss' || (G.t > 900 && allies.length >= 3)).sort((x, y) => d2(h, x.def) - d2(h, y.def))[0];
      if (choice) {
        const mobs = choice.mobs.map((id) => G.byId.get(id)).filter((m) => m && !m.dead);
        const near = mobs.filter((m) => d2(m, h) < 700);
        if (near.length) {
          const t = near.sort((x, y) => y.maxHp - x.maxHp)[0];
          if (ready(G, h, 0) && h.mana > h.maxMana * 0.35) { const info = abilityInfo(h, 0); if (info.harm && d2(h, t) < info.reach) { castAt(G, h, 0, t, info); return; } }
          attack(G, h, t);
          return;
        }
        moveTo(G, h, choice.def.x, choice.def.y);
        return;
      }
    }

    // ---- Laning.
    const lane = grouping ? groupLane(G, team) : h.aiLane && h.aiLane !== 'jungle' ? h.aiLane : 'mid';
    const { m: front, path } = laneFront(G, h, lane);
    const enemyMinions = G.ents.filter((m) => m.kind === 'minion' && m.team !== team && !m.dead && visible(m, team) && d2(m, h) < 900);
    // Last hit or push.
    if (enemyMinions.length && front) {
      const towerOK = (m) => {
        const t = enemyTowerCovering(G, h, m.x, m.y);
        if (!t) return true;
        const tt = t.target && G.byId.get(t.target);
        return hpR > 0.45 && t.target !== h.id && tt && tt.kind === 'minion';
      };
      const factor = [0, 1.35, 1.05, 1.0][h.diff || 2];
      const dmgTo = (m) => h.ad * 100 / (100 + (m.armor || 0));
      const cands = enemyMinions.filter(towerOK);
      a.br = 'lh';
      // Commit to the last hit when the minion will be in kill range by the time the hit lands.
      let lh = null, lhHp = Infinity;
      for (const m of cands) {
        if (d2(m, h) > h.range + h.r + m.r + 260) continue;
        const tl = landTime(G, h, m), ph = predictHp(G, m, tl);
        const killNow = m.hp <= dmgTo(m) * factor;
        if (((ph > 0 && ph <= dmgTo(m) * factor) || killNow) && Math.max(ph, 0) < lhHp) { lh = m; lhHp = Math.max(ph, 0); }
        m._ph = predictHp(G, m, tl + 1 / (h.as || 1));
      }
      if (lh) { attack(G, h, lh); return; }
      a.br = 'farm';
      // Clear waves with abilities when the mana allows.
      if (h.mana > h.maxMana * 0.6 && G.t - (a.lastCast || 0) > 3) {
        for (const s of [0, 2]) {
          if (!ready(G, h, s)) continue;
          const info = abilityInfo(h, s);
          if (!info.harm || info.mobility) continue;
          const group = cands.filter((m) => d2(m, h) < info.reach);
          if (group.length >= 3) { castAt(G, h, s, group[0], info); return; }
        }
      }
      const soon = cands.filter((m) => m.hp <= dmgTo(m) * 2.4 || (m._ph !== undefined && m._ph <= dmgTo(m) * 1.5)).sort((x, y) => x.hp - y.hp)[0];
      if (soon) {
        // Stand in range of the minion that is about to die and wait for the last hit.
        const cur = h.target && G.byId.get(h.target);
        if (cur && cur.kind === 'minion' && cur.id !== soon.id && cur.hp > dmgTo(cur) * factor) cmd(G, h, { c: 'stop' });
        const d = d2(h, soon) - h.r - soon.r;
        if (d > h.range * 0.9) {
          const k = Math.max(0, d - h.range * 0.7) / Math.max(1, d2(h, soon));
          moveTo(G, h, h.x + (soon.x - h.x) * k, h.y + (soon.y - h.y) * k);
        }
        return;
      }
      // Our wave is tanking the tower: hit the tower instead of pushing minions.
      const st = G.ents.find((t) => (t.kind === 'tower' || t.kind === 'core') && t.team !== team && !t.dead && t.open && d2(t, h) < h.range + t.r + h.r + 60);
      if (st && st.target !== h.id && G.ents.some((m) => m.kind === 'minion' && m.team === team && !m.dead && d2(m, st) < st.range)) { attack(G, h, st); return; }
      if (h.def.role !== 'suporte') {
        const push = cands.filter((m) => d2(m, h) < h.range + 450).sort((x, y) => y.hp - x.hp)[0];
        if (push) { attack(G, h, push); return; }
      }
    }
    a.br = 'tower';
    // Hit the enemy tower when our minions tank it.
    const etower = G.ents.find((t) => (t.kind === 'tower' || t.kind === 'core') && t.team !== team && !t.dead && t.open && d2(t, h) < 1000);
    if (etower) {
      const tanks = G.ents.filter((m) => m.kind === 'minion' && m.team === team && !m.dead && d2(m, etower) < etower.range);
      if (tanks.length >= 1 && etower.target !== h.id) { attack(G, h, etower); return; }
      if (etower.target === h.id) { moveTo(G, h, h.x + (h.x - etower.x) * 0.6, h.y + (h.y - etower.y) * 0.6); return; }
    }
    a.br = 'spot';
    // Stand behind the wave, or at our outer tower.
    let spot;
    if (front && G.t > 25) {
      const p = progress(path, front);
      spot = pointAt(path, Math.max(0, p - (h.def.melee ? 120 : 260)));
    } else {
      const t = outerTower(G, h, lane);
      if (t) {
        const p = progress(path, t);
        spot = pointAt(path, p + 200);
      } else spot = pointAt(path, 600);
    }
    if (enemyTowerCovering(G, h, spot.x, spot.y) && !(front && d2(front, spot) < 500)) {
      const p = progress(path, spot);
      spot = pointAt(path, Math.max(0, p - 500));
    }
    moveTo(G, h, spot.x + (h.id % 3 - 1) * 40, spot.y + ((h.id >> 1) % 3 - 1) * 40);
  };
}
