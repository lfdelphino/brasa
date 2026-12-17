// Brasa: feitiços de jogador (teclas D e F). Todo herói leva o Pulo do Gato no D e escolhe um para o F no lobby.
// The engine (sim.js castSpell) implements each id; numbers here are what the player reads and what the engine uses.

export const SPELLS = [
  {
    id: 'pulo', name: 'Pulo do Gato', cd: 210, range: 430, fixed: true,
    desc: 'Some e reaparece até 430 de distância, na direção do cursor. Funciona preso, não atordoado.',
  },
  {
    id: 'folego', name: 'Fôlego', cd: 180, range: 750,
    heal: 90, healPerLvl: 18, ms: 0.3, msDur: 1.5,
    desc: 'Cura você e o aliado mais ferido por perto em 90 + 18 por nível e dá 30% de velocidade por 1,5 s.',
  },
  {
    id: 'ticao', name: 'Tição', cd: 160, range: 600,
    dmg: 40, dmgPerLvl: 15, dur: 5, antiheal: 0.4,
    desc: 'Queima um herói inimigo: 40 + 15 por nível de dano verdadeiro em 5 s, e ele recebe 40% menos cura.',
  },
  {
    id: 'disparada', name: 'Disparada', cd: 170,
    ms: 0.45, dur: 8,
    desc: '+45% de velocidade por 8 s, atravessando unidades.',
  },
  {
    id: 'couro', name: 'Couro Grosso', cd: 170,
    shield: 100, shieldPerLvl: 25, dur: 2.5,
    desc: 'Escudo de 100 + 25 por nível por 2,5 s.',
  },
  {
    id: 'facao', name: 'Facão da Mata', cd: 70, range: 500,
    dmg: 450, dmgPerLvl: 25, heal: 90, healPct: 0.05,
    desc: '450 + 25 por nível de dano verdadeiro num monstro ou minion. Em monstro, cura 90 + 5% da sua vida máxima. Feito pra selva.',
  },
];

// Second spell when the player picks none (bots too). Junglers get Facão da Mata.
export const DEFAULT_SPELL = { atirador: 'folego', suporte: 'couro', mago: 'ticao', assassino: 'ticao', tanque: 'folego', lutador: 'ticao' };

// Tocaia: the ward every hero carries on key 4.
export const WARD = { name: 'Tocaia', charges: 2, recharge: 80, life: 90, range: 600, vision: 900, hits: 3, max: 3, gold: 25 };
