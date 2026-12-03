// Brings every SWU card's set and format fields up to date (tools/swu-sets.ts): each card's
// printing fetched again from swudb.com (its cache in public/showcase/SWU/raw rewritten), then
// its set name, block, release, Premier legality and other printings saved in its card file and
// in showcase.json. Run it when a set rotates or swudb updates a set's legality.
//
//   node tools/swu-sets-refresh.ts            (all cards)
//   SET=IC27 node tools/swu-sets-refresh.ts   (one set's)
//   CACHED=1 node tools/swu-sets-refresh.ts   (from the cache, no fetching)
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { setFields } from './swu-sets.ts'

const dir = fileURLToPath(new URL('../../public/showcase/SWU/', import.meta.url))
const raw = `${dir}raw/`
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const FIELDS = ['setName', 'setKind', 'block', 'released', 'premier', 'formats', 'legality', 'legalityAt', 'printings']

async function fetchPrinting(set: string, number: string) {
  const file = `${raw}${set}-${number}.json`
  if (process.env.CACHED !== '1') {
    const response = await fetch('https://swudb.com/api/card/getPrintingInfo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expansionAbbreviation: set, cardNumber: number, isFoil: false, language: 'EN', stamp: null }),
    })
    if (!response.ok) throw new Error(`swudb: ${set} ${number}: ${response.status}`)
    writeFileSync(file, await response.text())
    await pause(250)
  }
  return JSON.parse(readFileSync(file, 'utf8'))
}

const showcaseFile = `${dir}showcase.json`
const showcase: { cards: Record<string, unknown>[] } = JSON.parse(readFileSync(showcaseFile, 'utf8'))
const changed: string[] = []
let count = 0
for (const f of readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'showcase.json' && !f.includes('featured'))) {
  const file = `${dir}${f}`
  const card = JSON.parse(readFileSync(file, 'utf8'))
  if (!card.setCode || !card.number || (process.env.SET && card.setCode !== process.env.SET)) continue
  let p
  try {
    p = await fetchPrinting(card.setCode, card.number)
  } catch (e) {
    console.log(`${f}: ${(e as Error).message}`)
    continue
  }
  const fields = setFields(card.setCode, p)
  const was = card.premier
  for (const k of FIELDS) delete card[k]
  Object.assign(card, fields)
  writeFileSync(file, JSON.stringify(card, null, 2))
  if (was !== undefined && was !== card.premier) changed.push(`${card.name}: Premier ${was} -> ${card.premier}`)
  const entry = showcase.cards.find((c) => c.id === card.id)
  if (entry) {
    for (const k of ['block', 'setName', 'released']) delete entry[k]
    Object.assign(entry, {
      setName: fields.setName,
      ...(fields.released && { released: fields.released }),
      ...(fields.block && { block: fields.block }),
      premier: fields.premier,
    })
  }
  count++
}
writeFileSync(showcaseFile, JSON.stringify(showcase, null, 2))
console.log(`${count} cards brought up to date`)
for (const line of changed) console.log(line)
