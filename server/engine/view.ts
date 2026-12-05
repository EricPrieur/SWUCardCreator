import { abilityLabel, handPrice, attachPrices, handRevealed, hpOf, isHidden, keywordsOf, legalActions, powerOf, seesTopCard, waitingFor } from './game.ts'
import { scriptStatus } from './scripts.ts'
import type { Action, CardDef, GameState, Inst, Keywords, LogEntry, Phase, PlayerId, Printing, Prompt, UnitState, Revealed } from './types.ts'

// What one player is shown of the game: the open information, their own hand and resources,
// and only the size of everything hidden (the opponent's hand and resources, both decks)
export type SideView = {
  name: string
  // Regroup: chose not to resource a card this round
  skippedResource: boolean
  leader: GameState['players'][0]['leader']
  base: GameState['players'][0]['base']
  deckCount: number
  // null for the opponent's hand, unless they play with it revealed
  hand: Inst[] | null
  // The top card of your deck, when a card lets you look at it at any time
  topCard?: Inst
  handCount: number
  // Every card drawn this game
  drawn: number
  discard: Inst[]
  // Cards purged (SKY's inherit): out of the game, face up
  purged: Inst[]
  // card is null for the opponent's: resources are facedown
  resources: { card: Inst | null; exhausted: boolean }[]
  // With their power, HP and keywords as they are now, upgrades and all
  // hidden: Hidden keeps it from being attacked now, the phase it entered play
  units: (UnitState & { power: number; hp: number; keywords: Keywords; hidden: boolean })[]
  spice: Inst[]
  // Their Credit tokens (SWU), in their resource zone
  credits: number
  // Their Force token (SWU): the Force is with them
  force?: boolean
  // The cards they revealed last (from their deck, say), and the card that revealed them
  revealed: Revealed | null
  // Yours: what each card in your hand costs you to play now
  prices?: Record<string, number>
  // Yours: an upgrade's cost onto each unit it can go on, when that differs between them
  attachPrices?: Record<string, Record<string, number>>
}

export type PlayerView = {
  you: PlayerId
  round: number
  // Which phase of the game this is, to tell the units that entered play in it
  phaseCount: number
  phase: Phase
  active: PlayerId
  initiative: PlayerId
  initiativeTaken: boolean
  winner: PlayerId | 'draw' | null
  waitingFor: PlayerId[]
  // A question an ability asks you, in full; one it asks your opponent, without its choices
  prompt: Prompt | { player: PlayerId; text: string } | null
  players: [SideView, SideView]
  log: LogEntry[]
  // What you may do now
  actions: Action[]
  // The Action abilities among them, with what each says
  abilities: { source: string; index: number; label: string }[]
  // The cards named anywhere in this view, and whether each one's text does anything yet
  defs: Record<string, CardDef & { script: ReturnType<typeof scriptStatus> }>
  // How the cards seen in this view look, those not plain, by card id
  printings: Record<string, Printing>
  // The art each player's deck shows its cards with (SWU): seen by both
  arts?: [Record<string, string>, Record<string, string>]
}

// watching: the game as a spectator sees it, from your seat but as neither player: no hand or
// resources face up but those shown to everyone, nothing to answer and nothing to do
export function viewFor(state: GameState, you: PlayerId, watching = false): PlayerView {
  const players = state.players.map((player, p) => {
    const mine = !watching && p === you
    return {
      name: player.name,
      skippedResource: !!player.skippedResource,
      leader: { ...player.leader },
      base: { ...player.base, upgrades: (player.base.upgrades ?? []).map((u) => ({ ...u })) },
      deckCount: player.deck.length,
      hand: mine || handRevealed(state, p as PlayerId) ? player.hand.map((c) => ({ ...c })) : null,
      ...(mine && seesTopCard(state, p as PlayerId) && player.deck[0] && { topCard: { ...player.deck[0] } }),
      handCount: player.hand.length,
      drawn: player.drawn,
      discard: player.discard.map((c) => ({ ...c })),
      purged: (player.purged ?? []).map((c) => ({ ...c })),
      resources: player.resources.map((r) => ({ card: mine ? { ...r.card } : null, exhausted: r.exhausted })),
      units: player.units.map((u) => ({ ...structuredClone(u), power: powerOf(state, u), hp: hpOf(state, u), keywords: keywordsOf(state, u), hidden: isHidden(state, u) })),
      spice: player.spice.map((t) => ({ ...t })),
      credits: player.credits?.length ?? 0,
      ...(state.force?.[p as PlayerId] && { force: true }),
      revealed: state.revealed?.[p as PlayerId] ?? null,
      ...(mine && { prices: Object.fromEntries(player.hand.map((c) => [c.id, handPrice(state, p as PlayerId, state.defs[c.def])])) }),
      ...(mine && {
        attachPrices: Object.fromEntries(
          player.hand
            .map((c) => [c.id, attachPrices(state, p as PlayerId, state.defs[c.def])] as const)
            .filter(([, prices]) => new Set(Object.values(prices)).size > 1),
        ),
      }),
    }
  }) as [SideView, SideView]

  const prompt = state.prompt
  const asked = prompt && !watching && prompt.player === you ? prompt : prompt && { player: prompt.player, text: prompt.text }

  const named = new Set<string>()
  // The cards this view shows face up, by id
  const seen = new Set<string>()
  if (asked && 'options' in asked) for (const option of asked.options) if (option.def) named.add(option.def)
  if (asked && 'seen' in asked)
    for (const card of asked.seen ?? []) {
      named.add(card.def)
      seen.add(card.id)
    }
  if (asked && 'source' in asked && asked.source) named.add(asked.source)
  if (asked && 'card' in asked && asked.card) named.add(asked.card)
  for (const side of players) {
    named.add(side.leader.def)
    named.add(side.base.def)
    for (const up of side.base.upgrades ?? []) {
      named.add(up.def)
      seen.add(up.id)
    }
    for (const c of [...(side.hand ?? []), ...side.discard, ...side.spice, ...(side.topCard ? [side.topCard] : [])]) {
      named.add(c.def)
      seen.add(c.id)
    }
    for (const r of side.resources)
      if (r.card) {
        named.add(r.card.def)
        seen.add(r.card.id)
      }
    for (const u of side.units) {
      named.add(u.def)
      seen.add(u.id)
      for (const up of u.upgrades) {
        named.add(up.def)
        seen.add(up.id)
      }
    }
  }

  const actions = watching ? [] : legalActions(state, you)
  return {
    you,
    round: state.round,
    phaseCount: state.phaseCount,
    phase: state.phase,
    active: state.active,
    initiative: state.initiative,
    initiativeTaken: state.initiativeTaken,
    winner: state.winner,
    waitingFor: waitingFor(state),
    prompt: asked,
    players,
    log: state.log.slice(),
    actions,
    abilities: actions.flatMap((a) =>
      a.type === 'ability' ? [{ source: a.source, index: a.index, label: abilityLabel(state, you, a.source, a.index) }] : [],
    ),
    defs: Object.fromEntries([...named].map((id) => [id, { ...state.defs[id], script: scriptStatus(state.defs[id]) }])),
    printings: Object.fromEntries(Object.entries(state.printings ?? {}).filter(([id]) => seen.has(id))),
    ...(state.arts && { arts: state.arts }),
  }
}
