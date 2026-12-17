// Brasa: entry point. Menus, lobby, game loops (solo, host, client), input and camera.
import { MAP } from './data/map.js';
import { HEROES } from './data/heroes.js';
import { ITEMS, SHOP_TABS, RECOMMENDED } from './data/items.js';
import { createGame, step, command, setBoots, HZ, SCALE, canRank, xpForNext, xpForThis, rv, prepareHeroes } from './sim.js';
import { makeAI } from './ai.js';
import { encodeSnap, decodeSnap, simView, lerpView } from './proto.js';
import { Renderer, artReady, TEAM } from './render.js';
import { HUD, renderLobby, heroDetail, esc, clearIcons, hideTip } from './ui.js';
import { Host, Client, cleanName } from './net.js';
import { sfx, unlock, setMuted, isMuted } from './audio.js';
import { SPELLS, DEFAULT_SPELL } from './data/spells.js';
import * as ITEMDATA from './data/items.js';
prepareHeroes(HEROES);

const $ = (id) => document.getElementById(id);
const D = {
  MAP, HEROES, ITEMS, SHOP_TABS, RECOMMENDED, BUILDS: ITEMDATA.BUILDS,
  heroDefs: new Map(HEROES.map((h) => [h.id, h])), items: new Map(ITEMS.map((i) => [i.id, i])),
};
setBoots((SHOP_TABS.find((t) => t.id === 'botas') || { items: [] }).items);
const AI = makeAI({ RECOMMENDED, ITEMS, BUILDS: ITEMDATA.BUILDS });
const WORLD = MAP.size * SCALE;
const BOT_NAMES = ['Zé', 'Tião', 'Cida', 'Biu', 'Nena', 'Juca', 'Dedé', 'Lurdinha', 'Toinho', 'Preta', 'Netinho', 'Socorro', 'Chico', 'Dida'];
const INTERP = 0.1;

const S = {
  mode: 'menu', role: null, L: null, myPid: 'me', G: null, host: null, client: null,
  buf: [], lastFx: 0, fxSeq: 0, fxLog: [], cmdQ: [], cmdSeq: 0, lastCmd: new Map(),
  cam: { x: 0, y: 0, z: 0.8 }, zoomK: 1, lock: localStorage.getItem('brasa.lock') !== '0', fog: true, quick: localStorage.getItem('brasa.quick') === '1',
  mouse: { x: 0, y: 0, rDown: false }, aim: null, amove: false, marker: null, keys: new Set(), lastStepAt: 0, V: null, me: null,
  viewHero: null, ended: false, shopOpen: false, lastMoveSent: 0, pings: [],
};

const cv = $('cv');
const R = new Renderer(cv, MAP);
R.resize();
R.buildTerrain();
artReady.then((ok) => { if (ok) { R.buildTerrain(); clearIcons(); $('hgrid').innerHTML = ''; if (S.L) showLobby(); if (S.hud && S.me) S.hud.build(S.me.def); } });
window.addEventListener('resize', () => R.resize());

const hud = new HUD(D, {
  cmd: (c) => sendCmd(c),
  spell: (k) => castSpellNow(k),
  ward: () => wardNow(),
  buy: (id) => { sendCmd({ c: 'buy', item: id }); },
  toggleShop: (open) => toggleShop(open),
});
S.hud = hud;
const st = {
  xpThis: (l) => (S.G ? xpForThis(S.G, l) : xpCum[Math.max(0, l - 2)] * (l > 1 ? 1 : 0)),
  xpNext: (l) => (S.G ? xpForNext(S.G, l) : xpCum[Math.min(xpCum.length - 1, l - 1)]),
  canRank: (h, s) => canRankView(h, s),
  inShop: (h) => inShopView(h),
};
const xpCum = (() => { let s = 0; const t = MAP.xpToLevel || []; return t.map((v) => (s += v)); })();
function canRankView(h, s) {
  if (!h || h.points <= 0) return false;
  return canRank({ ...h, def: h.def, dead: false }, s);
}
function inShopView(h) {
  if (h.dead) return true;
  const b = MAP.bases.find((x) => x.team === h.team);
  return b && Math.hypot(h.x - b.fountain.x * SCALE, h.y - b.fountain.y * SCALE) <= b.fountain.r * SCALE + 260;
}

// ---------------------------------------------------------------- menu
const nameIn = $('name');
nameIn.value = localStorage.getItem('brasa.name') || '';
const myName = () => cleanName(nameIn.value) || 'Jogador';
nameIn.oninput = () => localStorage.setItem('brasa.name', nameIn.value);
const codeIn = $('code');
codeIn.oninput = () => { codeIn.value = codeIn.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4); };
if ('ontouchstart' in window && !matchMedia('(pointer:fine)').matches) $('touchnote').hidden = false;
$('bSolo').onclick = () => { unlock(); startLobby('solo'); };
$('bHost').onclick = () => { unlock(); startLobby('host'); };
$('bJoin').onclick = () => { unlock(); joinRoom(codeIn.value); };
codeIn.onkeydown = (e) => { if (e.key === 'Enter') $('bJoin').click(); };
const hashCode = (location.hash || '').replace('#', '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
if (hashCode.length === 4) { codeIn.value = hashCode; $('merr').textContent = 'Convite pra sala ' + hashCode + '. Escreva seu nome e clique em Entrar na sala.'; $('bJoin').classList.add('hot'); }

function show(id) { for (const s of ['menu', 'lobby']) $(s).hidden = s !== id; $('hud').hidden = id !== 'hud'; }
function menuError(msg) { show('menu'); $('merr').textContent = msg || ''; S.mode = 'menu'; }

// ---------------------------------------------------------------- lobby
function savedSpell() { const s = localStorage.getItem('brasa.spell'); return SPELLS.some((x) => x.id === s && !x.fixed) ? s : ''; }
{
  const sel = $('lspell');
  sel.innerHTML = '<option value="">Automático (pela função)</option>' + SPELLS.filter((x) => !x.fixed).map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join('');
  sel.value = savedSpell();
  sel.onchange = () => { localStorage.setItem('brasa.spell', sel.value); pick({ spell: sel.value }); };
}
const LANE_IDS = ['', 'top', 'mid', 'bot', 'jungle'];
const LANE_NAME = { top: 'Topo', mid: 'Meio', bot: 'Baixo', jungle: 'Mata' };
function savedLane() { const s = localStorage.getItem('brasa.lane') || ''; return LANE_IDS.includes(s) ? s : ''; }
{
  const sel = $('llane');
  sel.value = savedLane();
  sel.onchange = () => { localStorage.setItem('brasa.lane', sel.value); pick({ lane: sel.value }); };
}
function savedHero() { const h = localStorage.getItem('brasa.hero'); return D.heroDefs.has(h) ? h : HEROES[0].id; }

function startLobby(role) {
  leaveAll();
  S.role = role; S.myPid = role === 'client' ? null : 'me'; S.mode = 'lobby';
  S.L = { code: null, size: 5, diff: 2, phase: 'lobby', players: [{ pid: 'me', name: myName(), team: 0, hero: savedHero(), spell: savedSpell(), lane: savedLane() }] };
  if (role === 'host') {
    S.host = new Host({
      onReady: (code) => { S.L.code = code; history.replaceState(null, '', '#' + code); showLobby(); },
      onStatus: (m, fatal) => { if (fatal) menuError(m); else $('lnote').textContent = m; },
      onHello: (name) => hostHello(name),
      onData: (pid, d) => hostData(pid, d),
      onClose: (pid) => hostClose(pid),
    });
    S.host.start();
    S.lobbyT = setInterval(broadcastLobby, 700);
  }
  showLobby();
}

function showLobby() {
  if (!S.L) return;
  show('lobby');
  renderLobby(S.L, {
    myPid: S.myPid, isHost: S.role !== 'client', D,
    act: { pick: (p) => pick(p) },
    view: (id) => heroDetail(D.heroDefs.get(id)),
  });
  const me = S.L.players.find((p) => p.pid === S.myPid);
  if (!S.viewHero && me) { S.viewHero = me.hero; heroDetail(D.heroDefs.get(me.hero)); }
}
$('lsize').onchange = () => { if (S.role === 'client') return; const n = +$('lsize').value; const most = Math.max(...[0, 1].map((t) => S.L.players.filter((p) => p.team === t).length)); S.L.size = Math.max(n, most); showLobby(); broadcastLobby(); };
$('ldiff').onchange = () => { if (S.role === 'client') return; S.L.diff = +$('ldiff').value; broadcastLobby(); };
$('lback').onclick = () => { leaveAll(); history.replaceState(null, '', location.pathname); show('menu'); S.mode = 'menu'; };
$('lstart').onclick = () => { unlock(); if (S.role !== 'client') { if (wantFull()) goFull(); startGame(); } };

function pick(p) {
  sfx.click();
  if (p.hero) { localStorage.setItem('brasa.hero', p.hero); S.viewHero = p.hero; }
  if (S.role === 'client') {
    S.want = { ...(S.want || {}), ...p };
    S.client.send({ t: 'pick', ...S.want });
    return;
  }
  applyPick(S.myPid, p);
  showLobby(); broadcastLobby();
}
function applyPick(pid, p) {
  const L = S.L, me = L.players.find((x) => x.pid === pid);
  if (!me || L.phase !== 'lobby') return;
  if (p.team === 0 || p.team === 1) {
    if (p.team !== me.team && L.players.filter((x) => x.team === p.team).length < L.size) {
      me.team = p.team;
      if (L.players.some((x) => x !== me && x.hero === me.hero)) me.hero = freeHero(me.team, me.hero);
    }
  }
  // Each hero once per match, so the same face is never on both sides.
  if (p.hero && D.heroDefs.has(p.hero) && !L.players.some((x) => x !== me && x.hero === p.hero)) me.hero = p.hero;
  if (typeof p.spell === 'string' && (p.spell === '' || SPELLS.some((x) => x.id === p.spell && !x.fixed))) me.spell = p.spell;
  if (typeof p.lane === 'string' && LANE_IDS.includes(p.lane)) me.lane = p.lane;
}
function freeHero(team, prefer) {
  const used = new Set(S.L.players.map((x) => x.hero));
  if (prefer && !used.has(prefer)) return prefer;
  return (HEROES.find((h) => !used.has(h.id)) || HEROES[0]).id;
}
function broadcastLobby() {
  if (!S.host || !S.L) return;
  for (const pid of S.host.pids()) S.host.send(pid, { t: 'lobby', L: S.L, you: pid });
}

// ---------------------------------------------------------------- host side
function hostHello(name) {
  const L = S.L;
  const pid = 'p' + Math.random().toString(36).slice(2, 9);
  if (L.phase === 'lobby') {
    const count = (t) => L.players.filter((p) => p.team === t).length;
    const team = count(0) <= count(1) ? 0 : 1;
    if (count(team) >= 5) return null;
    if (count(team) >= L.size) L.size = Math.min(5, count(team) + 1);
    L.players.push({ pid, name, team, hero: freeHero(team) });
    showLobby(); broadcastLobby();
    feedSys(esc(name) + ' entrou na sala');
    return pid;
  }
  // Mid-game: take back a dropped hero with the same name, or replace a bot.
  const G = S.G; if (!G) return null;
  const heroes = G.ents.filter((e) => e.kind === 'hero');
  let h = heroes.find((x) => x.dropped && x.name === name) || null;
  if (!h) {
    const humans = (t) => heroes.filter((x) => x.team === t && !x.bot).length;
    const team = humans(0) <= humans(1) ? 0 : 1;
    h = heroes.find((x) => x.team === team && x.bot && !x.dropped) || heroes.find((x) => x.bot && !x.dropped);
  }
  if (!h) return null;
  G.players.delete(h.pid);
  h.pid = pid; h.bot = false; h.dropped = false; h.name = name; h.ai = null;
  G.players.set(pid, { pid, name, team: h.team, hero: h.id });
  L.players = L.players.filter((p) => p.hero !== h.hid || p.team !== h.team);
  L.players.push({ pid, name, team: h.team, hero: h.hid });
  pushFx({ k: 'chat', id: 0, team: -1, all: true, m: name + ' entrou no jogo no lugar de um bot.', sys: 1 });
  return pid;
}
function hostData(pid, d) {
  if (d.t === 'pick') { applyPick(pid, { team: d.team, hero: typeof d.hero === 'string' ? d.hero : undefined, spell: typeof d.spell === 'string' ? d.spell : undefined, lane: typeof d.lane === 'string' ? d.lane : undefined }); showLobby(); broadcastLobby(); return; }
  if (d.t === 'c' && S.G && Array.isArray(d.q)) {
    let last = S.lastCmd.get(pid) || 0;
    for (const e of d.q.slice(0, 40)) {
      if (!Array.isArray(e)) continue;
      const id = +e[0], c = e[1];
      if (!(id > last) || !c || typeof c !== 'object') continue;
      last = id;
      command(S.G, pid, c);
    }
    S.lastCmd.set(pid, last);
  }
}
function hostClose(pid) {
  const L = S.L; if (!L) return;
  const p = L.players.find((x) => x.pid === pid);
  if (L.phase === 'lobby') { L.players = L.players.filter((x) => x.pid !== pid); showLobby(); broadcastLobby(); }
  else if (S.G) {
    const gp = S.G.players.get(pid);
    const h = gp && S.G.byId.get(gp.hero);
    if (h) { h.bot = true; h.dropped = true; h.diff = L.diff; h.ai = null; pushFx({ k: 'chat', id: 0, team: -1, all: true, m: (p ? p.name : 'Alguém') + ' caiu. Um bot assume até voltar.', sys: 1 }); }
  }
}

function startGame() {
  const L = S.L;
  const players = L.players.map((p) => ({ pid: p.pid, name: p.name, team: p.team, hero: p.hero, spell: p.spell || '', lane: p.lane || '', bot: false }));
  const names = [...BOT_NAMES].sort(() => Math.random() - 0.5);
  for (const team of [0, 1]) {
    const have = players.filter((p) => p.team === team);
    const roles = new Set(have.map((p) => D.heroDefs.get(p.hero).role));
    for (let i = have.length; i < L.size; i++) {
      const used = new Set(players.map((p) => p.hero));
      let pool = HEROES.filter((h) => !used.has(h.id));
      if (!pool.length) { const mine = new Set(players.filter((p) => p.team === team).map((p) => p.hero)); pool = HEROES.filter((h) => !mine.has(h.id)); }
      const fresh = pool.filter((h) => !roles.has(h.role));
      const def = (fresh.length ? fresh : pool)[Math.floor(Math.random() * (fresh.length || pool.length))];
      roles.add(def.role);
      players.push({ pid: 'bot' + team + i, name: names.pop() || 'Bot', team, hero: def.id, bot: true, diff: L.diff });
    }
  }
  S.G = createGame({ MAP, HEROES, ITEMS, players, ai: AI });
  L.phase = 'game';
  S.lastCmd.clear(); S.fxLog = []; S.fxSeq = 0; S.ended = false;
  broadcastLobby();
  enterGame();
  startTicker();
}

let worker = null;
function startTicker() {
  stopTicker();
  const src = 'let i=setInterval(()=>postMessage(0),' + Math.round(1000 / HZ) + ');';
  try { worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' }))); worker.onmessage = tick; }
  catch (e) { worker = { terminate() { clearInterval(this.i); }, i: setInterval(tick, 1000 / HZ) }; }
  S.acc = 0; S.lastReal = performance.now();
}
function stopTicker() { if (worker) { worker.terminate(); worker = null; } }

function tick() {
  const G = S.G; if (!G) return;
  const now = performance.now();
  if (S.paused) { S.lastReal = now; return; }
  S.acc += Math.min(250, now - S.lastReal); S.lastReal = now;
  let n = 0;
  while (S.acc >= 1000 / HZ && n < 5) {
    S.acc -= 1000 / HZ; n++;
    step(G);
    for (const f of G.fx) pushFx(f);
    G.fx.length = 0;
    if (S.host && G.tick % 2 === 0) sendSnaps();
  }
  if (n) S.lastStepAt = now;
}
function pushFx(f) {
  f.n = ++S.fxSeq; f.at = S.G ? S.G.t : 0;
  S.fxLog.push(f);
  while (S.fxLog.length && S.fxLog[0].at < f.at - 0.6) S.fxLog.shift();
  handleFx(f);
}
function sendSnaps() {
  const pids = S.host.pids(); if (!pids.length) return;
  const per = {};
  for (const pid of pids) {
    const gp = S.G.players.get(pid);
    const team = gp ? S.G.byId.get(gp.hero).team : 0;
    if (!per[team]) {
      const fx = S.fxLog.filter((f) => !((f.k === 'chat' && !f.all && f.team !== team) || ((f.k === 'ping' || f.k === 'ward') && f.team !== team))).map(({ at, ...f }) => f);
      per[team] = { ...encodeSnap(S.G, team, null), fx };
    }
    S.host.send(pid, { t: 's', ...per[team], ack: S.lastCmd.get(pid) || 0 });
  }
}

// ---------------------------------------------------------------- client side
function joinRoom(code) {
  code = String(code || '').toUpperCase();
  if (code.length !== 4) { $('merr').textContent = 'O código tem 4 letras.'; return; }
  leaveAll();
  S.role = 'client'; S.mode = 'joining'; S.myPid = null; S.L = null;
  $('merr').textContent = 'Entrando na sala ' + code + '…';
  S.client = new Client({
    onWelcome: (pid) => { S.myPid = pid; $('merr').textContent = ''; history.replaceState(null, '', '#' + code); },
    onLost: (why) => { const was = S.mode; leaveAll(); menuError(why); if (was === 'game') hud.hint(why); },
    onData: (d) => clientData(d),
  });
  S.client.join(code, () => ({ name: myName() }));
}
function clientData(d) {
  if (d.t === 'lobby' && d.L && typeof d.L === 'object') {
    const L = d.L;
    if (!Array.isArray(L.players)) return;
    S.L = { code: String(L.code || ''), size: +L.size || 5, diff: +L.diff || 2, phase: L.phase === 'game' ? 'game' : 'lobby', players: L.players.filter((p) => p && typeof p === 'object').map((p) => ({ pid: String(p.pid), name: cleanName(p.name), team: p.team ? 1 : 0, hero: D.heroDefs.has(p.hero) ? p.hero : HEROES[0].id, spell: typeof p.spell === 'string' ? p.spell : '', lane: typeof p.lane === 'string' ? p.lane : '' })) };
    if (S.L.phase === 'lobby') {
      if (S.mode === 'game' && !S.ended) { S.mode = 'lobby'; }
      if (S.mode !== 'game') { S.mode = 'lobby'; showLobby(); }
      const me = S.L.players.find((p) => p.pid === S.myPid);
      if (me && S.want && ((S.want.hero && S.want.hero !== me.hero) || (S.want.team !== undefined && S.want.team !== me.team))) S.client.send({ t: 'pick', ...S.want });
      if (me && !S.want) { const h = savedHero(), sp = savedSpell(), ln = savedLane(); if (h !== me.hero || sp !== (me.spell || '') || ln !== (me.lane || '')) { S.want = { hero: h, spell: sp, lane: ln }; S.client.send({ t: 'pick', ...S.want }); } }
    }
    return;
  }
  if (d.t === 's') {
    let V;
    try { V = decodeSnap(d, D.heroDefs); } catch (e) { return; }
    const now = performance.now();
    S.buf.push({ t: V.t, at: now, V });
    if (S.buf.length > 40) S.buf.shift();
    const off = V.t - now / 1000;
    S.off = S.off === undefined || Math.abs(off - S.off) > 1 ? off : Math.max(S.off * 0.95 + off * 0.05, off - 0.03);
    if (S.mode !== 'game') { S.ended = false; enterGame(); }
    if (typeof d.ack === 'number') S.cmdQ = S.cmdQ.filter((q) => q[0] > d.ack);
    for (const f of Array.isArray(d.fx) ? d.fx : []) {
      if (!f || typeof f !== 'object' || !(f.n > S.lastFx)) continue;
      S.lastFx = f.n;
      handleFx(f);
    }
  }
}
setInterval(() => { if (S.role === 'client' && S.client && S.cmdQ.length) S.client.send({ t: 'c', q: S.cmdQ.slice(-30) }); }, 50);

function sendCmd(c) {
  if (S.role === 'client') {
    if (!S.client) return;
    S.cmdQ.push([++S.cmdSeq, c]);
    if (S.cmdQ.length > 30) S.cmdQ.shift();
    S.client.send({ t: 'c', q: S.cmdQ.slice(-30) });
  } else if (S.G) command(S.G, S.myPid, c);
}

// ---------------------------------------------------------------- game screen
function enterGame() {
  S.mode = 'game'; S.ended = false; S.paused = false; S.laneShown = false;
  show('hud'); hideTip();
  $('end').hidden = true; $('board').hidden = true; $('ingame-menu').hidden = true; $('feed').hidden = false; $('announce').hidden = false;
  toggleShop(false);
  S.hudBuilt = null; S.buf = S.role === 'client' ? S.buf : [];
  S.cam.z = R.baseZoom() * S.zoomK;
  S.centered = false;
  $('optFog').checked = S.fog; $('optLock').checked = S.lock; $('optQuick').checked = S.quick; $('optMute').checked = isMuted();
  hud.announce('Bem-vindos à Brasa!', 'As tropas chegam em 30 segundos.', 3500);
}

function currentView(now) {
  if (S.role === 'client') {
    if (!S.buf.length) return null;
    const rt = now / 1000 + (S.off || 0) - INTERP;
    let a = null, b = null;
    for (let i = S.buf.length - 1; i >= 0; i--) { if (S.buf[i].t <= rt) { a = S.buf[i]; b = S.buf[i + 1] || null; break; } }
    if (!a) return S.buf[0].V;
    if (!b) return a.V;
    return lerpView(a.V, b.V, Math.max(0, Math.min(1, (rt - a.t) / Math.max(0.001, b.t - a.t))));
  }
  if (!S.G) return null;
  const alpha = Math.max(0, Math.min(1, (now - S.lastStepAt) / (1000 / HZ)));
  const gp = S.G.players.get(S.myPid);
  const team = gp ? S.G.byId.get(gp.hero).team : 0;
  return simView(S.G, alpha, team);
}

let lastFrame = performance.now(), hudT = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - lastFrame) / 1000); lastFrame = now;
  if (S.mode !== 'game') return;
  const V = currentView(now);
  if (!V) return;
  S.V = V;
  const me = V.ents.find((e) => e.kind === 'hero' && e.pid === S.myPid) || null;
  S.me = me;
  if (me) me.me = true;
  const team = me ? me.team : 0;
  if (me && S.hudBuilt !== me.hid) { hud.build(me.def); S.hudBuilt = me.hid; }
  if (me && !S.laneShown && me.lane && V.t > 2) { S.laneShown = true; hud.announce('Sua rota: ' + (LANE_NAME[me.lane] || me.lane), me.lane === 'jungle' ? 'Farme os monstros entre as rotas' : 'Siga as tropas até a torre aliada', 3500); }
  { const f = me && me.dead && !S.ended ? 'grayscale(.8) brightness(.85)' : ''; if (cv.style.filter !== f) cv.style.filter = f; }
  // Camera.
  const cam = S.cam;
  cam.z += (R.baseZoom() * S.zoomK - cam.z) * Math.min(1, dt * 10);
  if (me && (!S.centered || S.lock || S.keys.has(' ') || (me.dead === false && S.followRespawn))) {
    const k = S.centered ? Math.min(1, dt * 12) : 1;
    cam.x += (me.x - cam.x) * k; cam.y += (me.y - cam.y) * k;
    S.centered = true;
  } else if (!S.lock && document.hasFocus() && S.mouse.in) {
    const m = 18, sp = 1500 * dt / cam.z;
    if (S.mouse.x < m) cam.x -= sp; if (S.mouse.x > R.W - m) cam.x += sp;
    if (S.mouse.y < m) cam.y -= sp; if (S.mouse.y > R.H - m) cam.y += sp;
  }
  const hw = R.W / cam.z / 2, hh = R.H / cam.z / 2;
  // Keep the view inside the map (the bottom may go under the HUD by its height).
  const padB = 150 / cam.z, padT = 40 / cam.z;
  cam.x = 2 * hw >= WORLD ? WORLD / 2 : Math.max(hw, Math.min(WORLD - hw, cam.x));
  cam.y = 2 * hh >= WORLD ? WORLD / 2 : Math.max(hh - padT, Math.min(WORLD - hh + padB, cam.y));
  // Hover & aim.
  const hover = S.mouse.in ? R.pick(V, cam, S.mouse.x, S.mouse.y, team, false) : null;
  cv.classList.toggle('atk', !!(S.amove || (hover && hover.team !== team && !hover.dead)));
  let aim = null;
  if (S.aim && me) aim = aimShape(me, S.aim.s, R.toWorld(cam, S.mouse.x, S.mouse.y), hover);
  R.frame(V, cam, { time: now / 1000, dt, me, team, hover, marker: S.marker, aim, fog: S.fog, towerRange: true, showRange: S.keys.has('c') && me ? (me.stats ? me.stats[9] : 0) : 0 });
  S.pings = S.pings.filter((p) => now / 1000 - p.t < 3);
  R.minimap($('mini'), V, cam, team, S.pings);
  if (now - hudT > 50 && me) { hudT = now; hud.update(V, me, st); }
  if (S.keys.has('Tab') && now - (S.boardT || 0) > 250) { S.boardT = now; hud.board(V, me, true); }
  // Holding right click keeps walking toward the cursor.
  if (S.mouse.rDown && me && !me.dead && now - S.lastMoveSent > 160 && !S.rTarget) {
    const w = R.toWorld(cam, S.mouse.x, S.mouse.y);
    sendCmd({ c: 'move', x: Math.round(w.x), y: Math.round(w.y) }); S.lastMoveSent = now;
  }
  if (V.over >= 0 && !S.ended) {
    S.ended = true;
    toggleShop(false);
    if (me && V.over === me.team) sfx.win(); else sfx.lose();
    setTimeout(() => hud.end(S.V || V, S.me || me, { back: backToLobby, again: S.role !== 'client' ? playAgain : null }), 2200);
  }
}
requestAnimationFrame(frame);

function playAgain() {
  backToLobby();
  if (S.role !== 'client' && S.L) { if (wantFull()) goFull(); startGame(); }
}
function backToLobby() {
  $('end').hidden = true;
  if (S.role === 'client') { S.mode = 'lobby'; S.buf = []; if (S.L) { S.L.phase = 'lobby'; showLobby(); } return; }
  stopTicker(); S.G = null;
  S.L.phase = 'lobby';
  S.L.players = S.L.players.filter((p) => p.pid === 'me' || (S.host && S.host.pids().includes(p.pid)));
  S.mode = 'lobby'; showLobby(); broadcastLobby();
}

function leaveAll() {
  stopTicker();
  if (S.host) S.host.close();
  if (S.client) S.client.close();
  clearInterval(S.lobbyT);
  S.host = null; S.client = null; S.G = null; S.L = null; S.buf = []; S.cmdQ = []; S.lastFx = 0; S.want = null; S.off = undefined;
  $('hgrid').innerHTML = '';
}

// ---------------------------------------------------------------- aiming
function abilityShape(def, s, rank) {
  const ab = def.abilities[s]; const r = rank || 1;
  const mode = ab.target || 'skillshot';
  const range = rv(ab.range, r) || 0;
  for (const e of ab.effects || []) {
    if (e.type === 'projectile') return { shape: 'line', len: rv(e.range, r) || range, width: rv(e.width, r) || 60, range: 0, mode };
    if (e.type === 'cone') return { shape: 'cone', len: rv(e.range, r) || range, angle: ((rv(e.angle, r) || 60) * Math.PI) / 180, range: 0, mode };
    if (e.type === 'dash' || e.type === 'blink') return { shape: 'dash', len: rv(e.distance, r) || range, range: rv(e.distance, r) || range, mode };
    if (e.type === 'circle' || e.type === 'zone') return { shape: 'circle', radius: rv(e.radius, r) || 150, range: mode === 'self' ? 0 : range, self: mode === 'self', mode };
  }
  if (mode === 'unit') return { shape: 'unit', range, mode };
  return { shape: 'circle', radius: 60, range, self: mode === 'self', mode };
}
function aimShape(me, s, w, hover) {
  const sh = abilityShape(me.def, s, me.ranks ? me.ranks[s] : 1);
  const o = { ...sh, x: w.x, y: w.y };
  if (sh.shape === 'unit' && hover) { o.x = hover.x; o.y = hover.y; }
  return o;
}
function castNow(s) {
  const me = S.me; if (!me || me.dead) return;
  if (!me.ranks || !me.ranks[s]) { hud.hint(s === 3 && me.level < 6 ? 'A habilidade R libera no nível 6.' : 'Essa habilidade ainda não tem nível. Use o + (ou Shift+' + 'QWER'[s] + ').', 2200); sfx.error(); return; }
  if (me.cds[s] > 0.05) { sfx.error(); return; }
  const w = R.toWorld(S.cam, S.mouse.x, S.mouse.y);
  const hover = R.pick(S.V, S.cam, S.mouse.x, S.mouse.y, me.team, false);
  sendCmd({ c: 'cast', s, x: Math.round(w.x), y: Math.round(w.y), id: hover ? hover.id : 0 });
}

function castSpellNow(k) {
  const me = S.me; if (!me || me.dead || !me.spells) return;
  if (me.spellCd && me.spellCd[k] > 0.05) { sfx.error(); return; }
  const w = R.toWorld(S.cam, S.mouse.x, S.mouse.y);
  const hover = R.pick(S.V, S.cam, S.mouse.x, S.mouse.y, me.team, false);
  sendCmd({ c: 'spell', k, x: Math.round(w.x), y: Math.round(w.y), id: hover ? hover.id : 0 });
}
function wardNow() {
  const me = S.me; if (!me || me.dead) return;
  if (!(me.wardCh > 0)) { hud.hint('Sem tocaias. Recarrega sozinha com o tempo.', 1500); sfx.error(); return; }
  const w = R.toWorld(S.cam, S.mouse.x, S.mouse.y);
  sendCmd({ c: 'ward', x: Math.round(w.x), y: Math.round(w.y) });
}

// ---------------------------------------------------------------- input
cv.addEventListener('contextmenu', (e) => e.preventDefault());
$('mini').addEventListener('contextmenu', (e) => e.preventDefault());
cv.addEventListener('mousemove', (e) => { S.mouse.x = e.clientX; S.mouse.y = e.clientY; S.mouse.in = true; });
cv.addEventListener('mouseleave', () => { S.mouse.in = false; });
cv.addEventListener('mouseenter', () => { S.mouse.in = true; });
cv.addEventListener('mousedown', (e) => {
  unlock();
  if (S.mode !== 'game' || !S.V) return;
  const me = S.me; const team = me ? me.team : 0;
  S.mouse.x = e.clientX; S.mouse.y = e.clientY;
  const w = R.toWorld(S.cam, e.clientX, e.clientY);
  if (e.button === 2) {
    if (S.aim) { S.aim = null; return; }
    S.amove = false;
    const tgt = R.pick(S.V, S.cam, e.clientX, e.clientY, team, true);
    if (tgt && !tgt.dead) { sendCmd({ c: 'atk', id: tgt.id }); S.marker = { x: tgt.x, y: tgt.y, t0: performance.now() / 1000, atk: true }; S.rTarget = true; }
    else { sendCmd({ c: 'move', x: Math.round(w.x), y: Math.round(w.y) }); S.marker = { x: w.x, y: w.y, t0: performance.now() / 1000 }; S.rTarget = false; S.lastMoveSent = performance.now(); }
    S.mouse.rDown = true;
  } else if (e.button === 0) {
    if (e.altKey) { sendCmd({ c: 'ping', x: Math.round(w.x), y: Math.round(w.y) }); return; }
    if (S.aim) { const s = S.aim.s; S.aim = null; S.aimUsed = true; castNow(s); return; }
    if (S.amove) { S.amove = false; sendCmd({ c: 'amove', x: Math.round(w.x), y: Math.round(w.y) }); S.marker = { x: w.x, y: w.y, t0: performance.now() / 1000, atk: true }; }
  }
});
window.addEventListener('mouseup', (e) => { if (e.button === 2) S.mouse.rDown = false; });
cv.addEventListener('wheel', (e) => { if (S.mode !== 'game') return; S.zoomK = Math.max(0.75, Math.min(1.35, S.zoomK * (e.deltaY > 0 ? 0.92 : 1.08))); }, { passive: true });

function miniEvent(e) {
  const mc = $('mini'), r = mc.getBoundingClientRect();
  const wx = ((e.clientX - r.left) / r.width) * WORLD, wy = ((e.clientY - r.top) / r.height) * WORLD;
  if (e.button === 2) { sendCmd({ c: 'move', x: Math.round(wx), y: Math.round(wy) }); S.marker = { x: wx, y: wy, t0: performance.now() / 1000 }; }
  else if (e.button === 0) {
    if (e.altKey) { sendCmd({ c: 'ping', x: Math.round(wx), y: Math.round(wy) }); return; }
    if (S.lock) { S.lock = false; $('optLock').checked = false; }
    S.cam.x = wx; S.cam.y = wy; S.miniDrag = true;
  }
}
$('mini').addEventListener('mousedown', miniEvent);
$('mini').addEventListener('mousemove', (e) => { if (S.miniDrag && e.buttons & 1) miniEvent({ clientX: e.clientX, clientY: e.clientY, button: 0 }); });
window.addEventListener('mouseup', () => { S.miniDrag = false; });

const chatIn = $('chatin');
window.addEventListener('keydown', (e) => {
  if (S.mode !== 'game') return;
  if (document.activeElement === chatIn) {
    if (e.key === 'Enter') {
      const t = chatIn.value.trim(); chatIn.value = ''; chatIn.hidden = true; chatIn.blur();
      if (t) { const all = /^\/(todos|all)\s+/i.test(t); sendCmd({ c: 'chat', text: t.replace(/^\/(todos|all)\s+/i, ''), all }); }
    } else if (e.key === 'Escape') { chatIn.value = ''; chatIn.hidden = true; chatIn.blur(); }
    return;
  }
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (k === 'Tab') { e.preventDefault(); S.keys.add('Tab'); return; }
  if (k === 'Enter') { chatIn.hidden = false; chatIn.focus(); e.preventDefault(); return; }
  if (k === 'Escape') { if (S.aim) S.aim = null; else if (S.shopOpen) toggleShop(false); else gameMenu($('ingame-menu').hidden); return; }
  if (e.repeat) return;
  S.keys.add(k);
  const slot = { q: 0, w: 1, e: 2, r: 3 }[k];
  if (slot !== undefined) {
    e.preventDefault();
    // Shift+Q/W/E/R ranks up (Ctrl+W would close the browser tab).
    if (e.shiftKey || e.ctrlKey) { sendCmd({ c: 'lvl', s: slot }); return; }
    const me = S.me; if (!me) return;
    if (!me.ranks || !me.ranks[slot]) { castNow(slot); return; }
    const sh = abilityShape(me.def, slot, me.ranks ? me.ranks[slot] : 1);
    if (S.quick || sh.mode === 'self') { castNow(slot); return; }
    S.aim = { s: slot, t0: performance.now() }; S.aimUsed = false;
    return;
  }
  if (k === 'a') { S.amove = true; return; }
  if (k === 's') { sendCmd({ c: 'stop' }); S.amove = false; return; }
  if (k === 'b') { sendCmd({ c: 'recall' }); return; }
  if (k === 'p') { toggleShop(); return; }
  if (k === 'y') { S.lock = !S.lock; localStorage.setItem('brasa.lock', S.lock ? '1' : '0'); $('optLock').checked = S.lock; hud.hint(S.lock ? 'Câmera presa no herói.' : 'Câmera livre: leve o mouse pra borda. Espaço centraliza.', 1800); return; }
  if (k === 'd' || k === 'f') { castSpellNow(k === 'f' ? 1 : 0); return; }
  if (k === '4') { wardNow(); return; }
  { const slot = ['1', '2', '3', '5', '6', '7'].indexOf(k); if (slot >= 0) { sendCmd({ c: 'use', slot }); return; } }
  if (k === ' ') { e.preventDefault(); return; }
});
window.addEventListener('keyup', (e) => {
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  S.keys.delete(k);
  if (k === 'Tab') { S.boardT = 0; hud.board(S.V, S.me, false); return; }
  const slot = { q: 0, w: 1, e: 2, r: 3 }[k];
  if (slot !== undefined && S.aim && S.aim.s === slot && !S.aimUsed) { S.aim = null; castNow(slot); }
});
window.addEventListener('blur', () => { S.keys.clear(); S.mouse.rDown = false; S.aim = null; hud.board(S.V, S.me, false); });

function toggleShop(open) {
  if (open === undefined) open = !S.shopOpen;
  S.shopOpen = open;
  hud.toggleShop(open, S.me, st);
}

// Practice against bots pauses while the menu is open; online games keep running.
function canPause() { return S.role === 'solo' && !!S.G && !S.ended; }
function gameMenu(open) {
  $('ingame-menu').hidden = !open;
  S.paused = open && canPause();
  $('menutitle').textContent = S.paused ? 'Jogo pausado' : 'Pausa? Online não tem pausa.';
  if (!S.paused) { S.lastReal = performance.now(); S.acc = 0; }
}
$('menubtn').onclick = () => gameMenu($('ingame-menu').hidden);
$('resume').onclick = () => gameMenu(false);
$('quit').onclick = () => { gameMenu(false); leaveAll(); history.replaceState(null, '', location.pathname); show('menu'); S.mode = 'menu'; };
$('optFog').onchange = (e) => { S.fog = e.target.checked; };
$('optLock').onchange = (e) => { S.lock = e.target.checked; localStorage.setItem('brasa.lock', S.lock ? '1' : '0'); };
$('optQuick').onchange = (e) => { S.quick = e.target.checked; localStorage.setItem('brasa.quick', S.quick ? '1' : '0'); };
$('optMute').onchange = (e) => { setMuted(e.target.checked); };

// ---------------------------------------------------------------- events from the simulation
function heroName(id) {
  const h = S.V && S.V.ents.find((e) => e.id === id && e.kind === 'hero');
  return h ? `<span class="${h.team ? 'r' : 'b'}">${esc(h.name)}</span> <span style="color:#998">(${esc(h.def.name)})</span>` : '';
}
function feedSys(html) { if (S.mode === 'game') hud.feed(html); }
const MULTI = { 2: 'ABATE DUPLO!', 3: 'ABATE TRIPLO!', 4: 'ABATE QUÁDRUPLO!', 5: 'BRASA TOTAL!' };
const STREAK = { 3: 'Pegando fogo!', 5: 'Incendiando o mapa!', 7: 'Ninguém apaga!' };
function handleFx(f) {
  const V = S.V, me = S.me, team = me ? me.team : 0;
  if (f.k === 'ward' && f.team !== team) return;
  if (V) R.event(f, V, me, team);
  const mine = me && (f.id === me.id || f.s === me.id);
  switch (f.k) {
    case 'dmg': if (me && f.id === me.id && f.v > 15) sfx.hurt(); else if (me && f.s === me.id) sfx.hit(f.c === 3); break;
    case 'cast': if (me && f.id === me.id) { if (f.s === 3) sfx.ult(); else sfx.cast(f.s); } else if (me && V) { const u = V.ents.find((e) => e.id === f.id); if (u && Math.hypot(u.x - me.x, u.y - me.y) < 1200 && f.s === 3) sfx.ult(); } break;
    case 'lvl': if (me && f.id === me.id) { sfx.level(); if (f.l === 6) hud.hint('Nível 6! Sua habilidade R pode ser liberada: aperte o + em cima dela.', 4000); } break;
    case 'gold': if (me && f.id === me.id && f.v >= 15) sfx.gold(); break;
    case 'buy': if (mine) sfx.buy(); break;
    case 'recall': if (mine) sfx.recall(); break;
    case 'nomana': if (mine) sfx.error(); break;
    case 'spell': if (mine) sfx.cast(f.s === 'pulo' ? 2 : 1); break;
    case 'ward': if (mine) sfx.click(); break;
    case 'die': if ((f.kd === 'tower' || f.kd === 'core') && me && V && Math.hypot(f.x - me.x, f.y - me.y) < 2500) sfx.boom(); break;
    case 'kill': {
      const killer = f.a ? heroName(f.a) : `<span style="color:#ccc">${f.src === 'tower' ? 'Uma torre' : f.src === 'minion' ? 'As tropas' : f.src === 'neutral' ? 'Um monstro' : 'O ambiente'}</span>`;
      hud.feed(`${killer} ${!f.a && f.src === 'minion' ? 'abateram' : 'abateu'} ${heroName(f.v)}`);
      const kv = V && V.ents.find((e) => e.id === f.a), vv = V && V.ents.find((e) => e.id === f.v);
      if (me && f.v === me.id) { sfx.death(); hud.killedBy = kv ? kv.name + ' (' + kv.def.name + ')' : f.src === 'tower' ? 'uma torre' : f.src === 'minion' ? 'as tropas' : f.src === 'neutral' ? 'um monstro' : ''; } else if (me && (f.a === me.id || (f.as || []).includes(me.id))) sfx.kill();
      const kn = kv ? kv.name : '', vn = vv ? vv.name : '';
      if (f.first) hud.announce('PRIMEIRO SANGUE!', kn ? kn + ' abriu o placar' : '');
      else if (f.multi >= 2) hud.announce(MULTI[Math.min(5, f.multi)], kn);
      else if (f.shut) hud.announce('APAGOU A CHAMA!', kn + ' parou ' + vn);
      else if (STREAK[f.streak]) hud.announce(STREAK[f.streak], kn);
      else if (me && f.a === me.id) hud.announce('Você abateu ' + vn + '!', '', 1600);

      break;
    }
    case 'feed': {
      if (f.m === 'tower') {
        const ours = f.team === team;
        hud.feed(`${f.a ? heroName(f.a) : `<span class="${f.team ? 'r' : 'b'}">Time ${f.team ? 'Vermelho' : 'Azul'}</span>`} derrubou uma torre ${f.tier === 3 ? 'da base' : ''}`);
        hud.announce(ours ? 'Torre inimiga derrubada!' : 'Perdemos uma torre!', '', 2000);
        if (!ours) sfx.alert();
      } else if (f.m === 'boss') { hud.feed(`${heroName(f.a)} derrotou o <b>${esc(f.n)}</b>!`); hud.announce(f.team === team ? 'O Mapinguari é nosso!' : 'Eles pegaram o Mapinguari!', f.b || ''); }
      else if (f.m === 'buff') { if (f.team === team) hud.feed(`${heroName(f.a)} pegou <b>${esc(f.b)}</b>`); }
      else if (f.m === 'steal') { hud.feed(`${heroName(f.a)} roubou o buff de ${heroName(f.v)}`); }
      break;
    }
    case 'camp': if (f.kd === 'boss') { hud.announce('O Mapinguari despertou!', 'No rio, perto da rota de baixo. Derrote em time.', 3200); sfx.alert(); } else if (f.n === 'Fogaréu') hud.feed('O <b>Fogaréu</b> acendeu no rio.'); break;
    case 'chat': {
      if (!f.all && f.team !== team && f.team !== -1) break;
      const who = f.sys ? '<i style="color:#ffd36b">Sistema</i>' : heroName(f.id);
      hud.chat(`${f.all && !f.sys ? '<span style="color:#ccc">[Todos]</span> ' : ''}${who}: ${esc(f.m)}`);
      break;
    }
    case 'ping': if (f.team === team) { S.pings.push({ x: f.x, y: f.y, t: performance.now() / 1000 }); sfx.alert(); } break;
    case 'over': break;
  }
}

// Leaving mid-match asks first (the host leaving ends the room for everyone).
window.addEventListener('beforeunload', (e) => { if (S.mode === 'game' && !S.ended) { e.preventDefault(); e.returnValue = ''; } });
window.addEventListener('pagehide', () => { if (S.client) S.client.close(); if (S.host) S.host.close(); });

// Fullscreen with the keyboard locked, so browser shortcuts don't steal game keys.
function goFull() {
  const d = document.documentElement;
  if (document.fullscreenElement || !d.requestFullscreen) return;
  d.requestFullscreen({ navigationUI: 'hide' }).then(() => { if (navigator.keyboard && navigator.keyboard.lock) navigator.keyboard.lock().catch(() => {}); }).catch(() => {});
}
function wantFull() { return localStorage.getItem('brasa.full') !== '0'; }
$('optFull').checked = wantFull();
$('optFull').onchange = (e) => { localStorage.setItem('brasa.full', e.target.checked ? '1' : '0'); if (e.target.checked) goFull(); else if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); };
$('fullbtn').onclick = () => { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); else goFull(); };

// Debug hooks for automated tests.
window.__brasa = { S, D, R, startLobby, startGame, joinRoom, sendCmd, step: () => tick() };
