// Brasa: HUD, shop, scoreboard, lobby and the icons they use (all drawn in code).
import { ART, TEAM } from './render.js';
import { rv, buyPlan } from './sim.js';
import { SPELLS, WARD } from './data/spells.js';
const SPELL = new Map(SPELLS.map((x) => [x.id, x]));

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const KEYS = ['Q', 'W', 'E', 'R'];
// Item slots use the LoL layout: 1 2 3 5 6 7, with the ward on 4.
export const ITEM_KEYS = ['1', '2', '3', '5', '6', '7'];
const ROLE = { tanque: 'Tanque', lutador: 'Lutador', mago: 'Mago', atirador: 'Atirador', suporte: 'Suporte', assassino: 'Assassino' };
export { esc, ROLE };
const fmt = (n) => (Math.round(n * 10) / 10).toString().replace('.', ',');
const ranks = (v) => (Array.isArray(v) ? v.map(fmt).join('/') : fmt(v ?? 0));

// ---------------------------------------------------------------- icons
const iconCache = new Map();
function cv(size) { const c = document.createElement('canvas'); c.width = c.height = size; return c; }

export function portrait(def, size = 96) {
  const key = 'p' + def.id + size;
  if (!iconCache.has(key)) {
    const c = cv(size), g = c.getContext('2d');
    try { ART.heroPortrait(g, def, size); } catch (e) { g.fillStyle = def.colors.main; g.fillRect(0, 0, size, size); }
    iconCache.set(key, c);
  }
  return iconCache.get(key);
}
export function clearIcons() { iconCache.clear(); }
export function copyCanvas(src, size) { const c = cv(size || src.width); c.getContext('2d').drawImage(src, 0, 0, c.width, c.height); return c; }

function glyph(g, kind, s, col) {
  g.save(); g.translate(s / 2, s / 2); g.strokeStyle = col; g.fillStyle = col; g.lineWidth = s * 0.07; g.lineCap = g.lineJoin = 'round';
  const u = s * 0.3;
  switch (kind) {
    case 'projectile': g.beginPath(); g.moveTo(-u, u); g.lineTo(u, -u); g.stroke(); g.beginPath(); g.moveTo(u, -u); g.lineTo(u * 0.2, -u); g.lineTo(u, -u * 0.2); g.closePath(); g.fill(); for (let i = 1; i < 3; i++) { g.globalAlpha = 0.5 / i; g.beginPath(); g.arc(-u - i * 6, u + i * 6, s * 0.05, 0, 7); g.fill(); } break;
    case 'circle': for (let i = 0; i < 3; i++) { g.globalAlpha = 1 - i * 0.3; g.beginPath(); g.arc(0, 0, u * (0.4 + i * 0.35), 0, 7); g.stroke(); } break;
    case 'cone': g.beginPath(); g.moveTo(-u, u * 0.6); g.arc(-u, u * 0.6, u * 2, -1.25, -0.3); g.closePath(); g.globalAlpha = 0.5; g.fill(); g.globalAlpha = 1; g.stroke(); break;
    case 'dash': for (let i = 0; i < 3; i++) { g.globalAlpha = 0.4 + i * 0.3; g.beginPath(); g.moveTo(-u + i * u * 0.6, -u * 0.8); g.lineTo(-u * 0.4 + i * u * 0.6, 0); g.lineTo(-u + i * u * 0.6, u * 0.8); g.stroke(); } break;
    case 'blink': for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4, r = i % 2 ? u * 0.45 : u; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * r, Math.sin(a) * r); g.stroke(); } break;
    case 'zone': g.beginPath(); for (let a = 0; a < 12; a += 0.2) { const r = (a / 12) * u * 1.1; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.stroke(); break;
    case 'shield': g.beginPath(); g.moveTo(0, -u); g.quadraticCurveTo(u, -u * 0.8, u, -u * 0.2); g.quadraticCurveTo(u * 0.8, u * 0.7, 0, u * 1.05); g.quadraticCurveTo(-u * 0.8, u * 0.7, -u, -u * 0.2); g.quadraticCurveTo(-u, -u * 0.8, 0, -u); g.globalAlpha = 0.5; g.fill(); g.globalAlpha = 1; g.stroke(); break;
    case 'heal': g.fillRect(-u * 0.25, -u, u * 0.5, u * 2); g.fillRect(-u, -u * 0.25, u * 2, u * 0.5); break;
    case 'buff': g.beginPath(); g.moveTo(-u, u * 0.3); g.lineTo(0, -u * 0.7); g.lineTo(u, u * 0.3); g.stroke(); g.beginPath(); g.moveTo(-u, u); g.lineTo(0, 0); g.lineTo(u, u); g.stroke(); break;
    case 'nextAttack': g.beginPath(); g.moveTo(-u, u); g.lineTo(u * 0.7, -u * 0.7); g.stroke(); g.beginPath(); g.moveTo(u * 0.2, -u); g.lineTo(u, -u); g.lineTo(u, -u * 0.2); g.stroke(); g.beginPath(); g.arc(u * 0.6, -u * 0.6, u * 0.5, 0, 7); g.globalAlpha = 0.35; g.fill(); break;
    default: g.beginPath(); g.arc(0, 0, u * 0.6, 0, 7); g.fill();
  }
  g.restore();
}
function mainKind(effects) {
  for (const e of effects || []) if (['projectile', 'circle', 'cone', 'dash', 'blink', 'zone', 'nextAttack'].includes(e.type)) return e.type;
  for (const e of effects || []) if (['shield', 'heal', 'buff'].includes(e.type)) return e.type;
  return 'x';
}
export function abilityIcon(def, s, size = 96) {
  const key = 'a' + def.id + s + size;
  if (iconCache.has(key)) return iconCache.get(key);
  const c = cv(size), g = c.getContext('2d');
  const isP = s === 'p';
  const ab = isP ? def.passive : def.abilities[s];
  const gr = g.createLinearGradient(0, 0, size, size);
  gr.addColorStop(0, def.colors.main); gr.addColorStop(1, shade(def.colors.main, -0.55));
  g.fillStyle = gr; g.fillRect(0, 0, size, size);
  g.fillStyle = 'rgba(0,0,0,.18)'; g.beginPath(); g.arc(size * 0.5, size * 0.5, size * 0.42, 0, 7); g.fill();
  glyph(g, isP ? (ab.effects && ab.effects[0] ? mainKind(ab.effects) : 'x') : mainKind(ab.effects), size, s === 3 ? '#fff4c2' : def.colors.accent);
  if (s === 3) { g.strokeStyle = '#ffd36b'; g.lineWidth = size * 0.06; g.strokeRect(size * 0.03, size * 0.03, size * 0.94, size * 0.94); }
  iconCache.set(key, c);
  return c;
}
const SPELL_LOOK = { pulo: ['#f6d34a', '#4a3a08', 'blink'], folego: ['#5fd37a', '#0d3a1a', 'heal'], ticao: ['#ff7a2f', '#3e1404', 'flame'], disparada: ['#8fd8ff', '#0d2a3e', 'dash'], couro: ['#d9b77a', '#3a2a10', 'shield'], facao: ['#c8ff7a', '#23360a', 'blade'], ward: ['#ffd36b', '#2a2010', 'eye'] };
export function spellIcon(id, size = 64) {
  const key = 's' + id + size;
  if (iconCache.has(key)) return iconCache.get(key);
  const [hi, lo, kind] = SPELL_LOOK[id] || ['#ccc', '#222', 'x'];
  const c = cv(size), g = c.getContext('2d');
  const gr = g.createRadialGradient(size * 0.5, size * 0.4, size * 0.05, size * 0.5, size * 0.5, size * 0.7);
  gr.addColorStop(0, shade(hi, -0.2)); gr.addColorStop(1, lo);
  g.fillStyle = gr; g.fillRect(0, 0, size, size);
  const u = size * 0.3;
  if (kind === 'flame') {
    g.save(); g.translate(size / 2, size / 2); g.fillStyle = hi;
    g.beginPath(); g.moveTo(0, -u * 1.2); g.quadraticCurveTo(u * 1.1, -u * 0.1, u * 0.6, u * 0.8); g.quadraticCurveTo(0, u * 1.3, -u * 0.6, u * 0.8); g.quadraticCurveTo(-u * 1.1, -u * 0.1, 0, -u * 1.2); g.fill();
    g.fillStyle = '#ffe9a0'; g.beginPath(); g.moveTo(0, -u * 0.2); g.quadraticCurveTo(u * 0.5, u * 0.4, 0, u * 0.9); g.quadraticCurveTo(-u * 0.5, u * 0.4, 0, -u * 0.2); g.fill(); g.restore();
  } else if (kind === 'blade') {
    g.save(); g.translate(size / 2, size / 2); g.rotate(-0.7); g.fillStyle = hi;
    g.beginPath(); g.moveTo(-u * 0.2, -u * 1.3); g.quadraticCurveTo(u * 0.5, -u * 0.6, u * 0.25, u * 0.5); g.lineTo(-u * 0.2, u * 0.5); g.closePath(); g.fill();
    g.fillStyle = '#6b4424'; g.fillRect(-u * 0.25, u * 0.5, u * 0.45, u * 0.8); g.restore();
  } else if (kind === 'eye') {
    g.save(); g.translate(size / 2, size / 2); g.fillStyle = '#6b4a2a'; g.fillRect(-u * 0.18, -u * 0.6, u * 0.36, u * 1.8);
    g.fillStyle = hi; g.beginPath(); g.ellipse(0, -u * 0.55, u * 0.8, u * 0.45, 0, 0, 7); g.fill();
    g.fillStyle = '#1a1208'; g.beginPath(); g.arc(0, -u * 0.55, u * 0.22, 0, 7); g.fill(); g.restore();
  } else glyph(g, kind, size, hi);
  g.strokeStyle = 'rgba(0,0,0,.5)'; g.lineWidth = 2; g.strokeRect(1, 1, size - 2, size - 2);
  iconCache.set(key, c);
  return c;
}
export function spellTip(id, extra) {
  const sp = SPELL.get(id);
  if (id === 'ward') return `<h4>${WARD.name} <small>(4)</small></h4><div class="m">${WARD.charges} cargas · recarrega a cada ${WARD.recharge} s · dura ${WARD.life} s</div><p>Finca uma tocaia que vê ao redor por ${WARD.life} s. O inimigo só enxerga a tocaia chegando bem perto, e ela cai com ${WARD.hits} ataques básicos.</p>${extra ? `<p class="m">${extra}</p>` : ''}`;
  if (!sp) return '';
  return `<h4>${esc(sp.name)}</h4><div class="m">Recarga ${sp.cd} s${sp.range ? ' · Alcance ' + sp.range : ''}</div><p>${esc(sp.desc)}</p>${extra ? `<p class="m">${extra}</p>` : ''}`;
}
const STATCOL = { ad: '#ff8a3d', ap: '#b06bff', hp: '#58d36b', mana: '#4aa3ff', armor: '#c9b48a', mr: '#4fd8c8', as: '#ffd23d', ms: '#e0a070', crit: '#ff5050', lifesteal: '#e04070', haste: '#8ad8ff', apen: '#ff5a2a', mpen: '#d04aff' };
export function itemIcon(it, size = 64) {
  const key = 'i' + it.id + size;
  if (iconCache.has(key)) return iconCache.get(key);
  const c = cv(size), g = c.getContext('2d');
  const st = Object.entries(it.stats || {}).sort((a, b) => b[1] * (b[0] === 'hp' ? 0.1 : b[0] === 'mana' ? 0.08 : b[0] === 'as' || b[0] === 'crit' || b[0] === 'lifesteal' ? 100 : 1) - a[1] * (a[0] === 'hp' ? 0.1 : a[0] === 'mana' ? 0.08 : a[0] === 'as' || a[0] === 'crit' || a[0] === 'lifesteal' ? 100 : 1));
  const main = it.use ? 'use' : st.length ? st[0][0] : 'hp';
  const col = it.use ? '#e0b060' : STATCOL[main] || '#aaa';
  const gr = g.createRadialGradient(size * 0.35, size * 0.3, 2, size * 0.5, size * 0.5, size * 0.75);
  gr.addColorStop(0, shade(col, 0.25)); gr.addColorStop(1, shade(col, -0.75));
  g.fillStyle = gr; g.fillRect(0, 0, size, size);
  const second = st[1] ? STATCOL[st[1][0]] : null;
  if (second) { g.fillStyle = second; g.globalAlpha = 0.5; g.beginPath(); g.moveTo(size, size * 0.55); g.lineTo(size, size); g.lineTo(size * 0.55, size); g.fill(); g.globalAlpha = 1; }
  g.save(); g.translate(size / 2, size / 2); const u = size * 0.26; g.fillStyle = '#fff8e8'; g.strokeStyle = '#fff8e8'; g.lineWidth = size * 0.07; g.lineCap = 'round';
  if (main === 'use') { g.fillRect(-u * 0.35, -u * 1.1, u * 0.7, u * 0.5); g.beginPath(); g.arc(0, u * 0.25, u * 0.8, 0, 7); g.fill(); }
  else if (main === 'ad') { g.beginPath(); g.moveTo(-u, u); g.lineTo(u, -u); g.stroke(); g.beginPath(); g.moveTo(-u * 0.9, u * 0.2); g.lineTo(-u * 0.2, u * 0.9); g.stroke(); }
  else if (main === 'ap') { g.beginPath(); g.arc(0, 0, u * 0.75, 0, 7); g.fill(); g.fillStyle = col; g.beginPath(); g.arc(-u * 0.2, -u * 0.2, u * 0.25, 0, 7); g.fill(); }
  else if (main === 'hp') { g.beginPath(); g.moveTo(0, u); g.bezierCurveTo(-u * 1.4, -u * 0.1, -u * 0.5, -u * 1.2, 0, -u * 0.4); g.bezierCurveTo(u * 0.5, -u * 1.2, u * 1.4, -u * 0.1, 0, u); g.fill(); }
  else if (main === 'armor' || main === 'mr') { g.beginPath(); g.moveTo(0, -u); g.lineTo(u, -u * 0.5); g.lineTo(u * 0.8, u * 0.4); g.lineTo(0, u); g.lineTo(-u * 0.8, u * 0.4); g.lineTo(-u, -u * 0.5); g.closePath(); g.fill(); }
  else if (main === 'as') { g.beginPath(); g.moveTo(u * 0.2, -u); g.lineTo(-u * 0.5, u * 0.1); g.lineTo(0, u * 0.1); g.lineTo(-u * 0.2, u); g.lineTo(u * 0.5, -u * 0.1); g.lineTo(0, -u * 0.1); g.closePath(); g.fill(); }
  else if (main === 'ms') { g.beginPath(); g.moveTo(-u * 0.5, -u); g.lineTo(0, -u); g.lineTo(0, u * 0.3); g.lineTo(u, u * 0.5); g.lineTo(u, u); g.lineTo(-u * 0.5, u); g.closePath(); g.fill(); }
  else if (main === 'mana') { g.beginPath(); g.moveTo(0, -u); g.quadraticCurveTo(u, u * 0.2, 0, u); g.quadraticCurveTo(-u, u * 0.2, 0, -u); g.fill(); }
  else { g.beginPath(); g.arc(0, 0, u * 0.6, 0, 7); g.fill(); }
  g.restore();
  if (it.tier >= 3) { g.strokeStyle = '#ffd36b'; g.lineWidth = size * 0.05; g.strokeRect(size * 0.025, size * 0.025, size * 0.95, size * 0.95); }
  iconCache.set(key, c);
  return c;
}
function shade(hex, k) {
  const n = parseInt(String(hex).replace('#', '').slice(0, 6).padEnd(6, '0'), 16);
  let r = (n >> 16) & 255, gg = (n >> 8) & 255, b = n & 255;
  const f = (v) => Math.round(k >= 0 ? v + (255 - v) * k : v * (1 + k));
  r = f(r); gg = f(gg); b = f(b);
  return '#' + ((1 << 24) | (r << 16) | (gg << 8) | b).toString(16).slice(1);
}

// ---------------------------------------------------------------- tooltips
const tip = () => $('tip');
export function tipOn(el, html) {
  el.addEventListener('mouseenter', () => { const h = typeof html === 'function' ? html() : html; if (!h) return; tip().innerHTML = h; tip().hidden = false; place(el); });
  el.addEventListener('mouseleave', () => { tip().hidden = true; });
}
function place(el) {
  const r = el.getBoundingClientRect(), t = tip();
  const w = t.offsetWidth, h = t.offsetHeight;
  let x = r.left + r.width / 2 - w / 2, y = r.top - h - 10;
  if (y < 6) y = r.bottom + 10;
  x = Math.max(6, Math.min(window.innerWidth - w - 6, x));
  t.style.left = x + 'px'; t.style.top = y + 'px';
}
export function hideTip() { tip().hidden = true; }

export function abilityTip(def, s, rank) {
  if (s === 'p') return `<h4>${esc(def.passive.name)}</h4><div class="m">Passiva</div><p>${esc(def.passive.desc)}</p>`;
  const ab = def.abilities[s];
  return `<h4>${esc(ab.name)} <small>(${KEYS[s]})</small></h4><div class="m">Nível ${rank || 0}/${ab.maxRank || 3} · Recarga ${ranks(ab.cd)} s · Mana ${ranks(ab.mana)}${ab.range ? ' · Alcance ' + ab.range : ''}</div><p>${esc(ab.desc)}</p>${s === 3 ? '<p class="m">Liberada no nível 6 (sobe também no 9 e no 11).</p>' : ''}`;
}
const STATNAME = { ad: 'ataque', ap: 'poder', hp: 'vida', mana: 'mana', armor: 'armadura', mr: 'resistência mágica', as: 'vel. de ataque', ms: 'velocidade', crit: 'crítico', lifesteal: 'roubo de vida', haste: 'aceleração', apen: 'perfuração física', mpen: 'perfuração mágica' };
export function statLine(stats) {
  return Object.entries(stats || {}).map(([k, v]) => '+' + (['as', 'crit', 'lifesteal', 'apen', 'mpen'].includes(k) ? Math.round(v * 100) + '%' : v) + ' ' + (STATNAME[k] || k)).join(' · ');
}
export function itemTip(it, extra) {
  return `<h4>${esc(it.name)}</h4><div class="m">${it.cost} de ouro${extra ? ' · ' + extra : ''}</div><p class="st">${esc(statLine(it.stats))}</p>${it.passive ? `<p><b>${esc(it.passive.name)}:</b> ${esc(it.passive.desc || '')}</p>` : ''}<p>${esc(it.desc || '')}</p>`;
}

// ---------------------------------------------------------------- HUD
export class HUD {
  constructor(data, act) {
    this.D = data; this.act = act; this.def = null; this.lastKey = ''; this.feedN = 0;
    this.shopTab = 'rec'; this.shopSel = null; this.annT = 0;
    $('shopbtn').onclick = () => act.toggleShop();
    $('shopx').onclick = () => act.toggleShop(false);
    $('recallbtn').onclick = () => act.cmd({ c: 'recall' });
    tipOn($('recallbtn'), '<h4>Voltar à base (B)</h4><p>Canaliza por 4 s. Andar, atacar ou levar dano cancela.</p>');
    tipOn($('shopbtn'), '<h4>Loja (P)</h4><p>Só dá pra comprar dentro da sua base. Botão direito num item compra direto.</p>');
  }
  build(def) {
    this.def = def;
    const pc = $('portrait'); const g = pc.getContext('2d'); g.clearRect(0, 0, pc.width, pc.height); g.drawImage(portrait(def, 168), 0, 0);
    const box = $('abil'); box.innerHTML = '';
    const mk = (s) => {
      const d = document.createElement('div'); d.className = 'ab' + (s === 'p' ? ' pas' : '');
      d.appendChild(copyCanvas(abilityIcon(def, s, 96)));
      if (s !== 'p') {
        d.insertAdjacentHTML('beforeend', `<div class="cd"></div><div class="k">${KEYS[s]}</div><div class="mc"></div><div class="pips"></div><button class="up" hidden>+</button>`);
        d.querySelector('.up').onclick = (ev) => { ev.stopPropagation(); this.act.cmd({ c: 'lvl', s }); };
        d.onmousedown = (ev) => { if (ev.button === 0 && (ev.ctrlKey || ev.target.classList.contains('up'))) this.act.cmd({ c: 'lvl', s }); };
      }
      tipOn(d, () => abilityTip(def, s, s === 'p' ? 0 : this.me ? this.me.ranks[s] : 0));
      box.appendChild(d);
      return d;
    };
    this.pasEl = mk('p');
    this.abEls = [0, 1, 2, 3].map(mk);
    // Player spells on D and F.
    const spBox = document.createElement('div'); spBox.className = 'spells';
    this.spEls = [0, 1].map((k) => {
      const d = document.createElement('div'); d.className = 'ab sp';
      d.innerHTML = `<canvas width="44" height="44"></canvas><div class="cd"></div><div class="k">${k ? 'F' : 'D'}</div>`;
      d.onclick = () => this.act.spell && this.act.spell(k);
      tipOn(d, () => (this.me && this.me.spells ? spellTip(this.me.spells[k], 'tecla ' + (k ? 'F' : 'D')) : ''));
      spBox.appendChild(d);
      return d;
    });
    this.spKey = '';
    box.appendChild(spBox);
    const inv = $('inv'); inv.innerHTML = '';
    this.invEls = [];
    const wardEl = document.createElement('div'); wardEl.className = 'slotI ward';
    wardEl.appendChild(copyCanvas(spellIcon('ward', 44)));
    wardEl.insertAdjacentHTML('beforeend', '<div class="cd"></div><div class="k">4</div><div class="n"></div>');
    wardEl.onclick = () => this.act.ward && this.act.ward();
    tipOn(wardEl, () => spellTip('ward'));
    this.wardEl = wardEl;
    for (let i = 0; i < 6; i++) {
      if (i === 3) inv.appendChild(wardEl);
      const d = document.createElement('div'); d.className = 'slotI'; d.dataset.i = i;
      d.onclick = () => this.act.cmd({ c: 'use', slot: i });
      d.oncontextmenu = (ev) => { ev.preventDefault(); if (this.shopOpen) this.act.cmd({ c: 'sell', slot: i }); };
      tipOn(d, () => { const id = this.me && this.me.items[i]; const it = id && this.D.items.get(id); return it ? itemTip(it, 'tecla ' + ITEM_KEYS[i] + (this.shopOpen ? ' · botão direito vende por ' + Math.floor(it.cost * 0.6) : '')) : ''; });
      inv.appendChild(d); this.invEls.push(d);
    }
    this.invKey = '';
  }
  update(V, me, st) {
    this.me = me;
    if (!me) return;
    const t = V.t;
    $('clock').textContent = Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
    $('sB').textContent = V.score[0]; $('sR').textContent = V.score[1];
    $('tB').textContent = V.towersDown[0]; $('tR').textContent = V.towersDown[1];
    // Bars.
    const hp = Math.max(0, me.hp), shield = me.shield || 0, tot = Math.max(me.maxHp, hp + shield);
    const hpb = document.querySelector('.bar.hp');
    hpb.querySelector('i').style.width = (hp / tot) * 100 + '%';
    const b = hpb.querySelector('b'); b.style.left = (hp / tot) * 100 + '%'; b.style.width = (shield / tot) * 100 + '%';
    hpb.querySelector('span').textContent = Math.ceil(hp) + ' / ' + Math.round(me.maxHp) + (shield >= 1 ? ' (+' + Math.round(shield) + ')' : '');
    const mpb = document.querySelector('.bar.mp');
    mpb.querySelector('i').style.width = (me.maxMana ? (me.mana / me.maxMana) * 100 : 0) + '%';
    mpb.querySelector('span').textContent = Math.floor(me.mana) + ' / ' + Math.round(me.maxMana);
    $('plvl').textContent = me.level;
    const xp0 = st.xpThis(me.level), xp1 = st.xpNext(me.level);
    $('xpbar').firstElementChild.style.width = (me.level >= 12 ? 100 : Math.max(0, Math.min(100, ((me.xp - xp0) / (xp1 - xp0)) * 100))) + '%';
    $('gold').textContent = Math.floor(me.gold);
    // Abilities.
    for (let s = 0; s < 4; s++) {
      const el = this.abEls[s], ab = this.def.abilities[s], rank = me.ranks[s];
      const cd = me.cds[s], max = (me.cdMax && me.cdMax[s]) || 1;
      el.classList.toggle('off', !rank);
      const cost = rank ? rv(ab.mana, rank) || 0 : 0;
      el.classList.toggle('nomana', !!rank && me.maxMana > 0 && me.mana < cost);
      el.classList.toggle('ready', !!rank && cd <= 0);
      const c = el.querySelector('.cd');
      c.style.setProperty('--p', cd > 0 ? Math.min(1, cd / max) : 0);
      c.textContent = cd > 0 ? (cd < 1 ? cd.toFixed(1) : Math.ceil(cd)) : '';
      el.querySelector('.mc').textContent = rank && cost ? cost : '';
      const maxR = ab.maxRank || 3;
      const pk = rank + '/' + maxR;
      if (el._pk !== pk) { el._pk = pk; el.querySelector('.pips').innerHTML = Array.from({ length: maxR }, (_, i) => `<i class="${i < rank ? 'on' : ''}"></i>`).join(''); }
      el.querySelector('.up').hidden = !st.canRank(me, s);
    }
    // Spells and ward.
    if (me.spells && this.spEls) {
      const sk = me.spells.join(',');
      if (sk !== this.spKey) { this.spKey = sk; this.spEls.forEach((d, k) => { const c = d.querySelector('canvas'); const g = c.getContext('2d'); g.clearRect(0, 0, 44, 44); g.drawImage(spellIcon(me.spells[k], 44), 0, 0); }); }
      this.spEls.forEach((d, k) => {
        const left = (me.spellCd && me.spellCd[k]) || 0, sp = SPELL.get(me.spells[k]);
        const c = d.querySelector('.cd');
        c.style.setProperty('--p', left > 0 && sp ? Math.min(1, left / sp.cd) : 0);
        c.textContent = left > 0 ? Math.ceil(left) : '';
        d.classList.toggle('ready', left <= 0);
      });
    }
    if (this.wardEl) {
      const ch = me.wardCh || 0, nx = me.wardNext || 0;
      this.wardEl.querySelector('.n').textContent = ch;
      this.wardEl.querySelector('.cd').style.setProperty('--p', ch < 1 && nx > 0 ? Math.min(1, nx / WARD.recharge) : 0);
      this.wardEl.classList.toggle('empty', ch < 1);
    }
    // Items.
    const ik = me.items.join(',') + '|' + (me.charges || []).join(',');
    if (ik !== this.invKey) {
      this.invKey = ik;
      this.invEls.forEach((d, i) => {
        d.innerHTML = '';
        const id = me.items[i], it = id && this.D.items.get(id);
        if (it) d.appendChild(copyCanvas(itemIcon(it, 64)));
        d.insertAdjacentHTML('beforeend', `<div class="k">${ITEM_KEYS[i]}</div>${it && it.use ? `<div class="cd"></div>${it.stack ? `<div class="n">${(me.charges && me.charges[i]) || 1}</div>` : ''}` : ''}`);
      });
    }
    this.invEls.forEach((d, i) => {
      const id = me.items[i], c = d.querySelector('.cd');
      if (c && me.useCds) { const it = this.D.items.get(id); const left = me.useCds[id] || 0; c.style.setProperty('--p', left > 0 ? left / ((it.use && it.use.cd) || 10) : 0); }
    });
    // Stats.
    if (me.stats) {
      const s = me.stats, k = s.join(',');
      if (k !== this.statKey) {
        this.statKey = k;
        $('statbox').innerHTML = `<span>Ataque</span>${s[0]}<span>Poder</span>${s[1]}<span>Armadura</span>${s[2]}<span>Res. mág.</span>${s[3]}<span>Vel. atq.</span>${String(s[4]).replace('.', ',')}<span>Velocid.</span>${s[5]}${s[6] ? `<span>Crítico</span>${s[6]}%` : ''}${s[8] ? `<span>Aceler.</span>${s[8]}` : ''}`;
      }
    }
    // Buffs.
    const bk = (me.buffsUi || []).map((b) => b[0] + Math.ceil(b[1] / 5)).join(',') + (me.empowered ? '!' : '');
    if (bk !== this.buffKey) {
      this.buffKey = bk;
      $('buffs').innerHTML = (me.empowered ? '<span class="bf">Próximo ataque fortalecido</span>' : '') + (me.buffsUi || []).map((b) => `<span class="bf">${esc(b[0])} ${b[1]}s</span>`).join('');
    }
    // Death.
    const dm = $('deadmsg');
    if (me.dead) { dm.hidden = false; dm.innerHTML = `Você caiu!<small>Renasce em ${Math.ceil(me.respawn || 0)} s. Aproveite pra fazer compras (P).</small>`; }
    else dm.hidden = true;
    if (this.shopOpen) this.refreshShop(me, st);
  }
  hint(text, ms = 3500) {
    const h = $('hint'); h.textContent = text; h.hidden = false;
    clearTimeout(this.hintT); this.hintT = setTimeout(() => { h.hidden = true; }, ms);
  }
  feed(html) {
    const f = $('feed'); const d = document.createElement('div'); d.className = 'fi'; d.innerHTML = html; f.prepend(d);
    while (f.children.length > 6) f.lastChild.remove();
    setTimeout(() => d.remove(), 9000);
  }
  announce(text, sub, ms = 2600) {
    const a = $('announce'); a.innerHTML = `<div class="pop">${esc(text)}${sub ? `<small>${esc(sub)}</small>` : ''}</div>`;
    clearTimeout(this.annT); this.annT = setTimeout(() => { a.innerHTML = ''; }, ms);
  }
  chat(html) {
    const c = $('chatlog'); const d = document.createElement('div'); d.innerHTML = html; c.appendChild(d);
    while (c.children.length > 8) c.firstChild.remove();
    setTimeout(() => d.remove(), 14000);
  }

  // ---------------------------------------------------------- shop
  toggleShop(open, me, st) {
    this.shopOpen = open;
    $('shop').hidden = !open;
    hideTip();
    if (open) { this.renderShopTabs(); this.renderShop(me, st); }
  }
  renderShopTabs() {
    const tabs = [{ id: 'rec', name: 'Recomendados' }, ...this.D.SHOP_TABS];
    const el = $('stabs'); el.innerHTML = '';
    for (const t of tabs) {
      const b = document.createElement('button'); b.textContent = t.name; b.className = t.id === this.shopTab ? 'on' : '';
      b.onclick = () => { this.shopTab = t.id; this.renderShopTabs(); this.renderShop(this.me, this.st); };
      el.appendChild(b);
    }
  }
  renderShop(me, st) {
    this.st = st || this.st;
    me = me || this.me;
    if (!me) return;
    const ids = this.shopTab === 'rec' ? [...(this.D.RECOMMENDED[this.def.role] || []), 'garrafada'] : (this.D.SHOP_TABS.find((t) => t.id === this.shopTab) || { items: [] }).items;
    const grid = $('sgrid'); grid.innerHTML = '';
    this.shopCards = [];
    for (const id of ids) {
      const it = this.D.items.get(id); if (!it) continue;
      const d = document.createElement('div'); d.className = 'it'; d.dataset.id = id;
      d.appendChild(copyCanvas(itemIcon(it, 64)));
      d.insertAdjacentHTML('beforeend', `<div class="nm">${esc(it.name)}</div><div class="c"></div>`);
      d.onclick = () => { this.shopSel = id; this.renderDetail(); this.refreshShop(this.me, this.st, true); };
      d.oncontextmenu = (ev) => { ev.preventDefault(); this.act.buy(id); };
      tipOn(d, () => itemTip(it));
      grid.appendChild(d); this.shopCards.push(d);
    }
    if (!this.shopSel || !ids.includes(this.shopSel)) this.shopSel = ids[0];
    this.renderDetail();
    this.refreshShop(me, st, true);
  }
  planFor(id) { return buyPlan({ items: this.D.items }, { items: this.me.items }, id); }
  refreshShop(me, st, force) {
    if (!me || !this.shopCards) return;
    const key = Math.floor(me.gold) + '|' + me.items.join(',') + '|' + (st && st.inShop(me)) + '|' + this.shopSel;
    if (!force && key === this.shopKey) return;
    this.shopKey = key;
    $('shopnote').textContent = st && st.inShop(me) ? 'Ouro: ' + Math.floor(me.gold) + '. Botão direito compra.' : 'Você precisa estar na base pra comprar (B volta pra base).';
    for (const d of this.shopCards) {
      const p = this.planFor(d.dataset.id);
      d.querySelector('.c').textContent = p ? p.cost : '';
      d.classList.toggle('no', !p || me.gold < p.cost);
      d.classList.toggle('own', me.items.includes(d.dataset.id));
      d.classList.toggle('sel', d.dataset.id === this.shopSel);
    }
    const btn = $('sdet').querySelector('button');
    if (btn) {
      const p = this.planFor(this.shopSel);
      btn.disabled = !p || !p.ok || me.gold < p.cost || !(st && st.inShop(me));
      btn.textContent = p ? 'Comprar por ' + p.cost : 'Comprar';
    }
  }
  renderDetail() {
    const it = this.D.items.get(this.shopSel), el = $('sdet');
    if (!it) { el.innerHTML = ''; return; }
    const used = new Set(this.me ? this.me.items.filter(Boolean) : []);
    const into = [...this.D.items.values()].filter((x) => (x.from || []).includes(it.id));
    el.innerHTML = `<h3>${esc(it.name)}</h3><div class="st">${esc(statLine(it.stats))}</div>${it.passive ? `<p><b>${esc(it.passive.name)}:</b> ${esc(it.passive.desc || '')}</p>` : ''}<p>${esc(it.desc || '')}</p>`;
    if ((it.from || []).length) {
      el.insertAdjacentHTML('beforeend', '<div class="m">Feito de:</div>');
      const tr = document.createElement('div'); tr.className = 'tree';
      for (const c of it.from) { const ci = this.D.items.get(c); if (!ci) continue; const k = copyCanvas(itemIcon(ci, 64)); if (used.has(c)) k.className = 'own'; k.onclick = () => { this.shopSel = c; this.renderDetail(); this.refreshShop(this.me, this.st, true); }; tipOn(k, itemTip(ci)); tr.appendChild(k); }
      el.appendChild(tr);
    }
    if (into.length) {
      el.insertAdjacentHTML('beforeend', '<div class="m">Vira:</div>');
      const tr = document.createElement('div'); tr.className = 'tree';
      for (const ci of into) { const k = copyCanvas(itemIcon(ci, 64)); k.onclick = () => { this.shopSel = ci.id; this.renderDetail(); this.refreshShop(this.me, this.st, true); }; tipOn(k, itemTip(ci)); tr.appendChild(k); }
      el.appendChild(tr);
    }
    const b = document.createElement('button'); b.className = 'hot big'; b.onclick = () => this.act.buy(it.id); el.appendChild(b);
  }

  // ---------------------------------------------------------- scoreboard & end
  board(V, me, show) {
    const el = $('board');
    el.hidden = !show;
    if (!show) return;
    el.innerHTML = this.table(V, me);
  }
  table(V, me) {
    const hs = V.ents.filter((e) => e.kind === 'hero');
    let html = '<table>';
    for (const tm of [0, 1]) {
      html += `<tr><td colspan="6" style="color:${TEAM[tm]};font-weight:800">${tm ? 'Time Vermelho' : 'Time Azul'} · ${V.score[tm]} abates</td></tr>`;
      for (const h of hs.filter((x) => x.team === tm)) {
        const pc = portrait(h.def, 60).toDataURL();
        const items = h.items.filter(Boolean).map((id) => { const it = this.D.items.get(id); return it ? `<img src="${itemIcon(it, 48).toDataURL()}" title="${esc(it.name)}" style="width:24px;height:24px;border-radius:5px;margin-right:2px">` : ''; }).join('');
        html += `<tr class="tb${tm}${me && h.id === me.id ? ' me' : ''}"><td class="h"><img src="${pc}" style="width:30px;height:30px;border-radius:8px">${esc(h.name)}${h.bot ? ' <span style="color:#888">(bot)</span>' : ''}<span style="color:#998">· ${esc(h.def.name)}</span></td><td>Nv ${h.level}</td><td><b>${h.kills}</b> / ${h.deaths} / ${h.assists}</td><td>${h.cs} tropas</td><td class="items">${items}</td><td>${h.dead ? '💀 ' + Math.ceil(h.respawn || 0) + 's' : ''}</td></tr>`;
      }
    }
    return html + '</table>';
  }
  end(V, me, onBack) {
    const el = $('end'); el.hidden = false;
    const win = me && V.over === me.team;
    el.innerHTML = `<h1 class="${win ? 'win' : 'lose'}">${win ? 'VITÓRIA!' : 'DERROTA'}</h1><p>${win ? 'O Núcleo deles virou cinza.' : 'O nosso Núcleo apagou. Bora outra?'}</p>${this.table(V, me)}<button class="hot big" id="endback">Voltar ao saguão</button>`;
    $('endback').onclick = onBack;
  }
}

// ---------------------------------------------------------------- lobby
export function renderLobby(L, ctx) {
  const { myPid, isHost, D, act } = ctx;
  const meP = L.players.find((p) => p.pid === myPid);
  for (const tm of [0, 1]) {
    const box = $('slots' + tm); box.innerHTML = '';
    const ps = L.players.filter((p) => p.team === tm);
    for (let i = 0; i < 5; i++) {
      const p = ps[i];
      const d = document.createElement('div');
      const off = i >= L.size;
      d.className = 'slot' + (p && p.pid === myPid ? ' me' : '') + (!p ? ' bot' : '') + (off ? ' off' : '');
      const def = p && D.heroDefs.get(p.hero);
      const c = def ? copyCanvas(portrait(def, 96)) : document.createElement('canvas');
      d.appendChild(c);
      d.insertAdjacentHTML('beforeend', `<div><div class="nm">${off ? '—' : p ? esc(p.name) : 'Bot'}</div><div class="hn">${def ? esc(def.name) + ' · ' + ROLE[def.role] : off ? 'vaga fechada' : 'entra um bot aqui'}</div></div>`);
      if (!off && !p) d.onclick = () => act.pick({ team: tm });
      box.appendChild(d);
    }
  }
  const grid = $('hgrid');
  if (!grid.children.length) {
    for (const def of D.HEROES) {
      const d = document.createElement('div'); d.className = 'hc'; d.dataset.id = def.id;
      d.appendChild(copyCanvas(portrait(def, 160)));
      d.insertAdjacentHTML('beforeend', `<div class="rl">${ROLE[def.role]}</div><div class="hn">${esc(def.name)}</div>`);
      d.onclick = () => { ctx.view(def.id); act.pick({ hero: def.id }); };
      d.onmouseenter = () => ctx.view(def.id);
      grid.appendChild(d);
    }
  }
  const taken = new Set(L.players.filter((p) => meP && p.team === meP.team && p.pid !== myPid).map((p) => p.hero));
  for (const d of grid.children) { d.classList.toggle('sel', !!meP && meP.hero === d.dataset.id); d.classList.toggle('taken', taken.has(d.dataset.id)); }
  $('lsize').value = String(L.size); $('ldiff').value = String(L.diff);
  $('lsize').disabled = $('ldiff').disabled = !isHost;
  $('lstart').hidden = !isHost;
  $('lnote').textContent = isHost ? (L.code ? 'Mande o link pra galera. Vagas vazias viram bots.' : 'Escolha seu herói e o time. Vagas vazias viram bots.') : 'Esperando o anfitrião começar…';
  $('lcode').innerHTML = L.code ? `Sala <b>${esc(L.code)}</b> <button id="copylink" class="ghost">Copiar link</button>` : 'Treino contra bots';
  const cl = $('copylink');
  if (cl) cl.onclick = () => { const url = location.origin + location.pathname + '#' + L.code; navigator.clipboard && navigator.clipboard.writeText(url).then(() => { cl.textContent = 'Copiado!'; }, () => { cl.textContent = url; }); };
}

export function heroDetail(def) {
  const el = $('hdet');
  if (!def) { el.innerHTML = ''; return; }
  const stars = '★'.repeat(def.difficulty || 2) + '☆'.repeat(3 - (def.difficulty || 2));
  el.innerHTML = `<h2>${esc(def.name)}</h2><div class="ti">${esc(def.title)} · ${ROLE[def.role]} · ${def.melee ? 'corpo a corpo' : 'à distância'} · dificuldade <span class="stars">${stars}</span></div>`;
  const add = (s, label, name, desc) => {
    const r = document.createElement('div'); r.className = 'abrow';
    r.appendChild(copyCanvas(abilityIcon(def, s, 96)));
    r.insertAdjacentHTML('beforeend', `<div><b>${label}</b> ${esc(name)}<p>${esc(desc)}</p></div>`);
    el.appendChild(r);
  };
  add('p', 'Passiva', def.passive.name, def.passive.desc);
  def.abilities.forEach((a, i) => add(i, KEYS[i], a.name, a.desc));
}
