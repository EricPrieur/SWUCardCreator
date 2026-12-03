// Every art of each SWU card (the user, 2026-12-03: one card, several arts): its printings in each
// set it was printed in, normal and Hyperspace, and its special versions (Showcase, promos), from
// swudb.com. Each art not already saved is saved as public/showcase/SWU/art/<SET>-<NUMBER>.webp
// (WebP 80, about 65 KB: the user chose it over JPG 90's 180 KB, 2026-12-03), a leader's or a
// base's other side as "<SET>-<NUMBER> back.webp". The card's own image (<name>.jpg, the art the
// import saved) stands for the printing it shows. The list goes in showcase.json, each card's
// `arts`, the newest first; the Showcase and the Deck Builder show the newest normal one unless a
// set is chosen or another art picked.
//
//   node tools/swu-arts.ts              (every card; printings and images already here are kept)
//   SET=IC27 node tools/swu-arts.ts     (the cards of one set)
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { SETS } from './swu-sets.ts'

const dir = fileURLToPath(new URL('../../public/showcase/SWU/', import.meta.url))
const raw = `${dir}raw/`
const artDir = `${dir}art/`
mkdirSync(artDir, { recursive: true })
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

type Alt = { expansionAbbreviation: string; expansionName: string; cardNumber: string; variantType: number; foil: boolean; language: number; releaseDate?: string }
type Printing = { frontImagePath?: string; backImagePath?: string; releaseDate?: string; expansionName?: string; alternativePrintings?: Alt[] }

// swudb's variantType: 1 normal, 2 Hyperspace, 3 Showcase (a leader's, foil only), 6 Prestige (a
// main set's, plain, foil and serial numbered, one art), 4 a stamped organized play or store
// promo, 5 another promo printing (judge, gift box, yearly promos)
const VARIANTS: Record<number, string> = { 1: 'Normal', 2: 'Hyperspace', 3: 'Showcase', 6: 'Prestige', 4: 'Promo', 5: 'Special' }
const ORDER = [1, 2, 3, 6, 4, 5]

async function printing(set: string, number: string, foil = false): Promise<Printing | null> {
  const file = `${raw}${set}-${number}.json`
  if (!existsSync(file)) {
    const response = await fetch('https://swudb.com/api/card/getPrintingInfo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expansionAbbreviation: set, cardNumber: number, isFoil: foil, language: 'EN', stamp: null }),
    })
    if (!response.ok) return null
    writeFileSync(file, await response.text())
    await pause(250)
  }
  return JSON.parse(readFileSync(file, 'utf8'))
}

// A swudb image as WebP 80, unless already saved; whether it is there
async function webp(path: string | undefined, to: string) {
  if (existsSync(to)) return true
  if (!path) return false
  const response = await fetch(`https://swudb.com/images${path.replace(/^~/, '')}`)
  if (!response.ok) {
    console.log(`  ${path}: ${response.status}`)
    return false
  }
  const png = `${to}.png`
  writeFileSync(png, Buffer.from(await response.arrayBuffer()))
  execFileSync('python', ['-I', '-c', 'import sys;from PIL import Image;Image.open(sys.argv[1]).convert("RGB").save(sys.argv[2],quality=80,method=6)', png, to])
  unlinkSync(png)
  await pause(150)
  return true
}

export type Art = { set: string; number: string; variant: string; setName: string; released?: string; image: string; back?: string }

const showcaseFile = `${dir}showcase.json`
const showcase: { cards: (Record<string, unknown> & { id: string; image: string; back?: string })[] } = JSON.parse(readFileSync(showcaseFile, 'utf8'))
let cards = 0
let saved = 0
for (const f of readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'showcase.json' && !f.includes('featured'))) {
  const card = JSON.parse(readFileSync(`${dir}${f}`, 'utf8'))
  if (!card.setCode || !card.number || (process.env.SET && card.setCode !== process.env.SET)) continue
  const entry = showcase.cards.find((c) => c.id === card.id)
  const own = await printing(card.setCode, card.number)
  if (!entry || !own) continue
  // Its English printings: the plain ones, and a foil one when its set has no plain one of that
  // kind (a leader's Showcase, foil only; a foil-only promo). A foil copy of a plain one is the
  // same art (Hyperspace foil, Prestige foil and serial numbered).
  const all0 = (own.alternativePrintings ?? []).filter((a) => a.language === 0 && VARIANTS[a.variantType])
  const plain = new Set(all0.filter((a) => !a.foil).map((a) => `${a.expansionAbbreviation}|${a.variantType}`))
  const english = all0.filter((a) => !a.foil || !plain.has(`${a.expansionAbbreviation}|${a.variantType}`))
  // One foil-only printing of a kind in a set is enough when several are the same art: kept all,
  // each its own number
  // The art the import saved: the first Hyperspace printing it lists, else its own
  const hyper = english.find((a) => a.variantType === 2 && !a.foil)
  const shown = hyper ? `${hyper.expansionAbbreviation}-${hyper.cardNumber}` : `${card.setCode}-${card.number}`
  const all = new Map<string, Alt>()
  all.set(`${card.setCode}-${card.number}`, { expansionAbbreviation: card.setCode, expansionName: own.expansionName ?? '', cardNumber: card.number, variantType: 1, foil: false, language: 0, releaseDate: own.releaseDate })
  for (const a of english) if (!all.has(`${a.expansionAbbreviation}-${a.cardNumber}`)) all.set(`${a.expansionAbbreviation}-${a.cardNumber}`, a)
  const arts: (Art & { order: number })[] = []
  for (const [key, a] of all) {
    const two = !!own.backImagePath
    let image: string
    let back: string | undefined
    if (key === shown) {
      image = `${entry.image}.jpg`
      back = entry.back ? `${entry.back}.jpg` : undefined
    } else {
      const p = await printing(a.expansionAbbreviation, a.cardNumber, a.foil)
      if (!p || !(await webp(p.frontImagePath, `${artDir}${key}.webp`))) continue
      image = `art/${key}.webp`
      if (two && (await webp(p.backImagePath, `${artDir}${key} back.webp`))) back = `art/${key} back.webp`
      saved++
    }
    arts.push({
      set: a.expansionAbbreviation,
      number: a.cardNumber,
      variant: VARIANTS[a.variantType],
      setName: SETS[a.expansionAbbreviation]?.name ?? a.expansionName,
      ...((a.releaseDate ?? own.releaseDate) && { released: (a.releaseDate ?? own.releaseDate)!.slice(0, 10) }),
      image,
      ...(back && { back }),
      order: ORDER.indexOf(a.variantType),
    })
  }
  // Its sets, the newest first, each Normal, Hyperspace, Showcase; then its promos, the newest first
  const special = (art: { variant: string }) => Number(art.variant === 'Promo' || art.variant === 'Special')
  // Showcase, then Prestige, after a set's Normal and Hyperspace (ORDER)
  arts.sort((x, y) => special(x) - special(y) || (y.released ?? '').localeCompare(x.released ?? '') || x.set.localeCompare(y.set) || x.order - y.order)
  entry.arts = arts.map(({ order: _, ...art }) => art)
  cards++
  if (cards % 25 === 0) {
    writeFileSync(showcaseFile, JSON.stringify(showcase, null, 2))
    console.log(`${cards} cards, ${saved} arts saved`)
  }
}
writeFileSync(showcaseFile, JSON.stringify(showcase, null, 2))
console.log(`${cards} cards, ${saved} arts saved`)
