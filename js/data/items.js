// Brasa: loja de itens (dados puros, sem funções).
//
// Campos (SPEC.md, "Items data file"):
//   cost    preço total do item comprado do zero.
//   recipe  ouro extra pago ao montar o item; cost = soma(from) + recipe.
//           Itens sem receita (from vazio) têm recipe = cost.
//   from    ids dos componentes (pode repetir, ex.: dois Facões).
//   stats   ad, ap, hp, mana, armor, mr, as (fração, 0.25 = +25%), ms (plano),
//           crit (fração), lifesteal (fração), haste (100 = recargas pela metade),
//           apen / mpen (fração da armadura / resistência mágica do alvo ignorada;
//           o total de cada uma para no máximo 0.6).
//   passive {name, desc, trigger, n?, cd?, effects} com os primitivos do SPEC.
//           Em passivas de item: damage, slow, root, antiheal, knockback e pull
//           atingem o alvo do ataque (onAttack, everyNAttacks; empurrões de item
//           só deslocam, não interrompem); heal, shield e buff valem para quem
//           carrega o item; circle e zone de onAbility ficam centrados em quem
//           carrega o item, os de onKill no abatido; projectile de onAbility sai
//           na direção da mira. Toda passiva onAttack/onAbility tem `cd` (1,5 a
//           4 s) para não disparar várias vezes num combo.
//   use     itens com ativo: {cd: segundos, effects}; stack = quantos cabem num
//           espaço (só consumíveis). A tecla é a do espaço do item na barra.
//
// Valor de ouro por ponto (dos componentes de nível 1): ataque 35, poder 20,
// vida 2,5, mana 1,2, armadura 20, resistência mágica 20, vel. de ataque 20
// por 1%, aceleração 30, velocidade 10 (Alpercata). Sem componente próprio:
// crítico 40 por 1%, roubo de vida 35 por 1%, perfuração 20 por 1%.
// Meta: item completo = 105-120% do preço em atributos + passiva; botas ~100%.
// O comentário "valor:" de cada item completo soma atributos + estimativa da passiva.

export const ITEMS = [
  // ---------- Consumíveis ----------
  {
    id: 'garrafada', name: 'Garrafada de Ervas', cost: 50, recipe: 50, tier: 1, from: [], stats: {},
    stack: 5,
    use: { cd: 15, effects: [{ type: 'heal', base: 120 }] },
    desc: 'Usar: recupera 120 de vida na hora. Recarga de 15 s, até 5 por espaço.',
  },
  {
    id: 'rapadura', name: 'Rapadura', cost: 150, recipe: 150, tier: 1, from: [], stats: {},
    stack: 2,
    use: {
      cd: 120,
      effects: [
        { type: 'buff', stat: 'ad', add: 10, duration: 120 },
        { type: 'buff', stat: 'ap', add: 18, duration: 120 },
      ],
    },
    desc: 'Usar: +10 de ataque e +18 de poder por 120 s. É doce, mas não é mole.',
  },

  // ---------- Componentes (nível 1) ----------
  {
    id: 'facao', name: 'Facão', cost: 420, recipe: 420, tier: 1, from: [],
    stats: { ad: 12 },
    desc: '+12 de ataque. Abre trilha na mata e no inimigo.',
  },
  {
    id: 'pena', name: 'Pena de Uirapuru', cost: 400, recipe: 400, tier: 1, from: [],
    stats: { ap: 20 },
    desc: '+20 de poder. Pena do pássaro encantado da floresta.',
  },
  {
    id: 'tigela', name: 'Tigela de Açaí', cost: 450, recipe: 450, tier: 1, from: [],
    stats: { hp: 180 },
    desc: '+180 de vida. Com granola e banana.',
  },
  {
    id: 'agua', name: 'Água de Coco', cost: 300, recipe: 300, tier: 1, from: [],
    stats: { mana: 250 },
    desc: '+250 de mana. Geladinha, direto do coco.',
  },
  {
    id: 'gibao', name: 'Gibão de Couro', cost: 300, recipe: 300, tier: 1, from: [],
    stats: { armor: 15 },
    desc: '+15 de armadura. O couro do vaqueiro contra espinho de mandacaru.',
  },
  {
    id: 'patua', name: 'Patuá', cost: 400, recipe: 400, tier: 1, from: [],
    stats: { mr: 20 },
    desc: '+20 de resistência mágica. Fecha o corpo contra feitiço.',
  },
  {
    id: 'guarana', name: 'Guaraná em Pó', cost: 300, recipe: 300, tier: 1, from: [],
    stats: { as: 0.15 },
    desc: '+15% de vel. de ataque. Uma colher e o braço não para.',
  },
  {
    id: 'cuia', name: 'Cuia de Chimarrão', cost: 300, recipe: 300, tier: 1, from: [],
    stats: { haste: 10 },
    desc: '+10 de aceleração. As habilidades voltam mais rápido.',
  },

  // ---------- Botas (valor ~100%) ----------
  {
    id: 'alpercata', name: 'Alpercata de Couro', cost: 300, recipe: 300, tier: 1, from: [],
    stats: { ms: 30 },
    desc: '+30 de velocidade. A sandália do sertão.',
  },
  { // valor: 450 + 440 = 890 (99%)
    id: 'chuteira', name: 'Chuteira de Várzea', cost: 900, recipe: 600, tier: 2, from: ['alpercata'],
    stats: { ms: 45, as: 0.22 },
    desc: '+45 de velocidade, +22% de vel. de ataque. Campo de terra, jogo de domingo.',
  },
  { // valor: 450 + 240 + 200 = 890 (99%)
    id: 'botina', name: 'Botina de Peão', cost: 900, recipe: 600, tier: 2, from: ['alpercata'],
    stats: { ms: 45, armor: 12, mr: 10 },
    desc: '+45 de velocidade, +12 de armadura, +10 de resistência mágica.',
  },
  { // valor: 450 + 390 = 840 (99%)
    id: 'chinelo', name: 'Chinelo de Mãe', cost: 850, recipe: 550, tier: 2, from: ['alpercata'],
    stats: { ms: 45, haste: 13 },
    desc: '+45 de velocidade, +13 de aceleração. Ninguém escapa.',
  },

  // ---------- Ataque (completos) ----------
  { // valor: 1225 + 700 + 500 + passiva ~300 = 2725 (109%)
    id: 'lanca', name: 'Lança de Tupã', cost: 2500, recipe: 1330, tier: 3, from: ['facao', 'guarana', 'tigela'],
    stats: { ad: 35, as: 0.35, hp: 200 },
    passive: {
      name: 'Trovão de Tupã',
      desc: 'Todo 4º ataque chama um raio no alvo: 40 (+30% do ataque) de dano mágico em área (raio 175).',
      trigger: 'everyNAttacks', n: 4,
      effects: [
        { type: 'circle', radius: 175, delay: 0, onHit: [
          { type: 'damage', kind: 'magic', base: 40, scale: { ad: 0.3 } },
        ] },
      ],
    },
    desc: '+35 de ataque, +35% de vel. de ataque, +200 de vida. Todo 4º ataque chama um raio.',
  },
  { // valor: 1400 + 1000 + 300 + passiva ~250 = 2950 (113%)
    id: 'estilingue', name: 'Estilingue de Goiabeira', cost: 2600, recipe: 1460, tier: 3, from: ['facao', 'facao', 'guarana'],
    stats: { ad: 40, crit: 0.25, as: 0.15 },
    passive: {
      name: 'Pedrada',
      desc: 'Todo 4º ataque é uma pedrada: 25 (+30% do ataque) de dano físico extra.',
      trigger: 'everyNAttacks', n: 4,
      effects: [
        { type: 'damage', kind: 'physical', base: 25, scale: { ad: 0.3 } },
      ],
    },
    desc: '+40 de ataque, +25% de crítico, +15% de vel. de ataque. Todo 4º ataque é uma pedrada.',
  },
  { // valor: 700 + 800 + 800 + 150 + passiva ~250 = 2700 (108%)
    id: 'zarabatana', name: 'Zarabatana de Curare', cost: 2500, recipe: 1480, tier: 3, from: ['guarana', 'guarana', 'facao'],
    stats: { ad: 20, as: 0.40, crit: 0.20, ms: 15 },
    passive: {
      name: 'Curare',
      desc: 'Um ataque a cada 2 s envenena: 15 (+15% do ataque) de dano mágico e 15% de lentidão por 1 s.',
      trigger: 'onAttack', cd: 2,
      effects: [
        { type: 'damage', kind: 'magic', base: 15, scale: { ad: 0.15 } },
        { type: 'slow', amount: 0.15, duration: 1 },
      ],
    },
    desc: '+20 de ataque, +40% de vel. de ataque, +20% de crítico, +15 de velocidade. Ataques envenenam.',
  },
  { // valor: 1400 + 525 + 500 + passiva ~250 = 2675 (107%)
    id: 'piranha', name: 'Dentes de Piranha', cost: 2500, recipe: 1210, tier: 3, from: ['facao', 'facao', 'tigela'],
    stats: { ad: 40, lifesteal: 0.15, hp: 200 },
    passive: {
      name: 'Cardume',
      desc: 'Ao abater qualquer unidade, ganha +30% de vel. de ataque e +15% de velocidade por 3 s.',
      trigger: 'onKill',
      effects: [
        { type: 'buff', stat: 'as', mult: 0.3, duration: 3 },
        { type: 'buff', stat: 'ms', mult: 0.15, duration: 3 },
      ],
    },
    desc: '+40 de ataque, +15% de roubo de vida, +200 de vida. Sangue na água acelera.',
  },
  { // valor: 1225 + 875 + 450 + passiva ~300 = 2850 (110%)
    id: 'arpao', name: 'Arpão de Jangadeiro', cost: 2600, recipe: 1430, tier: 3, from: ['facao', 'tigela', 'cuia'],
    stats: { ad: 35, hp: 350, haste: 15 },
    passive: {
      name: 'Fisgada',
      desc: 'Todo 3º ataque fisga: 20 (+2% da sua vida extra) de dano físico extra e puxa o alvo 40 para perto.',
      trigger: 'everyNAttacks', n: 3,
      effects: [
        { type: 'damage', kind: 'physical', base: 20, scale: { bonusHp: 0.02 } },
        { type: 'pull', distance: 40 },
      ],
    },
    desc: '+35 de ataque, +350 de vida, +15 de aceleração. Todo 3º ataque fisga o alvo.',
  },
  { // valor: 1925 + 450 + 150 + passiva ~250 = 2775 (107%)
    id: 'peixeira', name: 'Peixeira do Sertão', cost: 2600, recipe: 1460, tier: 3, from: ['facao', 'facao', 'cuia'],
    stats: { ad: 55, haste: 15, ms: 15 },
    passive: {
      name: 'Sumiço na Caatinga',
      desc: 'Ao abater qualquer unidade, ganha +25% de velocidade por 2 s e +12 de ataque por 4 s.',
      trigger: 'onKill',
      effects: [
        { type: 'buff', stat: 'ms', mult: 0.25, duration: 2 },
        { type: 'buff', stat: 'ad', add: 12, duration: 4 },
      ],
    },
    desc: '+55 de ataque, +15 de aceleração, +15 de velocidade. Abates dão fôlego para sumir.',
  },
  { // valor: 1575 + 500 + 450 + passiva ~250 = 2775 (111%)
    id: 'ferrao', name: 'Ferrão de Arraia', cost: 2500, recipe: 1360, tier: 3, from: ['facao', 'facao', 'cuia'],
    stats: { ad: 45, apen: 0.25, haste: 15 },
    passive: {
      name: 'Ferroada',
      desc: 'Um ataque a cada 3 s crava o ferrão: 20 (+25% do ataque extra) de dano físico extra e 20% de lentidão por 1 s.',
      trigger: 'onAttack', cd: 3,
      effects: [
        { type: 'damage', kind: 'physical', base: 20, scale: { bonusAd: 0.25 } },
        { type: 'slow', amount: 0.2, duration: 1 },
      ],
    },
    desc: '+45 de ataque, ignora 25% da armadura do alvo, +15 de aceleração. Fura até casco de tartaruga.',
  },
  { // valor: 1225 + 600 + 400 + passiva ~350 = 2575 (112%)
    id: 'mandacaru', name: 'Espinho de Mandacaru', cost: 2300, recipe: 1580, tier: 3, from: ['facao', 'guarana'],
    stats: { ad: 35, as: 0.30, crit: 0.10 },
    passive: {
      name: 'Ferida Seca',
      desc: 'Um ataque a cada 1,5 s deixa um espinho: 12 de dano físico extra e o alvo recebe 40% menos cura e regeneração por 3 s.',
      trigger: 'onAttack', cd: 1.5,
      effects: [
        { type: 'damage', kind: 'physical', base: 12 },
        { type: 'antiheal', value: 0.4, duration: 3 },
      ],
    },
    desc: '+35 de ataque, +30% de vel. de ataque, +10% de crítico. Contra quem se cura demais.',
  },

  // ---------- Magia (completos) ----------
  { // valor: 1400 + 540 + 600 + passiva ~300 = 2840 (109%)
    id: 'cocar', name: 'Cocar do Pajé', cost: 2600, recipe: 1600, tier: 3, from: ['pena', 'agua', 'cuia'],
    stats: { ap: 70, mana: 450, haste: 20 },
    passive: {
      name: 'Pena Encantada',
      desc: 'Ao usar uma habilidade (no máximo uma vez a cada 3 s), dispara uma pena na direção da mira (alcance 750): 35 (+15% do poder) de dano mágico no primeiro inimigo.',
      trigger: 'onAbility', cd: 3,
      effects: [
        { type: 'projectile', speed: 1200, width: 40, range: 750, pierce: false, onHit: [
          { type: 'damage', kind: 'magic', base: 35, scale: { ap: 0.15 } },
        ] },
      ],
    },
    desc: '+70 de poder, +450 de mana, +20 de aceleração. Cada habilidade solta uma pena encantada.',
  },
  { // valor: 2000 + 625 + passiva ~700 (20% do poder de um mago com 2-3 itens) = 3325 (111%)
    id: 'boitata', name: 'Chama do Boitatá', cost: 3000, recipe: 1750, tier: 3, from: ['pena', 'pena', 'tigela'],
    stats: { ap: 100, hp: 250 },
    passive: {
      name: 'Olhos de Fogo',
      desc: 'Ao usar uma habilidade, o fogo do Boitatá acende: +20% de poder por 5 s (renova a cada habilidade).',
      trigger: 'onAbility', cd: 1.5,
      effects: [
        { type: 'buff', stat: 'ap', mult: 0.2, duration: 5 },
      ],
    },
    desc: '+100 de poder, +250 de vida. Quem não para de lançar feitiço queima mais forte.',
  },
  { // valor: 1200 + 800 + 500 + passiva ~350 = 2850 (110%)
    id: 'muiraquita', name: 'Muiraquitã', cost: 2600, recipe: 1350, tier: 3, from: ['pena', 'patua', 'tigela'],
    stats: { ap: 60, mr: 40, hp: 200 },
    passive: {
      name: 'Bênção das Icamiabas',
      desc: 'Ao usar uma habilidade (no máximo uma vez a cada 4 s), ganha um escudo de 60 (+20% do poder) por 2,5 s.',
      trigger: 'onAbility', cd: 4,
      effects: [{ type: 'shield', base: 60, scale: { ap: 0.2 }, duration: 2.5 }],
    },
    desc: '+60 de poder, +40 de resistência mágica, +200 de vida. Habilidades dão escudo.',
  },
  { // valor: 1800 + 200 + 450 + passiva ~150 = 2600 (108%)
    id: 'gorro', name: 'Gorro do Saci', cost: 2400, recipe: 1300, tier: 3, from: ['pena', 'pena', 'cuia'],
    stats: { ap: 90, ms: 20, haste: 15 },
    passive: {
      name: 'Redemoinho',
      desc: 'Ao usar uma habilidade (no máximo uma vez a cada 2 s), ganha +20% de velocidade por 1,5 s.',
      trigger: 'onAbility', cd: 2,
      effects: [{ type: 'buff', stat: 'ms', mult: 0.2, duration: 1.5 }],
    },
    desc: '+90 de poder, +20 de velocidade, +15 de aceleração. Habilidades viram redemoinho.',
  },
  { // valor: 700 + 625 + 360 + 600 + passiva ~300 = 2585 (108%)
    id: 'colar', name: 'Colar de Sementes', cost: 2400, recipe: 1350, tier: 3, from: ['tigela', 'agua', 'cuia'],
    stats: { ap: 35, hp: 250, mana: 300, haste: 20 },
    passive: {
      name: 'Roda de Ciranda',
      desc: 'Ao usar uma habilidade (no máximo uma vez a cada 4 s), abre uma roda de cura ao seu redor por 2 s (raio 220): aliados recuperam 10 (+5% do poder) de vida a cada 0,5 s.',
      trigger: 'onAbility', cd: 4,
      effects: [
        { type: 'zone', radius: 220, duration: 2, tick: 0.5, onTick: [
          { type: 'heal', base: 10, scale: { ap: 0.05 } },
        ] },
      ],
    },
    desc: '+35 de poder, +250 de vida, +300 de mana, +20 de aceleração. Habilidades abrem uma roda de cura.',
  },
  { // valor: 1600 + 500 + 300 + passiva ~250 = 2650 (108%)
    id: 'corisco', name: 'Pedra de Corisco', cost: 2450, recipe: 1350, tier: 3, from: ['pena', 'pena', 'cuia'],
    stats: { ap: 80, mpen: 0.25, haste: 10 },
    passive: {
      name: 'Estalo',
      desc: 'Ao abater qualquer unidade, as recargas atuais de Q, W e E caem 15%.',
      trigger: 'onKill',
      effects: [{ type: 'refund', slots: [0, 1, 2], value: 0.15 }],
    },
    desc: '+80 de poder, ignora 25% da resistência mágica do alvo, +10 de aceleração. Pedra de raio caída do céu.',
  },
  { // valor: 1300 + 750 + 150 + passiva ~400 = 2600 (113%)
    id: 'cansancao', name: 'Ramo de Cansanção', cost: 2300, recipe: 1450, tier: 3, from: ['pena', 'tigela'],
    stats: { ap: 65, hp: 300, haste: 5 },
    passive: {
      name: 'Urtiga Brava',
      desc: 'Ao usar uma habilidade (no máximo uma vez a cada 2 s), solta pelos que ardem: inimigos a até 550 de você recebem 40% menos cura e regeneração por 3 s.',
      trigger: 'onAbility', cd: 2,
      effects: [
        { type: 'circle', radius: 550, delay: 0, onHit: [
          { type: 'antiheal', value: 0.4, duration: 3 },
        ] },
      ],
    },
    desc: '+65 de poder, +300 de vida, +5 de aceleração. Contra quem se cura demais.',
  },

  // ---------- Defesa (completos) ----------
  { // valor: 1200 + 1125 + passiva ~300 = 2625 (109%)
    id: 'couraca', name: 'Couraça de Tatu', cost: 2400, recipe: 1350, tier: 3, from: ['gibao', 'gibao', 'tigela'],
    stats: { armor: 60, hp: 450 },
    passive: {
      name: 'Bola de Tatu',
      desc: 'Ao usar uma habilidade (no máximo uma vez a cada 4 s), ganha +25 de armadura e +25 de resistência mágica por 2,5 s.',
      trigger: 'onAbility', cd: 4,
      effects: [
        { type: 'buff', stat: 'armor', add: 25, duration: 2.5 },
        { type: 'buff', stat: 'mr', add: 25, duration: 2.5 },
      ],
    },
    desc: '+60 de armadura, +450 de vida. Habilidades fecham a carapaça.',
  },
  { // valor: 1000 + 1000 + 300 + passiva ~300 = 2600 (108%)
    id: 'pirarucu', name: 'Escamas de Pirarucu', cost: 2400, recipe: 1150, tier: 3, from: ['patua', 'patua', 'tigela'],
    stats: { mr: 50, hp: 400, haste: 10 },
    passive: {
      name: 'Fôlego',
      desc: 'Ao usar uma habilidade (no máximo uma vez a cada 4 s), sobe para respirar: recupera 20 + 5% da vida que falta.',
      trigger: 'onAbility', cd: 4,
      effects: [{ type: 'heal', base: 20, scale: { missingHp: 0.05 } }],
    },
    desc: '+50 de resistência mágica, +400 de vida, +10 de aceleração. Cada habilidade é uma subida para respirar.',
  },
  { // valor: 1125 + 700 + 450 + passiva ~450 = 2725 (109%)
    id: 'laco', name: 'Laço de Vaqueiro', cost: 2500, recipe: 1450, tier: 3, from: ['tigela', 'gibao', 'cuia'],
    stats: { hp: 450, armor: 35, haste: 15 },
    passive: {
      name: 'Laçada',
      desc: 'Todo 4º ataque laça o alvo: 25 (+2% da sua vida extra) de dano físico extra e prende por 0,5 s.',
      trigger: 'everyNAttacks', n: 4,
      effects: [
        { type: 'damage', kind: 'physical', base: 25, scale: { bonusHp: 0.02 } },
        { type: 'root', duration: 0.5 },
      ],
    },
    desc: '+450 de vida, +35 de armadura, +15 de aceleração. Todo 4º ataque laça o alvo.',
  },
  { // valor: 1000 + 800 + 450 + passiva ~350 = 2600 (106%)
    id: 'tambor', name: 'Tambor de Maracatu', cost: 2450, recipe: 1300, tier: 3, from: ['tigela', 'patua', 'cuia'],
    stats: { hp: 400, mr: 40, haste: 15 },
    passive: {
      name: 'Batuque',
      desc: 'Ao usar uma habilidade (no máximo uma vez a cada 3 s), solta uma onda ao seu redor (raio 220): 25 (+3% da sua vida extra) de dano mágico e 25% de lentidão por 1 s.',
      trigger: 'onAbility', cd: 3,
      effects: [
        { type: 'circle', radius: 220, delay: 0, onHit: [
          { type: 'damage', kind: 'magic', base: 25, scale: { bonusHp: 0.03 } },
          { type: 'slow', amount: 0.25, duration: 1 },
        ] },
      ],
    },
    desc: '+400 de vida, +40 de resistência mágica, +15 de aceleração. Habilidades fazem o chão tremer.',
  },
  { // valor: 875 + 600 + 600 + ativo ~700 = 2775 (107%)
    id: 'figa', name: 'Figa de Guiné', cost: 2600, recipe: 1450, tier: 3, from: ['tigela', 'gibao', 'patua'],
    stats: { hp: 350, armor: 30, mr: 30 },
    use: {
      cd: 60,
      effects: [
        { type: 'shield', base: 120, scale: { bonusHp: 0.12 }, duration: 2.5 },
        { type: 'buff', stat: 'armor', add: 25, duration: 2.5 },
        { type: 'buff', stat: 'mr', add: 25, duration: 2.5 },
        { type: 'buff', stat: 'ms', mult: 0.3, duration: 2 },
      ],
    },
    desc: '+350 de vida, +30 de armadura, +30 de resistência mágica. Usar: fecha o corpo, um escudo de 120 (+12% da vida extra) e +25 de armadura e resistência por 2,5 s, e +30% de velocidade por 2 s. Recarga de 60 s.',
  },
];

export const SHOP_TABS = [
  { id: 'ataque', name: 'Ataque', items: ['facao', 'guarana', 'lanca', 'estilingue', 'zarabatana', 'piranha', 'arpao', 'peixeira', 'ferrao', 'mandacaru'] },
  { id: 'magia', name: 'Magia', items: ['pena', 'agua', 'cuia', 'cocar', 'boitata', 'muiraquita', 'gorro', 'colar', 'corisco', 'cansancao'] },
  { id: 'defesa', name: 'Defesa', items: ['tigela', 'gibao', 'patua', 'couraca', 'pirarucu', 'laco', 'tambor', 'figa'] },
  { id: 'botas', name: 'Botas', items: ['alpercata', 'chuteira', 'botina', 'chinelo'] },
  { id: 'consumiveis', name: 'Consumíveis', items: ['garrafada', 'rapadura'] },
];

// Ordem de compra por função (6 espaços: 1 bota + 5 completos). Os bots usam BUILDS
// do herói primeiro e caem aqui quando o herói não tem build própria.
export const RECOMMENDED = {
  tanque: ['couraca', 'botina', 'laco', 'tambor', 'figa', 'pirarucu'],
  lutador: ['arpao', 'botina', 'couraca', 'mandacaru', 'piranha', 'pirarucu'],
  mago: ['cocar', 'chinelo', 'boitata', 'corisco', 'muiraquita', 'cansancao'],
  atirador: ['lanca', 'chuteira', 'estilingue', 'zarabatana', 'ferrao', 'piranha'],
  suporte: ['colar', 'chinelo', 'muiraquita', 'figa', 'tambor', 'pirarucu'],
  assassino: ['peixeira', 'chinelo', 'ferrao', 'mandacaru', 'piranha', 'couraca'],
};

// Build de cada herói, em ordem de compra, conforme o tipo de dano do kit.
export const BUILDS = {
  'tonho-gibao': ['couraca', 'botina', 'laco', 'tambor', 'figa', 'pirarucu'],                // vida extra: escala as habilidades
  'ana-rasteira': ['arpao', 'botina', 'couraca', 'mandacaru', 'piranha', 'pirarucu'],       // briga longa: ataque e vida
  'zefa-fogueteira': ['cocar', 'chinelo', 'boitata', 'corisco', 'muiraquita', 'cansancao'], // poder e mana
  'moara': ['cocar', 'chinelo', 'corisco', 'boitata', 'cansancao', 'muiraquita'],            // poder e perfuração
  'tico-pipa': ['estilingue', 'chuteira', 'lanca', 'ferrao', 'zarabatana', 'piranha'],      // crítico para o cerol
  'dalva-arpao': ['lanca', 'chuteira', 'zarabatana', 'estilingue', 'ferrao', 'piranha'],    // vel. de ataque no fisgado
  'lia-repique': ['colar', 'chinelo', 'muiraquita', 'figa', 'tambor', 'pirarucu'],          // aceleração para tocar mais
  'vo-arruda': ['colar', 'chinelo', 'cansancao', 'muiraquita', 'figa', 'pirarucu'],         // cura e corte de cura
  'rasga': ['gorro', 'chinelo', 'corisco', 'boitata', 'muiraquita', 'cansancao'],           // assassina de poder
  'ventania': ['peixeira', 'chinelo', 'ferrao', 'mandacaru', 'piranha', 'couraca'],         // assassino de ataque
};
