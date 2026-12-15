// The game simulator's engine: the rules of a game of Star Wars: Unlimited, played with
// DUNE cards. It runs on the server, which holds the one true game and tells each player
// only what they may see. It knows nothing of screens or sockets.

export type PlayerId = 0 | 1
export type Aspect = 'Vigilance' | 'Command' | 'Aggression' | 'Cunning' | 'Heroism' | 'Villainy'
export type Arena = 'ground' | 'space'

// The keywords the engine applies; numbered ones stack (rule 7.5.4)
export type Keywords = {
  sentinel?: boolean
  raid?: number
  restore?: number
  overwhelm?: boolean
  grit?: boolean
  saboteur?: boolean
  ambush?: boolean
  // Shielded (7.5.12): a Shield token as it enters play
  shielded?: boolean
  hidden?: boolean
  plot?: boolean
  // Fortify (7.5.21): an upgrade that attaches to your base, not a unit
  fortify?: boolean
  // Smuggle [Y]: the cost to play it from your resources
  smuggle?: number
  // Not a printed keyword: "deals combat damage before the defender", while attacking
  firstStrike?: boolean
}

// A card as the engine knows it: its printed values, and its text, which names the script
// that plays it (scripts.ts) as long as the two still match
export type CardDef = {
  id: string
  name: string
  subtitle?: string
  // 'token': one that is neither a unit nor an upgrade (Spice)
  type: 'unit' | 'leader' | 'base' | 'event' | 'upgrade' | 'token'
  // Created, never in a deck: set aside when it leaves play (3.7.3)
  token?: boolean
  // A leader's deploy cost; nothing for a base
  cost: number
  // A unit's, an upgrade's modifiers, a base's HP
  power: number
  hp: number
  arena?: Arena
  aspects: Aspect[]
  traits: string[]
  unique: boolean
  keywords: Keywords
  // "While you control an [{Arrakis}] base, this unit gains …"
  arrakisKeywords?: Keywords
  // "As an additional cost to play this unit, defeat a friendly Spice token."
  spiceCost?: number
  // A base's or leader's "You start the game with a [Spice Token]."
  startSpice?: number
  // An upgrade's "Attach to a friendly unit." or "Attach to a non-[{Vehicle}], non-leader unit."
  attach?: { friendly?: boolean; enemy?: boolean; not?: string[]; only?: string[]; nonLeader?: boolean; maxPower?: number; unique?: boolean; damaged?: boolean }
  // An upgrade's "Attached unit gains [Sentinel]."; a unit's, as it is attached as an upgrade
  attachedKeywords?: Keywords
  // A unit attached as an upgrade (a pilot frame's second box): its modifiers then
  upgrade?: { power: number; hp: number }
  // Piloting [Y] (7.5.17): it may be played as an upgrade on a friendly Vehicle unit without a
  // Pilot on it, for this cost
  piloting?: number
  // A pilot that goes on a unit of this trait, not a Vehicle (Padawan: a friendly Force unit)
  pilotsOnto?: string
  // A pilot's (or pilot leader's) Piloting box: what it does attached as an upgrade
  pilotText?: string
  // "Attached unit is a leader unit." (3.4.7): attached, it makes its unit a leader unit
  makesLeader?: boolean
  // A leader's unit side; pilot: a pilot leader's, deployed as an upgrade, its modifiers
  unit?: { power: number; hp: number; arena: Arena; keywords: Keywords; arrakisKeywords?: Keywords; pilot?: { power: number; hp: number } }
  text?: string
  // A leader's unit side's text
  backText?: string
  // A community card (one a player submitted to be played): '<account id>/<card id>'. Its
  // script is found by that, among the community scripts, never by its name among DUNE's.
  community?: string
}

// One physical card in a game; def names its CardDef
export type Inst = { id: string; def: string }

// How a copy of a card looks, which changes nothing in the game: a booster's Prescient card
// (full art), a foil, or both
export type Printing = 'prescient' | 'foil' | 'prescient-foil'

export type UnitState = Inst & {
  owner: PlayerId
  arena: Arena
  damage: number
  // The phase it last took damage ("a unit that was damaged this phase": Galvanized Leap)
  damagedPhase?: number
  exhausted: boolean
  // The leader's unit side, deployed
  leader?: boolean
  // The phase it entered play in (GameState.phaseCount), for Hidden
  entered?: number
  // Each goes to its owner's discard pile, whoever controls the unit
  upgrades: (Inst & { owner: PlayerId })[]
  // The cards it captured (rule 33), face down under it, rescued as it leaves play
  captured?: (Inst & { owner: PlayerId })[]
}

export type PlayerState = {
  // The phase this player last played a non-unit card (Peli Motto)
  nonUnitPhase?: number
  name: string
  leader: { def: string; deployed: boolean; exhausted: boolean; epicUsed: boolean }
  // Fortifications attached to it (none in a game saved before them)
  // hits: how many times it was dealt damage in the phase `hitPhase` (Fedaykin Strike Leader)
  base: { def: string; damage: number; upgrades?: (Inst & { owner: PlayerId })[]; hits?: number; hitPhase?: number }
  deck: Inst[]
  hand: Inst[]
  discard: Inst[]
  // Cards purged (SKY's inherit): out of the game, face up, kept to be seen
  purged?: Inst[]
  resources: { card: Inst; exhausted: boolean }[]
  units: UnitState[]
  // Spice tokens, beside the base
  spice: Inst[]
  // Credit tokens (SWU), in the resource zone but not resources (4.5.4): each may be defeated
  // to pay 1 less while paying resources (3.13). None in a game saved before them.
  credits?: Inst[]
  // Setup: has decided on a mulligan, has chosen 2 resources
  mulliganDone: boolean
  setupResourced: boolean
  // Regroup: has chosen whether to resource a card
  regroupDone: boolean
  // Regroup: chose not to resource a card this round (shown to the opponent, who decides next)
  skippedResource?: boolean
  // Took the initiative: passes for the rest of the action phase
  passedForPhase: boolean
  // Every card drawn this game, the starting hand and a mulligan's included: open
  // information, which the screen animates as it goes up
  drawn: number
}

// 'first': the player chosen at random decides who starts with the initiative (5.2.1c)
export type Phase = 'first' | 'mulligan' | 'resource' | 'action' | 'regroup' | 'over'

// card: the card played or attached, on that line (cards that share a name told apart)
export type LogEntry = { player?: PlayerId; text: string; card?: string }

// A question an ability asks a player in the middle of an action. 'pick' chooses among
// things in the game (units, bases as base0/base1, cards by their id); 'option' among labels.
export type Prompt = {
  player: PlayerId
  text: string
  // The card whose ability asks
  source?: string
  // A card the question is about, shown with it (the top card of a deck)
  card?: string
  // The card in the player's hand a "play it now?" question plays, and what it costs then:
  // clicking that card answers yes
  play?: { card: string; cost: number }
  // divide: an amount shared out among the options (indirect damage), each pick one point of it,
  // an option picked as many times as it takes points (min = max = the amount), up to its `most`
  kind: 'pick' | 'option' | 'divide'
  // def: the card, for one shown only in the question (in a hand, on top of a deck)
  options: { id: string; label?: string; def?: string; most?: number }[]
  // Every card looked at, in order, when only some may be picked (a deck searched): shown
  // with the question, those among the options to pick
  seen?: { id: string; def: string }[]
  min: number
  max: number
  // How the AI answers: a pick that 'harm's or 'help's, the option it takes ('strip': the
  // opponent's card in hand whose play would help them most)
  ai?: 'harm' | 'help' | 'cheap' | 'strip' | string
  // The AI answers as `ai` says, without weighing the answers played out (a plan the board
  // score doesn't see: Luke Skywalker racing to the base)
  firm?: boolean
  // The action's first question, which it may be taken back from: the game as it was before it
  cancel?: boolean
}

// The action a prompt interrupted: the game as it was before it, and the answers given so far.
// Each answer plays the action again from there with one more answer, the same seed giving
// the same game, until it runs to the end.
export type Pending = { base: GameState; player: PlayerId; action: Action; answers: string[][] }

// A change to a unit that lasts a while: for this attack, for this phase, or while the card
// that made it (source, an upgrade) stays in play
export type Effect = {
  unit: string
  power: number
  hp: number
  keywords?: Keywords
  // Keywords lost for a while ("It loses [Sentinel] for this phase": Guild Bribe)
  loses?: (keyof Keywords)[]
  // Traits gained as well ("gains the [{Harkonnen}] trait for this phase")
  traits?: string[]
  // 'while': while the source unit is in play
  until: 'attack' | 'phase' | 'source' | 'while'
  source?: string
  // "While that unit is defending, the attacker gets +4/+0." (Jabba the Hutt)
  defendBonus?: number
  // "Can't be attacked for this phase" (Dooku, It Is Too Late)
  untouchable?: boolean
}

// "The next [{Bene Gesserit}] card you play this phase costs [2] less."
export type Discount = { player: PlayerId; trait: string; amount: number }

// A unit whose control was taken until the regroup phase starts, when its owner takes it back
// while: kept until that unit leaves play (Maul, Master of the Shadow Collective), not the regroup
export type Borrowed = { unit: string; owner: PlayerId; while?: string }

export type Revealed = { cards: string[]; by: string }

export type GameState = {
  rng: number
  round: number
  // The round in which no Spice token can be created and no base healed (He Who Can Destroy a Thing)
  spiceLock?: number
  phase: Phase
  // Counts the phases gone by, for what lasts "this phase"
  phaseCount: number
  // The units that attacked this phase (phase: the phaseCount), in order ("if no other units have
  // attacked this phase")
  attackers?: { phase: number; units: string[]; bases?: { unit: string; base: PlayerId }[]; by?: { unit: string; player: PlayerId; def: string; traits: string[] }[] }
  // Cards named by a unit while it is in play (Galen Erso): each non-leader card its controller's
  // opponent owns with that name loses all abilities
  named?: { unit: string; name: string }[]
  // Units that lose all abilities for a phase (The Tree Remembers): phase is the phaseCount
  blankUnits?: { unit: string; phase: number }[]
  // "The next event played by each opponent this round loses all abilities." (Rose Tico, SKY): the
  // player whose next event it is, the round
  blankNextEvent?: { player: PlayerId; round: number }[]
  // Units whose combat damage, dealt and taken, is prevented for a phase (Yoda, A Disturbing Puzzle)
  noCombat?: { unit: string; phase: number }[]
  // Units that can't deal combat damage this phase (Betrayed Trust)
  muted?: { unit: string; phase: number }[]
  // Once a game (an Epic Action on a base: Aldhani Garrison): what has been used
  usedEver?: string[]
  // The cards discarded from a hand this phase (Kylo's TIE Silencer may then be played from the
  // discard pile)
  handDiscards?: { phase: number; ids: string[] }
  // Traits enemy cards lose for a phase (The First Legion): owner, the player whose cards lose it
  lostTraits?: { owner: PlayerId; trait: string; phase: number }[]
  // "The next time a friendly unit would receive any number of Ink tokens during this phase,
  // instead give that amount … to an enemy unit" (Ink Vac): the player, for that phase
  inkVac?: { player: PlayerId; phase: number }[]
  active: PlayerId
  initiative: PlayerId
  initiativeTaken: boolean
  // Chosen at random to decide who starts with the initiative
  chooser: PlayerId
  // Passes in a row in this action phase; two end it
  passes: number
  players: [PlayerState, PlayerState]
  defs: Record<string, CardDef>
  nextId: number
  log: LogEntry[]
  // Once the game is over: the winner, or 'draw'
  winner: PlayerId | 'draw' | null
  effects: Effect[]
  // The "once each round" abilities used this round
  usedThisRound: string[]
  // What lasts this phase: cost reductions not yet used, card names opponents can't play, the
  // units defeated (their card ids)
  discounts: Discount[]
  // "The next [{Jedi}] unit you play this phase enters play ready." (Aayla Secura, SKY)
  readyNext?: { player: PlayerId; trait: string }[]
  // "The next unit you play this phase gains [Shielded] for this phase." (Sabine Wren, Bargaining on Belief)
  shieldNext?: PlayerId[]
  // Names a player can't play: this phase, or while a unit stays in play (Ryder Azadi)
  banned: { player: PlayerId; name: string; unit?: string }[]
  // Unit names a player may play from their discard pile for free this phase, readied as they
  // are played (The Sleeper Has Awakened); a game saved before it had none
  awakened?: { player: PlayerId; name: string }[]
  // "For this phase, you may play those cards from your discard pile for free." (Sifo-Dyas): the cards
  // weakness: Weakness tokens given to it as it is played (Tireless Magnaguard)
  freeDiscard?: { player: PlayerId; id: string; weakness?: number }[]
  // Cards a player may play from their discard pile this phase, paying for them (Boga)
  discardPlays?: { player: PlayerId; id: string }[]
  // Token upgrades created with no unit, waiting to attach to the player's leader as it deploys (Foresight)
  waitingTokens?: { player: PlayerId; name: string }[]
  // Weakness tokens a card played from the discard pile this phase gets (Delta Squad)
  weaknessOnReplay?: { player: PlayerId; id: string; count: number }[]
  // "For this phase, you may play that card from their discard pile, ignoring its aspect penalties."
  // (Obi-Wan Kenobi, Finding What Doesn't Exist): the cards, in the opponent's discard pile
  foreignDiscard?: { player: PlayerId; id: string }[]
  // "The next time you use a \"When Played\" ability this phase, you may use that ability again."
  // (Qui-Gon Jinn's Aethersprite): the players waiting for it, this phase
  whenPlayedAgain?: PlayerId[]
  defeatedThisPhase: string[]
  // What each player did this phase (game.ts notePhase): cards played, a token upgrade given
  // units: the units each played (Origin Tree Shyyyo's first, second and third of the round)
  thisPhase?: { phase: number; played: [number, number]; gaveToken: [boolean, boolean]; units?: [number, number]; created?: [boolean, boolean]; drew?: [number, number] }
  // The next unit a player plays gains these keywords for this phase (The Warrior)
  grantNext?: { player: PlayerId; keywords: Keywords }[]
  // Damage to each enemy unit in an arena at the start of the next regroup phase (Seismic Detonation)
  regroupBlasts?: { player: PlayerId; name: string; arena: 'ground' | 'space'; amount: number }[]
  // "For this phase, each unit in that arena gains: "On Attack: Deal 2 damage to this unit."" (Treacherous Minefield)
  minefields?: { units: string[]; phase: number; amount: number; name: string }[]
  // Every unit defeated this phase, tokens and leaders too: who controlled it, and its card; a
  // game saved before it had none
  fallen?: { player: PlayerId; def: string }[]
  borrowed: Borrowed[]
  // "At the start of the next regroup phase, return that unit to its owner's hand." (Commandeer)
  returnAtRegroup?: string[]
  // Units to defeat when the next regroup phase starts (Worm Signs)
  doomed: string[]
  // Units dealt lethal combat damage, until their defeat ("defeated by combat damage": Paz Vizsla)
  combatKills?: string[]
  // The phase each player's last upgrade was defeated in (Baylan Skoll)
  upgradeFell?: [number, number]
  // Abilities waiting for the next action phase to start ("at the start of the next action
  // phase, …"): the card's script's later ability, with what it noted; a game saved before it
  // had none
  later?: { player: PlayerId; id: string; def: string; data?: number }[]
  // Units that can't ready this round, the regroup phase included (Shigawire Snare); a game
  // saved before it had none
  held?: string[]
  // Each player's Force token (SWU, Legends of the Force): "The Force is with you" makes it, "use
  // the Force" spends it; one at most
  force?: [boolean, boolean]
  // The attack under way, for what applies while attacking and the defender's own abilities
  attack: { attacker: string; target: string | 'base' } | null
  // The cards each player revealed last, and the card that made them reveal them (card ids);
  // a game saved before it had none
  revealed?: [Revealed | null, Revealed | null]
  // While an ability waits for an answer
  prompt: Prompt | null
  pending: Pending | null
  // The copies that are not plain, by card id; a game saved before them had none
  printings?: Record<string, Printing>
  // The art each player's deck shows its cards with (SWU), by card id: a printing's "SET-NUMBER"
  arts?: [Record<string, string>, Record<string, string>]
}

export type Action =
  | { type: 'first'; goFirst: boolean }
  | { type: 'mulligan'; take: boolean }
  | { type: 'resource'; cards: string[] }
  // From the hand; from the resources using Smuggle; from the discard pile when the card says
  // so; for a Spice token instead of its cost when the card says so
  // pilot: as an upgrade, using Piloting (attachTo the Vehicle)
  | { type: 'play'; card: string; attachTo?: string; smuggle?: boolean; discard?: boolean; spice?: boolean; awakened?: boolean; pilot?: boolean; creditsFirst?: boolean | number; foreign?: boolean }
  | { type: 'attack'; attacker: string; target: string | 'base' }
  // attachTo: a pilot leader deployed as an upgrade on that Vehicle
  | { type: 'deploy'; attachTo?: string }
  // A leader's or unit's Action ability, by its number on the card
  // creditsFirst: its cost paid with Credit tokens before resources, all of them or that many (by default, resources
  // first, Credit tokens only for what they can't pay). Not listed among the legal actions.
  | { type: 'ability'; source: string; index: number; creditsFirst?: boolean | number }
  | { type: 'answer'; picks: string[] }
  // Taking back the action a question that allows it interrupted
  | { type: 'cancel' }
  | { type: 'initiative' }
  | { type: 'pass' }
  | { type: 'concede' }

export class IllegalAction extends Error {}
