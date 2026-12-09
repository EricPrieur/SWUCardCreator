// The Star Wars: Unlimited sets, for filtering cards by set, block and format: what swudb.com
// doesn't give (the block a set is in, what kind of set it is), and Premier legality that doesn't
// wait for swudb (late for Icons 2027: its formatLegality still 0 once it was Premier legal, the
// user, 2026-12-03).
//
// Blocks, as printed on the cards: a letter in a box at the bottom (the Creator's card line
// mimics it). Spark of Rebellion, Shadows of the Galaxy and Twilight of the Republic have none;
// from Jump to Lightspeed on, a year of sets is block A, the next year's block B (Icons 2027 is
// block B). Premier is the two latest blocks; the cards of older ones are Eternal only (the
// user, 2026-12-03: Premier is A + B now; the next set, in February 2027, starts block C, and
// then Premier is B + C and the no-block and A cards are Eternal). Tokens, organized play and
// promo sets go with their set.

// swudb's set types, as its database files them (Core = 1, Token = 2, Promo = 3,
// Preconstructed = 4; not given by its API, so copied here: the user, 2026-12-03, from Francois,
// who works on swudb). Core and Preconstructed sets have cards of their own (the Set filter);
// Token and Promo sets hold other printings of them (the Promos filter).
export type SetKind = 'core' | 'token' | 'promo' | 'preconstructed'
export const SWUDB_SET_TYPE: Record<SetKind, number> = { core: 1, token: 2, promo: 3, preconstructed: 4 }
export type SwuSet = { name: string; kind: SetKind; block?: string }

export const SETS: Record<string, SwuSet> = {
  SOR: { name: 'Spark of Rebellion', kind: 'core' },
  SHD: { name: 'Shadows of the Galaxy', kind: 'core' },
  TWI: { name: 'Twilight of the Republic', kind: 'core' },
  JTL: { name: 'Jump to Lightspeed', kind: 'core', block: 'A' },
  LOF: { name: 'Legends of the Force', kind: 'core', block: 'A' },
  SEC: { name: 'Secrets of Power', kind: 'core', block: 'A' },
  LAW: { name: 'A Lawless Time', kind: 'core', block: 'B' },
  ASH: { name: 'Ashes of the Empire', kind: 'core', block: 'B' },
  HMW: { name: 'Homeworlds', kind: 'core', block: 'B' },
  IC27: { name: 'Icons 2027 Edition', kind: 'core', block: 'B' },
  // Block C, from February 2027 (released 2027-02-12): not Premier legal until then (the user,
  // 2026-12-04: imported early, its previewed cards)
  SKY: { name: 'Legacy of Skywalker', kind: 'core', block: 'C' },
  TSOR: { name: 'Spark of Rebellion Tokens', kind: 'token' },
  TSHD: { name: 'Shadows of the Galaxy Tokens', kind: 'token' },
  TTWI: { name: 'Twilight of the Republic Tokens', kind: 'token' },
  TJTL: { name: 'Jump to Lightspeed Tokens', kind: 'token', block: 'A' },
  TLOF: { name: 'Legends of the Force Tokens', kind: 'token', block: 'A' },
  TSEC: { name: 'Secrets of Power Tokens', kind: 'token', block: 'A' },
  TLAW: { name: 'A Lawless Time Tokens', kind: 'token', block: 'B' },
  TASH: { name: 'Ashes of the Empire Tokens', kind: 'token', block: 'B' },
  THMW: { name: 'Homeworlds Tokens', kind: 'token', block: 'B' },
  SOROP: { name: 'Spark of Rebellion Organized Play', kind: 'promo' },
  TWIOP: { name: 'Twilight of the Republic Organized Play', kind: 'promo' },
  JTLP: { name: 'Jump to Lightspeed Organized Play', kind: 'promo', block: 'A' },
  LOFP: { name: 'Legends of the Force Organized Play', kind: 'promo', block: 'A' },
  SECP: { name: 'Secrets of Power Organized Play', kind: 'promo', block: 'A' },
  LAWP: { name: 'A Lawless Time Organized Play', kind: 'promo', block: 'B' },
  ASHP: { name: 'Ashes of the Empire Organized Play', kind: 'promo', block: 'B' },
  HMWP: { name: 'Homeworlds Weekly Play', kind: 'promo', block: 'B' },
  // Block A (Watch This, confirmed by the user)
  // Preconstructed (swudb's 4): Intro Battle: Hoth is in block A, Twin Suns in none, so not Premier
  IBH: { name: 'Intro Battle: Hoth', kind: 'preconstructed', block: 'A' },
  TS26: { name: '2026 Twin Suns', kind: 'preconstructed' },
  // Other printings of cards, in no block (a card's legality is its own set's)
  SHDOP: { name: 'Shadows of the Galaxy Organized Play', kind: 'promo' },
  TWISH: { name: 'Twilight of the Republic Store Showdowns', kind: 'promo' },
  EE24: { name: 'Shadows of the Galaxy Event Promos', kind: 'promo' },
  P25: { name: '2025 Promos', kind: 'promo' },
  P26: { name: '2026 Promos', kind: 'promo' },
  J25: { name: '2025 Judge Promos', kind: 'promo' },
  J26: { name: '2026 Judge Promos', kind: 'promo' },
  G25: { name: 'Gift Box 2025', kind: 'promo' },
  G26: { name: 'Gift Box 2026', kind: 'promo' },
  C26: { name: '2026 Convention Exclusives', kind: 'promo' },
  GGTS: { name: 'Gamegenic Twin Suns Exclusives', kind: 'promo' },
}

// The blocks Premier allows: the two latest. When block C starts (February 2027), make this
// ['B', 'C'] and run tools/swu-sets-refresh.ts.
export const PREMIER_BLOCKS = ['A', 'B']

// swudb's formatLegality, saved as it gives it: a bit for each format, 1 Premier (on TWI,
// 2026-12-03: its cards reprinted since have 7, the others 6); 0 when it has none yet (it was
// late for Icons 2027). Premier here comes from the blocks, which don't wait for swudb.

// What a card saves about its set and formats. premier: its set's block, or one it was reprinted
// in, is a Premier block (Open Fire, TWI and IC27); formats: the formats it is legal in.
// legality: swudb's, as fetched (at: when); printings: its other sets' normal printings ("SOR-010")
export function setFields(set: string, p: { releaseDate?: string; formatLegality?: number; alternativePrintings?: { expansionAbbreviation: string; cardNumber: string; variantType: number; foil: boolean; language: number }[] }, at = new Date().toISOString().slice(0, 10)) {
  const s = SETS[set]
  const legality = p.formatLegality ?? 0
  const printings = [
    ...new Set(
      (p.alternativePrintings ?? [])
        .filter((a) => a.variantType === 1 && !a.foil && a.language === 0 && a.expansionAbbreviation !== set)
        .map((a) => `${a.expansionAbbreviation}-${a.cardNumber}`),
    ),
  ]
  const blocks = [set, ...printings.map((x) => x.split('-')[0])].map((code) => SETS[code]?.block).filter(Boolean)
  const premier = blocks.some((b) => PREMIER_BLOCKS.includes(b!))
  return {
    setName: s?.name ?? set,
    ...(s?.kind && { setKind: s.kind }),
    ...(s?.block && { block: s.block }),
    ...(p.releaseDate && { released: p.releaseDate }),
    premier,
    formats: premier ? ['Premier', 'Eternal'] : ['Eternal'],
    legality,
    legalityAt: at,
    ...(printings.length && { printings }),
  }
}
