// Best-of-3 matches between two Featured Decks, AI against AI: game 1 with the main decks, games
// 2 and 3 with each side's sideboard plans for the opponent's tags applied (set in the Deck
// Builder's Sideboard tab, kept in the Featured Decks; SIDE: a plan file instead). The
// first game's first player is the coin flip; after that the loser of the last game chooses (the
// AI goes first). Each game kept as a record in server/records/<name>.jsonl.
//
//   SIDE=path/to/plan.json node tools/bo3.ts <deck a> <deck b> [matches=50] [seed=1] [name]
//
// A plan file: one plan or a list, each for a deck (any part of its name), against some
// opponents (any part of their names; none: all), the cards out and in by id and count:
//   { "deck": "Veiled Icons Mace", "against": ["Vader", "Luke Hero"],
//     "out": { "swu-LAW-039": 3 }, "in": { "swu-SEC-078": 3 } }
// SIDED_ONLY=1: every game with the sideboard plans (no game 1 with the main decks), the seats
// swapped each game as matchup.ts does: the sided list's plain win rate.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chooseAction, type Weighed } from '../engine/ai.ts'
import { createGame } from '../engine/game.ts'
import { recordAction, startRecord } from '../engine/record.ts'
import type { DeckList, PlayerId } from '../engine/types.ts'
import { deckList, featuredDeck, loadDefs } from './dune.ts'

type Plan = { deck: string; against?: string[]; out: Record<string, number>; in: Record<string, number> }
const [a = '', b = '', countArg = '50', seedArg = '1', nameArg] = process.argv.slice(2)
const defs = loadDefs()
const plans: Plan[] = process.env.SIDE ? [JSON.parse(readFileSync(process.env.SIDE, 'utf8'))].flat() : []
const sidedOnly = !!process.env.SIDED_ONLY
const main = [deckList(a, defs), deckList(b, defs)] as [DeckList, DeckList]

// A deck with its plan against that opponent applied: each card out removed that many times,
// each card in added
function sided(deck: DeckList, foe: DeckList): DeckList {
  const has = (part: string, name: string) => name.toLowerCase().includes(part.toLowerCase())
  // A plan file's, else the deck's own plans for each tag the opponent has, added together
  const own = () => {
    const tags = (featuredDeck(foe.name)?.tags ?? []).map((t) => t.toLowerCase())
    const mine = (featuredDeck(deck.name)?.sidePlans ?? []).filter((p) => tags.includes(p.tag.toLowerCase()))
    if (!mine.length) return undefined
    const sum = (maps: Record<string, number>[]) => maps.reduce<Record<string, number>>((all, m) => { for (const [id, n] of Object.entries(m)) all[id] = (all[id] ?? 0) + n; return all }, {})
    console.error(`${deck.name} vs ${foe.name}: plans ${mine.map((p) => p.tag).join(", ")}`)
    return { deck: deck.name, out: sum(mine.map((p) => p.out)), in: sum(mine.map((p) => p.in)) }
  }
  const plan = plans.length ? plans.find((p) => has(p.deck, deck.name) && (!p.against?.length || p.against.some((x) => has(x, foe.name)))) : own()
  if (!plan) return deck
  const cards = [...deck.deck]
  for (const [id, n] of Object.entries(plan.out)) {
    for (let i = 0; i < n; i++) {
      const at = cards.indexOf(id)
      if (at < 0) throw new Error(`${deck.name}: no ${id} left to take out`)
      cards.splice(at, 1)
    }
  }
  for (const [id, n] of Object.entries(plan.in)) {
    if (!defs.some((d) => d.id === id)) throw new Error(`Unknown card ${id}`)
    cards.push(...Array<string>(n).fill(id))
  }
  if (cards.length !== deck.deck.length) console.error(`${deck.name}: ${deck.deck.length} cards, ${cards.length} sided`)
  return { ...deck, name: deck.name, deck: cards }
}
const side = [sided(main[0], main[1]), sided(main[1], main[0])] as [DeckList, DeckList]

const name = nameArg ?? `bo3-${a}-${b}`.toLowerCase().replace(/[^a-z0-9]+/g, '-')
const dir = fileURLToPath(new URL('../records/', import.meta.url))
mkdirSync(dir, { recursive: true })
const file = `${dir}${name}.jsonl`
writeFileSync(file, '')

// One game; `first`: the deck (0 = a, 1 = b) that goes first, or none for the coin flip.
// Its winner by deck, or null
function play(lists: [DeckList, DeckList], seed: number, seats: [number, number], first?: number) {
  const ordered = [lists[seats[0]], lists[seats[1]]] as [DeckList, DeckList]
  // The loser of the last game chooses (the AI goes first)
  const chooser = first === undefined ? undefined : (seats.indexOf(first) as PlayerId)
  const record = startRecord(seed, ordered, [{ kind: 'ai' }, { kind: 'ai' }], name, chooser)
  let state = createGame({ seed, defs, decks: ordered, chooser })
  for (let steps = 0; state.phase !== 'over' && steps < 5000; steps++) {
    let moved = false
    for (const p of [0, 1] as const) {
      const why: Weighed[] = []
      const action = chooseAction(state, p, why)
      if (!action) continue
      state = recordAction(record, state, p, action, why.slice(0, 3))
      moved = true
      break
    }
    if (!moved) break
  }
  appendFileSync(file, JSON.stringify(record) + '\n')
  if (state.phase !== 'over' || state.winner === 'draw' || state.winner == null) return null
  return seats[state.winner]
}

const count = Number(countArg)
const t = { games: [0, 0], g1: [0, 0], sidedGames: [0, 0], matches: [0, 0], length: [0, 0, 0, 0] }
for (let m = 0; m < count; m++) {
  const seed = Number(seedArg) * 1000 + m * 3
  if (sidedOnly) {
    const w = play(side, seed, m % 2 === 0 ? [0, 1] : [1, 0])
    if (w !== null) t.games[w]++
    continue
  }
  // Seats swap each match, as matchup.ts swaps them each game
  const seats: [number, number] = m % 2 === 0 ? [0, 1] : [1, 0]
  const wins = [0, 0]
  let last: number | null = null
  for (let g = 0; g < 3 && wins[0] < 2 && wins[1] < 2; g++) {
    const lists = g === 0 ? main : side
    const first = last === null ? undefined : 1 - last
    const w = play(lists, seed + g, seats, g === 0 ? undefined : first)
    if (w === null) continue
    wins[w]++
    t.games[w]++
    if (g === 0) t.g1[w]++
    else t.sidedGames[w]++
    last = w
  }
  if (wins[0] !== wins[1]) t.matches[wins[0] > wins[1] ? 0 : 1]++
}
const pct = (x: number[], i: number) => `${x[i]}/${x[0] + x[1]} (${Math.round((100 * x[i]) / Math.max(1, x[0] + x[1]))}%)`
if (sidedOnly) console.log(`${main[0].name} vs ${main[1].name}, sided every game: games ${pct(t.games, 0)}`)
else {
  console.log(`${main[0].name} vs ${main[1].name}, ${count} best-of-3 matches`)
  console.log(`  ${main[0].name}: matches ${pct(t.matches, 0)}; game 1 (main) ${pct(t.g1, 0)}; games 2-3 (sided) ${pct(t.sidedGames, 0)}; all games ${pct(t.games, 0)}`)
}
console.log(`Records: ${file}`)
