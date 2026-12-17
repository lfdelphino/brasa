# Brasa: technical spec (working title)

A browser MOBA for a group of friends: 1v1 up to 5v5, empty slots filled by bots, matches of about 15 to 20 minutes, played from a link. Everything original: no names, characters, abilities, items or art from League of Legends, Dota or any other game. Genre conventions (lanes, towers, minions, last hits, items, levels) are fine.

Language of everything the player sees: Brazilian Portuguese.

## Platform

- Static site on GitHub Pages, ES modules, no build step. One `index.html`, code in `js/`.
- Canvas 2D, top-down view, camera follows the player's hero (space bar centers it).
- Online: one player hosts. The host's browser runs the authoritative simulation; the others connect over WebRTC data channels (PeerJS 1.5.4 from unpkg), send inputs and receive snapshots. Same model as the Empurrão game.
- Simulation: fixed 30 ticks per second on the host, snapshots at 15 per second, clients interpolate.

## Controls (desktop)

- Right click on ground: move. Right click on an enemy: attack it (chase and auto-attack).
- Q, W, E, R: abilities, aimed at the mouse cursor. R unlocks at level 6.
- Ctrl+Q/W/E/R: spend a skill point on that ability (also clickable in the HUD).
- B: return to base (4 s channel, cancelled by moving or taking damage).
- P or the shop button: shop, only usable in your own base area.
- Tab: scoreboard. Space: center camera. Y: lock camera on hero.

## World

- Map: square, 2400 x 2400 world units, origin top-left. Blue base bottom-left, Red base top-right.
- Three lanes (top, mid, bot) as polylines of waypoints from base to base, a river on the anti-diagonal, jungle areas between lanes with neutral camps.
- Walls are polygons; movement uses a coarse grid (cell 40 units, 60 x 60) with A* for heroes and simple lane-following for minions. Units are circles and push each other apart softly.

## Entities (all share these fields)

```
id, kind ('hero'|'minion'|'tower'|'core'|'neutral'|'proj'|'zone'), team (0 blue, 1 red, 2 neutral),
x, y, r (radius), hp, maxHp, mana, maxMana, ad (attack damage), ap (ability power),
armor, mr (magic resist), as (attacks per second), range, ms (move speed, units/s),
buffs: [{type, value, until, src}]
```

Damage formula: physical damage is multiplied by `100 / (100 + armor)`, magic by `100 / (100 + mr)`. True damage ignores both.

Reference scale (balance everything against these):

| Thing | Value |
|---|---|
| Hero level 1 HP | 520 to 680 |
| Hero level 12 HP (max level) | 1500 to 2200 |
| Hero attack damage, level 1 | 50 to 65 |
| Hero move speed | 330 to 360 |
| Melee range / ranged range | 125 / 500 |
| Melee minion | 420 HP, 12 AD, gives 20 gold |
| Ranged minion | 280 HP, 22 AD, range 450, gives 15 gold |
| Siege minion (every 3rd wave) | 850 HP, 40 AD, gives 50 gold |
| Outer tower / inner tower / base tower | 2500 / 3000 / 3500 HP, 150 AD, range 650 |
| Core (Núcleo) | 4000 HP, destroying it wins |
| Starting gold | 500 |
| Passive gold | 2 per second |
| Hero kill | 300 gold (assists split 150) |
| Max level | 12 |

Waves spawn every 25 seconds from minute 0:30: 3 melee + 2 ranged per lane, plus 1 siege every 3rd wave. Towers must fall in order (outer, inner, base tower) before the core can be hit. Towers prioritise minions; they switch to a hero who attacks an allied hero in range.

## Ability building blocks

Every hero ability is built from these primitives, so new heroes need no engine changes. An ability is a JSON object:

```
{
  key: 'Q'|'W'|'E'|'R',
  name: 'Nome em português',
  desc: 'one sentence the player sees',
  cd: [per rank], mana: [per rank], maxRank: 5 (R: 3),
  target: 'skillshot'|'point'|'self'|'unit',  // aim at mouse
  range: number,
  effects: [ ... primitives, applied in order ... ]
}
```

Primitives (all numbers may be arrays per rank; `scale` adds `ad`/`ap` ratios):

- `{type:'projectile', speed, width, range, pierce:false, onHit:[effects]}`: travels in a line, applies `onHit` to the first enemy (or every enemy if pierce).
- `{type:'circle', radius, delay, onHit:[effects]}`: area at the target point after `delay` seconds (or around self for `target:'self'`).
- `{type:'cone', angle, range, onHit:[effects]}`
- `{type:'dash', distance, speed, stopOnHit:false, onHit:[effects]}`: moves the caster toward the point.
- `{type:'blink', distance}`: instant teleport toward the point.
- `{type:'damage', kind:'physical'|'magic'|'true', base:[..], scale:{ad:0.6, ap:0.5}}`
- `{type:'heal', base, scale}` and `{type:'shield', base, scale, duration}`
- `{type:'buff', stat:'ms'|'as'|'armor'|'mr'|'ad'|'ap', mult|add, duration}`: on the target(s) of the block it sits in (self for self-cast).
- `{type:'slow', amount:0.3, duration}`, `{type:'stun', duration}`, `{type:'root', duration}`, `{type:'silence', duration}`, `{type:'knockback', distance}`, `{type:'pull', distance}`
- `{type:'zone', radius, duration, tick, onTick:[effects]}`: lasting area at the point (ground fire, healing ring).
- `{type:'nextAttack', bonus:[effects]}`: empowers the next auto-attack.

Each hero also has one passive described in plain text plus a `passive` object using the same primitives with a trigger: `{trigger:'onAttack'|'onAbility'|'onKill'|'everyNAttacks', n, effects:[...]}`.

## Heroes data file

`js/data/heroes.js` exports an array of heroes:

```
{ id:'slug', name, title, role:'tanque'|'lutador'|'mago'|'atirador'|'suporte'|'assassino',
  melee:true|false, colors:{main:'#hex', accent:'#hex'}, look:'short visual description for the artist',
  base:{hp, hpPerLvl, mana, manaPerLvl, ad, adPerLvl, armor, armorPerLvl, mr, as, asPerLvl, range, ms},
  passive:{name, desc, ...trigger}, abilities:[Q, W, E, R] }
```

## Items data file

`js/data/items.js` exports an array of items: `{id, name, cost, tier:1|2|3, from:[ids], stats:{ad, ap, hp, mana, armor, mr, as, ms, crit, lifesteal, haste}, passive?:{name, desc, ...trigger}, desc}`. Six item slots per hero. Selling gives back 60%.
