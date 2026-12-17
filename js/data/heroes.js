// Brasa: hero roster. Plain data, read by the engine; no imports, no functions.
//
// Setting: on a São João night a falling star, the Grande Brasa, crashed into the sertão and
// shattered. Its sparks flew across Brazil and woke a gift in ordinary people, each tied to their
// own land: the vaqueiro's leather, the capoeira roda, festa junina fireworks, the flooded forest,
// the kite on the rooftop, the jangada's net, the samba drums, the benzedeira's prayers, the
// owl of ill omen and the sertão dust devil. These "brasados" now fight over the Núcleos, living
// pieces of the Brasa.
//
// Design rule: every kit is original (no ability set or signature ability copied from another
// game) and every hero has a conditional mechanic that rewards playing well:
//   Tonho  brands with his abilities, his attacks burn the brand        (mark + detonate)
//   Ana    weaving attacks cuts her cooldowns, kicks hit harder on CC   (refund + bonus vs cc)
//   Zefa   lights fuses; the next hit on a lit target explodes harder   (mark chain)
//   Moara  soaks enemies, then electrocutes the soaked                  (mark + detonate)
//   Tico   slingshot marks the target for the kite cut; cerol finishes  (mark + execute)
//   Dalva  harpoons a fish and reels it in with every attack            (mark focus)
//   Lia    a drumstick that lands brings her calls back sooner          (refund on hit + vs cc)
//   Vó     the evil eye weakens enemies; her prayers punish the cursed  (debuff mark + heal by missing hp)
//   Rasga  the omen; her attacks and dive tear the shroud of the marked (mark + execute)
//   Ventania kills reset his wind, the gale finishes the weak           (refund on kill + execute)
//
// Engine conventions (js/sim.js):
// - Every ability has maxRank 3 and every per-rank array has exactly 3 values (rank 1/2/3). Q, W
//   and E can reach rank 3 at level 5; R ranks up at levels 6, 9 and 11. Passive numbers are scalars.
// - Inside circle/zone/cone/projectile/dash blocks, harmful primitives (damage, slow, stun, root,
//   silence, knockback, pull, mark, antiheal, and buffs with a negative mult/add, i.e. debuffs)
//   hit enemies; helpful ones (heal, shield, buff) hit allied heroes in the area, caster included.
//   An area heal or shield that only caught enemies does nothing; any other helpful effect in an
//   enemy-hitting block (dash, projectile, cone, attack) lands on the caster instead.
// - Loose primitives at the top level of a 'self'/'point'/'skillshot' ability apply to the caster;
//   at the top level of a 'unit' ability they apply to the targeted unit. A 'unit' ability with any
//   harmful effect targets an enemy, otherwise an ally (or the caster).
// - Effects listed after a dash run when the dash ends, centered on the caster.
// - Zones of 'self' abilities follow the caster; zones of 'point' abilities stay put.
//   Zone effects repeat every tick (duration / tick ticks for a target that stays inside).
// - Buff mult: 0.2 means +20% (x1.2); -0.15 means -15% (x0.85, a debuff that lands on enemies).
// - knockback pushes away from the area centre (or along the projectile/dash path); pull drags
//   toward the area centre (circles/zones) or toward the caster.
// - scale keys read the caster: ad, bonusAd, ap, hp, bonusHp, missingHp, armor, mr, maxMana, level,
//   ms; or the unit the effect lands on: tMissingHp, tMaxHp, tHp.
// - damage `bonus`: {when:'lowHp', below, mult} (target HP fraction below), {when:'cc', mult}
//   (target stunned, rooted or slowed), {when:'marked', mark, mult, consume} (target carries the
//   caster's own mark; consume defaults to true, write consume:false to keep the mark).
// - {type:'mark', mark, duration}: visible mark on the enemies of its block (one per id per caster).
// - {type:'refund', slots, value}: cuts the caster's current cooldowns of those slots by `value`
//   (1 = reset); it runs once per effect list (once per enemy for projectiles/dashes).
// - {type:'antiheal', value, duration}: the target gets that much less healing and regeneration.
// - Passives: onAttack/everyNAttacks effects hit the attacked target; onAbility/onKill effects
//   apply to the hero itself (circles of onKill are centred on the victim). `cd` limits procs.

export const HEROES = [
  // ------------------------------------------------------------------ TANQUE
  {
    id: 'tonho-gibao',
    name: 'Tonho Gibão',
    title: 'O Ferrador do Sertão',
    role: 'tanque',
    melee: true,
    difficulty: 1,
    colors: { main: '#8B5A2B', accent: '#F2C14E' },
    look: 'Vaqueiro parrudo de gibão de couro, visto de cima: círculo largo marrom-couro, chapéu em meia-lua amarelo-sol por cima, um berrante curvo pendurado de lado e um ferro de marcar gado em brasa na mão.',
    base: { hp: 660, hpPerLvl: 128, mana: 300, manaPerLvl: 35, ad: 58, adPerLvl: 3, armor: 34, armorPerLvl: 4.2, mr: 32, as: 0.63, asPerLvl: 0.015, range: 125, ms: 340 },
    // Brand with abilities, then hit the branded: the tank's damage comes from following up.
    passive: {
      name: 'Ferro de Marcar',
      desc: 'Todas as habilidades de Tonho marcam os inimigos com o ferro (4 s). O ataque básico de Tonho causa 6 (+1% da vida extra dele) de dano mágico extra; num inimigo marcado, o triplo, e queima a marca.',
      trigger: 'onAttack',
      effects: [
        { type: 'damage', kind: 'magic', base: 6, scale: { bonusHp: 0.01 }, bonus: { when: 'marked', mark: 'ferro', mult: 3 } },
      ],
    },
    abilities: [
      {
        key: 'Q', name: 'Relho',
        desc: 'Estala o relho num cone à frente (alcance 375): causa 30/45/60 (+30% do ataque, +2% da vida extra) de dano físico, deixa os inimigos 30% mais lentos por 1,5 s e marca com o ferro.',
        cd: [8, 7.5, 7], mana: [50, 55, 60], maxRank: 3,
        target: 'skillshot', range: 375,
        effects: [
          { type: 'cone', angle: 60, range: 375, onHit: [
            { type: 'damage', kind: 'physical', base: [30, 45, 60], scale: { ad: 0.3, bonusHp: 0.02 } },
            { type: 'slow', amount: 0.3, duration: 1.5 },
            { type: 'mark', mark: 'ferro', duration: 4 },
          ] },
        ],
      },
      {
        key: 'W', name: 'Aboio',
        desc: 'Entoa o aboio (raio 450): Tonho e os aliados na área ganham um escudo de 60/90/120 (+8% da vida extra de Tonho) por 3 s; os inimigos na área ficam 25% mais lentos por 1,5 s e são marcados com o ferro.',
        cd: [16, 15, 14], mana: [70, 75, 80], maxRank: 3,
        target: 'self', range: 450,
        effects: [
          { type: 'circle', radius: 450, delay: 0, onHit: [
            { type: 'shield', base: [60, 90, 120], scale: { bonusHp: 0.08 }, duration: 3 },
            { type: 'slow', amount: 0.25, duration: 1.5 },
            { type: 'mark', mark: 'ferro', duration: 4 },
          ] },
        ],
      },
      {
        key: 'E', name: 'Vaquejada',
        desc: 'Avança até 425 e derruba o primeiro inimigo: causa 30/45/60 (+25% do ataque, +2% da vida extra) de dano físico, 50% a mais se o alvo já estiver lento, atordoado ou preso, atordoa por 0,75/0,9/1 s e marca com o ferro.',
        cd: [14, 13, 12], mana: [60, 65, 70], maxRank: 3,
        target: 'point', range: 425,
        effects: [
          { type: 'dash', distance: 425, speed: 1100, stopOnHit: true, onHit: [
            { type: 'damage', kind: 'physical', base: [30, 45, 60], scale: { ad: 0.25, bonusHp: 0.02 }, bonus: { when: 'cc', mult: 1.5 } },
            { type: 'stun', duration: [0.75, 0.9, 1] },
            { type: 'mark', mark: 'ferro', duration: 4 },
          ] },
        ],
      },
      {
        key: 'R', name: 'Berrante',
        desc: 'Toca o berrante e chama a boiada: inimigos num raio de 400 sofrem 40/70/100 (+3% da vida extra) de dano mágico e ficam atordoados por 0,5 s. Por 4 s, o chamado acompanha Tonho: a cada 1 s puxa 90 em direção a ele os inimigos no raio, causa 10/16/22 (+0,8% da vida extra) de dano mágico, deixa-os 25% mais lentos e marca com o ferro. Tonho ganha +25/40/55 de armadura e resistência mágica por 4 s.',
        cd: [110, 95, 80], mana: [100, 100, 100], maxRank: 3,
        target: 'self', range: 400,
        effects: [
          { type: 'circle', radius: 400, delay: 0, onHit: [
            { type: 'damage', kind: 'magic', base: [40, 70, 100], scale: { bonusHp: 0.03 } },
            { type: 'stun', duration: 0.5 },
            { type: 'mark', mark: 'ferro', duration: 4 },
          ] },
          { type: 'zone', radius: 400, duration: 4, tick: 1, onTick: [
            { type: 'pull', distance: 90 },
            { type: 'damage', kind: 'magic', base: [10, 16, 22], scale: { bonusHp: 0.008 } },
            { type: 'slow', amount: 0.25, duration: 1.1 },
            { type: 'mark', mark: 'ferro', duration: 4 },
          ] },
          { type: 'buff', stat: 'armor', add: [25, 40, 55], duration: 4 },
          { type: 'buff', stat: 'mr', add: [25, 40, 55], duration: 4 },
        ],
      },
    ],
  },

  // ------------------------------------------------------------------ LUTADOR
  {
    id: 'ana-rasteira',
    name: 'Ana Rasteira',
    title: 'A Ginga do Recôncavo',
    role: 'lutador',
    melee: true,
    difficulty: 2,
    colors: { main: '#F1E9D2', accent: '#1A9E8F' },
    look: 'Capoeirista de abadá branco com corda verde-água na cintura, vista de cima: círculo creme com duas pernas abertas em giro e um rastro verde-água em meia-lua.',
    base: { hp: 630, hpPerLvl: 115, mana: 300, manaPerLvl: 35, ad: 60, adPerLvl: 3.2, armor: 30, armorPerLvl: 3.8, mr: 32, as: 0.68, asPerLvl: 0.025, range: 125, ms: 350 },
    // The roda never stops: basic attacks between kicks bring the kicks back sooner.
    passive: {
      name: 'Ginga',
      desc: 'Todo 3º ataque básico é uma rasteira de leve: causa 10 (+20% do ataque) de dano físico extra, deixa o alvo 30% mais lento por 1,5 s e reduz em 25% as recargas atuais de Q, W e E.',
      trigger: 'everyNAttacks', n: 3,
      effects: [
        { type: 'damage', kind: 'physical', base: 10, scale: { ad: 0.2 } },
        { type: 'slow', amount: 0.3, duration: 1.5 },
        { type: 'refund', slots: [0, 1, 2], value: 0.25 },
      ],
    },
    abilities: [
      {
        key: 'Q', name: 'Meia-Lua de Compasso',
        desc: 'Gira uma meia-lua de compasso em volta de si (raio 230): causa 35/55/75 (+40% do ataque) de dano físico; 30% a mais em inimigos lentos, atordoados ou presos.',
        cd: [7, 6.5, 6], mana: [40, 45, 50], maxRank: 3,
        target: 'self', range: 230,
        effects: [
          { type: 'circle', radius: 230, delay: 0, onHit: [
            { type: 'damage', kind: 'physical', base: [35, 55, 75], scale: { ad: 0.4 }, bonus: { when: 'cc', mult: 1.3 } },
          ] },
        ],
      },
      {
        key: 'W', name: 'Aú',
        desc: 'Ganha um escudo de 40/70/100 (+25% do ataque) por 2 s e dá um aú de até 350, causando 40/60/80 (+30% do ataque) de dano físico e 25% de lentidão por 1 s a cada inimigo no caminho.',
        cd: [12, 11, 10], mana: [45, 50, 55], maxRank: 3,
        target: 'point', range: 350,
        effects: [
          { type: 'shield', base: [40, 70, 100], scale: { ad: 0.25 }, duration: 2 },
          { type: 'dash', distance: 350, speed: 1100, stopOnHit: false, onHit: [
            { type: 'damage', kind: 'physical', base: [40, 60, 80], scale: { ad: 0.3 } },
            { type: 'slow', amount: 0.25, duration: 1 },
          ] },
        ],
      },
      {
        key: 'E', name: 'Rasteira',
        desc: 'Passa uma rasteira num cone curto à frente (alcance 275): causa 25/40/55 (+30% do ataque) de dano físico, 30% a mais em inimigos lentos, e derruba (atordoa) por 0,75/0,85/1 s.',
        cd: [15, 14, 13], mana: [55, 60, 65], maxRank: 3,
        target: 'skillshot', range: 275,
        effects: [
          { type: 'cone', angle: 80, range: 275, onHit: [
            { type: 'damage', kind: 'physical', base: [25, 40, 55], scale: { ad: 0.3 }, bonus: { when: 'cc', mult: 1.3 } },
            { type: 'stun', duration: [0.75, 0.85, 1] },
          ] },
        ],
      },
      {
        key: 'R', name: 'Abre a Roda',
        desc: 'O berimbau toca São Bento Grande: as recargas de Q, W e E voltam na hora e uma roda de capoeira acompanha Ana por 5 s (raio 300): inimigos dentro sofrem 12/18/24 (+8% do ataque) de dano físico a cada 0,5 s e ficam 20% mais lentos. Ana ganha +20/30/40% de velocidade de ataque e +15% de velocidade por 5 s.',
        cd: [100, 90, 80], mana: [100, 100, 100], maxRank: 3,
        target: 'self', range: 300,
        effects: [
          { type: 'refund', slots: [0, 1, 2], value: 1 },
          { type: 'zone', radius: 300, duration: 5, tick: 0.5, onTick: [
            { type: 'damage', kind: 'physical', base: [12, 18, 24], scale: { ad: 0.08 } },
            { type: 'slow', amount: 0.2, duration: 0.6 },
          ] },
          { type: 'buff', stat: 'as', mult: [0.2, 0.3, 0.4], duration: 5 },
          { type: 'buff', stat: 'ms', mult: 0.15, duration: 5 },
        ],
      },
    ],
  },

  // ------------------------------------------------------------------ MAGOS
  {
    id: 'zefa-fogueteira',
    name: 'Zefa Fogueteira',
    title: 'A Rainha do São João',
    role: 'mago',
    melee: false,
    difficulty: 1,
    colors: { main: '#D62839', accent: '#FFC93C' },
    look: 'Matuta de chapéu de palha e vestido xadrez vermelho, vista de cima: chapéu redondo amarelo com uma girândola de rojões vermelhos presa nas costas, soltando faíscas.',
    base: { hp: 545, hpPerLvl: 90, mana: 400, manaPerLvl: 40, ad: 52, adPerLvl: 2.8, armor: 20, armorPerLvl: 3.4, mr: 30, as: 0.64, asPerLvl: 0.015, range: 500, ms: 335 },
    // Every hit lights a fuse (pavio); the next hit within 4 s explodes it. Keep the chain going.
    passive: {
      name: 'Pavio Aceso',
      desc: 'Todo dano de Zefa acende um pavio no alvo (4 s). As habilidades dela causam 30% a mais num alvo com pavio aceso (e acendem de novo). Todo 3º ataque básico estoura um estalinho: 15 (+20% do poder) de dano mágico extra, que também acende o pavio.',
      trigger: 'everyNAttacks', n: 3,
      effects: [
        { type: 'damage', kind: 'magic', base: 15, scale: { ap: 0.2 } },
        { type: 'mark', mark: 'pavio', duration: 4 },
      ],
    },
    abilities: [
      {
        key: 'Q', name: 'Busca-Pé',
        desc: 'Solta um busca-pé que corre rente ao chão em linha reta (alcance 900) e atravessa todos os inimigos: causa 55/85/115 (+40% do poder) de dano mágico (+30% com pavio aceso) e acende o pavio.',
        cd: [6, 5.5, 5], mana: [60, 65, 70], maxRank: 3,
        target: 'skillshot', range: 900,
        effects: [
          { type: 'projectile', speed: 1250, width: 70, range: 900, pierce: true, onHit: [
            { type: 'damage', kind: 'magic', base: [55, 85, 115], scale: { ap: 0.4 }, bonus: { when: 'marked', mark: 'pavio', mult: 1.3 } },
            { type: 'mark', mark: 'pavio', duration: 4 },
          ] },
        ],
      },
      {
        key: 'W', name: 'Balão Junino',
        desc: 'Solta um balão que cai no ponto marcado após 1 s (raio 220): causa 45/70/95 (+35% do poder) de dano mágico (+30% com pavio aceso), atordoa por 1/1,15/1,3 s e acende o pavio.',
        cd: [14, 13, 12], mana: [80, 85, 90], maxRank: 3,
        target: 'point', range: 850,
        effects: [
          { type: 'circle', radius: 220, delay: 1, onHit: [
            { type: 'damage', kind: 'magic', base: [45, 70, 95], scale: { ap: 0.35 }, bonus: { when: 'marked', mark: 'pavio', mult: 1.3 } },
            { type: 'stun', duration: [1, 1.15, 1.3] },
            { type: 'mark', mark: 'pavio', duration: 4 },
          ] },
        ],
      },
      {
        key: 'E', name: 'Fogueira',
        desc: 'Acende uma fogueira no chão por 3 s (raio 200): inimigos dentro sofrem 10/14/18 (+5% do poder) de dano mágico a cada 0,5 s (+30% com pavio aceso), ficam 25% mais lentos e mantêm o pavio aceso.',
        cd: [12, 11, 10], mana: [70, 75, 80], maxRank: 3,
        target: 'point', range: 700,
        effects: [
          { type: 'zone', radius: 200, duration: 3, tick: 0.5, onTick: [
            { type: 'damage', kind: 'magic', base: [10, 14, 18], scale: { ap: 0.05 }, bonus: { when: 'marked', mark: 'pavio', mult: 1.3 } },
            { type: 'slow', amount: 0.25, duration: 0.6 },
            { type: 'mark', mark: 'pavio', duration: 4 },
          ] },
        ],
      },
      {
        key: 'R', name: 'Girândola',
        desc: 'Arma uma girândola no ponto marcado (alcance 900) que estoura três vezes, cada vez maior: após 0,4 s (raio 180), 0,9 s (raio 270) e 1,4 s (raio 360). Cada estouro causa 50/75/100 (+22% do poder) de dano mágico (+30% com pavio aceso) e acende o pavio; o último deixa os inimigos 40% mais lentos por 1,5 s.',
        cd: [100, 90, 80], mana: [100, 100, 100], maxRank: 3,
        target: 'point', range: 900,
        effects: [
          { type: 'circle', radius: 180, delay: 0.4, onHit: [
            { type: 'damage', kind: 'magic', base: [50, 75, 100], scale: { ap: 0.22 }, bonus: { when: 'marked', mark: 'pavio', mult: 1.3 } },
            { type: 'mark', mark: 'pavio', duration: 4 },
          ] },
          { type: 'circle', radius: 270, delay: 0.9, onHit: [
            { type: 'damage', kind: 'magic', base: [50, 75, 100], scale: { ap: 0.22 }, bonus: { when: 'marked', mark: 'pavio', mult: 1.3 } },
            { type: 'mark', mark: 'pavio', duration: 4 },
          ] },
          { type: 'circle', radius: 360, delay: 1.4, onHit: [
            { type: 'damage', kind: 'magic', base: [50, 75, 100], scale: { ap: 0.22 }, bonus: { when: 'marked', mark: 'pavio', mult: 1.3 } },
            { type: 'slow', amount: 0.4, duration: 1.5 },
            { type: 'mark', mark: 'pavio', duration: 4 },
          ] },
        ],
      },
    ],
  },

  {
    id: 'moara',
    name: 'Moara',
    title: 'A Dona do Poraquê',
    role: 'mago',
    melee: false,
    difficulty: 2,
    colors: { main: '#0B6E4F', accent: '#5BC0EB' },
    look: 'Ribeirinha de trança longa com uma folha de vitória-régia nas costas como capa e um poraquê (peixe-elétrico) enrolado no braço, vista de cima: grande círculo verde-mata recortado em folha, com anéis de água azul-claros girando em volta.',
    base: { hp: 560, hpPerLvl: 92, mana: 380, manaPerLvl: 40, ad: 53, adPerLvl: 3, armor: 21, armorPerLvl: 3.5, mr: 30, as: 0.65, asPerLvl: 0.018, range: 500, ms: 340 },
    // Soak first (whirlpool, current, serpent), then shock: electricity is far worse in water.
    passive: {
      name: 'Choque na Água',
      desc: 'As habilidades de água de Moara deixam os inimigos encharcados (3 s). O ataque básico de Moara causa 6 (+8% do poder) de dano mágico extra; num inimigo encharcado, o poraquê descarrega: quatro vezes isso, e seca o alvo.',
      trigger: 'onAttack',
      effects: [
        { type: 'damage', kind: 'magic', base: 6, scale: { ap: 0.08 }, bonus: { when: 'marked', mark: 'encharcado', mult: 4 } },
      ],
    },
    abilities: [
      {
        key: 'Q', name: 'Poraquê',
        desc: 'Solta o poraquê no ponto marcado (alcance 800); após 0,25 s ele descarrega num raio de 170: 55/85/115 (+40% do poder) de dano mágico, 35% a mais em inimigos encharcados (sem secar).',
        cd: [6, 5.5, 5], mana: [55, 60, 65], maxRank: 3,
        target: 'point', range: 800,
        effects: [
          { type: 'circle', radius: 170, delay: 0.25, onHit: [
            { type: 'damage', kind: 'magic', base: [55, 85, 115], scale: { ap: 0.4 }, bonus: { when: 'marked', mark: 'encharcado', mult: 1.35, consume: false } },
          ] },
        ],
      },
      {
        key: 'W', name: 'Rebojo',
        desc: 'Abre um rebojo no ponto marcado por 2,5 s (raio 230): a cada 0,5 s puxa os inimigos 35 para o centro, causa 8/12/16 (+4% do poder) de dano mágico, deixa-os 35% mais lentos e encharcados.',
        cd: [14, 13, 12], mana: [80, 85, 90], maxRank: 3,
        target: 'point', range: 800,
        effects: [
          { type: 'zone', radius: 230, duration: 2.5, tick: 0.5, onTick: [
            { type: 'pull', distance: 35 },
            { type: 'damage', kind: 'magic', base: [8, 12, 16], scale: { ap: 0.04 } },
            { type: 'slow', amount: 0.35, duration: 0.6 },
            { type: 'mark', mark: 'encharcado', duration: 3 },
          ] },
        ],
      },
      {
        key: 'E', name: 'Correnteza',
        desc: 'Ganha um escudo de 50/80/110 (+30% do poder) por 2,5 s e desce na correnteza até 400: cada inimigo no caminho sofre 30/50/70 (+25% do poder) de dano mágico, é empurrado 120 e fica encharcado.',
        cd: [15, 14, 13], mana: [60, 65, 70], maxRank: 3,
        target: 'point', range: 400,
        effects: [
          { type: 'shield', base: [50, 80, 110], scale: { ap: 0.3 }, duration: 2.5 },
          { type: 'dash', distance: 400, speed: 1000, stopOnHit: false, onHit: [
            { type: 'damage', kind: 'magic', base: [30, 50, 70], scale: { ap: 0.25 } },
            { type: 'knockback', distance: 120 },
            { type: 'mark', mark: 'encharcado', duration: 3 },
          ] },
        ],
      },
      {
        key: 'R', name: 'Boiúna',
        desc: 'A cobra-grande sobe do rio no ponto marcado (alcance 850) e, após 0,75 s, dá o bote num raio de 300: 130/195/260 (+65% do poder) de dano mágico, 40% a mais em inimigos encharcados, atordoa por 1 s e encharca.',
        cd: [110, 95, 80], mana: [100, 100, 100], maxRank: 3,
        target: 'point', range: 850,
        effects: [
          { type: 'circle', radius: 300, delay: 0.75, onHit: [
            { type: 'damage', kind: 'magic', base: [130, 195, 260], scale: { ap: 0.65 }, bonus: { when: 'marked', mark: 'encharcado', mult: 1.4, consume: false } },
            { type: 'stun', duration: 1 },
            { type: 'mark', mark: 'encharcado', duration: 3 },
          ] },
        ],
      },
    ],
  },

  // ------------------------------------------------------------------ ATIRADORES
  {
    id: 'tico-pipa',
    name: 'Tico Pipa',
    title: 'O Rei da Laje',
    role: 'atirador',
    melee: false,
    difficulty: 2,
    colors: { main: '#1E6FD9', accent: '#FFD23F' },
    look: 'Moleque de boné virado e bermuda azul com estilingue na mão, visto de cima: círculo azul pequeno com uma pipa amarela em losango presa por uma linha, sempre voando atrás dele.',
    base: { hp: 545, hpPerLvl: 90, mana: 320, manaPerLvl: 36, ad: 58, adPerLvl: 3.2, armor: 22, armorPerLvl: 3.6, mr: 30, as: 0.66, asPerLvl: 0.025, range: 525, ms: 335 },
    // Cerol cuts the wounded: pick the right target and finish it.
    passive: {
      name: 'Linha com Cerol',
      desc: 'Os ataques básicos de Tico cortam com cerol: +5% do ataque como dano físico extra; contra inimigos abaixo de 40% da vida, +20%.',
      trigger: 'onAttack',
      effects: [
        { type: 'damage', kind: 'physical', base: 0, scale: { ad: 0.05 }, bonus: { when: 'lowHp', below: 0.4, mult: 4 } },
      ],
    },
    abilities: [
      {
        key: 'Q', name: 'Estilingada',
        desc: 'Atira uma pedra de estilingue em linha reta (alcance 950) no primeiro inimigo: causa 40/65/90 (+50% do ataque) de dano físico e deixa o alvo na mira por 5 s.',
        cd: [7, 6.5, 6], mana: [45, 50, 55], maxRank: 3,
        target: 'skillshot', range: 950,
        effects: [
          { type: 'projectile', speed: 1800, width: 60, range: 950, pierce: false, onHit: [
            { type: 'damage', kind: 'physical', base: [40, 65, 90], scale: { ad: 0.5 } },
            { type: 'mark', mark: 'mira', duration: 5 },
          ] },
        ],
      },
      {
        key: 'W', name: 'Bolinhas de Gude',
        desc: 'Espalha bolinhas de gude no ponto marcado (raio 200): causa 25/40/55 (+25% do ataque) de dano físico e, por 3 s, quem pisa nelas fica 30/35/40% mais lento.',
        cd: [14, 13, 12], mana: [55, 60, 65], maxRank: 3,
        target: 'point', range: 750,
        effects: [
          { type: 'circle', radius: 200, delay: 0, onHit: [
            { type: 'damage', kind: 'physical', base: [25, 40, 55], scale: { ad: 0.25 } },
          ] },
          { type: 'zone', radius: 200, duration: 3, tick: 0.25, onTick: [
            { type: 'slow', amount: [0.3, 0.35, 0.4], duration: 0.3 },
          ] },
        ],
      },
      {
        key: 'E', name: 'Pipa Avoada',
        desc: 'Sai correndo atrás de uma pipa avoada: +30/40/50% de velocidade por 2 s e +20/25/30% de velocidade de ataque por 3 s.',
        cd: [16, 15, 14], mana: [40, 40, 40], maxRank: 3,
        target: 'self', range: 0,
        effects: [
          { type: 'buff', stat: 'ms', mult: [0.3, 0.4, 0.5], duration: 2 },
          { type: 'buff', stat: 'as', mult: [0.2, 0.25, 0.3], duration: 3 },
        ],
      },
      {
        key: 'R', name: 'Corta a Linha',
        desc: 'Manda a pipa de cerol rasgando o céu em linha reta (alcance 1100): todo inimigo no caminho sofre 90/135/180 (+45% do ataque) de dano físico e fica 30% mais lento por 1 s; quem estava na mira leva 40% a mais e sai da mira.',
        cd: [90, 80, 70], mana: [100, 100, 100], maxRank: 3,
        target: 'skillshot', range: 1100,
        effects: [
          { type: 'projectile', speed: 1600, width: 110, range: 1100, pierce: true, onHit: [
            { type: 'damage', kind: 'physical', base: [90, 135, 180], scale: { ad: 0.45 }, bonus: { when: 'marked', mark: 'mira', mult: 1.4 } },
            { type: 'slow', amount: 0.3, duration: 1 },
          ] },
        ],
      },
    ],
  },

  {
    id: 'dalva-arpao',
    name: 'Dalva Arpão',
    title: 'A Jangadeira do Ceará',
    role: 'atirador',
    melee: false,
    difficulty: 1,
    colors: { main: '#1F6F8B', accent: '#F4E3B1' },
    look: 'Pescadora de chapéu de palha largo e colete azul-mar, vista de cima: chapéu redondo cor de areia, um arpão comprido apontado para a frente e uma pequena vela triangular nas costas.',
    base: { hp: 560, hpPerLvl: 92, mana: 300, manaPerLvl: 34, ad: 58, adPerLvl: 3, armor: 24, armorPerLvl: 3.6, mr: 30, as: 0.67, asPerLvl: 0.028, range: 500, ms: 330 },
    // Harpoon one fish and reel it in: her attacks hit the hooked target much harder.
    passive: {
      name: 'Peixe Fisgado',
      desc: 'Os ataques básicos de Dalva causam 3 (+6% do ataque) de dano físico extra; contra um inimigo fisgado, o dobro (a fisgada continua).',
      trigger: 'onAttack',
      effects: [
        { type: 'damage', kind: 'physical', base: 3, scale: { ad: 0.06 }, bonus: { when: 'marked', mark: 'fisgado', mult: 2, consume: false } },
      ],
    },
    abilities: [
      {
        key: 'Q', name: 'Arpoada',
        desc: 'Arremessa um arpão que atravessa todos os inimigos em linha (alcance 900): causa 45/70/95 (+50% do ataque) de dano físico, deixa-os 20% mais lentos por 1 s e fisgados por 5 s.',
        cd: [9, 8.5, 8], mana: [45, 50, 55], maxRank: 3,
        target: 'skillshot', range: 900,
        effects: [
          { type: 'projectile', speed: 1700, width: 70, range: 900, pierce: true, onHit: [
            { type: 'damage', kind: 'physical', base: [45, 70, 95], scale: { ad: 0.5 } },
            { type: 'slow', amount: 0.2, duration: 1 },
            { type: 'mark', mark: 'fisgado', duration: 5 },
          ] },
        ],
      },
      {
        key: 'W', name: 'Vento de Popa',
        desc: 'Pega o vento de popa: +25/30/35% de velocidade de ataque e +15% de velocidade por 4 s.',
        cd: [15, 14, 13], mana: [50, 50, 50], maxRank: 3,
        target: 'self', range: 0,
        effects: [
          { type: 'buff', stat: 'as', mult: [0.25, 0.3, 0.35], duration: 4 },
          { type: 'buff', stat: 'ms', mult: 0.15, duration: 4 },
        ],
      },
      {
        key: 'E', name: 'Remada',
        desc: 'Gira o remo num cone curto à frente (alcance 260): causa 40/60/80 (+40% do ataque) de dano físico e empurra os inimigos 250 para longe.',
        cd: [16, 15, 14], mana: [60, 60, 60], maxRank: 3,
        target: 'skillshot', range: 260,
        effects: [
          { type: 'cone', angle: 90, range: 260, onHit: [
            { type: 'damage', kind: 'physical', base: [40, 60, 80], scale: { ad: 0.4 } },
            { type: 'knockback', distance: 250 },
          ] },
        ],
      },
      {
        key: 'R', name: 'Arrastão',
        desc: 'Lança a rede de arrasto no ponto marcado (alcance 800); após 0,5 s ela fecha num raio de 300: puxa os inimigos até 220 para o centro, prende por 1/1,25/1,5 s, causa 90/135/180 (+40% do ataque) de dano físico e deixa todos fisgados.',
        cd: [100, 90, 80], mana: [100, 100, 100], maxRank: 3,
        target: 'point', range: 800,
        effects: [
          { type: 'circle', radius: 300, delay: 0.5, onHit: [
            { type: 'pull', distance: 220 },
            { type: 'root', duration: [1, 1.25, 1.5] },
            { type: 'damage', kind: 'physical', base: [90, 135, 180], scale: { ad: 0.4 } },
            { type: 'mark', mark: 'fisgado', duration: 5 },
          ] },
        ],
      },
    ],
  },

  // ------------------------------------------------------------------ SUPORTES
  {
    id: 'lia-repique',
    name: 'Lia Repique',
    title: 'A Rainha da Bateria',
    role: 'suporte',
    melee: false,
    difficulty: 2,
    colors: { main: '#6A1B9A', accent: '#FFD23F' },
    look: 'Ritmista de chapéu de plumas com um repique no peito, vista de cima: círculo roxo, tambor redondo dourado à frente e um leque de penas douradas atrás.',
    base: { hp: 580, hpPerLvl: 100, mana: 380, manaPerLvl: 42, ad: 52, adPerLvl: 2.8, armor: 24, armorPerLvl: 3.8, mr: 30, as: 0.64, asPerLvl: 0.015, range: 500, ms: 340 },
    // The bateria plays for the whole team; land the drumstick to keep the beat coming.
    passive: {
      name: 'Esquenta',
      desc: 'Cada habilidade de Lia esquenta a bateria: ela e os aliados num raio de 550 ganham +25 de velocidade e +10% de velocidade de ataque por 2,5 s (no máximo uma vez a cada 2 s).',
      trigger: 'onAbility', cd: 2,
      effects: [
        { type: 'circle', radius: 550, delay: 0, onHit: [
          { type: 'buff', stat: 'ms', add: 25, duration: 2.5 },
          { type: 'buff', stat: 'as', mult: 0.1, duration: 2.5 },
        ] },
      ],
    },
    abilities: [
      {
        key: 'Q', name: 'Baqueta Voadora',
        desc: 'Arremessa uma baqueta em linha reta (alcance 850) no primeiro inimigo: causa 55/85/115 (+45% do poder) de dano mágico e 25% de lentidão por 1 s. Se acertar, reduz em 40% as recargas atuais de W e E.',
        cd: [8, 7.5, 7], mana: [50, 55, 60], maxRank: 3,
        target: 'skillshot', range: 850,
        effects: [
          { type: 'projectile', speed: 1500, width: 70, range: 850, pierce: false, onHit: [
            { type: 'damage', kind: 'magic', base: [55, 85, 115], scale: { ap: 0.45 } },
            { type: 'slow', amount: 0.25, duration: 1 },
            { type: 'refund', slots: [1, 2], value: 0.4 },
          ] },
        ],
      },
      {
        key: 'W', name: 'Samba no Pé',
        desc: 'Puxa o samba: Lia e os aliados num raio de 550 ganham +20% de velocidade por 2,5 s e +20/30/40% de velocidade de ataque por 4 s.',
        cd: [16, 15, 14], mana: [60, 65, 70], maxRank: 3,
        target: 'self', range: 550,
        effects: [
          { type: 'circle', radius: 550, delay: 0, onHit: [
            { type: 'buff', stat: 'ms', mult: 0.2, duration: 2.5 },
            { type: 'buff', stat: 'as', mult: [0.2, 0.3, 0.4], duration: 4 },
          ] },
        ],
      },
      {
        key: 'E', name: 'Apito do Mestre',
        desc: 'Apita no ponto marcado (alcance 800) e, após 0,5 s, num raio de 220 causa 45/70/95 (+40% do poder) de dano mágico, 50% a mais em inimigos lentos, atordoados ou presos, e silencia por 1/1,2/1,4 s.',
        cd: [15, 14, 13], mana: [60, 65, 70], maxRank: 3,
        target: 'point', range: 800,
        effects: [
          { type: 'circle', radius: 220, delay: 0.5, onHit: [
            { type: 'damage', kind: 'magic', base: [45, 70, 95], scale: { ap: 0.4 }, bonus: { when: 'cc', mult: 1.5 } },
            { type: 'silence', duration: [1, 1.2, 1.4] },
          ] },
        ],
      },
      {
        key: 'R', name: 'Paradinha',
        desc: 'A bateria para de repente: após 0,5 s, inimigos num raio de 450 ficam atordoados por 0,75/0,9/1 s. Na volta (1,5 s), a bateria explode: inimigos na área sofrem 100/150/200 (+40% do poder) de dano mágico e são empurrados 200, e Lia e os aliados na área ganham +30% de velocidade de ataque e +20% de velocidade por 3 s.',
        cd: [110, 100, 90], mana: [100, 100, 100], maxRank: 3,
        target: 'self', range: 450,
        effects: [
          { type: 'circle', radius: 450, delay: 0.5, onHit: [
            { type: 'stun', duration: [0.75, 0.9, 1] },
          ] },
          { type: 'circle', radius: 450, delay: 1.5, onHit: [
            { type: 'damage', kind: 'magic', base: [100, 150, 200], scale: { ap: 0.4 } },
            { type: 'knockback', distance: 200 },
            { type: 'buff', stat: 'as', mult: 0.3, duration: 3 },
            { type: 'buff', stat: 'ms', mult: 0.2, duration: 3 },
          ] },
        ],
      },
    ],
  },

  {
    id: 'vo-arruda',
    name: 'Vó Arruda',
    title: 'A Benzedeira da Vila',
    role: 'suporte',
    melee: false,
    difficulty: 1,
    colors: { main: '#4F772D', accent: '#F5F1E6' },
    look: 'Senhora baixinha de lenço branco na cabeça e xale verde, vista de cima: círculo verde-folha com um coque branco no centro e um raminho de arruda balançando à frente.',
    base: { hp: 560, hpPerLvl: 95, mana: 400, manaPerLvl: 42, ad: 50, adPerLvl: 2.6, armor: 22, armorPerLvl: 3.6, mr: 32, as: 0.62, asPerLvl: 0.015, range: 500, ms: 330 },
    // The evil eye weakens whoever she curses, and her prayers punish the cursed.
    passive: {
      name: 'Quebranto',
      desc: 'Os ataques básicos de Vó Arruda põem quebranto no alvo (4 s): ele causa 12% menos dano de ataque e de poder por 3 s. As habilidades dela causam 50% a mais em quem tem quebranto e tiram o quebranto.',
      trigger: 'onAttack',
      effects: [
        { type: 'mark', mark: 'quebranto', duration: 4 },
        { type: 'buff', stat: 'ad', mult: -0.12, duration: 3 },
        { type: 'buff', stat: 'ap', mult: -0.12, duration: 3 },
      ],
    },
    abilities: [
      {
        key: 'Q', name: 'Ramo de Arruda',
        desc: 'Sacode o ramo de arruda num cone à frente (alcance 500): causa 60/90/120 (+50% do poder) de dano mágico (+50% em quem tem quebranto, que é tirado), deixa 20% mais lento por 1,5 s e põe quebranto de novo (4 s).',
        cd: [8, 7.5, 7], mana: [55, 60, 65], maxRank: 3,
        target: 'skillshot', range: 500,
        effects: [
          { type: 'cone', angle: 70, range: 500, onHit: [
            { type: 'damage', kind: 'magic', base: [60, 90, 120], scale: { ap: 0.5 }, bonus: { when: 'marked', mark: 'quebranto', mult: 1.5 } },
            { type: 'slow', amount: 0.2, duration: 1.5 },
            { type: 'mark', mark: 'quebranto', duration: 4 },
          ] },
        ],
      },
      {
        key: 'W', name: 'Chá de Boldo',
        desc: 'Joga uma cuia de chá no ponto marcado (alcance 700); após 0,35 s, num raio de 220: aliados (e ela mesma) recuperam 40/65/90 (+25% do poder) + 10% da vida que lhes falta; inimigos sofrem 30/50/70 (+25% do poder) de dano mágico (+50% em quem tem quebranto, que é tirado), ficam 20% mais lentos e recebem 40% menos cura por 3 s.',
        cd: [13, 12, 11], mana: [70, 75, 80], maxRank: 3,
        target: 'point', range: 700,
        effects: [
          { type: 'circle', radius: 220, delay: 0.35, onHit: [
            { type: 'heal', base: [40, 65, 90], scale: { ap: 0.25, tMissingHp: 0.1 } },
            { type: 'damage', kind: 'magic', base: [30, 50, 70], scale: { ap: 0.25 }, bonus: { when: 'marked', mark: 'quebranto', mult: 1.5 } },
            { type: 'slow', amount: 0.2, duration: 1 },
            { type: 'antiheal', value: 0.4, duration: 3 },
          ] },
        ],
      },
      {
        key: 'E', name: 'Fitinha do Bonfim',
        desc: 'Amarra uma fitinha num aliado a até 650 (ou em si mesma): ele ganha um escudo de 55/85/115 (+40% do poder) e +10/15/20 de armadura e resistência mágica por 3 s.',
        cd: [12, 11.5, 11], mana: [60, 65, 70], maxRank: 3,
        target: 'unit', range: 650,
        effects: [
          { type: 'shield', base: [55, 85, 115], scale: { ap: 0.4 }, duration: 3 },
          { type: 'buff', stat: 'armor', add: [10, 15, 20], duration: 3 },
          { type: 'buff', stat: 'mr', add: [10, 15, 20], duration: 3 },
        ],
      },
      {
        key: 'R', name: 'Corpo Fechado',
        desc: 'Reza forte e fecha o corpo da turma (raio 600): Vó e os aliados ganham um escudo de 120/180/240 (+50% do poder) e +20/30/40 de armadura e resistência mágica por 3 s; os inimigos na área sofrem 60/90/120 (+30% do poder) de dano mágico (+50% em quem tem quebranto), ganham quebranto (−20% de ataque e poder por 3 s) e ficam 30% mais lentos por 1,5 s.',
        cd: [110, 100, 90], mana: [100, 100, 100], maxRank: 3,
        target: 'self', range: 600,
        effects: [
          { type: 'circle', radius: 600, delay: 0, onHit: [
            { type: 'shield', base: [120, 180, 240], scale: { ap: 0.5 }, duration: 3 },
            { type: 'buff', stat: 'armor', add: [20, 30, 40], duration: 3 },
            { type: 'buff', stat: 'mr', add: [20, 30, 40], duration: 3 },
            { type: 'damage', kind: 'magic', base: [60, 90, 120], scale: { ap: 0.3 }, bonus: { when: 'marked', mark: 'quebranto', mult: 1.5 } },
            { type: 'mark', mark: 'quebranto', duration: 4 },
            { type: 'buff', stat: 'ad', mult: -0.2, duration: 3 },
            { type: 'buff', stat: 'ap', mult: -0.2, duration: 3 },
            { type: 'slow', amount: 0.3, duration: 1.5 },
          ] },
        ],
      },
    ],
  },

  // ------------------------------------------------------------------ ASSASSINOS
  {
    id: 'rasga',
    name: 'Rasga',
    title: 'A Rasga-Mortalha',
    role: 'assassino',
    melee: true,
    difficulty: 3,
    colors: { main: '#3A2E4F', accent: '#F2E9D8' },
    look: 'Assassina de capa de penas cinza-noite e máscara branca de coruja em forma de coração, vista de cima: círculo escuro com duas asas pontudas abertas e o disco branco do rosto bem visível.',
    base: { hp: 580, hpPerLvl: 100, mana: 340, manaPerLvl: 38, ad: 58, adPerLvl: 3, armor: 26, armorPerLvl: 3.8, mr: 32, as: 0.66, asPerLvl: 0.02, range: 125, ms: 355 },
    // Cry the omen, then tear the shroud: marked targets take her attacks and dive far harder.
    passive: {
      name: 'Mortalha',
      desc: 'O pio (Q) e o voo rasante (E) de Rasga põem agouro (4 s). O ataque básico de Rasga rasga a mortalha: 10 (+12% do poder) + 2% da vida que falta ao alvo como dano mágico extra; num alvo com agouro, quatro vezes isso, e o agouro se cumpre (é consumido).',
      trigger: 'onAttack',
      effects: [
        { type: 'damage', kind: 'magic', base: 10, scale: { ap: 0.12, tMissingHp: 0.02 }, bonus: { when: 'marked', mark: 'agouro', mult: 4 } },
      ],
    },
    abilities: [
      {
        key: 'Q', name: 'Pio Rasgado',
        desc: 'Solta o pio rasgado num cone à frente (alcance 450): causa 60/95/130 (+60% do poder) de dano mágico e põe agouro por 4 s.',
        cd: [6, 5.5, 5], mana: [50, 55, 60], maxRank: 3,
        target: 'skillshot', range: 450,
        effects: [
          { type: 'cone', angle: 50, range: 450, onHit: [
            { type: 'damage', kind: 'magic', base: [60, 95, 130], scale: { ap: 0.6 } },
            { type: 'mark', mark: 'agouro', duration: 4 },
          ] },
        ],
      },
      {
        key: 'W', name: 'Penas ao Vento',
        desc: 'Bate as asas em volta de si (raio 260): causa 45/70/95 (+45% do poder) de dano mágico, 50% a mais em quem tem agouro (sem consumir), silencia por 0,75 s e Rasga ganha +30% de velocidade por 1,5 s.',
        cd: [13, 12, 11], mana: [60, 65, 70], maxRank: 3,
        target: 'self', range: 260,
        effects: [
          { type: 'circle', radius: 260, delay: 0, onHit: [
            { type: 'damage', kind: 'magic', base: [45, 70, 95], scale: { ap: 0.45 }, bonus: { when: 'marked', mark: 'agouro', mult: 1.5, consume: false } },
            { type: 'silence', duration: 0.75 },
          ] },
          { type: 'buff', stat: 'ms', mult: 0.3, duration: 1.5 },
        ],
      },
      {
        key: 'E', name: 'Voo Rasante',
        desc: 'Dá um voo rasante de até 450: cada inimigo no caminho sofre 35/55/75 (+30% do poder) de dano mágico, fica 30% mais lento por 1 s e com agouro.',
        cd: [13, 12, 11], mana: [50, 55, 60], maxRank: 3,
        target: 'point', range: 450,
        effects: [
          { type: 'dash', distance: 450, speed: 1300, stopOnHit: false, onHit: [
            { type: 'damage', kind: 'magic', base: [35, 55, 75], scale: { ap: 0.3 } },
            { type: 'slow', amount: 0.3, duration: 1 },
            { type: 'mark', mark: 'agouro', duration: 4 },
          ] },
        ],
      },
      {
        key: 'R', name: 'Mortalha Rasgada',
        desc: 'Mergulha num inimigo a até 550: causa 150/225/300 (+60% do poder) de dano mágico, 50% a mais se ele tiver agouro (consumido), e depois rasga 40/60/80 (+20% do poder) + 12% da vida que lhe falta, 50% a mais se ele estiver abaixo de 35% da vida.',
        cd: [90, 75, 60], mana: [100, 100, 100], maxRank: 3,
        target: 'unit', range: 550,
        effects: [
          { type: 'dash', distance: 700, speed: 1800, stopOnHit: true, onHit: [
            { type: 'damage', kind: 'magic', base: [150, 225, 300], scale: { ap: 0.6 }, bonus: { when: 'marked', mark: 'agouro', mult: 1.5 } },
            { type: 'damage', kind: 'magic', base: [40, 60, 80], scale: { ap: 0.2, tMissingHp: 0.12 }, bonus: { when: 'lowHp', below: 0.35, mult: 1.5 } },
          ] },
        ],
      },
    ],
  },

  {
    id: 'ventania',
    name: 'Ventania',
    title: 'O Moleque do Redemoinho',
    role: 'assassino',
    melee: true,
    difficulty: 3,
    colors: { main: '#C1440E', accent: '#F6D7A7' },
    look: 'Moleque magro de lenço vermelho no pescoço girando dentro de um redemoinho de poeira, visto de cima: espiral cor de areia com um ponto vermelho no centro e uma ponta de lenço esvoaçando.',
    base: { hp: 590, hpPerLvl: 100, mana: 300, manaPerLvl: 34, ad: 62, adPerLvl: 3.5, armor: 27, armorPerLvl: 3.8, mr: 32, as: 0.68, asPerLvl: 0.025, range: 125, ms: 355 },
    // A dust devil feeds on what it takes: every kill gives the wind back.
    passive: {
      name: 'Leva Tudo',
      desc: 'Ao abater qualquer unidade, o redemoinho cresce: as recargas atuais de Q, W e E caem 25% e Ventania ganha +20% de velocidade por 2 s (no máximo uma vez a cada 1,5 s).',
      trigger: 'onKill', cd: 1.5,
      effects: [
        { type: 'refund', slots: [0, 1, 2], value: 0.25 },
        { type: 'buff', stat: 'ms', mult: 0.2, duration: 2 },
      ],
    },
    abilities: [
      {
        key: 'Q', name: 'Poeirada',
        desc: 'Joga poeira nos olhos num cone à frente (alcance 350): causa 60/95/130 (+80% do ataque extra) de dano físico, deixa os inimigos 25% mais lentos por 1 s e 25% mais lentos no ataque por 2 s.',
        cd: [7, 6.5, 6], mana: [40, 45, 50], maxRank: 3,
        target: 'skillshot', range: 350,
        effects: [
          { type: 'cone', angle: 60, range: 350, onHit: [
            { type: 'damage', kind: 'physical', base: [60, 95, 130], scale: { ad: 0.2, bonusAd: 0.8 } },
            { type: 'slow', amount: 0.25, duration: 1 },
            { type: 'buff', stat: 'as', mult: -0.25, duration: 2 },
          ] },
        ],
      },
      {
        key: 'W', name: 'Rodamoinho',
        desc: 'Gira como um rodamoinho (raio 250): causa 45/70/95 (+20% do ataque, +50% do ataque extra) de dano físico, 40% a mais em inimigos lentos, atordoados ou presos, e ganha +30/35/40% de velocidade por 1,5 s.',
        cd: [11, 10, 9], mana: [50, 55, 60], maxRank: 3,
        target: 'self', range: 250,
        effects: [
          { type: 'circle', radius: 250, delay: 0, onHit: [
            { type: 'damage', kind: 'physical', base: [45, 70, 95], scale: { ad: 0.2, bonusAd: 0.5 }, bonus: { when: 'cc', mult: 1.4 } },
          ] },
          { type: 'buff', stat: 'ms', mult: [0.3, 0.35, 0.4], duration: 1.5 },
        ],
      },
      {
        key: 'E', name: 'Rabo de Vento',
        desc: 'Corta o caminho como uma rajada até 400, causando 35/55/75 (+20% do ataque, +40% do ataque extra) de dano físico a cada inimigo atravessado.',
        cd: [13, 12, 11], mana: [50, 55, 60], maxRank: 3,
        target: 'point', range: 400,
        effects: [
          { type: 'dash', distance: 400, speed: 1400, stopOnHit: false, onHit: [
            { type: 'damage', kind: 'physical', base: [35, 55, 75], scale: { ad: 0.2, bonusAd: 0.4 } },
          ] },
        ],
      },
      {
        key: 'R', name: 'Vendaval',
        desc: 'Vira um vendaval e atravessa até 600 em linha reta: cada inimigo no caminho sofre 120/180/240 (+30% do ataque, +80% do ataque extra) de dano físico, 60% a mais se estiver abaixo de 40% da vida, e fica silenciado por 1 s. Onde para, deixa um redemoinho por 2 s (raio 250) que puxa os inimigos 40 para o centro a cada 0,5 s.',
        cd: [90, 75, 60], mana: [100, 100, 100], maxRank: 3,
        target: 'point', range: 600,
        effects: [
          { type: 'dash', distance: 600, speed: 1800, stopOnHit: false, onHit: [
            { type: 'damage', kind: 'physical', base: [120, 180, 240], scale: { ad: 0.3, bonusAd: 0.8 }, bonus: { when: 'lowHp', below: 0.4, mult: 1.6 } },
            { type: 'silence', duration: 1 },
          ] },
          { type: 'zone', radius: 250, duration: 2, tick: 0.5, onTick: [
            { type: 'pull', distance: 40 },
          ] },
        ],
      },
    ],
  },
];
