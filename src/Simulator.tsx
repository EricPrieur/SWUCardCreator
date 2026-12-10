import { SupporterMark } from './Support'
import { isSupporter } from '../server/tiers.ts'
import { deckBack, setCode } from '../server/cardBacks.ts'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { asset } from './asset'
import { api, API_URL, useAccount, type Session } from './api'
import { Modal } from './account'
import { deckScope, loadAccountDecks } from './accountCards'
import { DECKS_KEY, loadDecks, type Card, type Deck, type SealedPool } from './cards'
import { AI_VERSION, chooseAction, CURVE_TOP, deckPlan, type Weighed } from '../server/engine/ai.ts'
import { cardDef, randomDeck, type SavedCard } from '../server/engine/cards.ts'
import { createGame, sameAction } from '../server/engine/game.ts'
import { recordAction, replay, startRecord, type GameRecord } from '../server/engine/record.ts'
import { viewFor, type PlayerView, type SideView } from '../server/engine/view.ts'
import type { Action, Arena, CardDef, GameState, PlayerId, Printing } from '../server/engine/types.ts'
import { gameLog, type SavedGame } from './gameLog'
import {
  followRoom,
  joinRoom,
  keepSeat,
  keptSeat,
  leaveRoom,
  listRooms,
  openRoom,
  roomInfo,
  sendChat,
  sendMove,
  type ChatLine,
  type OnlineSeat,
  type RoomInfo,
  type RoomSnapshot,
} from './online'
import { combatSounds } from './combatSounds'
import { DeckGlance, type GlanceCard } from './DeckGlance'
import './Simulator.css'

// The game simulator: you against a first AI, on the DUNE set as exported to the Showcase,
// with saved decks or decks made at random.
// The engine runs here in the browser for now; online games will run it on the server, and
// this screen only ever draws a player's view and sends their actions.

// Options past this many are typed in, not a button each
const TYPE_IN_OVER = 6
const SET = 'DUNE'
const YOU: PlayerId = 0
const AI: PlayerId = 1
// How long the AI seems to think before each action, in milliseconds
const AI_DELAY = 700

// A card's image by its name in the Showcase; a Prescient card's, drawn here, and a community
// card's, from the server, are URLs already, and an SWU card's a path made by asset(), which on
// the site starts "./" (its base is relative: taken for a name, every SWU image broke on the site
// and none on the dev server, whose base is "/"; 2026-11-27)
const img = (image: string) =>
  /^(blob:|data:|https?:|\.?\/)/.test(image) ? image : asset(`/showcase/${SET}/${image}.jpg`)
const isPrescient = (printing?: Printing) => printing === 'prescient' || printing === 'prescient-foil'
const isFoil = (printing?: Printing) => printing === 'foil' || printing === 'prescient-foil'
// A banner's colour: its card's first aspect, Vigilance to Command before Heroism or Villainy
const ASPECT_ORDER = ['Vigilance', 'Command', 'Aggression', 'Cunning', 'Heroism', 'Villainy']
const aspectClass = (aspects: string[]) => {
  const first = ASPECT_ORDER.find((a) => aspects.includes(a))
  return first ? ` aspect-${first.toLowerCase()}` : ''
}
// A stat's class beside its printed value: ' up' when raised, ' down' when lowered
const statShift = (now: number, printed = now) => (now > printed ? ' up' : now < printed ? ' down' : '')

// The set's cards, and each one's images: its front and a leader's unit side. A two-sided
// base is two cards, its second side's id ending in BACK_SIDE, as the Deck Builder has it.
// spiceArt: the Spice token's art, its pile of spice shown on the tokens on the board
// cards: each card as saved, its art found in the Showcase, to draw its Prescient version
// prescient: a community card's Prescient image, drawn as it was submitted (DUNE's are drawn here)
type SetCards = {
  defs: CardDef[]
  images: Record<string, { image: string; back?: string }>
  spiceArt?: string
  cards: Record<string, Card>
  prescient?: Record<string, string>
  // The Community Simulator's: each card's set, as the Community Deck Builder names it (DUNE, or a
  // maker's set code with their name), for the sets chosen to play
  setOf?: Record<string, string>
  // A community card's set's card back, an image id, when its maker gave the set one
  backOf?: Record<string, string>
  // SWU: each card's arts, "SET-NUMBER" to its sides' images, the default one first
  arts?: Record<string, { key: string; variant: string; image: string; back?: string }[]>
}
// A card's Prescient image: a community card's, kept on the server; DUNE's, drawn from its card
const hasPrescient = (set: SetCards, id: string) => !!(set.prescient?.[id] || set.cards[id])
const prescientImage = (set: SetCards, id: string, drawCard: (card: Card) => Promise<string>) =>
  set.prescient?.[id] ? Promise.resolve(set.prescient[id]) : drawCard(set.cards[id])
const BACK_SIDE = '#back'

// folder: DUNE's, or SWU (the SWU tab's real cards, their images found by their path)
export async function loadSet(folder = SET): Promise<SetCards> {
  // Asked again of the server each time, so a new export shows at once
  const response = await fetch(asset(`/showcase/${folder}/showcase.json`), { cache: 'no-cache' })
  if (!response.ok) throw new Error(`The ${folder} set isn't exported`)
  const entries: { image: string; back?: string; arts?: { set: string; number: string; variant: string; image: string; back?: string }[] }[] = (await response.json()).cards
  // The Default art the Deck Builder shows (Hyperspace, or Normal), for the cards a deck didn't pick
  const variant = (() => {
    try {
      return localStorage.getItem('swu.artVariant') ?? 'Hyperspace'
    } catch {
      return 'Hyperspace'
    }
  })()
  // A comma left as it is: Vite's dev server doesn't decode %2C and answers with the page
  // (No Glory, Only Results, the user, 2026-12-05), as App's fileUrl does
  const artPath = (file: string) => asset(`/showcase/${folder}/${file.split('/').map((part) => encodeURIComponent(part).replace(/%2C/gi, ',')).join('/')}`)
  // A few at a time, each tried twice: hundreds at once (SWU's 600, with DUNE's in the Community
  // Simulator) can fail to fetch, and one card failing left the whole set out (2026-12-09)
  const one = async (entry: (typeof entries)[number]) => {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const saved = await fetch(asset(`/showcase/${folder}/${entry.image}.json`), { cache: 'no-cache' })
        return { entry, card: saved.ok ? ((await saved.json()) as SavedCard) : undefined }
      } catch {
        // Once more, then without it
      }
    }
    return { entry, card: undefined }
  }
  const cards: Awaited<ReturnType<typeof one>>[] = new Array(entries.length)
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(24, entries.length) }, async () => {
      while (next < entries.length) {
        const index = next++
        cards[index] = await one(entries[index])
      }
    }),
  )
  const set: SetCards = { defs: [], images: {}, cards: {} }
  const path = (image?: string) => (image && folder !== SET ? asset(`/showcase/${folder}/${image}.jpg`) : image)
  for (const { entry, card } of cards) {
    const d = card && cardDef(card)
    if (!d) continue
    set.defs.push(d)
    set.images[d.id] = { image: path(entry.image)!, back: path(entry.back) }
    if (entry.arts?.length) {
      const arts = entry.arts.map((art) => ({ key: `${art.set}-${art.number}`, variant: art.variant, image: artPath(art.image), back: art.back && artPath(art.back) }))
      const shown = arts.find((art) => art.variant === variant) ?? arts.find((art) => art.variant === 'Normal') ?? arts[0]
      ;(set.arts ??= {})[d.id] = [shown, ...arts.filter((art) => art !== shown)]
      set.images[d.id] = { image: shown.image, back: shown.back ?? path(entry.back) }
    }
    const inSet = (art?: { src?: string }) => (art?.src ? { zoom: 1, x: 0, y: 0, ...art, src: asset(`/showcase/${SET}/${art.src}`) } : undefined)
    const saved = card as unknown as Card
    set.cards[d.id] = { ...saved, art: inSet(saved.art), prescient: saved.prescient && { ...saved.prescient, art: inSet(saved.prescient.art) } }
    if (card.frameId === 'spice-token' && card.art?.src) set.spiceArt = asset(`/showcase/${SET}/${card.art.src}`)
    const second = d.type === 'base' && card.backFrameId && cardDef({ ...card, id: card.id + BACK_SIDE, frameId: card.backFrameId })
    if (second && entry.back) {
      set.defs.push(second)
      set.images[second.id] = { image: path(entry.back)! }
      // Its arts' other sides
      const backs = set.arts?.[d.id]?.flatMap((art) => (art.back ? [{ ...art, image: art.back, back: undefined }] : []))
      if (backs?.length) {
        set.arts![second.id] = backs
        set.images[second.id] = { image: backs[0].image }
      }
    }
  }
  return set
}

// The Community Simulator's cards: the community cards an admin supported, each its own card
// (id community:<account>/<card>, its script found by that key), and DUNE's, which the Community
// Deck Builder offers too. Their images are the public ones the server keeps.
type CommunityCard = {
  key: string
  owner: string
  entry: { set?: string }
  data: SavedCard
  image: string
  backImage: string | null
  prescientImage?: string | null
}
// A community card's set, as the Community Deck Builder names it: two makers' sets of a code stay apart
const communitySetName = (card: CommunityCard) => `${card.entry.set?.toUpperCase() || 'NO SET'} (${card.owner})`
// The real SWU cards as one set in the Community Simulator, and the community's cards as one in
// the SWU Simulator (the user, 2026-12-09): each pool's own first, the other's off until ticked
export const SWU_SET = 'SWU'
export const COMMUNITY_SET = 'Community'
const noCards = () => ({ defs: [], images: {}, cards: {} }) as SetCards
export async function loadCommunitySet(pool: 'community' | 'SWU' = 'community'): Promise<SetCards> {
  const [own, other, { cards }, { backs }] = await Promise.all([
    // DUNE's alone, should the others not load; the SWU Simulator's SWU cards must, DUNE's with them
    pool === 'community' ? loadSet().catch(noCards) : loadSet(SWU_SET),
    pool === 'community' ? loadSet(SWU_SET).catch(noCards) : loadSet().catch(noCards),
    // DUNE's alone, should the community's not load
    api<{ cards: CommunityCard[] }>('/api/community/cards').catch(() => ({ cards: [] as CommunityCard[] })),
    api<{ backs: { userId: number; set: string; image: string }[] }>('/api/community/set-backs').catch(() => ({ backs: [] })),
  ])
  // The sets' card backs, by maker and set code
  const setBacks = new Map(backs.map((back) => [`${back.userId}:${back.set}`, back.image]))
  const set: SetCards = {
    ...own,
    // The Spice token's art: DUNE's
    spiceArt: own.spiceArt ?? other.spiceArt,
    defs: [...own.defs, ...other.defs],
    images: { ...own.images, ...other.images },
    cards: { ...own.cards, ...other.cards },
    arts: { ...own.arts, ...other.arts },
  }
  const backOf: Record<string, string> = {}
  set.backOf = backOf
  const url = (id: string) => `${API_URL}/api/public/images/${id}`
  const setOf: Record<string, string> = Object.fromEntries([
    ...own.defs.map((d) => [d.id, pool === 'community' ? SET : SWU_SET]),
    // The other: SWU's in the Community Simulator, DUNE's in the SWU one
    ...other.defs.map((d) => [d.id, pool === 'community' ? SWU_SET : SET]),
  ])
  set.setOf = setOf
  for (const card of cards) {
    const id = `community:${card.key}`
    const d = cardDef({ ...card.data, id })
    if (!d) continue
    // Each maker's set its own in both Simulators, behind the one Community pill
    setOf[id] = setOf[id + BACK_SIDE] = communitySetName(card)
    const back = setBacks.get(`${card.key.split('/')[0]}:${setCode(card.entry.set)}`)
    if (back) backOf[id] = backOf[id + BACK_SIDE] = back
    set.defs.push({ ...d, community: card.key })
    set.images[id] = { image: url(card.image), back: d.type === 'leader' && card.backImage ? url(card.backImage) : undefined }
    if (card.prescientImage) (set.prescient ??= {})[id] = url(card.prescientImage)
    const second = d.type === 'base' && card.data.backFrameId && cardDef({ ...card.data, id: id + BACK_SIDE, frameId: card.data.backFrameId })
    if (second && card.backImage) {
      set.defs.push({ ...second, community: card.key })
      set.images[second.id] = { image: url(card.backImage) }
    }
  }
  return set
}

// Which cards a Simulator plays, and where its decks are: DUNE's, the community's, or the real SWU
// cards of the SWU tab (no Sealed; online games since 2026-12-05)
export type SimPool = 'DUNE' | 'community' | 'SWU'
const poolKey = (pool: SimPool, key: string) => (pool === 'DUNE' ? key : `${key}.${pool}`)

// The decks made in the Deck Builder, and in the set's Showcase: the account's when signed in,
// this browser's otherwise. Only those whose leader and base are cards of the set, and that have
// cards to draw, can play.
type SavedDeck = Deck & { from: string }
const deckSources = [
  { from: 'Deck Builder', scope: 'showroom', key: undefined },
  { from: `${SET} Showcase`, scope: `showcase:${SET}`, key: `dune-unlimited.decks.${SET}` },
]
const COMMUNITY_DECKS = 'Community Decks'
const communitySources = [{ from: COMMUNITY_DECKS, scope: 'showcase:community', key: 'dune-unlimited.decks.community' }]
const swuSources = [{ from: 'SWU Decks', scope: 'showcase:SWU', key: 'dune-unlimited.decks.SWU' }]

// The decks built from Sealed pools, the Deck Builder's and the Showcase's, each named with
// its pool's; the newest first, the pools and their decks being kept in the order they were made
const SEALED = 'Sealed Decks'
const sealedSources = [DECKS_KEY, `${DECKS_KEY}.${SET}`]
const communitySealedSources = [`${DECKS_KEY}.community`]
async function loadSealedDecks(account: Session | null, pool: SimPool = 'DUNE'): Promise<SavedDeck[]> {
  if (pool === 'SWU') return []
  const lists = await Promise.all(
    (pool === 'DUNE' ? sealedSources : communitySealedSources).map(async (prefix) => {
      const load = <T,>(key: string) => (account ? loadAccountDecks<T>(account, deckScope(key)).catch(() => [] as T[]) : Promise.resolve(loadDecks<T>(key)))
      const pools = await load<SealedPool>(`${prefix}.sealed-pools`)
      const decks = await Promise.all(
        pools.map(async (pool) => (await load<Deck>(`${prefix}.sealed.${pool.id}`)).map((deck) => ({ ...deck, name: `${deck.name} (${pool.name})`, from: SEALED }))),
      )
      return decks.flat()
    }),
  )
  return lists.flat().reverse()
}

// Decks anyone may try, signed in or not, which ship with the site
const FEATURED = 'Featured Decks'
type FeaturedDeck = Pick<Deck, 'id' | 'name' | 'leader' | 'base' | 'cards'>
async function loadFeaturedDecks(pool: SimPool): Promise<SavedDeck[]> {
  // The SWU tab's: its own list, the swudb decks imported and those featured from its Deck Builder
  const file = pool === 'SWU' ? '/showcase/SWU/featured-decks.json' : '/sim/featured-decks.json'
  const response = await fetch(asset(file), { cache: 'no-cache' }).catch(() => undefined)
  const listed: FeaturedDeck[] = response?.ok ? await response.json().catch(() => []) : []
  // Newest first, in every simulator: a deck is added at the end of its list (the user, 2026-12-04)
  const decks = [...listed].reverse()
  const dune = decks.map((deck) => ({ ...deck, id: `featured-${deck.id}`, sets: pool === 'SWU' ? [] : [SET], sideboard: [], from: FEATURED }))
  if (pool !== 'community') return dune
  // The Community Simulator's: those their makers featured, kept on the server
  const { decks: community } = await api<{ decks: (FeaturedDeck & { userId: number; owner: string })[] }>('/api/community/featured').catch(() => ({
    decks: [],
  }))
  return [
    ...community.map((deck) => ({
      ...deck,
      id: `featured-${deck.userId}-${deck.id}`,
      sets: [],
      sideboard: [],
      from: FEATURED,
    })),
    ...dune,
  ]
}

async function loadSavedDecks(account: Session | null, set: SetCards, pool: SimPool = 'DUNE'): Promise<SavedDeck[]> {
  // The community's: its Deck Builder's decks, and DUNE's Featured Decks to play against
  const lists = await Promise.all([
    loadFeaturedDecks(pool),
    loadSealedDecks(account, pool),
    ...(pool === 'DUNE' ? deckSources : pool === 'SWU' ? swuSources : communitySources).map(async ({ from, scope, key }) => {
      const decks = account ? await loadAccountDecks(account, scope).catch(() => [] as Deck[]) : loadDecks(key)
      return decks.map((deck) => ({ ...deck, from }))
    }),
  ])
  const known = new Set(set.defs.map((d) => d.id))
  return lists
    .flat()
    .filter((deck) => deck.leader && deck.base && known.has(deck.leader) && known.has(deck.base))
    .filter((deck) => deckList(deck, set).deck.length)
    .map((deck) => (deck.from === FEATURED && set.setOf && pool === 'community' ? { ...deck, name: `${deck.name} (${setsOfDeck(deck, set)})` } : deck))
}

// The Community Simulator's Featured Decks say which set they are of: one set's name, or Multi
function setsOfDeck(deck: Deck, set: SetCards) {
  const names = new Set([deck.leader, deck.base, ...deck.cards.map((c) => c.id)].flatMap((id) => (id && set.setOf?.[id] ? [set.setOf[id]] : [])))
  return names.size === 1 ? [...names][0] : 'Multi'
}

// A deck as the engine takes it; cards that aren't in the set are left out
function deckList(deck: Deck, set: SetCards) {
  const playable = new Set(set.defs.filter((d) => ['unit', 'upgrade', 'event'].includes(d.type)).map((d) => d.id))
  const entries = deck.cards.filter((entry) => playable.has(entry.id))
  // Each copy's printing, in the deck's order: its Prescient and foil copies, then the plain ones
  const printings = entries.flatMap((entry) => {
    const kinds = (['prescient', 'foil', 'prescient-foil'] as const).flatMap((kind) => Array(entry.versions?.[kind] ?? 0).fill(kind) as Printing[])
    return [...kinds, ...Array(Math.max(0, entry.count - kinds.length)).fill(null)].slice(0, entry.count) as (Printing | null)[]
  })
  // The art of each card it plays (SWU): the one picked, else its Default art's (none: the
  // viewer's), so an opponent sees what its player does
  const own = [...new Set([deck.leader, deck.base, ...entries.map((entry) => entry.id)].flatMap((id) => (id ? [id.replace(BACK_SIDE, '')] : [])))]
  const arts = Object.fromEntries(
    own.flatMap((id) => {
      const picked = deck.arts?.[id]
      const choices = set.arts?.[id]
      const fallback = deck.artVariant && choices ? (choices.find((a) => a.variant === deck.artVariant) ?? choices.find((a) => a.variant === 'Normal')) : undefined
      const key = picked && choices?.some((a) => a.key === picked) ? picked : fallback?.key
      return key ? [[id, key]] : []
    }),
  )
  return {
    leader: deck.leader as string,
    base: deck.base as string,
    deck: entries.flatMap((entry) => Array(entry.count).fill(entry.id) as string[]),
    ...(printings.some(Boolean) && { printings }),
    ...(Object.keys(arts).length && { arts }),
  }
}

// A deck chosen as the engine takes it, and the name it goes by: a saved deck, one of them at
// random (not `not`, when there are others), or one made at random
function resolveChoice(choice: Choice, set: SetCards, decks: SavedDeck[], not?: Deck) {
  const pick = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)]
  let deck: Deck | undefined
  if (choice.startsWith('deck:')) deck = decks.find((d) => `deck:${d.id}` === choice)
  else if (choice === 'random' && decks.length) deck = pick(decks)
  else if (choice === 'different-random' && decks.length) deck = pick(decks.length > 1 ? decks.filter((d) => d !== not) : decks)
  return { deck, list: deck ? deckList(deck, set) : randomDeck(set.defs), name: deck?.name ?? 'Random' }
}

// The Community Simulator's sets left out, remembered: each set is played until it is unticked, a
// new one too. Decks with a card of a set left out aren't offered, and a random deck keeps to the others.
const SETS_OFF_KEY = 'dune-unlimited.simulator.sets-off.community'
const setsOffKey = (pool: SimPool) => (pool === 'SWU' ? `${SETS_OFF_KEY}.SWU` : SETS_OFF_KEY)
// The other games' sets (SWU in the Community Simulator; the community's and DUNE's in the SWU one)
// are off until ticked: each once, as it first appears, kept off then as any choice is
const OTHER_SET_KEY = 'dune-unlimited.simulator.other-set-seen'
const otherSets = (pool: SimPool) => (pool === 'SWU' ? [COMMUNITY_SET, SET] : [SWU_SET])
function rememberedSetsOff(pool: SimPool): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(setsOffKey(pool)) ?? '[]')
    const off: string[] = Array.isArray(saved) ? saved : []
    // The first other set was marked seen under the pool alone
    const seenKey = (name: string, index: number) => (index === 0 ? `${OTHER_SET_KEY}.${pool}` : `${OTHER_SET_KEY}.${pool}.${name}`)
    const unseen = otherSets(pool).filter((name, index) => !localStorage.getItem(seenKey(name, index)))
    if (!unseen.length) return off
    otherSets(pool).forEach((name, index) => localStorage.setItem(seenKey(name, index), '1'))
    const next = [...new Set([...off, ...unseen])]
    localStorage.setItem(setsOffKey(pool), JSON.stringify(next))
    return next
  } catch {
    return otherSets(pool)
  }
}
// A community set: any but DUNE and SWU
const isCommunityName = (name: string) => name !== SET && name !== SWU_SET && name !== COMMUNITY_SET
// A set is played unless off, or a community set with the Community pill off (COMMUNITY_SET in the list)
const setPlayed = (name: string, off: string[]) => !off.includes(name) && !(isCommunityName(name) && off.includes(COMMUNITY_SET))
// The cards of the sets played, and the decks that keep to them
function keepToSets(set: SetCards, decks: SavedDeck[], off: string[]) {
  const setOf = set.setOf
  if (!setOf || !off.length) return { set, decks }
  const played = (id: string) => setPlayed(setOf[id] ?? SET, off)
  return {
    set: { ...set, defs: set.defs.filter((d) => played(d.id)) },
    decks: decks.filter((deck) => [deck.leader, deck.base, ...deck.cards.map((c) => c.id)].every((id) => !id || played(id))),
  }
}

// What each side plays: a deck made at random, one of the saved decks at random (for the AI, a
// different one from yours when there are two), or a saved deck, as deck:<id>
type Choice = 'random-generated' | 'random' | 'different-random' | `deck:${string}`
const CHOICE_KEY = 'dune-unlimited.simulator.decks'

function rememberedChoices(pool: SimPool = 'DUNE'): [Choice, Choice] {
  try {
    const saved = JSON.parse(localStorage.getItem(poolKey(pool, CHOICE_KEY)) ?? 'null')
    if (Array.isArray(saved) && saved.length === 2) return saved as [Choice, Choice]
  } catch {
    // The defaults, then
  }
  return ['random-generated', 'random-generated']
}

// The game being played, kept in this browser after each move so that a reload (or coming back
// to the Simulator) can resume it, its server save going on too
const CURRENT_KEY = 'dune-unlimited.simulator.current'
type KeptGame = { record: GameRecord; deckNames: [string, string]; server: SavedGame | null }

function keptGame(pool: SimPool = 'DUNE'): KeptGame | null {
  try {
    const kept = JSON.parse(localStorage.getItem(poolKey(pool, CURRENT_KEY)) ?? 'null')
    return kept?.record?.actions ? kept : null
  } catch {
    return null
  }
}
function keepGame(kept: KeptGame | null, pool: SimPool = 'DUNE') {
  try {
    if (kept) localStorage.setItem(poolKey(pool, CURRENT_KEY), JSON.stringify(kept))
    else localStorage.removeItem(poolKey(pool, CURRENT_KEY))
  } catch {
    // Not kept, then: a reload ends the game
  }
}

// A deck's aspects, its leader's then its base's, as small icons
function DeckIcons(props: { deck: Deck; set: SetCards }) {
  const def = (id?: string | null) => (id ? props.set.defs.find((d) => d.id === id) : undefined)
  const aspects = [...(def(props.deck.leader)?.aspects ?? []), ...(def(props.deck.base)?.aspects ?? [])]
  if (!aspects.length) return null
  return (
    <span className="sim-deck-icons" title={aspects.join(', ')}>
      {aspects.map((aspect, index) => (
        <img key={index} src={asset(`/icons/aspect/${aspect.toLowerCase()}.png`)} alt={aspect} />
      ))}
    </span>
  )
}

// The deck choices as a menu, each saved deck with its aspects (a <select> can't show pictures)
function DeckMenu(props: {
  title: string
  value: Choice
  fixed: { value: Choice; label: string }[]
  groups: { from: string; decks: SavedDeck[] }[]
  set: SetCards
  // Which side of the screen the menu is on: its leader preview opens toward the middle
  side: 'me' | 'opp'
  onChange: (choice: Choice) => void
}) {
  const [open, setOpen] = useState(false)
  // The deck the pointer is on, whose leader shows beside the list
  const [hovered, setHovered] = useState<SavedDeck | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) setHovered(null)
    if (!open) return
    const away = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false)
    }
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', away)
      document.removeEventListener('keydown', key)
    }
  }, [open])
  const decks = props.groups.flatMap((group) => group.decks)
  const chosen = decks.find((deck) => `deck:${deck.id}` === props.value)
  const pick = (choice: Choice) => {
    props.onChange(choice)
    setOpen(false)
  }
  return (
    <div className="sim-deck-menu" ref={ref}>
      <button type="button" aria-haspopup="listbox" aria-expanded={open} aria-label={props.title} onClick={() => setOpen(!open)}>
        <span className="sim-deck-menu-name">{chosen ? chosen.name : props.fixed.find((f) => f.value === props.value)?.label}</span>
        {chosen && <DeckIcons deck={chosen} set={props.set} />}
        <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className="sim-deck-options" role="listbox" aria-label={props.title} onPointerLeave={() => setHovered(null)}>
          {props.fixed.map((option) => (
            <button key={option.value} type="button" role="option" aria-selected={option.value === props.value} onClick={() => pick(option.value)}>
              {option.label}
            </button>
          ))}
          {props.groups.map((group) => (
            <div key={group.from} role="group" aria-label={group.from}>
              <div className="sim-deck-group">{group.from}</div>
              {group.decks.map((deck) => (
                <button
                  key={deck.id}
                  type="button"
                  role="option"
                  aria-selected={`deck:${deck.id}` === props.value}
                  onPointerEnter={() => setHovered(deck)}
                  onClick={() => pick(`deck:${deck.id}`)}
                >
                  <span className="sim-deck-menu-name">{deck.name}</span>
                  <DeckIcons deck={deck} set={props.set} />
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
      {open && hovered && <LeaderPreview deck={hovered} set={props.set} side={props.side} />}
    </div>
  )
}

// A card's images as a deck shows it: the art it picked for it (SWU), else the set's
function deckImages(set: SetCards, deck: Deck, id: string) {
  const key = deck.arts?.[id.replace(BACK_SIDE, '')]
  const choices = set.arts?.[id]
  const art =
    (key ? choices?.find((a) => a.key === key) : undefined) ??
    (deck.artVariant ? (choices?.find((a) => a.variant === deck.artVariant) ?? choices?.find((a) => a.variant === 'Normal')) : undefined)
  return art ? { image: art.image, back: art.back ?? set.images[id]?.back } : set.images[id]
}

// A deck's leader, both its sides, beside the open deck menu
function LeaderPreview(props: { deck: SavedDeck; set: SetCards; side: 'me' | 'opp' }) {
  const images = props.deck.leader ? deckImages(props.set, props.deck, props.deck.leader) : undefined
  if (!images) return null
  // The deck's cards, each once with its copies
  const counts = new Map<string, number>()
  for (const id of deckList(props.deck, props.set).deck) counts.set(id, (counts.get(id) ?? 0) + 1)
  const cards = [...counts].flatMap(([id, count]): GlanceCard[] => {
    const def = props.set.defs.find((d) => d.id === id)
    if (!def) return []
    const kind = def.type === 'unit' ? (def.arena === 'space' ? 'Space' : 'Ground') : def.type === 'event' ? 'Event' : def.type === 'upgrade' ? 'Upgrade' : undefined
    return [{ cost: def.cost, kind, aspects: def.aspects, count }]
  })
  return (
    <div className={`sim-deck-preview ${props.side}`} aria-hidden="true">
      <div className="sim-deck-preview-sides">
        <img src={img(images.image)} alt="" />
        {images.back && <img src={img(images.back)} alt="" />}
      </div>
      <DeckGlance cards={cards} />
    </div>
  )
}

function DeckPicker(props: {
  title: string
  side: 'me' | 'opp'
  value: Choice
  decks: SavedDeck[]
  set: SetCards
  onChange: (choice: Choice) => void
}) {
  const { decks, set } = props
  const chosen = props.value.startsWith('deck:') ? decks.find((deck) => `deck:${deck.id}` === props.value) : undefined
  // A remembered deck that is gone is a random one
  const value = props.value.startsWith('deck:') && !chosen ? 'random-generated' : props.value
  // Your own decks first, those built from Sealed pools after the Deck Builder's, the ones that
  // ship with the site last
  const groups = [deckSources[0].from, COMMUNITY_DECKS, swuSources[0].from, SEALED, ...deckSources.slice(1).map(({ from }) => from), FEATURED].map((from) => ({
    from,
    decks: decks.filter((deck) => deck.from === from),
  }))
  // The Community Simulator's cards: DUNE's and the community's playable ones
  const community = set.defs.some((d) => d.community)
  // The sets ticked, in the Community Simulator
  const played = set.setOf ? [...new Set(set.defs.map((d) => set.setOf![d.id] ?? SET))] : []
  const from =
    played.length && played.length <= 3
      ? `of ${played.join(', ').replace(/, ([^,]*)$/, ' and $1')}`
      : community
        ? `of ${SET} and the community's playable cards`
        : `of the ${set.defs.some((d) => d.id.startsWith('swu-')) ? 'SWU' : SET} set`
  const about: Record<string, string> = {
    'random-generated': `A random leader and base, with up to 50 cards ${from} they can pay for.`,
    random: decks.length ? 'One of the decks in this list, picked at random.' : 'There are no decks yet: a random deck is made instead.',
    'different-random':
      decks.length > 1 ? 'One of the decks in this list at random, not the one you play.' : 'One of the decks in this list, picked at random.',
  }
  return (
    <div className={`sim-picker ${props.side}`}>
      <div className="sim-picker-label">
        {props.title}
        <DeckMenu
          title={props.title}
          value={value}
          fixed={[
            { value: 'random-generated', label: 'Create a Random Deck' },
            ...(props.side === 'opp' ? [{ value: 'different-random' as Choice, label: 'Different Random (any)' }] : []),
            { value: 'random', label: 'Random (any)' },
          ]}
          groups={groups.filter((group) => group.decks.length)}
          set={set}
          side={props.side}
          onChange={props.onChange}
        />
      </div>
      {chosen ? (
        <>
          <div className="sim-seat-cards">
            {[chosen.leader as string, chosen.base as string].map((id) => (
              <img key={id} src={img(deckImages(set, chosen, id).image)} alt="" />
            ))}
          </div>
          <p>{deckList(chosen, set).deck.length} cards</p>
        </>
      ) : (
        <>
          <div className="sim-seat-cards unknown">
            <span>?</span>
            <span>?</span>
          </div>
          <p>{about[value]}</p>
        </>
      )}
    </div>
  )
}

// The AI answers greetings and the like in kind
const replies: [RegExp, string[]][] = [
  [/\b(gl ?hf|glhf|good luck|have fun)\b/i, ['gl hf!', 'glhf', 'Good luck, have fun!', 'You too, gl hf']],
  [/\b(gg|good game|well played|wp)\b/i, ['gg', 'gg wp', 'Good game!', 'gg, well played']],
  [/\b(nice|great|good) (play|move|one)\b/i, ['Thanks!', 'ty', 'Thanks, I liked that one']],
  [/^(hi|hello|hey|yo)\b/i, ['Hi!', 'Hello!', 'Hey there']],
  [/\b(thinking|hmm+)\b/i, ['Take your time', 'No rush']],
  [/\b(sorry|oops)\b/i, ['No worries', 'np']],
  [/\b(thanks|thank you|ty)\b/i, ['np', 'Anytime']],
]
function replyTo(text: string) {
  const answers = replies.find(([pattern]) => pattern.test(text))?.[1]
  return answers?.[Math.floor(Math.random() * answers.length)]
}

// drawCard: draws a card as an image, for the Prescient copies in a game; without it they show plain
// pool: which cards it plays, DUNE's or the community's (with DUNE's). Each has its own games:
// its online rooms, its games saved and listed, its game kept to resume.
export function Simulator(props: { drawCard?: (card: Card) => Promise<string>; pool?: SimPool }) {
  const pool = props.pool ?? 'DUNE'
  const community = pool === 'community'
  const account = useAccount()
  // The room a link invites to (?room=), and the seat held in a game online
  const [invited, setInvited] = useState(() => new URLSearchParams(window.location.search).get('room'))
  const [online, setOnline] = useState<OnlineSeat | null>(() => keptSeat(pool))
  const [view, setView] = useState<'ai' | 'online'>(invited ? 'online' : 'ai')
  const takeSeat = (seat: OnlineSeat | null) => {
    keepSeat(seat, pool)
    setOnline(seat)
    if (seat && invited) {
      setInvited(null)
      const url = new URL(window.location.href)
      url.searchParams.delete('room')
      window.history.replaceState(null, '', url)
    }
  }
  const [set, setSet] = useState<SetCards | null>(null)
  const [failed, setFailed] = useState('')
  const [decks, setDecks] = useState<SavedDeck[]>([])
  const [choices, setChoices] = useState<[Choice, Choice]>(() => rememberedChoices(pool))
  const [setsOff, setSetsOff] = useState<string[]>(() => rememberedSetsOff(pool))
  const toggleSet = (name: string) => {
    const next = setsOff.includes(name) ? setsOff.filter((s) => s !== name) : [...setsOff, name]
    setSetsOff(next)
    try {
      localStorage.setItem(setsOffKey(pool), JSON.stringify(next))
    } catch {
      // Not remembered, then
    }
  }
  // The sets there are, DUNE first; and what the deck menus offer, kept to those ticked
  const setNames = useMemo(() => {
    // The pool's own set first: DUNE in the Community Simulator, then SWU; SWU in the SWU one
    const first = community ? [SET, SWU_SET] : [SWU_SET, SET]
    const names = [...new Set(Object.values(set?.setOf ?? {}))].filter((name) => !first.includes(name)).sort()
    return set?.setOf ? [...first.filter((name) => Object.values(set.setOf!).includes(name)), ...names] : []
  }, [set])
  const playing = useMemo(() => (set ? keepToSets(set, decks, setsOff) : null), [set, decks, setsOff])
  // Others may watch your games against the AI: they are in the Online Game tab's In Progress
  const [spectators, setSpectators] = useFlag(SPECTATORS_KEY, true)
  // Hot Seat: you play both decks, no AI (the user, 2026-12-04); the board stays put, the first
  // deck at the bottom, both hands face up, whoever the game waits on playing
  const [hotSeat, setHotSeat] = useFlag(HOT_SEAT_KEY, false)
  const [game, setGame] = useState<GameState | null>(null)
  // Each game its own table, which starts with nothing drawn yet
  const [gameNumber, setGameNumber] = useState(0)
  // The game's record, each action added to it, and its saving to the server
  const record = useRef<GameRecord | null>(null)
  const log = useRef<ReturnType<typeof gameLog> | null>(null)
  const gameNow = useRef(game)
  gameNow.current = game
  // The game before each of your moves, and how long its record was then: Undo takes back your
  // last move and the AI's since, as many times as you like
  const history = useRef<{ state: GameState; steps: number }[]>([])
  // The game kept in this browser: the one being played, or one a reload left to resume
  const kept = useRef<KeptGame | null>(null)
  const [waiting, setWaiting] = useState<KeptGame | null>(() => keptGame(pool))
  const keep = () => keepGame(kept.current, pool)
  // The Prescient copies' images by card, drawn one at a time as a game needs them
  const [prescient, setPrescient] = useState<Record<string, string>>({})
  const drawing = useRef(new Set<string>())
  useEffect(() => {
    const decks = record.current?.decks
    const { drawCard } = props
    if (!set || !decks || !drawCard) return
    const wanted = [...new Set(decks.flatMap((list) => list.deck.filter((_, i) => isPrescient(list.printings?.[i] ?? undefined))))]
    const toDraw = wanted.filter((id) => hasPrescient(set, id) && !drawing.current.has(id))
    if (!toDraw.length) return
    for (const id of toDraw) drawing.current.add(id)
    ;(async () => {
      for (const id of toDraw) {
        try {
          const url = await prescientImage(set, id, drawCard)
          setPrescient((now) => ({ ...now, [id]: url }))
        } catch {
          // Shown plain, then
          drawing.current.delete(id)
        }
      }
    })()
  }, [gameNumber, set])

  useEffect(() => {
    ;(community ? loadCommunitySet() : pool === 'SWU' ? loadCommunitySet('SWU') : loadSet(SET))
      .then(setSet)
      .catch((error: Error) => setFailed(error.message))
  }, [])
  useEffect(() => {
    if (set) loadSavedDecks(account, set, pool).then(setDecks)
  }, [account, set])

  const choose = (side: number, choice: Choice) => {
    const next = choices.map((c, i) => (i === side ? choice : c)) as [Choice, Choice]
    setChoices(next)
    try {
      localStorage.setItem(poolKey(pool, CHOICE_KEY), JSON.stringify(next))
    } catch {
      // Not remembered, then
    }
  }

  const start = () => {
    if (!set) return
    let yours: Deck | undefined
    const deckNames: string[] = []
    const resolve = (choice: Choice, side: number) => {
      const { deck, list, name } = resolveChoice(choice, playing!.set, playing!.decks, yours)
      if (side === YOU) yours = deck
      deckNames[side] = name
      return list
    }
    const lists = choices.map(resolve)
    const names = lists.map((list) => set.defs.find((d) => d.id === list.leader)?.name ?? 'Player')
    setGameNumber((n) => n + 1)
    const seed = Date.now()
    const named = lists.map((list, i) => ({
      // Named after their leaders, the AI's marked when both play the same one (Hot Seat: the second)
      name: i === AI && names[1] === names[0] ? `${names[1]} (${hotSeat ? '2' : 'AI'})` : names[i],
      ...list,
    })) as GameRecord['decks']
    if (game) log.current?.left(game)
    else abandon()
    record.current = startRecord(seed, named, [{ kind: 'human' }, hotSeat ? { kind: 'human' } : { kind: 'ai', version: AI_VERSION }])
    const game_: KeptGame = { record: record.current, deckNames: deckNames as [string, string], server: null }
    kept.current = game_
    log.current = gameLog(
      account,
      record.current,
      game_.deckNames,
      null,
      (saved) => {
        game_.server = saved
        if (kept.current === game_ && gameNow.current?.phase !== 'over') keep()
      },
      { spectators, pool },
    )
    const next = createGame({ seed, defs: set.defs, decks: named })
    log.current.moved(next)
    keep()
    history.current = []
    setGame(next)
  }
  // The game kept as it is now, or no longer once it is over
  const keepAt = (state: GameState) => keepGame(state.phase === 'over' ? null : kept.current, pool)
  const act = (state: GameState, p: PlayerId, action: Action, why?: Weighed[], shadow?: Action) => {
    const person = p === YOU || isHotSeat(record.current)
    if (person) history.current.push({ state, steps: record.current!.actions.length })
    const next = recordAction(record.current!, state, p, action, why)
    // Shadowed: what the AI would have done in the person's spot, kept with their move (worked out
    // after the move is shown, unless Hot Seat's suggestion already had it)
    if (person) {
      const step = record.current!.actions[record.current!.actions.length - 1]
      if (shadow) step.shadow = shadow
      else
        setTimeout(() => {
          try {
            const ai = chooseAction(state, p)
            if (ai) step.shadow = ai
          } catch {
            // Not shadowed, then
          }
        }, 0)
    }
    log.current?.moved(next)
    keepAt(next)
    combatSounds(state, next, (sound, delay, cut) => setTimeout(() => play(sound, 0.6, cut), delay))
    setGame(next)
  }
  // A move flagged with a comment: kept in the record, saved at once (the user, 2026-12-04)
  const flag = (state: GameState, p: PlayerId, comment: string, suggested?: { action: Action; text: string }) => {
    const played = record.current
    if (!played) return
    played.flags = [
      ...(played.flags ?? []),
      {
        step: played.actions.length,
        round: state.round,
        p,
        comment,
        ...(suggested && { suggested: suggested.action, suggestedText: suggested.text }),
        at: new Date().toISOString(),
      },
    ]
    log.current?.flagged(state)
    keepAt(state)
  }
  const undo = () => {
    let last = history.current.pop()
    // Back to the move itself, not to a question it asked you (which unit to keep, of two copies
    // of a unique one): the answers go, and the move with them
    const both = isHotSeat(record.current)
    while (last?.state.prompt && (both || last.state.prompt.player === YOU) && history.current.length) last = history.current.pop()
    const played = record.current
    if (!last || !played) return
    // The record as if those moves were never made, the times taken back counted
    played.actions.length = last.steps
    delete played.result
    played.undos = (played.undos ?? 0) + 1
    log.current?.undone()
    keepAt(last.state)
    setGame(last.state)
  }
  const leave = () => {
    if (game) log.current?.left(game)
    kept.current = null
    keep()
    setGame(null)
  }
  // The game a reload left, rebuilt from its record: your moves can still be taken back
  const rebuild = (waited: KeptGame) => {
    const before: { state: GameState; steps: number }[] = []
    try {
      const both = isHotSeat(waited.record)
      const state = replay(waited.record, set!.defs, undefined, (s, step, i) => {
        if (step.p === YOU || both) before.push({ state: s, steps: i })
      })
      return { state, before }
    } catch {
      // Cards changed since in a way the game can't be played back
      return null
    }
  }
  const resume = () => {
    if (!waiting || !set) return
    const rebuilt = rebuild(waiting)
    setWaiting(null)
    if (!rebuilt || rebuilt.state.phase === 'over') return keepGame(null, pool)
    const game_ = waiting
    kept.current = game_
    record.current = game_.record
    log.current = gameLog(account, game_.record, game_.deckNames, game_.server, (saved) => {
      game_.server = saved
      if (kept.current === game_ && gameNow.current?.phase !== 'over') keep()
    })
    log.current.moved(rebuilt.state)
    history.current = rebuilt.before
    setGameNumber((n) => n + 1)
    setGame(rebuilt.state)
  }
  // The game a reload left, not resumed: saved as left
  const abandon = () => {
    if (!waiting) return
    setWaiting(null)
    keepGame(null, pool)
    const rebuilt = set && rebuild(waiting)
    if (rebuilt && rebuilt.state.phase !== 'over') gameLog(account, waiting.record, waiting.deckNames, waiting.server, undefined, { pool }).left(rebuilt.state)
  }

  if (online && set) {
    return <OnlineGame key={online.room} seat={online} set={set} drawCard={props.drawCard} onDone={() => takeSeat(null)} />
  }
  if (game && set) {
    return (
      <div className="sim">
        <Table
          key={gameNumber}
          set={set}
          game={game}
          deckBacks={record.current?.decks.map((list) => deckBack([list.leader, list.base, ...list.deck], (id) => set.backOf?.[id])) as [
            string | null,
            string | null,
          ]}
          prescient={prescient}
          hotSeat={isHotSeat(record.current)}
          onAct={(p, action, why, shadow) => act(game, p, action, why, shadow)}
          onFlag={(p, comment, suggested) => flag(game, p, comment, suggested)}
          onUndo={history.current.length ? undo : undefined}
          onNew={leave}
          onAgain={start}
        />
      </div>
    )
  }

  return (
    <div className="sim-menu">
      <div className="sim-menu-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={view === 'ai'} onClick={() => setView('ai')}>
          Play vs AI
        </button>
        <button type="button" role="tab" aria-selected={view === 'online'} onClick={() => setView('online')}>
          Online Game
        </button>
      </div>
      {failed || !set ? (
        <div className="sim-menu-panel">
          <p>{failed || `Loading the ${community ? 'community' : pool === 'SWU' ? 'SWU' : SET} cards…`}</p>
        </div>
      ) : view === 'online' ? (
        <>
          {setNames.length > 1 && <SetChoice names={setNames} off={setsOff} onToggle={toggleSet} />}
          <OnlineLobby account={account} set={playing!.set} decks={playing!.decks} invited={invited} onSeat={takeSeat} pool={pool} />
        </>
      ) : (
        <div className="sim-menu-panel">
          {waiting && (
            <div className="sim-resume">
              <p>
                You have a {isHotSeat(waiting.record) ? 'Hot Seat ' : ''}game in progress: {waiting.record.decks[YOU].name} against {waiting.record.decks[AI].name}.
              </p>
              <button type="button" className="sim-button go" onClick={resume}>
                Resume game
              </button>
              <button type="button" className="sim-button" onClick={abandon}>
                Abandon it
              </button>
            </div>
          )}
          {setNames.length > 1 && <SetChoice names={setNames} off={setsOff} onToggle={toggleSet} />}
          <div className="sim-pickers">
            <DeckPicker title={hotSeat ? 'Player 1 Deck' : 'Your Deck'} side="me" value={choices[0]} decks={playing!.decks} set={playing!.set} onChange={(c) => choose(0, c)} />
            <DeckPicker title={hotSeat ? 'Player 2 Deck' : 'AI Deck'} side="opp" value={choices[1]} decks={playing!.decks} set={playing!.set} onChange={(c) => choose(1, c)} />
          </div>
          <label className="sim-toggle" title="You play both decks, one after the other: no AI. The first deck stays at the bottom, both hands face up.">
            <input type="checkbox" checked={hotSeat} onChange={(event) => setHotSeat(event.target.checked)} />
            Hot Seat (you play both decks)
          </label>
          <label className="sim-toggle" title="Others may watch this game: it is listed in the Online Game tab's In Progress">
            <input type="checkbox" checked={spectators} onChange={(event) => setSpectators(event.target.checked)} />
            Spectators
          </label>
          <button type="button" className="sim-button go" onClick={start}>
            Start game
          </button>
        </div>
      )}
    </div>
  )
}

// The sets played: a pill each for DUNE and SWU, and one Community pill (the user, 2026-12-09) that
// opens on its makers' sets, all of them or some; at least one set stays played
// Each set's colour, as the Deck Builders' set lists have it: DUNE's gold, SWU's blue, the community's teal
const toneOfSet = (name: string) => (name === SET ? 'dune' : name === SWU_SET ? 'swu' : 'community')
function SetChoice(props: { names: string[]; off: string[]; onToggle: (name: string) => void }) {
  const { names, off } = props
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (event: MouseEvent) => !box.current?.contains(event.target as Node) && setOpen(false)
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])
  const community = names.filter(isCommunityName)
  const played = (list: string[]) => names.filter((name) => setPlayed(name, list)).length
  // A toggle that would leave no set played is not offered
  const allowed = (name: string) => {
    const next = off.includes(name) ? off.filter((s) => s !== name) : [...off, name]
    return played(next) > 0
  }
  const groupOn = !off.includes(COMMUNITY_SET)
  const communityPlayed = community.filter((name) => setPlayed(name, off)).length
  return (
    <div className="sim-sets" role="group" aria-label="Sets played">
      <span className="sim-sets-label">Sets</span>
      {names
        .filter((name) => !isCommunityName(name))
        .map((name) => (
          <label key={name} className={`sim-toggle set-tone-${toneOfSet(name)}`} title={allowed(name) ? undefined : 'At least one set is played'}>
            <input type="checkbox" checked={!off.includes(name)} disabled={!allowed(name)} onChange={() => props.onToggle(name)} />
            {name}
          </label>
        ))}
      {/* Shown with none playable yet, so it is found (the user, 2026-12-09) */}
      {community.length === 0 && (
        <span className="sim-toggle set-tone-community sim-toggle-none" title="No community card is playable yet: one shows here once an admin supports it">
          {COMMUNITY_SET}
        </span>
      )}
      {community.length > 0 && (
        <div className="sim-set-group" ref={box}>
          <button
            type="button"
            className={`sim-toggle set-tone-community${communityPlayed ? ' sim-toggle-on' : ''}`}
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {COMMUNITY_SET}
            {communityPlayed > 0 && communityPlayed < community.length && ` ${communityPlayed}/${community.length}`} ▾
          </button>
          {open && (
            <div className="sim-set-menu">
              <label className="sim-set-option sim-set-all" title={allowed(COMMUNITY_SET) ? undefined : 'At least one set is played'}>
                <input type="checkbox" checked={groupOn} disabled={!allowed(COMMUNITY_SET)} onChange={() => props.onToggle(COMMUNITY_SET)} />
                All community sets
              </label>
              {community.map((name) => (
                <label key={name} className={`sim-set-option${groupOn ? '' : ' sim-set-muted'}`}>
                  <input type="checkbox" checked={!off.includes(name)} disabled={!groupOn || !allowed(name)} onChange={() => props.onToggle(name)} />
                  {name}
                </label>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// A line of the table's chat: yours or the other side's; named when it is neither's
type TableChat = { who: 'me' | 'opp'; text: string; name?: string }
// A game online as the table shows it: the game as the server shows your seat (or a spectator),
// its last cards played, its chat, and a word on the other player when there is one to say
type OnlineTable = {
  view: PlayerView
  seat: PlayerId
  // Each seat's card back: a Supporter's own, or null for the set's
  backs: [string | null, string | null]
  watching: boolean
  last: [string | null, string | null]
  chat: TableChat[]
  say: (text: string) => void
  notice?: string
}

// A game online, followed from the server: the room waiting for an opponent, with its link to
// share, then the table. Leaving concedes a game under way; a spectator just goes.
function OnlineGame(props: { seat: OnlineSeat; set: SetCards; drawCard?: (card: Card) => Promise<string>; onDone: () => void }) {
  const { seat, set } = props
  const [room, setRoom] = useState<RoomSnapshot | null>(null)
  const [chat, setChat] = useState<ChatLine[]>([])
  const [ended, setEnded] = useState<number | null>(null)
  const [connected, setConnected] = useState(true)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  useEffect(
    () =>
      followRoom(seat, {
        room: (snapshot) => {
          setRoom(snapshot)
          setError('')
        },
        chat: (line) => setChat((now) => [...now, line]),
        end: setEnded,
        connected: setConnected,
      }),
    [seat.room, seat.key],
  )
  // The Prescient copies seen, drawn once each
  const [prescient, setPrescient] = useState<Record<string, string>>({})
  const drawing = useRef(new Set<string>())
  useEffect(() => {
    const view = room?.view
    if (!view || !props.drawCard) return
    const seen: { id: string; def: string }[] = []
    const walk = (value: unknown) => {
      if (Array.isArray(value)) value.forEach(walk)
      else if (value && typeof value === 'object') {
        const card = value as { id?: unknown; def?: unknown }
        if (typeof card.id === 'string' && typeof card.def === 'string') seen.push(card as { id: string; def: string })
        Object.values(value).forEach(walk)
      }
    }
    walk(view.players)
    const toDraw = [...new Set(seen.filter((c) => isPrescient(view.printings[c.id])).map((c) => c.def))].filter(
      (def) => hasPrescient(set, def) && !drawing.current.has(def),
    )
    for (const def of toDraw) drawing.current.add(def)
    ;(async () => {
      for (const def of toDraw) {
        try {
          const url = await prescientImage(set, def, props.drawCard!)
          setPrescient((now) => ({ ...now, [def]: url }))
        } catch {
          drawing.current.delete(def)
        }
      }
    })()
  }, [room?.view])

  const watching = !seat.key
  const leave = async () => {
    if (!watching && room && room.status !== 'over') await leaveRoom(seat).catch(() => undefined)
    props.onDone()
  }
  const link = (() => {
    const url = new URL(window.location.href)
    url.searchParams.set('room', seat.room)
    return url.toString()
  })()
  const copy = () => {
    navigator.clipboard?.writeText(link).then(
      () => setCopied(true),
      () => setCopied(false),
    )
  }

  if (ended !== null) {
    return (
      <div className="sim-menu">
        <div className="sim-menu-panel sim-room">
          <p>{ended === 403 ? 'This game is not open to spectators.' : 'This game is over, or was never opened.'}</p>
          <button type="button" className="sim-button" onClick={props.onDone}>
            Back to the menu
          </button>
        </div>
      </div>
    )
  }
  if (!room) {
    return (
      <div className="sim-menu">
        <div className="sim-menu-panel sim-room">
          <p>{connected ? 'Joining the game…' : 'The server can’t be reached. Trying again…'}</p>
          <button type="button" className="sim-button" onClick={props.onDone}>
            Back to the menu
          </button>
        </div>
      </div>
    )
  }
  if (!room.view) {
    return (
      <div className="sim-menu">
        <div className="sim-menu-panel sim-room">
          <h2>Waiting for an opponent…</h2>
          <p className="sim-note">
            {room.public ? 'Your game is listed in Public Games.' : 'Your game is not listed: only those you send its link to can join.'}{' '}
            Send this link to invite someone:
          </p>
          <div className="sim-room-link">
            <input readOnly value={link} onFocus={(event) => event.target.select()} />
            <button type="button" className="sim-button" onClick={copy}>
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <button type="button" className="sim-button" onClick={leave}>
            Cancel the game
          </button>
        </div>
      </div>
    )
  }

  const me = room.seat ?? 0
  const them = me === 0 ? 1 : 0
  const other = room.players[them]
  const notice = !connected
    ? 'Your connection was lost. Trying again…'
    : error || (other?.gone ? `${other.name} lost their connection. If they're not back within 5 minutes, they lose.` : undefined)
  const online: OnlineTable = {
    view: room.view,
    seat: me,
    watching,
    last: room.last,
    backs: [room.players[0]?.back ?? null, room.players[1]?.back ?? null],
    chat: chat.map((line) => ({ who: line.seat === me ? 'me' : 'opp', text: line.text, ...(watching && { name: line.name }) })),
    say: (text) => {
      if (!watching) sendChat(seat, text).catch((err: Error) => setError(err.message))
    },
    notice,
  }
  return (
    <div className="sim">
      <Table
        set={set}
        online={online}
        prescient={prescient}
        onAct={(_, action) => {
          sendMove(seat, action).catch((err: Error) => setError(err.message))
        }}
        onNew={leave}
      />
    </div>
  )
}

// A yes or no remembered in this browser
const SPECTATORS_KEY = 'dune-unlimited.simulator.spectators'
const HOT_SEAT_KEY = 'dune-unlimited.simulator.hot-seat'
// Playing with the keyboard, its white frame shown: on unless turned off, for this browser
const KEYBOARD_KEY = 'dune-unlimited.simulator.keyboard'
// Hot Seat: the AI's move suggested, framed gold, Space playing it (for this browser)
const SUGGEST_KEY = 'dune-unlimited.simulator.suggest'
// Against the AI: the same hints for your moves, their own switch, off until turned on (the user, 2026-12-09)
const SUGGEST_VS_AI_KEY = 'dune-unlimited.simulator.suggest-vs-ai'
// A game with no AI in it: Hot Seat, one person playing both decks
const isHotSeat = (record: GameRecord | null | undefined) => !!record && record.players.every((p) => p.kind === 'human')
function useFlag(key: string, first: boolean) {
  const [value, setValue] = useState(() => {
    try {
      const saved = localStorage.getItem(key)
      return saved === null ? first : saved === 'true'
    } catch {
      return first
    }
  })
  const change = (next: boolean) => {
    setValue(next)
    try {
      localStorage.setItem(key, String(next))
    } catch {
      // Not remembered, then
    }
  }
  return [value, change] as const
}

// A game of the last hour, as the server lists it
type RecentGame = {
  id: number
  mode: string
  status: 'playing' | 'finished' | 'conceded' | 'left'
  winner: number | null
  draw: boolean
  rounds: number
  sides: { name: string; deck: string; seat: 'human' | 'ai'; leader: string; base: string }[]
  is_public: boolean
  spectators: boolean
  started_at: string
  username: string | null
  // The account that saved it tipped: a Supporter
  supporter?: boolean
  // An online game still played: its room, to watch it
  room: string | null
}
// How often the list asks again, while it is shown
const RECENT_EVERY = 20_000

const ago = (date: string) => {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(date).getTime()) / 60_000))
  return minutes < 1 ? 'just now' : minutes < 60 ? `${minutes} min ago` : `${Math.round(minutes / 60)} h ago`
}

const ONLINE_DECK_KEY = 'dune-unlimited.simulator.online-deck'

// The Online Game tab, as on The Chrome Grid: a game to create on the left (online play is on the
// way), and on the right the games to join (Public Games) and those of the last hour (In Progress),
// the newest first. Anyone sees the games open to spectators; an admin, every one.
function OnlineLobby(props: {
  account: Session | null
  set: SetCards
  decks: SavedDeck[]
  // The room a link invites to
  invited: string | null
  onSeat: (seat: OnlineSeat) => void
  // Its rooms and games: DUNE's, the community's, or the SWU tab's
  pool: SimPool
}) {
  const { account, set, decks, pool } = props
  const [deck, setDeck] = useState<Choice>(() => {
    try {
      return (localStorage.getItem(poolKey(pool, ONLINE_DECK_KEY)) as Choice | null) ?? 'random-generated'
    } catch {
      return 'random-generated'
    }
  })
  const chooseDeck = (choice: Choice) => {
    setDeck(choice)
    try {
      localStorage.setItem(poolKey(pool, ONLINE_DECK_KEY), choice)
    } catch {
      // Not remembered, then
    }
  }
  const [listed, setListed] = useFlag('dune-unlimited.simulator.online-public', true)
  const [spectators, setSpectators] = useFlag(SPECTATORS_KEY, true)
  const [tab, setTab] = useState<'public' | 'progress'>('public')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  // The deck chosen, as the server takes it
  const opening = () => {
    const { list, name } = resolveChoice(deck, set, decks)
    return { deck: list, deckName: name }
  }
  const run = async (what: () => Promise<OnlineSeat>) => {
    setBusy(true)
    setError('')
    try {
      props.onSeat(await what())
    } catch (err) {
      setError((err as Error).message)
    }
    setBusy(false)
  }
  const create = () =>
    run(async () => {
      const opened = await openRoom(account, { ...opening(), public: listed, spectators, pool })
      return { room: opened.id, key: opened.key }
    })
  const join = (room: string) => run(async () => ({ room, key: (await joinRoom(account, room, opening())).key }))

  // The room a link invites to, as it stands
  const [invite, setInvite] = useState<RoomInfo | null | 'gone'>(null)
  useEffect(() => {
    if (!props.invited) return
    roomInfo(props.invited).then(setInvite, () => setInvite('gone'))
  }, [props.invited])

  // The rooms waiting for a player, asked again while shown
  const [waiting, setWaiting] = useState<RoomInfo[] | null>(null)
  useEffect(() => {
    if (tab !== 'public') return
    let live = true
    const load = () =>
      listRooms(pool)
        .then((found) => live && setWaiting(found))
        .catch(() => live && setWaiting((now) => now ?? []))
    load()
    const timer = window.setInterval(load, ROOMS_EVERY)
    return () => {
      live = false
      window.clearInterval(timer)
    }
  }, [tab])

  const [recent, setRecent] = useState<{ games: RecentGame[]; all: boolean } | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (tab !== 'progress') return
    let live = true
    const load = () =>
      api<{ games: RecentGame[]; all: boolean }>(`/api/games/recent?pool=${pool}`, { token: account?.token })
        .then((found) => {
          if (!live) return
          setRecent(found)
          setFailed(false)
        })
        .catch(() => live && setFailed(true))
    load()
    const timer = window.setInterval(load, RECENT_EVERY)
    return () => {
      live = false
      window.clearInterval(timer)
    }
  }, [tab, account?.token])

  const cardsOf = (ids: (string | undefined)[]) => (
    <div className="sim-recent-cards">
      {ids.map((id, at) =>
        id && set.images[id] ? <img key={at} src={img(set.images[id].image)} alt={set.defs.find((d) => d.id === id)?.name ?? ''} /> : <span key={at} />,
      )}
    </div>
  )

  return (
    <div className="sim-menu-panel sim-lobby">
      {props.invited && invite && (
        <div className="sim-resume sim-invite">
          {invite === 'gone' || invite.status !== 'waiting' ? (
            <p>The game you were invited to has already started or is over.</p>
          ) : (
            <>
              <p>
                {invite.host} invites you to a game, with {invite.deck}. Pick your deck, then join.
              </p>
              <button type="button" className="sim-button go" disabled={busy} onClick={() => join(invite.id)}>
                Join {invite.host}'s game
              </button>
            </>
          )}
        </div>
      )}
      <div className="sim-lobby-create">
        <DeckPicker title="Your Deck" side="me" value={deck} decks={decks} set={set} onChange={chooseDeck} />
        <div className="sim-toggles">
          <label
            className="sim-toggle"
            title="Public: your game is listed in Public Games for anyone to join. Otherwise only those you send its link to can."
          >
            <input type="checkbox" checked={listed} onChange={(event) => setListed(event.target.checked)} />
            Public
          </label>
          <label className="sim-toggle" title="Others may watch this game: it is listed in In Progress">
            <input type="checkbox" checked={spectators} onChange={(event) => setSpectators(event.target.checked)} />
            Spectators
          </label>
        </div>
        <button type="button" className="sim-button go" disabled={busy} onClick={create}>
          Create Game
        </button>
        {error && <p className="sim-error">{error}</p>}
        <p className="sim-note">{account ? 'You play as ' + account.user.username + '.' : 'Signed out, you play as Guest.'}</p>
      </div>
      <div className="sim-lobby-games">
        <div className="sim-lobby-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'public'} onClick={() => setTab('public')}>
            Public Games
          </button>
          <button type="button" role="tab" aria-selected={tab === 'progress'} onClick={() => setTab('progress')}>
            In Progress
          </button>
        </div>
        {tab === 'public' ? (
          !waiting ? (
            <p className="sim-note">Loading…</p>
          ) : waiting.length === 0 ? (
            <p className="sim-note">No public game is waiting for a player. Create one!</p>
          ) : (
            <ul className="sim-recent">
              {waiting.map((room) => (
                <li key={room.id} className="sim-recent-game sim-room-item">
                  <div className="sim-recent-head">
                    <span className="sim-recent-status">{room.host}</span>
                    <span className="sim-recent-when">{ago(new Date(room.createdAt).toISOString())}</span>
                  </div>
                  <div className="sim-room-row">
                    <div className="sim-recent-side me">
                      {cardsOf([room.leader, room.base])}
                      <span>{room.deck}</span>
                    </div>
                    <button type="button" className="sim-button go" disabled={busy} onClick={() => join(room.id)}>
                      Join
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )
        ) : failed && !recent ? (
          <p className="sim-note">Could not load the games. Trying again shortly…</p>
        ) : !recent ? (
          <p className="sim-note">Loading…</p>
        ) : (
          <>
            <p className="sim-note">
              {recent.all ? 'Every game of the last hour, as an admin sees them' : 'The games of the last hour open to spectators'}, the newest
              first.
            </p>
            {recent.games.length === 0 ? (
              <p className="sim-note">No game in the last hour.</p>
            ) : (
              <ul className="sim-recent">
                {recent.games.map((game) => (
                  <RecentGameItem
                    key={game.id}
                    game={game}
                    set={set}
                    admin={recent.all}
                    onWatch={game.room && game.spectators ? () => props.onSeat({ room: game.room!, key: null }) : undefined}
                  />
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </div>
  )
}
// How often the rooms waiting are asked again, while shown
const ROOMS_EVERY = 5_000

// One game of the list: how it stands, when it started, and each side's leader, base and deck;
// an online game still played can be watched
function RecentGameItem(props: { game: RecentGame; set: SetCards; admin: boolean; onWatch?: () => void }) {
  const { game, set } = props
  // Online, each side is named by its player
  const who = (i: number) =>
    game.mode === 'online' ? game.sides[i]?.name : game.sides[i]?.seat === 'ai' ? 'AI' : (game.username ?? 'A visitor')
  const status =
    game.status === 'playing'
      ? `Live · round ${game.rounds}`
      : game.draw
        ? 'Draw'
        : game.status === 'left'
          ? `${who(0)} left`
          : game.winner !== null
            ? `${who(game.winner)} won${game.status === 'conceded' ? ' (conceded)' : ''}`
            : 'Over'
  return (
    <li className={`sim-recent-game${game.status === 'playing' ? ' live' : ''}`}>
      <div className="sim-recent-head">
        <span className="sim-recent-status">{status}</span>
        {game.mode === 'online' && <span className="sim-recent-flag">Online</span>}
        {props.admin && !game.is_public && <span className="sim-recent-flag">Not public</span>}
        {props.admin && !game.spectators && <span className="sim-recent-flag">No spectators</span>}
        <span className="sim-recent-when">{ago(game.started_at)}</span>
        {props.onWatch && (
          <button type="button" className="sim-button sim-watch" onClick={props.onWatch}>
            Watch
          </button>
        )}
      </div>
      <div className="sim-recent-sides">
        {[0, 1].map((i) => {
          const side = game.sides[i]
          return (
            <div key={i} className={`sim-recent-side ${i === 0 ? 'me' : 'opp'}`}>
              <div className="sim-recent-cards">
                {[side?.leader, side?.base].map((id, at) =>
                  id && set.images[id] ? (
                    <img key={at} src={img(set.images[id].image)} alt={set.defs.find((d) => d.id === id)?.name ?? ''} />
                  ) : (
                    <span key={at} />
                  ),
                )}
              </div>
              <strong>
                {who(i)}
                {/* The account that saved it: the human side against the AI, the host online */}
                <SupporterMark on={game.supporter && (game.mode === 'online' ? i === 0 : side?.seat !== 'ai')} />
              </strong>
              <span>{side?.deck || side?.name}</span>
            </div>
          )
        })}
      </div>
    </li>
  )
}

// unit: a leader's unit side, shown beside its leader side (image)
type Hover = { image: string; landscape: boolean; right: boolean; foil?: boolean; unit?: string } | null
// What a click on the board means now: choosing a target for an attack, or a unit for an upgrade
// How a card is played: using Smuggle, from the discard pile, for a Spice token instead of its cost
// pilot: as an upgrade on a Vehicle, using Piloting
type Way = { smuggle?: boolean; discard?: boolean; spice?: boolean; pilot?: boolean }
// deploy: a pilot leader to deploy as an upgrade, its Vehicle to choose
type Mode = { kind: 'attack'; attacker: string } | ({ kind: 'attach'; card: string } & Way) | { kind: 'deploy' } | null

const cardBack = asset('/sim/DuneCardBack01.jpg')

// A speaker, with sound waves while the sound is on and a cross while it is off
function SoundIcon(props: { on: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" />
      {props.on ? (
        <>
          <path d="M16.5 8.5a5 5 0 0 1 0 7" />
          <path d="M19.5 5.5a9 9 0 0 1 0 13" />
        </>
      ) : (
        <path d="M17 9l5 6M22 9l-5 6" />
      )}
    </svg>
  )
}

// A card face down: the set's back, or its player's own (a Supporter's, an image id)
const backImage = (id?: string | null) => (id ? `${API_URL}/api/public/images/${id}` : cardBack)
function Back(props: { src?: string | null }) {
  return <div className="sim-back" style={{ backgroundImage: `url("${backImage(props.src)}")` }} />
}

// Drawing a card, the starting hand and a mulligan's included: each flies from the deck to its
// place in the hand, one after another, with a sound (The Chrome Grid's, from Kenney's CC0 packs)
const DRAW_STAGGER = 110
const DRAW_FLIGHT = 380
const SOUND_KEY = 'dune-unlimited.simulator.sound'
const drawSound = asset('/sim/sounds/card-draw.ogg')
const clickSound = asset('/sim/sounds/click.ogg')
// CCG Quest's Vanish puff
const vanishSound = asset('/sim/sounds/vanish.ogg')
// A pile's cards shown smaller the more there are of them, to fit the window
const pileSize = (count: number) => (count <= 6 ? 'large' : count <= 12 ? 'medium' : count <= 24 ? 'small' : 'tiny')

// The most Spice tokens a pile shows; more only change its count
const SPICE_PILE = 5
// Each token in the pile a little off the one under it, always the same, as a pile is: never
// further left than the gap to the base
const SPICE_SHIFT = [0, 0.6, -0.3, 0.9, 0.2]

// The puffs of smoke around a Hidden unit: where each sits (% of the card) and which way it drifts
const SMOKE = [
  { x: -12, y: -10, dx: 8, dy: 6 },
  { x: 50, y: -14, dx: -6, dy: 8 },
  { x: -18, y: 32, dx: 10, dy: -4 },
  { x: 62, y: 28, dx: -10, dy: 4 },
  { x: -10, y: 70, dx: 6, dy: -8 },
  { x: 55, y: 74, dx: -8, dy: -6 },
  { x: 20, y: 86, dx: 4, dy: -10 },
  { x: 22, y: 20, dx: -4, dy: 6 },
]

let soundOn = (() => {
  try {
    return localStorage.getItem(SOUND_KEY) !== 'off'
  } catch {
    return true
  }
})()

// cut: stop it after this long (ms), fading out, for a sound that runs on (an engine's loop)
function play(sound: string, volume: number, cut?: number) {
  if (!soundOn) return
  const audio = new Audio(sound)
  audio.volume = volume
  // A browser may refuse sound until the page has been clicked: silent, then
  audio.play().catch(() => {})
  if (cut) {
    const FADE = 300
    setTimeout(() => {
      const start = performance.now()
      const fade = () => {
        const left = 1 - (performance.now() - start) / FADE
        if (left <= 0) return audio.pause()
        audio.volume = volume * left
        requestAnimationFrame(fade)
      }
      fade()
    }, Math.max(0, cut - FADE))
  }
}
const playDraw = () => play(drawSound, 0.35)
// The Simulator's click, for the boosters too; off when its sound is
export const playClick = () => play(clickSound, 0.5)

// What clicking makes a sound: a button, or a card that can be played, used or picked
const clickable = 'button, .playable, .can-act, .target'

// One card's flight, drawn over the page: from one box to another, then gone
function fly(image: string, from: DOMRect, to: DOMRect) {
  const card = document.createElement('div')
  card.className = 'sim-flying'
  card.style.backgroundImage = `url("${image}")`
  const place = (box: DOMRect) => {
    card.style.left = `${box.left}px`
    card.style.top = `${box.top}px`
    card.style.width = `${box.width}px`
    card.style.height = `${box.height}px`
  }
  place(from)
  document.body.appendChild(card)
  // Laid out where it starts before it moves
  void card.offsetWidth
  card.classList.add('moving')
  place(to)
  return card
}

// How long a passing notice between the bases stays (an opponent's skipped resource)
const SKIP_NOTICE_MS = 5000

function Table(props: {
  set: SetCards
  // The game against the AI, in full; online, the game is the server's and only `online` shows it
  game?: GameState
  online?: OnlineTable
  // Against the AI: each deck's set's card back (null for DUNE's), a Supporter's own put first
  deckBacks?: [string | null, string | null]
  // The Prescient copies' images, by card
  prescient: Record<string, string>
  // Hot Seat: one person plays both decks, no AI
  hotSeat?: boolean
  // A move flagged with a comment (games in the browser): the seat waited on, and the AI's suggestion
  onFlag?: (p: PlayerId, comment: string, suggested?: { action: Action; text: string }) => void
  // shadow: what the AI would have done there, when already worked out (Hot Seat's suggestion)
  onAct: (p: PlayerId, action: Action, why?: Weighed[], shadow?: Action) => void
  // Taking back your last move, when there is one
  onUndo?: () => void
  onNew: () => void
  // Another game the same way, against the AI
  onAgain?: () => void
}) {
  const { set, game, online } = props
  const hotSeat = !!props.hotSeat && !!game && !online
  // Hot Seat: the seat the game waits on (a question's, else the first waited for) plays as you
  const waitedOn = useMemo(() => (hotSeat && game ? (game.prompt?.player ?? viewFor(game, 0).waitingFor[0] ?? YOU) : YOU), [game, hotSeat])
  // Your seat, the one that acts; watching, the first player's
  const ME: PlayerId = online?.seat ?? waitedOn
  const THEM: PlayerId = ME === 0 ? 1 : 0
  // Who sits at the bottom of the board: you; in Hot Seat always the first deck, the board fixed
  const BOTTOM: PlayerId = hotSeat ? 0 : ME
  const TOP: PlayerId = BOTTOM === 0 ? 1 : 0
  // Each side's card back: online, as the server says; against the AI, yours (a Supporter's)
  const account = useAccount()
  const myBack = isSupporter(account?.user) ? (account?.user.cardBack ?? null) : null
  const deckBacks = props.deckBacks ?? [null, null]
  const backs: [string | null, string | null] = online?.backs ?? [0, 1].map((p) => (p === YOU ? (myBack ?? deckBacks[p]) : deckBacks[p])) as [string | null, string | null]
  const backOf = (p: PlayerId) => backs[p]
  const watching = !!online?.watching
  const [mode, setMode] = useState<Mode>(null)
  const [picked, setPicked] = useState<string[]>([])
  const [hover, setHover] = useState<Hover>(null)
  // On a small screen, the chat or the log slides over the board when opened
  const [panel, setPanel] = useState<'chat' | 'log' | null>(null)
  // The last card each player played, which the engine doesn't keep
  const [last, setLast] = useState<[string | null, string | null]>([null, null])
  const lastPlayed = online?.last ?? last
  const [chat, setChat] = useState<TableChat[]>([])
  // What you say, and the AI's answer to the usual things players say
  const say = (text: string) => {
    if (online) return online.say(text)
    setChat((now) => [...now, { who: 'me', text }])
    // No AI to answer in Hot Seat
    const reply = hotSeat ? '' : replyTo(text)
    if (reply) window.setTimeout(() => setChat((now) => [...now, { who: 'opp', text: reply }]), 800 + Math.random() * 1200)
  }
  const [sound, setSound] = useState(soundOn)
  // Leaving or conceding, asked before it is done
  const [asking, setAsking] = useState<'leave' | 'concede' | null>(null)
  // How many of each player's drawn cards have reached the hand; the others are on their way,
  // hidden in the hand until they land
  const [landed, setLanded] = useState<[number, number]>([0, 0])
  const landedNow = useRef(landed)
  landedNow.current = landed
  const [message, setMessage] = useState('')
  // A card clicked that can do more than one thing: what it can do, to choose from
  // A pile opened to see each card in it: your resources, face up, to play one using Smuggle,
  // or either discard pile
  const [pileOpen, setPileOpen] = useState<'resources' | 'discard-me' | 'discard-opp' | 'purged-me' | 'purged-opp' | null>(null)
  // How your Credit tokens pay: by default only for what your ready resources can't. Each click on
  // their coin sets one aside for your next card or ability, which pays with them first (your
  // resources kept ready); then none are set aside again. Not asked at each play (the user,
  // 2026-11-28: "by clicking on a credit it means the next card we play will use a token")
  const [creditsSet, setCreditsSet] = useState(0)
  // An open pile closes with a click anywhere outside it, or Escape
  const pileWindow = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!pileOpen) return
    const outside = (event: MouseEvent) => {
      if (!pileWindow.current?.contains(event.target as Node)) setPileOpen(null)
    }
    const escape = (event: KeyboardEvent) => event.key === 'Escape' && setPileOpen(null)
    document.addEventListener('mousedown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('mousedown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [pileOpen])
  const [menu, setMenu] = useState<{ card: string; landscape?: boolean; options: { label: string; run: () => void }[] } | null>(null)
  // A number asked for, picked from a list; the window of cards apart moves, and hides
  const [number, setNumber] = useState<{ key: string; id: string } | null>(null)
  // A long list of options (Garindan: name a card): the name typed, with its suggestions
  const [typed, setTyped] = useState<{ key: string; text: string }>({ key: '', text: '' })
  // An amount being divided (indirect damage): a pick for each point placed, the question's key
  const [divided, setDivided] = useState<{ key: string; picks: string[] }>({ key: '', picks: [] })
  // The keyboard (the user, 2026-12-04): Space does what is framed, the arrows move the frame.
  // row and at: where it is; moved: an arrow put it there, else it goes where the game leads
  const [keys, setKeys] = useState<{ key: string; row: string; at: number; moved?: boolean }>({ key: '', row: '', at: 0 })
  const onKey = useRef<(event: KeyboardEvent) => void>(() => {})
  const [keyboard, setKeyboard] = useFlag(KEYBOARD_KEY, true)
  const [suggestHotSeat, setSuggestHotSeat] = useFlag(SUGGEST_KEY, true)
  const [suggestVsAi, setSuggestVsAi] = useFlag(SUGGEST_VS_AI_KEY, false)
  // Hints: in Hot Seat (on by default) and against the AI (off by default), never online
  const hinting = !!game && !online
  const suggest = hotSeat ? suggestHotSeat : suggestVsAi
  const setSuggest = hotSeat ? setSuggestHotSeat : setSuggestVsAi
  // The AI's move for the seat waited on (Hot Seat), worked out for this game state
  const [suggestion, setSuggestion] = useState<{ for: GameState; action: Action; why: Weighed[] } | null>(null)
  // A move being flagged: the comment typed
  const [flagText, setFlagText] = useState<string | null>(null)
  // "Flagged": a moment's confirmation
  const [flagNotice, setFlagNotice] = useState(false)
  useEffect(() => {
    if (!flagNotice) return
    const timer = setTimeout(() => setFlagNotice(false), 2500)
    return () => clearTimeout(timer)
  }, [flagNotice])
  useEffect(() => {
    const listen = (event: KeyboardEvent) => onKey.current(event)
    window.addEventListener('keydown', listen)
    return () => window.removeEventListener('keydown', listen)
  }, [])
  const [choiceAt, setChoiceAt] = useState({ x: 0, y: 0 })
  const [choiceHidden, setChoiceHidden] = useState<string | null>(null)
  // Where each unit sits in its half of an arena, by id: it keeps its place as others come and
  // go, a new one taking the first free place in the front row (from the centre out), then in
  // the rows behind. How many fit in a row, by arena, from its width.
  const places = useRef(new Map<string, number>())
  const [perRow, setPerRow] = useState<Record<Arena, number>>({ ground: 6, space: 6 })
  const arenas = useRef(new Map<Arena, HTMLElement>())
  useEffect(() => {
    const measure = () => {
      const unit = window.innerHeight * 0.13 * 0.718
      const gap = window.innerWidth * 0.008
      const fit = (kind: Arena) => {
        const width = (arenas.current.get(kind)?.clientWidth ?? 0) - window.innerHeight * 0.02
        return Math.max(1, Math.floor((width + gap) / (unit + gap)))
      }
      setPerRow((now) => {
        const next = { ground: fit('ground'), space: fit('space') }
        return now.ground === next.ground && now.space === next.space ? now : next
      })
    }
    const observer = new ResizeObserver(measure)
    for (const el of arenas.current.values()) observer.observe(el)
    measure()
    return () => observer.disconnect()
  }, [])
  const drag = (event: React.MouseEvent) => {
    if (event.button !== 0 || (event.target as Element).closest('button, select, img')) return
    event.preventDefault()
    const from = { x: event.clientX - choiceAt.x, y: event.clientY - choiceAt.y }
    const move = (e: MouseEvent) => setChoiceAt({ x: e.clientX - from.x, y: e.clientY - from.y })
    const up = () => {
      document.removeEventListener('mousemove', move)
      document.removeEventListener('mouseup', up)
    }
    document.addEventListener('mousemove', move)
    document.addEventListener('mouseup', up)
  }

  // Each click on something that answers it clicks
  useEffect(() => {
    const click = (event: MouseEvent) => {
      if ((event.target as Element | null)?.closest?.(clickable)) play(clickSound, 0.5)
    }
    document.addEventListener('click', click, true)
    return () => document.removeEventListener('click', click, true)
  }, [])

  const view = useMemo(() => {
    if (online) return online.view
    const seen = viewFor(game!, ME)
    if (!hotSeat) return seen
    // Hot Seat: both hands face up, each side as its own player sees it
    const other = viewFor(game!, THEM)
    return { ...seen, players: (ME === 0 ? [seen.players[0], other.players[1]] : [other.players[0], seen.players[1]]) as typeof seen.players }
  }, [game, online?.view, ME])
  // Each card by its id: the set's, and the game's (its tokens too)
  const setDefs = useMemo(() => Object.fromEntries(set.defs.map((d) => [d.id, d])), [set])
  // The names of the cards in this game, to find in the log: each name's card, one in a
  // player's deck before another of that name, and a pattern that finds them, longest first
  const cardNames = useMemo(() => {
    // Online, the cards seen so far stand for those in the decks
    const decks = new Set(
      game
        ? game.players.flatMap((pl) => [pl.leader, pl.base, ...pl.deck, ...pl.hand, ...pl.discard, ...pl.units, ...pl.resources.map((r) => r.card)].map((c) => c.def))
        : Object.keys(view.defs),
    )
    const byName = new Map<string, string>()
    for (const d of Object.values({ ...setDefs, ...(game?.defs ?? view.defs) })) if (!byName.has(d.name) || decks.has(d.id)) byName.set(d.name, d.id)
    const names = [...byName.keys()].sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    return { byName, pattern: new RegExp(`(?<![\\w'])(${names.join('|')})(?![\\w'])`) }
  }, [game?.defs, game?.players, online ? view.defs : null, setDefs])
  const me = view.players[ME]
  const opp = view.players[THEM]
  // The sides as they sit on the board
  const bottom = view.players[BOTTOM]
  const topSide = view.players[TOP]
  const seatOf = (side: SideView) => (side === view.players[0] ? 0 : 1) as PlayerId

  // The opponent's regroup without a resource (the user, 2026-12-02): decided before yours, a
  // warning stays under your regroup question; decided after yours (you had the initiative), a
  // notice between the bases for a few seconds
  const oppSkips = view.log.filter((l) => l.player === THEM && /doesn't resource a card$/.test(l.text)).length
  const seenSkips = useRef(oppSkips)
  const [skipNotice, setSkipNotice] = useState('')
  useEffect(() => {
    const fresh = oppSkips > seenSkips.current && view.phase !== 'regroup' && !hotSeat
    seenSkips.current = oppSkips
    if (!fresh) return
    setSkipNotice(`${opp.name} didn't resource a card this round: ${opp.resources.length} resources to your ${me.resources.length}`)
    const timer = setTimeout(() => setSkipNotice(''), SKIP_NOTICE_MS)
    return () => clearTimeout(timer)
  }, [oppSkips])

  // A unit that goes Hidden vanishes in a puff
  const hiddenUnits = view.players.flatMap((side) => side.units.filter((u) => u.hidden).map((u) => u.id))
  const wasHidden = useRef<string[]>(hiddenUnits)
  useEffect(() => {
    if (hiddenUnits.some((id) => !wasHidden.current.includes(id))) play(vanishSound, 0.6)
    wasHidden.current = hiddenUnits
  })
  const defOf = (id: string) => game?.defs[id] ?? view.defs[id] ?? setDefs[id]
  const mine = !watching && view.waitingFor.includes(ME)
  // Hot Seat: the frames of whatever asks the player waited on, in their colour (the user,
  // 2026-12-04): blue for the first player at the bottom, red for the second at the top
  const turn = hotSeat && mine ? (ME === BOTTOM ? ' turn-me' : ' turn-opp') : ''
  // A question an ability asks you: what you may pick, on the board or among cards shown apart
  const asked = view.prompt && 'options' in view.prompt && view.prompt.player === ME ? view.prompt : null
  const boardIds = new Set([...me.units, ...opp.units].map((u) => u.id).concat('base0', 'base1'))
  // Indirect damage divided: a click on a unit or base places a point on it, shown in red until
  // Done deals it all; a right click on that number takes one back (the user, 2026-12-04)
  const dividing = asked?.kind === 'divide' ? asked : null
  const divideKey = dividing ? `${dividing.source ?? ''}|${dividing.text}|${dividing.options.map((o) => o.id).join(',')}` : ''
  const placed = dividing && divided.key === divideKey ? divided.picks : []
  const placedOn = (id: string) => placed.filter((x) => x === id).length
  const roomOn = (id: string) => {
    const option = dividing?.options.find((o) => o.id === id)
    return option ? (option.most ?? Infinity) - placedOn(id) : 0
  }
  const placeOn = (id: string) => {
    if (!dividing || placed.length >= dividing.min || roomOn(id) <= 0) return
    setDivided({ key: divideKey, picks: [...placed, id] })
  }
  const takeOff = (id: string) => {
    const at = placed.lastIndexOf(id)
    if (at >= 0) setDivided({ key: divideKey, picks: placed.filter((_, i) => i !== at) })
  }
  // The points placed on a card, a red number; right-clicked, one is taken back
  const pendingDamage = (id: string) =>
    placedOn(id) > 0 && (
      <span
        className="sim-damage pending"
        title="Indirect damage placed: right-click to take one back"
        onContextMenu={(event) => {
          event.preventDefault()
          event.stopPropagation()
          takeOff(id)
        }}
      >
        +{placedOn(id)}
      </span>
    )
  const askedOn = (id: string) => !!asked && ((asked.kind === 'pick' && asked.options.some((o) => o.id === id)) || (asked.kind === 'divide' && placed.length < asked.min && roomOn(id) > 0))
  // Cards in your hand are picked there, red for a discard
  const handIds = new Set(me.hand?.map((c) => c.id))
  // A deck searched shows every card looked at, those you may take framed green
  const shown: { id: string; label?: string; def?: string; can?: boolean }[] =
    asked?.kind !== 'pick'
      ? []
      : asked.seen
        ? asked.seen.map((c) => ({ ...c, can: askedOn(c.id) }))
        : asked.options.filter((o) => !boardIds.has(o.id) && !handIds.has(o.id))
  const harmful = !!asked && /discard/i.test(asked.text)
  // A question about a card off the board is asked beside it, apart from the board
  const apart = !!shown.length || !!asked?.card || !!menu
  // Every question you're asked is in the window that moves, a pick on the board too (an Ambush's
  // target): the board stays clickable, and the window says what for
  const windowed = apart || !!asked
  // Who goes first and the mulligan are asked big, in the middle of the board
  const setup = !view.prompt && (view.phase === 'first' || view.phase === 'mulligan')

  const act = (p: PlayerId, action: Action, why?: Weighed[]) => {
    // The Credit tokens you set aside on their coin, spent before your resources on this card
    if (p === ME && (action.type === 'play' || action.type === 'ability')) {
      const set = Math.min(creditsSet, me.credits ?? 0)
      if (set) action = { ...action, creditsFirst: set }
      if (creditsSet) setCreditsSet(0)
    }
    if (action.type === 'play' && game) {
      const card = game.players[p].hand.find((c) => c.id === action.card)
      if (card) setLast((now) => (p === 0 ? [card.def, now[1]] : [now[0], card.def]))
    }
    props.onAct(p, action, why, suggestion && suggestion.for === game && p === ME ? suggestion.action : undefined)
    // What you had picked stays while the AI acts, as in the setup resources chosen at once
    if (p === ME) {
      setMode(null)
      setPicked([])
      setMenu(null)
      setPileOpen(null)
    }
    // The hovered card may leave the board without a mouseleave
    setHover(null)
  }
  // Your last move taken back, and what you had begun choosing with it
  const undo = () => {
    setMode(null)
    setPicked([])
    setMenu(null)
    props.onUndo?.()
  }
  const can = (action: Action) => view.actions.some((a) => sameAction(a, action))
  // The play that attaches a card to a unit, played the way chosen, among those the engine allows
  const sameWay = (a: Way, b: Way) =>
    !!a.smuggle === !!b.smuggle && !!a.discard === !!b.discard && !!a.spice === !!b.spice && !!a.pilot === !!b.pilot
  const attachAction = (attach: { card: string } & Way, unit: string): Action =>
    view.actions.find((a) => a.type === 'play' && a.card === attach.card && a.attachTo === unit && sameWay(a, attach)) ?? {
      type: 'play',
      card: attach.card,
      attachTo: unit,
    }

  // By seat, as the cards landed are
  const coming = view.players.map((side, p) => Math.min(side.handCount, side.drawn - landed[p]))
  // Each card drawn and not yet landed flies in, in the order drawn. Measured before the page is
  // painted, the hidden cards already holding their places in the hand.
  useLayoutEffect(() => {
    const timers: number[] = []
    const flying: HTMLElement[] = []
    const seats = [ME, THEM] as const
    let delay = 0
    for (const p of seats) {
      const side = view.players[p]
      const who = p === BOTTOM ? 'me' : 'opp'
      const deck = document.querySelector(`.sim-strip.${who} .sim-pile.deck`)
      const slots = [...document.querySelectorAll<HTMLElement>(`.sim-strip.${who} [data-arriving]`)]
      const pending = side.drawn - landedNow.current[p]
      for (let i = 0; i < pending; i++) {
        const slot = slots[slots.length - pending + i]
        const land = () => setLanded((now) => (p === 0 ? [now[0] + 1, now[1]] : [now[0], now[1] + 1]))
        timers.push(
          window.setTimeout(() => {
            if (!deck || !slot) return land()
            const image = slot.dataset.image ? img(slot.dataset.image) : backImage(backs[p])
            // In a fanned hand the card's image is wider than its slot
            const target = (slot.querySelector('img') ?? slot).getBoundingClientRect()
            const card = fly(image, deck.getBoundingClientRect(), target)
            flying.push(card)
            playDraw()
            timers.push(
              window.setTimeout(() => {
                card.remove()
                land()
              }, DRAW_FLIGHT),
            )
          }, delay),
        )
        delay += DRAW_STAGGER
      }
    }
    // Started over, or the table left: what is in the air goes, to fly again if still to land
    return () => {
      for (const timer of timers) clearTimeout(timer)
      for (const card of flying) card.remove()
    }
  }, [me.drawn, opp.drawn])

  // The AI takes its turn after a moment
  useEffect(() => {
    if (!game || online || hotSeat || game.phase === 'over' || !view.waitingFor.includes(THEM)) return
    const timer = setTimeout(() => {
      const why: Weighed[] = []
      const action = chooseAction(game!, THEM, why)
      // The moves it weighed best kept with the game, to see why it did what it did
      if (action) act(THEM, action, why.slice(0, 3))
    }, AI_DELAY)
    return () => clearTimeout(timer)
  }, [game])

  // Hot Seat: the AI works out the move it would make for the seat waited on
  useEffect(() => {
    if (!game || !hinting || !suggest || !keyboard || game.phase === 'over' || !view.waitingFor.includes(ME) || suggestion?.for === game) return
    const timer = setTimeout(() => {
      const why: Weighed[] = []
      const action = chooseAction(game, ME, why)
      if (action) setSuggestion({ for: game, action, why: why.slice(0, 3) })
    }, 60)
    return () => clearTimeout(timer)
  }, [game, hinting, suggest, keyboard])

  const look = (image: string | undefined, landscape = false, foil = false) => (event: React.MouseEvent) =>
    image && setHover({ image, landscape, right: event.clientX < window.innerWidth / 2, foil })
  // A leader: both its sides
  const lookLeader = (def: string, foil = false) => (event: React.MouseEvent) => {
    const image = imageOf(def)
    const unit = imageOf(def, true)
    if (!image) return
    setHover({ image, landscape: true, right: event.clientX < window.innerWidth / 2, foil, unit: unit !== image ? unit : undefined })
  }
  const leave = () => setHover(null)
  const imageOf = (id: string, unitSide = false) => {
    // The art a deck picked for it (SWU): the viewer's own deck's first, then the other's
    const key = view.arts?.[view.you]?.[id.replace(BACK_SIDE, '')] ?? view.arts?.[view.you === 0 ? 1 : 0]?.[id.replace(BACK_SIDE, '')]
    const art = key ? set.arts?.[id]?.find((a) => a.key === key) : undefined
    const images = art ? { image: art.image, back: art.back ?? set.images[id]?.back } : set.images[id]
    return unitSide ? (images?.back ?? images?.image) : images?.image
  }
  // One copy of a card as it looks: Prescient in full art (once drawn), a foil with its sheen
  const printingOf = (id: string) => view.printings?.[id]
  const faceOf = (card: { id: string; def: string }) =>
    (isPrescient(printingOf(card.id)) && props.prescient[card.def]) || imageOf(card.def)
  const foil = (id: string) => isFoil(printingOf(id))
  const lookAt = (card: { id: string; def: string }) => look(faceOf(card), false, foil(card.id))

  // What the phase asks of you, and the buttons that answer it (always at the bottom right)
  const pickCount = asked ? 0 : mine && view.phase === 'resource' ? Math.min(2, me.handCount) : mine && view.phase === 'regroup' ? 1 : 0
  // The cards picked from the hand, by name: "Chani and Fremen Worm Riders"
  const pickedNames = picked.map((id) => defOf(me.hand?.find((c) => c.id === id)?.def ?? '')?.name ?? '').join(' and ')
  const attackActions = view.actions.filter((a) => a.type === 'attack')
  const attacker = mode?.kind === 'attack' ? me.units.find((u) => u.id === mode.attacker) : undefined
  const attachCard =
    mode?.kind === 'attach'
      ? (me.hand?.find((c) => c.id === mode.card) ?? me.resources.find((r) => r.card?.id === mode.card)?.card ?? undefined)
      : undefined
  const isTarget = (target: string) =>
    asked
      ? askedOn(target)
      : mode?.kind === 'attack'
      ? can({ type: 'attack', attacker: mode.attacker, target })
      : mode?.kind === 'attach'
        ? can(attachAction(mode, target))
        : mode?.kind === 'deploy'
          ? can({ type: 'deploy', attachTo: target })
          : false

  let prompt = ''
  let regroupWarning = ''
  let buttons: { label: string; kind?: string; onClick?: () => void; disabled?: boolean; kb?: boolean; ai?: boolean }[] = []
  let numbers: { value: string; options: { id: string; label: string }[]; onChange: (id: string) => void } | null = null
  let typeIn: { text: string; options: string[]; onChange: (text: string) => void; onEnter: () => void } | null = null
  const askedKey = asked ? `${asked.source ?? ''}|${asked.text}|${asked.options.map((o) => o.id).join(',')}` : ''
  // Watching, each player waited for is named
  const waited = watching ? view.waitingFor.map((p) => view.players[p].name).join(' and ') : opp.name
  const waitText =
    online?.notice ?? `${waited} ${watching && view.waitingFor.length > 1 ? 'are' : 'is'} ${view.phase === 'action' ? 'choosing an action' : 'deciding'}…`
  const answer = (picks: string[]) => act(ME, { type: 'answer', picks })
  const pickAnswer = (id: string) => {
    if (!asked) return
    if (asked.max === 1 && asked.min <= 1) return answer([id])
    setPicked((now) => (now.includes(id) ? now.filter((i) => i !== id) : now.length < asked.max ? [...now, id] : now))
  }
  // The card that asks, unless its question already starts with its name
  const askText = (prompt: { source?: string; text: string }) => {
    const name = prompt.source && view.defs[prompt.source]?.name
    return name && !prompt.text.startsWith(name) ? `${name}: ${prompt.text}` : prompt.text
  }
  if (view.prompt && !asked) {
    prompt = `${opp.name} is choosing…`
  } else if (dividing) {
    prompt = askText(dividing)
    buttons = [
      ...(placed.length ? [{ label: 'Reset', onClick: () => setDivided({ key: divideKey, picks: [] }) }] : []),
      { label: 'Done', kind: 'go', disabled: placed.length !== dividing.min, onClick: () => answer(placed) },
    ]
  } else if (asked?.kind === 'option' && asked.options.length > 2 && asked.options.every((o) => /^\d/.test(o.label ?? o.id))) {
    // How many: a list of the numbers, and Confirm
    prompt = askText(asked)
    const chosen = number?.key === askedKey && asked.options.some((o) => o.id === number.id) ? number.id : asked.options[0].id
    numbers = {
      value: chosen,
      options: asked.options.map((o) => ({ id: o.id, label: o.label ?? o.id })),
      onChange: (id) => setNumber({ key: askedKey, id }),
    }
    buttons = [{ label: 'Confirm', kind: 'go', onClick: () => answer([chosen]) }]
  } else if (asked?.kind === 'option' && asked.options.length > TYPE_IN_OVER) {
    // Too many for a button each: the name typed, the list suggesting as it goes, and Confirm
    // once it matches one (the user, 2026-11-26: "let the user type something and it auto complete")
    prompt = askText(asked)
    const text = typed.key === askedKey ? typed.text : ''
    const match = asked.options.find((o) => (o.label ?? o.id).toLowerCase() === text.trim().toLowerCase())
    const confirm = () => match && answer([match.id])
    typeIn = { text, options: asked.options.map((o) => o.label ?? o.id), onChange: (t) => setTyped({ key: askedKey, text: t }), onEnter: confirm }
    buttons = [{ label: 'Confirm', kind: 'go', disabled: !match, onClick: confirm }]
  } else if (asked?.kind === 'option') {
    prompt = askText(asked)
    // The one lit, that Space picks: the option the card's script names as the sensible one (Lando:
    // your own deck, the one you know; the user, 2026-12-09), else the last
    const named = asked.options.findIndex((o) => o.id === asked.ai)
    const lit = named >= 0 ? named : asked.options.length - 1
    buttons = asked.options.map((o, i) => ({
      label: o.label ?? o.id,
      kind: i === lit ? 'go' : undefined,
      onClick: () => answer([o.id]),
    }))
  } else if (asked) {
    const count = asked.max > 1 ? ` (${picked.length}/${asked.max})` : ''
    prompt = askText(asked) + count
    buttons = [
      ...(asked.min === 0 ? [{ label: asked.max === 0 ? 'OK' : asked.max === 1 ? 'Skip' : 'None', onClick: () => answer([]) }] : []),
      ...(asked.max > 1 || asked.min > 1
        ? [{ label: 'Done', kind: 'go', disabled: picked.length < asked.min || !picked.length, onClick: () => answer(picked) }]
        : []),
    ]
  } else switch (view.phase) {
    case 'first':
      prompt = mine ? (hotSeat ? 'Decide who goes first' : 'You decide who goes first') : `${opp.name} decides who goes first…`
      buttons = [
        { label: 'Go second', disabled: !mine, onClick: () => act(ME, { type: 'first', goFirst: false }) },
        { label: 'Go first', kind: 'go', disabled: !mine, onClick: () => act(ME, { type: 'first', goFirst: true }) },
      ]
      break
    case 'mulligan':
      prompt = mine ? 'Keep your starting hand?' : waitText
      buttons = [
        { label: 'Mulligan', disabled: !mine, onClick: () => act(ME, { type: 'mulligan', take: true }) },
        { label: 'Keep', kind: 'go', disabled: !mine, onClick: () => act(ME, { type: 'mulligan', take: false }) },
      ]
      break
    case 'resource':
      prompt = !mine
        ? waitText
        : picked.length === pickCount
          ? `Resourcing ${pickedNames}: done choosing?`
          : `Choose ${pickCount} cards to resource (${picked.length}/${pickCount})${picked.length ? `: ${pickedNames}` : ''}`
      buttons = [
        {
          label: 'Done Choosing Resources',
          kind: 'go',
          disabled: !mine || picked.length !== pickCount,
          onClick: () => act(ME, { type: 'resource', cards: picked }),
        },
      ]
      break
    case 'regroup':
      prompt = !mine ? waitText : picked.length ? `Regroup: resource ${pickedNames}?` : 'Regroup: choose a card to resource, or skip'
      if (mine && opp.skippedResource)
        regroupWarning = `${opp.name} didn't resource a card: ${opp.resources.length} resources to your ${me.resources.length}`
      buttons = [
        { label: 'Skip', disabled: !mine, onClick: () => act(ME, { type: 'resource', cards: [] }) },
        {
          label: picked.length ? 'Resource It' : 'Resource',
          kind: 'go',
          disabled: !mine || picked.length !== 1,
          onClick: () => act(ME, { type: 'resource', cards: picked }),
        },
      ]
      break
    case 'action':
      if (!mine) {
        prompt = waitText
      } else if (attacker) {
        prompt = `Choose a target for ${defOf(attacker.def).name}`
      } else if (attachCard) {
        prompt =
          mode?.kind === 'attach' && mode.pilot
            ? `Choose a Vehicle for ${defOf(attachCard.def).name} to pilot`
            : `Choose ${defOf(attachCard.def).keywords.fortify ? 'your base' : 'a unit'} for ${defOf(attachCard.def).name}`
      } else if (mode?.kind === 'deploy') {
        prompt = `Choose a Vehicle for ${defOf(me.leader.def).name} to pilot`
      } else {
        prompt = hotSeat ? 'Play a card, attack or pass' : 'Your turn: play a card, attack or pass'
      }
      buttons = mode
        ? [{ label: 'Cancel', onClick: () => setMode(null) }]
        : [
            { label: 'Pass', kind: 'pass', disabled: !mine, onClick: () => act(ME, { type: 'pass' }) },
            {
              label: 'Claim Initiative',
              kind: 'claim',
              disabled: !can({ type: 'initiative' }),
              onClick: () => act(ME, { type: 'initiative' }),
            },
          ]
      break
  }
  // A question the action may be taken back from
  if (asked?.cancel) buttons = [{ label: 'Cancel', onClick: () => act(ME, { type: 'cancel' }) }, ...buttons]

  const typeInBox = typeIn && (
    <>
      <input
        className="sim-number sim-type-in"
        list="sim-type-in-list"
        autoFocus
        placeholder="Type a card name…"
        value={typeIn.text}
        onChange={(e) => typeIn?.onChange(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && typeIn?.onEnter()}
      />
      <datalist id="sim-type-in-list">
        {typeIn.options.map((o) => (
          <option key={o} value={o} />
        ))}
      </datalist>
    </>
  )
  const numberList = numbers && (
    <select className="sim-number" value={numbers.value} onChange={(e) => numbers?.onChange(e.target.value)}>
      {numbers.options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.label}
        </option>
      ))}
    </select>
  )

  // What a card on the table can do, clicked: its Action abilities, and a leader's deploy or a
  // unit's attack. One is done at once; more are offered to choose from.
  const abilitiesOf = (source: string) =>
    !mode && !asked
      ? view.abilities.filter((a) => a.source === source).map((a) => ({ label: a.label, run: () => act(ME, { type: 'ability', source, index: a.index }) }))
      : []
  const offer = (card: string, options: { label: string; run: () => void }[], landscape?: boolean) => {
    if (options.length === 1) options[0].run()
    else if (options.length) setMenu({ card, landscape, options })
  }
  const leaderOptions = () => [
    ...abilitiesOf('leader'),
    ...(!mode && !asked && can({ type: 'deploy' }) ? [{ label: 'Deploy Leader', run: () => act(ME, { type: 'deploy' }) }] : []),
    // A pilot leader: or as an upgrade on a Vehicle
    ...(!mode && !asked && view.actions.some((a) => a.type === 'deploy' && a.attachTo)
      ? [{ label: 'Deploy as a pilot', run: () => setMode({ kind: 'deploy' }) }]
      : []),
  ]
  const unitOptions = (id: string) => [
    ...(!mode && !asked && attackActions.some((a) => a.type === 'attack' && a.attacker === id)
      ? [{ label: 'Attack', run: () => setMode({ kind: 'attack', attacker: id }) }]
      : []),
    ...abilitiesOf(id),
  ]

  const playsOf = (id: string) => view.actions.filter((a) => a.type === 'play' && a.card === id)
  // Playing a card from wherever it is: a unit or event at once, an upgrade once its unit is
  // chosen. A card that can be played more than one way (paying, or for a Spice token) asks how.
  const playCard = (id: string) => {
    if (mode || asked || pickCount) return
    const ways: Way[] = []
    for (const a of playsOf(id)) if (a.type === 'play' && !ways.some((w) => sameWay(w, a))) ways.push(a)
    const playWay = (way: Way) => {
      const plays = playsOf(id).filter((a) => a.type === 'play' && sameWay(a, way))
      if (plays.some((a) => a.type === 'play' && a.attachTo))
        setMode({
          kind: 'attach',
          card: id,
          ...(way.smuggle && { smuggle: true }),
          ...(way.discard && { discard: true }),
          ...(way.spice && { spice: true }),
          ...(way.pilot && { pilot: true }),
        })
      else act(ME, plays[0])
    }
    const card = [...(me.hand ?? []), ...me.discard, ...me.resources.flatMap((r) => (r.card ? [r.card] : []))].find((c) => c.id === id)
    if (ways.length > 1 && card)
      setMenu({
        card: card.def,
        options: ways.map((way) => ({
          label: way.pilot
            ? 'Play it as a pilot'
            : way.spice
              ? 'Play it for a Spice token'
              : ways.some((w) => w.pilot)
                ? 'Play it as a unit'
                : 'Pay for it',
          run: () => playWay(way),
        })),
      })
    else if (ways.length) playWay(ways[0])
  }
  const clickHand = (id: string) => {
    if (asked) {
      if (askedOn(id)) pickAnswer(id)
      // "Play it now?": the card answers yes
      else if (asked.play?.card === id) answer(['yes'])
      return
    }
    if (pickCount) {
      setPicked((now) => (now.includes(id) ? now.filter((i) => i !== id) : now.length < pickCount ? [...now, id] : now))
      return
    }
    playCard(id)
  }
  const clickUnit = (id: string) => {
    if (dividing) return placeOn(id)
    if (asked) {
      if (askedOn(id)) pickAnswer(id)
    } else if (mode && isTarget(id)) {
      act(
        ME,
        mode.kind === 'attack'
          ? { type: 'attack', attacker: mode.attacker, target: id }
          : mode.kind === 'deploy'
            ? { type: 'deploy', attachTo: id }
            : attachAction(mode, id),
      )
    } else if (mode?.kind === 'attack' && mode.attacker === id) {
      setMode(null)
    } else if (!mode) {
      const unit = me.units.find((u) => u.id === id)
      if (unit) offer(unit.def, unitOptions(id))
    }
  }
  const clickBase = (id: string) => {
    if (dividing) return placeOn(id)
    if (asked) return askedOn(id) && pickAnswer(id)
    if (id === 'base' && mode?.kind === 'attack' && isTarget('base')) act(ME, { type: 'attack', attacker: mode.attacker, target: 'base' })
    else if (mode?.kind === 'attach' && isTarget(id)) act(ME, attachAction(mode, id))
  }

  // The AI's suggestion (Hot Seat): framed gold, named under the question, Space plays it. Gone
  // once an arrow is pressed, or cards are being picked by hand
  const idName = (id: string): string => {
    if (id === 'base') return `${opp.name}'s base`
    const base = /^base(\d)$/.exec(id)
    if (base) return defOf(view.players[Number(base[1])].base.def)?.name ?? id
    if (id === 'leader') return defOf(me.leader.def).name
    for (const side of view.players) {
      const unit = side.units.find((u) => u.id === id)
      if (unit) return defOf(unit.def).name
      const card = [...(side.hand ?? []), ...side.discard, ...side.resources.flatMap((r) => (r.card ? [r.card] : [])), ...side.spice].find((c) => c.id === id)
      if (card) return defOf(card.def).name
    }
    return asked?.options.find((o) => o.id === id)?.label ?? id
  }
  const describe = (a: Action): string => {
    switch (a.type) {
      case 'play':
        return `play ${idName(a.card)}${a.attachTo ? ` on ${idName(a.attachTo)}` : ''}`
      case 'attack':
        return `${idName(a.attacker)} attacks ${idName(a.target)}`
      case 'ability':
        return `${idName(a.source)}: ${view.abilities.find((x) => x.source === a.source && x.index === a.index)?.label ?? 'its Action'}`
      case 'deploy':
        return `deploy ${defOf(me.leader.def).name}${a.attachTo ? ` as a pilot on ${idName(a.attachTo)}` : ''}`
      case 'pass':
        return 'pass'
      case 'initiative':
        return 'claim the initiative'
      case 'resource':
        return a.cards.length ? `resource ${a.cards.map(idName).join(' and ')}` : "don't resource"
      case 'mulligan':
        return a.take ? 'mulligan' : 'keep this hand'
      case 'first':
        return a.goFirst ? 'go first' : 'go second'
      case 'answer': {
        if (!a.picks.length) return 'none'
        if (asked?.kind === 'divide') {
          const counts = new Map<string, number>()
          for (const id of a.picks) counts.set(id, (counts.get(id) ?? 0) + 1)
          return [...counts].map(([id, n]) => `${n} on ${idName(id)}`).join(', ')
        }
        return a.picks.map(idName).join(', ')
      }
      default:
        return a.type
    }
  }
  const aiPick =
    hinting && suggest && keyboard && mine && !watching && suggestion?.for === game && !mode && !menu && !pileOpen && !picked.length && !placed.length && flagText === null
      ? suggestion
      : null
  // What it touches: the cards framed gold
  const aiIds = new Set<string>()
  if (aiPick) {
    const a = aiPick.action
    if (a.type === 'play') [a.card, a.attachTo].forEach((id) => id && aiIds.add(id))
    if (a.type === 'attack') [a.attacker, a.target === 'base' ? `base${THEM}` : a.target].forEach((id) => aiIds.add(id))
    if (a.type === 'ability') aiIds.add(me.spice.some((t) => t.id === a.source) ? 'spice' : a.source)
    if (a.type === 'deploy') ['leader', a.attachTo].forEach((id) => id && aiIds.add(id))
    if (a.type === 'resource') a.cards.forEach((id) => aiIds.add(id))
    if (a.type === 'answer') a.picks.forEach((id) => aiIds.add(id))
  }
  // And the button it would press
  const aiButton = (b: { label: string; kind?: string }) => {
    const a = aiPick?.action
    if (!a) return false
    if (a.type === 'pass') return b.kind === 'pass'
    if (a.type === 'initiative') return b.kind === 'claim'
    if (a.type === 'mulligan') return b.label === (a.take ? 'Mulligan' : 'Keep')
    if (a.type === 'first') return b.label === (a.goFirst ? 'Go first' : 'Go second')
    if (a.type === 'resource' && !a.cards.length) return b.label === 'Skip'
    if (a.type === 'answer' && asked?.kind === 'option') return a.picks.some((id) => (asked.options.find((o) => o.id === id)?.label ?? id) === b.label)
    if (a.type === 'answer' && !a.picks.length) return ['Skip', 'None', 'OK'].includes(b.label)
    return false
  }
  buttons.forEach((b) => {
    if (aiButton(b)) b.ai = true
  })
  const aiText = aiPick ? describe(aiPick.action) : ''
  const aiLine = aiPick && (
    <em className="sim-ai-line" title="The AI's move for this player. Space plays it; an arrow key dismisses it">
      AI: {aiText} <kbd>Space</kbd>
    </em>
  )

  // The keyboard: what you can do, in rows as they lie on the screen, the board above the hand,
  // the buttons below. ← and → go along a row, ↑ and ↓ from one row to the next, Space does what
  // is framed. Left of your units and of your hand: your leader's and base's actions, if any.
  type KeyItem = { id: string; run: () => void }
  type KeyRow = { name: string; items: KeyItem[]; start?: number }
  const keyRows: KeyRow[] = []
  const buttonRow = (): KeyRow => ({
    name: 'buttons',
    items: buttons.flatMap((b, i) => (b.onClick && !b.disabled ? [{ id: `button:${i}`, run: b.onClick }] : [])),
  })
  // Your leader, base and Spice tokens, when they have something to use now
  const sideItems = (): KeyItem[] => {
    const items: KeyItem[] = []
    const leader = leaderOptions()
    if (leader.length) items.push({ id: 'leader', run: () => offer(me.leader.def, leader, true) })
    const baseKey = `base${ME}`
    const baseUses = [...abilitiesOf(baseKey), ...(me.base.upgrades ?? []).flatMap((f) => abilitiesOf(f.id))]
    if (baseUses.length) items.push({ id: baseKey, run: () => offer(baseKey, baseUses, true) })
    const spiceUse = me.spice.flatMap((t) => abilitiesOf(t.id))[0]
    if (spiceUse) items.push({ id: 'spice', run: spiceUse.run })
    return items
  }
  // A unit or base on the board, clicked
  const boardItem = (id: string, attackBase?: boolean): KeyItem =>
    /^base\d$/.test(id) ? { id, run: () => clickBase(attackBase ? 'base' : id) } : { id, run: () => clickUnit(id) }
  const boardOrder = [...me.units, ...opp.units].sort((a, b) => (a.arena === b.arena ? 0 : a.arena === 'space' ? -1 : 1)).map((u) => u.id)
  const handOrder = (me.hand ?? []).map((c) => c.id)
  let keyDefault: { row: string; at: number } | null = null
  const playing = mine && !watching && view.phase === 'action' && !asked && !pickCount && !mode && !menu
  if (!keyboard || !mine || watching || pileOpen || flagText !== null) {
    // Nothing of yours to do, or the keyboard turned off
  } else if (menu) {
    keyRows.push({ name: 'menu', items: [{ id: 'menu:cancel', run: () => setMenu(null) }, ...menu.options.map((o, i) => ({ id: `menu:${i}`, run: o.run }))] })
    keyDefault = { row: 'menu', at: 1 }
  } else if (mode) {
    // What the attack, upgrade or pilot goes to: the targets, the enemy base last
    const targets = boardOrder.filter((id) => isTarget(id)).map((id) => boardItem(id))
    if (mode.kind === 'attack' && isTarget('base')) targets.push(boardItem(`base${THEM}`, true))
    if (mode.kind === 'attach' && isTarget(`base${ME}`)) targets.push(boardItem(`base${ME}`))
    keyRows.push({ name: 'board', items: targets }, { ...buttonRow() })
    keyDefault = targets.length ? { row: 'board', at: 0 } : { row: 'buttons', at: 0 }
  } else if (asked || pickCount) {
    const enough = pickCount
      ? picked.length === pickCount
      : dividing
        ? placed.length === dividing.min
        : asked?.kind === 'pick' && asked.max > 1
          ? picked.length >= asked.max
          : false
    const onBoard = asked && (asked.kind === 'pick' || asked.kind === 'divide') ? [...boardOrder, `base${ME}`, `base${THEM}`].filter((id) => askedOn(id) || (dividing && roomOn(id) > 0)) : []
    const inHand = pickCount ? handOrder : asked?.kind === 'pick' ? handOrder.filter((id) => askedOn(id) || asked.play?.card === id) : []
    if (onBoard.length) keyRows.push({ name: 'board', items: onBoard.map((id) => boardItem(id)) })
    if (inHand.length) keyRows.push({ name: 'hand', items: inHand.map((id) => ({ id, run: () => clickHand(id) })) })
    keyRows.push(buttonRow())
    const go = buttons.map((b, i) => (b.kind === 'go' && !b.disabled && b.onClick ? i : -1)).filter((i) => i >= 0).pop()
    const goAt = go === undefined ? -1 : buttonRow().items.findIndex((item) => item.id === `button:${go}`)
    keyDefault =
      enough || (!onBoard.length && !inHand.length)
        ? goAt >= 0
          ? { row: 'buttons', at: goAt }
          : null
        : { row: inHand.length && !onBoard.length ? 'hand' : 'board', at: -1 }
  } else if (playing) {
    const side = sideItems()
    const units = me.units.filter((u) => unitOptions(u.id).length).sort((a, b) => (a.arena === b.arena ? 0 : a.arena === 'space' ? -1 : 1))
    const cards = handOrder.filter((id) => view.actions.some((x) => x.type === 'play' && x.card === id))
    keyRows.push(
      { name: 'board', items: [...side, ...units.map((u) => boardItem(u.id))], start: side.length },
      { name: 'hand', items: [...side, ...cards.map((id) => ({ id, run: () => clickHand(id) }))], start: side.length },
      buttonRow(),
    )
    // Nothing to play nor attack with: Claim Initiative framed (Pass once it's taken), so Space
    // ends the turn's choice; otherwise nothing until an arrow is pressed
    if (!cards.length && !units.length) {
      const claim = buttons.findIndex((b) => b.kind === 'claim' && !b.disabled)
      const pass = buttons.findIndex((b) => b.kind === 'pass' && !b.disabled)
      const at = buttonRow().items.findIndex((item) => item.id === `button:${claim >= 0 ? claim : pass}`)
      if (at >= 0) keyDefault = { row: 'buttons', at }
    }
  } else {
    keyRows.push(buttonRow())
    const go = buttons.map((b, i) => (b.kind === 'go' && !b.disabled && b.onClick ? i : -1)).filter((i) => i >= 0).pop()
    const at = go === undefined ? -1 : buttonRow().items.findIndex((item) => item.id === `button:${go}`)
    if (at >= 0) keyDefault = { row: 'buttons', at }
  }
  const rows = keyRows.filter((r) => r.items.length)
  // Each action taken starts it over
  const keyContext = `${ME}|${view.phase}|${view.round}|${view.log.length}|${askedKey}|${divideKey}|${pickCount}|${mode ? JSON.stringify(mode) : ''}|${menu?.card ?? ''}`
  const keyState = keys.key === keyContext ? keys : { key: keyContext, row: '', at: 0 }
  const startOf = (row: KeyRow) => row.start ?? 0
  // Where the frame is: where the arrows put it; else where the game leads, the place last framed
  // in that row kept (the next card to pick for resources)
  const framedAt = (): { row: KeyRow; at: number } | null => {
    if (keyState.moved) {
      const row = rows.find((r) => r.name === keyState.row)
      if (row) return { row, at: Math.min(keyState.at, row.items.length - 1) }
    }
    if (!keyDefault) return null
    const row = rows.find((r) => r.name === keyDefault!.row)
    if (!row) return null
    const at = keyDefault.at >= 0 ? keyDefault.at : keyState.row === row.name ? keyState.at : startOf(row)
    return { row, at: Math.min(at, row.items.length - 1) }
  }
  // The AI's suggestion stands in for the frame until an arrow is pressed
  const framed = aiPick && !keyState.moved ? null : framedAt()
  const keyFocus = framed?.row.items[framed.at]?.id
  buttons.forEach((b, i) => {
    if (keyFocus === `button:${i}`) b.kb = true
  })
  onKey.current = (event) => {
    const target = event.target as HTMLElement | null
    if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return
    const arrow = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[event.key]
    if (arrow) {
      if (!rows.length) return
      event.preventDefault()
      const [down, right] = arrow
      if (!framed) {
        // Nothing framed yet (or the AI's suggestion): the hand's first card, else the first row's
        const row = rows.find((r) => r.name === 'hand') ?? rows[0]
        return setKeys({ key: keyContext, row: row.name, at: startOf(row), moved: true })
      }
      const r = rows.indexOf(framed.row)
      if (down) {
        const next = rows[Math.max(0, Math.min(rows.length - 1, r + down))]
        // Up or down, the same place in the next row as far as it goes, past its leader and base
        const at = next === framed.row ? framed.at : Math.min(Math.max(startOf(next), framed.at - startOf(framed.row) + startOf(next)), next.items.length - 1)
        return setKeys({ key: keyContext, row: next.name, at, moved: true })
      }
      const n = framed.row.items.length
      setKeys({ key: keyContext, row: framed.row.name, at: (framed.at + right + n) % n, moved: true })
    } else if (event.key === ' ' || event.code === 'Space') {
      if (aiPick && !framed) {
        event.preventDefault()
        ;(document.activeElement as HTMLElement | null)?.blur?.()
        return act(ME, aiPick.action, aiPick.why)
      }
      const item = framed?.row.items[framed.at]
      if (!item) return
      event.preventDefault()
      // A button the mouse clicked last keeps the focus, and Space would press it too
      ;(document.activeElement as HTMLElement | null)?.blur?.()
      // Picking a card leaves the frame where it is, unless enough are picked
      setKeys({ key: keyContext, row: framed!.row.name, at: framed!.at })
      item.run()
    }
  }

  const unitView = (side: SideView, arena: Arena) => (u: SideView['units'][number]) => {
    const d = defOf(u.def)
    const tokenCount = (name: string) => u.upgrades.filter((up) => defOf(up.def).token && defOf(up.def).name === name).length
    const [experience, weakness, shields, advantage] = [tokenCount('Experience'), tokenCount('Weakness'), tokenCount('Shield'), tokenCount('Advantage')]
    const banners = u.upgrades.filter((up) => !(defOf(up.def).token && ['Experience', 'Weakness', 'Shield', 'Advantage'].includes(defOf(up.def).name)))
    const keywords = u.keywords
    const printed = u.leader ? d.unit : d
    const target = isTarget(u.id)
    const ours = side === me
    const chosen = asked && picked.includes(u.id)
    const ready = ours && unitOptions(u.id).length > 0
    const classes = [
      'sim-unit',
      u.exhausted && 'exhausted',
      target && 'target',
      chosen && 'chosen',
      mode?.kind === 'attack' && !ours && arena === attacker?.arena && !target && 'blocked',
      attacker?.id === u.id && 'attacker',
      ready && 'can-act',
      keyFocus === u.id && 'kb',
      aiIds.has(u.id) && 'ai-pick',
      u.hidden && 'hidden',
      // A blue aura while it has a Shield token, stronger with two or more
      shields > 0 && 'shielded',
      shields > 1 && 'shielded-more',
    ]
    const tags = [
      keywords.sentinel && 'Sentinel',
      keywords.saboteur && 'Saboteur',
      keywords.overwhelm && 'Overwhelm',
      keywords.grit && 'Grit',
      // Ambush and Hidden only count the phase it entered play
      keywords.ambush && u.entered === view.phaseCount && 'Ambush',
      u.hidden && 'Hidden',
      keywords.raid && `Raid ${keywords.raid}`,
      keywords.restore && `Restore ${keywords.restore}`,
    ].filter(Boolean)
    const image = u.leader ? imageOf(u.def, true) : faceOf(u)
    return (
      <div key={u.id} className={`sim-unit-slot${u.exhausted ? ' exhausted' : ''}`}>
        <button
          type="button"
          className={[...classes, foil(u.id) && 'sim-foil'].filter(Boolean).join(' ')}
          onMouseEnter={u.leader ? lookLeader(u.def, foil(u.id)) : look(image, false, foil(u.id))}
          onMouseLeave={leave}
          onClick={() => clickUnit(u.id)}
        >
          <img src={img(image ?? '')} alt={d.name} />
          {/* Choosing a unit for an upgrade whose cost depends on it (Mastery): its cost onto this one */}
          {target && mode?.kind === 'attach' && !mode.smuggle && !mode.discard && !mode.pilot && me.attachPrices?.[mode.card]?.[u.id] !== undefined && (
            <span
              className={`sim-price onto ${me.attachPrices[mode.card][u.id] <= Math.min(...Object.values(me.attachPrices[mode.card])) ? 'less' : 'more'}`}
              title={`Costs ${me.attachPrices[mode.card][u.id]} on this unit`}
            >
              {me.attachPrices[mode.card][u.id]}
            </span>
          )}
          {u.hidden && (
            <span className="sim-smoke" aria-hidden="true" title="Hidden: it can't be attacked this phase">
              {SMOKE.map((puff, i) => (
                <i
                  key={i}
                  style={
                    {
                      left: `${puff.x}%`,
                      top: `${puff.y}%`,
                      '--dx': `${puff.dx}%`,
                      '--dy': `${puff.dy}%`,
                      animationDelay: `${-i * 0.9}s`,
                    } as React.CSSProperties
                  }
                />
              ))}
            </span>
          )}
          {/* What lies on the card, turned with it when it is exhausted: its power and HP now,
              larger than the printed ones they cover (hovered, the card shows them as printed),
              green when raised, red when lowered; its keywords; its tokens */}
          <span className="sim-face" aria-hidden="true">
            {!!tags.length && (
              <span className={`sim-tags${aspectClass(d.aspects)}`}>
                {tags.map((tag) => (
                  <span key={tag as string}>{tag}</span>
                ))}
              </span>
            )}
            {/* Top left: its Shield tokens */}
            {!!shields && (
              <span className="sim-shields" title={`${shields} Shield token${shields > 1 ? 's' : ''}`}>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5l-8-3Z" />
                </svg>
                {shields}
              </span>
            )}
            {/* Top right: +1 for each Experience token, to its left -1 for each Weakness token,
                and +1 for each Advantage token (SWU), gone after its next attack or defense */}
            {!!(experience || weakness || advantage) && (
              <span className="sim-xp">
                {!!weakness && <i className="down">-{weakness}</i>}
                {!!advantage && (
                  <i className="advantage" title={`${advantage} Advantage token${advantage > 1 ? 's' : ''}: +${advantage}/+0 until its next attack or defense ends`}>
                    +{advantage}
                  </i>
                )}
                {!!experience && <i>+{experience}</i>}
              </span>
            )}
            <span className={`sim-stat power${statShift(u.power, printed?.power)}`}>
              <b>{u.power}</b>
            </span>
            <span className={`sim-stat hp${statShift(u.hp, printed?.hp)}`}>
              <b>{u.hp}</b>
            </span>
          </span>
          {!!u.damage && <span className="sim-damage">{u.damage}</span>}
          {pendingDamage(u.id)}
        </button>
        {/* Its upgrades, banners tucked under the card's bottom edge as it lies, ready or
            exhausted, each hoverable for the full card. Experience, Weakness and Advantage tokens
            are the badges above it, Shield tokens the badge at its top left. */}
        {!!banners.length && (
          <span className="sim-upgrades">
            {banners.map((up, i) => (
              <span
                key={up.id}
                className={defOf(up.def).token ? `token ${defOf(up.def).name.toLowerCase()}` : aspectClass(defOf(up.def).aspects).trim() || undefined}
                style={{ zIndex: 9 - i }}
                onMouseEnter={lookAt(up)}
                onMouseLeave={leave}
              >
                {defOf(up.def).name}
              </span>
            ))}
          </span>
        )}
      </div>
    )
  }

  // One player's row of discard, deck, resources and hand; the opponent's is the same, mirrored
  const strip = (side: SideView, who: 'me' | 'opp') => {
    const seat = seatOf(side)
    // What you can do with it is the acting side's (in Hot Seat it may sit at the top)
    const yours = side === me
    const arriving = coming[seat]
    const top = side.discard[side.discard.length - 1]
    const ready = side.resources.filter((r) => !r.exhausted).length
    // A card in your discard pile you can play now (Crysknife, The Sleeper Has Awakened)
    const playable = yours && !mode && !asked && !pickCount && side.discard.some((c) => playsOf(c.id).length > 0)
    return (
      <div className={`sim-strip ${who}${hotSeat && yours && mine ? ` acting${turn}` : ''}`}>
        <div
          className={['sim-pile', top && 'open', playable && 'playable', top && foil(top.id) && 'sim-foil'].filter(Boolean).join(' ')}
          title={playable ? 'Discard pile: a card in it can be played' : top ? 'Discard pile: click to see it' : 'Discard pile'}
          onClick={top ? () => setPileOpen(yours ? 'discard-me' : 'discard-opp') : undefined}
        >
          {top ? (
            <img src={img(faceOf(top) ?? '')} alt={defOf(top.def).name} onMouseEnter={lookAt(top)} onMouseLeave={leave} />
          ) : (
            <div className="sim-empty">Discard</div>
          )}
          <span className="sim-count">{side.discard.length}</span>
          {/* Purged cards (SKY's inherit): a small black hole on the discard pile, its own pile
              (the user, 2026-12-05: "a small black hole ... the size of spice or credit tokens") */}
          {!!side.purged?.length && (
            <button
              type="button"
              className="sim-purged"
              title={`${side.purged.length} purged card${side.purged.length > 1 ? 's' : ''}, out of the game: click to see ${side.purged.length > 1 ? 'them' : 'it'}`}
              onClick={(event) => {
                event.stopPropagation()
                setPileOpen(yours ? 'purged-me' : 'purged-opp')
              }}
            >
              <b>{side.purged.length}</b>
            </button>
          )}
        </div>
        <div className="sim-pile deck" title="Deck">
          {side.topCard ? (
            <img
              src={img(faceOf(side.topCard) ?? '')}
              alt={defOf(side.topCard.def).name}
              title="The top card of your deck"
              onMouseEnter={lookAt(side.topCard)}
              onMouseLeave={leave}
            />
          ) : side.deckCount ? (
            <Back src={backOf(seat)} />
          ) : (
            <div className="sim-empty">Deck</div>
          )}
          <span className="sim-count">{side.deckCount}</span>
        </div>
        <div
          className={`sim-resources${yours ? ' open' : ''}`}
          title={`${ready} of ${side.resources.length} resources ready${yours ? ': click to see them' : ''}`}
          onClick={yours ? () => setPileOpen('resources') : undefined}
        >
          <div className="sim-resource-cards">
            {side.resources.map((r, i) => {
              const smuggle = !!r.card && yours && !mode && !asked && !pickCount && playsOf(r.card.id).length > 0
              return (
                <div
                  key={i}
                  className={['sim-resource', r.exhausted && 'used', smuggle && 'playable'].filter(Boolean).join(' ')}
                  onMouseEnter={r.card ? lookAt(r.card) : undefined}
                  onMouseLeave={leave}
                >
                  <Back src={backOf(seat)} />
                </div>
              )
            })}
          </div>
          <span className="sim-resource-count">
            {ready}/{side.resources.length}
          </span>
        </div>
        {/* Credit tokens (SWU): a coin beside the resources, their count on it */}
        {!!side.credits && (
          <button
            type="button"
            className={`sim-credits${yours && creditsSet ? ' first' : ''}`}
            disabled={!yours}
            title={
              `${side.credits} Credit token${side.credits > 1 ? 's' : ''}: each pays 1` +
              (yours
                ? creditsSet
                  ? `. ${Math.min(creditsSet, side.credits)} set aside: your next card or ability pays with ${Math.min(creditsSet, side.credits) > 1 ? 'them' : 'it'} first, keeping your resources ready. Click for one more${creditsSet >= side.credits ? ' (all set aside: click to set none)' : ''}.`
                  : '. Click here before playing your next card to pay it with a Credit token (click again for more). Otherwise they pay only what your resources can\'t.'
                : '')
            }
            onClick={yours ? () => setCreditsSet((n) => (n >= (side.credits ?? 0) ? 0 : n + 1)) : undefined}
          >
            <span className="sim-credit-coin">$</span>
            <b>{side.credits}</b>
            {yours && <small>{creditsSet ? `use ${Math.min(creditsSet, side.credits)}` : 'auto'}</small>}
          </button>
        )}
        <div className="sim-hand">
          {side.hand
            ? side.hand.map((c, i) => (
                <button
                  key={c.id}
                  type="button"
                  data-arriving={i >= side.hand!.length - arriving || undefined}
                  data-image={faceOf(c)}
                  className={[
                    'sim-hand-card',
                    yours && !pickCount && !mode && !asked && playsOf(c.id).length && 'playable',
                    askedOn(c.id) && (harmful ? 'asked harm' : 'asked'),
                    asked?.play?.card === c.id && 'asked',
                    picked.includes(c.id) && 'picked',
                    yours && keyFocus === c.id && 'kb',
                    yours && aiIds.has(c.id) && 'ai-pick',
                    mode?.kind === 'attach' && mode.card === c.id && 'picked',
                    yours && pickCount && 'pickable',
                    foil(c.id) && 'sim-foil',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  onMouseEnter={lookAt(c)}
                  onMouseLeave={leave}
                  onClick={yours ? () => clickHand(c.id) : undefined}
                >
                  <img src={img(faceOf(c) ?? '')} alt={defOf(c.def).name} />
                  {priceBadge(c.id, defOf(c.def).cost)}
                </button>
              ))
            : Array.from({ length: side.handCount }, (_, i) => (
                <div key={i} className="sim-hand-back" data-arriving={i >= side.handCount - arriving || undefined}>
                  <Back src={backOf(seat)} />
                </div>
              ))}
          {!side.hand && <span className="sim-count hand">{side.handCount}</span>}
        </div>
        {who === 'me' && !watching && !windowed && !setup && (
          <div className="sim-actions">
            {/* First, so at the bottom: the move the game goes on with is on top */}
            {!online && (
              <button type="button" className="sim-button undo" disabled={!props.onUndo} title="Take back your last move (and the AI's since)" onClick={undo}>
                ↶ Undo
              </button>
            )}
            {numberList}
            {typeInBox}
            {buttons.map((b, i) => (
              <button key={i} type="button" className={`sim-button ${b.kind ?? ''}${b.kb ? ' kb' : ''}${b.ai ? ' ai-pick' : ''}`} disabled={b.disabled} onClick={b.onClick}>
                {b.label}
              </button>
            ))}
          </div>
        )}
      </div>
    )
  }

  const leaderCard = (side: SideView) => {
    const image = imageOf(side.leader.def)
    const options = side === me ? leaderOptions() : []
    const classes = ['sim-landscape', 'leader', side.leader.deployed && 'deployed', side.leader.exhausted && 'exhausted', options.length && 'can-act', side === me && keyFocus === 'leader' && 'kb', side === me && aiIds.has('leader') && 'ai-pick']
    return (
      <button
        type="button"
        className={classes.filter(Boolean).join(' ')}
        title={side.leader.deployed ? 'Deployed' : options.map((o) => o.label).join(' or ') || undefined}
        onMouseEnter={lookLeader(side.leader.def)}
        onMouseLeave={leave}
        onClick={options.length ? () => offer(side.leader.def, options, true) : undefined}
      >
        <img src={img(image ?? '')} alt={defOf(side.leader.def).name} />
        {side.leader.deployed && <span className="sim-flag">Deployed</span>}
      </button>
    )
  }
  const baseCard = (side: SideView) => {
    const image = imageOf(side.base.def)
    const hp = defOf(side.base.def).hp
    const id = side === me ? `base${ME}` : `base${THEM}`
    // Your own base is a target for a Fortification being played
    const target = asked ? askedOn(id) : side === opp ? isTarget('base') : mode?.kind === 'attach' && isTarget(id)
    const forts = side.base.upgrades ?? []
    // Its own Actions and its Fortifications': clicking your base offers them
    const baseUses = side === me ? [...abilitiesOf(id), ...forts.flatMap((f) => abilitiesOf(f.id))] : []
    // Your Spice tokens are alike: their Action is used on the first one that can
    const spiceUse = side === me ? side.spice.flatMap((t) => abilitiesOf(t.id))[0] : undefined
    const spice = side.spice.length
    const spiceImage = spice ? imageOf(side.spice[0].def) : undefined
    const pile = Math.min(spice, SPICE_PILE)
    // A question that would defeat one of these Spice tokens: red, and clicked it says yes
    const spiceAsked =
      !!spice && !!asked && /defeat .*Spice tokens?/i.test(asked.text) && (/enemy/i.test(asked.text) ? side === opp : side === me)
    const spiceYes = spiceAsked && asked?.options.some((o) => o.id === 'yes') ? () => answer(['yes']) : undefined
    return (
      <div className="sim-base-slot">
        {/* Its Fortifications, tucked under its top edge: a banner with each one's name */}
        {!!forts.length && (
          <div className="sim-fortifications">
            {forts.map((f) => {
              // A Fortification's Action its base gains (Heavy Ion Cannon), used by clicking it
              const uses = side === me ? abilitiesOf(f.id) : []
              return (
                <span
                  key={f.id}
                  className={`sim-fortification${aspectClass(defOf(f.def).aspects)}${uses.length ? ' can-act' : ''}`}
                  title={uses.length ? uses.map((u) => u.label).join(' / ') : undefined}
                  onMouseEnter={lookAt(f)}
                  onMouseLeave={leave}
                  onClick={uses.length ? () => offer(f.id, uses, true) : undefined}
                >
                  {defOf(f.def).name}
                </span>
              )
            })}
          </div>
        )}
        <button
          type="button"
          className={`sim-landscape base${keyFocus === id ? ' kb' : ''}${aiIds.has(id) ? ' ai-pick' : ''}${target ? ' target' : ''}${asked && picked.includes(id) ? ' chosen' : ''}${!target && baseUses.length ? ' can-act' : ''}`}
          title={`${hp - side.base.damage} of ${hp} HP left`}
          onMouseEnter={look(image, true)}
          onMouseLeave={leave}
          onClick={() => (!asked && !mode && baseUses.length ? offer(id, baseUses, true) : clickBase(side === opp && !asked ? 'base' : id))}
        >
          <img src={img(image ?? '')} alt={defOf(side.base.def).name} />
          <span className="sim-base-hp">{hp - side.base.damage}</span>
          {!!side.base.damage && <span className="sim-damage big">{side.base.damage}</span>}
          {pendingDamage(id)}
        </button>
        {/* The Force token (SWU), on the base's other side: the Force is with them */}
        {side.force && (
          <div className="sim-force-token" title={`The Force is with ${side === me ? 'you' : side.name}`}>
            Force
          </div>
        )}
        {/* The Spice tokens, a pile beside the base: up to 5 shown, the count on the top one */}
        {!!spice && (
          <div
            className={`sim-spice-pile${spiceAsked ? ' harm' : spiceUse ? ' can-act' : ''}${side === me && keyFocus === 'spice' ? ' kb' : ''}${side === me && aiIds.has('spice') ? ' ai-pick' : ''}`}
            // In full: a url() in a custom property is read from the stylesheet's folder, which the
            // site's relative paths (./showcase/…) would miss
            style={{ '--spice-art': `url("${new URL(set.spiceArt ?? img(spiceImage ?? ''), document.baseURI).href}")` } as React.CSSProperties}
            title={spiceUse ? `Spice: ${spiceUse.label}` : `${spice} Spice token${spice > 1 ? 's' : ''}`}
            onMouseEnter={look(spiceImage)}
            onMouseLeave={leave}
            onClick={spiceYes ?? spiceUse?.run}
          >
            {Array.from({ length: pile }, (_, i) => (
              <span key={i} className="sim-spice-token" style={{ '--i': i, '--shift': `${SPICE_SHIFT[i]}vh` } as React.CSSProperties}>
                {i === pile - 1 && <b>{spice}</b>}
              </span>
            ))}
          </div>
        )}
      </div>
    )
  }

  // One side's half of an arena: each unit in its place, the front row by the centre line
  const half = (side: SideView, kind: Arena, who: 'opp' | 'me') => {
    const row = perRow[kind]
    const units = side.units.filter((u) => u.arena === kind)
    const key = (id: string) => `${who}|${kind}|${id}`
    // The places of units gone are free again
    const taken = new Set<number>()
    for (const u of units) {
      const at = places.current.get(key(u.id))
      if (at !== undefined && !taken.has(at)) taken.add(at)
      else places.current.delete(key(u.id))
    }
    for (const u of units) {
      if (places.current.has(key(u.id))) continue
      let at = 0
      while (taken.has(at)) at++
      places.current.set(key(u.id), at)
      taken.add(at)
    }
    const rows = Math.max(1, ...units.map((u) => Math.floor(places.current.get(key(u.id))! / row) + 1))
    // From the centre out: the middle place, then one to its left, one to its right…
    const middle = Math.floor(row / 2)
    const column = (i: number) => middle + (i % 2 ? -(i + 1) / 2 : i / 2) + 1
    return (
      <div className={`sim-half ${who}`} style={{ gridTemplateColumns: `repeat(${row}, minmax(var(--uw), auto))` }}>
        {units.map((u) => {
          const at = places.current.get(key(u.id))!
          const r = Math.floor(at / row)
          return (
            <div key={u.id} className="sim-place" style={{ gridColumn: column(at % row), gridRow: who === 'me' ? r + 1 : rows - r }}>
              {unitView(side, kind)(u)}
            </div>
          )
        })}
      </div>
    )
  }
  const arena = (kind: Arena) => (
    <section
      className={`sim-arena ${kind}`}
      ref={(el) => {
        if (el) arenas.current.set(kind, el)
      }}
    >
      <span className="sim-arena-name">{kind}</span>
      {half(topSide, kind, 'opp')}
      {half(bottom, kind, 'me')}
    </section>
  )

  const lastCard = (id: string | null, who: string) => (
    <div className="sim-last-card" title={`Last card ${who} played`}>
      {id ? (
        <img src={img(imageOf(id) ?? '')} alt={defOf(id).name} onMouseEnter={look(imageOf(id))} onMouseLeave={leave} />
      ) : (
        <div className="sim-empty">Last played</div>
      )}
    </div>
  )

  // What a card in your hand costs now, over its printed cost when that has changed: green when
  // less, red when more (aspects missing). A "play it now?" question shows the cost it offers.
  const priceBadge = (id: string, cost: number) => {
    const price = asked?.play?.card === id ? asked.play.cost : me.prices?.[id]
    if (price === undefined || price === cost) return null
    return (
      <span className={`sim-price ${price < cost ? 'less' : 'more'}`} title={`Costs ${price} now (printed ${cost})`}>
        {price}
      </span>
    )
  }

  // The cards a player revealed last, small, beside the last card they played, until they reveal others
  const revealedCards = (side: SideView, who: string) =>
    side.revealed && (
      <div className="sim-revealed" title={`Last revealed by ${who}, for ${defOf(side.revealed.by).name}`}>
        <span>Revealed</span>
        <div className={side.revealed.cards.length > 2 ? 'many' : undefined}>
          {side.revealed.cards.map((card, i) => (
            <img key={i} src={img(imageOf(card) ?? '')} alt={defOf(card).name} onMouseEnter={look(imageOf(card))} onMouseLeave={leave} />
          ))}
        </div>
      </div>
    )

  // The AI's deck analysis, made as the game starts: its cards by cost, and the resources it aims
  // for (its leader's cost, or its dearest card's)
  // (made once: the same game's turns share it)
  const plan = game && !online && !hotSeat ? deckPlan(game, THEM) : null
  const tallest = Math.max(1, ...(plan?.curve ?? []))
  const deckAnalysis = plan && (
    <section
      className="sim-plan"
      title={`${opp.name}'s deck: average cost ${plan.average.toFixed(1)}. Leader deploys at ${plan.leader}, dearest card ${plan.top}: it aims for ${plan.target} resources.`}
    >
      <h2>{opp.name}'s deck</h2>
      <div className="sim-curve">
        {plan.curve.map((count, cost) => (
          <div key={cost} className={cost === Math.min(plan.target, CURVE_TOP) ? 'target' : undefined}>
            <i>{count || ''}</i>
            <span style={{ height: `${(count / tallest) * 100}%` }} />
            <b>
              {cost}
              {cost === CURVE_TOP && '+'}
            </b>
          </div>
        ))}
      </div>
      <p>
        Average {plan.average.toFixed(1)} · aims for {plan.target} resources
      </p>
    </section>
  )

  // A log line: the player's name, where it starts with it, in their colour; each card named in
  // it shown when hovered
  const logLine = (text: string, player?: PlayerId) => {
    const name = player === undefined ? '' : view.players[player].name
    const named = !!name && text.startsWith(name)
    const rest = named ? text.slice(name.length) : text
    return (
      <>
        {named && <b className={player === BOTTOM ? 'me' : 'opp'}>{name}</b>}
        {rest.split(cardNames.pattern).map((part, i) => {
          const card = i % 2 ? cardNames.byName.get(part) : undefined
          if (!card) return part
          const image = imageOf(card)
          return (
            <span key={i} className="sim-log-card" onMouseEnter={look(image, defOf(card).type === 'leader' || defOf(card).type === 'base')} onMouseLeave={leave}>
              {part}
            </span>
          )
        })}
      </>
    )
  }

  // The pile opened: copies of a card stacked as one, with how many in its corner. A resource
  // stacks with those as ready as it, and as playable using Smuggle.
  type Stack = { key: string; def: string; id: string; count: number; used?: boolean; play?: () => void }
  const stack = (cards: { def: string; id: string; used?: boolean; play?: boolean }[]) => {
    const stacks: Stack[] = []
    for (const card of cards) {
      const key = `${card.def}|${!!card.used}|${!!card.play}|${printingOf(card.id) ?? ''}`
      const found = stacks.find((s) => s.key === key)
      if (found) found.count++
      else
        stacks.push({
          key,
          def: card.def,
          id: card.id,
          count: 1,
          used: card.used,
          play: card.play
            ? () => {
                setPileOpen(null)
                playCard(card.id)
              }
            : undefined,
        })
    }
    return stacks
  }
  const opened =
    pileOpen === 'resources'
      ? {
          title: `Your resources: ${me.resources.filter((r) => !r.exhausted).length} of ${me.resources.length} ready`,
          stacks: stack(
            me.resources.flatMap((r) =>
              r.card ? [{ ...r.card, used: r.exhausted, play: !mode && !asked && !pickCount && playsOf(r.card.id).length > 0 }] : [],
            ),
          ),
        }
      : pileOpen === 'purged-me' || pileOpen === 'purged-opp'
        ? {
            title: pileOpen === 'purged-me' ? 'Your purged cards (out of the game)' : `${opp.name}'s purged cards (out of the game)`,
            stacks: stack([...((pileOpen === 'purged-me' ? me : opp).purged ?? [])].reverse()),
          }
      : pileOpen
        ? {
            title: pileOpen === 'discard-me' ? 'Your discard pile' : `${opp.name}'s discard pile`,
            stacks: stack(
              [...(pileOpen === 'discard-me' ? me : opp).discard]
                .reverse()
                .map((c) => ({ ...c, play: pileOpen === 'discard-me' && !mode && !asked && !pickCount && playsOf(c.id).length > 0 })),
            ),
          }
        : { title: '', stacks: [] }

  // The card that asks, named first in its question, and the card it asks about (the top card
  // of a deck): hovered, they are shown
  const asker = asked?.source ? defOf(asked.source) : undefined
  const about = asked?.card ? defOf(asked.card) : undefined
  // A deployed leader asks as the unit it is (an On Attack, a When Defeated): its unit side, upright
  const unitSideOf = (card: CardDef) => card.type === 'leader' && [me, opp].some((p) => p.leader.def === card.id && p.leader.deployed)
  const sideImage = (card: CardDef) => imageOf(card.id, unitSideOf(card))
  const sideLandscape = (card: CardDef) => card.type === 'base' || (card.type === 'leader' && !unitSideOf(card))
  const named = (card: CardDef) => (
    <b className="sim-asker" onMouseEnter={look(sideImage(card), sideLandscape(card))} onMouseLeave={leave}>
      {card.name}
    </b>
  )
  const rest = asker && prompt.startsWith(asker.name) ? prompt.slice(asker.name.length) : prompt
  const at = about ? rest.indexOf(about.name) : -1
  const promptText = (
    <>
      {rest !== prompt && named(asker!)}
      {at < 0 ? (
        rest
      ) : (
        <>
          {rest.slice(0, at)}
          {named(about!)}
          {rest.slice(at + about!.name.length)}
        </>
      )}
    </>
  )

  // A disclose (Faith in Your Friends: Cunning x3, Heroism x2): the icons it asks for, each lit
  // green once a card picked shows it, red while still missing (the user, 2026-12-02)
  const discloseNeed = asked && /disclose ([A-Za-z, ]+?): choose cards/.exec(asked.text)?.[1].split(/,\s*/).filter(Boolean)
  const discloseMeter = discloseNeed?.length
    ? (() => {
        const shownIcons = picked.flatMap((id) => {
          const d = asked!.options.find((o) => o.id === id)?.def
          return d ? defOf(d).aspects : []
        })
        const left = [...shownIcons]
        const met = discloseNeed.map((a) => {
          const i = left.indexOf(a as (typeof left)[number])
          if (i < 0) return false
          left.splice(i, 1)
          return true
        })
        const done = met.every(Boolean)
        return (
          <div className={`sim-disclose ${done ? 'met' : 'short'}`} title={done ? 'Disclosed: every icon shown' : 'Pick cards from your hand until every icon is green'}>
            <span className="sim-disclose-label">{done ? 'Disclose reached' : 'Disclose'}</span>
            {discloseNeed.map((a, i) => (
              <img key={i} className={met[i] ? 'met' : 'short'} src={asset(`/icons/aspect/${a.toLowerCase()}.png`)} alt={a} />
            ))}
          </div>
        )
      })()
    : null

  // Hot Seat: the player asked, named before the question, in their side's colour
  const whose = hotSeat && mine && <b className={`sim-whose ${ME === BOTTOM ? 'me' : 'opp'}`}>{me.name}: </b>
  const result =
    view.winner === null
      ? ''
      : view.winner === 'draw'
        ? 'Draw'
        : watching || hotSeat
          ? `${view.players[view.winner].name} wins`
          : view.winner === ME
            ? 'Victory'
            : 'Defeat'

  return (
    <>
      <div className="sim-panel-toggles">
        {(['chat', 'log'] as const).map((which) => (
          <button key={which} type="button" className={`sim-panel-toggle ${which}`} aria-pressed={panel === which} onClick={() => setPanel(panel === which ? null : which)}>
            {which === 'chat' ? 'Chat' : 'Log'}
          </button>
        ))}
      </div>
      <div className="sim-turn-hint">Turn your phone sideways to play</div>
      <aside className={`sim-chat${panel === 'chat' ? ' open' : ''}`}>
        <h2>Chat</h2>
        <div className="sim-messages">
          {(online?.chat ?? chat).map((m, i) => (
            <p key={i} className={m.who}>
              <b>{m.name ?? (m.who === 'me' ? 'You' : opp.name)}:</b> {m.text}
            </p>
          ))}
        </div>
        {watching ? (
          <p className="sim-note">Watching: only the players can chat.</p>
        ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            if (!message.trim()) return
            say(message.trim())
            setMessage('')
          }}
        >
          <input value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Say something" />
          <div className="sim-quick">
            {['gg', 'gl hf', 'thinking…', 'nice play'].map((text) => (
              <button key={text} type="button" onClick={() => say(text)}>
                {text}
              </button>
            ))}
          </div>
        </form>
        )}
      </aside>

      <div className={`sim-board${hotSeat ? ' hot-seat' : ''}${turn}`}>
        {strip(topSide, 'opp')}
        <div className="sim-play">
          {arena('space')}
          <div className="sim-centre">
            {leaderCard(topSide)}
            {baseCard(topSide)}
            <div className={`sim-prompt${turn}`}>
              {prompt && !setup && (
                <span>
                  {whose}
                  {windowed ? 'Choose…' : promptText}
                  {!windowed && aiLine}
                  {regroupWarning && <em className="sim-warn">⚠ {regroupWarning}</em>}
                </span>
              )}
              {flagNotice && (
                <strong className="sim-notice" role="status">
                  ⚑ Flagged, saved with the game
                </strong>
              )}
              {skipNotice && (
                <strong className="sim-notice" role="status">
                  ⚠ {skipNotice}
                </strong>
              )}
            </div>
            {baseCard(bottom)}
            {leaderCard(bottom)}
          </div>
          {arena('ground')}
          {setup && (
            <div className={`sim-setup${turn}`}>
              <p>
                {whose}
                {prompt}
              </p>
              {aiLine}
              {mine && (
                <div className="sim-setup-buttons">
                  {buttons.map((b) => (
                    <button key={b.label} type="button" className={`sim-button ${b.kind ?? ''}${b.kb ? ' kb' : ''}${b.ai ? ' ai-pick' : ''}`} onClick={b.onClick}>
                      {b.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          <div className="sim-last">
            {lastCard(lastPlayed[TOP], topSide.name)}
            {revealedCards(topSide, topSide.name)}
            <div className={`sim-initiative-track ${view.initiative === BOTTOM ? 'me' : 'opp'}`}>
              {/* No one holds it until the first player is chosen */}
              <span hidden={view.phase === 'first'} className={`sim-initiative${view.initiativeTaken ? ' taken' : ''}`} title={view.initiativeTaken ? 'Claimed this round' : undefined}>
                Initiative
              </span>
            </div>
            {revealedCards(bottom, hotSeat ? bottom.name : 'you')}
            {lastCard(lastPlayed[BOTTOM], hotSeat ? bottom.name : 'you')}
          </div>
        </div>
        {strip(bottom, 'me')}
      </div>

      <aside className={`sim-log${panel === 'log' ? ' open' : ''}`}>
        <div className="sim-tools">
          <span>Round {view.round}</span>
          <button
            type="button"
            className="sim-sound"
            title={sound ? 'Turn the sound off' : 'Turn the sound on'}
            aria-label={sound ? 'Turn the sound off' : 'Turn the sound on'}
            aria-pressed={!sound}
            onClick={() => {
              soundOn = !sound
              try {
                localStorage.setItem(SOUND_KEY, soundOn ? 'on' : 'off')
              } catch {
                // For this visit only, then
              }
              setSound(soundOn)
            }}
          >
            <SoundIcon on={sound} />
          </button>
          <button
            type="button"
            className="sim-sound sim-keyboard"
            title={keyboard ? 'Keyboard play on: the white frame shows what Space does, the arrows move it. Click to turn it off' : 'Keyboard play off. Click to turn it on: Space and the arrow keys, with a white frame'}
            aria-label={keyboard ? 'Turn keyboard play off' : 'Turn keyboard play on'}
            aria-pressed={!keyboard}
            onClick={() => setKeyboard(!keyboard)}
          >
            ⌨
          </button>
          {hinting && (
            <button
              type="button"
              className="sim-sound sim-suggest"
              title={
                suggest
                  ? `AI suggestions on: the AI's move for ${hotSeat ? 'each player' : 'you'} framed gold, Space plays it. Click to turn them off`
                  : `AI suggestions off. Click to turn them on: the AI's move for ${hotSeat ? 'each player' : 'you'} framed gold${keyboard ? '' : ' (with keyboard play on)'}`
              }
              aria-label={suggest ? 'Turn AI suggestions off' : 'Turn AI suggestions on'}
              aria-pressed={!suggest}
              onClick={() => setSuggest(!suggest)}
            >
              AI
            </button>
          )}
          {props.onFlag && !online && (
            <button type="button" className="sim-flag-move" title="Flag this moment with a comment, for the AI's review" onClick={() => setFlagText('')}>
              ⚑ Flag
            </button>
          )}
          {!watching && (
            <button type="button" disabled={view.phase === 'over'} onClick={() => setAsking('concede')}>
              Concede
            </button>
          )}
          {/* Once the game is over there is nothing to lose by leaving */}
          <button type="button" onClick={() => (view.phase === 'over' || watching ? props.onNew() : setAsking('leave'))}>
            Leave
          </button>
        </div>
        {deckAnalysis}
        <h2>Log</h2>
        <ol ref={(list) => list?.scrollTo(0, list.scrollHeight)}>
          {view.log.map((entry, i) => (
            <li key={i} className={entry.player === undefined && /^Round /.test(entry.text) ? 'round' : undefined}>
              {logLine(entry.text, entry.player)}
            </li>
          ))}
        </ol>
      </aside>

      {pileOpen && (
        <div className="sim-choice sim-pile-window" ref={pileWindow}>
          <button type="button" className="sim-close" aria-label="Close" title="Close" onClick={() => setPileOpen(null)}>
            ×
          </button>
          <p>{opened.title}</p>
          <div className={`sim-choice-cards size-${pileSize(opened.stacks.length)}`}>
            {opened.stacks.map((stack) => (
              <button
                key={stack.key}
                type="button"
                className={[stack.play && 'playable', stack.used && 'used', foil(stack.id) && 'sim-foil'].filter(Boolean).join(' ') || undefined}
                title={stack.play ? (pileOpen === 'resources' ? 'Play it using Smuggle' : 'Play it from your discard pile') : stack.used ? 'Exhausted' : undefined}
                onMouseEnter={lookAt(stack)}
                onMouseLeave={leave}
                onClick={stack.play}
              >
                <img src={img(faceOf(stack) ?? '')} alt={defOf(stack.def).name} />
                {stack.count > 1 && (
                  <span className="sim-copies">
                    <span>{stack.count}</span>
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
      )}
      {menu && !asked && (
        // Moved like the other choices, and where they were last left
        <div
          className={`sim-choice movable${turn}`}
          style={{ transform: `translate(calc(-50% + ${choiceAt.x}px), calc(-50% + ${choiceAt.y}px))` }}
          onMouseDown={drag}
        >
          <p>{defOf(menu.card).name}: choose one</p>
          <div className="sim-choice-cards">
            <img
              className={menu.landscape ? 'landscape' : undefined}
              src={img(imageOf(menu.card) ?? '')}
              alt={defOf(menu.card).name}
              onMouseEnter={look(imageOf(menu.card), menu.landscape)}
              onMouseLeave={leave}
            />
          </div>
          <div className="sim-choice-buttons">
            <button type="button" className={`sim-button${keyFocus === 'menu:cancel' ? ' kb' : ''}`} onClick={() => setMenu(null)}>
              Cancel
            </button>
            {menu.options.map((o, i) => (
              <button key={o.label} type="button" className={`sim-button go${keyFocus === `menu:${i}` ? ' kb' : ''}`} onClick={o.run}>
                {o.label}
              </button>
            ))}
          </div>
        </div>
      )}
      {windowed && asked && choiceHidden === askedKey && (
        <button
          type="button"
          className="sim-button go sim-choice-reveal"
          style={{ transform: `translate(calc(-50% + ${choiceAt.x}px), calc(-50% + ${choiceAt.y}px))` }}
          onClick={() => setChoiceHidden(null)}
        >
          Reveal
        </button>
      )}
      {windowed && asked && choiceHidden !== askedKey && (
        <div
          className={`sim-choice movable${turn}`}
          style={{ transform: `translate(calc(-50% + ${choiceAt.x}px), calc(-50% + ${choiceAt.y}px))` }}
          onMouseDown={drag}
        >
          <p>
            {whose}
            {prompt}
          </p>
          {aiLine}
          {discloseMeter}
          {dividing && (
            <div className={`sim-divide-left${placed.length === dividing.min ? ' done' : ''}`}>
              {placed.length === dividing.min ? 'All placed: Done deals it' : `${dividing.min - placed.length} damage left to place`}
            </div>
          )}
          <div className="sim-choice-cards">
            {asked.card && (
              <img src={img(imageOf(asked.card) ?? '')} alt={defOf(asked.card).name} onMouseEnter={look(imageOf(asked.card))} onMouseLeave={leave} />
            )}
            {/* A pick on the board: the card that asks, and what to click */}
            {!apart && asker && (
              <img className={sideLandscape(asker) ? 'landscape' : undefined} src={img(sideImage(asker) ?? '')} alt={asker.name} onMouseEnter={look(sideImage(asker), sideLandscape(asker))} onMouseLeave={leave} />
            )}
            {shown.map((o) => {
              const image = o.def ? faceOf({ id: o.id, def: o.def }) : undefined
              return (
                <button
                  key={o.id}
                  type="button"
                  className={
                    [picked.includes(o.id) && 'picked', o.can && 'can-pick', o.can === false && 'cant-pick', foil(o.id) && 'sim-foil'].filter(Boolean).join(' ') ||
                    undefined
                  }
                  onMouseEnter={look(image, false, foil(o.id))}
                  onMouseLeave={leave}
                  onClick={() => o.can !== false && pickAnswer(o.id)}
                >
                  {image ? <img src={img(image)} alt={o.def ? defOf(o.def).name : ''} /> : <span>{o.label ?? o.id}</span>}
                </button>
              )
            })}
          </div>
          {dividing && <p className="sim-choice-hint">Click a unit or base for each point; right-click a red number to take one back.</p>}
          {!apart && asked.kind === 'pick' && (
            <p className="sim-choice-hint">
              {asked.max > 1 ? 'Click highlighted cards' : 'Click a highlighted card'}
              {asked.options.some((o) => boardIds.has(o.id)) ? ' on the board' : ' in your hand'}.
            </p>
          )}
          <div className="sim-choice-buttons">
            <button type="button" className="sim-button sim-choice-hide" onClick={() => setChoiceHidden(askedKey)}>
              Hide
            </button>
            {numberList}
            {typeInBox}
            {buttons.map((b, i) => (
              <button key={i} type="button" className={`sim-button ${b.kind ?? ''}${b.kb ? ' kb' : ''}${b.ai ? ' ai-pick' : ''}`} disabled={b.disabled} onClick={b.onClick}>
                {b.label}
              </button>
            ))}
          </div>
        </div>
      )}
      {hover && (
        <div
          className={`sim-preview ${hover.right ? 'right' : 'left'}${hover.landscape ? ' landscape' : ''}${hover.unit ? ' both' : ''}${hover.foil ? ' sim-foil' : ''}`}
        >
          <img src={img(hover.image)} alt="" />
          {hover.unit && <img src={img(hover.unit)} alt="" />}
        </div>
      )}
      {flagText !== null && (
        <Modal title="Flag this move" onClose={() => setFlagText(null)}>
          <p className="account-note">
            Round {view.round}, {me.name} to {view.phase === 'action' && !view.prompt ? 'act' : 'answer'}.
            {suggestion && suggestion.for === game && hinting && suggest ? ` The AI suggests: ${describe(suggestion.action)}.` : ''}
            {view.log.length ? ` Last: ${view.log[view.log.length - 1].text}.` : ''}
          </p>
          <textarea
            className="sim-flag-text"
            autoFocus
            rows={4}
            placeholder="What's wrong or interesting here?"
            value={flagText}
            onChange={(event) => setFlagText(event.target.value)}
          />
          <div className="leave-buttons">
            <button className="button" type="button" onClick={() => setFlagText(null)}>
              Cancel
            </button>
            <button
              className="button button-primary"
              type="button"
              disabled={!flagText.trim()}
              onClick={() => {
                const suggested = suggestion && suggestion.for === game && hinting && suggest ? { action: suggestion.action, text: describe(suggestion.action) } : undefined
                props.onFlag?.(ME, flagText.trim(), suggested)
                setFlagText(null)
                setFlagNotice(true)
              }}
            >
              Flag it
            </button>
          </div>
        </Modal>
      )}
      {asking && (
        <Modal title={asking === 'concede' ? 'Concede the game?' : 'Leave the game?'} onClose={() => setAsking(null)}>
          <p className="account-note">
            {asking === 'concede' || online
              ? `${opp.name} wins this game.`
              : 'The game ends here and can’t be picked up again.'}
          </p>
          <div className="leave-buttons">
            <button className="button" type="button" onClick={() => setAsking(null)}>
              Keep playing
            </button>
            <button
              className="button button-primary"
              type="button"
              onClick={() => {
                setAsking(null)
                if (asking === 'concede') act(ME, { type: 'concede' })
                else props.onNew()
              }}
            >
              {asking === 'concede' ? 'Concede' : 'Leave'}
            </button>
          </div>
        </Modal>
      )}
      {result && (
        <div className="sim-over">
          <div>
            <h2>{result}</h2>
            <p>{view.log[view.log.length - 1]?.text}</p>
            <div className="sim-over-actions">
              <button type="button" className="sim-button" onClick={props.onNew}>
                Back to the menu
              </button>
              {props.onAgain && (
                <button type="button" className="sim-button go" onClick={props.onAgain}>
                  Play again
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  )
}
