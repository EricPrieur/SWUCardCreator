import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { cardDef } from './engine/cards.ts'

// The sets as the Simulator plays them, for the games the server runs (online games): DUNE's
// cards exported to public/showcase/DUNE, and the SWU tab's real cards in public/showcase/SWU. On
// this computer they are read there; on Railway, which has only the server, from the site, which
// has them as soon as they are pushed. Kept a while, then read again, so an export is played
// without a restart.
const SITE = (process.env.SET_URL ?? 'https://ericprieur.github.io/SWUCardCreator/showcase/DUNE/').replace(/\/?$/, '/').replace(/DUNE\/$/, '')
const localDir = (folder) => fileURLToPath(new URL(`../public/showcase/${folder}/`, import.meta.url))
const KEEP_FOR = 10 * 60 * 1000

const kept = new Map()
const loading = new Map()

async function readFile(folder, name) {
  const dir = localDir(folder)
  if (existsSync(dir + 'showcase.json')) return JSON.parse(readFileSync(dir + name, 'utf8'))
  const res = await fetch(`${SITE}${folder}/${encodeURIComponent(name)}`, { cache: 'no-cache' })
  if (!res.ok) throw new Error(`${folder}/${name}: ${res.status}`)
  return res.json()
}

// Each card's definition, a two-sided base's back as a card of its own (id#back), as in the
// Simulator
async function load(folder) {
  const list = (await readFile(folder, 'showcase.json')).cards
  const cards = await Promise.all(list.map((entry) => readFile(folder, `${entry.image}.json`).catch(() => null)))
  const defs = []
  for (const card of cards) {
    const def = card && cardDef(card)
    if (!def) continue
    defs.push(def)
    const back = def.type === 'base' && card.backFrameId && cardDef({ ...card, id: `${card.id}#back`, frameId: card.backFrameId })
    if (back) defs.push(back)
  }
  return defs
}

// The cards a game of a pool plays: DUNE's, the community's with DUNE's, or the SWU tab's real
// SWU cards (the user, 2026-12-05: online play for all three)
export const POOLS = ['DUNE', 'community', 'SWU']
export const poolOf = (value) => (value === 'community' || value === 'SWU' ? value : 'DUNE')
// A saved game's pool: the same
export const gamePoolOf = poolOf
// The Community pool has the real SWU cards too, and the SWU pool DUNE's and the community's (the
// user, 2026-12-09): each Simulator offers the others' cards as sets to tick
export async function poolDefs(pool) {
  if (pool !== 'community' && pool !== 'SWU') return setDefs()
  const { communityDefs } = await import('./community.js')
  if (pool === 'SWU') {
    const [swu, dune, community] = await Promise.all([folderDefs('SWU'), setDefs().catch(() => []), communityDefs().catch(() => [])])
    return [...swu, ...dune, ...community]
  }
  const [dune, swu, community] = await Promise.all([setDefs().catch(() => []), folderDefs('SWU').catch(() => []), communityDefs()])
  return [...dune, ...swu, ...community]
}

export const setDefs = () => folderDefs('DUNE')
function folderDefs(folder) {
  const now = kept.get(folder)
  if (now && Date.now() - now.at < KEEP_FOR) return Promise.resolve(now.defs)
  if (!loading.has(folder))
    loading.set(
      folder,
      load(folder)
        .then((defs) => {
          kept.set(folder, { defs, at: Date.now() })
          return defs
        })
        .finally(() => loading.delete(folder)),
    )
  // A read that fails keeps the cards read before, when there are some
  return loading.get(folder).catch((err) => {
    if (kept.has(folder)) return kept.get(folder).defs
    throw err
  })
}
