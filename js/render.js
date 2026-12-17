// Brasa: world rendering. Art comes from art.js; a plain fallback keeps the game playable without it.
import { SCALE } from './sim.js';

export const TEAM = ['#3aa0ff', '#ff4d6d', '#e8c26b'];

// ---------------------------------------------------------------- fallback art
const FB = {
  TEAM_COLORS: TEAM,
  renderTerrain(ctx, M) {
    ctx.fillStyle = '#3f6b35'; ctx.fillRect(0, 0, M.size, M.size);
    if (M.river) { ctx.fillStyle = '#3b9bb0'; poly(ctx, M.river); ctx.fill(); }
    ctx.strokeStyle = '#a8643f'; ctx.lineWidth = 60; ctx.lineCap = ctx.lineJoin = 'round';
    for (const k in M.lanes) { ctx.beginPath(); M.lanes[k].forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke(); }
    ctx.fillStyle = '#1d3a1e'; for (const w of M.walls) { poly(ctx, w); ctx.fill(); }
    ctx.fillStyle = 'rgba(120,170,70,.5)'; for (const b of M.brush || []) { poly(ctx, b); ctx.fill(); }
  },
  renderMinimap(ctx, M, size) { ctx.save(); ctx.scale(size / M.size, size / M.size); FB.renderTerrain(ctx, M); ctx.restore(); },
  drawHero(ctx, e, def, t) {
    ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.beginPath(); ctx.ellipse(e.x + 4, e.y + 6, e.r, e.r * 0.7, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = e.me ? '#ffd76b' : TEAM[e.team]; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(e.x, e.y, e.r + 4, 0, 7); ctx.stroke();
    ctx.fillStyle = (def && def.colors.main) || '#ccc'; ctx.beginPath(); ctx.arc(e.x, e.y, e.r, 0, 7); ctx.fill();
    ctx.fillStyle = (def && def.colors.accent) || '#333'; ctx.beginPath(); ctx.arc(e.x + Math.cos(e.face) * e.r * 0.6, e.y + Math.sin(e.face) * e.r * 0.6, e.r * 0.35, 0, 7); ctx.fill();
  },
  drawMinion(ctx, e) { ctx.fillStyle = TEAM[e.team]; ctx.beginPath(); ctx.arc(e.x, e.y, e.r, 0, 7); ctx.fill(); },
  drawTower(ctx, e) { ctx.fillStyle = '#777'; ctx.beginPath(); ctx.arc(e.x, e.y, e.r, 0, 7); ctx.fill(); ctx.fillStyle = TEAM[e.team]; ctx.beginPath(); ctx.arc(e.x, e.y, e.r * 0.45, 0, 7); ctx.fill(); },
  drawCore(ctx, e, t) { ctx.fillStyle = TEAM[e.team]; ctx.beginPath(); ctx.arc(e.x, e.y, e.r * (0.9 + 0.05 * Math.sin(t * 3)), 0, 7); ctx.fill(); },
  drawNeutral(ctx, e) { ctx.fillStyle = e.nk === 'boss' ? '#8c3bd1' : e.nk === 'buff' ? '#e8862c' : '#b0985a'; ctx.beginPath(); ctx.arc(e.x, e.y, e.r, 0, 7); ctx.fill(); },
  drawProjectile(ctx, p) { ctx.fillStyle = p.color || TEAM[p.team] || '#fff'; ctx.beginPath(); ctx.arc(p.x, p.y, p.style === 'ability' ? 12 : 7, 0, 7); ctx.fill(); },
  drawZone(ctx, z) { ctx.fillStyle = (z.color || TEAM[z.team]) + '44'; ctx.beginPath(); ctx.arc(z.x, z.y, z.radius, 0, 7); ctx.fill(); },
  drawBar(ctx, e, o) {
    const w = o.w, x = e.x - w / 2, y = e.y - o.y;
    ctx.fillStyle = '#111'; ctx.fillRect(x - 1, y - 1, w + 2, 9);
    ctx.fillStyle = o.isMe ? '#7dd34a' : TEAM[o.team]; ctx.fillRect(x, y, (w * Math.max(0, o.hp)) / o.maxHp, 7);
  },
  heroPortrait(ctx, def, size) { ctx.fillStyle = def.colors.main; ctx.fillRect(0, 0, size, size); ctx.fillStyle = def.colors.accent; ctx.beginPath(); ctx.arc(size / 2, size / 2, size / 3, 0, 7); ctx.fill(); },
};
function poly(ctx, p) { ctx.beginPath(); p.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); }

export let ART = FB;
export const artReady = import('./art.js').then((m) => { ART = { ...FB, ...m }; return true; }).catch((e) => { console.warn('art.js indisponível, usando visual simples', e); return false; });

// ---------------------------------------------------------------- renderer
export class Renderer {
  constructor(canvas, MAPraw) {
    this.c = canvas; this.ctx = canvas.getContext('2d');
    this.M = MAPraw; this.size = MAPraw.size * SCALE;
    this.fog = document.createElement('canvas'); this.fctx = this.fog.getContext('2d');
    this.vfx = []; this.texts = [];
    this.light = makeLight();
    this.terrain = null; this.mini = null;
    this.t = 0; this.shake = 0;
  }
  buildTerrain() {
    const raw = this.M.size;
    const q = Math.min(1.6, (window.innerWidth < 900 ? 1 : 1.6));
    const c = document.createElement('canvas');
    c.width = c.height = Math.round(raw * q);
    const g = c.getContext('2d');
    g.scale(q, q);
    try { ART.renderTerrain(g, this.M); } catch (e) { console.error(e); FB.renderTerrain(g, this.M); }
    this.terrain = c; this.tq = q;
    const m = document.createElement('canvas'); m.width = m.height = 220;
    try { ART.renderMinimap(m.getContext('2d'), this.M, 220); } catch (e) { FB.renderMinimap(m.getContext('2d'), this.M, 220); }
    this.mini = m;
  }
  resize() {
    const dpr = Math.min(1.5, window.devicePixelRatio || 1);
    this.dpr = dpr;
    const w = window.innerWidth, h = window.innerHeight;
    this.W = w; this.H = h;
    this.c.width = Math.round(w * dpr); this.c.height = Math.round(h * dpr);
    this.c.style.width = w + 'px'; this.c.style.height = h + 'px';
    this.fog.width = Math.ceil(w / 4); this.fog.height = Math.ceil(h / 4);
  }
  baseZoom() { return Math.max(0.45, this.H / 1050); }
  toWorld(cam, sx, sy) { return { x: cam.x + (sx - this.W / 2) / cam.z, y: cam.y + (sy - this.H / 2) / cam.z }; }
  toScreen(cam, wx, wy) { return { x: (wx - cam.x) * cam.z + this.W / 2, y: (wy - cam.y) * cam.z + this.H / 2 }; }

  // Unit under the cursor (enemies first when asked).
  pick(V, cam, sx, sy, team, enemiesOnly) {
    const w = this.toWorld(cam, sx, sy);
    let best = null, bd = Infinity;
    for (const e of V.ents) {
      if (e.dead || e.hidden) continue;
      if (enemiesOnly && e.team === team) continue;
      if (e.team !== team && !(e.vis & (1 << team)) && e.kind !== 'tower' && e.kind !== 'core') continue;
      const d = Math.hypot(e.x - w.x, e.y - (w.y + (e.kind === 'hero' ? 12 : e.kind === 'ward' ? 22 : 0)));
      const pad = e.kind === 'hero' ? 26 : e.kind === 'ward' ? 22 : 14;
      if (d < e.r + pad && d < bd) { bd = d; best = e; }
    }
    return best;
  }

  // ---------------------------------------------------------- events -> visual effects
  event(f, V, me, team) {
    const now = this.t;
    const ent = (id) => V.ents.find((e) => e.id === id);
    switch (f.k) {
      case 'dmg': {
        const tgt = ent(f.id);
        if (!tgt) break;
        const mine = me && f.s === me.id, onMe = me && f.id === me.id;
        if (mine || onMe) {
          const col = onMe ? '#ff6161' : f.c === 1 ? '#c99bff' : f.c === 2 ? '#ffffff' : f.c === 3 ? '#ffcc33' : '#fff3d6';
          // Dealt: above the health bar, alternating sides. Taken: beside your hero, so your own bar stays readable.
          this.side = -(this.side || 1);
          if (onMe) this.text(tgt.x + 52 + Math.random() * 16, tgt.y - 6, '-' + f.v, col, f.v > tgt.maxHp * 0.08 ? 26 : 19, 0.8, 1);
          else this.text(tgt.x + this.side * (14 + Math.random() * 14), tgt.y - tgt.r - 84, (f.c === 3 ? f.v + '!' : String(f.v)), col, f.c === 3 ? 34 : f.v >= 120 ? 28 : 23);
        }
        this.vfx.push({ k: 'hit', x: tgt.x + (Math.random() - 0.5) * tgt.r, y: tgt.y + (Math.random() - 0.5) * tgt.r, t0: now, d: 0.25, c: f.c === 1 ? '#c99bff' : '#fff2c0' });
        // A short white flash on whoever got hit, and a little shake when it is you or your crit.
        if (f.v >= 8 && (tgt.kind === 'hero' || mine) && !this.vfx.some((v) => v.k === 'flash' && v.id === tgt.id && now - v.t0 < 0.07)) this.vfx.push({ k: 'flash', id: tgt.id, t0: now, d: 0.14 });
        if (onMe && f.v > tgt.maxHp * 0.07) this.shake = Math.max(this.shake, 0.16);
        if (mine && f.c === 3) this.shake = Math.max(this.shake, 0.1);
        break;
      }
      case 'heal': { const u = ent(f.id); if (u && me && (u.id === me.id || u.team === team)) this.text(u.x, u.y - u.r - 34, '+' + f.v, '#7dff8a', 20); break; }
      case 'gold': if (me && f.id === me.id) this.text(f.x, f.y - 40, '+' + f.v, '#ffd34d', 20, 1.1); break;
      case 'burst': this.vfx.push({ k: 'burst', x: f.x, y: f.y, r: f.r, c: f.c || TEAM[f.team], t0: now, d: 0.45, h: f.h }); break;
      case 'cone': this.vfx.push({ k: 'cone', x: f.x, y: f.y, a: f.a / 100, w: f.w / 100, r: f.r, c: f.c || TEAM[f.team], t0: now, d: 0.35 }); break;
      case 'blink': this.vfx.push({ k: 'puff', x: f.x, y: f.y, c: f.c, t0: now, d: 0.5 }, { k: 'puff', x: f.x2, y: f.y2, c: f.c, t0: now, d: 0.5 }); break;
      case 'phit': this.vfx.push({ k: 'burst', x: f.x, y: f.y, r: 70, c: f.c || '#fff', t0: now, d: 0.3 }); break;
      case 'lvl': { const u = ent(f.id); if (u) this.vfx.push({ k: 'lvl', id: f.id, t0: now, d: 1.2 }); if (u && me && u.id === me.id) this.text(u.x, u.y - 90, 'Nível ' + f.l + '!', '#ffe28a', 26, 1.6); break; }
      case 'die': this.vfx.push({ k: f.kd === 'tower' || f.kd === 'core' ? 'boom' : 'poof', x: f.x, y: f.y, c: TEAM[f.t] || '#ddd', t0: now, d: f.kd === 'core' ? 2.5 : f.kd === 'tower' ? 1.4 : 0.6 }); if (f.kd === 'tower' || f.kd === 'core') this.shake = 0.5; break;
      case 'kill': { const v = ent(f.v); if (v) this.vfx.push({ k: 'poof', x: v.x, y: v.y, c: '#fff', t0: now, d: 0.9, big: 1 }); break; }
      case 'shield': { const u = ent(f.id); if (u) this.vfx.push({ k: 'ring', id: f.id, c: '#9fe8ff', t0: now, d: 0.4 }); break; }
      case 'cast': { const u = ent(f.id); if (u) this.vfx.push({ k: 'cast', id: f.id, c: (u.def && u.def.colors.accent) || '#fff', t0: now, d: 0.35 }); break; }
      case 'recalled': this.vfx.push({ k: 'puff', x: f.x, y: f.y, c: '#9fd8ff', t0: now, d: 0.7 }); break;
      case 'spawn': { const u = ent(f.id); if (u) this.vfx.push({ k: 'ring', id: f.id, c: '#ffffff', t0: now, d: 0.6 }); break; }
      case 'cc': {
        const u = ent(f.id); if (!u) break;
        this.text(u.x, u.y - u.r - 100, f.c === 'stun' ? 'Atordoado!' : f.c === 'root' ? 'Preso!' : 'Silêncio!', f.c === 'stun' ? '#ffe066' : '#d9c2ff', me && u.id === me.id ? 24 : 18, 0.9);
        if (me && u.id === me.id && f.c === 'stun') this.shake = Math.max(this.shake, 0.22);
        break;
      }
      case 'nomana': if (me && f.id === me.id) this.text(me.x, me.y - 80, 'Sem mana', '#7fb2ff', 20, 0.8); break;
      case 'ping': if (f.team === team) this.vfx.push({ k: 'ping', x: f.x, y: f.y, t0: now, d: 2.2, p: f.p }); break;
      case 'camp': break;
      case 'ward': if (f.team === team) this.vfx.push({ k: 'puff', x: f.x, y: f.y, c: TEAM[f.team], t0: now, d: 0.5 }); break;
      case 'pop': { const u = ent(f.id); if (u) this.vfx.push({ k: 'burst', x: u.x, y: u.y, r: 90, c: f.c || '#ffb347', t0: now, d: 0.4 }); break; }
      case 'refund': { const u = ent(f.id); if (u) this.vfx.push({ k: 'ring', id: f.id, c: '#ffe08a', t0: now, d: 0.5 }); if (u && me && u.id === me.id) this.text(u.x, u.y - 90, 'Recarga!', '#ffe08a', 20, 0.9); break; }
    }
  }
  text(x, y, s, c, size, d, down) { this.texts.push({ x, y, s, c, size: size || 20, t0: this.t, d: d || 0.9, down: !!down }); if (this.texts.length > 80) this.texts.shift(); }

  // ---------------------------------------------------------- frame
  frame(V, cam, opts) {
    const { ctx } = this; const dpr = this.dpr, t = (this.t = opts.time);
    const me = opts.me, team = opts.team;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#0f1a12'; ctx.fillRect(0, 0, this.W, this.H);
    let sx = 0, sy = 0;
    if (this.shake > 0) { this.shake -= opts.dt; sx = (Math.random() - 0.5) * this.shake * 18; sy = (Math.random() - 0.5) * this.shake * 18; }
    const z = cam.z;
    const vw = this.W / z, vh = this.H / z, wx0 = cam.x - vw / 2 + sx / z, wy0 = cam.y - vh / 2 + sy / z;
    // Terrain.
    if (this.terrain) {
      const k = this.tq / SCALE;
      let a = wx0 * k, b = wy0 * k, w = vw * k, h = vh * k, dx = 0, dy = 0, dw = this.W, dh = this.H;
      const T = this.terrain.width;
      if (a < 0) { dx = (-a / w) * this.W; dw -= dx; w += a; a = 0; }
      if (b < 0) { dy = (-b / h) * this.H; dh -= dy; h += b; b = 0; }
      if (a + w > T) { const cut = a + w - T; dw -= (cut / w) * dw; w -= cut; }
      if (b + h > T) { const cut = b + h - T; dh -= (cut / h) * dh; h -= cut; }
      if (w > 0 && h > 0) ctx.drawImage(this.terrain, a, b, w, h, dx, dy, dw, dh);
    }
    ctx.setTransform(dpr * z, 0, 0, dpr * z, dpr * (-wx0 * z), dpr * (-wy0 * z));
    const inView = (x, y, pad) => x > wx0 - pad && x < wx0 + vw + pad && y > wy0 - pad && y < wy0 + vh + pad;
    const visible = (e) => e.team === team || e.kind === 'tower' || e.kind === 'core' || (e.vis & (1 << team));
    // Zones.
    // Zones keep the hero's colours, but get a team rim: red = enemy (get out), soft blue = ally (and a fainter fill).
    for (const zn of V.zones) {
      if (!inView(zn.x, zn.y, zn.radius)) continue;
      const ally = zn.team === team;
      ctx.globalAlpha = ally && !zn.delayed ? 0.45 : 1;
      safe(() => ART.drawZone(ctx, zn, t));
      ctx.globalAlpha = 1;
      ctx.strokeStyle = ally ? 'rgba(90,175,255,.5)' : 'rgba(255,60,80,.9)'; ctx.lineWidth = ally ? 3 : 5;
      ctx.beginPath(); ctx.arc(zn.x, zn.y, zn.radius, 0, 7); ctx.stroke();
    }
    // Hover/target rings and the move marker.
    if (opts.marker && t - opts.marker.t0 < 0.5) {
      const k = (t - opts.marker.t0) / 0.5;
      ctx.strokeStyle = opts.marker.atk ? 'rgba(255,90,90,' + (1 - k) + ')' : 'rgba(120,255,140,' + (1 - k) + ')';
      ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(opts.marker.x, opts.marker.y, 26 * (1 - k * 0.6), 0, 7); ctx.stroke();
    }
    if (opts.hover && !opts.hover.dead) {
      const e = opts.hover; ctx.strokeStyle = e.team === team ? 'rgba(140,220,255,.8)' : 'rgba(255,80,80,.9)'; ctx.lineWidth = 3;
      ctx.setLineDash([10, 8]); ctx.beginPath(); ctx.arc(e.x, e.y, e.r + 10, 0, 7); ctx.stroke(); ctx.setLineDash([]);
    }
    if (me && !me.dead && opts.showRange) { ctx.strokeStyle = 'rgba(255,255,255,.18)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(me.x, me.y, opts.showRange + me.r, 0, 7); ctx.stroke(); }
    if (opts.aim && me && !me.dead) this.drawAim(opts.aim, me);
    // Entities, sorted by y.
    const list = [];
    for (const e of V.ents) {
      if (e.hidden || (!visible(e))) continue;
      if (e.dead && e.kind !== 'tower' && e.kind !== 'core') continue;
      if (!inView(e.x, e.y, 200)) continue;
      list.push(e);
    }
    list.sort((a, b) => a.y - b.y);
    for (const e of list) {
      if (e.kind === 'tower') {
        if (e.dead) { drawRubble(ctx, e); continue; }
        e.showRange = opts.towerRange && me && Math.hypot(me.x - e.x, me.y - e.y) < 1000 && e.team !== team;
        safe(() => ART.drawTower(ctx, e, t));
        if (!e.open && e.team !== team) drawLock(ctx, e, t);
      } else if (e.kind === 'core') { if (e.dead) drawRubble(ctx, e); else { safe(() => ART.drawCore(ctx, e, t)); if (!e.open && e.team !== team) drawLock(ctx, e, t); } }
      else if (e.kind === 'minion') safe(() => ART.drawMinion(ctx, e, t));
      else if (e.kind === 'neutral') safe(() => ART.drawNeutral(ctx, e, t));
      else if (e.kind === 'ward') drawWard(ctx, e, t, team);
      else if (e.kind === 'hero') {
        e.me = me && e.id === me.id;
        const hv = { ...e, shield: e.shield > 0, recall: e.recall > 0 };
        // art.js draws the recall column itself.
        safe(() => ART.drawHero(ctx, hv, e.def, t));
        if (e.castAgo !== undefined && e.castAgo < 0.3) { ctx.strokeStyle = (e.def ? e.def.colors.accent : '#fff'); ctx.globalAlpha = 1 - e.castAgo / 0.3; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(e.x, e.y, e.r + 8 + e.castAgo * 80, 0, 7); ctx.stroke(); ctx.globalAlpha = 1; }
      }
    }
    // Status marks: a combo mark, burning, cut healing.
    for (const e of list) if (!e.dead && (e.marked || e.burning || e.antiheal || e.stun || e.root || e.silence)) drawStatus(ctx, e, t);
    // Projectiles.
    for (const p of V.projs) if (inView(p.x, p.y, 100)) safe(() => ART.drawProjectile(ctx, p, t));
    // Effects.
    this.drawVfx(V, t);
    // Bars.
    for (const e of list) {
      if (e.dead) continue;
      if (e.kind === 'hero') {
        safe(() => ART.drawBar(ctx, e, { w: 96, y: e.r + 52, hp: e.hp, maxHp: e.maxHp, mana: e.mana, maxMana: e.maxMana, shield: e.shield, team: e.team, isMe: e.me, level: e.level, name: e.name }));
      } else if (e.kind === 'minion' || e.kind === 'neutral') {
        const big = e.kind === 'neutral' && (e.nk === 'boss' || e.nk === 'buff');
        if (e.hp < e.maxHp || big) safe(() => ART.drawBar(ctx, e, { w: e.nk === 'boss' ? 170 : e.kind === 'neutral' ? Math.min(130, 40 + e.r * 1.2) : 44, y: e.r + 16, hp: e.hp, maxHp: e.maxHp, team: e.team, isMe: false, name: big ? e.campName : undefined }));
      } else if (e.kind === 'tower' || e.kind === 'core') {
        safe(() => ART.drawBar(ctx, e, { w: e.kind === 'core' ? 150 : 110, y: e.kind === 'core' ? e.r + 70 : 230, hp: e.hp, maxHp: e.maxHp, team: e.team, isMe: false }));
      }
    }
    // Floating texts.
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    this.texts = this.texts.filter((x) => t - x.t0 < x.d);
    for (const x of this.texts) {
      const k = (t - x.t0) / x.d;
      ctx.globalAlpha = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
      ctx.font = '800 ' + Math.round(x.size * (k < 0.12 ? 0.7 + k * 2.5 : 1)) + 'px Inter, system-ui, sans-serif';
      ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(0,0,0,.75)';
      const yy = x.down ? x.y + k * 30 : x.y - k * 46;
      ctx.strokeText(x.s, x.x, yy); ctx.fillStyle = x.c; ctx.fillText(x.s, x.x, yy);
    }
    ctx.globalAlpha = 1;
    // Fog of war.
    if (opts.fog) this.drawFog(V, cam, team, wx0, wy0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (me && me.dead) { ctx.fillStyle = 'rgba(20,20,30,.35)'; ctx.fillRect(0, 0, this.W, this.H); }
  }

  drawAim(a, me) {
    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 3;
    if (a.range) { ctx.beginPath(); ctx.arc(me.x, me.y, a.range, 0, 7); ctx.stroke(); }
    const dx = a.x - me.x, dy = a.y - me.y, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d;
    ctx.fillStyle = 'rgba(120,200,255,.22)'; ctx.strokeStyle = 'rgba(160,220,255,.8)';
    if (a.shape === 'line') {
      const L = a.len || a.range, w = (a.width || 60) / 2;
      ctx.beginPath();
      ctx.moveTo(me.x - uy * w, me.y + ux * w); ctx.lineTo(me.x + ux * L - uy * w, me.y + uy * L + ux * w);
      ctx.lineTo(me.x + ux * L + uy * w, me.y + uy * L - ux * w); ctx.lineTo(me.x + uy * w, me.y - ux * w); ctx.closePath();
      ctx.fill(); ctx.stroke();
    } else if (a.shape === 'cone') {
      const ang = Math.atan2(uy, ux);
      ctx.beginPath(); ctx.moveTo(me.x, me.y); ctx.arc(me.x, me.y, a.len, ang - a.angle / 2, ang + a.angle / 2); ctx.closePath(); ctx.fill(); ctx.stroke();
    } else if (a.shape === 'circle') {
      const cl = Math.min(d, a.range || d);
      const cx = a.self ? me.x : me.x + ux * cl, cy = a.self ? me.y : me.y + uy * cl;
      ctx.beginPath(); ctx.arc(cx, cy, a.radius, 0, 7); ctx.fill(); ctx.stroke();
    } else if (a.shape === 'dash') {
      const L = Math.min(d, a.len);
      ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(160,220,255,.6)'; ctx.setLineDash([18, 12]);
      ctx.beginPath(); ctx.moveTo(me.x, me.y); ctx.lineTo(me.x + ux * L, me.y + uy * L); ctx.stroke(); ctx.setLineDash([]);
      ctx.beginPath(); ctx.arc(me.x + ux * L, me.y + uy * L, me.r, 0, 7); ctx.stroke();
    } else if (a.shape === 'unit') {
      ctx.beginPath(); ctx.arc(a.x, a.y, 30, 0, 7); ctx.stroke();
    }
    ctx.restore();
  }

  drawVfx(V, t) {
    const ctx = this.ctx;
    const ent = (id) => V.ents.find((e) => e.id === id);
    this.vfx = this.vfx.filter((v) => t - v.t0 < v.d);
    for (const v of this.vfx) {
      const k = (t - v.t0) / v.d;
      ctx.globalAlpha = 1 - k;
      switch (v.k) {
        case 'hit': ctx.fillStyle = v.c; ctx.beginPath(); ctx.arc(v.x, v.y, 6 + k * 18, 0, 7); ctx.fill(); break;
        case 'burst': {
          ctx.fillStyle = v.c; ctx.globalAlpha = 0.35 * (1 - k); ctx.beginPath(); ctx.arc(v.x, v.y, v.r * (0.6 + 0.4 * k), 0, 7); ctx.fill();
          ctx.globalAlpha = 1 - k; ctx.strokeStyle = v.c; ctx.lineWidth = 8 * (1 - k) + 2; ctx.beginPath(); ctx.arc(v.x, v.y, v.r * (0.7 + 0.35 * k), 0, 7); ctx.stroke();
          break;
        }
        case 'cone': {
          ctx.fillStyle = v.c; ctx.globalAlpha = 0.45 * (1 - k);
          ctx.beginPath(); ctx.moveTo(v.x, v.y); ctx.arc(v.x, v.y, v.r * (0.5 + 0.5 * k), v.a - v.w / 2, v.a + v.w / 2); ctx.closePath(); ctx.fill();
          break;
        }
        case 'puff': for (let i = 0; i < 8; i++) { const a = i * 0.785 + v.t0; ctx.fillStyle = v.c || '#fff'; ctx.beginPath(); ctx.arc(v.x + Math.cos(a) * k * 60, v.y + Math.sin(a) * k * 60, 12 * (1 - k) + 2, 0, 7); ctx.fill(); } break;
        case 'poof': for (let i = 0; i < (v.big ? 12 : 6); i++) { const a = i * 1.05 + v.x; ctx.fillStyle = v.c; ctx.beginPath(); ctx.arc(v.x + Math.cos(a) * k * (v.big ? 90 : 40), v.y + Math.sin(a) * k * (v.big ? 90 : 40) - k * 20, (v.big ? 10 : 6) * (1 - k) + 1, 0, 7); ctx.fill(); } break;
        case 'boom': {
          for (let i = 0; i < 18; i++) { const a = i * 0.35 + v.x, r = k * (v.d > 2 ? 320 : 200); ctx.fillStyle = i % 2 ? '#ffb347' : v.c; ctx.beginPath(); ctx.arc(v.x + Math.cos(a) * r, v.y + Math.sin(a) * r * 0.7, 22 * (1 - k) + 3, 0, 7); ctx.fill(); }
          ctx.fillStyle = '#fff1c4'; ctx.globalAlpha = Math.max(0, 0.8 - k * 2); ctx.beginPath(); ctx.arc(v.x, v.y, 60 + k * 200, 0, 7); ctx.fill();
          break;
        }
        case 'lvl': { const u = ent(v.id); if (!u) break; ctx.strokeStyle = '#ffe28a'; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(u.x, u.y, u.r + 10 + k * 50, 0, 7); ctx.stroke(); break; }
        case 'ring': { const u = ent(v.id); if (!u) break; ctx.strokeStyle = v.c; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(u.x, u.y, u.r + 6 + k * 30, 0, 7); ctx.stroke(); break; }
        case 'cast': { const u = ent(v.id); if (!u) break; ctx.strokeStyle = v.c; ctx.lineWidth = 7 * (1 - k) + 1; ctx.beginPath(); ctx.arc(u.x, u.y, u.r + 4 + k * 46, 0, 7); ctx.stroke(); break; }
        case 'flash': {
          const u = ent(v.id); if (!u || u.dead) break;
          ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.7 * (1 - k);
          const g = ctx.createRadialGradient(u.x, u.y - u.r * 0.4, 2, u.x, u.y - u.r * 0.4, u.r * 1.6);
          g.addColorStop(0, 'rgba(255,255,255,.95)'); g.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(u.x, u.y - u.r * 0.4, u.r * 1.6, 0, 7); ctx.fill();
          ctx.globalCompositeOperation = 'source-over';
          break;
        }
        case 'ping': {
          ctx.strokeStyle = '#ffd34d'; ctx.lineWidth = 6;
          for (let i = 0; i < 2; i++) { const kk = ((t - v.t0) * 1.4 + i * 0.5) % 1; ctx.globalAlpha = (1 - kk) * (1 - k * 0.5); ctx.beginPath(); ctx.arc(v.x, v.y, 20 + kk * 90, 0, 7); ctx.stroke(); }
          break;
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  drawFog(V, cam, team, wx0, wy0) {
    const f = this.fctx, fw = this.fog.width, fh = this.fog.height;
    const s = (cam.z * this.W) / this.W / 4 * (this.W / (fw * 4)) * 1;
    f.globalCompositeOperation = 'source-over';
    f.clearRect(0, 0, fw, fh);
    f.fillStyle = 'rgba(8,14,28,0.62)'; f.fillRect(0, 0, fw, fh);
    f.globalCompositeOperation = 'destination-out';
    const R = { hero: 1150, minion: 800, tower: 1000, core: 1100, ward: 900 };
    const k = cam.z / 4;
    for (const e of V.ents) {
      if (e.team !== team || e.dead) continue;
      const r = R[e.kind]; if (!r) continue;
      const x = (e.x - wx0) * k, y = (e.y - wy0) * k, rr = r * k;
      if (x < -rr || y < -rr || x > fw + rr || y > fh + rr) continue;
      f.drawImage(this.light, x - rr, y - rr, rr * 2, rr * 2);
    }
    for (const b of this.M.bases) if (b.team === team) {
      const x = (b.fountain.x * SCALE - wx0) * k, y = (b.fountain.y * SCALE - wy0) * k, rr = 1300 * k;
      f.drawImage(this.light, x - rr, y - rr, rr * 2, rr * 2);
    }
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.fog, 0, 0, fw * 4, fh * 4);
    void s;
  }

  // ---------------------------------------------------------- minimap
  minimap(mc, V, cam, team, pings) {
    const g = mc.getContext('2d'), S = mc.width, k = S / this.size;
    g.clearRect(0, 0, S, S);
    if (this.mini) g.drawImage(this.mini, 0, 0, S, S);
    for (const e of V.ents) {
      if (e.dead || e.hidden) continue;
      if (e.team !== team && e.kind !== 'tower' && e.kind !== 'core' && !(e.vis & (1 << team))) continue;
      const x = e.x * k, y = e.y * k;
      if (e.kind === 'tower') { g.fillStyle = TEAM[e.team]; g.fillRect(x - 4, y - 4, 8, 8); g.strokeStyle = '#111'; g.lineWidth = 1; g.strokeRect(x - 4, y - 4, 8, 8); }
      else if (e.kind === 'core') { g.fillStyle = TEAM[e.team]; g.beginPath(); g.moveTo(x, y - 8); g.lineTo(x + 8, y); g.lineTo(x, y + 8); g.lineTo(x - 8, y); g.fill(); }
      else if (e.kind === 'minion') { g.fillStyle = TEAM[e.team]; g.fillRect(x - 1.5, y - 1.5, 3, 3); }
      else if (e.kind === 'neutral') { g.fillStyle = e.nk === 'boss' ? '#c46bff' : e.nk === 'buff' ? '#ff9b3d' : '#e8d18a'; g.beginPath(); g.arc(x, y, e.nk === 'small' ? 2.5 : 4, 0, 7); g.fill(); }
      else if (e.kind === 'ward') { g.fillStyle = TEAM[e.team]; g.strokeStyle = '#111'; g.lineWidth = 1; g.beginPath(); g.moveTo(x, y - 4); g.lineTo(x + 3, y + 3); g.lineTo(x - 3, y + 3); g.closePath(); g.fill(); g.stroke(); }
    }
    for (const e of V.ents) {
      if (e.kind !== 'hero' || e.dead || e.hidden) continue;
      if (e.team !== team && !(e.vis & (1 << team))) continue;
      const x = e.x * k, y = e.y * k;
      g.fillStyle = e.me ? '#ffd76b' : TEAM[e.team]; g.strokeStyle = '#000'; g.lineWidth = 2;
      g.beginPath(); g.arc(x, y, e.me ? 7 : 6, 0, 7); g.fill(); g.stroke();
    }
    for (const p of pings || []) { g.strokeStyle = '#ffd34d'; g.lineWidth = 2; g.beginPath(); g.arc(p.x * k, p.y * k, 6 + ((this.t * 3) % 1) * 8, 0, 7); g.stroke(); }
    // Camera rectangle.
    const vw = (this.W / cam.z) * k, vh = (this.H / cam.z) * k;
    g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 1.5;
    g.strokeRect(cam.x * k - vw / 2, cam.y * k - vh / 2, vw, vh);
  }
}

function safe(fn) { try { fn(); } catch (e) { if (!safe.warned) { safe.warned = true; console.error(e); } } }

function makeLight() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(0.78, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  return c;
}
// Tocaia: a carved stake with a glowing eye in the team color.
function drawWard(ctx, e, t, team) {
  const c = TEAM[e.team], pulse = 0.6 + 0.4 * Math.sin(t * 4 + e.id);
  ctx.save();
  // Drawn at 1.6x around its base so it reads at game zoom.
  ctx.translate(e.x, e.y); ctx.scale(1.6, 1.6); ctx.translate(-e.x, -e.y);
  ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.ellipse(e.x, e.y + 6, 16, 6, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#5a3b22'; ctx.fillRect(e.x - 4, e.y - 34, 8, 40);
  ctx.fillStyle = '#7a5230'; ctx.beginPath(); ctx.moveTo(e.x - 11, e.y - 34); ctx.lineTo(e.x + 11, e.y - 34); ctx.lineTo(e.x + 7, e.y - 50); ctx.lineTo(e.x - 7, e.y - 50); ctx.closePath(); ctx.fill();
  ctx.shadowColor = c; ctx.shadowBlur = 14 * pulse; ctx.fillStyle = c;
  ctx.beginPath(); ctx.ellipse(e.x, e.y - 42, 5, 3.2, 0, 0, 7); ctx.fill();
  ctx.shadowBlur = 0;
  if (e.team === team && e.life !== undefined) {
    ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(e.x, e.y + 2, 18, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, e.life / 90)); ctx.stroke();
  }
  if (e.hp < e.maxHp) { ctx.fillStyle = '#fff'; for (let i = 0; i < e.maxHp; i++) { ctx.globalAlpha = i < e.hp ? 1 : 0.25; ctx.fillRect(e.x - 10 + i * 8, e.y - 62, 6, 4); } ctx.globalAlpha = 1; }
  ctx.restore();
}

function drawStatus(ctx, e, t) {
  ctx.save();
  // Crowd control, readable at a glance: stars for stun, a vine ring for root, a crossed bubble for silence.
  if (e.stun) {
    const cy = e.y - e.r - 34;
    for (let i = 0; i < 3; i++) {
      const a = t * 5 + (i * Math.PI * 2) / 3, x = e.x + Math.cos(a) * 26, y = cy + Math.sin(a) * 8;
      ctx.fillStyle = '#ffe066'; ctx.strokeStyle = '#5a3d00'; ctx.lineWidth = 2;
      ctx.beginPath(); for (let k = 0; k < 10; k++) { const r = k % 2 ? 4 : 10, b = a * 2 + (k * Math.PI) / 5; ctx.lineTo(x + Math.cos(b) * r, y + Math.sin(b) * r); } ctx.closePath(); ctx.fill(); ctx.stroke();
    }
  }
  if (e.root) {
    ctx.strokeStyle = '#6b4a1f'; ctx.lineWidth = 6; ctx.setLineDash([10, 6]); ctx.lineDashOffset = t * 10;
    ctx.beginPath(); ctx.ellipse(e.x, e.y + e.r * 0.55, e.r * 1.05, e.r * 0.45, 0, 0, 7); ctx.stroke(); ctx.setLineDash([]);
    ctx.strokeStyle = '#3f8f2c'; ctx.lineWidth = 3;
    for (let i = 0; i < 5; i++) { const a = (i * Math.PI * 2) / 5; const x = e.x + Math.cos(a) * e.r * 1.05, y = e.y + e.r * 0.55 + Math.sin(a) * e.r * 0.45; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 4, y - 16); ctx.stroke(); }
  }
  if (e.silence) {
    const x = e.x + 34, y = e.y - e.r - 40;
    ctx.fillStyle = '#7d4bd6'; ctx.beginPath(); ctx.ellipse(x, y, 15, 11, 0, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.moveTo(x - 6, y + 8); ctx.lineTo(x - 11, y + 16); ctx.lineTo(x + 1, y + 9); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x - 8, y + 7); ctx.lineTo(x + 8, y - 7); ctx.stroke();
  }
  if (e.marked) {
    ctx.fillStyle = '#ffb347'; ctx.beginPath(); const y = e.y - e.r - (e.kind === 'hero' ? 78 : 30);
    ctx.moveTo(e.x, y - 9); ctx.lineTo(e.x + 7, y); ctx.lineTo(e.x, y + 9); ctx.lineTo(e.x - 7, y); ctx.closePath(); ctx.fill();
  }
  if (e.burning) {
    for (let i = 0; i < 5; i++) {
      const a = t * 3 + i * 1.3, k = (t * 1.7 + i * 0.37) % 1;
      ctx.globalAlpha = 0.8 * (1 - k); ctx.fillStyle = i % 2 ? '#ff7a2f' : '#ffd36b';
      ctx.beginPath(); ctx.arc(e.x + Math.cos(a) * e.r * 0.7, e.y - 10 - k * 46, 5 * (1 - k) + 2, 0, 7); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  if (e.antiheal) {
    const y = e.y - e.r - (e.kind === 'hero' ? 78 : 30), x = e.x + (e.marked ? 18 : 0);
    ctx.strokeStyle = '#c86bff'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(x - 6, y - 6); ctx.lineTo(x + 6, y + 6); ctx.moveTo(x + 6, y - 6); ctx.lineTo(x - 6, y + 6); ctx.stroke();
  }
  ctx.restore();
}

function drawRubble(ctx, e) {
  ctx.fillStyle = 'rgba(60,50,45,.85)';
  for (let i = 0; i < 7; i++) { const a = i * 0.9 + e.id; ctx.beginPath(); ctx.arc(e.x + Math.cos(a) * e.r * 0.6, e.y + Math.sin(a) * e.r * 0.4, e.r * 0.28, 0, 7); ctx.fill(); }
}
function drawLock(ctx, e, t) {
  ctx.strokeStyle = 'rgba(200,230,255,' + (0.35 + 0.15 * Math.sin(t * 3)) + ')'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.arc(e.x, e.y - (e.kind === 'tower' ? 40 : 0), e.r + 18, 0, 7); ctx.stroke();
}
function drawRecall(ctx, e, t) {
  const g = ctx.createLinearGradient(e.x, e.y - 160, e.x, e.y + 20);
  g.addColorStop(0, 'rgba(140,210,255,0)'); g.addColorStop(1, 'rgba(140,210,255,.45)');
  ctx.fillStyle = g; ctx.fillRect(e.x - e.r - 6, e.y - 160, (e.r + 6) * 2, 180);
  ctx.strokeStyle = 'rgba(170,225,255,.8)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(e.x, e.y, e.r + 10 + Math.sin(t * 6) * 3, 0, 7); ctx.stroke();
}
