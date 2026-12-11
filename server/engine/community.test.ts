import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyAction, createGame, hpOf, isLeaderUnit, keywordsOf, legalActions, powerOf, waitingFor } from './game.ts'
import { readText } from './cards.ts'
import { communityScripts } from './community.ts'
import { scriptStatus } from './scripts.ts'
import { chooseAction } from './ai.ts'
import type { Action, CardDef, GameState, PlayerId, UnitState } from './types.ts'

// zverev20's Splatoon cards: the Ink token and the cards that give it, each a community card
// carrying its key, as the engine knows a supported one
const card = (id: string, extra: Partial<CardDef>): CardDef => ({
  id,
  name: id,
  type: 'unit',
  cost: 0,
  power: 0,
  hp: 0,
  arena: 'ground',
  aspects: [],
  traits: [],
  unique: false,
  ...readText(extra.text),
  ...extra,
})
const community = (name: string) => {
  const script = communityScripts.find((s) => s.name === name)!
  return { name, community: script.card, ...readText(script.text), text: script.text, backText: script.backText, pilotText: script.pilotText }
}

// By its key: two community cards may share a name (two Octozeppelins)
const communityKey = (key: string) => {
  const script = communityScripts.find((s) => s.card === key)!
  return { name: script.name, community: script.card, ...readText(script.text), text: script.text, backText: script.backText, pilotText: script.pilotText }
}

const defs: CardDef[] = [
  card('leader', { type: 'leader', cost: 4, unit: { power: 3, hp: 6, arena: 'ground', keywords: {} } }),
  card('octavio', {
    ...community('DJ Octavio'),
    type: 'leader',
    cost: 5,
    unit: { power: 4, hp: 6, arena: 'ground', keywords: {}, pilot: { power: 2, hp: 2 } },
    makesLeader: true,
  }),
  card('vehicle', { cost: 3, power: 3, hp: 5, traits: ['Vehicle'] }),
  card('pilotUnit', {
    cost: 3,
    power: 2,
    hp: 2,
    traits: ['Pilot'],
    piloting: 2,
    upgrade: { power: 2, hp: 1 },
    pilotText: '[Piloting] [[2]]\nAttached unit gains [Raid 1].',
    attachedKeywords: { raid: 1 },
  }),
  card('plain', { type: 'base', hp: 30 }),
  card('ink', { ...community('Ink'), type: 'upgrade', token: true, arena: undefined }),
  card('whirl', { ...community('Octowhirl'), cost: 6, power: 5, hp: 6 }),
  card('nozzle', { ...community('Octonozzle'), cost: 4, power: 2, hp: 6 }),
  card('stomp', { ...community('Octostomp'), cost: 5, power: 5, hp: 5 }),
  card('copter', { ...community('Octocopter'), cost: 2, power: 2, hp: 2 }),
  card('trooper', { ...community('Octotrooper'), cost: 2, power: 2, hp: 2 }),
  card('squee', { ...community('Squee-G'), cost: 1, power: 1, hp: 1 }),
  card('zapfish', { ...community('Imprisoned Zapfish'), cost: 2, power: 1, hp: 3 }),
  card('octobot', { ...community('Enter the Octobot!'), type: 'event', cost: 3, arena: undefined }),
  card('maw', { cost: 6, power: 5, hp: 7, traits: ['Octarian', 'Octoweapon', 'Droid'] }),
  card('big', { cost: 5, power: 5, hp: 5 }),
  card('small', { cost: 1, power: 1, hp: 4 }),
  card('drone', { cost: 1, power: 1, hp: 1, traits: ['Droid'] }),
  card('xp', { name: 'Experience', type: 'upgrade', token: true, power: 1, hp: 1, arena: undefined }),
  card('vulnerable', { ...community('Attack the Vulnerable'), type: 'event', cost: 3, arena: undefined }),
  card('elite', { ...community('Elite Octoling'), cost: 4, power: 2, hp: 5 }),
  card('torpedo', { ...community('Octorpedo'), cost: 3, power: 0, hp: 4, arena: 'space' }),
  card('marina', { ...community('Marina'), cost: 3, power: 3, hp: 3, unique: true }),
  card('twintacle', { ...community('Shielded Twintacle Octotrooper'), cost: 4, power: 3, hp: 3 }),
  card('zeppelin', { ...community('Octozeppelin'), cost: 5, power: 4, hp: 5, arena: 'space' }),
  card('blueprints', { ...community('Octarian Blueprints'), type: 'upgrade', cost: 3, power: 2, hp: 3, arena: undefined }),
  card('octoling', { ...community('Octoling'), cost: 2, power: 2, hp: 3, traits: ['Octarian', 'Octoling', 'Trooper'] }),
  card('octotrooper', { cost: 2, power: 1, hp: 2, traits: ['Octarian', 'trooper'] }),
  card('strike', { ...community('Long Distance Strike'), type: 'event', cost: 5, arena: undefined }),
  card('splat', { ...community('Splat Bomb'), type: 'event', cost: 4, arena: undefined }),
  card('shieldedTrooper', { ...community('Shielded Octotrooper'), cost: 2, power: 1, hp: 2 }),
  card('tentacle', { ...community('Tentacle'), type: 'upgrade', cost: 2, power: 2, hp: 1, arena: undefined }),
  card('stamp', { ...community('Octostamp'), cost: 3, power: 3, hp: 3 }),
  card('king', { ...community('Octobot King'), cost: 6, power: 5, hp: 6, arena: 'space', unique: true, traits: ['Octarian', 'Octoweapon', 'Vehicle'] }),
  card('pod', { ...community('Octopod'), cost: 1, power: 0, hp: 3 }),
  card('cheap', { type: 'upgrade', cost: 2, power: 1, hp: 1, arena: undefined }),
  card('callie', { ...community('Callie'), subtitle: 'Hey, DJ!', cost: 7, power: 4, hp: 9, unique: true, traits: ['Inkling', 'Octarian'] }),
  card('uncover', { ...community('Uncover the Hideout'), type: 'event', cost: 1, arena: undefined }),
  card('amped', { ...community('Amped Octostamp'), cost: 4, power: 4, hp: 4 }),
  card('inkling', { ...community('Versatile Inkling'), cost: 2, power: 1, hp: 3 }),
  card('sprinkler', { ...community('Sprinkler'), type: 'event', cost: 4, arena: undefined }),
  card('seeker', { ...community('Octoseeker'), cost: 4, power: 3, hp: 3, arena: 'space' }),
  card('mist', { ...community('Toxic Mist'), type: 'event', cost: 3, arena: undefined }),
  card('wall', { ...community('Splash Wall'), type: 'event', cost: 1, arena: undefined }),
  card('beakon', { ...community('Squid Beakon Jump'), type: 'event', cost: 1, arena: undefined }),
  card('octopodXL', { ...community('Oversized Octopod'), cost: 3, power: 0, hp: 6 }),
  card('zeppelin2', { ...communityKey('5/aa4f5990-ae62-4d36-9364-1752cd493029'), cost: 5, power: 4, hp: 5, arena: 'space' }),
  card('hidden', { cost: 2, power: 2, hp: 2, text: '[Hidden]' }),
  card('agent4', { ...community('Agent 4'), cost: 5, power: 5, hp: 5, unique: true }),
  card('burst', { ...community('Burst Bomb'), type: 'event', cost: 2, arena: undefined }),
  card('vac', { ...community('Ink Vac'), type: 'event', cost: 2, arena: undefined }),
  card('annie', { ...community('Annie and Moe'), cost: 3, power: 3, hp: 4, unique: true }),
  card('agent3', {
    ...community('Agent 3'),
    type: 'leader',
    cost: 5,
    unit: { power: 4, hp: 4, arena: 'ground', keywords: { saboteur: true } },
  }),
  card('reckless', { ...community('Reckless Octotrooper'), cost: 2, power: 2, hp: 2 }),
  card('industrial', { ...community('Industrial Squee-G'), cost: 3, power: 0, hp: 5 }),
  card('anEvent', { type: 'event', cost: 1, arena: undefined }),
]

const act = (state: GameState, p: PlayerId, action: Action) => applyAction(state, p, action)
const answer = (state: GameState, ...picks: string[]) => act(state, state.prompt!.player, { type: 'answer', picks })
const yes = (state: GameState) => answer(state, 'yes')

function table(o: { leader0?: string; units0?: string[]; units1?: string[]; hand0?: string[]; deck0?: string[] } = {}) {
  let state = createGame({
    seed: 3,
    defs,
    decks: [
      { name: 'One', leader: o.leader0 ?? 'leader', base: 'plain', deck: o.deck0 ?? Array(20).fill('big') },
      { name: 'Two', leader: 'leader', base: 'plain', deck: Array(20).fill('big') },
    ],
  })
  state = act(state, state.chooser, { type: 'first', goFirst: true })
  state = act(state, state.initiative, { type: 'mulligan', take: false })
  state = act(state, state.initiative === 0 ? 1 : 0, { type: 'mulligan', take: false })
  for (const p of [0, 1] as const) state = act(state, p, { type: 'resource', cards: state.players[p].hand.slice(0, 2).map((c) => c.id) })
  state.active = 0
  const place = (p: PlayerId, ids: string[]): UnitState[] =>
    ids.map((id, i) => ({ id: `u${p}${i}`, def: id, owner: p, arena: 'ground', damage: 0, exhausted: false, upgrades: [] }))
  state.players[0].units = place(0, o.units0 ?? [])
  state.players[1].units = place(1, o.units1 ?? [])
  state.players[0].hand = (o.hand0 ?? []).map((id, i) => ({ id: `h${i}`, def: id }))
  for (const pl of state.players) pl.resources = Array.from({ length: 8 }, (_, i) => ({ card: { id: `r${pl.name}${i}`, def: 'big' }, exhausted: false }))
  return state
}
const inkOn = (state: GameState, id: string) =>
  [...state.players[0].units, ...state.players[1].units].find((u) => u.id === id)!.upgrades.filter((u) => u.def === 'ink').length
const unit = (state: GameState, id: string) => [...state.players[0].units, ...state.players[1].units].find((u) => u.id === id)

test('every Splatoon card is scripted for its text', () => {
  for (const d of defs.filter((d) => d.community)) assert.equal(scriptStatus(d), 'scripted', d.name)
})

test('Ink: the attached unit takes 1 more combat damage, then the token is defeated', () => {
  let state = table({ units0: ['big'], units1: ['small'] })
  state.players[1].units[0].upgrades.push({ id: 'k1', def: 'ink', owner: 0 })
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  // 5 power, plus 1: a 4 HP unit is defeated either way; check on a sturdier one below
  assert.equal(unit(state, 'u10'), undefined)
  let other = table({ units0: ['small'], units1: ['big'] })
  other.players[1].units[0].upgrades.push({ id: 'k1', def: 'ink', owner: 0 })
  other = act(other, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  assert.equal(unit(other, 'u10')!.damage, 2, '1 combat damage plus 1')
  assert.equal(inkOn(other, 'u10'), 0, 'the Ink token is defeated')
})

test("Ink doesn't change damage that isn't combat damage", () => {
  let state = table({ units1: ['big'], hand0: ['whirl'] })
  state.players[1].units[0].upgrades.push({ id: 'k1', def: 'ink', owner: 0 })
  state.players[1].units[0].damage = 0
  // Octowhirl's On Attack deals 1 to each inked enemy unit: 1, not 2
  state.players[0].units = [{ id: 'u00', def: 'whirl', owner: 0, arena: 'ground', damage: 0, exhausted: false, upgrades: [] }]
  state.players[1].units.push({ id: 'u11', def: 'small', owner: 1, arena: 'ground', damage: 0, exhausted: false, upgrades: [] })
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' })
  state = yes(state)
  assert.equal(unit(state, 'u10')!.damage, 1)
  assert.equal(inkOn(state, 'u10'), 1, 'still there')
  assert.equal(unit(state, 'u11')!.damage, 0, 'no Ink, no damage')
})

test('Octowhirl gives each enemy unit an Ink token as it is played', () => {
  let state = table({ units1: ['big', 'small'], hand0: ['whirl'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  assert.equal(inkOn(state, 'u10'), 1)
  assert.equal(inkOn(state, 'u11'), 1)
})

test('Octonozzle may give the attacker an Ink token when the defense ends', () => {
  let state = table({ units0: ['small'], units1: ['nozzle'] })
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  assert.equal(state.prompt?.player, 1)
  state = yes(state)
  assert.equal(inkOn(state, 'u00'), 1)
})

test('Octonozzle gives its Ink token even when it is defeated defending', () => {
  let state = table({ units0: ['whirl'], units1: ['nozzle'] })
  state.players[1].units[0].damage = 3
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  assert.equal(unit(state, 'u10'), undefined)
  state = yes(state)
  assert.equal(inkOn(state, 'u00'), 1)
})

test('Octostomp distributes up to 3 Ink tokens when it deals combat damage to a unit', () => {
  let state = table({ units0: ['stomp'], units1: ['big', 'small'] })
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  state = answer(state, 'u11')
  state = answer(state, 'u11')
  state = answer(state)
  assert.equal(inkOn(state, 'u11'), 2, 'stopped after 2')
})

test('Octocopter gives the defending unit an Ink token when the attack ends; Octotrooper may', () => {
  let state = table({ units0: ['copter'], units1: ['big'] })
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  // 2 HP against 5 power: the Octocopter is defeated, and its attack still ends
  assert.equal(unit(state, 'u00'), undefined)
  assert.equal(inkOn(state, 'u10'), 1)
  state = table({ units0: ['copter'], units1: ['small'] })
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  assert.equal(inkOn(state, 'u10'), 1)
  state = table({ units0: ['trooper'], units1: ['small'] })
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  state = yes(state)
  assert.equal(inkOn(state, 'u10'), 1)
})

test('Squee-G, defeated, may defeat all upgrades on a friendly unit', () => {
  let state = table({ units0: ['squee', 'big'], units1: ['big'] })
  state.players[0].units[1].upgrades.push({ id: 'k1', def: 'ink', owner: 1 }, { id: 'k2', def: 'ink', owner: 1 })
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  state = answer(state, 'u01')
  assert.equal(unit(state, 'u01')!.upgrades.length, 0)
})

test('Imprisoned Zapfish may give a Shield token to a friendly Vehicle or Droid unit', () => {
  let state = table({ units0: ['drone', 'big'], hand0: ['zapfish'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  // Shielded and When Played: its own Shield first
  state = answer(state, '0')
  assert.deepEqual(state.prompt!.options.map((o) => o.id), ['u00'], 'the Droid only')
  state = answer(state, 'u00')
  assert.equal(unit(state, 'u00')!.upgrades.length, 1)
})

test('Enter the Octobot! draws an Octoweapon unit from the top 10 and may play it for free', () => {
  let state = table({ hand0: ['octobot'], deck0: ['big', 'big', 'maw', ...Array(17).fill('big')] })
  state.players[0].deck = [{ id: 'd0', def: 'big' }, { id: 'd1', def: 'maw' }, ...Array.from({ length: 15 }, (_, i) => ({ id: `d${i + 2}`, def: 'big' }))]
  state = act(state, 0, { type: 'play', card: 'h0' })
  state = answer(state, 'd1')
  state = yes(state)
  assert.ok(state.players[0].units.some((u) => u.def === 'maw'), 'in play')
})

test('DJ Octavio: his Action gives an Ink token for each friendly unit; deployed, each friendly unit inks a different enemy', () => {
  let state = table({ leader0: 'octavio', units0: ['small', 'small'], units1: ['big', 'small'] })
  state = act(state, 0, { type: 'ability', source: 'leader', index: 0 })
  state = answer(state, 'u10')
  state = answer(state, 'u10')
  assert.equal(inkOn(state, 'u10'), 2)
  state = table({ leader0: 'octavio', units0: ['small'], units1: ['big', 'small'] })
  state = act(state, 0, { type: 'deploy' })
  // Two friendly units now, him and the small one: an Ink token each to two different enemies
  state = answer(state, 'u10', 'u11')
  assert.equal(inkOn(state, 'u10'), 1)
  assert.equal(inkOn(state, 'u11'), 1)
})

test('a pilot may be played as an upgrade on a friendly Vehicle without a Pilot, for its Piloting cost', () => {
  let state = table({ units0: ['vehicle', 'big'], units1: ['vehicle'], hand0: ['pilotUnit', 'pilotUnit'] })
  const pilotPlays = legalActions(state, 0).filter((a) => a.type === 'play' && a.pilot)
  assert.deepEqual([...new Set(pilotPlays.map((a) => a.type === 'play' && a.attachTo))], ['u00'], 'the friendly Vehicle only')
  assert.ok(legalActions(state, 0).some((a) => a.type === 'play' && a.card === 'h0' && !a.pilot), 'or as a unit')
  const ready = state.players[0].resources.filter((r) => !r.exhausted).length
  state = act(state, 0, { type: 'play', card: 'h0', attachTo: 'u00', pilot: true })
  assert.equal(ready - state.players[0].resources.filter((r) => !r.exhausted).length, 2, 'Piloting 2')
  const vehicle = unit(state, 'u00')!
  assert.equal(powerOf(state, vehicle), 5, '3 + 2')
  assert.equal(hpOf(state, vehicle), 6, '5 + 1')
  assert.equal(keywordsOf(state, vehicle).raid, 1)
  state.active = 0
  assert.ok(!legalActions(state, 0).some((a) => a.type === 'play' && a.pilot), 'one Pilot on it already')
})

test('a pilot goes to the discard pile with its Vehicle', () => {
  let state = table({ units0: ['vehicle'], units1: ['big'] })
  state.players[0].units[0].upgrades.push({ id: 'p1', def: 'pilotUnit', owner: 0 })
  state.players[0].units[0].damage = 5
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  assert.ok(state.players[0].discard.some((c) => c.id === 'p1'))
})

test('DJ Octavio deploys as a pilot: his Vehicle is a leader unit, inks as it attacks, and he returns when it falls', () => {
  let state = table({ leader0: 'octavio', units0: ['vehicle'], units1: ['big', 'small'] })
  assert.ok(legalActions(state, 0).some((a) => a.type === 'deploy' && a.attachTo === 'u00'))
  state = act(state, 0, { type: 'deploy', attachTo: 'u00' })
  // When Deployed: one friendly unit, so 1 Ink token
  state = answer(state, 'u10')
  assert.equal(inkOn(state, 'u10'), 1)
  const vehicle = unit(state, 'u00')!
  assert.ok(isLeaderUnit(state, vehicle), 'Attached unit is a leader unit.')
  assert.equal(powerOf(state, vehicle), 5, '3 + 2')
  assert.ok(state.players[0].leader.deployed)
  // On Attack, from his Piloting box
  state.active = 0
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' })
  state = answer(state, 'u11')
  assert.equal(inkOn(state, 'u11'), 1)
  // Defeated with it: back to the base zone, exhausted, and deployable no more (Epic Action used)
  // 7 HP with him: 6 damage, and the enemy's 5-power unit finishes it
  unit(state, 'u00')!.damage = 6
  state.active = 1
  state = act(state, 1, { type: 'attack', attacker: 'u10', target: 'u00' })
  assert.equal(unit(state, 'u00'), undefined)
  assert.equal(state.players[0].leader.deployed, false)
  assert.equal(state.players[0].leader.exhausted, true)
})

// --- The second batch: the cards that use the Ink tokens ---

const enemyInked = (state: GameState, id: string, count: number) => {
  const u = unit(state, id)!
  for (let i = 0; i < count; i++) u.upgrades.push({ id: `k${id}${i}`, def: 'ink', owner: 0 })
}
// To the next action phase: both pass, then neither resources a card
function nextActionPhase(state: GameState) {
  state = act(state, state.active, { type: 'pass' })
  state = act(state, state.active, { type: 'pass' })
  return regroup(state)
}
// The regroup phase: neither player resources a card (the one with the initiative first)
function regroup(state: GameState) {
  while (state.phase === 'regroup') state = act(state, waitingFor(state)[0], { type: 'resource', cards: [] })
  return state
}

test('Attack the Vulnerable deals 2 damage to each enemy unit with an Ink token', () => {
  let state = table({ units1: ['big', 'small'], hand0: ['vulnerable'] })
  enemyInked(state, 'u10', 1)
  state = act(state, 0, { type: 'play', card: 'h0' })
  assert.equal(unit(state, 'u10')!.damage, 2)
  assert.equal(unit(state, 'u11')!.damage, 0)
})

test('Elite Octoling gains +1/+0 for each Ink token in play; Octoling for each other friendly Octarian Trooper', () => {
  const state = table({ units0: ['elite', 'octoling', 'octotrooper', 'octoling'], units1: ['big', 'small'] })
  enemyInked(state, 'u10', 2)
  enemyInked(state, 'u11', 1)
  assert.equal(powerOf(state, unit(state, 'u00')!), 5)
  // The other Octoling and the Octarian trooper: whatever the case of its traits
  assert.equal(powerOf(state, unit(state, 'u01')!), 4)
})

test('Octorpedo may defeat itself as its attack ends, to give the defending unit 6 Ink tokens; Octopod must, for 3', () => {
  let state = table({ units0: ['torpedo'], units1: ['small'] })
  unit(state, 'u00')!.arena = 'ground'
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  state = yes(state)
  assert.equal(unit(state, 'u00'), undefined)
  assert.equal(inkOn(state, 'u10'), 6)
  assert.equal(unit(state, 'u10')!.damage, 1, 'Raid 1')
  state = table({ units0: ['pod'], units1: ['big'] })
  state.players[1].units[0].damage = 0
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  assert.equal(unit(state, 'u00'), undefined)
  // 5 power against 3 HP: the Octopod is defeated in combat, so no Ink
  assert.equal(inkOn(state, 'u10'), 0)
  state = table({ units0: ['pod'], units1: ['small'] })
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  assert.equal(unit(state, 'u00'), undefined, 'defeated by its own ability')
  assert.equal(inkOn(state, 'u10'), 3)
})

test('Marina: the first upgrade you play on another friendly unit each phase costs 1 less', () => {
  let state = table({ units0: ['marina', 'small'], hand0: ['cheap', 'cheap'] })
  const ready = () => state.players[0].resources.filter((r) => !r.exhausted).length
  // Onto Marina herself: full price
  assert.ok(legalActions(state, 0).some((a) => a.type === 'play' && a.attachTo === 'u00'))
  state = act(state, 0, { type: 'play', card: 'h0', attachTo: 'u01' })
  assert.equal(ready(), 7, 'cost 1')
  state.active = 0
  state = act(state, 0, { type: 'play', card: 'h1', attachTo: 'u01' })
  assert.equal(ready(), 5, 'the second one, full price')
})

test('Octarian Blueprints costs 1 less on an Octarian unit, and the AI pays the price of the unit it picks', () => {
  let state = table({ units0: ['octoling', 'small'], hand0: ['blueprints'] })
  for (const r of state.players[0].resources.slice(2)) r.exhausted = true
  // 2 ready: onto the Octoling only
  assert.deepEqual(
    legalActions(state, 0).flatMap((a) => (a.type === 'play' ? [a.attachTo] : [])),
    ['u00'],
  )
  state = act(state, 0, { type: 'play', card: 'h0', attachTo: 'u00' })
  assert.equal(unit(state, 'u00')!.upgrades.length, 1)
})

test('Octozeppelin gives a unit an Ink token at the start of the regroup phase', () => {
  let state = table({ units0: ['zeppelin'], units1: ['big', 'small'] })
  state = act(state, state.active, { type: 'pass' })
  state = act(state, state.active, { type: 'pass' })
  assert.equal(state.prompt?.player, 0)
  state = answer(state, 'u11')
  assert.equal(inkOn(state, 'u11'), 1)
  assert.equal(state.phase, 'regroup')
})

test('Long Distance Strike: at the start of the next action phase, damage equal to the revealed unit\'s power, then 1 for each Ink token, defeated', () => {
  let state = table({ units1: ['big', 'small'], hand0: ['strike', 'stomp'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  state = answer(state, 'h1')
  assert.equal(unit(state, 'u10')!.damage, 0, 'not yet')
  enemyInked(state, 'u10', 2)
  state = nextActionPhase(state)
  // Octostomp's 5 power: the big unit (5 HP) is defeated outright; the small one (4 HP) too
  state = answer(state, 'u11')
  assert.equal(unit(state, 'u11'), undefined)
  // On a sturdy inked unit: 5, then the 2 Ink tokens defeated for 2 more
  state = table({ units1: ['nozzle'], hand0: ['strike', 'copter'] })
  enemyInked(state, 'u10', 2)
  state = act(state, 0, { type: 'play', card: 'h0' })
  state = answer(state, 'h1')
  state = nextActionPhase(state)
  if (state.prompt?.text.includes('Long Distance')) state = answer(state, 'u10')
  assert.equal(unit(state, 'u10')!.damage, 4, '2, plus 1 for each Ink token')
  assert.equal(inkOn(state, 'u10'), 0)
})

test('Splat Bomb inks each enemy unit in an arena and heals your base 1 for each', () => {
  let state = table({ units1: ['big', 'small', 'zeppelin'], hand0: ['splat'] })
  unit(state, 'u12')!.arena = 'space'
  state.players[0].base.damage = 5
  state = act(state, 0, { type: 'play', card: 'h0' })
  state = answer(state, '0')
  assert.equal(inkOn(state, 'u10'), 1)
  assert.equal(inkOn(state, 'u11'), 1)
  assert.equal(inkOn(state, 'u12'), 0)
  assert.equal(state.players[0].base.damage, 3)
})

test('Shielded Octotroopers ink the unit they fought', () => {
  let state = table({ units0: ['small'], units1: ['shieldedTrooper'] })
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  state = yes(state)
  assert.equal(inkOn(state, 'u00'), 1)
  state = table({ units0: ['twintacle'], units1: ['nozzle'] })
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  // Octonozzle's own question first (the defender's), then the Twintacle's
  while (state.prompt && !state.prompt.text.includes('Twintacle')) state = answer(state, 'no')
  state = yes(state)
  assert.equal(inkOn(state, 'u10'), 2)
})

test('Tentacle: an Octoweapon or Vehicle it is on distributes 3 Ink tokens when defeated; Octostamp inks as it deals combat damage', () => {
  let state = table({ units0: ['vehicle'], units1: ['whirl', 'small'] })
  unit(state, 'u00')!.upgrades.push({ id: 'tt', def: 'tentacle', owner: 0 })
  unit(state, 'u00')!.damage = 2
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  assert.equal(unit(state, 'u00'), undefined)
  state = answer(state, 'u11')
  state = answer(state, 'u11')
  state = answer(state, 'u10')
  assert.equal(inkOn(state, 'u11'), 2)
  state = table({ units0: ['small'], units1: ['big', 'small'] })
  unit(state, 'u00')!.upgrades.push({ id: 'tt', def: 'tentacle', owner: 0 })
  unit(state, 'u00')!.damage = 3
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  assert.equal(inkOn(state, 'u10') + inkOn(state, 'u11'), 0, 'not a Vehicle')
  state = table({ units0: ['stamp'], units1: ['big', 'small'] })
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  state = answer(state, 'u11')
  assert.equal(inkOn(state, 'u11'), 1)
})

test('Octobot King may move to the ground arena with an Experience token; with DJ Octavio on it, Overwhelm and Restore 2', () => {
  let state = table({ units1: ['big'], hand0: ['king'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  state = yes(state)
  const king = state.players[0].units.find((u) => u.def === 'king')!
  assert.equal(king.arena, 'ground')
  assert.equal(king.upgrades.length, 1)
  assert.equal(keywordsOf(state, king).overwhelm, undefined)
  king.upgrades.push({ id: 'dj', def: 'octavio', owner: 0 })
  assert.equal(keywordsOf(state, king).overwhelm, true)
  assert.equal(keywordsOf(state, king).restore, 2)
})

test("the AI uses DJ Octavio's Action: an Ink token on an enemy unit is worth something to it", () => {
  const state = table({ leader0: 'octavio', units0: ['small', 'small'], units1: ['big', 'whirl'] })
  for (const u of state.players[0].units) u.exhausted = true
  state.players[0].hand = []
  // Turn 1: 2 resources, too few to deploy him
  state.players[0].resources = state.players[0].resources.slice(0, 2)
  assert.deepEqual(chooseAction(state, 0), { type: 'ability', source: 'leader', index: 0 })
})


// --- The second batch (2026-11-18) ---
const tokensOn = (state: GameState, id: string, name: string) => unit(state, id)!.upgrades.filter((u) => state.defs[u.def].name === name).length

test('Callie: a friendly unit gives an enemy unit 1 more Ink token; an event does not', () => {
  let state = table({ units0: ['callie', 'copter'], units1: ['big'] })
  assert.equal(keywordsOf(state, unit(state, 'u00')!).sentinel, true)
  state = act(state, 0, { type: 'attack', attacker: 'u01', target: 'u10' })
  assert.equal(inkOn(state, 'u10'), 2, 'the Octocopter gives 1, plus 1')
  let event = table({ units0: ['callie'], units1: ['big'], hand0: ['sprinkler'] })
  event = act(event, 0, { type: 'play', card: 'h0' })
  assert.equal(inkOn(event, 'u10'), 1, 'an event is not a unit')
})

test('Uncover the Hideout: a unit that costs 3 or more discarded from their hand', () => {
  let state = table({ hand0: ['uncover'] })
  state.players[1].hand = [{ id: 'e0', def: 'small' }, { id: 'e1', def: 'big' }, { id: 'e2', def: 'wall' }]
  state = act(state, 0, { type: 'play', card: 'h0' })
  assert.deepEqual(state.prompt!.options.map((o) => o.id), ['e1'], 'the 5-cost unit only')
  state = answer(state, 'e1')
  assert.deepEqual(state.players[1].hand.map((c) => c.id), ['e0', 'e2'])
})

test('Amped Octostamp: when defeated, an Experience token to a unit and 3 Ink tokens to another', () => {
  let state = table({ units0: ['amped', 'small'], units1: ['big'] })
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  // A 4/4 into a 5/5: defeated
  assert.equal(unit(state, 'u00'), undefined)
  state = answer(state, 'u01')
  assert.ok(state.prompt!.options.every((o) => o.id !== 'u01'), 'another unit')
  state = answer(state, 'u10')
  assert.equal(tokensOn(state, 'u01', 'Experience'), 1)
  assert.equal(inkOn(state, 'u10'), 3)
})

test('Versatile Inkling: Raid 2 while it has an Ink token', () => {
  const state = table({ units0: ['inkling'] })
  const inkling = state.players[0].units[0]
  assert.equal(keywordsOf(state, inkling).raid, 1)
  inkling.upgrades.push({ id: 'k1', def: 'ink', owner: 1 })
  assert.equal(keywordsOf(state, inkling).raid, 2)
})

test('Sprinkler: an Ink token on each enemy unit, then a resource', () => {
  let state = table({ units1: ['big', 'small'], hand0: ['sprinkler'] })
  const resources = state.players[0].resources.length
  state = act(state, 0, { type: 'play', card: 'h0' })
  assert.equal(inkOn(state, 'u10'), 1)
  assert.equal(inkOn(state, 'u11'), 1)
  assert.equal(state.players[0].resources.length, resources + 1)
})

test('Octoseeker: enemy units lose Hidden; a Shield token to a friendly unit when played', () => {
  let state = table({ hand0: ['seeker'], units0: ['big'], units1: ['hidden'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  if (state.prompt) state = answer(state, 'u00')
  assert.equal(tokensOn(state, 'u00', 'Shield'), 1)
  assert.ok(!keywordsOf(state, unit(state, 'u10')!).hidden)
})

test('Toxic Mist: the Ink tokens on 2 units become as many Weakness tokens', () => {
  let state = table({ hand0: ['mist'], units1: ['big', 'small'] })
  state.players[1].units[0].upgrades.push({ id: 'k1', def: 'ink', owner: 0 }, { id: 'k2', def: 'ink', owner: 0 })
  state = act(state, 0, { type: 'play', card: 'h0' })
  state = answer(state, 'u10', 'u11')
  assert.equal(inkOn(state, 'u10'), 0)
  assert.equal(tokensOn(state, 'u10', 'Weakness'), 2)
  assert.equal(tokensOn(state, 'u11', 'Weakness'), 0)
})

test('Splash Wall: a Shield token to a unit', () => {
  let state = table({ hand0: ['wall'], units0: ['big'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  if (state.prompt) state = answer(state, 'u00')
  assert.equal(tokensOn(state, 'u00', 'Shield'), 1)
})

test('Squid Beakon Jump: a unit played from hand, paying its cost, with an Experience token', () => {
  let state = table({ hand0: ['beakon', 'big'] })
  const ready = state.players[0].resources.filter((r) => !r.exhausted).length
  state = act(state, 0, { type: 'play', card: 'h0' })
  if (state.prompt) state = answer(state, 'h1')
  assert.equal(tokensOn(state, 'h1', 'Experience'), 1)
  assert.equal(ready - state.players[0].resources.filter((r) => !r.exhausted).length, 6, '1 for the event, 5 for the unit')
})

test('Oversized Octopod: Raid 2; may defeat itself after attacking for 6 Ink tokens on the defender', () => {
  let state = table({ units0: ['octopodXL'], units1: ['big'] })
  assert.equal(keywordsOf(state, state.players[0].units[0]).raid, 2)
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  state = yes(state)
  assert.equal(unit(state, 'u00'), undefined)
  assert.equal(inkOn(state, 'u10'), 6)
})

test('Ink: 1 more combat damage for each Ink token, then all of them are defeated', () => {
  let state = table({ units0: ['small'], units1: ['big'] })
  enemyInked(state, 'u10', 3)
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  assert.equal(unit(state, 'u10')!.damage, 4, '1 combat damage plus 3')
  assert.equal(inkOn(state, 'u10'), 0)
})

test('Agent 4: Overwhelm with 2 Ink tokens, Raid 2 too with 4', () => {
  const state = table({ units0: ['agent4'] })
  const agent = unit(state, 'u00')!
  agent.upgrades.push({ id: 'k1', def: 'ink', owner: 0 })
  assert.equal(keywordsOf(state, agent).overwhelm, undefined)
  agent.upgrades.push({ id: 'k2', def: 'ink', owner: 0 })
  assert.equal(keywordsOf(state, agent).overwhelm, true)
  assert.equal(keywordsOf(state, agent).raid, undefined)
  agent.upgrades.push({ id: 'k3', def: 'ink', owner: 0 }, { id: 'k4', def: 'ink', owner: 0 })
  assert.equal(keywordsOf(state, agent).raid, 2)
})

test('Burst Bomb deals 5 damage to a unit with an Ink token, only such a unit', () => {
  let state = table({ units1: ['big', 'small'], hand0: ['burst'] })
  enemyInked(state, 'u11', 1)
  state = act(state, 0, { type: 'play', card: 'h0' })
  if (state.prompt) {
    assert.deepEqual(state.prompt.options.map((o) => o.id), ['u11'])
    state = answer(state, 'u11')
  }
  assert.equal(unit(state, 'u11'), undefined, 'a 4 HP unit defeated')
  assert.equal(unit(state, 'u10')!.damage, 0)
})

test('Ink Vac: the next Ink tokens for a friendly unit go to an enemy unit, exhausted', () => {
  let state = table({ units0: ['small'], units1: ['big', 'nozzle'], hand0: ['vac'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  // Octonozzle inks the attacker as the defense ends: Ink Vac sends it to an enemy unit instead
  state.active = 0
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u11' })
  while (state.prompt && state.prompt.player === 1) state = yes(state)
  assert.equal(state.prompt?.player, 0)
  state = answer(state, 'u10')
  assert.equal(inkOn(state, 'u10'), 1)
  assert.equal(unit(state, 'u10')!.exhausted, true)
  assert.equal(unit(state, 'u00')?.upgrades.length ?? 0, 0)
})

test('Annie and Moe draws an event from the top 5 cards', () => {
  let state = table({ hand0: ['annie'] })
  state.players[0].deck = ['big', 'big', 'anEvent', 'big', 'big', 'big', 'big'].map((def, i) => ({ id: `d${i}`, def }))
  const before = state.players[0].hand.length
  state = act(state, 0, { type: 'play', card: 'h0' })
  if (state.prompt) state = answer(state, 'd2')
  assert.equal(state.players[0].hand.length, before)
  assert.ok(state.players[0].hand.some((c) => c.def === 'anEvent'))
})

test('Agent 3: its Action gives a friendly unit 2 Ink tokens and attacks with it, +1 power', () => {
  let state = table({ leader0: 'agent3', units0: ['big'] })
  const action = legalActions(state, 0).find((a) => a.type === 'ability')!
  state = act(state, 0, action)
  while (state.prompt) state = answer(state, state.prompt.options.find((o) => o.id === 'u00' || o.id.startsWith('base'))?.id ?? state.prompt.options[0].id)
  assert.equal(state.players[1].base.damage, 6, '5 power, Raid 1')
  assert.equal(inkOn(state, 'u00'), 2)
})

test('Reckless Octotrooper: defeated, it doubles the Ink tokens its player gives', () => {
  let state = table({ units0: ['trooper', 'reckless'], units1: ['big'] })
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  while (state.prompt && !/Reckless/.test(state.prompt.text)) state = yes(state)
  state = yes(state)
  assert.equal(unit(state, 'u01'), undefined, 'defeated')
  assert.equal(inkOn(state, 'u10'), 2)
})

test('Industrial Squee-G: enemy upgrades cannot be attached to friendly units', () => {
  const state = table({ units0: ['cheap'], units1: ['industrial', 'big'], hand0: ['cheap'] })
  state.players[0].units = []
  const plays = legalActions(state, 0).filter((a) => a.type === 'play')
  assert.equal(plays.length, 0, 'no enemy unit to attach to, and no friendly one')
  state.players[0].units = [{ id: 'u00', def: 'small', owner: 0, arena: 'ground', damage: 0, exhausted: false, upgrades: [] }]
  const onto = legalActions(state, 0).filter((a) => a.type === 'play').map((a) => (a as { attachTo?: string }).attachTo)
  assert.deepEqual(onto, ['u00'])
})

test('Octoling: +1 power for each other friendly Octarian unit, Trooper or not', () => {
  const state = table({ units0: ['octoling', 'maw', 'octotrooper'] })
  assert.equal(powerOf(state, unit(state, 'u00')!), 4)
})

// --- bluefalcon5433's Clone Wars cards (account 12) ---
const K = {
  cody: '12/d9f8d271-7450-498e-8b7c-ada4b127b4f4',
  livingForce: '12/1c42ba36-579c-4a9c-acdb-73edfd2ad5c4',
  kanan: '12/f9a10514-0a57-4660-98f9-05b17c2e8aba',
  ahsoka: '12/096c467f-8ec8-42fa-8c49-ea56b472b9f2',
  foresight: '12/fc3162fd-096a-44ee-9854-38fad78a4c9e',
  yaddle: '12/a66612e3-7c4a-40ea-b723-3e6b38175ced',
  ahsokaForce: '12/ba01db3b-bebc-441b-a24d-e78c41589989',
  delta: '12/cdf24042-9815-4b8c-8370-15f184ab3a0d',
  padawan: '12/33097f94-98b4-4dfd-b318-c787f20ca75a',
  library: '12/096d5438-886e-4ec1-b2b4-fafa1a563e39',
  atollon: '12/1e6e8f6c-5375-4c2f-8d60-92231ea60e37',
  bly: '12/a2ce4028-9f3e-45c7-8324-23d961b9d23e',
}
defs.push(
  card('cloneToken', { name: 'Clone Trooper', token: true, cost: 0, power: 2, hp: 2, traits: ['Republic', 'Clone', 'Trooper'] }),
  card('weakToken', { name: 'Weakness', type: 'upgrade', token: true, power: -1, hp: -1, arena: undefined }),
  card('shieldToken', { name: 'Shield', type: 'upgrade', token: true, power: 0, hp: 0, arena: undefined }),
  card('codyLeader', { ...communityKey(K.cody), type: 'leader', cost: 5, traits: ['Republic', 'Clone', 'Trooper'], unit: { power: 3, hp: 8, arena: 'ground', keywords: {} } }),
  card('livingForce', { ...communityKey(K.livingForce), type: 'event', cost: 9, arena: undefined }),
  card('kanan', { ...communityKey(K.kanan), cost: 6, power: 4, hp: 4, traits: ['Force', 'Jedi'] }),
  card('ahsoka', { ...communityKey(K.ahsoka), cost: 4, power: 3, hp: 5, traits: ['Force', 'Jedi', 'Republic'] }),
  card('foresight', { ...communityKey(K.foresight), type: 'upgrade', token: true, power: 1, hp: 0, arena: undefined, traits: ['Plan', 'Tactic'] }),
  card('yaddle', { ...communityKey(K.yaddle), cost: 3, power: 4, hp: 3, traits: ['Force', 'Jedi', 'Republic'] }),
  card('ahsokaForce', { ...communityKey(K.ahsokaForce), cost: 2, power: 3, hp: 3, traits: ['Force', 'Jedi', 'Republic'] }),
  card('heroLeader', { type: 'leader', cost: 4, aspects: ['Heroism'], unit: { power: 3, hp: 6, arena: 'ground', keywords: {} } }),
  card('delta', { ...communityKey(K.delta), cost: 9, power: 7, hp: 8, traits: ['Republic', 'Clone', 'Trooper'] }),
  card('padawan', { ...communityKey(K.padawan), cost: 5, power: 4, hp: 5, traits: ['Force', 'Jedi', 'Republic'], piloting: 4, pilotsOnto: 'Force', upgrade: { power: 2, hp: 3 } }),
  card('jedi', { cost: 3, power: 3, hp: 3, traits: ['Force', 'Jedi'] }),
  card('library', { ...communityKey(K.library), type: 'base', hp: 27 }),
  card('atollon', { ...communityKey(K.atollon), type: 'base', hp: 26 }),
  card('bly', { ...communityKey(K.bly), cost: 5, power: 4, hp: 5, traits: ['Republic', 'Clone', 'Trooper'] }),
)

test('Kanan Jarrus: at 0 HP in the action phase he stays, defeated at the regroup phase', () => {
  let state = table({ units0: ['kanan'], units1: ['big'] })
  state.players[0].units[0].damage = 2
  state.active = 1
  // A 5/5 attacks him (Sentinel): 7 damage on a 4/4
  state = act(state, 1, { type: 'attack', attacker: 'u10', target: 'u00' })
  const kanan = state.players[0].units.find((u) => u.def === 'kanan')
  assert.ok(kanan, 'still in play in the action phase')
  assert.ok(kanan!.damage >= hpOf(state, kanan!))
  // Not a Kanan: the same attack defeats it
  let plain = table({ units0: ['small'], units1: ['big'] })
  plain.active = 1
  plain = act(plain, 1, { type: 'attack', attacker: 'u10', target: 'u00' })
  assert.ok(!plain.players[0].units.length)
})

test('Commander Cody (leader): a Clone Trooper token, with a Weakness token while fewer than 2 non-token units', () => {
  let state = table({ leader0: 'codyLeader', units0: ['small'] })
  const ability = legalActions(state, 0).find((a) => a.type === 'ability' && a.source === 'leader')!
  state = act(state, 0, ability)
  const token = state.players[0].units.find((u) => u.def === 'cloneToken')!
  assert.ok(token, 'a Clone Trooper token')
  assert.equal(powerOf(state, token), 1, 'a Weakness token on it')
})

test('The Living Force: -5/-5 to each enemy unit only once an opponent dealt combat damage to the base this phase, 2 healed for each defeated', () => {
  let state = table({ hand0: ['livingForce'], units1: ['small', 'big', 'whirl'] })
  state.players[0].base.damage = 10
  // 9 resources for it
  state.players[0].resources.push({ card: { id: 'r9', def: 'big' }, exhausted: false })
  const none = act(structuredClone(state), 0, { type: 'play', card: 'h0' })
  assert.equal(none.players[1].units.length, 3, 'no base hit: nothing')
  state.players[0].base.hits = 1
  state.players[0].base.hitPhase = state.phaseCount
  state = act(state, 0, { type: 'play', card: 'h0' })
  assert.equal(state.players[1].units.length, 1, 'the 1/4 and the 5/5 defeated, the 5/6 left')
  assert.equal(state.players[0].base.damage, 6, '4 healed')
})

test('Coordinate: Ahsoka Tano gets Sentinel with 3 units; Atollon Command Center gives Shielded then', () => {
  const two = table({ units0: ['ahsoka', 'small'] })
  assert.ok(!keywordsOf(two, two.players[0].units[0]).sentinel)
  const three = table({ units0: ['ahsoka', 'small', 'small'] })
  assert.ok(keywordsOf(three, three.players[0].units[0]).sentinel)
  assert.equal(hpOf(three, three.players[0].units[0]), 5, "'Other' Clone and Republic units: not herself")
  const base = table({ units0: ['small', 'small'], hand0: ['big'] })
  base.players[0].base.def = 'atollon'
  const played = act(base, 0, { type: 'play', card: 'h0' })
  const big = played.players[0].units.find((u) => u.def === 'big')!
  assert.ok(big.upgrades.some((u) => u.def === 'shieldToken'), 'the third unit comes with a Shield')
})

test('Delta Squad: defeated, it may come back from the discard pile for free this phase, with 2 more Weakness tokens', () => {
  let state = table({ units0: ['delta'], units1: ['big'] })
  state.players[0].units[0].damage = 4
  state.players[0].units[0].upgrades = [{ id: 'w1', def: 'weakToken', owner: 0 }]
  // A 5/5 attacks it: 9 damage on a 7/7 (its Weakness token)
  state.active = 1
  state = act(state, 1, { type: 'attack', attacker: 'u10', target: 'u00' })
  while (state.prompt) state = act(state, state.prompt.player, chooseAction(state, state.prompt.player)!)
  assert.ok(!state.players[0].units.some((u) => u.def === 'delta'), 'defeated')
  state.active = 0
  const replay = legalActions(state, 0).find((a) => a.type === 'play' && a.card === 'u00')
  assert.ok(replay, 'playable from the discard pile')
  state = act(state, 0, replay!)
  const delta = state.players[0].units.find((u) => u.def === 'delta')!
  assert.equal(delta.upgrades.filter((u) => u.def === 'weakToken').length, 3, '1 + 2 Weakness tokens')
})

test('Delta Squad: not offered again when its Weakness tokens would defeat it as it comes back', () => {
  let state = table({ units0: ['delta'], units1: ['big'] })
  state.players[0].units[0].upgrades = Array.from({ length: 6 }, (_, i) => ({ id: `w${i}`, def: 'weakToken', owner: 0 as const }))
  state.active = 1
  state = act(state, 1, { type: 'attack', attacker: 'u10', target: 'u00' })
  while (state.prompt) state = act(state, state.prompt.player, chooseAction(state, state.prompt.player)!)
  state.active = 0
  assert.ok(!legalActions(state, 0).some((a) => a.type === 'play' && a.card === 'u00'))
})

test('Obi-Wan Kenobi (Padawan): played as an upgrade onto a friendly Force unit, not another', () => {
  const state = table({ units0: ['jedi', 'small'], hand0: ['padawan'] })
  const onto = legalActions(state, 0).filter((a) => a.type === 'play' && a.card === 'h0' && a.pilot).map((a) => (a as { attachTo?: string }).attachTo)
  assert.deepEqual(onto, ['u00'])
  const after = act(state, 0, { type: 'play', card: 'h0', attachTo: 'u00', pilot: true })
  assert.equal(hpOf(after, after.players[0].units[0]), 6, '+2/+3 on the 3/3')
})

test('Temple Library: inherit Jedi or Force from the discard pile, and the Force is with you', () => {
  let state = table()
  state.players[0].base.def = 'library'
  state.players[0].discard = [{ id: 'd1', def: 'jedi' }]
  const use = legalActions(state, 0).find((a) => a.type === 'ability' && a.source === 'base0')!
  state = act(state, 0, use)
  while (state.prompt) state = act(state, state.prompt.player, chooseAction(state, state.prompt.player)!)
  assert.ok(state.force?.[0], 'the Force is with them')
  assert.equal(state.players[0].discard.length, 0, 'the Jedi card purged')
})

test('Commander Bly: defeats a friendly Force unit and resources it, ready', () => {
  let state = table({ units0: ['jedi'], hand0: ['bly'] })
  const resources = state.players[0].resources.length
  state = act(state, 0, { type: 'play', card: 'h0' })
  while (state.prompt) state = act(state, state.prompt.player, chooseAction(state, state.prompt.player)!)
  assert.ok(!state.players[0].units.some((u) => u.def === 'jedi'))
  const slot = state.players[0].resources.find((r) => r.card.def === 'jedi')
  assert.ok(slot && !slot.exhausted, 'a ready resource')
  assert.equal(state.players[0].resources.length, resources + 1)
})

test('Ahsoka Tano (If you stop, you die) gives the Force; Yaddle with it waits a Foresight token for the leader', () => {
  let state = table({ hand0: ['ahsokaForce', 'yaddle'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  assert.ok(state.force?.[0], 'the Force is with you')
  state.active = 0
  state = act(state, 0, { type: 'play', card: 'h1' })
  assert.deepEqual(state.waitingTokens, [{ player: 0, name: 'Foresight' }])
})
test('Foresight: attaches to the leader as it deploys; on a Heroism leader, Restore 1 (and its +1/+0)', () => {
  let state = table({})
  state.players[0].leader = { ...state.players[0].leader, def: 'heroLeader' }
  state.waitingTokens = [{ player: 0, name: 'Foresight' }, { player: 0, name: 'Foresight' }]
  state = act(state, 0, { type: 'deploy' })
  const leader = state.players[0].units.find((u) => u.leader)!
  assert.equal(leader.upgrades.filter((u) => u.def === 'foresight').length, 2)
  assert.equal(keywordsOf(state, leader).restore, 2, 'Restore 1 from each')
  assert.equal(state.waitingTokens?.length ?? 0, 0)
})
