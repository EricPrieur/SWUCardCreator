import type { Game } from './game.ts'
import { abilitiesOf, searchDeck, type Ability, type ActionAbility, type CardScript, type Grant, type Self } from './scripts.ts'
import type { Aspect, CardDef, Keywords, PlayerId, UnitState } from './types.ts'

// The scripts of real Star Wars: Unlimited cards, for the dev-only SWU tab: the cards a swudb.com
// deck uses, imported by tools/swu-import.ts into public/showcase/SWU (not in git). Each names
// its card by id, swu-<set>-<number> (the normal printing's number), and quotes the card's text
// as the import writes it in the Creator's markup: a card whose text changes on swudb waits for
// its script to be brought up to date, as DUNE's do. Cards with only keywords need none.
//
// Kept apart from DUNE's (scripts.ts) and the community's (community.ts).

const friendly = (g: Game, self: Self, test: (u: UnitState) => boolean = () => true) =>
  g.units((u) => g.controller(u) === self.controller && test(u)).map((u) => u.id)
const enemy = (g: Game, self: Self, test: (u: UnitState) => boolean = () => true) =>
  g.units((u) => g.controller(u) !== self.controller && test(u)).map((u) => u.id)
const all = (g: Game, test: (u: UnitState) => boolean = () => true) => g.units(test).map((u) => u.id)
const baseOf = (p: PlayerId) => `base${p}`
// Whether a player attacked with such a unit this phase (Darth Vader, Luke Skywalker's leader sides)
const attackedWith = (g: Game, p: PlayerId, test: (a: { def: CardDef; traits: string[] }) => boolean) => g.attackedThisPhaseBy(p).some(test)
// A unit's On Attack abilities, its own and those its upgrades give it (Hotshot Maneuver)
const onAttacks = (g: Game, unit: UnitState) => {
  const pattern = /\[(?:[^\]]*\/)?On Attack[^\]]*:\]/g
  const own = (g.def(unit).text ?? '').match(pattern)?.length ?? 0
  const given = unit.upgrades.reduce((n, u) => {
    const d = g.def(u)
    const text = d.type === 'upgrade' ? (d.text ?? '') : (d.pilotText ?? '')
    if (d.id === 'swu-JTL-012' && !g.hasTrait(unit, 'Fighter')) return n
    return n + (text.match(pattern)?.length ?? 0)
  }, 0)
  return own + given
}
const KEYWORD_NAMES: (keyof Keywords)[] = ['sentinel', 'raid', 'restore', 'overwhelm', 'grit', 'saboteur', 'ambush', 'shielded', 'hidden', 'plot', 'smuggle', 'firstStrike']

// "You may disclose [Command][Heroism]": reveal cards from your hand whose aspect icons, together,
// include these. The player picks the cards (none to skip), asked again when those don't cover
// the icons; it was done for them, the cards picked by the engine (the user, 2026-11-28: "the
// player need to select which cards to show"). The AI always does when it can (revealing costs
// nothing here), with the fewest cards.
function covers(g: Game, p: PlayerId, ids: string[], aspects: Aspect[]) {
  const icons = g.player(p).hand.filter((c) => ids.includes(c.id)).flatMap((c) => [...g.def(c).aspects])
  return aspects.every((a) => {
    const i = icons.indexOf(a)
    if (i < 0) return false
    icons.splice(i, 1)
    return true
  })
}
function disclose(g: Game, self: Self, aspects: Aspect[]) {
  const p = self.controller
  const hand = g.player(p).hand
  // Fewest cards that cover the icons: try each card that covers some of what is still needed
  const need = [...aspects]
  const shown: string[] = []
  for (const card of [...hand].sort((a, b) => g.def(b).aspects.length - g.def(a).aspects.length)) {
    const icons = [...g.def(card).aspects]
    const covers = need.filter((a) => {
      const i = icons.indexOf(a)
      if (i < 0) return false
      icons.splice(i, 1)
      return true
    })
    if (!covers.length) continue
    shown.push(card.id)
    for (const a of covers) need.splice(need.indexOf(a), 1)
    if (!need.length) break
  }
  if (need.length) return false
  // Only the cards with one of the icons can help
  const ids = hand.filter((c) => g.def(c).aspects.some((a) => aspects.includes(a))).map((c) => c.id)
  for (let tries = 0; tries < 5; tries++) {
    const picks = g.choose(p, `${self.def.name}: you may disclose ${aspects.join(', ')}: choose cards from your hand that show these icons together (none to skip)`, ids, {
      min: 0,
      max: ids.length,
      ai: `ids:${shown.join(',')}`,
      firm: true,
      source: self.def.id,
    })
    if (!picks.length) return false
    if (covers(g, p, picks, aspects)) {
      g.reveal(p, picks, self)
      return true
    }
    g.log(`${self.def.name}: those cards don't show ${aspects.join(', ')} together`, p)
  }
  return false
}

// [Support] (ASH): "When you play this unit, you may attack with another unit. It gains this unit's
// other abilities for this attack." gains: those abilities, keywords and an On Attack.
// prefer: the units the AI attacks with first, when there are some (an upgraded one, for Yellow
// Aces Bomber, whose On Attack needs it); the strongest of them
function support(g: Game, self: Self, gains: { keywords?: Keywords; onAttack?: Ability; whenAttackEnds?: Ability; prefer?: (u: UnitState) => boolean } = {}) {
  const p = self.controller
  // "Enemy units lose [Ambush] and [Support]." (Domesticated Loth-Cat)
  if (g.units((u) => g.controller(u) !== p && g.def(u).id === 'swu-ASH-068').length) return
  const ids = friendly(g, self, (u) => u.id !== self.id && g.canAttack(u.id))
  const preferred = gains.prefer ? ids.map((id) => g.unit(id)!).filter(gains.prefer).sort((a, b) => g.power(b) - g.power(a))[0] : undefined
  const pick = g.chooseOne(p, `${self.def.name}: Support: you may attack with another unit; it gains this unit's abilities`, ids, {
    optional: true,
    ai: preferred?.id ?? 'help',
    source: self.def.id,
  })
  if (!pick) return
  if (gains.keywords) g.grant(pick, gains.keywords, 'attack')
  g.attackWith(pick, { ...(gains.onAttack && { onAttack: gains.onAttack }), ...(gains.whenAttackEnds && { whenAttackEnds: gains.whenAttackEnds }) })
}
const hasExperience = (g: Game, u: UnitState) => g.tokens(u.id, 'Experience') > 0

// Yellow Aces Bomber's On Attack: its own, or the one a unit it supports gains
function bomberAttack(g: Game, self: Self) {
  const unit = g.unit(self.id)
  if (!unit?.upgrades.length) return
  const pick = g.chooseOne(self.controller, 'Yellow Aces Bomber: deal 2 damage to a base', [baseOf(0), baseOf(1)], { ai: 'harm', source: 'swu-ASH-253' })
  if (pick) g.damage(pick, 2, self)
}

// Migs Mayfeld's On Attack: its own, or the one a unit it supports gains
function migsAttack(g: Game, self: Self) {
  const target = self.attack?.target
  if (!target || target === 'base' || !g.unit(target)) return
  g.damage(target, g.unit(self.id)?.upgrades.length ? 2 : 1, self)
}

// Mando's N-1 Starfighter's On Attack: its own, or the one a unit it supports gains. The AI
// exhausts the leader while it isn't deployed (deploying doesn't need it ready), not a leader unit
function n1Attack(g: Game, self: Self) {
  const p = self.controller
  const leaderUnit = friendly(g, self, (u) => !!u.leader && !u.exhausted && u.id !== self.id)[0]
  if (g.leaderReady(p)) {
    if (!g.may(p, "Mando's N-1 Starfighter: exhaust your leader for +2/+0 for this attack?", { yes: 'Exhaust', no: 'Skip', ai: true, source: 'swu-ASH-203' })) return
    g.exhaustLeader(p)
  } else if (leaderUnit) {
    if (!g.may(p, `Mando's N-1 Starfighter: exhaust ${g.name(leaderUnit)} for +2/+0 for this attack?`, { yes: 'Exhaust', no: 'Skip', ai: false, source: 'swu-ASH-203' })) return
    g.exhaust(leaderUnit)
  } else return
  g.buff(self.id, 2, 0, 'attack')
}

// Greef Karga's: "When you play or create a unit:" an Advantage token to it, the leader side
// exhausting for it (the AI always does), the unit side for free
function greefLeader(g: Game, self: Self) {
  const p = self.controller
  if (!self.other || !g.unit(self.other) || !g.leaderReady(p)) return
  if (!g.may(p, `Greef Karga: exhaust this leader to give ${g.name(self.other)} an Advantage token?`, { yes: 'Exhaust', no: 'Skip', ai: true, source: self.def.id })) return
  g.exhaustLeader(p)
  g.giveToken(self.other, 'Advantage')
}
// Whether the AI lets the unit's Ambush go first: the token, given after, stays on it for its
// next fight if it survives, where given before it is spent on the Ambush. Unless the +1 is what
// lets it defeat a unit (the dearest it can), or the unit has already attacked.
function ambushFirst(g: Game, self: Self) {
  const unit = self.other ? g.unit(self.other) : undefined
  if (!unit || !g.keywords(unit).ambush || g.attackedThisPhase().includes(unit.id)) return false
  const power = g.power(unit)
  const targets = g.attackable(unit.id, { exhausted: true, noBases: true }).map((id) => g.unit(id)!)
  const dearest = (bonus: number) =>
    Math.max(-1, ...targets.filter((t) => power + bonus >= g.hp(t) - t.damage).map((t) => g.cost(t)))
  return dearest(1) <= dearest(0)
}
function greefUnit(g: Game, self: Self) {
  if (self.other && g.unit(self.other)) g.giveToken(self.other, 'Advantage')
}

// Liberty's When Played and On Attack: exhaust an enemy unit, its upgrades costing 4 or less back
// to their owners' hands. The AI picks the ready enemy with the most of those, then the strongest.
function liberty(g: Game, self: Self) {
  const targets = enemy(g, self)
  if (!targets.length) return
  const bounced = (id: string) => g.unit(id)!.upgrades.filter((u) => g.def(u).cost <= 4).length
  const score = (id: string) => (g.unit(id)!.exhausted ? 0 : 10 + threat(g, id)) + 5 * bounced(id)
  const ai = [...targets].sort((a, b) => score(b) - score(a))[0]
  const pick = g.chooseOne(self.controller, 'Liberty: exhaust an enemy unit and return its upgrades that cost 4 or less', targets, { ai, source: self.def.id })
  if (!pick) return
  g.exhaust(pick)
  for (const upgrade of g.unit(pick)?.upgrades.filter((u) => g.def(u).cost <= 4) ?? []) g.upgradeToHand(upgrade.id)
}

// Princess Leia's When Played and On Attack: up to 2 units in one arena, costing 4 or less
// together. The AI exhausts ready enemies, the strongest pair it can.
function leiaDistraction(g: Game, self: Self) {
  const p = self.controller
  const ready = enemy(g, self, (u) => !u.exhausted && g.cost(u) <= 4)
  let plan: string[] = []
  let planPower = -1
  for (const a of ready)
    for (const b of [undefined, ...ready]) {
      if (b === a) continue
      const ua = g.unit(a)!
      const ub = b ? g.unit(b)! : undefined
      if (ub && (ub.arena !== ua.arena || g.cost(ua) + g.cost(ub) > 4)) continue
      const power = threat(g, a) + (b ? threat(g, b) : 0)
      if (power > planPower) [plan, planPower] = [b ? [a, b] : [a], power]
    }
  const first = g.chooseOne(p, 'Princess Leia: you may exhaust a unit (up to 2 in one arena, combined cost 4 or less)', all(g, (u) => g.cost(u) <= 4), {
    optional: true,
    ai: plan[0] ?? null,
    source: self.def.id,
  })
  if (!first) return
  const one = g.unit(first)!
  const left = 4 - g.cost(one)
  const second = g.chooseOne(p, 'Princess Leia: you may exhaust another unit in that arena', all(g, (u) => u.id !== first && u.arena === one.arena && g.cost(u) <= left), {
    optional: true,
    ai: plan[1] ?? null,
    source: self.def.id,
  })
  g.exhaust(first)
  if (second) g.exhaust(second)
}

// How much an enemy unit does if left ready, for the cards that exhaust one: its power, its Raid,
// and its Restore counting for more (an aggro deck racing a healer: Mace Windu's Restore 2 takes
// back what it deals; the user, 2026-11-23). Nothing for one already exhausted.
const RESTORE_THREAT = 1.25
function threat(g: Game, id: string) {
  const unit = g.unit(id)
  if (!unit || unit.exhausted) return 0
  const keywords = g.keywords(unit)
  return g.power(unit) + (keywords.raid ?? 0) + RESTORE_THREAT * (keywords.restore ?? 0)
}
const mostThreat = (g: Game, ids: string[]) => [...ids].sort((a, b) => threat(g, b) - threat(g, a))[0]
// An exhausted unit's, were it readied (Blue Ace readies the one that does least)
function readyThreat(g: Game, id: string) {
  const unit = g.unit(id)
  if (!unit) return 0
  const keywords = g.keywords(unit)
  return g.power(unit) + (keywords.raid ?? 0) + RESTORE_THREAT * (keywords.restore ?? 0)
}

// Ezra Bridger: an Advantage token on a different unit, after an attack that dealt 3 or more
// combat damage to a base. The AI: its strongest ready unit, which attacks next; else its strongest
function ezraAdvantage(g: Game, self: Self, leader: boolean) {
  const p = self.controller
  const ids = all(g, (u) => u.id !== self.other)
  if (!ids.length) return
  const byPower = (list: string[]) => [...list].sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))
  const mine = friendly(g, self, (u) => u.id !== self.other)
  const best = byPower(friendly(g, self, (u) => u.id !== self.other && !u.exhausted))[0] ?? byPower(mine)[0]
  if (leader) {
    if (!g.leaderReady(p)) return
    if (!g.may(p, 'Ezra Bridger: exhaust this leader to give an Advantage token to a different unit?', { yes: 'Exhaust', no: 'Skip', ai: !!best, source: self.def.id })) return
    g.exhaustLeader(p)
  }
  const pick = g.chooseOne(p, 'Ezra Bridger: give an Advantage token to a different unit', ids, { optional: !leader, ai: best ?? null, source: self.def.id })
  if (pick) g.giveToken(pick, 'Advantage')
}
const ezraIf = (_g: Game, self: Self) => (self.baseDamage ?? 0) >= 3

// "Deal N damage to a unit": the enemy unit the AI hits. One the damage defeats, the dearest;
// else the one that would do the most. None when there's no enemy unit among them (it may pass).
// Damage that defeats nothing pops the Shield token on the strongest shielded enemy unit, unless
// an unshielded one threatens clearly more (the user, 2026-11-25: a legit use of a ping)
const SHIELD_POP_EDGE = 2
// The cost difference of two cards off a deck, on average over its cards (Sabine Wren's damage)
const OWN_MILL_MARGIN = 0.5
function costSpread(g: Game, owner: PlayerId) {
  const costs = g.player(owner).deck.map((c) => g.def(c).cost ?? 0)
  let sum = 0
  let pairs = 0
  for (let i = 0; i < costs.length; i++) for (let j = i + 1; j < costs.length; j++) (sum += Math.abs(costs[i] - costs[j])), pairs++
  return pairs ? sum / pairs : 0
}
function bestHit(g: Game, self: Self, ids: string[], amount: number) {
  const foes = ids.map((id) => g.unit(id)!).filter((u) => u && g.controller(u) !== self.controller)
  const shielded = (u: UnitState) => g.tokens(u.id, 'Shield') > 0
  const lethal = foes.filter((u) => g.hp(u) - u.damage <= amount && !shielded(u)).sort((a, b) => g.cost(b) - g.cost(a))
  if (lethal.length) return lethal[0].id
  const byThreat = (list: UnitState[]) => [...list].sort((a, b) => readyThreat(g, b.id) - readyThreat(g, a.id))[0]
  const pop = byThreat(foes.filter(shielded))
  const chip = byThreat(foes.filter((u) => !shielded(u)))
  if (pop && (!chip || readyThreat(g, chip.id) < readyThreat(g, pop.id) + SHIELD_POP_EDGE)) return pop.id
  return chip?.id ?? null
}

// Kylo Ren's cost, a card discarded: Kylo's TIE Silencer when it can then be played from the
// discard pile this phase, else the card the AI needs least
function kyloDiscard(g: Game, p: PlayerId, source: string) {
  const hand = g.player(p).hand
  const tie = hand.find((c) => g.def(c).name === "Kylo's TIE Silencer" && g.price(p, c.id) <= g.readyResources(p))
  // A Heroism card for Anakin Skywalker, Champion of Mortis, while one is still to come and the
  // discard pile has none: both his -3/-3 then (the user, 2026-11-25)
  const pl = g.player(p)
  const anakin = [...pl.hand, ...pl.deck, ...pl.resources.map((r) => r.card)].some((c) => g.def(c).name === 'Anakin Skywalker' && /Champion of Mortis/.test(g.def(c).subtitle ?? ''))
  const heroism = (c: { def: string }) => g.def(c).aspects.includes('Heroism')
  const forAnakin = anakin && !pl.discard.some(heroism) ? hand.filter((c) => heroism(c) && g.def(c).name !== 'Anakin Skywalker').sort((a, b) => g.def(a).cost - g.def(b).cost)[0] : undefined
  const wanted = tie ?? forAnakin
  const pick = g.chooseOne(p, 'Kylo Ren: discard a card from your hand', hand.map((c) => c.id), { ai: wanted?.id ?? 'discard', firm: !!wanted, source })
  if (pick) g.discard(p, pick)
}

// Aldhani Garrison: the cards in hand with an aspect penalty that it lets be played
// The cards a splash base (Aldhani Garrison, Canto Bight) can play: those with a penalty of the
// 4 colours to ignore, Heroism and Villainy not (the user, 2026-12-04)
const COLOURS: Aspect[] = ['Vigilance', 'Command', 'Aggression', 'Cunning']
function garrisonCards(g: Game, p: PlayerId) {
  return g.player(p).hand.filter((c) => g.penalty(p, c.id, COLOURS) > 0 && g.canPlay(p, c.id, { discount: 2 })).map((c) => c.id)
}
// The splash it was built for: Latts Razzi first, Nothing Left to Fear next (the user, 2026-11-25)
const garrisonWorth = (g: Game, id: string) => {
  const d = g.def(g.card(id)!)
  return (d.name === 'Latts Razzi' ? 100 : 0) + (d.name === 'Nothing Left to Fear' ? 50 : 0) + d.cost
}

// Oppo Rancisis looks at the other friendly units' keywords, not at its own
let oppoLooking = false

// Vaneé: an Experience token moved, the AI from the weakest unit with one to the strongest unit
// that can attack (the attacking Vaneé herself On Attack)
function vanee(g: Game, self: Self) {
  const p = self.controller
  const holders = friendly(g, self, (u) => g.tokens(u.id, 'Experience') > 0)
  if (!holders.length) return
  const worth = (id: string) => readyThreat(g, id) + (g.attack?.attacker === id ? 5 : 0) + (g.canAttack(id) ? 2 : 0)
  const from = [...holders].sort((a, b) => worth(a) - worth(b))[0]
  const to = [...friendly(g, self)].sort((a, b) => worth(b) - worth(a))[0]
  const move = to !== from && worth(to) > worth(from) + 2
  const pick = g.chooseOne(p, 'Vaneé: you may defeat an Experience token on a friendly unit', holders, { optional: true, ai: move ? from : undefined, source: self.def.id })
  if (!pick) return
  const token = g.unit(pick)!.upgrades.find((x) => g.def(x).token && g.def(x).name === 'Experience')
  if (!token) return
  g.defeatUpgrade(token.id)
  const target = g.chooseOne(p, 'Vaneé: give an Experience token to a friendly unit', friendly(g, self), { ai: to, source: self.def.id })
  if (target) g.giveToken(target, 'Experience')
}

// "Give a unit -N/-N for this phase": the AI's enemy unit, the dearest it defeats (its HP left, no
// Shield token matters), else none
function shrinkTarget(g: Game, self: Self, amount: number) {
  const lethal = enemy(g, self, (u) => g.hp(u) - u.damage <= amount).map((id) => g.unit(id)!)
  return lethal.sort((a, b) => g.cost(b) - g.cost(a))[0]?.id
}
// Anakin Skywalker's -3/-3s, planned together (the user, 2026-11-25): two units each defeated, or
// one unit with 6 HP or less left defeated by both, the best of these; else the -3s on the enemy
// unit that threatens most, so it can't trade back or hit as hard. Space units too.
function anakinPlan(g: Game, self: Self, count: number): (string | undefined)[] {
  if (!count) return []
  const foes = enemy(g, self).map((id) => g.unit(id)!)
  const left = (u: UnitState) => g.hp(u) - u.damage
  const worth = (u: UnitState) => g.cost(u) + (u.exhausted ? 0 : 0.5 * g.power(u)) + (g.isLeader(u) ? 3 : 0)
  const singles = foes.filter((u) => left(u) <= 3).sort((a, b) => worth(b) - worth(a))
  const top = mostThreat(g, foes.map((u) => u.id))
  if (count === 1) return [singles[0]?.id ?? top]
  const doubles = foes.filter((u) => left(u) > 3 && left(u) <= 6).sort((a, b) => worth(b) - worth(a))
  const two = singles.length >= 2 ? worth(singles[0]) + worth(singles[1]) : -1
  const both = doubles.length ? worth(doubles[0]) : -1
  const one = singles.length ? worth(singles[0]) : -1
  if (both > two && both > one) return [doubles[0].id, doubles[0].id]
  if (two >= 0) return [singles[0].id, singles[1].id]
  if (one >= 0) return [singles[0].id, mostThreat(g, foes.filter((u) => u !== singles[0]).map((u) => u.id)) ?? undefined]
  return [top, top]
}
function shrinkOn(g: Game, self: Self, amount: number, text: string, target: string | undefined) {
  const pick = g.chooseOne(self.controller, text, all(g), { optional: true, ai: target, firm: !!target, source: self.def.id })
  if (!pick) return
  g.log(`${g.name(pick)} gets -${amount}/-${amount} for this phase`, self.controller)
  g.buff(pick, -amount, -amount, 'phase')
}
function shrink(g: Game, self: Self, amount: number, text: string, optional = true) {
  const target = shrinkTarget(g, self, amount) ?? (optional ? undefined : mostThreat(g, enemy(g, self)))
  const pick = g.chooseOne(self.controller, text, all(g), { optional, ai: target, source: self.def.id })
  if (!pick) return
  g.log(`${g.name(pick)} gets -${amount}/-${amount} for this phase`, self.controller)
  g.buff(pick, -amount, -amount, 'phase')
}

// Captain Phasma: +2/+2 for this phase on another First Order unit, the AI's the one about to
// attack (Kylo Ren first), else the strongest
function phasma(g: Game, self: Self) {
  const ids = friendly(g, self, (u) => u.id !== self.id && g.hasTrait(u, 'First Order'))
  if (!ids.length) return
  const worth = (id: string) => (g.canAttack(id) ? 20 : 0) + (g.isLeader(g.unit(id)!) ? 10 : 0) + g.power(g.unit(id)!)
  const best = [...ids].sort((a, b) => worth(b) - worth(a))[0]
  const pick = g.chooseOne(self.controller, 'Captain Phasma: you may give another First Order unit +2/+2 for this phase', ids, { optional: true, ai: best, firm: true, source: self.def.id })
  if (pick) g.buff(pick, 2, 2, 'phase')
}

// "Look at an opponent's hand. You may discard a card from it. If you do, they draw a card."
// The AI takes the card whose play would help them most (its 'strip')
const MON_CAL_STRIP = 6
function stripHand(g: Game, self: Self, name: string) {
  const p = self.controller
  const foe = p === 0 ? 1 : 0
  const hand = g.player(foe).hand
  g.log(`${g.player(p).name} looks at ${g.player(foe).name}'s hand`, p)
  const discard = g.chooseOne(p, `${name}: you may discard a card from your opponent's hand (they draw one)`, hand.map((c) => c.id), {
    optional: true,
    ai: 'strip',
    source: self.def.id,
    seen: hand.map((c) => c.id),
  })
  if (!discard) return
  g.discard(foe, discard)
  g.draw(foe, 1)
}

// --- Mace-bleu and Lando7's helpers ---

// Trask Walker: a unit in your discard pile costing 7 or less, to the bottom of your deck (heal 3
// from your base) or back to your hand. The AI takes the dearest back to its hand, or heals with
// its base at half its HP or worse.
function traskWalker(g: Game, self: Self) {
  const p = self.controller
  const ids = g.player(p).discard.filter((c) => g.def(c).type === 'unit' && g.def(c).cost <= 7).map((c) => c.id)
  if (!ids.length) return
  const costOf = (id: string) => g.def(g.player(p).discard.find((c) => c.id === id)!).cost
  const dearest = [...ids].sort((a, b) => costOf(b) - costOf(a))[0]
  const pick = g.chooseOne(p, 'Trask Walker: choose a unit in your discard pile that costs 7 or less', ids, { ai: dearest, source: self.def.id })
  if (!pick) return
  const base = g.player(p).base
  const low = base.damage * 2 >= g.def(base).hp
  const how = g.option(p, `Trask Walker: ${g.name(pick)}`, ['Return it to your hand', 'Put it on the bottom of your deck and heal 3 damage from your base'], {
    ai: low ? 1 : 0,
    source: self.def.id,
  })
  if (how === 0) g.fromDiscard(p, pick)
  else {
    g.discardToBottom(p, pick)
    g.heal(baseOf(p), 3, self)
  }
}

// Obi-Wan Kenobi (I Sense a Trap). The AI: an enemy unit -5/-5 that defeats it, else the dearest
// unit back, else an enemy unit weakened
function senseATrap(g: Game, self: Self) {
  const p = self.controller
  const discard = g.player(p).discard
  const fallen = discard.filter((c) => g.def(c).type === 'unit' && g.defeatedThisPhase(c.id) && g.canPlay(p, c.id, { discount: 5 })).map((c) => c.id)
  const fresh = all(g, (u) => u.id !== self.id && g.enteredThisPhase(u))
  const enemies = fresh.filter((id) => g.controller(g.unit(id)!) !== p)
  const kills = enemies.filter((id) => g.hp(g.unit(id)!) - g.unit(id)!.damage <= 5)
  const costOf = (id: string) => g.def(discard.find((c) => c.id === id)!).cost
  const dearest = [...fallen].sort((a, b) => costOf(b) - costOf(a))[0]
  const ai = kills.length ? 2 : dearest ? 1 : enemies.length ? 2 : 0
  const pick = g.option(
    p,
    'Obi-Wan Kenobi: you may choose one',
    ['Nothing', 'Play a unit defeated this phase from your discard pile, for 5 less', 'A unit that entered play this phase gets -5/-5 for this phase'],
    { ai, source: self.def.id },
  )
  if (pick === 1 && fallen.length) {
    const card = g.chooseOne(p, 'Obi-Wan Kenobi: play a unit defeated this phase, for 5 less', fallen, { ai: dearest, source: self.def.id })
    if (card) g.playCard(p, card, { discount: 5 })
  } else if (pick === 2 && fresh.length) {
    const target = g.chooseOne(p, 'Obi-Wan Kenobi: a unit that entered play this phase gets -5/-5', fresh, {
      ai: kills[0] ?? mostThreat(g, enemies) ?? 'harm',
      source: self.def.id,
    })
    if (target) g.buff(target, -5, -5, 'phase')
  }
}

// "Its owner puts it on the top or bottom of their deck": the AI owner keeps its card on top
function ownerToDeck(g: Game, self: Self, unitId: string) {
  const unit = g.unit(unitId)
  if (!unit) return
  const where = g.option(unit.owner, `${self.def.name}: put ${g.name(unitId)} on the top or the bottom of your deck?`, ['Top', 'Bottom'], {
    ai: 0,
    source: self.def.id,
  })
  g.toDeck(unitId, where === 0 ? 'top' : 'bottom')
}

// "Look at the top card of your deck. You may put it on the bottom of your deck." The AI keeps a
// card it can play by next round
function topToBottom(g: Game, self: Self) {
  const p = self.controller
  const top = g.top(p, 1)[0]
  if (!top) return
  const keep = g.def(top).cost <= g.player(p).resources.length + 1
  if (
    g.may(p, `${self.def.name}: the top card of your deck is ${g.def(top).name}. Put it on the bottom of your deck?`, {
      yes: 'Bottom',
      no: 'Keep it',
      ai: !keep,
      source: self.def.id,
    })
  )
    g.toBottom(p, top.id)
}

const ASPECT_NAMES: Aspect[] = ['Vigilance', 'Command', 'Aggression', 'Cunning', 'Heroism', 'Villainy']
// Lando Calrissian: choose an aspect, discard the top card of a deck, a Credit token if it has
// that aspect. The AI calls the aspect its own deck is built around, on its own deck: the share
// of its whole list with that aspect, a deck built on one call with a few exceptions (Lando7
// Bleu Heroïsme: Heroism) (the user, 2026-11-24)
function landoCall(g: Game, p: PlayerId) {
  const pl = g.player(p)
  const cards = [...pl.deck, ...pl.hand, ...pl.discard, ...pl.resources.map((r) => r.card), ...g.units((u) => u.owner === p && !u.leader && !g.def(u).token)]
  const counts = ASPECT_NAMES.map((a) => cards.filter((c) => g.def(c).aspects.includes(a)).length)
  return counts.indexOf(Math.max(...counts))
}
function landoSabacc(g: Game, self: Self) {
  const p = self.controller
  const aspect = g.option(p, 'Lando Calrissian: choose an aspect', ASPECT_NAMES, { ai: landoCall(g, p), source: self.def.id })
  const deck = g.option(p, 'Lando Calrissian: discard the top card of which deck?', ['Your deck', "Your opponent's deck"], { ai: 0, source: self.def.id })
  const q = deck === 0 ? p : g.other(p)
  const top = g.top(q, 1)[0]
  if (!top) return
  g.mill(q, top.id)
  if (g.def(top).aspects.includes(ASPECT_NAMES[aspect])) g.createCredit(p)
}

// Kanan Jarrus. The AI: the enemy unit it costs them most to lose (a token is gone for good)
function kanan(g: Game, self: Self) {
  const most = friendly(g, self, (u) => g.def(u).aspects.some((a) => a === 'Command' || a === 'Aggression')).length ? 4 : 2
  const fits = (u: UnitState) => !g.isLeader(u) && g.cost(u) <= most
  const worth = (id: string) => (g.def(g.unit(id)!).token ? 3 : g.cost(g.unit(id)!)) + threat(g, id)
  const best = [...enemy(g, self, fits)].sort((a, b) => worth(b) - worth(a))[0]
  const pick = g.chooseOne(self.controller, `Kanan Jarrus: you may return a non-leader unit that costs ${most} or less to its owner's hand`, all(g, fits), {
    optional: true,
    ai: best ?? 'none',
    source: self.def.id,
  })
  if (pick) g.returnToHand(pick)
}

// Yoda (A Disturbing Puzzle). The AI: the strongest enemy unit still to attack this phase; else
// the defender, when its damage back would defeat Yoda
function yodaPuzzle(g: Game, self: Self) {
  const target = self.attack?.target
  const me = g.unit(self.id)
  const later = enemy(g, self, (u) => u.id !== target && !u.exhausted && g.power(u) > 0)
  const defender = target && target !== 'base' ? g.unit(target) : undefined
  const saves = defender && me && g.power(defender) >= g.hp(me) - me.damage ? defender.id : undefined
  const pick = g.chooseOne(self.controller, 'Yoda: you may choose an enemy unit; combat damage dealt to and by it is prevented this phase', enemy(g, self), {
    optional: true,
    ai: mostThreat(g, later) ?? saves ?? 'none',
    source: self.def.id,
  })
  if (pick) g.preventCombat(pick)
}

// R2-D2 (The First Protagonist). The AI readies a resource it has spent when that resource gets
// used: its leader's ability that costs [1] (Lando's Credit token), or a card in hand just 1 short
// (the user, 2026-11-25: resources all spent first, R2 attacks, Lando makes a Credit with the one
// readied); else the 1 damage: on the unit it attacks when that makes the trade (a 3/2 that would
// kill it for free next, the user 2026-12-01: "r2 should attack right now and ping the enemy unit
// so that it trade evenly"), on a unit it defeats, else on the enemy ground unit doing most; with
// no enemy ground unit, it looks at the top card. A resource readied for nothing it no longer
// takes (it did, in Lando Yellow's games, attacking the base with nothing left to pay for)
function r2Protagonist(g: Game, self: Self) {
  const p = self.controller
  const pl = g.player(p)
  const kill = enemy(g, self, (u) => u.arena === 'ground' && g.hp(u) - u.damage <= 1)
  const target = self.attack?.target
  const defender = target && target !== 'base' ? g.unit(target) : undefined
  const me = g.unit(self.id)
  const trade = defender && defender.arena === 'ground' && me && g.hp(defender) - defender.damage <= g.power(me) + 1 ? [defender.id] : []
  const foesGround = enemy(g, self, (u) => u.arena === 'ground')
  const spent = pl.resources.some((r) => r.exhausted)
  const canPay = pl.resources.filter((r) => !r.exhausted).length + g.credits(p)
  const leaderUse = !pl.leader.deployed && g.leaderReady(p) && /^\[Action \[\[1\], Arrow\]:\]/.test(g.def(pl.leader).text ?? '')
  const oneShort = pl.hand.some((c) => g.price(p, c.id) === canPay + 1)
  const ready = spent && (leaderUse || oneShort)
  const pick = g.option(p, 'R2-D2: choose one', ['Ready a resource', 'Deal 1 damage to a ground unit', 'Look at the top card of your deck; you may discard it'], {
    ai: ready ? 0 : trade.length || kill.length || foesGround.length ? 1 : 2,
    // The board score doesn't see what the resource readied pays for
    firm: ready,
    source: self.def.id,
  })
  if (pick === 0) {
    const r = g.player(p).resources.find((x) => x.exhausted)
    if (r) {
      r.exhausted = false
      g.log(`${g.player(p).name} readies a resource`, p)
    }
  } else if (pick === 1) {
    const ping = g.chooseOne(p, 'R2-D2: deal 1 damage to a ground unit', all(g, (u) => u.arena === 'ground'), { ai: trade[0] ?? kill[0] ?? (defender?.arena === 'ground' ? defender.id : undefined) ?? mostThreat(g, foesGround) ?? 'harm', source: self.def.id })
    if (ping) g.damage(ping, 1, self)
  } else {
    const top = g.top(p, 1)[0]
    if (!top) return
    const keep = g.def(top).cost <= g.player(p).resources.length + 1
    if (g.may(p, `R2-D2: the top card of your deck is ${g.def(top).name}. Discard it?`, { yes: 'Discard', no: 'Keep it', ai: !keep, source: self.def.id })) g.mill(p, top.id)
  }
}

// Galen Erso: a card named, among those the opponent owns. The AI weighs each name by every copy
// still to matter: in play (twice), in hand or deck, in the resources with Plot; each by what its
// text does: a card that gives its abilities to others most (Tantive IV: Raid 2 and Saboteur to
// each other Rebel), keywords, its cost. A card with no text loses nothing (the user, 2026-11-25)
const GIVES_OTHERS = /each other friendly|other friendly [^.]*(gain|get)s/i
function galenWorth(g: Game, c: { def: string }) {
  const d = g.def(c)
  const text = d.text ?? ''
  if (!text.trim()) return 0
  const keywords = Object.keys(d.keywords ?? {}).length
  return 1 + 0.3 * d.cost + 0.5 * keywords + (GIVES_OTHERS.test(text) ? 4 : 0)
}
// How much of an opponent's ramp Credit tokens still are, Galen Erso's Credit worth against the
// other names (the user, 2026-12-08: "its even more useful to prevent the Lando ramp, just not
// necessarily to always name credits"): those it holds, its leader still to make them (Lando
// Calrissian, undeployed: one a round or so, then his deploy's 1 into 3; deployed, his side makes
// none), its cards still to make them. Lando's ramp to come outweighs most cards; once he is
// deployed and his Credits spent, a key card of its deck is the better name
// 20: above any Featured Lando deck's best card by its copies (Bo-Katan Kryze 18.3 in Lando7, The
// Mandalorian 15.9 in Lando Yellow); at 12 Galen named those, Credit 3 times in 30 games against
// Lando Yellow (the user, 2026-12-09: "its a core play"). A key card in play still counts double
const CREDIT_LEADER = 20
const MAKES_CREDITS = /create (?:a|an|\w+) Credit tokens?/i
export function creditMaking(g: Game, p: PlayerId) {
  const pl = g.player(p)
  const leader = g.def(pl.leader)
  const leaderMakes = !pl.leader.deployed && (MAKES_CREDITS.test(leader.text ?? '') || MAKES_CREDITS.test(leader.backText ?? ''))
  const cards = [...pl.hand, ...pl.deck].filter((c) => MAKES_CREDITS.test(g.def(c).text ?? '')).length
  return (pl.credits?.length ?? 0) * 2 + (leaderMakes ? CREDIT_LEADER : 0) + cards * 1.5
}
function galenErso(g: Game, self: Self) {
  const foe = g.other(self.controller)
  const pl = g.player(foe)
  const inPlay = g.units((u) => u.owner === foe && !u.leader)
  const cards = [...pl.hand, ...pl.deck, ...pl.discard, ...pl.resources.map((r) => r.card), ...inPlay]
  const names = [...new Set(cards.filter((c) => g.def(c).type !== 'leader' && !g.def(c).token).map((c) => g.def(c).name))].sort()
  if (!names.length) return
  const score: Record<string, number> = {}
  const add = (c: { def: string }, times: number) => {
    const d = g.def(c)
    if (d.type === 'leader' || d.token) return
    score[d.name] = (score[d.name] ?? 0) + times * galenWorth(g, c)
  }
  for (const u of inPlay) add(u, 2)
  for (const c of [...pl.hand, ...pl.deck]) add(c, 1)
  for (const r of pl.resources) if (g.def(r.card).keywords?.plot) add(r.card, 1)
  // Credit tokens (rules: "each non-leader card ... with that name", tokens included): named, they
  // pay for nothing. Against a deck that makes them, Lando's, the name that hurts it most (the user,
  // 2026-12-08: "against Lando, Galen is a key card ... you can name credit tokens")
  // AI_OFF=galencredit: Credit not among the names (the AI test of naming it)
  const credits = /(^|,)galencredit(,|$)/.test(env.AI_OFF ?? '') ? 0 : creditMaking(g, foe)
  if (credits > 0) {
    names.push('Credit')
    names.sort()
    score.Credit = credits
  }
  const wanted = [...names].sort((a, b) => (score[b] ?? 0) - (score[a] ?? 0))[0]
  // Credit kept as named: its loss shows on no board a look ahead sees, only in later payments
  const pick = g.option(self.controller, 'Galen Erso: name a card', names, { ai: Math.max(0, names.indexOf(wanted)), firm: wanted === 'Credit', source: self.def.id })
  g.nameCard(self, names[pick])
}

// Lando Calrissian, Check This Out: how much a card in the resources is worth back in hand. The
// answer it can use (a good player, 2026-12-02: "aller chercher la reponse optimale"): a card it
// can pay for within 2 rounds, its Credit tokens counted (the user: "its ok to prepare for the
// next 2-3 turns with big units ... he fixes your late game if you had to ressources big bombs
// early"), dearer the better, more so one that answers the enemy board (removal, damage, "each
// enemy unit" against 2 or more); 0 for a unique copy in play. Old pick: SWU_CTO=old
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {}
function checkThisOutWant(g: Game, p: PlayerId) {
  const pl = g.player(p)
  const inPlay = new Set(pl.units.map((u) => g.def(u).name))
  const foes = g.units((u) => g.controller(u) !== p)
  const old = env.SWU_CTO === 'old'
  const reach = old ? pl.resources.length + 2 : pl.resources.length + g.credits(p) + 2
  const answers = (text: string) =>
    (foes.length && /(defeat (?:an?|a non-leader|each|all)|deal \d+ damage to (?:an? |each )?(?:enemy |ground |space )?unit|-\d+\/-\d+)/i.test(text) ? 3 : 0) +
    (foes.length >= 2 && /each enemy (?:ground |space )?unit/i.test(text) ? 3 : 0)
  return (c: { def: string }) => {
    const d = g.def(c)
    if (d.unique && inPlay.has(d.name)) return 0
    if (old) return d.cost <= reach ? 2 + d.cost : 1
    return d.cost <= reach ? 2 + d.cost + answers(d.text ?? '') : 1
  }
}
// "[Epic Action:] Play a card from your hand, ignoring 1 of its [Vigilance], [Command], [Aggression],
// or [Cunning] aspect penalties." (Aldhani Garrison, Canto Bight)
const ignoreOnePenalty = (name: string): CardScript['front'] => ({
  actions: [
    {
      label: 'Epic Action: play a card, ignoring 1 aspect penalty',
      can: (g, self) => !g.usedOnce(self) && garrisonCards(g, self.controller).length > 0,
      run: (g, self) => {
        const p = self.controller
        const ids = garrisonCards(g, p)
        // Early (rounds 1-2) the cheapest, a turn-1 play the deck is built for (Han Solo,
        // Hibernation Sick, with Wicket: the user, 2026-12-06); later the dearest
        const early = !(env.AI_OFF ?? '').split(',').includes('basecheap') && g.state.round <= 2 && !ids.some((id) => ['Latts Razzi', 'Nothing Left to Fear'].includes(g.def(g.card(id)!).name))
        const wanted = [...ids].sort((a, b) => (early ? g.def(g.card(a)!).cost - g.def(g.card(b)!).cost : garrisonWorth(g, b) - garrisonWorth(g, a)))[0]
        const pick = g.chooseOne(p, `${name}: play a card, ignoring 1 aspect penalty`, ids, { ai: wanted, firm: true, source: self.def.id })
        if (!pick) return
        g.useOnce(self)
        g.playCard(p, pick, { discount: 2 })
      },
    },
  ],
})

// --- Homeworlds helpers (Block B, 2026-12-06) ---
// "Attack with a unit. For this attack, replace any [Raid] it has or gains with [Restore], or vice
// versa." (Asajj Ventress, No Time For Regret): the way chosen as it attacks; Raid or Restore it
// gains later in the attack stays as it is
const asajjSwap = (name: string): ActionAbility => ({
  label: 'attack with a unit, Raid and Restore swapped',
  can: (g, self) => friendly(g, self, (u) => g.canAttack(u.id)).length > 0,
  run: (g, self) => {
    const p = self.controller
    const pick = g.chooseOne(p, `${name}: attack with a unit; its Raid becomes Restore, or its Restore Raid`, friendly(g, self, (u) => g.canAttack(u.id)), { ai: 'help', source: self.def.id })
    const unit = pick && g.unit(pick)
    if (!unit) return
    const k = g.keywords(unit)
    const raid = typeof k.raid === 'number' ? k.raid : 0
    const restore = typeof k.restore === 'number' ? k.restore : 0
    if (raid || restore) {
      // The AI heals when its base has taken more than the enemy's, else it hits harder
      const mine = g.player(p).base.damage
      const theirs = g.player(g.other(p)).base.damage
      const toRestore = raid > 0 && (!restore || mine > theirs)
      const way = g.option(p, `${name}: for this attack`, ['Raid becomes Restore', 'Restore becomes Raid'], { ai: toRestore ? 0 : 1, source: self.def.id })
      if (way === 0 && raid) {
        g.strip(pick, ['raid'], 'attack')
        g.grant(pick, { restore: raid }, 'attack')
      } else if (way === 1 && restore) {
        g.strip(pick, ['restore'], 'attack')
        g.grant(pick, { raid: restore }, 'attack')
      }
    }
    g.attackWith(pick)
  },
})
// "Play a [{Fringe}] or [{Underworld}] unit from your hand. It costs [1] less. Give a Weakness token to it." (Maz Kanata)
const mazUnits = (g: Game, p: PlayerId) =>
  g.player(p).hand.filter((c) => g.def(c).type === 'unit' && (g.def(c).traits.includes('Fringe') || g.def(c).traits.includes('Underworld')) && g.canPlay(p, c.id, { discount: 1 })).map((c) => c.id)
const mazPlay: ActionAbility = {
  label: 'play a Fringe or Underworld unit for 1 less, with a Weakness token',
  can: (g, self) => mazUnits(g, self.controller).length > 0,
  run: (g, self) => {
    const p = self.controller
    const pick = g.chooseOne(p, 'Maz Kanata: play a Fringe or Underworld unit from your hand for 1 less; it gets a Weakness token', mazUnits(g, p), { ai: 'best', source: self.def.id })
    if (!pick) return
    g.playCard(p, pick, { discount: 1 })
    if (g.unit(pick)) g.giveToken(pick, 'Weakness')
  },
}
// "Ignore the aspect penalties on upgrades with [Fortify] you play." (Grand Moff Tarkin)
const tarkinFortify = (g: Game, self: Self, card: CardDef) => (card.type === 'upgrade' && card.keywords.fortify ? g.penaltyOf(self.controller, card) : 0)
// Whether a player gave a token upgrade to a unit this phase (Jar Jar Binks, Bombad General)
const gaveToken = (g: Game, p: PlayerId) => g.state.thisPhase?.phase === g.state.phaseCount && g.state.thisPhase.gaveToken[p]
function jarJarHit(g: Game, self: Self) {
  const p = self.controller
  const ids = all(g)
  const pick = ids.length ? g.chooseOne(p, 'Jar Jar Binks: deal 1 damage to a unit', ids, { ai: bestHit(g, self, ids, 1) ?? 'harm', firm: true, source: self.def.id }) : undefined
  if (pick) g.damage(pick, 1, self)
  const base = g.chooseOne(p, 'Jar Jar Binks: heal 1 damage from a base', [baseOf(p), baseOf(g.other(p))], { ai: baseOf(p), firm: true, source: self.def.id })
  if (base) g.heal(base, 1, self)
}
const heroic = (g: Game, unit: UnitState) => g.def(unit).aspects.includes('Heroism')
// The units a player can play from their hand (for so much less)
const unitsToPlay = (g: Game, p: PlayerId, discount = 0) => g.player(p).hand.filter((c) => g.def(c).type === 'unit' && g.canPlay(p, c.id, { discount })).map((c) => c.id)
// "Attack with a unit, even if it's exhausted. It can't attack bases for this attack." (Chewbacca, Relentless Rebel)
const chewieAttack: ActionAbility = {
  label: "attack with a unit, even if it's exhausted (not a base)",
  can: (g, self) => friendly(g, self, (u) => g.canAttack(u.id, { exhausted: true, noBases: true })).length > 0,
  run: (g, self) => {
    const ids = friendly(g, self, (u) => g.canAttack(u.id, { exhausted: true, noBases: true }))
    // The AI: an exhausted unit first, the one a ready unit can't replace
    const tired = ids.filter((id) => g.unit(id)!.exhausted).sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))[0]
    const pick = g.chooseOne(self.controller, "Chewbacca: attack with a unit, even if it's exhausted; not a base", ids, { ai: tired ?? 'help', source: self.def.id })
    if (pick) g.attackWith(pick, { exhausted: true, noBases: true })
  },
}
// "Ready a friendly [{Creature}] unit and deal 1 damage to it." (Poggle the Lesser)
const poggleTargets = (g: Game, self: Self) => friendly(g, self, (u) => g.hasTrait(u, 'Creature') && u.exhausted && g.hp(u) - u.damage > 1)
function poggleReady(g: Game, self: Self, optional: boolean) {
  const ids = friendly(g, self, (u) => g.hasTrait(u, 'Creature'))
  if (!ids.length) return
  const best = poggleTargets(g, self).sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))[0]
  const pick = g.chooseOne(self.controller, 'Poggle the Lesser: ready a friendly Creature unit and deal 1 damage to it', ids, { optional, ai: best ?? 'none', source: self.def.id })
  if (!pick) return
  g.ready(pick)
  g.damage(pick, 1, self)
}
// "Deal 1 damage to an enemy unit or base." (Cham Syndulla)
function chamHit(g: Game, self: Self, optional = false) {
  const ids = [...enemy(g, self), baseOf(g.other(self.controller))]
  const pick = g.chooseOne(self.controller, 'Cham Syndulla: deal 1 damage to an enemy unit or base', ids, { optional, ai: bestHit(g, self, enemy(g, self), 1) ?? baseOf(g.other(self.controller)), source: self.def.id })
  if (pick) g.damage(pick, 1, self)
}
// Osha, Haunted By Her Past: a friendly Heroism unit defeated this phase; the Villainy units in her resources she can play
const heroDefeated = (g: Game, p: PlayerId) => g.player(p).discard.some((c) => g.defeatedThisPhase(c.id) && g.def(c).type === 'unit' && g.def(c).aspects.includes('Heroism'))
const oshaUnits = (g: Game, p: PlayerId) =>
  g.player(p).resources
    .map((r) => r.card)
    .filter((c) => g.def(c).type === 'unit' && g.def(c).aspects.includes('Villainy') && g.canPlay(p, c.id, { discount: g.penalty(p, c.id, ['Villainy']) }))
    .map((c) => c.id)
function oshaPlay(g: Game, self: Self) {
  const p = self.controller
  const pick = g.chooseOne(p, 'Osha: play a Villainy unit from your resources, ignoring its Villainy aspect penalties', oshaUnits(g, p), { ai: 'best', source: self.def.id })
  if (!pick) return
  // "If you do": the unit left the resources (played)
  if (!g.playCard(p, pick, { discount: g.penalty(p, pick, ['Villainy']), noReplace: true }) || g.player(p).resources.some((r) => r.card.id === pick)) return
  const hand = g.player(p).hand.map((c) => c.id)
  if (!hand.length) return
  // The AI resources (the card played left its slot empty): a card it can't pay for in the next
  // two rounds, else its cheapest
  const have = g.player(p).resources.length
  const byCost = [...hand].sort((a, b) => g.def(g.card(a)!).cost - g.def(g.card(b)!).cost)
  const spare = [...byCost].reverse().find((id) => g.def(g.card(id)!).cost > have + 2) ?? byCost[0]
  const card = g.chooseOne(p, 'Osha: you may resource a card from your hand', hand, { optional: true, ai: spare, firm: true, source: self.def.id })
  if (card) g.resourceFromHand(p, card)
}
// The Warrior: a unit with 3 or less power from the hand
const warriorUnits = (g: Game, p: PlayerId, extra = 0) =>
  g.player(p).hand.filter((c) => g.def(c).type === 'unit' && (g.def(c).power ?? 0) <= 3 && g.canPay(p, extra) && g.canPlay(p, c.id)).map((c) => c.id)
// Bacta Tank: non-Vehicle units in the discard pile
const bactaUnits = (g: Game, p: PlayerId) => g.player(p).discard.filter((c) => g.def(c).type === 'unit' && !g.def(c).traits.includes('Vehicle')).map((c) => c.id)

// "You may give a Weakness token to a unit." (Clone X Assassin, Clone of the Zillo Beast)
function weakenOne(g: Game, self: Self, name: string) {
  const ids = all(g)
  if (!ids.length) return
  const foes = enemy(g, self)
  const pick = g.chooseOne(self.controller, `${name}: you may give a Weakness token to a unit`, ids, { optional: true, ai: foes.length ? 'harm' : 'none', source: self.def.id })
  if (pick) g.giveToken(pick, 'Weakness')
}
// "You may choose a token upgrade attached to another unit. Give another one of those tokens to that unit." (Boss Lyonie)
function bossLyonie(g: Game, self: Self) {
  const p = self.controller
  const tokens = g.upgrades().filter((u) => u.unit && u.unit.id !== self.id && g.def(u).token)
  if (!tokens.length) return
  // The AI: a friendly unit's Experience or Shield, else an enemy's Weakness
  const good = (u: (typeof tokens)[number]) => (g.controller(u.unit!) === p ? ['Experience', 'Shield', 'Advantage'].includes(g.def(u).name) : g.def(u).name === 'Weakness')
  const pick = g.chooseOne(p, 'Boss Lyonie: you may choose a token upgrade on another unit; that unit gets another one', tokens.map((u) => u.id), { optional: true, ai: tokens.find(good)?.id ?? 'none', source: self.def.id })
  const chosen = tokens.find((u) => u.id === pick)
  if (chosen) g.giveToken(chosen.unit!.id, g.def(chosen).name)
}
// "You may heal 1 damage from another unit or base." (Rho Medical Shuttle)
function rhoHeal(g: Game, self: Self) {
  const p = self.controller
  const ids = [...all(g, (u) => u.id !== self.id && u.damage > 0), ...([0, 1] as PlayerId[]).filter((q) => g.player(q).base.damage > 0).map(baseOf)]
  if (!ids.length) return
  const mine = g.player(p).base.damage > 0 ? baseOf(p) : friendly(g, self, (u) => u.id !== self.id && u.damage > 0)[0]
  const pick = g.chooseOne(p, 'Rho Medical Shuttle: you may heal 1 damage from another unit or base', ids, { optional: true, ai: mine ?? 'none', source: self.def.id })
  if (pick) g.heal(pick, 1, self)
}

export const swuScripts: (CardScript & { card: string })[] = [
  // --- Homeworlds 049-072 (the user, 2026-12-06) ---
  {
    card: 'swu-HMW-049',
    name: "Greater Sarlacc",
    text: "[Overwhelm]\nWhile playing this unit, you may defeat any number of ready resources you control. For each resource defeated this way, this unit costs [3] less to play.",
    front: { resourceDefeatSaves: 3 },
  },
  {
    card: 'swu-HMW-050',
    name: "Low Altitude Combat",
    text: "Move a space unit to the ground arena. If you do, you may attack with a ground unit. It gets +2/+0 for this attack.",
    front: {
      play: (g, self) => {
        const p = self.controller
        const space = all(g, (u) => u.arena === 'space')
        if (!space.length) return
        // The AI: an enemy space unit its ground units can then reach, else its own strongest
        const mine = friendly(g, self, (u) => u.arena === 'space').sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))[0]
        const theirs = enemy(g, self, (u) => u.arena === 'space').sort((a, b) => g.cost(g.unit(b)!) - g.cost(g.unit(a)!))[0]
        const move = g.chooseOne(p, 'Low Altitude Combat: move a space unit to the ground arena', space, { ai: theirs ?? mine, firm: true, source: self.def.id })
        if (!move || !g.moveToArena(move, 'ground')) return
        const ids = friendly(g, self, (u) => u.arena === 'ground' && g.canAttack(u.id))
        if (!ids.length) return
        const pick = g.chooseOne(p, 'Low Altitude Combat: you may attack with a ground unit; it gets +2/+0', ids, { optional: true, ai: 'help', source: self.def.id })
        if (!pick) return
        g.buff(pick, 2, 0, 'attack')
        g.attackWith(pick)
      },
    },
  },
  {
    card: 'swu-HMW-051',
    name: "Third Sister",
    subtitle: "Cycle of Vengeance",
    text: "[When Played:] You may deal 2 damage to a unit. If you do, that unit's controller may deal 3 damage to a unit. If they do, that unit's controller may deal 4 damage to a unit.",
    front: {
      whenPlayed: (g, self) => {
        // Each step: the player may deal the damage; the next is for the controller of the unit hit
        let p = self.controller
        for (const amount of [2, 3, 4]) {
          const ids = all(g)
          if (!ids.length) return
          const foes = ids.filter((id) => g.controller(g.unit(id)!) !== p)
          const pick = g.chooseOne(p, `Third Sister: you may deal ${amount} damage to a unit`, ids, { optional: true, ai: bestHit(g, { ...self, controller: p }, foes, amount) ?? 'none', source: self.def.id })
          if (!pick) return
          const hit = g.unit(pick)!
          const owner = g.controller(hit)
          g.damage(pick, amount, { ...self, controller: p })
          p = owner
        }
      },
    },
  },
  {
    card: 'swu-HMW-052',
    name: "A'Koba",
    subtitle: "Restless Raider",
    text: "[Raid 1]\n[When Played:] Give a unit +2/+0 for this phase.",
    front: {
      whenPlayed: (g, self) => {
        const pick = g.chooseOne(self.controller, "A'Koba: give a unit +2/+0 for this phase", all(g), { ai: 'help', firm: true, source: self.def.id })
        if (pick) g.buff(pick, 2, 0, 'phase')
      },
    },
  },
  {
    card: 'swu-HMW-053',
    name: "Fett's Firespray",
    subtitle: "Settling the Score",
    text: "Friendly units can attack bases while using [Ambush].",
    front: { ambushBases: true },
  },
  {
    card: 'swu-HMW-054',
    name: "Seismic Detonation",
    text: "Choose an arena. At the start of the next regroup phase, deal 3 damage to each enemy unit in that arena.",
    front: {
      play: (g, self) => {
        const p = self.controller
        const count = (arena: 'ground' | 'space') => enemy(g, self, (u) => u.arena === arena).length
        const way = g.option(p, 'Seismic Detonation: choose an arena', ['Ground', 'Space'], { ai: count('space') > count('ground') ? 1 : 0, source: self.def.id })
        const arena = way === 1 ? 'space' : 'ground'
        g.state.regroupBlasts = [...(g.state.regroupBlasts ?? []), { player: p, name: 'Seismic Detonation', arena, amount: 3 }]
        g.log(`Seismic Detonation: 3 damage to each enemy ${arena} unit at the start of the next regroup phase`, p)
      },
    },
  },
  {
    card: 'swu-HMW-057',
    name: "Boss Lyonie",
    subtitle: "Hypnotized",
    text: "[When Played/On Attack:] You may choose a token upgrade attached to another unit. Give another one of those tokens to that unit.",
    front: { whenPlayed: (g, self) => bossLyonie(g, self), onAttack: (g, self) => bossLyonie(g, self) },
  },
  {
    card: 'swu-HMW-058',
    name: "Mysterious Disappearance",
    text: "A player chooses a non-leader unit they control. You may defeat that unit. If you do, that player creates a Beast token.",
    front: {
      play: (g, self) => {
        const p = self.controller
        const who = g.option(p, 'Mysterious Disappearance: choose a player to choose a non-leader unit they control', ['Your opponent', 'You'], { ai: 0, source: self.def.id })
        const q = who === 1 ? p : g.other(p)
        const ids = g.units((u) => g.controller(u) === q && !g.isLeader(u)).map((u) => u.id)
        if (!ids.length) return
        // Each picks their least: the cheapest
        const least = [...ids].sort((a, b) => g.cost(g.unit(a)!) - g.cost(g.unit(b)!))[0]
        const pick = g.chooseOne(q, 'Mysterious Disappearance: choose a non-leader unit you control', ids, { ai: least, firm: true, source: self.def.id })
        if (!pick) return
        const worth = q !== p && g.cost(g.unit(pick)!) >= 3
        if (!g.may(p, `Mysterious Disappearance: defeat ${g.name(pick)}? (its controller creates a Beast token)`, { ai: worth, source: self.def.id })) return
        g.defeat(pick, self)
        g.createToken(q, 'Beast')
      },
    },
  },
  {
    card: 'swu-HMW-059',
    name: "Clone X Assassin",
    text: "[When Defeated:] You may give a Weakness token to a unit.",
    front: { whenDefeated: (g, self) => weakenOne(g, self, 'Clone X Assassin') },
  },
  {
    card: 'swu-HMW-060',
    name: "Vice Admiral Rampart",
    subtitle: "A New Era of Safety",
    text: "If an upgrade on your base would be defeated, you may defeat this unit instead.",
    front: { savesBaseUpgrade: true },
  },
  {
    card: 'swu-HMW-061',
    name: "Director Krennic",
    subtitle: "The Work Has Stalled",
    text: "[On Attack:] If your base is upgraded, draw a card.",
    front: { onAttack: (g, self) => (g.player(self.controller).base.upgrades?.length ? g.draw(self.controller, 1) : undefined) },
  },
  {
    card: 'swu-HMW-063',
    name: "Rho Medical Shuttle",
    text: "[When Played/On Attack:] You may heal 1 damage from another unit or base.",
    front: { whenPlayed: (g, self) => rhoHeal(g, self), onAttack: (g, self) => rhoHeal(g, self) },
  },
  {
    card: 'swu-HMW-065',
    name: "Clone of the Zillo Beast",
    subtitle: "Emperor's Experiment",
    text: "Other friendly units get -2/-2.\n[On Attack:] You may give a Weakness token to a unit.",
    front: {
      gives: (g, self, unit) => (unit.id !== self.id && g.controller(unit) === self.controller ? { power: -2, hp: -2 } : undefined),
      onAttack: (g, self) => weakenOne(g, self, 'Clone of the Zillo Beast'),
    },
  },
  {
    card: 'swu-HMW-066',
    name: "Carrion Spike",
    subtitle: "Harbinger of Tyranny",
    text: "[Shielded]\nFor each upgrade on your base, this unit gets +1/+0 and gains [Restore 1].",
    front: {
      gives: (g, self, unit) => {
        const n = g.player(self.controller).base.upgrades?.length ?? 0
        return unit.id === self.id && n ? { power: n, keywords: { restore: n } } : undefined
      },
    },
  },
  {
    card: 'swu-HMW-067',
    name: "The Great Progenitor",
    subtitle: "First of the Drengir",
    text: "[When Attack Ends:] You may give a Weakness token to this unit. If you do, create a Beast token for each Weakness token on this unit.",
    front: {
      whenAttackEnds: (g, self) => {
        if (!g.unit(self.id)) return
        const unit = g.unit(self.id)!
        // The AI: while it can take one more -2/-2 and live
        const safe = g.hp(unit) - unit.damage > 2 && g.power(unit) > 2
        if (!g.may(self.controller, 'The Great Progenitor: give it a Weakness token, then create a Beast token for each Weakness token on it?', { ai: safe, source: self.def.id })) return
        g.giveToken(self.id, 'Weakness')
        const still = g.unit(self.id)
        const n = still ? still.upgrades.filter((x) => g.def(x).name === 'Weakness').length : 0
        for (let i = 0; i < n; i++) g.createToken(self.controller, 'Beast')
      },
    },
  },
  {
    card: 'swu-HMW-068',
    name: "Imperial Commandos",
    text: "[When Played:] You may defeat a non-leader unit with 4 or less power.",
    front: {
      whenPlayed: (g, self) => {
        const ids = all(g, (u) => !g.isLeader(u) && g.power(u) <= 4)
        if (!ids.length) return
        const dearest = enemy(g, self).filter((id) => ids.includes(id)).sort((a, b) => g.cost(g.unit(b)!) - g.cost(g.unit(a)!))[0]
        const pick = g.chooseOne(self.controller, 'Imperial Commandos: you may defeat a non-leader unit with 4 or less power', ids, { optional: true, ai: dearest ?? 'none', source: self.def.id })
        if (pick) g.defeat(pick, self)
      },
    },
  },
  {
    card: 'swu-HMW-069',
    name: "Imperial Venator",
    text: "[Sentinel]\n[Grit]",
    front: {},
  },
  {
    card: 'swu-HMW-070',
    name: "Dark Sanctum",
    text: "[Fortify]\nAttached base gains: \"[When the regroup phase starts:] Draw a card and deal 2 damage to this base.\"",
    front: {
      regroupStart: (g, self) => {
        g.draw(self.controller, 1)
        g.damage(baseOf(self.controller), 2, self)
      },
    },
  },
  {
    card: 'swu-HMW-071',
    name: "Ravage",
    text: "Distribute up to 3 Weakness tokens among any number of units.",
    front: {
      play: (g, self) => {
        for (let n = 0; n < 3; n++) {
          const ids = all(g)
          if (!ids.length) return
          const pick = g.chooseOne(self.controller, `Ravage: you may give a Weakness token to a unit (${n + 1} of 3)`, ids, { optional: true, ai: 'harm', source: self.def.id })
          if (!pick) return
          g.giveToken(pick, 'Weakness')
        }
      },
    },
  },
  {
    card: 'swu-HMW-072',
    name: "Grand Army Marine",
    text: "[When Played:] Give a Shield token to a friendly [{Gungan}] unit.",
    front: {
      whenPlayed: (g, self) => {
        const ids = friendly(g, self, (u) => g.hasTrait(u, 'Gungan'))
        if (!ids.length) return
        const pick = g.chooseOne(self.controller, 'Grand Army Marine: give a Shield token to a friendly Gungan unit', ids, { ai: 'help', firm: true, source: self.def.id })
        if (pick) g.giveToken(pick, 'Shield')
      },
    },
  },
  // --- Homeworlds, Block B (the user, 2026-12-06): 001-047 ---
  {
    card: 'swu-HMW-001',
    name: "Asajj Ventress",
    subtitle: "No Time For Regret",
    text: "[Action [Arrow]] : Attack with a unit. For this attack, replace any [Raid] it has or gains with [Restore], or vice versa.",
    backText: "[Restore 2]\n[Action:] Attack with a unit. For this attack, replace any [Raid] it has or gains with [Restore], or vice versa.",
    front: { actions: [{ ...asajjSwap('Asajj Ventress'), exhaust: true }] },
    back: { actions: [asajjSwap('Asajj Ventress')] },
  },
  {
    card: 'swu-HMW-002',
    name: "Maz Kanata",
    subtitle: "Eclectic Pirate Queen",
    text: "[Action [Arrow]:] Play a [{Fringe}] or [{Underworld}] unit from your hand. If costs [1] less. Give a Weakness token to it.",
    backText: "[Hidden]\n[Action:] Play a [{Fringe}] or [{Underworld}] unit form your hand. It costs [1] less. Give a Weakness token to it.",
    front: { actions: [{ ...mazPlay, exhaust: true }] },
    back: { actions: [mazPlay] },
  },
  {
    card: 'swu-HMW-004',
    name: "Grand Moff Tarkin",
    subtitle: "Tyrant of the Outer Rim",
    text: "Ignore the aspect penalties on upgrades with [Fortify] you play.",
    backText: "Ignore the aspect penalties on upgrades with [Fortify] you play.\n[When the regroup phase starts:] You may defeat a base with 10 or less remaining HP.",
    front: { costsLess: tarkinFortify },
    back: {
      costsLess: tarkinFortify,
      regroupStart: (g, self) => {
        const p = self.controller
        const left = (q: PlayerId) => g.def(g.player(q).base).hp - g.player(q).base.damage
        const bases = ([g.other(p), p] as PlayerId[]).filter((q) => left(q) <= 10)
        if (!bases.length) return
        const pick = g.chooseOne(p, 'Grand Moff Tarkin: you may defeat a base with 10 or less remaining HP', bases.map(baseOf), { optional: true, ai: bases.includes(g.other(p)) ? baseOf(g.other(p)) : 'none', source: self.def.id })
        if (pick) g.defeatBase(pick === baseOf(0) ? 0 : 1)
      },
    },
  },
  {
    card: 'swu-HMW-005',
    name: "Jar Jar Binks",
    subtitle: "Bombad General",
    text: "[Action [[1], Arrow]:] If you gave a token upgrade to a unit this phase, deal 1 damage to a unit and heal 1 damage from a base.",
    backText: "[Shielded]\n[On Attack:] If you gave a token upgrade to a unit this phase, you may deal 1 damage to a unit and heal 1 damage from a base.",
    front: {
      actions: [
        {
          label: 'after a token upgrade: 1 damage to a unit, heal 1 from a base',
          resources: 1,
          exhaust: true,
          can: (g, self) => gaveToken(g, self.controller) && g.units().length > 0,
          run: (g, self) => jarJarHit(g, self),
        },
      ],
    },
    back: {
      onAttack: (g, self) => {
        if (!gaveToken(g, self.controller)) return
        if (!g.may(self.controller, 'Jar Jar Binks: deal 1 damage to a unit and heal 1 damage from a base?', { ai: true, source: self.def.id })) return
        jarJarHit(g, self)
      },
    },
  },
  {
    card: 'swu-HMW-006',
    name: "Omega",
    subtitle: "Close Your Eyes and Focus",
    text: "[Action [[1], Arrow]:] Attack with a [Heroism] unit. It gains [Grit] for this attack.",
    backText: "Other friendly [Heroism] units gains [Grit].",
    front: {
      actions: [
        {
          label: 'attack with a Heroism unit; it gains Grit',
          resources: 1,
          exhaust: true,
          can: (g, self) => friendly(g, self, (u) => heroic(g, u) && g.canAttack(u.id)).length > 0,
          run: (g, self) => {
            const pick = g.chooseOne(self.controller, 'Omega: attack with a Heroism unit; it gains Grit', friendly(g, self, (u) => heroic(g, u) && g.canAttack(u.id)), { ai: 'help', source: self.def.id })
            if (!pick) return
            g.grant(pick, { grit: true }, 'attack')
            g.attackWith(pick)
          },
        },
      ],
    },
    back: { gives: (g, self, unit) => (unit.id !== self.id && g.controller(unit) === self.controller && heroic(g, unit) ? { keywords: { grit: true } } : undefined) },
  },
  {
    card: 'swu-HMW-007',
    name: "Darth Vader",
    subtitle: "Might of the Empire",
    text: "Friendly units that cost 3 or more gain [Raid 1].",
    backText: "[Raid 1]\nOther friendly units that cost 3 or more gain [Raid 1].",
    front: { gives: (g, self, unit) => (g.controller(unit) === self.controller && g.cost(unit) >= 3 ? { keywords: { raid: 1 } } : undefined) },
    back: { gives: (g, self, unit) => (unit.id !== self.id && g.controller(unit) === self.controller && g.cost(unit) >= 3 ? { keywords: { raid: 1 } } : undefined) },
  },
  {
    card: 'swu-HMW-008',
    name: "General Grievous",
    subtitle: "Separatist Warlord",
    text: "[Action [Arrow]:] Play 2 units from your hand.",
    backText: "While you control more units than an opponent, this unit gets +3/+0.",
    front: {
      actions: [
        {
          label: 'play 2 units from your hand',
          exhaust: true,
          can: (g, self) => unitsToPlay(g, self.controller).length > 0,
          run: (g, self) => {
            const p = self.controller
            for (let n = 0; n < 2; n++) {
              const ids = unitsToPlay(g, p)
              if (!ids.length) return
              const pick = g.chooseOne(p, `General Grievous: play a unit from your hand (${n + 1} of 2)`, ids, { optional: n > 0, ai: 'best', source: self.def.id })
              if (!pick) return
              g.playCard(p, pick)
            }
          },
        },
      ],
    },
    back: {
      gives: (g, self, unit) => (unit.id === self.id && friendly(g, self).length > enemy(g, self).length ? { power: 3 } : undefined),
    },
  },
  {
    card: 'swu-HMW-009',
    name: "Chewbacca",
    subtitle: "Relentless Rebel",
    text: "[Action [[2], Arrow]:] Attack with a unit, even if it's exhausted. It can't attack bases for this attack.",
    backText: "[Action:] Attack with a unit, even if it's exhausted. It can't attack bases for this attack. Use this ability only once each round.",
    front: { actions: [{ ...chewieAttack, resources: 2, exhaust: true }] },
    back: { actions: [{ ...chewieAttack, can: (g, self) => !g.used(self) && chewieAttack.can!(g, self), run: (g, self) => (g.use(self), chewieAttack.run(g, self)) }] },
  },
  {
    card: 'swu-HMW-010',
    name: "Tarfful",
    subtitle: "Fighting from the Shadowlands",
    text: "[Action [[2], Arrow, discard a card from your hand]:] Create a Beast token.",
    backText: "[Sentinel]\n[On Attack:] You may pay [1]. If you do, create a Beast token.",
    front: {
      actions: [
        {
          label: 'discard a card: create a Beast token',
          resources: 2,
          exhaust: true,
          can: (g, self) => g.player(self.controller).hand.length > 0,
          run: (g, self) => {
            const p = self.controller
            const card = g.chooseOne(p, 'Tarfful: discard a card from your hand', g.player(p).hand.map((c) => c.id), { ai: 'discard', firm: true, source: self.def.id })
            if (!card) return
            g.discard(p, card)
            g.createToken(p, 'Beast')
          },
        },
      ],
    },
    back: {
      onAttack: (g, self) => {
        const p = self.controller
        if (!g.canPay(p, 1) || !g.may(p, 'Tarfful: pay 1 to create a Beast token?', { yes: 'Pay 1', no: 'Skip', ai: true, source: self.def.id })) return
        if (g.pay(p, 1)) g.createToken(p, 'Beast')
      },
    },
  },
  {
    card: 'swu-HMW-012',
    name: "Poggle the Lesser",
    subtitle: "Let the Executions Begin",
    text: "[Action [[1], Arrow]:] Ready a friendly [{Creature}] unit and deal 1 damage to it.",
    backText: "[When Deployed:] Create a Beast token.\n[On Attack:] You may ready a friendly [{Creature}] unit and deal 1 damage to it.",
    front: {
      actions: [
        {
          label: 'ready a friendly Creature unit, 1 damage to it',
          resources: 1,
          exhaust: true,
          can: (g, self) => poggleTargets(g, self).length > 0,
          run: (g, self) => poggleReady(g, self, false),
        },
      ],
    },
    back: {
      whenDeployed: (g, self) => g.createToken(self.controller, 'Beast'),
      onAttack: (g, self) => poggleReady(g, self, true),
    },
  },
  {
    card: 'swu-HMW-013',
    name: "Cham Syndulla",
    subtitle: "Hammer of Ryloth",
    text: "[When non-combat damage is dealt to a friendly unit or base:] You may exhaust this leader. If you do, deal 1 damage to an enemy unit or base.",
    backText: "[When non-combat damage is dealt to a friendly unit or base:] You may deal 1 damage to an enemy unit or base.",
    front: {
      whenFriendlyNonCombat: (g, self) => {
        const p = self.controller
        if (!g.leaderReady(p)) return
        if (!g.may(p, 'Cham Syndulla: exhaust him to deal 1 damage to an enemy unit or base?', { ai: true, source: self.def.id })) return
        g.exhaustLeader(p)
        chamHit(g, self)
      },
    },
    back: {
      whenFriendlyNonCombat: (g, self) => chamHit(g, self, true),
    },
  },
  {
    card: 'swu-HMW-015',
    name: "Bossk",
    subtitle: "Cruel Hunter",
    text: "[Action [Arrow]:] Heal 1 damage from a damaged enemy unit and give a Weakness token to it.",
    backText: "[On Attack:] You may deal 2 damage to a unit with a token upgrade on it.",
    front: {
      actions: [
        {
          label: 'heal 1 from a damaged enemy unit, Weakness token to it',
          exhaust: true,
          can: (g, self) => enemy(g, self, (u) => u.damage > 0).length > 0,
          run: (g, self) => {
            const ids = enemy(g, self, (u) => u.damage > 0)
            const pick = g.chooseOne(self.controller, 'Bossk: heal 1 damage from a damaged enemy unit and give it a Weakness token', ids, { ai: 'harm', source: self.def.id })
            if (!pick) return
            g.heal(pick, 1, self)
            g.giveToken(pick, 'Weakness')
          },
        },
      ],
    },
    back: {
      onAttack: (g, self) => {
        const ids = all(g, (u) => u.upgrades.some((x) => !!g.def(x).token))
        if (!ids.length) return
        const pick = g.chooseOne(self.controller, 'Bossk: you may deal 2 damage to a unit with a token upgrade on it', ids, { optional: true, ai: bestHit(g, self, ids, 2) ?? 'none', source: self.def.id })
        if (pick) g.damage(pick, 2, self)
      },
    },
  },
  {
    card: 'swu-HMW-016',
    name: "Maul",
    subtitle: "Old Master",
    text: "[Action [Arrow]] : Play a unit from your hand. It costs [1] less. Then, defeat it.",
    backText: "[Shielded]\n[When Deployed:] You may play a unit that was defeated this phase from your discard pile. It costs [5] less.",
    front: {
      actions: [
        {
          label: 'play a unit for 1 less, then defeat it',
          exhaust: true,
          can: (g, self) => unitsToPlay(g, self.controller, 1).length > 0,
          run: (g, self) => {
            const p = self.controller
            const ids = unitsToPlay(g, p, 1)
            // The AI: a unit whose When Played or When Defeated is the point of it
            const wanted = ids.find((id) => {
              const front = abilitiesOf(g.def(g.card(id)!), 'front')
              return !!(front.whenPlayed || front.whenDefeated)
            })
            const pick = g.chooseOne(p, 'Maul: play a unit from your hand for 1 less; then it is defeated', ids, { ai: wanted ?? 'cheap', source: self.def.id })
            if (!pick) return
            g.playCard(p, pick, { discount: 1 })
            if (g.unit(pick)) g.defeat(pick, self)
          },
        },
      ],
    },
    back: {
      whenDeployed: (g, self) => {
        const p = self.controller
        const ids = g.player(p).discard.filter((c) => g.def(c).type === 'unit' && g.defeatedThisPhase(c.id) && g.canPlay(p, c.id, { discount: 5 })).map((c) => c.id)
        if (!ids.length) return
        const pick = g.chooseOne(p, 'Maul: you may play a unit defeated this phase from your discard pile for 5 less', ids, { optional: true, ai: 'best', source: self.def.id })
        if (pick) g.playCard(p, pick, { discount: 5 })
      },
    },
  },
  {
    card: 'swu-HMW-017',
    name: "Osha",
    subtitle: "Haunted By Her Past",
    text: "[Action [Arrow]:] If a friendly [Heroism] unit was defeated this phase, play a [Villainy] unit from your resources, ignoring its [Villainy] aspect penalties. If you do so, you may resource a card from your hand.",
    backText: "[Saboteur]\n[Action:] Play a [Villainy] unit from your resources, ignoring its [Villainy] aspect penalties. If you do, you may resource a card from your hand.",
    front: {
      actions: [
        {
          label: 'play a Villainy unit from your resources',
          exhaust: true,
          can: (g, self) => heroDefeated(g, self.controller) && oshaUnits(g, self.controller).length > 0,
          run: (g, self) => oshaPlay(g, self),
        },
      ],
    },
    back: { actions: [{ label: 'play a Villainy unit from your resources', can: (g, self) => oshaUnits(g, self.controller).length > 0, run: (g, self) => oshaPlay(g, self) }] },
  },
  {
    card: 'swu-HMW-018',
    name: "The Warrior",
    subtitle: "Deft Duelist",
    text: "[Action [[1], Arrow]:] Play a unit with 3 or less power from your hand and give it [Ambush] for this phase.",
    backText: "[Ambush]\n[Raid 1]",
    front: {
      actions: [
        {
          label: 'play a unit with 3 or less power; it gains Ambush',
          resources: 1,
          exhaust: true,
          can: (g, self) => warriorUnits(g, self.controller, 1).length > 0,
          run: (g, self) => {
            const p = self.controller
            const pick = g.chooseOne(p, 'The Warrior: play a unit with 3 or less power from your hand; it gains Ambush for this phase', warriorUnits(g, p, 1), { ai: 'best', source: self.def.id })
            if (!pick) return
            g.grantNextUnit(p, { ambush: true })
            g.playCard(p, pick)
          },
        },
      ],
    },
  },
  {
    card: 'swu-HMW-037',
    name: "Bacta Tank",
    text: "[Fortify]\n[When Played:] Heal up to 3 damage from a non-[{Vehicle}] unit.\n[Action [defeat this upgrade]:] Put a non-[{Vehicle}] unit from your discard pile on top of your deck.",
    front: {
      whenPlayed: (g, self) => {
        const ids = all(g, (u) => u.damage > 0 && !g.hasTrait(u, 'Vehicle'))
        if (!ids.length) return
        const mine = friendly(g, self, (u) => u.damage > 0 && !g.hasTrait(u, 'Vehicle')).sort((a, b) => g.unit(b)!.damage - g.unit(a)!.damage)[0]
        const pick = g.chooseOne(self.controller, 'Bacta Tank: heal up to 3 damage from a non-Vehicle unit', ids, { optional: true, ai: mine ?? 'none', source: self.def.id })
        if (pick) g.heal(pick, 3, self)
      },
      actions: [
        {
          label: 'defeat it: a unit from your discard pile on top of your deck',
          can: (g, self) => bactaUnits(g, self.controller).length > 0,
          run: (g, self) => {
            const p = self.controller
            const ids = bactaUnits(g, p)
            const best = [...ids].sort((a, b) => g.def(g.card(b)!).cost - g.def(g.card(a)!).cost)[0]
            const pick = g.chooseOne(p, 'Bacta Tank: put a non-Vehicle unit from your discard pile on top of your deck', ids, { ai: best, firm: true, source: self.def.id })
            if (!pick) return
            g.defeatUpgrade(self.id)
            const pl = g.player(p)
            const card = pl.discard.find((c) => c.id === pick)!
            pl.discard = pl.discard.filter((c) => c !== card)
            pl.deck.unshift(card)
            g.log(`${pl.name} puts ${g.def(card).name} on top of their deck`, p)
          },
        },
      ],
    },
  },
  {
    card: 'swu-HMW-039',
    name: "Mother Talzin",
    subtitle: "Pledged to the Sisterhood",
    text: "[Raid 1]\nEach other friendly unit gains [Restore 1].",
    front: { gives: (g, self, unit) => (unit.id !== self.id && g.controller(unit) === self.controller ? { keywords: { restore: 1 } } : undefined) },
  },
  {
    card: 'swu-HMW-040',
    name: "Talzin's Shuttle",
    subtitle: "Mysterious Arrival",
    text: "[Raid 1]\n[When Played:] If an opponent played 2 or more cards this phase, you may give 2 Weakness tokens to a unit.",
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const note = g.state.thisPhase
        if (!note || note.phase !== g.state.phaseCount || note.played[g.other(p)] < 2) return
        const ids = all(g)
        const pick = g.chooseOne(p, "Talzin's Shuttle: you may give 2 Weakness tokens to a unit", ids, { optional: true, ai: 'harm', source: self.def.id })
        if (pick) g.giveToken(pick, 'Weakness', 2)
      },
    },
  },
  {
    card: 'swu-HMW-041',
    name: "Keeper of Skara Nal",
    subtitle: "Awoken",
    text: "[Restore 2]\n[On Attack:] You may discard 2 cards named Keeper of Skara Nal from your hand. If you do, this unit gets +15/+0 and gains [Overwhelm] for this attack.",
    front: {
      onAttack: (g, self) => {
        const p = self.controller
        const named = g.player(p).hand.filter((c) => g.def(c).name === 'Keeper of Skara Nal').map((c) => c.id)
        if (named.length < 2) return
        if (!g.may(p, 'Keeper of Skara Nal: discard 2 cards named Keeper of Skara Nal for +15/+0 and Overwhelm?', { ai: true, source: self.def.id })) return
        for (const id of named.slice(0, 2)) g.discard(p, id)
        g.buff(self.id, 15, 0, 'attack')
        g.grant(self.id, { overwhelm: true }, 'attack')
      },
    },
  },
  {
    card: 'swu-HMW-047',
    name: "Eravana",
    subtitle: "Hauling Rathtars",
    text: "[On Attack:] Create a Beast token and ready it.",
    front: { onAttack: (g, self) => g.createToken(self.controller, 'Beast', { ready: true }) },
  },
  // Wicket, Melbourne Sector Qualifier 2nd (the user, 2026-12-06)
  {
    card: 'swu-LAW-024',
    name: 'Imperial Command Complex',
    text: '[Epic Action:] Play a card from your hand, ignoring 1 of its [Vigilance], [Command], [Aggression], or [Cunning] aspect penalties.',
    front: ignoreOnePenalty('Imperial Command Complex'),
  },
  {
    card: 'swu-LAW-037',
    name: 'Han Solo',
    subtitle: 'Hibernation Sick',
    text: '[Shielded]\n[On Attack:] Give an Experience token to this unit.',
    front: {
      onAttack: (g, self) => g.giveToken(self.id, 'Experience'),
    },
  },
  {
    card: 'swu-HMW-129',
    name: 'Child of Dathomir',
    text: 'While you control 3 or more units, this unit gets +2/+0',
    front: {
      gives: (g, self, unit) => (unit.id === self.id && friendly(g, self).length >= 3 ? { power: 2 } : undefined),
    },
  },
  {
    card: 'swu-ASH-124',
    name: 'Protectorate Fighter',
    text: '[When Played:] If you control a [{Unique}] unit, create a Mandalorian token.',
    front: {
      whenPlayed: (g, self) => {
        if (friendly(g, self, (u) => !!g.def(u).unique).length) g.createToken(self.controller, 'Mandalorian')
      },
    },
  },
  {
    card: 'swu-SEC-127',
    name: 'Charged with Corruption',
    text: 'You may disclose [Command][Command]. If you do, a friendly unit captures an enemy non-leader unit.',
    front: {
      play: (g, self) => {
        const p = self.controller
        const captors = friendly(g, self)
        const targets = enemy(g, self, (u) => !g.isLeader(u))
        if (!captors.length || !targets.length || !disclose(g, self, ['Command', 'Command'])) return
        const target = g.chooseOne(p, 'Charged with Corruption: choose an enemy non-leader unit to capture', targets, { ai: 'harm', firm: true, source: self.def.id })
        if (!target) return
        // The captor keeps the captive until it is defeated (the captive is then rescued): the AI
        // gives it to the toughest, its HP left and a Shield token counted, the leader unit last
        // as it attacks most (a 1/1 Han Solo lost Obi-Wan Kenobi back next turn, the user's
        // Melbourne Wicket games, 2026-12-06)
        const toughness = (id: string) => {
          const u = g.unit(id)!
          return g.hp(u) - u.damage + 3 * u.upgrades.filter((x) => g.def(x).name === 'Shield').length - (g.isLeader(u) ? 2 : 0)
        }
        const sturdiest = [...captors].sort((a, b) => toughness(b) - toughness(a))[0]
        const captor = g.chooseOne(p, 'Charged with Corruption: choose a friendly unit to capture it', captors, { ai: (env.AI_OFF ?? '').split(',').includes('captor') ? 'best' : sturdiest, firm: true, source: self.def.id })
        if (captor) g.capture(captor, target)
      },
    },
  },
  {
    card: 'swu-LAW-028',
    name: 'Canto Bight',
    text: '[Epic Action:] Play a card from your hand, ignoring 1 of its [Vigilance], [Command], [Aggression], or [Cunning] aspect penalties.',
    front: ignoreOnePenalty('Canto Bight'),
  },
  {
    card: 'swu-JTL-237',
    name: 'TIE Bomber',
    text: '[On Attack:] Deal 3 indirect damage to the defending player.',
    front: {
      onAttack: (g, self) => g.indirect(g.other(self.controller), 3, self),
    },
  },
  {
    card: 'swu-JTL-183',
    name: 'Zygerrian Starhopper',
    text: '[When Defeated:] Deal 2 indirect damage to a player.',
    front: {
      whenDefeated: (g, self) => {
        const p = self.controller
        const who = g.option(p, 'Zygerrian Starhopper: deal 2 indirect damage to a player', [g.player(g.other(p)).name, g.player(p).name], { ai: 0, source: self.def.id })
        g.indirect(who === 0 ? g.other(p) : p, 2, self)
      },
    },
  },
  {
    card: 'swu-JTL-217',
    name: 'Death Space Skirmisher',
    text: '[When Played:] If you control another space unit, you may exhaust a unit.',
    front: {
      whenPlayed: (g, self) => {
        if (!friendly(g, self, (u) => u.arena === 'space' && u.id !== self.id).length) return
        // The AI: the enemy ready unit with the most power, so it can't attack this phase
        const ready = enemy(g, self, (u) => !u.exhausted).sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))
        const pick = g.chooseOne(self.controller, 'Death Space Skirmisher: you may exhaust a unit', all(g), { optional: true, ai: ready[0] ?? null, source: self.def.id })
        if (pick) g.exhaust(pick)
      },
    },
  },
  {
    card: 'swu-SEC-215',
    name: "Emissary's Sheathipede",
    text: '[When Defeated:] Each opponent may ready a resource.',
    front: {
      whenDefeated: (g, self) => {
        // Never worse for them: it is readied
        const foe = g.other(self.controller)
        const r = g.player(foe).resources.find((x) => x.exhausted)
        if (!r) return
        r.exhausted = false
        g.log(`${g.player(foe).name} readies a resource`, foe)
      },
    },
  },
  {
    card: 'swu-JTL-182',
    name: 'Rampart',
    subtitle: 'Enjoy the Exit',
    text: "This unit doesn't ready during the regroup phase unless its power is 4 or more.",
    front: { regroupReadyPower: 4 },
  },
  // --- Veiled Icons Mace (swudb.com/deck/bzfAdNnzUAHd) ---
  {
    card: 'swu-IC27-004',
    name: 'Mace Windu',
    subtitle: 'Here With Backup',
    text: '[Action [[1], Arrow]:] Attack with a unit. It gains [Restore 2] for this attack.',
    backText: '[Restore 2]\n[When Deployed:] Resource the top card of your deck.',
    front: {
      actions: [
        {
          label: 'attack with a unit, Restore 2',
          resources: 1,
          exhaust: true,
          can: (g, self) => friendly(g, self, (u) => g.canAttack(u.id)).length > 0,
          run: (g, self) => {
            const pick = g.chooseOne(self.controller, 'Mace Windu: attack with a unit; it gains Restore 2', friendly(g, self, (u) => g.canAttack(u.id)), { ai: 'help', source: self.def.id })
            if (!pick) return
            g.grant(pick, { restore: 2 }, 'attack')
            g.attackWith(pick)
          },
        },
      ],
    },
    back: {
      whenDeployed: (g, self) => g.resourceFromDeck(self.controller),
    },
  },
  {
    card: 'swu-LAW-039',
    name: 'Latts Razzi',
    subtitle: 'Deadly Whipmaster',
    text: '[When Played:] Give a Shield token or an Experience token to this unit. Then, she deals damage equal to her power to an enemy ground unit.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        // The AI takes Experience: one more damage now and later
        const pick = g.option(p, 'Latts Razzi: give this unit', ['an Experience token', 'a Shield token'], { ai: 0, source: self.def.id })
        g.giveToken(self.id, pick === 0 ? 'Experience' : 'Shield')
        const me = g.unit(self.id)
        if (!me) return
        const target = g.chooseOne(p, `Latts Razzi: deal ${g.power(me)} damage to an enemy ground unit`, enemy(g, self, (u) => u.arena === 'ground'), { ai: 'harm', source: self.def.id })
        if (target) g.damage(target, g.power(me), self)
      },
    },
  },
  {
    card: 'swu-LOF-100',
    name: 'Kelleran Beq',
    subtitle: 'The Sabered Hand',
    text: '[When Played:] Search the top 7 cards of your deck for a unit, reveal it, and play it. It costs [3] less.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const top = g.top(p, 7)
        const units = top.filter((c) => g.def(c).type === 'unit' && g.canPlay(p, c.id, { discount: 3 })).map((c) => c.id)
        // The AI: the 4-drop that hits as it lands, paid for with the 8th resource (Dino's deck
        // tech, the user, 2026-12-01: "bringing out 4 drops its first turn instead of a 3 drop";
        // the best plays are Krrsantan's damage, Sabine Wren's, or Mon Mothma letting Kelleran
        // attack a unit for 7 with Overwhelm). It took Captain Typho, Obi-Wan Kenobi or Blue
        // Leader over them 37 times in 130. Each unit is worth its cost, and what it does now:
        // Krrsantan the dearest enemy ground unit his damage defeats, Mon Mothma the dearest one
        // Kelleran's attack defeats (a leader counts more), Sabine Wren a little (her damage is
        // random); with nothing for them to hit, only their cost. In danger of dying (the enemy
        // units' power reaches the base's HP left), a Sentinel comes first, Captain Typho (the user,
        // 2026-12-01: "a good pick if you need a sentinel", otherwise the ping or kill)
        const d = (id: string) => g.def(g.card(id)!)
        const foesGround = enemy(g, self, (u) => u.arena === 'ground')
        const worthOf = (id: string) => g.cost(g.unit(id)!) + (g.isLeader(g.unit(id)!) ? 4 : 0)
        // The dearest enemy ground unit a hit of that much defeats (no Shield token), if any
        const dearestKill = (amount: number) =>
          foesGround.filter((u) => g.tokens(u, 'Shield') === 0 && left(g, u) <= amount).sort((a, b) => worthOf(b) - worthOf(a))[0]
        const killOf = (id: string) => {
          const text = d(id).text ?? ''
          if (/resources you control minus 3/.test(text)) return { kill: dearestKill(g.player(p).resources.length - 3), hits: true }
          if (/You may attack with another unit, even if it's exhausted/.test(text) && g.unit(self.id)) return { kill: dearestKill(g.power(g.unit(self.id)!)), hits: true }
          if (/Discard 2 cards from a deck. You may deal damage to a unit equal to the difference/i.test(text)) return { kill: undefined, hits: false, random: enemy(g, self).length > 0 }
          return { kill: undefined, hits: false }
        }
        const myBase = g.player(p).base
        const baseLeft = g.def(myBase).hp - myBase.damage
        const threat = enemy(g, self).reduce((sum, id) => sum + g.power(g.unit(id)!), 0)
        const SAVES = 8
        const punch = (id: string) => {
          const k = killOf(id) as { kill?: string; hits: boolean; random?: boolean }
          const kill = k.kill ? 2 + worthOf(k.kill) : k.hits && foesGround.length ? 1 : k.random ? 2 : 0
          // In danger of dying: a Sentinel saves the base; so does a kill that brings their power
          // below what the base has left
          const saves = threat >= baseLeft && (d(id).keywords.sentinel || (k.kill && threat - g.power(g.unit(k.kill)!) < baseLeft)) ? SAVES : 0
          return kill + saves
        }
        const scored = units.map((id) => ({ id, punch: punch(id), worth: d(id).cost + punch(id) })).sort((x, y) => y.worth - x.worth)
        const hint = scored[0]
        const pick = g.chooseOne(p, 'Kelleran Beq: a unit from the top 7 cards of your deck to play for 3 less', units, {
          ai: hint?.id ?? 'best',
          firm: !!hint?.punch,
          source: self.def.id,
          seen: top.map((c) => c.id),
        })
        if (pick) {
          g.reveal(p, [pick], self)
          g.playCard(p, pick, { discount: 3 })
        } else g.log('Kelleran Beq finds no unit to play', p)
        g.shuffleToBottom(p, top.filter((c) => c.id !== pick && g.player(p).deck.some((d) => d.id === c.id)).map((c) => c.id))
      },
    },
  },
  {
    card: 'swu-IC27-079',
    name: 'Qui-Gon Jinn',
    subtitle: 'Unwavering Belief',
    text: '[Sentinel]\n[When Played:] Give another friendly unit +2/+2 for this phase.',
    front: {
      whenPlayed: (g, self) => {
        const pick = g.chooseOne(self.controller, 'Qui-Gon Jinn: another friendly unit gets +2/+2 for this phase', friendly(g, self, (u) => u.id !== self.id), { ai: 'help', source: self.def.id })
        if (pick) g.buff(pick, 2, 2, 'phase')
      },
    },
  },
  {
    card: 'swu-IC27-039',
    name: 'Ahsoka Tano',
    subtitle: 'Not on My Death Watch',
    text: '[When Played:] You may defeat a unit that costs 3 or less.',
    front: {
      whenPlayed: (g, self) => {
        const ids = all(g, (u) => !g.isLeader(u) && g.cost(u) <= 3)
        const pick = g.chooseOne(self.controller, 'Ahsoka Tano: you may defeat a unit that costs 3 or less', ids, { optional: true, ai: 'harm', source: self.def.id })
        if (pick) g.defeat(pick, self)
      },
    },
  },
  {
    card: 'swu-SEC-051',
    name: 'Bo-Katan Kryze',
    subtitle: 'Alone',
    text: '[When Played:] Give each enemy unit -3/-3 for this phase.\n[When an enemy unit is defeated:] Give an Experience token to a friendly unit.',
    front: {
      whenPlayed: (g, self) => {
        for (const id of enemy(g, self)) g.buff(id, -3, -3, 'phase')
        g.log('Bo-Katan Kryze: each enemy unit gets -3/-3 for this phase', self.controller)
      },
      // Triggered while in play, or defeated at the same time (7.6.4): it resolves all the same
      whenEnemyDefeated: (g, self) => {
        const pick = g.chooseOne(self.controller, 'Bo-Katan Kryze: give an Experience token to a friendly unit', friendly(g, self), { ai: 'help', source: self.def.id })
        if (pick) g.giveToken(pick, 'Experience')
      },
    },
  },
  {
    card: 'swu-HMW-038',
    name: 'Bestial Bond',
    text: '[When Played:] If attached unit is a [{Creature}] or a [{Force}] unit, create a Beast token.',
    front: {
      whenPlayed: (g, self) => {
        // An upgrade's When Played names its unit as other
        const unit = self.other ? g.unit(self.other) : undefined
        if (unit && (g.hasTrait(unit, 'Creature') || g.hasTrait(unit, 'Force'))) g.createToken(self.controller, 'Beast')
      },
    },
  },
  {
    card: 'swu-HMW-035',
    name: 'Hunter',
    subtitle: 'Everyone Get to Cover!',
    text: "[When Played:] Choose two. You may choose the same option more than once:\n• Give a Shield token to a unit.\n• Attack with a unit, even if it's exhausted. It can't attack bases for this attack.",
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        for (let i = 0; i < 2; i++) {
          const attackers = friendly(g, self, (u) => g.canAttack(u.id, { exhausted: true, noBases: true }))
          // The AI attacks when an attack is there (a unit to hit), shields otherwise
          const pick = g.option(p, `Hunter: choose ${i ? 'the second' : 'one'}`, ['Give a Shield token to a unit', 'Attack with a unit, even if exhausted (not bases)'], { ai: attackers.length ? 1 : 0, source: self.def.id })
          if (pick === 0) {
            const unit = g.chooseOne(p, 'Hunter: give a Shield token to a unit', all(g), { ai: 'help', source: self.def.id })
            if (unit) g.giveToken(unit, 'Shield')
          } else {
            const unit = g.chooseOne(p, 'Hunter: attack with a unit, even if exhausted; not a base', attackers, { ai: 'help', source: self.def.id })
            if (unit) g.attackWith(unit, { exhausted: true, noBases: true })
          }
        }
      },
    },
  },
  {
    card: 'swu-SEC-098',
    name: 'Captain Typho',
    subtitle: 'All Necessary Precautions',
    text: '[Sentinel]\n[When this unit is attacked:] You may disclose [Command][Heroism]. If you do, heal 1 damage from your base.',
    front: {
      whenDefending: (g, self) => {
        if (g.player(self.controller).base.damage > 0 && disclose(g, self, ['Command', 'Heroism'])) g.heal(baseOf(self.controller), 1, self)
      },
    },
  },
  {
    card: 'swu-IC27-081',
    name: 'Mace Windu',
    subtitle: 'Dropping By',
    text: '[Ambush]\n[On Attack:] Give an Experience token to this unit.',
    front: {
      onAttack: (g, self) => g.giveToken(self.id, 'Experience'),
    },
  },
  {
    card: 'swu-ASH-056',
    name: 'Huyang',
    subtitle: 'Your Aptitude Falls Short',
    text: '[On Attack:] You may give an upgraded unit -4/-0 for this phase.',
    front: {
      onAttack: (g, self) => {
        const pick = g.chooseOne(self.controller, 'Huyang: you may give an upgraded unit -4/-0 for this phase', all(g, (u) => u.upgrades.length > 0), { optional: true, ai: 'harm', source: self.def.id })
        if (pick) g.buff(pick, -4, 0, 'phase')
      },
    },
  },
  {
    card: 'swu-HMW-151',
    name: 'Overgrowth',
    text: 'If you control a [{Kashyyyk}] base, a friendly unit deals damage equal to its power to an enemy unit.\nResource this card.',
    front: {
      toResources: true,
      play: (g, self) => {
        const p = self.controller
        if (!g.def(g.player(p).base).traits.includes('Kashyyyk')) return
        const from = g.chooseOne(p, 'Overgrowth: a friendly unit deals damage equal to its power', friendly(g, self, (u) => g.power(u) > 0), { ai: 'best', source: self.def.id })
        const unit = from ? g.unit(from) : undefined
        if (!unit) return
        const to = g.chooseOne(p, `Overgrowth: ${g.name(unit.id)} deals ${g.power(unit)} damage to an enemy unit`, enemy(g, self), { ai: 'harm', source: self.def.id })
        if (to) g.damage(to, g.power(unit), { id: unit.id, controller: p, def: g.def(unit) })
      },
    },
  },
  {
    card: 'swu-LOF-096',
    name: 'Obi-Wan Kenobi',
    subtitle: 'Protective Padawan',
    text: '[When you play a [{Force}] unit:] This unit gains [Sentinel] for this phase.',
    front: {
      // Himself too as he is played (an SWU card's "When you play" triggers on its own play)
      triggersIf: { whenYouPlay: (_g, self) => !!self.otherDef && self.otherDef.type === 'unit' && self.otherDef.traits.includes('Force') },
      whenYouPlay: (g, self) => {
        if (g.unit(self.id)) g.grant(self.id, { sentinel: true }, 'phase')
      },
    },
  },
  {
    card: 'swu-SEC-094',
    name: 'Mina Bonteri',
    subtitle: 'Stop This War',
    text: '[Restore 1]\n[When Defeated:] You may disclose [Command][Command][Heroism]. If you do, draw a card.',
    front: {
      whenDefeated: (g, self) => {
        if (disclose(g, self, ['Command', 'Command', 'Heroism'])) g.draw(self.controller, 1)
      },
    },
  },
  {
    card: 'swu-ASH-109',
    name: 'T-6 Shuttle 1974',
    subtitle: "With a Mentor's Dedication",
    text: '[Sentinel]\n[Action [Arrow]:] Give another unit +2/+2 for this phase. You may attack with that unit.',
    front: {
      actions: [
        {
          label: 'another unit +2/+2, then it may attack',
          exhaust: true,
          can: (g, self) => friendly(g, self, (u) => u.id !== self.id).length > 0,
          run: (g, self) => {
            const p = self.controller
            const pick = g.chooseOne(p, 'T-6 Shuttle 1974: another unit gets +2/+2 for this phase', all(g, (u) => u.id !== self.id), { ai: 'help', source: self.def.id })
            if (!pick) return
            g.buff(pick, 2, 2, 'phase')
            const unit = g.unit(pick)
            if (unit && g.controller(unit) === p && g.canAttack(pick) && g.may(p, `T-6 Shuttle 1974: attack with ${g.name(pick)}?`, { yes: 'Attack', no: 'Skip', source: self.def.id })) g.attackWith(pick)
          },
        },
      ],
    },
  },
  {
    card: 'swu-LAW-133',
    name: 'Lost and Forgotten',
    text: 'Defeat a non-leader unit. If you do, heal 3 damage from your base.',
    front: {
      play: (g, self) => {
        const pick = g.chooseOne(self.controller, 'Lost and Forgotten: defeat a non-leader unit', all(g, (u) => !g.isLeader(u)), { ai: 'harm', source: self.def.id })
        if (!pick) return
        g.defeat(pick, self)
        if (!g.unit(pick)) g.heal(baseOf(self.controller), 3, self)
      },
    },
  },
  {
    card: 'swu-LAW-041',
    name: 'Nothing Left to Fear',
    text: 'Choose a friendly unit and give it +2/+2 for this phase. Then, you may defeat a non-leader unit with power equal to or less than the chosen unit.',
    front: {
      play: (g, self) => {
        const p = self.controller
        const chosen = g.chooseOne(p, 'Nothing Left to Fear: a friendly unit gets +2/+2 for this phase', friendly(g, self), { ai: 'best', source: self.def.id })
        if (!chosen) return
        g.buff(chosen, 2, 2, 'phase')
        const unit = g.unit(chosen)
        if (!unit) return
        const power = g.power(unit)
        const pick = g.chooseOne(p, `Nothing Left to Fear: you may defeat a non-leader unit with ${power} or less power`, all(g, (u) => !g.isLeader(u) && g.power(u) <= power), { optional: true, ai: 'harm', source: self.def.id })
        if (pick) g.defeat(pick, self)
      },
    },
  },
  {
    card: 'swu-JTL-096',
    name: 'Blue Leader',
    subtitle: 'Scarif Air Support',
    text: '[Ambush]\n[When Played:] You may pay [2]. If you do, move this unit to the ground arena and give 2 Experience tokens to it.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        if (!g.canPay(p, 2)) return
        if (!g.may(p, 'Blue Leader: pay 2 to move this unit to the ground arena with 2 Experience tokens?', { yes: 'Pay 2', no: 'Stay in space', source: self.def.id })) return
        if (!g.pay(p, 2)) return
        g.moveToArena(self.id, 'ground')
        g.giveToken(self.id, 'Experience', 2)
      },
    },
  },

  // --- Kenobi Yellow Force (swudb.com/deck/opbvFQxqLay) ---
  {
    card: 'swu-LOF-008',
    name: 'Obi-Wan Kenobi',
    subtitle: 'Courage Makes Heroes',
    text: '[Action [Arrow, use the Force]:] Give an Experience token to a unit without an Experience token on it.',
    backText: '[On Attack:] You may give an Experience token to another unit without an Experience token on it.',
    front: {
      actions: [
        {
          label: 'use the Force: an Experience token',
          exhaust: true,
          can: (g, self) => g.hasForce(self.controller) && all(g, (u) => !hasExperience(g, u)).length > 0,
          run: (g, self) => {
            if (!g.useForce(self.controller)) return
            const ids = all(g, (u) => !hasExperience(g, u))
            const pick = g.chooseOne(self.controller, 'Obi-Wan Kenobi: give an Experience token to a unit without one', ids, { ai: 'help', source: self.def.id })
            if (pick) g.giveToken(pick, 'Experience')
          },
        },
      ],
    },
    back: {
      onAttack: (g, self) => {
        const ids = all(g, (u) => u.id !== self.id && !hasExperience(g, u))
        const pick = g.chooseOne(self.controller, 'Obi-Wan Kenobi: you may give an Experience token to another unit without one', ids, {
          optional: true,
          ai: 'help',
          source: self.def.id,
        })
        if (pick) g.giveToken(pick, 'Experience')
      },
    },
  },
  {
    card: 'swu-LOF-029',
    name: 'Crystal Caves',
    text: '[When a friendly [{Force}] unit attacks:] The [{Force}] is with you.',
    front: {
      triggersIf: {
        whenFriendlyAttacks: (g, self) => {
          const unit = self.other ? g.unit(self.other) : undefined
          return !!unit && g.hasTrait(unit, 'Force') && !g.hasForce(self.controller)
        },
      },
      whenFriendlyAttacks: (g, self) => g.forceIsWith(self.controller),
      automatic: { whenFriendlyAttacks: true },
    },
  },
  {
    card: 'swu-ASH-114',
    name: "Sabine's Lightsaber",
    subtitle: 'Not Alone',
    text: 'Attach to a non-[{Vehicle}] unit.\nIf attached unit is Sabine Wren or a [{Force}] unit, it gains [Restore 2].',
    front: {
      gives: (g, self, unit) =>
        unit.id === self.attachedTo && (g.def(unit).name === 'Sabine Wren' || g.hasTrait(unit, 'Force')) ? { keywords: { restore: 2 } } : undefined,
    },
  },
  {
    card: 'swu-ASH-222',
    name: 'Unsanctioned Patrol',
    text: '[Support]\n[Saboteur]',
    front: {
      whenPlayed: (g, self) => support(g, self, { keywords: { saboteur: true } }),
    },
  },
  {
    card: 'swu-SEC-233',
    name: 'Beguile',
    text: "Look at an opponent's hand. Then, choose a non-leader unit that opponent controls that costs 6 or less and return it to its owner's hand.",
    front: {
      play: (g, self) => {
        const p = self.controller
        const hand = g.player(g.other(p)).hand.map((c) => c.id)
        const ids = enemy(g, self, (u) => !g.isLeader(u) && g.cost(u) <= 6)
        // Their hand is shown with the question
        const pick = g.chooseOne(p, "Beguile: return a non-leader enemy unit that costs 6 or less to its owner's hand", ids, {
          ai: 'harm',
          source: self.def.id,
          seen: hand,
        })
        if (pick) g.returnToHand(pick)
      },
    },
  },
  {
    card: 'swu-LOF-111',
    name: 'Maz Kanata',
    subtitle: 'The Light Guides',
    text: '[When Played:] You may attack with a [{Force}] unit. It gets [+2/+0] for this attack.',
    front: {
      whenPlayed: (g, self) => {
        const ids = friendly(g, self, (u) => g.hasTrait(u, 'Force') && g.canAttack(u.id))
        const pick = g.chooseOne(self.controller, 'Maz Kanata: you may attack with a Force unit; it gets +2/+0', ids, { optional: true, ai: 'help', source: self.def.id })
        if (pick) g.attackWith(pick, { power: 2 })
      },
    },
  },
  {
    card: 'swu-HMW-048',
    name: 'Vernestra Rwoh',
    subtitle: 'We Should Handle This Ourselves',
    text: '[Sentinel]\nAs an additional cost to play this unit, put up to 2 units that each cost 5 or less from your discard pile on the bottom of your deck. This unit gains those units\' ["When Played"] abilities for this phase.',
    front: {
      // Read as she is played: the units chosen go under the deck, and their When Played
      // abilities resolve as hers
      whenPlayed: (g, self) => {
        const p = self.controller
        const ids = g
          .player(p)
          .discard.filter((c) => g.def(c).type === 'unit' && g.def(c).cost <= 5)
          .map((c) => c.id)
        const picks = g.choose(p, 'Vernestra Rwoh: up to 2 units that cost 5 or less from your discard pile to the bottom of your deck', ids, {
          min: 0,
          max: 2,
          ai: 'best',
          source: self.def.id,
        })
        const gained = picks.map((id) => g.def(g.card(id)!))
        for (const id of picks) g.discardToBottom(p, id)
        for (const d of gained) {
          const whenPlayed = abilitiesOf(d, 'front').whenPlayed
          if (!whenPlayed || !g.unit(self.id)) continue
          g.log(`Vernestra Rwoh uses ${d.name}'s When Played`, p)
          whenPlayed(g, self)
        }
      },
    },
  },
  {
    card: 'swu-LOF-193',
    name: 'Youngling Padawan',
    text: '[When Played:] The Force is with you.',
    front: {
      whenPlayed: (g, self) => g.forceIsWith(self.controller),
    },
  },
  {
    card: 'swu-SEC-101',
    name: 'Queen Amidala',
    subtitle: 'Championing Her People',
    text: '[When Played:] Create 2 Spy tokens.\nIf damage would be dealt to this unit, you may defeat another friendly unit that shares a trait with this unit. If you do, prevent that damage.',
    front: {
      whenPlayed: (g, self) => {
        g.createToken(self.controller, 'Spy')
        g.createToken(self.controller, 'Spy')
      },
      preventsDamage: (g, self, amount) => {
        const me = g.unit(self.id)
        if (!me) return false
        const traits = g.def(me).traits
        const ids = friendly(g, self, (u) => u.id !== self.id && g.def(u).traits.some((t) => traits.includes(t)))
        if (!ids.length) return false
        // The AI does when the damage would defeat her, or is 3 or more
        const worth = me.damage + amount >= g.hp(me) || amount >= 3
        const text = `Queen Amidala: you may defeat another friendly unit that shares a trait with her, to prevent ${amount} damage to her`
        const pick = worth ? g.chooseOne(self.controller, text, ids, { optional: true, ai: 'discard', source: self.def.id }) : null
        if (!pick) return false
        g.defeat(pick)
        g.log(`Queen Amidala: ${amount} damage prevented`, self.controller)
        return true
      },
    },
  },
  {
    card: 'swu-LAW-067',
    name: 'Jyn Erso',
    subtitle: 'Take the Next Chance',
    text: '[When Played:] Either give an Experience token to a unit or exhaust a unit.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const ready = enemy(g, self, (u) => !u.exhausted)
        const pick = g.option(p, 'Jyn Erso: either', ['Give an Experience token to a unit', 'Exhaust a unit'], { ai: ready.length ? 1 : 0, source: self.def.id })
        if (pick === 0) {
          const unit = g.chooseOne(p, 'Jyn Erso: give an Experience token to a unit', all(g), { ai: 'help', source: self.def.id })
          if (unit) g.giveToken(unit, 'Experience')
        } else {
          const unit = g.chooseOne(p, 'Jyn Erso: exhaust a unit', all(g, (u) => !u.exhausted), { ai: 'harm', source: self.def.id })
          if (unit) g.exhaust(unit)
        }
      },
    },
  },
  {
    card: 'swu-HMW-124',
    name: 'Luminara Unduli',
    subtitle: 'Besieged General',
    text: '[When you play a unit:] You may attack with a unit. It gets +2/+0 for this attack.',
    front: {
      triggersIf: { whenYouPlay: (_g, self) => self.otherDef?.type === 'unit' },
      whenYouPlay: (g, self) => {
        if (!g.unit(self.id)) return
        const ids = friendly(g, self, (u) => g.canAttack(u.id))
        const pick = g.chooseOne(self.controller, 'Luminara Unduli: you may attack with a unit; it gets +2/+0', ids, { optional: true, ai: 'help', source: self.def.id })
        if (pick) g.attackWith(pick, { power: 2 })
      },
    },
  },
  {
    card: 'swu-HMW-210',
    name: 'Sol',
    subtitle: 'Compassionate Guardian',
    text: '[Shielded]\n[On Attack:] This unit gains [Sentinel] for this phase.',
    front: {
      onAttack: (g, self) => g.grant(self.id, { sentinel: true }, 'phase'),
    },
  },
  {
    card: 'swu-LOF-195',
    name: 'Vernestra Rwoh',
    subtitle: 'Precocious Knight',
    text: '[When Played:] You may use the Force. If you do, ready this unit.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        if (!g.hasForce(p) || !g.may(p, 'Vernestra Rwoh: use the Force to ready her?', { yes: 'Use the Force', no: 'Keep it', source: self.def.id })) return
        if (g.useForce(p)) g.ready(self.id)
      },
    },
  },
  {
    card: 'swu-HMW-208',
    name: 'Luke Skywalker',
    subtitle: 'Dreaming Farmboy',
    text: "[Raid 1]\nWhile it's the first round of the game, this unit enters play ready.",
    front: {
      whenPlayed: (g, self) => {
        if (g.state.round === 1) g.ready(self.id)
      },
    },
  },
  {
    card: 'swu-LAW-168',
    name: 'Haymaker',
    text: 'Give an Experience token to a friendly unit. That unit deals damage equal to its power to an enemy unit in the same arena.',
    front: {
      play: (g, self) => {
        const p = self.controller
        const from = g.chooseOne(p, 'Haymaker: give an Experience token to a friendly unit', friendly(g, self), { ai: 'best', source: self.def.id })
        if (!from) return
        g.giveToken(from, 'Experience')
        const unit = g.unit(from)
        if (!unit) return
        const ids = enemy(g, self, (u) => u.arena === unit.arena)
        const to = g.chooseOne(p, `Haymaker: ${g.name(from)} deals ${g.power(unit)} damage to an enemy unit in its arena`, ids, { ai: 'harm', source: self.def.id })
        if (to) g.damage(to, g.power(unit), { id: from, controller: p, def: g.def(unit) })
      },
    },
  },
  {
    card: 'swu-LOF-227',
    name: 'The Will of the Force',
    text: "Return a non-leader unit to its owner's hand. You may use the Force. If you do, that player discards a random card from their hand.",
    front: {
      play: (g, self) => {
        const p = self.controller
        const pick = g.chooseOne(p, "The Will of the Force: return a non-leader unit to its owner's hand", all(g, (u) => !g.isLeader(u)), {
          ai: 'harm',
          source: self.def.id,
        })
        if (!pick) return
        const owner = g.unit(pick)!.owner
        g.returnToHand(pick)
        if (!g.hasForce(p)) return
        // The AI makes only an opponent discard
        const text = 'The Will of the Force: use the Force to have that player discard a random card?'
        if (g.may(p, text, { yes: 'Use the Force', no: 'Keep it', ai: owner !== p, source: self.def.id }) && g.useForce(p)) g.discardRandom(owner)
      },
    },
  },
  {
    card: 'swu-ASH-253',
    name: 'Yellow Aces Bomber',
    text: '[Support]\n[On Attack:] If this unit is upgraded, deal 2 damage to a base.',
    front: {
      whenPlayed: (g, self) => support(g, self, { onAttack: bomberAttack, prefer: (u) => u.upgrades.length > 0 }),
      onAttack: bomberAttack,
    },
  },
  // --- Wicket Green (swudb.com/deck/hcNlcrHdrlgn) ---
  {
    card: "swu-HMW-014",
    name: "Wicket",
    subtitle: "Few Greater Battles to Fight",
    text: "[When a friendly unit attacks a unit that costs more than it:] You may exhaust this leader. If you do, draw a card.",
    backText: "[On Attack:] If you control a unit that costs 3 or less, draw a card.",
    front: {
      // "When a friendly unit attacks a unit that costs more than it:" (the attacker's cost)
      triggersIf: {
        whenFriendlyAttacks: (g, self) => {
          const target = self.attack?.target
          const attacker = self.attack && g.unit(self.attack.attacker)
          const defender = target && target !== 'base' ? g.unit(target) : undefined
          return !!attacker && !!defender && g.cost(defender) > g.cost(attacker) && g.leaderReady(self.controller)
        },
      },
      whenFriendlyAttacks: (g, self) => {
        const p = self.controller
        if (!g.leaderReady(p)) return
        if (!g.may(p, 'Wicket: exhaust this leader to draw a card?', { yes: 'Exhaust and draw', no: 'Skip', ai: true, source: self.def.id })) return
        g.exhaustLeader(p)
        g.draw(p, 1)
      },
    },
    back: {
      onAttack: (g, self) => {
        if (friendly(g, self, (u) => g.cost(u) <= 3).length) g.draw(self.controller, 1)
      },
    },
  },
  {
    card: "swu-JTL-153",
    name: "Rebellious Hammerhead",
    text: "[When Played:] You may deal damage to a unit equal to the number of cards in your hand.",
    front: {
      whenPlayed: (g, self) => {
        const amount = g.player(self.controller).hand.length
        if (!amount) return
        const pick = g.chooseOne(self.controller, `Rebellious Hammerhead: you may deal ${amount} damage to a unit`, all(g), { optional: true, ai: 'harm', source: self.def.id })
        if (pick) g.damage(pick, amount, self)
      },
    },
  },
  {
    card: "swu-JTL-250",
    name: "Sabine's Masterpiece",
    subtitle: "Crazy Colorful",
    text: "[On Attack:] If you control a:\n• [Vigilance] unit, heal 2 damage from a base.\n• [Command] unit, give an Experience token to a unit.\n• [Aggression] unit, deal 1 damage to a unit or base.\n• [Cunning] unit, exhaust or ready a resource.",
    front: {
      onAttack: (g, self) => {
        const p = self.controller
        const has = (aspect: Aspect) => friendly(g, self, (u) => g.def(u).aspects.includes(aspect)).length > 0
        if (has('Vigilance')) {
          const pick = g.chooseOne(p, "Sabine's Masterpiece: heal 2 damage from a base", [baseOf(0), baseOf(1)], { ai: baseOf(p), source: self.def.id })
          if (pick) g.heal(pick, 2, self)
        }
        if (has('Command')) {
          const pick = g.chooseOne(p, "Sabine's Masterpiece: give an Experience token to a unit", all(g), { ai: 'help', source: self.def.id })
          if (pick) g.giveToken(pick, 'Experience')
        }
        if (has('Aggression')) {
          const pick = g.chooseOne(p, "Sabine's Masterpiece: deal 1 damage to a unit or base", [...all(g), baseOf(0), baseOf(1)], { ai: 'harm', source: self.def.id })
          if (pick) g.damage(pick, 1, self)
        }
        if (has('Cunning')) {
          // Ready one of its own exhausted resources, or else exhaust one of the opponent's
          const own = g.player(p).resources.find((r) => r.exhausted)
          const theirs = g.player(g.other(p)).resources.find((r) => !r.exhausted)
          if (own) {
            own.exhausted = false
            g.log("Sabine's Masterpiece readies a resource", p)
          } else if (theirs) {
            theirs.exhausted = true
            g.log("Sabine's Masterpiece exhausts an enemy resource", p)
          }
        }
      },
    },
  },
  {
    card: "swu-HMW-126",
    name: "Verdant Fortress",
    text: "[Fortify]\nAttached base gains: \"Friendly units gain [Raid 1] \"",
    front: {
      // On its base: friendly units gain Raid 1
      gives: (g, self, unit) => (g.controller(unit) === self.controller ? { keywords: { raid: 1 } } : undefined),
    },
  },
  {
    card: "swu-SEC-163",
    name: "Outer Rim Constable",
    text: "[When Played:] You may defeat an upgrade.",
    front: {
      whenPlayed: (g, self) => {
        const ups = g.upgrades()
        if (!ups.length) return
        // The AI defeats an enemy's upgrade, a card before a token
        const theirs = ups.filter((u) => u.controller !== self.controller).sort((a, b) => Number(!!g.def(a).token) - Number(!!g.def(b).token))
        const pick = g.chooseOne(self.controller, 'Outer Rim Constable: you may defeat an upgrade', ups.map((u) => u.id), { optional: true, ai: theirs[0]?.id ?? 'harm', source: self.def.id })
        if (pick) g.defeatUpgrade(pick)
      },
    },
  },
  {
    card: "swu-HMW-130",
    name: "Emerie Karr",
    subtitle: "For Your Own Good",
    text: "[When Played:] You may deal 1 damage to another ground unit. If you control that unit, the next unit you play this phase costs [1] less.",
    front: {
      whenPlayed: (g, self) => {
        const ground = all(g, (u) => u.id !== self.id && u.arena === 'ground')
        const pick = g.chooseOne(self.controller, 'Emerie Karr: you may deal 1 damage to another ground unit', ground, { optional: true, ai: 'harm', source: self.def.id })
        if (!pick) return
        const mine = g.controller(g.unit(pick)!) === self.controller
        g.damage(pick, 1, self)
        if (mine) g.discountNext(self.controller, ':unit', 1)
      },
    },
  },
  {
    card: "swu-HMW-046",
    name: "Krrsantan",
    subtitle: "Santo",
    text: "[When Played:] You may deal damage equal to the number of resources you control minus 3 to a ground unit.",
    front: {
      // The AI: the dearest enemy ground unit it defeats, else the biggest threat
      whenPlayed: (g, self) => {
        const p = self.controller
        const amount = g.player(p).resources.length - 3
        if (amount <= 0) return
        const ground = all(g, (u) => u.arena === 'ground')
        const kill = enemy(g, self, (u) => u.arena === 'ground')
          .filter((id) => g.tokens(id, 'Shield') === 0 && left(g, id) <= amount)
          .sort((a, b) => g.cost(g.unit(b)!) - g.cost(g.unit(a)!))
        const pick = g.chooseOne(p, `Krrsantan: you may deal ${amount} damage to a ground unit`, ground, { optional: true, ai: kill[0] ?? 'harm', source: self.def.id })
        if (pick) g.damage(pick, amount, self)
      },
    },
  },
  {
    card: "swu-HMW-118",
    name: "Ryyk Blademaster",
    text: "While you control 6 or more resources, this unit gains [Ambush] and [Overwhelm].",
    front: {
      gives: (g, self, unit) =>
        unit.id === self.id && g.player(self.controller).resources.length >= 6 ? { keywords: { ambush: true, overwhelm: true } } : undefined,
    },
  },
  {
    card: "swu-SEC-104",
    name: "Figure of Unity",
    text: "Attach to a [{Unique}] unit.\nAttached unit gains: \"While this unit is ready, each other friendly unit gains [Overwhelm], [Raid 1], and [Restore 1].\"",
    front: {
      // While the unit it is on is ready, each other friendly unit gains Overwhelm, Raid 1 and Restore 1
      gives: (g, self, unit) => {
        const host = self.attachedTo ? g.unit(self.attachedTo) : undefined
        if (!host || host.exhausted || unit.id === host.id || g.controller(unit) !== g.controller(host)) return undefined
        return { keywords: { overwhelm: true, raid: 1, restore: 1 } }
      },
    },
  },
  {
    card: "swu-ASH-034",
    name: "Wicket",
    subtitle: "Yub Nub!",
    text: "[Saboteur]\nThis unit can't attack bases.",
    front: { cantAttackBases: true },
  },
  {
    card: "swu-HMW-193",
    name: "Nightfall",
    text: "Deal 1 damage to an enemy unit.\nIf you control an [{Endor}] base, you may attack with a unit. It gets +2/+0 for this attack.",
    front: {
      play: (g, self) => {
        const p = self.controller
        const hit = g.chooseOne(p, 'Nightfall: deal 1 damage to an enemy unit', enemy(g, self), { ai: 'harm', source: self.def.id })
        if (hit) g.damage(hit, 1, self)
        if (!g.def(g.player(p).base).traits.includes('Endor')) return
        const pick = g.chooseOne(p, 'Nightfall: you may attack with a unit; it gets +2/+0', friendly(g, self, (u) => g.canAttack(u.id)), { optional: true, ai: 'help', source: self.def.id })
        if (pick) g.attackWith(pick, { power: 2 })
      },
    },
  },
  {
    card: "swu-HMW-177",
    name: "Adamant Ewoks",
    text: "[When Played:] If you control another [{Ewok}] unit or an [{Endor}] base, you may deal 1 damage to a base and 1 damage to an enemy unit.",
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const ewok = friendly(g, self, (u) => u.id !== self.id && g.hasTrait(u, 'Ewok')).length > 0
        if (!ewok && !g.def(g.player(p).base).traits.includes('Endor')) return
        if (!g.may(p, 'Adamant Ewoks: deal 1 damage to a base and 1 damage to an enemy unit?', { yes: 'Deal the damage', no: 'Skip', ai: true, source: self.def.id })) return
        const base = g.chooseOne(p, 'Adamant Ewoks: deal 1 damage to a base', [baseOf(0), baseOf(1)], { ai: baseOf(g.other(p)), source: self.def.id })
        if (base) g.damage(base, 1, self)
        const unit = g.chooseOne(p, 'Adamant Ewoks: deal 1 damage to an enemy unit', enemy(g, self), { ai: 'harm', source: self.def.id })
        if (unit) g.damage(unit, 1, self)
      },
    },
  },
  {
    card: "swu-ASH-168",
    name: "Migs Mayfeld",
    subtitle: "How About a Toast?",
    text: "[Support]\n[On Attack:] Deal 1 damage to the defending unit. If this unit is upgraded, deal 2 damage to the defending unit instead.",
    front: {
      whenPlayed: (g, self) => support(g, self, { onAttack: migsAttack }),
      onAttack: migsAttack,
    },
  },
  {
    card: "swu-JTL-151",
    name: "Red Five",
    subtitle: "Running the Trench",
    text: "[On Attack:] You may deal 2 damage to a damaged unit.",
    front: {
      onAttack: (g, self) => {
        const pick = g.chooseOne(self.controller, 'Red Five: you may deal 2 damage to a damaged unit', all(g, (u) => u.damage > 0), { optional: true, ai: 'harm', source: self.def.id })
        if (pick) g.damage(pick, 2, self)
      },
    },
  },
  {
    card: "swu-HMW-045",
    name: "Logray",
    subtitle: "Bright Tree Shaman",
    text: "[When another friendly unit that costs 3 or less is dealt damage:] You may deal 1 damage to an enemy unit.",
    front: {
      triggersIf: {
        whenFriendlyDamaged: (g, self) => {
          const hurt = self.other ? g.unit(self.other) : undefined
          return !!hurt && hurt.id !== self.id && g.cost(hurt) <= 3 && enemy(g, self).length > 0
        },
      },
      whenFriendlyDamaged: (g, self) => {
        const pick = g.chooseOne(self.controller, 'Logray: you may deal 1 damage to an enemy unit', enemy(g, self), { optional: true, ai: 'harm', source: self.def.id })
        if (pick) g.damage(pick, 1, self)
      },
    },
  },
  {
    card: "swu-SEC-148",
    name: "Karis Nemik",
    subtitle: "Freedom Is a Pure Idea",
    text: "[Hidden]\n[When Defeated:] You may disclose [Aggression][Heroism]. If you do, create a Spy token and ready it.",
    front: {
      whenDefeated: (g, self) => {
        if (disclose(g, self, ['Aggression', 'Heroism'])) g.createToken(self.controller, 'Spy', { ready: true })
      },
    },
  },
  {
    card: "swu-HMW-115",
    name: "Leia Organa",
    subtitle: "These Are My Friends",
    text: "[When you play another unit that costs 3 or less:] Heal 1 damage from your base.",
    front: {
      triggersIf: { whenYouPlay: (_g, self) => self.otherDef?.type === 'unit' && self.otherDef.cost <= 3 },
      whenYouPlay: (g, self) => g.heal(baseOf(self.controller), 1, self),
    },
  },
  {
    card: "swu-ASH-163",
    name: "Reckless Sacrifice",
    text: "Discard a unit from your hand. Deal 5 damage to a unit that costs more than the discarded card.",
    front: {
      play: (g, self) => {
        const p = self.controller
        const units = g.player(p).hand.filter((c) => g.def(c).type === 'unit')
        if (!units.length) return
        // The AI discards its cheapest unit that leaves an enemy target
        const cheapest = [...units].sort((a, b) => g.def(a).cost - g.def(b).cost).find((c) => enemy(g, self, (u) => g.cost(u) > g.def(c).cost).length)
        const pick = g.chooseOne(p, 'Reckless Sacrifice: discard a unit from your hand', units.map((c) => c.id), { ai: (cheapest ?? units[0]).id, source: self.def.id })
        if (!pick) return
        const cost = g.def(g.player(p).hand.find((c) => c.id === pick)!).cost
        g.discard(p, pick)
        const target = g.chooseOne(p, 'Reckless Sacrifice: deal 5 damage to a unit that costs more', all(g, (u) => g.cost(u) > cost), { ai: 'harm', source: self.def.id })
        if (target) g.damage(target, 5, self)
      },
    },
  },
  // --- Veiled Icons Greef (swudb.com/deck/hVRtepYEKlM) ---
  {
    // The token Greef Karga gives: the engine defeats it as the unit's attack or defense ends
    card: 'swu-TASH-T02',
    name: 'Advantage',
    text: "[When attached unit's attack or defense ends:] Defeat this upgrade.",
    front: {},
  },
  {
    // The Shield token (THMW T01, for its image): the engine prevents the damage and defeats it
    card: 'swu-THMW-T01',
    name: 'Shield',
    text: 'If damage would be dealt to attached unit, prevent that damage. If you do, defeat a Shield token on it.',
    front: {},
  },
  {
    card: 'swu-ASH-017',
    name: 'Greef Karga',
    subtitle: 'Gracious Magistrate',
    text: '[When you play or create a unit:] You may exhaust this leader. If you do, give an Advantage token to that unit.',
    backText: '[When you play or create a unit:] Give an Advantage token to that unit.',
    front: {
      triggersIf: {
        whenYouPlay: (g, self) => !!self.other && !!g.unit(self.other) && g.leaderReady(self.controller),
        whenYouCreate: (g, self) => !!self.other && !!g.unit(self.other) && g.leaderReady(self.controller),
      },
      whenYouPlay: greefLeader,
      whenYouCreate: greefLeader,
      aiLater: { whenYouPlay: ambushFirst },
    },
    back: { whenYouPlay: greefUnit, whenYouCreate: greefUnit },
  },
  {
    card: 'swu-LAW-219',
    name: "Anakin's Podracer",
    subtitle: 'So Wizard!',
    text: '[Ambush]\nWhile attacking, if no other units have attacked this phase, this unit deals combat damage before the defending unit.',
    front: {
      // Its On Attack comes before combat damage: the first to attack this phase strikes first
      onAttack: (g, self) => {
        if (!g.attackedThisPhase().some((id) => id !== self.id)) g.grant(self.id, { firstStrike: true }, 'attack')
      },
    },
  },
  {
    card: 'swu-SEC-204',
    name: 'Blue Ace',
    subtitle: 'Colorful Racer',
    text: '[Ambush]\n[On Attack:] Ready an exhausted enemy unit.',
    front: {
      onAttack: (g, self) => {
        const exhausted = enemy(g, self, (u) => u.exhausted)
        if (!exhausted.length) return
        // The AI readies the enemy that can do the least with it
        const weakest = [...exhausted].sort((a, b) => readyThreat(g, a) - readyThreat(g, b))[0]
        const pick = g.chooseOne(self.controller, 'Blue Ace: ready an exhausted enemy unit', exhausted, { ai: weakest, source: self.def.id })
        if (pick) g.ready(pick)
      },
    },
  },
  {
    card: 'swu-TWI-224',
    name: 'Breaking In',
    text: 'Attack with a unit. It gets [+2/+0] and gains [Saboteur] for this attack.',
    front: {
      play: (g, self) => {
        const units = friendly(g, self, (u) => g.canAttack(u.id))
        const pick = g.chooseOne(self.controller, 'Breaking In: attack with a unit; it gets +2/+0 and Saboteur', units, { ai: 'help', source: self.def.id })
        if (!pick) return
        g.grant(pick, { saboteur: true }, 'attack')
        g.attackWith(pick, { power: 2 })
      },
    },
  },
  {
    card: 'swu-IC27-168',
    name: 'Cunning Ploy',
    text: "Look at an opponent's hand. You may discard a card from it. If you do, that player draws a card.\nExhaust an enemy unit.\nYou may attack with a unit. It gets +3/+0 for this attack.",
    front: {
      play: (g, self) => {
        const p = self.controller
        const foe = p === 0 ? 1 : 0
        const hand = g.player(foe).hand
        g.log(`${g.player(p).name} looks at ${g.player(foe).name}'s hand`, p)
        // The AI takes the card whose play would help them most (the AI's 'strip')
        const discard = g.chooseOne(p, "Cunning Ploy: you may discard a card from your opponent's hand (they draw one)", hand.map((c) => c.id), {
          optional: true,
          ai: 'strip',
          source: self.def.id,
          seen: hand.map((c) => c.id),
        })
        if (discard) {
          g.discard(foe, discard)
          g.draw(foe, 1)
        }
        const readyEnemies = enemy(g, self, (u) => !u.exhausted)
        const target = g.chooseOne(p, 'Cunning Ploy: exhaust an enemy unit', readyEnemies.length ? readyEnemies : enemy(g, self), {
          // The AI: the ready enemy that would do the most, healers first
          ai: mostThreat(g, readyEnemies) ?? 'harm',
          source: self.def.id,
        })
        if (target) g.exhaust(target)
        const attacker = g.chooseOne(p, 'Cunning Ploy: you may attack with a unit; it gets +3/+0', friendly(g, self, (u) => g.canAttack(u.id)), {
          optional: true,
          ai: 'help',
          source: self.def.id,
        })
        if (attacker) g.attackWith(attacker, { power: 3 })
      },
    },
  },
  {
    card: 'swu-SEC-211',
    name: 'Faith in Your Friends',
    text: 'Search the top 3 cards of your deck for a card and draw it. Then, you may disclose [Cunning][Cunning][Cunning][Heroism][Heroism]. If you do, create 2 Spy tokens.',
    front: {
      play: (g, self) => {
        searchDeck(g, self, 3, () => true, 'a card')
        if (disclose(g, self, ['Cunning', 'Cunning', 'Cunning', 'Heroism', 'Heroism'])) {
          g.createToken(self.controller, 'Spy')
          g.createToken(self.controller, 'Spy')
        }
      },
    },
  },
  {
    // The AI: an enemy unit that entered play this phase, the dearest it defeats, else the one that
    // threatens most; its own only when no enemy one is there (the play then scores badly)
    card: 'swu-IC27-044',
    name: 'Hello There',
    text: 'Choose a unit that entered play this phase. It gets -4/-4 for this phase.',
    front: {
      play: (g, self) => {
        const p = self.controller
        const fresh = all(g, (u) => g.enteredThisPhase(u))
        if (!fresh.length) return
        const enemies = fresh.filter((id) => g.controller(g.unit(id)!) !== p)
        const kills = enemies.filter((id) => g.hp(g.unit(id)!) - g.unit(id)!.damage <= 4).sort((a, b) => g.cost(g.unit(b)!) - g.cost(g.unit(a)!))
        const own = [...fresh].sort((a, b) => g.hp(g.unit(b)!) - g.unit(b)!.damage - (g.hp(g.unit(a)!) - g.unit(a)!.damage))
        const target = g.chooseOne(p, 'Hello There: a unit that entered play this phase gets -4/-4 for this phase', fresh, {
          ai: kills[0] ?? mostThreat(g, enemies) ?? own[0],
          source: self.def.id,
        })
        if (!target) return
        g.log(`${g.name(target)} gets -4/-4 for this phase`, p)
        g.buff(target, -4, -4, 'phase')
      },
    },
  },
  {
    card: 'swu-SEC-016',
    name: 'Padmé Amidala',
    subtitle: 'What Do You Have To Hide?',
    text: '[When you reveal or discard 1 or more cards from your hand:] You may exhaust this leader. If you do, deal 1 damage to a unit.',
    backText: '[When you reveal or discard 1 or more cards from your hand:] You may deal 1 damage to a unit.',
    front: {
      triggersIf: { whenYouRevealOrDiscard: (g, self) => g.leaderReady(self.controller) },
      whenYouRevealOrDiscard: (g, self) => {
        const p = self.controller
        if (!g.leaderReady(p)) return
        const ids = g.units(() => true).map((u) => u.id)
        const best = bestHit(g, self, ids, 1)
        if (!ids.length || !g.may(p, 'Padmé Amidala: exhaust this leader to deal 1 damage to a unit?', { yes: 'Exhaust', no: 'Skip', ai: !!best, source: self.def.id })) return
        g.exhaustLeader(p)
        const pick = g.chooseOne(p, 'Padmé Amidala: deal 1 damage to a unit', ids, { ai: best ?? 'harm', source: self.def.id })
        if (pick) g.damage(pick, 1, self)
      },
    },
    back: {
      whenYouRevealOrDiscard: (g, self) => {
        const ids = g.units(() => true).map((u) => u.id)
        const pick = g.chooseOne(self.controller, 'Padmé Amidala: you may deal 1 damage to a unit', ids, { optional: true, ai: bestHit(g, self, ids, 1), source: self.def.id })
        if (pick) g.damage(pick, 1, self)
      },
    },
  },
  {
    card: 'swu-HMW-172',
    name: 'Heavy Ion Cannon',
    text: '[Fortify]\n[When Played:] Draw a card.\nAttached base gains: "[Action [discard a card from your hand]:] Deal 2 damage to a unit. Use this ability only once each phase."',
    front: {
      whenPlayed: (g, self) => g.draw(self.controller, 1),
      actions: [
        {
          label: 'discard a card: 2 damage to a unit',
          can: (g, self) => !g.used(self) && g.player(self.controller).hand.length > 0 && g.units(() => true).length > 0,
          run: (g, self) => {
            const p = self.controller
            g.use(self)
            // The card it discards: That's a Rock first (its own 1 damage as it goes), else the one needed least
            const rock = g.player(p).hand.find((c) => g.def(c).name === "That's a Rock")
            const card = g.chooseOne(p, 'Heavy Ion Cannon: discard a card from your hand', g.player(p).hand.map((c) => c.id), { ai: rock?.id ?? 'discard', firm: !!rock, source: self.def.id })
            if (!card) return
            g.discard(p, card)
            const ids = g.units(() => true).map((u) => u.id)
            const pick = g.chooseOne(p, 'Heavy Ion Cannon: deal 2 damage to a unit', ids, { ai: bestHit(g, self, ids, 2) ?? 'harm', source: self.def.id })
            if (pick) g.damage(pick, 2, self)
          },
        },
      ],
    },
  },
  {
    card: 'swu-HMW-186',
    name: 'Mining Guild Trespasser',
    text: '[When Played:] You may deal 2 damage to a base and 2 damage to an enemy unit.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        if (!g.may(p, 'Mining Guild Trespasser: deal 2 damage to a base and 2 damage to an enemy unit?', { yes: 'Deal the damage', no: 'Skip', ai: true, source: self.def.id })) return
        const base = g.chooseOne(p, 'Mining Guild Trespasser: deal 2 damage to a base', [baseOf(0), baseOf(1)], { ai: baseOf(g.other(p)), source: self.def.id })
        if (base) g.damage(base, 2, self)
        const foes = g.units((u) => g.controller(u) !== p).map((u) => u.id)
        const pick = g.chooseOne(p, 'Mining Guild Trespasser: deal 2 damage to an enemy unit', foes, { ai: bestHit(g, self, foes, 2) ?? 'harm', source: self.def.id })
        if (pick) g.damage(pick, 2, self)
      },
    },
  },
  {
    card: 'swu-LAW-205',
    name: 'Flash the Vents',
    text: 'Attack with a unit. It gets +2/+0 and gains [Overwhelm] for this attack. After completing this attack, if that unit damaged a base, defeat that unit.',
    front: {
      play: (g, self) => {
        const p = self.controller
        const units = friendly(g, self, (u) => g.canAttack(u.id))
        const pick = g.chooseOne(p, 'Flash the Vents: attack with a unit; it gets +2/+0 and Overwhelm', units, { ai: 'help', source: self.def.id })
        if (!pick) return
        const foeBase = g.player(g.other(p)).base
        const before = foeBase.damage
        g.grant(pick, { overwhelm: true }, 'attack')
        g.attackWith(pick, { power: 2 })
        if (g.player(g.other(p)).base.damage > before && g.unit(pick)) g.defeat(pick)
      },
    },
  },
  {
    card: 'swu-LAW-206',
    name: "That's a Rock",
    text: 'Deal 1 damage to a unit.\n[When this event is discarded from your hand or deck:] You may deal 1 damage to a unit.',
    front: {
      play: (g, self) => {
        const ids = g.units(() => true).map((u) => u.id)
        const pick = g.chooseOne(self.controller, "That's a Rock: deal 1 damage to a unit", ids, { ai: bestHit(g, self, ids, 1) ?? 'harm', source: self.def.id })
        if (pick) g.damage(pick, 1, self)
      },
      whenDiscarded: (g, self) => {
        const ids = g.units(() => true).map((u) => u.id)
        const pick = g.chooseOne(self.controller, "That's a Rock: you may deal 1 damage to a unit", ids, { optional: true, ai: bestHit(g, self, ids, 1), source: self.def.id })
        if (pick) g.damage(pick, 1, self)
      },
    },
  },
  {
    card: 'swu-LOF-148',
    name: 'Rey',
    subtitle: "With Palpatine's Power",
    text: '[When you draw this card during the action phase:] If you control a [{Aggression}] leader or base, you may reveal this card from your hand. If you do, deal 2 damage to a unit and 2 damage to a base.',
    front: {
      whenDrawn: (g, self) => {
        const p = self.controller
        const pl = g.player(p)
        if (!pl.hand.some((c) => c.id === self.id)) return
        if (!g.def(pl.leader).aspects.includes('Aggression') && !g.def(pl.base).aspects.includes('Aggression')) return
        if (!g.may(p, 'Rey: reveal her from your hand to deal 2 damage to a unit and 2 damage to a base?', { yes: 'Reveal', no: 'Skip', ai: true, source: self.def.id })) return
        g.reveal(p, [self.id], self)
        const ids = g.units(() => true).map((u) => u.id)
        const pick = g.chooseOne(p, 'Rey: deal 2 damage to a unit', ids, { ai: bestHit(g, self, ids, 2) ?? 'harm', source: self.def.id })
        if (pick) g.damage(pick, 2, self)
        const base = g.chooseOne(p, 'Rey: deal 2 damage to a base', [baseOf(0), baseOf(1)], { ai: baseOf(g.other(p)), source: self.def.id })
        if (base) g.damage(base, 2, self)
      },
    },
  },
  {
    card: 'swu-IC27-155',
    name: 'Han Solo',
    subtitle: "Gamblin' Man",
    text: '[Saboteur]\n[When Played:] Search the top 10 cards of your deck for a card and draw it, then discard a random card from your hand.',
    front: {
      whenPlayed: (g, self) => {
        searchDeck(g, self, 10, () => true, 'a card')
        g.discardRandom(self.controller)
      },
    },
  },
  {
    card: 'swu-JTL-203',
    name: 'Han Solo',
    subtitle: 'Has His Moments',
    text: '[Ambush]',
    pilotText: "[Piloting] [[2 Cunning Heroism]]\n[When played as an upgrade:] You may attack with attached unit. If it's the Millennium Falcon, it deals its combat damage before the defender.",
    front: {},
    pilot: {
      whenPlayed: (g, self) => {
        const unit = self.attachedTo
        if (!unit || !g.canAttack(unit)) return
        if (!g.may(self.controller, `Han Solo: attack with ${g.name(unit)}?`, { yes: 'Attack', no: 'Skip', ai: true, source: self.def.id })) return
        g.attackWith(unit, { firstStrike: g.def(g.unit(unit)!).name === 'Millennium Falcon' })
      },
    },
  },
  {
    card: 'swu-ASH-206',
    name: 'Kelleran Beq',
    subtitle: 'Where are the Others?',
    text: '[Ambush]\nThis unit gets +1/+0 for each other unit with 0 power.',
    front: {
      gives: (g, self, unit) => {
        if (unit.id !== self.id) return undefined
        const zero = g.units((u) => u.id !== self.id && g.power(u) === 0).length
        return zero ? { power: zero } : undefined
      },
    },
  },
  {
    card: 'swu-LAW-224',
    name: 'Liberty',
    subtitle: 'Draw Their Fire!',
    text: '[Sentinel]\n[When Played/On Attack:] Exhaust an enemy unit and return all upgrades on it that cost 4 or less to their owner\'s hands.',
    front: { whenPlayed: liberty, onAttack: liberty },
  },
  {
    card: 'swu-IC27-124',
    name: 'K-2SO',
    subtitle: 'Evacuate the Vault Door',
    text: '[When Defeated:] Deal 5 damage to each enemy unit and each enemy base.',
    front: {
      whenDefeated: (g, self) => {
        const foe = self.controller === 0 ? 1 : 0
        g.together(() => {
          for (const id of enemy(g, self)) if (g.unit(id)) g.damage(id, 5, self)
        })
        g.damage(baseOf(foe), 5, self)
      },
    },
  },
  {
    card: 'swu-LAW-006',
    name: 'Vel Sartha',
    subtitle: 'Aldhani Insurgent',
    text: '[Action [Arrow]:] Give an Experience token to a unit. An opponent creates a Credit token.',
    backText: '[On Attack:] You may give an Experience token to a unit. If you do, an opponent creates a Credit token.',
    // The AI weighs the Experience against the Credit it hands over (a Credit's worth to them: see
    // creditWorth in ai.ts, less while their resources are spent, more when they can ramp with it)
    front: {
      actions: [
        {
          label: 'an Experience token to a unit; the opponent creates a Credit token',
          exhaust: true,
          can: (g) => g.units().length > 0,
          run: (g, self) => velSartha(g, self, false),
        },
      ],
    },
    back: {
      onAttack: (g, self) => velSartha(g, self, true),
    },
  },
  {
    card: 'swu-LAW-045',
    name: 'Zeb Orellios',
    subtitle: 'Spectre Four',
    text: '[Sentinel]\n[When Played:] You may deal 3 damage to a ground unit. If you control a [Command] or [Cunning] unit, you may deal 5 damage to a ground unit instead.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const amount = friendly(g, self, (u) => g.def(u).aspects.some((a) => a === 'Command' || a === 'Cunning')).length ? 5 : 3
        const kill = enemy(g, self, (u) => u.arena === 'ground')
          .filter((id) => g.tokens(id, 'Shield') === 0 && left(g, id) <= amount)
          .sort((a, b) => g.cost(g.unit(b)!) - g.cost(g.unit(a)!))
        const pick = g.chooseOne(p, `Zeb Orellios: you may deal ${amount} damage to a ground unit`, all(g, (u) => u.arena === 'ground'), { optional: true, ai: kill[0] ?? 'harm', source: self.def.id })
        if (pick) g.damage(pick, amount, self)
      },
    },
  },
  {
    card: 'swu-LAW-105',
    name: 'Cinta Kaz',
    subtitle: 'Stone Cold and Fearless',
    text: 'While this unit is upgraded, she gains [Sentinel].',
    front: {
      gives: (_g, self, unit) => (unit.id === self.id && unit.upgrades.length ? { keywords: { sentinel: true } } : undefined),
    },
  },
  {
    card: 'swu-HMW-073',
    name: 'Peppi Bow',
    subtitle: 'Shaak Herder',
    text: '[Restore 1]\nWhile this unit is upgraded, she gets +1/+1.',
    front: {
      gives: (_g, self, unit) => (unit.id === self.id && unit.upgrades.length ? { power: 1, hp: 1 } : undefined),
    },
  },
  {
    card: 'swu-IC27-113',
    name: 'Ezra Bridger',
    subtitle: 'Down With the Freedom',
    text: '[Raid 2]\n[On Attack:] Give another friendly [Heroism] unit [Raid 2] for this phase.',
    front: {
      onAttack: (g, self) => {
        // The AI: the strongest one still to attack this phase
        const ids = friendly(g, self, (u) => u.id !== self.id && g.def(u).aspects.includes('Heroism'))
        const ready = ids.filter((id) => g.canAttack(id)).sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))
        const pick = g.chooseOne(self.controller, 'Ezra Bridger: give another friendly Heroism unit Raid 2 for this phase', ids, { ai: ready[0] ?? ids[0], firm: true, source: self.def.id })
        if (pick) g.grant(pick, { raid: 2 }, 'phase')
      },
    },
  },
  {
    card: 'swu-SEC-069',
    name: 'Nimble Prowess',
    text: "Attach to a friendly unit.\n[When Played:] You may exhaust a unit in attached unit's arena.",
    front: {
      whenPlayed: (g, self) => {
        const host = self.attachedTo ? g.unit(self.attachedTo) : undefined
        if (!host) return
        // The AI: the enemy ready unit with the most power there, so it can't attack this phase
        const ids = all(g, (u) => u.arena === host.arena)
        const ready = enemy(g, self, (u) => u.arena === host.arena && !u.exhausted).sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))
        const pick = g.chooseOne(self.controller, "Nimble Prowess: you may exhaust a unit in attached unit's arena", ids, { optional: true, ai: ready[0] ?? null, source: self.def.id })
        if (pick) g.exhaust(pick)
      },
    },
  },
  {
    card: 'swu-JTL-006',
    name: 'Darth Vader',
    subtitle: 'Victor Squadron Leader',
    text: '[Action [Arrow]:] If you attacked with a non-token [{Vehicle}] unit this phase, create a TIE Fighter token.',
    pilotText: 'Attached unit is a leader unit.\n[When deployed as an upgrade:] Create 2 TIE Fighter tokens.',
    front: {
      actions: [
        {
          label: 'create a TIE Fighter token',
          exhaust: true,
          // Used only when it does something (it may be used without: the ruling)
          can: (g, self) => attackedWith(g, self.controller, (a) => !a.def.token && a.traits.includes('Vehicle')),
          run: (g, self) => {
            if (attackedWith(g, self.controller, (a) => !a.def.token && a.traits.includes('Vehicle'))) g.createToken(self.controller, 'TIE Fighter')
          },
        },
      ],
    },
    pilot: {
      whenDeployed: (g, self) => {
        g.createToken(self.controller, 'TIE Fighter')
        g.createToken(self.controller, 'TIE Fighter')
      },
    },
  },
  {
    card: 'swu-JTL-012',
    name: 'Luke Skywalker',
    subtitle: 'Hero of Yavin',
    text: '[Action [Arrow]:] If you attacked with a [{Fighter}] unit this phase, deal 1 damage to a unit.',
    pilotText: 'This upgrade can\'t be defeated by enemy card abilities.\nAttached unit is a leader unit. If it\'s a [{Fighter}], it gains: "[On Attack:] You may deal 3 damage to a unit."',
    front: {
      actions: [
        {
          label: 'deal 1 damage to a unit',
          exhaust: true,
          can: (g, self) => attackedWith(g, self.controller, (a) => a.traits.includes('Fighter')) && enemy(g, self).length > 0,
          run: (g, self) => {
            if (!attackedWith(g, self.controller, (a) => a.traits.includes('Fighter'))) return
            const pick = g.chooseOne(self.controller, 'Luke Skywalker: deal 1 damage to a unit', all(g), { ai: 'harm', source: self.def.id })
            if (pick) g.damage(pick, 1, self)
          },
        },
      ],
    },
    pilot: {
      cantBeDefeatedByEnemyAbilities: true,
      attachedOnAttack: (g, self) => {
        const unit = self.attachedTo ? g.unit(self.attachedTo) : undefined
        if (!unit || !g.hasTrait(unit, 'Fighter')) return
        const pick = g.chooseOne(self.controller, 'Luke Skywalker: you may deal 3 damage to a unit', all(g), { optional: true, ai: 'harm', source: self.def.id })
        if (pick) g.damage(pick, 3, self)
      },
    },
  },
  {
    card: 'swu-HMW-136',
    name: 'Lifetree Caravan',
    text: '[When Played:] If you control 3 or more units, you may resource the top card of your deck.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        if (friendly(g, self).length < 3) return
        if (g.may(p, 'Lifetree Caravan: resource the top card of your deck?', { yes: 'Resource it', no: 'Skip', ai: true, source: self.def.id })) g.resourceFromDeck(p)
      },
    },
  },
  {
    card: 'swu-JTL-115',
    name: 'Clone Combat Squadron',
    text: 'This unit gets [+1/+1] for each other friendly space unit.',
    front: {
      gives: (g, self, unit) => {
        if (unit.id !== self.id) return undefined
        const n = friendly(g, self, (u) => u.id !== self.id && u.arena === 'space').length
        return n ? { power: n, hp: n } : undefined
      },
    },
  },
  {
    card: 'swu-JTL-081',
    name: 'First Order TIE Fighter',
    text: 'While you control a token unit, this unit gains [Raid 1].',
    front: {
      gives: (g, self, unit) => (unit.id === self.id && friendly(g, self, (u) => !!g.def(u).token).length ? { keywords: { raid: 1 } } : undefined),
    },
  },
  {
    card: 'swu-SEC-189',
    name: 'Lurking Snub Fighter',
    text: '[When Played:] You may exhaust a unit.\n[Plot]',
    front: {
      // The AI: the strongest ready enemy unit
      whenPlayed: (g, self) => {
        const ready = enemy(g, self, (u) => !u.exhausted).sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))
        const pick = g.chooseOne(self.controller, 'Lurking Snub Fighter: you may exhaust a unit', all(g), { optional: true, ai: ready[0] ?? 'none', source: self.def.id })
        if (pick) g.exhaust(pick)
      },
    },
  },
  {
    card: 'swu-SEC-185',
    name: 'Screeching TIE Fighter',
    text: '[On Attack:] You may choose a ground unit. If you do, it loses its [{Keyword}]Keywords{/keyword} for this phase.',
    front: {
      // The AI: an enemy Sentinel first, then the enemy ground unit with the most keywords
      onAttack: (g, self) => {
        const count = (id: string) => Object.values(g.keywords(g.unit(id)!)).filter(Boolean).length
        const foes = enemy(g, self, (u) => u.arena === 'ground' && count(u.id) > 0).sort((a, b) => +!!g.keywords(g.unit(b)!).sentinel - +!!g.keywords(g.unit(a)!).sentinel || count(b) - count(a))
        const pick = g.chooseOne(self.controller, 'Screeching TIE Fighter: you may choose a ground unit; it loses its keywords for this phase', all(g, (u) => u.arena === 'ground'), { optional: true, ai: foes[0] ?? 'none', source: self.def.id })
        if (pick) g.strip(pick, KEYWORD_NAMES, 'phase')
      },
    },
  },
  {
    card: 'swu-JTL-221',
    name: 'Stolen AT-Hauler',
    text: "[When Defeated:] Choose an opponent. For this phase, they may play this unit from its owner's discard pile for free.",
    front: {
      // The opponent plays it at once (free, they always would): their next action's worth sooner
      whenDefeated: (g, self) => {
        const opponent = g.other(self.controller)
        const owner = ([0, 1] as const).find((q) => g.player(q).discard.some((c) => c.id === self.id))
        if (owner === undefined) return
        const card = g.player(owner).discard.find((c) => c.id === self.id)!
        g.player(owner).discard = g.player(owner).discard.filter((c) => c !== card)
        g.player(opponent).units.push({ id: card.id, def: card.def, owner, arena: 'space', damage: 0, exhausted: true, upgrades: [], entered: g.state.phaseCount })
        g.log(`${g.player(opponent).name} plays Stolen AT-Hauler from ${g.player(owner).name}'s discard pile for free`, opponent)
      },
    },
  },
  {
    card: 'swu-JTL-085',
    name: 'Victor Leader',
    subtitle: 'Leading from the Front',
    text: 'Each other friendly space unit gets +1/+1.',
    front: {
      gives: (g, self, unit) => (unit.id !== self.id && unit.arena === 'space' && g.controller(unit) === self.controller ? { power: 1, hp: 1 } : undefined),
    },
  },
  {
    card: 'swu-IC27-172',
    name: 'Razor Crest',
    subtitle: 'Stay Off the Ice',
    text: 'Each unit loses all "[When Defeated] " abilities.',
    front: { noWhenDefeated: true },
  },
  {
    card: 'swu-HMW-253',
    name: 'Forced Pacification',
    text: 'Defeat any number of friendly units. For each friendly unit defeated this way, exhaust 2 enemy units.',
    front: {
      // The AI defeats its token units, one for each 2 ready enemy units
      play: (g, self) => {
        const p = self.controller
        const ready = enemy(g, self, (u) => !u.exhausted)
        const tokens = friendly(g, self, (u) => !!g.def(u).token).slice(0, Math.ceil(ready.length / 2))
        const picks = g.choose(p, 'Forced Pacification: defeat any number of friendly units', friendly(g, self, (u) => !g.isLeader(u)), { min: 0, max: friendly(g, self).length, ai: `ids:${tokens.join(',')}`, source: self.def.id })
        let n = 0
        for (const id of picks) {
          if (!g.unit(id)) continue
          g.defeat(id)
          if (!g.unit(id)) n++
        }
        for (let i = 0; i < 2 * n; i++) {
          const left = enemy(g, self, (u) => !u.exhausted).sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))
          if (!left.length) break
          const pick = g.chooseOne(p, 'Forced Pacification: exhaust an enemy unit', left, { ai: left[0], source: self.def.id })
          if (pick) g.exhaust(pick)
        }
      },
    },
  },
  {
    card: 'swu-LAW-246',
    name: 'The Axe Forgets',
    text: "Return a non-leader unit that costs 3 or less to its owner's hand.",
    front: {
      play: (g, self) => {
        const pick = g.chooseOne(self.controller, "The Axe Forgets: return a non-leader unit that costs 3 or less to its owner's hand", all(g, (u) => !g.isLeader(u) && g.def(u).cost <= 3), { ai: 'harm', source: self.def.id })
        if (pick) g.returnToHand(pick)
      },
    },
  },
  {
    card: 'swu-ASH-110',
    name: 'Admiral Ackbar',
    subtitle: 'Assume Attack Coordinates',
    text: '[When Played:] You may defeat this unit. If you do, search the top 10 cards of your deck for any number of space units with combined cost 5 or less and play each of them for free.',
    front: {
      // The AI defeats him, then plays the dearest space units that fit (the most of them on a tie)
      whenPlayed: (g, self) => {
        const p = self.controller
        if (!g.unit(self.id) || !g.may(p, 'Admiral Ackbar: defeat him to play space units from the top 10 cards of your deck?', { yes: 'Defeat him', no: 'Keep him', ai: true, source: self.def.id })) return
        g.defeat(self.id)
        if (g.unit(self.id)) return
        const top = g.top(p, 10)
        const space = top.filter((c) => g.def(c).type === 'unit' && g.def(c).arena === 'space' && g.def(c).cost <= 5).map((c) => c.id)
        let best: string[] = []
        let bestCost = -1
        for (let mask = 0; mask < 1 << space.length; mask++) {
          const set = space.filter((_, i) => mask & (1 << i))
          const cost = set.reduce((s, id) => s + g.def(g.card(id)!).cost, 0)
          if (cost <= 5 && (cost > bestCost || (cost === bestCost && set.length > best.length))) {
            best = set
            bestCost = cost
          }
        }
        let picks = g.choose(p, 'Admiral Ackbar: space units with combined cost 5 or less to play for free', space, { min: 0, max: space.length, ai: `ids:${best.join(',')}`, source: self.def.id, seen: top.map((c) => c.id) })
        // A pick over 5 in all: the dearest left out until it fits
        while (picks.reduce((s, id) => s + g.def(g.card(id)!).cost, 0) > 5) picks = picks.slice(0, -1)
        for (const id of picks) g.playCard(p, id, { free: true })
        g.shuffleToBottom(p, top.filter((c) => !picks.includes(c.id) && g.player(p).deck.some((d) => d.id === c.id)).map((c) => c.id))
      },
    },
  },
  {
    card: 'swu-JTL-103',
    name: 'Chewbacca',
    subtitle: 'Faithful First Mate',
    text: "This unit can't be defeated or returned to hand by enemy card abilities.",
    pilotText: "[Piloting] [[3 Command Heroism]]\nAttached unit gains: “This unit can't be defeated or returned to hand by enemy card abilities.”",
    front: { cantBeDefeatedByEnemyAbilities: true },
    pilot: { cantBeDefeatedByEnemies: true },
  },
  {
    card: 'swu-JTL-149',
    name: 'Red Squadron Y-Wing',
    text: '[On Attack:] Deal 3 indirect damage to the defending player.',
    front: {
      onAttack: (g, self) => g.indirect(g.other(self.controller), 3, self),
    },
  },
  {
    card: 'swu-JTL-102',
    name: 'Resistance Blue Squadron',
    text: '[When Played:] You may deal damage to a unit equal to the number of friendly space units.',
    front: {
      whenPlayed: (g, self) => {
        const n = friendly(g, self, (u) => u.arena === 'space').length
        if (!n) return
        const pick = g.chooseOne(self.controller, `Resistance Blue Squadron: you may deal ${n} damage to a unit`, all(g), { optional: true, ai: 'harm', source: self.def.id })
        if (pick) g.damage(pick, n, self)
      },
    },
  },
  {
    card: 'swu-LOF-144',
    name: 'Jedi Starfighter',
    text: '[On Attack:] You may deal 1 damage to a space unit.',
    front: {
      onAttack: (g, self) => {
        const pick = g.chooseOne(self.controller, 'Jedi Starfighter: you may deal 1 damage to a space unit', all(g, (u) => u.arena === 'space'), { optional: true, ai: 'harm', source: self.def.id })
        if (pick) g.damage(pick, 1, self)
      },
    },
  },
  {
    card: 'swu-JTL-125',
    name: 'Air Superiority',
    text: 'If you control more space units than an opponent, deal 4 damage to a ground unit that opponent controls.',
    front: {
      play: (g, self) => {
        if (friendly(g, self, (u) => u.arena === 'space').length <= enemy(g, self, (u) => u.arena === 'space').length) return
        const pick = g.chooseOne(self.controller, 'Air Superiority: deal 4 damage to an enemy ground unit', enemy(g, self, (u) => u.arena === 'ground'), { ai: 'harm', source: self.def.id })
        if (pick) g.damage(pick, 4, self)
      },
    },
  },
  {
    card: 'swu-JTL-174',
    name: 'Hotshot Maneuver',
    text: 'Choose a friendly unit. For each of its ["On Attack"] abilities, deal 2 damage to a different enemy unit. Then, attack with the chosen unit.',
    front: {
      // The AI: the ready unit with the most On Attack abilities
      play: (g, self) => {
        const p = self.controller
        const units = friendly(g, self)
        const best = [...units].sort((a, b) => +g.canAttack(b) - +g.canAttack(a) || onAttacks(g, g.unit(b)!) - onAttacks(g, g.unit(a)!))
        const pick = g.chooseOne(p, 'Hotshot Maneuver: choose a friendly unit', units, { ai: best[0] ?? 'help', source: self.def.id })
        const unit = pick ? g.unit(pick) : undefined
        if (!unit) return
        const hit: string[] = []
        for (let i = onAttacks(g, unit); i > 0; i--) {
          const targets = enemy(g, self, (u) => !hit.includes(u.id))
          if (!targets.length) break
          const to = g.chooseOne(p, 'Hotshot Maneuver: deal 2 damage to a different enemy unit', targets, { ai: 'harm', source: self.def.id })
          if (!to) break
          hit.push(to)
          g.damage(to, 2, self)
        }
        if (g.unit(unit.id) && g.canAttack(unit.id)) g.attackWith(unit.id)
      },
    },
  },
  {
    card: 'swu-ASH-179',
    name: "Boba Fett's Rancor",
    subtitle: 'Emotionally Complex Creature',
    text: '[When Played:] Deal 5 damage to your base. Then, deal 5 damage to an enemy ground unit. Then, deal 5 damage to the same unit.\n[On Attack:] Choose a base. You may deal 1 damage to it for every 5 damage on your base.',
    front: {
      // The AI: the dearest enemy ground unit the 10 defeats (a Shield token takes the first 5)
      whenPlayed: (g, self) => {
        const p = self.controller
        g.damage(baseOf(p), 5, self)
        const ground = enemy(g, self, (u) => u.arena === 'ground')
        const kill = ground.filter((id) => left(g, id) <= (g.tokens(id, 'Shield') ? 5 : 10)).sort((a, b) => g.cost(g.unit(b)!) - g.cost(g.unit(a)!))
        const target = g.chooseOne(p, "Boba Fett's Rancor: deal 5 damage to an enemy ground unit, then 5 more to it", ground, { ai: kill[0] ?? 'harm', source: self.def.id })
        if (!target) return
        g.damage(target, 5, self)
        if (g.unit(target)) g.damage(target, 5, self)
      },
      onAttack: (g, self) => {
        const p = self.controller
        const amount = Math.floor(g.player(p).base.damage / 5)
        if (!amount) return
        const pick = g.chooseOne(p, `Boba Fett's Rancor: you may deal ${amount} damage to a base`, [baseOf(0), baseOf(1)], { optional: true, ai: baseOf(g.other(p)), source: self.def.id })
        if (pick) g.damage(pick, amount, self)
      },
    },
  },
  {
    card: 'swu-HMW-044',
    name: 'Ima-Gun Di',
    subtitle: 'Holding Out For Resupply',
    text: '[When Defeated:] If you control fewer resources than an opponent, you may resource a card from your hand. If you do, resource the top card of your deck.',
    front: {
      // The AI resources the card it would discard first (its dearest it can't soon pay for)
      whenDefeated: (g, self) => {
        const p = self.controller
        if (g.player(p).resources.length >= g.player(g.other(p)).resources.length) return
        const hand = g.player(p).hand.map((c) => c.id)
        const pick = g.chooseOne(p, 'Ima-Gun Di: you may resource a card from your hand (then the top card of your deck too)', hand, { optional: true, ai: 'discard', source: self.def.id })
        if (pick && g.resourceFromHand(p, pick)) g.resourceFromDeck(p)
      },
    },
  },
  {
    card: 'swu-IC27-077',
    name: 'Mon Mothma',
    subtitle: 'Truth is an Abyss',
    text: "[When Played:] You may attack with another unit, even if it's exhausted. For this attack, it gains [Overwhelm] and can't attack bases.",
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const attackers = friendly(g, self, (u) => u.id !== self.id && g.canAttack(u.id, { exhausted: true, noBases: true }))
        if (!attackers.length) return
        const unit = g.chooseOne(p, "Mon Mothma: you may attack with another unit, even if it's exhausted (Overwhelm, not a base)", attackers, { optional: true, ai: 'help', source: self.def.id })
        if (!unit) return
        g.grant(unit, { overwhelm: true }, 'attack')
        g.attackWith(unit, { exhausted: true, noBases: true })
      },
    },
  },
  {
    card: 'swu-LOF-128',
    name: 'Protect the Pod',
    text: 'A friendly non-[{Vehicle}] unit deals damage equal to its remaining HP to an enemy unit.',
    front: {
      play: (g, self) => {
        const p = self.controller
        const from = g.chooseOne(p, 'Protect the Pod: a friendly non-Vehicle unit deals damage equal to its remaining HP', friendly(g, self, (u) => !g.hasTrait(u, 'Vehicle') && left(g, u.id) > 0), { ai: 'best', source: self.def.id })
        const unit = from ? g.unit(from) : undefined
        if (!unit) return
        const amount = left(g, unit.id)
        const to = g.chooseOne(p, `Protect the Pod: ${g.name(unit.id)} deals ${amount} damage to an enemy unit`, enemy(g, self), { ai: 'harm', source: self.def.id })
        if (to) g.damage(to, amount, { id: unit.id, controller: p, def: g.def(unit) })
      },
    },
  },
  {
    card: 'swu-SEC-207',
    name: 'Lightmaker',
    subtitle: 'I Have An Idea',
    text: '[Raid 4]\n[When Defeated:] Choose an arena. Exhaust each enemy unit in that arena.',
    front: {
      whenDefeated: (g, self) => {
        // The AI takes the arena where the ready enemies have the most power
        const ready = (arena: string) => enemy(g, self, (u) => u.arena === arena).reduce((sum, id) => sum + threat(g, id), 0)
        const pick = g.option(self.controller, 'Lightmaker: exhaust each enemy unit in an arena', ['Ground', 'Space'], {
          ai: ready('space') > ready('ground') ? 1 : 0,
          source: self.def.id,
        })
        const arena = pick === 1 ? 'space' : 'ground'
        for (const id of enemy(g, self, (u) => u.arena === arena)) g.exhaust(id)
      },
    },
  },
  {
    card: 'swu-IC27-165',
    name: 'Luke Skywalker',
    subtitle: 'Overplaying His Hand',
    text: "[When Played:] You may put an enemy non-leader unit on the bottom of its owner's deck. Its owner draws 2 cards.",
    front: {
      whenPlayed: (g, self) => {
        const targets = enemy(g, self, (u) => !g.isLeader(u))
        const pick = g.chooseOne(self.controller, "Luke Skywalker: you may put an enemy non-leader unit on the bottom of its owner's deck (they draw 2)", targets, {
          optional: true,
          ai: 'harm',
          source: self.def.id,
        })
        if (!pick) return
        const owner = g.unit(pick)!.owner
        g.toDeckBottom(pick)
        g.draw(owner, 2)
      },
    },
  },
  {
    card: 'swu-IC27-159',
    name: 'Princess Leia',
    subtitle: 'Calculated Distraction',
    text: '[When Played/On Attack:] Exhaust up to 2 units in the same arena with combined cost 4 or less.',
    front: { whenPlayed: leiaDistraction, onAttack: leiaDistraction },
  },
  {
    card: 'swu-ASH-208',
    name: 'Sabine Wren',
    subtitle: 'I Learned the Hard Way',
    text: '[Shielded]\n[When 1 or more upgrades attach to this unit:] You may exhaust a ground unit.',
    front: {
      whenUpgradeAttached: (g, self) => {
        const ground = all(g, (u) => u.arena === 'ground')
        const ready = enemy(g, self, (u) => u.arena === 'ground' && !u.exhausted)
        const strongest = mostThreat(g, ready)
        const pick = g.chooseOne(self.controller, 'Sabine Wren: you may exhaust a ground unit', ground, { optional: true, ai: strongest ?? null, source: self.def.id })
        if (pick) g.exhaust(pick)
      },
    },
  },
  // --- Luke Rebels (swudb.com/deck/TBXCVdKhz) ---
  {
    card: 'swu-IC27-006',
    name: 'Luke Skywalker',
    subtitle: 'I Have to Face Him',
    text: 'Draw 2 more cards in your starting hand.',
    backText: '[Overwhelm]\n[On Attack:] You may discard a card from your hand. If you do, this unit gets +2/+0 for this attack.',
    front: { startingHand: 2 },
    back: {
      onAttack: (g, self) => {
        const p = self.controller
        const hand = g.player(p).hand
        const me = g.unit(self.id)
        const target = self.attack?.target
        if (!hand.length || !me || !target) return
        // The AI pays a card for the +2 nearly always: Overwhelm carries it to the base. Not its
        // last card when it can play that one next round, unless that one is a unique copy
        // already in play (the user, 2026-11-24)
        const inPlay = (c: { def: string }) => g.def(c).unique && friendly(g, self, (u) => g.def(u).name === g.def(c).name).length > 0
        const last = hand.length === 1 ? hand[0] : undefined
        const worth = !last || inPlay(last) || g.def(last).cost > g.player(p).resources.length
        if (!g.may(p, 'Luke Skywalker: discard a card from your hand for +2/+0 for this attack?', { yes: 'Discard', no: 'Skip', ai: worth, firm: true, source: self.def.id })) return
        const pick = g.chooseOne(p, 'Luke Skywalker: discard a card from your hand', hand.map((c) => c.id), { ai: 'discard', source: self.def.id })
        if (!pick) return
        g.discard(p, pick)
        g.buff(self.id, 2, 0, 'attack')
      },
    },
  },
  {
    card: 'swu-HMW-232',
    name: 'Mon Cal Cruiser',
    text: "[When Played:] Choose one:\n• Attack with a unit. It gets +2/+0 for this attack.\n• Look at an opponent's hand. You may discard a card from it. If you do, they draw a card.",
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const attackers = friendly(g, self, (u) => g.canAttack(u.id))
        // The AI attacks when it has a unit that can; but against an opponent with 6 or more
        // resources and Credit tokens ready and cards in hand, it strips their big play first,
        // unless the +2 wins (the user, 2026-11-25: Lando about to play Bo-Katan)
        const foe = g.other(p)
        const fp = g.player(foe)
        const theirs = fp.resources.filter((r) => !r.exhausted).length + g.credits(foe)
        const baseLeft = g.def(fp.base).hp - fp.base.damage
        const wins = attackers.some((id) => g.attackable(id).includes('base') && g.power(g.unit(id)!) + 2 >= baseLeft)
        const strip = fp.hand.length > 0 && theirs >= MON_CAL_STRIP && !wins
        const pick = g.option(p, 'Mon Cal Cruiser: choose one', ['Attack with a unit (+2/+0)', "Look at an opponent's hand and discard a card from it"], {
          ai: attackers.length && !strip ? 0 : 1,
          firm: strip,
          source: self.def.id,
        })
        if (pick === 0) {
          const attacker = g.chooseOne(p, 'Mon Cal Cruiser: attack with a unit; it gets +2/+0', attackers, { ai: 'help', source: self.def.id })
          if (attacker) g.attackWith(attacker, { power: 2 })
          return
        }
        stripHand(g, self, 'Mon Cal Cruiser')
      },
    },
  },
  {
    card: 'swu-HMW-173',
    name: 'Rebel Operation',
    text: 'This card costs [1] less to play for each friendly [{Rebel}] unit and leader.\nDraw 2 cards.',
    front: {
      costsLessSelf: (g, p) => {
        const leader = g.player(p).leader
        const leaderRebel = !leader.deployed && g.def(leader).traits.includes('Rebel') ? 1 : 0
        return g.units((u) => g.controller(u) === p && g.hasTrait(u, 'Rebel')).length + leaderRebel
      },
      play: (g, self) => g.draw(self.controller, 2),
    },
  },
  {
    card: 'swu-IC27-117',
    name: 'Hera Syndulla',
    subtitle: 'Against the Odds',
    text: '[When you play another [{Rebel}] card:] Deal 1 damage to a base.',
    front: {
      triggersIf: { whenYouPlay: (_g, self) => !!self.otherDef && self.otherDef.traits.includes('Rebel') && self.other !== self.id },
      whenYouPlay: (g, self) => {
        if (!g.unit(self.id)) return
        const pick = g.chooseOne(self.controller, 'Hera Syndulla: deal 1 damage to a base', [baseOf(0), baseOf(1)], { ai: baseOf(self.controller === 0 ? 1 : 0), source: self.def.id })
        if (pick) g.damage(pick, 1, self)
      },
    },
  },
  {
    card: 'swu-LAW-078',
    name: 'Sabine Wren',
    subtitle: 'Spectre Five',
    text: '[Ambush]\n[When Played:] You may defeat a non-[{Unique}] upgrade. If you control a [Vigilance] or [Command] unit, you may defeat an upgrade instead.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const anyUpgrade = g.units((u) => g.controller(u) === p && g.def(u).aspects.some((a) => a === 'Vigilance' || a === 'Command')).length > 0
        const upgrades = g.upgrades().filter((u) => anyUpgrade || !g.def(u).unique)
        // The AI defeats an enemy's, the dearest
        const theirs = upgrades.filter((u) => u.controller !== p).sort((a, b) => g.def(b).cost - g.def(a).cost)
        const pick = g.chooseOne(p, `Sabine Wren: you may defeat ${anyUpgrade ? 'an' : 'a non-unique'} upgrade`, upgrades.map((u) => u.id), {
          optional: true,
          ai: theirs[0]?.id ?? null,
          source: self.def.id,
        })
        if (pick) g.defeatUpgrade(pick)
      },
    },
  },
  {
    card: 'swu-ASH-153',
    name: 'Green Leader',
    subtitle: "Crynyd's Sacrifice",
    text: '[When Defeated:] You may deal 2 damage to a unit.',
    front: {
      whenDefeated: (g, self) => {
        const ids = all(g)
        const pick = g.chooseOne(self.controller, 'Green Leader: you may deal 2 damage to a unit', ids, { optional: true, ai: bestHit(g, self, ids, 2), source: self.def.id })
        if (pick) g.damage(pick, 2, self)
      },
    },
  },
  {
    card: 'swu-IC27-119',
    name: 'Sabine Wren',
    subtitle: 'Liberator of Krownest',
    text: "[Saboteur]\n[When Played:] Discard 2 cards from a deck. You may deal damage to a unit equal to the difference in those cards' costs.",
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const foe = p === 0 ? 1 : 0
        // The AI mills the deck whose costs spread most (what each deck holds, not its order: the
        // user, 2026-12-07, "the deck analyzer should have the usual spread of both decks and know
        // which one to mill"); its own only for clearly more, as it is what it draws
        const own = costSpread(g, p) > costSpread(g, foe) + OWN_MILL_MARGIN
        const which = g.option(p, 'Sabine Wren: discard 2 cards from a deck', ["Your opponent's deck", 'Your deck'], { ai: own ? 1 : 0, source: self.def.id })
        const owner = which === 1 ? p : foe
        const cards = g.top(owner, 2)
        for (const card of cards) g.mill(owner, card.id)
        if (cards.length < 2) return
        const amount = Math.abs(g.def(cards[0]).cost - g.def(cards[1]).cost)
        g.log(`Sabine Wren: the costs differ by ${amount}`, p)
        if (!amount) return
        const ids = all(g)
        const pick = g.chooseOne(p, `Sabine Wren: you may deal ${amount} damage to a unit`, ids, { optional: true, ai: bestHit(g, self, ids, amount), source: self.def.id })
        if (pick) g.damage(pick, amount, self)
      },
    },
  },
  {
    card: 'swu-LAW-079',
    name: 'K-2SO',
    subtitle: 'Locking the Vault',
    text: '[Ambush]\n[On Attack:] You may deal 3 damage to a damaged ground unit.',
    front: {
      onAttack: (g, self) => {
        const ids = all(g, (u) => u.damage > 0 && u.arena === 'ground')
        const pick = g.chooseOne(self.controller, 'K-2SO: you may deal 3 damage to a damaged ground unit', ids, { optional: true, ai: bestHit(g, self, ids, 3), source: self.def.id })
        if (pick) g.damage(pick, 3, self)
      },
    },
  },
  {
    card: 'swu-IC27-160',
    name: 'Tantive IV',
    subtitle: 'For Alderaan',
    text: 'Each other friendly [{Rebel}] unit gains [Raid 2] and [Saboteur].',
    front: {
      gives: (g, self, unit) =>
        unit.id !== self.id && g.controller(unit) === self.controller && g.hasTrait(unit, 'Rebel') ? { keywords: { raid: 2, saboteur: true } } : undefined,
    },
  },
  {
    card: 'swu-TWI-153',
    name: 'Bold Resistance',
    text: 'Choose up to 3 units that share the same [{Trait}]. Each of those units gets [+2/+0] for this phase.',
    front: {
      play: (g, self) => {
        const p = self.controller
        const mine = friendly(g, self).map((id) => g.unit(id)!)
        const traits = [...new Set(mine.flatMap((u) => g.traits(u)))]
        if (!traits.length) return
        // The AI: the trait most of its units that can still attack share, and the 3 strongest of
        // those; none when none can (the +2 then does nothing, so it doesn't play it)
        const attackers = (trait: string) =>
          mine.filter((u) => g.canAttack(u.id) && g.traits(u).includes(trait)).sort((a, b) => g.power(b) - g.power(a))
        const best = traits.reduce((a, b) => (attackers(b).length > attackers(a).length ? b : a))
        const trait = traits[g.option(p, 'Bold Resistance: choose a trait', traits, { ai: traits.indexOf(best), source: self.def.id })] ?? best
        const ids = all(g, (u) => g.traits(u).includes(trait))
        const ai = `ids:${attackers(trait).slice(0, 3).map((u) => u.id).join(',')}`
        const picks = g.choose(p, `Bold Resistance: up to 3 ${trait} units get +2/+0 for this phase`, ids, { min: 0, max: 3, ai, source: self.def.id })
        for (const id of picks) g.buff(id, 2, 0, 'phase')
      },
    },
  },
  {
    card: 'swu-ASH-157',
    name: 'Danger Squadron Wingmen',
    text: '[On Attack:] You may give an Advantage token to another unit.',
    front: {
      onAttack: (g, self) => {
        const ids = all(g, (u) => u.id !== self.id)
        // The AI: its strongest ready unit, which attacks next
        const ready = friendly(g, self, (u) => u.id !== self.id && !u.exhausted).sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))
        const pick = g.chooseOne(self.controller, 'Danger Squadron Wingmen: you may give an Advantage token to another unit', ids, {
          optional: true,
          ai: ready[0] ?? friendly(g, self, (u) => u.id !== self.id)[0] ?? null,
          source: self.def.id,
        })
        if (pick) g.giveToken(pick, 'Advantage')
      },
    },
  },
  // --- Single cards, imported 2026-11-24 ---
  {
    card: 'swu-LAW-222',
    name: 'Rebel Blockade Runner',
    text: '[Saboteur]',
    front: {},
  },
  {
    card: 'swu-ASH-159',
    name: 'Alphabet Squadron U-Wing',
    subtitle: 'Quiet Devotion',
    text: '[Overwhelm]\n[When the regroup phase starts:] Give an Advantage token to a unit.',
    front: {
      regroupStart: (g, self) => {
        const ids = all(g)
        if (!ids.length) return
        // The AI: its strongest friendly unit, which attacks first next round
        const best = friendly(g, self).sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))[0] ?? ids[0]
        const pick = g.chooseOne(self.controller, 'Alphabet Squadron U-Wing: give an Advantage token to a unit', ids, { ai: best, source: self.def.id })
        if (pick) g.giveToken(pick, 'Advantage')
      },
    },
  },
  {
    card: 'swu-IC27-166',
    name: "I've Got A Bad Feeling",
    text: "Return a non-leader unit to its owner's hand.\nGive a Shield token to a friendly unit.",
    front: {
      play: (g, self) => {
        const p = self.controller
        const ids = all(g, (u) => !g.isLeader(u))
        const pick = ids.length ? g.chooseOne(p, "I've Got A Bad Feeling: return a non-leader unit to its owner's hand", ids, { ai: 'harm', source: self.def.id }) : null
        if (pick) g.returnToHand(pick)
        const mine = friendly(g, self)
        if (!mine.length) return
        // The AI: its strongest unit
        const best = [...mine].sort((a, b) => g.power(g.unit(b)!) + g.hp(g.unit(b)!) - g.power(g.unit(a)!) - g.hp(g.unit(a)!))[0]
        const shield = g.chooseOne(p, "I've Got A Bad Feeling: give a Shield token to a friendly unit", mine, { ai: best, source: self.def.id })
        if (shield) g.giveToken(shield, 'Shield')
      },
    },
  },
  {
    card: 'swu-HMW-238',
    name: 'Exploit Confidence',
    text: "Return a non-leader unit with 6 or more power to it's owner's hand.",
    front: {
      play: (g, self) => {
        const ids = all(g, (u) => !g.isLeader(u) && g.power(u) >= 6)
        if (!ids.length) return
        const pick = g.chooseOne(self.controller, "Exploit Confidence: return a non-leader unit with 6 or more power to its owner's hand", ids, { ai: 'harm', source: self.def.id })
        if (pick) g.returnToHand(pick)
      },
    },
  },
  {
    card: 'swu-ASH-013',
    name: 'Ezra Bridger',
    subtitle: "It's Now or Never",
    text: "[When a friendly unit's attack ends:] If it dealt 3 or more combat damage to a base, you may exhaust this leader. If you do, give an Advantage token to a different unit.",
    backText: "[Saboteur]\n[When a friendly unit's attack ends:] If it dealt 3 or more combat damage to a base, you may give an Advantage token to a different unit.",
    front: {
      triggersIf: { whenFriendlyAttackEnds: (g, self) => ezraIf(g, self) && g.leaderReady(self.controller) },
      whenFriendlyAttackEnds: (g, self) => ezraAdvantage(g, self, true),
    },
    back: {
      triggersIf: { whenFriendlyAttackEnds: ezraIf },
      whenFriendlyAttackEnds: (g, self) => ezraAdvantage(g, self, false),
    },
  },
  {
    card: 'swu-JTL-164',
    name: 'Cham Syndulla',
    subtitle: 'Rallying Ryloth',
    text: '[When Played:] If you control fewer resources than an opponent, you may resource the top card of your deck.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        if (g.player(p).resources.length >= g.player(p === 0 ? 1 : 0).resources.length) return
        if (g.may(p, 'Cham Syndulla: resource the top card of your deck?', { yes: 'Resource', no: 'Skip', ai: true, source: self.def.id })) g.resourceFromDeck(p)
      },
    },
  },
  {
    card: 'swu-JTL-249',
    name: 'Millennium Falcon',
    subtitle: 'Get Out And Push',
    text: 'You may play or deploy 1 additional [{Pilot}] on this unit.\nThis unit gets [+1/+0] for each [{Pilot}] on it.',
    front: {
      pilots: 2,
      gives: (g, self, unit) => {
        if (unit.id !== self.id) return undefined
        const pilots = unit.upgrades.filter((u) => ['unit', 'leader'].includes(g.def(u).type) || g.def(u).traits.includes('Pilot')).length
        return pilots ? { power: pilots } : undefined
      },
    },
  },
  {
    card: 'swu-LOF-151',
    name: "Knight's Saber",
    text: 'Attach to a [{Jedi}] non-[{Vehicle}] unit.',
    front: {},
  },
  {
    card: 'swu-SEC-176',
    name: 'Sudden Ferocity',
    text: '[Plot]',
    front: {},
  },
  {
    card: 'swu-SEC-252',
    name: 'Maarva Andor',
    subtitle: "We've Been Sleeping",
    text: '[When Defeated:] Give an Experience token to each friendly [{Rebel}] unit.',
    front: {
      whenDefeated: (g, self) => {
        for (const id of friendly(g, self, (u) => u.id !== self.id && g.hasTrait(u, 'Rebel'))) g.giveToken(id, 'Experience')
      },
    },
  },
  {
    card: 'swu-LAW-068',
    name: 'Millennium Falcon',
    subtitle: 'Dodging Patrols',
    text: '[On Attack:] You may give a space unit -2/-0 for this phase. You may give a ground unit +2/+0 for this phase.',
    front: {
      onAttack: (g, self) => {
        const p = self.controller
        const byPower = (list: string[]) => [...list].sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))
        // The AI: -2 on the space unit it attacks (less damage back), else the strongest ready enemy one
        const target = self.attack?.target
        const defender = target && target !== 'base' && g.unit(target)?.arena === 'space' ? target : undefined
        const weaken = defender ?? byPower(enemy(g, self, (u) => u.arena === 'space' && !u.exhausted))[0] ?? byPower(enemy(g, self, (u) => u.arena === 'space'))[0]
        const space = g.chooseOne(p, 'Millennium Falcon: you may give a space unit -2/-0 for this phase', all(g, (u) => u.arena === 'space'), { optional: true, ai: weaken ?? null, source: self.def.id })
        if (space) g.buff(space, -2, 0, 'phase')
        // +2 on the strongest friendly ground unit that can still attack
        const strong = byPower(friendly(g, self, (u) => u.arena === 'ground' && !u.exhausted))[0] ?? null
        const ground = g.chooseOne(p, 'Millennium Falcon: you may give a ground unit +2/+0 for this phase', all(g, (u) => u.arena === 'ground'), { optional: true, ai: strong, source: self.def.id })
        if (ground) g.buff(ground, 2, 0, 'phase')
      },
    },
  },
  {
    card: 'swu-LAW-221',
    name: 'Lieutenant Gorn',
    subtitle: 'I Deserve Worse',
    text: '[On Attack:] Take control of an enemy Credit token.',
    // Scripted 2026-12-08: it had been a vanilla 4/4 since before Credit tokens existed (the user:
    // "Lieutnant gorn didnt take control of an enemy credit token on attack, bug?")
    front: { onAttack: (g, self) => void g.takeCredit(self.controller === 0 ? 1 : 0) },
  },
  {
    card: 'swu-HMW-211',
    name: 'Tech',
    subtitle: 'I Thought It Was Obvious',
    text: '[When this unit is dealt damage and survives:] You may exhaust a unit.',
    front: {
      whenDealtDamage: (g, self) => {
        if (!g.unit(self.id)) return
        const ready = enemy(g, self, (u) => !u.exhausted)
        const pick = g.chooseOne(self.controller, 'Tech: you may exhaust a unit', all(g), { optional: true, ai: mostThreat(g, ready) ?? null, source: self.def.id })
        if (pick) g.exhaust(pick)
      },
    },
  },
  {
    card: 'swu-SEC-172',
    name: 'Cinta Kaz',
    subtitle: 'The Struggle Comes First',
    text: '[When Played:] You may attack with a unit.\n[Plot]',
    front: {
      whenPlayed: (g, self) => {
        const ready = friendly(g, self, (u) => g.canAttack(u.id))
        if (!ready.length) return
        // The AI attacks with its leader unit (Luke Skywalker, deployed as Plot plays her)
        const leader = ready.find((id) => g.unit(id)?.leader)
        const attacker = g.chooseOne(self.controller, 'Cinta Kaz: you may attack with a unit', ready, { optional: true, ai: leader ?? 'help', firm: !!leader, source: self.def.id })
        if (attacker) g.attackWith(attacker)
      },
    },
  },
  {
    card: 'swu-LOF-142',
    name: 'Adi Gallia',
    subtitle: 'Stern and Focused',
    text: "[When an opponent plays an event:] Deal 1 damage to that player's base.",
    front: {
      triggersIf: { whenOpponentPlays: (_g, self) => self.otherDef?.type === 'event' },
      whenOpponentPlays: (g, self) => g.damage(baseOf(self.controller === 0 ? 1 : 0), 1, self),
    },
  },
  {
    card: 'swu-SEC-198',
    name: 'Bail Organa',
    subtitle: 'Responding to Catastrophe',
    text: '[On Attack:] You may discard a card from your hand. If you do, create a Spy token.',
    front: {
      onAttack: (g, self) => {
        const p = self.controller
        const hand = g.player(p).hand
        if (!hand.length) return
        // The AI: its cheapest card, with 3 or more in hand
        const cheapest = [...hand].sort((a, b) => g.def(a).cost - g.def(b).cost)[0]
        const pick = g.chooseOne(p, 'Bail Organa: you may discard a card from your hand to create a Spy token', hand.map((c) => c.id), {
          optional: true,
          ai: hand.length >= 3 ? cheapest.id : 'none',
          source: self.def.id,
        })
        if (!pick) return
        g.discard(p, pick)
        g.createToken(p, 'Spy')
      },
    },
  },
  {
    card: 'swu-JTL-147',
    name: 'Black One',
    subtitle: 'Straight At Them',
    text: 'While this unit is upgraded, it gets [+1/+0].\n[On Attack:] If you control Poe Dameron, you may deal 1 damage to a unit.',
    front: {
      gives: (_g, self, unit) => (unit.id === self.id && unit.upgrades.length ? { power: 1 } : undefined),
      onAttack: (g, self) => {
        const poe = g.units((u) => g.controller(u) === self.controller && (g.def(u).name === 'Poe Dameron' || u.upgrades.some((x) => g.def(x).name === 'Poe Dameron')))
        if (!poe.length) return
        const ids = all(g)
        const pick = g.chooseOne(self.controller, 'Black One: you may deal 1 damage to a unit', ids, { optional: true, ai: bestHit(g, self, ids, 1) ?? null, source: self.def.id })
        if (pick) g.damage(pick, 1, self)
      },
    },
  },
  {
    card: 'swu-ASH-203',
    name: "Mando's N-1 Starfighter",
    subtitle: 'Faster than a Fathier',
    text: '[Support]\n[On Attack:] You may exhaust a friendly leader. If you do, this unit gets +2/+0 for this attack.',
    front: {
      whenPlayed: (g, self) => support(g, self, { onAttack: n1Attack }),
      onAttack: n1Attack,
    },
  },
  {
    card: 'swu-IC27-115',
    name: 'Poe Dameron',
    subtitle: 'Hero of the Resistance',
    text: '[When you play another [{Resistance}] card:] This unit gets +1/+0 for this phase.',
    front: {
      triggersIf: { whenYouPlay: (_g, self) => self.other !== self.id && !!self.otherDef?.traits.includes('Resistance') },
      whenYouPlay: (g, self) => g.buff(self.id, 1, 0, 'phase'),
    },
  },
  {
    card: 'swu-ASH-040',
    name: 'Poe Dameron',
    subtitle: "I'll Come Back For You",
    text: 'All units lose [Sentinel].',
    front: {
      gives: () => ({ loses: ['sentinel'] }),
    },
  },
  {
    card: 'swu-SEC-164',
    name: 'Warrior of Clan Ordo',
    text: "[On Attack:] You may disclose [Aggression]. If you don't, deal 2 damage to your base.",
    front: {
      onAttack: (g, self) => {
        if (!disclose(g, self, ['Aggression'])) g.damage(baseOf(self.controller), 2, self)
      },
    },
  },
  // --- Mace-bleu (swudb.com/deck/AjbssNCt) ---
  {
    card: 'swu-ASH-133',
    name: 'Trask Walker',
    text: '[When Played/On Attack:] Choose a unit in your discard pile that costs 7 or less. Either put that card on the bottom of your deck and heal 3 damage from your base or return it to your hand.',
    front: { whenPlayed: traskWalker, onAttack: traskWalker },
  },
  {
    card: 'swu-ASH-065',
    name: 'Home One',
    subtitle: 'Heart of the Fleet',
    text: '[Sentinel]\n[When Played:] Heal all damage from each friendly unit.',
    front: {
      whenPlayed: (g, self) => {
        for (const id of friendly(g, self)) {
          const u = g.unit(id)
          if (u?.damage) g.heal(id, u.damage, self)
        }
      },
    },
  },
  {
    card: 'swu-LOF-045',
    name: 'Yaddle',
    subtitle: 'A Chance To Make Things Right',
    text: '[Restore 1]\n[On Attack:] Each other friendly [{Jedi}] unit gains [Restore 1] for this phase.',
    front: {
      onAttack: (g, self) => {
        for (const id of friendly(g, self, (u) => u.id !== self.id && g.traits(u).includes('Jedi'))) g.grant(id, { restore: 1 }, 'phase', self.id)
      },
    },
  },
  {
    card: 'swu-IC27-042',
    name: 'Obi-Wan Kenobi',
    subtitle: 'I Sense a Trap',
    text: '[When Played:] You may choose one:\n• Play a unit that was defeated this phase from your discard pile. It costs [5] less.\n• Choose a unit that entered play this phase. It gets -5/-5 for this phase.',
    front: { whenPlayed: senseATrap },
  },
  {
    card: 'swu-ASH-062',
    name: 'The Mandalorian',
    subtitle: 'Devoted Rescuer',
    text: '[Shielded]\nIf damage would be dealt to another friendly unit, you may defeat a Shield token on this unit. If you do, prevent that damage.',
    front: { sharesShield: () => true },
  },
  {
    card: 'swu-IC27-037',
    name: 'Finn',
    subtitle: 'Stand and Fight',
    text: '[Sentinel]\nWhile this unit is upgraded, he gains [Restore 2].',
    front: { gives: (_g, self, unit) => (unit.id === self.id && unit.upgrades.length ? { keywords: { restore: 2 } } : undefined) },
  },
  // --- Lando7 (swudb.com/deck/ffrxjspp) ---
  {
    card: 'swu-LAW-018',
    name: 'Lando Calrissian',
    subtitle: 'Full Sabacc',
    text: '[Action [[1], Arrow]:] Choose an aspect, then discard a card from a deck. If it has the chosen aspect, create a Credit token.',
    backText: '[When Deployed:] You may defeat a friendly Credit token. If you do, create 3 Credit tokens.',
    front: {
      actions: [{ label: 'an aspect, a card discarded from a deck, a Credit token on a match', resources: 1, exhaust: true, run: landoSabacc }],
    },
    back: {
      whenDeployed: (g, self) => {
        const p = self.controller
        if (!g.credits(p)) return
        if (!g.may(p, 'Lando Calrissian: defeat a Credit token to create 3 Credit tokens?', { yes: 'Defeat it', no: 'Skip', source: self.def.id })) return
        if (g.defeatCredit(p)) g.createCredit(p, 3)
      },
    },
  },
  {
    card: 'swu-HMW-218',
    name: 'New Tactics',
    text: 'Choose a non-leader unit. Its owner puts it on the top or bottom of their deck.',
    front: {
      play: (g, self) => {
        const ids = all(g, (u) => !g.isLeader(u))
        const target = g.chooseOne(self.controller, 'New Tactics: choose a non-leader unit', ids, {
          ai: mostThreat(g, enemy(g, self, (u) => !g.isLeader(u))) ?? 'harm',
          source: self.def.id,
        })
        if (target) ownerToDeck(g, self, target)
      },
    },
  },
  {
    card: 'swu-SOR-236',
    name: 'R2-D2',
    subtitle: 'Ignoring Protocol',
    text: '[When Played/On Attack:] Look at the top card of your deck. You may put it on the bottom of your deck.',
    front: { whenPlayed: topToBottom, onAttack: topToBottom },
  },
  {
    card: 'swu-LAW-089',
    name: 'Kanan Jarrus',
    subtitle: 'Spectre One',
    text: "[Restore 1]\n[When Played:] You may return a non-leader unit that costs 2 or less to its owner's hand. If you control a [Command] or [Aggression] unit, you may return a non-leader unit that costs 4 or less instead.",
    front: { whenPlayed: kanan },
  },
  {
    card: 'swu-IC27-157',
    name: 'The Mandalorian',
    subtitle: 'From the Shadows',
    text: '[Shielded]\n[On Attack:] If the defending unit is exhausted, it gets -4/-0 for this attack.',
    front: {
      onAttack: (g, self) => {
        const target = self.attack?.target
        const defender = target && target !== 'base' ? g.unit(target) : undefined
        if (defender?.exhausted) g.buff(defender.id, -4, 0, 'attack')
      },
    },
  },
  {
    card: 'swu-IC27-035',
    name: 'Yoda',
    subtitle: 'A Disturbing Puzzle',
    text: '[On Attack:] You may choose an enemy unit. Prevent all combat damage that would be dealt to and dealt by that unit for this phase.',
    front: { onAttack: yodaPuzzle },
  },
  {
    card: 'swu-IC27-151',
    name: 'R2-D2',
    subtitle: 'The First Protagonist',
    text: '[On Attack:] Choose one:\n• Ready a resource.\n• Deal 1 damage to a ground unit.\n• Look at the top card of your deck. You may discard it.',
    front: { onAttack: r2Protagonist },
  },
  {
    card: 'swu-SEC-046',
    name: 'Galen Erso',
    subtitle: "You'll Never Win",
    text: '[When Played:] Name a card. While this unit is in play, each non-leader card an opponent owns with that name, including those not in play, loses all abilities.\n[Plot]',
    front: { whenPlayed: galenErso },
  },
  {
    card: 'swu-IC27-043',
    name: 'Raddus',
    subtitle: 'Hope of the Resistance',
    text: '[Restore 3]\nWhile this unit is exhausted, cards your opponents play cost [3] more.',
    front: { taxesOpponents: (g, self) => (g.unit(self.id)?.exhausted ? 3 : 0) },
  },
  {
    card: 'swu-LOF-200',
    name: 'Qui-Gon Jinn',
    subtitle: 'The Negotiations Will Be Short',
    text: '[Ambush]\n[When Defeated:] You may choose a non-leader ground unit. Its owner puts it on the top or bottom of their deck.',
    front: {
      whenDefeated: (g, self) => {
        const ids = all(g, (u) => !g.isLeader(u) && u.arena === 'ground')
        const foes = enemy(g, self, (u) => !g.isLeader(u) && u.arena === 'ground')
        const pick = g.chooseOne(self.controller, 'Qui-Gon Jinn: you may choose a non-leader ground unit; its owner puts it on the top or bottom of their deck', ids, {
          optional: true,
          ai: mostThreat(g, foes) ?? foes[0] ?? 'none',
          source: self.def.id,
        })
        if (pick) ownerToDeck(g, self, pick)
      },
    },
  },
  {
    card: 'swu-HMW-078',
    name: 'Qui-Gon Jinn',
    subtitle: "We'll Handle This",
    text: "[Grit]\n[When Played:] You may defeat a unit that attacked your base this phase. If it's a leader unit, defeat this unit.",
    front: {
      whenPlayed: (g, self) => {
        const ids = g.attackedBase(self.controller).filter((id) => g.unit(id) && g.controller(g.unit(id)!) !== self.controller)
        if (!ids.length) return
        const pick = g.chooseOne(self.controller, 'Qui-Gon Jinn: you may defeat a unit that attacked your base this phase', ids, {
          optional: true,
          ai: mostThreat(g, ids) ?? ids[0],
          source: self.def.id,
        })
        if (!pick) return
        const leader = g.isLeader(g.unit(pick)!)
        g.defeat(pick, self)
        if (leader) g.defeat(self.id, self)
      },
    },
  },
  {
    card: 'swu-IC27-163',
    name: 'Bo-Katan Kryze',
    subtitle: 'Right Place, Right Time',
    text: '[Shielded]\n[When Played:] Give each enemy unit -7/-0 for this phase.',
    front: {
      whenPlayed: (g, self) => {
        for (const id of enemy(g, self)) g.buff(id, -7, 0, 'phase')
      },
    },
  },
  // --- Kylo10 green (2026-11-25) ---
  {
    card: 'swu-SEC-082',
    name: 'Chancellor Palpatine',
    subtitle: 'I Am The Senate',
    text: '[When Played:] If you control a leader unit, create 2 Spy tokens and give those tokens [Sentinel] for this phase.\n[Plot]',
    front: {
      whenPlayed: (g, self) => {
        if (!friendly(g, self, (u) => g.isLeader(u)).length) return
        for (let i = 0; i < 2; i++) g.grant(g.createToken(self.controller, 'Spy'), { sentinel: true }, 'phase', self.def.id)
      },
    },
  },
  {
    card: 'swu-IC27-003',
    name: 'Kylo Ren',
    subtitle: 'Supreme Leader',
    text: '[Action [Arrow, discard a card from your hand]:] Give an Experience token to a unit.',
    backText: '[When Deployed:] You may return a unit from your discard pile to your hand.',
    front: {
      actions: [
        {
          label: 'Discard a card: give an Experience token to a unit',
          exhaust: true,
          can: (g, self) => g.player(self.controller).hand.length > 0 && friendly(g, self).length > 0,
          run: (g, self) => {
            const p = self.controller
            kyloDiscard(g, p, self.def.id)
            // With Reforge in hand: the unit it will reforge, one with an Experience token that can
            // still attack, its power up for the upgrade it finds (Craving Power: 5 damage)
            const reforge = g.player(p).hand.some((c) => g.def(c).name === 'Reforge')
            // Else a unit 1 power short of readying at the regroup (Rampart, 3 power): one Experience
            // token readies it every round (the user, 2026-12-04: "it has to give it an xp")
            const stuck = friendly(g, self, (u) => g.regroupShortfall(u) === 1)[0]
            const holder = reforge
              ? friendly(g, self, (u) => g.tokens(u.id, 'Experience') > 0 && g.canAttack(u.id)).sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))[0]
              : stuck
            const pick = g.chooseOne(p, 'Kylo Ren: give an Experience token to a unit', all(g), { ai: holder ?? 'help', ...(holder && { firm: true }), source: self.def.id })
            if (pick) g.giveToken(pick, 'Experience')
          },
        },
      ],
    },
    back: {
      whenDeployed: (g, self) => {
        const p = self.controller
        const ids = g.player(p).discard.filter((c) => g.def(c).type === 'unit').map((c) => c.id)
        if (!ids.length) return
        const dearest = [...ids].sort((a, b) => g.def(g.card(b)!).cost - g.def(g.card(a)!).cost)[0]
        const pick = g.chooseOne(p, 'Kylo Ren: you may return a unit from your discard pile to your hand', ids, { optional: true, ai: dearest, source: self.def.id })
        if (pick) g.fromDiscard(p, pick)
      },
    },
  },
  {
    card: 'swu-LAW-022',
    name: 'Aldhani Garrison',
    text: '[Epic Action:] Play a card from your hand, ignoring 1 of its [Vigilance], [Command], [Aggression], or [Cunning] aspect penalties.',
    front: ignoreOnePenalty('Aldhani Garrison'),
  },
  {
    card: 'swu-HMW-108',
    name: 'The First Legion',
    subtitle: "Vader's Fist",
    text: '[On Attack:] Name a [{Trait}]. Enemy cards, including those not in play, lose that [{Trait}] for this phase.',
    front: {
      onAttack: (g, self) => {
        const foe = g.other(self.controller)
        const pl = g.player(foe)
        const cards = [...pl.hand, ...pl.deck, ...pl.discard, ...pl.resources.map((r) => r.card), ...g.units((u) => u.owner === foe), pl.leader]
        const traits = [...new Set(cards.flatMap((c) => g.def(c).traits))].sort()
        if (!traits.length) return
        // The AI: the trait the enemy cards in play ask for most ("each other friendly [Rebel]"),
        // else the one most of their units have
        const inPlay = g.units((u) => g.controller(u) === foe)
        const texts = [...inPlay.flatMap((u) => [g.def(u), ...u.upgrades.map((x) => g.def(x))]), g.def(pl.leader), g.def(pl.base)].map((d) => `${d.text ?? ''}\n${d.backText ?? ''}`)
        const score = (t: string) => 10 * texts.filter((x) => x.includes(`{${t}}`)).length + inPlay.filter((u) => g.def(u).traits.includes(t)).length
        const wanted = [...traits].sort((a, b) => score(b) - score(a))[0]
        const pick = g.option(self.controller, 'The First Legion: name a trait', traits, { ai: traits.indexOf(wanted), source: self.def.id })
        g.loseTrait(foe, traits[pick])
      },
    },
  },
  {
    card: 'swu-IC27-086',
    name: 'Enfys Nest',
    subtitle: 'No More!',
    text: '[Ambush]\nWhile attacking a unit that costs 3 or less, this unit gets +2/+0 and gains [Overwhelm].',
    front: {
      gives: (g, self, unit) => {
        if (unit.id !== self.id || g.attack?.attacker !== self.id || g.attack.target === 'base') return undefined
        const target = g.unit(g.attack.target)
        return target && g.cost(target) <= 3 ? { power: 2, keywords: { overwhelm: true } } : undefined
      },
    },
  },
  {
    card: 'swu-IC27-056',
    name: 'Allegiant General Pryde',
    subtitle: 'Heartless Efficiency',
    text: '[When Defeated:] Give an Experience token to the friendly unit with the most power.',
    front: {
      whenDefeated: (g, self) => {
        const ids = friendly(g, self, (u) => u.id !== self.id)
        if (!ids.length) return
        const most = Math.max(...ids.map((id) => g.power(g.unit(id)!)))
        const top = ids.filter((id) => g.power(g.unit(id)!) === most)
        const pick =
          top.length > 1
            ? g.chooseOne(self.controller, 'Allegiant General Pryde: give an Experience token to the friendly unit with the most power', top, { ai: 'help', source: self.def.id })
            : top[0]
        if (pick) g.giveToken(pick, 'Experience')
      },
    },
  },
  {
    card: 'swu-SEC-111',
    name: 'Jar Jar Binks',
    subtitle: 'Mesa Propose…',
    text: '[When Played:] You may give another friendly unit [+2/+2] for this phase.\n[Plot]',
    front: {
      whenPlayed: (g, self) => {
        const ids = friendly(g, self, (u) => u.id !== self.id)
        if (!ids.length) return
        // The AI: the unit about to attack, a leader unit just deployed first (Kylo Ren to 7/5,
        // the user, 2026-11-25), else the strongest
        const worth = (id: string) => {
          const u = g.unit(id)!
          return (g.canAttack(id) ? 20 : 0) + (g.isLeader(u) ? 10 : 0) + g.power(u)
        }
        const best = [...ids].sort((a, b) => worth(b) - worth(a))[0]
        const pick = g.chooseOne(self.controller, 'Jar Jar Binks: you may give another friendly unit +2/+2 for this phase', ids, {
          optional: true,
          ai: best,
          firm: true,
          source: self.def.id,
        })
        if (pick) g.buff(pick, 2, 2, 'phase')
      },
    },
  },
  {
    card: 'swu-HMW-134',
    name: 'Zam Wesell',
    subtitle: 'Not What She Seems',
    text: "[Hidden]\nThis unit gains each friendly leader's [{Traits}] except [{Force}], even while she's not in play.",
    front: {
      gives: (g, self, unit) => {
        if (unit.id !== self.id) return undefined
        const traits = g.def(g.player(self.controller).leader).traits.filter((t) => t !== 'Force')
        return traits.length ? { traits } : undefined
      },
    },
  },
  {
    card: 'swu-ASH-135',
    name: 'The Darksaber',
    subtitle: 'Icon of Leadership',
    text: 'Attach to a [{Unique}] non-[{Vehicle}] unit.\nAttached unit is a leader unit and gains the [{Mandalorian}] trait.\nAttached unit gains: "While you are paying costs, this unit provides its aspect icons."',
    front: {
      gives: (_g, self, unit) => (unit.id === self.attachedTo ? { traits: ['Mandalorian'] } : undefined),
    },
  },
  {
    card: 'swu-LOF-105',
    name: 'Oppo Rancisis',
    subtitle: 'Ancient Councilor',
    text: 'This unit gains [Ambush] while another friendly unit has [Ambush]. The same is true for [Grit], [Hidden], [Overwhelm], [Saboteur], [Sentinel], and [Shielded].\nThis unit gains [Raid 2] while another friendly unit has [{Keyword}]Raid{/keyword}. The same is true for [{Keyword}]Restore{/keyword}.',
    front: {
      gives: (g, self, unit) => {
        if (unit.id !== self.id || oppoLooking) return undefined
        oppoLooking = true
        try {
          const others = friendly(g, self, (u) => u.id !== self.id).map((id) => g.keywords(g.unit(id)!))
          const has = (k: keyof Keywords) => others.some((kw) => !!kw[k])
          const keywords: Keywords = {}
          for (const k of ['ambush', 'grit', 'hidden', 'overwhelm', 'saboteur', 'sentinel', 'shielded'] as const) if (has(k)) keywords[k] = true
          if (has('raid')) keywords.raid = 2
          if (has('restore')) keywords.restore = 2
          return Object.keys(keywords).length ? { keywords } : undefined
        } finally {
          oppoLooking = false
        }
      },
    },
  },
  {
    card: 'swu-LOF-082',
    name: 'Vaneé',
    subtitle: 'I Live to Serve',
    text: '[When Played/On Attack:] You may defeat an Experience token on a friendly unit. If you do, give an Experience token to a friendly unit.',
    front: {
      whenPlayed: (g, self) => vanee(g, self),
      onAttack: (g, self) => vanee(g, self),
    },
  },
  {
    card: 'swu-ASH-097',
    name: 'Moff Gideon',
    subtitle: 'Remnant Commander',
    text: '[Sentinel]\n[When Defeated:] You may return a non-[{Unique}] [{Imperial}] unit from your discard pile to your hand.',
    front: {
      whenDefeated: (g, self) => {
        const p = self.controller
        const ids = g.player(p).discard.filter((c) => g.def(c).type === 'unit' && !g.def(c).unique && g.hasTrait(c, 'Imperial')).map((c) => c.id)
        if (!ids.length) return
        const dearest = [...ids].sort((a, b) => g.def(g.card(b)!).cost - g.def(g.card(a)!).cost)[0]
        const pick = g.chooseOne(p, 'Moff Gideon: you may return a non-unique Imperial unit from your discard pile to your hand', ids, { optional: true, ai: dearest, source: self.def.id })
        if (pick) g.fromDiscard(p, pick)
      },
    },
  },
  {
    card: 'swu-LOF-091',
    name: 'Craving Power',
    text: "Attach to a friendly unit.\n[When Played:] Deal damage to an enemy unit equal to attached unit's power.",
    front: {
      whenPlayed: (g, self) => {
        const host = self.attachedTo ? g.unit(self.attachedTo) : undefined
        const ids = enemy(g, self)
        if (!host || !ids.length) return
        const amount = g.power(host)
        const pick = g.chooseOne(self.controller, `Craving Power: deal ${amount} damage to an enemy unit`, ids, { ai: bestHit(g, self, ids, amount) ?? 'harm', source: self.def.id })
        if (pick) g.damage(pick, amount, self)
      },
    },
  },
  {
    card: 'swu-HMW-114',
    name: 'Breach',
    text: 'A friendly unit deals damage equal to its power to an enemy unit in its arena. If the friendly unit has [Overwhelm], deal deal excess damage to an enemy base.',
    front: {
      play: (g, self) => {
        const p = self.controller
        const pairs = friendly(g, self, (u) => g.power(u) > 0).flatMap((f) => enemy(g, self, (e) => e.arena === g.unit(f)!.arena).map((e) => ({ f, e })))
        if (!pairs.length) return
        // The AI: the dearest unit it defeats, else the most threatening, by its strongest unit
        const worth = ({ f, e }: { f: string; e: string }) => {
          const from = g.unit(f)!
          const to = g.unit(e)!
          const kills = g.power(from) >= g.hp(to) - to.damage && !g.tokens(e, 'Shield')
          return (kills ? 100 + 10 * g.cost(to) : readyThreat(g, e)) + (kills ? -0.1 : 0.1) * g.power(from)
        }
        const best = [...pairs].sort((a, b) => worth(b) - worth(a))[0]
        const f = g.chooseOne(p, 'Breach: a friendly unit deals damage equal to its power', [...new Set(pairs.map((x) => x.f))], { ai: best.f, firm: true, source: self.def.id })
        const from = f ? g.unit(f) : undefined
        if (!from) return
        const amount = g.power(from)
        const targets = enemy(g, self, (u) => u.arena === from.arena)
        const e = g.chooseOne(p, `Breach: ${g.name(from.id)} deals ${amount} damage to an enemy unit in its arena`, targets, {
          ai: best.f === f ? best.e : (bestHit(g, self, targets, amount) ?? 'harm'),
          source: self.def.id,
        })
        const to = e ? g.unit(e) : undefined
        if (!to) return
        const left = g.tokens(to.id, 'Shield') ? Infinity : g.hp(to) - to.damage
        const source = { id: from.id, controller: p, def: g.def(from) }
        const overwhelm = !!g.keywords(from).overwhelm
        g.damage(to.id, amount, source)
        if (overwhelm && amount > left) g.damage(baseOf(g.other(p)), amount - left, source)
      },
    },
  },
  {
    card: 'swu-IC27-063',
    name: "Kylo's TIE Silencer",
    subtitle: 'Follow My Lead',
    text: '[Restore 1]\n[When this unit is discarded from your hand:] For this phase, you may play it from your discard pile (paying its cost).',
    front: {
      discardPlay: (g, self) => g.discardedFromHandThisPhase(self.id),
    },
  },
  {
    card: 'swu-IC27-087',
    name: 'Issue a Command',
    text: "Reveal the top card of your deck. If it's a unit, draw it.\nGive an Experience token to a friendly unit.\nResource this event.",
    front: {
      toResources: true,
      play: (g, self) => {
        const p = self.controller
        const [top] = g.top(p, 1)
        if (top) {
          g.log(`${g.player(p).name} reveals ${g.def(top).name}`, p)
          if (g.def(top).type === 'unit') g.draw(p, 1)
        }
        const pick = g.chooseOne(p, 'Issue a Command: give an Experience token to a friendly unit', friendly(g, self), { ai: 'help', source: self.def.id })
        if (pick) g.giveToken(pick, 'Experience')
      },
    },
  },
  // --- Kylo10 blue reforge (2026-11-25) ---
  {
    card: 'swu-ASH-115',
    name: 'The Student Guides the Master',
    text: 'Give a friendly unit +1/+0 for this phase for each other friendly unit with less power than it.',
    front: {
      play: (g, self) => {
        const ids = friendly(g, self)
        if (!ids.length) return
        const bonus = (id: string) => friendly(g, self, (u) => u.id !== id && g.power(u) < g.power(g.unit(id)!)).length
        // The AI: the unit about to attack that gains most, a leader unit first
        const worth = (id: string) => bonus(id) + (g.canAttack(id) ? 10 : 0) + (g.isLeader(g.unit(id)!) ? 0.5 : 0)
        const best = [...ids].sort((a, b) => worth(b) - worth(a))[0]
        const pick = g.chooseOne(self.controller, 'The Student Guides the Master: give a friendly unit +1/+0 for each other friendly unit with less power', ids, { ai: best, firm: true, source: self.def.id })
        if (pick && bonus(pick)) g.buff(pick, bonus(pick), 0, 'phase')
      },
    },
  },
  {
    card: 'swu-LOF-062',
    name: 'Axe Woves',
    subtitle: 'Accomplished Warrior',
    text: '[Shielded]\nThis unit gets [+1/+1] for each upgrade on him.',
    front: {
      gives: (_g, self, unit) => (unit.id === self.id && unit.upgrades.length ? { power: unit.upgrades.length, hp: unit.upgrades.length } : undefined),
    },
  },
  {
    card: 'swu-ASH-090',
    name: 'Reforge',
    text: 'Defeat an upgrade on a friendly unit. If you do, search the top 8 cards of your deck for an upgrade that can attach to that unit, reveal it, and play it on that unit. It costs [4] less.',
    front: {
      play: (g, self) => {
        const p = self.controller
        const upgrades = g.upgrades().filter((u) => u.unit && g.controller(u.unit) === p)
        if (!upgrades.length) return
        // The AI: the upgrade worth least (a token: the Experience given on turn 1), on a unit that
        // can still attack, the strongest, which gets the new one (the user, 2026-11-25)
        const worth = (u: (typeof upgrades)[number]) =>
          (g.def(u).token ? (g.def(u).name === 'Shield' ? 1.5 : 1) : g.def(u).cost) - 0.1 * g.power(u.unit!) - (g.canAttack(u.unit!.id) ? 2 : 0)
        const cheapest = [...upgrades].sort((a, b) => worth(a) - worth(b))[0]
        // The unit first, then which of its upgrades (the user, 2026-11-26: clearer than every
        // upgrade at once); one upgrade on it is that one
        const holders = [...new Set(upgrades.map((u) => u.unit!.id))]
        const holder = g.chooseOne(p, 'Reforge: choose a friendly unit with an upgrade', holders, { ai: cheapest.unit!.id, source: self.def.id })
        const on = upgrades.filter((u) => u.unit!.id === holder)
        if (!on.length) return
        const best = [...on].sort((a, b) => worth(a) - worth(b))[0]
        const pick =
          on.length === 1 ? on[0].id : g.chooseOne(p, `Reforge: defeat an upgrade on ${g.name(holder!)}`, on.map((u) => u.id), { ai: best.id, source: self.def.id })
        const chosen = upgrades.find((u) => u.id === pick)
        if (!chosen?.unit) return
        const unitId = chosen.unit.id
        g.defeatUpgrade(chosen.id)
        if (!g.unit(unitId)) return
        const top = g.top(p, 8)
        const found = top.filter((c) => g.def(c).type === 'upgrade' && g.attachable(p, g.def(c), [unitId]).length).map((c) => c.id)
        // Craving Power while there is an enemy unit to hit (1 resource), else The Darksaber (a
        // leader unit, out of reach of much removal), else the dearest
        const rank = (id: string) => {
          const d = g.def(g.card(id)!)
          return (d.name === 'Craving Power' && enemy(g, self).length ? 100 : 0) + (d.name === 'The Darksaber' ? 50 : 0) + d.cost
        }
        const dearest = [...found].sort((a, b) => rank(b) - rank(a))[0]
        const text = found.length ? 'Reforge: search the top 8 cards of your deck for an upgrade to play on that unit (it costs 4 less)' : 'Reforge: no upgrade for that unit in the top 8 cards of your deck'
        const take = g.chooseOne(p, text, found, { ai: dearest, source: self.def.id, seen: top.map((c) => c.id) })
        if (take) {
          g.reveal(p, [take], self)
          if (!g.playCard(p, take, { discount: 4, onto: [unitId], prefer: unitId })) g.drawCard(p, take)
        } else g.log('Reforge finds nothing', p)
        g.shuffleToBottom(p, g.top(p, 8).filter((c) => top.some((t) => t.id === c.id)).map((c) => c.id))
      },
    },
  },
  {
    card: 'swu-LOF-070',
    name: 'Anakin Skywalker',
    subtitle: 'Champion of Mortis',
    text: '[When Played:] If there is a [Heroism] card in your discard pile, you may give a unit -3/-3 for this phase.\n[When Played:] If there is a [Villainy] card in your discard pile, you may give a unit -3/-3 for this phase.',
    front: {
      whenPlayed: (g, self) => {
        const discard = g.player(self.controller).discard
        const aspects = (['Heroism', 'Villainy'] as Aspect[]).filter((a) => discard.some((c) => g.def(c).aspects.includes(a)))
        const plan = anakinPlan(g, self, aspects.length)
        aspects.forEach((aspect, i) => {
          const target = [plan[i], ...plan].find((id) => id && g.unit(id))
          shrinkOn(g, self, 3, `Anakin Skywalker (${aspect}): you may give a unit -3/-3 for this phase`, target)
        })
      },
    },
  },
  {
    card: 'swu-HMW-064',
    name: 'Scorch',
    subtitle: 'Imperial Commando',
    text: '[On Attack:] You may deal 1 damage to an upgrade unit.',
    front: {
      onAttack: (g, self) => {
        const ids = all(g, (u) => u.upgrades.length > 0)
        if (!ids.length) return
        const pick = g.chooseOne(self.controller, 'Scorch: you may deal 1 damage to an upgraded unit', ids, { optional: true, ai: bestHit(g, self, ids, 1) ?? undefined, source: self.def.id })
        if (pick) g.damage(pick, 1, self)
      },
    },
  },
  {
    card: 'swu-LAW-129',
    name: 'Mastery',
    text: 'This upgrade costs [1] less to play on a [{Unique}] unit.',
    front: {
      costsLessOnto: (g, _p, unit) => (g.def(unit).unique ? 1 : 0),
    },
  },
  {
    card: 'swu-JTL-088',
    name: 'Captain Phasma',
    subtitle: 'On My Command',
    text: '[When Played/On Attack:] You may give another {first order} unit [+2/+2] for this phase.',
    front: {
      whenPlayed: (g, self) => phasma(g, self),
      onAttack: (g, self) => phasma(g, self),
    },
  },
  {
    card: 'swu-LOF-059',
    name: 'Nightsister Warrior',
    text: '[When Defeated:] Draw a card.',
    front: {
      whenDefeated: (g, self) => g.draw(self.controller, 1),
    },
  },
  {
    card: 'swu-LOF-031',
    name: 'Karis',
    subtitle: "We Don't Like Strangers",
    text: '[When Defeated:] You may use the Force. If you do, give a unit -2/-2 for this phase.',
    front: {
      whenDefeated: (g, self) => {
        const p = self.controller
        if (!g.hasForce(p)) return
        const target = shrinkTarget(g, self, 2)
        if (!g.may(p, 'Karis: use the Force to give a unit -2/-2 for this phase?', { yes: 'Use the Force', no: 'Keep it', ai: !!target, source: self.def.id })) return
        if (g.useForce(p)) shrink(g, self, 2, 'Karis: give a unit -2/-2 for this phase', false)
      },
    },
  },
  {
    card: 'swu-LOF-102',
    name: "Yoda's Lightsaber",
    text: 'Attach to a non-[{Vehicle}] unit.\n[When Played:] You may use the [{Force}]. If you do, heal 3 damage from a base.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        if (!g.hasForce(p)) return
        // The AI heals its own base when it has taken damage
        // ... unless a card in hand wants the Force (Darth Tyranus, Talzin's Assassin)
        const own = g.player(p).base.damage > 0 && !g.player(p).hand.some((c) => /the Force is with you, this unit gains|use the Force/i.test(g.def(c).text ?? ''))
        if (!g.may(p, "Yoda's Lightsaber: use the Force to heal 3 damage from a base?", { yes: 'Use the Force', no: 'Keep it', ai: own, source: self.def.id })) return
        if (!g.useForce(p)) return
        const pick = g.chooseOne(p, "Yoda's Lightsaber: heal 3 damage from a base", [baseOf(p), baseOf(g.other(p))], { ai: baseOf(p), source: self.def.id })
        if (pick) g.heal(pick, 3, self)
      },
    },
  },
  {
    card: 'swu-SEC-052',
    name: 'Diplomatic Immunity',
    text: 'Attached unit gains: "[When this unit is attacked:] You may disclose [Vigilance][Vigilance][Heroism][Heroism] (reveal cards from your hand with these aspect icons among them). If you do, the attacker gets -2/-0 for this attack."',
    front: {
      attachedWhenDefending: (g, self) => {
        if (!self.other || !g.unit(self.other)) return
        if (!disclose(g, self, ['Vigilance', 'Vigilance', 'Heroism', 'Heroism'])) return
        g.log(`${g.name(self.other)} gets -2/-0 for this attack`, self.controller)
        g.buff(self.other, -2, 0, 'attack')
      },
    },
  },
  // --- 2026-11-26 ---
  {
    card: 'swu-LOF-020',
    name: 'Nightsister Lair',
    text: '[When a friendly [{Force}] unit attacks:] The Force is with you.',
    front: {
      triggersIf: {
        whenFriendlyAttacks: (g, self) => {
          const unit = self.other ? g.unit(self.other) : undefined
          return !!unit && g.hasTrait(unit, 'Force') && !g.hasForce(self.controller)
        },
      },
      whenFriendlyAttacks: (g, self) => g.forceIsWith(self.controller),
    },
  },
  {
    card: 'swu-LOF-231',
    name: 'Darth Tyranus',
    subtitle: 'Servant of Sidious',
    text: '[Shielded]\nWhile the Force is with you, this unit gains [Ambush].',
    front: {
      gives: (g, self, unit) => (unit.id === self.id && g.hasForce(self.controller) ? { keywords: { ambush: true } } : undefined),
    },
  },
  {
    card: 'swu-LOF-035',
    name: "Talzin's Assassin",
    text: '[When Played:] You may use the Force. If you do, give a unit -3/-3 for this phase.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        if (!g.hasForce(p)) return
        // The AI: when the -3/-3 defeats an enemy unit, or takes 3 power off one with 4 or more
        const target = shrinkTarget(g, self, 3) ?? enemy(g, self, (u) => g.power(u) >= 4).sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))[0]
        if (!g.may(p, "Talzin's Assassin: use the Force to give a unit -3/-3 for this phase?", { yes: 'Use the Force', no: 'Keep it', ai: !!target, source: self.def.id })) return
        if (!g.useForce(p)) return
        shrinkOn(g, self, 3, "Talzin's Assassin: give a unit -3/-3 for this phase", target)
      },
    },
  },
  {
    card: 'swu-LOF-229',
    name: 'Kylo Ren',
    subtitle: 'I Know Your Story',
    text: '[Overwhelm]\n[When you play an upgrade on this unit:] You may use the Force. If you do, draw a card.',
    front: {
      whenUpgradePlayedOn: (g, self) => {
        const p = self.controller
        if (!g.hasForce(p)) return
        // The AI draws, unless a card in hand wants the Force (Darth Tyranus, Talzin's Assassin)
        const keep = g.player(p).hand.some((c) => /the Force is with you, this unit gains|use the Force/i.test(g.def(c).text ?? ''))
        if (!g.may(p, 'Kylo Ren: use the Force to draw a card?', { yes: 'Use the Force', no: 'Keep it', ai: !keep, source: self.def.id })) return
        if (g.useForce(p)) g.draw(p, 1)
      },
    },
  },
  // --- Thorrk's Lando data vault (swuforge.com/decks/cmwm1475n0kbw01k6pk7tz53d), 2026-11-26 ---
  {
    // Its deck size is checked as the deck is built, not in a game
    card: 'swu-JTL-024',
    name: 'Data Vault',
    text: 'Your minimum deck size is increased by 10 cards.',
    front: {},
  },
  {
    card: 'swu-IC27-070',
    name: 'C-3PO',
    subtitle: 'Impulse Buy',
    text: '[Action [Arrow]:] Give an Experience token to another unit. Then, if it has 6 or more power, draw a card.',
    front: {
      actions: [
        {
          label: 'Experience token to another unit, a card at 6 power',
          exhaust: true,
          can: (g, self) => all(g).some((id) => id !== self.id),
          run: (g, self) => {
            const ids = all(g).filter((id) => id !== self.id)
            // The AI: a friendly unit it lifts to 6 power (a card too), else its strongest one
            const mine = friendly(g, self, (u) => u.id !== self.id)
            const draws = mine.filter((id) => g.power(g.unit(id)!) + 1 >= 6)
            const best = [...(draws.length ? draws : mine)].sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))[0]
            const pick = g.chooseOne(self.controller, 'C-3PO: give an Experience token to another unit', ids, { ai: best ?? 'help', ...(best && { firm: true }), source: self.def.id })
            if (!pick) return
            g.giveToken(pick, 'Experience')
            const unit = g.unit(pick)
            if (unit && g.power(unit) >= 6) g.draw(self.controller, 1)
          },
        },
      ],
    },
  },
  {
    card: 'swu-JTL-201',
    name: 'Ahsoka Tano',
    subtitle: 'Chasing Whispers',
    text: "[When Played:] An opponent discards a card from their hand. If it's a unit, you may exhaust a unit.",
    front: {
      whenPlayed: (g, self) => {
        const foe = g.other(self.controller)
        const hand = g.player(foe).hand.map((c) => c.id)
        if (!hand.length) return
        const [card] = g.choose(foe, 'Ahsoka Tano: discard a card from your hand', hand, { min: 1, max: 1, ai: 'discard', source: self.def.id })
        if (!card) return
        const unit = g.def(g.card(card)!).type === 'unit'
        g.discard(foe, card)
        if (!unit) return
        // The AI exhausts the enemy unit that would hit hardest
        const ready = enemy(g, self, (u) => !u.exhausted)
        const pick = g.chooseOne(self.controller, 'Ahsoka Tano: you may exhaust a unit', all(g), { optional: true, ai: mostThreat(g, ready) ?? 'none', source: self.def.id })
        if (pick) g.exhaust(pick)
      },
    },
  },
  {
    card: 'swu-JTL-207',
    name: 'Jam Communications',
    text: "Look at an opponent's hand and discard an event from it.",
    front: {
      play: (g, self) => {
        const p = self.controller
        const foe = g.other(p)
        const hand = g.player(foe).hand
        g.log(`${g.player(p).name} looks at ${g.player(foe).name}'s hand`, p)
        const events = hand.filter((c) => g.def(c).type === 'event').map((c) => c.id)
        // The AI takes their dearest event
        const dearest = [...events].sort((a, b) => g.def(g.card(b)!).cost - g.def(g.card(a)!).cost)[0]
        const pick = g.chooseOne(p, events.length ? 'Jam Communications: discard an event from their hand' : 'Jam Communications: no event in their hand', events, {
          ai: dearest ?? 'none',
          source: self.def.id,
          seen: hand.map((c) => c.id),
        })
        if (pick) g.discard(foe, pick)
      },
    },
  },
  {
    // "Opponents can't take control of this unit": nothing in these decks takes control
    card: 'swu-LAW-149',
    name: 'Rey',
    subtitle: 'Skywalker',
    text: "Opponents can't take control of this unit.\nThis unit can't be defeated by enemy card abilities.",
    front: {
      cantBeDefeatedByEnemyAbilities: true,
    },
  },
  {
    card: 'swu-SEC-209',
    name: 'The Mandalorian',
    subtitle: 'Cleaning Up Nevarro',
    text: '[Ambush]\n[When this unit attacks and defeats a unit:] You may choose an enemy non-leader unit. This unit captures it.',
    front: {
      whenAttackDefeats: (g, self) => {
        if (!g.unit(self.id)) return
        const ids = enemy(g, self, (u) => !g.isLeader(u))
        if (!ids.length) return
        const pick = g.chooseOne(self.controller, 'The Mandalorian: you may choose an enemy non-leader unit for him to capture', ids, { optional: true, ai: 'harm', source: self.def.id })
        if (pick) g.capture(self.id, pick)
      },
    },
  },
  // --- Thorrk's Piett Red (swuforge.com/decks/cmwt6zc640jlc01o1qaldkkpx), 2026-11-26 ---
  {
    card: 'swu-JTL-005',
    name: 'Admiral Piett',
    subtitle: 'Commanding the Armada',
    text: '[Action [Arrow]:] Play a {capital ship} unit from your hand. It costs [1] less.',
    backText: 'Each {capital ship} unit you play costs [2] less.',
    front: {
      actions: [
        {
          label: 'play a Capital Ship unit for 1 less',
          exhaust: true,
          can: (g, self) => capitalShips(g, self.controller).some((id) => g.canPlay(self.controller, id, { discount: 1 })),
          run: (g, self) => {
            const p = self.controller
            const ids = capitalShips(g, p).filter((id) => g.canPlay(p, id, { discount: 1 }))
            const pick = g.chooseOne(p, 'Admiral Piett: play a Capital Ship unit from your hand for 1 less', ids, { ai: 'best', source: self.def.id })
            if (pick) g.playCard(p, pick, { discount: 1 })
          },
        },
      ],
    },
    back: {
      costsLess: (_g, _self, card) => (card.type === 'unit' && card.traits.includes('Capital Ship') ? 2 : 0),
    },
  },
  {
    card: 'swu-ASH-118',
    name: '8D8',
    subtitle: "Daimyo's Majordomo",
    text: '[Hidden]\n[Action [Arrow]:] Deal 1 damage to another friendly unit. If you do, search the top 5 cards of your deck for a unit, reveal it, and draw it.',
    front: {
      actions: [
        {
          label: '1 damage to another friendly unit, a unit from the top 5',
          exhaust: true,
          can: (g, self) => friendly(g, self, (u) => u.id !== self.id).length > 0,
          run: (g, self) => {
            const p = self.controller
            // The AI: the friendly unit with the most HP to spare (no Shield token to lose)
            const ids = friendly(g, self, (u) => u.id !== self.id)
            const spare = (id: string) => {
              const u = g.unit(id)!
              return g.hp(u) - u.damage - (g.tokens(id, 'Shield') ? 3 : 0) - (g.isLeader(u) ? 2 : 0)
            }
            const best = [...ids].sort((a, b) => spare(b) - spare(a))[0]
            const pick = g.chooseOne(p, '8D8: deal 1 damage to another friendly unit', ids, { ai: best, firm: true, source: self.def.id })
            if (!pick || !g.damage(pick, 1, self)) return
            // The AI fixes its curve: the dearest unit it can pay for next round, else the cheapest
            const next = g.player(p).resources.length + 1
            const offCurve = ((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.AI_OFF ?? '').includes('8d8')
            searchDraw(g, self, 5, (c) => g.def(c).type === 'unit', 'a unit', offCurve ? undefined : (ids) => {
              const costs = ids.map((id) => ({ id, cost: g.def(g.card(id)!).cost }))
              return [...costs].filter((c) => c.cost <= next).sort((a, b) => b.cost - a.cost)[0]?.id ?? [...costs].sort((a, b) => a.cost - b.cost)[0]?.id
            })
          },
        },
      ],
    },
  },
  {
    card: 'swu-ASH-099',
    name: 'Gozanti Assault Carrier',
    text: '[Support]\n[On Attack:] This unit gains [Sentinel] for this phase.',
    front: {
      onAttack: (g, self) => {
        if (g.unit(self.id)) g.grant(self.id, { sentinel: true }, 'phase')
      },
    },
  },
  {
    card: 'swu-HMW-247',
    name: 'Surveillance Cruiser',
    text: '[When Played:] If an opponent controls an [{Endor}], [{Kashyyyk}], [{Naboo}], or [{Tatooine}] base, draw a card.',
    front: {
      whenPlayed: (g, self) => {
        const base = g.def(g.player(g.other(self.controller)).base)
        if (['Endor', 'Kashyyyk', 'Naboo', 'Tatooine'].some((t) => base.traits.includes(t))) g.draw(self.controller, 1)
      },
    },
  },
  {
    card: 'swu-IC27-129',
    name: 'DRK-1 Probe Droid',
    text: '[When Played:] You may defeat a non-[{Unique}] upgrade.',
    front: {
      whenPlayed: (g, self) => {
        const ups = g.upgrades().filter((u) => u.unit && !g.def(u).unique)
        if (!ups.length) return
        // The AI: an enemy upgrade, the dearest card first, then a Shield token, then Experience
        const worth = (u: (typeof ups)[number]) => (g.def(u).token ? (g.def(u).name === 'Shield' ? 2.5 : 1) : 2 + g.def(u).cost)
        const theirs = ups.filter((u) => u.controller !== self.controller).sort((a, b) => worth(b) - worth(a))
        const pick = g.chooseOne(self.controller, 'DRK-1 Probe Droid: you may defeat a non-unique upgrade', ups.map((u) => u.id), { optional: true, ai: theirs[0]?.id ?? 'none', source: self.def.id })
        if (pick) g.defeatUpgrade(pick)
      },
    },
  },
  {
    card: 'swu-IC27-136',
    name: 'Open Fire',
    text: 'Deal 4 damage to a unit.',
    front: {
      play: (g, self) => {
        const pick = g.chooseOne(self.controller, 'Open Fire: deal 4 damage to a unit', all(g), { ai: bestHit(g, self, enemy(g, self), 4) ?? 'harm', source: self.def.id })
        if (pick) g.damage(pick, 4, self)
      },
    },
  },
  {
    card: 'swu-IC27-068',
    name: 'Devastator',
    subtitle: "Lord Vader's Flagship",
    text: '[Overwhelm]\n[When Played:] Search the top 5 cards of your deck for a [Villainy] unit that costs 12 or less and play it for free.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const top = g.top(p, 5)
        const units = top.filter((c) => g.def(c).type === 'unit' && g.def(c).aspects.includes('Villainy') && g.def(c).cost <= 12 && g.canPlay(p, c.id, { free: true })).map((c) => c.id)
        // The AI: the dearest, unless it is racing: then what holds off damage (the user,
        // 2026-11-26): the other Devastator when its 4 indirect damage defeats an enemy unit, a
        // Sentinel (Moff Gideon), Interrogation Droid's exhaust
        const byCost = [...units].sort((a, b) => g.def(g.card(b)!).cost - g.def(g.card(a)!).cost)
        const base = g.player(p).base
        const left = g.def(base).hp - base.damage
        const foes = enemy(g, self)
        const racing = foes.reduce((sum, id) => sum + g.power(g.unit(id)!), 0) * 2 >= left
        const text = (id: string) => g.def(g.card(id)!).text ?? ''
        const kills = foes.some((id) => !g.isLeader(g.unit(id)!) && g.hp(g.unit(id)!) - g.unit(id)!.damage <= 4)
        const defensive =
          (kills ? byCost.find((id) => /Deal 4 indirect damage to each opponent/.test(text(id))) : undefined) ??
          byCost.find((id) => g.def(g.card(id)!).keywords.sentinel) ??
          byCost.find((id) => /^\[When Played:\] Exhaust an enemy unit/.test(text(id)))
        const off = ((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.AI_OFF ?? '').includes('devpick')
        const dearest = racing && defensive && !off ? defensive : byCost[0]
        const pick = g.chooseOne(p, 'Devastator: a Villainy unit from the top 5 cards of your deck to play for free', units, { ai: dearest ?? 'none', source: self.def.id, seen: top.map((c) => c.id) })
        if (pick) {
          g.reveal(p, [pick], self)
          g.playCard(p, pick, { free: true })
        } else g.log('Devastator finds no Villainy unit to play', p)
        g.shuffleToBottom(p, top.filter((c) => c.id !== pick && g.player(p).deck.some((d) => d.id === c.id)).map((c) => c.id))
      },
    },
  },
  {
    card: 'swu-JTL-131',
    name: 'Turbolaser Salvo',
    text: 'Choose an arena. A friendly space unit deals damage equal to its power to each enemy unit in that arena.',
    front: {
      play: (g, self) => {
        const p = self.controller
        const ships = friendly(g, self, (u) => u.arena === 'space')
        if (!ships.length) return
        // The AI: the arena and ship that defeat the most enemy cost
        const arenas = ['ground', 'space'] as const
        const score = (arena: (typeof arenas)[number], power: number) =>
          enemy(g, self, (u) => u.arena === arena).reduce((sum, id) => {
            const u = g.unit(id)!
            return sum + (g.hp(u) - u.damage <= power && !g.tokens(id, 'Shield') ? g.cost(u) + 1 : Math.min(power, g.hp(u) - u.damage) * 0.2)
          }, 0)
        const power = Math.max(...ships.map((id) => g.power(g.unit(id)!)))
        const best = score('space', power) > score('ground', power) ? 1 : 0
        const arena = arenas[g.option(p, 'Turbolaser Salvo: choose an arena', ['Ground', 'Space'], { ai: best, source: self.def.id })]
        const strongest = [...ships].sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))[0]
        const ship = g.chooseOne(p, 'Turbolaser Salvo: a friendly space unit to deal its power in damage', ships, { ai: strongest, firm: true, source: self.def.id })
        if (!ship) return
        const amount = g.power(g.unit(ship)!)
        g.together(() => {
          for (const id of enemy(g, self, (u) => u.arena === arena)) if (g.unit(id)) g.damage(id, amount, { ...self, id: ship })
        })
      },
    },
  },
  {
    card: 'swu-JTL-143',
    name: 'Devastator',
    subtitle: 'Hunting the Rebellion',
    text: 'You assign all indirect damage you deal to opponents.\n[When Played:] Deal 4 indirect damage to each opponent.',
    front: {
      assignsIndirect: true,
      whenPlayed: (g, self) => g.indirect(g.other(self.controller), 4, self),
    },
  },
  {
    card: 'swu-JTL-181',
    name: 'Planetary Bombardment',
    text: 'Deal 8 indirect damage to a player. If you control a {capital ship} unit, deal 12 indirect damage instead.',
    front: {
      play: (g, self) => {
        const p = self.controller
        const amount = friendly(g, self, (u) => g.hasTrait(u, 'Capital Ship')).length ? 12 : 8
        const who = g.option(p, `Planetary Bombardment: deal ${amount} indirect damage to a player`, [g.player(g.other(p)).name, g.player(p).name], { ai: 0, source: self.def.id })
        g.indirect(who === 0 ? g.other(p) : p, amount, self)
      },
    },
  },
  {
    card: 'swu-JTL-089',
    name: 'The Invisible Hand',
    subtitle: 'Crawling with Vultures',
    text: '[When Played/When this unit completes an attack:] You may search the top 8 cards of your deck for a [{Droid}] unit, reveal it, and draw it. If it costs 2 or less, you may play it for free.',
    front: {
      whenPlayed: (g, self) => invisibleHand(g, self),
      afterAttack: (g, self) => invisibleHand(g, self),
    },
  },
  {
    card: 'swu-LAW-058',
    name: 'Honor-Bound Partisan',
    text: '[When Played:] Deal 1 damage to a base.\n[When Defeated:] The next unit you play this phase costs [1] less.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const pick = g.chooseOne(p, 'Honor-Bound Partisan: deal 1 damage to a base', [baseOf(g.other(p)), baseOf(p)], { ai: baseOf(g.other(p)), firm: true, source: self.def.id })
        if (pick) g.damage(pick, 1, self)
      },
      whenDefeated: (g, self) => g.discountNext(self.controller, ':unit', 1),
    },
  },
  {
    card: 'swu-LAW-075',
    name: 'Interrogation Droid',
    text: '[When Played:] Exhaust an enemy unit. If you do, and that unit costs 3 or less, its controller discards a card from their hand.',
    front: {
      whenPlayed: (g, self) => {
        const ids = enemy(g, self, (u) => !u.exhausted)
        if (!ids.length) return
        // The AI: a ready one that costs 3 or less (a card discarded too), else the one that hits hardest
        const cheap = ids.filter((id) => g.cost(g.unit(id)!) <= 3)
        const pick = g.chooseOne(self.controller, 'Interrogation Droid: exhaust an enemy unit', ids, { ai: mostThreat(g, cheap.length ? cheap : ids) ?? 'harm', source: self.def.id })
        if (!pick) return
        g.exhaust(pick)
        const unit = g.unit(pick)
        if (unit && g.cost(unit) <= 3) g.discardChosen(g.controller(unit), 1, 'Interrogation Droid: discard a card from your hand', self.def.id)
      },
    },
  },
  {
    card: 'swu-SEC-110',
    name: 'GNK Power Droid',
    text: '[On Attack:] The next unit you play this phase costs [1] less.',
    front: {
      onAttack: (g, self) => g.discountNext(self.controller, ':unit', 1),
    },
  },
  {
    card: 'swu-SEC-180',
    name: "Let's Call It War",
    text: 'Deal 3 damage to a unit. Then, if you have the initiative, you may deal 2 damage to another unit in the same arena.',
    front: {
      play: (g, self) => {
        const p = self.controller
        const pick = g.chooseOne(p, "Let's Call It War: deal 3 damage to a unit", all(g), { ai: bestHit(g, self, enemy(g, self), 3) ?? 'harm', source: self.def.id })
        if (!pick) return
        const arena = g.unit(pick)!.arena
        g.damage(pick, 3, self)
        if (g.state.initiative !== p) return
        const others = all(g, (u) => u.id !== pick && u.arena === arena)
        if (!others.length) return
        const target = bestHit(g, self, enemy(g, self, (u) => u.id !== pick && u.arena === arena), 2)
        const second = g.chooseOne(p, "Let's Call It War: you may deal 2 damage to another unit in the same arena", others, { optional: true, ai: target ?? 'none', source: self.def.id })
        if (second) g.damage(second, 2, self)
      },
    },
  },
  // --- Luke Thermal oscillator (swudb.com/deck/wkbIVTYIXD), 2026-11-26 ---
  {
    // Its deck size is checked as the deck is built, not in a game
    card: 'swu-JTL-025',
    name: 'Thermal Oscillator',
    text: 'Your minimum deck size is decreased by 5 cards.',
    front: {},
  },
  {
    card: 'swu-IC27-123',
    name: 'Jyn Erso',
    subtitle: "Her Father's Revenge",
    text: '[Saboteur]\n[When Played:] Ready up to 3 units with combined cost 7 or less. They each gain [Saboteur] for this phase.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const ids = all(g, (u) => u.exhausted && u.id !== self.id && g.cost(u) <= 7)
        if (!ids.length) return
        // The AI: its exhausted units with the most power for 7 cost, up to 3
        const mine = friendly(g, self, (u) => u.exhausted && u.id !== self.id && g.cost(u) <= 7)
        let best: string[] = []
        let bestPower = 0
        const walk = (from: number, picked: string[], cost: number, power: number) => {
          if (power > bestPower) [best, bestPower] = [picked, power]
          if (picked.length === 3) return
          for (let i = from; i < mine.length; i++) {
            const u = g.unit(mine[i])!
            if (cost + g.cost(u) <= 7) walk(i + 1, [...picked, mine[i]], cost + g.cost(u), power + g.power(u))
          }
        }
        walk(0, [], 0, 0)
        const picks = g.choose(p, 'Jyn Erso: ready up to 3 units with combined cost 7 or less', ids, { min: 0, max: 3, ai: best.length ? `ids:${best.join(',')}` : 'none', source: self.def.id })
        let spent = 0
        for (const id of picks) {
          const u = g.unit(id)
          if (!u || spent + g.cost(u) > 7) continue
          spent += g.cost(u)
          g.ready(id)
          g.grant(id, { saboteur: true }, 'phase')
        }
      },
    },
  },
  {
    card: 'swu-LAW-183',
    name: 'B-Wing Skirmisher',
    text: '[When Played:] Deal 1 damage to each of up to 2 space units.',
    front: {
      whenPlayed: (g, self) => {
        const ids = all(g, (u) => u.arena === 'space' && u.id !== self.id)
        if (!ids.length) return
        // The AI: enemy space units 1 damage defeats, the dearest first, then the most threatening
        const foes = enemy(g, self, (u) => u.arena === 'space')
        const left = (id: string) => g.hp(g.unit(id)!) - g.unit(id)!.damage
        const dies = (id: string) => Number(left(id) <= 1 && !g.tokens(id, 'Shield'))
        const order = [...foes].sort((a, b) => dies(b) - dies(a) || threat(g, b) - threat(g, a))
        const picks = g.choose(self.controller, 'B-Wing Skirmisher: deal 1 damage to each of up to 2 space units', ids, { min: 0, max: 2, ai: order.length ? `ids:${order.slice(0, 2).join(',')}` : 'none', source: self.def.id })
        g.together(() => {
          for (const id of picks) if (g.unit(id)) g.damage(id, 1, self)
        })
      },
    },
  },
  {
    card: 'swu-LOF-153',
    name: 'Paz Vizsla',
    subtitle: 'Unyielding Warrior',
    text: 'This unit gets [+2/+0] for each damage on him.',
    front: {
      gives: (_g, self, unit) => (unit.id === self.id && unit.damage ? { power: 2 * unit.damage } : undefined),
    },
  },
  {
    card: 'swu-HMW-166',
    name: 'Gungi',
    subtitle: 'Fighting for Kashyyyk',
    text: '[Grit]\n[When this unit is dealt damage and survives:] You may discard a card from your hand. If you do, ready this unit.',
    front: {
      whenDealtDamage: (g, self) => {
        const unit = g.unit(self.id)
        const p = self.controller
        if (!unit || !unit.exhausted || !g.player(p).hand.length) return
        // The AI: while the action phase goes on, to attack again: during its own attack (Sith
        // Holocron's 2 damage on itself, the deck's turn-3 combo) whatever the card, else
        // keeping a card besides
        const own = g.state.attack?.attacker === self.id
        const yes = g.state.phase === 'action' && (own || g.player(p).hand.length >= 2)
        if (!g.may(p, 'Gungi: discard a card from your hand to ready him?', { yes: 'Discard', no: 'Skip', ai: yes, source: self.def.id })) return
        g.discardChosen(p, 1, 'Gungi: discard a card from your hand', self.def.id)
        g.ready(self.id)
      },
    },
  },
  {
    card: 'swu-IC27-120',
    name: 'Rey',
    subtitle: 'Embracing Destiny',
    text: '[Action [[1], discard a card from your hand]:] Attack with a unit. It gets +2/+0 for this attack.',
    front: {
      actions: [
        {
          label: 'discard a card: attack with a unit, +2/+0',
          resources: 1,
          can: (g, self) => g.player(self.controller).hand.length > 0 && friendly(g, self).some((id) => g.canAttack(id)),
          run: (g, self) => {
            const p = self.controller
            g.discardChosen(p, 1, 'Rey: discard a card from your hand', self.def.id)
            const ids = friendly(g, self).filter((id) => g.canAttack(id))
            const strongest = [...ids].sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))[0]
            const pick = g.chooseOne(p, 'Rey: attack with a unit (+2/+0)', ids, { ai: strongest, source: self.def.id })
            if (pick) g.attackWith(pick, { power: 2 })
          },
        },
      ],
    },
  },
  {
    card: 'swu-TWI-174',
    name: 'Open Fire',
    text: 'Deal 4 damage to a unit.',
    front: {
      play: (g, self) => {
        const pick = g.chooseOne(self.controller, 'Open Fire: deal 4 damage to a unit', all(g), { ai: feedsOnDamage(g, self, 4) ?? bestHit(g, self, enemy(g, self), 4) ?? 'harm', source: self.def.id })
        if (pick) g.damage(pick, 4, self)
      },
    },
  },
  {
    card: 'swu-IC27-127',
    name: 'Act of Aggression',
    text: 'Draw a card.\nYou may deal 3 damage to a unit.\nGive a friendly unit +3/+0 and [Overwhelm] for this phase.',
    front: {
      play: (g, self) => {
        const p = self.controller
        g.draw(p, 1)
        // The AI: the 3 damage on its own Paz Vizsla when he can attack after (+6/+0, then +3/+0
        // and Overwhelm), else on the enemy unit it hurts most
        const paz = feedsOnDamage(g, self, 3)
        const hit = paz ?? bestHit(g, self, enemy(g, self), 3)
        const pick = g.chooseOne(p, 'Act of Aggression: you may deal 3 damage to a unit', all(g), { optional: true, ai: hit ?? 'none', source: self.def.id })
        if (pick) g.damage(pick, 3, self)
        const mine = friendly(g, self)
        if (!mine.length) return
        // The AI: a ready unit that can still attack, the strongest
        const ready = mine.filter((id) => g.canAttack(id))
        const best = paz && g.unit(paz) ? paz : [...(ready.length ? ready : mine)].sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))[0]
        const buffed = g.chooseOne(p, 'Act of Aggression: give a friendly unit +3/+0 and Overwhelm for this phase', mine, { ai: best, source: self.def.id })
        if (!buffed) return
        g.buff(buffed, 3, 0, 'phase')
        g.grant(buffed, { overwhelm: true }, 'phase')
      },
    },
  },
  {
    card: 'swu-JTL-155',
    name: 'They Hate That Ship',
    text: 'An opponent creates 2 TIE Fighter tokens and readies them. Then, play a [{Vehicle}] unit from your hand. It costs [3] less.',
    front: {
      play: (g, self) => {
        const p = self.controller
        const foe = g.other(p)
        g.createToken(foe, 'TIE Fighter', { ready: true })
        g.createToken(foe, 'TIE Fighter', { ready: true })
        const ids = g.player(p).hand.filter((c) => g.def(c).type === 'unit' && g.def(c).traits.includes('Vehicle') && g.canPlay(p, c.id, { discount: 3 })).map((c) => c.id)
        const pick = g.chooseOne(p, 'They Hate That Ship: play a Vehicle unit from your hand for 3 less', ids, { ai: 'best', source: self.def.id })
        if (pick) g.playCard(p, pick, { discount: 3 })
      },
    },
  },
  {
    card: 'swu-LOF-138',
    name: 'Sith Holocron',
    text: 'Attach to a [{Force}] unit.\nAttached unit gains: "[On Attack:] You may deal 2 damage to a friendly unit. If you do, this unit gets [+2/+0] for this attack."',
    front: {
      attachedOnAttack: (g, self) => {
        const host = self.attachedTo ? g.unit(self.attachedTo) : undefined
        if (!host) return
        const ids = friendly(g, { ...self, controller: g.controller(host) })
        const left = (u: UnitState) => g.hp(u) - u.damage
        // The AI: on itself when the damage pays (Paz Vizsla's +2/+0 a damage, Grit, Gungi readied)
        // and it survives the attack; else on a sturdy unit when the +2/+0 defeats the defender
        const target = g.state.attack?.target
        const defender = target && target !== 'base' ? g.unit(target) : undefined
        const takes = defender ? g.power(defender) : 0
        const feeds = /for each damage on|\[Grit\]|When this unit is dealt damage and survives/.test(g.def(host).text ?? '') || g.keywords(host).grit
        let pick: string | undefined
        if (feeds && left(host) > 2 + takes) pick = host.id
        // At the base: 2 more damage there for 2 on a sturdy unit that doesn't attack this round
        else if (!defender)
          pick = [...ids].filter((id) => id !== host.id && left(g.unit(id)!) >= 5 && g.unit(id)!.exhausted).sort((a, b) => left(g.unit(b)!) - left(g.unit(a)!))[0]
        else if (defender) {
          const need = g.hp(defender) - defender.damage
          if (g.power(host) < need && g.power(host) + 2 >= need)
            pick = [...ids].filter((id) => id !== host.id && left(g.unit(id)!) > 2).sort((a, b) => left(g.unit(b)!) - left(g.unit(a)!))[0]
        }
        const chosen = g.chooseOne(g.controller(host), 'Sith Holocron: you may deal 2 damage to a friendly unit for +2/+0', ids, { optional: true, ai: pick ?? 'none', source: self.def.id })
        if (!chosen || !g.damage(chosen, 2, self)) return
        if (g.unit(host.id)) g.buff(host.id, 2, 0, 'attack')
      },
    },
  },
  // --- Mother Talzin Yellow Force (swu-competitivehub.com/decklist/39228), 2026-11-26 ---
  {
    card: 'swu-LOF-002',
    name: 'Mother Talzin',
    subtitle: 'Power Through Magick',
    text: '[Action [Arrow, use the Force]:] Give a unit -1/-1 for this phase.',
    backText: '[On Attack:] You may give a unit -1/-1 for this phase.',
    front: {
      actions: [
        {
          label: 'use the Force: a unit -1/-1',
          exhaust: true,
          can: (g, self) => g.hasForce(self.controller) && g.units(() => true).length > 0,
          run: (g, self) => {
            if (!g.useForce(self.controller)) return
            shrinkOn(g, self, 1, 'Mother Talzin: give a unit -1/-1 for this phase', shrinkTarget(g, self, 1) ?? tradeTarget(g, self, 1) ?? mostThreat(g, enemy(g, self)))
          },
        },
      ],
    },
    back: {
      // The AI: a unit -1/-1 defeats, else the unit she attacks (it hits back for 1 less)
      onAttack: (g, self) => {
        const target = self.attack?.target
        const defender = target && target !== 'base' && g.unit(target) ? target : undefined
        shrinkOn(g, self, 1, 'Mother Talzin: you may give a unit -1/-1 for this phase', shrinkTarget(g, self, 1) ?? defender ?? tradeTarget(g, self, 1))
      },
    },
  },
  {
    card: 'swu-SEC-186',
    name: 'Garindan',
    subtitle: 'Information Broker',
    text: "[When Played:] Name a card. Look at an opponent's hand and discard a card with that name from it.\n[Plot]",
    front: { whenPlayed: (g, self) => garindan(g, self) },
  },
  {
    card: 'swu-ASH-219',
    name: 'Jod Na Nawood',
    subtitle: 'Keeping Secrets',
    text: '[Sentinel]\n[When Played:] You may pay [4]. If you do, choose an arena. Exhaust each unit in that arena.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        if (!g.canPay(p, 4)) return
        // The AI: the arena where the enemy's ready power most outweighs its own, by JOD_EDGE
        const edge = (arena: string) =>
          enemy(g, self, (u) => u.arena === arena && !u.exhausted).reduce((s, id) => s + g.power(g.unit(id)!), 0) -
          friendly(g, self, (u) => u.arena === arena && !u.exhausted).reduce((s, id) => s + g.power(g.unit(id)!), 0)
        const arenas = ['ground', 'space'] as const
        const best = edge('ground') >= edge('space') ? 0 : 1
        if (!g.may(p, 'Jod Na Nawood: pay 4 to exhaust each unit in an arena?', { yes: 'Pay 4', no: 'Skip', ai: edge(arenas[best]) >= JOD_EDGE, source: self.def.id })) return
        if (!g.pay(p, 4)) return
        const arena = arenas[g.option(p, 'Jod Na Nawood: exhaust each unit in an arena', ['Ground', 'Space'], { ai: best, source: self.def.id })]
        g.log(`Each unit in the ${arena} arena is exhausted`, p)
        for (const id of all(g, (u) => u.arena === arena)) g.exhaust(id)
      },
    },
  },
  {
    card: 'swu-LAW-086',
    name: 'The Stranger',
    subtitle: 'No Survivors',
    text: '[Ambush]\n[Grit]\nWhile Attacking, you may have the defending unit deal combat damage before this unit.',
    front: {
      // When he survives the defender's damage: Grit makes his own hit harder
      strikesSecond: (g, self, defender) => {
        const unit = g.unit(self.id)
        return !!unit && g.hp(unit) - unit.damage > g.power(defender)
      },
    },
  },
  {
    card: 'swu-ASH-224',
    name: 'Elzar Mann',
    subtitle: 'Haunted by a Vision',
    text: 'While you control a [{Force}] leader, this unit enters play ready.\n[When Played:] Distribute up to 5 Advantage tokens among other friendly units. Then, an opponent searches twice that many cards from the top of their deck for an event, reveals it, and draws it.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        if (g.def(g.player(p).leader).traits.includes('Force')) g.ready(self.id)
        const ids = friendly(g, self, (u) => u.id !== self.id)
        if (!ids.length) return
        // The AI: one on each other unit that can attack this phase, up to 3 (each token is 2
        // cards the opponent searches for an event)
        const ready = ids.filter((id) => g.canAttack(id)).sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))
        const count = g.option(p, 'Elzar Mann: how many Advantage tokens to distribute?', ['0', '1', '2', '3', '4', '5'], { ai: Math.min(3, ready.length), firm: true, source: self.def.id })
        for (let i = 0; i < count; i++) {
          const pick = g.chooseOne(p, `Elzar Mann: give an Advantage token to another friendly unit (${i + 1} of ${count})`, ids, { ai: ready[i % Math.max(1, ready.length)] ?? ids[0], source: self.def.id })
          if (pick) g.giveToken(pick, 'Advantage')
        }
        if (count) searchDraw(g, { ...self, controller: g.other(p) }, 2 * count, (c) => g.def(c).type === 'event', 'an event')
      },
    },
  },
  {
    card: 'swu-ASH-053',
    name: 'Pre Vizsla',
    subtitle: 'Strong-Willed Ruler',
    text: '[When Played:] Defeat any number of non-leader units with a total of 6 or less remaining HP. Create a Mandalorian token for each unit defeated this way.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const ids = all(g, (u) => !g.isLeader(u) && g.hp(u) - u.damage <= 6)
        if (!ids.length) return
        // The AI: the enemy units worth most (cost, then power) whose HP left adds up to 6 or less
        const foes = enemy(g, self, (u) => !g.isLeader(u) && g.hp(u) - u.damage <= 6).slice(0, 12)
        const worth = (id: string) => g.cost(g.unit(id)!) + 0.3 * g.power(g.unit(id)!) + 1
        let best: string[] = []
        let bestWorth = 0
        for (let mask = 1; mask < 1 << foes.length; mask++) {
          const set = foes.filter((_, i) => mask & (1 << i))
          if (set.reduce((s, id) => s + left(g, id), 0) > 6) continue
          const w = set.reduce((s, id) => s + worth(id), 0)
          if (w > bestWorth) [best, bestWorth] = [set, w]
        }
        const picks = g.choose(p, 'Pre Vizsla: defeat any number of non-leader units with 6 or less remaining HP in total', ids, {
          min: 0,
          max: ids.length,
          ai: best.length ? `ids:${best.join(',')}` : 'none',
          source: self.def.id,
        })
        let total = 0
        const doomed: string[] = []
        for (const id of picks) {
          if (!g.unit(id) || total + left(g, id) > 6) continue
          total += left(g, id)
          doomed.push(id)
        }
        let count = 0
        for (const id of doomed) {
          g.defeat(id, self)
          if (!g.unit(id)) count++
        }
        for (let i = 0; i < count; i++) g.createToken(p, 'Mandalorian')
      },
    },
  },
  {
    card: 'swu-ASH-194',
    name: 'Snub Fighter Squadron',
    text: '[Ambush]\n[When Played:] Deal 1 damage to a space unit.',
    front: {
      whenPlayed: (g, self) => {
        const ids = all(g, (u) => u.arena === 'space')
        if (!ids.length) return
        // The AI: an enemy space unit (the best hit), else its own sturdiest space unit
        const own = friendly(g, self, (u) => u.arena === 'space').sort((a, b) => left(g, b) - left(g, a))[0]
        const pick = g.chooseOne(self.controller, 'Snub Fighter Squadron: deal 1 damage to a space unit', ids, { ai: bestHit(g, self, ids, 1) ?? own, source: self.def.id })
        if (pick) g.damage(pick, 1, self)
      },
    },
  },
  {
    card: 'swu-HMW-203',
    name: 'Victor Squadron',
    subtitle: 'In Attack Formation',
    text: 'This unit enters play ready.',
    front: { whenPlayed: (g, self) => g.ready(self.id) },
  },
  // --- Thrawn4 HMW (swudb kPKADbQzcMj): When Defeated, used again ---
  {
    card: 'swu-JTL-002',
    name: 'Grand Admiral Thrawn',
    subtitle: '...How Unfortunate',
    text: '[When you use a "When Defeated" ability:] You may exhaust this leader. If you do, use that ability again.',
    backText: '[When you use a "When Defeated" ability:] You may use that ability again. Use this ability only once each round.',
    front: {
      // The AI: on the first one each round that did something (a draw always does; a -1/-1 with
      // no unit left doesn't), unless a bigger one is to come this turn (the user, 2026-11-27: "a
      // 1 card draw should not be used if a Legacy Run is about to die and deal 6 + 6")
      repeatsWhenDefeated: (g, self, used, did) => {
        const p = self.controller
        if (!g.leaderReady(p)) return false
        const ai = did && !biggerDefeatedToCome(g, self, used.def)
        if (!g.may(p, `Grand Admiral Thrawn: exhaust this leader to use ${used.def.name}'s When Defeated ability again?`, { yes: 'Exhaust Thrawn', no: 'Skip', ai, source: self.def.id }))
          return false
        g.exhaustLeader(p)
        return true
      },
    },
    back: {
      repeatsWhenDefeated: (g, self, used, did) => {
        if (g.used(self)) return false
        if (!g.may(self.controller, `Grand Admiral Thrawn: use ${used.def.name}'s When Defeated ability again?`, { yes: 'Use it again', no: 'Skip', ai: did, source: self.def.id }))
          return false
        g.use(self)
        return true
      },
    },
  },
  {
    card: 'swu-JTL-030',
    name: 'Mos Eisley',
    text: '',
    front: {},
  },
  {
    card: 'swu-LOF-213',
    name: 'The Legacy Run',
    subtitle: 'Doomed Debris',
    text: '[When Defeated:] Deal 6 damage divided as you choose among enemy units.',
    front: { whenDefeated: (g, self) => divideAmongEnemies(g, self, 6, 'The Legacy Run') },
  },
  {
    card: 'swu-ASH-048',
    name: 'Imperial Armored Commando',
    text: '[Sentinel]\n[Shielded]',
    front: {},
  },
  {
    card: 'swu-JTL-033',
    name: 'Onyx Squadron Brute',
    text: '[When Defeated:] Heal 2 damage from a base.',
    front: {
      whenDefeated: (g, self) => {
        // Only a damaged base: healing none does nothing (and gives Thrawn nothing to repeat)
        const p = self.controller
        const bases = ([0, 1] as const).filter((q) => g.player(q).base.damage > 0).map(baseOf)
        if (!bases.length) return
        const pick = g.chooseOne(p, 'Onyx Squadron Brute: heal 2 damage from a base', bases, { ai: bases.includes(baseOf(p)) ? baseOf(p) : bases[0], source: self.def.id })
        if (pick) g.heal(pick, 2, self)
      },
    },
  },
  {
    card: 'swu-JTL-060',
    name: 'Desperate Commando',
    text: '[When Defeated:] You may give a unit -1/-1 for this phase.',
    front: { whenDefeated: (g, self) => shrink(g, self, 1, 'Desperate Commando: you may give a unit -1/-1 for this phase') },
  },
  {
    card: 'swu-HMW-202',
    name: 'Inferno Squad',
    subtitle: 'We Can Grieve Later',
    text: '[When Played/When Defeated:] You may deal 1 damage to a unit and give a Weakness token to it.',
    front: { whenPlayed: (g, self) => infernoSquad(g, self), whenDefeated: (g, self) => infernoSquad(g, self) },
  },
  {
    card: 'swu-ASH-192',
    name: 'Fennec Shand',
    subtitle: 'The Galaxy Is Dangerous',
    text: '[Ambush]\n[Saboteur]',
    front: {},
  },
  {
    // Support: the unit it supports doesn't gain its When Defeated (the engine gives an attack
    // keywords and an On Attack only)
    card: 'swu-ASH-050',
    name: 'Morgan Elsbeth',
    subtitle: 'Life Abandoned',
    text: '[Support]\n[When Defeated:] You may give a unit -2/-2 for this phase.',
    front: {
      whenPlayed: (g, self) => support(g, self),
      whenDefeated: (g, self) => shrink(g, self, 2, 'Morgan Elsbeth: you may give a unit -2/-2 for this phase'),
    },
  },
  {
    card: 'swu-SEC-078',
    name: 'Hyperspace Disaster',
    text: 'Defeat all space units.',
    front: {
      play: (g, self) => {
        for (const unit of g.units((u) => u.arena === 'space')) g.defeat(unit.id, self)
      },
    },
  },
  {
    card: 'swu-JTL-039',
    name: 'Chimaera',
    subtitle: 'Reinforcing the Center',
    text: '[When Played:] You may use a "[When Defeated] " ability on another friendly unit.\n[When Defeated:] Create 2 TIE Fighter tokens.',
    front: {
      whenPlayed: (g, self) => {
        const ids = friendly(g, self, (u) => u.id !== self.id && g.hasWhenDefeated(u.id))
        if (!ids.length) return
        // The AI: the one worth most, The Legacy Run's 6 damage above all (doubled by Thrawn, and
        // The Legacy Run kept; the user, 2026-11-27)
        const best = [...ids].sort((a, b) => whenDefeatedWorth(g, self, b) - whenDefeatedWorth(g, self, a))[0]
        const pick = g.chooseOne(self.controller, 'Chimaera: you may use a When Defeated ability on another friendly unit', ids, {
          optional: true,
          ai: whenDefeatedWorth(g, self, best) > 0 ? best : 'none',
          source: self.def.id,
        })
        if (pick) g.useWhenDefeated(pick)
      },
      whenDefeated: (g, self) => {
        g.createToken(self.controller, 'TIE Fighter')
        g.createToken(self.controller, 'TIE Fighter')
      },
    },
  },
  {
    card: 'swu-JTL-041',
    name: 'Annihilator',
    subtitle: "Tagge's Flagship",
    text: "[When Played/When Defeated:] You may defeat an enemy unit. If you do, search its controller's deck and hand for each card with that unit's name and discard them.",
    front: { whenPlayed: (g, self) => annihilator(g, self), whenDefeated: (g, self) => annihilator(g, self) },
  },
  {
    card: 'swu-ASH-247',
    name: 'One Must Destroy to Create',
    text: 'Defeat a friendly non-leader unit. Then, you may play that unit from your discard pile for free.',
    front: {
      play: (g, self) => {
        const p = self.controller
        const ids = friendly(g, self, (u) => !g.isLeader(u))
        // The AI: a unit of its own whose When Defeated does the most now (The Legacy Run's divided
        // damage above all: the user's combo, 2026-11-27), played again for free, its When Played
        // too; then the dearest, the most damaged
        const worth = (id: string) => {
          const unit = g.unit(id)!
          const defeated = g.hasWhenDefeated(id) ? 2 * whenDefeatedWorth(g, self, id) : 0
          return g.cost(unit) + defeated + unit.damage - (g.def(unit).token || unit.owner !== p ? 20 : 0)
        }
        const best = [...ids].sort((a, b) => worth(b) - worth(a))[0]
        const pick = g.chooseOne(p, 'One Must Destroy to Create: defeat a friendly non-leader unit', ids, { ai: best ?? 'none', source: self.def.id })
        if (!pick) return
        g.defeat(pick, self)
        if (g.unit(pick) || !g.player(p).discard.some((c) => c.id === pick)) return
        g.mayPlay(p, pick, 'One Must Destroy to Create: play that unit from your discard pile for free?', { free: true, source: self.def.id })
      },
    },
  },
  {
    card: 'swu-JTL-032',
    name: 'Director Krennic',
    subtitle: 'On the Verge of Greatness',
    text: '[Shielded]\nThe first unit you play each round that has a "[When Defeated] " ability costs [1] less.',
    front: {
      costsLess: (g, self, card) => (card.type === 'unit' && /When Defeated/.test(card.text ?? '') && !g.used(self) ? 1 : 0),
      costedLess: (g, self) => g.use(self),
    },
  },
  {
    card: 'swu-IC27-148',
    name: 'Count Dooku',
    subtitle: 'Silver-Tongued',
    text: "Each opponent can't ready more than 1 ground unit and 1 space unit during the regroup phase.\n[When Played:] You may exhaust a unit.",
    front: {
      limitsRegroupReady: true,
      whenPlayed: (g, self) => {
        const ready = all(g, (u) => !u.exhausted)
        const target = mostThreat(g, enemy(g, self, (u) => !u.exhausted))
        const pick = g.chooseOne(self.controller, 'Count Dooku: you may exhaust a unit', ready, { optional: true, ai: target ?? 'none', source: self.def.id })
        if (pick) g.exhaust(pick)
      },
    },
  },
  {
    card: 'swu-HMW-204',
    name: 'Nightbrother',
    subtitle: "Maul's Gauntlet",
    text: '[When Played:] You may play a unit from your discard pile. It costs [3] less and enters play ready. At the start of the next regroup phase, defeat it.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const ids = g.player(p).discard.filter((c) => g.def(c).type === 'unit' && g.canPlay(p, c.id, { discount: 3 })).map((c) => c.id)
        if (!ids.length) return
        // The AI: the dearest
        const dearest = [...ids].sort((a, b) => g.def(g.card(b)!).cost - g.def(g.card(a)!).cost)[0]
        const pick = g.chooseOne(p, 'Nightbrother: you may play a unit from your discard pile for 3 less (it enters ready, and is defeated when the next regroup phase starts)', ids, {
          optional: true,
          ai: dearest,
          source: self.def.id,
        })
        if (!pick || !g.playCard(p, pick, { discount: 3 }) || !g.unit(pick)) return
        g.ready(pick)
        g.doom(pick)
      },
    },
  },
  {
    card: 'swu-LAW-217',
    name: 'Hold For Questioning',
    text: "Exhaust an enemy unit. If you do, look at its controller's hand and discard a card form it that shares an aspect with that unit.",
    front: {
      play: (g, self) => {
        const p = self.controller
        const ids = enemy(g, self)
        // The AI: the ready enemy unit that threatens most
        const ready = ids.filter((id) => !g.unit(id)!.exhausted)
        const pick = g.chooseOne(p, 'Hold For Questioning: exhaust an enemy unit', ids, { ai: mostThreat(g, ready) ?? ids[0] ?? 'none', source: self.def.id })
        const unit = pick ? g.unit(pick) : undefined
        if (!unit || unit.exhausted) return
        g.exhaust(unit.id)
        const foe = g.controller(unit)
        const aspects = g.def(unit).aspects
        const hand = g.player(foe).hand
        g.log(`${g.player(p).name} looks at ${g.player(foe).name}'s hand`, p)
        const fits = hand.filter((c) => g.def(c).aspects.some((a) => aspects.includes(a))).map((c) => c.id)
        if (!fits.length) return
        const gone = g.chooseOne(p, `Hold For Questioning: discard a card that shares an aspect with ${g.name(unit.id)}`, fits, { ai: 'strip', source: self.def.id, seen: hand.map((c) => c.id) })
        if (gone) g.discard(foe, gone)
      },
    },
  },
  {
    card: 'swu-JTL-043',
    name: 'No Glory, Only Results',
    text: 'Take control of a non-leader unit, then defeat it.',
    front: {
      play: (g, self) => {
        const p = self.controller
        const ids = all(g, (u) => !g.isLeader(u))
        // The AI: the enemy unit worth most
        // (a unit with a strong When Defeated counts more: taken, its ability is then ours, The
        // Legacy Run's 6 damage on their units; the user, 2026-11-27)
        const worth = (id: string) => g.cost(g.unit(id)!) + threat(g, id) + (STEAL_DEFEATED.test(g.def(g.unit(id)!).text ?? '') ? STEAL_WORTH : 0)
        const foes = enemy(g, self, (u) => !g.isLeader(u)).sort((a, b) => worth(b) - worth(a))
        const pick = g.chooseOne(p, 'No Glory, Only Results: take control of a non-leader unit, then defeat it', ids, { ai: foes[0] ?? 'none', source: self.def.id })
        if (!pick) return
        g.takeControl(pick, p)
        g.defeat(pick, self)
      },
    },
  },
  {
    card: 'swu-SEC-038',
    name: 'Condemn',
    text: 'While attached unit is attacking, it gains: "[On Attack:] The defending player may disclose [Vigilance][Villainy]. If they do, this unit gets -6/-0 for this attack" and loses all other abilities.',
    front: {
      attachedOnAttack: (g, self) => {
        const host = self.attachedTo ? g.unit(self.attachedTo) : undefined
        if (!host) return
        // Its keywords gone for the attack (its other abilities that already fired stay done)
        const keywords = Object.keys(g.keywords(host)) as (keyof Keywords)[]
        if (keywords.length) g.strip(host.id, keywords, 'attack')
        const defending = g.other(g.controller(host))
        if (!disclose(g, { ...self, controller: defending }, ['Vigilance', 'Villainy'])) return
        g.log(`${g.name(host.id)} gets -6/-0 for this attack`, defending)
        g.buff(host.id, -6, 0, 'attack')
      },
    },
  },
  {
    card: 'swu-LOF-261',
    name: 'Constructed Lightsaber',
    text: 'Attach to a [{Force}] unit.\nIf attached unit is a [Heroism] unit, it gains [Restore 2].\nIf attached unit is a [Villainy] unit, it gains [Raid 2].\nIf attached unit is a non-[Heroism], non-[Villainy] unit, it gains [Sentinel].',
    front: {
      gives: (g, self, unit) => {
        if (unit.id !== self.attachedTo) return undefined
        const aspects = g.def(unit).aspects
        if (aspects.includes('Heroism')) return { keywords: { restore: 2 } }
        if (aspects.includes('Villainy')) return { keywords: { raid: 2 } }
        return { keywords: { sentinel: true } }
      },
    },
  },
  // --- Wicket Data Vault (swu-competitivehub.com/decklist/39226), 2026-11-26 ---
  {
    card: 'swu-ASH-116',
    name: 'Ant Droid',
    text: '[When Defeated:] Draw a card.',
    front: { whenDefeated: (g, self) => g.draw(self.controller, 1) },
  },
  {
    card: 'swu-LAW-191',
    name: 'Arvel Skeen',
    subtitle: 'Win and Walk Away',
    text: '[When Played/On Attack:] You may defeat a Credit token. If you do, deal 1 damage to a unit or base.',
    front: { whenPlayed: (g, self) => arvel(g, self), onAttack: (g, self) => arvel(g, self) },
  },
  {
    card: 'swu-ASH-112',
    name: 'Luke Skywalker',
    subtitle: 'Answering the Call',
    text: '[Restore 1]\n[When Played:] If you control at least 4 units, deal 3 damage to each enemy unit.',
    front: {
      whenPlayed: (g, self) => {
        if (friendly(g, self).length < 4) return
        g.together(() => {
          for (const id of enemy(g, self)) if (g.unit(id)) g.damage(id, 3, self)
        })
      },
    },
  },
  {
    card: 'swu-LOF-147',
    name: "Kit Fisto's Aethersprite",
    subtitle: 'Good Hunting',
    text: '[Saboteur]\n[When Played:] You may defeat any number of upgrades on a unit.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const ids = all(g, (u) => u.upgrades.length > 0)
        if (!ids.length) return
        // The AI: the enemy unit whose upgrades are worth most (cost, a Shield 2, other tokens 1)
        const upWorth = (u: UnitState) => u.upgrades.reduce((s, up) => s + (g.def(up).token ? (g.def(up).name === 'Shield' ? 2 : 1) : Math.max(1, g.def(up).cost)), 0)
        const foes = enemy(g, self, (u) => u.upgrades.length > 0).sort((a, b) => upWorth(g.unit(b)!) - upWorth(g.unit(a)!))
        const pick = g.chooseOne(p, "Kit Fisto's Aethersprite: you may defeat any number of upgrades on a unit", ids, { optional: true, ai: foes[0] ?? 'none', source: self.def.id })
        const unit = pick ? g.unit(pick) : undefined
        if (!unit) return
        const ups = unit.upgrades.map((u) => u.id)
        const mine = g.controller(unit) === p
        const gone = g.choose(p, `Kit Fisto's Aethersprite: defeat any number of upgrades on ${g.name(unit.id)}`, ups, { min: 0, max: ups.length, ai: mine ? 'none' : `ids:${ups.join(',')}`, source: self.def.id })
        for (const id of gone) g.defeatUpgrade(id)
      },
    },
  },
  {
    card: 'swu-ASH-183',
    name: 'Whistling Birds',
    text: 'Attach to a non-[{Vehicle}] unit.\nAttached unit gains: "[When Attack Ends:] If this unit dealt combat damage to an opponent\'s base, deal 2 damage to each unit that opponent controls in this unit\'s arena."',
    front: {
      whenFriendlyAttackEnds: (g, self) => {
        if (!self.attachedTo || self.other !== self.attachedTo || !self.baseDamage) return
        const host = g.unit(self.attachedTo)
        if (!host) return
        const foe = g.other(g.controller(host))
        g.together(() => {
          for (const id of all(g, (u) => g.controller(u) === foe && u.arena === host.arena)) if (g.unit(id)) g.damage(id, 2, self)
        })
      },
    },
  },
  // --- Awesome Sidious (swuforge.com/decks/cmx0d9hbr1hrd01pica3uojhf) ---
  {
    card: 'swu-HMW-011',
    name: 'Darth Sidious',
    subtitle: 'There Is No Mercy',
    text: '[When you deal 4 or more damage to a unit or a base:] You may exhaust this leader. If you do, deal 1 damage to a different unit or base.',
    backText: '[Hidden]\n[When you deal 4 or more damage to a unit or a base:] You may deal 1 damage to a different unit or base.',
    front: {
      triggersIf: { whenYouDealDamage: (g, self) => (self.dealt ?? 0) >= 4 && g.leaderReady(self.controller) },
      whenYouDealDamage: (g, self) => {
        const p = self.controller
        if (!g.leaderReady(p)) return
        const aim = sidiousPing(g, self)
        if (!g.may(p, 'Darth Sidious: exhaust this leader to deal 1 damage to a different unit or base?', { yes: 'Exhaust', no: 'Skip', ai: !!aim, source: self.def.id })) return
        g.exhaustLeader(p)
        sidiousHit(g, self, aim, false)
      },
    },
    back: {
      triggersIf: { whenYouDealDamage: (g, self) => (self.dealt ?? 0) >= 4 && !!g.unit(self.id) },
      whenYouDealDamage: (g, self) => sidiousHit(g, self, sidiousPing(g, self), true),
    },
  },
  {
    card: 'swu-ASH-146',
    name: 'Justifier',
    subtitle: 'Relentless',
    text: '[When Played/On Attack:] You may deal 1 damage to a unit. If that unit is defeated this way, give an Advantage token to a unit.',
    front: {
      whenPlayed: (g, self) => justifier(g, self),
      onAttack: (g, self) => justifier(g, self),
    },
  },
  {
    card: 'swu-ASH-147',
    name: 'The Cyborg Mech',
    subtitle: 'Mysterious Threat',
    text: '[Grit]\n[When Played:] Either deal 2 damage to an undamaged ground unit or 5 damage to a damaged ground unit.',
    front: {
      whenPlayed: (g, self) => {
        const ids = all(g, (u) => u.arena === 'ground' && u.id !== self.id)
        if (!ids.length) return
        const amount = (id: string) => (g.unit(id)!.damage > 0 ? 5 : 2)
        // The AI: an enemy unit it defeats, the dearest; else the most threatening enemy, 5 on a
        // damaged one first; with no enemy ground unit, its own that takes it best
        const foes = ids.filter((id) => g.controller(g.unit(id)!) !== self.controller)
        const kills = foes.filter((id) => left(g, id) <= amount(id) && !g.tokens(id, 'Shield')).sort((a, b) => g.cost(g.unit(b)!) - g.cost(g.unit(a)!))
        const hits = [...foes].sort((a, b) => amount(b) - amount(a) || threat(g, b) - threat(g, a))
        const own = [...ids].sort((a, b) => left(g, b) - amount(b) - (left(g, a) - amount(a)))
        const best = kills[0] ?? hits[0] ?? own[0]
        const pick = g.chooseOne(self.controller, 'The Cyborg Mech: deal 2 damage to an undamaged ground unit or 5 damage to a damaged one', ids, { ai: best, source: self.def.id })
        if (pick && g.unit(pick)) g.damage(pick, amount(pick), self)
      },
    },
  },
  {
    card: 'swu-ASH-148',
    name: 'Ninth Sister',
    subtitle: 'Hulking Inquisitor',
    text: '[Overwhelm]\n[When Played:] An opponent discards a card from their hand. You may deal damage equal to its cost divided as you choose among any number of units.',
    front: {
      whenPlayed: (g, self) => {
        const foe = g.other(self.controller)
        const hand = g.player(foe).hand.map((c) => c.id)
        if (!hand.length) return
        // The opponent's AI gives up its cheapest card: the least damage
        const [pick] = g.choose(foe, 'Ninth Sister: discard a card from your hand', hand, { min: 1, max: 1, ai: 'cheap', source: self.def.id })
        if (!pick) return
        const cost = g.def(g.card(pick)!).cost
        g.discard(foe, pick)
        if (cost > 0) divideAmongEnemies(g, self, cost, 'Ninth Sister')
      },
    },
  },
  {
    card: 'swu-HMW-043',
    name: 'Darth Vader',
    subtitle: 'Any Methods Necessary',
    text: '[Saboteur]\n[When Played:] Search the top 8 cards of your deck for up to 2 units that each cost 4 or less, play them for free, and deal 2 damage to each of them.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const top = g.top(p, 8)
        const played: string[] = []
        while (played.length < 2) {
          const still = top.map((c) => c.id).filter((id) => g.player(p).deck.some((c) => c.id === id))
          const ids = still.filter((id) => {
            const d = g.def(g.card(id)!)
            return d.type === 'unit' && d.cost <= 4 && g.canPlay(p, id, { free: true })
          })
          if (!ids.length) {
            if (!played.length) g.log('Darth Vader finds no unit that costs 4 or less to play', p)
            break
          }
          // The AI: a unit that lives through the 2 damage, the one worth most: its cost, and what
          // its When Played deals now (Krrsantan: his resources minus 3, often the best of them;
          // the user, 2026-11-30)
          const d = (id: string) => g.def(g.card(id)!)
          const worth = (id: string) => d(id).cost + (/resources you control minus 3/.test(d(id).text ?? '') && enemy(g, self, (u) => u.arena === 'ground').length ? Math.max(0, g.player(p).resources.length - 3) : 0)
          const best = [...ids].sort((a, b) => Number((d(b).hp ?? 0) > 2) - Number((d(a).hp ?? 0) > 2) || worth(b) - worth(a))[0]
          const pick = g.chooseOne(p, `Darth Vader: you may play a unit that costs 4 or less from the top 8 cards of your deck for free (${2 - played.length} left)`, ids, { optional: true, ai: best, source: self.def.id, seen: still })
          if (!pick) break
          g.playCard(p, pick, { free: true })
          played.push(pick)
        }
        g.shuffleToBottom(p, top.map((c) => c.id))
        g.together(() => {
          for (const id of played) if (g.unit(id)) g.damage(id, 2, self)
        })
      },
    },
  },
  {
    card: 'swu-IC27-109',
    name: 'Supreme Leader Snoke',
    subtitle: 'Darkness Rising',
    text: '[Overwhelm]\n[When Played:] Deal 4 damage to each other unit. Draw a card for each friendly unit defeated this way.',
    front: {
      whenPlayed: (g, self) => {
        const mine = friendly(g, self, (u) => u.id !== self.id)
        g.together(() => {
          for (const id of all(g, (u) => u.id !== self.id)) if (g.unit(id)) g.damage(id, 4, self)
        })
        const lost = mine.filter((id) => !g.unit(id)).length
        if (lost) g.draw(self.controller, lost)
      },
    },
  },
  {
    card: 'swu-IC27-067',
    name: 'Darth Vader',
    subtitle: 'Useless to Resist',
    text: '[Ambush]\nEach other friendly unit gains [Ambush].',
    front: {
      gives: (g, self, unit) => (unit.id !== self.id && g.controller(unit) === self.controller ? { keywords: { ambush: true } } : undefined),
    },
  },
  {
    card: 'swu-JTL-140',
    name: 'IG-2000',
    subtitle: "Assassin's Aggressor",
    text: '[Overwhelm]\n[When Played:] Deal 1 damage to each of up to 3 units.',
    front: {
      whenPlayed: (g, self) => {
        const ids = all(g, (u) => u.id !== self.id)
        if (!ids.length) return
        const order = pingOrder(g, self, enemy(g, self))
        const picks = g.choose(self.controller, 'IG-2000: deal 1 damage to each of up to 3 units', ids, { min: 0, max: 3, ai: order.length ? `ids:${order.slice(0, 3).join(',')}` : 'none', source: self.def.id })
        g.together(() => {
          for (const id of picks) if (g.unit(id)) g.damage(id, 1, self)
        })
      },
    },
  },
  {
    card: 'swu-JTL-144',
    name: 'No Disintegrations',
    text: 'Deal damage to a non-leader unit equal to 1 less than its remaining HP.',
    front: {
      play: (g, self) => {
        const ids = all(g, (u) => !g.isLeader(u) && left(g, u.id) > 1)
        if (!ids.length) return
        // The AI: the enemy unit it takes the most from, the dearest on a tie. Its own Grit unit
        // only when that makes an attack on the base lethal (the user, 2026-11-30: legit at the
        // end, as a finisher; liberal use is not)
        // Not into a Shield token, which takes the whole hit (the AI spent it on a shielded Axe
        // Woves and on Finn: 2026-11-30), unless every enemy target has one
        const enemies = ids.filter((id) => g.controller(g.unit(id)!) !== self.controller)
        const unshielded = enemies.filter((id) => !g.unit(id)!.upgrades.some((u) => g.def(u).token && g.def(u).name === 'Shield'))
        const foes = unshielded.length ? unshielded : enemies
        // With Doctor Hemlock's Action still to come, one without a Weakness token: left at 1
        // HP, the token defeats it (the user, 2026-11-30: a 2-action combo for 4 resources)
        const clean = weaknessFollows(g, self.controller) ? foes.filter((id) => !g.unit(id)!.upgrades.some((u) => g.def(u).name === 'Weakness')) : []
        const best = [...(clean.length ? clean : foes)].sort((a, b) => left(g, b) - left(g, a) || g.cost(g.unit(b)!) - g.cost(g.unit(a)!))[0]
        const lethal = gritLethal(g, self, ids)
        const pick = g.chooseOne(self.controller, 'No Disintegrations: deal damage to a non-leader unit, 1 less than its remaining HP', ids, { ai: lethal ?? best ?? ids[0], firm: true, source: self.def.id })
        if (pick && g.unit(pick)) g.damage(pick, left(g, pick) - 1, self)
      },
    },
  },
  {
    card: 'swu-LAW-173',
    name: 'BT-1',
    subtitle: 'Blastomech',
    text: "[On Attack:] Discard a card from your deck. If it's [Aggression], you may deal 1 damage to a ground unit.",
    front: {
      onAttack: (g, self) => {
        const p = self.controller
        const [top] = g.top(p, 1)
        if (!top) return
        g.mill(p, top.id)
        if (!g.def(top).aspects.includes('Aggression')) return
        const ids = all(g, (u) => u.arena === 'ground')
        const pick = g.chooseOne(p, 'BT-1: you may deal 1 damage to a ground unit', ids, { optional: true, ai: bestHit(g, self, ids, 1), source: self.def.id })
        if (pick) g.damage(pick, 1, self)
      },
    },
  },
  {
    card: 'swu-LAW-174',
    name: '0-0-0',
    subtitle: 'Translation and Torture',
    text: '[On Attack:] You may put a [Aggression] card from your discard pile on the bottom of your deck. If you do, deal 1 damage to each enemy base.',
    front: {
      onAttack: (g, self) => {
        const p = self.controller
        const ids = g.player(p).discard.filter((c) => g.def(c).aspects.includes('Aggression')).map((c) => c.id)
        if (!ids.length) return
        // The AI: the cheapest (Trask Walker returns those that cost 7 or less)
        const pick = g.chooseOne(p, '0-0-0: you may put an Aggression card from your discard pile on the bottom of your deck, to deal 1 damage to each enemy base', ids, { optional: true, ai: 'cheap', source: self.def.id })
        if (!pick) return
        g.discardToBottom(p, pick)
        g.damage(baseOf(g.other(p)), 1, self)
      },
    },
  },
  {
    card: 'swu-LAW-053',
    name: 'Dengar',
    subtitle: 'Take Your Shot',
    text: '[When a unit with the highest cost among enemy units is defeated:] Create a Credit token. Use this ability only once each round.',
    front: {
      triggersIf: {
        whenEnemyDefeated: (g, self) => {
          if ((!g.unit(self.id) && !self.leaving) || g.used(self) || !self.otherDef) return false
          const others = enemy(g, self, (u) => u.id !== self.other).map((id) => g.cost(g.unit(id)!))
          return self.otherDef.cost >= Math.max(0, ...others)
        },
      },
      whenEnemyDefeated: (g, self) => {
        if (g.used(self)) return
        g.use(self)
        g.createCredit(self.controller)
      },
    },
  },
  {
    card: 'swu-LOF-130',
    name: 'HK-47',
    subtitle: 'Exclamation: Die, Meatbag!',
    text: "[When an enemy unit is defeated:] Deal 1 damage to its controller's base.",
    front: {
      triggersIf: { whenEnemyDefeated: (g, self) => !!g.unit(self.id) || !!self.leaving },
      whenEnemyDefeated: (g, self) => g.damage(baseOf(g.other(self.controller)), 1, self),
    },
  },
  // --- Hemlock Bioweapons (melee.gg cd665813: Doctor Hemlock, Bioweapons Lab) ---
  {
    card: 'swu-HMW-003',
    name: 'Doctor Hemlock',
    subtitle: 'Emotion Has No Place Here',
    text: '[Action [[1], Arrow]:] Give a Weakness token to a unit without a Weakness token on it.',
    backText: '[On Attack:] You may give a Weakness token to a unit.',
    front: {
      actions: [
        {
          label: 'give a Weakness token to a unit without one',
          resources: 1,
          exhaust: true,
          can: (g) => all(g, (u) => g.tokens(u.id, 'Weakness') === 0).length > 0,
          run: (g, self) => {
            const ids = all(g, (u) => g.tokens(u.id, 'Weakness') === 0)
            const pick = g.chooseOne(self.controller, 'Doctor Hemlock: give a Weakness token to a unit without one', ids, { ai: weaknessTarget(g, self, ids) ?? 'harm', source: self.def.id })
            if (pick) g.giveToken(pick, 'Weakness')
          },
        },
      ],
    },
    back: {
      onAttack: (g, self) => giveWeakness(g, self, 'Doctor Hemlock: you may give a Weakness token to a unit'),
    },
  },
  {
    card: 'swu-HMW-042',
    name: 'Dooku',
    subtitle: 'Corruption Must Be Eradicated',
    text: "[Overwhelm]\n[When Played:] You may ready another unit. If you do, heal damage from a base equal to that unit's cost.",
    front: {
      // Only an exhausted unit is readied. The AI: its dearest exhausted unit (the most healed,
      // a Darth Sidious, Move Against the Jedi, turning it into damage), healing its own base
      whenPlayed: (g, self) => {
        const p = self.controller
        const ids = all(g, (u) => u.id !== self.id && u.exhausted)
        if (!ids.length) return
        const mine = friendly(g, self, (u) => u.id !== self.id && u.exhausted).sort((a, b) => g.cost(g.unit(b)!) - g.cost(g.unit(a)!))
        const pick = g.chooseOne(p, "Dooku: you may ready another unit, then heal damage from a base equal to its cost", ids, { optional: true, ai: mine[0] ?? 'none', source: self.def.id })
        if (!pick) return
        const cost = g.cost(g.unit(pick)!)
        g.ready(pick)
        // Either base, damaged or not ("Choose" in the rules: what matches "a base"): an undamaged one of its own
        // heals nothing, so readying never forces a heal on the enemy base (the AI declined to
        // ready Darth Sidious for a second attack, its own base unhurt: 2026-11-30)
        const bases = [baseOf(p), baseOf(g.other(p))]
        const base = g.chooseOne(p, `Dooku: heal ${cost} damage from a base`, bases, { ai: baseOf(p), firm: true, source: self.def.id })
        if (base) g.heal(base, cost, self)
      },
    },
  },
  {
    card: 'swu-ASH-030',
    name: 'Marrok',
    subtitle: 'Mysterious Warrior',
    text: '[Sentinel]\nWhile this unit is upgraded, he loses [Sentinel] and gains [Saboteur].',
    front: {
      gives: (_g, self, unit) => (unit.id === self.id && unit.upgrades.length > 0 ? { keywords: { saboteur: true }, loses: ['sentinel'] } : undefined),
    },
  },
  {
    card: 'swu-HMW-062',
    name: 'Nuvo Vindi',
    subtitle: 'Blue Shadow Perfected',
    text: '[When Played:] You may give a Weakness token to a unit.\n[When an enemy unit with a Weakness token on it is defeated:] You may give a Weakness token to a unit. Use this ability only once each round.',
    front: {
      whenPlayed: (g, self) => giveWeakness(g, self, 'Nuvo Vindi: you may give a Weakness token to a unit'),
      triggersIf: {
        whenEnemyDefeated: (g, self) => !g.used(self) && !!self.otherUpgrades?.some((id) => g.def({ def: id }).name === 'Weakness'),
      },
      whenEnemyDefeated: (g, self) => {
        if (g.used(self)) return
        g.use(self)
        giveWeakness(g, self, 'Nuvo Vindi: you may give a Weakness token to a unit')
      },
    },
  },
  {
    card: 'swu-LOF-057',
    name: 'Owen Lars',
    subtitle: 'Devoted Uncle',
    text: '[Restore 2]\n[When Defeated:] Search the top 5 cards of your deck for a [{Force}] unit, reveal it, and draw it.',
    front: {
      whenDefeated: (g, self) => {
        searchDeck(g, self, 5, (d) => d.type === 'unit' && d.traits.includes('Force'), 'a Force unit')
      },
    },
  },
  {
    card: 'swu-ASH-049',
    name: 'Shin Hati',
    subtitle: 'Going Somewhere?',
    text: 'While this is the only friendly non-leader ground unit, she gains [Sentinel].',
    front: {
      gives: (g, self, unit) =>
        unit.id === self.id && friendly(g, self, (u) => u.arena === 'ground' && !g.isLeader(u)).length === 1 ? { keywords: { sentinel: true } } : undefined,
    },
  },
  {
    card: 'swu-IC27-026',
    name: 'Darth Sidious',
    subtitle: 'Move Against the Jedi',
    text: '[Restore 3]\n[When you heal damage from your base:] Deal that much damage to an enemy unit.',
    front: {
      triggersIf: { whenBaseHealed: (g, self) => (self.dealt ?? 0) > 0 && enemy(g, self).length > 0 },
      // The AI: the dearest enemy unit it defeats, else the biggest threat
      whenBaseHealed: (g, self) => {
        const amount = self.dealt ?? 0
        const foes = enemy(g, self)
        if (!amount || !foes.length) return
        const kill = foes.filter((id) => g.tokens(id, 'Shield') === 0 && left(g, id) <= amount).sort((a, b) => g.cost(g.unit(b)!) - g.cost(g.unit(a)!))[0]
        const pick = g.chooseOne(self.controller, `Darth Sidious: deal ${amount} damage to an enemy unit`, foes, { ai: kill ?? mostThreat(g, foes), source: self.def.id })
        if (pick) g.damage(pick, amount, self)
      },
    },
  },
  {
    card: 'swu-LAW-097',
    name: 'Imperial Door Technician',
    text: '[When Defeated:] Heal 2 damage from your base.',
    front: {
      whenDefeated: (g, self) => g.heal(baseOf(self.controller), 2, self),
    },
  },
  {
    card: 'swu-LAW-044',
    name: 'Single Reactor Ignition',
    text: "Defeat all units. For each enemy unit defeated this way, deal 1 damage to its controller's base.",
    front: {
      play: (g, self) => {
        const foe = g.other(self.controller)
        const theirs = enemy(g, self)
        for (const id of all(g)) g.defeat(id, self)
        const gone = theirs.filter((id) => !g.unit(id)).length
        if (gone) g.damage(baseOf(foe), gone, self)
      },
    },
  },
  {
    card: 'swu-JTL-078',
    name: 'Direct Hit',
    text: 'Defeat a non-leader [{Vehicle}] unit.',
    front: {
      play: (g, self) => {
        const ids = all(g, (u) => !g.isLeader(u) && g.hasTrait(u, 'Vehicle'))
        if (!ids.length) return
        const foes = enemy(g, self, (u) => !g.isLeader(u) && g.hasTrait(u, 'Vehicle')).sort((a, b) => g.cost(g.unit(b)!) + threat(g, b) - g.cost(g.unit(a)!) - threat(g, a))
        const pick = g.chooseOne(self.controller, 'Direct Hit: defeat a non-leader Vehicle unit', ids, { ai: foes[0] ?? 'harm', source: self.def.id })
        if (pick) g.defeat(pick, self)
      },
    },
  },
  {
    card: 'swu-SOR-170',
    name: 'Power Failure',
    text: 'Defeat any number of upgrades on a unit.',
    front: {
      // The AI: an enemy unit's upgrades that help it (not a Weakness token or a Condition), or a
      // friendly unit's that hurt it, whichever unit gains the most
      play: (g, self) => {
        const p = self.controller
        const ids = all(g, (u) => u.upgrades.length > 0)
        if (!ids.length) return
        const worth = (upgrade: { def: string }) => {
          const d = g.def(upgrade)
          return (d.power ?? 0) + (d.hp ?? 0) + (d.traits.includes('Condition') ? -3 : d.token ? 0 : 1)
        }
        const gain = (id: string) => {
          const u = g.unit(id)!
          const mine = g.controller(u) === p
          return u.upgrades.reduce((s, up) => s + Math.max(0, mine ? -worth(up) : worth(up)), 0)
        }
        const best = [...ids].sort((a, b) => gain(b) - gain(a))[0]
        const target = g.chooseOne(p, 'Power Failure: choose a unit to defeat upgrades on', ids, { ai: gain(best) > 0 ? best : 'harm', source: self.def.id })
        if (!target) return
        const unit = g.unit(target)!
        const mine = g.controller(unit) === p
        const ups = unit.upgrades.map((u) => u.id)
        const wanted = unit.upgrades.filter((up) => (mine ? -worth(up) : worth(up)) > 0).map((u) => u.id)
        const picks = g.choose(p, `Power Failure: defeat any number of upgrades on ${g.name(target)}`, ups, {
          min: 0,
          max: ups.length,
          ai: wanted.length ? `ids:${wanted.join(',')}` : 'none',
          source: self.def.id,
        })
        for (const id of picks) g.defeatUpgrade(id)
      },
    },
  },
  // --- Lando Blue (darkcamillus) and Lando Yellow (swu-competitivehub.com 39567, 39570) ---
  {
    card: 'swu-HMW-081',
    name: 'Alliance Shield Generator',
    text: "[Fortify]\nIf attached base would be dealt 5 or more damage, prevent that damage. If you do, defeat this upgrade and draw a card.",
    front: { guardsBase: 5 },
  },
  {
    card: 'swu-ASH-207',
    name: 'Heroic Purrgil',
    text: "[Ambush]\nWhile attacking using [Ambush], this unit gets +2/+0.",
    front: { ambushPower: 2 },
  },
  {
    card: 'swu-HMW-094',
    name: 'Sando Aqua Monster',
    text: "[Grit]\n[When Played:] If you control a [{Naboo}] base, you may defeat any number of ground units with combined power equal to or less than this unit's power. Deal damage to this unit equal to the combined power of the defeated units.",
    front: {
      // The AI: the enemy ground units worth the most (a leader unit counts more) whose power fits
      whenPlayed: (g, self) => {
        const p = self.controller
        if (!g.def(g.player(p).base).traits.includes('Naboo')) return
        const me = g.unit(self.id)
        if (!me) return
        const budget = g.power(me)
        const ids = all(g, (u) => u.arena === 'ground' && u.id !== self.id)
        const foes = enemy(g, self, (u) => u.arena === 'ground').slice(0, 12)
        // Each unit a card off their board (it eats 2 or 3 small ones, or 1: the user,
        // 2026-11-30; it left Spy tokens of 0 power behind, worth nothing to it)
        const worth = (id: string) => 1 + g.cost(g.unit(id)!) + (g.isLeader(g.unit(id)!) ? 4 : 0) + 0.3 * g.power(g.unit(id)!)
        let best: string[] = []
        let bestWorth = 0
        for (let mask = 1; mask < 1 << foes.length; mask++) {
          const set = foes.filter((_, i) => mask & (1 << i))
          const power = set.reduce((s, id) => s + g.power(g.unit(id)!), 0)
          const w = set.reduce((s, id) => s + worth(id), 0)
          if (power <= budget && w > bestWorth) [best, bestWorth] = [set, w]
        }
        const picks = g.choose(p, `Sando Aqua Monster: you may defeat any number of ground units with combined power ${budget} or less`, ids, {
          min: 0,
          max: ids.length,
          ai: best.length ? `ids:${best.join(',')}` : 'none',
          source: self.def.id,
        })
        // Those that fit, in the order chosen
        let power = 0
        const taken: string[] = []
        for (const id of picks) {
          const u = g.unit(id)
          if (!u || power + g.power(u) > budget) continue
          power += g.power(u)
          taken.push(id)
        }
        for (const id of taken) g.defeat(id, self)
        if (power > 0 && g.unit(self.id)) g.damage(self.id, power, self)
      },
    },
  },
  {
    card: 'swu-ASH-043',
    name: 'Corona Four',
    subtitle: 'Justice for Alderaan',
    text: "[On Attack:] You may give a unit -2/-0 for this phase.\n[When Defeated:] You may defeat a non‑leader unit with 0 power.",
    front: {
      // The AI: the unit it attacks (less damage back), else the enemy unit that does the most
      onAttack: (g, self) => {
        const ids = all(g, (u) => g.power(u) > 0)
        const target = self.attack?.target
        const defender = target && target !== 'base' && g.unit(target) && g.power(g.unit(target)!) > 0 ? target : undefined
        const pick = g.chooseOne(self.controller, 'Corona Four: you may give a unit -2/-0 for this phase', ids, {
          optional: true,
          ai: defender ?? mostThreat(g, enemy(g, self, (u) => g.power(u) > 0)) ?? 'none',
          source: self.def.id,
        })
        if (pick) g.buff(pick, -2, 0, 'phase')
      },
      whenDefeated: (g, self) => {
        const ids = all(g, (u) => !g.isLeader(u) && g.power(u) <= 0)
        const foes = enemy(g, self, (u) => !g.isLeader(u) && g.power(u) <= 0).sort((a, b) => g.cost(g.unit(b)!) - g.cost(g.unit(a)!))
        const pick = g.chooseOne(self.controller, 'Corona Four: you may defeat a non-leader unit with 0 power', ids, { optional: true, ai: foes[0] ?? 'none', source: self.def.id })
        if (pick) g.defeat(pick, self)
      },
    },
  },
  {
    card: 'swu-HMW-056',
    name: 'Yoda',
    subtitle: 'Trickster in Exile',
    text: "[Hidden]\n[When Defeated:] You may put this card from your discard pile on top of your deck. If you do, heal 2 damage from your base.",
    front: {
      whenDefeated: (g, self) => {
        const p = self.controller
        const owner = ([p, g.other(p)] as PlayerId[]).find((q) => g.player(q).discard.some((c) => c.id === self.id))
        if (owner === undefined) return
        if (!g.may(p, 'Yoda: put this card from your discard pile on top of your deck, and heal 2 damage from your base?', { ai: true, source: self.def.id })) return
        const pl = g.player(owner)
        const card = pl.discard.find((c) => c.id === self.id)!
        pl.discard = pl.discard.filter((c) => c !== card)
        pl.deck.unshift(card)
        g.log(`${pl.name} puts Yoda on top of their deck`, owner)
        g.heal(baseOf(p), 2, self)
      },
    },
  },
  {
    card: 'swu-HMW-234',
    name: 'Ritual Dragon',
    text: "[Saboteur]\nWhile you control a [{Tatooine}] base, friendly units enter play ready.",
    front: {
      // Each friendly unit played while it is in play, itself too (it doesn't say "other": the
      // user, 2026-11-30), with a Tatooine base
      whenYouPlay: (g, self) => {
        if (self.otherDef?.type !== 'unit') return
        if (!g.def(g.player(self.controller).base).traits.includes('Tatooine')) return
        const u = self.other ? g.unit(self.other) : undefined
        if (u && u.exhausted && g.controller(u) === self.controller) g.ready(u.id)
      },
    },
  },
  {
    card: 'swu-LAW-229',
    name: 'The Master Codebreaker',
    subtitle: 'High Stakes',
    text: "The first [{Gambit}] card you play each round costs [1] less.\n[When Played:] Search the top 8 cards of your deck for a [{Gambit}] card, reveal it, and draw it.",
    front: {
      // The first Gambit card each round: counted from when he is in play
      costsLess: (g, self, card) => (card.traits.includes('Gambit') && !g.used(self, 'gambit') ? 1 : 0),
      costedLess: (g, self) => g.use(self, 'gambit'),
      whenPlayed: (g, self) => {
        searchDeck(g, self, 8, (card) => card.traits.includes('Gambit'), 'a [Gambit] card')
      },
    },
  },
  {
    card: 'swu-IC27-167',
    name: 'Lando Calrissian',
    subtitle: 'Check This Out',
    text: "[When Played:] Return 3 friendly resources to their owners' hands. Then, you may resource up to 3 cards from your hand.",
    front: {
      // The AI returns exhausted resources first, not its Plot cards, then those best in hand (a
      // card it can play within 2 resources, the dearer the better); then resources as many, those
      // worst in hand: its Plot cards first while its leader is to deploy, then cards out of reach
      // or a unique copy already in play, the cheapest. Not a card just returned unless it must
      // (it returned Liberty to resource it again, a swap for nothing; the user 2026-12-01).
      // Paid for with the resources it wants back, so they are the exhausted ones it returns (a
      // Plot card last while its leader is to deploy). SWU_CTO_PAY=off: in order
      paysWith: (g, p) => {
        if (env.SWU_CTO_PAY === 'off') return () => 0
        const want = checkThisOutWant(g, p)
        const deploys = !g.player(p).leader.deployed
        return (c) => (deploys && g.def(c).keywords?.plot ? -1 : want(c))
      },
      whenPlayed: (g, self) => {
        const p = self.controller
        const pl = g.player(p)
        const count = Math.min(3, pl.resources.length)
        if (!count) return
        const plot = (c: { def: string }) => !!g.def(c).keywords?.plot
        const inHand = checkThisOutWant(g, p)
        const back = [...pl.resources]
          .sort((a, b) => Number(b.exhausted) - Number(a.exhausted) || Number(plot(a.card)) - Number(plot(b.card)) || inHand(b.card) - inHand(a.card))
          .slice(0, count)
          .map((r) => r.card.id)
        const ids = pl.resources.map((r) => r.card.id)
        const picks = g.choose(p, 'Lando Calrissian: return 3 friendly resources to their owner’s hand', ids, { min: count, max: count, ai: `ids:${back.join(',')}`, firm: true, source: self.def.id })
        for (const id of picks) {
          const r = pl.resources.find((x) => x.card.id === id)
          if (!r) continue
          pl.resources = pl.resources.filter((x) => x !== r)
          pl.hand.push(r.card)
        }
        g.log(`${pl.name} returns ${picks.length} resources to their hand`, p)
        const returned = new Set(picks)
        const deploys = !pl.leader.deployed
        const hand = [...pl.hand].sort(
          (a, b) => Number(returned.has(a.id)) - Number(returned.has(b.id)) || (deploys ? Number(plot(b)) - Number(plot(a)) : 0) || inHand(a) - inHand(b) || g.def(a).cost - g.def(b).cost,
        )
        const again = hand.slice(0, picks.length).map((c) => c.id)
        const resourced = g.choose(p, 'Lando Calrissian: you may resource up to 3 cards from your hand', pl.hand.map((c) => c.id), {
          min: 0,
          max: 3,
          ai: again.length ? `ids:${again.join(',')}` : 'none',
          source: self.def.id,
        })
        for (const id of resourced) g.resourceFromHand(p, id)
      },
    },
  },
  {
    card: 'swu-ASH-077',
    name: 'Ryder Azadi',
    subtitle: 'Restored Governor',
    text: "[Restore 1]\n[When Played:] Name a card. While this unit is in play, opponents can't play cards with that name.",
    front: {
      // The AI: the name the opponent is likeliest to play and most hurt to lose, by their cards
      // in hand and deck (its dearer events first)
      whenPlayed: (g, self) => {
        const foe = g.other(self.controller)
        const pl = g.player(foe)
        const cards = [...pl.hand, ...pl.deck, ...pl.resources.filter((r) => g.def(r.card).keywords?.plot || g.def(r.card).keywords?.smuggle).map((r) => r.card)]
        const score: Record<string, number> = {}
        for (const c of cards) {
          const d = g.def(c)
          if (d.type === 'leader' || d.token) continue
          score[d.name] = (score[d.name] ?? 0) + 1 + 0.3 * d.cost + (d.type === 'event' ? 1 : 0)
        }
        for (const c of pl.hand) {
          const d = g.def(c)
          if (score[d.name] !== undefined) score[d.name] += 1
        }
        const names = Object.keys(score).sort()
        if (!names.length) return
        const wanted = [...names].sort((a, b) => score[b] - score[a])[0]
        const pick = g.option(self.controller, 'Ryder Azadi: name a card', names, { ai: names.indexOf(wanted), source: self.def.id })
        g.banWhile(foe, names[pick], self.id)
      },
    },
  },
  {
    card: 'swu-IBH-052',
    name: 'Watch This',
    text: "Return a non-leader unit that costs 6 or less to its owner's hand. Exhaust each other enemy unit in the same arena.",
    front: {
      // The AI: the dearest enemy unit it can return (its upgrades go with it)
      play: (g, self) => {
        const ids = all(g, (u) => !g.isLeader(u) && g.cost(u) <= 6)
        const worth = (id: string) => g.cost(g.unit(id)!) + g.unit(id)!.upgrades.length * 1.5 + 0.2 * threat(g, id)
        const foes = enemy(g, self, (u) => !g.isLeader(u) && g.cost(u) <= 6).sort((a, b) => worth(b) - worth(a))
        const pick = g.chooseOne(self.controller, 'Watch This: return a non-leader unit that costs 6 or less to its owner’s hand', ids, { ai: foes[0] ?? ids[0], firm: true, source: self.def.id })
        if (!pick) return
        const arena = g.unit(pick)!.arena
        g.returnToHand(pick)
        for (const id of enemy(g, self, (u) => u.arena === arena && !u.exhausted)) g.exhaust(id)
      },
    },
  },
  {
    card: 'swu-ASH-236',
    name: 'Far Far Away',
    text: "Return a friendly non-leader unit to its owner's hand. If you do, return an enemy non-leader unit to its owner's hand.",
    front: {
      // The AI: its own cheapest unit to replay (a When Played worth a little, damage too), then
      // the dearest enemy unit (the user, 2026-12-01: "play a small unit and bounce a big unit");
      // when it plays it at all: ai.ts (bounceGain)
      play: (g, self) => {
        const mine = friendly(g, self, (u) => !g.isLeader(u))
        if (!mine.length) return
        const again = (id: string) => {
          const u = g.unit(id)!
          return (/\[When Played/.test(g.def(u).text ?? '') ? 1 : 0) + u.damage * 0.5 - g.cost(u) - u.upgrades.length * 1.5
        }
        const own = g.chooseOne(self.controller, 'Far Far Away: return a friendly non-leader unit to its owner’s hand', mine, {
          ai: [...mine].sort((a, b) => again(b) - again(a))[0],
          firm: true,
          source: self.def.id,
        })
        if (!own) return
        g.returnToHand(own)
        const worth = (id: string) => g.cost(g.unit(id)!) + g.unit(id)!.upgrades.length * 1.5
        const foes = enemy(g, self, (u) => !g.isLeader(u)).sort((a, b) => worth(b) - worth(a))
        const pick = g.chooseOne(self.controller, 'Far Far Away: return an enemy non-leader unit to its owner’s hand', foes, { ai: foes[0], firm: true, source: self.def.id })
        if (pick) g.returnToHand(pick)
      },
    },
  },
  {
    card: 'swu-LAW-132',
    name: 'The Tree Remembers',
    text: "An enemy unit loses all abilities for this phase. If it costs 3 or less, defeat it.",
    front: {
      // The AI: the dearest enemy unit that costs 3 or less (defeated), else the one doing most
      play: (g, self) => {
        const foes = enemy(g, self)
        const cheap = foes.filter((id) => g.cost(g.unit(id)!) <= 3 && !g.isLeader(g.unit(id)!)).sort((a, b) => g.cost(g.unit(b)!) - g.cost(g.unit(a)!))
        const pick = g.chooseOne(self.controller, 'The Tree Remembers: an enemy unit loses all abilities for this phase; if it costs 3 or less, defeat it', foes, {
          ai: cheap[0] ?? mostThreat(g, foes),
          firm: true,
          source: self.def.id,
        })
        if (!pick) return
        g.blankForPhase(pick)
        const u = g.unit(pick)
        if (u && g.cost(u) <= 3) g.defeat(pick, self)
      },
    },
  },
  // --- Icons 2027 (IC27): the Rares and Legendaries not scripted yet (2026-12-03) ---
  {
    card: 'swu-IC27-013',
    name: 'Nute Gunray',
    subtitle: 'Ring Ring, Space Calling',
    text: 'Each other friendly [{Separatist}] unit gains [Restore 1].',
    front: {
      gives: (g, self, u) => (u.id !== self.id && g.controller(u) === self.controller && g.def(u).traits.includes('Separatist') ? { keywords: { restore: 1 } } : undefined),
    },
  },
  {
    card: 'swu-IC27-014',
    name: 'Dryden Vos',
    subtitle: 'Thumb-Spiking the Scale',
    text: '[On Attack:] You may deal 1 damage to a friendly unit. If it survives, give an Experience token to it.',
    front: {
      onAttack: (g, self) => {
        const p = self.controller
        // The strongest that survives it (the attacker's own damage taken counted after)
        const good = friendly(g, self, (u) => left(g, u.id) > (u.id === self.id ? 1 + attackBack(g, self) : 1)).sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))[0]
        const pick = g.chooseOne(p, 'Dryden Vos: you may deal 1 damage to a friendly unit; if it survives, give it an Experience token', friendly(g, self), { optional: true, ai: good ?? 'none', source: self.def.id })
        if (!pick) return
        g.damage(pick, 1, self)
        if (g.unit(pick)) g.giveToken(pick, 'Experience')
      },
    },
  },
  {
    card: 'swu-IC27-019',
    name: 'Soulless One',
    subtitle: 'Soulless Fun',
    text: '[When Played:] Choose an enemy ground unit. While this unit is in play, the chosen unit gets -3/-0.',
    front: {
      whenPlayed: (g, self) => {
        const foes = enemy(g, self, (u) => u.arena === 'ground')
        const strongest = [...foes].sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))[0]
        const pick = g.chooseOne(self.controller, 'Soulless One: choose an enemy ground unit; it gets -3/-0 while Soulless One is in play', foes, { ai: strongest, source: self.def.id })
        if (!pick) return
        g.state.effects.push({ unit: pick, power: -3, hp: 0, until: 'while', source: self.id })
        g.log(`${g.name(pick)} gets -3/-0 while Soulless One is in play`, self.controller)
      },
    },
  },
  {
    card: 'swu-IC27-021',
    name: 'General Grievous',
    subtitle: 'Four-Armed Menace',
    text: "[When you play an upgrade on this unit:] Choose one that hasn't been chosen this phase:\n• Give an Experience token to him.\n• Heal 3 damage from your base.\n• Draw a card.",
    front: {
      whenUpgradePlayedOn: (g, self) => {
        const p = self.controller
        const modes = ['Give an Experience token to him', 'Heal 3 damage from your base', 'Draw a card']
        const open = [0, 1, 2].filter((i) => !g.used(self, `mode${i}`))
        if (!open.length) return
        // A card first, the base healed when it has taken 3, else the token
        const hurt = g.player(p).base.damage >= 3
        const prefer = [2, hurt ? 1 : 0, hurt ? 0 : 1].find((i) => open.includes(i))!
        const which = open[g.option(p, "General Grievous: choose one that hasn't been chosen this phase", open.map((i) => modes[i]), { ai: open.indexOf(prefer), source: self.def.id })]
        g.use(self, `mode${which}`)
        if (which === 0) g.giveToken(self.id, 'Experience')
        else if (which === 1) g.heal(baseOf(p), 3, self)
        else g.draw(p, 1)
      },
    },
  },
  {
    card: 'swu-IC27-023',
    name: 'Grand Moff Tarkin',
    subtitle: 'Cracking Down on Lothal',
    text: 'Each friendly unit with [Sentinel] gets +1/+1.',
    front: {
      gives: (g, self, u) => (g.controller(u) === self.controller && g.keywords(u).sentinel ? { power: 1, hp: 1 } : undefined),
    },
  },
  {
    card: 'swu-IC27-024',
    name: 'Grand Admiral Thrawn',
    subtitle: 'Listen to Me Carefully',
    text: '[When Played / On Attack / When Defeated:] You may give an Experience token to another friendly unit. It gains [Sentinel] for this phase.',
    front: {
      whenPlayed: (g, self) => thrawnSentinel(g, self),
      onAttack: (g, self) => thrawnSentinel(g, self),
      whenDefeated: (g, self) => thrawnSentinel(g, self),
    },
  },
  {
    card: 'swu-IC27-029',
    name: 'Chimaera',
    subtitle: "Grand Admiral's Might",
    text: '[Shielded]\n[When Played:] Give an Experience token to each friendly unit for each upgrade on it. Then, heal 1 damage from your base for each friendly upgrade.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const counts = friendly(g, self).map((id) => [id, g.unit(id)!.upgrades.length] as const)
        for (const [id, n] of counts) if (n) g.giveToken(id, 'Experience', n)
        const total = g.upgrades().filter((u) => u.controller === p).length
        if (total) g.heal(baseOf(p), total, self)
      },
    },
  },
  {
    card: 'swu-IC27-031',
    name: 'BB-8',
    subtitle: 'Frazzled Friend',
    text: '[On Attack:] Heal 1 damage from a friendly unit. If you do, deal 1 damage to an enemy unit.',
    front: {
      onAttack: (g, self) => {
        const p = self.controller
        const hurt = friendly(g, self, (u) => u.damage > 0)
        if (!hurt.length) return
        const heal = g.chooseOne(p, 'BB-8: heal 1 damage from a friendly unit', hurt, { ai: 'help', source: self.def.id })
        if (!heal) return
        g.heal(heal, 1, self)
        const foes = enemy(g, self)
        const hit = g.chooseOne(p, 'BB-8: deal 1 damage to an enemy unit', foes, { ai: bestHit(g, self, foes, 1) ?? 'harm', source: self.def.id })
        if (hit) g.damage(hit, 1, self)
      },
    },
  },
  {
    card: 'swu-IC27-038',
    name: 'Admiral Holdo',
    subtitle: 'We Are the Spark',
    text: 'Draw 1 more card during the regroup phase.',
    front: { regroupDraws: 1 },
  },
  {
    card: 'swu-IC27-045',
    name: "Qi'ra",
    subtitle: 'Survivor',
    text: '[When Played:] Give 2 Experience token sto this unit.\n[When Defeated:] Choose a unit. You may give an Experience token to it for each Experience token that was on this unit.',
    front: {
      whenPlayed: (g, self) => g.giveToken(self.id, 'Experience', 2),
      whenDefeated: (g, self) => {
        const n = (self.defeatedWith ?? []).filter((d) => g.def({ def: d }).name === 'Experience').length
        if (!n) return
        const best = friendly(g, self, (u) => u.id !== self.id).sort((a, b) => threat(g, b) - threat(g, a))[0]
        const pick = g.chooseOne(self.controller, `Qi'ra: you may give ${n} Experience token${n > 1 ? 's' : ''} to a unit`, all(g), { optional: true, ai: best ?? 'none', source: self.def.id })
        if (pick) g.giveToken(pick, 'Experience', n)
      },
    },
  },
  {
    card: 'swu-IC27-057',
    name: 'Director Krennic',
    subtitle: 'Architect of Annihilation',
    text: '[Action [Arrow]:] Play a unit that costs 7 or more from your hand. It costs [2] less.',
    front: {
      actions: [
        {
          label: 'play a unit that costs 7 or more for 2 less',
          exhaust: true,
          can: (g, self) => krennicUnits(g, self.controller).length > 0,
          run: (g, self) => {
            const p = self.controller
            const pick = g.chooseOne(p, 'Director Krennic: play a unit that costs 7 or more from your hand; it costs 2 less', krennicUnits(g, p), { ai: 'best', source: self.def.id })
            if (pick) g.playCard(p, pick, { discount: 2 })
          },
        },
      ],
    },
  },
  {
    card: 'swu-IC27-060',
    name: 'Jabba the Hutt',
    subtitle: 'Bounties Left and Right',
    text: '[Action [Arrow]:] Choose an enemy unit. For this phase, while that unit is defending, the attacker gets +4/+0.',
    front: {
      actions: [
        {
          label: 'mark an enemy unit: its attackers get +4/+0',
          exhaust: true,
          can: (g, self) => enemy(g, self).length > 0,
          run: (g, self) => {
            const foes = enemy(g, self)
            const pick = g.chooseOne(self.controller, 'Jabba the Hutt: choose an enemy unit; for this phase, while it is defending, the attacker gets +4/+0', foes, { ai: mostThreat(g, foes), source: self.def.id })
            if (!pick) return
            g.state.effects.push({ unit: pick, power: 0, hp: 0, until: 'phase', source: self.id, defendBonus: 4 })
            g.log(`For this phase, units attacking ${g.name(pick)} get +4/+0`, self.controller)
          },
        },
      ],
    },
  },
  {
    card: 'swu-IC27-062',
    name: 'Admiral Motti',
    subtitle: 'Conan in Command',
    text: '[Hidden]\n[On Attack:] Give an Experience token to each other friendly [{Imperial}] unit.',
    front: {
      onAttack: (g, self) => {
        for (const id of friendly(g, self, (u) => u.id !== self.id && g.hasTrait(u, 'Imperial'))) g.giveToken(id, 'Experience')
      },
    },
  },
  {
    card: 'swu-IC27-066',
    name: 'Mother Talzin',
    subtitle: 'The Time Has Come',
    text: "[When Played:] You may play a [Villainy] unit that costs 4 or less from your discard pile for free. If it's not a [{Night}] or [{Undead}] unit, deal damage equal to its cost to this unit.",
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const night = (d: CardDef) => d.traits.includes('Night') || d.traits.includes('Undead')
        const ids = g
          .player(p)
          .discard.filter((c) => {
            const d = g.def(c)
            return d.type === 'unit' && d.aspects.includes('Villainy') && d.cost <= 4 && g.canPlay(p, c.id, { free: true })
          })
          .map((c) => c.id)
        if (!ids.length) return
        // A Night or Undead unit, free of the damage, else the dearest that leaves her alive
        const room = g.unit(self.id) ? left(g, self.id) : 0
        const best = [...ids].sort((a, b) => {
          const da = g.def(g.card(a)!)
          const db = g.def(g.card(b)!)
          const ok = (d: CardDef) => (night(d) ? 2 : d.cost < room ? 1 : 0)
          return ok(db) - ok(da) || db.cost - da.cost
        })[0]
        const pick = g.chooseOne(p, 'Mother Talzin: you may play a Villainy unit that costs 4 or less from your discard pile for free', ids, { optional: true, ai: best, source: self.def.id })
        if (!pick) return
        const d = g.def(g.card(pick)!)
        g.playCard(p, pick, { free: true })
        if (!night(d) && g.unit(self.id)) g.damage(self.id, d.cost, self)
      },
    },
  },
  {
    card: 'swu-IC27-071',
    name: 'Avar Kriss',
    subtitle: 'For Light and Life',
    text: '[Raid 1]\nThis unit gains [Raid 1] for each other friendly unit.',
    front: {
      gives: (g, self, u) => {
        if (u.id !== self.id) return undefined
        const others = friendly(g, self, (x) => x.id !== self.id).length
        return others ? { keywords: { raid: others } } : undefined
      },
    },
  },
  {
    card: 'swu-IC27-076',
    name: 'Clone Commander Cody',
    subtitle: 'Loyal to the Republic',
    text: '[When another friendly [{Republic}] unit enters play:] Give an Experience token to it.',
    front: {
      triggersIf: {
        whenFriendlyEnters: (g, self) => {
          const u = self.other ? g.unit(self.other) : undefined
          return !!u && u.id !== self.id && g.hasTrait(u, 'Republic')
        },
      },
      whenFriendlyEnters: (g, self) => {
        if (self.other && g.unit(self.other)) g.giveToken(self.other, 'Experience')
      },
    },
  },
  {
    card: 'swu-IC27-078',
    name: 'Anakin Skywalker',
    subtitle: 'Destined for Darkness',
    text: '[When Defeated:] Search your deck for a card named Darth Vader, reveal it, and draw it.\nWhile this unit is in your discard pile, ignore the aspect penalties on cards you play named Darth Vader.',
    front: {
      whenDefeated: (g, self) => {
        const p = self.controller
        const vaders = g.player(p).deck.filter((c) => g.def(c).name === 'Darth Vader').map((c) => c.id)
        const pick = g.chooseOne(p, vaders.length ? 'Anakin Skywalker: search your deck for a card named Darth Vader' : 'Anakin Skywalker: no Darth Vader in your deck', vaders, { ai: 'best', source: self.def.id })
        if (!pick) return
        g.reveal(p, [pick], self)
        g.drawCard(p, pick)
      },
      waivesPenalty: (card) => card.name === 'Darth Vader',
    },
  },
  {
    card: 'swu-IC27-083',
    name: 'Padmé Amidala',
    subtitle: 'With Great Pleasure',
    text: '[Sentinel]\nOther friendly [Heroism] units get +3/+3.',
    front: {
      gives: (g, self, u) => (u.id !== self.id && g.controller(u) === self.controller && g.def(u).aspects.includes('Heroism') ? { power: 3, hp: 3 } : undefined),
    },
  },
  {
    card: 'swu-IC27-084',
    name: 'Negotiator',
    subtitle: 'Prepare the Troops',
    text: '[Sentinel]\n[On Attack/When Defeated:] Resource the top card of your deck. Then, you may return a friendly resource to its owner\'s hand.',
    front: {
      onAttack: (g, self) => negotiator(g, self),
      whenDefeated: (g, self) => negotiator(g, self),
    },
  },
  {
    card: 'swu-IC27-101',
    name: 'General Hux',
    subtitle: 'Fire Ventral Cannons!',
    text: '[Overwhelm]\nEach other friendly {first order} unit gets +1/+0 and gains [Overwhelm].',
    front: {
      gives: (g, self, u) => (u.id !== self.id && g.controller(u) === self.controller && g.def(u).traits.includes('First Order') ? { power: 1, keywords: { overwhelm: true } } : undefined),
    },
  },
  {
    card: 'swu-IC27-102',
    name: 'Third Sister',
    subtitle: 'Reckless',
    text: '[On Attack:] Deal 1 damage to a friendly ground unit and 1 damage to an enemy ground unit.',
    front: {
      onAttack: (g, self) => {
        const p = self.controller
        // Her own damage: the friendly ground unit with the most HP left, not one it would defeat
        const own = friendly(g, self, (u) => u.arena === 'ground')
        const safe = [...own].sort((a, b) => left(g, b) - (b === self.id ? attackBack(g, self) : 0) - (left(g, a) - (a === self.id ? attackBack(g, self) : 0)))[0]
        const mine = g.chooseOne(p, 'Third Sister: deal 1 damage to a friendly ground unit', own, { ai: safe, source: self.def.id })
        if (mine) g.damage(mine, 1, self)
        const foes = enemy(g, self, (u) => u.arena === 'ground')
        const hit = g.chooseOne(p, 'Third Sister: deal 1 damage to an enemy ground unit', foes, { ai: bestHit(g, self, foes, 1) ?? 'harm', source: self.def.id })
        if (hit) g.damage(hit, 1, self)
      },
    },
  },
  {
    card: 'swu-IC27-103',
    name: 'Grand Inquisitor',
    subtitle: 'How the Mighty Will Fall',
    text: 'While this unit is damaged, he gains [Raid 3] and [Saboteur].',
    front: {
      gives: (_g, self, u) => (u.id === self.id && u.damage > 0 ? { keywords: { raid: 3, saboteur: true } } : undefined),
    },
  },
  {
    card: 'swu-IC27-104',
    name: "The Inquisitor's TIE",
    subtitle: 'Would Rather Win',
    text: '[On Attack:] Each player with 4 or more cards in their hand discards a card from their hand.',
    front: {
      onAttack: (g, self) => {
        for (const p of [self.controller, g.other(self.controller)])
          if (g.player(p).hand.length >= 4) g.discardChosen(p, 1, "The Inquisitor's TIE: discard a card from your hand", self.def.id)
      },
    },
  },
  {
    card: 'swu-IC27-106',
    name: 'Kylo Ren',
    subtitle: 'Relentless',
    text: '[Hidden]\n[On Attack:] If this is the first time this unit has attacked this phase, ready him.',
    front: {
      onAttack: (g, self) => {
        if (g.attackedThisPhase().filter((id) => id === self.id).length !== 1) return
        g.ready(self.id)
        g.log('Kylo Ren readies', self.controller)
      },
    },
  },
  {
    card: 'swu-IC27-107',
    name: 'Aurra Sing',
    subtitle: 'Getting Even',
    text: '[Hidden]\n[Action [Arrow]:] Deal 4 damage to a unit.',
    front: {
      actions: [
        {
          label: 'deal 4 damage to a unit',
          exhaust: true,
          can: (g) => g.units().length > 0,
          run: (g, self) => {
            const foes = enemy(g, self)
            const pick = g.chooseOne(self.controller, 'Aurra Sing: deal 4 damage to a unit', all(g), { ai: bestHit(g, self, foes, 4) ?? 'harm', source: self.def.id })
            if (pick) g.damage(pick, 4, self)
          },
        },
      ],
    },
  },
  {
    card: 'swu-IC27-110',
    name: 'Supremacy',
    subtitle: 'Destroy the Resistance',
    text: '[When Played:] Deal damage to a base equal to half its remaining HP, rounded down.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const pick = g.chooseOne(p, 'Supremacy: deal damage to a base equal to half its remaining HP, rounded down', [baseOf(g.other(p)), baseOf(p)], { ai: baseOf(g.other(p)), firm: true, source: self.def.id })
        if (!pick) return
        const base = g.player(pick === baseOf(0) ? 0 : 1).base
        g.damage(pick, Math.floor(Math.max(0, g.def(base).hp - base.damage) / 2), self)
      },
    },
  },
  {
    card: 'swu-IC27-116',
    name: 'Black One',
    subtitle: 'Draw Fire, Twice',
    text: '[When Played/When Defeated:] Draw a card.',
    front: {
      whenPlayed: (g, self) => g.draw(self.controller, 1),
      whenDefeated: (g, self) => g.draw(self.controller, 1),
    },
  },
  {
    card: 'swu-IC27-122',
    name: 'The Ghost',
    subtitle: 'Whale Watching',
    text: '[Overwhelm]\n[When a friendly unit deals damage to an enemy base:] If you have 7 or fewer cards in your hand, draw a card.',
    front: {
      triggersIf: { whenFriendlyDamagesBase: (g, self) => g.player(self.controller).hand.length <= 7 },
      whenFriendlyDamagesBase: (g, self) => {
        if (g.player(self.controller).hand.length <= 7) g.draw(self.controller, 1)
      },
    },
  },
  {
    card: 'swu-IC27-126',
    name: 'Saw Gerrera',
    subtitle: 'For the Cause',
    text: "[On Attack:] You may double another friendly unit's power for this phase.",
    front: {
      onAttack: (g, self) => {
        const p = self.controller
        const ids = friendly(g, self, (u) => u.id !== self.id && g.power(u) > 0)
        // One that can still attack this phase, the strongest
        const best = ids.filter((id) => g.canAttack(id)).sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))[0]
        const pick = g.chooseOne(p, "Saw Gerrera: you may double another friendly unit's power for this phase", ids, { optional: true, ai: best ?? 'none', source: self.def.id })
        if (!pick) return
        const power = g.power(g.unit(pick)!)
        g.buff(pick, power, 0, 'phase')
        g.log(`${g.name(pick)} gets +${power}/+0 for this phase`, p)
      },
    },
  },
  {
    card: 'swu-IC27-138',
    name: 'Banshee',
    subtitle: 'Scream Machine',
    text: '[On Attack:] You may search the top 5 cards of your deck for a non-unit card, reveal it, and put it on top of your deck.',
    front: {
      onAttack: (g, self) => {
        const p = self.controller
        const top = g.top(p, 5)
        const found = top.filter((c) => g.def(c).type !== 'unit').map((c) => c.id)
        if (!found.length) return
        const pick = g.chooseOne(p, 'Banshee: you may search the top 5 cards of your deck for a non-unit card and put it on top', found, { optional: true, ai: 'best', source: self.def.id, seen: top.map((c) => c.id) })
        if (!pick) return
        g.reveal(p, [pick], self)
        g.shuffleToBottom(p, top.filter((c) => c.id !== pick).map((c) => c.id))
        g.toTop(p, pick)
      },
    },
  },
  {
    card: 'swu-IC27-142',
    name: 'Greedo',
    subtitle: 'Big-Timer',
    text: '[Ambush]\nWhile attacking or defending, this unit deals combat damage after the other attacking or defending unit.',
    front: { strikesLast: true },
  },
  {
    card: 'swu-IC27-144',
    name: 'Jango Fett',
    subtitle: 'Straight Shooter',
    text: '[Ambush]\n[When Defeated:] You may discard a card from your hand. If you do, return an event from your discard pile to your hand.',
    front: {
      whenDefeated: (g, self) => {
        const p = self.controller
        const pl = g.player(p)
        if (!pl.hand.length) return
        const events = () => pl.discard.filter((c) => g.def(c).type === 'event')
        const best = Math.max(0, ...events().map((c) => g.def(c).cost))
        const worst = Math.min(...pl.hand.map((c) => g.def(c).cost))
        if (!g.may(p, 'Jango Fett: discard a card from your hand to return an event from your discard pile to your hand?', { yes: 'Discard', no: 'Skip', ai: best > worst, source: self.def.id })) return
        if (!g.discardChosen(p, 1, 'Jango Fett: discard a card from your hand', self.def.id)) return
        const pick = g.chooseOne(p, 'Jango Fett: return an event from your discard pile to your hand', events().map((c) => c.id), { ai: 'best', source: self.def.id })
        if (pick) g.fromDiscard(p, pick)
      },
    },
  },
  {
    card: 'swu-IC27-145',
    name: 'Poggle the Lesser',
    subtitle: 'Secret Designs',
    text: '[On Attack:] You may pay [1] and discard a card from your hand. If you do, the next card you play this phase costs [3] less.',
    front: {
      onAttack: (g, self) => {
        const p = self.controller
        const pl = g.player(p)
        if (!pl.hand.length || !g.canPay(p, 1)) return
        // Worth it when a card in hand then gets played this phase that couldn't be otherwise
        const room = g.readyResources(p) - 1
        const wins = pl.hand.length >= 2 && pl.hand.some((c) => g.price(p, c.id) > room + 1 && g.price(p, c.id) - 3 <= room)
        if (!g.may(p, 'Poggle the Lesser: pay 1 and discard a card so the next card you play this phase costs 3 less?', { yes: 'Pay and discard', no: 'Skip', ai: wins, source: self.def.id })) return
        g.pay(p, 1)
        if (!g.discardChosen(p, 1, 'Poggle the Lesser: discard a card from your hand', self.def.id)) return
        g.discountNext(p, ':card', 3)
        g.log('The next card played this phase costs 3 less', p)
      },
    },
  },
  {
    card: 'swu-IC27-146',
    name: 'Boba Fett',
    subtitle: 'Compensated If He Dies',
    text: '[When Attack Ends:] If the defending unit was defeated, you may ready 2 resources.',
    front: {
      triggersIf: { whenAttackEnds: (g, self) => !!self.other && !g.unit(self.other) },
      whenAttackEnds: (g, self) => {
        const p = self.controller
        const spent = g.player(p).resources.filter((r) => r.exhausted)
        if (!spent.length) return
        if (!g.may(p, 'Boba Fett: ready 2 resources?', { yes: 'Ready them', no: 'Skip', ai: true, source: self.def.id })) return
        for (const r of spent.slice(0, 2)) r.exhausted = false
        g.log(`${g.player(p).name} readies ${Math.min(2, spent.length)} resource${spent.length > 1 ? 's' : ''}`, p)
      },
    },
  },
  {
    card: 'swu-IC27-147',
    name: 'Asajj Ventress',
    subtitle: 'Death From Above',
    text: 'If a friendly non-leader ground unit would deal combat damage while attacking a base, you may reveal this unit from your hand and pay [5][Cunning][Villainy]. If you do, return the attacker to its owner\'s hand and put this unit into play as the attacker. She deals combat damage to that base instead.',
    front: { replacesBaseAttacker: { cost: 5, fits: () => true } },
  },
  {
    card: 'swu-IC27-149',
    name: 'The Invisible Hand',
    subtitle: 'Confederate Might',
    text: '[When Played/When Defeated:] The next card you play this phase costs [9] less.',
    front: {
      whenPlayed: (g, self) => g.discountNext(self.controller, ':card', 9),
      whenDefeated: (g, self) => g.discountNext(self.controller, ':card', 9),
    },
  },
  {
    card: 'swu-IC27-158',
    name: 'Millennium Falcon',
    subtitle: 'Ya-Hoo!',
    text: "[When Attack Ends:] You may pay [1]. If you do, return a friendly unit that costs 3 or less to its owner's hand. If it's returned to your hand, you may play it for free.",
    front: {
      whenAttackEnds: (g, self) => {
        const p = self.controller
        if (!g.canPay(p, 1)) return
        const ids = friendly(g, self, (u) => !g.isLeader(u) && g.cost(u) <= 3)
        if (!ids.length) return
        // Again for its When Played, or to heal it: one with a When Played ability, or damaged
        const again = ids
          .map((id) => g.unit(id)!)
          .filter((u) => !g.def(u).token && (/When Played/.test(g.def(u).text ?? '') || u.damage > 0))
          .sort((a, b) => g.cost(b) - g.cost(a))[0]
        const pick = g.chooseOne(p, "Millennium Falcon: you may pay 1 to return a friendly unit that costs 3 or less to its owner's hand (and play it for free)", ids, { optional: true, ai: again?.id ?? 'none', source: self.def.id })
        if (!pick || !g.pay(p, 1)) return
        const owner = g.unit(pick)!.owner
        g.returnToHand(pick)
        if (owner === p && g.player(p).hand.some((c) => c.id === pick)) g.mayPlay(p, pick, `Millennium Falcon: play ${g.name(pick)} for free?`, { free: true, source: self.def.id })
      },
    },
  },
  {
    card: 'swu-IC27-179',
    name: 'Morgan Elsbeth',
    subtitle: 'Tales Based on Truths',
    text: '[On Attack:] Reveal the top card of your deck. If it costs 6 or more, draw it. Otherwise, discard it.',
    front: {
      onAttack: (g, self) => {
        const p = self.controller
        const [top] = g.top(p, 1)
        if (!top) return
        g.reveal(p, [top.id], self)
        if (g.def(top).cost >= 6) g.drawCard(p, top.id)
        else g.mill(p, top.id)
      },
    },
  },
  {
    card: 'swu-IC27-187',
    name: 'Jar Jar Binks',
    subtitle: 'Bumbling Representative',
    text: '[On Attack:] Discard a card from your deck. If it costs 6 or more, this unit gets +4/+0 for this attack.',
    front: {
      onAttack: (g, self) => {
        const p = self.controller
        const [top] = g.top(p, 1)
        if (!top) return
        g.mill(p, top.id)
        if (g.def(top).cost >= 6 && g.unit(self.id)) {
          g.buff(self.id, 4, 0, 'attack')
          g.log('Jar Jar Binks gets +4/+0 for this attack', p)
        }
      },
    },
  },
  // --- Icons 2027 Commons and Uncommons (the user, 2026-12-03: all of the set supported) ---
  {
    card: 'swu-IC27-002',
    name: "Rey",
    subtitle: "In Balance",
    text: "[Action [[1], Arrow]:] Give an Experience token to a damaged unit.",
    backText: "[On Attack:] You may give an Experience token to a damaged unit.",
    front: {
      actions: [
        {
          label: 'give an Experience token to a damaged unit',
          resources: 1,
          exhaust: true,
          can: (g) => all(g, (u) => u.damage > 0).length > 0,
          run: (g, self) => {
            const mine = friendly(g, self, (u) => u.damage > 0).sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))
            const pick = g.chooseOne(self.controller, 'Rey: give an Experience token to a damaged unit', all(g, (u) => u.damage > 0), { ai: mine[0] ?? 'help', source: self.def.id })
            if (pick) g.giveToken(pick, 'Experience')
          },
        },
      ],
    },
    back: {
      onAttack: (g, self) => {
        const mine = friendly(g, self, (u) => u.damage > 0).sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))
        const pick = g.chooseOne(self.controller, 'Rey: you may give an Experience token to a damaged unit', all(g, (u) => u.damage > 0), { optional: true, ai: mine[0] ?? 'none', source: self.def.id })
        if (pick) g.giveToken(pick, 'Experience')
      },
    },
  },
  {
    card: 'swu-IC27-005',
    name: "Darth Maul",
    subtitle: "Mechanism of Menace",
    text: "[Action [[1], Arrow]:] Deal 1 damage to a unit.",
    backText: "[On Attack:] You may deal 1 damage to a unit.",
    front: {
      actions: [
        {
          label: 'deal 1 damage to a unit',
          resources: 1,
          exhaust: true,
          can: (g) => all(g).length > 0,
          run: (g, self) => {
            const pick = g.chooseOne(self.controller, 'Darth Maul: deal 1 damage to a unit', all(g), { ai: bestHit(g, self, enemy(g, self), 1) ?? 'harm', source: self.def.id })
            if (pick) g.damage(pick, 1, self)
          },
        },
      ],
    },
    back: {
      onAttack: (g, self) => {
        const pick = g.chooseOne(self.controller, 'Darth Maul: you may deal 1 damage to a unit', all(g), { optional: true, ai: bestHit(g, self, enemy(g, self), 1) ?? 'harm', source: self.def.id })
        if (pick) g.damage(pick, 1, self)
      },
    },
  },
  {
    card: 'swu-IC27-007',
    name: "Asajj Ventress",
    subtitle: "Bald and Beautiful",
    text: "[Action [Arrow]:] Attack with a unit. After completing this attack, if the attacker survived, you may ready a resource.",
    backText: "[Saboteur]\n[On Attack:] You may ready a resource.",
    front: {
      actions: [
        {
          label: 'attack with a unit, then ready a resource',
          exhaust: true,
          can: (g, self) => friendly(g, self, (u) => g.canAttack(u.id)).length > 0,
          run: (g, self) => {
            const p = self.controller
            const ids = friendly(g, self, (u) => g.canAttack(u.id))
            const strongest = [...ids].sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))[0]
            const pick = g.chooseOne(p, 'Asajj Ventress: attack with a unit', ids, { ai: strongest, source: self.def.id })
            if (!pick || !g.attackWith(pick) || !g.unit(pick)) return
            if (g.player(p).resources.some((r) => r.exhausted) && g.may(p, 'Asajj Ventress: the attacker survived. Ready a resource?', { yes: 'Ready a resource', source: self.def.id })) g.readyResource(p)
          },
        },
      ],
    },
    back: {
      onAttack: (g, self) => {
        const p = self.controller
        if (g.player(p).resources.some((r) => r.exhausted) && g.may(p, 'Asajj Ventress: you may ready a resource', { yes: 'Ready a resource', source: self.def.id })) g.readyResource(p)
      },
    },
  },
  {
    card: 'swu-IC27-016',
    name: "Rune Haako",
    subtitle: "Scheming Second",
    text: "[When Played:] If a friendly unit was defeated this phase, you may give a unit -1/-1 for this phase.",
    front: {
      whenPlayed: (g, self) => {
        if (!g.fellThisPhase(self.controller, () => true)) return
        const pick = g.chooseOne(self.controller, 'Rune Haako: you may give a unit -1/-1 for this phase', all(g), { optional: true, ai: bestHit(g, self, enemy(g, self), 1) ?? 'harm', source: self.def.id })
        if (pick) g.buff(pick, -1, -1, 'phase')
      },
    },
  },
  {
    card: 'swu-IC27-022',
    name: "Moff Gideon",
    subtitle: "Cold Calling",
    text: "If a friendly unit was defeated this phase, this unit costs [2] less to play.",
    front: {
      costsLessSelf: (g, p) => (g.fellThisPhase(p, () => true) ? 2 : 0),
    },
  },
  {
    card: 'swu-IC27-027',
    name: "AT-AT Suppressor",
    text: "[When Played:] Exhaust all ground units.",
    front: {
      whenPlayed: (g) => {
        for (const id of all(g, (u) => u.arena === 'ground')) g.exhaust(id)
      },
    },
  },
  {
    card: 'swu-IC27-030',
    name: "Lethal Crackdown",
    text: "Defeat a non-leader unit. Deal damage to your base equal to that unit's power.",
    front: {
      play: (g, self) => {
        const p = self.controller
        const ids = all(g, (u) => !g.isLeader(u))
        // The AI defeats the enemy's dearest unit, the weakest of those on a tie (less damage back)
        const target = enemy(g, self, (u) => !g.isLeader(u)).sort((a, b) => g.cost(g.unit(b)!) - g.cost(g.unit(a)!) || g.power(g.unit(a)!) - g.power(g.unit(b)!))[0]
        const pick = g.chooseOne(p, 'Lethal Crackdown: defeat a non-leader unit (its power is dealt to your base)', ids, { ai: target ?? 'harm', source: self.def.id })
        const unit = pick ? g.unit(pick) : undefined
        if (!unit) return
        const power = g.power(unit)
        g.defeat(unit.id, self)
        g.damage(baseOf(p), power)
      },
    },
  },
  {
    card: 'swu-IC27-033',
    name: "Clan Wren Rescuer",
    text: "[When Played:] Give an Experience token to a unit.",
    front: {
      whenPlayed: (g, self) => {
        const pick = g.chooseOne(self.controller, 'Clan Wren Rescuer: give an Experience token to a unit', all(g), { ai: 'help', source: self.def.id })
        if (pick) g.giveToken(pick, 'Experience')
      },
    },
  },
  {
    card: 'swu-IC27-034',
    name: "Obi-Wan's Interceptor",
    subtitle: "Nothing Too Fancy",
    text: "Other friendly [{Republic}] units get +0/+1.",
    front: {
      gives: (g, self, unit) => (unit.id !== self.id && g.controller(unit) === self.controller && g.hasTrait(unit, 'Republic') ? { hp: 1 } : undefined),
    },
  },
  {
    card: 'swu-IC27-036',
    name: "Concord Dawn Interceptors",
    text: "[Sentinel]\nThis unit gets [+2/+0] while defending.",
    front: {
      gives: (g, self, unit) => (unit.id === self.id && g.state.attack?.target === self.id ? { power: 2 } : undefined),
    },
  },
  {
    card: 'swu-IC27-040',
    name: "Rose Tico",
    subtitle: "In the Fight",
    text: "[Shielded]\n[On Attack:] You may give a Shield token to another [{Resistance}] unit.",
    front: {
      onAttack: (g, self) => {
        const ids = all(g, (u) => u.id !== self.id && g.hasTrait(u, 'Resistance'))
        const mine = friendly(g, self, (u) => u.id !== self.id && g.hasTrait(u, 'Resistance') && g.tokens(u.id, 'Shield') === 0)
        const pick = g.chooseOne(self.controller, 'Rose Tico: you may give a Shield token to another Resistance unit', ids, { optional: true, ai: mine[0] ?? 'none', source: self.def.id })
        if (pick) g.giveToken(pick, 'Shield')
      },
    },
  },
  {
    card: 'swu-IC27-046',
    name: "Vigilant Defense",
    text: "Give a friendly unit +0/+3 and [Sentinel] for this phase.\nHeal 3 damage from a friendly unit or base.\nDefeat an enemy unit with 3 or less remaining HP.",
    front: {
      play: (g, self) => {
        const p = self.controller
        const guard = g.chooseOne(p, 'Vigilant Defense: give a friendly unit +0/+3 and Sentinel for this phase', friendly(g, self), { ai: 'help', source: self.def.id })
        if (guard) {
          g.buff(guard, 0, 3, 'phase')
          g.grant(guard, { sentinel: true }, 'phase')
        }
        const hurt = friendly(g, self, (u) => u.damage > 0).sort((a, b) => g.unit(b)!.damage - g.unit(a)!.damage)
        const heal = g.chooseOne(p, 'Vigilant Defense: heal 3 damage from a friendly unit or base', [...friendly(g, self), baseOf(p)], {
          ai: hurt.length && g.unit(hurt[0])!.damage >= Math.min(3, g.player(p).base.damage) ? hurt[0] : baseOf(p),
          source: self.def.id,
        })
        if (heal) g.heal(heal, 3, self)
        const weak = enemy(g, self, (u) => g.hp(u) - u.damage <= 3)
        const dearest = [...weak].sort((a, b) => g.cost(g.unit(b)!) - g.cost(g.unit(a)!))[0]
        const kill = g.chooseOne(p, 'Vigilant Defense: defeat an enemy unit with 3 or less remaining HP', weak, { ai: dearest, source: self.def.id })
        if (kill) g.defeat(kill, self)
      },
    },
  },
  {
    card: 'swu-IC27-049',
    name: "Dexter Jettster",
    subtitle: "OBI-WANNNN!!!",
    text: "[On Attack:] You may pay [1]. If you do, look at the top 3 cards of your deck. Put any number of them on the bottom of your deck and the rest on top in any order.",
    front: {
      onAttack: (g, self) => {
        const p = self.controller
        if (!g.player(p).deck.length || !g.canPay(p, 1)) return
        if (!g.may(p, 'Dexter Jettster: you may pay 1 to look at the top 3 cards of your deck', { yes: 'Pay 1', source: self.def.id })) return
        if (!g.pay(p, 1)) return
        const top = g.top(p, 3)
        // The AI puts on the bottom what it can't pay for soon
        const far = top.filter((c) => g.def(c).cost > g.player(p).resources.length + 2).map((c) => c.id)
        const bottom = g.choose(p, 'Dexter Jettster: put any number of them on the bottom of your deck', top.map((c) => c.id), {
          min: 0,
          max: top.length,
          ai: far.length ? `ids:${far.join(',')}` : 'none',
          seen: top.map((c) => c.id),
          source: self.def.id,
        })
        for (const id of bottom) g.toBottom(p, id)
        // The rest on top, in the order picked: the first picked ends on top
        let rest = top.map((c) => c.id).filter((id) => !bottom.includes(id))
        const order: string[] = []
        while (rest.length > 1) {
          const next = g.chooseOne(p, 'Dexter Jettster: the next card from the top of your deck', rest, { ai: 'best', source: self.def.id }) ?? rest[0]
          order.push(next)
          rest = rest.filter((id) => id !== next)
        }
        order.push(...rest)
        for (const id of [...order].reverse()) g.toTop(p, id)
      },
    },
  },
  {
    card: 'swu-IC27-050',
    name: "Rotunda Senate Guards",
    text: "While this unit is undamaged, it gains [Sentinel].",
    front: {
      gives: (_g, self, unit) => (unit.id === self.id && unit.damage === 0 ? { keywords: { sentinel: true } } : undefined),
    },
  },
  {
    card: 'swu-IC27-053',
    name: "Disciples' Devotion",
    text: "While attached unit is exhausted, it gains [Sentinel].",
    front: {
      gives: (_g, self, unit) => (unit.id === self.attachedTo && unit.exhausted ? { keywords: { sentinel: true } } : undefined),
    },
  },
  {
    card: 'swu-IC27-054',
    name: "Moment of Peace",
    text: "Give a Shield token to a unit.",
    front: {
      play: (g, self) => {
        const pick = g.chooseOne(self.controller, 'Moment of Peace: give a Shield token to a unit', all(g), { ai: 'help', source: self.def.id })
        if (pick) g.giveToken(pick, 'Shield')
      },
    },
  },
  {
    card: 'swu-IC27-055',
    name: "Betrayed Trust",
    text: "Choose an enemy unit. For this phase, that unit can't deal combat damage.",
    front: {
      play: (g, self) => {
        const strongest = enemy(g, self).sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))[0]
        const pick = g.chooseOne(self.controller, "Betrayed Trust: choose an enemy unit; it can't deal combat damage this phase", enemy(g, self), { ai: strongest, source: self.def.id })
        if (pick) g.muteCombat(pick)
      },
    },
  },
  {
    card: 'swu-IC27-069',
    name: "Apology Accepted",
    text: "Defeat a friendly unit. You may give 2 Experience tokens to a unit.",
    front: {
      play: (g, self) => {
        const p = self.controller
        // The AI gives up its least: a token first, then the cheapest, weakest unit
        const least = friendly(g, self, (u) => !g.isLeader(u)).sort(
          (a, b) => Number(!g.def(g.unit(b)!).token) - Number(!g.def(g.unit(a)!).token) || g.cost(g.unit(a)!) - g.cost(g.unit(b)!) || g.power(g.unit(a)!) - g.power(g.unit(b)!),
        )[0]
        const gone = g.chooseOne(p, 'Apology Accepted: defeat a friendly unit', friendly(g, self), { ai: least ?? 'harm', source: self.def.id })
        if (gone) g.defeat(gone, self)
        const pick = g.chooseOne(p, 'Apology Accepted: you may give 2 Experience tokens to a unit', all(g), { optional: true, ai: 'help', source: self.def.id })
        if (pick) g.giveToken(pick, 'Experience', 2)
      },
    },
  },
  {
    card: 'swu-IC27-072',
    name: "Lor San Tekka",
    subtitle: "Secret Keeper",
    text: "[When Defeated:] You may give an Experience token to a [{Unique}] unit.",
    front: {
      whenDefeated: (g, self) => {
        const ids = all(g, (u) => !!g.def(u).unique)
        const mine = friendly(g, self, (u) => !!g.def(u).unique)
        const pick = g.chooseOne(self.controller, 'Lor San Tekka: you may give an Experience token to a unique unit', ids, { optional: true, ai: mine.length ? 'help' : 'none', source: self.def.id })
        if (pick) g.giveToken(pick, 'Experience')
      },
    },
  },
  {
    card: 'swu-IC27-085',
    name: "Inspiring Mentor",
    text: "Attach to a non-[{Vehicle}] unit.\nAttached unit gains: \"[On Attack/When Defeated:] Give an Experience token to another friendly unit.\"",
    front: {
      attachedOnAttack: (g, self) => mentor(g, self),
      attachedWhenDefeated: (g, self) => mentor(g, self),
    },
  },
  {
    card: 'swu-IC27-088',
    name: "Senator's Aide",
    text: "While you have the initiative, this unit gets [+2/+0].",
    front: {
      gives: (g, self, unit) => (unit.id === self.id && g.state.initiative === self.controller ? { power: 2 } : undefined),
    },
  },
  {
    card: 'swu-IC27-089',
    name: "Maz Kanata",
    subtitle: "It Calls to You",
    text: "[Hidden]\n[When you resource a card:] Give an Experience token to this unit.",
    front: {
      whenYouResource: (g, self) => g.giveToken(self.id, 'Experience'),
    },
  },
  {
    card: 'swu-IC27-090',
    name: "Homestead Militia",
    text: "While you control 6 or more resources, this unit gains [Sentinel].",
    front: {
      gives: (g, self, unit) => (unit.id === self.id && g.player(self.controller).resources.length >= 6 ? { keywords: { sentinel: true } } : undefined),
    },
  },
  {
    card: 'swu-IC27-092',
    name: "Resupply Carrier",
    text: "[When Played:] You may resource the top card of your deck.",
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        if (g.player(p).deck.length && g.may(p, 'Resupply Carrier: you may resource the top card of your deck', { yes: 'Resource it', source: self.def.id })) g.resourceFromDeck(p)
      },
    },
  },
  {
    card: 'swu-IC27-094',
    name: "Dogfight",
    text: "Attack with a unit, even if it's exhausted. That unit can't attack bases for this attack.",
    front: {
      play: (g, self) => {
        const ids = friendly(g, self, (u) => g.canAttack(u.id, { exhausted: true, noBases: true }))
        const strongest = [...ids].sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))[0]
        const pick = g.chooseOne(self.controller, "Dogfight: attack with a unit, even if it's exhausted (not a base)", ids, { ai: strongest, source: self.def.id })
        if (pick) g.attackWith(pick, { exhausted: true, noBases: true })
      },
    },
  },
  {
    card: 'swu-IC27-095',
    name: "Tandem Assault",
    text: "Attack with a space unit. If you do, attack with a ground unit, and that ground unit gets [+2/+0] for this attack.",
    front: {
      play: (g, self) => {
        const p = self.controller
        const strongest = (ids: string[]) => [...ids].sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))[0]
        const ships = friendly(g, self, (u) => u.arena === 'space' && g.canAttack(u.id))
        const ship = g.chooseOne(p, 'Tandem Assault: attack with a space unit', ships, { ai: strongest(ships), source: self.def.id })
        if (!ship || !g.attackWith(ship)) return
        const troops = friendly(g, self, (u) => u.arena === 'ground' && g.canAttack(u.id))
        const troop = g.chooseOne(p, 'Tandem Assault: attack with a ground unit (+2/+0)', troops, { ai: strongest(troops), source: self.def.id })
        if (troop) g.attackWith(troop, { power: 2 })
      },
    },
  },
  {
    card: 'swu-IC27-096',
    name: "Moment of Glory",
    text: "Give a unit [+4/+4] for this phase.",
    front: {
      play: (g, self) => {
        const pick = g.chooseOne(self.controller, 'Moment of Glory: give a unit +4/+4 for this phase', all(g), { ai: 'help', source: self.def.id })
        if (pick) g.buff(pick, 4, 4, 'phase')
      },
    },
  },
  {
    card: 'swu-IC27-099',
    name: "Eighth Brother",
    subtitle: "Ill-Fated Escape",
    text: "[When Defeated:] You may ready an [{Imperial}] unit.",
    front: {
      whenDefeated: (g, self) => {
        const ids = all(g, (u) => g.hasTrait(u, 'Imperial'))
        const tired = friendly(g, self, (u) => u.exhausted && g.hasTrait(u, 'Imperial')).sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))
        const pick = g.chooseOne(self.controller, 'Eighth Brother: you may ready an Imperial unit', ids, { optional: true, ai: tired[0] ?? 'none', source: self.def.id })
        if (pick) g.ready(pick)
      },
    },
  },
  {
    card: 'swu-IC27-100',
    name: "Special Forces TIE Fighter",
    text: "[When Played:] If an opponent controls more space units than you, ready this unit.",
    front: {
      whenPlayed: (g, self) => {
        if (enemy(g, self, (u) => u.arena === 'space').length > friendly(g, self, (u) => u.arena === 'space').length) g.ready(self.id)
      },
    },
  },
  {
    card: 'swu-IC27-108',
    name: "Savage Opress",
    subtitle: "Monster",
    text: "[When Played:] If you control fewer units than an opponent, ready this unit.",
    front: {
      whenPlayed: (g, self) => {
        if (friendly(g, self).length < enemy(g, self).length) g.ready(self.id)
      },
    },
  },
  {
    card: 'swu-IC27-111',
    name: "Battle Fury",
    text: "Attached unit gains: \"[On Attack:] Discard a card from your hand.\"",
    front: {
      attachedOnAttack: (g, self) => {
        g.discardChosen(self.controller, 1, 'Battle Fury: discard a card from your hand', self.def.id)
      },
    },
  },
  {
    card: 'swu-IC27-118',
    name: "Jedi Knight",
    text: "[When Played:] If you have the initiative, deal 2 damage to an enemy ground unit.",
    front: {
      whenPlayed: (g, self) => {
        if (g.state.initiative !== self.controller) return
        const ids = enemy(g, self, (u) => u.arena === 'ground')
        const pick = g.chooseOne(self.controller, 'Jedi Knight: deal 2 damage to an enemy ground unit', ids, { ai: bestHit(g, self, ids, 2) ?? 'harm', source: self.def.id })
        if (pick) g.damage(pick, 2, self)
      },
    },
  },
  {
    card: 'swu-IC27-132',
    name: "Insurgent Saboteurs",
    text: "[Saboteur]\n[On Attack:] You may defeat an upgrade.",
    front: {
      onAttack: (g, self) => {
        const ups = g.upgrades().filter((u) => u.unit)
        // The AI defeats an enemy's upgrade, a card before a token
        const theirs = ups.filter((u) => u.controller !== self.controller).sort((a, b) => Number(!!g.def(a).token) - Number(!!g.def(b).token))
        const pick = g.chooseOne(self.controller, 'Insurgent Saboteurs: you may defeat an upgrade', ups.map((u) => u.id), { optional: true, ai: theirs[0]?.id ?? 'none', source: self.def.id })
        if (pick) g.defeatUpgrade(pick)
      },
    },
  },
  {
    card: 'swu-IC27-134',
    name: "Desperate Attack",
    text: "Attack with a damaged unit. It gets [+3/+0] for this attack.",
    front: {
      play: (g, self) => {
        const ids = friendly(g, self, (u) => u.damage > 0 && g.canAttack(u.id))
        const strongest = [...ids].sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))[0]
        const pick = g.chooseOne(self.controller, 'Desperate Attack: attack with a damaged unit (+3/+0)', ids, { ai: strongest, source: self.def.id })
        if (pick) g.attackWith(pick, { power: 3 })
      },
    },
  },
  {
    card: 'swu-IC27-137',
    name: "Kintan Intimidator",
    text: "[On Attack:] Exhaust the defending unit.",
    front: {
      onAttack: (g, self) => {
        const target = self.attack?.target
        if (target && target !== 'base' && g.unit(target)) g.exhaust(target)
      },
    },
  },
  {
    card: 'swu-IC27-139',
    name: "Bib Fortuna",
    subtitle: "Jabba's Majordomo",
    text: "[Shielded]\n[Action [Arrow]:] Play an event from your hand. It costs [1] less.",
    front: {
      actions: [
        {
          label: 'play an event from your hand for 1 less',
          exhaust: true,
          can: (g, self) => g.player(self.controller).hand.some((c) => g.def(c).type === 'event' && g.canPlay(self.controller, c.id, { discount: 1 })),
          run: (g, self) => {
            const p = self.controller
            const ids = g.player(p).hand.filter((c) => g.def(c).type === 'event' && g.canPlay(p, c.id, { discount: 1 })).map((c) => c.id)
            const pick = g.chooseOne(p, 'Bib Fortuna: play an event from your hand (it costs 1 less)', ids, { ai: 'best', source: self.def.id })
            if (pick) g.playCard(p, pick, { discount: 1 })
          },
        },
      ],
    },
  },
  {
    card: 'swu-IC27-140',
    name: "Separatist Commando",
    text: "While you control another [{Separatist}] unit, this unit gains [Raid 2].",
    front: {
      gives: (g, self, unit) =>
        unit.id === self.id && friendly(g, self, (u) => u.id !== self.id && g.hasTrait(u, 'Separatist')).length > 0 ? { keywords: { raid: 2 } } : undefined,
    },
  },
  {
    card: 'swu-IC27-143',
    name: "Wat Tambor",
    subtitle: "Warped Warbling",
    text: "[Sentinel]\n[When Played:] You may attack with a unit.",
    front: {
      whenPlayed: (g, self) => {
        const ids = friendly(g, self, (u) => g.canAttack(u.id))
        const strongest = [...ids].sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))[0]
        const pick = g.chooseOne(self.controller, 'Wat Tambor: you may attack with a unit', ids, { optional: true, ai: strongest ?? 'none', source: self.def.id })
        if (pick) g.attackWith(pick)
      },
    },
  },
  {
    card: 'swu-IC27-150',
    name: "Frozen in Carbonite",
    text: "Attach to a non-leader unit.\nAttached unit can't ready.\n[When Played:] Exhaust attached unit.",
    front: {
      attachedCantReady: true,
      whenPlayed: (g, self) => {
        if (self.attachedTo) g.exhaust(self.attachedTo)
      },
    },
  },
  {
    card: 'swu-IC27-154',
    name: "Grogu",
    subtitle: "Irresistible",
    text: "[Action [Arrow]:] Exhaust an enemy unit.",
    front: {
      actions: [
        {
          label: 'exhaust an enemy unit',
          exhaust: true,
          can: (g, self) => enemy(g, self, (u) => !u.exhausted).length > 0,
          run: (g, self) => {
            const ids = enemy(g, self, (u) => !u.exhausted)
            const strongest = [...ids].sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))[0]
            const pick = g.chooseOne(self.controller, 'Grogu: exhaust an enemy unit', enemy(g, self), { ai: strongest ?? 'harm', source: self.def.id })
            if (pick) g.exhaust(pick)
          },
        },
      ],
    },
  },
  {
    card: 'swu-IC27-156',
    name: "J-Type Nubian Starship",
    text: "[When Played:] Draw a card.\n[When Defeated:] Discard a card from your hand.",
    front: {
      whenPlayed: (g, self) => g.draw(self.controller, 1),
      whenDefeated: (g, self) => {
        g.discardChosen(self.controller, 1, 'J-Type Nubian Starship: discard a card from your hand', self.def.id)
      },
    },
  },
  {
    card: 'swu-IC27-162',
    name: "Chewbacca",
    subtitle: "Cool Backpack",
    text: "[Sentinel]\nWhile this unit is damaged, he gets +4/+0.",
    front: {
      gives: (_g, self, unit) => (unit.id === self.id && unit.damage > 0 ? { power: 4 } : undefined),
    },
  },
  {
    card: 'swu-IC27-174',
    name: "Preparation",
    text: "[When Played:] Exhaust attached unit.",
    front: {
      whenPlayed: (g, self) => {
        if (self.attachedTo) g.exhaust(self.attachedTo)
      },
    },
  },
  {
    card: 'swu-IC27-175',
    name: "Shoot First",
    text: "Attack with a unit. It gets [+1/+0] for this attack and deals its combat damage before the defending unit.",
    front: {
      play: (g, self) => {
        const ids = friendly(g, self, (u) => g.canAttack(u.id))
        const strongest = [...ids].sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))[0]
        const pick = g.chooseOne(self.controller, 'Shoot First: attack with a unit (+1/+0, its combat damage first)', ids, { ai: strongest, source: self.def.id })
        if (pick) g.attackWith(pick, { power: 1, firstStrike: true })
      },
    },
  },
  {
    card: 'swu-IC27-177',
    name: "Force Illusion",
    text: "Exhaust an enemy unit. A friendly unit gains [Sentinel] for this phase.",
    front: {
      play: (g, self) => {
        const p = self.controller
        const ready = enemy(g, self, (u) => !u.exhausted).sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))
        const foe = g.chooseOne(p, 'Force Illusion: exhaust an enemy unit', enemy(g, self), { ai: ready[0] ?? 'harm', source: self.def.id })
        if (foe) g.exhaust(foe)
        const guard = g.chooseOne(p, 'Force Illusion: a friendly unit gains Sentinel for this phase', friendly(g, self), { ai: 'help', source: self.def.id })
        if (guard) g.grant(guard, { sentinel: true }, 'phase')
      },
    },
  },
  {
    card: 'swu-IC27-184',
    name: "Consumed by the Dark Side",
    text: "Give 2 Experience tokens to a unit, then deal 2 damage to it.",
    front: {
      play: (g, self) => {
        // The AI: a friendly unit with a Shield token (it takes no damage), else its strongest that survives
        const mine = friendly(g, self, (u) => g.hp(u) - u.damage > 0).sort(
          (a, b) => g.tokens(b, 'Shield') - g.tokens(a, 'Shield') || g.power(g.unit(b)!) - g.power(g.unit(a)!),
        )
        const pick = g.chooseOne(self.controller, 'Consumed by the Dark Side: give 2 Experience tokens to a unit, then deal 2 damage to it', all(g), { ai: mine[0] ?? 'harm', source: self.def.id })
        if (!pick) return
        g.giveToken(pick, 'Experience', 2)
        g.damage(pick, 2, self)
      },
    },
  },
  {
    card: 'swu-IC27-185',
    name: "I Am Your Father",
    text: "Deal 7 damage to an enemy unit unless its controller says \"no.\" If they do, draw 3 cards.",
    front: {
      play: (g, self) => {
        const p = self.controller
        const foe = g.other(p)
        const dearest = enemy(g, self).sort((a, b) => g.cost(g.unit(b)!) - g.cost(g.unit(a)!))[0]
        const pick = g.chooseOne(p, 'I Am Your Father: choose an enemy unit to deal 7 damage to', enemy(g, self), { ai: dearest ?? 'harm', source: self.def.id })
        const unit = pick ? g.unit(pick) : undefined
        if (!unit) return
        // The AI says "no" to save a unit 7 damage would defeat that is worth more than 3 cards to
        // them: a leader, or one that cost 5 or more
        const lost = g.hp(unit) - unit.damage <= 7 && g.tokens(unit.id, 'Shield') === 0
        const no = g.may(foe, `I Am Your Father: say "no"? ${g.name(unit.id)} takes no damage, but ${g.player(p).name} draws 3 cards`, {
          yes: 'Say "no" (they draw 3)',
          no: 'Take 7 damage',
          ai: lost && (g.cost(unit) >= 5 || g.isLeader(unit)),
          // Played out, 3 cards in the other hand barely count: the rule of thumb decides
          firm: true,
          source: self.def.id,
        })
        if (no) g.draw(p, 3)
        else g.damage(unit.id, 7, self)
      },
    },
  },
  {
    card: 'swu-IC27-190',
    name: "Dilapidated Ski Speeder",
    text: "[When Played:] Deal 3 damage to this unit.",
    front: {
      whenPlayed: (g, self) => {
        g.damage(self.id, 3, self)
      },
    },
  },
  {
    card: 'swu-IC27-191',
    name: "Medical Frigate",
    text: "[On Attack:] You may heal 2 damage from another unit.",
    front: {
      onAttack: (g, self) => {
        const ids = all(g, (u) => u.id !== self.id && u.damage > 0)
        const hurt = friendly(g, self, (u) => u.id !== self.id && u.damage > 0).sort((a, b) => g.unit(b)!.damage - g.unit(a)!.damage)
        const pick = g.chooseOne(self.controller, 'Medical Frigate: you may heal 2 damage from another unit', ids, { optional: true, ai: hurt[0] ?? 'none', source: self.def.id })
        if (pick) g.heal(pick, 2, self)
      },
    },
  },
  {
    card: 'swu-IC27-193',
    name: "Coordinated Front",
    text: "You may give a ground unit [+2/+2] for this phase.\nYou may give a space unit [+2/+2] for this phase.",
    front: {
      play: (g, self) => {
        const p = self.controller
        for (const arena of ['ground', 'space'] as const) {
          const ids = all(g, (u) => u.arena === arena)
          const pick = g.chooseOne(p, `Coordinated Front: you may give a ${arena} unit +2/+2 for this phase`, ids, {
            optional: true,
            ai: friendly(g, self, (u) => u.arena === arena).length ? 'help' : 'none',
            source: self.def.id,
          })
          if (pick) g.buff(pick, 2, 2, 'phase')
        }
      },
    },
  },
  {
    card: 'swu-IC27-194',
    name: "You're My Only Hope",
    text: "Look at the top card of your deck. You may play it. It costs [5] less. If your base has 5 or less remaining HP, you may play it for free instead.",
    front: {
      play: (g, self) => {
        const p = self.controller
        const [card] = g.top(p, 1)
        if (!card) return
        const base = g.player(p).base
        const free = g.def(base).hp - base.damage <= 5
        g.log(`${g.player(p).name} looks at the top card of their deck`, p)
        const options = free ? { free: true } : { discount: 5 }
        g.mayPlay(p, card.id, `You're My Only Hope: play ${g.def(card).name}${free ? ' for free' : ' for 5 less'}?`, { ...options, source: self.def.id })
      },
    },
  },
  // --- Icons 2027: the leaders and reprints not imported before (2026-12-03) ---
  {
    card: 'swu-IC27-001',
    name: 'Darth Vader',
    subtitle: 'No One to Stop Us',
    text: '[Action [[1], Arrow, defeat a friendly unit]:] Draw a card and heal 2 damage from your base.',
    backText: '[On Attack:] You may defeat another friendly unit. If you do, draw a card and heal 2 damage from your base.',
    front: {
      actions: [
        {
          label: 'defeat a friendly unit: draw a card, heal 2 damage from your base',
          resources: 1,
          exhaust: true,
          can: (g, self) => friendly(g, self, (u) => !g.isLeader(u)).length > 0,
          run: (g, self) => {
            const p = self.controller
            const pick = g.chooseOne(p, 'Darth Vader: defeat a friendly unit', friendly(g, self, (u) => !g.isLeader(u)), { ai: cheapest(g, friendly(g, self, (u) => !g.isLeader(u))), source: self.def.id })
            if (!pick) return
            g.defeat(pick, self)
            g.draw(p, 1)
            g.heal(baseOf(p), 2, self)
          },
        },
      ],
    },
    back: {
      onAttack: (g, self) => {
        const p = self.controller
        const others = friendly(g, self, (u) => u.id !== self.id && !g.isLeader(u))
        if (!others.length) return
        // The AI gives up a token or a unit costing 2 or less, damaged or not doing much
        const fodder = others.filter((id) => g.cost(g.unit(id)!) <= 2)
        const pick = g.chooseOne(p, 'Darth Vader: you may defeat another friendly unit to draw a card and heal 2 damage from your base', others, { optional: true, ai: cheapest(g, fodder) ?? 'skip', source: self.def.id })
        if (!pick) return
        g.defeat(pick, self)
        g.draw(p, 1)
        g.heal(baseOf(p), 2, self)
      },
    },
  },
  {
    card: 'swu-IC27-008',
    name: 'Princess Leia',
    subtitle: 'On a Diplomatic Mission',
    text: '[Action [[1], Arrow]:] Draw a card, then put a card from your hand on the top or bottom of your deck.',
    backText: '[On Attack:] Draw a card, then put a card from your hand on the top or bottom of your deck.',
    front: {
      actions: [{ label: 'draw a card, put a card from your hand on the top or bottom of your deck', resources: 1, exhaust: true, run: (g, self) => leiaDiplomacy(g, self) }],
    },
    back: { onAttack: (g, self) => leiaDiplomacy(g, self) },
  },
  {
    card: 'swu-IC27-017',
    name: 'Death Trooper',
    text: '[When Played:] Deal 2 damage to a friendly ground unit and 2 damage to an enemy ground unit.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const mine = friendly(g, self, (u) => u.arena === 'ground')
        // The AI takes the 2 on the unit it minds least: one with Grit or the most HP left, else itself
        const own = g.chooseOne(p, 'Death Trooper: deal 2 damage to a friendly ground unit', mine, {
          ai: [...mine].sort((a, b) => left(g, b) - left(g, a)).find((id) => left(g, id) > 2) ?? self.id,
          source: self.def.id,
        })
        if (own) g.damage(own, 2, self)
        const foes = enemy(g, self, (u) => u.arena === 'ground')
        const hit = g.chooseOne(p, 'Death Trooper: deal 2 damage to an enemy ground unit', foes, { ai: bestHit(g, self, foes, 2) ?? 'harm', source: self.def.id })
        if (hit) g.damage(hit, 2, self)
      },
    },
  },
  {
    card: 'swu-IC27-020',
    name: 'Admiral Piett',
    subtitle: 'In Command Now',
    text: '[On Attack:] If you control a [Aggression] unit, draw a card.',
    front: {
      onAttack: (g, self) => {
        if (friendly(g, self, (u) => g.def(u).aspects.includes('Aggression')).length) g.draw(self.controller, 1)
      },
    },
  },
  {
    card: 'swu-IC27-025',
    name: 'Blizzard One',
    subtitle: 'Veers at the Helm',
    text: '[When Played:] You may defeat a non-leader ground unit with 3 or less remaining HP.',
    front: {
      whenPlayed: (g, self) => {
        const weak = all(g, (u) => u.arena === 'ground' && !g.isLeader(u) && g.hp(u) - u.damage <= 3)
        if (!weak.length) return
        const foes = enemy(g, self, (u) => u.arena === 'ground' && !g.isLeader(u) && g.hp(u) - u.damage <= 3)
        const dearest = [...foes].sort((a, b) => g.cost(g.unit(b)!) - g.cost(g.unit(a)!))[0]
        const pick = g.chooseOne(self.controller, 'Blizzard One: you may defeat a non-leader ground unit with 3 or less remaining HP', weak, { optional: true, ai: dearest ?? 'skip', source: self.def.id })
        if (pick) g.defeat(pick, self)
      },
    },
  },
  {
    card: 'swu-IC27-028',
    name: 'Avenger',
    subtitle: 'Hunting the Rebels',
    text: '[When Played:] Deal 1 damage to each other unit.',
    front: {
      whenPlayed: (g, self) => {
        g.together(() => {
          for (const id of all(g, (u) => u.id !== self.id)) if (g.unit(id)) g.damage(id, 1, self)
        })
      },
    },
  },
  {
    card: 'swu-IC27-082',
    name: 'Luke Skywalker',
    subtitle: 'Do You Read Me?',
    text: '[Restore 2]\n[When Played:] You may deal 3 damage to a ground unit.',
    front: {
      whenPlayed: (g, self) => {
        const foes = enemy(g, self, (u) => u.arena === 'ground')
        const pick = g.chooseOne(self.controller, 'Luke Skywalker: you may deal 3 damage to a ground unit', all(g, (u) => u.arena === 'ground'), { optional: true, ai: bestHit(g, self, foes, 3) ?? mostThreat(g, foes) ?? 'skip', source: self.def.id })
        if (pick) g.damage(pick, 3, self)
      },
    },
  },
  {
    card: 'swu-IC27-105',
    name: 'General Veers',
    subtitle: 'Leading the Assault',
    text: '[When Played:] If you control a [Vigilance] unit, deal 2 damage to an enemy base and heal 2 damage from your base.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        if (!friendly(g, self, (u) => g.def(u).aspects.includes('Vigilance')).length) return
        g.damage(baseOf(g.other(p)), 2, self)
        g.heal(baseOf(p), 2, self)
      },
    },
  },
  {
    card: 'swu-IC27-161',
    name: 'Han Solo',
    subtitle: 'Scruffy-Looking Nerf Herder',
    text: '[Raid 2]\n[On Attack:] The defending unit gets -2/-0 for this attack.',
    front: {
      onAttack: (g, self) => {
        const target = self.attack?.target
        if (!target || target === 'base' || !g.unit(target)) return
        g.log(`${g.name(target)} gets -2/-0 for this attack`, self.controller)
        g.buff(target, -2, 0, 'attack')
      },
    },
  },
  {
    card: 'swu-IC27-164',
    name: 'Millennium Falcon',
    subtitle: 'Bucket of Bolts',
    text: '[When Played:] If your base has more damage on it than an enemy base, ready this unit.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        if (g.player(p).base.damage > g.player(g.other(p)).base.damage) g.ready(self.id)
      },
    },
  },
  {
    card: 'swu-IC27-182',
    name: 'HK-87 Assassin Droid',
    text: '[When Defeated:] Deal 2 damage to each ground unit.',
    front: {
      whenDefeated: (g, self) => {
        g.together(() => {
          for (const id of all(g, (u) => u.arena === 'ground')) if (g.unit(id)) g.damage(id, 2, self)
        })
      },
    },
  },
  {
    card: 'swu-IC27-188',
    name: 'C-3PO',
    subtitle: 'Protocol Droid',
    text: '[When Played/On Attack:] Choose a number, then look at the top card of your deck. If its cost is the chosen number, you may reveal and draw it.',
    front: { whenPlayed: (g, self) => protocolGuess(g, self), onAttack: (g, self) => protocolGuess(g, self) },
  },
  // --- Legacy of Skywalker (SKY, block C, February 2027): its previewed cards ---
  {
    card: 'swu-SKY-014',
    name: 'Rey',
    subtitle: 'All The Jedi',
    text: '[Action [Arrow]:] Play a unit. If you do, search the top 3 cards of your deck for a [{Jedi}] card and discard it.',
    backText: '[When Deployed:] You may inherit [{Jedi}]. This unit uses the "[When Played] " abilities of the inherited card as if she were just played.\n[On Attack:] You may inherit [{Jedi}]. This unit uses the "[On Attack] " abilities of the inherited card.',
    front: {
      actions: [
        {
          label: 'Play a unit, then discard a Jedi card from the top 3 of your deck',
          exhaust: true,
          can: (g, self) => reyUnits(g, self).length > 0,
          run: (g, self) => {
            const p = self.controller
            const ids = reyUnits(g, self)
            const pick = g.chooseOne(p, 'Rey: play a unit (paying its cost)', ids, { ai: 'best', source: self.def.id })
            if (!pick || !g.playCard(p, pick)) return
            // The top 3: a Jedi card discarded (for her inherit), the others to the bottom
            const top = g.top(p, 3)
            const jedi = top.filter((c) => g.def(c).traits.includes('Jedi')).map((c) => c.id)
            const keep = [...jedi].sort((a, b) => discardWorth(g, p, b) - discardWorth(g, p, a))[0]
            const found = g.chooseOne(p, jedi.length ? 'Rey: discard a Jedi card from the top 3 of your deck' : 'Rey: no Jedi card in the top 3 of your deck', jedi, {
              ai: keep ?? 'none',
              source: self.def.id,
              seen: top.map((c) => c.id),
            })
            if (found) g.mill(p, found)
            g.shuffleToBottom(p, top.filter((c) => c.id !== found).map((c) => c.id))
          },
        },
      ],
    },
    back: {
      whenDeployed: (g, self) => reyInherits(g, self, 'whenPlayed'),
      onAttack: (g, self) => reyInherits(g, self, 'onAttack'),
    },
  },
  {
    card: 'swu-SKY-165',
    name: 'Mace Windu',
    subtitle: 'Double Whammy',
    text: '[Overwhelm]\n[On Attack:] If this unit is attacking a unit, double his power for this attack.',
    front: {
      onAttack: (g, self) => {
        const unit = g.unit(self.id)
        if (!unit || !self.attack || self.attack.target === 'base') return
        g.buff(self.id, g.power(unit), 0, 'attack')
      },
    },
  },
  {
    card: 'swu-SKY-167',
    name: 'The Skywalker Lightsaber',
    subtitle: 'Legacy Ignited',
    // swudb's typo for "Attach to", kept as the card's text
    text: 'Attack to a non-[{Vehicle}] unit.\n[When Played:] You may inherit [{Jedi}]. If you do, deal 4 damage to a unit.',
    front: {
      whenPlayed: (g, self) => {
        const ids = all(g)
        const target = bestHit(g, self, ids, 4)
        if (!inherit(g, self, 'Jedi', 'The Skywalker Lightsaber: you may inherit Jedi (purge a Jedi card from your discard pile) to deal 4 damage to a unit', !!target)) return
        const pick = g.chooseOne(self.controller, 'The Skywalker Lightsaber: deal 4 damage to a unit', ids, { ai: target ?? 'harm', source: self.def.id })
        if (pick) g.damage(pick, 4, self)
      },
    },
  },
  {
    card: 'swu-SKY-206',
    name: 'Aayla Secura',
    subtitle: 'Let It Guide You',
    text: '[On Attack:] The next [{Jedi}] unit you play this phase enters play ready.',
    front: { onAttack: (g, self) => g.readyNextUnit(self.controller, 'Jedi') },
  },
  {
    card: 'swu-SKY-210',
    name: 'Ezra Bridger',
    subtitle: 'Follow the Light',
    text: "[When Played:] You may discard a card from your hand. If you do, return a non-leader unit that costs the same as the discarded card to its owner's hand.",
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const hand = g.player(p).hand
        const units = (cost: number) => all(g, (u) => !g.isLeader(u) && g.cost(u) === cost)
        // The AI: the card whose cost matches the dearest enemy unit, the cheapest card for a tie
        const foes = (cost: number) => enemy(g, self, (u) => !g.isLeader(u) && g.cost(u) === cost)
        const best = hand
          .filter((c) => foes(g.def(c).cost).length)
          .sort((a, b) => g.def(b).cost - g.def(a).cost)[0]
        const ids = hand.filter((c) => units(g.def(c).cost).length).map((c) => c.id)
        const pick = g.chooseOne(p, "Ezra Bridger: you may discard a card from your hand to return a non-leader unit of the same cost to its owner's hand", ids, {
          optional: true,
          ai: best && g.def(best).cost >= 2 ? best.id : 'none',
          source: self.def.id,
        })
        if (!pick) return
        const cost = g.def(g.card(pick)!).cost
        g.discard(p, pick)
        const targets = units(cost)
        const back = g.chooseOne(p, `Ezra Bridger: return a non-leader unit that costs ${cost} to its owner's hand`, targets, { ai: mostThreat(g, foes(cost)) ?? foes(cost)[0] ?? 'harm', source: self.def.id })
        if (back) g.returnToHand(back)
      },
    },
  },
  {
    card: 'swu-SKY-212',
    name: 'Luke Skywalker',
    subtitle: 'See You Around, Kid',
    text: '[Bolster 2]\n[When Played:] Choose an arena. Exhaust each other unit in that arena.\n[When the regroup phase starts:] Defeat this unit.',
    front: {
      // Defeated when the regroup phase starts anyway: the AI always bolsters
      ...bolster(2, () => true),
      whenPlayed: (g, self) => {
        // The AI: the arena where exhausting costs the enemy most, against what it costs itself
        const net = (arena: string) =>
          enemy(g, self, (u) => u.arena === arena).reduce((sum, id) => sum + threat(g, id), 0) -
          friendly(g, self, (u) => u.arena === arena && u.id !== self.id).reduce((sum, id) => sum + threat(g, id), 0)
        const pick = g.option(self.controller, 'Luke Skywalker: exhaust each other unit in an arena', ['Ground', 'Space'], {
          ai: net('space') > net('ground') ? 1 : 0,
          source: self.def.id,
        })
        const arena = pick === 1 ? 'space' : 'ground'
        for (const id of all(g, (u) => u.arena === arena && u.id !== self.id)) g.exhaust(id)
      },
      regroupStart: (g, self) => g.defeat(self.id),
    },
  },
  {
    card: 'swu-SKY-215',
    name: 'Leia Organa',
    subtitle: 'Strong In the Force',
    text: "[When Played:] You may inherit [{Force}]. If you do, return a non-leader unit to its owner's hand.",
    front: {
      whenPlayed: (g, self) => {
        const ids = all(g, (u) => !g.isLeader(u) && u.id !== self.id)
        const foes = enemy(g, self, (u) => !g.isLeader(u))
        // The AI: the dearest enemy unit, worth a card from the discard pile at 3 or more
        const target = [...foes].sort((a, b) => g.cost(g.unit(b)!) - g.cost(g.unit(a)!))[0]
        const worth = !!target && g.cost(g.unit(target)!) >= 3
        if (!inherit(g, self, 'Force', "Leia Organa: you may inherit Force (purge another Force card from your discard pile) to return a non-leader unit to its owner's hand", worth)) return
        const pick = g.chooseOne(self.controller, "Leia Organa: return a non-leader unit to its owner's hand", ids, { ai: target ?? 'harm', source: self.def.id })
        if (pick) g.returnToHand(pick)
      },
    },
  },
  // --- Legacy of Skywalker: previewed 2026-12-09 ---
  {
    card: 'swu-SKY-194',
    name: 'Shu Mai',
    subtitle: 'Commerce Guild Presidente',
    text: '[On Attack:] You may inherit [{Separatist}] any number of times. For each card inherited this way, ready a resource.',
    front: {
      onAttack: (g, self) => {
        const p = self.controller
        // The AI: one card for each exhausted resource, the least worth keeping first
        for (let n = 1; ; n++) {
          const exhausted = g.player(p).resources.filter((r) => r.exhausted).length
          const text = `Shu Mai: you may inherit Separatist (purge a Separatist card from your discard pile) to ready a resource${n > 1 ? ' (again)' : ''}`
          if (!inherit(g, self, 'Separatist', text, exhausted > 0)) return
          g.readyResource(p)
        }
      },
    },
  },
  {
    card: 'swu-SKY-257',
    name: 'Osha',
    subtitle: 'Reluctant Detective',
    text: '[Ambush]\n[When Attack or Defense Ends:] You may purge a card from a discard pile. If you do, give an Experience token to this unit.',
    front: {
      whenAttackEnds: (g, self) => oshaPurge(g, self),
      afterDefending: (g, self) => oshaPurge(g, self),
    },
  },
  {
    card: 'swu-SKY-097',
    name: 'Trudgen',
    subtitle: 'Trophy Collector',
    text: '[When an enemy unit is defeated:] Give an Experience token to a friendly unit.',
    front: {
      whenEnemyDefeated: (g, self) => {
        const pick = g.chooseOne(self.controller, 'Trudgen: give an Experience token to a friendly unit', friendly(g, self), { ai: 'help', source: self.def.id })
        if (pick) g.giveToken(pick, 'Experience')
      },
    },
  },
  {
    card: 'swu-SKY-115',
    name: 'Rose Tico',
    subtitle: 'I Saved You, Dummy',
    text: '[Bolster 2]\n[When Played/When Defeated:] The next event played by each opponent this round loses all abilities.',
    front: {
      // The AI: a 5-cost 4/6, bolstered only when about to be defeated anyway
      ...bolster(2, (g, self) => nearlyDefeated(g, self.id), 1),
      whenPlayed: (g, self) => g.blankNextEvent(g.other(self.controller)),
      whenDefeated: (g, self) => g.blankNextEvent(g.other(self.controller)),
    },
  },
  {
    card: 'swu-SKY-162',
    name: 'Adi Gallia',
    subtitle: 'Rise',
    text: '[Raid 3]\n[Overwhelm]\n[When Played:] Give a friendly unit Raid 3 or Overwhelm for this phase.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        // The AI: a ready unit other than her (she enters exhausted), the strongest; Raid 3 for one
        // that attacks the base, Overwhelm for a strong one with Raid already
        const ready = friendly(g, self, (u) => !u.exhausted && u.id !== self.id)
        const best = mostThreat(g, ready) ?? self.id
        const pick = g.chooseOne(p, 'Adi Gallia: give a friendly unit Raid 3 or Overwhelm for this phase', friendly(g, self), { ai: best, source: self.def.id })
        if (!pick) return
        const unit = g.unit(pick)!
        const keywords = g.keywords(unit)
        const ai = keywords.raid && !keywords.overwhelm ? 1 : keywords.overwhelm ? 0 : g.power(unit) >= 5 ? 1 : 0
        const which = g.option(p, `Adi Gallia: give ${g.name(pick)}`, ['Raid 3', 'Overwhelm'], { ai, source: self.def.id })
        g.grant(pick, which === 1 ? { overwhelm: true } : { raid: 3 }, 'phase')
      },
    },
  },
  {
    card: 'swu-SKY-195',
    name: 'Admiral Ozzel',
    subtitle: 'In The Hot Seat',
    text: '[Bolster 1]\n[When Defeated:] Exhaust an enemy unit.',
    front: {
      // The AI: when an enemy unit is worth exhausting and he is about to be defeated, or the unit
      // entering costs 5 or more (the Experience and the exhaust worth a 3-cost 4/3)
      ...bolster(1, (g, self) => {
        const target = mostThreat(g, enemy(g, self))
        const entering = self.other ? g.unit(self.other) : undefined
        return !!target && threat(g, target) >= 3 && (nearlyDefeated(g, self.id) || (!!entering && g.cost(entering) >= 5))
      }, 2),
      whenDefeated: (g, self) => {
        const ids = enemy(g, self, (u) => !u.exhausted)
        const pick = g.chooseOne(self.controller, 'Admiral Ozzel: exhaust an enemy unit', enemy(g, self), { ai: mostThreat(g, ids) ?? 'harm', source: self.def.id })
        if (pick) g.exhaust(pick)
      },
    },
  },
  {
    card: 'swu-SKY-219',
    name: "Leia's Lightsaber",
    subtitle: 'Finish My Journey',
    text: 'Attach to a non-[{Vehicle}] unit.\n[When Played:] If attached unit is Rey or Leia Organa, you may attack with her. During this attack, she deals combat damage before the defending unit.',
    front: {
      whenPlayed: (g, self) => {
        const host = self.attachedTo ? g.unit(self.attachedTo) : undefined
        if (!host || host.exhausted || !['Rey', 'Leia Organa'].includes(g.def(host).name)) return
        if (!g.may(self.controller, `Leia's Lightsaber: attack with ${g.name(host.id)}? She deals combat damage first`, { yes: 'Attack', no: 'Skip', ai: true, source: self.def.id })) return
        g.attackWith(host.id, { firstStrike: true })
      },
    },
  },
  {
    card: 'swu-SKY-003',
    name: 'Kylo Ren',
    subtitle: 'Force Majeure',
    text: '[Action [[1], Arrow]:] Attack with a unit. For this attack, it deals combat damage equal to its remaining HP instead of it power.',
    backText: 'While a friendly unit is attacking, you may have it deal combat damage equal to its remaining HP instead of its power.',
    front: {
      actions: [
        {
          label: 'Attack with a unit, dealing combat damage equal to its remaining HP',
          resources: 1,
          exhaust: true,
          can: (g, self) => friendly(g, self, (u) => g.canAttack(u.id)).length > 0,
          run: (g, self) => {
            const ids = friendly(g, self, (u) => g.canAttack(u.id))
            // The AI: the unit whose remaining HP is the most
            const most = [...ids].sort((a, b) => left(g, b) - left(g, a))[0]
            const pick = g.chooseOne(self.controller, 'Kylo Ren: attack with a unit; it deals combat damage equal to its remaining HP', ids, { ai: most, source: self.def.id })
            if (pick) g.attackWith(pick, { hpDamage: true })
          },
        },
      ],
    },
    back: { friendliesAttackWithHp: true },
  },
  {
    card: 'swu-SKY-044',
    name: "Thrawn's Legionnaire",
    text: '[When Defeated:] You may inherit [{Trooper}]. If you do, return this unit from your discard pile to your hand.',
    front: {
      whenDefeated: (g, self) => {
        const p = self.controller
        if (!g.player(p).discard.some((c) => c.id === self.id)) return
        if (inherit(g, self, 'Trooper', "Thrawn's Legionnaire: you may inherit Trooper (purge another Trooper card from your discard pile) to return it to your hand", true)) g.fromDiscard(p, self.id)
      },
    },
  },
  {
    card: 'swu-SKY-046',
    name: 'Albrekh',
    subtitle: 'Sith Alchemist',
    text: '[When Played:] Search the top 8 cards of your deck for an upgrade, reveal it, and draw it. The next copy of that card you play this phase costs [2] less.',
    front: {
      whenPlayed: (g, self) => {
        const pick = searchDeck(g, self, 8, (d) => d.type === 'upgrade', 'an upgrade')
        if (pick) g.discountNext(self.controller, `name:${g.def(g.card(pick)!).name}`, 2)
      },
    },
  },
  {
    card: 'swu-SKY-049',
    name: 'Supporting UA-TT',
    text: '[When Played:] Heal up to 5 damage from among friendly units.',
    front: {
      whenPlayed: (g, self) => {
        // Unit by unit, each healed as much as is left to heal; the AI: the most damaged first
        let heal = 5
        while (heal > 0) {
          const ids = friendly(g, self, (u) => u.damage > 0)
          const most = [...ids].sort((a, b) => g.unit(b)!.damage - g.unit(a)!.damage)[0]
          const pick = g.chooseOne(self.controller, `Supporting UA-TT: heal up to ${heal} damage from a friendly unit`, ids, { optional: true, ai: most ?? 'none', source: self.def.id })
          if (!pick) break
          const amount = Math.min(heal, g.unit(pick)!.damage)
          g.heal(pick, amount)
          heal -= amount
        }
      },
    },
  },
  {
    card: 'swu-SKY-053',
    name: "Kylo Ren's Lightsaber",
    subtitle: 'Watch Your Fingers',
    text: 'Attach to a non-[{Vehicle}] unit.\n[Attached unit gains:] "While defending, you may have this unit deal combat damage equal to its remaining HP instead of its power."',
    front: { attachedDefendsWithHp: true },
  },
  {
    card: 'swu-SKY-058',
    name: 'Anakin Skywalker',
    subtitle: 'Small Fry',
    text: '[When Played:] If you control another [{Unique}] unit, give an Experience token to this unit.',
    front: {
      whenPlayed: (g, self) => {
        if (friendly(g, self, (u) => u.id !== self.id && g.def(u).unique).length && g.unit(self.id)) g.giveToken(self.id, 'Experience')
      },
    },
  },
  {
    card: 'swu-SKY-139',
    name: 'Bash',
    text: 'A friendly unit deals damage equal to its remaining HP to another unit in its arena.',
    front: {
      play: (g, self) => {
        const p = self.controller
        const others = (id: string) => all(g, (u) => u.id !== id && u.arena === g.unit(id)!.arena)
        const ids = friendly(g, self, (u) => others(u.id).length > 0)
        // The AI: the pair where the hit does most (a kill, the dearest), else the toughest unit
        let best: string | undefined
        let bestTarget: string | undefined
        let bestScore = -1
        for (const id of ids) {
          const target = bestHit(g, self, others(id), left(g, id))
          if (!target) continue
          const t = g.unit(target)!
          const score = (left(g, target) <= left(g, id) ? 100 + g.cost(t) : 0) + Math.min(left(g, id), left(g, target))
          if (score > bestScore) [best, bestTarget, bestScore] = [id, target, score]
        }
        const from = g.chooseOne(p, 'Bash: choose a friendly unit; it deals damage equal to its remaining HP', ids, { ai: best ?? 'help', source: self.def.id })
        if (!from) return
        const amount = left(g, from)
        const to = g.chooseOne(p, `Bash: ${g.name(from)} deals ${amount} damage to another unit in its arena`, others(from), { ai: (from === best && bestTarget) || bestHit(g, self, others(from), amount) || 'harm', source: self.def.id })
        if (to) g.damage(to, amount, { ...self, id: from })
      },
    },
  },
  {
    card: 'swu-SKY-250',
    name: "Kylo Ren's Helmet",
    subtitle: 'Reforged',
    // swudb's typo for "Attach to", kept as the card's text
    text: 'Attack to a non-[{Vehicle}] unit.\n[Action:] Play this upgrade from your discard pile on the unit named Kylo Ren.',
    // Played from the discard pile (paying its cost) onto a Kylo Ren only
    front: { discardPlay: (g, _self, unit) => !!unit && g.def(unit).name === 'Kylo Ren' },
  },
  // --- Premier's Jedi (the user, 2026-12-04: "script them all in batches of 10"), batch 1 ---
  {
    card: 'swu-LOF-004',
    name: 'Kanan Jarrus',
    subtitle: 'Help Us Survive',
    text: '[Action [[1], Arrow]:] Give a Shield token to a [{Creature}] or [{Spectre}] unit.',
    backText: '[Shielded]\nWhile you control another [{Creature}] or [{Spectre}] unit, this unit gets [+2/+2].',
    front: {
      actions: [
        {
          label: 'Give a Shield token to a Creature or Spectre unit',
          resources: 1,
          exhaust: true,
          can: (g) => all(g, creatureOrSpectre(g)).length > 0,
          run: (g, self) => {
            const ids = all(g, creatureOrSpectre(g))
            const pick = g.chooseOne(self.controller, 'Kanan Jarrus: give a Shield token to a Creature or Spectre unit', ids, { ai: 'help', source: self.def.id })
            if (pick) g.giveToken(pick, 'Shield')
          },
        },
      ],
    },
    back: {
      gives: (g, self, unit) =>
        unit.id === self.id && friendly(g, self, (u) => u.id !== self.id && creatureOrSpectre(g)(u)).length ? { power: 2, hp: 2 } : undefined,
    },
  },
  {
    card: 'swu-LOF-007',
    name: 'Avar Kriss',
    subtitle: 'Marshal of Starlight',
    text: '[Action [Arrow]:] The Force is with you.',
    backText: 'While the Force is with you, this units gets [+4/+0] and gains [Overwhelm].',
    front: {
      actions: [
        {
          label: 'The Force is with you',
          exhaust: true,
          can: (g, self) => !g.hasForce(self.controller),
          run: (g, self) => g.forceIsWith(self.controller),
        },
      ],
    },
    back: {
      gives: (g, self, unit) => (unit.id === self.id && g.hasForce(self.controller) ? { power: 4, keywords: { overwhelm: true } } : undefined),
    },
  },
  {
    card: 'swu-LOF-011',
    name: 'Kit Fisto',
    subtitle: 'Focused Jedi Master',
    text: '[Action [[1], Arrow]:] If you attacked with a [{Jedi}] unit this phase, deal 2 damage to a unit.',
    backText: '[Saboteur]\nThis unit gets [+1/+0] for each other friendly [{Jedi}] unit.',
    front: {
      actions: [
        {
          label: 'Deal 2 damage to a unit (a Jedi unit attacked this phase)',
          resources: 1,
          exhaust: true,
          can: (g, self) => g.attackedThisPhaseBy(self.controller).some((a) => a.traits?.includes('Jedi') ?? a.def.traits.includes('Jedi')) && all(g).length > 0,
          run: (g, self) => {
            const ids = all(g)
            const pick = g.chooseOne(self.controller, 'Kit Fisto: deal 2 damage to a unit', ids, { ai: bestHit(g, self, ids, 2) ?? 'harm', source: self.def.id })
            if (pick) g.damage(pick, 2, self)
          },
        },
      ],
    },
    back: {
      gives: (g, self, unit) => {
        if (unit.id !== self.id) return undefined
        const n = friendly(g, self, (u) => u.id !== self.id && g.hasTrait(u, 'Jedi')).length
        return n ? { power: n } : undefined
      },
    },
  },
  {
    card: 'swu-LOF-013',
    name: 'Barriss Offee',
    subtitle: 'We Have Become Villains',
    text: '[Action [Arrow, use the Force]:] Play an event from your hand. It costs [1] less.',
    backText: '[Action [use the Force]:] Play an event from your hand. It costs [1] less.',
    front: { actions: [barrissAction(true)] },
    back: { actions: [barrissAction(false)] },
  },
  {
    card: 'swu-LOF-016',
    name: 'Qui-Gon Jinn',
    subtitle: 'Student of the Living Force',
    text: "[Action [Arrow, use the Force]:] Return a friendly non-leader unit to its owner's hand. Play a non-[{Villainy}] unit that costs less than the returned unit from your hand for free.",
    backText: "[When this unit completes an attack:] You may return a friendly non-leader unit to its owner's hand. Play a non-[{Villainy}] unit that costs less than the returned unit from your hand for free.",
    front: {
      actions: [
        {
          label: 'use the Force: return a unit, play a cheaper one for free',
          exhaust: true,
          can: (g, self) => g.hasForce(self.controller) && friendly(g, self, (u) => !g.isLeader(u)).length > 0,
          run: (g, self) => {
            if (g.useForce(self.controller)) quiGonSwap(g, self, false)
          },
        },
      ],
    },
    back: { afterAttack: (g, self) => quiGonSwap(g, self, true) },
  },
  {
    card: 'swu-LOF-018',
    name: 'Anakin Skywalker',
    subtitle: 'Tempted by the Dark Side',
    text: '[Action [Arrow, use the Force]:] Play a [{Villainy}] non-unit card from your hand, ignoring its aspect penalties.',
    backText: '[Action [use the Force]:] Play a [{Villainy}] non-unit card from your hand, ignoring its aspect penalties.',
    front: { actions: [temptedAction(true)] },
    back: { actions: [temptedAction(false)] },
  },
  {
    card: 'swu-LOF-038',
    name: 'Pong Krell',
    subtitle: "It's Treason, Then",
    text: "[Grit]\n[When this unit completes an attack:] You may defeat a unit with less remaining HP than this unit's power.",
    front: {
      afterAttack: (g, self) => {
        const unit = g.unit(self.id)
        if (!unit) return
        const ids = all(g, (u) => u.id !== self.id && left(g, u.id) < g.power(unit))
        const dearest = enemy(g, self).filter((id) => ids.includes(id)).sort((a, b) => g.cost(g.unit(b)!) - g.cost(g.unit(a)!))[0]
        const pick = g.chooseOne(self.controller, "Pong Krell: you may defeat a unit with less remaining HP than his power", ids, { optional: true, ai: dearest ?? 'none', source: self.def.id })
        if (pick) g.defeat(pick, self)
      },
    },
  },
  {
    card: 'swu-LOF-046',
    name: 'Ezra Bridger',
    subtitle: 'Attuned With Life',
    text: '[On Attack:] You may give an Experience token to another [{Creature}] or [{Spectre}] unit.',
    front: {
      onAttack: (g, self) => {
        const ids = all(g, (u) => u.id !== self.id && creatureOrSpectre(g)(u))
        const mine = friendly(g, self, (u) => ids.includes(u.id))
        const pick = g.chooseOne(self.controller, 'Ezra Bridger: you may give an Experience token to another Creature or Spectre unit', ids, { optional: true, ai: mine.length ? 'help' : 'none', source: self.def.id })
        if (pick) g.giveToken(pick, 'Experience')
      },
    },
  },
  {
    card: 'swu-LOF-048',
    name: 'Itinerant Warrior',
    text: '[Shielded]\n[When Played:] You may use the Force. If you do, heal 3 damage from a base.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const own = g.player(p).base.damage
        if (!g.hasForce(p) || !g.may(p, 'Itinerant Warrior: use the Force to heal 3 damage from a base?', { yes: 'Use the Force', no: 'Skip', ai: own >= 3, source: self.def.id })) return
        if (!g.useForce(p)) return
        const pick = g.chooseOne(p, 'Itinerant Warrior: heal 3 damage from a base', [baseOf(0), baseOf(1)], { ai: baseOf(p), source: self.def.id })
        if (pick) g.heal(pick, 3, self)
      },
    },
  },
  {
    card: 'swu-LOF-049',
    name: 'Jedi Guardian',
    text: 'While this unit is defending, it gets [+2/+0].',
    front: { gives: (g, self, unit) => (unit.id === self.id && g.state.attack?.target === self.id ? { power: 2 } : undefined) },
  },
  // --- Premier's Jedi, batch 2 ---
  {
    card: 'swu-LOF-050',
    name: 'Plo Koon',
    subtitle: "I Don't Believe In Chance",
    text: 'While the Force is with you, this unit gains [Grit].',
    front: { gives: (g, self, unit) => (unit.id === self.id && g.hasForce(self.controller) ? { keywords: { grit: true } } : undefined) },
  },
  {
    card: 'swu-LOF-051',
    name: 'Jedi Holocron',
    text: 'Attach to a [{Force}] unit.\nAttached unit gains: "[On Attack:] You may heal 3 damage from another unit."',
    front: {
      attachedOnAttack: (g, self) => {
        const ids = all(g, (u) => u.id !== self.attachedTo && u.damage > 0)
        const mine = friendly(g, self, (u) => ids.includes(u.id)).sort((a, b) => g.unit(b)!.damage - g.unit(a)!.damage)
        const pick = g.chooseOne(self.controller, 'Jedi Holocron: you may heal 3 damage from another unit', ids, { optional: true, ai: mine[0] ?? 'none', source: self.def.id })
        if (pick) g.heal(pick, 3, self)
      },
    },
  },
  {
    card: 'swu-LOF-052',
    name: 'Jedi Trials',
    text: 'Attach to a [{Force}] unit.\nAttached unit gains: "[On Attack:] Give an Experience token to this unit."\nWhile attached unit has 4 or more upgrades on it, it gains the [{Jedi}] trait.',
    front: {
      attachedOnAttack: (g, self) => {
        if (self.attachedTo) g.giveToken(self.attachedTo, 'Experience')
      },
      gives: (_g, self, unit) => (unit.id === self.attachedTo && unit.upgrades.length >= 4 ? { traits: ['Jedi'] } : undefined),
    },
  },
  {
    card: 'swu-LOF-060',
    name: 'Padawan Starfighter',
    text: 'While you control a [{Force}] unit or a [{Force}] upgrade, this unit gets [+1/+1].',
    front: {
      gives: (g, self, unit) => {
        if (unit.id !== self.id) return undefined
        const mine = friendly(g, self).map((id) => g.unit(id)!)
        const force = mine.some((u) => g.hasTrait(u, 'Force')) || mine.some((u) => u.upgrades.some((c) => g.def(c).traits.includes('Force')))
        return force ? { power: 1, hp: 1 } : undefined
      },
    },
  },
  {
    card: 'swu-LOF-094',
    name: 'Jedi Consular',
    text: '[Action [Arrow, use the Force]:] Play a unit from your hand. It costs [2] less.',
    front: {
      actions: [
        {
          label: 'use the Force: play a unit from your hand for 2 less',
          exhaust: true,
          can: (g, self) => g.hasForce(self.controller) && consularUnits(g, self.controller).length > 0,
          run: (g, self) => {
            const p = self.controller
            if (!g.useForce(p)) return
            const pick = g.chooseOne(p, 'Jedi Consular: play a unit from your hand (it costs 2 less)', consularUnits(g, p), { ai: 'best', source: self.def.id })
            if (pick) g.playCard(p, pick, { discount: 2 })
          },
        },
      ],
    },
  },
  {
    card: 'swu-LOF-097',
    name: 'Eeth Koth',
    subtitle: 'Spiritual Warrior',
    text: '[When Defeated:] You may use the Force. If you do, put this card into play as a resource.',
    front: {
      whenDefeated: (g, self) => {
        const p = self.controller
        const owner = g.player(0).discard.some((c) => c.id === self.id) ? 0 : 1
        if (owner !== p || !g.player(p).discard.some((c) => c.id === self.id) || !g.hasForce(p)) return
        if (!g.may(p, 'Eeth Koth: use the Force to put him into play as a resource?', { yes: 'Use the Force', no: 'Skip', ai: true, source: self.def.id })) return
        if (g.useForce(p)) g.resourceFromDiscard(p, self.id)
      },
    },
  },
  {
    card: 'swu-LOF-099',
    name: 'Paladin Training Corvette',
    text: '[When Played:] You may give an Experience token to each of up to 3 [{Force}] units.',
    front: {
      whenPlayed: (g, self) => {
        const ids = all(g, (u) => g.hasTrait(u, 'Force'))
        if (!ids.length) return
        const mine = friendly(g, self, (u) => ids.includes(u.id)).sort((a, b) => g.cost(g.unit(b)!) - g.cost(g.unit(a)!))
        const picks = g.choose(self.controller, 'Paladin Training Corvette: give an Experience token to each of up to 3 Force units', ids, {
          min: 0,
          max: 3,
          ai: mine.length ? `ids:${mine.slice(0, 3).join(',')}` : 'none',
          source: self.def.id,
        })
        for (const id of picks) g.giveToken(id, 'Experience')
      },
    },
  },
  {
    card: 'swu-LOF-101',
    name: 'Yoda',
    subtitle: 'My Ally is the Force',
    text: '[When Played:] You may use the Force. If you do, heal 5 damage from a base.\n[When you use the Force:] You may deal damage to a unit equal to twice the number of units you control.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        if (!g.hasForce(p) || !g.may(p, 'Yoda: use the Force to heal 5 damage from a base?', { yes: 'Use the Force', no: 'Skip', ai: true, source: self.def.id })) return
        if (!g.useForce(p)) return
        const pick = g.chooseOne(p, 'Yoda: heal 5 damage from a base', [baseOf(0), baseOf(1)], { ai: baseOf(p), source: self.def.id })
        if (pick) g.heal(pick, 5, self)
      },
      whenYouUseForce: (g, self) => {
        if (!g.unit(self.id)) return
        const n = 2 * friendly(g, self).length
        const ids = all(g)
        const pick = g.chooseOne(self.controller, `Yoda: you may deal ${n} damage to a unit`, ids, { optional: true, ai: bestHit(g, self, ids, n) ?? 'none', source: self.def.id })
        if (pick) g.damage(pick, n, self)
      },
    },
  },
  {
    card: 'swu-LOF-117',
    name: 'Sifo-Dyas',
    subtitle: 'Commissioning an Army',
    text: '[When Defeated:] Search the top 8 cards of your deck for any number of [{Clone}] units with combined cost 4 or less and discard them. For this phase, you may play those cards from your discard pile for free.',
    front: {
      whenDefeated: (g, self) => {
        const p = self.controller
        const top = g.top(p, 8)
        const clones = top.filter((c) => g.def(c).type === 'unit' && g.def(c).traits.includes('Clone'))
        // The AI: the dearest that fit in 4, then the next
        const order = [...clones].sort((a, b) => g.def(b).cost - g.def(a).cost)
        const auto: string[] = []
        let room = 4
        for (const c of order) if (g.def(c).cost <= room) { auto.push(c.id); room -= g.def(c).cost }
        let picks = clones.length
          ? g.choose(p, 'Sifo-Dyas: discard any number of Clone units with combined cost 4 or less', clones.map((c) => c.id), {
              min: 0,
              max: clones.length,
              ai: auto.length ? `ids:${auto.join(',')}` : 'none',
              source: self.def.id,
              seen: top.map((c) => c.id),
            })
          : []
        // Over 4 in all: the first that fit
        let sum = 0
        picks = picks.filter((id) => (sum + g.def(g.card(id)!).cost <= 4 ? ((sum += g.def(g.card(id)!).cost), true) : false))
        if (!clones.length) g.log('Sifo-Dyas finds no Clone units', p)
        for (const id of picks) g.mill(p, id)
        g.shuffleToBottom(p, top.filter((c) => !picks.includes(c.id)).map((c) => c.id))
        if (picks.length) g.freeFromDiscardThisPhase(p, picks)
      },
    },
  },
  {
    card: 'swu-LOF-146',
    name: 'Ki-Adi-Mundi',
    subtitle: 'We Must Push On',
    text: '[When Played:] You may use the Force. If you do, draw 2 cards.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        if (!g.hasForce(p) || !g.may(p, 'Ki-Adi-Mundi: use the Force to draw 2 cards?', { yes: 'Use the Force', no: 'Skip', ai: true, source: self.def.id })) return
        if (g.useForce(p)) g.draw(p, 2)
      },
    },
  },
  // --- Premier's Jedi, batch 3 ---
  {
    card: 'swu-LOF-149',
    name: 'Mace Windu',
    subtitle: 'Leaping Into Action',
    text: '[Overwhelm]\n[When Played:] You may use the Force. If you do, deal 4 damage to a unit.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const ids = all(g)
        const best = bestHit(g, self, enemy(g, self), 4)
        if (!g.hasForce(p) || !g.may(p, 'Mace Windu: use the Force to deal 4 damage to a unit?', { yes: 'Use the Force', no: 'Skip', ai: !!best, source: self.def.id })) return
        if (!g.useForce(p)) return
        const pick = g.chooseOne(p, 'Mace Windu: deal 4 damage to a unit', ids, { ai: best ?? 'harm', source: self.def.id })
        if (pick) g.damage(pick, 4, self)
      },
    },
  },
  {
    card: 'swu-LOF-150',
    name: 'Cin Drallig',
    subtitle: 'Esteemed Blademaster',
    text: '[When Played:] You may play a [{Lightsaber}] upgrade from your hand for free on this unit. If you do, ready him.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        if (!g.unit(self.id)) return
        const ids = g
          .player(p)
          .hand.filter((c) => g.def(c).type === 'upgrade' && g.def(c).traits.includes('Lightsaber') && g.attachable(p, g.def(c), [self.id]).length > 0)
          .map((c) => c.id)
        const pick = g.chooseOne(p, 'Cin Drallig: you may play a Lightsaber upgrade from your hand for free on him', ids, { optional: true, ai: 'best', source: self.def.id })
        if (pick && g.playCard(p, pick, { free: true, onto: [self.id] })) g.ready(self.id)
      },
    },
  },
  {
    card: 'swu-LOF-159',
    name: 'Jedi in Hiding',
    text: '[Hidden]\n[When Defeated:] You may use the Force. If you do, each opponent discards a card from their hand.',
    front: {
      whenDefeated: (g, self) => {
        const p = self.controller
        const foe = g.other(p)
        if (!g.hasForce(p) || !g.player(foe).hand.length) return
        if (!g.may(p, 'Jedi in Hiding: use the Force to make your opponent discard a card?', { yes: 'Use the Force', no: 'Skip', ai: true, source: self.def.id })) return
        if (g.useForce(p)) g.discardChosen(foe, 1, 'Jedi in Hiding: discard a card from your hand', self.def.id)
      },
    },
  },
  {
    card: 'swu-LOF-163',
    name: 'Quinlan Vos',
    subtitle: 'Dark Disciple',
    text: '[On Attack:] If this unit has 6 or more power, you may deal 2 damage to an enemy base.',
    front: {
      onAttack: (g, self) => {
        const unit = g.unit(self.id)
        if (!unit || g.power(unit) < 6) return
        if (g.may(self.controller, 'Quinlan Vos: deal 2 damage to the enemy base?', { yes: 'Deal 2', no: 'Skip', ai: true, source: self.def.id }))
          g.damage(baseOf(g.other(self.controller)), 2, self)
      },
    },
  },
  {
    card: 'swu-LOF-167',
    name: 'Saesee Tiin',
    subtitle: 'Courageous Warrior',
    text: '[When Played:] If you have the initiative, deal 1 damage to each of up to 3 units.',
    front: {
      whenPlayed: (g, self) => {
        if (g.state.initiative !== self.controller) return
        const ids = all(g, (u) => u.id !== self.id)
        if (!ids.length) return
        const order = pingOrder(g, self, enemy(g, self))
        const picks = g.choose(self.controller, 'Saesee Tiin: deal 1 damage to each of up to 3 units', ids, { min: 0, max: 3, ai: order.length ? `ids:${order.slice(0, 3).join(',')}` : 'none', source: self.def.id })
        g.together(() => {
          for (const id of picks) if (g.unit(id)) g.damage(id, 1, self)
        })
      },
    },
  },
  {
    card: 'swu-LOF-196',
    name: 'Jedi Sentinel',
    text: 'While the Force is with you, this unit gains [Sentinel].',
    front: { gives: (g, self, unit) => (unit.id === self.id && g.hasForce(self.controller) ? { keywords: { sentinel: true } } : undefined) },
  },
  {
    card: 'swu-LOF-197',
    name: "Qui-Gon Jinn's Aethersprite",
    subtitle: 'Guided by the Force',
    text: '[On Attack:] The next time you use a "[When Played] " ability this phase, you may use that ability again.',
    front: { onAttack: (g, self) => g.whenPlayedAgainThisPhase(self.controller) },
  },
  {
    card: 'swu-LOF-211',
    name: 'Dooku',
    subtitle: 'It Is Too Late',
    text: "[Hidden]\n[When Played:] Each friendly unit with [Hidden] can't be attacked for this phase.",
    front: {
      whenPlayed: (g, self) => {
        for (const id of friendly(g, self, (u) => !!g.keywords(u).hidden)) g.untouchableThisPhase(id)
      },
    },
  },
  {
    card: 'swu-LOF-244',
    name: 'Jedi Vector',
    text: 'This unit gets [+1/+0] if you control another [{Jedi}] unit and [+1/+0] if you control a [{Lightsaber}] upgrade.',
    front: {
      gives: (g, self, unit) => {
        if (unit.id !== self.id) return undefined
        const mine = friendly(g, self).map((id) => g.unit(id)!)
        const n =
          (mine.some((u) => u.id !== self.id && g.hasTrait(u, 'Jedi')) ? 1 : 0) +
          (mine.some((u) => u.upgrades.some((c) => g.def(c).traits.includes('Lightsaber'))) ? 1 : 0)
        return n ? { power: n } : undefined
      },
    },
  },
  {
    card: 'swu-LOF-248',
    name: 'Jocasta Nu',
    subtitle: 'The Gift of Knowledge',
    text: '[When Played:] You may attach a friendly upgrade on a friendly unit to a different eligible unit.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const upgrades = friendly(g, self).flatMap((id) => g.unit(id)!.upgrades.filter((c) => c.owner === p || g.def(c).token).map((c) => ({ c, on: id })))
        // The AI: a non-token upgrade off an exhausted unit onto Jocasta, else none
        const good = upgrades.find(({ c, on }) => !g.def(c).token && g.unit(on)!.exhausted && g.attachable(p, g.def(c), [self.id]).length)
        const pick = g.chooseOne(p, 'Jocasta Nu: you may move a friendly upgrade to a different eligible unit', upgrades.map(({ c }) => c.id), { optional: true, ai: good?.c.id ?? 'none', source: self.def.id })
        if (!pick) return
        const from = upgrades.find(({ c }) => c.id === pick)!
        const to = g.attachable(p, g.def(from.c), undefined).filter((id) => id !== from.on)
        const where = g.chooseOne(p, `Jocasta Nu: attach ${g.def(from.c).name} to a different unit`, to, { ai: to.includes(self.id) ? self.id : 'help', source: self.def.id })
        if (where) g.moveUpgrade(pick, where)
      },
    },
  },
  // --- Premier's Jedi, batch 4 ---
  {
    card: 'swu-SEC-096',
    name: 'Ahsoka Tano',
    subtitle: 'I Learned It From You',
    text: '[When this unit completes an attack:] You may disclose [Command][Heroism]. If you do, attack with another unit.',
    front: {
      afterAttack: (g, self) => {
        const attackers = friendly(g, self, (u) => u.id !== self.id && g.canAttack(u.id))
        if (!attackers.length || !disclose(g, self, ['Command', 'Heroism'])) return
        const unit = g.chooseOne(self.controller, 'Ahsoka Tano: attack with another unit', attackers, { ai: 'help', source: self.def.id })
        if (unit) g.attackWith(unit)
      },
    },
  },
  {
    card: 'swu-SEC-119',
    name: 'Crucible',
    subtitle: 'Centuries of Wisdom',
    text: '[When Played/When Defeated:] Give an Experience token to each other friendly unit.',
    front: {
      whenPlayed: (g, self) => {
        for (const id of friendly(g, self, (u) => u.id !== self.id)) g.giveToken(id, 'Experience')
      },
      whenDefeated: (g, self) => {
        for (const id of friendly(g, self, (u) => u.id !== self.id)) g.giveToken(id, 'Experience')
      },
    },
  },
  {
    card: 'swu-SEC-201',
    name: 'Anakin Skywalker',
    subtitle: 'Secret Husband',
    text: '[Hidden]\nWhile you control Padmé Amidala, this unit gains [Raid 2].',
    front: {
      gives: (g, self, unit) => {
        if (unit.id !== self.id) return undefined
        const padme = friendly(g, self, (u) => g.def(u).name === 'Padmé Amidala').length > 0 || g.def(g.player(self.controller).leader).name === 'Padmé Amidala'
        return padme ? { keywords: { raid: 2 } } : undefined
      },
    },
  },
  {
    card: 'swu-SEC-205',
    name: 'Obi-Wan Kenobi',
    subtitle: "Finding What Doesn't Exist",
    text: "[When this unit deals combat damage to a base:] Discard a card from the defending player's deck. For this phase, you may play that card from their discard pile, ignoring its aspect penalties.",
    front: {
      whenCombatDamageBase: (g, self) => {
        if (self.other !== self.id) return
        const foe = g.other(self.controller)
        const top = g.top(foe, 1)[0]
        if (!top) return
        g.mill(foe, top.id)
        if (g.player(foe).discard.some((c) => c.id === top.id)) g.playFromTheirDiscardThisPhase(self.controller, top.id)
      },
    },
  },
  {
    card: 'swu-P26-134',
    name: 'Anakin Skywalker',
    subtitle: 'Protect Her At All Costs',
    text: '[Action [Arrow]:] If 2 or more friendly units entered play this phase, give a Shield token to 1 of them.',
    backText: '[Sentinel]\n[On Attack:] Give a Shield token to another friendly unit that entered play this phase.',
    front: {
      actions: [
        {
          label: 'Give a Shield token to a friendly unit that entered play this phase',
          exhaust: true,
          can: (g, self) => friendly(g, self, (u) => g.enteredThisPhase(u)).length >= 2,
          run: (g, self) => {
            const ids = friendly(g, self, (u) => g.enteredThisPhase(u))
            const pick = g.chooseOne(self.controller, 'Anakin Skywalker: give a Shield token to a friendly unit that entered play this phase', ids, { ai: 'help', source: self.def.id })
            if (pick) g.giveToken(pick, 'Shield')
          },
        },
      ],
    },
    back: {
      onAttack: (g, self) => {
        const ids = friendly(g, self, (u) => u.id !== self.id && g.enteredThisPhase(u))
        const pick = g.chooseOne(self.controller, 'Anakin Skywalker: give a Shield token to another friendly unit that entered play this phase', ids, { ai: 'help', source: self.def.id })
        if (pick) g.giveToken(pick, 'Shield')
      },
    },
  },
  {
    card: 'swu-P26-204',
    name: 'Yoda',
    subtitle: 'Begun, the Clone War Has',
    text: 'If you control 7 or more resources, this unit costs [2] less to play.\n[When Played/When Defeated:] Create a Clone Trooper token and give it [Sentinel] for this phase.',
    front: {
      costsLessSelf: (g, p) => (g.player(p).resources.length >= 7 ? 2 : 0),
      whenPlayed: (g, self) => g.grant(g.createToken(self.controller, 'Clone Trooper'), { sentinel: true }, 'phase'),
      whenDefeated: (g, self) => g.grant(g.createToken(self.controller, 'Clone Trooper'), { sentinel: true }, 'phase'),
    },
  },
  {
    card: 'swu-LAW-036',
    name: 'Obi-Wan Kenobi',
    subtitle: 'Protector of Felucia',
    text: '[Sentinel]\nWhile you control 7 or more units, their printed power is considered to be 7 and printed HP is considered to be 7.',
    front: { printedSeven: true },
  },
  {
    card: 'swu-LAW-080',
    name: 'Luke Skywalker',
    subtitle: 'Profit or Be Destroyed',
    text: '[When Played:] An opponent chooses one:\n- They create a Credit token. Ready this unit.</br>\n- You may deal 5 damage to a unit.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const foe = g.other(p)
        // The opponent's AI: the Credit token and a ready Luke when 5 damage would defeat one of
        // its units that costs 4 or more, else the damage
        const theirs = enemy(g, self)
        const loss = theirs.some((id) => left(g, id) <= 5 && g.cost(g.unit(id)!) >= 4)
        const pick = g.option(foe, 'Luke Skywalker: choose one', ['Create a Credit token; Luke readies', 'Luke may deal 5 damage to a unit'], { ai: loss ? 0 : 1, source: self.def.id })
        if (pick === 0) {
          g.createCredit(foe)
          if (g.unit(self.id)) g.ready(self.id)
          return
        }
        const ids = all(g)
        const pickUnit = g.chooseOne(p, 'Luke Skywalker: you may deal 5 damage to a unit', ids, { optional: true, ai: bestHit(g, self, theirs, 5) ?? 'none', source: self.def.id })
        if (pickUnit) g.damage(pickUnit, 5, self)
      },
    },
  },
  {
    card: 'swu-LAW-237',
    name: 'Qui-Gon Jinn',
    subtitle: 'Influencing Chance',
    text: '[Sentinel]\n[When Played/On Attack:] Look at the top 3 cards of your deck. You may discard 1 of them. Put the rest back on top in any order.',
    front: { whenPlayed: (g, self) => influencingChance(g, self), onAttack: (g, self) => influencingChance(g, self) },
  },
  {
    card: 'swu-ASH-005',
    name: 'Luke Skywalker',
    subtitle: 'I Can Save Him',
    text: "[When a friendly unit's attack ends:] You may exhaust this leader. If you do, heal 1 damage from that unit.",
    backText: "[When a friendly unit's attack ends:] Heal 2 damage from that unit or from your base.",
    front: {
      triggersIf: { whenFriendlyAttackEnds: (g, self) => g.leaderReady(self.controller) && !!self.other && (g.unit(self.other)?.damage ?? 0) > 0 },
      whenFriendlyAttackEnds: (g, self) => {
        const p = self.controller
        const unit = self.other && g.unit(self.other)
        if (!unit || !unit.damage || !g.leaderReady(p)) return
        if (!g.may(p, `Luke Skywalker: exhaust this leader to heal 1 damage from ${g.def(unit).name}?`, { yes: 'Exhaust Luke', no: 'Skip', ai: g.cost(unit) >= 3, source: self.def.id })) return
        g.exhaustLeader(p)
        g.heal(unit.id, 1, self)
      },
    },
    back: {
      whenFriendlyAttackEnds: (g, self) => {
        const p = self.controller
        const unit = self.other && g.unit(self.other)
        const ids = [...(unit && unit.damage ? [unit.id] : []), ...(g.player(p).base.damage ? [baseOf(p)] : [])]
        if (!ids.length) return
        const pick = g.chooseOne(p, 'Luke Skywalker: heal 2 damage from that unit or from your base', ids, { ai: ids[0], source: self.def.id })
        if (pick) g.heal(pick, 2, self)
      },
    },
  },
  // --- Premier's Jedi, batch 5 ---
  {
    card: 'swu-ASH-006',
    name: 'Sabine Wren',
    subtitle: 'Bargaining on Belief',
    text: '[Action [Arrow]:] An opponent gives 2 Advantage tokens to a unit they control. If they do, the next unit you play this phase gains [Shielded] for this phase.',
    backText: '[On Attack:] The next unit you play this phase gains [Shielded] for this phase.',
    front: {
      actions: [
        {
          label: 'An opponent gives 2 Advantage tokens to a unit; your next unit gains Shielded',
          exhaust: true,
          // The AI: when it has a unit in hand to play after
          can: (g, self) => enemy(g, self).length > 0,
          run: (g, self) => {
            const foe = g.other(self.controller)
            const ids = enemy(g, self)
            const pick = g.chooseOne(foe, 'Sabine Wren: give 2 Advantage tokens to a unit you control', ids, { ai: 'help', source: self.def.id })
            if (!pick) return
            g.giveToken(pick, 'Advantage', 2)
            g.shieldNextUnit(self.controller)
          },
        },
      ],
    },
    back: { onAttack: (g, self) => g.shieldNextUnit(self.controller) },
  },
  {
    card: 'swu-ASH-009',
    name: 'Ahsoka Tano',
    subtitle: 'Trust in the Force',
    text: '[Action [Arrow]:] Choose a unit with less power than a friendly unit. It gets +2/+0 for this phase.',
    backText: '[Support]\n[On Attack:] You may give a unit with less power than this unit +2/+0 for this phase.',
    front: {
      actions: [
        {
          label: 'A unit with less power than a friendly unit gets +2/+0 for this phase',
          exhaust: true,
          can: (g, self) => trustTargets(g, self).length > 0,
          run: (g, self) => {
            const ids = trustTargets(g, self)
            const mine = friendly(g, self, (u) => ids.includes(u.id) && !u.exhausted)
            const pick = g.chooseOne(self.controller, 'Ahsoka Tano: a unit with less power than a friendly unit gets +2/+0 for this phase', ids, { ai: mine[0] ?? 'help', source: self.def.id })
            if (pick) g.buff(pick, 2, 0, 'phase')
          },
        },
      ],
    },
    back: {
      onAttack: (g, self) => {
        const me = g.unit(self.id)
        if (!me) return
        const ids = all(g, (u) => u.id !== self.id && g.power(u) < g.power(me))
        const mine = friendly(g, self, (u) => ids.includes(u.id) && !u.exhausted)
        const pick = g.chooseOne(self.controller, 'Ahsoka Tano: you may give a unit with less power than her +2/+0 for this phase', ids, { optional: true, ai: mine[0] ?? 'none', source: self.def.id })
        if (pick) g.buff(pick, 2, 0, 'phase')
      },
    },
  },
  {
    card: 'swu-ASH-209',
    name: 'Ezra Bridger',
    subtitle: 'The Force is All I Need',
    text: '[Support]\n[On Attack:] If this unit is upgraded, you may give a unit -3/-0 for this phase.',
    front: {
      whenPlayed: (g, self) => support(g, self, { onAttack: ezraWeakens, prefer: (u) => u.upgrades.length > 0 }),
      onAttack: ezraWeakens,
    },
  },
  {
    card: 'swu-ASH-255',
    name: 'Anakin Skywalker',
    subtitle: 'You Were Right About Me',
    text: '[Hidden]\n[Saboteur]\n[When Played:] Give a Shield token to another friendly unit.',
    front: {
      whenPlayed: (g, self) => {
        const ids = friendly(g, self, (u) => u.id !== self.id)
        const pick = g.chooseOne(self.controller, 'Anakin Skywalker: give a Shield token to another friendly unit', ids, { ai: 'help', source: self.def.id })
        if (pick) g.giveToken(pick, 'Shield')
      },
    },
  },
  {
    card: 'swu-HMW-036',
    name: 'Kelnacca',
    subtitle: 'Solitary Master',
    text: "[Restore 2]\n[When Played:] You may pay any number of resources. For every 3 resources paid this way, deal damage equal to this unit's power to an enemy unit.",
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        let most = 0
        while (g.canPay(p, 3 * (most + 1))) most++
        const foes = enemy(g, self)
        if (!most || !foes.length || !g.unit(self.id)) return
        // The AI: a hit for each enemy unit his power would defeat, up to what it can pay
        const power = g.power(g.unit(self.id)!)
        const kills = foes.filter((id) => left(g, id) <= power).length
        const labels = Array.from({ length: most + 1 }, (_, i) => (i ? `Pay ${3 * i}: ${i} hit${i > 1 ? 's' : ''} of ${power}` : 'Pay nothing'))
        const times = g.option(p, 'Kelnacca: pay any number of resources (each 3: his power in damage to an enemy unit)', labels, { ai: Math.min(most, kills), source: self.def.id })
        if (!times || !g.pay(p, 3 * times)) return
        for (let i = 0; i < times; i++) {
          const me = g.unit(self.id)
          const ids = enemy(g, self)
          if (!ids.length) break
          const n = me ? g.power(me) : power
          const pick = g.chooseOne(p, `Kelnacca: deal ${n} damage to an enemy unit`, ids, { ai: bestHit(g, self, ids, n) ?? 'harm', source: self.def.id })
          if (pick) g.damage(pick, n, self)
        }
      },
    },
  },
  {
    card: 'swu-HMW-074',
    name: 'Yord Fandar',
    subtitle: 'Devoutly Disciplined',
    text: 'While a base has 15 or more damage on it, this unit gains [Sentinel].',
    front: {
      gives: (g, self, unit) =>
        unit.id === self.id && (g.player(0).base.damage >= 15 || g.player(1).base.damage >= 15) ? { keywords: { sentinel: true } } : undefined,
    },
  },
  {
    card: 'swu-HMW-256',
    name: 'Jedi Interceptor',
    text: 'While you control 6 or more resources, this unit gets +2/+0.',
    front: { gives: (g, self, unit) => (unit.id === self.id && g.player(self.controller).resources.length >= 6 ? { power: 2 } : undefined) },
  },
  {
    card: 'swu-HMW-261',
    name: 'Ben Kenobi',
    subtitle: "Don't Be Afraid",
    text: '[When Played:] You may exhaust a unit with 3 or less power.\n[On Attack:] You may heal 3 damage from another unit.',
    front: {
      whenPlayed: (g, self) => {
        const ids = all(g, (u) => u.id !== self.id && g.power(u) <= 3 && !u.exhausted)
        const foes = enemy(g, self, (u) => ids.includes(u.id)).sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))
        const pick = g.chooseOne(self.controller, 'Ben Kenobi: you may exhaust a unit with 3 or less power', ids, { optional: true, ai: foes[0] ?? 'none', source: self.def.id })
        if (pick) g.exhaust(pick)
      },
      onAttack: (g, self) => {
        const ids = all(g, (u) => u.id !== self.id && u.damage > 0)
        const mine = friendly(g, self, (u) => ids.includes(u.id)).sort((a, b) => g.unit(b)!.damage - g.unit(a)!.damage)
        const pick = g.chooseOne(self.controller, 'Ben Kenobi: you may heal 3 damage from another unit', ids, { optional: true, ai: mine[0] ?? 'none', source: self.def.id })
        if (pick) g.heal(pick, 3, self)
      },
    },
  },
  {
    card: 'swu-SKY-067',
    name: 'Luke Skywalker',
    subtitle: 'Like My Father Before Me',
    text: '[Restore 5]\n[When Played:] You may inherit [{Jedi}]. If you do, defeat a non-leader unit.',
    front: {
      whenPlayed: (g, self) => {
        const ids = all(g, (u) => !g.isLeader(u))
        const foes = enemy(g, self, (u) => !g.isLeader(u))
        const target = [...foes].sort((a, b) => g.cost(g.unit(b)!) - g.cost(g.unit(a)!))[0]
        const worth = !!target && g.cost(g.unit(target)!) >= 3
        if (!inherit(g, self, 'Jedi', 'Luke Skywalker: you may inherit Jedi (purge another Jedi card from your discard pile) to defeat a non-leader unit', worth)) return
        const pick = g.chooseOne(self.controller, 'Luke Skywalker: defeat a non-leader unit', ids, { ai: target ?? 'harm', source: self.def.id })
        if (pick) g.defeat(pick, self)
      },
    },
  },
  {
    card: 'swu-SKY-035',
    name: 'Grogu',
    subtitle: 'Child of Two Worlds',
    text: '[When Played:] You may inherit [{Jedi}] or [{Mandalorian}]. If you inherit [{Jedi}], deal 2 damage to a unit and 2 damage to a base. If you inherit [{Mandalorian}], give an Experience token to this unit and to another friendly unit.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const has = (id: string, trait: string) => g.def(g.card(id)!).traits.includes(trait)
        const ids = g.player(p).discard.filter((c) => c.id !== self.id && (g.def(c).traits.includes('Jedi') || g.def(c).traits.includes('Mandalorian'))).map((c) => c.id)
        if (!ids.length) return
        // The AI: Jedi when the 2 damage defeats a unit, else Mandalorian when there's another
        // friendly unit for the second token, else Jedi on any enemy unit, else Mandalorian
        const target = bestHit(g, self, all(g), 2)
        const kills = !!target && enemy(g, self).includes(target) && left(g, target) <= 2
        const others = friendly(g, self, (u) => u.id !== self.id).length > 0
        const plan = kills ? 'Jedi' : others ? 'Mandalorian' : enemy(g, self).length ? 'Jedi' : 'Mandalorian'
        const fits = ids.filter((id) => has(id, plan))
        const pool = fits.length ? fits : ids
        const ai = [...pool].sort((a, b) => discardWorth(g, p, a) - discardWorth(g, p, b) || g.def(g.card(a)!).cost - g.def(g.card(b)!).cost)[0]
        const pick = g.chooseOne(p, 'Grogu: you may inherit Jedi or Mandalorian (purge a Jedi or Mandalorian card from your discard pile)', ids, { optional: true, ai, source: self.def.id })
        if (!pick) return
        const jedi = has(pick, 'Jedi')
        const mando = has(pick, 'Mandalorian')
        const choice = jedi && mando
          ? (g.option(p, 'Grogu: inherit which?', ['Jedi: 2 damage to a unit and to a base', 'Mandalorian: Experience to Grogu and another friendly unit'], { ai: plan === 'Jedi' ? 0 : 1, source: self.def.id }) === 0 ? 'Jedi' : 'Mandalorian')
          : jedi ? 'Jedi' : 'Mandalorian'
        g.purge(p, pick)
        if (choice === 'Jedi') {
          const unit = g.chooseOne(p, 'Grogu: deal 2 damage to a unit', all(g), { ai: target ?? 'harm', source: self.def.id })
          if (unit) g.damage(unit, 2, self)
          const base = g.chooseOne(p, 'Grogu: deal 2 damage to a base', [baseOf(0), baseOf(1)], { ai: baseOf(g.other(p)), source: self.def.id })
          if (base) g.damage(base, 2, self)
        } else {
          if (g.unit(self.id)) g.giveToken(self.id, 'Experience')
          const other = g.chooseOne(p, 'Grogu: give an Experience token to another friendly unit', friendly(g, self, (u) => u.id !== self.id), { ai: 'help', source: self.def.id })
          if (other) g.giveToken(other, 'Experience')
        }
      },
    },
  },
  {
    card: 'swu-SKY-154',
    name: 'Anakin Skywalker',
    subtitle: "I'm Taking Him Now!",
    text: '[Overwhelm]\n[When Played:] Choose one: Either deal 5 damage to an enemy unit or deal 2 damage to each enemy unit.',
    front: {
      whenPlayed: (g, self) => {
        const foes = enemy(g, self)
        if (!foes.length) return
        // The AI: 2 to each when that defeats 2 or more, else 5 to one
        const sweep = foes.filter((id) => left(g, id) <= 2).length
        const one = bestHit(g, self, foes, 5)
        const pick = g.option(self.controller, 'Anakin Skywalker: choose one', ['Deal 5 damage to an enemy unit', 'Deal 2 damage to each enemy unit'], { ai: sweep >= 2 || !one ? 1 : 0, source: self.def.id })
        if (pick === 1) {
          g.together(() => {
            for (const id of enemy(g, self)) g.damage(id, 2, self)
          })
          return
        }
        const target = g.chooseOne(self.controller, 'Anakin Skywalker: deal 5 damage to an enemy unit', foes, { ai: one ?? 'harm', source: self.def.id })
        if (target) g.damage(target, 5, self)
      },
    },
  },
  // --- Legacy of Skywalker: Fear, Anger, Hate, Suffering (2027-01-01) ---
  {
    card: 'swu-SKY-203',
    name: 'Fear',
    text: 'Exhaust a unit and give it {power:-2}/{hp:-0} for this phase.',
    front: {
      play: (g, self) => {
        // The AI: the ready enemy unit that threatens most, else an exhausted one (it defends with 2 less)
        const best = mostThreat(g, enemy(g, self, (u) => !u.exhausted)) ?? mostThreat(g, enemy(g, self))
        const pick = g.chooseOne(self.controller, 'Fear: exhaust a unit and give it -2/-0 for this phase', all(g), { ai: best ?? 'harm', source: self.def.id })
        if (!pick) return
        g.exhaust(pick)
        g.buff(pick, -2, 0, 'phase')
      },
    },
  },
  {
    card: 'swu-SKY-151',
    name: 'Anger',
    text: 'Deal 3 damage to an exhausted, undamaged unit.',
    front: {
      play: (g, self) => {
        const ids = all(g, (u) => u.exhausted && !u.damage)
        const pick = g.chooseOne(self.controller, 'Anger: deal 3 damage to an exhausted, undamaged unit', ids, { ai: bestHit(g, self, ids, 3) ?? 'harm', source: self.def.id })
        if (pick) g.damage(pick, 3, self)
      },
    },
  },
  {
    card: 'swu-SKY-055',
    name: 'Hate',
    text: 'Defeat a unit with 3 or more damage on it.',
    front: {
      play: (g, self) => {
        // A leader unit too
        const hurt = (u: UnitState) => u.damage >= 3
        const pick = g.chooseOne(self.controller, 'Hate: defeat a unit with 3 or more damage on it', all(g, hurt), { ai: mostThreat(g, enemy(g, self, hurt)) ?? 'harm', source: self.def.id })
        if (pick) g.defeat(pick, self)
      },
    },
  },
  {
    card: 'swu-SKY-105',
    name: 'Suffering',
    text: "Play a unit from an opponent's discard pile, ignoring its aspect penalties. It costs [6] less. If that unit was defeated this phase, it costs [8] less instead.",
    front: {
      play: (g, self) => {
        const p = self.controller
        const less = (id: string) => (g.defeatedThisPhase(id) ? 8 : 6)
        const ids = g.player(g.other(p)).discard.filter((c) => g.canPlayTheirUnit(p, c.id, less(c.id))).map((c) => c.id)
        // The AI: the dearest, not a second copy of a unique unit it controls
        const worth = (id: string) => {
          const d = g.def(g.card(id)!)
          const copy = d.unique && friendly(g, self, (u) => g.def(u).name === d.name && g.def(u).subtitle === d.subtitle).length > 0
          return d.cost + d.power / 10 - (copy ? 20 : 0)
        }
        const best = [...ids].sort((a, b) => worth(b) - worth(a))[0]
        const pick = g.chooseOne(p, "Suffering: play a unit from your opponent's discard pile for 6 less (8 less if it was defeated this phase)", ids, { ai: best ?? 'none', firm: true, source: self.def.id })
        if (pick) g.playTheirUnit(p, pick, less(pick))
      },
    },
  },
  // --- Legacy of Skywalker, more previews (2026-12-05) ---
  {
    card: 'swu-SKY-098',
    name: 'General Hux',
    subtitle: 'Malicious Compliance',
    text: "While you control a [{First Order}] leader, this unit gets +0/+2 and gains [Overwhelm].\nWhile an opponent controls a ground unit, this unit can't attack bases.",
    front: {
      gives: (g, self, unit) => (unit.id === self.id && g.def(g.player(self.controller).leader).traits.includes('First Order') ? { hp: 2, keywords: { overwhelm: true } } : undefined),
      cantAttackBases: (g, self) => enemy(g, self, (u) => u.arena === 'ground').length > 0,
    },
  },
  {
    card: 'swu-SKY-149',
    name: 'Darth Vader',
    subtitle: 'Fueled By Hate',
    text: 'This unit gets +2/+0 for each card named Anakin Skywalker in your discard pile.\nWhile this unit has 10 or more power, he gains [Saboteur].',
    front: {
      // Inside a grant, g.power counts no grants (the engine's guard), so his own +2s are added
      // for the 10 (other cards' grants of power are left out of it)
      gives: (g, self, unit) => {
        if (unit.id !== self.id) return undefined
        const bonus = 2 * g.player(self.controller).discard.filter((c) => g.def(c).name === 'Anakin Skywalker').length
        const saboteur = g.power(unit) + bonus >= 10
        return bonus || saboteur ? { power: bonus, ...(saboteur && { keywords: { saboteur: true } }) } : undefined
      },
    },
  },
  // --- The last two (the user, 2026-12-05: "lets finish those 3") ---
  {
    card: 'swu-JTL-235',
    name: 'Commandeer',
    text: "Take control of a non-leader [{Vehicle}] unit that costs 6 or less without a [{Pilot}] on it. If you do, ready it. At the start of the next regroup phase, return that unit to its owner's hand.",
    front: {
      play: (g, self) => {
        const p = self.controller
        const ids = all(g, (u) => !g.isLeader(u) && g.hasTrait(u, 'Vehicle') && g.cost(u) <= 6 && !g.pilots(u))
        if (!ids.length) return
        // The AI: the dearest enemy Vehicle
        const foes = enemy(g, self, (u) => ids.includes(u.id)).sort((a, b) => g.cost(g.unit(b)!) - g.cost(g.unit(a)!))
        const pick = g.chooseOne(p, 'Commandeer: take control of a non-leader Vehicle unit that costs 6 or less without a Pilot on it', ids, { ai: foes[0] ?? 'help', source: self.def.id })
        if (!pick) return
        g.takeControl(pick, p)
        if (!g.unit(pick) || g.controller(g.unit(pick)!) !== p) return
        g.ready(pick)
        g.returnAtRegroup(pick)
      },
    },
  },
  {
    card: 'swu-SEC-103',
    name: 'Mon Mothma',
    subtitle: 'Clinging To Hope',
    text: "[Restore 3]\n[When Played:] You may attack with any number of other units, even if those units are exhausted. They can't attack bases for these attacks.",
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const done: string[] = []
        for (;;) {
          const ids = friendly(g, self, (u) => u.id !== self.id && !done.includes(u.id) && g.canAttack(u.id, { exhausted: true, noBases: true }))
          if (!ids.length) return
          // The AI: a unit that defeats an enemy unit and survives its hit back
          const good = ids.find((id) => {
            const me = g.unit(id)!
            return enemy(g, self).some((e) => left(g, e) <= g.power(me) && g.power(g.unit(e)!) < left(g, id))
          })
          const pick = g.chooseOne(p, "Mon Mothma: you may attack with another unit, even if it's exhausted (not a base)", ids, { optional: true, ai: good ?? 'none', source: self.def.id })
          if (!pick) return
          done.push(pick)
          g.attackWith(pick, { exhausted: true, noBases: true })
        }
      },
    },
  },
  // --- HMW cards (2026-12-09 batch: its Legendaries, Rares and first Uncommons) ---
  {
    card: 'swu-HMW-077',
    name: 'Boss Nass',
    subtitle: 'Otoh Gunga Boss',
    text: '[When Played/On Attack:] You may defeat a Shield token on a friendly [{Gungan}] unit. If you do, create a Beast token and give a Shield token to it.',
    front: { whenPlayed: (g, self) => bossNass(g, self), onAttack: (g, self) => bossNass(g, self) },
  },
  {
    card: 'swu-HMW-099',
    name: 'Always a Bigger Fish',
    text: 'Defeat a friendly [{Creature}] unit. If you do, play a [{Creature}] unit that costs up to 3 more than the defeated unit from your hand for free.',
    front: {
      play: (g, self) => {
        const p = self.controller
        const creatures = friendly(g, self, (u) => g.hasTrait(u, 'Creature') && !g.isLeader(u))
        if (!creatures.length) return
        const inHand = (most: number) => g.player(p).hand.filter((c) => g.def(c).type === 'unit' && g.def(c).traits.includes('Creature') && g.def(c).cost <= most).map((c) => c.id)
        // The AI: the cheapest Creature that still lets its dearest Creature in hand come down
        const best = [...creatures].sort((a, b) => g.cost(g.unit(a)!) - g.cost(g.unit(b)!)).find((id) => inHand(g.cost(g.unit(id)!) + 3).length > 0)
        const pick = g.chooseOne(p, 'Always a Bigger Fish: defeat a friendly Creature unit', creatures, { ai: best ?? creatures[0], source: self.def.id })
        if (!pick) return
        const most = g.cost(g.unit(pick)!) + 3
        g.defeat(pick, self)
        if (g.unit(pick)) return
        const ids = inHand(most)
        if (!ids.length) return
        const play = g.chooseOne(p, `Always a Bigger Fish: play a Creature unit that costs ${most} or less from your hand for free`, ids, { ai: 'best', source: self.def.id })
        if (play) g.playCard(p, play, { free: true })
      },
    },
  },
  {
    card: 'swu-HMW-104',
    name: 'Garnac',
    subtitle: 'Let the Hunt Begin!',
    text: 'While an opponent controls a [{Unique}] unit, this unit gains [Hidden].\n[When Attack Ends:] You may attack with another unit.',
    front: {
      gives: (g, self, unit) => (unit.id === self.id && enemy(g, self, (u) => g.def(u).unique).length > 0 ? { keywords: { hidden: true } } : undefined),
      whenAttackEnds: (g, self) => {
        const ids = friendly(g, self, (u) => u.id !== self.id && g.canAttack(u.id))
        if (!ids.length) return
        const pick = g.chooseOne(self.controller, 'Garnac: you may attack with another unit', ids, { optional: true, ai: 'help', source: self.def.id })
        if (pick) g.attackWith(pick)
      },
    },
  },
  {
    card: 'swu-HMW-110',
    name: 'Emperor Palpatine',
    subtitle: 'Consolidating Power',
    text: '[When Played:] You may take control of an enemy non-leader unit that costs 3 or less. If you do, give 2 Weakness tokens to it.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const ids = enemy(g, self, (u) => !g.isLeader(u) && g.cost(u) <= 3)
        if (!ids.length) return
        // The AI: the one worth most to take; weakened to 2 less power, it still counts
        const pick = g.chooseOne(p, 'Emperor Palpatine: you may take control of an enemy non-leader unit that costs 3 or less; it gets 2 Weakness tokens', ids, { optional: true, ai: mostThreat(g, ids) ?? 'harm', source: self.def.id })
        if (!pick) return
        g.takeControl(pick, p)
        if (g.unit(pick)) g.giveToken(pick, 'Weakness', 2)
      },
    },
  },
  {
    card: 'swu-HMW-113',
    name: 'Sinister War Memorial',
    text: '[Fortify]\nAttached base gains "[When a friendly unit is defeated:] Heal 1 damage from this base."',
    front: {
      whenFriendlyDefeated: (g, self) => g.heal(baseOf(self.controller), 1, self),
    },
  },
  {
    card: 'swu-HMW-117',
    name: 'Chewbacca',
    subtitle: 'Resourceful Wookiee',
    text: 'This unit gains [Raid 1] for each exhausted resource you control.\nWhile each resource you control is exhausted, this unit gains [Overwhelm].',
    front: {
      gives: (g, self, unit) => {
        if (unit.id !== self.id) return undefined
        const resources = g.player(self.controller).resources
        const spent = resources.filter((r) => r.exhausted).length
        if (!spent) return undefined
        return { keywords: { raid: spent, ...(spent === resources.length && { overwhelm: true }) } }
      },
    },
  },
  {
    card: 'swu-HMW-119',
    name: 'Saw Gerrera',
    subtitle: 'Shadowlands Insurgent',
    text: '[When an opponent plays an event:] Resource the top card of your deck.',
    front: {
      triggersIf: { whenOpponentPlays: (_g, self) => self.otherDef?.type === 'event' },
      whenOpponentPlays: (g, self) => g.resourceFromDeck(self.controller),
    },
  },
  {
    card: 'swu-HMW-121',
    name: 'Hijacked AT-ST',
    text: "[Overwhelm]\n[When Played:] This unit doesn't ready during the next regroup phase.",
    front: { whenPlayed: (g, self) => g.hold(self.id) },
  },
  {
    card: 'swu-HMW-123',
    name: 'King Grakchawwaa',
    subtitle: 'King of Kashyyyk',
    text: '[When Played:] For each other friendly [{Wookiee}] unit, resource the top card of your deck. Ready each card resourced this way.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const count = friendly(g, self, (u) => u.id !== self.id && g.hasTrait(u, 'Wookiee')).length
        for (let i = 0; i < count; i++) {
          const before = g.player(p).resources.length
          g.resourceFromDeck(p)
          const resources = g.player(p).resources
          if (resources.length > before) resources[resources.length - 1].exhausted = false
        }
      },
    },
  },
  {
    card: 'swu-HMW-127',
    name: "Chewbacca's Bowcaster",
    subtitle: 'Handcrafted Tradition',
    text: 'Attach to a non-[{Vehicle}] unit.\n[When Played:] if attached unit is Chewbacca, resource the top card of your deck.',
    front: {
      whenPlayed: (g, self) => {
        const host = self.attachedTo ? g.unit(self.attachedTo) : undefined
        if (host && g.def(host).name === 'Chewbacca') g.resourceFromDeck(self.controller)
      },
    },
  },
  {
    card: 'swu-HMW-138',
    name: 'Commander Gree',
    subtitle: 'Of the 41st Elite Corps',
    text: 'While there are 3 or more [Command] aspect icons among friendly units and upgrades, this unit gains [Raid 4].',
    front: {
      gives: (g, self, unit) => {
        if (unit.id !== self.id) return undefined
        const p = self.controller
        const icons = (d: CardDef) => d.aspects.filter((a) => a === 'Command').length
        const count =
          g.units((u) => g.controller(u) === p).reduce((sum, u) => sum + icons(g.def(u)), 0) +
          g.upgrades().filter((u) => u.controller === p).reduce((sum, u) => sum + icons(g.def(u)), 0)
        return count >= 3 ? { keywords: { raid: 4 } } : undefined
      },
    },
  },
  {
    card: 'swu-HMW-145',
    name: 'Origin Tree Shyyyo',
    text: '[Restore 1]\nWhile you control a [{Kashyyyk}] base, the first, second, and third units you play each round cost [1] less, [2] less, and [3] less, respectively.',
    front: {
      // The round's first, second and third units its controller plays, counted from the round's
      // start: Shyyyo played is the first (not in play as it is paid for), the next unit -2
      costsLess: (g, self, card) => {
        if (card.type !== 'unit' || !g.def(g.player(self.controller).base).traits.includes('Kashyyyk')) return 0
        const before = g.unitsPlayed(self.controller)
        return before < 3 ? before + 1 : 0
      },
    },
  },
  {
    card: 'swu-HMW-188',
    name: 'Giant Gorax',
    text: '[Overwhelm]\n[On Attack/When Defeated:] If you control an [{Endor}] base, each opponent chooses one:\n• You deal 3 damage to a unit or base they control.\n• They discard a card from their hand and defeat a resource they control.',
    front: { onAttack: (g, self) => gorax(g, self), whenDefeated: (g, self) => gorax(g, self) },
  },
  {
    card: 'swu-HMW-206',
    name: 'The Tarkin Doctrine',
    subtitle: 'Protect and Punish',
    text: '[Fortify]\nAttached base gains: "[When you play a [{Fortification}] upgrade:] Exhaust an enemy unit."\n[When Played:] If you control Grand Moff Tarkin, give an enemy unit -3/-0 for this phase.',
    front: {
      triggersIf: { whenYouPlay: (g, self) => !!self.otherDef?.traits.includes('Fortification') && enemy(g, self, (u) => !u.exhausted).length > 0 },
      whenYouPlay: (g, self) => {
        const ids = enemy(g, self)
        const ready = enemy(g, self, (u) => !u.exhausted).sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))
        const pick = g.chooseOne(self.controller, 'The Tarkin Doctrine: exhaust an enemy unit', ids, { ai: ready[0] ?? 'harm', source: self.def.id })
        if (pick) g.exhaust(pick)
      },
      whenPlayed: (g, self) => {
        const p = self.controller
        const tarkin = g.def(g.player(p).leader).name === 'Grand Moff Tarkin' || friendly(g, self, (u) => g.def(u).name === 'Grand Moff Tarkin').length > 0
        const ids = enemy(g, self)
        if (!tarkin || !ids.length) return
        const strongest = [...ids].sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))[0]
        const pick = g.chooseOne(p, 'The Tarkin Doctrine: give an enemy unit -3/-0 for this phase', ids, { ai: strongest, source: self.def.id })
        if (pick) g.buff(pick, -3, 0, 'phase')
      },
    },
  },
  {
    card: 'swu-HMW-215',
    name: 'L3-37',
    subtitle: "We're Programmed to Learn",
    text: '[When you play an event that costs 3 or less:] You may play it again from your discard pile for free. Use this ability only once each phase.',
    front: {
      triggersIf: { whenYouPlay: (g, self) => self.otherDef?.type === 'event' && self.otherDef.cost <= 3 && !g.used(self, 'l337') },
      whenYouPlay: (g, self) => {
        const p = self.controller
        const card = self.other
        if (!card || g.used(self, 'l337') || !g.player(p).discard.some((c) => c.id === card)) return
        if (!g.may(p, `L3-37: play ${g.name(card)} again from your discard pile for free?`, { yes: 'Play it again', no: 'Skip', ai: true, source: self.def.id })) return
        g.use(self, 'l337')
        g.playCard(p, card, { free: true })
      },
    },
  },
  {
    card: 'swu-HMW-255',
    name: 'C-3PO',
    subtitle: 'Captivating Storyteller',
    text: '[When Played:] You may give an [{Ewok}] unit +2/+2 for this phase. You may give a [{Rebel}] unit +2/+2 for this phase.',
    front: {
      whenPlayed: (g, self) => {
        for (const trait of ['Ewok', 'Rebel']) {
          const ids = all(g, (u) => g.hasTrait(u, trait))
          if (!ids.length) continue
          // The AI: its strongest ready one, that can attack with it
          const mine = friendly(g, self, (u) => g.hasTrait(u, trait)).sort((a, b) => Number(g.unit(a)!.exhausted) - Number(g.unit(b)!.exhausted) || g.power(g.unit(b)!) - g.power(g.unit(a)!))
          const pick = g.chooseOne(self.controller, `C-3PO: you may give a ${trait} unit +2/+2 for this phase`, ids, { optional: true, ai: mine[0] ?? 'none', source: self.def.id })
          if (pick) g.buff(pick, 2, 2, 'phase')
        }
      },
    },
  },
  {
    card: 'swu-HMW-159',
    name: 'General Grievous',
    subtitle: 'Scourge of Dathomir',
    text: "Bases can't be healed.\n[When Played:] Deal 4 damage to a base.",
    front: {
      basesCantHeal: true,
      whenPlayed: (g, self) => {
        const foe = baseOf(g.other(self.controller))
        const pick = g.chooseOne(self.controller, 'General Grievous: deal 4 damage to a base', [foe, baseOf(self.controller)], { ai: foe, source: self.def.id })
        if (pick) g.damage(pick, 4, self)
      },
    },
  },
  {
    card: 'swu-HMW-169',
    name: 'Crosshair',
    subtitle: "I've Changed",
    text: '[When this unit is dealt damage and survives:] Each player draws a card.\n[When an opponent draws 1 or more cards during the action phase:] Deal 2 damage to their base.',
    front: {
      whenDealtDamage: (g, self) => {
        if (!g.unit(self.id)) return
        g.draw(self.controller, 1)
        g.draw(g.other(self.controller), 1)
      },
      whenOpponentDraws: (g, self) => g.damage(baseOf(g.other(self.controller)), 2, self),
    },
  },
  {
    card: 'swu-HMW-171',
    name: 'Trap Field',
    text: '[Fortify]\n[When a non-leader ground unit enters play:] You may defeat this upgrade. If you do, deal 3 damage to that unit.',
    front: {
      triggersIf: { whenEnemyEnters: (g, self) => trapFits(g, self), whenFriendlyEnters: (g, self) => trapFits(g, self) },
      whenEnemyEnters: (g, self) => trapSpring(g, self, true),
      whenFriendlyEnters: (g, self) => trapSpring(g, self, false),
    },
  },
  // --- HMW batch 2 (2026-12-11): its other Rares and first Uncommons ---
  {
    card: 'swu-HMW-079',
    name: 'Radiant VII',
    subtitle: 'Negotiating for Naboo',
    text: '[When Played:] You may deal 3 damage to this unit. If you do, give a Shield token to it.',
    front: {
      // The AI: a Shield for 3 of its 7 HP only when an enemy space unit could defeat it as it is
      whenPlayed: (g, self) => {
        const unit = g.unit(self.id)
        if (!unit) return
        const left = g.hp(unit) - unit.damage
        const big = enemy(g, self, (u) => u.arena === 'space').some((id) => g.power(g.unit(id)!) >= left && g.power(g.unit(id)!) < left + 4)
        if (!g.may(self.controller, 'Radiant VII: deal 3 damage to it to give it a Shield token?', { yes: 'Deal 3, Shield', no: 'Skip', ai: big && left > 3, source: self.def.id })) return
        g.damage(self.id, 3, self)
        if (g.unit(self.id)) g.giveToken(self.id, 'Shield')
      },
    },
  },
  {
    card: 'swu-HMW-147',
    name: 'Beast Lair',
    text: '[Fortify]\nAttached base gains: "[When the action phase starts:] You discard a card from your hand. If you do, create a Beast token."',
    front: {
      actionStart: (g, self) => {
        const p = self.controller
        if (!g.player(p).hand.length) return
        const before = g.player(p).hand.length
        g.discardChosen(p, 1, 'Beast Lair: discard a card from your hand to create a Beast token', self.def.id)
        if (g.player(p).hand.length < before) g.createToken(p, 'Beast')
      },
    },
  },
  {
    card: 'swu-HMW-152',
    name: 'Babwa Venomor',
    subtitle: 'Burning Kashyyyk',
    text: '[Overwhelm]\n[When Played:] An opponent creates a Beast token.',
    front: { whenPlayed: (g, self) => void g.createToken(g.other(self.controller), 'Beast') },
  },
  {
    card: 'swu-HMW-154',
    name: "Dooku's Solar Sailer",
    subtitle: 'Droid Army Portent',
    text: '[When Played:] If you control a unit that costs 1 or less, each opponent discards a card from their hand.',
    front: {
      whenPlayed: (g, self) => {
        const foe = g.other(self.controller)
        if (!friendly(g, self, (u) => g.cost(u) <= 1).length || !g.player(foe).hand.length) return
        g.discardChosen(foe, 1, "Dooku's Solar Sailer: discard a card from your hand", self.def.id)
      },
    },
  },
  {
    card: 'swu-HMW-161',
    name: 'Raze to Ruin',
    text: 'Each player discards all but 3 cards from their hand.',
    front: {
      play: (g, self) => {
        for (const p of [self.controller, g.other(self.controller)]) {
          const extra = g.player(p).hand.length - 3
          if (extra > 0) g.discardChosen(p, extra, `Raze to Ruin: discard all but 3 cards from your hand (${extra})`, self.def.id)
        }
      },
    },
  },
  {
    card: 'swu-HMW-164',
    name: 'Chief Chirpa',
    subtitle: 'Defiant Elder',
    text: 'This unit gets +1/+0 for each other friendly [{Ewok}] unit.',
    front: {
      gives: (g, self, unit) => {
        if (unit.id !== self.id) return undefined
        const n = friendly(g, self, (u) => u.id !== self.id && g.hasTrait(u, 'Ewok')).length
        return n ? { power: n } : undefined
      },
    },
  },
  {
    card: 'swu-HMW-168',
    name: 'Ezra Bridger',
    subtitle: 'What Are You Afraid Of?',
    text: '[When you take the initiative:] You may deal 3 damage to your base. If you do, create a Beast token.',
    front: {
      // The AI: a 3/3 for 3 base damage while its base has 10 or more left
      whenYouTakeInitiative: (g, self) => {
        const p = self.controller
        const left = g.def(g.player(p).base).hp - g.player(p).base.damage
        if (!g.may(p, 'Ezra Bridger: deal 3 damage to your base to create a Beast token?', { yes: 'Deal 3, Beast', no: 'Skip', ai: left >= 10, source: self.def.id })) return
        g.damage(baseOf(p), 3, self)
        g.createToken(p, 'Beast')
      },
    },
  },
  {
    card: 'swu-HMW-182',
    name: 'Arena Nexu',
    subtitle: 'Starved for Prey',
    text: '[Grit]\n[On Attack:] You may deal 3 damage to a friendly [{Creature}] unit and ready this unit. Use this ability only once each round.',
    front: {
      // The AI: on itself while it survives it (Grit: +3/+0), else on another Creature that does
      onAttack: (g, self) => {
        if (g.used(self, 'nexu')) return
        const ids = friendly(g, self, (u) => g.hasTrait(u, 'Creature'))
        const lives = (id: string) => g.hp(g.unit(id)!) - g.unit(id)!.damage > 3
        const pick = g.chooseOne(self.controller, 'Arena Nexu: you may deal 3 damage to a friendly Creature unit and ready this unit', ids, {
          optional: true,
          ai: lives(self.id) ? self.id : (ids.find((id) => id !== self.id && lives(id)) ?? 'none'),
          source: self.def.id,
        })
        if (!pick) return
        g.use(self, 'nexu')
        g.damage(pick, 3, self)
        if (g.unit(self.id)) g.ready(self.id)
      },
    },
  },
  {
    card: 'swu-HMW-185',
    name: 'Ty Yorrick',
    subtitle: 'Monster Hunter',
    text: 'If a friendly ability would deal damage, you may have that ability deal that much damage plus 1 instead.\n[On Attack:] You may deal 1 damage to a [{Creature}] unit.',
    front: {
      // The +1: on enemy units and bases (the engine's abilityDamagePlus), never on its own
      abilityDamagePlus: true,
      onAttack: (g, self) => {
        const ids = all(g, (u) => g.hasTrait(u, 'Creature'))
        if (!ids.length) return
        const foes = enemy(g, self, (u) => g.hasTrait(u, 'Creature'))
        const pick = g.chooseOne(self.controller, 'Ty Yorrick: you may deal 1 damage to a Creature unit', ids, { optional: true, ai: bestHit(g, self, foes, 2) ?? foes[0] ?? 'none', source: self.def.id })
        if (pick) g.damage(pick, 1, self)
      },
    },
  },
  {
    card: 'swu-HMW-196',
    name: 'Qimir',
    subtitle: 'Everyone Has a Weakness',
    text: "[When Defeated:] You may discard the top card of your deck. If it's not [Villainy], give a Weakness token to an enemy unit.",
    front: {
      whenDefeated: (g, self) => {
        const p = self.controller
        const top = g.top(p, 1)[0]
        if (!top || !enemy(g, self).length) return
        if (!g.may(p, 'Qimir: discard the top card of your deck (not Villainy: a Weakness token on an enemy unit)?', { yes: 'Discard it', no: 'Skip', ai: true, source: self.def.id })) return
        g.mill(p, top.id)
        if (g.def(top).aspects.includes('Villainy')) return
        const ids = enemy(g, self)
        const pick = g.chooseOne(p, 'Qimir: give a Weakness token to an enemy unit', ids, { ai: bestHit(g, self, ids, 1) ?? mostThreat(g, ids) ?? 'harm', source: self.def.id })
        if (pick) g.giveToken(pick, 'Weakness')
      },
    },
  },
  {
    card: 'swu-HMW-197',
    name: 'Cid Scaleback',
    subtitle: "Can't Be Trusted",
    text: '[When Played:] An opponent chooses a unit they control. Give a Weakness token to it.',
    front: {
      whenPlayed: (g, self) => {
        const foe = g.other(self.controller)
        const ids = g.units((u) => g.controller(u) === foe).map((u) => u.id)
        if (!ids.length) return
        // Their AI: the unit -1/-1 hurts least, the most HP left
        const sturdy = [...ids].sort((a, b) => g.hp(g.unit(b)!) - g.unit(b)!.damage - (g.hp(g.unit(a)!) - g.unit(a)!.damage))[0]
        const pick = g.chooseOne(foe, 'Cid Scaleback: choose a unit you control to give a Weakness token to', ids, { ai: sturdy, source: self.def.id })
        if (pick) g.giveToken(pick, 'Weakness')
      },
    },
  },
  {
    card: 'swu-HMW-200',
    name: 'Rish Loo',
    subtitle: 'Traitorous Minister',
    text: '[Hidden]\n[When Played:] Take control of an enemy non-leader unit with a Weakness token on it. At the start of the next regroup phase, its owner takes control of it.',
    front: {
      whenPlayed: (g, self) => {
        const ids = enemy(g, self, (u) => !g.isLeader(u) && u.upgrades.some((x) => g.def(x).name === 'Weakness'))
        if (!ids.length) return
        const pick = g.chooseOne(self.controller, 'Rish Loo: take control of an enemy unit with a Weakness token until the regroup phase', ids, { ai: mostThreat(g, ids) ?? ids[0], source: self.def.id })
        if (pick) g.takeControl(pick, self.controller, true)
      },
    },
  },
  {
    card: 'swu-HMW-212',
    name: 'The Chieftain',
    subtitle: 'Here Since the Oceans Dried',
    text: 'This unit gains [Raid 1] for each other friendly [{Tusken}] unit.\nWhile a friendly [{Tusken}] unit is defending, it gets +1/+0 for each [Raid] it has.',
    front: {
      gives: (g, self, unit) => {
        if (g.controller(unit) !== self.controller || !g.hasTrait(unit, 'Tusken')) return undefined
        const others = friendly(g, self, (u) => u.id !== self.id && g.hasTrait(u, 'Tusken')).length
        // Its Raid: printed, and the Chieftain's own for each other Tusken (read without keywords(),
        // which asks this again)
        const raid = (g.def(unit).keywords.raid ?? 0) + (unit.id === self.id ? others : 0)
        const grant: Grant = {}
        if (unit.id === self.id && others) grant.keywords = { raid: others }
        if (g.state.attack?.target === unit.id && raid) grant.power = raid
        return grant.keywords || grant.power ? grant : undefined
      },
    },
  },
  {
    card: 'swu-HMW-214',
    name: 'Phee Genoa',
    subtitle: 'Liberator of Ancient Wonders',
    text: "[Hidden]\n[When an enemy leader deploys:] Its controller may pay [2]. If they don't, exhaust that leader.",
    front: {
      triggersIf: { whenEnemyEnters: (g, self) => !!self.other && !!g.unit(self.other) && g.isLeader(g.unit(self.other)!) },
      whenEnemyEnters: (g, self) => {
        const leader = self.other ? g.unit(self.other) : undefined
        if (!leader || leader.exhausted) return
        const foe = g.controller(leader)
        // Their AI pays to keep a leader that can still attack this phase ready
        const pays = g.canPay(foe, 2) && g.may(foe, `Phee Genoa: pay 2 to keep ${g.name(leader.id)} ready?`, { yes: 'Pay 2', no: 'Exhaust it', ai: true, source: self.def.id })
        if (pays && g.pay(foe, 2)) return
        g.exhaust(leader.id)
      },
    },
  },
  {
    card: 'swu-HMW-223',
    name: 'Therm Scissorpunch',
    subtitle: 'Boastful Gambler',
    text: "[When the action phase starts:] Reveal the top card of your deck and an opponent's deck. For each card that cost 3 or more revealed this way, this unit gets -2/-2 for this phase.",
    front: {
      actionStart: (g, self) => {
        if (!g.unit(self.id)) return
        let big = 0
        for (const p of [self.controller, g.other(self.controller)]) {
          const top = g.top(p, 1)[0]
          if (!top) continue
          g.log(`${g.player(p).name} reveals ${g.def(top).name} (Therm Scissorpunch)`, self.controller)
          if (g.def(top).cost >= 3) big++
        }
        if (big) g.buff(self.id, -2 * big, -2 * big, 'phase')
      },
    },
  },
  {
    card: 'swu-HMW-225',
    name: 'Boba Fett',
    subtitle: 'Family Found',
    text: '[Ambush]\n[When a friendly unit with [Ambush] enters plays:] Give it [Raid 1] and [Saboteur] for this phase.',
    front: {
      triggersIf: { whenFriendlyEnters: (g, self) => !!self.other && !!g.unit(self.other) && !!g.keywords(g.unit(self.other)!).ambush },
      whenFriendlyEnters: (g, self) => {
        if (self.other && g.unit(self.other)) g.grant(self.other, { raid: 1, saboteur: true }, 'phase', self.def.id)
      },
      // Himself, with Ambush, as he enters play
      whenPlayed: (g, self) => {
        if (g.unit(self.id)) g.grant(self.id, { raid: 1, saboteur: true }, 'phase', self.def.id)
      },
    },
  },
  {
    card: 'swu-HMW-248',
    name: 'Defoliator Tank',
    text: "[Overwhelm]\n[On Attack:] If the defending unit isn't a [{Droid}] or [{Vehicle}], you may pay [2]. If you do, give 2 Weakness tokens to it.",
    front: {
      onAttack: (g, self) => {
        const target = self.attack?.target && self.attack.target !== 'base' ? g.unit(self.attack.target) : undefined
        if (!target || g.hasTrait(target, 'Droid') || g.hasTrait(target, 'Vehicle') || !g.canPay(self.controller, 2)) return
        if (!g.may(self.controller, `Defoliator Tank: pay 2 to give 2 Weakness tokens to ${g.name(target.id)}?`, { yes: 'Pay 2', no: 'Skip', ai: true, source: self.def.id })) return
        if (!g.pay(self.controller, 2)) return
        g.giveToken(target.id, 'Weakness', 2)
      },
    },
  },
  {
    card: 'swu-HMW-260',
    name: 'Queen Amidala',
    subtitle: 'Retaking Theed',
    text: 'If you control an upgraded base, this unit costs [2] less to play.\n[Restore 2]',
    front: { costsLessSelf: (g, p) => ((g.player(p).base.upgrades?.length ?? 0) > 0 ? 2 : 0) },
  },
  {
    card: 'swu-HMW-265',
    name: "Twi'lek Kalikori",
    text: "[When Played:] If attached unit is a [{Twi'lek}], search the top 8 cards of your deck for any number of [{Twi'lek}] units with a combined costs 5 or less and play each of them for free.",
    front: {
      whenPlayed: (g, self) => {
        const host = self.attachedTo ? g.unit(self.attachedTo) : undefined
        if (!host || !g.hasTrait(host, "Twi'lek")) return
        const p = self.controller
        const top = g.top(p, 8)
        const fits = top.filter((c) => g.def(c).type === 'unit' && g.def(c).traits.includes("Twi'lek") && g.def(c).cost <= 5).map((c) => c.id)
        let best: string[] = []
        let bestCost = -1
        for (let mask = 0; mask < 1 << fits.length; mask++) {
          const set = fits.filter((_, i) => mask & (1 << i))
          const cost = set.reduce((s, id) => s + g.def(g.card(id)!).cost, 0)
          if (cost <= 5 && (cost > bestCost || (cost === bestCost && set.length > best.length))) {
            best = set
            bestCost = cost
          }
        }
        let picks = g.choose(p, "Twi'lek Kalikori: Twi'lek units with combined cost 5 or less to play for free", fits, { min: 0, max: fits.length, ai: `ids:${best.join(',')}`, source: self.def.id, seen: top.map((c) => c.id) })
        while (picks.reduce((s, id) => s + g.def(g.card(id)!).cost, 0) > 5) picks = picks.slice(0, -1)
        for (const id of picks) g.playCard(p, id, { free: true })
        g.shuffleToBottom(p, top.filter((c) => !picks.includes(c.id) && g.player(p).deck.some((d) => d.id === c.id)).map((c) => c.id))
      },
    },
  },
  // --- HMW batch 3 (2026-12-11): Uncommons ---
  {
    card: 'swu-HMW-083',
    name: 'Batcher',
    subtitle: 'Loyal Hound',
    text: '[Restore 1]\nThis unit gets +1/+0 while defending.',
    front: { gives: (g, self, unit) => (unit.id === self.id && g.state.attack?.target === self.id ? { power: 1 } : undefined) },
  },
  {
    card: 'swu-HMW-088',
    name: 'Numa',
    subtitle: 'Still Fighting',
    text: '[Restore 1]\nIf this unit would be dealt damage, prevent 1 of that damage',
    front: { reducesDamage: 1 },
  },
  {
    card: 'swu-HMW-095',
    name: 'Carbonite Chamber',
    text: "[Fortify]\n[Action [defeat this upgrade]:] Choose a non-[{Vehicle}] unit. It doesn't ready during the next regroup phase.",
    front: {
      actions: [
        {
          label: "defeat it: a non-Vehicle unit doesn't ready during the next regroup phase",
          // The AI: on an exhausted enemy unit worth keeping down
          can: (g, self) => enemy(g, self, (u) => u.exhausted && !g.hasTrait(u, 'Vehicle') && threat(g, u.id) >= 4).length > 0,
          run: (g, self) => {
            const ids = all(g, (u) => !g.hasTrait(u, 'Vehicle'))
            const best = mostThreat(g, enemy(g, self, (u) => u.exhausted && !g.hasTrait(u, 'Vehicle')))
            const pick = g.chooseOne(self.controller, "Carbonite Chamber: a non-Vehicle unit doesn't ready during the next regroup phase", ids, { ai: best ?? 'harm', firm: true, source: self.def.id })
            if (!pick) return
            g.defeatUpgrade(self.id)
            g.hold(pick)
          },
        },
      ],
    },
  },
  {
    card: 'swu-HMW-098',
    name: 'Resonate',
    text: 'If a friendly non-leader unit shares a [{Trait}] with a friendly leader, heal 4 damage from a unit or base.',
    front: {
      play: (g, self) => {
        const p = self.controller
        const leaderTraits = g.def(g.player(p).leader).traits
        if (!friendly(g, self, (u) => !g.isLeader(u) && g.def(u).traits.some((t) => leaderTraits.includes(t))).length) return
        const ids = [...all(g, (u) => u.damage > 0), ...[baseOf(p), baseOf(g.other(p))].filter((b) => g.player(b === 'base0' ? 0 : 1).base.damage > 0)]
        if (!ids.length) return
        const mine = friendly(g, self, (u) => u.damage > 0).sort((a, b) => g.unit(b)!.damage - g.unit(a)!.damage)[0]
        const pick = g.chooseOne(p, 'Resonate: heal 4 damage from a unit or base', ids, { ai: mine && g.unit(mine)!.damage >= 3 ? mine : g.player(p).base.damage ? baseOf(p) : (mine ?? ids[0]), source: self.def.id })
        if (pick) g.heal(pick, 4, self)
      },
    },
  },
  {
    card: 'swu-HMW-105',
    name: 'Nute Gunray',
    subtitle: 'Perfectly Legal',
    text: '[When Played:] Each friendly unit deals 1 damage to a different enemy unit.',
    front: {
      whenPlayed: (g, self) => {
        const count = friendly(g, self).length
        const hit: string[] = []
        for (let i = 0; i < count; i++) {
          const ids = enemy(g, self, (u) => !hit.includes(u.id))
          if (!ids.length) break
          const pick = g.chooseOne(self.controller, `Nute Gunray: a friendly unit deals 1 damage to a different enemy unit (${i + 1} of ${count})`, ids, { ai: bestHit(g, self, ids, 1) ?? ids[0], firm: true, source: self.def.id })
          if (!pick) break
          hit.push(pick)
          g.damage(pick, 1, self)
        }
      },
    },
  },
  {
    card: 'swu-HMW-107',
    name: 'Stormtrooper Patrol',
    text: '[Sentinel]\nWhile you control another unit that costs 3 or more, this unit gets +2/+0.',
    front: { gives: (g, self, unit) => (unit.id === self.id && friendly(g, self, (u) => u.id !== self.id && g.cost(u) >= 3).length ? { power: 2 } : undefined) },
  },
  {
    card: 'swu-HMW-112',
    name: 'Military Academy',
    text: '[Fortify]\nAttached base gains: "Friendly units gain [Overwhelm]. (When attacking an enemy unit, deal excess damage to the opponent\'s base.)"',
    front: { gives: (g, self, unit) => (g.controller(unit) === self.controller ? { keywords: { overwhelm: true } } : undefined) },
  },
  {
    card: 'swu-HMW-125',
    name: 'The Marauder',
    subtitle: 'A New Home',
    text: 'While playing this unit, you may choose any number of friendly units. Deal 1 damage to each of them. For each unit chosen this way, this unit costs [1] less.',
    front: {
      // The friendly units that survive 1 damage: each 1 less, and 1 damage to each as it enters
      // play (the player doesn't choose them one by one)
      costsLessSelf: (g, p) => marauderUnits(g, p).length,
      whenPlayed: (g, self) => {
        g.together(() => {
          for (const id of marauderUnits(g, self.controller).filter((id) => id !== self.id)) g.damage(id, 1, self)
        })
      },
    },
  },
  {
    card: 'swu-HMW-141',
    name: 'Rex',
    subtitle: 'Outserved His Purpose',
    text: 'Friendly units with no abilities get +1/+1.',
    front: {
      gives: (g, self, unit) => {
        const d = g.def(unit)
        const plain = !(d.text ?? '').trim() && !Object.values(d.keywords ?? {}).some(Boolean) && !unit.leader
        return g.controller(unit) === self.controller && plain ? { power: 1, hp: 1 } : undefined
      },
    },
  },
  {
    card: 'swu-HMW-148',
    name: 'Local Support',
    text: '[When Played:] Reveal the top card of your deck. If it shares a [{Trait}] with a friendly unit, draw it.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const top = g.top(p, 1)[0]
        if (!top) return
        g.reveal(p, [top.id], self)
        const traits = g.def(top).traits
        if (friendly(g, self, (u) => g.def(u).traits.some((t) => traits.includes(t))).length) g.draw(p, 1)
      },
    },
  },
  {
    card: 'swu-HMW-149',
    name: 'Log Trap',
    text: "Attack with a friendly unit. Then attack with it again, even if it's exhausted. It can't attack bases for the second attack.",
    front: {
      play: (g, self) => {
        const ids = friendly(g, self, (u) => g.canAttack(u.id))
        if (!ids.length) return
        const strongest = [...ids].sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))[0]
        const pick = g.chooseOne(self.controller, 'Log Trap: attack with a friendly unit, then again (not a base)', ids, { ai: strongest, source: self.def.id })
        if (!pick) return
        g.attackWith(pick)
        if (g.unit(pick) && enemy(g, self).length) g.attackWith(pick, { exhausted: true, noBases: true })
      },
    },
  },
  {
    card: 'swu-HMW-156',
    name: 'Arena Acklay',
    subtitle: 'Screaming Predator',
    text: '[When this unit is dealt damage and survives:] Deal 2 damage to each enemy base.',
    front: {
      whenDealtDamage: (g, self) => {
        if (g.unit(self.id)) g.damage(baseOf(g.other(self.controller)), 2, self)
      },
    },
  },
  {
    card: 'swu-HMW-158',
    name: 'Battle-Scarred Destroyer',
    text: '[When Played:] Deal 4 damage to a friendly unit.',
    front: {
      // The AI: itself (8 HP), unless another unit wants the damage or shrugs it off with a Shield
      whenPlayed: (g, self) => {
        const ids = friendly(g, self)
        if (!ids.length) return
        const shielded = ids.find((id) => id !== self.id && g.unit(id)!.upgrades.some((x) => g.def(x).name === 'Shield'))
        const pick = g.chooseOne(self.controller, 'Battle-Scarred Destroyer: deal 4 damage to a friendly unit', ids, { ai: shielded ?? self.id, firm: true, source: self.def.id })
        if (pick) g.damage(pick, 4, self)
      },
    },
  },
  {
    card: 'swu-HMW-160',
    name: 'Noxious Refinery',
    text: '[Fortify]\nAttached base gains: "[When the regroup phase starts:] Reveal the top card of your deck. If it\'s [Aggression], deal 1 damage to an enemy unit."',
    front: {
      regroupStart: (g, self) => {
        const p = self.controller
        const top = g.top(p, 1)[0]
        if (!top) return
        g.reveal(p, [top.id], self)
        const ids = enemy(g, self)
        if (!g.def(top).aspects.includes('Aggression') || !ids.length) return
        const pick = g.chooseOne(p, 'Noxious Refinery: deal 1 damage to an enemy unit', ids, { ai: bestHit(g, self, ids, 1) ?? ids[0], firm: true, source: self.def.id })
        if (pick) g.damage(pick, 1, self)
      },
    },
  },
  {
    card: 'swu-HMW-162',
    name: 'Teebo',
    subtitle: 'Striped Hunter',
    text: '[Hidden]\nOther friendly [{Ewok}] units gain [Hidden].',
    front: { gives: (g, self, unit) => (unit.id !== self.id && g.controller(unit) === self.controller && g.hasTrait(unit, 'Ewok') ? { keywords: { hidden: true } } : undefined) },
  },
  {
    card: 'swu-HMW-170',
    name: 'Han Solo',
    subtitle: "My Team's Ready",
    text: '[Action [Arrow]:] Ready another unit.',
    front: {
      actions: [
        {
          label: 'Ready another unit',
          exhaust: true,
          // The AI: a stronger exhausted friendly unit that can still attack
          can: (g, self) => friendly(g, self, (u) => u.id !== self.id && u.exhausted && g.power(u) > g.power(g.unit(self.id)!)).length > 0,
          run: (g, self) => {
            const ids = all(g, (u) => u.id !== self.id && u.exhausted)
            const best = friendly(g, self, (u) => u.id !== self.id && u.exhausted).sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))[0]
            const pick = g.chooseOne(self.controller, 'Han Solo: ready another unit', ids, { ai: best ?? 'help', firm: true, source: self.def.id })
            if (pick) g.ready(pick)
          },
        },
      ],
    },
  },
  {
    card: 'swu-HMW-180',
    name: 'Stormchaser',
    text: "[When Played:] You may reveal a [{Disaster}] card from your hand. If you do or if there's a [{Disaster}] card in your discard pile, draw a card.",
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const disaster = (c: { id: string; def: string }) => g.def(c).traits.includes('Disaster')
        if (g.player(p).discard.some(disaster)) return void g.draw(p, 1)
        const inHand = g.player(p).hand.filter(disaster).map((c) => c.id)
        if (!inHand.length) return
        const pick = g.chooseOne(p, 'Stormchaser: you may reveal a Disaster card from your hand to draw a card', inHand, { optional: true, ai: inHand[0], source: self.def.id })
        if (!pick) return
        g.reveal(p, [pick], self)
        g.draw(p, 1)
      },
    },
  },
  {
    card: 'swu-HMW-109',
    name: 'Tireless Magnaguard',
    text: '[When Defeated:] If this unit had 5 or more power, for this phase you may play this unit from your discard pile for free and give 2 Weakness tokens to it.',
    front: {
      // Its power as it left play: printed, with its upgrades' (a Weakness token -1)
      whenDefeated: (g, self) => {
        const power = (self.def.power ?? 0) + (self.defeatedWith ?? []).reduce((sum, id) => sum + (g.state.defs[id]?.power ?? 0), 0)
        if (power < 5 || !g.player(self.controller).discard.some((c) => c.id === self.id)) return
        g.freeFromDiscardThisPhase(self.controller, [self.id], 2)
        g.log('Tireless Magnaguard may be played from the discard pile for free this phase, with 2 Weakness tokens', self.controller)
      },
    },
  },
  {
    card: 'swu-HMW-122',
    name: 'Boga',
    subtitle: 'Loyal Varactyl',
    text: '[When Played/When Defeated:] Choose a non-[{Vehicle}] unit in your discard pile not named Boga. For this phase, you may play that unit from your discard pile. It costs [1] less.',
    front: { whenPlayed: (g, self) => bogaChoice(g, self), whenDefeated: (g, self) => bogaChoice(g, self) },
  },
  // --- HMW batch 4 (2026-12-11): the last Uncommons and the first Commons ---
  {
    card: 'swu-HMW-080',
    name: 'Fambaa Shield Team',
    text: '[When Played:] Give a Shield token to each friendly ground unit without a Shield token on it.',
    front: {
      whenPlayed: (g, self) => {
        for (const id of friendly(g, self, (u) => u.arena === 'ground' && !u.upgrades.some((x) => g.def(x).name === 'Shield'))) g.giveToken(id, 'Shield')
      },
    },
  },
  {
    card: 'swu-HMW-084',
    name: 'Gunga City Guard',
    text: '[Restore 1]\nWhile you control another [{Gungan}] unit or [{Naboo}] base, this unit gains [Shielded].',
    front: {
      gives: (g, self, unit) => {
        if (unit.id !== self.id) return undefined
        const ok = friendly(g, self, (u) => u.id !== self.id && g.hasTrait(u, 'Gungan')).length > 0 || g.def(g.player(self.controller).base).traits.includes('Naboo')
        return ok ? { keywords: { shielded: true } } : undefined
      },
    },
  },
  {
    card: 'swu-HMW-085',
    name: 'Remote Scout',
    text: '[When Played:] Search the top 8 cards of your deck for an upgrade, reveal it, and draw it.',
    front: { whenPlayed: (g, self) => void searchDeck(g, self, 8, (d) => d.type === 'upgrade', 'an upgrade') },
  },
  {
    card: 'swu-HMW-086',
    name: 'N-1 Patroller',
    text: '[When Played:] You may defeat a non-leader unit with 1 or less remaining HP.',
    front: {
      whenPlayed: (g, self) => {
        const ids = all(g, (u) => !g.isLeader(u) && g.hp(u) - u.damage <= 1 && u.id !== self.id)
        if (!ids.length) return
        const foes = enemy(g, self, (u) => !g.isLeader(u) && g.hp(u) - u.damage <= 1)
        const pick = g.chooseOne(self.controller, 'N-1 Patroller: you may defeat a non-leader unit with 1 or less remaining HP', ids, { optional: true, ai: mostThreat(g, foes) ?? 'none', source: self.def.id })
        if (pick) g.defeat(pick, self)
      },
    },
  },
  {
    card: 'swu-HMW-087',
    name: 'Venomous Wyyyshokk',
    text: '[When Defeated:] You may give a Weakness token to a damaged unit.',
    front: {
      whenDefeated: (g, self) => {
        const ids = all(g, (u) => u.damage > 0)
        if (!ids.length) return
        const foes = enemy(g, self, (u) => u.damage > 0)
        const pick = g.chooseOne(self.controller, 'Venomous Wyyyshokk: you may give a Weakness token to a damaged unit', ids, { optional: true, ai: bestHit(g, self, foes, 1) ?? mostThreat(g, foes) ?? 'none', source: self.def.id })
        if (pick) g.giveToken(pick, 'Weakness')
      },
    },
  },
  {
    card: 'swu-HMW-189',
    name: 'Neebray Manta',
    text: '[When Played:] Draw 3 cards.',
    front: { whenPlayed: (g, self) => g.draw(self.controller, 3) },
  },
  {
    card: 'swu-HMW-192',
    name: 'Volley Fire',
    text: 'A friendly unit deals damage equal to its [Raid] to an enemy unit.',
    front: {
      play: (g, self) => {
        const shooters = friendly(g, self, (u) => (g.keywords(u).raid ?? 0) > 0)
        const targets = enemy(g, self)
        if (!shooters.length || !targets.length) return
        const best = [...shooters].sort((a, b) => (g.keywords(g.unit(b)!).raid ?? 0) - (g.keywords(g.unit(a)!).raid ?? 0))[0]
        const shooter = g.chooseOne(self.controller, 'Volley Fire: a friendly unit deals damage equal to its Raid', shooters, { ai: best, firm: true, source: self.def.id })
        if (!shooter) return
        const amount = g.keywords(g.unit(shooter)!).raid ?? 0
        const pick = g.chooseOne(self.controller, `Volley Fire: deal ${amount} damage to an enemy unit`, targets, { ai: bestHit(g, self, targets, amount) ?? 'harm', firm: true, source: self.def.id })
        if (pick) g.damage(pick, amount, self)
      },
    },
  },
  {
    card: 'swu-HMW-205',
    name: 'Intelligence Agency',
    text: "[Fortify]\nAttached base gains: \"You may look at the top card of your deck at any time.\"\n[When Played:] Look at an opponent's hand. You may discard a card from it. If you do, they draw a card.",
    front: { seesTopCard: true, whenPlayed: (g, self) => stripHand(g, self, 'Intelligence Agency') },
  },
  {
    card: 'swu-HMW-216',
    name: 'Insurgent Camp',
    text: '[Fortify]\n[When you play a unit with 3 or less power:] You may defeat this upgrade. If you do, ready that unit.',
    front: {
      triggersIf: { whenYouPlay: (g, self) => self.otherDef?.type === 'unit' && !!self.other && !!g.unit(self.other) && g.power(g.unit(self.other)!) <= 3 },
      // The AI: on a unit that can attack something worth it as it readies (power 3)
      whenYouPlay: (g, self) => {
        const unit = self.other ? g.unit(self.other) : undefined
        if (!unit || !g.upgrades().some((u) => u.id === self.id)) return
        if (!g.may(self.controller, `Insurgent Camp: defeat it to ready ${g.name(unit.id)}?`, { yes: 'Ready it', no: 'Keep it', ai: g.power(unit) >= 3, source: self.def.id })) return
        g.defeatUpgrade(self.id)
        g.ready(unit.id)
      },
    },
  },
  {
    card: 'swu-HMW-217',
    name: "Don't Touch Anything",
    text: 'Deal 3 damage to a random enemy unit.',
    front: {
      play: (g, self) => {
        const pick = g.randomOf(enemy(g, self))
        if (pick) g.damage(pick, 3, self)
      },
    },
  },
  {
    card: 'swu-HMW-221',
    name: 'Teeka',
    subtitle: "You're in Luck",
    text: '[When Played:] Choose one:\n• Give a unit [Sentinel] for this phase.\n• A unit loses [Sentinel] for this phase.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const blockers = enemy(g, self, (u) => !!g.keywords(u).sentinel)
        const choice = g.option(p, 'Teeka: choose one', ['Give a unit Sentinel for this phase', 'A unit loses Sentinel for this phase'], { ai: blockers.length ? 1 : 0, source: self.def.id })
        if (choice === 1) {
          const ids = all(g, (u) => !!g.keywords(u).sentinel)
          const pick = ids.length ? g.chooseOne(p, 'Teeka: a unit loses Sentinel for this phase', ids, { ai: mostThreat(g, blockers) ?? ids[0], source: self.def.id }) : undefined
          if (pick) g.strip(pick, ['sentinel'], 'phase')
          return
        }
        const ids = all(g)
        const mine = friendly(g, self).sort((a, b) => g.hp(g.unit(b)!) - g.unit(b)!.damage - (g.hp(g.unit(a)!) - g.unit(a)!.damage))[0]
        const pick = g.chooseOne(p, 'Teeka: give a unit Sentinel for this phase', ids, { ai: mine ?? 'help', source: self.def.id })
        if (pick) g.grant(pick, { sentinel: true }, 'phase', self.def.id)
      },
    },
  },
  {
    card: 'swu-HMW-233',
    name: 'Awakened Exogorth',
    text: '[Hidden]\nWhile this unit is attacking, the defending unit gets -3/-0.',
    front: { gives: (g, self, unit) => (g.state.attack?.attacker === self.id && g.state.attack.target === unit.id ? { power: -3 } : undefined) },
  },
  {
    card: 'swu-HMW-241',
    name: 'Howl',
    text: "Create a Beast token.\nYou may return a non-leader unit to its owner's hand.",
    front: {
      play: (g, self) => {
        g.createToken(self.controller, 'Beast')
        const ids = all(g, (u) => !g.isLeader(u) && !g.def(u).token)
        if (!ids.length) return
        const foes = enemy(g, self, (u) => !g.isLeader(u) && !g.def(u).token)
        const pick = g.chooseOne(self.controller, "Howl: you may return a non-leader unit to its owner's hand", ids, { optional: true, ai: mostThreat(g, foes) ?? 'none', source: self.def.id })
        if (pick) g.returnToHand(pick)
      },
    },
  },
  {
    card: 'swu-HMW-243',
    name: 'Sun Fac',
    subtitle: "Poggle's Second",
    text: '[When Played:] Give a unit [Grit] for this phase.',
    front: {
      whenPlayed: (g, self) => {
        const ids = all(g)
        const mine = friendly(g, self, (u) => u.damage > 0 && !u.exhausted).sort((a, b) => g.unit(b)!.damage - g.unit(a)!.damage)[0]
        const pick = g.chooseOne(self.controller, 'Sun Fac: give a unit Grit for this phase', ids, { ai: mine ?? self.id, source: self.def.id })
        if (pick) g.grant(pick, { grit: true }, 'phase', self.def.id)
      },
    },
  },
  {
    card: 'swu-HMW-251',
    name: 'Blockade Ship',
    text: '[Sentinel]\nEnemy ground units get -1/-0 while attacking.',
    front: {
      gives: (g, self, unit) => (g.controller(unit) !== self.controller && unit.arena === 'ground' && g.state.attack?.attacker === unit.id ? { power: -1 } : undefined),
    },
  },
  {
    card: 'swu-HMW-263',
    name: 'Wrecker',
    subtitle: 'Wrecking the Empire',
    text: '[When Played:] Each player chooses a unit they control. Deal 3 damage to each chosen unit.',
    front: {
      whenPlayed: (g, self) => {
        const picks: string[] = []
        for (const p of [self.controller, g.other(self.controller)]) {
          const ids = g.units((u) => g.controller(u) === p).map((u) => u.id)
          if (!ids.length) continue
          // Each AI: the unit 3 damage hurts least (a Shield first, then the most HP left)
          const shield = ids.find((id) => g.unit(id)!.upgrades.some((x) => g.def(x).name === 'Shield'))
          const sturdy = [...ids].sort((a, b) => g.hp(g.unit(b)!) - g.unit(b)!.damage - (g.hp(g.unit(a)!) - g.unit(a)!.damage))[0]
          const pick = g.chooseOne(p, 'Wrecker: choose a unit you control; 3 damage to it', ids, { ai: shield ?? sturdy, firm: true, source: self.def.id })
          if (pick) picks.push(pick)
        }
        g.together(() => {
          for (const id of picks) g.damage(id, 3, self)
        })
      },
    },
  },
  {
    card: 'swu-HMW-270',
    name: 'Wild Space Wanderer',
    text: '[When Played:] You may defeat an upgrade on a base.',
    front: {
      whenPlayed: (g, self) => {
        const foe = g.other(self.controller)
        const ids = [0, 1].flatMap((p) => (g.player(p as PlayerId).base.upgrades ?? []).map((u) => u.id))
        if (!ids.length) return
        const theirs = (g.player(foe).base.upgrades ?? []).map((u) => u.id)
        const pick = g.chooseOne(self.controller, 'Wild Space Wanderer: you may defeat an upgrade on a base', ids, { optional: true, ai: theirs[0] ?? 'none', source: self.def.id })
        if (pick) g.defeatUpgrade(pick)
      },
    },
  },
  // --- HMW batch 5 (2026-12-11): Commons ---
  {
    card: 'swu-HMW-090',
    name: 'Opee Sea Killer',
    text: 'While you control a [{Naboo}] base, this unit gains [Grit].',
    front: { gives: (g, self, unit) => (unit.id === self.id && g.def(g.player(self.controller).base).traits.includes('Naboo') ? { keywords: { grit: true } } : undefined) },
  },
  {
    card: 'swu-HMW-091',
    name: 'Pelta Relief Frigate',
    text: '[When Played:] Heal 2 damage from a friendly base and 2 damage from a friendly unit.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        g.heal(baseOf(p), 2, self)
        const ids = friendly(g, self, (u) => u.damage > 0)
        if (!ids.length) return
        const most = [...ids].sort((a, b) => g.unit(b)!.damage - g.unit(a)!.damage)[0]
        const pick = g.chooseOne(p, 'Pelta Relief Frigate: heal 2 damage from a friendly unit', ids, { ai: most, firm: true, source: self.def.id })
        if (pick) g.heal(pick, 2, self)
      },
    },
  },
  {
    card: 'swu-HMW-092',
    name: 'Starlit Purrgil',
    text: '[Restore 2]\n[When Played:] You may exhaust a unit.',
    front: {
      whenPlayed: (g, self) => {
        const ready = enemy(g, self, (u) => !u.exhausted)
        if (!all(g).length) return
        const pick = g.chooseOne(self.controller, 'Starlit Purrgil: you may exhaust a unit', all(g), { optional: true, ai: mostThreat(g, ready) ?? 'none', source: self.def.id })
        if (pick) g.exhaust(pick)
      },
    },
  },
  {
    card: 'swu-HMW-097',
    name: 'Dire Prowess',
    text: '[When Played:] You may give a Weakness token to a unit.',
    front: {
      whenPlayed: (g, self) => {
        const ids = all(g)
        const foes = enemy(g, self)
        if (!ids.length) return
        const pick = g.chooseOne(self.controller, 'Dire Prowess: you may give a Weakness token to a unit', ids, { optional: true, ai: bestHit(g, self, foes, 1) ?? mostThreat(g, foes) ?? 'none', source: self.def.id })
        if (pick) g.giveToken(pick, 'Weakness')
      },
    },
  },
  {
    card: 'swu-HMW-100',
    name: 'Torrent',
    text: 'Give a Weakness token to a unit. If you control a [{Naboo}] base, give 2 Weakness tokens to that unit instead.',
    front: {
      play: (g, self) => {
        const n = g.def(g.player(self.controller).base).traits.includes('Naboo') ? 2 : 1
        const ids = all(g)
        const foes = enemy(g, self)
        if (!ids.length) return
        const pick = g.chooseOne(self.controller, `Torrent: give ${n === 2 ? '2 Weakness tokens' : 'a Weakness token'} to a unit`, ids, { ai: bestHit(g, self, foes, n) ?? mostThreat(g, foes) ?? 'harm', firm: true, source: self.def.id })
        if (pick) g.giveToken(pick, 'Weakness', n)
      },
    },
  },
  {
    card: 'swu-HMW-101',
    name: 'Trust Yourself',
    text: 'Give a Shield token to a unit.\nSearch the top 3 cards of your deck for a card and draw it.',
    front: {
      play: (g, self) => {
        const ids = all(g)
        if (ids.length) {
          const best = [...friendly(g, self)].sort((a, b) => threat(g, b) - threat(g, a))[0]
          const pick = g.chooseOne(self.controller, 'Trust Yourself: give a Shield token to a unit', ids, { ai: best ?? 'help', firm: true, source: self.def.id })
          if (pick) g.giveToken(pick, 'Shield')
        }
        searchDeck(g, self, 3, () => true, 'a card')
      },
    },
  },
  {
    card: 'swu-HMW-102',
    name: "Dragon's Might",
    text: 'Defeat a non-leader unit with 4 or less power.',
    front: {
      play: (g, self) => {
        const ids = all(g, (u) => !g.isLeader(u) && g.power(u) <= 4)
        if (!ids.length) return
        const foes = enemy(g, self, (u) => !g.isLeader(u) && g.power(u) <= 4)
        const pick = g.chooseOne(self.controller, "Dragon's Might: defeat a non-leader unit with 4 or less power", ids, { ai: mostThreat(g, foes) ?? 'harm', firm: true, source: self.def.id })
        if (pick) g.defeat(pick, self)
      },
    },
  },
  {
    card: 'swu-HMW-103',
    name: 'Disposable B1',
    text: '[When Played:] If another friendly unit entered play this phase, draw a card.',
    front: {
      whenPlayed: (g, self) => {
        if (g.units((u) => g.controller(u) === self.controller && u.id !== self.id && g.enteredThisPhase(u)).length) g.draw(self.controller, 1)
      },
    },
  },
  {
    card: 'swu-HMW-111',
    name: 'Invasion Lander',
    text: '[When Played:] Give each other friendly unit +2/+2 for this phase.',
    front: {
      whenPlayed: (g, self) => {
        for (const id of friendly(g, self, (u) => u.id !== self.id)) g.buff(id, 2, 2, 'phase')
      },
    },
  },
  {
    card: 'swu-HMW-131',
    name: 'Soaring Can-Cell',
    text: '[Raid 1]\nWhile you control a [{Kashyyyk}] base, this unit gains [Ambush].',
    front: { gives: (g, self, unit) => (unit.id === self.id && g.def(g.player(self.controller).base).traits.includes('Kashyyyk') ? { keywords: { ambush: true } } : undefined) },
  },
  {
    card: 'swu-HMW-133',
    name: 'Wroshyr Rebel',
    text: 'This unit gets +1/+0 for every 2 resources you control.',
    front: {
      gives: (g, self, unit) => {
        const n = unit.id === self.id ? Math.floor(g.player(self.controller).resources.length / 2) : 0
        return n ? { power: n } : undefined
      },
    },
  },
  {
    card: 'swu-HMW-137',
    name: 'V-19 Skirmisher',
    text: 'While you control 3 or more units, this unit gains [Sentinel].',
    front: { gives: (g, self, unit) => (unit.id === self.id && friendly(g, self).length >= 3 ? { keywords: { sentinel: true } } : undefined) },
  },
  // --- HMW batch 6 (2026-12-11): Commons ---
  {
    card: 'swu-HMW-142',
    name: 'Wookiee Rangers',
    text: 'While you control another [{Wookiee}] unit or a [{Kashyyyk}] base, this unit gains [Sentinel].',
    front: {
      gives: (g, self, unit) => {
        if (unit.id !== self.id) return undefined
        const ok = friendly(g, self, (u) => u.id !== self.id && g.hasTrait(u, 'Wookiee')).length > 0 || g.def(g.player(self.controller).base).traits.includes('Kashyyyk')
        return ok ? { keywords: { sentinel: true } } : undefined
      },
    },
  },
  {
    card: 'swu-HMW-144',
    name: 'Howler Pack',
    text: '[When Played/When Defeated:] Create a Beast token.',
    front: { whenPlayed: (g, self) => void g.createToken(self.controller, 'Beast'), whenDefeated: (g, self) => void g.createToken(self.controller, 'Beast') },
  },
  {
    card: 'swu-HMW-150',
    name: 'Migrate',
    text: 'For every 3 resources you control, create a Beast token.',
    front: {
      play: (g, self) => {
        const n = Math.floor(g.player(self.controller).resources.length / 3)
        for (let i = 0; i < n; i++) g.createToken(self.controller, 'Beast')
      },
    },
  },
  {
    card: 'swu-HMW-153',
    name: "Poacher's Starfighter",
    text: '[When Played:] You may defeat this unit. If you do, create a Beast token and deal 1 damage to it.',
    front: {
      // The AI: a 3/3 on the ground (2 HP left) over a 3/1 in space, unless space is empty of enemies
      whenPlayed: (g, self) => {
        if (!g.unit(self.id)) return
        const spaceFoes = enemy(g, self, (u) => u.arena === 'space').length
        if (!g.may(self.controller, "Poacher's Starfighter: defeat it to create a Beast token (1 damage on it)?", { yes: 'Defeat it', no: 'Keep it', ai: spaceFoes > 0, source: self.def.id })) return
        g.defeat(self.id)
        if (g.unit(self.id)) return
        const beast = g.createToken(self.controller, 'Beast')
        if (beast && g.unit(beast)) g.damage(beast, 1, self)
      },
    },
  },
  {
    card: 'swu-HMW-165',
    name: 'Commandeered Tour Shuttle',
    text: '[When Played:] You may ready another unit with 3 or less power.',
    front: {
      whenPlayed: (g, self) => {
        const ids = all(g, (u) => u.id !== self.id && u.exhausted && g.power(u) <= 3)
        if (!ids.length) return
        const mine = friendly(g, self, (u) => u.id !== self.id && u.exhausted && g.power(u) <= 3).sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))[0]
        const pick = g.chooseOne(self.controller, 'Commandeered Tour Shuttle: you may ready another unit with 3 or less power', ids, { optional: true, ai: mine ?? 'none', source: self.def.id })
        if (pick) g.ready(pick)
      },
    },
  },
  {
    card: 'swu-HMW-176',
    name: 'Village Troublemaker',
    text: 'While you control and [{Endor}] base, this unit gains [Hidden] and [Saboteur].',
    front: { gives: (g, self, unit) => (unit.id === self.id && g.def(g.player(self.controller).base).traits.includes('Endor') ? { keywords: { hidden: true, saboteur: true } } : undefined) },
  },
  {
    card: 'swu-HMW-184',
    name: 'Aggrocrab',
    text: 'While you have the initiative, this unit costs [1] less to play.',
    front: { costsLessSelf: (g, p) => (g.state.initiative === p ? 1 : 0) },
  },
  {
    card: 'swu-HMW-191',
    name: "Hunter's Instinct",
    text: 'If attached unit is a [{Creature}], it gains [Grit].',
    front: { gives: (g, self, unit) => (unit.id === self.attachedTo && g.hasTrait(unit, 'Creature') ? { keywords: { grit: true } } : undefined) },
  },
  {
    card: 'swu-HMW-194',
    name: 'Run Amok',
    text: 'Create a Beast token.\nDeal 1 damage to a friendly ground unit and 1 damage to an enemy ground unit.',
    front: {
      play: (g, self) => {
        const p = self.controller
        const beast = g.createToken(p, 'Beast')
        const mine = friendly(g, self, (u) => u.arena === 'ground')
        if (mine.length) {
          // The AI: the sturdiest (the Beast's 3 HP will do), one that grows with damage first
          const pick = g.chooseOne(p, 'Run Amok: deal 1 damage to a friendly ground unit', mine, {
            ai: mine.find((id) => g.keywords(g.unit(id)!).grit) ?? [...mine].sort((a, b) => g.hp(g.unit(b)!) - g.unit(b)!.damage - (g.hp(g.unit(a)!) - g.unit(a)!.damage))[0] ?? beast,
            firm: true,
            source: self.def.id,
          })
          if (pick) g.damage(pick, 1, self)
        }
        const foes = enemy(g, self, (u) => u.arena === 'ground')
        if (!foes.length) return
        const hit = g.chooseOne(p, 'Run Amok: deal 1 damage to an enemy ground unit', foes, { ai: bestHit(g, self, foes, 1) ?? 'harm', firm: true, source: self.def.id })
        if (hit) g.damage(hit, 1, self)
      },
    },
  },
  // --- HMW batch 7 (2026-12-11): its last Commons ---
  {
    card: 'swu-HMW-195',
    name: 'Catch the Scent',
    text: 'Create 2 Beast tokens and ready 1 of them.',
    front: {
      play: (g, self) => {
        g.createToken(self.controller, 'Beast', { ready: true })
        g.createToken(self.controller, 'Beast')
      },
    },
  },
  {
    card: 'swu-HMW-199',
    name: 'Geonosian Picador',
    text: '[When Played:] Create a Beast token. Then, give a Weakness token to a friendly unit.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        g.createToken(p, 'Beast')
        const ids = friendly(g, self)
        if (!ids.length) return
        // The AI: the unit -1/-1 hurts least (the most HP left)
        const sturdy = [...ids].sort((a, b) => g.hp(g.unit(b)!) - g.unit(b)!.damage - (g.hp(g.unit(a)!) - g.unit(a)!.damage))[0]
        const pick = g.chooseOne(p, 'Geonosian Picador: give a Weakness token to a friendly unit', ids, { ai: sturdy, firm: true, source: self.def.id })
        if (pick) g.giveToken(pick, 'Weakness')
      },
    },
  },
  {
    card: 'swu-HMW-207',
    name: 'Maim',
    text: 'Deal 1 damage to a unit and exhaust it.',
    front: {
      play: (g, self) => {
        const ids = all(g)
        if (!ids.length) return
        const ready = enemy(g, self, (u) => !u.exhausted)
        const pick = g.chooseOne(self.controller, 'Maim: deal 1 damage to a unit and exhaust it', ids, { ai: bestHit(g, self, enemy(g, self), 1) ?? mostThreat(g, ready) ?? 'harm', firm: true, source: self.def.id })
        if (!pick) return
        g.damage(pick, 1, self)
        if (g.unit(pick)) g.exhaust(pick)
      },
    },
  },
  {
    card: 'swu-HMW-209',
    name: 'Corona Squadron X-Wing',
    text: '[On Attack:] You may ready a resource.',
    front: { onAttack: (g, self) => void g.readyResource(self.controller) },
  },
  {
    card: 'swu-HMW-222',
    name: 'Sandcrawler Sales Team',
    text: "[Saboteur]\n[When Played:] If you control a [{Tatooine}] base, you may return an upgrade that costs 3 or less to its owner's hand.",
    front: {
      whenPlayed: (g, self) => {
        if (g.def(g.player(self.controller).base).traits.includes('Tatooine')) bounceUpgrade(g, self, 'Sandcrawler Sales Team')
      },
    },
  },
  {
    card: 'swu-HMW-228',
    name: 'Lakeside Shaaks',
    text: '[When Played:] Ready a friendly resource.',
    front: { whenPlayed: (g, self) => void g.readyResource(self.controller) },
  },
  {
    card: 'swu-HMW-230',
    name: 'Raiding Party',
    text: '[Raid 6]\n[When Played:] If you control another [{Tusken}] unit or a [{Tatooine}] base, you may exhaust a ground unit.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const ok = friendly(g, self, (u) => u.id !== self.id && g.hasTrait(u, 'Tusken')).length > 0 || g.def(g.player(p).base).traits.includes('Tatooine')
        const ids = all(g, (u) => u.arena === 'ground')
        if (!ok || !ids.length) return
        const pick = g.chooseOne(p, 'Raiding Party: you may exhaust a ground unit', ids, { optional: true, ai: mostThreat(g, enemy(g, self, (u) => u.arena === 'ground' && !u.exhausted)) ?? 'none', source: self.def.id })
        if (pick) g.exhaust(pick)
      },
    },
  },
  {
    card: 'swu-HMW-231',
    name: 'Dragonboat Freighter',
    text: "[When Played:] You may give a Weakness token to a unit. If it's a [{Unique}] unit, exhaust it.",
    front: {
      whenPlayed: (g, self) => {
        const ids = all(g)
        if (!ids.length) return
        const foes = enemy(g, self)
        const unique = foes.filter((id) => g.def(g.unit(id)!).unique && !g.unit(id)!.exhausted)
        const pick = g.chooseOne(self.controller, 'Dragonboat Freighter: you may give a Weakness token to a unit (a unique one is exhausted)', ids, { optional: true, ai: mostThreat(g, unique) ?? bestHit(g, self, foes, 1) ?? mostThreat(g, foes) ?? 'none', source: self.def.id })
        if (!pick) return
        const unique2 = g.def(g.unit(pick)!).unique
        g.giveToken(pick, 'Weakness')
        if (unique2 && g.unit(pick)) g.exhaust(pick)
      },
    },
  },
  {
    card: 'swu-HMW-236',
    name: 'Booma Ball',
    text: "[When Played:] You may return an upgrade that costs 3 or less to its owner's hand.",
    front: { whenPlayed: (g, self) => bounceUpgrade(g, self, 'Booma Ball') },
  },
  {
    card: 'swu-HMW-237',
    name: 'Easy Prey',
    text: 'Create a Beast token.\nAn opponent creates a Beast token. Give a Weakness token to it.',
    front: {
      play: (g, self) => {
        g.createToken(self.controller, 'Beast')
        const theirs = g.createToken(g.other(self.controller), 'Beast')
        if (theirs && g.unit(theirs)) g.giveToken(theirs, 'Weakness')
      },
    },
  },
  {
    card: 'swu-HMW-239',
    name: 'Pounce',
    text: 'Attack with a [{Creature}] unit. It gets [+4/+0] for this attack.',
    front: {
      play: (g, self) => {
        const ids = friendly(g, self, (u) => g.hasTrait(u, 'Creature') && g.canAttack(u.id))
        if (!ids.length) return
        const best = [...ids].sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))[0]
        const pick = g.chooseOne(self.controller, 'Pounce: attack with a Creature unit; it gets +4/+0 for this attack', ids, { ai: best, source: self.def.id })
        if (pick) g.attackWith(pick, { power: 4 })
      },
    },
  },
  {
    card: 'swu-HMW-240',
    name: 'Sandstorm',
    text: 'While you control a [{Tatooine}] base, this event costs [1] less to play.\nChoose an arena, Give a Weakness token to each exhausted enemy unit in that arena.',
    front: {
      costsLessSelf: (g, p) => (g.def(g.player(p).base).traits.includes('Tatooine') ? 1 : 0),
      play: (g, self) => {
        const tired = (arena: string) => enemy(g, self, (u) => u.exhausted && u.arena === arena)
        const worth = (arena: string) => tired(arena).reduce((sum, id) => sum + threat(g, id), 0)
        const choice = g.option(self.controller, 'Sandstorm: choose an arena', ['Ground', 'Space'], { ai: worth('space') > worth('ground') ? 1 : 0, source: self.def.id })
        for (const id of tired(choice === 1 ? 'space' : 'ground')) g.giveToken(id, 'Weakness')
      },
    },
  },
  {
    card: 'swu-HMW-242',
    name: 'Occupation Officer',
    text: '[When Played:] If you control 6 or more resources, you may give a Weakness token to a unit.',
    front: {
      whenPlayed: (g, self) => {
        const ids = all(g)
        if (g.player(self.controller).resources.length < 6 || !ids.length) return
        const foes = enemy(g, self)
        const pick = g.chooseOne(self.controller, 'Occupation Officer: you may give a Weakness token to a unit', ids, { optional: true, ai: bestHit(g, self, foes, 1) ?? mostThreat(g, foes) ?? 'none', source: self.def.id })
        if (pick) g.giveToken(pick, 'Weakness')
      },
    },
  },
  {
    card: 'swu-HMW-244',
    name: 'Separatist Harbinger',
    text: '[When Played/On Attack:] An opponent chooses a unit or base they control. You may deal 2 damage to it.',
    front: { whenPlayed: (g, self) => harbinger(g, self), onAttack: (g, self) => harbinger(g, self) },
  },
  {
    card: 'swu-HMW-246',
    name: 'Pyke Sarisa',
    text: '[When Played:] Give a unit [Sentinel] for this phase.',
    front: {
      whenPlayed: (g, self) => {
        const ids = all(g)
        const sturdy = friendly(g, self).sort((a, b) => g.hp(g.unit(b)!) - g.unit(b)!.damage - (g.hp(g.unit(a)!) - g.unit(a)!.damage))[0]
        const pick = g.chooseOne(self.controller, 'Pyke Sarisa: give a unit Sentinel for this phase', ids, { ai: sturdy ?? 'help', firm: true, source: self.def.id })
        if (pick) g.grant(pick, { sentinel: true }, 'phase', self.def.id)
      },
    },
  },
  {
    card: 'swu-HMW-249',
    name: 'Frenzied Tri-Fighters',
    text: '[When Played:] You may defeat an upgrade that costs 3 or less.',
    front: {
      whenPlayed: (g, self) => {
        const ids = g.upgrades().filter((u) => g.def(u).cost <= 3 && !g.def(u).token).map((u) => u.id)
        if (!ids.length) return
        const theirs = g.upgrades().filter((u) => ids.includes(u.id) && u.controller !== self.controller).sort((a, b) => g.def(b).cost - g.def(a).cost)
        const pick = g.chooseOne(self.controller, 'Frenzied Tri-Fighters: you may defeat an upgrade that costs 3 or less', ids, { optional: true, ai: theirs[0]?.id ?? 'none', source: self.def.id })
        if (pick) g.defeatUpgrade(pick)
      },
    },
  },
  {
    card: 'swu-HMW-250',
    name: 'Imperial Cavalry',
    text: '[When Played:] Create a Beast token and deal 1 damage to an enemy unit.',
    front: {
      whenPlayed: (g, self) => {
        g.createToken(self.controller, 'Beast')
        const ids = enemy(g, self)
        if (!ids.length) return
        const pick = g.chooseOne(self.controller, 'Imperial Cavalry: deal 1 damage to an enemy unit', ids, { ai: bestHit(g, self, ids, 1) ?? 'harm', firm: true, source: self.def.id })
        if (pick) g.damage(pick, 1, self)
      },
    },
  },
  {
    card: 'swu-HMW-252',
    name: 'Villainous Ambition',
    text: '[When Played:] If attached unit is a [Villainy] unit, you may deal 2 damage to a unit.',
    front: {
      whenPlayed: (g, self) => {
        const host = self.attachedTo ? g.unit(self.attachedTo) : undefined
        if (!host || !g.def(host).aspects.includes('Villainy')) return
        const ids = all(g)
        const foes = enemy(g, self)
        const pick = g.chooseOne(self.controller, 'Villainous Ambition: you may deal 2 damage to a unit', ids, { optional: true, ai: bestHit(g, self, foes, 2) ?? mostThreat(g, foes) ?? 'none', source: self.def.id })
        if (pick) g.damage(pick, 2, self)
      },
    },
  },
  {
    card: 'swu-HMW-257',
    name: 'Ewok Archers',
    text: 'While you control another unit that costs 3 or less, this unit gains [Ambush].',
    front: { gives: (g, self, unit) => (unit.id === self.id && friendly(g, self, (u) => u.id !== self.id && g.cost(u) <= 3).length ? { keywords: { ambush: true } } : undefined) },
  },
  {
    card: 'swu-HMW-259',
    name: 'Pack Guardian',
    text: 'While this unit is ready, it gains [Sentinel].',
    front: { gives: (_g, self, unit) => (unit.id === self.id && !unit.exhausted ? { keywords: { sentinel: true } } : undefined) },
  },
  {
    card: 'swu-HMW-262',
    name: 'Mylaya Rider',
    text: '[When Played:] Create a Beast token and heal 2 damage from your base.',
    front: {
      whenPlayed: (g, self) => {
        g.createToken(self.controller, 'Beast')
        g.heal(baseOf(self.controller), 2, self)
      },
    },
  },
  {
    card: 'swu-HMW-264',
    name: 'Heroic Bravery',
    text: '[When Played:] If attached unit is a [Heroism] unit, give a Shield token to it.',
    front: {
      whenPlayed: (g, self) => {
        const host = self.attachedTo ? g.unit(self.attachedTo) : undefined
        if (host && g.def(host).aspects.includes('Heroism')) g.giveToken(host.id, 'Shield')
      },
    },
  },
  {
    card: 'swu-HMW-266',
    name: 'Familiar Strategem',
    text: 'Attack with a unit. If it shares a [{Trait}] with another friendly unit, it gets +2/+0 for this attack.',
    front: {
      play: (g, self) => {
        const ids = friendly(g, self, (u) => g.canAttack(u.id))
        if (!ids.length) return
        const shares = (id: string) => friendly(g, self, (u) => u.id !== id && g.def(u).traits.some((t) => g.def(g.unit(id)!).traits.includes(t))).length > 0
        const worth = (id: string) => g.power(g.unit(id)!) + (shares(id) ? 2 : 0)
        const best = [...ids].sort((a, b) => worth(b) - worth(a))[0]
        const pick = g.chooseOne(self.controller, 'Familiar Strategem: attack with a unit (+2/+0 if it shares a trait with another friendly unit)', ids, { ai: best, source: self.def.id })
        if (pick) g.attackWith(pick, shares(pick) ? { power: 2 } : {})
      },
    },
  },
  {
    card: 'swu-HMW-267',
    name: 'Renew',
    text: 'You may defeat a [{Condition}] upgrade.\nHeal 3 damage from your base.',
    front: {
      play: (g, self) => {
        const ids = g.upgrades().filter((u) => g.def(u).traits.includes('Condition')).map((u) => u.id)
        if (ids.length) {
          // The AI: one on a friendly unit (a Weakness token's -1/-1)
          const mine = g.upgrades().find((u) => ids.includes(u.id) && u.controller === self.controller)
          const pick = g.chooseOne(self.controller, 'Renew: you may defeat a Condition upgrade', ids, { optional: true, ai: mine?.id ?? 'none', source: self.def.id })
          if (pick) g.defeatUpgrade(pick)
        }
        g.heal(baseOf(self.controller), 3, self)
      },
    },
  },
  {
    card: 'swu-HMW-271',
    name: 'Landing Pad',
    text: '[Fortify]\nAttached base gains: "Friendly space units get +1/+0."',
    front: { gives: (g, self, unit) => (g.controller(unit) === self.controller && unit.arena === 'space' ? { power: 1 } : undefined) },
  },
  {
    card: 'swu-HMW-272',
    name: 'Growth',
    text: 'Create a Beast token.\nHeal 3 damage from your base.\nDraw a card.',
    front: {
      play: (g, self) => {
        g.createToken(self.controller, 'Beast')
        g.heal(baseOf(self.controller), 3, self)
        g.draw(self.controller, 1)
      },
    },
  },
  // --- Bossk / Dendroid Wilds (SamH41, Melbourne Sector Qualifier 2026-12-05): its last 3 cards ---
  {
    card: 'swu-LAW-077',
    name: 'Shadow of Stygeon Prime',
    text: 'Attach to a non-leader unit.\nAttached unit can\'t ready. It gains: "[When the regroup phase starts:] Deal 2 damage to your base."',
    front: {
      attachedCantReady: true,
      // self.controller: the attached unit's controller ("your base" is theirs)
      regroupStart: (g, self) => {
        if (self.attachedTo) g.damage(baseOf(self.controller), 2, self)
      },
    },
  },
  {
    card: 'swu-LAW-083',
    name: 'Broken Horn',
    subtitle: "Vizago's Pride",
    text: '[When Played:] If you have fewer cards in hand than an opponent, draw a card. If you control fewer resources than an opponent, resource the top card of your deck.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const foe = g.other(p)
        if (g.player(p).hand.length < g.player(foe).hand.length) g.draw(p, 1)
        if (g.player(p).resources.length < g.player(foe).resources.length) g.resourceFromDeck(p)
      },
    },
  },
  {
    card: 'swu-SEC-220',
    name: 'Hired Slicer',
    text: '[On Attack:] Reveal the top 2 cards of a deck. If you do, you may exhaust a unit that shares a [{Trait}] with one of those cards. Put those cards on the bottom of that deck in a random order.',
    front: {
      onAttack: (g, self) => {
        const p = self.controller
        const foe = g.other(p)
        // The AI: the deck whose top cards are likelier to match a ready enemy unit: the opponent's
        const which = g.option(p, 'Hired Slicer: reveal the top 2 cards of which deck?', [g.player(foe).name, g.player(p).name], { ai: 0, source: self.def.id })
        const q = which === 1 ? p : foe
        const cards = g.top(q, 2)
        if (!cards.length) return
        g.reveal(q, cards.map((c) => c.id), self)
        const traits = new Set(cards.flatMap((c) => g.def(c).traits))
        const ids = all(g, (u) => u.id !== self.id && g.def(u).traits.some((t) => traits.has(t)))
        if (ids.length) {
          const ready = enemy(g, self, (u) => ids.includes(u.id) && !u.exhausted)
          const pick = g.chooseOne(p, 'Hired Slicer: you may exhaust a unit that shares a trait with those cards', ids, { optional: true, ai: mostThreat(g, ready) ?? 'none', source: self.def.id })
          if (pick) g.exhaust(pick)
        }
        g.shuffleToBottom(q, cards.map((c) => c.id))
      },
    },
  },
  // --- ASH batch 1 (2026-12-13): Bo-Katan's Gauntlet and 019-042 ---
  {
    card: 'swu-ASH-027',
    name: 'Enoch',
    subtitle: 'Solemn Servant',
    text: '[When Defeated:] You may deal up to 6 damage to your base. The next unit you play this phase costs [1] less for every 2 damage dealt this way.',
    front: {
      whenDefeated: (g, self) => {
        const p = self.controller
        const pl = g.player(p)
        const left = g.def(pl.base).hp - pl.base.damage
        // The AI: on its own turn, with a unit in hand that the discount brings within reach, and
        // only as much as its base can spare (10 left after)
        const ready = pl.resources.filter((r) => !r.exhausted).length
        const units = pl.hand.map((c) => g.def(c)).filter((d) => d.type === 'unit')
        const spare = Math.max(0, Math.min(6, left - 10))
        let ai = 0
        if (g.state.active === p)
          for (const n of [2, 4, 6].filter((n) => n <= spare)) if (units.some((d) => d.cost > ready + (n - 2) / 2 && d.cost <= ready + n / 2)) ai = ai || n
        const choice = g.option(p, 'Enoch: deal up to 6 damage to your base (1 less for the next unit you play this phase for every 2)', ['None', '2', '4', '6'], { ai: ai / 2, source: self.def.id })
        const amount = (choice ?? 0) * 2
        if (!amount) return
        g.damage(baseOf(p), amount, self)
        g.discountNext(p, ':unit', amount / 2)
      },
    },
  },
  {
    card: 'swu-ASH-028',
    name: 'Paz Vizsla',
    subtitle: 'For a Brighter Future',
    text: "[Sentinel]\n[When Defeated:] If this unit wasn't defeated by combat damage, create 2 Mandalorian tokens.",
    front: {
      whenDefeated: (g, self) => {
        if (self.byCombat) return
        g.createToken(self.controller, 'Mandalorian')
        g.createToken(self.controller, 'Mandalorian')
      },
    },
  },
  {
    card: 'swu-ASH-031',
    name: 'Hera Syndulla',
    subtitle: 'Renegade General',
    text: '[When Attack Ends:] If this unit dealt combat damage to a base, heal that much damage from your base.',
    front: {
      whenAttackEnds: (g, self) => {
        if (self.baseDamage) g.heal(baseOf(self.controller), self.baseDamage, self)
      },
    },
  },
  {
    card: 'swu-ASH-032',
    name: 'Rancor Keeper',
    text: '[When a friendly unit is dealt damage and survives:] Deal 1 damage to any number of bases. Use this ability only once each round.',
    front: {
      triggersIf: {
        whenFriendlyDamaged: (g, self) => !g.used(self) && !!self.other && !!g.unit(self.other) && g.unit(self.other)!.damage < g.hp(g.unit(self.other)!),
      },
      whenFriendlyDamaged: (g, self) => {
        if (g.used(self)) return
        const u = self.other ? g.unit(self.other) : undefined
        if (!u || u.damage >= g.hp(u)) return
        g.use(self)
        const p = self.controller
        const picks = g.choose(p, 'Rancor Keeper: deal 1 damage to any number of bases', [baseOf(g.other(p)), baseOf(p)], { min: 0, max: 2, ai: `ids:${baseOf(g.other(p))}`, source: self.def.id })
        g.together(() => {
          for (const id of picks ?? []) g.damage(id, 1, self)
        })
      },
    },
  },
  {
    card: 'swu-ASH-033',
    name: 'Grand Admiral Thrawn',
    subtitle: 'Orchestrating His Return',
    text: '[Support]\n[When Attack Ends:] If the defending unit was defeated, ready this unit.',
    front: {
      whenPlayed: (g, self) => support(g, self, { whenAttackEnds: thrawnReady }),
      whenAttackEnds: thrawnReady,
    },
  },
  {
    card: 'swu-ASH-035',
    name: 'Tatooine Repulsor Train',
    text: "This unit can't be attacked while you control 2 or more exhausted units.\n[On Attack:] Choose a ground unit. Deal 2 damage to it for each friendly exhausted unit..",
    front: {
      cantBeAttacked: (g, self) => friendly(g, self, (u) => u.exhausted).length >= 2,
      onAttack: (g, self) => {
        const ids = all(g, (u) => u.arena === 'ground')
        if (!ids.length) return
        // It is exhausted itself as it attacks: counted
        const amount = 2 * friendly(g, self, (u) => u.exhausted).length
        const foes = enemy(g, self, (u) => u.arena === 'ground')
        const pick = g.chooseOne(self.controller, `Tatooine Repulsor Train: deal ${amount} damage to a ground unit`, ids, { ai: bestHit(g, self, foes, amount) ?? mostThreat(g, foes) ?? 'harm', firm: true, source: self.def.id })
        if (pick && amount) g.damage(pick, amount, self)
      },
    },
  },
  {
    card: 'swu-ASH-036',
    name: 'Rukh',
    subtitle: 'From the Shadows',
    text: '[Support]\n[When Attack Ends:] If the defending unit was defeated, you may give 3 Advantage tokens to a unit.',
    front: {
      whenPlayed: (g, self) => support(g, self, { whenAttackEnds: rukhAdvantage }),
      whenAttackEnds: rukhAdvantage,
    },
  },
  {
    card: 'swu-ASH-037',
    name: 'Red Leader',
    subtitle: 'Strike the Reactor',
    text: '[Support]\nThis unit may attack units in either arena.',
    front: {
      whenPlayed: (g, self) => support(g, self),
      attacksEitherArena: true,
    },
  },
  {
    card: 'swu-ASH-038',
    name: 'Purrgil Ultra',
    text: "[When Played/When Defeated:] You may return another friendly non-leader unit to its owner's hand. If you do, deal damage to a unit equal to the returned unit's cost.",
    front: { whenPlayed: (g, self) => purrgil(g, self), whenDefeated: (g, self) => purrgil(g, self) },
  },
  {
    card: 'swu-ASH-039',
    name: 'Baylan Skoll',
    subtitle: 'Fallen Jedi',
    text: '[Overwhelm]\n[When Played/When Attack Ends:] If an enemy base was damaged this phase, give an Advantage token to a unit. If a friendly upgrade was defeated this phase, you may exhaust a unit.',
    front: { whenPlayed: (g, self) => baylan(g, self), whenAttackEnds: (g, self) => baylan(g, self) },
  },
  {
    card: 'swu-ASH-041',
    name: 'Outcast',
    subtitle: 'Mercenary Starship',
    text: '[When a friendly unit enters play:] It gets [+1/+0] for this phase.',
    front: {
      triggersIf: { whenFriendlyEnters: (g, self) => !!self.other && self.other !== self.id && !!g.unit(self.other) },
      whenFriendlyEnters: (g, self) => {
        if (self.other && self.other !== self.id && g.unit(self.other)) g.buff(self.other, 1, 0, 'phase')
      },
    },
  },
  {
    card: 'swu-ASH-042',
    name: 'Jabba the Hutt',
    subtitle: 'Eminence of Tatooine',
    text: "[Restore 2]\n[When Played:] You may return an upgrade to its owner's hand. If it's returned to your hand, you may play it for free.",
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const ups = g.upgrades().filter((u) => !g.def(u).token && g.def(u).type === 'upgrade')
        if (!ups.length) return
        // The AI: an enemy one (the dearest), else one of its own to play again for free onto a
        // better unit only when it's on a unit nearly defeated
        const theirs = ups.filter((u) => u.controller !== p).sort((a, b) => g.def(b).cost - g.def(a).cost)[0]
        const pick = g.chooseOne(p, "Jabba the Hutt: you may return an upgrade to its owner's hand", ups.map((u) => u.id), { optional: true, ai: theirs?.id ?? 'none', source: self.def.id })
        if (!pick) return
        const owner = ups.find((u) => u.id === pick)!.owner
        g.upgradeToHand(pick)
        if (owner === p) g.mayPlay(p, pick, 'Jabba the Hutt: play that upgrade for free?', { free: true, source: self.def.id })
      },
    },
  },
  {
    card: 'swu-ASH-063',
    name: "Bo-Katan's Gauntlet",
    subtitle: 'Reinforce from Above',
    text: '[Restore 1]\nEach other friendly non-token unit gains: "[When Defeated:] Create a Mandalorian token."',
    front: {
      // The gained When Defeated, as this unit's trigger on each other friendly non-token unit's defeat
      triggersIf: { whenFriendlyDefeated: (_g, self) => !!self.otherDef && !self.otherDef.token && self.other !== self.id },
      whenFriendlyDefeated: (g, self) => {
        if (self.otherDef && !self.otherDef.token && self.other !== self.id) g.createToken(self.controller, 'Mandalorian')
      },
    },
  },
  // --- ASH batch 2 (2026-12-13): 044-071 ---
  {
    card: 'swu-ASH-044',
    name: 'Barriss Offee',
    subtitle: 'Redeeming Herself',
    text: '[When Played:] Heal up to 2 damage from a unit. Give an Advantage token to it for each damage healed this way.',
    front: {
      whenPlayed: (g, self) => {
        const ids = all(g, (u) => u.damage > 0)
        if (!ids.length) return
        // The AI: its own most damaged unit (Advantage tokens on an enemy help them)
        const mine = friendly(g, self, (u) => u.damage > 0).sort((a, b) => g.unit(b)!.damage - g.unit(a)!.damage)[0]
        const pick = g.chooseOne(self.controller, 'Barriss Offee: heal up to 2 damage from a unit (an Advantage token for each)', ids, { optional: true, ai: mine ?? 'none', source: self.def.id })
        if (!pick) return
        const healed = Math.min(2, g.unit(pick)!.damage)
        g.heal(pick, healed, self)
        for (let i = 0; i < healed; i++) if (g.unit(pick)) g.giveToken(pick, 'Advantage')
      },
    },
  },
  {
    card: 'swu-ASH-045',
    name: 'Reanimated Night Trooper',
    text: '[When Defeated:] Look at the top card of a deck. You may discard it.',
    front: {
      whenDefeated: (g, self) => {
        const p = self.controller
        const foe = g.other(p)
        // The AI: the opponent's deck, their top card discarded when it's worth 3 or more; else its own, a
        // card it can't use soon (dearer than its resources + 2) discarded
        const theirs = g.top(foe, 1)[0]
        const mine = g.top(p, 1)[0]
        const which = g.option(p, 'Reanimated Night Trooper: look at the top card of which deck?', [g.player(foe).name, g.player(p).name], { ai: theirs ? 0 : 1, source: self.def.id })
        const q = which === 1 ? p : foe
        const top = q === p ? mine : theirs
        if (!top) return
        const cost = g.def(top).cost ?? 0
        const want = q === foe ? cost >= 3 : cost > g.player(p).resources.length + 2
        if (g.may(p, `Reanimated Night Trooper: discard ${g.def(top).name} from the top of ${g.player(q).name}'s deck?`, { yes: 'Discard it', no: 'Leave it', ai: want, source: self.def.id }))
          g.mill(q, top.id)
      },
    },
  },
  {
    card: 'swu-ASH-046',
    name: 'Scion Shuttle',
    subtitle: "At Morgan's Bidding",
    text: '[Support]\nWhile this unit is attacking, the defending unit gets -1/-1.',
    front: {
      whenPlayed: (g, self) => support(g, self, { onAttack: scionWeaken }),
      onAttack: scionWeaken,
    },
  },
  {
    card: 'swu-ASH-047',
    name: 'Gar Saxon',
    subtitle: 'Coveting Power',
    text: '[When you play an upgrade on this unit:] You may create a Mandalorian token. Use this ability only once each round.',
    front: {
      triggersIf: { whenUpgradePlayedOn: (g, self) => !g.used(self) },
      whenUpgradePlayedOn: (g, self) => {
        if (g.used(self)) return
        g.use(self)
        g.createToken(self.controller, 'Mandalorian')
      },
    },
  },
  {
    card: 'swu-ASH-051',
    name: 'Reinforcing Light Cruiser',
    text: '[Restore 1]\n[When Played:] You may exhaust a unit.',
    front: {
      whenPlayed: (g, self) => {
        const ids = all(g, (u) => !u.exhausted && u.id !== self.id)
        if (!ids.length) return
        const pick = g.chooseOne(self.controller, 'Reinforcing Light Cruiser: you may exhaust a unit', ids, { optional: true, ai: mostThreat(g, enemy(g, self, (u) => !u.exhausted)) ?? 'none', source: self.def.id })
        if (pick) g.exhaust(pick)
      },
    },
  },
  {
    card: 'swu-ASH-052',
    name: 'Chimaera',
    subtitle: 'A Frightening Reality',
    text: '[When Played:] You may choose a friendly unit and an enemy non-leader unit. If you do, defeat those units.\n[When an enemy unit is defeated:] Heal 2 damage from your base.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const mine = friendly(g, self, (u) => !u.leader)
        const foes = enemy(g, self, (u) => !u.leader)
        if (!mine.length || !foes.length) return
        // The AI: its cheapest non-leader unit (a token first) for their biggest threat, when the trade
        // is worth it
        const cheap = [...mine].sort((a, b) => threat(g, a) - threat(g, b))[0]
        const big = mostThreat(g, foes)
        const worth = !!big && threat(g, big) > threat(g, cheap) + 2
        const ally = g.chooseOne(p, 'Chimaera: you may choose a friendly unit to defeat (with an enemy non-leader unit)', mine, { optional: true, ai: worth ? cheap : 'none', source: self.def.id })
        if (!ally) return
        const foe = g.chooseOne(p, 'Chimaera: choose an enemy non-leader unit to defeat', foes, { ai: big ?? 'harm', firm: true, source: self.def.id })
        if (!foe) return
        g.together(() => {
          g.defeat(ally)
          g.defeat(foe)
        })
      },
      whenEnemyDefeated: (g, self) => g.heal(baseOf(self.controller), 2, self),
    },
  },
  {
    card: 'swu-ASH-054',
    name: 'Pointless to Resist',
    text: 'Attached unit gets -3/-0 while attacking a base.',
    front: {
      gives: (g, self, unit) => (unit.id === self.attachedTo && g.state.attack?.attacker === unit.id && g.state.attack.target === 'base' ? { power: -3 } : undefined),
    },
  },
  {
    card: 'swu-ASH-055',
    name: 'Blade of Talzin',
    subtitle: 'A Gift of Shadows',
    text: 'Attach to a non-[{Vehicle}] unit.\n[When Defeated:] If this upgrade was on a friendly [{Night}] unit, return this upgrade from your discard pile to your hand.',
    front: {
      // Defeated with its unit (the usual way): the unit's last known traits
      attachedWhenDefeated: (g, self) => {
        const card = g.card(self.id)
        if (!card || !self.otherDef?.traits.includes('Night')) return
        const owner = g.player(0).discard.some((c) => c.id === self.id) ? 0 : 1
        if (owner === self.controller) g.fromDiscard(owner, self.id)
      },
    },
  },
  {
    card: 'swu-ASH-057',
    name: 'Lothal E-Wing',
    text: 'While an enemy unit is upgraded, this unit gains [Restore 2].',
    front: { gives: (g, self, unit) => (unit.id === self.id && enemy(g, self, (u) => u.upgrades.length > 0).length ? { keywords: { restore: 2 } } : undefined) },
  },
  {
    card: 'swu-ASH-058',
    name: "Duchess's Protector",
    text: '[When Defeated:] Create a Mandalorian token.',
    front: { whenDefeated: (g, self) => void g.createToken(self.controller, 'Mandalorian') },
  },
  {
    card: 'swu-ASH-059',
    name: 'Leia Organa',
    subtitle: 'Vigilant for Danger',
    text: '[Support]\n[On Attack:] You may deal 1 damage to this unit. If you do, heal 2 damage from your base.',
    front: {
      whenPlayed: (g, self) => support(g, self, { onAttack: leiaHeal }),
      onAttack: leiaHeal,
    },
  },
  {
    card: 'swu-ASH-060',
    name: 'Cobb Vanth',
    subtitle: 'Let Me Handle This',
    text: '[Grit]\n[When you play another unit:] You may deal 2 damage to this unit. If you do, give a Shield token to that unit.',
    front: {
      triggersIf: { whenYouPlay: (g, self) => !!self.other && self.other !== self.id && !!g.unit(self.other) },
      whenYouPlay: (g, self) => {
        const u = self.other && self.other !== self.id ? g.unit(self.other) : undefined
        const me = g.unit(self.id)
        if (!u || !me) return
        // The AI: while it survives the 2 damage with room to spare
        const left = g.hp(me) - me.damage
        if (!g.may(self.controller, `Cobb Vanth: deal 2 damage to him to give ${g.name(u.id)} a Shield token?`, { yes: 'Do it', no: 'Skip', ai: left > 3, source: self.def.id })) return
        g.damage(self.id, 2, self)
        if (g.unit(u.id)) g.giveToken(u.id, 'Shield')
      },
    },
  },
  {
    card: 'swu-ASH-064',
    name: 'The Armorer',
    subtitle: 'Secrecy is Our Survival',
    text: '[Shielded]\n[When Played:] Give a Shield token to each friendly unit with [Shielded].',
    front: {
      whenPlayed: (g, self) => {
        for (const id of friendly(g, self, (u) => !!g.keywords(u).shielded)) g.giveToken(id, 'Shield')
      },
    },
  },
  {
    card: 'swu-ASH-066',
    name: "Luke's Jedi Lightsaber",
    subtitle: 'Constructed by Hand',
    text: 'Attach to a non-[{Vehicle}] unit.\nIf attached unit is Luke Skywalker, he gains [Sentinel].',
    front: { gives: (g, self, unit) => (unit.id === self.attachedTo && g.def(unit).name === 'Luke Skywalker' ? { keywords: { sentinel: true } } : undefined) },
  },
  {
    card: 'swu-ASH-067',
    name: 'Get Lost',
    text: 'Defeat an upgraded non-leader unit.',
    front: {
      play: (g, self) => {
        const ids = all(g, (u) => !u.leader && u.upgrades.length > 0)
        if (!ids.length) return
        const pick = g.chooseOne(self.controller, 'Get Lost: defeat an upgraded non-leader unit', ids, { ai: mostThreat(g, enemy(g, self, (u) => !u.leader && u.upgrades.length > 0)) ?? 'harm', firm: true, source: self.def.id })
        if (pick) g.defeat(pick)
      },
    },
  },
  {
    card: 'swu-ASH-068',
    name: 'Domesticated Loth-Cat',
    text: 'Enemy units lose [Ambush] and [Support].',
    // Support: support() checks for it
    front: { gives: (g, self, unit) => (g.controller(unit) !== self.controller ? { loses: ['ambush'] } : undefined) },
  },
  {
    card: 'swu-ASH-070',
    name: 'At Attin Safety Droid',
    text: 'If your base would be dealt more than 4 damage, prevent all but 4 of that damage.',
    front: { capsBaseDamage: 4 },
  },
  {
    card: 'swu-ASH-071',
    name: 'Battered Haulcraft',
    text: '[When Played:] Deal 1 damage to this unit and 1 damage to an enemy space unit.',
    front: {
      whenPlayed: (g, self) => {
        const foes = enemy(g, self, (u) => u.arena === 'space')
        const pick = foes.length ? g.chooseOne(self.controller, 'Battered Haulcraft: deal 1 damage to an enemy space unit', foes, { ai: bestHit(g, self, foes, 1) ?? 'harm', firm: true, source: self.def.id }) : undefined
        g.together(() => {
          g.damage(self.id, 1, self)
          if (pick) g.damage(pick, 1, self)
        })
      },
    },
  },
  // --- ASH batch 3 (2026-12-13): 072-093 ---
  {
    card: 'swu-ASH-072',
    name: 'Doctor Pershing',
    subtitle: 'Dedicated to Research',
    text: '[Support]\n[On Attack:] If this unit has 3 or more remaining HP, draw a card.',
    front: {
      whenPlayed: (g, self) => support(g, self, { onAttack: pershingDraw }),
      onAttack: pershingDraw,
    },
  },
  {
    card: 'swu-ASH-073',
    name: 'Palace Chef Droid',
    text: '[Sentinel]\nThis unit gets [+2/+0] while defending.',
    front: { gives: (g, self, unit) => (unit.id === self.id && g.state.attack?.target === unit.id ? { power: 2 } : undefined) },
  },
  {
    card: 'swu-ASH-074',
    name: 'Mos Eisley Modifier',
    text: '[Support]\n[Grit]',
    front: { whenPlayed: (g, self) => support(g, self) },
  },
  {
    card: 'swu-ASH-075',
    name: 'Pit Droid Team',
    text: 'The first upgrade you play on another friendly unit each phase costs [1] less.',
    front: {
      costsLess: (g, self, card, _from, onto) =>
        card.type === 'upgrade' && !!onto && onto.id !== self.id && g.controller(onto) === self.controller && !g.used(self) ? 1 : 0,
      costedLess: (g, self) => g.use(self),
    },
  },
  {
    card: 'swu-ASH-078',
    name: 'B-Wing Rearguard',
    text: 'While you control a ground unit, this unit gains [Sentinel].',
    front: { gives: (g, self, unit) => (unit.id === self.id && friendly(g, self, (u) => u.arena === 'ground').length ? { keywords: { sentinel: true } } : undefined) },
  },
  {
    card: 'swu-ASH-079',
    name: 'Koska Reeves',
    subtitle: 'Warrior of Mandalore',
    text: 'While you control a token unit, this unit gains [Sentinel].\n[When Played:] If a friendly unit was defeated this phase, create a Mandalorian token.',
    front: {
      gives: (g, self, unit) => (unit.id === self.id && friendly(g, self, (u) => !!g.def(u).token).length ? { keywords: { sentinel: true } } : undefined),
      whenPlayed: (g, self) => {
        if (g.fellThisPhase(self.controller, (d) => d.type === 'unit' || d.type === 'leader' || !!d.token)) g.createToken(self.controller, 'Mandalorian')
      },
    },
  },
  {
    card: 'swu-ASH-080',
    name: 'Covert Believers',
    text: '[When Defeated:] Create a Mandalorian token.',
    front: { whenDefeated: (g, self) => void g.createToken(self.controller, 'Mandalorian') },
  },
  {
    card: 'swu-ASH-081',
    name: 'Nebulon-C Frigate',
    text: '[When Played:] You may heal 3 damage from a unit or base.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const ids = [...all(g, (u) => u.damage > 0), ...([0, 1] as PlayerId[]).filter((q) => g.player(q).base.damage > 0).map(baseOf)]
        if (!ids.length) return
        // The AI: its own most damaged unit with 3 or more, else its base
        const unit = friendly(g, self, (u) => u.damage >= 3).sort((a, b) => threat(g, b) - threat(g, a))[0]
        const ai = unit ?? (g.player(p).base.damage > 0 ? baseOf(p) : friendly(g, self, (u) => u.damage > 0)[0] ?? 'none')
        const pick = g.chooseOne(p, 'Nebulon-C Frigate: you may heal 3 damage from a unit or base', ids, { optional: true, ai, source: self.def.id })
        if (pick) g.heal(pick, 3, self)
      },
    },
  },
  {
    card: 'swu-ASH-082',
    name: 'Trexler Armored Marauder',
    text: '[Grit]\n[When Played:] You may give a Shield token to a unit that costs 3 or less.',
    front: {
      whenPlayed: (g, self) => {
        const ids = all(g, (u) => g.cost(u) <= 3)
        if (!ids.length) return
        const best = friendly(g, self, (u) => g.cost(u) <= 3).sort((a, b) => threat(g, b) - threat(g, a))[0]
        const pick = g.chooseOne(self.controller, 'Trexler Armored Marauder: you may give a Shield token to a unit that costs 3 or less', ids, { optional: true, ai: best ?? 'none', source: self.def.id })
        if (pick) g.giveToken(pick, 'Shield')
      },
    },
  },
  {
    card: 'swu-ASH-083',
    name: 'Summa-verminoth',
    text: '[Sentinel]\n[On Attack:] Defeat all other space units.',
    front: {
      onAttack: (g, self) => {
        const ids = all(g, (u) => u.arena === 'space' && u.id !== self.id)
        g.together(() => {
          for (const id of ids) if (g.unit(id)) g.defeat(id)
        })
      },
    },
  },
  {
    card: 'swu-ASH-084',
    name: 'Arcana Star Map',
    subtitle: 'Path to Peridea',
    text: 'Attached unit gains: "If you would search a number of cards from your deck, search twice that number of cards instead."',
    // searchDeck doubles its count while it is on a friendly unit
    front: {},
  },
  {
    card: 'swu-ASH-085',
    name: 'Grav Charge',
    text: "[When attached unit's attack ends:] Deal 4 damage to it and defeat this upgrade.",
    front: {
      triggersIf: { whenFriendlyAttackEnds: (_g, self) => !!self.attachedTo && self.other === self.attachedTo },
      whenFriendlyAttackEnds: (g, self) => {
        const host = self.attachedTo
        if (!host || self.other !== host) return
        if (g.unit(host)) g.damage(host, 4, self)
        if (g.unit(host)?.upgrades.some((u) => u.id === self.id)) g.defeatUpgrade(self.id)
      },
    },
  },
  {
    card: 'swu-ASH-086',
    name: 'Durasteel Plating',
    text: '[When Played:] Give a Shield token to attached unit.',
    front: {
      whenPlayed: (g, self) => {
        if (self.attachedTo && g.unit(self.attachedTo)) g.giveToken(self.attachedTo, 'Shield')
      },
    },
  },
  {
    card: 'swu-ASH-087',
    name: 'Cybernetic Enhancements',
    text: '[When Played:] Draw a card.',
    front: { whenPlayed: (g, self) => g.draw(self.controller, 1) },
  },
  {
    card: 'swu-ASH-088',
    name: 'The Conflict Within',
    text: 'Attached unit gains: "[When this unit readies:] You may pay [3]. If you don\'t, exhaust this unit."',
    front: {
      // self.controller: the attached unit's
      attachedWhenReadies: (g, self) => {
        const host = self.attachedTo ? g.unit(self.attachedTo) : undefined
        if (!host) return
        const p = self.controller
        // The AI: pays for a unit worth keeping ready (power 4 or more) while 3 still leaves it a play
        const ready = g.player(p).resources.filter((r) => !r.exhausted).length
        const pays = g.canPay(p, 3) && g.may(p, `The Conflict Within: pay 3 to keep ${g.name(host.id)} ready?`, { yes: 'Pay 3', no: 'Exhaust it', ai: g.power(host) >= 4 && ready >= 5, firm: true, source: self.def.id })
        if (pays) g.pay(p, 3)
        else g.exhaust(host.id)
      },
    },
  },
  {
    card: 'swu-ASH-089',
    name: 'Perseverance',
    text: 'Heal 3 damage from a unit and give a Shield token to it.',
    front: {
      play: (g, self) => {
        const ids = all(g)
        if (!ids.length) return
        const mine = friendly(g, self).sort((a, b) => g.unit(b)!.damage - g.unit(a)!.damage || threat(g, b) - threat(g, a))[0]
        const pick = g.chooseOne(self.controller, 'Perseverance: heal 3 damage from a unit and give a Shield token to it', ids, { ai: mine ?? 'help', firm: true, source: self.def.id })
        if (!pick) return
        g.heal(pick, 3, self)
        g.giveToken(pick, 'Shield')
      },
    },
  },
  {
    card: 'swu-ASH-091',
    name: 'Buy Time',
    text: 'Create a Mandalorian token and give it [Sentinel] for this phase.',
    front: {
      play: (g, self) => {
        const id = g.createToken(self.controller, 'Mandalorian')
        if (id && g.unit(id)) g.grant(id, { sentinel: true }, 'phase', self.def.id)
      },
    },
  },
  {
    card: 'swu-ASH-092',
    name: 'Foundling Rescue',
    text: 'You may defeat a unit with 2 or less remaining HP.\nCreate a Mandalorian token.',
    front: {
      play: (g, self) => {
        const ids = all(g, (u) => g.hp(u) - u.damage <= 2)
        if (ids.length) {
          const pick = g.chooseOne(self.controller, 'Foundling Rescue: you may defeat a unit with 2 or less remaining HP', ids, { optional: true, ai: mostThreat(g, enemy(g, self, (u) => g.hp(u) - u.damage <= 2)) ?? 'none', source: self.def.id })
          if (pick) g.defeat(pick)
        }
        g.createToken(self.controller, 'Mandalorian')
      },
    },
  },
  {
    card: 'swu-ASH-093',
    name: 'Captain Pellaeon',
    subtitle: 'Plotting from the Shadows',
    text: 'While a leader unit has been defeated this phase, this unit gains [Raid 3].',
    front: {
      gives: (g, self, unit) =>
        unit.id === self.id && ([0, 1] as PlayerId[]).some((q) => g.fellThisPhase(q, (d) => d.type === 'leader')) ? { keywords: { raid: 3 } } : undefined,
    },
  },
  // --- ASH batch 4 (2026-12-13): 094-123 ---
  {
    card: 'swu-ASH-094',
    name: 'Moff Jerjerrod',
    subtitle: 'We Shall Redouble Our Efforts',
    text: 'If you would create a number of tokens, you may defeat this unit. If you do, create twice that number of tokens instead.',
    // Game.createToken asks
    front: { doublesTokens: true },
  },
  {
    card: 'swu-ASH-095',
    name: 'Remnant Interceptor',
    text: '[Support]\n[Restore 1]',
    front: { whenPlayed: (g, self) => support(g, self, { keywords: { restore: 1 } }) },
  },
  {
    card: 'swu-ASH-098',
    name: 'AT-ST Raider',
    text: 'While you control another non-[{Unique}] unit, this unit gains [Ambush].',
    front: { gives: (g, self, unit) => (unit.id === self.id && friendly(g, self, (u) => u.id !== self.id && !g.def(u).unique).length ? { keywords: { ambush: true } } : undefined) },
  },
  {
    card: 'swu-ASH-100',
    name: 'Gallius Rax',
    subtitle: 'Counselor to the Empire',
    text: 'Other friendly units with 2 or more different [keywords] get [+2/+2].',
    // Their printed keywords (counting those given would loop through this ability)
    front: {
      gives: (g, self, unit) =>
        unit.id !== self.id && g.controller(unit) === self.controller && Object.values(g.def(unit).keywords ?? {}).filter((v) => v !== undefined && v !== false).length >= 2 ? { power: 2, hp: 2 } : undefined,
    },
  },
  {
    card: 'swu-ASH-101',
    name: 'The Great Mothers',
    subtitle: 'With Strange Magicks',
    text: '[Support]\n[When Attack Ends:] If this unit dealt combat damage to 1 or more non-leader units, defeat those units.',
    front: {
      whenPlayed: (g, self) => support(g, self, { whenAttackEnds: greatMothers }),
      whenAttackEnds: greatMothers,
    },
  },
  {
    card: 'swu-ASH-102',
    name: 'Ravager',
    subtitle: 'Final Imperial Command',
    text: '[Restore 2]\n[When you play a unit:] You may have it deal damage equal to its power to a unit in the same arena.',
    front: {
      triggersIf: { whenYouPlay: (g, self) => !!self.other && !!g.unit(self.other) },
      whenYouPlay: (g, self) => {
        const u = self.other ? g.unit(self.other) : undefined
        if (!u) return
        const power = g.power(u)
        const ids = all(g, (x) => x.arena === u.arena && x.id !== u.id)
        if (!ids.length || power <= 0) return
        const foes = enemy(g, self, (x) => x.arena === u.arena)
        const pick = g.chooseOne(self.controller, `Ravager: you may have ${g.name(u.id)} deal ${power} damage to a unit in its arena`, ids, { optional: true, ai: bestHit(g, self, foes, power) ?? mostThreat(g, foes) ?? 'none', source: self.def.id })
        if (pick) g.damage(pick, power, { ...self, id: u.id, def: g.def(u) })
      },
    },
  },
  {
    card: 'swu-ASH-103',
    name: 'Long Live the Empire',
    text: 'Defeat a friendly [{Imperial}] unit. If you do, resource the top card of your deck.',
    front: {
      play: (g, self) => {
        const ids = friendly(g, self, (u) => g.hasTrait(u, 'Imperial') && !u.leader)
        const all2 = friendly(g, self, (u) => g.hasTrait(u, 'Imperial'))
        if (!all2.length) return
        const cheap = [...(ids.length ? ids : all2)].sort((a, b) => threat(g, a) - threat(g, b))[0]
        const pick = g.chooseOne(self.controller, 'Long Live the Empire: defeat a friendly Imperial unit (then resource the top card of your deck)', all2, { ai: cheap, firm: true, source: self.def.id })
        if (!pick) return
        g.defeat(pick)
        g.resourceFromDeck(self.controller)
      },
    },
  },
  {
    card: 'swu-ASH-104',
    name: 'Dathomiri Magicks',
    text: 'If you control a [{Force}] unit, this event costs [1] less to play.\nPlay up to 3 non-[{Vehicle}] units that each cost 2 or less from your discard pile for free.',
    front: {
      costsLessSelf: (g, p) => (g.units((u) => g.controller(u) === p && g.hasTrait(u, 'Force')).length ? 1 : 0),
      play: (g, self) => {
        const p = self.controller
        const ids = g.player(p).discard.filter((c) => g.def(c).type === 'unit' && g.def(c).cost <= 2 && !g.def(c).traits.includes('Vehicle')).map((c) => c.id)
        if (!ids.length) return
        const best = [...ids].sort((a, b) => g.def(g.card(b)!).cost - g.def(g.card(a)!).cost).slice(0, 3)
        const picks = g.choose(p, 'Dathomiri Magicks: play up to 3 non-Vehicle units that each cost 2 or less from your discard pile for free', ids, { min: 0, max: 3, ai: `ids:${best.join(',')}`, source: self.def.id })
        for (const id of picks) if (g.canPlay(p, id, { free: true })) g.playCard(p, id, { free: true })
      },
    },
  },
  {
    card: 'swu-ASH-105',
    name: 'Bo-Katan Kryze',
    subtitle: 'For All of Mandalore',
    text: 'While you control another [{Mandalorian}] unit, this unit gains [Raid 2].',
    front: { gives: (g, self, unit) => (unit.id === self.id && friendly(g, self, (u) => u.id !== self.id && g.hasTrait(u, 'Mandalorian')).length ? { keywords: { raid: 2 } } : undefined) },
  },
  {
    card: 'swu-ASH-107',
    name: 'Clan Wren Loyalist',
    text: '[When Played:] Search the top 5 cards of your deck for a card that shares a [{Trait}] with a unit you control, reveal it, and draw it.',
    front: {
      whenPlayed: (g, self) => {
        const traits = new Set(friendly(g, self).flatMap((id) => g.def(g.unit(id)!).traits))
        searchDeck(g, self, 5, (d) => d.traits.some((t) => traits.has(t)), 'a card that shares a trait with a unit you control')
      },
    },
  },
  {
    card: 'swu-ASH-108',
    name: 'Crix Madine',
    subtitle: 'Strike Team Strategist',
    text: '[When Played:] You may play a [Heroism] unit from your hand. It costs [2] less for each arena in which you control more units than each opponent.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const foe = g.other(p)
        const count = (q: PlayerId, arena: string) => g.units((u) => g.controller(u) === q && u.arena === arena).length
        const discount = 2 * (['ground', 'space'] as const).filter((a) => count(p, a) > count(foe, a)).length
        const ids = g.player(p).hand.filter((c) => g.def(c).type === 'unit' && g.def(c).aspects.includes('Heroism') && g.canPlay(p, c.id, { discount })).map((c) => c.id)
        if (!ids.length) return
        const best = [...ids].sort((a, b) => g.def(g.card(b)!).cost - g.def(g.card(a)!).cost)[0]
        const pick = g.chooseOne(p, `Crix Madine: you may play a Heroism unit from your hand for ${discount} less`, ids, { optional: true, ai: best, source: self.def.id })
        if (pick) g.playCard(p, pick, { discount })
      },
    },
  },
  {
    card: 'swu-ASH-111',
    name: 'Children of the Watch',
    text: '[When Played:] Create 2 Mandalorian tokens.',
    front: {
      whenPlayed: (g, self) => void g.createTokens(self.controller, 'Mandalorian', 2),
    },
  },
  {
    card: 'swu-ASH-113',
    name: 'Mandalorian Flagship',
    subtitle: 'Captured from the Empire',
    text: 'While you control a leader unit, this unit gains [Ambush].\nThis unit gets [+1/+0] for each other friendly [{Mandalorian}] unit.',
    front: {
      gives: (g, self, unit) => {
        if (unit.id !== self.id) return undefined
        const mandos = friendly(g, self, (u) => u.id !== self.id && g.hasTrait(u, 'Mandalorian')).length
        const leader = friendly(g, self, (u) => !!u.leader).length > 0
        return mandos || leader ? { power: mandos, ...(leader && { keywords: { ambush: true } }) } : undefined
      },
    },
  },
  {
    card: 'swu-ASH-119',
    name: 'Greef Karga',
    subtitle: 'Introductions are in Order',
    text: '[Action [[1], Arrow]:] If your base was attacked this phase, create a Mandalorian token.',
    front: {
      actions: [
        {
          label: 'create a Mandalorian token (your base was attacked this phase)',
          resources: 1,
          exhaust: true,
          can: (g, self) => g.attackedBase(self.controller).length > 0,
          run: (g, self) => {
            if (g.attackedBase(self.controller).length) g.createToken(self.controller, 'Mandalorian')
          },
        },
      ],
    },
  },
  {
    card: 'swu-ASH-120',
    name: 'Warrior of Clan Kryze',
    text: 'While you control another exhausted unit, this unit gains [Sentinel].',
    front: { gives: (g, self, unit) => (unit.id === self.id && friendly(g, self, (u) => u.id !== self.id && u.exhausted).length ? { keywords: { sentinel: true } } : undefined) },
  },
  {
    card: 'swu-ASH-121',
    name: 'Blurrg',
    text: '[Support]\n[Overwhelm]',
    front: { whenPlayed: (g, self) => support(g, self, { keywords: { overwhelm: true } }) },
  },
  {
    card: 'swu-ASH-122',
    name: 'Consortium StarViper',
    text: 'While you have the initiative, this unit gains [Restore 2].',
    front: { gives: (g, self, unit) => (unit.id === self.id && g.state.initiative === self.controller ? { keywords: { restore: 2 } } : undefined) },
  },
  {
    card: 'swu-ASH-123',
    name: 'Lang',
    subtitle: 'Arrogant Mercenary',
    text: '[Action [Arrow]:] This unit deals damage equal to his power to a ground unit.',
    front: {
      actions: [
        {
          label: 'deal damage equal to his power to a ground unit',
          exhaust: true,
          can: (g) => g.units((u) => u.arena === 'ground').length > 0,
          run: (g, self) => {
            const me = g.unit(self.id)
            if (!me) return
            const power = g.power(me)
            const ids = all(g, (u) => u.arena === 'ground')
            const foes = enemy(g, self, (u) => u.arena === 'ground')
            const pick = g.chooseOne(self.controller, `Lang: deal ${power} damage to a ground unit`, ids, { ai: bestHit(g, self, foes, power) ?? mostThreat(g, foes) ?? 'harm', firm: true, source: self.def.id })
            if (pick && power > 0) g.damage(pick, power, self)
          },
        },
      ],
    },
  },
  // --- ASH batch 5 (2026-12-13): 125-150 ---
  {
    card: 'swu-ASH-125',
    name: 'Stolen Eta Shuttle',
    text: '[Hidden]\nWhile you have the initiative, this unit gets [+2/+0].',
    front: { gives: (g, self, unit) => (unit.id === self.id && g.state.initiative === self.controller ? { power: 2 } : undefined) },
  },
  {
    card: 'swu-ASH-127',
    name: 'The Twins',
    subtitle: "We Don't Want War",
    text: '[When Played/On Attack:] You may give another friendly unit [Sentinel] for this phase.\n[When another friendly unit is defeated:] Heal 1 damage from your base.',
    front: {
      whenPlayed: twinsSentinel,
      onAttack: twinsSentinel,
      triggersIf: { whenFriendlyDefeated: (_g, self) => self.other !== self.id },
      whenFriendlyDefeated: (g, self) => {
        if (self.other !== self.id) g.heal(baseOf(self.controller), 1, self)
      },
    },
  },
  {
    card: 'swu-ASH-128',
    name: 'Bothan-5',
    subtitle: 'New Republic Prison Ship',
    text: '[When another friendly non-[{Vehicle}] unit is defeated:] You may have this unit capture that unit from your discard pile. Use this ability only once each round.',
    front: {
      triggersIf: { whenFriendlyDefeated: (g, self) => self.other !== self.id && !g.used(self) && !!self.otherDef && !self.otherDef.token && !self.otherDef.traits.includes('Vehicle') },
      whenFriendlyDefeated: (g, self) => {
        const me = g.unit(self.id)
        const p = self.controller
        const card = g.player(p).discard.find((c) => c.id === self.other)
        if (!me || !card || g.used(self)) return
        // The AI: a unit worth guarding (rescued later, it comes back)
        if (!g.may(p, `Bothan-5: capture ${g.def(card).name} from your discard pile?`, { yes: 'Capture', no: 'Skip', ai: g.def(card).cost >= 3, source: self.def.id })) return
        g.use(self)
        g.player(p).discard = g.player(p).discard.filter((c) => c !== card)
        me.captured = [...(me.captured ?? []), { id: card.id, def: card.def, owner: p }]
        g.log(`Bothan-5 captures ${g.def(card).name} from the discard pile`)
      },
    },
  },
  {
    card: 'swu-ASH-130',
    name: 'Fang Fighter Squadron',
    text: '[Support]',
    front: { whenPlayed: (g, self) => support(g, self) },
  },
  {
    card: 'swu-ASH-132',
    name: 'Queen Soruna',
    subtitle: 'Willing to Fight',
    text: '[When Played/On Attack:] You may reveal a unit from your hand. If you do, deal 3 damage to a unit with the same cost as the revealed unit.',
    front: { whenPlayed: soruna, onAttack: soruna },
  },
  {
    card: 'swu-ASH-134',
    name: "Warrior's Legacy",
    text: 'Attached unit gains: "[When Defeated:] Create a Mandalorian token."',
    front: { attachedWhenDefeated: (g, self) => void g.createToken(self.controller, 'Mandalorian') },
  },
  {
    card: 'swu-ASH-136',
    name: 'Display of Strength',
    text: 'Give a unit [+3/+3] for this phase.',
    front: {
      play: (g, self) => {
        const ids = all(g)
        const pick = g.chooseOne(self.controller, 'Display of Strength: give a unit +3/+3 for this phase', ids, { ai: mostThreat(g, friendly(g, self, (u) => !u.exhausted)) ?? mostThreat(g, friendly(g, self)) ?? 'help', firm: true, source: self.def.id })
        if (pick) g.buff(pick, 3, 3, 'phase')
      },
    },
  },
  {
    card: 'swu-ASH-137',
    name: 'Wipe Them Out',
    text: 'Attack with a unit. For this attack, you may deal its excess damage to another unit in the same arena.',
    front: {
      play: (g, self) => {
        const units = friendly(g, self, (u) => g.canAttack(u.id))
        const pick = g.chooseOne(self.controller, 'Wipe Them Out: attack with a unit; its excess damage may go to another unit in the same arena', units, { ai: 'help', source: self.def.id })
        if (!pick) return
        const arena = g.unit(pick)!.arena
        g.attackWith(pick, {
          excess: (g2, amount, defenderId) => {
            const ids = all(g2, (u) => u.arena === arena && u.id !== defenderId && u.id !== pick)
            if (!ids.length) return
            const foes = enemy(g2, self, (u) => u.arena === arena && u.id !== defenderId)
            const target = g2.chooseOne(self.controller, `Wipe Them Out: you may deal the ${amount} excess damage to another unit in the same arena`, ids, { optional: true, ai: bestHit(g2, self, foes, amount) ?? mostThreat(g2, foes) ?? 'none', source: self.def.id })
            if (target) g2.damage(target, amount, { ...self, id: pick, def: g2.def(g2.unit(pick) ?? { def: self.def.id }) })
          },
        })
      },
    },
  },
  {
    card: 'swu-ASH-138',
    name: 'Turning the Tide',
    text: 'Choose a unit. Deal 1 damage to it for each friendly unit.',
    front: {
      play: (g, self) => {
        const n = friendly(g, self).length
        const foes = enemy(g, self)
        const pick = g.chooseOne(self.controller, `Turning the Tide: deal ${n} damage to a unit`, all(g), { ai: bestHit(g, self, foes, n) ?? mostThreat(g, foes) ?? 'harm', firm: true, source: self.def.id })
        if (pick && n > 0) g.damage(pick, n, self)
      },
    },
  },
  {
    card: 'swu-ASH-139',
    name: 'Hold Them Off',
    text: 'Choose a friendly unit. That unit deals damage equal to its power divided as you choose among any number of units in its arena.',
    front: {
      play: (g, self) => {
        const units = friendly(g, self, (u) => g.power(u) > 0)
        const arenaFoes = (id: string) => enemy(g, self, (u) => u.arena === g.unit(id)!.arena)
        const ai = [...units].filter((id) => arenaFoes(id).length).sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))[0]
        const pick = g.chooseOne(self.controller, 'Hold Them Off: choose a friendly unit to deal damage equal to its power among units in its arena', units, { ai: ai ?? units[0], firm: true, source: self.def.id })
        if (!pick) return
        const u = g.unit(pick)!
        // Among the enemy units of its arena (its own side spared)
        divideAmongEnemies(g, { ...self, id: u.id, def: g.def(u) }, g.power(u), 'Hold Them Off', arenaFoes(pick))
      },
    },
  },
  {
    card: 'swu-ASH-140',
    name: 'Stronger Together',
    text: 'Create 2 Mandalorian tokens.',
    front: { play: (g, self) => void g.createTokens(self.controller, 'Mandalorian', 2) },
  },
  {
    card: 'swu-ASH-142',
    name: 'Mortar Trooper',
    text: '[Action [Arrow]:] Deal 1 damage to each of up to 3 ground units.',
    front: {
      actions: [
        {
          label: 'deal 1 damage to each of up to 3 ground units',
          exhaust: true,
          can: (g) => g.units((u) => u.arena === 'ground').length > 0,
          run: (g, self) => {
            const ids = all(g, (u) => u.arena === 'ground')
            const foes = enemy(g, self, (u) => u.arena === 'ground')
            const best = [...foes].sort((a, b) => left(g, a) - left(g, b) || threat(g, b) - threat(g, a)).slice(0, 3)
            const picks = g.choose(self.controller, 'Mortar Trooper: deal 1 damage to each of up to 3 ground units', ids, { min: 0, max: 3, ai: `ids:${best.join(',')}`, source: self.def.id })
            g.together(() => {
              for (const id of picks) if (g.unit(id)) g.damage(id, 1, self)
            })
          },
        },
      ],
    },
  },
  {
    card: 'swu-ASH-144',
    name: "Vane's Snub Fighter",
    subtitle: 'Brash and Proud',
    text: "[When a friendly unit's attack ends:] If it dealt combat damage to a base, give an Advantage token to this unit.",
    front: {
      triggersIf: { whenFriendlyAttackEnds: (_g, self) => (self.baseDamage ?? 0) > 0 },
      whenFriendlyAttackEnds: (g, self) => {
        if ((self.baseDamage ?? 0) > 0 && g.unit(self.id)) g.giveToken(self.id, 'Advantage')
      },
    },
  },
  {
    card: 'swu-ASH-149',
    name: 'Eviscerator',
    subtitle: 'Burn Them Away',
    text: 'Advantage tokens on friendly units lose all abilities.\n[When Played/On Attack:] Give 2 Advantage tokens to each other friendly unit.',
    front: {
      keepsAdvantage: true,
      whenPlayed: eviscerator,
      onAttack: eviscerator,
    },
  },
  {
    card: 'swu-ASH-150',
    name: 'Deadly Vulnerability',
    text: 'If attached unit would take damage, it takes twice as much damage instead.\nWhile attached unit is defending, the attacker loses [Overwhelm].',
    // damageUnit doubles it; the combat damage skips Overwhelm
    front: { vulnerable: true },
  },
  // --- ASH batch 6 (2026-12-13): 151-176 ---
  {
    card: 'swu-ASH-151',
    name: 'Operation Cinder',
    text: 'Deal 5 damage to your base. Then, deal 5 damage to each unit.',
    front: {
      play: (g, self) => {
        g.damage(baseOf(self.controller), 5, self)
        const ids = all(g)
        g.together(() => {
          for (const id of ids) if (g.unit(id)) g.damage(id, 5, self)
        })
      },
    },
  },
  {
    card: 'swu-ASH-154',
    name: 'Honorable Nite Owl',
    text: '[Support]\n[Raid 1]',
    front: { whenPlayed: (g, self) => support(g, self, { keywords: { raid: 1 } }) },
  },
  {
    card: 'swu-ASH-155',
    name: 'Grogu',
    subtitle: 'Yes. Yes. Yes.',
    text: '[When you take the initiative:] You may attack with a unit.',
    front: {
      whenYouTakeInitiative: (g, self) => {
        const units = friendly(g, self, (u) => g.canAttack(u.id))
        if (!units.length) return
        const pick = g.chooseOne(self.controller, 'Grogu: you may attack with a unit', units, { optional: true, ai: 'help', source: self.def.id })
        if (pick) g.attackWith(pick)
      },
    },
  },
  {
    card: 'swu-ASH-156',
    name: 'R5-D4',
    subtitle: 'Built for Adventure',
    text: '[Support]\n[On Attack:] Defeat all upgrades on the defending unit.',
    front: {
      whenPlayed: (g, self) => support(g, self, { onAttack: r5d4 }),
      onAttack: r5d4,
    },
  },
  {
    card: 'swu-ASH-158',
    name: 'Han Solo',
    subtitle: "It'll Work",
    text: '[Saboteur]\n[When Played:] Deal 3 damage to this unit. Give 3 Advantage tokens to a unit.',
    front: {
      whenPlayed: (g, self) => {
        if (g.unit(self.id)) g.damage(self.id, 3, self)
        advantageTo(g, self, 3, 'Han Solo: give 3 Advantage tokens to a unit', all(g))
      },
    },
  },
  {
    card: 'swu-ASH-160',
    name: 'Kachirho Militia',
    text: '[Hidden]\n[When an enemy ground unit attacks your base:] Ready this unit. Use this ability only once each round.',
    front: {
      triggersIf: { whenEnemyAttacks: (g, self) => !g.used(self) && self.attack?.target === 'base' && !!self.other && g.unit(self.other)?.arena === 'ground' && !!g.unit(self.id)?.exhausted },
      whenEnemyAttacks: (g, self) => {
        if (g.used(self) || !g.unit(self.id)?.exhausted) return
        g.use(self)
        g.ready(self.id)
      },
    },
  },
  {
    card: 'swu-ASH-161',
    name: 'Zeb Orrelios',
    subtitle: 'Fists Work Every Time',
    text: '[When Played:] Give 3 Advantage tokens to another unit.\n[When a friendly upgrade is defeated:] Deal 1 damage to a base.',
    front: {
      whenPlayed: (g, self) => advantageTo(g, self, 3, 'Zeb Orrelios: give 3 Advantage tokens to another unit', all(g, (u) => u.id !== self.id)),
      whenFriendlyUpgradeDefeated: (g, self) => {
        if (!g.unit(self.id)) return
        const foe = baseOf(g.other(self.controller))
        const pick = g.chooseOne(self.controller, 'Zeb Orrelios: deal 1 damage to a base', [foe, baseOf(self.controller)], { ai: foe, firm: true, source: self.def.id })
        if (pick) g.damage(pick, 1, self)
      },
    },
  },
  {
    card: 'swu-ASH-162',
    name: 'Rash Action',
    text: 'Attack with a unit. For this attack, it gets [+1/+0] and gains: "[When Attack Ends:] If this unit dealt combat damage to an opponent\'s base, that opponent discards a card."',
    front: {
      play: (g, self) => {
        const units = friendly(g, self, (u) => g.canAttack(u.id))
        const pick = g.chooseOne(self.controller, 'Rash Action: attack with a unit; it gets +1/+0', units, { ai: 'help', source: self.def.id })
        if (!pick) return
        g.attackWith(pick, {
          power: 1,
          whenAttackEnds: (g2, s2) => {
            if ((s2.baseDamage ?? 0) > 0) {
              const foe = g2.other(self.controller)
              g2.discardChosen(foe, Math.min(1, g2.player(foe).hand.length), 'Rash Action: discard a card from your hand', self.def.id)
            }
          },
        })
      },
    },
  },
  {
    card: 'swu-ASH-165',
    name: 'Clan Vizsla Soldier',
    text: '[When Defeated:] You may defeat an upgrade.',
    front: {
      whenDefeated: (g, self) => {
        const ups = g.upgrades()
        if (!ups.length) return
        const theirs = ups.filter((u) => u.controller !== self.controller).sort((a, b) => Number(!!g.def(a).token) - Number(!!g.def(b).token))
        const pick = g.chooseOne(self.controller, 'Clan Vizsla Soldier: you may defeat an upgrade', ups.map((u) => u.id), { optional: true, ai: theirs[0]?.id ?? 'none', source: self.def.id })
        if (pick) g.defeatUpgrade(pick)
      },
    },
  },
  {
    card: 'swu-ASH-167',
    name: 'Flarestar Attack Shuttle',
    text: '[When Played/When Defeated:] You may give an Advantage token to a unit.',
    front: {
      whenPlayed: (g, self) => advantageTo(g, self, 1, 'Flarestar Attack Shuttle: you may give an Advantage token to a unit', all(g), true),
      whenDefeated: (g, self) => advantageTo(g, self, 1, 'Flarestar Attack Shuttle: you may give an Advantage token to a unit', all(g), true),
    },
  },
  {
    card: 'swu-ASH-169',
    name: 'Axe Woves',
    subtitle: 'Undaunted',
    text: '[When you draw 1 or more cards:] Give an Advantage token to this unit.',
    front: {
      whenYouDraw: (g, self) => {
        if (g.unit(self.id)) g.giveToken(self.id, 'Advantage')
      },
    },
  },
  {
    card: 'swu-ASH-170',
    name: 'Desert Sharpshooter',
    text: '[When Played:] You may deal 2 damage to an upgraded ground unit.',
    front: {
      whenPlayed: (g, self) => {
        const ids = all(g, (u) => u.arena === 'ground' && u.upgrades.length > 0)
        if (!ids.length) return
        const foes = enemy(g, self, (u) => u.arena === 'ground' && u.upgrades.length > 0)
        const pick = g.chooseOne(self.controller, 'Desert Sharpshooter: you may deal 2 damage to an upgraded ground unit', ids, { optional: true, ai: bestHit(g, self, foes, 2) ?? mostThreat(g, foes) ?? 'none', source: self.def.id })
        if (pick) g.damage(pick, 2, self)
      },
    },
  },
  {
    card: 'swu-ASH-171',
    name: 'Pegasus Tri-Wing',
    text: '[When Played:] You may defeat a friendly upgrade. If you do, ready this unit.',
    front: {
      whenPlayed: (g, self) => {
        // Friendly: a token on a friendly unit, a card upgrade its player played (on an enemy unit too)
        const mine = g.upgrades().filter((u) => (g.def(u).token ? u.controller : u.owner) === self.controller)
        if (!mine.length) return
        // The AI: a Weakness token first (its -1/-1 gone: the user, 2026-12-13), else an Advantage
        // token (gone at its unit's next attack anyway), else a Shield
        const token = (name: string) => mine.find((u) => g.def(u).token && g.def(u).name === name)
        const spare = token('Weakness') ?? token('Advantage') ?? token('Shield')
        const pick = g.chooseOne(self.controller, 'Pegasus Tri-Wing: you may defeat a friendly upgrade to ready this unit', mine.map((u) => u.id), { optional: true, ai: spare?.id ?? 'none', source: self.def.id })
        if (!pick) return
        g.defeatUpgrade(pick)
        if (g.unit(self.id)) g.ready(self.id)
      },
    },
  },
  {
    card: 'swu-ASH-172',
    name: 'Razor Crest',
    subtitle: 'Outfitted Armament',
    text: '[Saboteur]\n[On Attack:] You may discard a card from your hand. If you do, this unit gets [+1/+0] for this attack.',
    front: {
      onAttack: (g, self) => {
        const p = self.controller
        const hand = g.player(p).hand
        if (!hand.length) return
        // The AI: with a big hand only
        const pick = g.chooseOne(p, 'Razor Crest: you may discard a card from your hand for +1/+0 this attack', hand.map((c) => c.id), { optional: true, ai: hand.length >= 5 ? 'discard' : 'none', source: self.def.id })
        if (!pick) return
        g.discard(p, pick)
        if (g.unit(self.id)) g.buff(self.id, 1, 0, 'attack')
      },
    },
  },
  {
    card: 'swu-ASH-174',
    name: 'StarFortress Heavy Bomber',
    text: '[When Played:] You may deal 6 damage to a non-[{Unique}] ground unit.',
    front: {
      whenPlayed: (g, self) => {
        const fits = (u: UnitState) => u.arena === 'ground' && !g.def(u).unique
        const ids = all(g, fits)
        if (!ids.length) return
        const foes = enemy(g, self, fits)
        const pick = g.chooseOne(self.controller, 'StarFortress Heavy Bomber: you may deal 6 damage to a non-unique ground unit', ids, { optional: true, ai: bestHit(g, self, foes, 6) ?? mostThreat(g, foes) ?? 'none', source: self.def.id })
        if (pick) g.damage(pick, 6, self)
      },
    },
  },
  {
    card: 'swu-ASH-176',
    name: 'Imposing Scout Walker',
    text: "[When Played:] You may deal 3 damage to a ground unit. If it's defeated this way, give 3 Advantage tokens to this unit.",
    front: {
      whenPlayed: (g, self) => {
        const ids = all(g, (u) => u.arena === 'ground' && u.id !== self.id)
        if (!ids.length) return
        const foes = enemy(g, self, (u) => u.arena === 'ground')
        const pick = g.chooseOne(self.controller, 'Imposing Scout Walker: you may deal 3 damage to a ground unit', ids, { optional: true, ai: bestHit(g, self, foes, 3) ?? mostThreat(g, foes) ?? 'none', source: self.def.id })
        if (!pick) return
        g.damage(pick, 3, self)
        if (!g.unit(pick) && g.unit(self.id)) g.giveToken(self.id, 'Advantage', 3)
      },
    },
  },
  // --- ASH batch 7 (2026-12-13): 177-200 ---
  {
    card: 'swu-ASH-177',
    name: 'Onyx Cinder',
    subtitle: 'Adventure Awaits',
    text: '[Hidden]\nOther friendly units gain [Hidden].',
    front: { gives: (g, self, unit) => (unit.id !== self.id && g.controller(unit) === self.controller ? { keywords: { hidden: true } } : undefined) },
  },
  {
    card: 'swu-ASH-178',
    name: 'Knobby White Ice Spider',
    text: '[Hidden]\n[When Played:] For each enemy unit, give an Advantage token to this unit.',
    front: {
      whenPlayed: (g, self) => {
        const n = enemy(g, self).length
        if (n && g.unit(self.id)) g.giveToken(self.id, 'Advantage', n)
      },
    },
  },
  {
    card: 'swu-ASH-180',
    name: 'Bokken Saber',
    text: 'Attach to a non-[{Vehicle}] unit.\nAttached unit gains: "[When Attack Ends:] Give an Advantage token to this unit."',
    front: {
      attachedWhenAttackEnds: (g, self) => {
        if (g.unit(self.id)) g.giveToken(self.id, 'Advantage')
      },
    },
  },
  {
    card: 'swu-ASH-182',
    name: 'Unfettered Ambition',
    text: '[When Played:] For each upgrade on attached unit not named Advantage, give an Advantage token to attached unit.',
    front: {
      whenPlayed: (g, self) => {
        const host = self.attachedTo ? g.unit(self.attachedTo) : undefined
        if (!host) return
        const n = host.upgrades.filter((u) => g.def(u).name !== 'Advantage').length
        if (n) g.giveToken(host.id, 'Advantage', n)
      },
    },
  },
  {
    card: 'swu-ASH-184',
    name: 'Follow Me',
    text: 'Attack with a unit. After completing the attack, give 3 Advantage tokens to a unit.',
    front: {
      play: (g, self) => {
        const units = friendly(g, self, (u) => g.canAttack(u.id))
        const pick = g.chooseOne(self.controller, 'Follow Me: attack with a unit (then give 3 Advantage tokens to a unit)', units, { ai: 'help', source: self.def.id })
        if (pick) g.attackWith(pick)
        advantageTo(g, self, 3, 'Follow Me: give 3 Advantage tokens to a unit', all(g))
      },
    },
  },
  {
    card: 'swu-ASH-185',
    name: 'Intimidation',
    text: 'If you control a unit with 4 or more power, draw 2 cards.',
    front: {
      play: (g, self) => {
        if (friendly(g, self, (u) => g.power(u) >= 4).length) g.draw(self.controller, 2)
      },
    },
  },
  {
    card: 'swu-ASH-186',
    name: 'Treacherous Minefield',
    text: 'Choose an arena. For this phase, each unit in that arena gains: "[On Attack:] Deal 2 damage to this unit."',
    front: {
      play: (g, self) => {
        // The AI: the arena where the opponent has more power ready to attack
        const ready = (q: PlayerId, arena: string) => g.units((u) => g.controller(u) === q && u.arena === arena && !u.exhausted).reduce((n, u) => n + g.power(u), 0)
        const foe = g.other(self.controller)
        const gap = (arena: string) => ready(foe, arena) - ready(self.controller, arena)
        const ai = gap('space') > gap('ground') ? 1 : 0
        const arena = (['ground', 'space'] as const)[g.option(self.controller, 'Treacherous Minefield: choose an arena', ['Ground', 'Space'], { ai, firm: true, source: self.def.id })]
        const units = g.units((u) => u.arena === arena).map((u) => u.id)
        g.state.minefields = [...(g.state.minefields ?? []).filter((m) => m.phase === g.state.phaseCount), { units, phase: g.state.phaseCount, amount: 2, name: 'Treacherous Minefield' }]
        g.log(`Treacherous Minefield: each ${arena} unit takes 2 damage as it attacks this phase`)
      },
    },
  },
  {
    card: 'swu-ASH-187',
    name: 'Reckoning',
    text: 'Deal damage to a unit equal to the total amount of damage on all units you control.',
    front: {
      play: (g, self) => {
        const n = friendly(g, self).reduce((sum, id) => sum + g.unit(id)!.damage, 0)
        const foes = enemy(g, self)
        const pick = g.chooseOne(self.controller, `Reckoning: deal ${n} damage to a unit`, all(g), { ai: bestHit(g, self, foes, n) ?? mostThreat(g, foes) ?? 'harm', firm: true, source: self.def.id })
        if (pick && n > 0) g.damage(pick, n, self)
      },
    },
  },
  {
    card: 'swu-ASH-188',
    name: 'Galvanized Leap',
    text: 'Ready a unit that was damaged this phase.',
    front: {
      play: (g, self) => {
        const ids = all(g, (u) => u.damagedPhase === g.state.phaseCount)
        if (!ids.length) return
        const mine = friendly(g, self, (u) => u.damagedPhase === g.state.phaseCount && u.exhausted)
        const pick = g.chooseOne(self.controller, 'Galvanized Leap: ready a unit that was damaged this phase', ids, { ai: mostThreat(g, mine) ?? 'help', firm: true, source: self.def.id })
        if (pick) g.ready(pick)
      },
    },
  },
  {
    card: 'swu-ASH-189',
    name: "Emperor's Messenger",
    text: '[Support]\n[On Attack:] Ready a resource.',
    front: {
      whenPlayed: (g, self) => support(g, self, { onAttack: (g2, s2) => g2.readyResource(s2.controller) }),
      onAttack: (g, self) => g.readyResource(self.controller),
    },
  },
  {
    card: 'swu-ASH-191',
    name: "Shin Hati's Fiend Fighter",
    subtitle: 'Compact and Agile',
    text: "[When Defeated:] You may give 2 Advantage tokens to a unit. If this unit wasn't defeated by combat damage, you may give 3 Advantage tokens to that unit instead.",
    front: {
      whenDefeated: (g, self) => {
        const n = self.byCombat ? 2 : 3
        advantageTo(g, self, n, `Shin Hati's Fiend Fighter: you may give ${n} Advantage tokens to a unit`, all(g), true)
      },
    },
  },
  {
    card: 'swu-ASH-195',
    name: 'Helgait',
    subtitle: 'Dooku Was a Visionary',
    text: "[When Defeated:] You may distribute a number of Advantage tokens equal to this unit's power among friendly units.",
    front: {
      whenDefeated: (g, self) => {
        const n = self.def.power
        const ids = friendly(g, self, (u) => u.id !== self.id)
        if (!ids.length || n <= 0) return
        // One at a time: the AI spreads them on its ready units hitting hardest
        for (let i = 0; i < n; i++) {
          const open = friendly(g, self, (u) => u.id !== self.id)
          const ready = open.filter((id) => !g.unit(id)!.exhausted)
          const best = [...(ready.length ? ready : open)].sort((a, b) => g.tokens(a, 'Advantage') - g.tokens(b, 'Advantage') || threat(g, b) - threat(g, a))[0]
          const pick = g.chooseOne(self.controller, `Helgait: you may give an Advantage token to a friendly unit (${n - i} left)`, open, { optional: true, ai: best ?? 'none', source: self.def.id })
          if (!pick) break
          g.giveToken(pick, 'Advantage')
        }
      },
    },
  },
  {
    card: 'swu-ASH-196',
    name: "Gorian Shard's Corsair",
    subtitle: 'Pirate Warship',
    text: 'Damage dealt by friendly [{Underworld}] cards is unpreventable.\n[When Played/On Attack:] You may deal 2 damage to a unit.',
    front: {
      underworldUnpreventable: true,
      whenPlayed: corsair,
      onAttack: corsair,
    },
  },
  {
    card: 'swu-ASH-197',
    name: 'Executor',
    subtitle: 'Final Destruction of the Alliance',
    text: 'This unit gets [+1/+0] for each upgrade on other friendly units.\n[When Played:] Give an Advantage token to each other friendly unit.',
    front: {
      gives: (g, self, unit) => {
        if (unit.id !== self.id) return undefined
        const n = friendly(g, self, (u) => u.id !== self.id).reduce((sum, id) => sum + g.unit(id)!.upgrades.length, 0)
        return n ? { power: n } : undefined
      },
      whenPlayed: (g, self) => {
        for (const id of friendly(g, self, (u) => u.id !== self.id)) g.giveToken(id, 'Advantage')
      },
    },
  },
  {
    card: 'swu-ASH-199',
    name: 'There Is No Conflict',
    text: "[When Played:] Return any number of other upgrades on attached unit to their owners' hands.",
    front: {
      whenPlayed: (g, self) => {
        const host = self.attachedTo ? g.unit(self.attachedTo) : undefined
        if (!host) return
        const ups = host.upgrades.filter((u) => u.id !== self.id)
        if (!ups.length) return
        // The AI: the opponent's upgrades on its unit, or the upgrades on an enemy unit
        const mine = g.controller(host) === self.controller
        const ai = ups.filter((u) => (mine ? (g.def(u).token ? false : u.owner !== self.controller) : true)).map((u) => u.id)
        const picks = g.choose(self.controller, "There Is No Conflict: return any number of other upgrades on attached unit to their owners' hands", ups.map((u) => u.id), { min: 0, max: ups.length, ai: `ids:${ai.join(',')}`, source: self.def.id })
        for (const id of picks) if (g.unit(host.id)?.upgrades.some((u) => u.id === id)) g.upgradeToHand(id)
      },
    },
  },
  {
    card: 'swu-ASH-200',
    name: 'Rehabilitation',
    text: 'Choose a non-leader unit. Give that unit [-3/-0] for this phase, then take control of it. At the start of the regroup phase, its owner takes control of it.',
    front: {
      play: (g, self) => {
        const ids = all(g, (u) => !u.leader)
        if (!ids.length) return
        const foes = enemy(g, self, (u) => !u.leader)
        const pick = g.chooseOne(self.controller, 'Rehabilitation: choose a non-leader unit (-3/-0 this phase, then you take control of it until the regroup phase)', ids, { ai: mostThreat(g, foes) ?? 'harm', firm: true, source: self.def.id })
        if (!pick) return
        g.buff(pick, -3, 0, 'phase')
        g.takeControl(pick, self.controller, true)
      },
    },
  },
  // --- ASH batch 8 (2026-12-13): 201-229 ---
  {
    card: 'swu-ASH-202',
    name: 'Carson Teva',
    subtitle: "There's Something Going On",
    text: '[Support]\nWhile attacking, this unit deals combat damage before the defender.',
    front: {
      whenPlayed: (g, self) => support(g, self, { keywords: { firstStrike: true } }),
      gives: (g, self, unit) => (unit.id === self.id && g.state.attack?.attacker === unit.id ? { keywords: { firstStrike: true } } : undefined),
    },
  },
  {
    card: 'swu-ASH-204',
    name: 'Blade Three',
    subtitle: 'Bane of the Devastator',
    text: '[When your base is dealt damage:] Give an Advantage token to this unit.',
    front: {
      whenYourBaseDamaged: (g, self) => {
        if (g.unit(self.id)) g.giveToken(self.id, 'Advantage')
      },
    },
  },
  {
    card: 'swu-ASH-205',
    name: 'Inspiring Veteran',
    text: '[When Played:] Give an Advantage token to each of up to 3 exhausted units.',
    front: {
      whenPlayed: (g, self) => {
        const ids = all(g, (u) => u.exhausted)
        if (!ids.length) return
        // The AI: its own exhausted units (they defend better)
        const mine = friendly(g, self, (u) => u.exhausted).sort((a, b) => threat(g, b) - threat(g, a)).slice(0, 3)
        const picks = g.choose(self.controller, 'Inspiring Veteran: give an Advantage token to each of up to 3 exhausted units', ids, { min: 0, max: 3, ai: `ids:${mine.join(',')}`, source: self.def.id })
        for (const id of picks) if (g.unit(id)) g.giveToken(id, 'Advantage')
      },
    },
  },
  {
    card: 'swu-ASH-210',
    name: 'DDC Defender',
    text: 'Attach to a non-[{Vehicle}] unit.\nAttached unit gains: "[On Defense:] You may deal 1 damage to a unit in this unit\'s arena and exhaust it."',
    front: {
      attachedWhenDefending: (g, self) => {
        const host = self.attachedTo ? g.unit(self.attachedTo) : undefined
        if (!host) return
        const ids = all(g, (u) => u.arena === host.arena)
        const foes = enemy(g, self, (u) => u.arena === host.arena && !u.exhausted)
        const pick = g.chooseOne(self.controller, 'DDC Defender: you may deal 1 damage to a unit in its arena and exhaust it', ids, { optional: true, ai: mostThreat(g, foes) ?? 'none', source: self.def.id })
        if (!pick) return
        g.damage(pick, 1, self)
        if (g.unit(pick)) g.exhaust(pick)
      },
    },
  },
  {
    card: 'swu-ASH-211',
    name: 'Fateful Goodbye',
    text: 'If a friendly unit left play this phase, distribute 3 Advantage tokens among friendly units. If a friendly leader unit left play this phase, distribute 5 Advantage tokens instead.',
    // Left play: defeated (a unit returned to hand isn't counted)
    front: {
      play: (g, self) => {
        const p = self.controller
        const n = g.fellThisPhase(p, (d) => d.type === 'leader') ? 5 : g.fellThisPhase(p, (d) => d.type === 'unit' || d.type === 'leader' || !!d.token) ? 3 : 0
        for (let i = 0; i < n; i++) {
          const open = friendly(g, self)
          if (!open.length) break
          const ready = open.filter((id) => !g.unit(id)!.exhausted)
          const best = [...(ready.length ? ready : open)].sort((a, b) => g.tokens(a, 'Advantage') - g.tokens(b, 'Advantage') || threat(g, b) - threat(g, a))[0]
          const pick = g.chooseOne(p, `Fateful Goodbye: give an Advantage token to a friendly unit (${n - i} left)`, open, { ai: best, firm: true, source: self.def.id })
          if (!pick) break
          g.giveToken(pick, 'Advantage')
        }
      },
    },
  },
  {
    card: 'swu-ASH-212',
    name: 'Peli Motto',
    subtitle: 'You Bring the Cash?',
    text: '[Shielded]\nIgnore the aspect penalties of the first non‑unit card you play each phase.',
    // aspectPenalty reads her
    front: {},
  },
  {
    card: 'swu-ASH-214',
    name: 'Amnesty Officer',
    text: '[When Played:] You may exhaust a unit with one or more [keywords].',
    front: {
      whenPlayed: (g, self) => {
        const has = (u: UnitState) => Object.values(g.keywords(u)).some((v) => v !== undefined && v !== false && v !== 0)
        const ids = all(g, has)
        if (!ids.length) return
        const pick = g.chooseOne(self.controller, 'Amnesty Officer: you may exhaust a unit with one or more keywords', ids, { optional: true, ai: mostThreat(g, enemy(g, self, (u) => has(u) && !u.exhausted)) ?? 'none', source: self.def.id })
        if (pick) g.exhaust(pick)
      },
    },
  },
  {
    card: 'swu-ASH-215',
    name: 'Flanking TIE Interceptor',
    text: '[Support]',
    front: { whenPlayed: (g, self) => support(g, self) },
  },
  {
    card: 'swu-ASH-216',
    name: 'Mandalorian Scout',
    text: '[When Defeated:] Exhaust a ready friendly resource.',
    front: {
      whenDefeated: (g, self) => {
        const r = g.player(self.controller).resources.find((x) => !x.exhausted)
        if (!r) return
        r.exhausted = true
        g.log(`Mandalorian Scout exhausts a resource of ${g.player(self.controller).name}`)
      },
    },
  },
  {
    card: 'swu-ASH-217',
    name: "Mayor's Majordomo",
    subtitle: 'No Problem Groveling',
    text: '[Action [Arrow, discard a card from your hand]:] Exhaust a unit.',
    front: {
      actions: [
        {
          label: 'discard a card from your hand to exhaust a unit',
          exhaust: true,
          can: (g, self) => g.player(self.controller).hand.length > 0 && g.units((u) => !u.exhausted && u.id !== self.id).length > 0,
          run: (g, self) => {
            g.discardChosen(self.controller, 1, "Mayor's Majordomo: discard a card from your hand", self.def.id)
            const ids = all(g, (u) => !u.exhausted)
            const pick = g.chooseOne(self.controller, "Mayor's Majordomo: exhaust a unit", ids, { ai: mostThreat(g, enemy(g, self, (u) => !u.exhausted)) ?? ids[0], firm: true, source: self.def.id })
            if (pick) g.exhaust(pick)
          },
        },
      ],
    },
  },
  {
    card: 'swu-ASH-218',
    name: 'Ferry Droid',
    text: '[When Played:] Give 4 Advantage tokens to this unit.',
    front: {
      whenPlayed: (g, self) => {
        if (g.unit(self.id)) g.giveToken(self.id, 'Advantage', 4)
      },
    },
  },
  {
    card: 'swu-ASH-220',
    name: 'Remnant Lookouts',
    text: "[When Played:] Look at an opponent's hand. You may discard a card from it. If you do, they draw a card.",
    front: {
      whenPlayed: (g, self) => {
        const foe = g.other(self.controller)
        const hand = g.player(foe).hand
        if (!hand.length) return
        g.log(`${g.player(self.controller).name} looks at ${g.player(foe).name}'s hand: ${hand.map((c) => g.def(c).name).join(', ')}`, self.controller)
        // The AI: their dearest card
        const best = [...hand].sort((a, b) => g.def(b).cost - g.def(a).cost)[0]
        const pick = g.chooseOne(self.controller, "Remnant Lookouts: you may discard a card from the opponent's hand (they draw a card)", hand.map((c) => c.id), { optional: true, ai: g.def(best).cost >= 4 ? best.id : 'none', source: self.def.id })
        if (!pick) return
        g.discard(foe, pick)
        g.draw(foe, 1)
      },
    },
  },
  {
    card: 'swu-ASH-221',
    name: 'Helix Starfighter',
    text: '[When Played:] If an opponent controls a space unit, give a Shield token to this unit. Otherwise, give 2 Advantage tokens to this unit.',
    front: {
      whenPlayed: (g, self) => {
        if (!g.unit(self.id)) return
        if (enemy(g, self, (u) => u.arena === 'space').length) g.giveToken(self.id, 'Shield')
        else g.giveToken(self.id, 'Advantage', 2)
      },
    },
  },
  {
    card: 'swu-ASH-223',
    name: 'Halo',
    subtitle: 'Not According to Plan',
    text: '[Support]\n[When Attack Ends:] If the defending unit was defeated, give a Shield token to this unit.',
    front: {
      whenPlayed: (g, self) => support(g, self, { whenAttackEnds: haloShield }),
      whenAttackEnds: haloShield,
    },
  },
  {
    card: 'swu-ASH-226',
    name: "Qi'ra",
    subtitle: 'Master of Teräs Käsi',
    text: 'This unit gets [-1/-0] for each card in your hand.\n[When Played:] You may discard a card from your hand. If you do, deal 3 damage to a unit.',
    front: {
      gives: (g, self, unit) => (unit.id === self.id && g.player(self.controller).hand.length ? { power: -g.player(self.controller).hand.length } : undefined),
      whenPlayed: (g, self) => {
        const p = self.controller
        const hand = g.player(p).hand
        if (!hand.length) return
        const foes = enemy(g, self)
        const aim = bestHit(g, self, foes, 3) ?? mostThreat(g, foes)
        const pick = g.chooseOne(p, "Qi'ra: you may discard a card from your hand to deal 3 damage to a unit", hand.map((c) => c.id), { optional: true, ai: aim ? 'discard' : 'none', source: self.def.id })
        if (!pick) return
        g.discard(p, pick)
        const target = g.chooseOne(p, "Qi'ra: deal 3 damage to a unit", all(g), { ai: aim ?? 'harm', firm: true, source: self.def.id })
        if (target) g.damage(target, 3, self)
      },
    },
  },
  {
    card: 'swu-ASH-227',
    name: 'Heightened Awareness',
    text: 'Attached unit gains: "[When the regroup phase starts:] Give an Advantage token to this unit."',
    front: {
      regroupStart: (g, self) => {
        if (self.attachedTo && g.unit(self.attachedTo)) g.giveToken(self.attachedTo, 'Advantage')
      },
    },
  },
  {
    card: 'swu-ASH-229',
    name: 'Camtono',
    text: 'Attached unit gains: "[When Attack Ends:] Look at the top card of your deck. If it costs 2 or less, you may play it for free."',
    front: {
      attachedWhenAttackEnds: (g, self) => {
        const p = self.controller
        const top = g.top(p, 1)[0]
        if (!top) return
        g.log(`Camtono: ${g.player(p).name} looks at the top card of their deck`, p)
        if (g.def(top).cost <= 2) g.mayPlay(p, top.id, `Camtono: play ${g.def(top).name} for free?`, { free: true, source: self.def.id })
      },
    },
  },
  // --- ASH batch 9 (2026-12-13): 230-264, the last of ASH ---
  {
    card: 'swu-ASH-230',
    name: 'Improvised Identity',
    text: 'Attach to a ground unit.\nAttached unit gains: "[Action:] Search the top 3 cards of your deck for a ground unit and discard it. Then, you may attack with this unit. For this attack, this unit gains the discarded unit\'s abilities. Use this ability only once each round."',
    // The discarded unit's abilities: its keywords, On Attack and When Attack Ends
    front: {
      actions: [
        {
          label: 'search the top 3 cards for a ground unit to discard, then you may attack gaining its abilities',
          can: (g, self) => !g.used(self) && g.player(self.controller).deck.length > 0,
          run: (g, self) => {
            const host = self.attachedTo ? g.unit(self.attachedTo) : undefined
            if (!host || g.used(self)) return
            g.use(self)
            const p = self.controller
            const top = g.top(p, 3)
            const found = top.filter((c) => g.def(c).type === 'unit' && g.def(c).arena === 'ground').map((c) => c.id)
            const best = [...found].sort((a, b) => g.def(g.card(b)!).power - g.def(g.card(a)!).power)[0]
            const pick = g.chooseOne(p, 'Improvised Identity: search the top 3 cards of your deck for a ground unit to discard', found, { ai: best, firm: true, source: self.def.id, seen: top.map((c) => c.id) })
            if (pick) g.mill(p, pick)
            g.shuffleToBottom(p, top.filter((c) => c.id !== pick).map((c) => c.id))
            if (!g.canAttack(host.id)) return
            if (!g.may(p, `Improvised Identity: attack with ${g.name(host.id)}?`, { yes: 'Attack', no: 'Skip', ai: true, source: self.def.id })) return
            const d = pick ? g.def(g.card(pick)!) : undefined
            const script = d ? abilitiesOf(d, 'front') : undefined
            if (d && Object.keys(d.keywords).length) g.grant(host.id, d.keywords, 'attack', self.def.id)
            g.attackWith(host.id, { ...(script?.onAttack && { onAttack: script.onAttack }), ...(script?.whenAttackEnds && { whenAttackEnds: script.whenAttackEnds }) })
          },
        },
      ],
    },
  },
  {
    card: 'swu-ASH-231',
    name: 'Diplomatic Pageantry',
    text: 'Exhaust a friendly unit and an enemy unit. If you do, give 2 Advantage tokens to that friendly unit.',
    front: {
      play: (g, self) => {
        const mine = friendly(g, self, (u) => !u.exhausted)
        const theirs = enemy(g, self, (u) => !u.exhausted)
        if (!mine.length || !theirs.length) return
        const a = g.chooseOne(self.controller, 'Diplomatic Pageantry: exhaust a friendly unit', mine, { ai: [...mine].sort((x, y) => threat(g, x) - threat(g, y))[0], firm: true, source: self.def.id })
        const b = g.chooseOne(self.controller, 'Diplomatic Pageantry: exhaust an enemy unit', theirs, { ai: mostThreat(g, theirs) ?? theirs[0], firm: true, source: self.def.id })
        if (!a || !b) return
        g.exhaust(a)
        g.exhaust(b)
        g.giveToken(a, 'Advantage', 2)
      },
    },
  },
  {
    card: 'swu-ASH-232',
    name: 'Full of Surprises',
    text: "Return an upgrade that costs 2 or less to its owner's hand.\nGive a Shield token to a unit.",
    front: {
      play: (g, self) => {
        const ups = g.upgrades().filter((u) => !g.def(u).token && g.def(u).cost <= 2)
        if (ups.length) {
          const theirs = ups.filter((u) => u.owner !== self.controller)
          const pick = g.chooseOne(self.controller, "Full of Surprises: return an upgrade that costs 2 or less to its owner's hand", ups.map((u) => u.id), { ai: theirs[0]?.id ?? ups[0].id, firm: true, source: self.def.id })
          if (pick) g.upgradeToHand(pick)
        }
        const ids = all(g)
        if (!ids.length) return
        const pick = g.chooseOne(self.controller, 'Full of Surprises: give a Shield token to a unit', ids, { ai: mostThreat(g, friendly(g, self)) ?? 'help', firm: true, source: self.def.id })
        if (pick) g.giveToken(pick, 'Shield')
      },
    },
  },
  {
    card: 'swu-ASH-233',
    name: 'Keep Them Talking',
    text: 'Exhaust up to 2 units that each cost 3 or less.',
    front: {
      play: (g, self) => {
        const ids = all(g, (u) => g.cost(u) <= 3 && !u.exhausted)
        if (!ids.length) return
        const best = enemy(g, self, (u) => g.cost(u) <= 3 && !u.exhausted).sort((a, b) => threat(g, b) - threat(g, a)).slice(0, 2)
        const picks = g.choose(self.controller, 'Keep Them Talking: exhaust up to 2 units that each cost 3 or less', ids, { min: 0, max: 2, ai: `ids:${best.join(',')}`, source: self.def.id })
        for (const id of picks) g.exhaust(id)
      },
    },
  },
  {
    card: 'swu-ASH-234',
    name: 'Masterstroke',
    text: 'Attack with a unit. It gets [+1/+0] for this attack for each unit the defending player controls in its arena.',
    front: {
      play: (g, self) => {
        const units = friendly(g, self, (u) => g.canAttack(u.id))
        const n = (id: string) => enemy(g, self, (u) => u.arena === g.unit(id)!.arena).length
        const pick = g.chooseOne(self.controller, 'Masterstroke: attack with a unit; +1/+0 for each enemy unit in its arena', units, { ai: [...units].sort((a, b) => n(b) - n(a) || threat(g, b) - threat(g, a))[0] ?? 'help', source: self.def.id })
        if (pick) g.attackWith(pick, { power: n(pick) })
      },
    },
  },
  {
    card: 'swu-ASH-235',
    name: 'Sense Through the Force',
    text: 'Choose a number, then search the top 5 cards of your deck for a card, reveal it, and draw it. If its cost is the chosen number, you may give 3 Advantage tokens to a [{Force}] unit.',
    front: {
      play: (g, self) => {
        const p = self.controller
        const costs = Array.from({ length: 11 }, (_, i) => String(i))
        // The AI: the cost most cards in its deck have
        const deck = g.player(p).deck
        const tally = costs.map((c) => deck.filter((x) => g.def(x).cost === Number(c)).length)
        const chosen = g.option(p, 'Sense Through the Force: choose a number', costs, { ai: tally.indexOf(Math.max(...tally)), firm: true, source: self.def.id })
        const pick = searchDeck(g, self, 5, () => true, 'a card')
        if (!pick || g.def(g.card(pick)!).cost !== chosen) return
        g.log(`Sense Through the Force: its cost is ${chosen}`, p)
        const ids = all(g, (u) => g.hasTrait(u, 'Force'))
        if (!ids.length) return
        const mine = friendly(g, self, (u) => g.hasTrait(u, 'Force'))
        const target = g.chooseOne(p, 'Sense Through the Force: you may give 3 Advantage tokens to a Force unit', ids, { optional: true, ai: mostThreat(g, mine) ?? 'none', source: self.def.id })
        if (target) g.giveToken(target, 'Advantage', 3)
      },
    },
  },
  {
    card: 'swu-ASH-237',
    name: 'Mouse Droid',
    text: '[Raid 1]\n[When Played:] The next [{Imperial}] unit you play this phase costs [1] less.',
    front: { whenPlayed: (g, self) => g.discountNext(self.controller, 'unit:Imperial', 1) },
  },
  {
    card: 'swu-ASH-238',
    name: 'Attendant Navigator',
    text: '[When Played:] You may give 2 Advantage tokens to a space unit.',
    front: { whenPlayed: (g, self) => advantageTo(g, self, 2, 'Attendant Navigator: you may give 2 Advantage tokens to a space unit', all(g, (u) => u.arena === 'space'), true) },
  },
  {
    card: 'swu-ASH-240',
    name: 'Mandalorian Super Commandos',
    text: 'While you control a leader unit, this unit gets [+2/+0].',
    front: { gives: (g, self, unit) => (unit.id === self.id && friendly(g, self, (u) => !!u.leader).length ? { power: 2 } : undefined) },
  },
  {
    card: 'swu-ASH-241',
    name: "Marrok's Fiend Fighter",
    subtitle: 'Formidable Pursuer',
    text: '[Support]\n[Overwhelm]\nThis unit gets [+2/+0] while attacking a damaged unit.',
    front: {
      whenPlayed: (g, self) => support(g, self, { keywords: { overwhelm: true } }),
      gives: (g, self, unit) => {
        const a = g.state.attack
        const target = a && a.attacker === unit.id && a.target !== 'base' ? g.unit(a.target) : undefined
        return unit.id === self.id && target && target.damage > 0 ? { power: 2 } : undefined
      },
    },
  },
  {
    card: 'swu-ASH-243',
    name: 'Darth Vader',
    subtitle: 'Meet Your Destiny',
    text: '[Shielded]\nWhile this unit is ready, he gains [Sentinel].',
    front: { gives: (_g, self, unit) => (unit.id === self.id && !unit.exhausted ? { keywords: { sentinel: true } } : undefined) },
  },
  {
    card: 'swu-ASH-245',
    name: 'Eye of Sion',
    subtitle: 'Delivered from Exile',
    text: "[Action [Arrow]:] Search the top 8 cards of your deck for a unit that costs the same as or less than this unit's power. Play it for free. It enters play ready.",
    front: {
      actions: [
        {
          label: 'search the top 8 cards for a unit to play for free, ready',
          exhaust: true,
          can: (g, self) => g.player(self.controller).deck.length > 0,
          run: (g, self) => {
            const me = g.unit(self.id)
            if (!me) return
            const p = self.controller
            const power = g.power(me)
            const top = g.top(p, 8)
            const found = top.filter((c) => g.def(c).type === 'unit' && g.def(c).cost <= power && g.canPlay(p, c.id, { free: true })).map((c) => c.id)
            const best = [...found].sort((a, b) => g.def(g.card(b)!).cost - g.def(g.card(a)!).cost)[0]
            const pick = g.chooseOne(p, `Eye of Sion: search the top 8 cards of your deck for a unit that costs ${power} or less to play for free`, found, { ai: best, firm: true, source: self.def.id, seen: top.map((c) => c.id) })
            g.shuffleToBottom(p, top.filter((c) => c.id !== pick).map((c) => c.id))
            if (!pick) return
            g.reveal(p, [pick], self)
            g.playCard(p, pick, { free: true })
            if (g.unit(pick)?.exhausted) g.ready(pick)
          },
        },
      ],
    },
  },
  {
    card: 'swu-ASH-246',
    name: 'Exploit Advantage',
    text: 'Defeat a friendly upgrade. If you do, draw 2 cards.',
    front: {
      play: (g, self) => {
        const mine = g.upgrades().filter((u) => (g.def(u).token ? u.controller : u.owner) === self.controller)
        if (!mine.length) return
        const token = (name: string) => mine.find((u) => g.def(u).token && g.def(u).name === name)
        const spare = token('Weakness') ?? token('Advantage') ?? token('Shield') ?? mine[0]
        const pick = g.chooseOne(self.controller, 'Exploit Advantage: defeat a friendly upgrade (then draw 2 cards)', mine.map((u) => u.id), { ai: spare.id, firm: true, source: self.def.id })
        if (!pick) return
        g.defeatUpgrade(pick)
        g.draw(self.controller, 2)
      },
    },
  },
  {
    card: 'swu-ASH-248',
    name: 'Neel',
    subtitle: 'The Cutest Boy',
    text: '[When Played/On Attack:] The next unit you play this phase with 1 or less printed power enters play ready.',
    front: {
      whenPlayed: (g, self) => g.readyNextUnit(self.controller, 'power:1'),
      onAttack: (g, self) => g.readyNextUnit(self.controller, 'power:1'),
    },
  },
  {
    card: 'swu-ASH-250',
    name: 'Imperial Defector',
    text: "[When Played:] Look at an opponent's hand.",
    front: {
      whenPlayed: (g, self) => {
        const foe = g.other(self.controller)
        const hand = g.player(foe).hand
        g.log(`${g.player(self.controller).name} looks at ${g.player(foe).name}'s hand${hand.length ? `: ${hand.map((c) => g.def(c).name).join(', ')}` : ' (empty)'}`, self.controller)
      },
    },
  },
  {
    card: 'swu-ASH-251',
    name: 'Zealous Soldier',
    text: '[When Played:] Give an Advantage token to this unit.',
    front: {
      whenPlayed: (g, self) => {
        if (g.unit(self.id)) g.giveToken(self.id, 'Advantage')
      },
    },
  },
  {
    card: 'swu-ASH-254',
    name: 'Gallofree Transport',
    text: '[When Defeated:] Give 2 Advantage tokens to a friendly unit.',
    front: { whenDefeated: (g, self) => advantageTo(g, self, 2, 'Gallofree Transport: give 2 Advantage tokens to a friendly unit', friendly(g, self, (u) => u.id !== self.id)) },
  },
  {
    card: 'swu-ASH-257',
    name: 'Choose Your Path',
    text: 'Choose one:\n• If you control a [{Force}] unit, heal 5 damage from your base.\n• If you control a [{Mandalorian}] unit, create a Mandalorian token and give an Advantage token to it.',
    front: {
      play: (g, self) => {
        const p = self.controller
        const force = friendly(g, self, (u) => g.hasTrait(u, 'Force')).length > 0
        const mando = friendly(g, self, (u) => g.hasTrait(u, 'Mandalorian')).length > 0
        // The AI: the heal when its base has 5 or more damage and it can, else the token
        const ai = force && (g.player(p).base.damage >= 5 || !mando) ? 0 : 1
        const pick = g.option(p, 'Choose Your Path: choose one', ['Heal 5 damage from your base (a Force unit)', 'Create a Mandalorian token with an Advantage token (a Mandalorian unit)'], { ai, firm: true, source: self.def.id })
        if (pick === 0) {
          if (force) g.heal(baseOf(p), 5, self)
        } else if (mando) {
          const id = g.createToken(p, 'Mandalorian')
          if (g.unit(id)) g.giveToken(id, 'Advantage')
        }
      },
    },
  },
  {
    card: 'swu-ASH-258',
    name: 'Grassroots Resistance',
    text: 'Deal 3 damage to a unit.\nHeal 3 damage from your base.',
    front: {
      play: (g, self) => {
        const foes = enemy(g, self)
        const ids = all(g)
        if (ids.length) {
          const pick = g.chooseOne(self.controller, 'Grassroots Resistance: deal 3 damage to a unit', ids, { ai: bestHit(g, self, foes, 3) ?? mostThreat(g, foes) ?? 'harm', firm: true, source: self.def.id })
          if (pick) g.damage(pick, 3, self)
        }
        g.heal(baseOf(self.controller), 3, self)
      },
    },
  },
  {
    card: 'swu-ASH-259',
    name: 'LEP Ratcatcher',
    text: '[When Played:] You may deal 1 damage to a ground unit.',
    front: {
      whenPlayed: (g, self) => {
        const ids = all(g, (u) => u.arena === 'ground' && u.id !== self.id)
        if (!ids.length) return
        const foes = enemy(g, self, (u) => u.arena === 'ground')
        const pick = g.chooseOne(self.controller, 'LEP Ratcatcher: you may deal 1 damage to a ground unit', ids, { optional: true, ai: bestHit(g, self, foes, 1) ?? mostThreat(g, foes) ?? 'none', source: self.def.id })
        if (pick) g.damage(pick, 1, self)
      },
    },
  },
  {
    card: 'swu-ASH-260',
    name: 'Mos Espa Watermonger',
    text: '[When Played:] You may draw a card. If you do, discard a card.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        if (!g.may(p, 'Mos Espa Watermonger: draw a card, then discard a card?', { yes: 'Draw and discard', no: 'Skip', ai: true, source: self.def.id })) return
        g.draw(p, 1)
        g.discardChosen(p, Math.min(1, g.player(p).hand.length), 'Mos Espa Watermonger: discard a card', self.def.id)
      },
    },
  },
  {
    card: 'swu-ASH-262',
    name: 'Faith in the Empire',
    text: 'This upgrade costs [1] less to play on an [{Imperial}] unit.',
    front: { costsLessOnto: (g, _p, unit) => (g.hasTrait(unit, 'Imperial') ? 1 : 0) },
  },
  {
    card: 'swu-ASH-263',
    name: "The Way of the Mand'alor",
    text: 'This upgrade costs [1] less to play on a [{Mandalorian}] unit.',
    front: { costsLessOnto: (g, _p, unit) => (g.hasTrait(unit, 'Mandalorian') ? 1 : 0) },
  },
  {
    card: 'swu-ASH-264',
    name: 'A New Order',
    text: 'Give an Advantage token to each of up to 2 units.',
    front: {
      play: (g, self) => {
        const ids = all(g)
        if (!ids.length) return
        const best = friendly(g, self, (u) => !u.exhausted).sort((a, b) => threat(g, b) - threat(g, a)).slice(0, 2)
        const picks = g.choose(self.controller, 'A New Order: give an Advantage token to each of up to 2 units', ids, { min: 0, max: 2, ai: `ids:${best.join(',')}`, source: self.def.id })
        for (const id of picks) if (g.unit(id)) g.giveToken(id, 'Advantage')
      },
    },
  },
  // --- LAW batch 1 (2026-12-14): 001-064, the leaders, bases and first units not yet imported ---
  {
    card: 'swu-LAW-001',
    name: 'Saw Gerrera',
    subtitle: 'Bring Down The Empire',
    text: '[Action [Arrow]:] Attack with a unit. It gets {power:+2}/{hp:+0} and gains [Overwhelm] for this attack. After completing this attack, defeat it.',
    backText: '[When Attack Ends:] If this unit survived, you may attack with another unit. It gets {power:+2}/{hp:+0} and gains Overwhelm for this attack. After completing this attack, defeat it.',
    front: {
      actions: [
        {
          label: 'attack with a unit, +2/+0 and Overwhelm; defeat it after',
          exhaust: true,
          can: (g, self) => friendly(g, self, (u) => g.canAttack(u.id)).length > 0,
          run: (g, self) => sawAttack(g, self, friendly(g, self, (u) => g.canAttack(u.id))),
        },
      ],
    },
    back: {
      whenAttackEnds: (g, self) => {
        if (!self.survived) return
        const ids = friendly(g, self, (u) => u.id !== self.id && g.canAttack(u.id))
        if (!ids.length) return
        if (!g.may(self.controller, 'Saw Gerrera: attack with another unit (+2/+0, Overwhelm), defeated after the attack?', { yes: 'Attack', no: 'Skip', ai: !!sawFodder(g, ids), source: self.def.id })) return
        sawAttack(g, self, ids)
      },
    },
  },
  {
    card: 'swu-LAW-002',
    name: 'Tobias Beckett',
    subtitle: 'People Are Predictable',
    text: '[Action [Arrow]:] Choose a friendly unit. An opponent takes control of it. If they do, create a Credit token.',
    backText: "[When Deployed:] Defeat any number of units you own but don't control. For each unit defeated this way, create a Credit token and draw a card.",
    // The AI gives away a token unit or a unit about to be defeated (1 HP left), the cheapest
    front: {
      actions: [
        {
          label: 'give a friendly unit to the opponent; create a Credit token',
          exhaust: true,
          can: (g, self) => friendly(g, self, (u) => !g.isLeader(u)).length > 0,
          run: (g, self) => {
            const p = self.controller
            const ids = friendly(g, self, (u) => !g.isLeader(u))
            const worth = (id: string) => (g.def(g.unit(id)!).token ? 0 : g.cost(g.unit(id)!)) + (left(g, id) <= 1 ? -2 : 0)
            const cheapest = [...ids].sort((a, b) => worth(a) - worth(b))[0]
            const pick = g.chooseOne(p, 'Tobias Beckett: choose a friendly unit; your opponent takes control of it', ids, { ai: cheapest, firm: true, source: self.def.id })
            if (!pick) return
            g.takeControl(pick, g.other(p))
            if (g.unit(pick) && g.controller(g.unit(pick)!) === g.other(p)) g.createCredit(p)
          },
        },
      ],
    },
    back: {
      whenDeployed: (g, self) => {
        const p = self.controller
        const ids = g.units((u) => u.owner === p && g.controller(u) !== p).map((u) => u.id)
        if (!ids.length) return
        const picks = g.choose(p, "Tobias Beckett: defeat any number of units you own but don't control", ids, { min: 0, max: ids.length, ai: `ids:${ids.join(',')}`, source: self.def.id })
        let count = 0
        for (const id of picks) {
          g.defeat(id, self)
          if (!g.unit(id)) count++
        }
        if (!count) return
        g.createCredit(p, count)
        g.draw(p, count)
      },
    },
  },
  {
    card: 'swu-LAW-003',
    name: 'Agent Kallus',
    subtitle: 'Reconsider Your Allegiance',
    text: '[Action [[1], Arrow]:] Play a card from your hand, ignoring its aspect penalties.',
    backText: '[Action [[1]]:] Play a card from your hand, ignoring its aspect penalties.\n[When you play a [Heroism] card:] Heal 2 damage from your base.',
    front: { actions: [kallusPlay(true)] },
    back: {
      actions: [kallusPlay(false)],
      whenYouPlay: (g, self) => {
        if (!self.otherDef?.aspects.includes('Heroism')) return
        g.heal(baseOf(self.controller), 2, self)
      },
    },
  },
  {
    card: 'swu-LAW-004',
    name: 'Aurra Sing',
    subtitle: 'Assassin',
    text: '[Action [Arrow]:] Defeat a non-leader unit with 1 or less remaining HP.',
    backText: '[When Deployed:] You may defeat a non-leader unit with 5 or less remaining HP.',
    front: {
      actions: [
        {
          label: 'defeat a non-leader unit with 1 or less remaining HP',
          exhaust: true,
          can: (g) => all(g, (u) => !g.isLeader(u) && left(g, u.id) <= 1).length > 0,
          run: (g, self) => aurraDefeat(g, self, 1, false),
        },
      ],
    },
    back: { whenDeployed: (g, self) => aurraDefeat(g, self, 5, true) },
  },
  {
    card: 'swu-LAW-005',
    name: 'Jyn Erso',
    subtitle: 'Time to Fight',
    text: '[Action [[1], Arrow]:] If a friendly [{Rebel}] unit was defeated this phase, search the top 3 cards of your deck for a card and draw it.',
    backText: '[On Attack:] If a friendly [{Rebel}] unit was defeated this phase, search the top 3 cards of your deck for a card and draw it.',
    front: {
      actions: [
        {
          label: 'after a Rebel unit fell: draw a card from the top 3',
          resources: 1,
          exhaust: true,
          can: (g, self) => g.fellThisPhase(self.controller, (d) => d.type === 'unit' && d.traits.includes('Rebel')) && g.player(self.controller).deck.length > 0,
          run: (g, self) => {
            if (g.fellThisPhase(self.controller, (d) => d.type === 'unit' && d.traits.includes('Rebel'))) searchDraw(g, self, 3, () => true, 'a card')
          },
        },
      ],
    },
    back: {
      onAttack: (g, self) => {
        if (g.fellThisPhase(self.controller, (d) => d.type === 'unit' && d.traits.includes('Rebel'))) searchDraw(g, self, 3, () => true, 'a card')
      },
    },
  },
  {
    card: 'swu-LAW-007',
    name: 'Boba Fett',
    subtitle: "Krayt's Claw Commander",
    text: "[When a friendly [{Bounty Hunter}] unit's attack ends:] If the defending unit was defeated, you may exhaust this leader. If you do, create a Credit token.",
    backText: "[Raid 1]\n[When a friendly [{Bounty Hunter}] unit's attack ends:] If the defending unit was defeated, create a Credit token.",
    front: {
      triggersIf: { whenFriendlyAttackEnds: (g, self) => hunterDefeatedDefender(g, self) && g.leaderReady(self.controller) },
      whenFriendlyAttackEnds: (g, self) => {
        const p = self.controller
        if (!g.leaderReady(p)) return
        if (!g.may(p, 'Boba Fett: exhaust this leader to create a Credit token?', { yes: 'Exhaust Boba Fett', no: 'Skip', ai: true, source: self.def.id })) return
        g.exhaustLeader(p)
        g.createCredit(p)
      },
    },
    back: {
      triggersIf: { whenFriendlyAttackEnds: (g, self) => hunterDefeatedDefender(g, self) },
      whenFriendlyAttackEnds: (g, self) => g.createCredit(self.controller),
    },
  },
  {
    card: 'swu-LAW-008',
    name: 'Director Krennic',
    subtitle: 'Amidst My Achievement',
    text: '[Action [Arrow, defeat a friendly unit]:] Create a Credit token.',
    backText: '[When Deployed:] Another friendly unit deals damage equal to its power to an enemy unit.',
    // The AI defeats a token unit, or a unit about to be defeated anyway (1 HP left)
    front: {
      actions: [
        {
          label: 'defeat a friendly unit: create a Credit token',
          exhaust: true,
          can: (g, self) => friendly(g, self, (u) => !g.isLeader(u)).length > 0,
          run: (g, self) => {
            const p = self.controller
            const ids = friendly(g, self, (u) => !g.isLeader(u))
            const worth = (id: string) => (g.def(g.unit(id)!).token ? 0 : g.cost(g.unit(id)!)) - (left(g, id) <= 1 ? 2 : 0)
            const cheapest = [...ids].sort((a, b) => worth(a) - worth(b))[0]
            const pick = g.chooseOne(p, 'Director Krennic: defeat a friendly unit', ids, { ai: cheapest, firm: true, source: self.def.id })
            if (!pick) return
            g.defeat(pick, self)
            g.createCredit(p)
          },
        },
      ],
    },
    back: {
      whenDeployed: (g, self) => {
        const p = self.controller
        const mine = friendly(g, self, (u) => u.id !== self.id && g.power(u) > 0)
        const foes = enemy(g, self)
        if (!mine.length || !foes.length) return
        const strongest = [...mine].sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))[0]
        const from = g.chooseOne(p, 'Director Krennic: another friendly unit deals damage equal to its power', friendly(g, self, (u) => u.id !== self.id), { ai: strongest, firm: true, source: self.def.id })
        if (!from || !g.unit(from)) return
        const amount = g.power(g.unit(from)!)
        const pick = g.chooseOne(p, `Director Krennic: ${g.name(from)} deals ${amount} damage to an enemy unit`, foes, { ai: bestHit(g, self, foes, amount) ?? 'harm', firm: true, source: self.def.id })
        if (pick) g.damage(pick, amount, { id: from, controller: p, def: g.def(g.unit(from)!) })
      },
    },
  },
  {
    card: 'swu-LAW-009',
    name: 'Hera Syndulla',
    subtitle: 'Not Fighting Alone',
    text: 'While you control 2 or more units, ignore the aspect penalties on [Heroism] units you play.',
    backText: '[Restore 1]\nWhile you control 2 or more units, ignore the aspect penalties on [Heroism] units you play.',
    front: { leaderWaives: (card, units) => card.type === 'unit' && card.aspects.includes('Heroism') && (units ?? 0) >= 2 },
    back: { leaderWaives: (card, units) => card.type === 'unit' && card.aspects.includes('Heroism') && (units ?? 0) >= 2 },
  },
  {
    card: 'swu-LAW-010',
    name: 'Leia Organa',
    subtitle: 'Someone who loves you',
    text: '[Action [[2], Arrow]:] For this phase, give a unit {power:+1}/{hp:+1} for each different aspect it has.',
    backText: '[Overwhelm]\n[When Deployed:] Choose a unit. Give an Experience token to that unit for each different aspect among units you control.',
    front: {
      actions: [
        {
          label: 'a unit gets +1/+1 for each different aspect it has, for this phase',
          resources: 2,
          exhaust: true,
          can: (g, self) => friendly(g, self).length > 0,
          run: (g, self) => {
            const p = self.controller
            const aspects = (id: string) => new Set(g.def(g.unit(id)!).aspects).size
            const ids = all(g)
            const mine = friendly(g, self).sort((a, b) => aspects(b) * 10 + Number(g.canAttack(b)) - (aspects(a) * 10 + Number(g.canAttack(a))))
            const pick = g.chooseOne(p, 'Leia Organa: give a unit +1/+1 for each different aspect it has, for this phase', ids, { ai: mine[0] ?? 'help', firm: true, source: self.def.id })
            if (!pick) return
            const n = aspects(pick)
            if (n) g.buff(pick, n, n, 'phase')
          },
        },
      ],
    },
    back: {
      whenDeployed: (g, self) => {
        const p = self.controller
        const n = new Set(friendly(g, self).flatMap((id) => g.def(g.unit(id)!).aspects)).size
        if (!n) return
        const mine = friendly(g, self).sort((a, b) => threat(g, b) - threat(g, a))
        const pick = g.chooseOne(p, `Leia Organa: give ${n} Experience token${n > 1 ? 's' : ''} to a unit`, all(g), { ai: mine[0] ?? 'help', firm: true, source: self.def.id })
        if (pick) g.giveToken(pick, 'Experience', n)
      },
    },
  },
  {
    card: 'swu-LAW-011',
    name: 'Darth Vader',
    subtitle: 'Unstoppable',
    text: '[Action [Arrow, discard a card from your hand]:] Deal 1 damage to a unit or base.',
    backText: '[On Attack:] Discard any number of cards from your hand. Deal damage to a unit or base equal to the number of cards discarded this way.',
    front: {
      actions: [
        {
          label: 'discard a card: deal 1 damage to a unit or base',
          exhaust: true,
          can: (g, self) => g.player(self.controller).hand.length > 0,
          run: (g, self) => {
            const p = self.controller
            const hand = g.player(p).hand
            const cheapest = [...hand].sort((a, b) => handWorth(g, p, a.id) - handWorth(g, p, b.id))[0]
            const card = g.chooseOne(p, 'Darth Vader: discard a card from your hand', hand.map((c) => c.id), { ai: cheapest?.id, firm: true, source: self.def.id })
            if (!card) return
            g.discard(p, card)
            vaderHit(g, self, 1)
          },
        },
      ],
    },
    back: {
      onAttack: (g, self) => {
        const p = self.controller
        const hand = g.player(p).hand
        if (!hand.length) return
        // The AI: as many of its least useful cards as it takes to defeat the best enemy unit
        // it can, 2 at most
        const foes = enemy(g, self, (u) => g.tokens(u.id, 'Shield') === 0)
        const target = [...foes].filter((id) => left(g, id) <= Math.min(2, hand.length)).sort((a, b) => g.cost(g.unit(b)!) - g.cost(g.unit(a)!))[0]
        const n = target && g.cost(g.unit(target)!) >= left(g, target) + 1 ? left(g, target) : 0
        const cheapest = [...hand].sort((a, b) => handWorth(g, p, a.id) - handWorth(g, p, b.id)).slice(0, n)
        const picks = g.choose(p, 'Darth Vader: discard any number of cards from your hand', hand.map((c) => c.id), { min: 0, max: hand.length, ai: `ids:${cheapest.map((c) => c.id).join(',')}`, source: self.def.id })
        for (const id of picks) g.discard(p, id)
        if (picks.length) vaderHit(g, self, picks.length, target)
      },
    },
  },
  {
    card: 'swu-LAW-012',
    name: 'Sebulba',
    subtitle: 'Especially Dangerous Dug',
    text: '[Action [Arrow, discard a card from your deck]:] A friendly unit gains [Raid 1] for this phase.',
    backText: '[Raid 1]\n[On Attack:] Discard a card from your deck.',
    front: {
      actions: [
        {
          label: 'discard a card from your deck: a friendly unit gains Raid 1 for this phase',
          exhaust: true,
          can: (g, self) => g.player(self.controller).deck.length > 0 && friendly(g, self).length > 0,
          run: (g, self) => {
            const p = self.controller
            const top = g.player(p).deck[0]
            if (!top) return
            g.mill(p, top.id)
            const ready = friendly(g, self, (u) => g.canAttack(u.id))
            const pick = g.chooseOne(p, 'Sebulba: a friendly unit gains Raid 1 for this phase', friendly(g, self), { ai: ready[0] ?? 'help', firm: true, source: self.def.id })
            if (pick) g.grant(pick, { raid: 1 }, 'phase')
          },
        },
      ],
    },
    back: {
      onAttack: (g, self) => {
        const top = g.player(self.controller).deck[0]
        if (top) g.mill(self.controller, top.id)
      },
    },
  },
  {
    card: 'swu-LAW-013',
    name: 'Chewbacca',
    subtitle: 'Hero of Kessel',
    text: '[Action [[1], Arrow, defeat a friendly resource]:] Deal 2 damage to a unit and create a Credit token.',
    backText: '[On Attack:] You may defeat a friendly resource. If you do, deal 2 damage to a unit and create a Credit token.',
    front: {
      actions: [
        {
          label: 'defeat a resource: 2 damage to a unit and a Credit token',
          resources: 1,
          exhaust: true,
          can: (g, self) => g.player(self.controller).resources.length > 0 && g.units().length > 0,
          run: (g, self) => {
            if (defeatResource(g, self)) kesselHit(g, self)
          },
        },
      ],
    },
    back: {
      onAttack: (g, self) => {
        const p = self.controller
        if (!g.player(p).resources.length) return
        if (!g.may(p, 'Chewbacca: defeat a friendly resource to deal 2 damage to a unit and create a Credit token?', { yes: 'Defeat a resource', no: 'Skip', ai: !!kesselKill(g, self), source: self.def.id })) return
        if (defeatResource(g, self)) kesselHit(g, self)
      },
    },
  },
  {
    card: 'swu-LAW-014',
    name: 'Enfys Nest',
    subtitle: 'Until We Can Go No Higher',
    text: '[When you use an "On Attack" ability:] You may pay [2] and exhaust this leader. If you do, use that ability again.',
    backText: '[When you use an "On Attack" ability:] You may use that ability again. Use this ability only once each round.',
    // The AI: when the first use did something
    front: {
      repeatsOnAttack: (g, self, used, did) => {
        const p = self.controller
        if (!g.leaderReady(p) || !g.canPay(p, 2)) return false
        if (!g.may(p, `Enfys Nest: pay 2 and exhaust this leader to use ${used.def.name}'s On Attack ability again?`, { yes: 'Pay 2', no: 'Skip', ai: did, source: self.def.id })) return false
        g.pay(p, 2)
        g.exhaustLeader(p)
        return true
      },
    },
    back: {
      repeatsOnAttack: (g, self, used, did) => {
        if (g.used(self)) return false
        if (!g.may(self.controller, `Enfys Nest: use ${used.def.name}'s On Attack ability again?`, { yes: 'Use it again', no: 'Skip', ai: did, source: self.def.id })) return false
        g.use(self)
        return true
      },
    },
  },
  {
    card: 'swu-LAW-015',
    name: 'Jabba the Hutt',
    subtitle: 'Crime Boss',
    text: "[Action [[1], Arrow, return a friendly [{Underworld}] unit to its owner's hand]:] Create a Credit token.",
    backText: '[Action:] Play an [{Underworld}] unit unit from your hand. If you defeated a Credit while paying its cost, that unit gains [Ambush] for this phase.',
    front: {
      actions: [
        {
          label: 'return a friendly Underworld unit to hand: create a Credit token',
          resources: 1,
          exhaust: true,
          can: (g, self) => friendly(g, self, (u) => !g.isLeader(u) && g.traits(u).includes('Underworld')).length > 0,
          run: (g, self) => {
            const p = self.controller
            const ids = friendly(g, self, (u) => !g.isLeader(u) && g.traits(u).includes('Underworld'))
            // The AI: one with a When Played ability to use again, else the cheapest
            const worth = (id: string) => (/\[When Played/.test(g.def(g.unit(id)!).text ?? '') ? -10 : 0) + g.cost(g.unit(id)!) - g.unit(id)!.damage
            const best = [...ids].sort((a, b) => worth(a) - worth(b))[0]
            const pick = g.chooseOne(p, "Jabba the Hutt: return a friendly Underworld unit to its owner's hand", ids, { ai: best, firm: true, source: self.def.id })
            if (!pick) return
            g.returnToHand(pick)
            g.createCredit(p)
          },
        },
      ],
    },
    back: {
      actions: [
        {
          label: 'play an Underworld unit from your hand',
          can: (g, self) => jabbaUnits(g, self.controller).length > 0,
          run: (g, self) => {
            const p = self.controller
            const ids = jabbaUnits(g, p)
            const dearest = [...ids].sort((a, b) => g.def(g.card(b)!).cost - g.def(g.card(a)!).cost)[0]
            const pick = g.chooseOne(p, 'Jabba the Hutt: play an Underworld unit from your hand', ids, { ai: dearest, firm: true, source: self.def.id })
            if (!pick) return
            const before = g.credits(p)
            g.playCard(p, pick, { creditsFirst: true })
            const unit = g.unit(pick)
            if (unit && g.credits(p) < before) {
              g.grant(pick, { ambush: true }, 'phase')
              if (g.canAttack(pick) && g.may(p, `Jabba the Hutt: ${g.name(pick)} has Ambush. Attack an enemy unit with it?`, { yes: 'Attack', no: 'Skip', ai: enemy(g, self, (u) => u.arena === unit.arena).length > 0, source: self.def.id }))
                g.attackWith(pick, { noBases: true })
            }
          },
        },
      ],
    },
  },
  {
    card: 'swu-LAW-016',
    name: 'The Client',
    subtitle: 'Please Lower Your Blaster',
    text: '[Action [Arrow]:] If you created a token this phase, exhaust an enemy unit.',
    backText: '[Shielded]\n[On Attack:] If you created a token this phase, exhaust an enemy unit.',
    front: {
      actions: [
        {
          label: 'after creating a token: exhaust an enemy unit',
          exhaust: true,
          can: (g, self) => g.createdTokenThisPhase(self.controller) && enemy(g, self, (u) => !u.exhausted).length > 0,
          run: (g, self) => clientExhaust(g, self),
        },
      ],
    },
    back: { onAttack: (g, self) => clientExhaust(g, self) },
  },
  {
    card: 'swu-LAW-017',
    name: 'Han Solo',
    subtitle: 'I Got a Really Good Feeling',
    text: '[Action [Arrow, defeat a friendly token]:] Deal 1 damage to a unit.',
    backText: '[Saboteur]\n[On Attack:] Defeat any number of friendly tokens. Deal damage to a unit equal to the number of tokens defeated this way.',
    front: {
      actions: [
        {
          label: 'defeat a friendly token: 1 damage to a unit',
          exhaust: true,
          can: (g, self) => friendlyTokens(g, self.controller).length > 0 && g.units().length > 0,
          run: (g, self) => {
            if (!defeatTokens(g, self, 1, 1)) return
            const ids = all(g)
            const pick = g.chooseOne(self.controller, 'Han Solo: deal 1 damage to a unit', ids, { ai: bestHit(g, self, enemy(g, self), 1) ?? 'harm', firm: true, source: self.def.id })
            if (pick) g.damage(pick, 1, self)
          },
        },
      ],
    },
    back: {
      onAttack: (g, self) => {
        const have = friendlyTokens(g, self.controller).length
        if (!have) return
        // The AI: as many tokens as it takes to defeat the best enemy unit it can, spending its
        // token units and Credits first
        const foes = enemy(g, self, (u) => g.tokens(u.id, 'Shield') === 0 && left(g, u.id) <= have)
        const target = [...foes].sort((a, b) => g.cost(g.unit(b)!) - g.cost(g.unit(a)!))[0]
        const want = target && g.cost(g.unit(target)!) >= left(g, target) ? left(g, target) : 0
        const n = defeatTokens(g, self, 0, want)
        if (!n) return
        const pick = g.chooseOne(self.controller, `Han Solo: deal ${n} damage to a unit`, all(g), { ai: target ?? bestHit(g, self, enemy(g, self), n) ?? 'harm', firm: true, source: self.def.id })
        if (pick) g.damage(pick, n, self)
      },
    },
  },
  {
    card: 'swu-LAW-019',
    name: 'Alliance Outpost',
    text: '[Epic Action [defeat a friendly token]:] Give an Experience or Shield token to a unit, or create a Credit token.',
    front: {
      actions: [
        {
          label: 'Epic Action: defeat a friendly token for an Experience, a Shield or a Credit',
          can: (g, self) => !g.usedOnce(self) && friendlyTokens(g, self.controller).length > 0,
          run: (g, self) => {
            const p = self.controller
            if (!defeatTokens(g, self, 1, 1)) return
            g.useOnce(self)
            const mine = friendly(g, self).sort((a, b) => threat(g, b) - threat(g, a))
            const ways = ['an Experience token to a unit', 'a Shield token to a unit', 'create a Credit token']
            const way = g.option(p, 'Alliance Outpost: give an Experience or Shield token to a unit, or create a Credit token', ways, { ai: mine.length ? 0 : 2, source: self.def.id })
            if (way === 2) return g.createCredit(p)
            const pick = g.chooseOne(p, `Alliance Outpost: give ${way ? 'a Shield' : 'an Experience'} token to a unit`, all(g), { ai: mine[0] ?? 'help', firm: true, source: self.def.id })
            if (pick) g.giveToken(pick, way ? 'Shield' : 'Experience')
          },
        },
      ],
    },
  },
  {
    card: 'swu-LAW-020',
    name: "Daimyo's Palace",
    text: '[Epic Action:] Play a card from your hand, ignoring 1 of its [Vigilance], [Command], [Aggression], or [Cunning] aspect penalties.',
    front: ignoreOnePenalty("Daimyo's Palace"),
  },
  {
    card: 'swu-LAW-021',
    name: 'Coaxium Mine',
    text: '[Epic Action:] Play a card from your hand, ignoring 1 of its [Vigilance], [Command], [Aggression], or [Cunning] aspect penalties.',
    front: ignoreOnePenalty('Coaxium Mine'),
  },
  {
    card: 'swu-LAW-023',
    name: 'Great Pit of Carkoon',
    text: '[Epic Action [discard a unit from your hand]:] Search your deck for a card named The Sarlacc of Carkoon, reveal it and draw it.',
    front: {
      actions: [
        {
          label: 'Epic Action: discard a unit to draw The Sarlacc of Carkoon',
          can: (g, self) => !g.usedOnce(self) && g.player(self.controller).hand.some((c) => g.def(c).type === 'unit') && g.player(self.controller).deck.some((c) => g.def(c).name === 'The Sarlacc of Carkoon'),
          run: (g, self) => {
            const p = self.controller
            const units = g.player(p).hand.filter((c) => g.def(c).type === 'unit')
            const cheapest = [...units].sort((a, b) => handWorth(g, p, a.id) - handWorth(g, p, b.id))[0]
            const card = g.chooseOne(p, 'Great Pit of Carkoon: discard a unit from your hand', units.map((c) => c.id), { ai: cheapest?.id, firm: true, source: self.def.id })
            if (!card) return
            g.useOnce(self)
            g.discard(p, card)
            const sarlacc = g.player(p).deck.find((c) => g.def(c).name === 'The Sarlacc of Carkoon')
            if (!sarlacc) return
            g.reveal(p, [sarlacc.id], self)
            g.drawCard(p, sarlacc.id)
          },
        },
      ],
    },
  },
  {
    card: 'swu-LAW-025',
    name: 'Contested Caverns',
    text: '[Epic Action:] Play a card from your hand, ignoring 1 of its [Vigilance], [Command], [Aggression], or [Cunning] aspect penalties.',
    front: ignoreOnePenalty('Contested Caverns'),
  },
  {
    card: 'swu-LAW-026',
    name: 'Shipbreaking Yard',
    text: '[Epic Action:] Discard 3 cards from your deck. You may return a card discarded this way to the top of your deck.',
    front: {
      actions: [
        {
          label: 'Epic Action: discard 3 cards from your deck, one may go back on top',
          can: (g, self) => !g.usedOnce(self) && g.player(self.controller).deck.length > 0,
          run: (g, self) => {
            const p = self.controller
            g.useOnce(self)
            const top = g.top(p, 3)
            for (const c of top) g.mill(p, c.id)
            const gone = top.filter((c) => g.player(p).discard.some((d) => d.id === c.id))
            if (!gone.length) return
            const best = [...gone].sort((a, b) => handWorth(g, p, b.id) - handWorth(g, p, a.id))[0]
            const pick = g.chooseOne(p, 'Shipbreaking Yard: you may return a card discarded this way to the top of your deck', gone.map((c) => c.id), { optional: true, ai: best.id, source: self.def.id })
            if (!pick) return
            const pl = g.player(p)
            const card = pl.discard.find((c) => c.id === pick)
            if (!card) return
            pl.discard = pl.discard.filter((c) => c !== card)
            pl.deck.unshift(card)
            g.log(`${pl.name} returns ${g.def(card).name} to the top of their deck`, p)
          },
        },
      ],
    },
  },
  {
    card: 'swu-LAW-027',
    name: 'Stygeon Spire',
    text: '[Epic Action:] Play a card from your hand, ignoring 1 of its [Vigilance], [Command], [Aggression], or [Cunning] aspect penalties.',
    front: ignoreOnePenalty('Stygeon Spire'),
  },
  {
    card: 'swu-LAW-029',
    name: 'Citadel Research Center',
    text: "[Epic Action [[1]]:] Return a friendly resource to its owner's hand. If you do, resource the top card of your deck.",
    // The AI: its dearest resource back to hand, once it has as many resources as its dearest card
    // in hand costs
    front: {
      actions: [
        {
          label: 'Epic Action: a resource back to hand, the top card of the deck resourced',
          resources: 1,
          can: (g, self) => !g.usedOnce(self) && g.player(self.controller).resources.length > 0 && g.player(self.controller).deck.length > 0,
          run: (g, self) => {
            const p = self.controller
            const pl = g.player(p)
            const best = [...pl.resources].sort((a, b) => g.def(b.card).cost - g.def(a.card).cost)[0]
            const pick = g.chooseOne(p, "Citadel Research Center: return a friendly resource to its owner's hand", pl.resources.map((r) => r.card.id), { ai: best?.card.id, firm: true, source: self.def.id })
            const r = pl.resources.find((x) => x.card.id === pick)
            if (!r) return
            g.useOnce(self)
            pl.resources = pl.resources.filter((x) => x !== r)
            pl.hand.push(r.card)
            g.log(`${pl.name} returns ${g.def(r.card).name} from their resources to their hand`, p)
            g.resourceFromDeck(p)
          },
        },
      ],
    },
  },
  {
    card: 'swu-LAW-030',
    name: 'Partisan Hideout',
    text: '[Epic Action:] Play a card from your hand, ignoring 1 of its [Vigilance], [Command], [Aggression], or [Cunning] aspect penalties.',
    front: ignoreOnePenalty('Partisan Hideout'),
  },
  {
    card: 'swu-LAW-031',
    name: 'Bossk',
    subtitle: 'Join Our Merry Band',
    text: '[On Attack:] Give a unit {power:+1}/{hp:+1} for this phase. You may give a unit {power:-1}/{hp:-1} for this phase.',
    front: {
      onAttack: (g, self) => {
        const p = self.controller
        const up = g.chooseOne(p, 'Bossk: give a unit +1/+1 for this phase', all(g), { ai: self.id, firm: true, source: self.def.id })
        if (up) g.buff(up, 1, 1, 'phase')
        const foes = enemy(g, self)
        const kill = foes.filter((id) => left(g, id) <= 1).sort((a, b) => g.cost(g.unit(b)!) - g.cost(g.unit(a)!))[0]
        const defender = self.attack && self.attack.target !== 'base' ? self.attack.target : undefined
        const down = g.chooseOne(p, 'Bossk: you may give a unit -1/-1 for this phase', all(g), { optional: true, ai: kill ?? defender ?? mostThreat(g, foes) ?? 'none', source: self.def.id })
        if (down) g.buff(down, -1, -1, 'phase')
      },
    },
  },
  {
    card: 'swu-LAW-032',
    name: 'Cad Bane',
    subtitle: "Now It's My Turn",
    text: '[Shielded]\n[Overwhelm]\n[On Attack:] Defeat any number of friendly Credit tokens. Give an Experience token to this unit for each Credit defeated this way.',
    // The AI keeps a Credit while it has a card in hand it can't afford without it
    front: {
      onAttack: (g, self) => {
        const p = self.controller
        const have = g.credits(p)
        if (!have) return
        const ready = g.player(p).resources.filter((r) => !r.exhausted).length
        const needs = g.player(p).hand.some((c) => g.price(p, c.id) > ready && g.price(p, c.id) <= ready + have)
        const n = g.option(p, 'Cad Bane: defeat how many friendly Credit tokens?', Array.from({ length: have + 1 }, (_, i) => String(i)), { ai: needs ? have - 1 : have, source: self.def.id })
        let done = 0
        for (let i = 0; i < n; i++) if (g.defeatCredit(p)) done++
        if (done) g.giveToken(self.id, 'Experience', done)
      },
    },
  },
  {
    card: 'swu-LAW-033',
    name: "Hound's Tooth",
    subtitle: "Hunters' Approach",
    text: '[When Attack Ends:] If this unit survived, you may defeat a unit with less power than this unit.',
    front: {
      whenAttackEnds: (g, self) => {
        const me = g.unit(self.id)
        if (!self.survived || !me) return
        const ids = all(g, (u) => u.id !== self.id && g.power(u) < g.power(me))
        const foes = ids.filter((id) => g.controller(g.unit(id)!) !== self.controller).sort((a, b) => g.cost(g.unit(b)!) - g.cost(g.unit(a)!))
        const pick = g.chooseOne(self.controller, "Hound's Tooth: you may defeat a unit with less power than this unit", ids, { optional: true, ai: foes[0] ?? 'none', source: self.def.id })
        if (pick) g.defeat(pick, self)
      },
    },
  },
  {
    card: 'swu-LAW-034',
    name: 'Chewbacca',
    subtitle: 'Mighty Rescuer',
    text: '[Overwhelm]\n[When Attack Ends:] If the defending unit was defeated, give an Experience token to this unit and heal 3 damage from him.',
    front: {
      triggersIf: { whenAttackEnds: (g, self) => !!self.other && !g.unit(self.other) && !!g.unit(self.id) },
      whenAttackEnds: (g, self) => {
        if (!g.unit(self.id)) return
        g.giveToken(self.id, 'Experience')
        g.heal(self.id, 3, self)
      },
    },
  },
  {
    card: 'swu-LAW-035',
    name: 'Ezra Bridger',
    subtitle: 'Spectre Six',
    text: '[Raid 1]\n[When Played:] You may heal 2 damage from a unit. If you control a [Aggression] or [Cunning] unit, you may heal 4 damage from a unit instead.',
    front: {
      whenPlayed: (g, self) => {
        const amount = friendly(g, self, (u) => g.def(u).aspects.some((a) => a === 'Aggression' || a === 'Cunning')).length ? 4 : 2
        healFriendly(g, self, amount, `Ezra Bridger: you may heal ${amount} damage from a unit`)
      },
    },
  },
  {
    card: 'swu-LAW-040',
    name: 'Taramyn Barcona',
    subtitle: 'Eyes Front!',
    text: '[When Played:] You may defeat a Credit token. If you do, give an Experience token to this unit and another friendly unit.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const mine = g.credits(p)
        const theirs = g.credits(g.other(p))
        if (!mine && !theirs) return
        const others = friendly(g, self, (u) => u.id !== self.id)
        // The AI: an opponent's Credit when there is one; its own when another unit takes the
        // second Experience token
        const ways = ['a friendly Credit token', "an opponent's Credit token", 'none']
        const ai = theirs ? 1 : others.length ? 0 : 2
        const way = g.option(p, 'Taramyn Barcona: you may defeat a Credit token', ways, { ai, source: self.def.id })
        if (way === 2) return
        const owner = way === 0 ? p : g.other(p)
        if (!g.credits(owner) || !g.defeatCredit(owner, undefined, p)) return
        if (g.unit(self.id)) g.giveToken(self.id, 'Experience')
        const best = [...others].sort((a, b) => threat(g, b) - threat(g, a))[0]
        const pick = g.chooseOne(p, 'Taramyn Barcona: give an Experience token to another friendly unit', others, { ai: best, firm: true, source: self.def.id })
        if (pick) g.giveToken(pick, 'Experience')
      },
    },
  },
  {
    card: 'swu-LAW-043',
    name: 'Shadow Cloaking',
    text: 'Ready a unit and give a Shield token to it.',
    front: {
      play: (g, self) => {
        const p = self.controller
        const spent = friendly(g, self, (u) => u.exhausted).sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))
        const pick = g.chooseOne(p, 'Shadow Cloaking: ready a unit and give a Shield token to it', all(g), { ai: spent[0] ?? friendly(g, self)[0] ?? 'help', firm: true, source: self.def.id })
        if (!pick) return
        g.ready(pick)
        g.giveToken(pick, 'Shield')
      },
    },
  },
  {
    card: 'swu-LAW-046',
    name: 'Chirrut Îmwe',
    subtitle: "I Don't Need Luck",
    text: '[Saboteur]\n[When Attack Ends:] If this unit dealt combat damage to a base, you may heal 4 damage from another unit.',
    front: {
      triggersIf: { whenAttackEnds: (_g, self) => (self.baseDamage ?? 0) > 0 },
      whenAttackEnds: (g, self) => healFriendly(g, self, 4, 'Chirrut Îmwe: you may heal 4 damage from another unit', self.id),
    },
  },
  {
    card: 'swu-LAW-047',
    name: 'Baze Malbus',
    subtitle: 'Good Luck',
    text: '[Sentinel]\n[When 1 or more damage is healed from this unit:] You may deal that much damage to a unit.',
    front: {
      whenHealed: (g, self) => {
        const amount = self.dealt ?? 0
        if (!amount) return
        const foes = enemy(g, self)
        const pick = g.chooseOne(self.controller, `Baze Malbus: you may deal ${amount} damage to a unit`, all(g), { optional: true, ai: bestHit(g, self, foes, amount) ?? mostThreat(g, foes) ?? 'none', source: self.def.id })
        if (pick) g.damage(pick, amount, self)
      },
    },
  },
  {
    card: 'swu-LAW-048',
    name: 'Chio Fain',
    subtitle: 'Four-Armed Slicer',
    text: '[On Attack:] You may choose 2 players. If you do, they each draw a card.',
    // Both players draw: the AI does when its hand is no bigger than the opponent's
    front: {
      onAttack: (g, self) => {
        const p = self.controller
        const ai = g.player(p).hand.length <= g.player(g.other(p)).hand.length
        if (!g.may(p, 'Chio Fain: choose both players to each draw a card?', { yes: 'Both draw', no: 'Skip', ai, source: self.def.id })) return
        g.draw(p, 1)
        g.draw(g.other(p), 1)
      },
    },
  },
  {
    card: 'swu-LAW-051',
    name: 'Beilert Valance',
    subtitle: 'Target: Vader',
    text: "[On Attack:] Draw a card. You may deal damage to a ground unit equal to the number of cards you've drawn this phase.",
    front: {
      onAttack: (g, self) => {
        const p = self.controller
        g.draw(p, 1)
        const amount = g.drawnThisPhase(p)
        if (!amount) return
        const foes = enemy(g, self, (u) => u.arena === 'ground')
        const pick = g.chooseOne(p, `Beilert Valance: you may deal ${amount} damage to a ground unit`, all(g, (u) => u.arena === 'ground'), { optional: true, ai: bestHit(g, self, foes, amount) ?? mostThreat(g, foes) ?? 'none', source: self.def.id })
        if (pick) g.damage(pick, amount, self)
      },
    },
  },
  {
    card: 'swu-LAW-052',
    name: 'The Mandalorian',
    subtitle: "Let's See the Puck",
    text: '[When Played:] Draw a card.\n[When you draw 1 or more cards during the action phase:] Give a Shield token to this unit.',
    front: {
      whenPlayed: (g, self) => g.draw(self.controller, 1),
      triggersIf: { whenYouDraw: (g) => g.state.phase === 'action' },
      whenYouDraw: (g, self) => {
        if (g.unit(self.id)) g.giveToken(self.id, 'Shield')
      },
    },
  },
  {
    card: 'swu-LAW-054',
    name: 'Maul',
    subtitle: 'Master of the Shadow Collective',
    text: "[Overwhelm]\n[When Attack Ends:] If this unit dealt combat damage to a player's base, you may take control of a non-leader unit that player controls. When this unit leaves play, that unit's owner takes control of that unit.",
    front: {
      triggersIf: { whenAttackEnds: (g, self) => (self.baseDamage ?? 0) > 0 && !!g.unit(self.id) },
      whenAttackEnds: (g, self) => {
        const p = self.controller
        if (!g.unit(self.id)) return
        const ids = enemy(g, self, (u) => !g.isLeader(u))
        const best = [...ids].sort((a, b) => g.cost(g.unit(b)!) + threat(g, b) - (g.cost(g.unit(a)!) + threat(g, a)))[0]
        const pick = g.chooseOne(p, 'Maul: you may take control of a non-leader unit that player controls', ids, { optional: true, ai: best ?? 'none', source: self.def.id })
        if (pick) g.takeControlWhile(pick, p, self.id)
      },
    },
  },
  {
    card: 'swu-LAW-055',
    name: 'Chopper',
    subtitle: 'Spectre Three',
    text: '[Raid 1]\n[When Played:] Give an Experience token to this unit. If you control a [Cunning] or [Vigilance] unit, give 2 Experience tokens to him instead.',
    front: {
      whenPlayed: (g, self) => {
        if (!g.unit(self.id)) return
        const two = friendly(g, self, (u) => g.def(u).aspects.some((a) => a === 'Cunning' || a === 'Vigilance')).length > 0
        g.giveToken(self.id, 'Experience', two ? 2 : 1)
      },
    },
  },
  {
    card: 'swu-LAW-056',
    name: 'Cassian Andor',
    subtitle: 'Everything for the Rebellion',
    text: "[When a friendly unit's attack ends:] If the defending unit was defeated, deal 2 damage to a base.",
    front: {
      triggersIf: { whenFriendlyAttackEnds: (g, self) => !!self.attack && self.attack.target !== 'base' && !g.unit(self.attack.target) },
      whenFriendlyAttackEnds: (g, self) => {
        const p = self.controller
        const pick = g.chooseOne(p, 'Cassian Andor: deal 2 damage to a base', [baseOf(g.other(p)), baseOf(p)], { ai: baseOf(g.other(p)), firm: true, source: self.def.id })
        if (pick) g.damage(pick, 2, self)
      },
    },
  },
  {
    card: 'swu-LAW-057',
    name: 'Benthic “Two Tubes”',
    subtitle: 'The War Has Just Begun',
    text: '[On Attack:] Deal 1 damage to an enemy ground unit.\n[When Defeated:] Deal 1 damage to a base.',
    front: {
      onAttack: (g, self) => {
        const foes = enemy(g, self, (u) => u.arena === 'ground')
        if (!foes.length) return
        const pick = g.chooseOne(self.controller, 'Benthic “Two Tubes”: deal 1 damage to an enemy ground unit', foes, { ai: bestHit(g, self, foes, 1) ?? 'harm', firm: true, source: self.def.id })
        if (pick) g.damage(pick, 1, self)
      },
      whenDefeated: (g, self) => {
        const p = self.controller
        const pick = g.chooseOne(p, 'Benthic “Two Tubes”: deal 1 damage to a base', [baseOf(g.other(p)), baseOf(p)], { ai: baseOf(g.other(p)), firm: true, source: self.def.id })
        if (pick) g.damage(pick, 1, self)
      },
    },
  },
  {
    card: 'swu-LAW-059',
    name: 'Highsinger',
    subtitle: 'Deadly Droid',
    text: '[When Played:] Give an Experience token to another friendly [Command] unit.\n[When Defeated:] Give an Experience token to a friendly [Aggression] unit.',
    front: {
      whenPlayed: (g, self) => highsinger(g, self, 'Command', 'another friendly Command unit'),
      whenDefeated: (g, self) => highsinger(g, self, 'Aggression', 'a friendly Aggression unit'),
    },
  },
  {
    card: 'swu-LAW-061',
    name: 'Asajj Ventress',
    subtitle: 'Reluctant Hunter',
    text: '[When Played:] You may ready another [{Bounty Hunter}] unit.',
    front: {
      whenPlayed: (g, self) => {
        const ids = all(g, (u) => u.id !== self.id && u.exhausted && g.traits(u).includes('Bounty Hunter'))
        if (!ids.length) return
        const mine = ids.filter((id) => g.controller(g.unit(id)!) === self.controller).sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))
        const pick = g.chooseOne(self.controller, 'Asajj Ventress: you may ready another Bounty Hunter unit', ids, { optional: true, ai: mine[0] ?? 'none', source: self.def.id })
        if (pick) g.ready(pick)
      },
    },
  },
  {
    card: 'swu-LAW-062',
    name: 'Defiant Hammerhead',
    text: '[On Attack:] If this unit is attacking a unit, you may give this unit {power:+4}/{hp:+0} for this attack. If you do, defeat this unit after completing this attack.',
    // The AI: when the 4 more power defeat a defender it wouldn't otherwise, one worth the
    // Hammerhead (5 or more), or the Hammerhead dies in this attack anyway
    front: {
      onAttack: (g, self) => {
        const target = self.attack?.target
        const me = g.unit(self.id)
        if (!target || target === 'base' || !g.unit(target) || !me) return
        const power = g.power(me)
        const rest = left(g, target)
        const dies = g.power(g.unit(target)!) >= left(g, self.id)
        const ai = g.tokens(target, 'Shield') === 0 && rest > power && rest <= power + 4 && (g.cost(g.unit(target)!) >= 5 || dies)
        if (!g.may(self.controller, 'Defiant Hammerhead: +4/+0 for this attack, then defeat it?', { yes: 'Boost', no: 'Skip', ai, source: self.def.id })) return
        g.buff(self.id, 4, 0, 'attack')
        g.use(self, `boost${g.state.attackers?.by?.length ?? 0}`)
      },
      whenAttackEnds: (g, self) => {
        if (g.unit(self.id) && g.used(self, `boost${g.state.attackers?.by?.length ?? 0}`)) g.defeat(self.id, self)
      },
    },
  },
  {
    card: 'swu-LAW-063',
    name: 'L3-37',
    subtitle: 'Radical Instigator',
    text: '[Hidden]\n[When Played:] Search the top 10 cards of your deck for any number of [{Droid}] units with combined cost 5 or less and play each of them for free.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const top = g.top(p, 10)
        const droids = top.filter((c) => g.def(c).type === 'unit' && g.def(c).traits.includes('Droid') && g.def(c).cost <= 5).map((c) => c.id)
        let best: string[] = []
        let bestCost = -1
        for (let mask = 0; mask < 1 << droids.length; mask++) {
          const set = droids.filter((_, i) => mask & (1 << i))
          const cost = set.reduce((s, id) => s + g.def(g.card(id)!).cost, 0)
          if (cost <= 5 && (cost > bestCost || (cost === bestCost && set.length > best.length))) {
            best = set
            bestCost = cost
          }
        }
        let picks = g.choose(p, 'L3-37: Droid units with combined cost 5 or less to play for free', droids, { min: 0, max: droids.length, ai: `ids:${best.join(',')}`, source: self.def.id, seen: top.map((c) => c.id) })
        while (picks.reduce((s, id) => s + g.def(g.card(id)!).cost, 0) > 5) picks = picks.slice(0, -1)
        for (const id of picks) g.playCard(p, id, { free: true })
        g.shuffleToBottom(p, top.filter((c) => !picks.includes(c.id) && g.player(p).deck.some((d) => d.id === c.id)).map((c) => c.id))
      },
    },
  },
  {
    card: 'swu-LAW-064',
    name: 'Zuckuss',
    subtitle: 'Dangerous',
    text: "[Saboteur]\n[On Attack:] If you control another [{Bounty Hunter}] unit, you may deal damage equal to this unit's power to a ground unit.",
    front: {
      onAttack: (g, self) => {
        const me = g.unit(self.id)
        if (!me || !friendly(g, self, (u) => u.id !== self.id && g.traits(u).includes('Bounty Hunter')).length) return
        const amount = g.power(me)
        const foes = enemy(g, self, (u) => u.arena === 'ground')
        const pick = g.chooseOne(self.controller, `Zuckuss: you may deal ${amount} damage to a ground unit`, all(g, (u) => u.arena === 'ground'), { optional: true, ai: bestHit(g, self, foes, amount) ?? mostThreat(g, foes) ?? 'none', source: self.def.id })
        if (pick) g.damage(pick, amount, self)
      },
    },
  },
  // --- Legacy of Skywalker: previewed 2026-12-17 ---
  {
    card: 'swu-SKY-021',
    name: 'Tomb of Bane',
    text: '[When the first action phase starts:] You may search the top 8 cards of your deck for a card and discard it.',
    front: {
      actionStart: (g, self) => {
        if (g.state.round !== 1) return
        const p = self.controller
        const top = g.top(p, 8)
        if (!top.length) return
        // The AI: the card most worth having in the discard pile (an inherit's fodder, a card that
        // plays from there), when one is
        const wanted = [...top].sort((a, b) => tombWorth(g, p, b.id) - tombWorth(g, p, a.id))[0]
        const pick = g.chooseOne(p, 'Tomb of Bane: search the top 8 cards of your deck for a card to discard', top.map((c) => c.id), {
          optional: true,
          ai: wanted && tombWorth(g, p, wanted.id) > 0 ? wanted.id : 'none',
          source: self.def.id,
          seen: top.map((c) => c.id),
        })
        if (!pick) return
        g.mill(p, pick)
        g.shuffleToBottom(p, top.filter((c) => c.id !== pick).map((c) => c.id))
      },
    },
  },
  {
    card: 'swu-SKY-022',
    name: 'Coven Enclave',
    text: 'Ignore the aspect penalties on units you play that share a name with a friendly leader.',
    front: {
      baseWaives: (card, leader) => card.type === 'unit' && card.name === leader.name,
    },
  },
  {
    card: 'swu-SKY-027',
    name: 'The Imperial Palace',
    text: '[When the first action phase starts:] Each player draws a card.',
    front: {
      actionStart: (g, self) => {
        if (g.state.round !== 1) return
        g.draw(self.controller, 1)
        g.draw(self.controller === 0 ? 1 : 0, 1)
      },
    },
  },
  {
    card: 'swu-SKY-028',
    name: 'Caretaker Village',
    text: '[When the first action phase starts:] Draw 2 cards, then discard 2 cards from your hand.',
    front: {
      actionStart: (g, self) => {
        if (g.state.round !== 1) return
        g.draw(self.controller, 2)
        g.discardChosen(self.controller, 2, 'Caretaker Village: discard 2 cards from your hand', self.def.id)
      },
    },
  },
  {
    card: 'swu-SKY-107',
    name: 'Shmi Skywalker',
    subtitle: "Don't Look Back",
    text: '[When Played:] You may inherit [{Force}]. If you do, search the top 5 cards of your deck for a [{Force}] unit, reveal it, and draw it.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        // The AI: when a Force unit is among the top 5 it would find (it doesn't know them: the
        // deck's share of Force units, 1 in 3 or more, makes a find likely)
        const deck = g.player(p).deck
        const force = deck.filter((c) => g.def(c).type === 'unit' && g.def(c).traits.includes('Force')).length
        const worth = deck.length > 0 && force * 3 >= deck.length
        if (!inherit(g, self, 'Force', 'Shmi Skywalker: you may inherit Force (purge a Force card from your discard pile) to search the top 5 cards of your deck for a Force unit', worth)) return
        searchDraw(g, self, 5, (c) => g.def(c).type === 'unit' && g.def(c).traits.includes('Force'), 'a Force unit')
      },
    },
  },
  // --- Secrets of Power leaders (2026-12-09 batch: the Premier leaders not yet imported) ---
  {
    card: 'swu-SEC-001',
    name: 'Chancellor Palpatine',
    subtitle: 'How Liberty Dies',
    text: '[Action [[1], Arrow]:] Search the top 5 cards of your deck for a card with [Plot], reveal it, and draw it.',
    backText: '[When Deployed:] The next card you play using [Plot] this phase costs [3] less.',
    front: {
      actions: [
        {
          label: 'search the top 5 cards for a Plot card',
          resources: 1,
          exhaust: true,
          can: (g, self) => g.player(self.controller).deck.length > 0,
          run: (g, self) => searchDraw(g, self, 5, (c) => !!g.def(c).keywords.plot, 'a card with Plot'),
        },
      ],
    },
    back: { whenDeployed: (g, self) => g.discountNext(self.controller, ':plot', 3) },
  },
  {
    card: 'swu-SEC-002',
    name: 'Jabba the Hutt',
    subtitle: 'Wonderful Human Being',
    text: '[Action [[1], Arrow]:] A friendly damaged unit deals 1 damage to an enemy unit. If the friendly unit has 3 or more damage on it, it deals 2 damage instead.',
    backText: '[When another friendly unit is dealt damage and survives:] You may have that unit deal that much damage to an enemy unit. Use this ability only once each round.',
    front: {
      actions: [
        {
          label: 'a damaged friendly unit deals 1 damage to an enemy unit',
          resources: 1,
          exhaust: true,
          can: (g, self) => friendly(g, self, (u) => u.damage > 0).length > 0 && enemy(g, self).length > 0,
          run: (g, self) => {
            const p = self.controller
            const mine = friendly(g, self, (u) => u.damage > 0)
            const worst = [...mine].sort((a, b) => g.unit(b)!.damage - g.unit(a)!.damage)[0]
            const from = g.chooseOne(p, 'Jabba the Hutt: choose a damaged friendly unit to deal the damage', mine, { ai: worst, source: self.def.id })
            if (!from) return
            const amount = g.unit(from)!.damage >= 3 ? 2 : 1
            const foes = enemy(g, self)
            const pick = g.chooseOne(p, `Jabba the Hutt: ${g.name(from)} deals ${amount} damage to an enemy unit`, foes, { ai: bestHit(g, self, foes, amount) ?? 'harm', source: self.def.id })
            if (pick) g.damage(pick, amount, { ...self, id: from })
          },
        },
      ],
    },
    back: {
      triggersIf: {
        whenFriendlyDamaged: (g, self) => !g.used(self, 'jabba') && self.other !== self.id && enemy(g, self).length > 0,
      },
      whenFriendlyDamaged: (g, self) => {
        const unit = self.other ? g.unit(self.other) : undefined
        // "and survives": still in play, with HP left
        if (!unit || unit.damage >= g.hp(unit) || g.used(self, 'jabba')) return
        const amount = self.dealt ?? 0
        if (!amount) return
        const foes = enemy(g, self)
        const best = bestHit(g, self, foes, amount)
        const pick = g.chooseOne(self.controller, `Jabba the Hutt: you may have ${g.name(unit.id)} deal ${amount} damage to an enemy unit`, foes, { optional: true, ai: best ?? (foes.length ? 'harm' : 'none'), source: self.def.id })
        if (!pick) return
        g.use(self, 'jabba')
        g.damage(pick, amount, { ...self, id: unit.id })
      },
    },
  },
  {
    card: 'swu-SEC-003',
    name: 'Lama Su',
    subtitle: 'We Modified Their Genetics',
    text: '[Action [Arrow]:] Play an upgrade from your hand on a friendly non-[{Vehicle}] unit. It costs [1] less. If you do, deal 1 damage to that unit.',
    backText: '[When this unit completes an attack:] You may play an upgrade from your discard pile on a friendly non-[{Vehicle}] unit. It costs [1] less.',
    front: {
      actions: [
        {
          label: 'play an upgrade from your hand on a friendly non-Vehicle unit for 1 less',
          exhaust: true,
          can: (g, self) => lamaUpgrades(g, self, 'hand').length > 0,
          run: (g, self) => lamaPlay(g, self, 'hand'),
        },
      ],
    },
    back: { afterAttack: (g, self) => lamaPlay(g, self, 'discard') },
  },
  {
    card: 'swu-SEC-004',
    name: 'Leia Organa',
    subtitle: 'Of A Secret Bloodline',
    text: "[Action [[1], Arrow]:] Disclose [Vigilance], [Command], [Aggression], [Cunning], or [Heroism]. If you do, give an Experience token to a unit that doesn't share an aspect with the disclosed card.",
    backText: "[On Attack:] You may disclose [{Vigilance}], [{Command}], [{Aggression}], [{Cunning}], or [{Heroism}]. If you do, give an Experience token to a unit that doesn't share an aspect with the disclosed card.",
    front: {
      actions: [
        {
          label: 'disclose an aspect: an Experience token',
          resources: 1,
          exhaust: true,
          can: (g, self) => leiaBloodline(g, self, true).length > 0,
          run: (g, self) => leiaDisclose(g, self, false),
        },
      ],
    },
    back: { onAttack: (g, self) => leiaDisclose(g, self, true) },
  },
  {
    card: 'swu-SEC-005',
    name: 'Satine Kryze',
    subtitle: 'Standing on Principles',
    text: '[Action [Arrow]:] Heal up to 2 damage from a unit. If you do, deal that much damage to your base.',
    backText: '[Restore 4]',
    front: {
      actions: [
        {
          label: 'heal up to 2 damage from a unit; as much to your base',
          exhaust: true,
          can: (g, self) => friendly(g, self, (u) => u.damage > 0).length > 0,
          run: (g, self) => {
            const p = self.controller
            const ids = all(g, (u) => u.damage > 0)
            const mine = friendly(g, self, (u) => u.damage > 0)
            const best = [...mine].sort((a, b) => g.cost(g.unit(b)!) - g.cost(g.unit(a)!))[0]
            const pick = g.chooseOne(p, 'Satine Kryze: heal up to 2 damage from a unit; your base takes as much', ids, { optional: true, ai: best ?? 'none', source: self.def.id })
            if (!pick) return
            const amount = Math.min(2, g.unit(pick)!.damage)
            g.heal(pick, amount, self)
            g.damage(baseOf(p), amount, self)
          },
        },
      ],
    },
  },
  {
    card: 'swu-SEC-006',
    name: 'Colonel Yularen',
    subtitle: 'This Is Why We Plan',
    text: '[Action [Arrow]:] Attack with a unit. Then, you may attack with another unit that costs less than it.',
    backText: '[When this unit completes an attack:] You may attack with another unit that costs 4 or less.',
    front: {
      actions: [
        {
          label: 'attack with a unit, then another that costs less',
          exhaust: true,
          can: (g, self) => friendly(g, self, (u) => g.canAttack(u.id)).length > 0,
          run: (g, self) => {
            const p = self.controller
            const ids = friendly(g, self, (u) => g.canAttack(u.id))
            const first = g.chooseOne(p, 'Colonel Yularen: attack with a unit', ids, { ai: 'help', source: self.def.id })
            if (!first) return
            const cost = g.cost(g.unit(first)!)
            g.attackWith(first)
            const next = friendly(g, self, (u) => u.id !== first && g.cost(u) < cost && g.canAttack(u.id))
            if (!next.length) return
            const second = g.chooseOne(p, 'Colonel Yularen: you may attack with another unit that costs less', next, { optional: true, ai: 'help', source: self.def.id })
            if (second) g.attackWith(second)
          },
        },
      ],
    },
    back: {
      afterAttack: (g, self) => {
        const ids = friendly(g, self, (u) => u.id !== self.id && g.cost(u) <= 4 && g.canAttack(u.id))
        if (!ids.length) return
        const pick = g.chooseOne(self.controller, 'Colonel Yularen: you may attack with another unit that costs 4 or less', ids, { optional: true, ai: 'help', source: self.def.id })
        if (pick) g.attackWith(pick)
      },
    },
  },
  {
    card: 'swu-SEC-007',
    name: 'Dryden Vos',
    subtitle: 'I Never Ask Twice',
    text: '[Action [Arrow, discard a card that costs 6 or more from your hand]:] Play a unit that costs 5 or less from your hand. It gains [Ambush] for this phase.',
    backText: '[Overwhelm]\n[Action [discard a card from your hand]:] Play a unit from your hand. It gains [Ambush] for this phase.',
    front: {
      actions: [
        {
          label: 'discard a 6+ cost card: play a unit that costs 5 or less, with Ambush',
          exhaust: true,
          can: (g, self) => drydenCan(g, self, 6, 5),
          run: (g, self) => drydenPlay(g, self, 6, 5),
        },
      ],
    },
    back: {
      actions: [
        {
          label: 'discard a card: play a unit from your hand, with Ambush',
          can: (g, self) => drydenCan(g, self, 0, Infinity),
          run: (g, self) => drydenPlay(g, self, 0, Infinity),
        },
      ],
    },
  },
  {
    card: 'swu-SEC-008',
    name: 'Bail Organa',
    subtitle: 'Doing Everything He Can',
    text: "[Action [[1], Arrow]:] If a friendly unit was defeated this phase, return a friendly resource to its owner's hand. If you do, put the top card of your deck into play as a resource.",
    backText: '[When you play a card from your resources:] Heal 1 damage from your base.',
    front: {
      actions: [
        {
          label: 'return a resource to hand; the top card of your deck as a resource',
          resources: 1,
          exhaust: true,
          can: (g, self) => g.fellThisPhase(self.controller, (d) => d.type === 'unit') && g.player(self.controller).resources.length > 0,
          run: (g, self) => {
            const p = self.controller
            if (!g.fellThisPhase(p, (d) => d.type === 'unit')) return
            const player = g.player(p)
            const ids = player.resources.map((r) => r.card.id)
            // The AI: the dearest card it can still use, ready or not (an exhausted one first)
            const byCost = [...player.resources].sort((a, b) => Number(b.exhausted) - Number(a.exhausted) || g.def(b.card).cost - g.def(a.card).cost)
            const pick = g.chooseOne(p, "Bail Organa: return a friendly resource to its owner's hand", ids, { ai: byCost[0]?.card.id ?? null, source: self.def.id })
            const slot = player.resources.find((r) => r.card.id === pick)
            if (!slot) return
            player.resources = player.resources.filter((r) => r !== slot)
            g.player(p).hand.push(slot.card)
            g.log(`${player.name} returns ${g.def(slot.card).name} from their resources to their hand`, p)
            g.resourceFromDeck(p)
          },
        },
      ],
    },
    back: {
      triggersIf: { whenYouPlay: (_g, self) => !!(self.smuggled || self.plot) },
      whenYouPlay: (g, self) => g.heal(baseOf(self.controller), 1, self),
    },
  },
  {
    card: 'swu-SEC-009',
    name: 'Mon Mothma',
    subtitle: 'Forming a Coalition',
    text: 'Ignore the aspect penalties on non-[Villainy] [{Official}] units you play.',
    backText: 'Ignore the aspect penalties on non-[Villainy] [{Official}] units you play.\nEach other friendly [{Official}] unit gets +0/+1.',
    front: { leaderWaives: (card) => monMothmaWaives(card) },
    back: {
      leaderWaives: (card) => monMothmaWaives(card),
      gives: (g, self, unit) => (unit.id !== self.id && g.controller(unit) === self.controller && g.hasTrait(unit, 'Official') ? { hp: 1 } : undefined),
    },
  },
  {
    card: 'swu-SEC-010',
    name: 'Dedra Meero',
    subtitle: 'Not Wasting Time',
    text: "[Action [[1], Arrow]:] Choose an enemy unit. Its controller may deal 2 damage to it. If they don't, draw a card.",
    backText: 'While you have more cards in hand than an opponent, this unit gains [Raid 2].',
    front: {
      actions: [
        {
          label: 'an enemy unit takes 2 damage, or you draw a card',
          resources: 1,
          exhaust: true,
          can: (g, self) => enemy(g, self).length > 0,
          run: (g, self) => {
            const p = self.controller
            const foes = enemy(g, self)
            // The AI: the enemy unit 2 damage defeats (they'd rather let it draw), else the toughest
            const pick = g.chooseOne(p, 'Dedra Meero: choose an enemy unit', foes, { ai: bestHit(g, self, foes, 2) ?? 'harm', source: self.def.id })
            if (!pick) return
            const unit = g.unit(pick)!
            const foe = g.controller(unit)
            // Their AI takes the damage when it survives it and isn't worth much more than a card
            const survives = g.hp(unit) - unit.damage > 2
            if (g.may(foe, `Dedra Meero: deal 2 damage to ${g.name(pick)}? If you don't, ${g.player(p).name} draws a card`, { yes: 'Deal 2 damage', no: 'Let them draw', ai: survives, source: self.def.id })) g.damage(pick, 2, self)
            else g.draw(p, 1)
          },
        },
      ],
    },
    back: {
      gives: (g, self, unit) => (unit.id === self.id && g.player(self.controller).hand.length > g.player(g.other(self.controller)).hand.length ? { keywords: { raid: 2 } } : undefined),
    },
  },
  {
    card: 'swu-SEC-011',
    name: 'Governor Pryce',
    subtitle: 'Tyrant of Lothal',
    text: '[Action [[1], Arrow]:] Ready a token unit.',
    backText: 'This unit gets [+1/+0] for each ready friendly token unit.\n[On Attack:] Create a Spy token.',
    front: {
      actions: [
        {
          label: 'ready a token unit',
          resources: 1,
          exhaust: true,
          can: (g, self) => friendly(g, self, (u) => u.exhausted && !!g.def(u).token).length > 0,
          run: (g, self) => {
            const ids = all(g, (u) => u.exhausted && !!g.def(u).token)
            const mine = friendly(g, self, (u) => u.exhausted && !!g.def(u).token).sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))
            const pick = g.chooseOne(self.controller, 'Governor Pryce: ready a token unit', ids, { ai: mine[0] ?? 'help', source: self.def.id })
            if (pick) g.ready(pick)
          },
        },
      ],
    },
    back: {
      gives: (g, self, unit) => {
        if (unit.id !== self.id) return undefined
        const ready = friendly(g, self, (u) => !u.exhausted && !!g.def(u).token).length
        return ready ? { power: ready } : undefined
      },
      onAttack: (g, self) => {
        g.createToken(self.controller, 'Spy')
      },
    },
  },
  {
    card: 'swu-SEC-012',
    name: 'Cassian Andor',
    subtitle: 'Climb!',
    text: "Friendly units that have damaged an opponent's base this phase can't be attacked.",
    backText: "[Overwhelm]\nWhile you have the initiative, this unit isn't defeated by having no remaining HP and can't be defeated by enemy card abilities.",
    front: {
      automatic: { whenFriendlyDamagesBase: true },
      whenFriendlyDamagesBase: (g, self) => {
        if (self.other && g.unit(self.other)) g.untouchableThisPhase(self.other)
      },
    },
    back: {
      guardedIf: (g, self) => g.state.initiative === self.controller,
    },
  },
  {
    card: 'swu-SEC-013',
    name: 'Luthen Rael',
    subtitle: "Don't You Want To Fight For Real?",
    text: '[When a friendly unit is defeated while attacking:] You may exhaust this leader. If you do, deal 1 damage to a unit or base.',
    backText: '[When a friendly unit is defeated while attacking:] You may deal 2 damage to a unit or base.',
    front: {
      triggersIf: { whenFriendlyDefeated: (g, self) => self.attack?.attacker === self.other && g.leaderReady(self.controller) },
      whenFriendlyDefeated: (g, self) => luthenHit(g, self, 1),
    },
    back: {
      triggersIf: { whenFriendlyDefeated: (_g, self) => self.attack?.attacker === self.other },
      whenFriendlyDefeated: (g, self) => luthenHit(g, self, 2),
    },
  },
  {
    card: 'swu-SEC-014',
    name: 'Sly Moore',
    subtitle: 'Cipher in the Dark',
    text: '[Action [[1], Arrow]:] If there are 4 or more exhausted units in play, create a Spy token.',
    backText: '[On Attack:] You may deal 2 damage to an exhausted unit.',
    front: {
      actions: [
        {
          label: 'create a Spy token',
          resources: 1,
          exhaust: true,
          can: (g) => all(g, (u) => u.exhausted).length >= 4,
          run: (g, self) => {
            if (all(g, (u) => u.exhausted).length >= 4) g.createToken(self.controller, 'Spy')
          },
        },
      ],
    },
    back: {
      onAttack: (g, self) => {
        const ids = all(g, (u) => u.exhausted && u.id !== self.id)
        if (!ids.length) return
        const foes = enemy(g, self, (u) => u.exhausted)
        const pick = g.chooseOne(self.controller, 'Sly Moore: you may deal 2 damage to an exhausted unit', ids, { optional: true, ai: bestHit(g, self, foes, 2) ?? (foes.length ? 'harm' : 'none'), source: self.def.id })
        if (pick) g.damage(pick, 2, self)
      },
    },
  },
  {
    card: 'swu-SEC-015',
    name: 'C-3PO',
    subtitle: 'Human Cyborg Relations',
    text: '[Action [[1], Arrow]:] If you control an exhausted unit, exhaust a unit.',
    backText: '[On Attack:] If you control another exhausted unit, you may exhaust a unit.',
    front: {
      actions: [
        {
          label: 'exhaust a unit',
          resources: 1,
          exhaust: true,
          can: (g, self) => friendly(g, self, (u) => u.exhausted).length > 0 && enemy(g, self, (u) => !u.exhausted).length > 0,
          run: (g, self) => {
            if (!friendly(g, self, (u) => u.exhausted).length) return
            threepioExhaust(g, self, false)
          },
        },
      ],
    },
    back: {
      onAttack: (g, self) => {
        if (!friendly(g, self, (u) => u.exhausted && u.id !== self.id).length) return
        threepioExhaust(g, self, true)
      },
    },
  },
  {
    card: 'swu-SEC-017',
    name: 'Sabé',
    subtitle: "Queen's Shadow",
    text: "[When a friendly unit deals combat damage to a base:] You may exhaust this leader. If you do, look at the top 2 cards of the defending player's deck. Discard 1 of those cards.",
    backText: "[Raid 1]\n[When this unit deals combat damage to a base:] Look at the defending player's hand. You may discard a card from it. If you do, that player draws a card.",
    front: {
      triggersIf: { whenCombatDamageBase: (g, self) => g.leaderReady(self.controller) && g.player(g.other(self.controller)).deck.length > 0 },
      whenCombatDamageBase: (g, self) => {
        const p = self.controller
        const foe = g.other(p)
        if (!g.leaderReady(p) || !g.may(p, "Sabé: exhaust this leader to look at the top 2 cards of the defending player's deck and discard 1?", { yes: 'Exhaust', no: 'Skip', ai: true, source: self.def.id })) return
        g.exhaustLeader(p)
        const top = g.top(foe, 2).map((c) => c.id)
        if (!top.length) return
        // The AI discards the dearer one
        const dearest = [...top].sort((a, b) => g.def(g.card(b)!).cost - g.def(g.card(a)!).cost)[0]
        const pick = g.chooseOne(p, 'Sabé: discard 1 of those cards', top, { ai: dearest, seen: top, source: self.def.id })
        if (pick) g.mill(foe, pick)
      },
    },
    back: {
      triggersIf: { whenCombatDamageBase: (_g, self) => self.other === self.id },
      whenCombatDamageBase: (g, self) => {
        const p = self.controller
        const foe = g.other(p)
        const hand = g.player(foe).hand.map((c) => c.id)
        if (!hand.length) return
        // The AI: the card whose play would help them most
        const pick = g.chooseOne(p, "Sabé: you may discard a card from the defending player's hand; they draw a card", hand, { optional: true, ai: 'strip', seen: hand, source: self.def.id })
        if (!pick) return
        g.discard(foe, pick)
        g.draw(foe, 1)
      },
    },
  },
  {
    card: 'swu-SEC-018',
    name: 'DJ',
    subtitle: 'Need a Lift?',
    text: '[Action [Arrow]:] Choose a friendly unit. If you do, play a unit from your hand. It costs [1] less. The chosen unit captures it.',
    backText: '[Saboteur]\nFriendly units that are rescued enter play ready.',
    front: {
      actions: [
        {
          label: 'play a unit for 1 less; a friendly unit captures it',
          exhaust: true,
          can: (g, self) => friendly(g, self, (u) => !g.isLeader(u)).length > 0 && unitsToPlay(g, self.controller, 1).length > 0,
          run: (g, self) => {
            const p = self.controller
            // The AI: the unit most likely to be defeated soon, so the captured unit comes back
            const mine = friendly(g, self, (u) => !g.isLeader(u)).sort((a, b) => g.hp(g.unit(a)!) - g.unit(a)!.damage - (g.hp(g.unit(b)!) - g.unit(b)!.damage))
            const guard = g.chooseOne(p, 'DJ: choose a friendly unit', mine, { ai: mine[0] ?? null, source: self.def.id })
            if (!guard) return
            const pick = g.chooseOne(p, 'DJ: play a unit from your hand for 1 less; the chosen unit captures it', unitsToPlay(g, p, 1), { ai: 'best', source: self.def.id })
            if (!pick || !g.playCard(p, pick, { discount: 1 })) return
            if (g.unit(pick) && g.unit(guard)) g.capture(guard, pick)
          },
        },
      ],
    },
    back: { rescuedReady: true },
  },
  // --- Ashes of the Empire leaders (2026-12-09 batch: the Premier leaders not yet imported) ---
  {
    card: 'swu-ASH-001',
    name: 'The Armorer',
    subtitle: 'Steel Shapes Us',
    text: '[Action [Arrow]:] Play an upgrade from your resources on a unit that entered play this phase. If you do, resource the top card of your deck.',
    backText: '[When Attack Ends:] You may play an upgrade from your resources on a friendly unit. If you do, resource the top card of your deck.',
    front: {
      actions: [
        {
          label: 'play an upgrade from your resources on a unit that entered play this phase',
          exhaust: true,
          can: (g, self) => armorerUpgrades(g, self.controller, newcomers(g)).length > 0,
          run: (g, self) => armorerPlay(g, self, newcomers(g), false),
        },
      ],
    },
    back: {
      whenAttackEnds: (g, self) => armorerPlay(g, self, friendly(g, self), true),
    },
  },
  {
    card: 'swu-ASH-002',
    name: 'Fennec Shand',
    subtitle: 'Ready for War',
    text: '[Action [[1], Arrow, exhaust a friendly unit]:] Play a unit from your hand. It enters play ready.',
    backText: '[Saboteur]\n[Action [[1], exhaust a friendly unit]:] Play a unit from your hand. It enters play ready.',
    front: { actions: [{ label: 'exhaust a friendly unit: play a unit from your hand, ready', resources: 1, exhaust: true, can: (g, self) => fennecCan(g, self), run: (g, self) => fennecPlay(g, self) }] },
    back: { actions: [{ label: 'exhaust a friendly unit: play a unit from your hand, ready', resources: 1, can: (g, self) => fennecCan(g, self), run: (g, self) => fennecPlay(g, self) }] },
  },
  {
    card: 'swu-ASH-003',
    name: 'Baylan Skoll',
    subtitle: 'Power Beyond Dream',
    text: "[Action [[1], Arrow]:] Give a friendly unit +2/+2 for this phase if it's the only unit you control in its arena.",
    backText: "[On Attack:] You may give a friendly unit +2/+2 and [Sentinel] for this phase if it's the only non-leader unit you control in its arena.",
    front: {
      actions: [
        {
          label: 'give the only friendly unit in its arena +2/+2',
          resources: 1,
          exhaust: true,
          can: (g, self) => alone(g, self, false).length > 0,
          run: (g, self) => {
            const ids = alone(g, self, false)
            const pick = g.chooseOne(self.controller, "Baylan Skoll: give a friendly unit that's the only unit you control in its arena +2/+2 for this phase", ids, { ai: 'help', source: self.def.id })
            if (pick) g.buff(pick, 2, 2, 'phase')
          },
        },
      ],
    },
    back: {
      onAttack: (g, self) => {
        const ids = alone(g, self, true)
        if (!ids.length) return
        const pick = g.chooseOne(self.controller, "Baylan Skoll: you may give a friendly unit that's the only non-leader unit you control in its arena +2/+2 and Sentinel for this phase", ids, { optional: true, ai: 'help', source: self.def.id })
        if (!pick) return
        g.buff(pick, 2, 2, 'phase')
        g.grant(pick, { sentinel: true }, 'phase', self.def.id)
      },
    },
  },
  {
    card: 'swu-ASH-004',
    name: 'Grand Admiral Thrawn',
    subtitle: 'Victory is Mine',
    text: '[Action [Arrow]:] Attack with a unit. It gains [Restore 2] for this attack if you control the same number of units as the defending player.',
    backText: '[Restore 2]\n[On Attack:] If you control more units than the defending player, you may defeat a non-leader unit they control.',
    front: {
      actions: [
        {
          label: 'attack with a unit',
          exhaust: true,
          can: (g, self) => friendly(g, self, (u) => g.canAttack(u.id)).length > 0,
          run: (g, self) => {
            const ids = friendly(g, self, (u) => g.canAttack(u.id))
            const pick = g.chooseOne(self.controller, 'Grand Admiral Thrawn: attack with a unit', ids, { ai: 'help', source: self.def.id })
            if (!pick) return
            if (friendly(g, self).length === enemy(g, self).length) g.grant(pick, { restore: 2 }, 'attack', self.def.id)
            g.attackWith(pick)
          },
        },
      ],
    },
    back: {
      onAttack: (g, self) => {
        if (friendly(g, self).length <= enemy(g, self).length) return
        const ids = enemy(g, self, (u) => !g.isLeader(u))
        if (!ids.length) return
        const pick = g.chooseOne(self.controller, 'Grand Admiral Thrawn: you may defeat a non-leader unit the defending player controls', ids, { optional: true, ai: mostThreat(g, ids) ?? 'harm', source: self.def.id })
        if (pick) g.defeat(pick)
      },
    },
  },
  {
    card: 'swu-ASH-007',
    name: 'Grand Admiral Sloane',
    subtitle: 'Holding the Empire Together',
    text: '[Action [Arrow]:] Choose one:\n• Give each ground unit [Sentinel] and [Overwhelm] for this phase.\n• Give each space unit [Sentinel] and [Overwhelm] for this phase.',
    backText: '[Overwhelm]\nEach other friendly unit gains [Overwhelm] and [Sentinel].',
    front: {
      actions: [
        {
          label: 'Sentinel and Overwhelm for each unit in an arena',
          exhaust: true,
          // Used when it does something for its side: an arena where its units outnumber the enemy's
          can: (g, self) => (['ground', 'space'] as const).some((a) => sloaneEdge(g, self, a) > 0),
          run: (g, self) => {
            const arenas = ['ground', 'space'] as const
            const best = sloaneEdge(g, self, 'space') > sloaneEdge(g, self, 'ground') ? 1 : 0
            const pick = g.option(self.controller, 'Grand Admiral Sloane: give each unit in an arena Sentinel and Overwhelm for this phase', ['Each ground unit', 'Each space unit'], { ai: best, source: self.def.id })
            for (const id of all(g, (u) => u.arena === arenas[pick])) g.grant(id, { sentinel: true, overwhelm: true }, 'phase', self.def.id)
          },
        },
      ],
    },
    back: {
      gives: (g, self, unit) => (unit.id !== self.id && g.controller(unit) === self.controller ? { keywords: { overwhelm: true, sentinel: true } } : undefined),
    },
  },
  {
    card: 'swu-ASH-008',
    name: 'Moff Gideon',
    subtitle: 'Indomitable Warlord',
    text: '[Action [Arrow]:] If a friendly [{Imperial}] unit was defeated this phase, play a unit from your hand. It costs [1] less.',
    backText: 'This unit gains each of the following [Keywords] if it is on an [{Imperial}] unit in your discard pile: [Ambush], [Grit], [Hidden], [Overwhelm], [Saboteur], [Sentinel], [Shielded], [Support].',
    front: {
      actions: [
        {
          label: 'play a unit from your hand for 1 less',
          exhaust: true,
          can: (g, self) => imperialFell(g, self.controller) && unitsToPlay(g, self.controller, 1).length > 0,
          run: (g, self) => {
            const p = self.controller
            if (!imperialFell(g, p)) return
            const pick = g.chooseOne(p, 'Moff Gideon: play a unit from your hand; it costs 1 less', unitsToPlay(g, p, 1), { ai: 'best', source: self.def.id })
            if (pick) g.playCard(p, pick, { discount: 1 })
          },
        },
      ],
    },
    back: {
      // [Support] is a "when played" keyword: a deployed leader isn't played, so it adds nothing here
      gives: (g, self, unit) => {
        if (unit.id !== self.id) return undefined
        const keywords: Keywords = {}
        for (const card of g.player(self.controller).discard) {
          const d = g.def(card)
          if (d.type !== 'unit' || !d.traits.includes('Imperial')) continue
          for (const k of ['ambush', 'grit', 'hidden', 'overwhelm', 'saboteur', 'sentinel', 'shielded'] as const) if (d.keywords[k]) keywords[k] = true
        }
        return Object.keys(keywords).length ? { keywords } : undefined
      },
    },
  },
  {
    card: 'swu-ASH-010',
    name: 'Bo-Katan Kryze',
    subtitle: 'Reclaiming Mandalore',
    text: '[Action [[2], Arrow]:] If you control a unit in each arena, create a Mandalorian token.',
    backText: 'Other friendly [{Mandalorian}] units gets +1/+0.\n[On Attack:] If you control a unit in each arena, create a Mandalorian token.',
    front: {
      actions: [
        {
          label: 'create a Mandalorian token',
          resources: 2,
          exhaust: true,
          can: (g, self) => bothArenas(g, self),
          run: (g, self) => {
            if (bothArenas(g, self)) g.createToken(self.controller, 'Mandalorian')
          },
        },
      ],
    },
    back: {
      gives: (g, self, unit) => (unit.id !== self.id && g.controller(unit) === self.controller && g.hasTrait(unit, 'Mandalorian') ? { power: 1 } : undefined),
      onAttack: (g, self) => {
        if (bothArenas(g, self)) g.createToken(self.controller, 'Mandalorian')
      },
    },
  },
  {
    card: 'swu-ASH-011',
    name: 'Cad Bane',
    subtitle: 'Still Faster than You',
    text: '[Action [Arrow]:] Deal 1 damage to a unit with 2 or more remaining HP.',
    backText: '[Overwhelm]\n[On Attack:] You may deal 1 damage to a unit with 2 or more remaining HP.',
    front: {
      actions: [
        {
          label: 'deal 1 damage to a unit with 2 or more remaining HP',
          exhaust: true,
          can: (g, self) => enemy(g, self, (u) => g.hp(u) - u.damage >= 2).length > 0,
          run: (g, self) => cadBaneHit(g, self, false),
        },
      ],
    },
    back: { onAttack: (g, self) => cadBaneHit(g, self, true) },
  },
  {
    card: 'swu-ASH-012',
    name: 'Vane',
    subtitle: 'Quarrelsome Pirate',
    text: '[Action [Arrow, defeat a friendly upgrade]:] Deal 2 damage to a base.',
    backText: '[On Attack:] You may defeat a friendly upgrade. If you do, deal 2 damage to the defending unit or a base.',
    front: {
      actions: [
        {
          label: 'defeat a friendly upgrade: deal 2 damage to a base',
          exhaust: true,
          can: (g, self) => vaneUpgrades(g, self.controller).length > 0,
          run: (g, self) => {
            if (!vaneSpend(g, self, false)) return
            const pick = g.chooseOne(self.controller, 'Vane: deal 2 damage to a base', [baseOf(0), baseOf(1)], { ai: baseOf(g.other(self.controller)), source: self.def.id })
            if (pick) g.damage(pick, 2, self)
          },
        },
      ],
    },
    back: {
      onAttack: (g, self) => {
        if (!vaneSpend(g, self, true)) return
        const target = self.attack?.target
        const ids = [...(target && target !== 'base' && g.unit(target) ? [target] : []), baseOf(0), baseOf(1)]
        const defender = target && target !== 'base' ? g.unit(target) : undefined
        // The AI: the defender when 2 more defeats it or saves Vane, else the enemy base
        const kills = defender && g.hp(defender) - defender.damage <= 2
        const pick = g.chooseOne(self.controller, 'Vane: deal 2 damage to the defending unit or a base', ids, { ai: kills ? defender!.id : baseOf(g.other(self.controller)), source: self.def.id })
        if (pick) g.damage(pick, 2, self)
      },
    },
  },
  {
    card: 'swu-ASH-014',
    name: 'The Mandalorian',
    subtitle: "We Can't Keep Running",
    text: '[When you take the initiative:] You may pay [1]. If you do, draw a card.',
    backText: '[Support]\n[On Attack:] If you have the initiative, you may draw a card.',
    front: {
      whenYouTakeInitiative: (g, self) => {
        const p = self.controller
        if (!g.canPay(p, 1)) return
        if (!g.may(p, 'The Mandalorian: pay 1 to draw a card?', { yes: 'Pay 1, draw', no: 'Skip', ai: true, source: self.def.id })) return
        g.pay(p, 1)
        g.draw(p, 1)
      },
    },
    back: {
      // [Support] is a "when played" keyword: a deployed leader isn't played, so it adds nothing here
      onAttack: (g, self) => {
        const p = self.controller
        if (g.state.initiative !== p) return
        if (g.may(p, 'The Mandalorian: draw a card?', { yes: 'Draw', no: 'Skip', ai: true, source: self.def.id })) g.draw(p, 1)
      },
    },
  },
  {
    card: 'swu-ASH-015',
    name: 'Emperor Palpatine',
    subtitle: 'According to My Design',
    text: '[Action [Arrow]:] Choose an exhausted friendly unit. Give an Advantage token to it for each other friendly unit.',
    backText: '[On Attack:] You may choose another exhausted friendly unit. If you do, give an Advantage token to it for each other friendly unit.',
    front: {
      actions: [
        {
          label: 'Advantage tokens to an exhausted friendly unit',
          exhaust: true,
          // Used when it gives at least one
          can: (g, self) => friendly(g, self, (u) => u.exhausted).length > 0 && friendly(g, self).length > 1,
          run: (g, self) => palpatineDesign(g, self, false),
        },
      ],
    },
    back: { onAttack: (g, self) => palpatineDesign(g, self, true) },
  },
  {
    card: 'swu-ASH-016',
    name: 'Shin Hati',
    subtitle: 'Eager Adversary',
    text: "[When a friendly unit's attack ends:] You may exhaust this leader. If you do, exhaust a unit that costs less than the amount of combat damage dealt to a base this attack.",
    backText: "[When a friendly unit's attack ends:] You may exhaust a unit that costs less than the amount of combat damage dealt to a base this attack. Use this ability only once each round.",
    front: {
      triggersIf: { whenFriendlyAttackEnds: (g, self) => g.leaderReady(self.controller) && shinTargets(g, self).length > 0 },
      whenFriendlyAttackEnds: (g, self) => shinExhaust(g, self, true),
    },
    back: {
      triggersIf: { whenFriendlyAttackEnds: (g, self) => !g.used(self, 'shin') && shinTargets(g, self).length > 0 },
      whenFriendlyAttackEnds: (g, self) => shinExhaust(g, self, false),
    },
  },
  {
    card: 'swu-ASH-018',
    name: 'Grogu',
    subtitle: 'Charming Companion',
    text: '',
    backText: 'While another friendly unit is defending, it gets +1/+0.\nWhile another friendly unit is attacking, the defending unit gets -1/-0.',
    front: {},
    back: {
      gives: (g, self, unit) => {
        const attack = g.state.attack
        if (!attack || attack.target !== unit.id) return undefined
        const attacker = g.unit(attack.attacker)
        // Defending, friendly: +1/+0; defending against another friendly unit: -1/-0
        if (g.controller(unit) === self.controller) return unit.id !== self.id ? { power: 1 } : undefined
        return attacker && attacker.id !== self.id && g.controller(attacker) === self.controller ? { power: -1 } : undefined
      },
    },
  },
]

// --- Premier's Jedi: helpers ---

const consularUnits = (g: Game, p: PlayerId) => g.player(p).hand.filter((c) => g.def(c).type === 'unit' && g.canPlay(p, c.id, { discount: 2 })).map((c) => c.id)
// Qui-Gon Jinn, Influencing Chance: the top 3 looked at, 1 may be discarded (the AI: an event or
// upgrade it can't afford soon, the dearest card over its resources), the rest back on top as they were
function influencingChance(g: Game, self: Self) {
  const p = self.controller
  const top = g.top(p, 3)
  if (!top.length) return
  const room = g.player(p).resources.length + 1
  const worst = [...top].filter((c) => g.def(c).cost > room + 1).sort((a, b) => g.def(b).cost - g.def(a).cost)[0]
  const pick = g.chooseOne(p, 'Qui-Gon Jinn: you may discard 1 of the top 3 cards of your deck', top.map((c) => c.id), { optional: true, ai: worst?.id ?? 'none', source: self.def.id, seen: top.map((c) => c.id) })
  if (pick) g.mill(p, pick)
}
// Ezra Bridger, The Force is All I Need: "[On Attack:] If this unit is upgraded, you may give a
// unit -3/-0 for this phase." His own, or the one a unit he supports gains (self: the attacker)
function ezraWeakens(g: Game, self: Self) {
  if (!g.unit(self.id)?.upgrades.length) return
  const ids = all(g)
  const foes = enemy(g, self).sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))
  const pick = g.chooseOne(self.controller, 'Ezra Bridger: you may give a unit -3/-0 for this phase', ids, { optional: true, ai: foes[0] ?? 'none', source: 'swu-ASH-209' })
  if (pick) g.buff(pick, -3, 0, 'phase')
}
// Ahsoka Tano, Trust in the Force: the units with less power than a friendly unit
function trustTargets(g: Game, self: Self) {
  const most = Math.max(-1, ...friendly(g, self).map((id) => g.power(g.unit(id)!)))
  return all(g, (u) => g.power(u) < most)
}
const creatureOrSpectre = (g: Game) => (u: UnitState) => g.hasTrait(u, 'Creature') || g.hasTrait(u, 'Spectre')

// Barriss Offee: "[Action [(Arrow,) use the Force]:] Play an event from your hand. It costs [1] less."
function barrissAction(exhaust: boolean): ActionAbility {
  const events = (g: Game, p: PlayerId) => g.player(p).hand.filter((c) => g.def(c).type === 'event' && g.canPlay(p, c.id, { discount: 1 })).map((c) => c.id)
  return {
    label: 'use the Force: play an event from your hand for 1 less',
    exhaust,
    can: (g, self) => g.hasForce(self.controller) && events(g, self.controller).length > 0,
    run: (g, self) => {
      const p = self.controller
      if (!g.useForce(p)) return
      const pick = g.chooseOne(p, 'Barriss Offee: play an event from your hand (it costs 1 less)', events(g, p), { ai: 'best', source: self.def.id })
      if (pick) g.playCard(p, pick, { discount: 1 })
    },
  }
}

// Anakin Skywalker, Tempted by the Dark Side: a Villainy non-unit card, its aspect penalties ignored
function temptedAction(exhaust: boolean): ActionAbility {
  const cards = (g: Game, p: PlayerId) =>
    g.player(p).hand.filter((c) => g.def(c).type !== 'unit' && g.def(c).aspects.includes('Villainy') && g.canPlay(p, c.id, { discount: g.penalty(p, c.id) })).map((c) => c.id)
  return {
    label: 'use the Force: play a Villainy non-unit card, ignoring its aspect penalties',
    exhaust,
    can: (g, self) => g.hasForce(self.controller) && cards(g, self.controller).length > 0,
    run: (g, self) => {
      const p = self.controller
      if (!g.useForce(p)) return
      const pick = g.chooseOne(p, 'Anakin Skywalker: play a Villainy non-unit card from your hand, ignoring its aspect penalties', cards(g, p), { ai: 'best', source: self.def.id })
      if (pick) g.playCard(p, pick, { discount: g.penalty(p, pick) })
    },
  }
}

// Qui-Gon Jinn, Student of the Living Force: a friendly non-leader unit back to its owner's hand,
// then a non-Villainy unit that costs less from the hand, free. The AI returns a damaged unit
// that has a cheaper one to swap in (its When Played again, its damage gone); optional: only then
function quiGonSwap(g: Game, self: Self, optional: boolean) {
  const p = self.controller
  const swaps = (cost: number) => g.player(p).hand.filter((c) => g.def(c).type === 'unit' && !g.def(c).aspects.includes('Villainy') && g.def(c).cost < cost)
  const ids = friendly(g, self, (u) => !g.isLeader(u) && u.id !== (optional ? self.id : ''))
  const good = ids.filter((id) => swaps(g.cost(g.unit(id)!)).length > 0).sort((a, b) => g.unit(b)!.damage - g.unit(a)!.damage)
  const best = good.find((id) => g.unit(id)!.damage > 0) ?? (optional ? undefined : good[0])
  const pick = g.chooseOne(p, "Qui-Gon Jinn: return a friendly non-leader unit to its owner's hand", ids, { optional, ai: best ?? (optional ? 'none' : 'cheap'), source: self.def.id })
  if (!pick) return
  const cost = g.cost(g.unit(pick)!)
  g.returnToHand(pick)
  const play = swaps(cost).filter((c) => g.canPlay(p, c.id, { free: true })).map((c) => c.id)
  const next = g.chooseOne(p, `Qui-Gon Jinn: play a non-Villainy unit that costs less than ${cost} from your hand for free`, play, { ai: 'best', source: self.def.id })
  if (next) g.playCard(p, next, { free: true })
}

// --- Legacy of Skywalker's mechanics ---

// Inherit [{Trait}]: "purge a [Trait] card from your discard pile" (its reminder text; purged:
// out of the game). "You may": wanted, whether the AI does; it purges the cheapest such card.
// The card purged, or undefined
function inherit(g: Game, self: Self, trait: string, text: string, wanted: boolean, pickFor?: (ids: string[]) => string | undefined) {
  const p = self.controller
  const ids = g.player(p).discard.filter((c) => c.id !== self.id && g.def(c).traits.includes(trait)).map((c) => c.id)
  if (!ids.length) return undefined
  // The AI: the card least worth keeping in the discard pile, then the cheapest
  const cheapest = [...ids].sort((a, b) => discardWorth(g, p, a) - discardWorth(g, p, b) || g.def(g.card(a)!).cost - g.def(g.card(b)!).cost)[0]
  const pick = g.chooseOne(p, text, ids, { optional: true, ai: wanted ? (pickFor?.(ids) ?? cheapest) : 'none', source: self.def.id })
  if (!pick) return undefined
  const def = g.def(g.card(pick)!)
  g.purge(p, pick)
  return def
}

// Osha, Reluctant Detective: "You may purge a card from a discard pile. If you do, give an
// Experience token to this unit." The AI: the opponent's card most worth to them, else its own
// least worth to it; none when she is gone (no token for the purge)
function oshaPurge(g: Game, self: Self) {
  const p = self.controller
  const foe = g.other(p)
  const theirs = g.player(foe).discard.map((c) => c.id)
  const mine = g.player(p).discard.map((c) => c.id)
  if (!theirs.length && !mine.length) return
  const best = [...theirs].sort((a, b) => discardWorth(g, foe, b) - discardWorth(g, foe, a))[0] ?? [...mine].sort((a, b) => discardWorth(g, p, a) - discardWorth(g, p, b))[0]
  const pick = g.chooseOne(p, 'Osha: you may purge a card from a discard pile for an Experience token', [...theirs, ...mine], { optional: true, ai: g.unit(self.id) ? best : 'none', source: self.def.id })
  if (!pick) return
  g.purge(theirs.includes(pick) ? foe : p, pick)
  if (g.unit(self.id)) g.giveToken(self.id, 'Experience')
}

// A unit about to be defeated: 2 HP left or less
function nearlyDefeated(g: Game, id: string) {
  const unit = g.unit(id)
  return !!unit && g.hp(unit) - unit.damage <= 2
}

// Bolster N (SKY): "When a friendly unit enters play, you may defeat this unit to give N
// Experience tokens to that unit." (Admiral Ozzel's reminder text). ai: whether the AI does;
// besides, on a leader as it deploys, like any upgrade on one (the user, 2026-12-10: "bolstering
// Kylo 5/3 leader would be good"): see bolsterLeader. parting: what its When Defeated is worth
function bolster(n: number, ai: (g: Game, self: Self) => boolean, parting = 0) {
  return {
    triggersIf: { whenFriendlyEnters: (g: Game, self: Self) => !!self.other && self.other !== self.id && !!g.unit(self.other) && !!g.unit(self.id) },
    whenFriendlyEnters: (g: Game, self: Self) => {
      const to = self.other
      if (!to || !g.unit(to) || !g.unit(self.id)) return
      const tokens = n === 1 ? 'an Experience token' : `${n} Experience tokens`
      if (!g.may(self.controller, `${self.def.name}: Bolster ${n}: defeat ${self.def.name} to give ${tokens} to ${g.name(to)}?`, { yes: 'Defeat it', no: 'Keep it', ai: ai(g, self) || bolsterLeader(g, self, n, parting), source: self.def.id })) return
      g.defeat(self.id)
      for (let i = 0; i < n; i++) g.giveToken(to, 'Experience')
    },
  }
}

// Bolster on a leader unit entering play (the user, 2026-12-10): its Experience counts double, as
// the AI counts any upgrade on a leader: removal doesn't defeat a leader, so stacking on one is
// safe, and it attacks each turn. Then, by the enemy units in its arena:
// - none defeats it in one attack after: 2 more (out of reach of more, a 7-power Ambush Qui-Gon
//   against Mace Windu made 5/8);
// - one could before and none can after: 4 more (Kylo Ren 5/3 to 6/4 against a 3-power attacker:
//   they need two attacks or something else);
// - one defeats it anyway (a 5-power attacker against Kylo made 7/5): nothing more.
// Worth it when that's at least what the Bolster unit gives up: its power and remaining HP, less
// what its When Defeated does
const BOLSTER_SAFE = 2
const BOLSTER_SAVES = 4
function bolsterLeader(g: Game, self: Self, n: number, parting: number) {
  const to = self.other ? g.unit(self.other) : undefined
  const unit = g.unit(self.id)
  if (!to || !unit || !g.isLeader(to)) return false
  const left = g.hp(to) - to.damage
  const most = Math.max(0, ...enemy(g, self, (u) => u.arena === to.arena).map((id) => g.power(g.unit(id)!)))
  const reach = most >= left + n ? 0 : most >= left ? BOLSTER_SAVES : BOLSTER_SAFE
  const loss = g.power(unit) + g.hp(unit) - unit.damage - parting
  return 2 * n * 2 + reach >= loss
}

// Rey's Action: the units in hand she can play, paying for them
function reyUnits(g: Game, self: Self) {
  const p = self.controller
  return g.player(p).hand.filter((c) => g.def(c).type === 'unit' && g.canPlay(p, c.id)).map((c) => c.id)
}

// Rey's unit side: a Jedi card purged, its "When Played" (as she is deployed) or "On Attack"
// abilities used as hers. The AI's rule of thumb purges nothing: it tries each card (its answers
// played out and scored, see bestAnswer) and purges one only when that does more on the board
// than keeping it. Among cards alike, the one least worth keeping in the discard pile (the user,
// 2026-12-05: Huyang was offered over Obi-Wan Kenobi; Rey's game wants the strong ones kept)
function reyInherits(g: Game, self: Self, kind: 'whenPlayed' | 'onAttack') {
  const what = kind === 'whenPlayed' ? 'When Played' : 'On Attack'
  const p = self.controller
  const def = inherit(g, self, 'Jedi', `Rey: you may inherit Jedi (purge a Jedi card from your discard pile); she uses its "${what}" abilities`, false)
  if (!def) return
  const ability = def.type === 'unit' ? abilitiesOf(def, 'front')[kind] : undefined
  if (!ability) return g.log(`Rey: ${def.name} has no "${what}" ability`, p)
  g.log(`Rey uses ${def.name}'s "${what}" abilities`, p)
  ability(g, { ...self, def })
}

// What a card in a player's discard pile is worth keeping there (purged, it is gone): to Rey,
// All The Jedi, its "On Attack" (she inherits one each attack) and, before she deploys, its "When
// Played"; the only Heroism or Villainy card there with Anakin Skywalker, Champion of Mortis to
// come; an Anakin Skywalker with Darth Vader, Fueled By Hate; a card that plays from the discard
const STILL_TO_COME = (g: Game, p: PlayerId, defId: string) =>
  [...g.player(p).hand, ...g.player(p).deck].some((c) => c.def === defId) || g.player(p).units.some((u) => u.def === defId)
function discardWorth(g: Game, p: PlayerId, id: string) {
  const card = g.card(id)
  if (!card) return 0
  const d = g.def(card)
  const front = abilitiesOf(d, 'front')
  let worth = 0
  const rey = g.player(p).leader.def === 'swu-SKY-014'
  if (rey && d.type === 'unit' && d.traits.includes('Jedi')) {
    if (front.onAttack) worth += d.cost
    if (front.whenPlayed && !g.player(p).units.some((u) => u.leader)) worth += d.cost
  }
  if (STILL_TO_COME(g, p, 'swu-LOF-070'))
    for (const aspect of ['Heroism', 'Villainy'] as const)
      if (d.aspects.includes(aspect) && g.player(p).discard.filter((c) => g.def(c).aspects.includes(aspect)).length <= 1) worth += 6
  if (d.name === 'Anakin Skywalker' && STILL_TO_COME(g, p, 'swu-SKY-149')) worth += 4
  if (front.discardPlay) worth += 3
  return worth
}

// Inspiring Mentor's "[On Attack/When Defeated:] Give an Experience token to another friendly unit.": the
// unit's friends, not the unit it is on (gone, as it is defeated)
function mentor(g: Game, self: Self) {
  const ids = friendly(g, self, (u) => u.id !== self.attachedTo)
  const pick = g.chooseOne(self.controller, 'Inspiring Mentor: give an Experience token to another friendly unit', ids, { ai: 'help', source: self.def.id })
  if (pick) g.giveToken(pick, 'Experience')
}

// Icons 2027 helpers

// The combat damage an attacking unit takes back from what it attacks (none from a base)
function attackBack(g: Game, self: Self) {
  const target = self.attack?.target
  if (!target || target === 'base') return 0
  const u = g.unit(target)
  return u ? g.power(u) : 0
}

// Grand Admiral Thrawn, Listen to Me Carefully: an Experience token and Sentinel for this phase
// to another friendly unit; the AI gives them to the unit that holds best (most HP left)
function thrawnSentinel(g: Game, self: Self) {
  const ids = friendly(g, self, (u) => u.id !== self.id)
  if (!ids.length) return
  const best = [...ids].sort((a, b) => left(g, b) - left(g, a))[0]
  const pick = g.chooseOne(self.controller, 'Grand Admiral Thrawn: you may give an Experience token to another friendly unit; it gains Sentinel for this phase', ids, {
    optional: true,
    ai: best,
    source: self.def.id,
  })
  if (!pick) return
  g.giveToken(pick, 'Experience')
  g.grant(pick, { sentinel: true }, 'phase', self.def.id)
  g.log(`${g.name(pick)} gains Sentinel for this phase`, self.controller)
}

// Director Krennic: the units in hand that cost 7 or more he can play for 2 less
const krennicUnits = (g: Game, p: PlayerId) =>
  g
    .player(p)
    .hand.filter((c) => g.def(c).type === 'unit' && g.def(c).cost >= 7 && g.canPlay(p, c.id, { discount: 2 }))
    .map((c) => c.id)

// Negotiator: the top card of the deck resourced, then a resource back to hand if the player
// wants; the AI takes back the dearest exhausted one (the card just resourced counts)
function negotiator(g: Game, self: Self) {
  const p = self.controller
  const pl = g.player(p)
  g.resourceFromDeck(p)
  const ids = pl.resources.map((r) => r.card.id)
  if (!ids.length) return
  const back = [...pl.resources].filter((r) => r.exhausted).sort((a, b) => g.def(b.card).cost - g.def(a.card).cost)[0]
  const pick = g.chooseOne(p, "Negotiator: you may return a friendly resource to its owner's hand", ids, { optional: true, ai: back?.card.id ?? 'none', source: self.def.id })
  if (!pick) return
  const r = pl.resources.find((x) => x.card.id === pick)
  if (!r) return
  pl.resources = pl.resources.filter((x) => x !== r)
  pl.hand.push(r.card)
  g.log(`${pl.name} returns a resource to their hand`, p)
}

// --- Thorrk's Piett Red's helpers ---

// The Capital Ship units in a player's hand
function capitalShips(g: Game, p: PlayerId) {
  return g.player(p).hand.filter((c) => g.def(c).type === 'unit' && g.def(c).traits.includes('Capital Ship')).map((c) => c.id)
}

// "Search the top N cards of your deck for a … , reveal it, and draw it." The AI: the dearest.
// The others go to the bottom in a random order. The card drawn, if any.
function searchDraw(g: Game, self: Self, count: number, fits: (c: { id: string; def: string }) => boolean, what: string, choose?: (ids: string[]) => string | undefined) {
  const p = self.controller
  const top = g.top(p, count)
  const ids = top.filter(fits).map((c) => c.id)
  const dearest = choose ? choose(ids) : [...ids].sort((a, b) => g.def(g.card(b)!).cost - g.def(g.card(a)!).cost)[0]
  const pick = g.chooseOne(p, `${self.def.name}: search the top ${count} cards of your deck for ${what} to draw`, ids, { optional: true, ai: dearest ?? 'none', source: self.def.id, seen: top.map((c) => c.id) })
  if (pick) {
    g.reveal(p, [pick], self)
    g.drawCard(p, pick)
  } else g.log(`${self.def.name} finds nothing to draw`, p)
  g.shuffleToBottom(p, top.filter((c) => c.id !== pick && g.player(p).deck.some((d) => d.id === c.id)).map((c) => c.id))
  return pick
}

// The Invisible Hand: a Droid unit from the top 8 drawn; costing 2 or less, played for free if
// the player wants (the AI does)
function invisibleHand(g: Game, self: Self) {
  const p = self.controller
  const pick = searchDraw(g, self, 8, (c) => g.def(c).type === 'unit' && g.def(c).traits.includes('Droid'), 'a Droid unit')
  if (!pick || g.def(g.card(pick)!).cost > 2 || !g.canPlay(p, pick, { free: true })) return
  if (g.may(p, `The Invisible Hand: play ${g.name(pick)} for free?`, { yes: 'Play it', no: 'Keep it', source: self.def.id })) g.playCard(p, pick, { free: true })
}

// A friendly unit that gets power from its damage (Paz Vizsla's +2/+0 a damage) to deal `amount`
// damage to before it attacks (Act of Aggression, Open Fire): ready to attack, surviving it, and
// no enemy ground unit ready to finish it after (the deck's combo, "15 damage in one attack")
function feedsOnDamage(g: Game, self: Self, amount: number) {
  const foesReady = enemy(g, self, (u) => !u.exhausted && u.arena === 'ground').length
  return friendly(g, self, (u) => /for each damage on/.test(g.def(u).text ?? '') && g.canAttack(u.id) && g.hp(u) - u.damage > amount && (u.arena !== 'ground' || !foesReady))[0]
}

// --- Mother Talzin's and Wicket Data Vault's helpers ---

const JOD_EDGE = 4
const GARINDAN_KILLER = 2.5
// The cheapest of these units, a token first: the one given up
function cheapest(g: Game, ids: string[]) {
  return [...ids].sort((a, b) => g.cost(g.unit(a)!) - g.cost(g.unit(b)!) || left(g, a) - left(g, b))[0]
}

// Princess Leia, On a Diplomatic Mission: a card drawn, then one from the hand on the top or the
// bottom of the deck. The AI puts the dearest card it can't pay for by next round, or else the card
// it wants least, at the bottom
function leiaDiplomacy(g: Game, self: Self) {
  const p = self.controller
  g.draw(p, 1)
  const hand = g.player(p).hand
  if (!hand.length) return
  const reach = g.player(p).resources.length + 1
  const late = [...hand].filter((c) => g.def(c).cost > reach).sort((a, b) => g.def(b).cost - g.def(a).cost)[0]
  const pick = g.chooseOne(p, `${self.def.name}: put a card from your hand on the top or bottom of your deck`, hand.map((c) => c.id), { ai: late?.id ?? 'discard', source: self.def.id })
  if (!pick) return
  const where = g.option(p, `${self.def.name}: put it on the top or the bottom of your deck?`, ['Top', 'Bottom'], { ai: 1, source: self.def.id })
  g.putBack(p, pick, where === 0 ? 'top' : 'bottom')
}

// C-3PO, Protocol Droid: a number chosen, the top card drawn if it costs that. The AI names the
// cost most of the cards left in its deck have (it knows its decklist, not the order)
function protocolGuess(g: Game, self: Self) {
  const p = self.controller
  const deck = g.player(p).deck
  const top = deck[0]
  if (!top) return
  const counts = new Map<number, number>()
  for (const c of deck) counts.set(g.def(c).cost, (counts.get(g.def(c).cost) ?? 0) + 1)
  const likely = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 2
  const numbers = Array.from({ length: 11 }, (_, i) => i)
  const named = g.option(p, `${self.def.name}: choose a number`, numbers.map(String), { ai: likely, source: self.def.id })
  g.log(`${g.player(p).name} names ${named}`, p)
  if (g.def(top).cost !== named) return
  if (!g.may(p, `${self.def.name}: the top card of your deck is ${g.def(top).name}, which costs ${named}. Reveal and draw it?`, { yes: 'Draw it', no: 'Leave it', ai: true, source: self.def.id })) return
  g.reveal(p, [top.id], self)
  g.drawCard(p, top.id)
}

const left = (g: Game, id: string) => g.hp(g.unit(id)!) - g.unit(id)!.damage

// Garindan: a card named, then a card of that name discarded from the opponent's hand. The AI
// names the card most likely there and worth most: each copy it hasn't seen (hand and deck alike,
// so it doesn't peek), by its cost
function garindan(g: Game, self: Self) {
  const p = self.controller
  const foe = g.other(p)
  const pl = g.player(foe)
  const unseen = [...pl.hand, ...pl.deck]
  const known = [...unseen, ...pl.discard, ...pl.resources.map((r) => r.card), ...g.units((u) => u.owner === foe && !u.leader)]
  const names = [...new Set(known.filter((c) => g.def(c).type !== 'leader' && !g.def(c).token).map((c) => g.def(c).name))].sort()
  if (!names.length) return
  // With its leader deployed, a card that defeats that leader at once counts most: an Ambush unit,
  // one that attacks with a unit even exhausted (Hunter, Everyone Get to Cover!), damage enough
  // (the user, 2026-11-27: "Talzin deploys against Mace and plays Garindan: she could often go for
  // Hunter, one of the top cards that deal with Talzin right away, x3 in Mace decks")
  const leader = g.units((u) => !!u.leader && g.controller(u) === p)[0]
  const kills = (d: { type: string; text?: string; keywords?: { ambush?: boolean } }) => {
    if (!leader) return false
    const text = d.text ?? ''
    const hit = text.match(/deal (\d+) damage to a unit/i)
    return (d.type === 'unit' && (!!d.keywords?.ambush || /Attack with a unit, even if it's exhausted/i.test(text))) || (!!hit && Number(hit[1]) >= left(g, leader.id))
  }
  // A deck with strong When Defeated units (Thrawn's The Legacy Run) names the removal that takes
  // them (No Glory, Only Results: their 6 damage on its own units; the user, 2026-11-27)
  const mine = g.player(p)
  const stealable = [...mine.hand, ...mine.deck, ...g.units((u) => g.controller(u) === p)].some((c) => STEAL_DEFEATED.test(g.def(c).text ?? ''))
  const steals = (d: { text?: string }) => stealable && /^Take control of a non-leader unit, then defeat it/.test(d.text ?? '')
  const score: Record<string, number> = {}
  for (const c of unseen) {
    const d = g.def(c)
    if (d.type !== 'leader' && !d.token) score[d.name] = (score[d.name] ?? 0) + (1 + 0.3 * d.cost) * (kills(d) || steals(d) ? GARINDAN_KILLER : 1)
  }
  const wanted = [...names].sort((a, b) => (score[b] ?? 0) - (score[a] ?? 0))[0]
  const name = names[g.option(p, 'Garindan: name a card', names, { ai: Math.max(0, names.indexOf(wanted)), firm: true, source: self.def.id })]
  g.log(`${g.player(p).name} names ${name} and looks at ${pl.name}'s hand`, p)
  const fits = pl.hand.filter((c) => g.def(c).name === name).map((c) => c.id)
  if (!fits.length) return g.log(`${pl.name} has no ${name} in hand`, p)
  const gone = g.chooseOne(p, `Garindan: discard ${name} from your opponent's hand`, fits, { ai: fits[0], source: self.def.id, seen: pl.hand.map((c) => c.id) })
  if (gone) g.discard(foe, gone)
}

// Arvel Skeen: a Credit token defeated for 1 damage to a unit or base. The AI: when the damage
// defeats an enemy unit (the dearest) or finishes the enemy base
// Vel Sartha: an Experience token to a unit, a Credit token for the opponent (on her unit side, only
// if she does). The AI gives it to a friendly unit, the one the token does the most for (its
// answers played out: an upgrade turns on Peppi Bow, Axe Woves, Black One, Cinta Kaz); on her
// unit side it skips when the Credit would cost more than the token gives.
function velSartha(g: Game, self: Self, optional: boolean) {
  const p = self.controller
  const ids = all(g)
  if (!ids.length) return
  const pick = g.chooseOne(p, `Vel Sartha: ${optional ? 'you may give' : 'give'} an Experience token to a unit${optional ? " (an opponent then creates a Credit token)" : ''}`, ids, {
    optional,
    ai: 'help',
    source: self.def.id,
  })
  if (!pick) return
  g.giveToken(pick, 'Experience')
  g.createCredit(g.other(p))
}

// Arvel Skeen defeats a Credit token, his player's or an opponent's (the user, 2026-11-28: "credit
// hate with arvel"). The AI defeats the opponent's first: it denies them a resource, and the
// damage comes with it. Its own only for a unit it defeats or the base it finishes.
function arvel(g: Game, self: Self) {
  const p = self.controller
  const foe = g.other(p)
  if (!g.credits(p) && !g.credits(foe)) return
  const kill = enemy(g, self, (u) => g.hp(u) - u.damage <= 1 && !g.tokens(u.id, 'Shield')).sort((a, b) => g.cost(g.unit(b)!) - g.cost(g.unit(a)!))[0]
  const base = g.player(foe).base
  const finish = (g.def(base).hp ?? 30) - base.damage <= 1 ? baseOf(foe) : undefined
  const target = finish ?? kill
  if (!g.may(p, 'Arvel Skeen: defeat a Credit token to deal 1 damage to a unit or base?', { yes: 'Defeat a Credit', no: 'Skip', ai: g.credits(foe) > 0 || !!target, source: self.def.id })) return
  const whose = g.credits(p) && g.credits(foe)
    ? g.option(p, 'Arvel Skeen: defeat whose Credit token?', ["An opponent's", 'Your own'], { ai: 0, source: self.def.id }) === 0
      ? foe
      : p
    : g.credits(foe)
      ? foe
      : p
  if (!g.defeatCredit(whose, undefined, p)) return
  const pick = g.chooseOne(p, 'Arvel Skeen: deal 1 damage to a unit or base', [...all(g), baseOf(0), baseOf(1)], { ai: target ?? baseOf(foe), source: self.def.id })
  if (pick) g.damage(pick, 1, self)
}

// The enemy unit a -X/-X turns into a good trade for one of p's ready units (Mother Talzin, the
// user 2026-11-26: "do good trades against Sentinel with the -1, or prevent good trades"): its
// attack then defeats it, or defeats it and survives where it wouldn't have. A Sentinel first,
// then the dearest. undefined: none
function tradeTarget(g: Game, self: Self, amount: number) {
  const shielded = (id: string) => g.tokens(id, 'Shield') > 0
  let best: string | undefined
  let bestWorth = 0
  for (const a of friendly(g, self, (u) => g.canAttack(u.id))) {
    const au = g.unit(a)!
    for (const e of g.attackable(a).filter((t) => t !== 'base')) {
      const eu = g.unit(e)
      if (!eu || g.controller(eu) === self.controller || shielded(e)) continue
      const kills = (cut: number) => g.power(au) >= left(g, e) - cut
      const survives = (cut: number) => left(g, a) > g.power(eu) - cut
      if (!(kills(amount) && (!kills(0) || (survives(amount) && !survives(0))))) continue
      const worth = g.cost(eu) + (g.keywords(eu).sentinel ? 5 : 0)
      if (worth > bestWorth) [best, bestWorth] = [e, worth]
    }
  }
  return best
}

// "Deal N damage divided as you choose among enemy units." (The Legacy Run): the shares chosen
// first, then dealt at once: each unit's share is one hit, so a Shield prevents all of it (the
// user, 2026-11-27: "you cannot ping 1 to remove a shield, then another 1"). The AI: the dearest
// units it can defeat, 1 on each shielded unit (its Shield gone for the next batch), the rest on
// the biggest threat
function divideAmongEnemies(g: Game, self: Self, total: number, source: string, among?: string[]) {
  const p = self.controller
  const foes = among ?? enemy(g, self)
  if (!foes.length) return
  const shielded = (id: string) => g.tokens(id, 'Shield') > 0
  const dearest = (a: string, b: string) => g.cost(g.unit(b)!) - g.cost(g.unit(a)!)
  const plan = new Map<string, number>()
  let spare = total
  for (const id of foes.filter((id) => !shielded(id)).sort(dearest)) {
    const need = Math.max(1, left(g, id))
    if (need <= spare) [spare] = [spare - need, plan.set(id, need)]
  }
  for (const id of foes.filter(shielded).sort(dearest)) if (spare > 0) [spare] = [spare - 1, plan.set(id, 1)]
  if (spare > 0) {
    const open = foes.filter((id) => !shielded(id) && !plan.has(id))
    const onto = mostThreat(g, open) ?? open[0] ?? [...plan.keys()].find((id) => !shielded(id)) ?? foes[0]
    plan.set(onto, (plan.get(onto) ?? 0) + spare)
  }
  const aiPlan = [...plan.entries()]
  const shares = new Map<string, number>()
  let rest = total
  while (rest > 0) {
    const open = foes.filter((id) => !shares.has(id))
    if (!open.length) break
    const next = aiPlan.find(([id]) => !shares.has(id))
    // Its plan taken as it is (firm): each split tried in full, a share at a time, took the AI's
    // time on its busiest turns (The Legacy Run's 6, 12 with Thrawn: 2026-11-27)
    const target = g.chooseOne(p, `${source}: choose an enemy unit to deal damage to (${rest} left)`, open, { ai: next?.[0] ?? open[0], firm: true, source: self.def.id })
    if (!target) break
    const amounts = Array.from({ length: rest }, (_, i) => String(i + 1))
    const aim = Math.min(rest, plan.get(target) ?? rest)
    const amount = amounts.length > 1 ? Number(amounts[g.option(p, `${source}: how much damage to ${g.name(target)}?`, amounts, { ai: aim - 1, firm: true, source: self.def.id })]) : 1
    shares.set(target, amount)
    rest -= amount
  }
  g.together(() => {
    for (const [id, amount] of shares) if (g.unit(id)) g.damage(id, amount, self)
  })
}

// Inferno Squad: 1 damage and a Weakness token (-1/-1). The AI: an enemy unit that defeats, the
// dearest, else the biggest threat
function infernoSquad(g: Game, self: Self) {
  const foes = enemy(g, self)
  const kill = foes.filter((id) => g.tokens(id, 'Shield') === 0 && left(g, id) <= 2).sort((a, b) => g.cost(g.unit(b)!) - g.cost(g.unit(a)!))[0]
  const target = kill ?? mostThreat(g, foes)
  const pick = g.chooseOne(self.controller, 'Inferno Squad: you may deal 1 damage to a unit and give a Weakness token to it', all(g), {
    optional: true,
    ai: target ?? 'none',
    source: self.def.id,
  })
  if (!pick) return
  g.damage(pick, 1, self)
  if (g.unit(pick)) g.giveToken(pick, 'Weakness')
}

// Annihilator: defeat an enemy unit, then every card with its name from its controller's hand
// and deck. The AI: the one worth most (a leader unit's name takes its other printings too)
function annihilator(g: Game, self: Self) {
  const foes = enemy(g, self)
  if (!foes.length) return
  const worth = (id: string) => g.cost(g.unit(id)!) + threat(g, id)
  const best = [...foes].sort((a, b) => worth(b) - worth(a))[0]
  const pick = g.chooseOne(self.controller, "Annihilator: you may defeat an enemy unit, then discard each card with its name from its controller's hand and deck", foes, {
    optional: true,
    ai: best,
    source: self.def.id,
  })
  if (!pick) return
  const unit = g.unit(pick)!
  const foe = g.controller(unit)
  const name = g.def(unit).name
  g.defeat(pick, self)
  if (!g.unit(pick)) g.discardNamed(foe, name)
}

// A When Defeated worth taking (No Glory, Only Results) or using again (Chimaera): divided
// damage, an enemy unit defeated
const STEAL_DEFEATED = /When Defeated:\] (?:Deal \d+ damage divided|You may defeat an enemy unit|Deal \d+ damage to each enemy unit)/
const STEAL_WORTH = 6
// What a friendly unit's When Defeated would do now, for Chimaera's AI: an enemy unit defeated,
// the divided damage, else about half its cost; nothing for one with nothing to do it to
function whenDefeatedWorth(g: Game, self: Self, id: string) {
  const unit = g.unit(id)!
  const text = g.def(unit).text ?? ''
  const foes = enemy(g, self).length
  if (/When Defeated:\] You may defeat an enemy unit/.test(text)) return foes ? 10 : 0
  const damage = text.match(/When Defeated:\] Deal (\d+) damage divided/)
  if (damage) return foes ? Number(damage[1]) + 2 : 0
  if (/When Defeated:\] Heal/.test(text)) return g.player(self.controller).base.damage > 0 ? 1 : 0
  return g.cost(unit) / 2
}

// Thrawn's leader side, exhausted to repeat a small When Defeated (a draw, a -1/-1): kept when a
// big one (The Legacy Run's 6 damage, Annihilator's) is to come this turn: waiting to resolve
// (defeated at once with this one), or on a friendly unit a card in hand can set off now
// (Chimaera, One Must Destroy to Create, both affordable)
const SETS_OFF_DEFEATED = /You may use a "\[When Defeated\] " ability on another friendly unit|^Defeat a friendly non-leader unit/
function biggerDefeatedToCome(g: Game, self: Self, used: { text?: string }) {
  const p = self.controller
  const big = (d: { text?: string }) => STEAL_DEFEATED.test(d.text ?? '')
  if (big(used)) return false
  if (g.waitingWhenDefeated(p).some(big)) return true
  const onBoard = friendly(g, self, (u) => big(g.def(u))).length > 0
  if (!onBoard || !enemy(g, self).length) return false
  return g.player(p).hand.some((c) => SETS_OFF_DEFEATED.test(g.def(c).text ?? '') && g.canPlay(p, c.id))
}

// --- Awesome Sidious's helpers ---

// 1 damage to each of some units, the AI's order: enemy units it defeats (the dearest first),
// then Shield tokens popped, then the most threatening
function pingOrder(g: Game, _self: Self, foes: string[]) {
  const dies = (id: string) => Number(left(g, id) <= 1 && !g.tokens(id, 'Shield'))
  const shield = (id: string) => Number(g.tokens(id, 'Shield') > 0)
  const dearer = (a: string, b: string) => (dies(a) && dies(b) ? g.cost(g.unit(b)!) - g.cost(g.unit(a)!) : 0)
  return [...foes].sort((a, b) => dies(b) - dies(a) || dearer(a, b) || shield(b) - shield(a) || threat(g, b) - threat(g, a))
}

// What the damage that triggered Darth Sidious hit: his 1 damage goes to none of them (a 7-power
// Overwhelm attack's 4 to a unit and 3 to the base are one, the user, 2026-11-29)
const sidiousHitAlready = (self: Self) => self.hit ?? (self.other ? [self.other] : [])

// Darth Sidious's 1 damage, on a unit or base other than those just dealt it: an enemy unit it
// defeats, else the enemy base, else an enemy unit; none when only his own side is left
function sidiousPing(g: Game, self: Self) {
  const foeBase = baseOf(g.other(self.controller))
  const hit = sidiousHitAlready(self)
  const foes = enemy(g, self, (u) => !hit.includes(u.id))
  const order = pingOrder(g, self, foes)
  const kill = order.find((id) => left(g, id) <= 1 && !g.tokens(id, 'Shield'))
  return kill ?? mechSetup(g, self, foes) ?? (!hit.includes(foeBase) ? foeBase : order[0])
}
// The Cyborg Mech in hand, playable this phase: an undamaged enemy ground unit its 5 then defeats
// (1 + 5), the dearest, so it deals 5 rather than 2 (the user, 2026-11-30)
function mechSetup(g: Game, self: Self, foes: string[]) {
  const p = self.controller
  const mech = g.player(p).hand.find((c) => g.def(c).name === 'The Cyborg Mech')
  if (!mech || g.price(p, mech.id) > g.readyResources(p)) return undefined
  const fits = foes.filter((id) => {
    const u = g.unit(id)!
    return u.arena === 'ground' && u.damage === 0 && !g.tokens(id, 'Shield') && left(g, id) > 2 && left(g, id) <= 6
  })
  return fits.sort((a, b) => g.cost(g.unit(b)!) - g.cost(g.unit(a)!))[0]
}
// A friendly ready Grit unit that No Disintegrations' damage makes deal lethal damage to the enemy
// base this phase: its power plus the damage, and Darth Sidious's ping when his leader is ready to
// add it; none while an enemy Sentinel in its arena could stop the attack
function gritLethal(g: Game, self: Self, ids: string[]) {
  const p = self.controller
  const foeBase = g.player(g.other(p)).base
  const baseLeft = g.def(foeBase).hp - foeBase.damage
  const ping = g.def(g.player(p).leader).name === 'Darth Sidious' && g.leaderReady(p) ? 1 : 0
  return ids.find((id) => {
    const u = g.unit(id)!
    if (g.controller(u) !== p || !g.keywords(u).grit || !g.canAttack(id)) return false
    if (enemy(g, self, (e) => e.arena === u.arena && !!g.keywords(e).sentinel).length) return false
    return g.power(u) + left(g, id) - 1 + (g.power(u) + left(g, id) - 1 >= 4 ? ping : 0) >= baseLeft
  })
}
function sidiousHit(g: Game, self: Self, aim: string | undefined, optional: boolean) {
  const hit = sidiousHitAlready(self)
  const ids = [...all(g), baseOf(0), baseOf(1)].filter((id) => !hit.includes(id))
  const pick = g.chooseOne(self.controller, 'Darth Sidious: deal 1 damage to a different unit or base', ids, { optional, ai: aim ?? (optional ? 'none' : ids[0]), source: self.def.id })
  if (pick) g.damage(pick, 1, self)
}

// Justifier: 1 damage to a unit, an Advantage token to a unit if it defeats it. The AI: as a
// ping (bestHit), the token on its strongest ready unit, which attacks next
function justifier(g: Game, self: Self) {
  const p = self.controller
  const ids = all(g)
  const pick = g.chooseOne(p, 'Justifier: you may deal 1 damage to a unit', ids, { optional: true, ai: bestHit(g, self, ids, 1), source: self.def.id })
  if (!pick) return
  g.damage(pick, 1, self)
  if (g.unit(pick)) return
  const mine = friendly(g, self)
  const ready = mine.filter((id) => !g.unit(id)!.exhausted && g.canAttack(id))
  const best = [...(ready.length ? ready : mine)].sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))[0]
  const to = g.chooseOne(p, 'Justifier: give an Advantage token to a unit', all(g), { ai: best ?? 'help', source: self.def.id })
  if (to) g.giveToken(to, 'Advantage')
}

// --- Hemlock Bioweapons's helpers ---

// Where the AI puts a Weakness token (-1/-1): an enemy unit it defeats (the dearest), the enemy
// unit it is attacking, else the biggest threat
function weaknessTarget(g: Game, self: Self, ids: string[]) {
  const foes = enemy(g, self).filter((id) => ids.includes(id))
  if (!foes.length) return undefined
  const kill = foes.filter((id) => left(g, id) <= 1).sort((a, b) => g.cost(g.unit(b)!) - g.cost(g.unit(a)!))[0]
  const target = self.attack?.target
  const defender = target && target !== 'base' && foes.includes(target) ? target : undefined
  return kill ?? defender ?? mostThreat(g, foes)
}
// "You may give a Weakness token to a unit."
function giveWeakness(g: Game, self: Self, text: string) {
  const ids = all(g)
  if (!ids.length) return
  const pick = g.chooseOne(self.controller, text, ids, { optional: true, ai: weaknessTarget(g, self, ids) ?? 'none', source: self.def.id })
  if (pick) g.giveToken(pick, 'Weakness')
}
// Doctor Hemlock's Action still to come this round: his leader side ready and a resource to pay
// its 1 (the card being played already paid for)
function weaknessFollows(g: Game, p: PlayerId) {
  const player = g.player(p)
  if (player.leader.deployed || g.def(player.leader).name !== 'Doctor Hemlock' || !g.leaderReady(p)) return false
  return player.resources.filter((r) => !r.exhausted).length + g.credits(p) >= 1
}

// --- Ashes of the Empire leaders' helpers (2026-12-09) ---
// The Armorer: units that entered play this phase; the upgrades in the resources playable on them
const newcomers = (g: Game) => g.units((u) => g.enteredThisPhase(u)).map((u) => u.id)
const armorerUpgrades = (g: Game, p: PlayerId, onto: string[]) =>
  g.player(p).resources
    .map((r) => r.card)
    .filter((c) => g.def(c).type === 'upgrade' && g.attachable(p, g.def(c), onto).length > 0 && g.canPlay(p, c.id, { onto }))
    .map((c) => c.id)
function armorerPlay(g: Game, self: Self, onto: string[], optional: boolean) {
  const p = self.controller
  const ids = armorerUpgrades(g, p, onto)
  if (!ids.length) return
  const pick = g.chooseOne(p, `The Armorer: ${optional ? 'you may play' : 'play'} an upgrade from your resources; then resource the top card of your deck`, ids, { optional, ai: 'best', source: self.def.id })
  if (!pick || !g.playCard(p, pick, { onto, noReplace: true })) return
  g.resourceFromDeck(p)
}
// Fennec Shand: a ready friendly unit to exhaust, and a unit in hand to pay for once the [1] is paid
const fennecCan = (g: Game, self: Self) =>
  friendly(g, self, (u) => !u.exhausted).length > 0 && g.canPay(self.controller, 1) && g.player(self.controller).hand.some((c) => g.def(c).type === 'unit' && g.canPlay(self.controller, c.id, { discount: -1 }))
function fennecPlay(g: Game, self: Self) {
  const p = self.controller
  // The AI exhausts the ready unit that would do least this phase: least power, a token first
  const ready = friendly(g, self, (u) => !u.exhausted).sort((a, b) => g.power(g.unit(a)!) - g.power(g.unit(b)!))
  const spent = g.chooseOne(p, 'Fennec Shand: exhaust a friendly unit', ready, { ai: ready[0] ?? null, source: self.def.id })
  if (!spent) return
  g.exhaust(spent)
  const ids = unitsToPlay(g, p)
  if (!ids.length) return
  const pick = g.chooseOne(p, 'Fennec Shand: play a unit from your hand; it enters play ready', ids, { ai: 'best', source: self.def.id })
  if (!pick || !g.playCard(p, pick)) return
  if (g.unit(pick)) g.ready(pick)
}
// Baylan Skoll: a friendly unit that's the only one its controller has in its arena (non-leader:
// the only non-leader one)
const alone = (g: Game, self: Self, nonLeader: boolean) =>
  friendly(g, self, (u) => (!nonLeader || !g.isLeader(u)) && friendly(g, self, (o) => o.arena === u.arena && (!nonLeader || !g.isLeader(o))).length === 1)
// Grand Admiral Sloane: how much an arena's Sentinel and Overwhelm help its side (its units less
// the enemy's there)
const sloaneEdge = (g: Game, self: Self, arena: 'ground' | 'space') =>
  friendly(g, self, (u) => u.arena === arena).length - enemy(g, self, (u) => u.arena === arena).length
// Moff Gideon: a friendly Imperial unit defeated this phase
const imperialFell = (g: Game, p: PlayerId) => g.fellThisPhase(p, (d) => d.type === 'unit' && d.traits.includes('Imperial'))
// Bo-Katan Kryze: a unit in each arena
const bothArenas = (g: Game, self: Self) => (['ground', 'space'] as const).every((a) => friendly(g, self, (u) => u.arena === a).length > 0)
// Cad Bane: 1 damage to a unit with 2 or more remaining HP; the AI's enemy unit it brings nearest
// to defeat, else the most threatening
function cadBaneHit(g: Game, self: Self, optional: boolean) {
  const ids = all(g, (u) => g.hp(u) - u.damage >= 2)
  if (!ids.length) return
  const foes = enemy(g, self, (u) => g.hp(u) - u.damage >= 2)
  const pick = g.chooseOne(self.controller, `Cad Bane: ${optional ? 'you may deal' : 'deal'} 1 damage to a unit with 2 or more remaining HP`, ids, { optional, ai: bestHit(g, self, foes, 1) ?? (foes.length ? 'harm' : 'none'), source: self.def.id })
  if (pick) g.damage(pick, 1, self)
}
// Vane: the friendly upgrades (on units its controller controls, or its base); the AI spends a
// Weakness token first, else the cheapest token, else the cheapest upgrade
const vaneUpgrades = (g: Game, p: PlayerId) => g.upgrades().filter((u) => u.controller === p).map((u) => u.id)
function vaneSpend(g: Game, self: Self, optional: boolean) {
  const p = self.controller
  const ids = vaneUpgrades(g, p)
  if (!ids.length) return false
  const worth = (id: string) => {
    const d = g.def(g.card(id)!)
    return d.name === 'Weakness' ? -10 : (d.token ? 0 : 2) + (d.cost ?? 0)
  }
  const cheapest = [...ids].sort((a, b) => worth(a) - worth(b))[0]
  const ai = optional ? (worth(cheapest) <= 1 ? cheapest : 'none') : cheapest
  const pick = g.chooseOne(p, `Vane: ${optional ? 'you may defeat' : 'defeat'} a friendly upgrade`, ids, { optional, ai, source: self.def.id })
  if (!pick) return false
  g.defeatUpgrade(pick)
  return true
}
// Emperor Palpatine: an exhausted friendly unit (another than him, attacking) gets an Advantage
// token for each other friendly unit; the AI's the strongest such unit
function palpatineDesign(g: Game, self: Self, optional: boolean) {
  const p = self.controller
  const ids = friendly(g, self, (u) => u.exhausted && (!optional || u.id !== self.id))
  if (!ids.length) return
  const best = [...ids].sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))[0]
  const pick = g.chooseOne(p, `Emperor Palpatine: ${optional ? 'you may choose' : 'choose'} an exhausted friendly unit; it gets an Advantage token for each other friendly unit`, ids, { optional, ai: friendly(g, self).length > 1 ? best : 'none', source: self.def.id })
  if (!pick) return
  const count = friendly(g, self).length - 1
  if (count > 0) g.giveToken(pick, 'Advantage', count)
}
// Shin Hati: units that cost less than the combat damage the attack dealt to a base; the AI's the
// ready enemy one with the most power
const shinTargets = (g: Game, self: Self) => all(g, (u) => !u.exhausted && g.cost(u) < (self.baseDamage ?? 0))
function shinExhaust(g: Game, self: Self, leaderSide: boolean) {
  const p = self.controller
  const ids = shinTargets(g, self)
  if (!ids.length) return
  const foes = enemy(g, self, (u) => ids.includes(u.id)).sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))
  if (leaderSide) {
    if (!g.leaderReady(p) || !g.may(p, 'Shin Hati: exhaust this leader to exhaust a unit?', { yes: 'Exhaust', no: 'Skip', ai: foes.length > 0, source: self.def.id })) return
    g.exhaustLeader(p)
  }
  const pick = g.chooseOne(p, `Shin Hati: ${leaderSide ? '' : 'you may '}exhaust a unit that costs less than the combat damage dealt to a base this attack`, ids, { optional: !leaderSide, ai: foes[0] ?? (leaderSide ? 'harm' : 'none'), source: self.def.id })
  if (!pick) return
  if (!leaderSide) g.use(self, 'shin')
  g.exhaust(pick)
}

// --- Secrets of Power leaders' helpers (2026-12-09) ---
// Lama Su: upgrades in hand (or the discard pile) playable for 1 less on a friendly non-Vehicle unit
const lamaTargets = (g: Game, self: Self) => friendly(g, self, (u) => !g.hasTrait(u, 'Vehicle'))
const lamaUpgrades = (g: Game, self: Self, from: 'hand' | 'discard') => {
  const p = self.controller
  const onto = lamaTargets(g, self)
  return g.player(p)[from].filter((c) => g.def(c).type === 'upgrade' && g.attachable(p, g.def(c), onto).length > 0 && g.canPlay(p, c.id, { discount: 1, onto })).map((c) => c.id)
}
function lamaPlay(g: Game, self: Self, from: 'hand' | 'discard') {
  const p = self.controller
  const ids = lamaUpgrades(g, self, from)
  if (!ids.length) return
  const onto = lamaTargets(g, self)
  const pick = g.chooseOne(p, `Lama Su: ${from === 'hand' ? 'play an upgrade from your hand' : 'you may play an upgrade from your discard pile'} on a friendly non-Vehicle unit; it costs 1 less`, ids, { optional: from === 'discard', ai: 'best', source: self.def.id })
  if (!pick || !g.playCard(p, pick, { discount: 1, onto })) return
  if (from !== 'hand') return
  // "deal 1 damage to that unit": the one it went onto
  const host = g.units((u) => u.upgrades.some((x) => x.id === pick))[0]
  if (host) g.damage(host.id, 1, self)
}
// Leia Organa, Of A Secret Bloodline: the cards in hand with one of the five aspects; the units that
// share no aspect with a card
const BLOODLINE: Aspect[] = ['Vigilance', 'Command', 'Aggression', 'Cunning', 'Heroism']
const leiaBloodline = (g: Game, self: Self, mustHaveUnit: boolean) =>
  g.player(self.controller).hand
    .filter((c) => g.def(c).aspects.some((a) => BLOODLINE.includes(a)) && (!mustHaveUnit || all(g, (u) => !g.def(u).aspects.some((a) => g.def(c).aspects.includes(a))).length > 0))
    .map((c) => c.id)
function leiaDisclose(g: Game, self: Self, optional: boolean) {
  const p = self.controller
  const cards = leiaBloodline(g, self, false)
  if (!cards.length) return
  const fits = (card: string) => all(g, (u) => !g.def(u).aspects.some((a) => g.def(g.card(card)!).aspects.includes(a)))
  // The AI: the card that lets its strongest unit take the token
  const mine = friendly(g, self).sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))
  const best = mine.map((u) => cards.find((c) => fits(c).includes(u))).find(Boolean)
  const card = g.chooseOne(p, `Leia Organa: ${optional ? 'you may disclose' : 'disclose'} Vigilance, Command, Aggression, Cunning or Heroism: a card from your hand`, cards, { optional, ai: best ?? (optional ? 'none' : cards[0]), source: self.def.id })
  if (!card) return
  g.reveal(p, [card], self)
  const ids = fits(card)
  if (!ids.length) return
  const target = mine.find((u) => ids.includes(u))
  const pick = g.chooseOne(p, "Leia Organa: give an Experience token to a unit that doesn't share an aspect with the disclosed card", ids, { ai: target ?? 'help', source: self.def.id })
  if (pick) g.giveToken(pick, 'Experience')
}
// Dryden Vos: a card that costs `discardAtLeast` or more to discard, and another, a unit costing
// `most` or less, to play
const drydenFodder = (g: Game, p: PlayerId, at: number) => g.player(p).hand.filter((c) => g.def(c).cost >= at)
const drydenUnits = (g: Game, p: PlayerId, most: number, without?: string) =>
  g.player(p).hand.filter((c) => c.id !== without && g.def(c).type === 'unit' && g.def(c).cost <= most && g.canPlay(p, c.id)).map((c) => c.id)
const drydenCan = (g: Game, self: Self, at: number, most: number) =>
  drydenFodder(g, self.controller, at).some((f) => drydenUnits(g, self.controller, most, f.id).length > 0)
function drydenPlay(g: Game, self: Self, at: number, most: number) {
  const p = self.controller
  const fodder = drydenFodder(g, p, at).filter((f) => drydenUnits(g, p, most, f.id).length > 0)
  // The AI discards the card it can least afford soon (the dearest beyond reach), else the cheapest
  const have = g.player(p).resources.length
  const sorted = [...fodder].sort((a, b) => g.def(a).cost - g.def(b).cost)
  const spare = [...sorted].reverse().find((c) => g.def(c).cost > have + 1) ?? sorted[0]
  const gone = g.chooseOne(p, `Dryden Vos: discard a card${at ? ` that costs ${at} or more` : ''} from your hand`, fodder.map((c) => c.id), { ai: spare?.id ?? null, source: self.def.id })
  if (!gone) return
  g.discard(p, gone)
  const ids = drydenUnits(g, p, most)
  if (!ids.length) return
  const pick = g.chooseOne(p, 'Dryden Vos: play a unit from your hand; it gains Ambush for this phase', ids, { ai: 'best', source: self.def.id })
  if (!pick) return
  g.grantNextUnit(p, { ambush: true })
  g.playCard(p, pick)
}
// Mon Mothma: non-Villainy Official units
const monMothmaWaives = (card: CardDef) => card.type === 'unit' && card.traits.includes('Official') && !card.aspects.includes('Villainy')
// Luthen Rael: damage to a unit or base after a friendly attacker is defeated
function luthenHit(g: Game, self: Self, amount: number) {
  const p = self.controller
  const leader = amount === 1
  if (leader) {
    if (!g.leaderReady(p) || !g.may(p, `Luthen Rael: exhaust this leader to deal 1 damage to a unit or base?`, { yes: 'Exhaust', no: 'Skip', ai: true, source: self.def.id })) return
    g.exhaustLeader(p)
  }
  const foes = enemy(g, self)
  const ids = [...all(g), baseOf(0), baseOf(1)]
  const pick = g.chooseOne(p, `Luthen Rael: ${leader ? '' : 'you may '}deal ${amount} damage to a unit or base`, ids, { optional: !leader, ai: bestHit(g, self, foes, amount) ?? baseOf(g.other(p)), source: self.def.id })
  if (pick) g.damage(pick, amount, self)
}
// C-3PO: exhaust a unit; the AI's the ready enemy unit with the most power
function threepioExhaust(g: Game, self: Self, optional: boolean) {
  const ids = all(g, (u) => !u.exhausted)
  if (!ids.length) return
  const foes = enemy(g, self, (u) => !u.exhausted).sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))
  const pick = g.chooseOne(self.controller, `C-3PO: ${optional ? 'you may exhaust' : 'exhaust'} a unit`, ids, { optional, ai: foes[0] ?? (optional ? 'none' : 'harm'), source: self.def.id })
  if (pick) g.exhaust(pick)
}

// --- HMW batch helpers (2026-12-09) ---
// Boss Nass: a Shield token on a friendly Gungan unit traded for a Beast token with a Shield
function bossNass(g: Game, self: Self) {
  const p = self.controller
  const shields = g.units((u) => g.controller(u) === p && g.hasTrait(u, 'Gungan')).flatMap((u) => u.upgrades.filter((x) => g.def(x).name === 'Shield').map((x) => x.id))
  if (!shields.length) return
  // The AI: a 3/3 with a Shield is worth more than a Shield on most units
  const pick = g.chooseOne(p, 'Boss Nass: you may defeat a Shield token on a friendly Gungan unit to create a Beast token with a Shield token', shields, { optional: true, ai: shields[0], source: self.def.id })
  if (!pick) return
  g.defeatUpgrade(pick)
  const beast = g.createToken(p, 'Beast')
  if (g.unit(beast)) g.giveToken(beast, 'Shield')
}
// Giant Gorax: with an Endor base, the opponent chooses: 3 damage to a unit or base of theirs, or a
// card discarded and a resource defeated. Their AI takes the damage unless it defeats a unit that
// costs 4 or more, or their base is nearly gone
function gorax(g: Game, self: Self) {
  const p = self.controller
  if (!g.def(g.player(p).base).traits.includes('Endor')) return
  const foe = g.other(p)
  const theirs = g.units((u) => g.controller(u) === foe)
  const bad = theirs.some((u) => g.cost(u) >= 4 && g.hp(u) - u.damage <= 3)
  const left = g.def(g.player(foe).base).hp - g.player(foe).base.damage
  const choice = g.option(foe, 'Giant Gorax: choose one', [`${g.player(p).name} deals 3 damage to a unit or base you control`, 'Discard a card from your hand and defeat a resource you control'], {
    ai: (bad || left <= 3) && g.player(foe).hand.length > 0 ? 1 : 0,
    source: self.def.id,
  })
  if (choice === 0) {
    const ids = [...theirs.map((u) => u.id), baseOf(foe)]
    const pick = g.chooseOne(p, 'Giant Gorax: deal 3 damage to a unit or base they control', ids, { ai: bestHit(g, self, theirs.map((u) => u.id), 3) ?? baseOf(foe), source: self.def.id })
    if (pick) g.damage(pick, 3, self)
    return
  }
  if (g.player(foe).hand.length) g.discardChosen(foe, 1, 'Giant Gorax: discard a card from your hand', self.def.id)
  const resources = g.player(foe).resources
  if (!resources.length) return
  const byWorth = [...resources].sort((a, b) => Number(b.exhausted) - Number(a.exhausted) || g.def(a.card).cost - g.def(b.card).cost)
  const pick = g.chooseOne(foe, 'Giant Gorax: defeat a resource you control', resources.map((r) => r.card.id), { ai: byWorth[0].card.id, source: self.def.id })
  const slot = resources.find((r) => r.card.id === pick)
  if (!slot) return
  g.player(foe).resources = resources.filter((r) => r !== slot)
  g.player(foe).discard.push(slot.card)
  g.log(`${g.player(foe).name} defeats a resource (${g.def(slot.card).name})`, foe)
}
// Trap Field: a non-leader ground unit entering play; sprung (the upgrade defeated) for 3 damage.
// The AI springs it on an enemy unit it defeats or that costs 4 or more, never on its own
function trapFits(g: Game, self: Self) {
  const unit = self.other ? g.unit(self.other) : undefined
  return !!unit && !g.isLeader(unit) && g.def(unit).arena === 'ground' && !!g.upgrades().some((u) => u.id === self.id)
}
function trapSpring(g: Game, self: Self, enemyUnit: boolean) {
  const unit = self.other ? g.unit(self.other) : undefined
  if (!unit || !g.upgrades().some((u) => u.id === self.id)) return
  const worth = enemyUnit && (g.hp(unit) - unit.damage <= 3 || g.cost(unit) >= 4)
  if (!g.may(self.controller, `Trap Field: defeat it to deal 3 damage to ${g.name(unit.id)}?`, { yes: 'Spring it', no: 'Skip', ai: worth, source: self.def.id })) return
  g.defeatUpgrade(self.id)
  g.damage(unit.id, 3, self)
}

// The Marauder: the friendly units its discount counts, those that survive 1 damage
function marauderUnits(g: Game, p: PlayerId) {
  return g.units((u) => g.controller(u) === p && g.hp(u) - u.damage > 1).map((u) => u.id)
}
// Boga: a non-Vehicle unit in the discard pile, not named Boga, playable from there this phase
// for 1 less. The AI: the dearest
function bogaChoice(g: Game, self: Self) {
  const p = self.controller
  const ids = g.player(p).discard.filter((c) => g.def(c).type === 'unit' && g.def(c).name !== 'Boga' && !g.def(c).traits.includes('Vehicle')).map((c) => c.id)
  if (!ids.length) return
  const best = [...ids].sort((a, b) => g.def(g.card(b)!).cost - g.def(g.card(a)!).cost)[0]
  const pick = g.chooseOne(p, 'Boga: choose a non-Vehicle unit in your discard pile; you may play it from there this phase for 1 less', ids, { ai: best, firm: true, source: self.def.id })
  if (pick) g.playFromDiscardThisPhase(p, pick, 1)
}

// "You may return an upgrade that costs 3 or less to its owner's hand." (Booma Ball, Sandcrawler
// Sales Team). The AI: the dearest enemy one, never a token
function bounceUpgrade(g: Game, self: Self, name: string) {
  const ids = g.upgrades().filter((u) => !g.def(u).token && g.def(u).cost <= 3 && u.id !== self.id).map((u) => u.id)
  if (!ids.length) return
  const theirs = g.upgrades().filter((u) => ids.includes(u.id) && u.controller !== self.controller).sort((a, b) => g.def(b).cost - g.def(a).cost)
  const pick = g.chooseOne(self.controller, `${name}: you may return an upgrade that costs 3 or less to its owner's hand`, ids, { optional: true, ai: theirs[0]?.id ?? 'none', source: self.def.id })
  if (pick) g.upgradeToHand(pick)
}
// Separatist Harbinger: the opponent chooses a unit or base of theirs; 2 damage to it. Their AI: the
// one 2 damage hurts least (a Shield first, then the base while it has 10 or more left, else the
// sturdiest unit)
function harbinger(g: Game, self: Self) {
  const p = self.controller
  const foe = g.other(p)
  const units = g.units((u) => g.controller(u) === foe).map((u) => u.id)
  const ids = [...units, baseOf(foe)]
  const shield = units.find((id) => g.unit(id)!.upgrades.some((x) => g.def(x).name === 'Shield'))
  const left = g.def(g.player(foe).base).hp - g.player(foe).base.damage
  const sturdy = [...units].sort((a, b) => g.hp(g.unit(b)!) - g.unit(b)!.damage - (g.hp(g.unit(a)!) - g.unit(a)!.damage))[0]
  const pick = g.chooseOne(foe, 'Separatist Harbinger: choose a unit or base you control (2 damage may be dealt to it)', ids, {
    ai: shield ?? (left >= 10 || !sturdy ? baseOf(foe) : sturdy),
    firm: true,
    source: self.def.id,
  })
  if (pick && g.may(p, `Separatist Harbinger: deal 2 damage to ${g.name(pick)}?`, { yes: 'Deal 2', no: 'Skip', ai: true, source: self.def.id })) g.damage(pick, 2, self)
}

// Grand Admiral Thrawn's When Attack Ends: its own, or the one a unit it supports gains
function thrawnReady(g: Game, self: Self) {
  if (self.other && !g.unit(self.other) && g.unit(self.id)) g.ready(self.id)
}
// Rukh's When Attack Ends, the same way: 3 Advantage tokens to a unit (the AI: the attacker, or
// its strongest unit that can still attack)
function rukhAdvantage(g: Game, self: Self) {
  if (!self.other || g.unit(self.other)) return
  const ids = all(g)
  if (!ids.length) return
  const ready = friendly(g, self, (u) => !u.exhausted).sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))[0]
  const pick = g.chooseOne(self.controller, 'Rukh: you may give 3 Advantage tokens to a unit', ids, { optional: true, ai: ready ?? (g.unit(self.id) ? self.id : 'help'), source: 'swu-ASH-036' })
  if (pick) for (let i = 0; i < 3; i++) g.giveToken(pick, 'Advantage')
}
// Purrgil Ultra: return another friendly non-leader unit, damage equal to its cost to a unit. The
// AI: a cheap unit whose When Played comes again, or the one whose cost finishes an enemy unit
function purrgil(g: Game, self: Self) {
  const p = self.controller
  const mine = friendly(g, self, (u) => u.id !== self.id && !u.leader)
  const foes = enemy(g, self)
  if (!mine.length) return
  let best: { id: string; target: string; gain: number } | undefined
  for (const id of mine) {
    const cost = g.def(g.unit(id)!).cost
    for (const t of foes) {
      const u = g.unit(t)!
      if (cost < g.hp(u) - u.damage) continue
      const gain = threat(g, t) - threat(g, id) * 0.5
      if (gain > 0 && (!best || gain > best.gain)) best = { id, target: t, gain }
    }
  }
  const pick = g.chooseOne(p, "Purrgil Ultra: you may return another friendly non-leader unit to its owner's hand", mine, { optional: true, ai: best?.id ?? 'none', source: self.def.id })
  if (!pick) return
  const cost = g.def(g.unit(pick)!).cost
  g.returnToHand(pick)
  const ids = all(g)
  if (!ids.length || !cost) return
  const target = g.chooseOne(p, `Purrgil Ultra: deal ${cost} damage to a unit`, ids, { ai: (best?.target && g.unit(best.target) ? best.target : undefined) ?? bestHit(g, self, enemy(g, self), cost) ?? 'harm', firm: true, source: self.def.id })
  if (target) g.damage(target, cost, self)
}
// Baylan Skoll: an Advantage token if an enemy base was damaged this phase; an exhaust if a friendly
// upgrade was defeated this phase
function baylan(g: Game, self: Self) {
  const p = self.controller
  if (g.baseHits(g.other(p)) > 0) {
    const ids = all(g)
    const ready = friendly(g, self, (u) => !u.exhausted).sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))[0]
    const pick = ids.length ? g.chooseOne(p, 'Baylan Skoll: give an Advantage token to a unit', ids, { ai: ready ?? (g.unit(self.id) ? self.id : 'help'), firm: true, source: self.def.id }) : undefined
    if (pick) g.giveToken(pick, 'Advantage')
  }
  if (g.upgradeFellThisPhase(p)) {
    const ids = all(g, (u) => !u.exhausted)
    if (!ids.length) return
    const pick = g.chooseOne(p, 'Baylan Skoll: you may exhaust a unit', ids, { optional: true, ai: mostThreat(g, enemy(g, self, (u) => !u.exhausted)) ?? 'none', source: self.def.id })
    if (pick) g.exhaust(pick)
  }
}

// Scion Shuttle's On Attack: its own, or the one a unit it supports gains: the defender -1/-1 for this attack
function scionWeaken(g: Game, self: Self) {
  const target = self.attack?.target
  if (target && target !== 'base' && g.unit(target)) g.buff(target, -1, -1, 'attack')
}
// Leia Organa's On Attack, the same way: 1 damage to the attacker, 2 healed from her base. The AI:
// with damage on its base to heal and the unit not left within reach of its defender
function leiaHeal(g: Game, self: Self) {
  const me = g.unit(self.id)
  if (!me) return
  const p = self.controller
  const hurt = g.player(p).base.damage >= 2
  const target = self.attack?.target && self.attack.target !== 'base' ? g.unit(self.attack.target) : undefined
  const left = g.hp(me) - me.damage - 1
  const safe = left > (target ? g.power(target) : 0)
  if (!g.may(p, `${g.def(me).name}: deal 1 damage to it to heal 2 damage from your base?`, { yes: 'Do it', no: 'Skip', ai: hurt && safe, source: 'swu-ASH-059' })) return
  g.damage(self.id, 1, self)
  g.heal(baseOf(p), 2, self)
}

// Doctor Pershing's On Attack: its own, or the one a unit it supports gains: a draw while the
// attacker has 3 or more HP left
function pershingDraw(g: Game, self: Self) {
  const u = g.unit(self.id)
  if (u && g.hp(u) - u.damage >= 3) g.draw(self.controller, 1)
}

// The Great Mothers' When Attack Ends: its own, or the one a unit it supports gains: the
// non-leader unit it dealt combat damage to (the defender, damaged and still there) is defeated
function greatMothers(g: Game, self: Self) {
  const target = self.other ? g.unit(self.other) : undefined
  if (target && !target.leader && target.damage > 0) g.defeat(target.id)
}

// The Twins: may give another friendly unit Sentinel for this phase. The AI: the sturdiest ready one
function twinsSentinel(g: Game, self: Self) {
  const ids = friendly(g, self, (u) => u.id !== self.id)
  if (!ids.length) return
  const best = [...ids].sort((a, b) => left(g, b) - left(g, a))[0]
  const pick = g.chooseOne(self.controller, 'The Twins: you may give another friendly unit Sentinel for this phase', ids, { optional: true, ai: best, source: self.def.id })
  if (pick) g.grant(pick, { sentinel: true }, 'phase', self.def.id)
}

// Queen Soruna: reveal a unit from the hand, then 3 damage to a unit of its cost. The AI: the
// enemy unit 3 hurts most among the costs it can reveal
function soruna(g: Game, self: Self) {
  const p = self.controller
  const hand = g.player(p).hand.filter((c) => g.def(c).type === 'unit')
  const costs = new Set(hand.map((c) => g.def(c).cost))
  const targets = all(g, (u) => costs.has(g.cost(u)))
  if (!targets.length) return
  const foes = enemy(g, self, (u) => costs.has(g.cost(u)))
  const aim = bestHit(g, self, foes, 3) ?? mostThreat(g, foes)
  const fits = hand.filter((c) => (aim ? g.def(c).cost === g.cost(g.unit(aim)!) : true)).map((c) => c.id)
  const card = g.chooseOne(p, 'Queen Soruna: you may reveal a unit from your hand (then 3 damage to a unit with the same cost)', hand.filter((c) => all(g, (u) => g.cost(u) === g.def(c).cost).length).map((c) => c.id), { optional: true, ai: aim ? fits[0] : 'none', source: self.def.id })
  if (!card) return
  const cost = g.def(g.card(card)!).cost
  g.reveal(p, [card], self)
  const ids = all(g, (u) => g.cost(u) === cost)
  const pick = g.chooseOne(p, `Queen Soruna: deal 3 damage to a unit that costs ${cost}`, ids, { ai: aim && ids.includes(aim) ? aim : mostThreat(g, enemy(g, self, (u) => g.cost(u) === cost)) ?? 'harm', firm: true, source: self.def.id })
  if (pick) g.damage(pick, 3, self)
}

// Eviscerator: 2 Advantage tokens to each other friendly unit
function eviscerator(g: Game, self: Self) {
  for (const id of friendly(g, self, (u) => u.id !== self.id)) g.giveToken(id, 'Advantage', 2)
}

// R5-D4's On Attack: its own, or the one a unit it supports gains: every upgrade on the defender
function r5d4(g: Game, self: Self) {
  const target = self.attack?.target
  const unit = target && target !== 'base' ? g.unit(target) : undefined
  if (!unit) return
  for (const up of [...unit.upgrades]) if (g.unit(unit.id)?.upgrades.some((u) => u.id === up.id)) g.defeatUpgrade(up.id)
}

// Advantage tokens to a unit. The AI: its own ready unit hitting hardest (they go at its next
// attack), else its strongest
function advantageTo(g: Game, self: Self, count: number, text: string, ids: string[], optional = false) {
  if (!ids.length) return
  const mine = ids.filter((id) => g.controller(g.unit(id)!) === self.controller)
  const best = mostThreat(g, mine.filter((id) => !g.unit(id)!.exhausted)) ?? mostThreat(g, mine)
  const pick = g.chooseOne(self.controller, text, ids, { ...(optional ? { optional: true } : { firm: true }), ai: best ?? (optional ? 'none' : ids[0]), source: self.def.id })
  if (pick) g.giveToken(pick, 'Advantage', count)
}

// Gorian Shard's Corsair: may deal 2 damage to a unit
function corsair(g: Game, self: Self) {
  const foes = enemy(g, self)
  const pick = g.chooseOne(self.controller, "Gorian Shard's Corsair: you may deal 2 damage to a unit", all(g), { optional: true, ai: bestHit(g, self, foes, 2) ?? mostThreat(g, foes) ?? 'none', source: self.def.id })
  if (pick) g.damage(pick, 2, self)
}

// Halo's When Attack Ends: its own, or the one a unit it supports gains: a Shield if the
// defending unit was defeated
function haloShield(g: Game, self: Self) {
  if (self.other && !g.unit(self.other) && g.unit(self.id)) g.giveToken(self.id, 'Shield')
}

// --- LAW batch 1 helpers (2026-12-14) ---
// A card's worth in hand, to choose what to discard: its cost, less what it does in the discard pile
const handWorth = (g: Game, p: PlayerId, id: string) => g.def(g.card(id)!).cost - discardWorth(g, p, id)

// Saw Gerrera: a unit attacks with +2/+0 and Overwhelm, then is defeated. The AI sends a token
// unit or its cheapest unit (2 or less), else the one that hits hardest
function sawFodder(g: Game, ids: string[]) {
  return [...ids].filter((id) => g.def(g.unit(id)!).token || g.cost(g.unit(id)!) <= 2).sort((a, b) => g.cost(g.unit(a)!) - g.cost(g.unit(b)!))[0]
}
function sawAttack(g: Game, self: Self, ids: string[]) {
  const p = self.controller
  const strongest = [...ids].sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))[0]
  const pick = g.chooseOne(p, 'Saw Gerrera: attack with a unit; it gets +2/+0 and Overwhelm, and is defeated after the attack', ids, { ai: sawFodder(g, ids) ?? strongest, firm: true, source: self.def.id })
  if (!pick) return
  g.grant(pick, { overwhelm: true }, 'attack')
  g.attackWith(pick, { power: 2 })
  if (g.unit(pick)) g.defeat(pick, self)
}

// Agent Kallus: a card from hand played with no aspect penalty
function kallusCards(g: Game, p: PlayerId) {
  return g.player(p).hand.filter((c) => g.canPlay(p, c.id, { discount: g.penalty(p, c.id) })).map((c) => c.id)
}
function kallusPlay(exhaust: boolean): ActionAbility {
  return {
  label: 'play a card from your hand, ignoring its aspect penalties',
  resources: 1,
  exhaust,
  // Only for a card with a penalty to ignore
  can: (g, self) => g.player(self.controller).hand.some((c) => g.penalty(self.controller, c.id) > 0 && g.canPlay(self.controller, c.id, { discount: g.penalty(self.controller, c.id) + 1 })),
  run: (g, self) => {
    const p = self.controller
    const ids = kallusCards(g, p)
    const dearest = [...ids].sort((a, b) => g.penalty(p, b) - g.penalty(p, a) || g.def(g.card(b)!).cost - g.def(g.card(a)!).cost)[0]
    const pick = g.chooseOne(p, 'Agent Kallus: play a card from your hand, ignoring its aspect penalties', ids, { ai: dearest, firm: true, source: self.def.id })
    if (pick) g.playCard(p, pick, { discount: g.penalty(p, pick) })
  },
  }
}

// Aurra Sing: defeat a non-leader unit with `most` or less remaining HP
function aurraDefeat(g: Game, self: Self, most: number, optional: boolean) {
  const ids = all(g, (u) => !g.isLeader(u) && left(g, u.id) <= most)
  if (!ids.length) return
  const foes = ids.filter((id) => g.controller(g.unit(id)!) !== self.controller).sort((a, b) => g.cost(g.unit(b)!) + threat(g, b) - (g.cost(g.unit(a)!) + threat(g, a)))
  const pick = g.chooseOne(self.controller, `Aurra Sing: ${optional ? 'you may defeat' : 'defeat'} a non-leader unit with ${most} or less remaining HP`, ids, { optional, ai: foes[0] ?? (optional ? 'none' : 'harm'), firm: !optional, source: self.def.id })
  if (pick) g.defeat(pick, self)
}

// Boba Fett, Krayt's Claw Commander: a friendly Bounty Hunter's attack ended with the defender defeated
const hunterDefeatedDefender = (g: Game, self: Self) => {
  const a = self.attack
  if (!a || a.target === 'base' || g.unit(a.target)) return false
  const attacker = g.unit(a.attacker)
  const traits = attacker ? g.traits(attacker) : (g.state.attackers?.by ?? []).filter((x) => x.unit === a.attacker).slice(-1)[0]?.traits ?? []
  return traits.includes('Bounty Hunter')
}

// Darth Vader, Unstoppable: damage to a unit or base, the enemy base unless a unit is worth it
function vaderHit(g: Game, self: Self, amount: number, wanted?: string) {
  const p = self.controller
  const foes = enemy(g, self)
  const kill = wanted ?? bestHit(g, self, foes, amount)
  const ids = [...all(g), baseOf(g.other(p)), baseOf(p)]
  const pick = g.chooseOne(p, `Darth Vader: deal ${amount} damage to a unit or base`, ids, { ai: kill && left(g, kill) <= amount ? kill : baseOf(g.other(p)), firm: true, source: self.def.id })
  if (pick) g.damage(pick, amount, self)
}

// Chewbacca, Hero of Kessel: a friendly resource defeated (its card to the discard pile), the
// AI's cheapest exhausted one
function defeatResource(g: Game, self: Self) {
  const p = self.controller
  const pl = g.player(p)
  if (!pl.resources.length) return false
  const worst = [...pl.resources].sort((a, b) => Number(!a.exhausted) - Number(!b.exhausted) || g.def(a.card).cost - g.def(b.card).cost)[0]
  const pick = g.chooseOne(p, `${self.def.name}: defeat a friendly resource`, pl.resources.map((r) => r.card.id), { ai: worst.card.id, firm: true, source: self.def.id })
  const r = pl.resources.find((x) => x.card.id === pick)
  if (!r) return false
  pl.resources = pl.resources.filter((x) => x !== r)
  pl.discard.push(r.card)
  g.log(`${pl.name} defeats a resource (${g.def(r.card).name})`, p)
  return true
}
// An enemy unit worth a resource that 2 damage defeat
const kesselKill = (g: Game, self: Self) =>
  enemy(g, self, (u) => g.tokens(u.id, 'Shield') === 0 && left(g, u.id) <= 2 && g.cost(u) >= 3).sort((a, b) => g.cost(g.unit(b)!) - g.cost(g.unit(a)!))[0]
function kesselHit(g: Game, self: Self) {
  const p = self.controller
  const pick = g.chooseOne(p, `${self.def.name}: deal 2 damage to a unit`, all(g), { ai: kesselKill(g, self) ?? bestHit(g, self, enemy(g, self), 2) ?? 'harm', firm: true, source: self.def.id })
  if (pick) g.damage(pick, 2, self)
  g.createCredit(p)
}

// Jabba the Hutt, Crime Boss: Underworld units in hand that can be played
const jabbaUnits = (g: Game, p: PlayerId) =>
  g.player(p).hand.filter((c) => g.def(c).type === 'unit' && g.def(c).traits.includes('Underworld') && g.canPlay(p, c.id)).map((c) => c.id)

// The Client: exhaust an enemy unit, once a token was created this phase
function clientExhaust(g: Game, self: Self) {
  if (!g.createdTokenThisPhase(self.controller)) return
  const ids = enemy(g, self, (u) => !u.exhausted)
  if (!ids.length) return
  const pick = g.chooseOne(self.controller, 'The Client: exhaust an enemy unit', ids, { ai: [...ids].sort((a, b) => readyThreat(g, b) - readyThreat(g, a))[0], firm: true, source: self.def.id })
  if (pick) g.exhaust(pick)
}

// A player's tokens: Credits, token units, token upgrades on their units
function friendlyTokens(g: Game, p: PlayerId) {
  const credits = (g.player(p).credits ?? []).map((c) => ({ kind: 'credit' as const, id: c.id, worth: 4 }))
  const units = g.units((u) => g.controller(u) === p && !!g.def(u).token).map((u) => ({ kind: 'unit' as const, id: u.id, worth: 2 + g.power(u) }))
  const upgrades = g
    .upgrades()
    .filter((x) => x.controller === p && !!g.def(x).token)
    .map((x) => ({ kind: 'upgrade' as const, id: x.id, worth: g.def(x).name === 'Weakness' ? -5 : g.def(x).name === 'Advantage' ? 1 : 3 }))
  return [...units, ...upgrades, ...credits]
}
// Defeat between `min` and `max` friendly tokens (the AI: its least worth first, up to max);
// how many were
function defeatTokens(g: Game, self: Self, min: number, max: number) {
  const p = self.controller
  let done = 0
  for (;;) {
    const list = friendlyTokens(g, p)
    if (!list.length || done >= Math.max(min, max)) break
    const labels = list.map((t) => (t.kind === 'credit' ? 'a Credit token' : t.kind === 'unit' ? `${g.name(t.id)} (token unit)` : `${g.def(g.upgrades().find((x) => x.id === t.id)!).name} token on ${g.name(g.upgrades().find((x) => x.id === t.id)!.unit!.id)}`))
    const worst = list.reduce((best, t, i) => (t.worth < list[best].worth ? i : best), 0)
    const optional = done >= min
    const options = optional ? [...labels, 'Stop'] : labels
    const want = done < max ? worst : options.length - 1
    const pick = g.option(p, `${self.def.name}: defeat a friendly token${optional ? ' (or stop)' : ''}`, options, { ai: want, source: self.def.id })
    if (pick >= list.length) break
    const t = list[pick]
    if (t.kind === 'credit') g.defeatCredit(p, t.id)
    else if (t.kind === 'unit') g.defeat(t.id, self)
    else g.defeatUpgrade(t.id)
    done++
  }
  return done
}

// Ezra Bridger, Spectre Six; Chirrut Îmwe: heal a unit, the AI's most damaged friendly one
function healFriendly(g: Game, self: Self, amount: number, text: string, not?: string) {
  const ids = all(g, (u) => u.id !== not)
  const hurt = friendly(g, self, (u) => u.id !== not && u.damage > 0).sort((a, b) => Math.min(amount, g.unit(b)!.damage) * 10 + g.cost(g.unit(b)!) - (Math.min(amount, g.unit(a)!.damage) * 10 + g.cost(g.unit(a)!)))
  const pick = g.chooseOne(self.controller, text, ids, { optional: true, ai: hurt[0] ?? 'none', source: self.def.id })
  if (pick) g.heal(pick, amount, self)
}

// Highsinger: an Experience token to a friendly unit of an aspect
function highsinger(g: Game, self: Self, aspect: Aspect, what: string) {
  const ids = friendly(g, self, (u) => u.id !== self.id && g.def(u).aspects.includes(aspect))
  if (!ids.length) return
  const best = [...ids].sort((a, b) => threat(g, b) - threat(g, a))[0]
  const pick = g.chooseOne(self.controller, `Highsinger: give an Experience token to ${what}`, ids, { ai: best, firm: true, source: self.def.id })
  if (pick) g.giveToken(pick, 'Experience')
}

// Tomb of Bane: what a card from the top of the deck is worth in the discard pile: what it is
// worth there to the deck (discardWorth), and as fodder for the deck's inherit cards (its trait
// asked by one, the cheapest of them the least missed)
function tombWorth(g: Game, p: PlayerId, id: string) {
  const card = g.card(id)
  if (!card) return 0
  const d = g.def(card)
  const pl = g.player(p)
  const asked = new Set(
    [...pl.hand, ...pl.deck, pl.leader].flatMap((c) => [...`${g.def(c).text ?? ''}\n${g.def(c).backText ?? ''}`.matchAll(/inherit \[\{(\w+)\}\]/gi)].map((m) => m[1].toLowerCase())),
  )
  const fodder = d.traits.some((t) => asked.has(t.toLowerCase())) ? Math.max(1, 6 - d.cost) : 0
  return discardWorth(g, p, id) + fodder
}
