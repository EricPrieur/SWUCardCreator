import type { Game, PlayedFrom } from './game.ts'
import { enginePlays } from './cards.ts'
import type { CardDef, Keywords, PlayerId, UnitState } from './types.ts'
import { communityScripts } from './community.ts'
import { swuScripts } from './swu.ts'

// What each card's text does. A script names the card and quotes its text as printed: while
// the card's text is the same, the script plays it; once the card is changed in the Creator,
// the script no longer applies until it is brought up to date (scriptStatus says which).

// The card an ability belongs to, as it resolves. other: the unit an upgrade went on, the unit
// that attacked or was played, for abilities that trigger on another card.
export type Self = {
  id: string
  controller: PlayerId
  def: CardDef
  // Defeated at the same time as the unit whose defeat it triggers on, already out of play (7.6.4)
  leaving?: boolean
  other?: string
  attack?: { attacker: string; target: string | 'base' }
  // Played from the resources using Smuggle, or Plot
  smuggled?: boolean
  plot?: boolean
  // The card other is, when it has left play (a unit defeated, an event played)
  otherDef?: CardDef
  // An upgrade's unit
  attachedTo?: string
  // A unit defeated, to whoever's abilities trigger on it: the upgrades that were on it (their
  // cards: "an enemy unit with a Weakness token on it")
  otherUpgrades?: string[]
  // A unit defeated: the upgrades that were on it (card ids), and their cards ("for each
  // Experience token that was on this unit": Qi'ra)
  upgrades?: string[]
  defeatedWith?: string[]
  // A Spice token defeated: whose, and by whom
  spice?: { owner: PlayerId; by: PlayerId }
  // When Attack Ends, When Defense Ends: whether this unit is still in play
  survived?: boolean
  // A unit defeated: by combat damage (Paz Vizsla)
  byCombat?: boolean
  // When a friendly unit's attack ends: the combat damage it dealt to a base
  baseDamage?: number
  // When you deal damage: how much (other: what took it), and all that took some at once; when
  // you heal damage from your base: how much
  dealt?: number
  hit?: string[]
}

// What a card gives a unit for as long as it is in play: "Other friendly [{Sardaukar}] units gain
// [Sentinel]."; traits: "Attached unit gains the [{Atreides}] trait."
// loses: "Enemy units lose [Hidden] and [Ambush].", whatever gives them
export type Grant = { keywords?: Keywords; power?: number; hp?: number; traits?: string[]; loses?: (keyof Keywords)[] }

export type Ability = (g: Game, self: Self) => void

// An "Action [cost]:" ability: resources to pay, whether it exhausts the card, when it can be used
export type ActionAbility = {
  label: string
  resources?: number
  exhaust?: boolean
  can?: (g: Game, self: Self) => boolean
  run: Ability
}

export type Abilities = {
  // When a triggered ability triggers at all ("Whenever a friendly Harkonnen unit is
  // defeated", once each round): otherwise it isn't, and isn't among those to order
  triggersIf?: { [K in keyof Abilities]?: (g: Game, self: Self) => boolean }
  // When the AI, ordering its triggered abilities, resolves this one after the others (Greef
  // Karga's Advantage token after the unit's Ambush): asked as it orders them
  aiLater?: { [K in keyof Abilities]?: (g: Game, self: Self) => boolean }
  // A triggered ability with nothing to choose (Crystal Caves: "The Force is with you"): resolved
  // before the others it triggers with, without asking its player for an order (the user,
  // 2026-11-26)
  automatic?: { [K in keyof Abilities]?: true }
  // An event's text
  play?: Ability
  whenPlayed?: Ability
  onAttack?: Ability
  whenDefeated?: Ability
  // "When you use a "When Defeated" ability: … use that ability again." (Grand Admiral Thrawn):
  // whether it does for this one (used: the ability's card; did: whether its first use did
  // something), paying what it asks
  repeatsWhenDefeated?: (g: Game, self: Self, used: Self, did: boolean) => boolean
  // "When you use an "On Attack" ability: … use that ability again." (Enfys Nest)
  repeatsOnAttack?: (g: Game, self: Self, used: Self, did: boolean) => boolean
  // "Each opponent can't ready more than 1 ground unit and 1 space unit during the regroup phase."
  limitsRegroupReady?: boolean
  // "This unit doesn't ready during the regroup phase unless its power is 4 or more." (Rampart)
  regroupReadyPower?: number
  whenDeployed?: Ability
  // A card's own, in its owner's hand or deck: "[When you draw this card during the action
  // phase:]" (Rey); "[When this event is discarded from your hand or deck:]" (That's a Rock)
  // A card that does something with the resources paid for it (Lando Calrissian, Check This Out,
  // returns 3, the exhausted first): the resources it pays with, the highest first
  paysWith?: (g: Game, p: PlayerId) => (card: { id: string; def: string }) => number
  whenDrawn?: Ability
  whenDiscarded?: Ability
  // "[When you reveal or discard 1 or more cards from your hand:]" (Padmé Amidala)
  whenYouRevealOrDiscard?: Ability
  actions?: ActionAbility[]
  // When another friendly unit attacks; self.other is the attacker
  whenFriendlyAttacks?: Ability
  // "When a friendly unit's attack ends:" (self.other the attacker, self.baseDamage its combat damage to a base)
  whenFriendlyAttackEnds?: Ability
  // "When this unit is dealt damage and survives:" (Tech): it resolves once damage is done, the unit still in play
  whenDealtDamage?: Ability
  // "When 1 or more damage is healed from this unit:" (dealt: how much)
  whenHealed?: Ability
  // "When an opponent plays a card:" (Adi Gallia: an event), self.other / self.otherDef the card
  whenOpponentPlays?: Ability
  // How many Pilots this unit may have (Millennium Falcon, Get Out And Push: 2); 1 when not said
  pilots?: number
  // When this unit is attacked
  whenDefending?: Ability
  // When you play another card; self.other and self.otherDef are that card
  whenYouPlay?: Ability
  // When you create a token unit; self.other is the token
  whenYouCreate?: Ability
  // When any Spice token is defeated; self.spice says whose, and by whom
  whenSpiceDefeated?: Ability
  // When another friendly unit is defeated; self.otherDef is that unit
  whenFriendlyDefeated?: Ability
  // When an enemy unit is defeated; self.otherDef is that unit
  whenEnemyDefeated?: Ability
  // When another friendly unit is dealt damage; self.other is that unit
  whenFriendlyDamaged?: Ability
  // "When 1 or more upgrades attach to this unit:" (a token given, an upgrade played or moved
  // onto it, a pilot); self.other is the upgrade
  whenUpgradeAttached?: Ability
  // "When you heal damage from your base:" (Restore, a card's heal; damage actually removed)
  whenBaseHealed?: Ability
  // When the regroup phase starts; when the action phase starts
  regroupStart?: Ability
  actionStart?: Ability
  // What a card noted with g.later resolves at the start of the next action phase ("Reveal a
  // unit from your hand, at the start of the next action phase, deal damage …"): data, as noted
  later?: (g: Game, self: Self, data?: number) => void
  // When an enemy unit attacks; self.other is the attacker
  whenEnemyAttacks?: Ability
  // When a friendly unit deals combat damage to an enemy base; self.other is that unit
  whenCombatDamageBase?: Ability
  // When you deal damage to a unit or a base, by a card's ability or in combat: self.other is
  // what took it (a unit, or base0 / base1), self.dealt how much
  whenYouDealDamage?: Ability
  // "When this unit completes an attack:": it survived; self.attack is the attack
  afterAttack?: Ability
  // "[When you use the Force:]" (Yoda, My Ally is the Force)
  whenYouUseForce?: Ability
  // "[When you take the initiative:]" (The Mandalorian, We Can't Keep Running)
  whenYouTakeInitiative?: Ability
  // "Friendly units that are rescued enter play ready." (DJ, Need a Lift?)
  rescuedReady?: boolean
  // Isn't defeated by having no remaining HP and can't be defeated by enemy card abilities while
  // this holds (Cassian Andor, Climb!)
  guardedIf?: (g: Game, self: Self) => boolean
  // In play (a leader too): ignore the aspect penalties of these cards you play (Mon Mothma)
  leaderWaives?: (card: CardDef, units?: number) => boolean
  // A base: ignore the aspect penalties of these cards you play, given your leader ("on units you
  // play that share a name with a friendly leader": Coven Enclave)
  baseWaives?: (card: CardDef, leader: CardDef) => boolean
  // "When non-combat damage is dealt to a friendly unit or base:" (Cham Syndulla): self.other is
  // the unit, or base0 / base1
  whenFriendlyNonCombat?: Ability
  // "While you control 7 or more units, their printed power is considered to be 7 and printed HP
  // is considered to be 7." (Obi-Wan Kenobi, Protector of Felucia)
  printedSeven?: boolean
  // "When Attack Ends:": once its attack is over, whether it survived or not (self.survived);
  // self.other is the defending unit (none for a base)
  whenAttackEnds?: Ability
  // "This unit can't be attacked while …" (Tatooine Repulsor Train)
  cantBeAttacked?: (g: Game, self: Self) => boolean
  // "This unit may attack units in either arena." (Red Leader, Strike the Reactor)
  attacksEitherArena?: boolean
  // "If your base would be dealt more than N damage, prevent all but N" (At Attin Safety Droid)
  capsBaseDamage?: number
  // An upgrade's "Attached unit gains: [When this unit readies:] …" (The Conflict Within)
  attachedWhenReadies?: Ability
  // "If you would create a number of tokens, you may defeat this unit…" (Moff Jerjerrod)
  doublesTokens?: boolean
  // Deadly Vulnerability, as an upgrade: attached unit takes twice the damage; its attacker loses Overwhelm
  vulnerable?: boolean
  // "Advantage tokens on friendly units lose all abilities." (Eviscerator)
  keepsAdvantage?: boolean
  // "When Defense Ends:": once an attack on this unit is over, whether it survived or not
  // (self.survived); self.other is the attacker
  afterDefending?: Ability
  // "When this unit deals combat damage to an enemy unit:", attacking or defending; self.other is
  // that unit
  whenCombatDamageUnit?: Ability
  // An upgrade's: when the unit it is on would take combat damage, how much it takes instead
  // (Ink: "it takes that much damage plus 1 instead, then, defeat this upgrade"). self.attachedTo
  // is that unit.
  attachedCombatDamage?: (g: Game, self: Self, amount: number) => number
  // "When a Shield token on this unit is defeated:", by damage it prevented or otherwise
  whenShieldDefeated?: Ability
  // "If damage would be dealt to another friendly [Emperor] unit, you may defeat a Shield token
  // on this unit. If you do, prevent that damage.": whether it may for that unit
  sharesShield?: (g: Game, self: Self, unit: UnitState) => boolean
  // "If damage would be dealt to this unit, you may …. If you do, prevent that damage.": whether
  // it was prevented
  preventsDamage?: (g: Game, self: Self, amount: number) => boolean
  // A Fortification's "If attached base would be dealt N or more damage, prevent that damage. If
  // you do, defeat this upgrade and draw a card." (Alliance Shield Generator): N. Not indirect
  // damage, which can't be prevented.
  guardsBase?: number
  // "While attacking using [Ambush], this unit gets +N/+0." (Heroic Purrgil): N
  ambushPower?: number
  // An upgrade's: when the unit it is on becomes exhausted; when that unit is defeated; the On
  // Attack that unit gains ("Attached unit gains: "[On Attack:] …""), the unit's own when it attacks
  whenAttachedExhausted?: Ability
  attachedWhenDefeated?: Ability
  attachedOnAttack?: Ability
  // Attached unit gains: "When Attack Ends: …" (Bokken Saber): self is the attacker, attachedTo it
  attachedWhenAttackEnds?: Ability
  // "Damage dealt by friendly [{Underworld}] cards is unpreventable." (Gorian Shard's Corsair)
  underworldUnpreventable?: boolean
  // "When this unit attacks and defeats a unit:" (The Mandalorian, Cleaning Up Nevarro): other is
  // the unit defeated
  whenAttackDefeats?: Ability
  // "You assign all indirect damage you deal to opponents." (Devastator, Hunting the Rebellion)
  assignsIndirect?: boolean
  // "While attacking, you may have the defending unit deal combat damage before this unit." (The
  // Stranger, No Survivors): whether it does, for this attack (the defender's damage first, then
  // its own, with the power it has after, Grit's included)
  strikesSecond?: (g: Game, self: Self, defender: UnitState) => boolean
  // "This unit can't be defeated by enemy card abilities." (Rey, Skywalker), on the unit itself
  cantBeDefeatedByEnemyAbilities?: boolean
  // "During the action phase, this unit isn't defeated by having no remaining HP."
  survivesNoHp?: boolean
  // "Each unit loses all "When Defeated" abilities." (Razor Crest, Stay Off the Ice), while in play
  noWhenDefeated?: boolean
  // A unit's: "When you play an upgrade on this unit:" (Kylo Ren, I Know Your Story)
  whenUpgradePlayedOn?: Ability
  // "Attached unit gains: "[When this unit is attacked:] …"": the unit's, as it is attacked
  attachedWhenDefending?: Ability
  // What it gives a unit (every unit in play is asked, so a script says whom it gives to)
  gives?: (g: Game, self: Self, unit: UnitState) => Grant | undefined
  // Whether the additional costs of a card being played may be ignored
  ignoresAdditionalCost?: (g: Game, self: Self, card: CardDef) => boolean
  // A unit that can't attack some units; one that can't attack bases
  cantAttack?: (g: Game, self: Self, target: UnitState) => boolean
  // (or while: "While an opponent controls a ground unit, this unit can't attack bases.", General Hux)
  cantAttackBases?: boolean | ((g: Game, self: Self) => boolean)
  // "Enemy upgrades cannot be attached to friendly units." (Industrial Squee-G): upgrade cards an
  // opponent plays; a token upgrade on a unit is its controller's (1.9 g)
  blocksEnemyUpgrades?: boolean
  // An upgrade's: "Attached unit can't be defeated by enemy card abilities."
  cantBeDefeatedByEnemies?: boolean
  // Whether a friendly unit can't be defeated by an enemy card's ability (`from`)
  cantBeDefeatedBy?: (g: Game, self: Self, from: Self) => boolean
  // How much less a card its controller plays costs
  // from: where it is played from ('plot': from the resources using Plot); onto: the unit an
  // upgrade is played on
  costsLess?: (g: Game, self: Self, card: CardDef, from: PlayedFrom, onto?: UnitState) => number
  // Once a card costs less because of this one, as it is played ("The first upgrade you play on
  // another friendly unit each phase costs [1] less.")
  costedLess?: Ability
  // The card's own: how much less it costs to play onto a unit ("This upgrade costs [1] less
  // to play on an [{Octarian}] unit.")
  costsLessOnto?: (g: Game, p: PlayerId, unit: UnitState) => number
  // What the card takes off its own cost as it is played (Sealed Pass, with an Underworld unit)
  costsLessSelf?: (g: Game, p: PlayerId) => number
  // "If you would create a Spice token, you may create 2 Spice tokens instead.": whether it does
  moreSpice?: (g: Game, self: Self) => boolean
  // "Opponents play with their hands revealed."; "You may look at the top card of your deck at
  // any time."
  revealsHands?: boolean
  seesTopCard?: boolean
  // Playing it: from the discard pile, when it may be (an upgrade onto that unit); for a Spice
  // token instead of its cost, from the hand or discard pile; for 1 less for each Spice token
  // defeated, up to so many; put into play as a resource once its text resolves (an event)
  discardPlay?: (g: Game, self: Self, unit?: UnitState) => boolean
  spicePlay?: boolean
  spiceReduces?: number
  // "While playing this unit, you may defeat any number of ready resources you control. For each
  // resource defeated this way, this unit costs [3] less to play." (Greater Sarlacc): 3
  resourceDefeatSaves?: number
  // "Friendly units can attack bases while using [Ambush]." (Fett's Firespray)
  ambushBases?: boolean
  // "If an upgrade on your base would be defeated, you may defeat this unit instead." (Vice Admiral Rampart)
  savesBaseUpgrade?: boolean
  toResources?: boolean
  // A leader's "Draw N more cards in your starting hand."
  startingHand?: number
  // "Cards your opponents play cost [3] more." (Raddus, while exhausted): how much more this one
  taxesOpponents?: (g: Game, self: Self, card: CardDef) => number
  // "Draw 1 more card during the regroup phase." (Admiral Holdo)
  regroupDraws?: number
  // "While this unit is in your discard pile, ignore the aspect penalties on cards you play named
  // Darth Vader." (Anakin Skywalker): whether it does for this card
  waivesPenalty?: (card: CardDef) => boolean
  // "While attacking or defending, this unit deals combat damage after the other attacking or
  // defending unit." (Greedo)
  strikesLast?: boolean
  // A card in its owner's hand that takes the place of a friendly unit attacking a base, as it
  // would deal combat damage (Asajj Ventress, Death From Above): whether it may for this
  // attacker, and what it costs (aspect penalties added)
  replacesBaseAttacker?: { fits: (g: Game, p: PlayerId, attacker: UnitState) => boolean; cost: number }
  // When another friendly unit enters play (played, created, deployed, rescued); self.other is it
  whenFriendlyEnters?: Ability
  // When an enemy unit enters play (Trap Field's "a non-leader ground unit"); self.other is it
  whenEnemyEnters?: Ability
  // When an opponent draws 1 or more cards during the action phase (Crosshair); self.dealt how many
  whenOpponentDraws?: Ability
  // "When you draw 1 or more cards:" (Axe Woves), self.dealt how many
  whenYouDraw?: Ability
  // "When your base is dealt damage:" (Blade Three)
  whenYourBaseDamaged?: Ability
  // "When a friendly upgrade is defeated:" (Zeb Orrelios), each one, tokens too
  whenFriendlyUpgradeDefeated?: Ability
  // While in play: bases can't be healed (General Grievous, Scourge of Dathomir)
  basesCantHeal?: boolean
  // A friendly ability's damage to an enemy unit or base is 1 more (Ty Yorrick, Monster Hunter)
  abilityDamagePlus?: boolean
  // Damage to this unit is so much less (Numa, Still Fighting: "prevent 1 of that damage")
  reducesDamage?: number
  // When a friendly unit deals damage to an enemy base, in combat or by its ability; self.other
  // is that unit, self.dealt how much
  whenFriendlyDamagesBase?: Ability
  // "When you resource a card:" (Maz Kanata, It Calls to You): from the hand at the regroup
  // phase, or by a card's ability, from the hand or the deck
  whenYouResource?: Ability
  // An upgrade's "Attached unit can't ready." (Frozen in Carbonite)
  attachedCantReady?: boolean
  // "While a friendly unit is attacking, you may have it deal combat damage equal to its
  // remaining HP instead of its power." (Kylo Ren, Force Majeure, deployed)
  friendliesAttackWithHp?: boolean
  // An upgrade's: the unit it is on, "While defending, you may have this unit deal combat damage
  // equal to its remaining HP instead of its power." (Kylo Ren's Lightsaber)
  attachedDefendsWithHp?: boolean
}

export type CardScript = {
  name: string
  // A unique card's, which tells apart cards of the same name
  subtitle?: string
  text: string
  // A leader's unit side's
  backText?: string
  // A leader's leader side's, or the card's own
  front: Abilities
  // A leader's unit side's
  back?: Abilities
  // A pilot's Piloting box, as the card's (a pilot leader's on its unit side), and what it does
  // while the card is attached as an upgrade (its On Attack is the attached unit's: attachedOnAttack)
  pilotText?: string
  pilot?: Abilities
}

// --- Helpers for the scripts ---

const enemy = (g: Game, self: Self) => g.other(self.controller)
const bases = () => ['base0', 'base1']
const unitIds = (g: Game, test: Parameters<Game['units']>[0]) => g.units(test).map((u) => u.id)

// "Choose an enemy non-leader unit. Its controller may discard N cards from their hand. If they
// don't, …": the price the Bene Gesserit ask
function discardOr(g: Game, self: Self, count: number, otherwise: (unitId: string) => void, verb: string) {
  const target = g.chooseOne(
    self.controller,
    `${self.def.name}: choose an enemy non-leader unit`,
    unitIds(g, (u) => g.controller(u) !== self.controller && !g.isLeader(u)),
    { ai: 'harm', source: self.def.id },
  )
  if (!target) return
  const unit = g.unit(target)!
  const owner = g.controller(unit)
  const hand = g.player(owner).hand.length
  const cards = count === 1 ? 'a card' : `${count} cards`
  const save =
    hand >= count &&
    g.may(owner, `${self.def.name}: discard ${cards} to keep ${g.name(target)}, or let ${verb} it?`, {
      yes: `Discard ${cards}`,
      no: `Let ${verb} it`,
      // The AI pays when the unit is worth more than the cards
      ai: g.cost(unit) >= 2 * count,
      source: self.def.id,
    })
  if (save) g.discardChosen(owner, count)
  else otherwise(target)
}

// "Look at the top card of your deck. You may put it on the bottom of your deck or discard it."
// Baron Vladimir Harkonnen, Siridar-Baron: his other Harkonnen units, which may attack a unit
// even when exhausted, +2/+0 and Overwhelm
const henchmen = (g: Game, self: Self) =>
  friendlyIds(g, self, (u) => u.id !== self.id && g.hasTrait(u, 'Harkonnen') && g.canAttack(u.id, { exhausted: true, noBases: true }))
function henchmanAttack(g: Game, self: Self) {
  const pick = g.chooseOne(self.controller, 'Baron Vladimir Harkonnen: attack with another Harkonnen unit, even if it is exhausted (+2/+0, Overwhelm)', henchmen(g, self), {
    ai: 'help',
    source: self.def.id,
  })
  if (pick) g.attackWith(pick, { exhausted: true, noBases: true, power: 2, overwhelm: true })
}

// Glossu Rabban: the AI's strongest unit that can attack and survives 1 damage
const rabbanPick = (g: Game, self: Self) =>
  friendlyIds(g, self, (u) => g.canAttack(u.id) && g.hp(u) - u.damage > 1).sort((a, b) => g.power(g.unit(b)!) - g.power(g.unit(a)!))[0]

function scout(g: Game, self: Self) {
  const [top] = g.top(self.controller, 1)
  if (!top) return
  const where = g.option(
    self.controller,
    `${self.def.name}: the top card of your deck is ${g.def(top).name}`,
    ['Leave it on top', 'Put it on the bottom', 'Discard it'],
    { ai: g.def(top).cost >= 5 ? 1 : 0, source: self.def.id, card: top.def },
  )
  if (where === 1) g.toBottom(self.controller, top.id)
  if (where === 2) g.mill(self.controller, top.id)
}

// "Draw 2 cards, then put a card from your hand on the top or bottom of your deck or discard it."
function drawTwoPutOne(g: Game, self: Self) {
  g.draw(self.controller, 2)
  const hand = g.player(self.controller).hand.map((c) => c.id)
  const card = g.chooseOne(self.controller, `${self.def.name}: choose a card from your hand to put away`, hand, {
    ai: 'discard',
    source: self.def.id,
  })
  if (!card) return
  const where = g.option(self.controller, `${self.def.name}: put ${g.name(card)}…`, ['On top of your deck', 'On the bottom of your deck', 'In your discard pile'], {
    ai: 1,
    source: self.def.id,
  })
  if (where === 2) g.discard(self.controller, card)
  else g.putBack(self.controller, card, where === 0 ? 'top' : 'bottom')
}

// --- The DUNE cards scripted so far ---

const dune: CardScript[] = [
  {
    name: 'Reverend Mother Mohiam',
    subtitle: 'Pain or Death',
    text: '[Action [[1, Arrow]]:] Choose an enemy non-leader unit. Its controller may discard a card from their hand. If they don\'t, deal 2 damage to it.',
    backText:
      '[Sentinel]\n[On Attack:] Choose an enemy non-leader unit. Its controller may discard a card from their hand. If they don\'t, defeat it.',
    front: {
      actions: [
        {
          label: 'pain or a card',
          resources: 1,
          exhaust: true,
          can: (g, self) => g.units((u) => g.controller(u) !== self.controller && !g.isLeader(u)).length > 0,
          run: (g, self) => discardOr(g, self, 1, (id) => g.damage(id, 2, self), 'Mohiam damage'),
        },
      ],
    },
    back: {
      onAttack: (g, self) => discardOr(g, self, 1, (id) => g.defeat(id), 'Mohiam defeat'),
    },
  },
  {
    name: 'Glossu Rabban',
    subtitle: 'Governor of Arrakis',
    text: "[Action [[Arrow]]:] Choose a friendly unit. Deal 1 damage to it. Then, attack with it. It gets [+1/+0] for this attack. If it's a [{Harkonnen}] unit, it also gains [Overwhelm] for this attack.",
    backText:
      "[Overwhelm]\nWhen another friendly unit attacks: You may deal 1 damage to it. If you do, it gets [+1/+0] for this attack. If it's a [{Harkonnen}] unit, it also gains [Overwhelm] for this attack.",
    front: {
      actions: [
        {
          label: 'hurt a unit to attack with it',
          exhaust: true,
          // Only a unit that can then attack: one that can't would take the damage for nothing
          can: (g, self) => friendlyIds(g, self, (u) => g.canAttack(u.id)).length > 0,
          run: (g, self) => {
            const ready = friendlyIds(g, self, (u) => g.canAttack(u.id))
            const id = g.chooseOne(self.controller, 'Glossu Rabban: choose a friendly unit to deal 1 damage to, then attack with', ready, {
              ai: rabbanPick(g, self) ?? ready[0],
              source: self.def.id,
            })
            if (!id) return
            g.damage(id, 1, self)
            const unit = g.unit(id)
            if (!unit) return
            g.attackWith(id, { power: 1, overwhelm: g.hasTrait(unit, 'Harkonnen') })
          },
        },
      ],
    },
    back: {
      whenFriendlyAttacks: (g, self) => {
        const attacker = g.unit(self.other!)
        if (!attacker) return
        const left = g.hp(attacker) - attacker.damage
        const harkonnen = g.hasTrait(attacker, 'Harkonnen')
        if (
          !g.may(self.controller, `Glossu Rabban: deal 1 damage to ${g.name(attacker.id)} to give it +1/+0${harkonnen ? ' and Overwhelm' : ''} for this attack?`, {
            yes: 'Deal 1 damage',
            no: 'Skip',
            ai: left > 1,
            source: self.def.id,
          })
        )
          return
        g.damage(attacker.id, 1, self)
        if (!g.unit(attacker.id)) return
        g.buff(attacker.id, 1, 0, 'attack')
        if (harkonnen) g.grant(attacker.id, { overwhelm: true }, 'attack', self.def.id)
      },
    },
  },
  {
    name: 'Bene Gesserit Initiate',
    text: '[Restore 1]\n[When Played:] Each opponent discards a card from their hand.',
    front: {
      whenPlayed: (g, self) => {
        g.discardChosen(enemy(g, self), 1, `${self.def.name} makes you discard a card`, self.def.id)
      },
    },
  },
  {
    name: 'Test of Humanity',
    text: 'Choose an enemy non-leader unit. Its controller may discard 2 cards from their hand. If they don\'t, defeat that unit.',
    front: {
      play: (g, self) => discardOr(g, self, 2, (id) => g.defeat(id), 'the test defeat'),
    },
  },
  {
    name: 'Bene Gesserit Adept',
    text: '[When Played:] You may defeat an upgrade attached to an exhausted unit.',
    front: {
      whenPlayed: (g, self) => {
        const upgrades = g.upgrades().filter((u) => u.unit?.exhausted)
        const pick = g.chooseOne(
          self.controller,
          `${self.def.name}: you may defeat an upgrade on an exhausted unit`,
          upgrades.map((u) => u.id),
          { optional: true, ai: 'harm', source: self.def.id },
        )
        if (pick) g.defeatUpgrade(pick)
      },
    },
  },
  {
    name: 'Strike \'Thopter',
    text: '[When Played:] You may deal 1 damage to a ground unit.',
    front: {
      whenPlayed: (g, self) => {
        const pick = g.chooseOne(self.controller, `${self.def.name}: you may deal 1 damage to a ground unit`, unitIds(g, (u) => u.arena === 'ground'), {
          optional: true,
          ai: 'harm',
          source: self.def.id,
        })
        if (pick) g.damage(pick, 1, self)
      },
    },
  },
  {
    name: 'Paul Atreides',
    subtitle: 'Heir to House Atreides',
    // Changed 2026-11-12 (was: discard the top card; ping if it costs the same as the defender)
    text: '[On Attack:] Choose an enemy unit. Reveal the top card of your deck. If it has the same cost as that unit, deal 1 damage to that unit or to a base.',
    front: {
      onAttack: (g, self) => {
        const p = self.controller
        const [top] = g.top(p, 1)
        const enemies = unitIds(g, (u) => g.controller(u) === enemy(g, self))
        if (!top || !enemies.length) return
        // The AI picks the unit that matches only when it may look at its top card (Paul's
        // leader side); otherwise the dearest enemy unit
        const leader = g.player(p).leader
        const sees = !leader.deployed && abilitiesOf(g.def(leader), 'front').seesTopCard
        const match = sees && enemies.find((id) => g.cost(g.unit(id)!) === g.def(top).cost)
        const dearest = [...enemies].sort((a, b) => g.cost(g.unit(b)!) - g.cost(g.unit(a)!))[0]
        const chosen = g.chooseOne(p, 'Paul Atreides: choose an enemy unit, then the top card of your deck is revealed', enemies, {
          ai: match || dearest,
          source: self.def.id,
        })
        if (!chosen) return
        g.reveal(p, [top.id], self)
        if (g.def(top).cost !== g.cost(g.unit(chosen)!)) return
        const pick = g.chooseOne(p, 'Paul Atreides: deal 1 damage to that unit or to a base', [chosen, ...bases()], { ai: 'harm', source: self.def.id })
        if (pick) g.damage(pick, 1, self)
      },
    },
  },
  {
    name: 'Atreides Ducal Guard',
    text: "[When Played:] Give an Experience token to another friendly [{Atreides}] unit. If it's a [{Trooper}] unit, give an Experience token to this unit too.",
    front: {
      // Made 2026-11-24: Atreides's first common above 3 cost. The AI picks a Trooper first, for
      // the second token
      whenPlayed: (g, self) => {
        const ids = friendlyIds(g, self, (u) => u.id !== self.id && g.hasTrait(u, 'Atreides'))
        const trooper = ids.find((id) => g.hasTrait(g.unit(id)!, 'Trooper'))
        const pick = g.chooseOne(self.controller, 'Atreides Ducal Guard: give an Experience token to another friendly Atreides unit', ids, {
          ai: trooper ?? 'help',
          source: self.def.id,
        })
        if (!pick) return
        const unit = g.unit(pick)
        g.giveToken(pick, 'Experience')
        if (unit && g.hasTrait(unit, 'Trooper') && g.unit(self.id)) g.giveToken(self.id, 'Experience')
      },
    },
  },
  {
    name: 'Caladan Escort Frigate',
    text: '[When Played/On Attack:] Give an Experience token to another friendly unit.',
    front: {
      // Made 2026-11-24: a 5+ cost uncommon for Command Heroism
      whenPlayed: (g, self) => experienceTo(g, self, friendlyIds(g, self, (u) => u.id !== self.id), 'Caladan Escort Frigate: give an Experience token to another friendly unit'),
      onAttack: (g, self) => experienceTo(g, self, friendlyIds(g, self, (u) => u.id !== self.id), 'Caladan Escort Frigate: give an Experience token to another friendly unit'),
    },
  },
  {
    name: 'Sietch Tabr Elder',
    text: '[Sentinel]\n[When Played:] Heal 3 damage from your base.\n[When you heal damage from your base:] Create a [{Fremen}] token. Use this ability only once each round.',
    front: {
      // Made 2026-11-24: a 5+ cost uncommon for Vigilance Heroism. Restore, Kynes's Dream and
      // Pardot Kynes heal the base too
      whenPlayed: (g, self) => g.heal(`base${self.controller}`, 3, self),
      whenBaseHealed: (g, self) => {
        if (g.used(self)) return
        g.use(self)
        g.createToken(self.controller, 'Fremen')
      },
    },
  },
  {
    name: "Smuggler's Spice Barge",
    text: '[When Played/On Attack:] Create a Spice token.\n[Smuggle] [[6 Cunning]]',
    front: {
      // Made 2026-11-24: a 5+ cost uncommon for Cunning, Spice for the smugglers' spenders
      whenPlayed: (g, self) => g.createSpice(self.controller),
      onAttack: (g, self) => g.createSpice(self.controller),
    },
  },
  {
    name: 'Turned Asset',
    text: '[When Played:] You may defeat a friendly [{Spy}] unit. If you do, take control of an enemy non-leader unit that costs [#3] or less.',
    front: {
      // Made 2026-11-24: a 5+ cost uncommon for Cunning Villainy, something new for Spies. It may
      // defeat itself; the AI gives up a Spy token, or a Spy that costs less than what it takes
      whenPlayed: (g, self) => {
        const p = self.controller
        const foe = p === 0 ? 1 : 0
        const worth = (u: UnitState) => g.def(u).cost * 10 + g.power(u) + g.hp(u) - u.damage
        const targets = g.units((u) => g.controller(u) === foe && !g.isLeader(u) && g.def(u).cost <= 3).sort((a, b) => worth(b) - worth(a))
        if (!targets.length) return
        const spies = friendlyIds(g, self, (u) => g.hasTrait(u, 'Spy'))
        const best = targets[0]
        const cheap = spies
          .map((id) => g.unit(id)!)
          .filter((u) => g.def(u).token || g.def(u).cost < g.def(best).cost)
          .sort((a, b) => Number(!!g.def(b).token) - Number(!!g.def(a).token) || g.def(a).cost - g.def(b).cost)[0]
        const spy = g.chooseOne(p, 'Turned Asset: you may defeat a friendly Spy unit to take control of an enemy unit that costs 3 or less', spies, {
          optional: true,
          ai: cheap?.id ?? 'none',
          source: self.def.id,
        })
        if (!spy) return
        g.defeat(spy)
        const left = targets.filter((u) => g.unit(u.id)).map((u) => u.id)
        const pick = g.chooseOne(p, 'Turned Asset: take control of an enemy non-leader unit that costs 3 or less', left, { ai: left[0], source: self.def.id })
        if (pick) g.takeControl(pick, p)
      },
    },
  },
  {
    name: 'Atreides Swordsman',
    text: '[On Attack:] Defeat all upgrades on the defending unit.',
    front: {
      onAttack: (g, self) => {
        const target = self.attack!.target
        const defender = target === 'base' ? undefined : g.unit(target)
        for (const upgrade of defender?.upgrades ?? []) g.defeatUpgrade(upgrade.id)
      },
    },
  },
  {
    name: 'Thufir Hawat',
    subtitle: 'Master of Assassins',
    text: '[When Played:] Draw 2 cards, then put a card from your hand on the top or bottom of your deck or discard it.\n[On Attack:] Look at an opponent\'s hand. You may discard an event from it.',
    front: {
      whenPlayed: drawTwoPutOne,
      onAttack: (g, self) => {
        const foe = enemy(g, self)
        const hand = g.player(foe).hand
        const events = hand.filter((c) => g.def(c).type === 'event').map((c) => c.id)
        g.log(`${self.def.name} looks at ${g.player(foe).name}'s hand`, self.controller)
        // Every card is shown; only an event can be chosen
        const pick = g.chooseOne(
          self.controller,
          events.length ? `${self.def.name}: you may discard an event from their hand` : `${self.def.name}: their hand has no event`,
          events,
          { optional: true, ai: 'harm', source: self.def.id },
        )
        if (pick) g.discard(foe, pick)
      },
    },
  },
  {
    name: 'Imperial Quartermaster',
    text: '[When Played:] You may pay [2]. If you do, defeat an upgrade.',
    front: {
      whenPlayed: (g, self) => {
        const upgrades = g.upgrades()
        if (!upgrades.length || !g.canPay(self.controller, 2)) return
        const enemies = upgrades.some((u) => u.controller !== self.controller)
        if (!g.may(self.controller, `${self.def.name}: pay 2 to defeat an upgrade?`, { yes: 'Pay 2', no: 'Skip', ai: enemies, source: self.def.id }))
          return
        g.pay(self.controller, 2)
        const pick = g.chooseOne(self.controller, `${self.def.name}: choose an upgrade to defeat`, upgrades.map((u) => u.id), {
          ai: 'harm',
          source: self.def.id,
        })
        if (pick) g.defeatUpgrade(pick)
      },
    },
  },
  {
    name: 'Harkonnen Troops',
    text: 'A deck can have up to 15 copies of this card.\n[When Defeated:] Deal 1 damage to a unit or base.',
    front: {
      whenDefeated: (g, self) => {
        const pick = g.chooseOne(self.controller, `${self.def.name}: deal 1 damage to a unit or base`, [...unitIds(g, () => true), ...bases()], {
          ai: 'harm',
          source: self.def.id,
        })
        if (pick) g.damage(pick, 1, self)
      },
    },
  },
  {
    name: 'Harkonnen Flamer',
    text: '[When Defeated:] Deal 1 damage to each enemy ground unit.',
    front: {
      whenDefeated: (g, self) => {
        g.together(() => {
          for (const id of unitIds(g, (u) => u.arena === 'ground' && g.controller(u) !== self.controller)) g.damage(id, 1, self)
        })
      },
    },
  },
  {
    name: 'Old Artillery',
    text: '[When Played/On Attack:] Defeat a non-unique upgrade.',
    front: {
      whenPlayed: (g, self) => defeatNonUniqueUpgrade(g, self),
      onAttack: (g, self) => defeatNonUniqueUpgrade(g, self),
    },
  },
  {
    name: 'Shishakli',
    subtitle: 'Sietch Raider',
    text: 'Whenever you play a [{Trick}] event, ready this unit.',
    front: {
      triggersIf: { whenYouPlay: (g, self) => isTrickEvent(self.otherDef) && !!g.unit(self.id)?.exhausted },
      whenYouPlay: (g, self) => {
        if (isTrickEvent(self.otherDef) && g.unit(self.id)?.exhausted) g.ready(self.id)
      },
    },
  },
  {
    name: 'Sietch Sayyadina',
    text: '[Restore 1]\n[When Played:] Draw a card. Then, discard a card from your hand.',
    front: {
      whenPlayed: (g, self) => {
        g.draw(self.controller, 1)
        g.discardChosen(self.controller, 1, `${self.def.name}: discard a card from your hand`, self.def.id)
      },
    },
  },
  {
    name: 'Scouting \'Thopter',
    text: '[RAID 1]\n[When Played/On Attack:] Look at the top card of your deck. You may put it on the bottom of your deck or discard it.',
    front: { whenPlayed: scout, onAttack: scout },
  },
  {
    name: 'Kanly',
    text: 'Deal 2 damage to a unit. Then, you may defeat a friendly non-leader unit. If you do, deal damage equal to its power to the same unit.',
    front: {
      play: (g, self) => {
        const target = g.chooseOne(self.controller, 'Kanly: deal 2 damage to a unit', unitIds(g, () => true), { ai: 'harm', source: self.def.id })
        if (!target) return
        const name = g.name(target)
        g.damage(target, 2, self)
        // A unit may be defeated even once the target is gone (for its When Defeated ability, say):
        // only the damage needs the target still in play
        const friends = unitIds(g, (u) => g.controller(u) === self.controller && !g.isLeader(u))
        const there = !!g.unit(target)
        const sacrifice = g.chooseOne(
          self.controller,
          there ? `Kanly: you may defeat a friendly non-leader unit to deal its power to ${name}` : `Kanly: ${name} is defeated; you may still defeat a friendly non-leader unit`,
          friends,
          {
            optional: true,
            // The AI keeps its units (unless trying its answers shows one is worth giving up)
            ai: 'none',
            source: self.def.id,
          },
        )
        if (!sacrifice) return
        const power = g.power(g.unit(sacrifice)!)
        g.defeat(sacrifice)
        if (g.unit(target)) g.damage(target, power, self)
      },
    },
  },
  {
    name: 'Sabotage',
    text: 'Choose one:\n• Defeat an upgrade.\n• Deal 2 damage to a base.',
    front: {
      play: (g, self) => {
        const upgrades = g.upgrades()
        const enemyUpgrade = upgrades.some((u) => u.controller !== self.controller)
        const choice = g.option(self.controller, 'Sabotage: choose one', ['Defeat an upgrade', 'Deal 2 damage to a base'], {
          ai: enemyUpgrade ? 0 : 1,
          source: self.def.id,
        })
        if (choice === 0) {
          const pick = g.chooseOne(self.controller, 'Sabotage: choose an upgrade to defeat', upgrades.map((u) => u.id), { ai: 'harm', source: self.def.id })
          if (pick) g.defeatUpgrade(pick)
        } else {
          const pick = g.chooseOne(self.controller, 'Sabotage: choose a base', bases(), { ai: 'harm', source: self.def.id })
          if (pick) g.damage(pick, 2, self)
        }
      },
    },
  },

  // --- Tokens, and cards that make them ---
  {
    name: 'Spice',
    text: '[Action:] Defeat this token. Look at the top 3 cards of your deck. Draw 1 of them. Put each of the others on the top or bottom of your deck in any order, or discard it.',
    front: {
      actions: [
        {
          label: 'draw 1 of your top 3 cards',
          run: (g, self) => {
            const p = self.controller
            if (!g.defeatSpice(p, self.id)) return
            const top = g.top(p, 3)
            const drawn = g.chooseOne(p, 'Spice: draw 1 of the top 3 cards of your deck', top.map((c) => c.id), {
              ai: 'best',
              source: self.def.id,
            })
            if (drawn) g.drawCard(p, drawn)
            // One after the other: a card put on top goes over those put there before it
            for (const card of top.filter((c) => c.id !== drawn)) {
              const where = g.option(p, `Spice: put ${g.def(card).name}…`, ['On top of your deck', 'On the bottom of your deck', 'In your discard pile'], {
                // The AI keeps what it can soon pay for
                ai: g.def(card).cost > g.player(p).resources.length + 2 ? 1 : 0,
                source: self.def.id,
                card: card.def,
              })
              if (where === 0) g.toTop(p, card.id)
              else if (where === 1) g.toBottom(p, card.id)
              else g.mill(p, card.id)
            }
          },
        },
      ],
    },
  },
  {
    name: 'Spice Runner',
    text: '[When Defeated:] Create a Spice token.',
    front: { whenDefeated: (g, self) => g.createSpice(self.controller) },
  },
  {
    name: 'Sietch Water Guardian',
    text: '[Sentinel]\n[When Defeated:] Create a Spice token.',
    front: { whenDefeated: (g, self) => g.createSpice(self.controller) },
  },
  {
    name: 'Spice Smuggler',
    text: '[When Played:] Create a Spice token.\n[Smuggle] [[3 Cunning]]\n[When played using Smuggle:] Create a Spice token.',
    front: { whenPlayed: (g, self) => g.createSpice(self.controller, self.smuggled ? 2 : 1) },
  },
  {
    name: "Smuggler's 'Thopter",
    text: "[When Played:] Create a Spice token. If you control a [{Spacing Guild}] unit, draw a card.\n[Smuggle] [[4 Cunning]]\n[When played using Smuggle:] Create a Spice token.",
    front: {
      whenPlayed: (g, self) => {
        g.createSpice(self.controller)
        if (g.units((u) => g.controller(u) === self.controller && g.hasTrait(u, 'Spacing Guild')).length) g.draw(self.controller, 1)
        if (self.smuggled) g.createSpice(self.controller)
      },
    },
  },
  {
    name: 'Smuggled Spice',
    text: 'Create a Spice token.\n[Smuggle] [[2 Cunning]]\n[When played using Smuggle:] Create another Spice token.',
    front: { play: (g, self) => g.createSpice(self.controller, self.smuggled ? 2 : 1) },
  },
  {
    name: "Tuek's Go-Between",
    text: '[When Played:] You may play a [{Trick}] event from your discard pile. It costs [2] less.\n[Smuggle] [[4 Cunning]]',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const tricks = g
          .player(p)
          .discard.filter((c) => g.def(c).type === 'event' && g.hasTrait(c, 'Trick') && g.canPlay(p, c.id, { discount: 2 }))
          .map((c) => c.id)
        const pick = g.chooseOne(p, "Tuek's Go-Between: you may play a Trick event from your discard pile, for 2 less", tricks, {
          optional: true,
          ai: 'best',
          source: self.def.id,
        })
        if (pick) g.playCard(p, pick, { discount: 2 })
      },
    },
  },
  {
    name: "Smuggler's Harvester",
    text: '[Hidden]\n[When Played/On Attack:] If you control an [{Arrakis}] base, create a Spice token.',
    front: { whenPlayed: arrakisSpice, onAttack: arrakisSpice },
  },
  {
    name: 'Harkonnen Harvester',
    text: '[When Played/On Attack:] If you control an [{Arrakis}] base, create a Spice token, then you may deal 2 damage to a friendly unit. If you do, create another Spice token.',
    front: { whenPlayed: harkonnenHarvest, onAttack: harkonnenHarvest },
  },
  {
    name: 'Pardot Kynes',
    subtitle: 'First Planetologist',
    text: '[When Played:] Create a Spice token.\n[When the regroup phase starts:] If you control 3 or more Spice tokens, heal 3 damage from your base.',
    front: {
      whenPlayed: (g, self) => g.createSpice(self.controller),
      regroupStart: (g, self) => {
        if (g.spice(self.controller) >= 3) g.heal(`base${self.controller}`, 3, self)
      },
    },
  },
  {
    name: 'Liet Kynes',
    subtitle: 'Imperial Planetologist',
    text: '[When Played/On Attack:] You may defeat a friendly Spice token. If you do, heal 3 damage from your base.\n[When Defeated:] Create 2 Spice tokens.',
    front: {
      whenPlayed: kynesHeal,
      onAttack: kynesHeal,
      whenDefeated: (g, self) => g.createSpice(self.controller, 2),
    },
  },
  {
    name: 'CHOAM Spice Broker',
    text: '[When Played:] Create a Spice token. Then, you may pay [3]. If you do, create another Spice token.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        g.createSpice(p)
        if (!g.canPay(p, 3)) return
        // The AI pays with resources to spare
        if (g.may(p, 'CHOAM Spice Broker: pay 3 resources to create another Spice token?', { yes: 'Pay 3', no: 'Skip', ai: g.canPay(p, 5), source: self.def.id }) && g.pay(p, 3))
          g.createSpice(p)
      },
    },
  },
  {
    name: 'Desert Power',
    text: 'Create 3 Fremen tokens and ready them.',
    front: {
      play: (g, self) => {
        for (let i = 0; i < 3; i++) g.createToken(self.controller, 'Fremen', { ready: true })
      },
    },
  },
  {
    name: 'Fedaykin Death Commando',
    text: '[When Played:] Give an Experience token to this unit for each other friendly [{Fremen}] unit.\n[When Defeated:] Create a Fremen token.',
    front: {
      whenPlayed: (g, self) => {
        const fremen = g.units((u) => g.controller(u) === self.controller && u.id !== self.id && g.hasTrait(u, 'Fremen'))
        if (fremen.length) g.giveToken(self.id, 'Experience', fremen.length)
      },
      whenDefeated: (g, self) => {
        g.createToken(self.controller, 'Fremen')
      },
    },
  },
  {
    name: 'Fremen Sandwalker',
    text: 'While you control an [{Arrakis}] base, this unit gains [Hidden].\n[On Attack:] You may exhaust an enemy ground unit that costs [#3] or less.',
    front: {
      onAttack: (g, self) => {
        const targets = unitIds(g, (u) => g.controller(u) !== self.controller && u.arena === 'ground' && !u.exhausted && g.cost(u) <= 3)
        const pick = g.chooseOne(self.controller, 'Fremen Sandwalker: you may exhaust an enemy ground unit that costs 3 or less', targets, {
          optional: true,
          ai: 'harm',
          source: self.def.id,
        })
        if (pick) g.exhaust(pick)
      },
    },
  },
  {
    name: 'Fremen Rocket Squad',
    text: 'While you control an [{Arrakis}] base, this unit gains [Hidden].\n[On Attack:] You may deal 2 damage to a space unit.',
    front: {
      onAttack: (g, self) => {
        const pick = g.chooseOne(self.controller, 'Fremen Rocket Squad: you may deal 2 damage to a space unit', unitIds(g, (u) => u.arena === 'space'), {
          optional: true,
          ai: 'harm',
          source: self.def.id,
        })
        if (pick) g.damage(pick, 2, self)
      },
    },
  },
  {
    name: "Captured 'Thopter",
    text: '[On Attack:] Deal 1 damage to a ground unit.',
    front: {
      onAttack: (g, self) => {
        const pick = g.chooseOne(self.controller, "Captured 'Thopter: deal 1 damage to a ground unit", unitIds(g, (u) => u.arena === 'ground'), {
          ai: 'harm',
          source: self.def.id,
        })
        if (pick) g.damage(pick, 1, self)
      },
    },
  },
  {
    name: 'Sietch Smuggler Contact',
    text: '[When Played:] If you control another [{Underworld}] unit, create a Spice token. If you control another [{Fremen}] unit, create a Fremen token.\n[Smuggle] [[5 Cunning Heroism]]',
    front: {
      whenPlayed: (g, self) => {
        const other = (trait: string) => friendlyIds(g, self, (u) => u.id !== self.id && g.hasTrait(u, trait)).length > 0
        if (other('Underworld')) g.createSpice(self.controller)
        if (other('Fremen')) g.createToken(self.controller, 'Fremen')
      },
    },
  },
  {
    name: 'Fedaykin Night Raiders',
    text: "While you control an [{Arrakis}] base, this unit gains [Hidden].\n[When Played:] If you control another [{Fremen}] unit, return an enemy non-leader unit that costs [#3] or less to its owner's hand.",
    front: {
      whenPlayed: (g, self) => {
        if (!friendlyIds(g, self, (u) => u.id !== self.id && g.hasTrait(u, 'Fremen')).length) return
        const targets = unitIds(g, (u) => g.controller(u) !== self.controller && !g.isLeader(u) && g.cost(u) <= 3)
        const pick = g.chooseOne(self.controller, "Fedaykin Night Raiders: return an enemy non-leader unit that costs 3 or less to its owner's hand", targets, {
          ai: 'harm',
          source: self.def.id,
        })
        if (pick) g.returnToHand(pick)
      },
    },
  },
  {
    name: 'Korba',
    subtitle: 'Fedaykin Commander',
    text: '[When Played/On Attack:] Give an Experience token to each of up to 2 other friendly [{Fremen}] units.',
    front: {
      whenPlayed: (g, self) => upToTwoExperience(g, self, 'Fremen'),
      onAttack: (g, self) => upToTwoExperience(g, self, 'Fremen'),
    },
  },
  {
    name: 'Missionaria Sister',
    text: '[When Played:] If you control an [{Arrakis}] base, create a Fremen token.',
    front: {
      whenPlayed: (g, self) => {
        if (g.controlsArrakis(self.controller)) g.createToken(self.controller, 'Fremen')
      },
    },
  },
  {
    name: 'Stilgar',
    subtitle: 'Naib of Sietch Tabr',
    // Was "[Action [[1, Arrow]]:] Create a Fremen token." (62% against the Featured Decks in AI
    // games, 2026-11-12; with this one about 8 points less)
    text: '[Action [[1, Arrow]]:] If you played a [{Fremen}] unit this phase, create a Fremen token.',
    backText: 'While you control an [{Arrakis}] base, this unit gains [Hidden].\n[On Attack:] Create a Fremen token.',
    front: {
      actions: [
        {
          label: 'create a Fremen token',
          resources: 1,
          exhaust: true,
          // A Fremen unit played this phase: one that entered play this phase and is still there,
          // not a token (a unit played and already defeated is missed)
          can: (g, self) =>
            friendlyIds(g, self, (u) => !g.isLeader(u) && !g.def(u).token && g.hasTrait(u, 'Fremen') && u.entered === g.state.phaseCount).length > 0,
          run: (g, self) => {
            g.createToken(self.controller, 'Fremen')
          },
        },
      ],
    },
    back: {
      onAttack: (g, self) => {
        g.createToken(self.controller, 'Fremen')
      },
    },
  },
  {
    name: 'Atreides Shield Trooper',
    text: '[When Played:] If you control an [{Arrakis}] base, give an Experience token to this unit. Otherwise, give a Shield token to this unit.',
    front: {
      whenPlayed: (g, self) => g.giveToken(self.id, g.controlsArrakis(self.controller) ? 'Experience' : 'Shield'),
    },
  },
  // --- Payoffs off Arrakis ---
  {
    name: 'Kaitain Honor Guard',
    text: "[Sentinel]\n[When Played:] If you don't control an [{Arrakis}] base, give a Shield token to this unit.",
    front: { whenPlayed: offArrakisShield },
  },
  {
    name: 'Ginaz Shield Duelist',
    text: "[Ambush]\n[When Played:] If you don't control an [{Arrakis}] base, give a Shield token to this unit.",
    front: { whenPlayed: offArrakisShield },
  },
  {
    name: 'Great House Frigate',
    text: "[When Played:] If you don't control an [{Arrakis}] base, give a Shield token to each of up to 2 other friendly units.",
    front: {
      whenPlayed: (g, self) => {
        if (g.controlsArrakis(self.controller)) return
        const others = friendlyIds(g, self, (u) => u.id !== self.id)
        const picks = g.choose(self.controller, 'Great House Frigate: give a Shield token to each of up to 2 other friendly units', others, {
          min: 0,
          max: 2,
          ai: 'help',
          source: self.def.id,
        })
        for (const id of picks) g.giveToken(id, 'Shield')
      },
    },
  },
  {
    name: 'Bene Gesserit Proctor',
    text: "[When Played:] Give a Shield token to a friendly [{Bene Gesserit}] unit. If you don't control an [{Arrakis}] base, give a Shield token to each friendly [{Bene Gesserit}] unit instead.",
    front: {
      whenPlayed: (g, self) => {
        const sisters = friendlyIds(g, self, (u) => g.hasTrait(u, 'Bene Gesserit'))
        if (!g.controlsArrakis(self.controller)) {
          for (const id of sisters) g.giveToken(id, 'Shield')
          return
        }
        const pick = g.chooseOne(self.controller, 'Bene Gesserit Proctor: give a Shield token to a friendly Bene Gesserit unit', sisters, { ai: 'help', source: self.def.id })
        if (pick) g.giveToken(pick, 'Shield')
      },
    },
  },
  // --- Irulan's Emperor units and shield cards ---
  {
    name: 'Kaitain Cadet',
    text: 'While this unit has a Shield token, it gets [+2/+0].',
    front: {
      gives: (g, self, unit) => (unit.id === self.id && g.tokens(self.id, 'Shield') ? { power: 2 } : undefined),
    },
  },
  {
    name: 'Kaitain Shield Bearer',
    text: '[When Played:] Give a Shield token to a friendly [{Emperor}] unit.',
    front: {
      whenPlayed: (g, self) => {
        const emperor = friendlyIds(g, self, (u) => g.hasTrait(u, 'Emperor'))
        // The AI shields an Emperor unit without one, the dearest first, else this one
        const bare = g
          .units((u) => emperor.includes(u.id) && !g.tokens(u.id, 'Shield'))
          .sort((a, b) => g.cost(b) - g.cost(a))[0]
        const pick = g.chooseOne(self.controller, 'Kaitain Shield Bearer: give a Shield token to a friendly Emperor unit', emperor, {
          ai: bare?.id ?? self.id,
          source: self.def.id,
        })
        if (pick) g.giveToken(pick, 'Shield')
      },
    },
  },
  {
    name: 'Imperial Bladesman',
    text: '[When a Shield token on this unit is defeated:] Deal 2 damage to an enemy ground unit.',
    front: {
      whenShieldDefeated: (g, self) => {
        const targets = unitIds(g, (u) => g.controller(u) === enemy(g, self) && u.arena === 'ground')
        const pick = g.chooseOne(self.controller, 'Imperial Bladesman: deal 2 damage to an enemy ground unit', targets, { ai: 'harm', source: self.def.id })
        if (pick) g.damage(pick, 2, self)
      },
    },
  },
  {
    name: 'Captain of the Palace Guard',
    text: '[Sentinel]\n[Shielded]\n[When Played:] You may defeat Shield tokens on friendly units. For each Shield token defeated this way, deal 2 damage to an enemy ground unit.',
    front: {
      whenPlayed: (g, self) => {
        const shields = () => g.upgrades().filter((u) => u.controller === self.controller && u.unit && g.def(u).token && g.def(u).name === 'Shield')
        const enemies = () => unitIds(g, (u) => g.controller(u) === enemy(g, self) && u.arena === 'ground')
        // One at a time, as many as there are. The AI spends its own Shield first, and no more than 2
        for (let i = 0; enemies().length && shields().length; i++) {
          const list = shields()
          const own = list.find((u) => u.unit!.id === self.id) ?? list[0]
          const pick = g.chooseOne(self.controller, `Captain of the Palace Guard: you may defeat a Shield token on a friendly unit to deal 2 damage to an enemy ground unit`, list.map((u) => u.id), {
            optional: true,
            ai: (i < 2 && own?.id) || 'none',
            source: self.def.id,
          })
          if (!pick) return
          g.defeatUpgrade(pick)
          const target = g.chooseOne(self.controller, 'Captain of the Palace Guard: deal 2 damage to an enemy ground unit', enemies(), { ai: 'harm', source: self.def.id })
          if (target) g.damage(target, 2, self)
        }
      },
    },
  },
  {
    name: 'Imperial Escort Shuttle',
    text: '[Shielded]\nIf damage would be dealt to another friendly [{Emperor}] unit, you may defeat a Shield token on this unit. If you do, prevent that damage.',
    front: {
      sharesShield: (g, self, unit) => unit.id !== self.id && g.hasTrait(unit, 'Emperor'),
    },
  },
  {
    name: 'Wensicia Corrino',
    subtitle: 'Schemer of the Throne',
    text: '[PLOT]\n[When Played:] Deal damage to an enemy unit equal to the number of upgrades on friendly units.',
    front: {
      whenPlayed: (g, self) => {
        const count = g.upgrades().filter((u) => u.controller === self.controller && u.unit).length
        if (!count) return
        const targets = unitIds(g, (u) => g.controller(u) === enemy(g, self))
        const pick = g.chooseOne(self.controller, `Wensicia Corrino: deal ${count} damage to an enemy unit`, targets, { ai: 'harm', source: self.def.id })
        if (pick) g.damage(pick, count, self)
      },
    },
  },
  {
    name: 'Holtzman Barrier',
    text: "Give a Shield token to a friendly unit. If you don't control an [{Arrakis}] base, give a Shield token to another friendly unit.",
    front: {
      play: (g, self) => {
        const first = g.chooseOne(self.controller, 'Holtzman Barrier: give a Shield token to a friendly unit', friendlyIds(g, self), { ai: 'help', source: self.def.id })
        if (!first) return
        g.giveToken(first, 'Shield')
        if (g.controlsArrakis(self.controller)) return
        const others = friendlyIds(g, self, (u) => u.id !== first)
        const second = g.chooseOne(self.controller, 'Holtzman Barrier: give a Shield token to another friendly unit', others, { ai: 'help', source: self.def.id })
        if (second) g.giveToken(second, 'Shield')
      },
    },
  },
  {
    name: 'Ginaz Training',
    text: 'Attach to a friendly unit.\n[When Played:] Give a Shield token to attached unit.',
    front: {
      whenPlayed: (g, self) => {
        if (self.other && g.unit(self.other)) g.giveToken(self.other, 'Shield')
      },
    },
  },
  {
    name: 'Harkonnen Sleeper Agent',
    // Was Harkonnen Spice Hoarder, a Spice token off Arrakis only (2026-11-18)
    // Then a Spy token on attack too, on Arrakis: too much for a 2-cost 1/3 (user, 2026-11-18)
    text: "[When Played:] If you control an [{Arrakis}] base, create a Spy token.\n[When Played/On Attack:] If you don't control an [{Arrakis}] base, create a Spice token.",
    front: {
      whenPlayed: (g, self) => {
        if (g.controlsArrakis(self.controller)) g.createToken(self.controller, 'Spy')
        else g.createSpice(self.controller)
      },
      onAttack: (g, self) => {
        if (!g.controlsArrakis(self.controller)) g.createSpice(self.controller)
      },
    },
  },
  {
    name: 'Sardaukar Levenbrech',
    text: 'As an additional cost to play this unit, defeat a friendly Spice token.\n[When Played:] You may defeat a non-unique upgrade.',
    front: {
      whenPlayed: (g, self) => {
        const upgrades = g.upgrades().filter((u) => !g.def(u).unique)
        // The AI defeats an enemy's upgrade, never its own
        const enemy = upgrades.find((u) => u.controller !== self.controller)
        const pick = g.chooseOne(self.controller, 'Sardaukar Levenbrech: you may defeat a non-unique upgrade', upgrades.map((u) => u.id), {
          optional: true,
          ai: enemy?.id ?? 'none',
          source: self.def.id,
        })
        if (pick) g.defeatUpgrade(pick)
      },
    },
  },
  {
    name: 'Captain Aramsham',
    subtitle: 'Sardaukar Hunter',
    text: 'As an additional cost to play this unit, defeat a friendly Spice token.\nEnemy units lose [Hidden] and [Ambush].\n[When Played:] Give an Experience token to each of up to 2 other friendly [{Sardaukar}] units.',
    front: {
      gives: (g, self, unit) => (g.controller(unit) !== self.controller ? { loses: ['hidden', 'ambush'] } : undefined),
      whenPlayed: (g, self) => upToTwoExperience(g, self, 'Sardaukar'),
    },
  },
  {
    name: 'Sardaukar Executioner',
    text: 'As an additional cost to play this unit, defeat a friendly Spice token.\n[On Attack:] If the defender is a damaged non-leader unit, defeat it.',
    front: {
      onAttack: (g, self) => {
        const defender = self.attack?.target === 'base' ? undefined : g.unit(self.attack!.target)
        if (defender?.damage && !g.isLeader(defender)) g.defeat(defender.id, self)
      },
    },
  },
  {
    name: 'Sardaukar Caid',
    text: 'As an additional cost to play this unit, defeat a friendly Spice token.\n[When Played:] You may defeat a unit that costs [#3] or less.',
    front: {
      whenPlayed: (g, self) => {
        const targets = unitIds(g, (u) => g.cost(u) <= 3)
        const pick = g.chooseOne(self.controller, 'Sardaukar Caid: you may defeat a unit that costs 3 or less', targets, {
          optional: true,
          ai: 'harm',
          source: self.def.id,
        })
        if (pick) g.defeat(pick, self)
      },
    },
  },
  {
    name: 'Sardaukar Burseg',
    text: '[Sentinel]\nAs an additional cost to play this unit, defeat a friendly Spice token.\nOther friendly [{Sardaukar}] units get [+1/+1].',
    front: {
      gives: (g, self, unit) =>
        unit.id !== self.id && g.controller(unit) === self.controller && g.hasTrait(unit, 'Sardaukar') ? { power: 1, hp: 1 } : undefined,
    },
  },
  {
    name: 'False Colors',
    text: '[PLOT]\nPlay a [{Sardaukar}] unit from your hand. It costs [#2] less, ignores its additional costs, and gains [Ambush] and the [{Harkonnen}] trait for this phase.',
    front: {
      play: (g, self) => {
        const p = self.controller
        const options = { discount: 2, ignoreAdditional: true }
        const ids = g
          .player(p)
          .hand.filter((c) => g.def(c).type === 'unit' && g.hasTrait(c, 'Sardaukar') && g.canPlay(p, c.id, options))
          .map((c) => c.id)
        const pick = g.chooseOne(p, 'False Colors: play a Sardaukar unit from your hand', ids, { ai: 'best', source: self.def.id })
        if (!pick) return
        // Granted before it enters play, so that its Ambush happens as it does
        g.grant(pick, { ambush: true }, 'phase', undefined, ['Harkonnen'])
        if (!g.playCard(p, pick, options)) g.state.effects = g.state.effects.filter((e) => e.unit !== pick)
      },
    },
  },
  {
    name: "The Emperor's Terror",
    text: 'Ready each friendly [{Sardaukar}] unit. They get [+2/+0] and [Overwhelm] for this phase.',
    front: {
      play: (g, self) => {
        for (const id of unitIds(g, (u) => g.controller(u) === self.controller && g.hasTrait(u, 'Sardaukar'))) {
          g.ready(id)
          g.buff(id, 2, 0, 'phase')
          g.grant(id, { overwhelm: true }, 'phase')
        }
      },
    },
  },
  {
    name: 'Sardaukar Bashar',
    text: "As an additional cost to play this unit, defeat a friendly Spice token.\n[When Played:] Give an Experience token to another friendly [{Trooper}] unit. If it's a [{Sardaukar}] unit, ready it.",
    front: {
      whenPlayed: (g, self) => {
        const troopers = unitIds(g, (u) => g.controller(u) === self.controller && u.id !== self.id && g.hasTrait(u, 'Trooper'))
        const pick = g.chooseOne(self.controller, 'Sardaukar Bashar: give an Experience token to another friendly Trooper unit', troopers, {
          ai: 'help',
          source: self.def.id,
        })
        if (!pick) return
        g.giveToken(pick, 'Experience')
        const unit = g.unit(pick)
        if (unit && g.hasTrait(unit, 'Sardaukar')) g.ready(pick)
      },
    },
  },

  // --- Spice token triggers: bases ---
  {
    name: 'Castle Caladan',
    text: '[When you defeat a friendly Spice token:] Heal 1 damage from a unit or base.',
    front: { whenSpiceDefeated: (g, self) => youDefeatSpice(self) && healOne(g, self, 1) },
  },
  {
    name: 'Harkonnen Gladiator Arena',
    text: '[When you defeat a friendly Spice token:] A friendly unit gains [Raid 1] for this phase.',
    front: {
      triggersIf: { whenSpiceDefeated: (_g, self) => youDefeatSpice(self) },
      whenSpiceDefeated: (g, self) => {
        if (!youDefeatSpice(self)) return
        const pick = g.chooseOne(self.controller, 'Harkonnen Gladiator Arena: a friendly unit gains Raid 1 for this phase', friendlyIds(g, self), {
          ai: 'help',
          source: self.def.id,
        })
        if (pick) g.grant(pick, { raid: 1 }, 'phase')
      },
    },
  },
  {
    name: 'Imperial Prison Planet',
    text: '[When you defeat a friendly Spice token:] You may deal 1 damage to a friendly unit. If you do and it survives, give an Experience token to it.',
    front: {
      triggersIf: { whenSpiceDefeated: (_g, self) => youDefeatSpice(self) },
      whenSpiceDefeated: (g, self) => {
        if (!youDefeatSpice(self)) return
        const ids = friendlyIds(g, self)
        // The AI toughens its strongest unit that survives the damage
        const tough = g
          .units((u) => ids.includes(u.id) && g.hp(u) - u.damage > 1)
          .sort((a, b) => g.power(b) - g.power(a))[0]
        const pick = g.chooseOne(self.controller, 'Imperial Prison Planet: you may deal 1 damage to a friendly unit to give it an Experience token', ids, {
          optional: true,
          ai: tough?.id ?? 'none',
          source: self.def.id,
        })
        if (pick && g.damage(pick, 1, self) && g.unit(pick)) g.giveToken(pick, 'Experience')
      },
    },
  },
  {
    name: 'Mother School',
    text: '[When you defeat a friendly Spice token:] Look at the top card of your deck. You may discard it.',
    front: {
      triggersIf: { whenSpiceDefeated: (_g, self) => youDefeatSpice(self) },
      whenSpiceDefeated: (g, self) => {
        if (!youDefeatSpice(self)) return
        const [top] = g.top(self.controller, 1)
        if (!top) return
        const where = g.option(self.controller, `Mother School: the top card of your deck is ${g.def(top).name}`, ['Leave it on top', 'Discard it'], {
          ai: g.def(top).cost > g.player(self.controller).resources.length + 2 ? 1 : 0,
          source: self.def.id,
          card: top.def,
        })
        if (where === 1) g.mill(self.controller, top.id)
      },
    },
  },

  // --- Spice token triggers: units ---
  {
    name: "Tuek's Lighter",
    subtitle: "Smuggler's Run",
    text: '[Raid 1]\n[When you defeat a friendly Spice token:] You may ready this unit. Use this ability only once each round.',
    front: {
      triggersIf: { whenSpiceDefeated: (g, self) => youDefeatSpice(self) && !g.used(self) && !!g.unit(self.id)?.exhausted },
      whenSpiceDefeated: (g, self) => {
        if (!youDefeatSpice(self) || g.used(self) || !g.unit(self.id)?.exhausted) return
        if (!g.may(self.controller, "Tuek's Lighter: ready this unit?", { yes: 'Ready it', no: 'Skip', source: self.def.id })) return
        g.use(self)
        g.ready(self.id)
      },
    },
  },
  {
    name: 'Staban Tuek',
    subtitle: 'The Unseen Network',
    text: '[Hidden]\n[Smuggle] [[6 Cunning]]\n[When Played:] Draw a card.\nWhenever an opponent defeats a Spice token, create a Spice token. Use this ability only once each round.',
    front: {
      whenPlayed: (g, self) => g.draw(self.controller, 1),
      triggersIf: { whenSpiceDefeated: (g, self) => self.spice?.by !== self.controller && !g.used(self) },
      whenSpiceDefeated: (g, self) => {
        if (self.spice?.by === self.controller || g.used(self)) return
        g.use(self)
        g.createSpice(self.controller)
      },
    },
  },
  {
    name: 'Harkonnen Harvester Team',
    text: 'Whenever a friendly [{Harkonnen}] unit is defeated, create a Spice token. Use this ability only once each round.',
    front: {
      triggersIf: { whenFriendlyDefeated: (g, self) => !!self.otherDef?.traits.includes('Harkonnen') && !g.used(self) },
      whenFriendlyDefeated: (g, self) => {
        // Two Harkonnen units defeated at once trigger it twice: the second does nothing
        if (g.used(self)) return
        g.use(self)
        g.createSpice(self.controller)
      },
    },
  },
  {
    name: 'Spice Harvester',
    text: '[When Played/On Attack:] If you control an [{Arrakis}] base, create a Spice token.\n\n[When the regroup phase starts:] You may defeat 3 friendly Spice tokens. If you do, put the top card of your deck into play as a resource.',
    front: {
      whenPlayed: arrakisSpice,
      onAttack: arrakisSpice,
      regroupStart: (g, self) => {
        const p = self.controller
        if (g.spice(p) < 3) return
        if (!g.may(p, 'Spice Harvester: defeat 3 Spice tokens to put the top card of your deck into play as a resource?', { yes: 'Defeat 3 Spice tokens', no: 'Skip', source: self.def.id }))
          return
        for (let i = 0; i < 3; i++) g.defeatSpice(p)
        g.resourceFromDeck(p)
      },
    },
  },
  {
    name: 'Ginaz Mercenary',
    text: '[On Attack:] You may defeat a friendly Spice token. If you do, this unit gets [+2/+0] for this attack.',
    front: {
      onAttack: (g, self) => {
        const p = self.controller
        if (!g.spice(p)) return
        // The AI keeps its last Spice token
        if (!g.may(p, 'Ginaz Mercenary: defeat a Spice token for +2/+0 for this attack?', { yes: 'Defeat a Spice token', no: 'Skip', ai: g.spice(p) > 1, source: self.def.id }))
          return
        if (g.defeatSpice(p)) g.buff(self.id, 2, 0, 'attack')
      },
    },
  },
  {
    // Burn for Chani's deck: the deathstill takes a dead Fremen's water for the tribe; this
    // one hits the enemy base for it, its own death included (2026-11-13)
    name: 'Deathstill Keeper',
    text: '[When a friendly [{Fremen}] unit is defeated (including this one):] Deal 1 damage to an enemy base.',
    front: {
      whenDefeated: (g, self) => {
        g.damage(`base${1 - self.controller}`, 1, self)
      },
      triggersIf: { whenFriendlyDefeated: (_g, self) => !!self.otherDef?.traits.includes('Fremen') },
      whenFriendlyDefeated: (g, self) => {
        g.damage(`base${1 - self.controller}`, 1, self)
      },
    },
  },
  {
    // Burn for Chani's deck: traded away, it still hits the base (2026-11-13)
    name: 'Fedaykin Martyr',
    text: '[Raid 1]\n[When Defeated:] Deal 2 damage to an enemy base.',
    front: {
      whenDefeated: (g, self) => {
        g.damage(`base${1 - self.controller}`, 2, self)
      },
    },
  },
  {
    name: 'Otheym',
    subtitle: 'Fedaykin',
    text: '[When Played:] If you control another unique [{Fremen}] unit, create a Fremen token and ready it.',
    front: {
      whenPlayed: (g, self) => {
        if (friendlyIds(g, self, (u) => u.id !== self.id && g.def(u).unique && g.hasTrait(u, 'Fremen')).length)
          g.createToken(self.controller, 'Fremen', { ready: true })
      },
    },
  },
  {
    name: 'Spice Hunter',
    text: '[On Attack:] If you control another [{Fremen}] unit, you may defeat an enemy Spice token. ',
    front: {
      onAttack: (g, self) => {
        const p = self.controller
        const foe = enemy(g, self)
        if (!g.spice(foe) || !g.units((u) => g.controller(u) === p && u.id !== self.id && g.hasTrait(u, 'Fremen')).length) return
        if (g.may(p, 'Spice Hunter: defeat an enemy Spice token?', { yes: 'Defeat it', no: 'Skip', source: self.def.id })) g.defeatSpice(foe, undefined, p)
      },
    },
  },
  {
    name: 'Jamis',
    subtitle: 'Challenger of Sietch Tabr',
    text: "[When Played:] You may play a [{Weapon}] upgrade from your hand or discard pile for free, attached to this unit.\n[When Defeated:] For each upgrade that was attached to this unit, you may play it from your discard pile for free, attached to another friendly [{Fremen}] unit.",
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const weapons = [...g.player(p).hand, ...g.player(p).discard]
          .filter((c) => g.def(c).type === 'upgrade' && g.hasTrait(c, 'Weapon') && g.canPlay(p, c.id, { free: true, onto: [self.id] }))
          .map((c) => c.id)
        const pick = g.chooseOne(p, 'Jamis: you may play a Weapon upgrade from your hand or discard pile for free, attached to him', weapons, {
          optional: true,
          ai: 'best',
          source: self.def.id,
        })
        if (pick) g.playCard(p, pick, { free: true, onto: [self.id] })
      },
      // His crysknife and his water to the tribe: one upgrade after another, each onto a Fremen
      whenDefeated: (g, self) => {
        const p = self.controller
        const fremen = () => friendlyIds(g, self, (u) => g.hasTrait(u, 'Fremen'))
        let left = (self.upgrades ?? []).filter((id) => g.player(p).discard.some((c) => c.id === id))
        while (left.length) {
          const ids = left.filter((id) => g.canPlay(p, id, { free: true, onto: fremen() }))
          const pick = g.chooseOne(p, "Jamis: you may play an upgrade that was attached to him from your discard pile for free, attached to another friendly Fremen unit", ids, {
            optional: true,
            ai: ids[0] ?? 'none',
            source: self.def.id,
          })
          if (!pick) return
          g.playCard(p, pick, { free: true, onto: fremen() })
          left = left.filter((id) => id !== pick)
        }
      },
    },
  },
  {
    name: 'Fedaykin Strike Leader',
    text: '[When Played:] Deal 1 damage to an enemy base for each time an enemy base was dealt damage this phase. If it was 3 or more times, ready this unit.',
    front: {
      // Played after the attacks (and after Chani's leader pings for it), it finishes the turn
      whenPlayed: (g, self) => {
        const foe = (1 - self.controller) as PlayerId
        const hits = g.baseHits(foe)
        if (hits) g.damage(`base${foe}`, hits, self)
        if (hits >= 3) g.ready(self.id)
      },
    },
  },
  {
    name: 'Fremen Saboteurs',
    text: '[Saboteur]\n[When Played:] You may defeat an enemy Spice token or an upgrade on an enemy unit. If you do, deal 2 damage to a unit or base.\n',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const foe = enemy(g, self)
        const upgrades = g.upgrades().filter((u) => u.unit && u.controller === foe)
        const ids = [...g.spiceIds(foe).slice(0, 1), ...upgrades.map((u) => u.id)]
        const real = upgrades.find((u) => !g.def(u).token || g.def(u).name !== 'Weakness')
        const pick = g.chooseOne(p, 'Fremen Saboteurs: you may defeat an enemy Spice token or an upgrade on an enemy unit', ids, {
          optional: true,
          ai: real?.id ?? ids[0] ?? 'none',
          source: self.def.id,
        })
        if (!pick) return
        if (g.spiceIds(foe).includes(pick)) g.defeatSpice(foe, pick, p)
        else g.defeatUpgrade(pick)
        const target = g.chooseOne(p, 'Fremen Saboteurs: deal 2 damage to a unit or base', [...g.units().map((u) => u.id), ...bases()], {
          ai: 'harm',
          source: self.def.id,
        })
        if (target) g.damage(target, 2, self)
      },
    },
  },
  {
    name: 'Spotter \'Thopter',
    text: '[Raid 1]\n[When Played/On Attack:] If you control an [{Arrakis}] base and a [{Harvester}] [{Vehicle}] unit, create a Spice token.',
    front: { whenPlayed: spotterSpice, onAttack: spotterSpice },
  },
  {
    name: 'Guild Navigator',
    text: '[Sentinel]\n[When Played:] You may defeat a friendly Spice token. If you do, look at the top 5 cards of your deck. Draw 1 of them, discard any number of them and put the rest on the bottom of your deck in any order.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        if (!g.spice(p)) return
        if (!g.may(p, 'Guild Navigator: defeat a Spice token to look at the top 5 cards of your deck?', { yes: 'Defeat a Spice token', no: 'Skip', source: self.def.id }))
          return
        if (!g.defeatSpice(p)) return
        const top = g.top(p, 5)
        const drawn = g.chooseOne(p, 'Guild Navigator: draw 1 of the top 5 cards of your deck', top.map((c) => c.id), { ai: 'best', source: self.def.id })
        if (drawn) g.drawCard(p, drawn)
        const rest = top.filter((c) => c.id !== drawn).map((c) => c.id)
        const discarded = g.choose(p, 'Guild Navigator: discard any number of them; the rest go to the bottom of your deck', rest, {
          min: 0,
          max: rest.length,
          ai: 'none',
          source: self.def.id,
        })
        for (const id of rest) {
          if (discarded.includes(id)) g.mill(p, id)
          else g.toBottom(p, id)
        }
      },
    },
  },

  // --- Experience, Shield and Weakness tokens ---
  {
    name: 'Shadout Mapes',
    subtitle: 'Keeper of the Household',
    text: '[Sentinel]\n[When Defeated:] Give an Experience token to a friendly unit.',
    front: {
      whenDefeated: (g, self) => experienceTo(g, self, friendlyIds(g, self), 'Shadout Mapes: give an Experience token to a friendly unit'),
    },
  },
  {
    name: 'Harah',
    subtitle: 'Widow of Jamis',
    text: '[Restore 1]\n[When Played:] If a friendly [{Fremen}] unit was defeated this phase, give an Experience token to another friendly [{Fremen}] unit.',
    front: {
      whenPlayed: (g, self) => {
        if (!g.fellThisPhase(self.controller, (d) => d.traits.includes('Fremen'))) return
        experienceTo(g, self, friendlyIds(g, self, (u) => u.id !== self.id && g.hasTrait(u, 'Fremen')), 'Harah: give an Experience token to another friendly Fremen unit')
      },
    },
  },
  {
    name: 'Ramallo',
    subtitle: 'Reverend Mother of Sietch Tabr',
    text: '[When Played:] You may heal 2 damage from a unit or base. If you do, you may defeat a friendly Spice token. If you do, heal 3 damage from it.\n[When Defeated:] Attach this card as an upgrade to a friendly non-[{Vehicle}] [{Fremen}] or [{Bene Gesserit}] unit.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const damaged = [
          ...g.units((u) => u.damage > 0).map((u) => u.id),
          ...([0, 1] as PlayerId[]).filter((q) => g.player(q).base.damage > 0).map((q) => `base${q}`),
        ]
        const pick = g.chooseOne(p, 'Ramallo: you may heal 2 damage from a unit or base', damaged, { ai: 'help', source: self.def.id, optional: true })
        if (!pick) return
        g.heal(pick, 2, self)
        const left = pick.startsWith('base') ? g.player(Number(pick.slice(4)) as PlayerId).base.damage : (g.unit(pick)?.damage ?? 0)
        if (!g.spice(p) || !left) return
        if (g.may(p, `Ramallo: defeat a friendly Spice token to heal 3 more damage from ${g.name(pick)}?`, { yes: 'Defeat it', no: 'Skip', ai: left >= 3, source: self.def.id })) {
          g.defeatSpice(p)
          g.heal(pick, 3, self)
        }
      },
      // Her lives pass into another: she stays in play, as an upgrade
      whenDefeated: (g, self) => {
        const p = self.controller
        if (!g.player(p).discard.some((c) => c.id === self.id)) return
        const ids = friendlyIds(g, self, (u) => !g.hasTrait(u, 'Vehicle') && (g.hasTrait(u, 'Fremen') || g.hasTrait(u, 'Bene Gesserit')))
        const pick = g.chooseOne(p, 'Ramallo: attach her as an upgrade to a friendly non-Vehicle Fremen or Bene Gesserit unit', ids, { ai: 'help', source: self.def.id })
        if (pick) g.attachFromDiscard(p, self.id, pick)
      },
    },
  },
  {
    name: 'Imperial Household Guard',
    text: 'While this unit has a Shield token, it gains [Sentinel] and gets [+1/+0].',
    front: {
      gives: (g, self, unit) => (unit.id === self.id && g.tokens(self.id, 'Shield') ? { keywords: { sentinel: true }, power: 1 } : undefined),
    },
  },
  {
    name: 'Imperial Tithe Collector',
    text: '[Sentinel]\n[When Played/On Attack:] If an opponent controls a Spice token, they defeat it. If they do, create a Spice token and give an Experience token to this unit.',
    front: {
      whenPlayed: (g, self) => collectTithe(g, self),
      onAttack: (g, self) => collectTithe(g, self),
    },
  },
  {
    name: 'Sardaukar Troop Carrier',
    text: '[When Played/On Attack:] The next [{Trooper}] unit you play this phase costs [1] less.',
    front: {
      whenPlayed: (g, self) => g.discountNext(self.controller, 'Trooper', 1),
      onAttack: (g, self) => g.discountNext(self.controller, 'Trooper', 1),
    },
  },
  {
    name: 'Gurney Halleck',
    subtitle: 'Warrior-Troubadour',
    text: '[Saboteur]\n[When Played/On Attack:] Give an Experience token to another friendly [{Atreides}] unit.',
    front: { whenPlayed: otherAtreidesExperience, onAttack: otherAtreidesExperience },
  },
  {
    name: 'Duke Leto Atreides',
    subtitle: 'The Red Duke',
    // Changed 2026-11-12 (was 6/7, each other friendly Atreides unit)
    text: '[When Played/When Defeated:] Give an Experience token to each other friendly unit.',
    front: { whenPlayed: eachOtherExperience, whenDefeated: eachOtherExperience },
  },
  {
    name: 'Atreides House Guard',
    text: '<While you control another [{Atreides}] unit, this unit gains [Sentinel].>\n[When Defeated:] Give an Experience token to another friendly [{Atreides}] unit.',
    front: {
      gives: (g, self, unit) => (unit.id === self.id && anotherAtreides(g, self) ? { keywords: { sentinel: true } } : undefined),
      whenDefeated: otherAtreidesExperience,
    },
  },
  {
    name: 'Dr. Wellington Yueh',
    subtitle: 'Suk Doctor',
    text: '[When Played:] Heal 2 damage from a unit or base.\n[When Defeated:] Exhaust your leader. Defeat each Shield token on friendly units.',
    front: {
      whenPlayed: (g, self) => healOne(g, self, 2),
      whenDefeated: (g, self) => {
        g.exhaustLeader(self.controller)
        for (const upgrade of g.upgrades())
          if (upgrade.controller === self.controller && g.def(upgrade).token && g.def(upgrade).name === 'Shield') g.defeatUpgrade(upgrade.id)
      },
    },
  },
  {
    name: 'Esmar Tuek',
    subtitle: 'Smuggler Chief',
    text: '[When Played:] If you control a [Command] unit, give 2 Experience tokens to a friendly [{Underworld}] unit. Then, if you control an [Aggression] unit, this unit may deal damage equal to its power to a unit.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const controls = (aspect: string) => g.units((u) => g.controller(u) === p && (g.def(u).aspects as string[]).includes(aspect)).length > 0
        if (controls('Command')) {
          const underworld = friendlyIds(g, self, (u) => g.hasTrait(u, 'Underworld'))
          const pick = g.chooseOne(p, 'Esmar Tuek: give 2 Experience tokens to a friendly Underworld unit', underworld, { ai: 'help', source: self.def.id })
          if (pick) g.giveToken(pick, 'Experience', 2)
        }
        const me = g.unit(self.id)
        if (!me || !controls('Aggression')) return
        const target = g.chooseOne(p, `Esmar Tuek: you may deal ${g.power(me)} damage to a unit`, g.units().map((u) => u.id), {
          optional: true,
          ai: 'harm',
          source: self.def.id,
        })
        if (target) g.damage(target, g.power(me), self)
      },
    },
  },
  {
    name: 'Iakin Nefud',
    subtitle: 'Captain of the Guard',
    text: 'Other friendly [{Harkonnen}] [{Trooper}] units get [+1/+0].\n[When Played:] You may defeat a friendly Spice token. If you do, ready this unit.',
    front: {
      gives: (g, self, unit) =>
        unit.id !== self.id && g.controller(unit) === self.controller && g.hasTrait(unit, 'Harkonnen') && g.hasTrait(unit, 'Trooper') ? { power: 1 } : undefined,
      // Semuta: a Spice token for an attack now
      whenPlayed: (g, self) => {
        const p = self.controller
        if (!g.spice(p) || !g.may(p, 'Iakin Nefud: defeat a Spice token to ready him?', { yes: 'Defeat it', no: 'Skip', ai: g.canAttack(self.id, { exhausted: true }), source: self.def.id })) return
        g.defeatSpice(p)
        g.ready(self.id)
      },
    },
  },
  {
    name: 'Tleilaxu Face Dancer',
    text: "[Sentinel]\n[When Played:] Choose another unit. Give this unit Experience tokens equal to half the total of that unit's power and HP, rounded down. This unit gains that unit's traits.",
    front: {
      whenPlayed: (g, self) => {
        const others = g.units((u) => u.id !== self.id)
        const total = (u: UnitState) => g.power(u) + g.hp(u)
        const biggest = [...others].sort((a, b) => total(b) - total(a))[0]
        const pick = g.chooseOne(self.controller, 'Tleilaxu Face Dancer: choose another unit to copy', others.map((u) => u.id), {
          ai: biggest?.id,
          source: self.def.id,
        })
        const copied = pick ? g.unit(pick) : undefined
        if (!copied) return
        // Its traits, as they are now, for as long as the Face Dancer stays in play
        const traits = g.traits(copied).filter((t) => !g.traits(g.unit(self.id)!).includes(t))
        g.giveToken(self.id, 'Experience', Math.floor(total(copied) / 2))
        if (traits.length && g.unit(self.id)) {
          g.grant(self.id, {}, 'source', self.id, traits)
          g.log(`Tleilaxu Face Dancer becomes ${traits.join(', ')}`, self.controller)
        }
      },
    },
  },
  {
    name: 'Baron Vladimir Harkonnen',
    subtitle: 'Siridar-Baron',
    text: "[Overwhelm]\n[When Played:] Attack with another friendly [{Harkonnen}] unit, even if it's exhausted. It can't attack bases and gets [+2/+0] and [Overwhelm] for this attack.\n[Action:] Defeat a friendly Spice token. If you do, use this unit's [When Played] ability. Use this ability only once each round.",
    front: {
      whenPlayed: (g, self) => henchmanAttack(g, self),
      actions: [
        {
          label: 'a Spice token: another Harkonnen unit attacks, even if exhausted',
          can: (g, self) => !g.used(self) && g.spice(self.controller) > 0 && henchmen(g, self).length > 0,
          run: (g, self) => {
            g.use(self)
            if (g.defeatSpice(self.controller)) henchmanAttack(g, self)
          },
        },
      ],
    },
  },
  {
    name: 'Feyd-Rautha Harkonnen',
    subtitle: 'na-Baron',
    text: '[Sentinel]\n[PLOT]\n[When this unit attacks or is attacked:] Give a Weakness token to the other unit in the combat.',
    front: {
      onAttack: (g, self) => {
        const target = self.attack?.target
        if (target && target !== 'base') g.giveToken(target, 'Weakness')
      },
      whenDefending: (g, self) => {
        if (self.other) g.giveToken(self.other, 'Weakness')
      },
    },
  },
  {
    name: 'Lasgun',
    text: '[When Played:] If attached unit is a [{Trooper}] unit, defeat another upgrade. If it was a Shield token, deal 3 damage to the unit it was attached to.',
    front: {
      whenPlayed: (g, self) => {
        const unit = g.unit(self.other ?? '')
        if (!unit || !g.hasTrait(unit, 'Trooper')) return
        const upgrades = g.upgrades().filter((u) => u.id !== self.id)
        const theirs = upgrades.filter((u) => u.controller !== self.controller)
        const shield = theirs.find((u) => g.def(u).token && g.def(u).name === 'Shield')
        const mine = upgrades.find((u) => g.def(u).token && g.def(u).name === 'Weakness')
        const pick = g.chooseOne(self.controller, 'Lasgun: defeat another upgrade', upgrades.map((u) => u.id), {
          ai: shield?.id ?? theirs[0]?.id ?? mine?.id,
          source: self.def.id,
        })
        const chosen = upgrades.find((u) => u.id === pick)
        if (!chosen) return
        const wasShield = g.def(chosen).token && g.def(chosen).name === 'Shield'
        g.defeatUpgrade(chosen.id)
        if (wasShield && chosen.unit) g.damage(chosen.unit.id, 3, self)
      },
    },
  },
  {
    name: 'Sardaukar Vow',
    text: 'Attach to a non-[{Vehicle}] unit.\nAttached unit gains [Sentinel].\n[When Played:] If attached unit is a [{Sardaukar}] unit, give a Shield token to it.',
    front: {
      whenPlayed: (g, self) => {
        const unit = g.unit(self.other ?? '')
        if (unit && g.hasTrait(unit, 'Sardaukar')) g.giveToken(unit.id, 'Shield')
      },
    },
  },
  {
    name: 'Selective Breeding',
    text: '[PLOT]\nAttach to a non-[{Vehicle}] unit.\n[When Played:] If attached unit is a [{Bene Gesserit}] unit, give a Weakness token to a non-[{Vehicle}] unit.',
    front: {
      whenPlayed: (g, self) => {
        const unit = g.unit(self.other ?? '')
        if (!unit || !g.hasTrait(unit, 'Bene Gesserit')) return
        const targets = g.units((u) => !g.hasTrait(u, 'Vehicle')).map((u) => u.id)
        const pick = g.chooseOne(self.controller, 'Selective Breeding: give a Weakness token to a non-Vehicle unit', targets, { ai: 'harm', source: self.def.id })
        if (pick) g.giveToken(pick, 'Weakness')
      },
    },
  },
  {
    name: 'Personal Shield',
    text: 'Attach to a friendly unit.\n[When Played:] If you control an [{Arrakis}] base, defeat attached unit. Otherwise, give a Shield token to attached unit.\n[When the regroup phase starts:] If attached unit has no Shield token, give a Shield token to it.',
    front: {
      whenPlayed: (g, self) => {
        if (!self.other) return
        if (g.controlsArrakis(self.controller)) g.defeat(self.other)
        else g.giveToken(self.other, 'Shield')
      },
      regroupStart: (g, self) => {
        if (self.attachedTo && !g.tokens(self.attachedTo, 'Shield')) g.giveToken(self.attachedTo, 'Shield')
      },
    },
  },
  {
    name: 'Piter De Vries',
    subtitle: 'Twisted Mentat',
    text: '[When Played:] Draw 2 cards, then put a card from your hand on the top or bottom of your deck or discard it.\n[PLOT]\n[When Played using Plot:] Give a Weakness token to each enemy unit. Then, defeat this unit.',
    front: {
      whenPlayed: (g, self) => {
        drawTwoPutOne(g, self)
        if (!self.plot) return
        for (const unit of g.units((u) => g.controller(u) !== self.controller)) g.giveToken(unit.id, 'Weakness')
        g.defeat(self.id)
      },
    },
  },

  {
    name: 'Harkonnen Infiltrator',
    text: '[PLOT]\n[When Defeated:] Deal 2 damage to a unit.',
    front: {
      whenDefeated: (g, self) => {
        const target = g.chooseOne(self.controller, 'Harkonnen Infiltrator: deal 2 damage to a unit', unitIds(g, () => true), {
          ai: 'harm',
          source: self.def.id,
        })
        if (target) g.damage(target, 2, self)
      },
    },
  },
  {
    name: 'Giedi Prime Gladiator',
    text: '[When Defeated:] Give an Experience token to a friendly [{Harkonnen}] unit.',
    front: {
      whenDefeated: (g, self) => {
        const ids = friendlyIds(g, self, (u) => u.id !== self.id && g.hasTrait(u, 'Harkonnen'))
        const pick = g.chooseOne(self.controller, 'Giedi Prime Gladiator: give an Experience token to a friendly Harkonnen unit', ids, {
          ai: 'help',
          source: self.def.id,
        })
        if (pick) g.giveToken(pick, 'Experience')
      },
    },
  },
  {
    name: 'Harkonnen Siege Artillery',
    text: '[PLOT]\n[When Played:] Deal 3 damage to a unit. If you played this unit using [Plot], deal 3 damage to another unit.',
    front: {
      whenPlayed: (g, self) => {
        const units = (not?: string) => unitIds(g, (u) => u.id !== not)
        const first = g.chooseOne(self.controller, 'Harkonnen Siege Artillery: deal 3 damage to a unit', units(), { ai: 'harm', source: self.def.id })
        if (!first) return
        g.damage(first, 3, self)
        if (!self.plot) return
        const second = g.chooseOne(self.controller, 'Harkonnen Siege Artillery: deal 3 damage to another unit', units(first), {
          ai: 'harm',
          source: self.def.id,
        })
        if (second) g.damage(second, 3, self)
      },
    },
  },
  {
    name: 'Dr. Wellington Yueh',
    subtitle: 'Broken Conditioning',
    text: '[PLOT]\n[When Played:] Exhaust an enemy ground unit.\n[When Played using Plot:] Exhaust each enemy ground unit that costs [#4] or less. Then, defeat this unit.',
    front: {
      whenPlayed: (g, self) => {
        const enemies = () => unitIds(g, (u) => g.controller(u) !== self.controller && u.arena === 'ground' && !u.exhausted)
        const pick = g.chooseOne(self.controller, 'Dr. Wellington Yueh: exhaust an enemy ground unit', enemies(), { ai: 'harm', source: self.def.id })
        if (pick) g.exhaust(pick)
        if (!self.plot) return
        for (const unit of g.units((u) => g.controller(u) !== self.controller && u.arena === 'ground' && g.cost(u) <= 4)) g.exhaust(unit.id)
        g.defeat(self.id)
      },
    },
  },
  {
    name: 'Residual Poison',
    text: '[PLOT]\nAttach to an enemy non-[{Vehicle}] unit.\n[When the regroup phase starts:] Deal 2 damage to attached unit.',
    front: {
      regroupStart: (g, self) => {
        if (self.attachedTo) g.damage(self.attachedTo, 2, self)
      },
    },
  },

  // --- Leaders ---
  {
    name: 'Lady Jessica',
    subtitle: 'Bene Gesserit',
    text: '[When you play a [{Bene Gesserit}] card:] You may exhaust this leader. If you do, exhaust an enemy non-leader unit that costs [#4] or less.',
    backText:
      '[Restore 2]\n[When Deployed:] Return a [{Bene Gesserit}] or [{Fremen}] unit from your discard pile to your hand.\nWhen a friendly Spice token is defeated: Heal 2 damage from your base.',
    front: {
      triggersIf: { whenYouPlay: (g, self) => !!self.otherDef?.traits.includes('Bene Gesserit') && g.leaderReady(self.controller) },
      whenYouPlay: (g, self) => {
        const p = self.controller
        if (!self.otherDef?.traits.includes('Bene Gesserit') || !g.leaderReady(p)) return
        const targets = g.units((u) => g.controller(u) !== p && !g.isLeader(u) && g.cost(u) <= 4 && !u.exhausted)
        // Worth it only for a unit to exhaust
        if (!targets.length) return
        if (!g.may(p, 'Lady Jessica: exhaust this leader to exhaust an enemy unit that costs 4 or less?', { yes: 'Exhaust', no: 'Skip', source: self.def.id })) return
        g.exhaustLeader(p)
        const pick = g.chooseOne(p, 'Lady Jessica: exhaust an enemy non-leader unit that costs 4 or less', targets.map((u) => u.id), {
          ai: 'harm',
          source: self.def.id,
        })
        if (pick) g.exhaust(pick)
      },
    },
    back: {
      whenDeployed: (g, self) => {
        const p = self.controller
        const units = g
          .player(p)
          .discard.filter((c) => g.def(c).type === 'unit' && (g.hasTrait(c, 'Bene Gesserit') || g.hasTrait(c, 'Fremen')))
          .map((c) => c.id)
        const pick = g.chooseOne(p, 'Lady Jessica: return a Bene Gesserit or Fremen unit from your discard pile to your hand', units, {
          ai: 'best',
          source: self.def.id,
        })
        if (pick) g.fromDiscard(p, pick)
      },
      whenSpiceDefeated: (g, self) => {
        if (self.spice?.owner === self.controller) g.heal(`base${self.controller}`, 2, self)
      },
    },
  },
  {
    name: 'Chani',
    subtitle: 'Sihaya',
    text: '[When you play a [{Fremen}] card or create a [{Fremen}] token:] You may exhaust this leader. If you do, deal 1 damage to an enemy base.',
    backText:
      'While you control an [{Arrakis}] base, this unit gains [Hidden].\n[When you play a [{Fremen}] card or create a [{Fremen}] token:] Deal 1 damage to an enemy unit or base.',
    front: { whenYouPlay: chaniLeader, whenYouCreate: chaniLeader },
    back: { whenYouPlay: chaniUnit, whenYouCreate: chaniUnit },
  },
  {
    name: 'Shaddam IV',
    subtitle: 'Padishah Emperor',
    text: 'You start the game with a [Spice Token].\n[Action [Arrow]:] Play a [{Sardaukar}] card from your hand, ignoring its additional costs.',
    backText:
      'Once each round, when you play a [{Sardaukar}] card, you may ignore its additional costs.\n[When Deployed:] You may play a [{Sardaukar}] unit from your hand or discard pile for free.\nOther friendly [{Sardaukar}] units gain [Sentinel].',
    front: {
      actions: [
        {
          label: 'play a Sardaukar card, ignoring its additional costs',
          exhaust: true,
          can: (g, self) => sardaukarInHand(g, self).length > 0,
          run: (g, self) => {
            const ids = sardaukarInHand(g, self)
            const pick = g.chooseOne(self.controller, 'Shaddam IV: play a Sardaukar card from your hand, ignoring its additional costs', ids, {
              ai: 'best',
              source: self.def.id,
              cancel: true,
            })
            if (pick) g.playCard(self.controller, pick, { ignoreAdditional: true })
          },
        },
      ],
    },
    back: {
      ignoresAdditionalCost: (g, self, card) => card.traits.includes('Sardaukar') && !g.used(self, 'ignoresAdditionalCost'),
      whenDeployed: (g, self) => {
        const p = self.controller
        const player = g.player(p)
        const ids = [...player.hand, ...player.discard]
          .filter((c) => g.def(c).type === 'unit' && g.hasTrait(c, 'Sardaukar') && g.canPlay(p, c.id, { free: true }))
          .map((c) => c.id)
        const pick = g.chooseOne(p, 'Shaddam IV: you may play a Sardaukar unit from your hand or discard pile for free', ids, {
          optional: true,
          ai: 'best',
          source: self.def.id,
        })
        if (pick) g.playCard(p, pick, { free: true })
      },
      gives: (g, self, unit) =>
        unit.id !== self.id && g.controller(unit) === self.controller && g.hasTrait(unit, 'Sardaukar') ? { keywords: { sentinel: true } } : undefined,
    },
  },
  {
    name: 'Baron Vladimir Harkonnen',
    subtitle: 'The Masterstroke',
    text: '[Action [Arrow]:] Defeat a friendly [{Harkonnen}] unit. If you do, create a Spice token and deal 1 damage to a unit or base.',
    backText:
      '[Overwhelm]\nCards you play using [Plot] cost [1] less.\n[On Attack:] You may defeat a friendly Spice token. If you do, play a card with [Plot] from your resources as if it were played using [Plot].',
    front: {
      actions: [
        {
          label: 'defeat a Harkonnen unit for a Spice token and 1 damage',
          exhaust: true,
          can: (g, self) => pawns(g, self).length > 0,
          run: (g, self) => {
            const p = self.controller
            const ids = pawns(g, self)
            // The AI throws away its cheapest, the most damaged of those
            const worth = (id: string) => g.cost(g.unit(id)!) * 10 - g.unit(id)!.damage
            const ai = [...ids].sort((a, b) => worth(a) - worth(b))[0]
            const pawn = g.chooseOne(p, 'Baron Vladimir Harkonnen: defeat a friendly Harkonnen unit', ids, { ai, source: self.def.id })
            if (!pawn) return
            g.defeat(pawn, self)
            g.createSpice(p)
            const target = g.chooseOne(p, 'Baron Vladimir Harkonnen: deal 1 damage to a unit or base', [...unitIds(g, () => true), 'base0', 'base1'], {
              ai: 'harm',
              source: self.def.id,
            })
            if (target) g.damage(target, 1, self)
          },
        },
      ],
    },
    back: {
      costsLess: (_g, _self, _card, from) => (from === 'plot' ? 1 : 0),
      onAttack: (g, self) => {
        const p = self.controller
        if (!g.spice(p) || !plotPlays(g, self).length) return
        if (!g.may(p, 'Baron Vladimir Harkonnen: defeat a Spice token to play a card with Plot from your resources?', { source: self.def.id })) return
        if (!g.defeatSpice(p)) return
        const pick = g.chooseOne(p, 'Baron Vladimir Harkonnen: play a card with Plot from your resources', plotPlays(g, self), {
          ai: 'best',
          source: self.def.id,
        })
        if (pick) g.playCard(p, pick)
      },
    },
  },
  {
    name: 'Gurney Halleck',
    subtitle: 'Smuggler of Arrakis',
    // Was "…choose one: • Play a card using Smuggle. It costs [2] less. • Give an Experience token
    // to a friendly Underworld unit.", a 4/5 unit side with the same On Attack: 62-64% against the
    // Featured Decks once the AI resourced Smuggle cards (2026-11-17). A 3/5 Saboteur unit side
    // smuggling a card for 2 less when deployed, the Action still 2 less: 62%; the Action 1 less:
    // 48%, Smugglers' Raid's Spice token refuelling it (2026-11-18)
    text: '[Action [Arrow]:] Defeat a friendly Spice token. If you do, play a card using Smuggle. It costs [2] less.',
    backText: '[Saboteur]\n[When Deployed:] You may play a card using Smuggle. It costs [2] less.',
    front: {
      actions: [
        {
          label: 'smuggle a card for 2 less',
          exhaust: true,
          can: (g, self) => g.spice(self.controller) > 0 && smuggleable(g, self, 2).length > 0,
          run: (g, self) => {
            if (g.defeatSpice(self.controller)) smuggleFor(g, self, 2)
          },
        },
      ],
    },
    back: {
      whenDeployed: (g, self) => smuggleFor(g, self, 2, true),
    },
  },
  {
    name: 'Duke Leto Atreides',
    subtitle: 'Duke of House Atreides',
    // Was "…exhaust this leader and either pay [1] or defeat a friendly Spice token…" (75% against
    // the Featured Decks in AI games, 2026-11-12: an Experience token nearly every round), then
    // for any unit, with a Sentinel unit side whose When Defeated defeated a unit (73%). Only
    // Atreides units, a plain unit side and the poison tooth: 49%; its On Attack Experience
    // token made it 60% as a 5/7, 56% as a 4/7 (2026-11-13).
    text: '[When you play an [{Atreides}] unit:] You may exhaust this leader and defeat a friendly Spice token. If you do, give an Experience token to that unit.',
    backText: '[On Attack:] Give an Experience token to another friendly [{Atreides}] unit.\n[When Defeated:] Deal 1 damage to each enemy ground unit.',
    front: {
      triggersIf: {
        whenYouPlay: (g, self) =>
          self.otherDef?.type === 'unit' && self.otherDef.traits.includes('Atreides') && g.leaderReady(self.controller) && g.spice(self.controller) > 0,
      },
      whenYouPlay: (g, self) => {
        const p = self.controller
        if (self.otherDef?.type !== 'unit' || !self.otherDef.traits.includes('Atreides') || !self.other || !g.unit(self.other) || !g.leaderReady(p) || !g.spice(p)) return
        // The AI spends a spare Spice token; its last one for a unit that pays off when one is
        // defeated (Tuek's Lighter readies) or a big one (a Worm Rider)
        const payoff = /\[When you defeat a friendly Spice token:\]/.test(self.otherDef.text ?? '')
        // ... or, with no such payoff in hand to keep it for, a sturdy early unit (a 2/4 made a 3/5)
        const sturdy = (self.otherDef.power ?? 0) + (self.otherDef.hp ?? 0) >= 5
        const waiting = g.player(p).hand.some((c) => c.id !== self.other && /\[When you defeat a friendly Spice token:\]/.test(g.def(c).text ?? ''))
        const yes = g.may(p, `Duke Leto Atreides: exhaust this leader and defeat a Spice token to give ${self.otherDef.name} an Experience token?`, {
          yes: 'Defeat a Spice token',
          no: 'Skip',
          ai: g.spice(p) > 1 || payoff || self.otherDef.cost >= 5 || (sturdy && !waiting),
          source: self.def.id,
        })
        if (!yes || !g.defeatSpice(p)) return
        g.exhaustLeader(p)
        g.giveToken(self.other, 'Experience')
      },
    },
    back: {
      onAttack: (g, self) => {
        const targets = friendlyIds(g, self, (u) => u.id !== self.id && g.hasTrait(u, 'Atreides'))
        const pick = g.chooseOne(self.controller, 'Duke Leto Atreides: give an Experience token to another friendly Atreides unit', targets, {
          ai: 'help',
          source: self.def.id,
        })
        if (pick) g.giveToken(pick, 'Experience')
      },
      // The poison tooth
      whenDefeated: (g, self) => {
        g.together(() => {
          for (const u of g.units((u) => g.controller(u) !== self.controller && u.arena === 'ground')) g.damage(u.id, 1, self)
        })
      },
    },
  },
  {
    name: 'Princess Irulan',
    subtitle: 'Daughter of the Emperor',
    // Was "When you play an Emperor unit: you may exhaust this leader to give it a Shield token"
    // (74% against the Featured Decks in AI games; this one 61%, 2026-11-12). Paying 1 as an
    // action gives an opponent the chance to defeat the unit before it is shielded.
    text: '[Action [[1, Arrow]]:] Give a Shield token to a friendly [{Emperor}] unit.',
    backText: '[When Deployed:] Give a Shield token to a friendly [{Emperor}] unit.\nFriendly [{Emperor}] units with a Shield get [+1/+0].',
    front: {
      actions: [
        {
          label: 'give a Shield token to a friendly Emperor unit',
          resources: 1,
          exhaust: true,
          can: (g, self) => friendlyIds(g, self, (u) => g.hasTrait(u, 'Emperor')).length > 0,
          run: (g, self) => {
            const ids = friendlyIds(g, self, (u) => g.hasTrait(u, 'Emperor'))
            // The AI shields an Emperor unit without a Shield token, the dearest first
            const bare = g.units((u) => ids.includes(u.id) && !g.tokens(u.id, 'Shield')).sort((a, b) => g.cost(b) - g.cost(a))[0]
            const pick = g.chooseOne(self.controller, 'Princess Irulan: give a Shield token to a friendly Emperor unit', ids, { ai: bare?.id ?? ids[0], source: self.def.id })
            if (pick) g.giveToken(pick, 'Shield')
          },
        },
      ],
    },
    back: {
      whenDeployed: (g, self) => {
        const ids = friendlyIds(g, self, (u) => g.hasTrait(u, 'Emperor'))
        const pick = g.chooseOne(self.controller, 'Princess Irulan: give a Shield token to a friendly Emperor unit', ids, { ai: 'help', source: self.def.id })
        if (pick) g.giveToken(pick, 'Shield')
      },
      gives: (g, self, unit) =>
        g.controller(unit) === self.controller && g.hasTrait(unit, 'Emperor') && g.tokens(unit.id, 'Shield') ? { power: 1 } : undefined,
    },
  },

  // --- Events that make or spend Spice ---
  {
    name: 'The Spice Must Flow',
    text: 'Create 4 Spice tokens. Each opponent creates a Spice token.',
    front: {
      play: (g, self) => {
        g.createSpice(self.controller, 4)
        g.createSpice(enemy(g, self))
      },
    },
  },
  {
    name: 'Spice Trance',
    text: 'Look at the top 3 cards of your deck. Discard any number of them and put the rest back in any order. Create 2 Spice tokens.',
    front: {
      play: (g, self) => {
        const p = self.controller
        const top = g.top(p, 3).map((c) => c.id)
        const soon = g.player(p).resources.length + 2
        const dear = top.filter((id) => g.def(g.card(id)!).cost > soon)
        const discarded = g.choose(p, 'Spice Trance: discard any number of the top 3 cards of your deck', top, {
          min: 0,
          max: top.length,
          ai: dear[0] ?? 'none',
          source: self.def.id,
        })
        for (const id of discarded) g.mill(p, id)
        // The rest back in the order chosen, the first on top
        let rest = top.filter((id) => !discarded.includes(id))
        const order: string[] = []
        while (rest.length > 1) {
          const next = g.chooseOne(p, 'Spice Trance: choose the next card to put back, from the top down', rest, { ai: 'best', source: self.def.id })
          if (!next) break
          order.push(next)
          rest = rest.filter((id) => id !== next)
        }
        for (const id of [...order, ...rest].reverse()) g.toTop(p, id)
        g.createSpice(p, 2)
      },
    },
  },
  {
    name: 'Spice Raid',
    text: 'Deal 2 damage to a ground unit. If that unit is defeated this way, create a Spice token.',
    front: {
      play: (g, self) => {
        const pick = g.chooseOne(self.controller, 'Spice Raid: deal 2 damage to a ground unit', unitIds(g, (u) => u.arena === 'ground'), {
          ai: 'harm',
          source: self.def.id,
        })
        if (pick && g.damage(pick, 2, self) && !g.unit(pick)) g.createSpice(self.controller)
      },
    },
  },
  {
    name: 'Lasgun Volley',
    text: 'Deal 4 damage to a unit. Then, you may defeat a friendly Spice token. If you do, deal 2 damage to a unit or base.',
    front: {
      play: (g, self) => {
        const p = self.controller
        const pick = g.chooseOne(p, 'Lasgun Volley: deal 4 damage to a unit', g.units().map((u) => u.id), { ai: 'harm', source: self.def.id })
        if (pick) g.damage(pick, 4, self)
        if (!g.spice(p)) return
        if (!g.may(p, 'Lasgun Volley: defeat a Spice token to deal 2 damage to a unit or base?', { yes: 'Defeat a Spice token', no: 'Skip', source: self.def.id }) || !g.defeatSpice(p)) return
        // The AI finishes off a unit the 2 defeat, else hits the enemy base
        const foe = p === 0 ? 1 : 0
        const finish = g.units().filter((u) => g.controller(u) === foe && g.hp(u) - u.damage <= 2).sort((a, b) => g.def(b).cost - g.def(a).cost)[0]
        const target = g.chooseOne(p, 'Lasgun Volley: deal 2 damage to a unit or base', [...g.units().map((u) => u.id), 'base0', 'base1'], {
          ai: finish?.id ?? `base${foe}`,
          source: self.def.id,
        })
        if (target) g.damage(target, 2, self)
      },
    },
  },
  {
    name: "Kynes's Dream",
    text: '[PLOT]\nHeal 3 damage from your base and from each friendly [{Fremen}] unit. Give an Experience token to each [{Fremen}] unit healed this way.',
    front: {
      // Reworked 2026-11-23 (it lost 24 points in the pool gauntlet): was 3 healed from a unit or
      // base, then up to 2 Spice tokens for 3 more on the base each
      play: (g, self) => {
        const p = self.controller
        g.heal(`base${p}`, 3, self)
        for (const id of friendlyIds(g, self, (u) => u.damage > 0 && g.hasTrait(u, 'Fremen'))) {
          g.heal(id, 3, self)
          if (g.unit(id)) g.giveToken(id, 'Experience')
        }
      },
    },
  },
  {
    name: 'House Levy',
    text: "Search the top 5 cards of your deck for a unit, reveal it and draw it. If it's a [{Trooper}] unit, you may also reveal and draw a [{Trooper}] unit from among the other cards.",
    front: {
      play: (g, self) => {
        const p = self.controller
        const top = g.top(p, 5).map((c) => c.id)
        const trooper = (id: string) => g.def(g.card(id)!).type === 'unit' && g.hasTrait(g.card(id)!, 'Trooper')
        const units = top.filter((id) => g.def(g.card(id)!).type === 'unit')
        const text = units.length ? 'House Levy: search the top 5 cards of your deck for a unit' : 'House Levy: no unit in the top 5 cards of your deck'
        const pick = g.chooseOne(p, text, units, { ai: 'best', source: self.def.id, seen: top })
        const taken = pick ? [pick] : []
        if (pick && trooper(pick)) {
          const rest = top.filter((id) => id !== pick)
          const more = g.chooseOne(p, 'House Levy: you may also draw a Trooper unit', rest.filter(trooper), { optional: true, ai: 'best', source: self.def.id, seen: rest })
          if (more) taken.push(more)
        }
        if (taken.length) {
          g.reveal(p, taken, self)
          for (const id of taken) g.drawCard(p, id)
        } else g.log('House Levy finds nothing', p)
        g.shuffleToBottom(p, top.filter((id) => !taken.includes(id)))
      },
    },
  },
  {
    name: 'Crossfire',
    text: 'Attack with a [{Trooper}] unit. It gains [Saboteur] and gets [+1/+0] for this attack. Then, you may attack with another [{Trooper}] unit. It gains [Saboteur] and gets [+1/+0] for this attack.',
    front: {
      play: (g, self) => {
        let first: string | undefined
        for (const optional of [false, true]) {
          const ids = friendlyIds(g, self, (u) => u.id !== first && g.hasTrait(u, 'Trooper') && g.canAttack(u.id))
          const text = optional ? 'Crossfire: you may attack with another Trooper unit' : 'Crossfire: attack with a Trooper unit'
          const pick = g.chooseOne(self.controller, text, ids, { optional, ai: 'help', source: self.def.id })
          if (!pick) return
          // Granted before the attack, so that it ignores Sentinel
          g.grant(pick, { saboteur: true }, 'attack')
          if (!g.attackWith(pick, { power: 1 })) g.state.effects = g.state.effects.filter((e) => !(e.unit === pick && e.until === 'attack'))
          first = pick
        }
      },
    },
  },
  {
    name: 'Plans Within Plans',
    text: 'Attack with a unit. It gets [+2/+0] for this attack. You may defeat a friendly Spice token. If you do, it gets [+4/+0] instead.',
    front: {
      play: (g, self) => {
        const p = self.controller
        const pick = g.chooseOne(p, 'Plans Within Plans: attack with a unit', friendlyIds(g, self, (u) => g.canAttack(u.id)), { ai: 'help', source: self.def.id })
        if (!pick) return
        const more =
          g.spice(p) > 0 &&
          g.may(p, `Plans Within Plans: defeat a Spice token so that ${g.name(pick)} gets +4/+0 instead?`, { yes: 'Defeat a Spice token', no: 'Skip', ai: g.spice(p) > 1, source: self.def.id }) &&
          g.defeatSpice(p)
        g.attackWith(pick, { power: more ? 4 : 2 })
      },
    },
  },
  {
    name: "Smugglers' Raid",
    // Made a Spice token when played using Smuggle, which refuelled Gurney's Action: Gurney Blue
    // 58% in the 12-deck gauntlet (2026-11-22), taken out
    text: 'Attack with a unit. It gets [+2/+0] for this attack.\n[Smuggle] [[4 Cunning]]',
    front: {
      play: (g, self) => {
        const p = self.controller
        const pick = g.chooseOne(p, "Smugglers' Raid: attack with a unit", friendlyIds(g, self, (u) => g.canAttack(u.id)), { ai: 'help', source: self.def.id })
        if (pick) g.attackWith(pick, { power: 2 })
      },
    },
  },
  {
    name: 'Shigawire Snare',
    text: "[PLOT]\nExhaust up to 2 enemy units. You may defeat a friendly Spice token. If you do, choose one of those units. It can't ready this round (including during the regroup phase).",
    front: {
      play: (g, self) => {
        const p = self.controller
        const enemies = unitIds(g, (u) => g.controller(u) !== p)
        const picks = g.choose(p, 'Shigawire Snare: exhaust up to 2 enemy units', enemies, { min: 0, max: 2, ai: 'harm', source: self.def.id })
        for (const id of picks) g.exhaust(id)
        if (!picks.length || !g.spice(p)) return
        const hold =
          g.may(p, "Shigawire Snare: defeat a Spice token so that one of those units can't ready this round?", { yes: 'Defeat a Spice token', no: 'Skip', ai: g.spice(p) > 1, source: self.def.id }) &&
          g.defeatSpice(p)
        if (!hold) return
        const pick = g.chooseOne(p, "Shigawire Snare: choose a unit that can't ready this round", picks.filter((id) => g.unit(id)), { ai: 'harm', source: self.def.id })
        if (pick) {
          g.hold(pick)
          g.log(`${g.name(pick)} can't ready this round`, p)
        }
      },
    },
  },
  {
    name: 'Dust Storm',
    text: 'Give a Weakness token to each space unit. Then, if you control an [{Arrakis}] base, give a Weakness token to each enemy space unit.',
    front: {
      play: (g, self) => {
        const p = self.controller
        for (const id of unitIds(g, (u) => u.arena === 'space')) if (g.unit(id)) g.giveToken(id, 'Weakness')
        if (!g.controlsArrakis(p)) return
        for (const id of unitIds(g, (u) => u.arena === 'space' && g.controller(u) !== p)) if (g.unit(id)) g.giveToken(id, 'Weakness')
      },
    },
  },
  {
    name: 'Tanzerouft',
    text: 'Give a Weakness token to an enemy unit. If you control a [{Fremen}] unit, give a Weakness token to an enemy unit.',
    front: {
      play: (g, self) => {
        const p = self.controller
        const times = friendlyIds(g, self, (u) => g.hasTrait(u, 'Fremen')).length ? 2 : 1
        for (let k = 0; k < times; k++) {
          const pick = g.chooseOne(p, 'Tanzerouft: give a Weakness token to an enemy unit', unitIds(g, (u) => g.controller(u) !== p), { ai: 'harm', source: self.def.id })
          if (pick) g.giveToken(pick, 'Weakness')
        }
      },
    },
  },
  {
    // Chani's deck's finisher (2026-11-13): her discard pile of Fremen units turned into burn,
    // as many as she has Fremen units in play
    name: 'Chani',
    subtitle: 'Sayyadina of the Fedaykin',
    text: 'While you control an [{Arrakis}] base, this unit gains [Raid 3].\n[When Played/On Attack:] For each [{Fremen}] unit you control, you may put a [{Fremen}] unit card from your discard pile on the bottom of your deck. Deal 1 damage to an enemy base for each card put this way.',
    front: { whenPlayed: sayyadina, onAttack: sayyadina },
  },
  {
    // Paul's ultimatum: the Water of Life could end the spice. Every Spice token, both players',
    // fuels a barrage of 1-damage pings (2026-11-13)
    name: 'He Who Can Destroy a Thing',
    text: "Defeat each Spice token. For each Spice token defeated this way, deal 1 damage to a unit or base.\nUntil the end of the round, Spice tokens can't be created and bases can't be healed.",
    front: {
      play: (g, self) => {
        const p = self.controller
        let pings = 0
        for (const owner of [0, 1] as const) while (g.defeatSpice(owner, undefined, p)) pings++
        for (let left = pings; left > 0; left--) {
          const foe = enemy(g, self)
          // The AI defeats the enemy unit worth the most that the pings left can finish, else
          // hits the enemy base
          const killable = g
            .units((u) => g.controller(u) === foe && g.hp(u) - u.damage <= left)
            .sort((a, b) => g.cost(b) - g.cost(a))[0]
          const pick = g.chooseOne(p, `He Who Can Destroy a Thing: deal 1 damage to a unit or base (${left} left)`, [...unitIds(g, () => true), ...bases()], {
            ai: killable?.id ?? `base${foe}`,
            source: self.def.id,
          })
          if (pick) g.damage(pick, 1, self)
        }
        g.lockSpice()
      },
    },
  },
  {
    // Burn for Chani's deck: a Fremen card for 1 that also chips the base (2026-11-13)
    name: 'Sietch Ambush',
    text: '[PLOT]\nDeal 1 damage to a ground unit. Then, if you control a [{Fremen}] unit, deal 1 damage to an enemy base.',
    front: {
      play: (g, self) => {
        const pick = g.chooseOne(self.controller, 'Sietch Ambush: deal 1 damage to a ground unit', unitIds(g, (u) => u.arena === 'ground'), {
          ai: 'harm',
          source: self.def.id,
        })
        if (pick) g.damage(pick, 1, self)
        if (friendlyIds(g, self, (u) => g.hasTrait(u, 'Fremen')).length) g.damage(`base${1 - self.controller}`, 1, self)
      },
    },
  },
  {
    name: 'Battle of Arrakeen',
    text: 'Choose an arena. Deal 2 damage to each non-[{Fremen}] unit in that arena.',
    front: {
      play: (g, self) => {
        const p = self.controller
        const hit = (arena: string) => unitIds(g, (u) => u.arena === arena && !g.hasTrait(u, 'Fremen'))
        // The AI hits the arena with the most enemy units against its own
        const net = (arena: string) => hit(arena).reduce((sum, id) => sum + (g.controller(g.unit(id)!) === p ? -1 : 1), 0)
        const arena = g.option(p, 'Battle of Arrakeen: choose an arena', ['Ground', 'Space'], { ai: net('space') > net('ground') ? 1 : 0, source: self.def.id })
        g.together(() => {
          for (const id of hit(arena ? 'space' : 'ground')) if (g.unit(id)) g.damage(id, 2, self)
        })
      },
    },
  },
  {
    name: "Muad'Dib's Jihad",
    text: 'Defeat each unit and each Spice token. If you control an [{Arrakis}] base, create a Fremen token for each friendly non-token [{Fremen}] unit defeated this way.',
    front: {
      play: (g, self) => {
        const p = self.controller
        const fremen = friendlyIds(g, self, (u) => !g.def(u).token && g.hasTrait(u, 'Fremen'))
        // Leaders too: a defeated leader unit goes back to its leader side
        for (const id of unitIds(g, () => true)) g.defeat(id, self)
        for (const q of [0, 1] as PlayerId[]) for (const id of g.spiceIds(q)) g.defeatSpice(q, id, p)
        if (!g.controlsArrakis(p)) return
        for (const _ of fremen.filter((id) => !g.unit(id))) g.createToken(p, 'Fremen')
      },
    },
  },
  {
    name: 'Strafing Run',
    text: "Attack with a [{Vehicle}] unit. It gains: \"[On Attack:] Deal damage equal to this unit's power to an enemy ground unit.\" for this attack.",
    front: {
      play: (g, self) => {
        const p = self.controller
        const vehicles = friendlyIds(g, self, (u) => g.hasTrait(u, 'Vehicle') && g.canAttack(u.id))
        const pick = g.chooseOne(p, 'Strafing Run: attack with a Vehicle unit', vehicles, { ai: 'help', source: self.def.id })
        if (!pick) return
        g.attackWith(pick, {
          onAttack: (g, attacker) => {
            const unit = g.unit(attacker.id)
            if (!unit) return
            const amount = g.power(unit)
            const enemies = unitIds(g, (u) => g.controller(u) !== p && u.arena === 'ground')
            const target = g.chooseOne(p, `Strafing Run: deal ${amount} damage to an enemy ground unit`, enemies, { ai: 'harm', source: self.def.id })
            if (target && amount > 0) g.damage(target, amount, attacker)
          },
        })
      },
    },
  },
  {
    name: 'Shot Down',
    text: 'Defeat a non-[{Capital Ship}] space unit.',
    front: {
      play: (g, self) => {
        const targets = unitIds(g, (u) => u.arena === 'space' && !g.hasTrait(u, 'Capital Ship'))
        const pick = g.chooseOne(self.controller, 'Shot Down: defeat a non-Capital Ship space unit', targets, { ai: 'harm', source: self.def.id })
        if (pick) g.defeat(pick, self)
      },
    },
  },
  {
    name: 'The Butlerian Jihad',
    text: 'Defeat each [{Vehicle}] unit and each [{Item}] upgrade.',
    front: {
      play: (g, self) => {
        for (const id of unitIds(g, (u) => g.hasTrait(u, 'Vehicle'))) g.defeat(id, self)
        for (const unit of g.units()) for (const upgrade of unit.upgrades) if (g.def(upgrade).traits.includes('Item')) g.defeatUpgrade(upgrade.id)
      },
    },
  },
  {
    name: 'Weapons Practice',
    text: 'Give an Experience token to each of up to 3 friendly [{Trooper}] units.',
    front: {
      play: (g, self) => {
        const troopers = friendlyIds(g, self, (u) => g.hasTrait(u, 'Trooper'))
        const picks = g.choose(self.controller, 'Weapons Practice: give an Experience token to each of up to 3 friendly Trooper units', troopers, {
          min: 0,
          max: 3,
          ai: 'help',
          source: self.def.id,
        })
        for (const id of picks) g.giveToken(id, 'Experience')
      },
    },
  },
  {
    name: 'War of Assassins',
    text: 'You may defeat 2 friendly Spice tokens. If you do, defeat a unit. Otherwise, defeat a non-leader unit.',
    front: {
      play: (g, self) => {
        const p = self.controller
        const leader = g.units((u) => g.isLeader(u) && g.controller(u) !== p).length > 0
        const paid =
          g.spice(p) >= 2 &&
          g.may(p, 'War of Assassins: defeat 2 Spice tokens to be able to defeat a leader unit?', { yes: 'Defeat 2 Spice tokens', no: 'Skip', ai: leader, source: self.def.id })
        if (paid) for (let i = 0; i < 2; i++) g.defeatSpice(p)
        const pick = g.chooseOne(p, `War of Assassins: defeat a ${paid ? '' : 'non-leader '}unit`, unitIds(g, (u) => paid || !g.isLeader(u)), {
          ai: 'harm',
          source: self.def.id,
        })
        if (pick) g.defeat(pick)
      },
    },
  },
  {
    name: 'Coriolis Storm',
    text: "You may defeat a friendly Spice token. If you do, return a non-leader unit to its owner's hand. Otherwise, return a non-leader unit that costs [#6] or less to its owner's hand.",
    front: {
      play: (g, self) => {
        const p = self.controller
        const big = g.units((u) => g.controller(u) !== p && !g.isLeader(u) && g.cost(u) > 6).length > 0
        const paid =
          g.spice(p) > 0 &&
          g.may(p, "Coriolis Storm: defeat a Spice token to be able to return a unit that costs more than 6?", { yes: 'Defeat a Spice token', no: 'Skip', ai: big, source: self.def.id }) &&
          g.defeatSpice(p)
        const pick = g.chooseOne(p, "Coriolis Storm: return a non-leader unit to its owner's hand", unitIds(g, (u) => !g.isLeader(u) && (paid || g.cost(u) <= 6)), {
          ai: 'harm',
          source: self.def.id,
        })
        if (pick) g.returnToHand(pick)
      },
    },
  },
  {
    name: "Earning the Fremen's respect",
    text: 'Discard up to 3 cards from your hand and defeat any number of friendly Spice tokens. Create a [{Fremen}] token for each card discarded this way (2 for a [{Vehicle}] card) and for each Spice token defeated this way.',
    front: {
      play: (g, self) => {
        const p = self.controller
        const hand = g.player(p).hand
        // The AI keeps the 2 cards it can best play next, and throws in the rest (Vehicles first)
        const kept = [...hand].sort((a, b) => g.def(a).cost - g.def(b).cost).slice(0, 2).map((c) => c.id)
        const thrown = hand.filter((c) => !kept.includes(c.id)).sort((a, b) => Number(g.def(b).traits.includes('Vehicle')) - Number(g.def(a).traits.includes('Vehicle')))
        const picks = g.choose(p, "Earning the Fremen's respect: discard up to 3 cards from your hand", hand.map((c) => c.id), {
          min: 0,
          max: 3,
          ai: `ids:${thrown.slice(0, 3).map((c) => c.id).join(',')}`,
          source: self.def.id,
        })
        let fremen = 0
        for (const id of picks) {
          const card = hand.find((c) => c.id === id)
          if (!card) continue
          fremen += g.def(card).traits.includes('Vehicle') ? 2 : 1
          g.discard(p, id)
        }
        const counts = Array.from({ length: g.spice(p) + 1 }, (_, n) => `${n} Spice token${n === 1 ? '' : 's'}`)
        const spent = counts.length > 1 ? g.option(p, "Earning the Fremen's respect: defeat how many Spice tokens?", counts, { ai: counts.length - 1, source: self.def.id }) : 0
        for (let i = 0; i < spent; i++) g.defeatSpice(p)
        fremen += spent
        for (let i = 0; i < fremen; i++) g.createToken(p, 'Fremen')
      },
    },
  },
  // --- Constant abilities ---
  {
    name: 'Alia Atreides',
    subtitle: 'Pre-born',
    text: 'This unit gains each keyword printed on [{Fremen}] and [{Bene Gesserit}] units in your discard pile.',
    front: {
      gives: (g, self, unit) => {
        if (unit.id !== self.id) return undefined
        const keywords: Keywords = {}
        for (const card of g.player(self.controller).discard) {
          const d = g.def(card)
          if (d.type !== 'unit' || !(d.traits.includes('Fremen') || d.traits.includes('Bene Gesserit'))) continue
          for (const name of combatKeywords) if (d.keywords[name]) addKeyword(keywords, name, d.keywords[name])
        }
        return { keywords }
      },
    },
  },
  {
    name: 'Atreides Troops',
    text: 'While you control another [{Atreides}] unit, this unit gains [Restore 1].',
    front: {
      gives: (g, self, unit) => (unit.id === self.id && anotherAtreides(g, self) ? { keywords: { restore: 1 } } : undefined),
    },
  },
  {
    name: 'Chani',
    subtitle: 'Desert Guide',
    text: 'While you control an [{Arrakis}] base, this unit gains [Hidden].\nOther friendly [{Fremen}] units get [+1/+0].',
    front: {
      gives: (g, self, unit) =>
        unit.id !== self.id && g.controller(unit) === self.controller && g.hasTrait(unit, 'Fremen') ? { power: 1 } : undefined,
    },
  },
  {
    name: 'Stilgar',
    subtitle: 'Desert Commander',
    text: '[Sentinel]\n[When Played:] If you control an [{Arrakis}] base, create a Fremen token.\nWhen a friendly [{Fremen}] unit is defeated: You may heal 2 damage from a unit or base.',
    front: {
      whenPlayed: (g, self) => {
        if (g.controlsArrakis(self.controller)) g.createToken(self.controller, 'Fremen')
      },
      // Another Fremen unit, or Stilgar himself: gone from play, he heals as he's defeated
      triggersIf: { whenFriendlyDefeated: (_g, self) => !!self.otherDef?.traits.includes('Fremen') },
      whenFriendlyDefeated: (g, self) => healOne(g, self, 2, true),
      whenDefeated: (g, self) => healOne(g, self, 2, true),
    },
  },
  {
    name: "Harkonnen Heavy 'Thopter",
    text: 'Friendly [{Trooper}] units gain [Raid 1].',
    front: {
      gives: (g, self, unit) => (g.controller(unit) === self.controller && g.hasTrait(unit, 'Trooper') ? { keywords: { raid: 1 } } : undefined),
    },
  },
  {
    name: "The Emperor's Frigate",
    subtitle: 'Seat of the Padishah',
    text: '[Sentinel]\nEnemy ground units get [-1/-0] while attacking a base.\n[When Played:] Search the top 5 cards of your deck for an [{Emperor}] card, reveal it and draw it.',
    front: {
      gives: (g, self, unit) =>
        g.controller(unit) !== self.controller && unit.arena === 'ground' && g.attack?.attacker === unit.id && g.attack.target === 'base'
          ? { power: -1 }
          : undefined,
      whenPlayed: (g, self) => searchDeck(g, self, 5, (d) => d.traits.includes('Emperor'), 'an Emperor card'),
    },
  },
  {
    name: 'Count Hasimir Fenring',
    subtitle: "The Emperor's Blade",
    text: "[Ambush]\nWhile attacking, this unit deals combat damage before the defender.\nThis unit can't attack units named Paul Atreides.\n[When Played:] Create a Spy token.",
    front: {
      whenPlayed: (g, self) => g.createToken(self.controller, 'Spy'),
      gives: (_g, self, unit) => (unit.id === self.id ? { keywords: { firstStrike: true } } : undefined),
      cantAttack: (g, _self, target) => g.def(target).name === 'Paul Atreides',
    },
  },
  {
    name: 'Ginaz Swordmaster',
    text: '[Ambush]\n[On Attack:] If you control another [{Ginaz}] unit, this unit deals its combat damage before the defender.',
    front: {
      onAttack: (g, self) => {
        if (friendlyIds(g, self, (u) => u.id !== self.id && g.hasTrait(u, 'Ginaz')).length) g.grant(self.id, { firstStrike: true }, 'attack')
      },
    },
  },

  // --- Upgrades ---
  {
    name: 'Litany Against Fear',
    text: "Attach to a non-[{Vehicle}] unit.\nAttached unit can't be defeated by enemy card abilities.",
    front: { cantBeDefeatedByEnemies: true },
  },
  {
    name: 'Stillsuit',
    text: "Attach to a non-[{Vehicle}] unit.\nAttached unit gains [Restore 1], or [Restore 2] instead if it's a [{Fremen}] unit.",
    front: {
      gives: (g, self, unit) => (unit.id === self.attachedTo ? { keywords: { restore: g.hasTrait(unit, 'Fremen') ? 2 : 1 } } : undefined),
    },
  },
  {
    name: 'Atreides Kindjal',
    text: 'Attach to a non-[{Vehicle}] unit.\nAttached unit gains [Saboteur].',
    front: {
      gives: (_g, self, unit) => (unit.id === self.attachedTo ? { keywords: { saboteur: true } } : undefined),
    },
  },
  {
    name: 'Sworn Sword',
    text: 'Attach to a non-[{Vehicle}] unit.\nAttached unit gains [Sentinel] and the [{Atreides}] trait.\n[When Played:] If attached unit has the [{Atreides}] trait printed on it, give an Experience token to it.',
    front: {
      gives: (_g, self, unit) => (unit.id === self.attachedTo ? { keywords: { sentinel: true }, traits: ['Atreides'] } : undefined),
      whenPlayed: (g, self) => {
        const unit = self.other ? g.unit(self.other) : undefined
        if (unit && g.def(unit).traits.includes('Atreides')) g.giveToken(unit.id, 'Experience')
      },
    },
  },
  {
    name: 'Fedaykin Oath',
    text: 'Attach to a non-[{Vehicle}] unit.\nAttached unit gains [Sentinel] and: "[When Defeated:] Create a Fremen token."',
    front: {
      gives: (_g, self, unit) => (unit.id === self.attachedTo ? { keywords: { sentinel: true } } : undefined),
      attachedWhenDefeated: (g, self) => {
        g.createToken(self.controller, 'Fremen')
      },
    },
  },
  {
    // Burn for Chani's deck: a Fremen weapon whose unit chips the base each attack (2026-11-13)
    name: 'Maula Pistol',
    text: 'Attach to a non-[{Vehicle}] unit.\nAttached unit gains: "[On Attack:] Deal 1 damage to an enemy base."',
    front: {
      attachedOnAttack: (g, self) => {
        g.damage(`base${1 - self.controller}`, 1, self)
      },
    },
  },
  {
    name: 'Crysknife',
    text: 'Attach to a non-[{Vehicle}] unit.\n[When Played:] Deal 1 damage to a ground unit.\nYou may play this upgrade from your discard pile if you attach it to a [{Fremen}] unit.',
    front: {
      whenPlayed: (g, self) => {
        const pick = g.chooseOne(self.controller, 'Crysknife: deal 1 damage to a ground unit', unitIds(g, (u) => u.arena === 'ground'), {
          ai: 'harm',
          source: self.def.id,
        })
        if (pick) g.damage(pick, 1, self)
      },
      discardPlay: (g, _self, unit) => !!unit && g.hasTrait(unit, 'Fremen'),
    },
  },
  {
    name: 'Gom Jabbar',
    text: 'Attach to a non-[{Vehicle}], non-leader unit.\n[When Played:] Exhaust attached unit.\nAttached unit gains: "This unit doesn\'t ready during the regroup phase unless its controller discards a card from their hand."',
    front: {
      // Defeat unless they discard each time it exhausted until 2026-11-23 (user: it stays
      // exhausted instead, unless they discard to ready it)
      whenPlayed: (g, self) => {
        if (self.other) g.exhaust(self.other)
      },
      regroupStart: (g, self) => {
        const unit = self.attachedTo ? g.unit(self.attachedTo) : undefined
        if (!unit?.exhausted) return
        const p = g.controller(unit)
        // The AI pays for a unit worth more than the card it gives up
        const ready =
          g.player(p).hand.length > 0 &&
          g.may(p, `Gom Jabbar: discard a card from your hand so ${g.name(unit.id)} readies?`, {
            yes: 'Discard a card',
            no: 'It stays exhausted',
            ai: g.player(p).hand.length >= 2 && g.def(unit).cost >= 3,
            source: self.def.id,
          })
        if (ready) g.discardChosen(p, 1, 'Gom Jabbar: choose a card to discard', self.def.id)
        else g.hold(unit.id)
      },
    },
  },
  {
    name: 'Gene Manipulation',
    text: '[When Played:] Choose a card in your discard pile that shares a Trait with attached unit. Attached unit gains a [keyword] printed on that card.',
    front: {
      whenPlayed: (g, self) => {
        const unit = self.other ? g.unit(self.other) : undefined
        if (!unit) return
        const traits = g.traits(unit)
        const printed = (card: { def: string }) => combatKeywords.filter((name) => g.def(card).keywords[name])
        const cards = g
          .player(self.controller)
          .discard.filter((c) => g.def(c).traits.some((t) => traits.includes(t)) && printed(c).length)
          .map((c) => c.id)
        const pick = g.chooseOne(self.controller, `Gene Manipulation: choose a card in your discard pile that shares a trait with ${g.name(unit.id)}`, cards, {
          ai: 'best',
          source: self.def.id,
        })
        if (!pick) return
        const card = g.card(pick)!
        const names = printed(card)
        const which = names.length > 1 ? g.option(self.controller, `Gene Manipulation: ${g.name(unit.id)} gains…`, names.map(keywordLabel(card, g)), { source: self.def.id }) : 0
        const name = names[which]
        const keywords: Keywords = {}
        addKeyword(keywords, name, g.def(card).keywords[name])
        g.grant(unit.id, keywords, 'source', self.id)
        g.log(`${g.name(unit.id)} gains ${keywordLabel(card, g)(name)}`, self.controller)
      },
    },
  },
  {
    name: 'Black Market Fence',
    text: '[When Played:] You may take control of a non-unique [{Item}] upgrade or a token upgrade and attach it to a friendly unit.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const upgrades = g.upgrades().filter((u) => u.unit && (g.def(u).token || (!g.def(u).unique && g.hasTrait(u, 'Item'))))
        // The AI takes what helps it from an enemy unit
        const good = upgrades.find((u) => u.controller !== p && g.def(u).name !== 'Weakness')
        const pick = g.chooseOne(p, 'Black Market Fence: you may take an Item or token upgrade', upgrades.map((u) => u.id), {
          optional: true,
          ai: good?.id ?? 'none',
          source: self.def.id,
        })
        if (!pick) return
        const to = g.chooseOne(p, `Black Market Fence: attach ${g.def(upgrades.find((u) => u.id === pick)!).name} to a friendly unit`, friendlyIds(g, self), {
          ai: 'help',
          source: self.def.id,
        })
        if (to) g.moveUpgrade(pick, to)
      },
    },
  },

  // --- Searching the deck, playing from the discard pile ---
  {
    name: 'Bene Gesserit Shuttle',
    text: '[When Played:] Search the top 5 cards of your deck for a [{Bene Gesserit}] unit, reveal it and draw it.',
    front: {
      whenPlayed: (g, self) => searchDeck(g, self, 5, (d) => d.type === 'unit' && d.traits.includes('Bene Gesserit'), 'a Bene Gesserit unit'),
    },
  },
  {
    name: 'Harkonnen Sergeant',
    text: '[When Played:] Search the top 5 cards of your deck for a [{Trooper}] unit, reveal it and draw it. You may play it now. It costs [1] less.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const found = searchDeck(g, self, 5, (d) => d.type === 'unit' && d.traits.includes('Trooper'), 'a Trooper unit')
        if (found) g.mayPlay(p, found, `Harkonnen Sergeant: play ${g.name(found)} now, for 1 less?`, { discount: 1, source: self.def.id })
      },
    },
  },
  {
    name: 'Sardaukar Legion',
    text: 'As an additional cost to play this unit, defeat a friendly Spice token.\n[When Played:] Search the top 10 cards of your deck for any number of [{Sardaukar}] units and reveal them. You may defeat up to 2 friendly Spice tokens. Play any number of the revealed units with a combined cost of [#4] or less for each Spice token defeated this way, for free, ignoring their additional costs.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const top = g.top(p, 10)
        const revealed = top.filter((c) => g.def(c).type === 'unit' && g.hasTrait(c, 'Sardaukar'))
        if (revealed.length) g.reveal(p, revealed.map((c) => c.id), self)
        else g.log('Sardaukar Legion finds no Sardaukar unit', p)
        // The cost each Spice token buys, as the card says it
        const per = Number(self.def.text?.match(/combined cost of \[#(\d+)\]/)?.[1] ?? 3)
        if (revealed.length && g.spice(p)) {
          const counts = Array.from({ length: Math.min(2, g.spice(p)) + 1 }, (_, n) => `${n} (up to ${per * n} cost)`)
          const spent = g.option(p, 'Sardaukar Legion: defeat how many Spice tokens?', counts, { ai: counts.length - 1, source: self.def.id })
          for (let i = 0; i < spent; i++) g.defeatSpice(p)
          let budget = per * spent
          for (;;) {
            const ids = revealed
              .filter((c) => g.def(c).cost <= budget && g.canPlay(p, c.id, { free: true, ignoreAdditional: true }))
              .map((c) => c.id)
            const pick = g.chooseOne(p, `Sardaukar Legion: you may play a revealed unit (up to ${budget} cost left)`, ids, {
              optional: true,
              ai: 'best',
              source: self.def.id,
              // The cards searched still in the deck
              seen: top.map((c) => c.id).filter((id) => g.player(p).deck.some((c) => c.id === id)),
            })
            if (!pick) break
            budget -= g.def(g.card(pick)!).cost
            g.playCard(p, pick, { free: true, ignoreAdditional: true })
          }
        }
        // The cards searched and left go to the bottom of the deck
        g.shuffleToBottom(p, top.map((c) => c.id))
      },
    },
  },
  {
    name: 'Shaddam IV',
    subtitle: 'Lion Throne',
    text: '[When Played:] Create 2 Spice tokens.\n[When Played/On Attack:] You may defeat any number of friendly Spice tokens. For each one, choose one (you may choose the same option more than once):\n• Deal 3 damage to an enemy unit.\n• Deal 1 damage to an enemy base.\n• Give 2 Experience tokens to a friendly unit with no upgrades.',
    front: {
      whenPlayed: (g, self) => {
        g.createSpice(self.controller, 2)
        lionThrone(g, self)
      },
      onAttack: (g, self) => lionThrone(g, self),
    },
  },
  {
    name: 'Carryall',
    text: '[When Played/On Attack:] You may play a ground [{Vehicle}] unit from your discard pile that was defeated this phase and costs [#5] or less for free.',
    front: {
      whenPlayed: (g, self) => carryall(g, self),
      onAttack: (g, self) => carryall(g, self),
    },
  },
  {
    name: 'Harkonnen Drop Ship',
    text: '[When Played:] You may play up to 2 [{Trooper}] units that cost [#2] or less from your discard pile for free.',
    front: {
      whenPlayed: (g, self) => dropShip(g, self),
    },
  },
  {
    name: "Paul's 'Thopter",
    subtitle: 'Into the Storm',
    text: '[When Defeated:] You may play an [{Atreides}] ground unit that costs [#2] or less from your discard pile for free.',
    front: {
      whenDefeated: (g, self) =>
        playFromDiscard(g, self, "Paul's 'Thopter: you may play an Atreides ground unit that costs 2 or less from your discard pile", (d) =>
          d.type === 'unit' && d.arena === 'ground' && d.traits.includes('Atreides') && d.cost <= 2,
        ),
    },
  },
  {
    name: 'Spice-Sworn Blade',
    text: 'You may play this unit from your hand or discard pile for free by defeating a friendly Spice token.',
    front: { spicePlay: true },
  },
  {
    name: 'CHOAM Dividend',
    text: 'While playing this event, you may defeat a friendly Spice token. If you do, it costs [1] less.\nPut this event into play as a resource.',
    front: { spiceReduces: 1, toResources: true, play: () => {} },
  },
  {
    name: 'Ixian No-Ship',
    text: '[Hidden]\n[When Played/On Attack:] You may play a ground unit that costs [#3] or less from your hand. It gains [Ambush] for this phase.',
    front: {
      whenPlayed: (g, self) => noShipLanding(g, self),
      onAttack: (g, self) => noShipLanding(g, self),
    },
  },
  {
    name: 'CHOAM Spice Freighter',
    text: '[Sentinel]\n[When Defeated:] Create 2 Spice tokens.',
    front: {
      whenDefeated: (g, self) => {
        g.createSpice(self.controller, 2)
      },
    },
  },
  {
    name: 'Frigate in Harkonnen Livery',
    text: '[PLOT]\n[When Played:] You may attack with a friendly ground [{Trooper}] unit. It gets [+2/+0] for this attack.',
    front: {
      // Readied the Trooper with +2/+0 for the phase until 2026-11-23 (it won 20 points more
      // than the card it replaced in the pool gauntlet)
      whenPlayed: (g, self) => {
        const troopers = friendlyIds(g, self, (u) => u.arena === 'ground' && g.hasTrait(u, 'Trooper') && g.canAttack(u.id))
        const pick = g.chooseOne(self.controller, 'Frigate in Harkonnen Livery: you may attack with a friendly ground Trooper unit (+2/+0)', troopers, {
          optional: true,
          ai: 'help',
          source: self.def.id,
        })
        if (pick) g.attackWith(pick, { power: 2 })
      },
    },
  },
  {
    name: 'Weapons Courier',
    text: '[When Played:] Give an Experience token to a friendly ground unit.',
    front: {
      whenPlayed: (g, self) => {
        const ground = friendlyIds(g, self, (u) => u.arena === 'ground')
        const pick = g.chooseOne(self.controller, 'Weapons Courier: give an Experience token to a friendly ground unit', ground, { ai: 'help', source: self.def.id })
        if (pick) g.giveToken(pick, 'Experience')
      },
    },
  },
  {
    name: 'Atreides Frigate',
    subtitle: 'Ducal Flagship',
    text: '[When Played:] Give an Experience token to each of up to 3 friendly ground units.',
    front: {
      whenPlayed: (g, self) => {
        const ground = friendlyIds(g, self, (u) => u.arena === 'ground')
        const picks = g.choose(self.controller, 'Atreides Frigate: give an Experience token to each of up to 3 friendly ground units', ground, {
          min: 0,
          max: 3,
          ai: 'help',
          source: self.def.id,
        })
        for (const id of picks) g.giveToken(id, 'Experience')
      },
    },
  },
  {
    name: 'Mercenary Strike Fighter',
    text: '[When Played:] You may defeat a friendly Spice token. If you do, deal 2 damage to a unit.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const enemies = unitIds(g, (u) => g.controller(u) !== p)
        // No question without a Spice token to defeat or a unit to damage
        if (!g.spice(p) || !unitIds(g, () => true).length) return
        const pay =
          g.may(p, 'Mercenary Strike Fighter: defeat a Spice token to deal 2 damage to a unit?', { yes: 'Defeat a Spice token', no: 'Skip', ai: enemies.length > 0, source: self.def.id }) &&
          g.defeatSpice(p)
        if (!pay) return
        const pick = g.chooseOne(p, 'Mercenary Strike Fighter: deal 2 damage to a unit', unitIds(g, () => true), { ai: 'harm', source: self.def.id })
        if (pick) g.damage(pick, 2, self)
      },
    },
  },
  {
    name: 'Commandeered Harkonnen Frigate',
    text: '[When Played:] Deal damage to an enemy ground unit equal to the number of friendly [{Fremen}] ground units.',
    front: {
      // All of it to one unit. The AI defeats the enemy ground unit worth the most that it can
      // finish, else hits the one worth the most.
      whenPlayed: (g, self) => {
        const p = self.controller
        const amount = friendlyIds(g, self, (u) => u.arena === 'ground' && g.hasTrait(u, 'Fremen')).length
        if (!amount) return
        const enemies = g.units((u) => g.controller(u) !== p && u.arena === 'ground')
        const byWorth = [...enemies].sort((a, b) => g.cost(b) - g.cost(a))
        const target = byWorth.find((u) => g.hp(u) - u.damage <= amount) ?? byWorth[0]
        const pick = g.chooseOne(p, `Commandeered Harkonnen Frigate: deal ${amount} damage to an enemy ground unit`, enemies.map((u) => u.id), {
          ai: target?.id ?? 'harm',
          source: self.def.id,
        })
        if (pick) g.damage(pick, amount, self)
      },
    },
  },
  {
    name: "Planetologist's Survey Craft",
    text: '[On Attack:] Heal 2 damage from a friendly ground unit or your base.',
    front: {
      onAttack: (g, self) => {
        const p = self.controller
        const targets = [...friendlyIds(g, self, (u) => u.arena === 'ground'), `base${p}`]
        const pick = g.chooseOne(p, "Planetologist's Survey Craft: heal 2 damage from a friendly ground unit or your base", targets, { ai: 'help', source: self.def.id })
        if (pick) g.heal(pick, 2, self)
      },
    },
  },
  {
    name: 'Guild Heighliner',
    text: '[Sentinel]\nAs you play this unit, you may defeat any number of friendly Spice tokens. It costs [1] less for each Spice token defeated this way.\n[When Played:] Search the top 8 cards of your deck for any number of ground units with a combined cost of [#8] or less and play them for free. They gain [Ambush] for this phase.',
    front: {
      spiceReduces: 99,
      whenPlayed: (g, self) => {
        const p = self.controller
        const top = g.top(p, 8)
        let budget = 8
        for (;;) {
          // The cards searched still in the deck, those it may play among them
          const left = top.map((c) => c.id).filter((id) => g.player(p).deck.some((c) => c.id === id))
          const ids = left.filter((id) => {
            const d = g.def(g.card(id)!)
            return d.type === 'unit' && d.arena === 'ground' && d.cost <= budget && g.canPlay(p, id, { free: true })
          })
          if (!ids.length) {
            if (budget === 8) g.log('Guild Heighliner finds no ground unit to play', p)
            break
          }
          const pick = g.chooseOne(p, `Guild Heighliner: you may play a ground unit from the top 8 cards of your deck for free (up to ${budget} cost left)`, ids, {
            optional: true,
            ai: 'best',
            source: self.def.id,
            seen: left,
          })
          if (!pick) break
          budget -= g.def(g.card(pick)!).cost
          // Ambush before it enters play, so it may attack as it does
          g.grant(pick, { ambush: true }, 'phase')
          g.playCard(p, pick, { free: true })
        }
        // The cards searched and left go to the bottom of the deck
        g.shuffleToBottom(p, top.map((c) => c.id))
      },
    },
  },
  {
    name: 'Princess Irulan',
    subtitle: 'Imperial Chronicler',
    text: '[Restore 1]\n[When Played:] You may put 3 [{Bene Gesserit}] cards from your discard pile on the bottom of your deck in any order. If you do, put the top card of your deck into play as a resource.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const cards = g.player(p).discard.filter((c) => g.hasTrait(c, 'Bene Gesserit')).map((c) => c.id)
        if (cards.length < 3) return
        if (!g.may(p, 'Princess Irulan: put 3 Bene Gesserit cards from your discard pile on the bottom of your deck to gain a resource?', { yes: 'Do it', no: 'Skip', source: self.def.id }))
          return
        const picks = g.choose(p, 'Princess Irulan: choose 3 Bene Gesserit cards, in the order they go to the bottom', cards, { min: 3, max: 3, ai: 'cheap', source: self.def.id })
        for (const id of picks) g.discardToBottom(p, id)
        g.resourceFromDeck(p)
      },
    },
  },
  {
    name: 'Sietch Reverend Mother',
    text: '[When Played:] Choose a [{Fremen}] or [{Bene Gesserit}] unit in your discard pile other than a Sietch Reverend Mother. Use its [When Played] ability as if it were this unit\'s.\n[When Defeated:] Return another [{Fremen}] or [{Bene Gesserit}] unit from your discard pile to your hand.',
    front: {
      whenPlayed: (g, self) => {
        const ids = g
          .player(self.controller)
          .discard.filter((c) => isFremenOrSister(g, c) && g.def(c).name !== 'Sietch Reverend Mother' && abilitiesOf(g.def(c), 'front').whenPlayed)
          .map((c) => c.id)
        const pick = g.chooseOne(self.controller, "Sietch Reverend Mother: choose a unit in your discard pile to use its When Played ability", ids, {
          ai: 'best',
          source: self.def.id,
        })
        if (!pick) return
        const card = g.def(g.card(pick)!)
        g.log(`Sietch Reverend Mother uses ${card.name}'s When Played ability`, self.controller)
        abilitiesOf(card, 'front').whenPlayed?.(g, self)
      },
      whenDefeated: (g, self) => {
        const ids = g
          .player(self.controller)
          .discard.filter((c) => c.id !== self.id && isFremenOrSister(g, c))
          .map((c) => c.id)
        const pick = g.chooseOne(self.controller, 'Sietch Reverend Mother: return a Fremen or Bene Gesserit unit from your discard pile to your hand', ids, {
          ai: 'best',
          source: self.def.id,
        })
        if (pick) g.fromDiscard(self.controller, pick)
      },
    },
  },
  {
    name: 'Scout',
    text: "[When Played:] You may return another friendly non-leader unit that costs [#2] or less and isn't named Scout to its owner's hand. If you do, you may play it. It costs [1] less.",
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const ids = friendlyIds(g, self, (u) => u.id !== self.id && !g.isLeader(u) && g.cost(u) <= 2 && g.def(u).name !== 'Scout')
        const pick = g.chooseOne(p, "Scout: you may return another friendly unit that costs 2 or less to its owner's hand", ids, {
          optional: true,
          ai: 'none',
          source: self.def.id,
        })
        if (!pick) return
        g.returnToHand(pick)
        g.mayPlay(p, pick, `Scout: play ${g.name(pick)} again, for 1 less?`, { discount: 1, source: self.def.id })
      },
    },
  },

  // --- Combat ---
  {
    name: 'Stunner Dart',
    text: 'Exhaust a unit.\n[Smuggle] [[1 Cunning]]',
    front: {
      play: (g, self) => {
        const pick = g.chooseOne(self.controller, 'Stunner Dart: exhaust a unit', unitIds(g, (u) => !u.exhausted), { ai: 'harm', source: self.def.id })
        if (pick) g.exhaust(pick)
      },
    },
  },
  {
    name: 'Amtal Rule',
    text: "Attack with a ground unit, even if it's exhausted. It can't attack bases for this attack. If it's a [{Ginaz}] unit, it deals its combat damage before the defender.",
    front: {
      play: (g, self) => {
        const pick = g.chooseOne(self.controller, 'Amtal Rule: attack with a ground unit, even if it is exhausted', friendlyIds(g, self, (u) => u.arena === 'ground' && g.canAttack(u.id, { exhausted: true, noBases: true })), {
          ai: 'help',
          source: self.def.id,
        })
        if (!pick) return
        g.attackWith(pick, { exhausted: true, noBases: true, firstStrike: g.hasTrait(g.unit(pick)!, 'Ginaz') })
      },
    },
  },
  {
    name: 'Duncan Idaho',
    subtitle: 'Swordmaster of the Ginaz',
    text: '[Sentinel]\n[When Defeated:] If this unit was defending and you control Paul Atreides or Lady Jessica, you may defeat the attacking unit.',
    front: {
      whenDefeated: (g, self) => {
        const attacker = self.attack?.target === self.id ? g.unit(self.attack.attacker) : undefined
        if (!attacker || !controlsNamed(g, self.controller, ['Paul Atreides', 'Lady Jessica'])) return
        if (g.may(self.controller, `Duncan Idaho: defeat ${g.name(attacker.id)}?`, { yes: 'Defeat it', no: 'Skip', source: self.def.id })) g.defeat(attacker.id)
      },
    },
  },
  {
    name: 'Hunter Seeker',
    text: '[PLOT]\n[When an enemy ground unit attacks:] Defeat this unit. If you do, deal 3 damage to the attacking unit.',
    front: {
      whenEnemyAttacks: (g, self) => {
        const attacker = self.other ? g.unit(self.other) : undefined
        if (!attacker || attacker.arena !== 'ground' || !g.unit(self.id)) return
        g.defeat(self.id)
        if (!g.unit(self.id)) g.damage(attacker.id, 3, self)
      },
    },
  },
  {
    name: 'Prana-Bindu Adept',
    text: "[Sentinel]\nWhen this unit is attacked: Discard the top card of your deck. If it's a [{Bene Gesserit}] card, the attacking unit gets [-2/-0] for this attack.",
    front: {
      whenDefending: (g, self) => {
        const [top] = g.top(self.controller, 1)
        if (!top) return
        g.mill(self.controller, top.id)
        if (g.hasTrait(top, 'Bene Gesserit') && self.other && g.unit(self.other)) g.buff(self.other, -2, 0, 'attack')
      },
    },
  },
  {
    name: 'Shai-Hulud',
    text: "[Overwhelm]\n[When Played:] If you control an [{Arrakis}] base, return each non-leader [{Fremen}] unit to its owner's hand. Then defeat each other ground unit that isn't a [{Fremen}] unit.\n[When this unit completes an attack:] Return it to the bottom of its owner's deck.",
    front: {
      whenPlayed: (g, self) => {
        if (!g.controlsArrakis(self.controller)) return
        for (const id of unitIds(g, (u) => !g.isLeader(u) && g.hasTrait(u, 'Fremen'))) g.returnToHand(id)
        for (const id of unitIds(g, (u) => u.id !== self.id && u.arena === 'ground' && !g.hasTrait(u, 'Fremen'))) g.defeat(id, self)
      },
      afterAttack: (g, self) => g.toDeckBottom(self.id),
    },
  },
  {
    name: 'Fremen Worm Riders',
    text: "[Overwhelm]\nWhile you control an [{Arrakis}] base, this unit gains [Ambush].\n[When Defeated:] Put this card on the bottom of its owner's deck.",
    front: {
      whenDefeated: (g, self) => {
        for (const p of [0, 1] as PlayerId[]) if (g.player(p).discard.some((c) => c.id === self.id)) g.discardToBottom(p, self.id)
        g.log("Fremen Worm Riders go to the bottom of their owner's deck", self.controller)
      },
    },
  },
  {
    name: 'Rabban\'s Gunship',
    subtitle: 'Fist of the Beast',
    text: '[When you play a [{Harkonnen}] unit (including this one):] You may deal 1 damage to a friendly unit. If you do, deal 2 damage to a ground unit or base.',
    front: {
      // Itself too as it is played: a "When you play" triggers on its own play
      whenYouPlay: (g, self) => {
        if (self.otherDef?.type === 'unit' && self.otherDef.traits.includes('Harkonnen')) gunship(g, self)
      },
    },
  },
  {
    name: 'The Baron\'s Wrath',
    text: '[PLOT]\nYou may defeat any number of friendly Spice tokens and friendly [{Harkonnen}] units. Deal X damage divided as you choose among any number of units. X is the number of friendly [{Harkonnen}] units, plus 2 for each Spice token and unit defeated this way.',
    front: {
      play: (g, self) => {
        const p = self.controller
        const counts = Array.from({ length: g.spice(p) + 1 }, (_, n) => `${n} Spice token${n === 1 ? '' : 's'}`)
        const spice = counts.length > 1 ? g.option(p, "The Baron's Wrath: defeat how many Spice tokens?", counts, { ai: counts.length - 1, source: self.def.id }) : 0
        for (let i = 0; i < spice; i++) g.defeatSpice(p)
        const harkonnen = friendlyIds(g, self, (u) => g.hasTrait(u, 'Harkonnen'))
        const fallen = g.choose(p, "The Baron's Wrath: defeat any number of friendly Harkonnen units", harkonnen, { min: 0, max: harkonnen.length, ai: 'none', source: self.def.id })
        for (const id of fallen) g.defeat(id)
        let left = friendlyIds(g, self, (u) => g.hasTrait(u, 'Harkonnen')).length + 2 * (spice + fallen.length)
        g.log(`The Baron's Wrath: ${left} damage to deal`, p)
        while (left > 0) {
          const target = g.chooseOne(p, `The Baron's Wrath: choose a unit to deal damage to (${left} left)`, unitIds(g, () => true), {
            ai: 'harm',
            source: self.def.id,
          })
          if (!target) return
          const amounts = Array.from({ length: left }, (_, i) => String(i + 1))
          const unit = g.unit(target)!
          const lethal = Math.min(left, Math.max(1, g.hp(unit) - unit.damage))
          const amount = amounts.length > 1 ? Number(amounts[g.option(p, `The Baron's Wrath: how much damage to ${g.name(target)}?`, amounts, { ai: lethal - 1, source: self.def.id })]) : 1
          g.damage(target, amount, self)
          left -= amount
        }
      },
    },
  },

  // --- Hands and decks ---
  {
    name: 'Imperial Spy',
    text: "[Hidden]\n[PLOT]\n[When Played/On Attack:] Look at the top card of an opponent's deck. You may put it on the bottom of their deck or discard it.",
    front: {
      whenPlayed: (g, self) => imperialSpy(g, self),
      onAttack: (g, self) => imperialSpy(g, self),
    },
  },
  {
    name: 'Lady Jessica',
    subtitle: 'Mother of the Kwisatz Haderach',
    text: "[Restore 3]\n[When Played/On Attack:] Look at an opponent's hand and choose a card in it. This phase, they can't play cards with that name. Draw a card.",
    front: {
      whenPlayed: (g, self) => nameACard(g, self),
      onAttack: (g, self) => nameACard(g, self),
    },
  },
  {
    name: 'The Voice',
    text: "Look at an opponent's hand and choose a card in it. This phase, they can't play cards with that name. Draw a card.",
    front: { play: (g, self) => nameACard(g, self) },
  },
  {
    name: 'Reverend Mother Mohiam',
    subtitle: "The Emperor's Truthsayer",
    text: "Opponents play with their hands revealed.\n[When Played:] Discard any number of [{Bene Gesserit}] cards from your hand. For each card discarded this way, choose a card in each opponent's hand. They discard it.",
    front: {
      revealsHands: true,
      whenPlayed: (g, self) => {
        const p = self.controller
        const foe = enemy(g, self)
        const hand = g.player(p).hand.filter((c) => g.def(c).traits.includes('Bene Gesserit')).map((c) => c.id)
        const mine = g.choose(p, 'Reverend Mother Mohiam: discard any number of Bene Gesserit cards from your hand; they discard one for each', hand, {
          min: 0,
          max: hand.length,
          ai: 'none',
          source: self.def.id,
        })
        for (const id of mine) g.discard(p, id)
        for (let i = 0; i < mine.length; i++) {
          const pick = g.chooseOne(p, `Reverend Mother Mohiam: choose a card in ${g.player(foe).name}'s hand to discard`, g.player(foe).hand.map((c) => c.id), {
            ai: 'best',
            source: self.def.id,
          })
          if (pick) g.discard(foe, pick)
        }
      },
    },
  },
  {
    name: 'Paul Atreides',
    subtitle: "Muad'Dib",
    text: 'While you control an [{Arrakis}] base, each friendly [{Fremen}] unit gets [+1/+0] and gains [Ambush].\n[When Played:] Create 2 Fremen tokens.',
    front: {
      // Himself included, and the tokens he creates: each may attack an enemy unit as it enters
      gives: (g, self, unit) =>
        g.controller(unit) === self.controller && g.hasTrait(unit, 'Fremen') && g.controlsArrakis(self.controller)
          ? { power: 1, keywords: { ambush: true } }
          : undefined,
      whenPlayed: (g, self) => {
        for (let i = 0; i < 2; i++) g.createToken(self.controller, 'Fremen')
      },
    },
  },
  {
    name: 'The Sleeper Has Awakened',
    text: 'Defeat a friendly unit. For this phase, you may play a unit with the same name as that unit from your discard pile for free. It gains "[When Played:] Ready this unit."',
    front: {
      play: (g, self) => {
        const p = self.controller
        const pick = g.chooseOne(p, 'The Sleeper Has Awakened: defeat a friendly unit', friendlyIds(g, self), { ai: rebirth(g, p), source: self.def.id })
        if (!pick) return
        const name = g.def(g.unit(pick)!).name
        g.defeat(pick, self)
        g.awaken(p, name)
      },
    },
  },
  {
    name: 'Paul Atreides',
    subtitle: 'Usul',
    text: "While you control an [{Arrakis}] base, this unit gains [Hidden].\n[On Attack:] Look at the top card of your deck. You may discard it. If you do and it's a [{Fremen}] card, this unit gets [+2/+0] for this attack.",
    front: {
      onAttack: (g, self) => {
        const [top] = g.top(self.controller, 1)
        if (!top) return
        const fremen = g.hasTrait(top, 'Fremen')
        const discard = g.option(self.controller, 'Paul Atreides: discard the top card of your deck?', ['Leave it on top', 'Discard it'], {
          ai: fremen ? 1 : 0,
          source: self.def.id,
          card: top.def,
        })
        if (discard !== 1) return
        g.mill(self.controller, top.id)
        if (fremen) g.buff(self.id, 2, 0, 'attack')
      },
    },
  },

  // --- Taking control ---
  {
    name: 'Lady Margot Fenring',
    subtitle: 'Agent of the Sisterhood',
    text: '[When Played/On Attack:] Choose an enemy non-leader unit. You may discard a card from your hand. If you do and it costs [#4] or less, take control of it. Otherwise, exhaust it. At the start of the regroup phase, its owner takes control of it.',
    front: {
      whenPlayed: (g, self) => margot(g, self),
      onAttack: (g, self) => margot(g, self),
    },
  },
  {
    name: 'Seduction',
    text: 'Choose an enemy non-leader unit. If it costs the same as or less than a friendly [Bene Gesserit] unit, take control of it and ready it. Otherwise, exhaust it. At the start of the regroup phase, its owner takes control of it.',
    front: {
      play: (g, self) => {
        const p = self.controller
        const target = g.chooseOne(p, 'Seduction: choose an enemy non-leader unit', unitIds(g, (u) => g.controller(u) !== p && !g.isLeader(u)), {
          ai: 'harm',
          source: self.def.id,
        })
        if (!target) return
        const unit = g.unit(target)!
        const sisters = g.units((u) => g.controller(u) === p && g.hasTrait(u, 'Bene Gesserit'))
        if (sisters.some((u) => g.cost(u) >= g.cost(unit))) {
          g.takeControl(target, p, true)
          g.ready(target)
        } else g.exhaust(target)
      },
    },
  },
  {
    name: 'Worm Signs',
    text: 'If you control an [{Arrakis}] base, choose a non-[{Fremen}] non-leader ground unit. Its controller chooses one:\n• Return it to its owner\'s hand.\n• Defeat it when the next regroup phase starts.',
    front: {
      play: (g, self) => {
        if (!g.controlsArrakis(self.controller)) return
        const target = g.chooseOne(self.controller, 'Worm Signs: choose a non-Fremen non-leader ground unit', unitIds(g, (u) => u.arena === 'ground' && !g.isLeader(u) && !g.hasTrait(u, 'Fremen')), {
          ai: 'harm',
          source: self.def.id,
        })
        if (!target) return
        const owner = g.controller(g.unit(target)!)
        const choice = g.option(owner, `Worm Signs: ${g.name(target)}…`, ["Return it to its owner's hand", 'Defeat it when the next regroup phase starts'], {
          ai: 0,
          source: self.def.id,
        })
        if (choice === 0) g.returnToHand(target)
        else {
          g.doom(target)
          g.log(`${g.name(target)} will be defeated when the regroup phase starts`, owner)
        }
      },
    },
  },

  // --- Choices ---
  {
    name: 'Bene Gesserit Sister',
    text: '[Restore 1]\n[When Played:] Choose one:\n• Deal 2 damage to a unit.\n• The next [{Bene Gesserit}] card you play this phase costs [2] less.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const enemies = unitIds(g, (u) => g.controller(u) !== p)
        const choice = g.option(p, 'Bene Gesserit Sister: choose one', ['Deal 2 damage to a unit', 'The next Bene Gesserit card you play this phase costs 2 less'], {
          ai: enemies.length ? 0 : 1,
          source: self.def.id,
        })
        if (choice === 1) return g.discountNext(p, 'Bene Gesserit', 2)
        const pick = g.chooseOne(p, 'Bene Gesserit Sister: deal 2 damage to a unit', unitIds(g, () => true), { ai: 'harm', source: self.def.id })
        if (pick) g.damage(pick, 2, self)
      },
    },
  },
  {
    name: 'Family Atomics',
    text: '[PLOT]\nChoose one:\n• Defeat an upgrade. If it was a Fortification, draw a card.\n• Pay [3]. If you do, defeat a non-leader unit and deal 3 damage to your base.',
    front: {
      play: (g, self) => {
        const p = self.controller
        const upgrades = g.upgrades()
        const enemyUpgrade = upgrades.some((u) => u.controller !== p)
        const choice = g.option(p, 'Family Atomics: choose one', ['Defeat an upgrade', 'Pay 3 to defeat a non-leader unit and deal 3 damage to your base'], {
          ai: !enemyUpgrade && g.canPay(p, 3) ? 1 : 0,
          source: self.def.id,
        })
        if (choice === 0) {
          const pick = g.chooseOne(p, 'Family Atomics: defeat an upgrade', upgrades.map((u) => u.id), { ai: 'harm', source: self.def.id })
          if (!pick) return
          const fortification = g.hasTrait(upgrades.find((u) => u.id === pick)!, 'Fortification')
          g.defeatUpgrade(pick)
          if (fortification) g.draw(p, 1)
          return
        }
        if (!g.pay(p, 3)) return
        const pick = g.chooseOne(p, 'Family Atomics: defeat a non-leader unit', unitIds(g, (u) => !g.isLeader(u)), { ai: 'harm', source: self.def.id })
        if (pick) g.defeat(pick)
        g.damage(`base${p}`, 3, self)
      },
    },
  },

  // --- Gurney's smugglers, Cunning and Vigilance (2026-11-17) ---
  {
    name: 'Water Seller',
    text: '[When Played:] You may defeat a friendly Spice token. If you do, heal 3 damage from your base.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        if (!g.spice(p)) return
        const hurt = g.player(p).base.damage >= 3
        if (!g.may(p, 'Water Seller: defeat a friendly Spice token to heal 3 damage from your base?', { yes: 'Defeat a Spice token', no: 'Skip', ai: hurt, source: self.def.id })) return
        if (g.defeatSpice(p)) g.heal(`base${p}`, 3, self)
      },
    },
  },
  {
    name: "Smuggler's Lookout",
    text: '[Sentinel]\n[Smuggle] [[3 Vigilance]]\n[When played using Smuggle:] Create a Spice token.',
    front: {
      whenPlayed: (g, self) => {
        if (self.smuggled) g.createSpice(self.controller)
      },
    },
  },
  {
    name: 'Guild Bribe',
    text: "Exhaust an enemy unit. It loses [Sentinel] for this phase.\nThen, you may defeat a friendly Spice token. If you do, look at an opponent's hand. You may choose a card in it. If you do, they discard that card, then draw a card.",
    front: {
      play: (g, self) => {
        const p = self.controller
        const foe = enemy(g, self)
        const targets = unitIds(g, (u) => g.controller(u) !== p)
        const pick = g.chooseOne(p, 'Guild Bribe: exhaust an enemy unit; it loses Sentinel for this phase', targets, { ai: 'harm', source: self.def.id })
        if (pick) {
          g.exhaust(pick)
          g.strip(pick, ['sentinel'], 'phase')
        }
        const hand = g.player(foe).hand.map((c) => c.id)
        if (!g.spice(p) || !hand.length) return
        if (!g.may(p, "Guild Bribe: defeat a friendly Spice token to look at their hand?", { yes: 'Defeat a Spice token', no: 'Skip', source: self.def.id })) return
        if (!g.defeatSpice(p)) return
        g.log(`${self.def.name} looks at ${g.player(foe).name}'s hand`, p)
        const card = g.chooseOne(p, 'Guild Bribe: you may choose a card in their hand; they discard it, then draw a card', hand, {
          optional: true,
          ai: 'best',
          source: self.def.id,
          seen: hand,
        })
        if (!card) return
        g.discard(foe, card)
        g.draw(foe, 1)
      },
    },
  },
  {
    name: 'Sealed Pass',
    text: 'If you control an [{Underworld}] unit, this event costs [1] less.\nDefeat a non-leader ground unit that costs [#3] or less.',
    front: {
      costsLessSelf: (g, p) => (g.units((u) => g.controller(u) === p && g.hasTrait(u, 'Underworld')).length ? 1 : 0),
      play: (g, self) => {
        const targets = unitIds(g, (u) => u.arena === 'ground' && !g.isLeader(u) && g.cost(u) <= 3)
        const pick = g.chooseOne(self.controller, 'Sealed Pass: defeat a non-leader ground unit that costs 3 or less', targets, { ai: 'harm', source: self.def.id })
        if (pick) g.defeat(pick, self)
      },
    },
  },
  {
    name: 'Slip-Tip',
    text: 'Attach to a non-[{Vehicle}] unit.\nAttached unit gains: "[On Attack:] Give a Weakness token to the defender."\n[Smuggle] [[3 Cunning]]\n[When played using Smuggle:] Give a Weakness token to a ground unit.',
    front: {
      attachedOnAttack: (g, self) => {
        const target = self.attack?.target
        if (target && target !== 'base' && g.unit(target)) g.giveToken(target, 'Weakness')
      },
      whenPlayed: (g, self) => {
        if (!self.smuggled) return
        const pick = g.chooseOne(self.controller, 'Slip-Tip: give a Weakness token to a ground unit', unitIds(g, (u) => u.arena === 'ground'), { ai: 'harm', source: self.def.id })
        if (pick) g.giveToken(pick, 'Weakness')
      },
    },
  },
  {
    name: 'The Spice Hoard',
    text: '[Fortify]\n[When Played:] Create a Spice token.\nWhenever you defeat a friendly Spice token, heal 1 damage from your base.\n[Smuggle] [[3 Cunning Vigilance]]',
    front: {
      whenPlayed: (g, self) => g.createSpice(self.controller),
      triggersIf: { whenSpiceDefeated: (g, self) => youDefeatSpice(self) && g.player(self.controller).base.damage > 0 },
      whenSpiceDefeated: (g, self) => {
        if (youDefeatSpice(self)) g.heal(`base${self.controller}`, 1, self)
      },
    },
  },
  {
    name: 'Guild Transport',
    text: "[When Played:] Return a friendly non-leader ground unit that costs [#3] or less to its owner's hand. Then, you may play that unit for free.",
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        const ids = friendlyIds(g, self, (u) => u.arena === 'ground' && !g.isLeader(u) && g.cost(u) <= 3)
        const pick = g.chooseOne(p, "Guild Transport: return a friendly non-leader ground unit that costs 3 or less to its owner's hand", ids, { ai: 'help', source: self.def.id })
        if (!pick) return
        const owner = g.unit(pick)!.owner
        g.returnToHand(pick)
        // Played again from your own hand only: a unit you took goes back to its owner
        const back = owner === p ? g.player(p).hand.find((c) => c.id === pick) : undefined
        if (!back || !g.canPlay(p, back.id, { free: true })) return
        if (g.may(p, `Guild Transport: play ${g.name(back.id)} for free?`, { yes: 'Play it', no: 'Skip', source: self.def.id })) g.playCard(p, back.id, { free: true })
      },
    },
  },

  // --- Fenring's agents, Cunning and Villainy (2026-11-18) ---
  {
    name: 'Residency Informant',
    text: 'While you control a Spice token, this unit gains [Saboteur].',
    front: {
      gives: (g, self, unit) => (unit.id === self.id && g.spice(self.controller) > 0 ? { keywords: { saboteur: true } } : undefined),
    },
  },
  // Command's plain 4-drop (2026-11-18): the green decks had no solid 4-cost unit but Sardaukar
  {
    name: 'Imperial Herald',
    text: '[When Played:] Give an Experience token to another friendly unit.',
    front: {
      whenPlayed: (g, self) => {
        const others = friendlyIds(g, self, (u) => u.id !== self.id)
        const pick = g.chooseOne(self.controller, 'Imperial Herald: give an Experience token to another friendly unit', others, { ai: 'help', source: self.def.id })
        if (pick) g.giveToken(pick, 'Experience')
      },
    },
  },
  // The Spy deck's 4-drop: two bodies, and one more Spy for A Web of Spies
  {
    name: 'Landsraad Double Agent',
    text: '[Saboteur]\n[When Played:] Create a Spy token.',
    front: {
      whenPlayed: (g, self) => g.createToken(self.controller, 'Spy'),
    },
  },
  // Villainy's 2-drop in space (2026-11-18): it answers the 'Thopters
  {
    name: 'Imperial Picket Ship',
    text: '[Sentinel]\n[When Played:] Exhaust an enemy space unit.',
    front: {
      whenPlayed: (g, self) => {
        const ready = unitIds(g, (u) => g.controller(u) !== self.controller && u.arena === 'space' && !u.exhausted)
        const pick = g.chooseOne(self.controller, 'Imperial Picket Ship: exhaust an enemy space unit', ready, { ai: 'harm', source: self.def.id })
        if (pick) g.exhaust(pick)
      },
    },
  },
  // A Spy in space
  {
    name: 'Ixian Probe Drone',
    text: '[Hidden]\n[On Attack:] Create a Spy token.',
    front: {
      onAttack: (g, self) => g.createToken(self.controller, 'Spy'),
    },
  },
  // The Spy deck's 6-drop (2026-11-18). Its "Other friendly Spies get +1/+0" (and, for a while,
  // Saboteur) went 2026-11-23: Fenring Green 63% to 56% in the 12-deck gauntlet. One ready Spy
  // token instead of 2 exhausted ones, so it attacks in any deck.
  {
    name: 'Spymaster of Kaitain',
    text: '[When Played:] Create a Spy token and ready it. Then, you may attack with another friendly [{Spy}] unit.',
    front: {
      whenPlayed: (g, self) => {
        const p = self.controller
        g.createToken(p, 'Spy', { ready: true })
        const spies = friendlyIds(g, self, (u) => u.id !== self.id && g.hasTrait(u, 'Spy') && g.canAttack(u.id))
        const pick = g.chooseOne(p, 'Spymaster of Kaitain: you may attack with another friendly Spy unit', spies, { optional: true, ai: 'help', source: self.def.id })
        if (pick) g.attackWith(pick, {})
      },
    },
  },
  {
    name: 'Scytale',
    subtitle: 'Tleilaxu Master',
    text: '[When Played:] Defeat an enemy non-leader unit with 4 or less remaining HP.',
    front: {
      whenPlayed: (g, self) => {
        const small = unitIds(g, (u) => g.controller(u) !== self.controller && !u.leader && g.hp(u) - u.damage <= 4)
        const pick = g.chooseOne(self.controller, 'Scytale: defeat an enemy non-leader unit with 4 or less remaining HP', small, { ai: 'harm', source: self.def.id })
        if (pick) g.defeat(pick, self)
      },
    },
  },
  {
    name: 'A Web of Spies',
    text: 'Create a Spy token for each friendly non-token [{Spy}] unit. Ready them.',
    front: {
      play: (g, self) => {
        const p = self.controller
        const spies = g.units((u) => g.controller(u) === p && !g.def(u).token && g.hasTrait(u, 'Spy')).length
        for (let i = 0; i < spies; i++) g.createToken(p, 'Spy', { ready: true })
      },
    },
  },
  {
    name: 'Forged Imperial Writ',
    text: 'Attach to a non-[{Vehicle}] unit.\nAttached unit gains [Saboteur].\n[When Played:] If attached unit is a [{Spy}], create a Spy token.',
    front: {
      gives: (_g, self, unit) => (unit.id === self.attachedTo ? { keywords: { saboteur: true } } : undefined),
      whenPlayed: (g, self) => {
        // An upgrade's When Played names its unit as other
        const unit = self.other ? g.unit(self.other) : undefined
        if (unit && g.hasTrait(unit, 'Spy')) g.createToken(self.controller, 'Spy')
      },
    },
  },
  // --- Fortifications (Fortify: on your base) ---
  {
    name: 'Thumper',
    text: '[Fortify]\n[When Played:] Search the top 10 cards of your deck for a [Creature] card, reveal it and draw it.\n[Creature] cards you play cost [1] less. When you play a [{Creature}] card, defeat this upgrade.',
    front: {
      whenPlayed: (g, self) => searchDeck(g, self, 10, (d) => d.traits.includes('Creature'), 'a Creature card'),
      costsLess: (_g, _self, card) => (card.traits.includes('Creature') ? 1 : 0),
      triggersIf: { whenYouPlay: (_g, self) => !!self.otherDef?.traits.includes('Creature') },
      whenYouPlay: (g, self) => g.defeatUpgrade(self.id),
    },
  },
  {
    name: 'Carthag Refinery',
    text: '[Fortify]\nWhile you control an [{Arrakis}] base, if you would create a Spice token, you may create 2 Spice tokens instead. If you do, deal 1 damage to attached base.\n[{Harvester}] units you play cost [1] less.',
    front: {
      moreSpice: (g, self) => {
        const p = self.controller
        if (!g.controlsArrakis(p)) return false
        // The AI takes the Spice while its base can spare the damage
        const left = g.def(g.player(p).base).hp - g.player(p).base.damage
        if (!g.may(p, 'Carthag Refinery: create 2 Spice tokens instead of 1, and deal 1 damage to your base?', { yes: 'Create 2', no: 'Create 1', ai: left > 6, source: self.def.id }))
          return false
        g.damage(`base${p}`, 1, self)
        return true
      },
      costsLess: (_g, _self, card) => (card.type === 'unit' && card.traits.includes('Harvester') ? 1 : 0),
    },
  },
  {
    name: 'The Shield Wall',
    text: '[FORTIFY]\nAttached base gains: "Enemy ground units get [-1/-0] while attacking bases. \nYour units can\'t be defeated by enemy Shai-Hulud card abilities."',
    front: {
      gives: (g, self, unit) =>
        g.controller(unit) !== self.controller && unit.arena === 'ground' && g.attack?.attacker === unit.id && g.attack.target === 'base'
          ? { power: -1 }
          : undefined,
      cantBeDefeatedBy: (_g, _self, from) => from.def.name === 'Shai-Hulud',
    },
  },

  // --- Leaders ---
  {
    name: 'Count Hasimir Fenring',
    subtitle: "The Emperor's Shadow",
    // Was a look at the hand and a discard when a friendly unit hit an enemy base (the AI never used
    // it while they drew a card back: 24%; without the draw 30%), and a When Deployed discard
    // (2026-11-18). Discard is the Bene Gesserit's; Fenring makes Spy tokens.
    text: '[Action [Arrow]:] Defeat a friendly Spice token. If you do, create a Spy token.',
    backText: '[Saboteur]\n[On Attack:] Create a Spy token.',
    front: {
      actions: [
        {
          label: 'a Spy token for a Spice token',
          exhaust: true,
          can: (g, self) => g.spice(self.controller) > 0,
          run: (g, self) => {
            if (g.defeatSpice(self.controller)) g.createToken(self.controller, 'Spy')
          },
        },
      ],
    },
    back: {
      onAttack: (g, self) => g.createToken(self.controller, 'Spy'),
    },
  },
  {
    name: 'Paul Atreides',
    subtitle: 'Haunted by Dreams',
    // Changed 2026-11-13 (was +2 for the same cost only, and an On Attack borrowed from any card):
    // 33% -> 40% against the Featured Decks in AI games
    text: 'You may look at the top card of your deck at any time.\n[Action [Arrow]:] Discard the top card of your deck. Then, attack with a unit. If it has the same cost as the discarded card, it gets [+2/+0] for this attack. If it costs more, it gets [+1/+0] instead.',
    backText:
      "[Raid 1]\n[On Attack:] You may put a unit card from your discard pile on the bottom of your deck. If you do, use its [When Played] ability now, as if it were this unit's.",
    front: {
      seesTopCard: true,
      actions: [
        {
          label: 'discard your top card, then attack',
          exhaust: true,
          can: (g, self) => g.top(self.controller, 1).length > 0,
          run: (g, self) => {
            const p = self.controller
            const [top] = g.top(p, 1)
            if (!top) return
            g.mill(p, top.id)
            const cost = g.def(top).cost
            const bonus = (id: string) => (g.cost(g.unit(id)!) === cost ? 2 : g.cost(g.unit(id)!) > cost ? 1 : 0)
            const ready = friendlyIds(g, self, (u) => g.canAttack(u.id))
            // The AI: the most power with its bonus
            const best = [...ready].sort((a, b) => g.power(g.unit(b)!) + bonus(b) - (g.power(g.unit(a)!) + bonus(a)))[0]
            const pick = g.chooseOne(p, `Paul Atreides: attack with a unit (one that costs ${cost} gets +2/+0, one that costs more +1/+0)`, ready, {
              ai: best ?? 'help',
              source: self.def.id,
            })
            if (pick) g.attackWith(pick, { power: bonus(pick) })
          },
        },
      ],
    },
    back: {
      // The card his leader side's Action discards can come back to lend its When Played
      onAttack: (g, self) => {
        const p = self.controller
        const units = g.player(p).discard.filter((c) => g.def(c).type === 'unit')
        // The AI: the dearest unit whose When Played does something now
        const useful = (c: { def: string }) => {
          const d = g.def(c)
          if (!abilitiesOf(d, 'front').whenPlayed) return false
          if (/for each time an enemy base was dealt damage this phase/.test(d.text ?? '')) return g.baseHits((1 - p) as PlayerId) > 0
          if (/defeat a friendly Spice token/.test(d.text ?? '')) return g.spice(p) > 0
          if (/for each friendly \[\{Fremen\}\] ground unit/.test(d.text ?? '')) return friendlyIds(g, self, (u) => u.arena === 'ground' && g.hasTrait(u, 'Fremen')).length > 0
          return true
        }
        const best = units.filter(useful).sort((a, b) => g.def(b).cost - g.def(a).cost)[0]
        const pick = g.chooseOne(p, 'Paul Atreides: you may put a unit card from your discard pile on the bottom of your deck to use its When Played ability', units.map((c) => c.id), {
          optional: true,
          ai: best?.id ?? 'none',
          source: self.def.id,
        })
        if (!pick) return
        const d = g.def(g.card(pick)!)
        g.discardToBottom(p, pick)
        const whenPlayed = abilitiesOf(d, 'front').whenPlayed
        if (whenPlayed) {
          g.log(`Paul Atreides uses ${d.name}'s When Played ability`, p)
          whenPlayed(g, self)
        }
      },
    },
  },
]

// "When you defeat a friendly Spice token"
const youDefeatSpice = (self: Self) => self.spice?.owner === self.controller && self.spice.by === self.controller

// Friendly units, or those of them a test lets through
const friendlyIds = (g: Game, self: Self, test: (u: UnitState) => boolean = () => true) =>
  unitIds(g, (u) => g.controller(u) === self.controller && test(u))

// "Heal N damage from a unit or base": the AI heals its own
// optional: "you may heal", which can be passed (there may be only an enemy's damage to heal)
function healOne(g: Game, self: Self, amount: number, optional = false) {
  const damaged = [
    ...g.units((u) => u.damage > 0).map((u) => u.id),
    ...([0, 1] as PlayerId[]).filter((p) => g.player(p).base.damage > 0).map((p) => `base${p}`),
  ]
  const pick = g.chooseOne(self.controller, `${self.def.name}: heal ${amount} damage from a unit or base`, damaged, { ai: 'help', source: self.def.id, optional })
  if (pick) g.heal(pick, amount, self)
}

function experienceTo(g: Game, self: Self, ids: string[], text: string) {
  const pick = g.chooseOne(self.controller, text, ids, { ai: 'help', source: self.def.id })
  if (pick) g.giveToken(pick, 'Experience')
}

const anotherAtreides = (g: Game, self: Self) => friendlyIds(g, self, (u) => u.id !== self.id && g.hasTrait(u, 'Atreides')).length > 0

// "Give an Experience token to another friendly [{Atreides}] unit."
function otherAtreidesExperience(g: Game, self: Self) {
  const ids = friendlyIds(g, self, (u) => u.id !== self.id && g.hasTrait(u, 'Atreides'))
  experienceTo(g, self, ids, `${self.def.name}: give an Experience token to another friendly Atreides unit`)
}

// "Give an Experience token to each other friendly [{Atreides}] unit."
function eachOtherExperience(g: Game, self: Self) {
  for (const id of friendlyIds(g, self, (u) => u.id !== self.id)) g.giveToken(id, 'Experience')
}

// Spotter 'Thopter: Spice with an Arrakis base and a Harvester Vehicle
function spotterSpice(g: Game, self: Self) {
  const harvester = friendlyIds(g, self, (u) => g.hasTrait(u, 'Harvester') && g.hasTrait(u, 'Vehicle')).length > 0
  if (g.controlsArrakis(self.controller) && harvester) g.createSpice(self.controller)
}

// Chani: a Fremen card played (a unit, an event, an upgrade) or a Fremen token created. Was
// Fremen units only (2026-11-13): her burn deck plays Fremen events and weapons too.
const fremenArrives = (self: Self) => !!self.otherDef?.traits.includes('Fremen')

function chaniLeader(g: Game, self: Self) {
  const p = self.controller
  if (!fremenArrives(self) || !g.leaderReady(p)) return
  if (!g.may(p, 'Chani: exhaust this leader to deal 1 damage to an enemy base?', { yes: 'Exhaust', no: 'Skip', source: self.def.id })) return
  g.exhaustLeader(p)
  g.damage(`base${enemy(g, self)}`, 1, self)
}

function chaniUnit(g: Game, self: Self) {
  if (!fremenArrives(self)) return
  const foe = enemy(g, self)
  const ids = [...unitIds(g, (u) => g.controller(u) === foe), `base${foe}`]
  const pick = g.chooseOne(self.controller, 'Chani: deal 1 damage to an enemy unit or base', ids, { ai: 'harm', source: self.def.id })
  if (pick) g.damage(pick, 1, self)
}

// Chani, Sayyadina of the Fedaykin: one Fremen unit card from the discard pile to the bottom of
// the deck for each friendly Fremen unit (her included), 1 damage to the enemy base for each.
// The AI puts back as many as it may.
function sayyadina(g: Game, self: Self) {
  const p = self.controller
  const most = friendlyIds(g, self, (u) => g.hasTrait(u, 'Fremen')).length
  let put = 0
  for (let i = 0; i < most; i++) {
    const ids = g
      .player(p)
      .discard.filter((c) => g.def(c).type === 'unit' && g.hasTrait(c, 'Fremen'))
      .map((c) => c.id)
    const pick = g.chooseOne(p, `Chani: you may put a Fremen unit card from your discard pile on the bottom of your deck (${most - i} left)`, ids, {
      optional: true,
      ai: ids[0],
      source: self.def.id,
    })
    if (!pick) break
    g.discardToBottom(p, pick)
    put++
  }
  if (put) g.damage(`base${enemy(g, self)}`, put, self)
}

// Shaddam IV: the Sardaukar cards in hand he can play
const sardaukarInHand = (g: Game, self: Self) =>
  g
    .player(self.controller)
    .hand.filter((c) => g.hasTrait(c, 'Sardaukar') && g.canPlay(self.controller, c.id, { ignoreAdditional: true }))
    .map((c) => c.id)

// Baron Vladimir Harkonnen: the cards with Plot in his resources he can play now (his own
// discount counted by the engine), and the Harkonnen units he may defeat
const plotPlays = (g: Game, self: Self) =>
  g
    .player(self.controller)
    .resources.map((r) => r.card.id)
    .filter((id) => g.def(g.card(id)!).keywords.plot && g.canPlay(self.controller, id))
const pawns = (g: Game, self: Self) => friendlyIds(g, self, (u) => g.hasTrait(u, 'Harkonnen'))

// Gurney Halleck: "Play a card using Smuggle. It costs [2] less." or an Experience token
// Gurney Halleck: the cards in the resources that can be played using Smuggle for that much less
function smuggleable(g: Game, self: Self, discount: number) {
  const p = self.controller
  return g
    .player(p)
    .resources.map((r) => r.card.id)
    .filter((id) => g.canPlay(p, id, { smuggle: true, discount }))
}
function smuggleFor(g: Game, self: Self, discount: number, optional = false) {
  const p = self.controller
  const pick = g.chooseOne(p, `Gurney Halleck: play a card using Smuggle, for ${discount} less`, smuggleable(g, self, discount), { ai: 'best', source: self.def.id, optional })
  if (pick) g.playCard(p, pick, { smuggle: true, discount })
}

// Imperial Tithe Collector: an opponent's Spice token for one of yours and an Experience token
function collectTithe(g: Game, self: Self) {
  const foe = enemy(g, self)
  if (!g.spice(foe) || !g.defeatSpice(foe)) return
  g.createSpice(self.controller)
  g.giveToken(self.id, 'Experience')
}

// Shaddam IV: a Spice token at a time, 3 damage to an enemy unit, 1 to the enemy base or 2
// Experience tokens to a bare friendly unit. The AI spends them all, on units first.
function lionThrone(g: Game, self: Self) {
  const p = self.controller
  for (;;) {
    if (!g.spice(p)) return
    const foes = unitIds(g, (u) => g.controller(u) !== p)
    const bare = friendlyIds(g, self, (u) => u.upgrades.length === 0)
    const modes = [
      ...(foes.length ? [{ label: 'Deal 3 damage to an enemy unit', run: () => g.chooseOne(p, 'Shaddam IV: deal 3 damage to an enemy unit', foes, { ai: 'harm', source: self.def.id }), amount: 3 }] : []),
      { label: 'Deal 1 damage to an enemy base', run: () => `base${enemy(g, self)}`, amount: 1 },
      ...(bare.length ? [{ label: 'Give 2 Experience tokens to a friendly unit with no upgrades', run: () => g.chooseOne(p, 'Shaddam IV: give 2 Experience tokens to a friendly unit with no upgrades', bare, { ai: 'help', source: self.def.id }), amount: 0 }] : []),
    ]
    const labels = ['Stop', ...modes.map((m) => `Defeat a Spice token: ${m.label}`)]
    const ai = foes.length ? 1 : bare.length ? labels.length - 1 : 1
    const choice = g.option(p, `Shaddam IV: you may defeat a Spice token (${g.spice(p)} left)`, labels, { ai, source: self.def.id })
    if (!choice) return
    const mode = modes[choice - 1]
    if (!g.defeatSpice(p)) return
    const target = mode.run()
    if (!target) continue
    if (mode.amount) g.damage(target, mode.amount, self)
    else g.giveToken(target, 'Experience', 2)
  }
}

// "If you control an [{Arrakis}] base, create a Spice token."
function arrakisSpice(g: Game, self: Self) {
  if (g.controlsArrakis(self.controller)) g.createSpice(self.controller)
}

// Off Arrakis, the Houses' Holtzman shields (on Arrakis they draw the worms)
function offArrakisShield(g: Game, self: Self) {
  if (!g.controlsArrakis(self.controller)) g.giveToken(self.id, 'Shield')
}

// Harkonnen Harvester: Spice, and more Spice for hurting your own. The AI hurts the unit with
// the most HP to spare, if it survives 2 damage.
function harkonnenHarvest(g: Game, self: Self) {
  const p = self.controller
  if (!g.controlsArrakis(p)) return
  g.createSpice(p)
  const friendly = g.units((u) => g.controller(u) === p)
  const left = (u: (typeof friendly)[number]) => g.hp(u) - u.damage
  const tough = friendly.filter((u) => left(u) > 2).sort((a, b) => left(b) - left(a))[0]
  const pick = g.chooseOne(p, 'Harkonnen Harvester: you may deal 2 damage to a friendly unit to create another Spice token', friendly.map((u) => u.id), {
    optional: true,
    ai: tough?.id ?? 'none',
    source: self.def.id,
  })
  if (pick && g.damage(pick, 2, self)) g.createSpice(p)
}

// Liet Kynes: a Spice token for 3 damage healed; the AI only once its base has the damage
function kynesHeal(g: Game, self: Self) {
  const p = self.controller
  if (!g.spice(p)) return
  const hurt = g.player(p).base.damage >= 3
  if (!g.may(p, 'Liet Kynes: defeat a friendly Spice token to heal 3 damage from your base?', { yes: 'Defeat a Spice token', no: 'Skip', ai: hurt, source: self.def.id })) return
  if (g.defeatSpice(p)) g.heal(`base${p}`, 3, self)
}

function defeatNonUniqueUpgrade(g: Game, self: Self) {
  const upgrades = g.upgrades().filter((u) => !g.def(u).unique)
  const pick = g.chooseOne(self.controller, `${self.def.name}: defeat a non-unique upgrade`, upgrades.map((u) => u.id), {
    ai: 'harm',
    source: self.def.id,
  })
  if (pick) g.defeatUpgrade(pick)
}

// The keywords a unit may gain from a card printed with them
const combatKeywords = ['sentinel', 'raid', 'restore', 'overwhelm', 'grit', 'saboteur', 'ambush', 'hidden'] as const
type CombatKeyword = (typeof combatKeywords)[number]

function addKeyword(keywords: Keywords, name: CombatKeyword, value: number | boolean | undefined) {
  if (typeof value === 'number') (keywords[name] as number) = ((keywords[name] as number) ?? 0) + value
  else if (value) (keywords[name] as boolean) = true
}

// "Raid 2", "Sentinel": a keyword as a card prints it
const keywordLabel = (card: { def: string }, g: Game) => (name: CombatKeyword) => {
  const value = g.def(card).keywords[name]
  const word = name[0].toUpperCase() + name.slice(1)
  return typeof value === 'number' ? `${word} ${value}` : word
}

// "Search the top N cards of your deck for …, reveal it and draw it.": the rest go to the bottom
export function searchDeck(g: Game, self: Self, count: number, test: (card: CardDef) => boolean, what: string) {
  const p = self.controller
  // "If you would search a number of cards from your deck, search twice that number of cards instead." (Arcana Star Map, on a friendly unit)
  if (g.units((u) => g.controller(u) === p && u.upgrades.some((x) => g.def(x).id === 'swu-ASH-084')).length) count *= 2
  const top = g.top(p, count)
  const found = top.filter((c) => test(g.def(c))).map((c) => c.id)
  const text = found.length
    ? `${self.def.name}: search the top ${count} cards of your deck for ${what}`
    : `${self.def.name}: no ${what.replace(/^an? /, '')} in the top ${count} cards of your deck`
  const pick = g.chooseOne(p, text, found, { ai: 'best', source: self.def.id, seen: top.map((c) => c.id) })
  if (pick) {
    g.reveal(p, [pick], self)
    g.drawCard(p, pick)
  } else g.log(`${self.def.name} finds nothing`, p)
  g.shuffleToBottom(p, top.filter((c) => c.id !== pick).map((c) => c.id))
  return pick
}

// "You may play … from your discard pile for free"
function playFromDiscard(g: Game, self: Self, text: string, test: (card: CardDef, id: string) => boolean) {
  const p = self.controller
  const ids = g
    .player(p)
    .discard.filter((c) => test(g.def(c), c.id) && g.canPlay(p, c.id, { free: true }))
    .map((c) => c.id)
  const pick = g.chooseOne(p, text, ids, { optional: true, ai: 'best', source: self.def.id })
  if (pick) g.playCard(p, pick, { free: true })
  return pick
}

const carryall = (g: Game, self: Self) =>
  playFromDiscard(g, self, 'Carryall: you may play a ground Vehicle unit defeated this phase from your discard pile', (d, id) =>
    d.type === 'unit' && d.arena === 'ground' && d.traits.includes('Vehicle') && d.cost <= 5 && g.defeatedThisPhase(id),
  )

function dropShip(g: Game, self: Self) {
  // Free of its cost, not of an additional one: a Sardaukar Trooper still takes its Spice token
  const troopers = (d: CardDef) => d.type === 'unit' && d.traits.includes('Trooper') && d.cost <= 2
  for (let i = 0; i < 2; i++)
    if (!playFromDiscard(g, self, `Harkonnen Drop Ship: you may play a Trooper unit that costs 2 or less from your discard pile (${2 - i} left)`, troopers)) return
}

// The Sleeper Has Awakened: the AI defeats the unit that comes back the strongest, the dearest
// unit of its name in the discard pile or itself (a token or leader unit doesn't go there),
// a damaged one first
function rebirth(g: Game, p: PlayerId) {
  const discard = g.player(p).discard.map((c) => g.def(c)).filter((d) => d.type === 'unit')
  const back = (id: string) => {
    const u = g.unit(id)!
    const d = g.def(u)
    const own = d.token || u.leader ? 0 : d.cost
    return Math.max(own, ...discard.filter((x) => x.name === d.name).map((x) => x.cost)) * 10 + u.damage
  }
  return g.units((u) => g.controller(u) === p).map((u) => u.id).sort((a, b) => back(b) - back(a))[0] ?? 'none'
}

const isFremenOrSister = (g: Game, card: { def: string }) =>
  g.def(card).type === 'unit' && (g.hasTrait(card, 'Fremen') || g.hasTrait(card, 'Bene Gesserit'))

// Whether a player controls a card of one of these names: a unit, or their leader
const controlsNamed = (g: Game, p: PlayerId, names: string[]) =>
  g.units((u) => g.controller(u) === p).some((u) => names.includes(g.def(u).name)) ||
  (!g.player(p).leader.deployed && names.includes(g.def(g.player(p).leader).name))

// Rabban's Gunship: 1 damage to a friendly unit for 2 to a ground unit or base
function gunship(g: Game, self: Self) {
  const p = self.controller
  const friends = friendlyIds(g, self)
  // The AI hurts a unit that survives it
  const tough = friends.find((id) => {
    const u = g.unit(id)!
    return g.hp(u) - u.damage > 1
  })
  const hurt = g.chooseOne(p, "Rabban's Gunship: you may deal 1 damage to a friendly unit to deal 2 damage to a ground unit or base", friends, {
    optional: true,
    ai: tough ?? 'none',
    source: self.def.id,
  })
  if (!hurt) return
  g.damage(hurt, 1, self)
  const pick = g.chooseOne(p, "Rabban's Gunship: deal 2 damage to a ground unit or base", [...unitIds(g, (u) => u.arena === 'ground'), ...bases()], {
    ai: 'harm',
    source: self.def.id,
  })
  if (pick) g.damage(pick, 2, self)
}

// Imperial Spy: the top card of the opponent's deck, left, put on the bottom or discarded
function imperialSpy(g: Game, self: Self) {
  const foe = enemy(g, self)
  const [top] = g.top(foe, 1)
  if (!top) return
  // The AI leaves a weak draw on top: a card that costs 2 or less once they have 4 resources or more
  const weak = (g.def(top).cost ?? 0) <= 2 && g.player(foe).resources.length >= 4
  const where = g.option(self.controller, `Imperial Spy: the top card of their deck is ${g.def(top).name}`, ['Leave it on top', 'Put it on the bottom', 'Discard it'], {
    ai: weak ? 0 : 2,
    source: self.def.id,
    card: top.def,
  })
  if (where === 1) {
    g.toBottom(foe, top.id)
    g.log(`${g.player(self.controller).name} puts the top card of ${g.player(foe).name}'s deck on the bottom`, self.controller)
  } else if (where === 2) g.mill(foe, top.id)
}

// "Give an Experience token to each of up to 2 other friendly [{Trait}] units." (Korba, Captain
// Aramsham; Korba gave one to each Fremen token and Aramsham to each other Sardaukar until
// 2026-11-23)
function upToTwoExperience(g: Game, self: Self, trait: string) {
  const ids = friendlyIds(g, self, (u) => u.id !== self.id && g.hasTrait(u, trait))
  const picks = g.choose(self.controller, `${self.def.name}: give an Experience token to each of up to 2 other friendly ${trait} units`, ids, {
    min: 0,
    max: 2,
    ai: 'help',
    source: self.def.id,
  })
  for (const id of picks) g.giveToken(id, 'Experience')
}

// A Trick event played, readying Shishakli
const isTrickEvent = (d?: CardDef) => d?.type === 'event' && d.traits.includes('Trick')

// "Look at an opponent's hand and choose a card in it. This phase, they can't play cards with that
// name. Draw a card." (The Voice, Lady Jessica)
function nameACard(g: Game, self: Self) {
  const foe = enemy(g, self)
  g.log(`${g.player(self.controller).name} looks at ${g.player(foe).name}'s hand`, self.controller)
  const pick = g.chooseOne(self.controller, `${self.def.name}: choose a card in their hand; they can't play cards with that name this phase`, g.player(foe).hand.map((c) => c.id), {
    ai: 'best',
    source: self.def.id,
  })
  if (pick) g.ban(foe, g.def(g.card(pick)!).name)
  g.draw(self.controller, 1)
}

// Count Hasimir Fenring: a look at the hand of the player whose base was hit, a card discarded
// from it for one drawn
// Lady Margot Fenring: a card discarded takes a unit that costs 4 or less; otherwise it is exhausted
function margot(g: Game, self: Self) {
  const p = self.controller
  const target = g.chooseOne(p, 'Lady Margot Fenring: choose an enemy non-leader unit', unitIds(g, (u) => g.controller(u) !== p && !g.isLeader(u)), {
    ai: 'harm',
    source: self.def.id,
  })
  if (!target) return
  const cheap = g.cost(g.unit(target)!) <= 4
  const discarded =
    g.player(p).hand.length > 0 &&
    g.may(p, `Lady Margot Fenring: discard a card from your hand${cheap ? ` to take control of ${g.name(target)}` : ''}?`, {
      yes: 'Discard a card',
      no: 'Skip',
      ai: cheap && g.player(p).hand.length > 1,
      source: self.def.id,
    }) &&
    g.discardChosen(p, 1, 'Lady Margot Fenring: choose a card to discard', self.def.id) > 0
  if (discarded && cheap) g.takeControl(target, p, true)
  else g.exhaust(target)
}

// --- Finding a card's script ---

// Spacing and line ends aside, the text as written
const normal = (text = '') =>
  text
    .split('\n')
    .map((line) => line.trim().replace(/\s+/g, ' '))
    .filter(Boolean)
    .join('\n')

// A card is known by its name and, for a unique one, its subtitle
const keyOf = (name: string, subtitle?: string) => `${name}|${subtitle?.trim() ?? ''}`
// A card may have several scripts while versions of it are tested: the one quoting its text
const byKey = new Map<string, CardScript[]>()
for (const script of dune) byKey.set(keyOf(script.name, script.subtitle), [...(byKey.get(keyOf(script.name, script.subtitle)) ?? []), script])
const duneScript = (card: CardDef) => {
  const scripts = byKey.get(keyOf(card.name, card.subtitle)) ?? []
  return scripts.find((script) => normal(script.text) === normal(card.text)) ?? scripts[0]
}
// The community cards' scripts, by '<account id>/<card id>' (community.ts), looked up when first
// needed: that file uses this one's helpers
let communityByKey: Map<string, CardScript> | undefined
const communityScript = (key: string) => {
  communityByKey ??= new Map(communityScripts.map((script) => [script.card, script]))
  return communityByKey.get(key)
}
// Real SWU cards' scripts (swu.ts), by card id (swu-<set>-<number>), for the dev-only SWU tab
let swuById: Map<string, CardScript> | undefined
const swuScript = (id: string) => {
  swuById ??= new Map(swuScripts.map((script) => [script.card, script]))
  return swuById.get(id)
}
const isSwu = (card: CardDef) => card.id.startsWith('swu-')

// Looked up again and again as the engine works out what units have: each card's text is
// compared with its script's once
const found = new Map<string, CardScript | undefined>()

// Each card's script, found once: a game's copies share their cards
const scriptOfCard = new WeakMap<CardDef, CardScript | null>()

export function scriptFor(card: CardDef): CardScript | undefined {
  const known = scriptOfCard.get(card)
  if (known !== undefined) return known ?? undefined
  const script = findScript(card)
  scriptOfCard.set(card, script ?? null)
  return script
}

function findScript(card: CardDef): CardScript | undefined {
  const lookup = `${card.community ?? ''}|${keyOf(card.name, card.subtitle)}|${card.type}|${card.text}|${card.backText}`
  if (found.has(lookup)) return found.get(lookup)
  let script = card.community ? communityScript(card.community) : isSwu(card) ? swuScript(card.id) : duneScript(card)
  if (script && normal(script.text) !== normal(card.text)) script = undefined
  if (script && card.type === 'leader' && normal(script.backText) !== normal(card.backText)) script = undefined
  // A Piloting box the script plays must be the card's
  if (script && (script.pilot || script.pilotText !== undefined) && normal(script.pilotText) !== normal(card.pilotText)) script = undefined
  found.set(lookup, script)
  return script
}

// Whether a card's text does something: 'scripted'; 'outdated' when its script was written
// for text since changed; 'none' for text no script plays yet; 'blank' for a card with no text.
// Text the engine plays by
// itself (keywords, Smuggle, Spice costs, see enginePlays) needs no script.
export function scriptStatus(card: CardDef): 'scripted' | 'outdated' | 'none' | 'blank' {
  if (scriptFor(card)) return 'scripted'
  if (card.community ? communityScript(card.community) : isSwu(card) ? swuScript(card.id) : byKey.has(keyOf(card.name, card.subtitle))) return 'outdated'
  const lines = [normal(card.text), normal(card.backText), normal(card.pilotText)].join('\n').split('\n').filter(Boolean)
  if (!lines.length) return 'blank'
  return lines.every(enginePlays) ? 'scripted' : 'none'
}

// The lines of a card's text no script plays and the engine doesn't play by itself: what a
// community card still needs a script for
export function unplayedLines(card: CardDef): string[] {
  if (scriptFor(card)) return []
  return [normal(card.text), normal(card.backText), normal(card.pilotText)].join('\n').split('\n').filter((line) => line && !enginePlays(line))
}

const nothing: Abilities = {}

// side 'pilot': the card attached as an upgrade (a pilot, a pilot leader)
export function abilitiesOf(card: CardDef, side: 'front' | 'back' | 'pilot'): Abilities {
  const script = scriptFor(card)
  if (!script) return nothing
  return (side === 'back' ? script.back : side === 'pilot' ? script.pilot : script.front) ?? nothing
}

// For the scripts' own test: every script, by name
// Ixian No-Ship: a ground unit costing 3 or less from the hand, paid for, landing with Ambush
function noShipLanding(g: Game, self: Self) {
  const p = self.controller
  const ids = g.player(p).hand.map((c) => c.id).filter((id) => {
    const d = g.def(g.card(id)!)
    return d.type === 'unit' && d.arena === 'ground' && d.cost <= 3 && g.canPlay(p, id)
  })
  if (!ids.length) return
  const pick = g.chooseOne(p, 'Ixian No-Ship: you may play a ground unit that costs 3 or less from your hand, with Ambush', ids, { optional: true, ai: 'best', source: self.def.id })
  if (!pick) return
  // Ambush before it enters play, so it may attack as it does
  g.grant(pick, { ambush: true }, 'phase')
  g.playCard(p, pick)
}

export const scripts = dune
