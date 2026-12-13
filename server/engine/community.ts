import type { Game } from './game.ts'
import { searchDeck, type CardScript, type Self } from './scripts.ts'
import type { CardDef, PlayerId, UnitState } from './types.ts'

// The scripts of community cards: cards players made in the Creator and submitted to be played
// (Showroom, Submit for play). Each names its card by '<account id>/<card id>', as the Admin
// panel's Community queue shows it, and quotes the card's text as submitted, like DUNE's
// scripts: an edited card waits for its script to be brought up to date. A card whose text the
// engine plays by itself (keywords only) needs none.
//
// Kept apart from DUNE's (scripts.ts): two cards of the same name, a DUNE one and a community
// one, or two players', each keep their own script.
//
// To see what waits for a script in production: node tools/prod-queue.ts (from server/).

// --- bluefalcon5433's Clone Wars cards (account 12): Republic, Clones, Jedi, Coordinate ---

// Coordinate: while its player controls 3 or more units
const coordinated = (g: Game, p: PlayerId) => g.units((u) => g.controller(u) === p).length >= 3
const isRepublic = (g: Game, u: UnitState) => g.hasTrait(u, 'Republic')
const baseOf = (p: PlayerId) => `base${p}`
// Inherit [{A}] or [{B}]: purge a card with either trait from the discard pile (the AI: the
// cheapest); undefined when none or declined
function inheritEither(g: Game, self: Self, traits: string[], text: string, wanted: boolean) {
  const p = self.controller
  const ids = g.player(p).discard.filter((c) => c.id !== self.id && traits.some((t) => g.def(c).traits.includes(t))).map((c) => c.id)
  if (!ids.length) return undefined
  const cheapest = [...ids].sort((a, b) => g.def(g.card(a)!).cost - g.def(g.card(b)!).cost)[0]
  const pick = g.chooseOne(p, text, ids, { optional: true, ai: wanted ? cheapest : 'none', source: self.def.id })
  if (!pick) return undefined
  const def = g.def(g.card(pick)!)
  g.purge(p, pick)
  return def
}
// "Heal 1 damage from a unit or base": the AI heals its own most damaged first, its base under pressure
function healOne(g: Game, self: Self, amount: number, text: string, baseAmount = amount) {
  const p = self.controller
  const units = g.units((u) => u.damage > 0)
  const bases = ([0, 1] as PlayerId[]).filter((q) => g.player(q).base.damage > 0).map(baseOf)
  const ids = [...units.map((u) => u.id), ...bases]
  if (!ids.length) return
  const mine = units.filter((u) => g.controller(u) === p).sort((a, b) => b.damage - a.damage)[0]
  const ai = mine && mine.damage >= amount ? mine.id : g.player(p).base.damage > 0 ? baseOf(p) : (mine?.id ?? 'none')
  const pick = g.chooseOne(p, text, ids, { optional: true, ai, source: self.def.id })
  if (!pick) return
  g.heal(pick, pick.startsWith('base') ? baseAmount : amount, self)
}
const cloneToken = (g: Game, p: PlayerId) => g.createToken(p, 'Clone Trooper')
const DELTA_SQUAD = '12/cdf24042-9815-4b8c-8370-15f184ab3a0d'

// --- zverev20's Splatoon cards (account 5): the Ink token and the cards that give it ---

// A trait, whatever its case ("[{OCTOWEAPON}]" for the Octoweapon trait)
const hasTraitCi = (d: CardDef, trait: string) => d.traits.some((t) => t.toLowerCase() === trait.toLowerCase())
const enemyUnits = (g: Game, self: Self) => g.units((u) => g.controller(u) !== self.controller)
const friendlyUnits = (g: Game, self: Self) => g.units((u) => g.controller(u) === self.controller)
// Callie, Hey, DJ!: "Whenever a friendly unit would give an enemy unit any number of Ink tokens,
// it gives that many Ink tokens plus 1 instead." A unit gives them: not an event, nor a leader
// before it is deployed
const CALLIE = '5/94c0b21b-8466-4ffd-8d8c-d57ada4ff96f'
const givenByUnit = (g: Game, self: Self) => self.def.type === 'unit' || !!g.unit(self.id) || !!self.attachedTo
function ink(g: Game, self: Self, unitId: string, count = 1) {
  const target = g.unit(unitId)
  if (!target) return
  const p = self.controller
  const callie = g.controller(target) !== p && givenByUnit(g, self) && g.units((u) => g.controller(u) === p && g.def(u).community === CALLIE).length > 0
  if (callie) g.log(`Callie: 1 more Ink token for ${g.name(unitId)}`, p)
  count += callie ? 1 : 0
  // Reckless Octotrooper: "If you would create any number of Ink tokens, you may defeat this
  // unit, if you do, double that number." The AI trades it for 2 or more on an enemy unit.
  const reckless = g.units((u) => g.controller(u) === p && g.def(u).community === RECKLESS)[0]
  if (reckless) {
    const worth = g.controller(target) !== p && count >= 2
    if (g.may(p, `Reckless Octotrooper: defeat it to give ${count * 2} Ink tokens, not ${count}?`, { ai: worth, source: reckless.def })) {
      g.defeat(reckless.id)
      count *= 2
    }
  }
  // Ink Vac: the tokens a unit of its player would receive go to an enemy unit, exhausted
  const q = g.controller(target)
  const vac = g.state.inkVac?.find((v) => v.player === q && v.phase === g.state.phaseCount)
  if (vac) {
    g.state.inkVac = g.state.inkVac!.filter((v) => v !== vac)
    const enemies = g.units((u) => g.controller(u) !== q)
    const pick = g.chooseOne(q, `Ink Vac: give the ${count} Ink token${count === 1 ? '' : 's'} for ${g.name(unitId)} to an enemy unit instead, and exhaust it`, enemies.map((u) => u.id), {
      ai: strongest(g, enemies),
    })
    if (!pick) return
    g.giveToken(pick, 'Ink', count)
    g.exhaust(pick)
    return
  }
  g.giveToken(unitId, 'Ink', count)
}
const RECKLESS = '5/f0be5eb2-deab-48a2-87c9-ace73c254241'
// The AI inks the enemy unit that can hurt it most: the strongest
const strongest = (g: Game, units: UnitState[]) => [...units].sort((a, b) => g.power(b) - g.power(a))[0]?.id

// "Each friendly unit gives 1 Ink token to a different enemy unit."
function inkEach(g: Game, self: Self) {
  const enemies = enemyUnits(g, self)
  const n = Math.min(friendlyUnits(g, self).length, enemies.length)
  if (!n) return
  const picks = g.choose(self.controller, `${self.def.name}: give 1 Ink token to each of ${n} different enemy units`, enemies.map((u) => u.id), {
    min: n,
    max: n,
    ai: 'harm',
    source: self.def.id,
  })
  for (const id of picks) ink(g, self, id)
}

// Up to (or exactly) so many Ink tokens, one at a time, among enemy units
function inkAmong(g: Game, self: Self, count: number, optional: boolean) {
  for (let i = 0; i < count; i++) {
    const enemies = enemyUnits(g, self)
    const pick = g.chooseOne(self.controller, `${self.def.name}: give an Ink token to an enemy unit (${count - i} left)`, enemies.map((u) => u.id), {
      optional,
      ai: strongest(g, enemies),
      source: self.def.id,
    })
    if (!pick) return
    ink(g, self, pick)
  }
}

// The Ink tokens on a unit; on every unit in play
const inkOn = (g: Game, unitId: string) => g.tokens(unitId, 'Ink')
const inkInPlay = (g: Game) => g.units(() => true).reduce((sum, u) => sum + inkOn(g, u.id), 0)
// "Give the defending unit N Ink tokens", while it is still in play
const inkDefender = (g: Game, self: Self, count: number) => {
  const target = self.attack?.target
  if (target && target !== 'base' && g.unit(target)) ink(g, self, target, count)
}
const isOctarian = (g: Game, u: UnitState) => g.traits(u).some((t) => t.toLowerCase() === 'octarian')
// A friendly unit that can attack now, to ink and attack with (Agent 3); "Raid 1 for this attack"
// is +1 power while it attacks
const readyAttackers = (g: Game, self: Self) => friendlyUnits(g, self).filter((u) => g.canAttack(u.id))
function inkAndAttack(g: Game, self: Self, count: number) {
  const units = readyAttackers(g, self)
  const pick = g.chooseOne(self.controller, `${self.def.name}: give ${count} Ink token${count === 1 ? '' : 's'} to a friendly unit and attack with it (Raid 1)`, units.map((u) => u.id), {
    ai: [...units].sort((a, b) => g.power(b) - g.power(a))[0]?.id,
    source: self.def.id,
  })
  if (!pick) return
  ink(g, self, pick, count)
  if (g.unit(pick)) g.attackWith(pick, { power: 1 })
}

export const communityScripts: (CardScript & { card: string })[] = [
  {
    card: '5/eb36170b-6ef9-458c-833e-a4dfc666c152',
    name: 'Ink',
    text: 'If attached unit would take combat damage, it takes that much damage plus 1 for each Ink token instead, then, defeat all Ink tokens on it.',
    front: {
      // The first Ink token on the unit counts them all and defeats them; the others, gone, change nothing
      attachedCombatDamage: (g, self, amount) => {
        const unit = g.unit(self.attachedTo!)
        if (!unit?.upgrades.some((u) => u.id === self.id)) return amount
        const inks = unit.upgrades.filter((u) => g.def(u).token && g.def(u).name === 'Ink')
        g.log(`Ink: ${g.name(unit.id)} takes ${inks.length} more combat damage`)
        for (const up of inks) g.defeatUpgrade(up.id)
        return amount + inks.length
      },
    },
  },
  {
    card: '5/402a3f44-e2a6-4694-a56a-eb9439530eb8',
    name: 'Octowhirl',
    text: '[When Played:] Give each enemy unit an Ink token.\n[On Attack:] You may deal 1 damage to each enemy unit with an Ink token.',
    front: {
      whenPlayed: (g, self) => {
        for (const u of enemyUnits(g, self)) ink(g, self, u.id)
      },
      onAttack: (g, self) => {
        const inked = enemyUnits(g, self).filter((u) => g.tokens(u.id, 'Ink') > 0)
        if (!inked.length) return
        const yes = g.may(self.controller, `Octowhirl: deal 1 damage to each enemy unit with an Ink token (${inked.length})?`, {
          ai: true,
          source: self.def.id,
        })
        if (yes) g.together(() => {
          for (const u of inked) g.damage(u.id, 1, self)
        })
      },
    },
  },
  {
    card: '5/8b0bf3d8-e497-4530-ac19-2c8399b6dea6',
    name: 'Octonozzle',
    text: '<<[Sentinel]>>\n[When Defense Ends:] You may give an Ink token to the attacker.',
    front: {
      afterDefending: (g, self) => {
        const attacker = self.other ? g.unit(self.other) : undefined
        if (!attacker) return
        if (g.may(self.controller, `Octonozzle: give an Ink token to ${g.name(attacker.id)}?`, { ai: true, source: self.def.id })) ink(g, self, attacker.id)
      },
    },
  },
  {
    card: '5/47d9297f-5bce-45ad-9f5a-15b0ef71c986',
    name: 'Octostomp',
    text: '[Overwhelm]\n[When this unit deals combat damage to an enemy unit:] Distribute up to 3 Ink tokens among enemy units.',
    front: {
      whenCombatDamageUnit: (g, self) => inkAmong(g, self, 3, true),
    },
  },
  {
    card: '5/643f1a55-ea94-426f-b965-869a91aad48b',
    name: 'Enter the Octobot!',
    text: 'Search the top 10 cards of your deck for an [{OCTOWEAPON}] unit, reveal it, and draw it. Then, if it costs [6] or less, you may play it for free. {(Put the remaining cards on the bottom of your deck in a random order.)}',
    front: {
      play: (g, self) => {
        const p = self.controller
        const found = searchDeck(g, self, 10, (d) => d.type === 'unit' && hasTraitCi(d, 'Octoweapon'), 'an Octoweapon unit')
        const card = found && g.player(p).hand.find((c) => c.id === found)
        if (card && g.def(card).cost <= 6) g.mayPlay(p, card.id, `Enter the Octobot!: play ${g.name(card.id)} for free?`, { free: true, source: self.def.id })
      },
    },
  },
  {
    card: '5/083fdaec-a16c-4773-9266-cbfbcd7d5784',
    name: 'Octocopter',
    text: '[When Attack Ends:] Give the defending unit an Ink token.',
    front: {
      whenAttackEnds: (g, self) => {
        const target = self.attack?.target
        if (target && target !== 'base' && g.unit(target)) ink(g, self, target)
      },
    },
  },
  {
    card: '5/ab28c790-c8f8-463d-84fd-8763f22c4297',
    name: 'Octotrooper',
    text: '[When Attack Ends:] You may give the defending unit an Ink token.',
    front: {
      whenAttackEnds: (g, self) => {
        const target = self.attack?.target
        if (!target || target === 'base' || !g.unit(target)) return
        if (g.may(self.controller, `Octotrooper: give an Ink token to ${g.name(target)}?`, { ai: true, source: self.def.id })) ink(g, self, target)
      },
    },
  },
  {
    card: '5/f3bd9f1f-6832-4d93-a6aa-6b4097b0e87a',
    name: 'Squee-G',
    text: '[When Defeated:] You may defeat all upgrades attached to a friendly unit.',
    front: {
      whenDefeated: (g, self) => {
        const units = friendlyUnits(g, self).filter((u) => u.upgrades.length)
        // The AI clears the unit carrying the most enemy upgrades (Ink, Weakness), if any
        const enemyOwned = (u: UnitState) => u.upgrades.filter((up) => up.owner !== self.controller).length
        const best = [...units].sort((a, b) => enemyOwned(b) - enemyOwned(a))[0]
        const pick = g.chooseOne(self.controller, 'Squee-G: you may defeat all upgrades attached to a friendly unit', units.map((u) => u.id), {
          optional: true,
          ai: best && enemyOwned(best) > 0 ? best.id : undefined,
          source: self.def.id,
        })
        const unit = pick ? g.unit(pick) : undefined
        if (unit) for (const up of [...unit.upgrades]) g.defeatUpgrade(up.id)
      },
    },
  },
  {
    card: '5/af701a4e-d288-4f37-aaa4-7ec9d9441a9a',
    name: 'Imprisoned Zapfish',
    text: '[Shielded]\n[When Played:] You may give a Shield token to a friendly [{VEHICLE}] or [{DROID}] unit.',
    front: {
      whenPlayed: (g, self) => {
        const units = friendlyUnits(g, self).filter((u) => hasTraitCi(g.def(u), 'Vehicle') || hasTraitCi(g.def(u), 'Droid'))
        const pick = g.chooseOne(self.controller, 'Imprisoned Zapfish: you may give a Shield token to a friendly Vehicle or Droid unit', units.map((u) => u.id), {
          optional: true,
          ai: strongest(g, units),
          source: self.def.id,
        })
        if (pick) g.giveToken(pick, 'Shield')
      },
    },
  },
  {
    // A pilot leader: deployed as a unit, or as an upgrade on a friendly Vehicle, which then is a
    // leader unit and inks with each attack
    card: '5/ef5317d1-f494-4946-842d-6f820763e767',
    name: 'DJ Octavio',
    text: '[Action [[Arrow]]:] For each friendly unit, give 1 Ink token to an enemy unit.',
    backText: '[When Deployed:] Each friendly unit gives 1 Ink token to a different enemy unit.',
    pilotText: 'Attached unit is a leader unit.\n[On Attack:] Each friendly unit gives 1 Ink token to a different enemy unit.',
    pilot: { attachedOnAttack: inkEach },
    front: {
      actions: [
        {
          label: 'give an Ink token to an enemy unit for each friendly unit',
          exhaust: true,
          can: (g, self) => friendlyUnits(g, self).length > 0 && enemyUnits(g, self).length > 0,
          run: (g, self) => inkAmong(g, self, friendlyUnits(g, self).length, false),
        },
      ],
    },
    back: { whenDeployed: inkEach },
  },
  {
    card: '5/9fc58d01-10ae-4e15-9ae0-ebbcdaff5dba',
    name: 'Attack the Vulnerable',
    text: 'Deal 2 damage to each enemy unit with an Ink token.',
    front: {
      play: (g, self) => {
        g.together(() => {
          for (const u of enemyUnits(g, self).filter((u) => inkOn(g, u.id) > 0)) g.damage(u.id, 2, self)
        })
      },
    },
  },
  {
    card: '5/f6de14c9-b560-4599-9c7d-7041cd55a803',
    name: 'Elite Octoling',
    text: 'This unit gains [+1/+0] for each Ink token in play.',
    front: {
      gives: (g, self, unit) => (unit.id === self.id ? { power: inkInPlay(g) } : undefined),
    },
  },
  {
    card: '5/0887a584-8a60-4742-908d-b3b9bdb27b52',
    name: 'Octorpedo',
    text: '[Raid 1]\n[When Attack Ends:] You may defeat this unit, if you do, give the defending unit 6 Ink tokens.',
    front: {
      whenAttackEnds: (g, self) => {
        if (!self.survived || !g.unit(self.id)) return
        const target = self.attack?.target
        const onUnit = !!target && target !== 'base' && !!g.unit(target)
        // The AI blows it up on a unit still in play
        if (!g.may(self.controller, 'Octorpedo: defeat this unit to give the defending unit 6 Ink tokens?', { ai: onUnit, source: self.def.id })) return
        g.defeat(self.id, self)
        if (!g.unit(self.id)) inkDefender(g, self, 6)
      },
    },
  },
  {
    card: '5/db3d98fd-714f-45e0-ac9f-3a2d798e69ef',
    name: 'Marina',
    text: '[Restore 1]\nThe first upgrade you play on another friendly unit each phase costs [1] less.',
    front: {
      costsLess: (g, self, card, _from, onto) =>
        card.type === 'upgrade' && onto && onto.id !== self.id && g.controller(onto) === self.controller && !g.used(self, `upgrade ${g.state.phaseCount}`) ? 1 : 0,
      costedLess: (g, self) => g.use(self, `upgrade ${g.state.phaseCount}`),
    },
  },
  {
    card: '5/a48bab9d-5992-4b4b-83b6-a1cbd9677450',
    name: 'Shielded Twintacle Octotrooper',
    text: '[Shielded]\n[When Attack Or Defense Ends:] You may give the attacking/defending enemy unit 2 Ink tokens.',
    front: {
      whenAttackEnds: (g, self) => {
        const target = self.attack?.target
        if (!target || target === 'base' || !g.unit(target)) return
        if (g.may(self.controller, `Shielded Twintacle Octotrooper: give ${g.name(target)} 2 Ink tokens?`, { ai: true, source: self.def.id })) ink(g, self, target, 2)
      },
      afterDefending: (g, self) => {
        const attacker = self.other ? g.unit(self.other) : undefined
        if (!attacker) return
        if (g.may(self.controller, `Shielded Twintacle Octotrooper: give ${g.name(attacker.id)} 2 Ink tokens?`, { ai: true, source: self.def.id }))
          ink(g, self, attacker.id, 2)
      },
    },
  },
  {
    card: '5/0f7f7858-26b6-4b62-8ea9-a25ab7a07af0',
    name: 'Industrial Squee-G',
    text: 'Enemy upgrades cannot be attached to friendly units.',
    front: { blocksEnemyUpgrades: true },
  },
  {
    card: '5/88a03ac1-e5ec-494c-8fb5-f92cfa83b3a1',
    name: 'Octarian Blueprints',
    text: 'This upgrade costs [1] less to play on an [{OCTARIAN}] unit.',
    front: {
      costsLessOnto: (g, _p, unit) => (g.traits(unit).some((t) => t.toLowerCase() === 'octarian') ? 1 : 0),
    },
  },
  {
    card: '5/024a8a18-f2fa-4050-800e-e68c8aa795c6',
    name: 'Octoling',
    text: 'This unit gains [+1/+0] for each other friendly [{OCTARIAN}] unit.',
    front: {
      gives: (g, self, unit) => (unit.id === self.id ? { power: friendlyUnits(g, self).filter((u) => u.id !== self.id && isOctarian(g, u)).length } : undefined),
    },
  },
  {
    card: '5/4bbcd684-dcff-46e0-a7a9-6a2c26da8d2c',
    name: 'Long Distance Strike',
    text: "Reveal a unit from your hand, at the start of the next action phase, deal damage to an enemy unit equal to the revealed unit's power. {(If the damaged enemy unit has Ink tokens on it, defeat them and deal 1 damage to that enemy unit for each one.)}",
    front: {
      play: (g, self) => {
        const units = g.player(self.controller).hand.filter((c) => g.def(c).type === 'unit')
        const best = [...units].sort((a, b) => g.def(b).power - g.def(a).power)[0]
        const pick = g.chooseOne(self.controller, 'Long Distance Strike: reveal a unit from your hand', units.map((c) => c.id), {
          ai: best?.id,
          source: self.def.id,
        })
        if (!pick) return
        g.reveal(self.controller, [pick], self)
        const power = g.def(g.player(self.controller).hand.find((c) => c.id === pick)!).power
        g.log(`Long Distance Strike: ${power} damage to an enemy unit at the start of the next action phase`, self.controller)
        g.later(self, power)
      },
      later: (g, self, power = 0) => {
        const enemies = enemyUnits(g, self)
        // The AI hits the strongest unit it can defeat, else the strongest
        const lethal = (u: UnitState) => g.hp(u) - u.damage <= power + inkOn(g, u.id)
        const ai = strongest(g, enemies.filter(lethal)) ?? strongest(g, enemies)
        const pick = g.chooseOne(self.controller, `Long Distance Strike: deal ${power} damage to an enemy unit`, enemies.map((u) => u.id), {
          ai,
          source: self.def.id,
        })
        if (!pick) return
        g.damage(pick, power, self)
        const unit = g.unit(pick)
        if (!unit) return
        const inks = unit.upgrades.filter((up) => g.def(up).token && g.def(up).name === 'Ink')
        for (const up of inks) g.defeatUpgrade(up.id)
        if (inks.length && g.unit(pick)) g.damage(pick, inks.length, self)
      },
    },
  },
  {
    card: '5/708d0cc7-3f06-46c4-b982-20dd8781c9d5',
    name: 'Splat Bomb',
    text: 'Choose an arena, then give each enemy unit in that arena an Ink token, then, heal 1 damage from your base for each Ink token you gave in this way.',
    front: {
      play: (g, self) => {
        const count = (arena: string) => enemyUnits(g, self).filter((u) => u.arena === arena).length
        const pick = g.option(self.controller, 'Splat Bomb: choose an arena', ['Ground', 'Space'], {
          ai: count('space') > count('ground') ? 1 : 0,
          source: self.def.id,
        })
        const arena = pick === 1 ? 'space' : 'ground'
        const units = enemyUnits(g, self).filter((u) => u.arena === arena)
        let given = 0
        for (const u of units) {
          const before = inkOn(g, u.id)
          ink(g, self, u.id)
          given += inkOn(g, u.id) - before
        }
        g.heal(`base${self.controller}`, given, self)
      },
    },
  },
  {
    card: '5/fafa9a9e-fd25-4fdb-be89-5870c99191bb',
    name: 'Shielded Octotrooper',
    text: '[Shielded]\n[When Defense Ends:] You may give the attacker an Ink token.',
    front: {
      afterDefending: (g, self) => {
        const attacker = self.other ? g.unit(self.other) : undefined
        if (!attacker) return
        if (g.may(self.controller, `Shielded Octotrooper: give an Ink token to ${g.name(attacker.id)}?`, { ai: true, source: self.def.id })) ink(g, self, attacker.id)
      },
    },
  },
  {
    card: '5/f162924a-4be6-4117-ba9d-8089fe6f1357',
    name: 'Tentacle',
    text: 'If attached unit is an [{OCTOWEAPON}] or [{VEHICLE}], it gains: “[When Defeated:] Distribute 3 Ink tokens among enemy units.”',
    front: {
      attachedWhenDefeated: (g, self) => {
        const unit = self.otherDef
        if (unit && (hasTraitCi(unit, 'Octoweapon') || hasTraitCi(unit, 'Vehicle'))) inkAmong(g, self, 3, false)
      },
    },
  },
  {
    card: '5/982b238b-56b1-4aaf-80c4-7f48f3cdfdc3',
    name: 'Octostamp',
    text: '[When this unit deals combat damage to an enemy unit:] Give an Ink token to an enemy unit.',
    front: {
      whenCombatDamageUnit: (g, self) => inkAmong(g, self, 1, false),
    },
  },
  {
    card: '5/f7d9d38c-95ac-42e4-9619-55b7ef7885a1',
    name: 'Octobot King',
    text: '[When Played:] You may move this unit to the ground arena, if you do, give an Experience token to it.\nWhile this unit has an upgrade named DJ Octavio, it gains [Overwhelm] and [Restore 2]',
    front: {
      whenPlayed: (g, self) => {
        const unit = g.unit(self.id)
        if (!unit || unit.arena === 'ground') return
        // The AI moves it where the enemy has more units to fight
        const there = (arena: string) => enemyUnits(g, self).filter((u) => u.arena === arena).length
        const ai = there('ground') >= there('space')
        if (!g.may(self.controller, 'Octobot King: move this unit to the ground arena and give it an Experience token?', { ai, source: self.def.id })) return
        if (g.moveToArena(self.id, 'ground')) g.giveToken(self.id, 'Experience')
      },
      gives: (g, self, unit) =>
        unit.id === self.id && unit.upgrades.some((up) => g.def(up).name === 'DJ Octavio') ? { keywords: { overwhelm: true, restore: 2 } } : undefined,
    },
  },
  {
    card: '5/2481943b-e208-417b-bad3-faa3980334bf',
    name: 'Octopod',
    text: '[Raid 1]\n[When Attack Ends:] Defeat this unit, if you do, give the defending unit 3 Ink tokens.',
    front: {
      whenAttackEnds: (g, self) => {
        if (!self.survived || !g.unit(self.id)) return
        g.defeat(self.id, self)
        if (!g.unit(self.id)) inkDefender(g, self, 3)
      },
    },
  },
  // --- zverev20's second batch (2026-11-18) ---
  {
    card: CALLIE,
    name: 'Callie',
    text: '[Sentinel]\n\nWhenever a friendly unit would give an enemy unit any number of Ink tokens, it gives that many Ink tokens plus 1 instead.',
    // In ink() above, for every Ink token a friendly unit gives
    front: {},
  },
  {
    card: '5/e9124e68-1697-43e5-b6cc-276b19f28fc4',
    name: 'Uncover the Hideout',
    text: "Look at an opponent's hand and discard a unit that costs [#3] or more from it.",
    front: {
      play: (g, self) => {
        const foe = g.player(self.controller === 0 ? 1 : 0)
        g.log(`${g.player(self.controller).name} looks at ${foe.name}'s hand`, self.controller)
        const units = foe.hand.filter((c) => g.def(c).type === 'unit' && g.def(c).cost >= 3)
        // The AI takes the dearest
        const best = [...units].sort((a, b) => g.def(b).cost - g.def(a).cost)[0]
        const pick = g.chooseOne(self.controller, 'Uncover the Hideout: discard a unit that costs 3 or more from their hand', units.map((c) => c.id), {
          ai: best?.id,
          source: self.def.id,
          seen: foe.hand.map((c) => c.id),
        })
        if (pick) g.discard(self.controller === 0 ? 1 : 0, pick)
      },
    },
  },
  {
    card: '5/dd675c1d-aec9-4e8e-b913-c63a7ae8b123',
    name: 'Amped Octostamp',
    text: '[When Defeated:] Give a unit an Experience token and another unit 3 Ink tokens.',
    front: {
      whenDefeated: (g, self) => {
        const all = g.units(() => true)
        if (!all.length) return
        // The AI: the Experience token to its strongest unit, the Ink tokens to the strongest enemy
        const friends = friendlyUnits(g, self)
        const xp = g.chooseOne(self.controller, 'Amped Octostamp: give a unit an Experience token', all.map((u) => u.id), {
          ai: strongest(g, friends) ?? strongest(g, all),
          source: self.def.id,
        })
        if (xp) g.giveToken(xp, 'Experience')
        const others = g.units((u) => u.id !== xp)
        if (!others.length) return
        const enemies = others.filter((u) => g.controller(u) !== self.controller)
        const pick = g.chooseOne(self.controller, 'Amped Octostamp: give another unit 3 Ink tokens', others.map((u) => u.id), {
          ai: strongest(g, enemies) ?? strongest(g, others),
          source: self.def.id,
        })
        if (pick) ink(g, self, pick, 3)
      },
    },
  },
  {
    card: '5/8c2e244a-dc70-45b6-affb-be9fd1fe5d19',
    name: 'Versatile Inkling',
    text: '[Raid 1]\n\nWhile this unit has 1 or more Ink tokens, its [Raid] is doubled.',
    // Its Raid 1 doubled: Raid 1 more
    front: {
      gives: (g, self, unit) => (unit.id === self.id && inkOn(g, self.id) > 0 ? { keywords: { raid: 1 } } : undefined),
    },
  },
  {
    card: '5/366b04f5-7fe7-4d0d-9255-7456f4e29be9',
    name: 'Sprinkler',
    text: 'Give each enemy unit an Ink token, then put this event into play as a resource.',
    front: {
      toResources: true,
      play: (g, self) => {
        for (const u of enemyUnits(g, self)) ink(g, self, u.id)
      },
    },
  },
  {
    card: '5/7460b99b-d382-49fb-a80f-1fcd50ecaf86',
    name: 'Octoseeker',
    text: 'Enemy units lose [Hidden].\n\n[When Played:] Give a Shield token to a friendly unit.',
    front: {
      gives: (g, self, unit) => (g.controller(unit) !== self.controller ? { loses: ['hidden'] } : undefined),
      whenPlayed: (g, self) => {
        const friends = friendlyUnits(g, self)
        const pick = g.chooseOne(self.controller, 'Octoseeker: give a Shield token to a friendly unit', friends.map((u) => u.id), {
          ai: strongest(g, friends),
          source: self.def.id,
        })
        if (pick) g.giveToken(pick, 'Shield')
      },
    },
  },
  {
    card: '5/de157739-4fbc-454c-b375-f9da3fcdd6b9',
    name: 'Toxic Mist',
    text: 'Choose 2 units and defeat each Ink token on them, then give each of them a Weakness token for each Ink token they had attached.',
    front: {
      play: (g, self) => {
        const all = g.units(() => true)
        if (!all.length) return
        const n = Math.min(2, all.length)
        // The AI picks enemy units, its most valuable targets first; inked ones are offered first
        const order = [...all].sort((a, b) => inkOn(g, b.id) - inkOn(g, a.id))
        const picks = g.choose(self.controller, 'Toxic Mist: choose 2 units', order.map((u) => u.id), { min: n, max: n, ai: 'harm', source: self.def.id })
        for (const id of picks) {
          const unit = g.unit(id)
          if (!unit) continue
          const inks = unit.upgrades.filter((up) => g.def(up).token && g.def(up).name === 'Ink')
          for (const up of inks) g.defeatUpgrade(up.id)
          if (inks.length && g.unit(id)) g.giveToken(id, 'Weakness', inks.length)
        }
      },
    },
  },
  {
    card: '5/5019276c-4ef4-4a52-a420-aee33d3e01db',
    name: 'Splash Wall',
    text: 'Give a Shield token to a unit.',
    front: {
      play: (g, self) => {
        const all = g.units(() => true)
        const pick = g.chooseOne(self.controller, 'Splash Wall: give a Shield token to a unit', all.map((u) => u.id), {
          ai: strongest(g, friendlyUnits(g, self)) ?? 'help',
          source: self.def.id,
        })
        if (pick) g.giveToken(pick, 'Shield')
      },
    },
  },
  {
    card: '5/49d1dfab-cdec-4c24-ae91-0484184be0b2',
    name: 'Squid Beakon Jump',
    text: 'Play a unit from your hand {(paying its cost)}, then give it an Experience token.',
    front: {
      play: (g, self) => {
        const p = self.controller
        const units = g.player(p).hand.filter((c) => g.def(c).type === 'unit' && g.canPlay(p, c.id)).map((c) => c.id)
        const pick = g.chooseOne(p, 'Squid Beakon Jump: play a unit from your hand, paying its cost', units, { ai: 'best', source: self.def.id })
        if (!pick) return
        g.playCard(p, pick)
        if (g.unit(pick)) g.giveToken(pick, 'Experience')
      },
    },
  },
  {
    card: '5/02e192c2-89b5-406e-a101-cefec21b68ce',
    name: 'Oversized Octopod',
    text: '[Raid 2]\n\n[When Attack Ends:] You may defeat this unit, if you do, give the defending unit 6 Ink tokens.',
    front: {
      whenAttackEnds: (g, self) => {
        if (!self.survived || !g.unit(self.id)) return
        const target = self.attack?.target
        const onUnit = !!target && target !== 'base' && !!g.unit(target)
        if (!g.may(self.controller, 'Oversized Octopod: defeat this unit to give the defending unit 6 Ink tokens?', { ai: onUnit, source: self.def.id })) return
        g.defeat(self.id, self)
        if (!g.unit(self.id)) inkDefender(g, self, 6)
      },
    },
  },
  {
    card: '5/aa4f5990-ae62-4d36-9364-1752cd493029',
    name: 'Octozeppelin',
    text: 'At the start of each regroup phase, give an Ink token to a unit.',
    front: {
      regroupStart: (g, self) => {
        const all = g.units(() => true)
        if (!all.length) return
        const pick = g.chooseOne(self.controller, 'Octozeppelin: give an Ink token to a unit', all.map((u) => u.id), {
          ai: strongest(g, enemyUnits(g, self)) ?? strongest(g, all),
          source: self.def.id,
        })
        if (pick) ink(g, self, pick)
      },
    },
  },
  {
    card: '5/8cd5c561-062b-4d5b-89b9-d17c7b023fe0',
    name: 'Agent 4',
    text: 'While this unit has 2 or more Ink tokens, it gains [Overwhelm].\n\nWhile this unit has 4 or more Ink tokens, it gains [Raid 2].',
    front: {
      gives: (g, self, unit) => {
        if (unit.id !== self.id) return undefined
        const n = inkOn(g, self.id)
        return n >= 2 ? { keywords: { overwhelm: true, ...(n >= 4 && { raid: 2 }) } } : undefined
      },
    },
  },
  {
    card: '5/033ea90a-305b-40ad-8dac-9971397213c6',
    name: 'Burst Bomb',
    text: 'Deal 5 damage to a unit with at least 1 Ink token on it.',
    front: {
      play: (g, self) => {
        const inked = g.units((u) => inkOn(g, u.id) > 0)
        const enemies = inked.filter((u) => g.controller(u) !== self.controller)
        const pick = g.chooseOne(self.controller, 'Burst Bomb: deal 5 damage to a unit with an Ink token', inked.map((u) => u.id), {
          ai: strongest(g, enemies) ?? 'harm',
          source: self.def.id,
        })
        if (pick) g.damage(pick, 5, self)
      },
    },
  },
  {
    card: '5/3d0685ad-ffc5-4497-a825-62ef9604aef0',
    name: 'Ink Vac',
    text: 'The next time a friendly unit would receive any number of Ink tokens during this phase, instead give that amount of Ink tokens to an enemy unit and exhaust it.',
    front: {
      // Played from ink(), where Ink tokens are given
      play: (g, self) => {
        const vac: { player: PlayerId; phase: number } = { player: self.controller, phase: g.state.phaseCount }
        g.state.inkVac = [...(g.state.inkVac ?? []), vac]
      },
    },
  },
  {
    card: '5/6f476244-dd85-481d-b3fc-62210f7a0ca2',
    name: 'Annie and Moe',
    text: '[When Played:] Search the top 5 cards of your deck for an event, reveal it, and draw it.\n{(Put the remaining cards on the bottom of your deck in a random order.)}',
    front: {
      whenPlayed: (g, self) => {
        searchDeck(g, self, 5, (d) => d.type === 'event', 'an event')
      },
    },
  },
  {
    card: '5/fa8879e8-b656-4673-b9e0-4339bde5641d',
    name: 'Agent 3',
    text: '[Action [[Arrow]]:] Give 2 Ink tokens to a friendly unit and attack with it, it gains [Raid 1] for this attack.',
    backText: '[Saboteur]\n\n[Action:] Give an Ink token to a friendly unit and attack with it, it gains [Raid 1] for this attack. Use this ability only once each phase.',
    front: {
      actions: [
        {
          label: 'give 2 Ink tokens to a friendly unit and attack with it (Raid 1)',
          exhaust: true,
          can: (g, self) => readyAttackers(g, self).length > 0,
          run: (g, self) => inkAndAttack(g, self, 2),
        },
      ],
    },
    back: {
      actions: [
        {
          label: 'give an Ink token to a friendly unit and attack with it (Raid 1)',
          can: (g, self) => !g.usedOnce(self) && readyAttackers(g, self).length > 0,
          run: (g, self) => {
            g.useOnce(self)
            inkAndAttack(g, self, 1)
          },
        },
      ],
    },
  },
  {
    card: RECKLESS,
    name: 'Reckless Octotrooper',
    text: 'If you would create any number of Ink tokens, you may defeat this unit, if you do, double that number.',
    // Played from ink(), where Ink tokens are given
    front: {},
  },
  // --- bluefalcon5433 (account 12) ---
  {
    card: '12/d9f8d271-7450-498e-8b7c-ada4b127b4f4',
    name: 'Commander Cody',
    subtitle: 'Taking Utapau',
    text: '[Action [[1, Arrow]]:] Create a Clone Trooper token. If you do not control two or more non-token units, give a Weakness token to it. ',
    backText: '[Coordinate] -- This unit gets [+2/+0].\n\n[When Deployed/On Attack:] Create a Clone Trooper Token',
    front: {
      actions: [
        {
          label: 'create a Clone Trooper token',
          resources: 1,
          exhaust: true,
          run: (g, self) => {
            const p = self.controller
            const token = cloneToken(g, p)
            if (g.units((u) => g.controller(u) === p && !g.def(u).token).length < 2) g.giveToken(token, 'Weakness')
          },
        },
      ],
    },
    back: {
      gives: (g, self, unit) => (unit.id === self.id && coordinated(g, self.controller) ? { power: 2 } : undefined),
      whenDeployed: (g, self) => void cloneToken(g, self.controller),
      onAttack: (g, self) => void cloneToken(g, self.controller),
    },
  },
  {
    card: '12/1c42ba36-579c-4a9c-acdb-73edfd2ad5c4',
    name: 'The Living Force',
    text: 'If an opponent dealt combat damage to your base this phase, give each enemy unit [-5/-5] for this phase. Heal 2 damage from your base for each unit defeated this way. ',
    front: {
      play: (g, self) => {
        const p = self.controller
        if (!g.baseHits(p)) return
        const enemies = enemyUnits(g, self).map((u) => u.id)
        for (const id of enemies) g.buff(id, -5, -5, 'phase')
        const defeated = enemies.filter((id) => !g.unit(id)).length
        if (defeated) g.heal(baseOf(p), 2 * defeated, self)
      },
    },
  },
  {
    card: '12/ab2a5b2b-0e5e-4016-a5a1-3140f9c6494b',
    name: 'Obi-Wan Kenobi',
    subtitle: 'Touring Utapau',
    text: 'Friendly [{REPUBLIC}] units get [+0/+2].\n\n[Action [[Arrow]]:] Heal 1 damage from a unit or base. ',
    backText: '[sentinel]\nOther friendly [{REPUBLIC}] units get [+1/+1].\n\n[On Attack:] Heal 2 damage from a unit, or 1 damage from a base. ',
    front: {
      gives: (g, self, unit) => (g.controller(unit) === self.controller && isRepublic(g, unit) ? { hp: 2 } : undefined),
      actions: [
        {
          label: 'heal 1 damage from a unit or base',
          exhaust: true,
          can: (g) => g.units((u) => u.damage > 0).length > 0 || g.player(0).base.damage > 0 || g.player(1).base.damage > 0,
          run: (g, self) => healOne(g, self, 1, 'Obi-Wan Kenobi: heal 1 damage from a unit or base'),
        },
      ],
    },
    back: {
      gives: (g, self, unit) => (unit.id !== self.id && g.controller(unit) === self.controller && isRepublic(g, unit) ? { power: 1, hp: 1 } : undefined),
      onAttack: (g, self) => healOne(g, self, 2, 'Obi-Wan Kenobi: heal 2 damage from a unit, or 1 damage from a base', 1),
    },
  },
  {
    card: '12/9dcf7140-4b50-4ee9-95e3-e5acd61bded2',
    name: 'Ki-Adi Mundi',
    subtitle: 'We Cannot Interfere',
    text: '[When Played:] If the Force is with you, \nyou may exhaust a friendly leader and deal \n3 indirect damage to a player.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        if (!g.hasForce(p) || !g.leaderReady(p)) return
        // The AI: when its leader has nothing better this turn, at the opponent
        if (!g.may(p, 'Ki-Adi Mundi: exhaust your leader to deal 3 indirect damage to a player?', { yes: 'Exhaust it', no: 'Skip', ai: true, source: self.def.id })) return
        g.exhaustLeader(p)
        const foe = g.other(p)
        const pick = g.option(p, 'Ki-Adi Mundi: deal 3 indirect damage to which player?', [g.player(foe).name, g.player(p).name], { ai: 0, source: self.def.id })
        g.indirect(pick === 0 ? foe : p, 3, self)
      },
    },
  },
  {
    card: '12/f9a10514-0a57-4660-98f9-05b17c2e8aba',
    name: 'Kanan Jarrus',
    subtitle: 'Nothing Left to Fear',
    text: '[sentinel]\n\nDuring the action phase, this unit isn’t defeated by having no remaining HP. ',
    front: { survivesNoHp: true },
  },
  {
    card: '12/096c467f-8ec8-42fa-8c49-ea56b472b9f2',
    name: 'Ahsoka Tano',
    subtitle: 'Clone Commander',
    text: '<[Coordinate] -- [Sentinel]>\n[Shielded]\nOther friendly [{CLONE}] and [{REPUBLIC}] units \nget [+0/+2].',
    front: {
      gives: (g, self, unit) => {
        if (g.controller(unit) !== self.controller) return undefined
        const grant: { keywords?: { sentinel: true }; hp?: number } = {}
        if (unit.id === self.id && coordinated(g, self.controller)) grant.keywords = { sentinel: true }
        if (unit.id !== self.id && (g.hasTrait(unit, 'Clone') || isRepublic(g, unit))) grant.hp = 2
        return grant.keywords || grant.hp ? grant : undefined
      },
    },
  },
  {
    card: '12/fc3162fd-096a-44ee-9854-38fad78a4c9e',
    name: 'Foresight',
    text: '[When a friendly leader deploys:] Attach any number of friendly Foresight tokens to it.\n\nIf attached unit is [villainy] or [heroism], it gains [restore 1].\nIf attached unit is not [villainy] or [heroism], it gains [+1/+2]',
    front: {
      // Created with no unit, it waits (the engine's holdToken) and attaches as the leader deploys;
      // on it, by the leader's aspects
      gives: (g, self, unit) => {
        if (unit.id !== self.attachedTo) return undefined
        const aspects = g.def(unit).aspects
        return aspects.includes('Villainy') || aspects.includes('Heroism') ? { keywords: { restore: 1 } } : { power: 1, hp: 2 }
      },
    },
  },
  {
    card: '12/a66612e3-7c4a-40ea-b723-3e6b38175ced',
    name: 'Yaddle',
    subtitle: "I'm On Your Side",
    text: '[When Played:] If the Force is with you, create a Foresight token.',
    front: {
      whenPlayed: (g, self) => {
        if (g.hasForce(self.controller)) g.holdToken(self.controller, 'Foresight')
      },
    },
  },
  {
    card: '12/ba01db3b-bebc-441b-a24d-e78c41589989',
    name: 'Ahsoka Tano',
    subtitle: 'If you stop, you die.',
    text: '[When Played:] The Force is with you. ',
    front: { whenPlayed: (g, self) => g.forceIsWith(self.controller) },
  },
  {
    card: '12/55ac04b2-4127-4290-8cde-9819fc499bce',
    name: "Obi-Wan's Lightsaber",
    subtitle: 'MUch more civilized',
    text: '[When Played:] If attached unit is Obi-Wan Kenobi or Ben Kenobi, you may inherit [{JEDI}] or [{REPUBLIC}]. If you do, resource the top 2 cards of your deck. ',
    front: {
      whenPlayed: (g, self) => {
        const host = self.attachedTo ? g.unit(self.attachedTo) : undefined
        if (!host || !['Obi-Wan Kenobi', 'Ben Kenobi'].includes(g.def(host).name)) return
        if (!inheritEither(g, self, ['Jedi', 'Republic'], "Obi-Wan's Lightsaber: you may inherit Jedi or Republic (purge one from your discard pile) to resource the top 2 cards of your deck", true)) return
        g.resourceFromDeck(self.controller)
        g.resourceFromDeck(self.controller)
      },
    },
  },
  {
    card: DELTA_SQUAD,
    name: 'Delta Squad',
    subtitle: 'Elite Commandos',
    text: '[sentinel]\n[When Defeated:] For this phase, you may play this unit from your discard pile for free. If you do, give Weakness tokens to it equal to the number of Weakness tokens on it when it was defeated plus 2.',
    front: {
      whenDefeated: (g, self) => {
        const p = self.controller
        if (!g.player(p).discard.some((c) => c.id === self.id)) return
        const weakness = (self.defeatedWith ?? []).filter((d) => g.def({ def: d }).name === 'Weakness').length
        // Not when its Weakness tokens would defeat it as it comes back: that play does nothing,
        // and offered again it would never end (each a -1/-1)
        if (weakness + 2 >= self.def.hp) return
        g.freeFromDiscardThisPhase(p, [self.id])
        g.state.weaknessOnReplay = [...(g.state.weaknessOnReplay ?? []), { player: p, id: self.id, count: weakness + 2 }]
      },
      // Played again from the discard pile this phase: its Weakness tokens
      whenPlayed: (g, self) => {
        const due = g.state.weaknessOnReplay?.find((w) => w.player === self.controller && w.id === self.id)
        if (!due) return
        g.state.weaknessOnReplay = g.state.weaknessOnReplay!.filter((w) => w !== due)
        if (g.unit(self.id)) g.giveToken(self.id, 'Weakness', due.count)
      },
    },
  },
  {
    card: '12/33097f94-98b4-4dfd-b318-c787f20ca75a',
    name: 'Obi-Wan Kenobi',
    subtitle: 'I will train the boy',
    text: '<[When Played:] If you control a unit named Qui-Gon Jinn, give this unit [Sentinel] for the phase. >\n',
    pilotText: '[#Padawan] [[4 Command Heroism]] {(Attach this unit as an upgrade to a friendly force unit. If this upgrade would be defeated, you may pay} [2] {and play this card as a unit for free.)}',
    front: {
      whenPlayed: (g, self) => {
        if (!g.unit(self.id)) return
        if (g.units((u) => g.controller(u) === self.controller && g.def(u).name === 'Qui-Gon Jinn').length) g.grant(self.id, { sentinel: true }, 'phase')
      },
    },
    pilot: {
      // Its unit defeated, the upgrade goes with it: paid 2, it comes back as a unit
      attachedWhenDefeated: (g, self) => {
        const p = self.controller
        if (!g.player(p).discard.some((c) => c.id === self.id) || !g.canPay(p, 2)) return
        if (!g.may(p, 'Obi-Wan Kenobi (Padawan): pay 2 to play him as a unit for free?', { yes: 'Pay 2', no: 'Let him go', ai: true, source: self.def.id })) return
        g.pay(p, 2)
        g.playCard(p, self.id, { free: true })
      },
    },
  },
  {
    card: '12/dd8b0b99-b641-41bb-9f08-b57d4ddb56e1',
    name: 'Qui-Gon Jinn',
    subtitle: 'Grounded in the Force',
    text: '[Action [[Arrow]]:] You may exhaust an enemy unit, and give an Advantage token to a friendly unit. ',
    front: {
      actions: [
        {
          label: 'exhaust an enemy unit, an Advantage token to a friendly unit',
          exhaust: true,
          run: (g, self) => {
            const p = self.controller
            const ready = enemyUnits(g, self).filter((u) => !u.exhausted)
            const foe = g.chooseOne(p, 'Qui-Gon Jinn: you may exhaust an enemy unit', ready.map((u) => u.id), { optional: true, ai: strongest(g, ready) ?? 'none', source: self.def.id })
            if (foe) g.exhaust(foe)
            const mine = friendlyUnits(g, self)
            const readyMine = mine.filter((u) => !u.exhausted)
            const pick = g.chooseOne(p, 'Qui-Gon Jinn: give an Advantage token to a friendly unit', mine.map((u) => u.id), { ai: strongest(g, readyMine) ?? strongest(g, mine) ?? 'help', source: self.def.id })
            if (pick) g.giveToken(pick, 'Advantage')
          },
        },
      ],
    },
  },
  {
    card: '12/66887add-dc39-4284-ae34-117d88d2daf2',
    name: 'Commander Cody',
    subtitle: "i think you'll be needing this",
    text: "\n[When Played:] You may return a [{WEAPON}] card from your discard pile or resources to your hand. If the returned card is named Obi-Wan's Lightsaber, you may play it for free on an exhausted friendly [{FORCE}] unit. \n",
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const pl = g.player(p)
        const weapon = (c: { def: string }) => g.def(c).traits.includes('Weapon')
        const ids = [...pl.discard.filter(weapon).map((c) => c.id), ...pl.resources.filter((r) => weapon(r.card)).map((r) => r.card.id)]
        if (!ids.length) return
        // The AI: Obi-Wan's Lightsaber first, from the discard pile (a resource kept)
        const saber = ids.find((id) => g.def(g.card(id)!).name === "Obi-Wan's Lightsaber")
        const pick = g.chooseOne(p, 'Commander Cody: you may return a Weapon card from your discard pile or resources to your hand', ids, { optional: true, ai: saber ?? ids.find((id) => pl.discard.some((c) => c.id === id)) ?? 'none', source: self.def.id })
        if (!pick) return
        const slot = pl.resources.find((r) => r.card.id === pick)
        if (slot) {
          pl.resources = pl.resources.filter((r) => r !== slot)
          pl.hand.push(slot.card)
          g.log(`${pl.name} returns ${g.def(slot.card).name} from their resources to their hand`, p)
        } else g.fromDiscard(p, pick)
        if (g.def(g.card(pick)!).name !== "Obi-Wan's Lightsaber") return
        const onto = friendlyUnits(g, self).filter((u) => u.exhausted && g.hasTrait(u, 'Force')).map((u) => u.id)
        if (onto.length) g.mayPlay(p, pick, "Commander Cody: play Obi-Wan's Lightsaber for free on an exhausted friendly Force unit?", { free: true, onto, source: self.def.id } as never)
      },
    },
  },
  {
    card: '12/a2ce4028-9f3e-45c7-8324-23d961b9d23e',
    name: 'Commander Bly',
    subtitle: 'Forced to betray',
    text: '[restore 2]\n\n[When Played:] Defeat a friendly non-leader\n[{FORCE}] unit, then you may resource it from your discard pile and ready it. ',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const force = friendlyUnits(g, self).filter((u) => !g.isLeader(u) && g.hasTrait(u, 'Force'))
        if (!force.length) return
        // The AI: the cheapest, the least worth on the board
        const cheapest = [...force].sort((a, b) => g.cost(a) - g.cost(b))[0]
        const pick = g.chooseOne(p, 'Commander Bly: defeat a friendly non-leader Force unit', force.map((u) => u.id), { ai: cheapest.id, firm: true, source: self.def.id })
        if (!pick) return
        const card = g.unit(pick)
        const tokenUnit = card ? g.def(card).token : false
        g.defeat(pick, self)
        if (tokenUnit || !g.player(p).discard.some((c) => c.id === pick)) return
        if (!g.may(p, 'Commander Bly: resource it from your discard pile and ready it?', { yes: 'Resource it', no: 'Leave it', ai: true, source: self.def.id })) return
        g.resourceFromDiscard(p, pick)
        const slot = g.player(p).resources.find((r) => r.card.id === pick)
        if (slot) slot.exhausted = false
      },
    },
  },
  {
    card: '12/4f9a5796-7d2b-4905-8b71-fba1d92f4ce0',
    name: 'Obi-Wan Kenobi',
    subtitle: 'Hello There!',
    text: '[sentinel]\n[When Played:] You may choose one:\n- Give a Weakness token to this unit. If you do, defeat an enemy non-leader unit with [Saboteur]. \n- Inherit [{JEDI}] or [{FORCE}]. If you do, play a [{LIGHTSABER}] \n     upgrade from your hand, discard pile, or resources onto \n     this unit. It costs [3] less.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        if (!g.unit(self.id)) return
        const saboteurs = enemyUnits(g, self).filter((u) => !g.isLeader(u) && !!g.keywords(u).saboteur)
        const pl = g.player(p)
        const saber = (c: { def: string }) => g.def(c).type === 'upgrade' && g.def(c).traits.includes('Lightsaber')
        const sabers = [...pl.hand.filter(saber), ...pl.discard.filter(saber), ...pl.resources.filter((r) => saber(r.card)).map((r) => r.card)]
        const canInherit = pl.discard.some((c) => ['Jedi', 'Force'].some((t) => g.def(c).traits.includes(t)))
        const options = ['Weakness token, defeat a Saboteur unit', 'Inherit, play a Lightsaber upgrade on him', 'Neither']
        const ai = saboteurs.length ? 0 : sabers.length && canInherit ? 1 : 2
        const pick = g.option(p, 'Obi-Wan Kenobi: you may choose one', options, { ai, source: self.def.id })
        if (pick === 0) {
          g.giveToken(self.id, 'Weakness')
          const target = g.chooseOne(p, 'Obi-Wan Kenobi: defeat an enemy non-leader unit with Saboteur', saboteurs.map((u) => u.id), { ai: strongest(g, saboteurs) ?? 'harm', source: self.def.id })
          if (target) g.defeat(target, self)
        } else if (pick === 1) {
          if (!inheritEither(g, self, ['Jedi', 'Force'], 'Obi-Wan Kenobi: inherit Jedi or Force (purge one from your discard pile)', true)) return
          const ids = sabers.map((c) => c.id).filter((id) => g.canPlay(p, id, { discount: 3, onto: [self.id] } as never))
          if (!ids.length) return
          const card = g.chooseOne(p, 'Obi-Wan Kenobi: play a Lightsaber upgrade onto him; it costs 3 less', ids, { optional: true, ai: ids[0], source: self.def.id })
          if (card) g.playCard(p, card, { discount: 3, onto: [self.id] } as never)
        }
      },
    },
  },
  {
    card: '12/096d5438-886e-4ec1-b2b4-fafa1a563e39',
    name: 'Temple Library',
    text: '[Action]: Inherit [{JEDI}] or [{FORCE}]. If you do, the Force is with you.',
    front: {
      actions: [
        {
          label: 'inherit Jedi or Force: the Force is with you',
          can: (g, self) => !g.hasForce(self.controller) && g.player(self.controller).discard.some((c) => ['Jedi', 'Force'].some((t) => g.def(c).traits.includes(t))),
          run: (g, self) => {
            if (inheritEither(g, self, ['Jedi', 'Force'], 'Temple Library: inherit Jedi or Force (purge one from your discard pile)', true)) g.forceIsWith(self.controller)
          },
        },
      ],
    },
  },
  {
    card: '12/1e6e8f6c-5375-4c2f-8d60-92231ea60e37',
    name: 'Atollon Command Center',
    text: '[Coordinate] -- Friendly units gain [Shielded].',
    front: {
      gives: (g, self, unit) => (g.controller(unit) === self.controller && coordinated(g, self.controller) ? { keywords: { shielded: true } } : undefined),
    },
  },
]
