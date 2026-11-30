import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

const artDir = resolve(import.meta.dirname, 'public/art')

// The art folder is this computer's own and is not in git, so the site built on
// GitHub has none: there, card art is only what people upload in their browser.
// Newest first. A copied file keeps its old modified time but is created now,
// so whichever of the two is later counts as when it arrived.
function artFiles() {
  if (!existsSync(artDir)) return []
  const added = (file: string) => {
    const stat = statSync(resolve(artDir, file))
    return Math.max(stat.birthtimeMs, stat.mtimeMs)
  }
  return readdirSync(artDir)
    .filter((file) => /\.(png|jpe?g|webp|avif)$/i.test(file))
    .map((file) => ({ file, added: added(file) }))
    .sort((a, b) => b.added - a.added || a.file.localeCompare(b.file))
    .map(({ file }) => `/art/${file}`)
}

// Exposes the images in public/art as `virtual:art-list`, so the Card Creator
// can offer them without an upload. When the folder changes, the open page is
// sent the new list as an `art-list` event rather than reloaded, so a card
// being worked on is left alone.
function artList(): Plugin {
  const id = 'virtual:art-list'
  return {
    name: 'art-list',
    resolveId: (source) => (source === id ? '\0' + id : undefined),
    load(loaded) {
      if (loaded === '\0' + id) return `export default ${JSON.stringify(artFiles())}`
    },
    configureServer(server) {
      const refresh = (file: string) => {
        if (!resolve(file).startsWith(artDir)) return
        // A page loaded later must get the new list too
        const module = server.moduleGraph.getModuleById('\0' + id)
        if (module) server.moduleGraph.invalidateModule(module)
        server.ws.send({ type: 'custom', event: 'art-list', data: artFiles() })
      }
      server.watcher.on('add', refresh).on('unlink', refresh)
    },
  }
}

const showcaseDir = resolve(import.meta.dirname, 'public/showcase')

// For the Showroom's Export button, on this computer only: writes a set's card
// images, cards and list into public/showcase/<SET>, from where the site serves them
// once they are committed. The built site exports to a folder or a .zip instead.
//   PUT  /__publish/<SET>/<file>   a card image, a card's .json or art, or the set's showcase.json
//   POST /__publish/<SET>/finish   with the files to keep: drops the set's other files
//                                  and brings public/showcase/index.json up to date
function publishSets(): Plugin {
  const safe = (name: string) => name !== '' && !/[\\/]|\.\./.test(name)
  return {
    name: 'publish-sets',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__publish', (req, res) => {
        const [set, file] = (req.url ?? '').split('?')[0].split('/').filter(Boolean).map(decodeURIComponent)
        const fail = (status: number, message: string) => {
          res.statusCode = status
          res.end(message)
        }
        if (!set || !/^[A-Za-z0-9_-]+$/.test(set) || !file || !safe(file)) return fail(400, 'Bad set or file')
        const folder = resolve(showcaseDir, set)
        const chunks: Buffer[] = []
        req.on('data', (chunk: Buffer) => chunks.push(chunk))
        req.on('end', () => {
          const body = Buffer.concat(chunks)
          mkdirSync(folder, { recursive: true })
          if (req.method === 'PUT' && /\.(jpg|webp|json)$/i.test(file)) {
            writeFileSync(resolve(folder, file), body)
            return res.end('ok')
          }
          if (req.method === 'POST' && file === 'finish') {
            const keep = new Set<string>(JSON.parse(body.toString() || '[]'))
            for (const name of readdirSync(folder)) if (!keep.has(name)) rmSync(resolve(folder, name))
            // Every published set, for the site to list
            const sets = readdirSync(showcaseDir, { withFileTypes: true })
              .filter((entry) => entry.isDirectory() && existsSync(resolve(showcaseDir, entry.name, 'showcase.json')))
              .map((entry) => {
                const list = JSON.parse(readFileSync(resolve(showcaseDir, entry.name, 'showcase.json'), 'utf-8'))
                return { set: entry.name, title: list.title, cards: list.cards.length }
              })
            writeFileSync(resolve(showcaseDir, 'index.json'), JSON.stringify(sets, null, 2))
            return res.end('ok')
          }
          fail(405, 'Not allowed')
        })
      })
    },
  }
}

const featuredFile = resolve(import.meta.dirname, 'public/sim/featured-decks.json')
// The dev-only SWU tab's, beside its imported cards (not in git)
const swuFeaturedFile = resolve(import.meta.dirname, 'public/showcase/SWU/featured-decks.json')

// For the Deck Builder's Feature button, on this computer only: puts a deck in the Simulator's
// Featured Decks, public/sim/featured-decks.json, which the site serves once committed (so a
// deck is featured once, here, and reaches the site with the next push).
//   PUT    /__featured        a deck: { id, name, leader, base, cards, and its sideboard, tags and
//                              sideboard plans when it has them }, added or replacing its old copy
//   DELETE /__featured/<id>   the deck taken out
function featuredDecks(): Plugin {
  return {
    name: 'featured-decks',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__featured', (req, res) => {
        const fail = (status: number, message: string) => {
          res.statusCode = status
          res.end(message)
        }
        const chunks: Buffer[] = []
        req.on('data', (chunk: Buffer) => chunks.push(chunk))
        req.on('end', () => {
          type Count = { id: string; count: number }
          type Plan = { tag: string; out: Record<string, number>; in: Record<string, number> }
          type Featured = { id: string; name: string; leader: string; base: string; cards: Count[]; sideboard?: Count[]; tags?: string[]; sidePlans?: Plan[] }
          // ?pool=SWU: the SWU tab's own list, beside its imported cards
          const file = /[?&]pool=SWU\b/.test(req.url ?? '') ? swuFeaturedFile : featuredFile
          const list: Featured[] = existsSync(file) ? JSON.parse(readFileSync(file, 'utf-8')) : []
          const save = (next: Featured[]) => {
            writeFileSync(file, JSON.stringify(next, null, 2) + '\n')
            res.end('ok')
          }
          if (req.method === 'PUT') {
            let deck: Featured
            try {
              const body = JSON.parse(Buffer.concat(chunks).toString())
              deck = { id: String(body.id), name: String(body.name), leader: String(body.leader), base: String(body.base), cards: [] }
              const counts = (list: Count[]) => list.map((c) => ({ id: String(c.id), count: Number(c.count) }))
              const byId = (map: Record<string, number>) => Object.fromEntries(Object.entries(map ?? {}).map(([id, n]) => [String(id), Number(n)]))
              deck.cards = counts(body.cards)
              if (body.sideboard?.length) deck.sideboard = counts(body.sideboard)
              if (body.tags?.length) deck.tags = body.tags.map(String)
              if (body.sidePlans?.length) deck.sidePlans = body.sidePlans.map((p: Plan) => ({ tag: String(p.tag), out: byId(p.out), in: byId(p.in) }))
            } catch {
              return fail(400, 'Bad deck')
            }
            const at = list.findIndex((d) => d.id === deck.id)
            return save(at < 0 ? [...list, deck] : list.map((d, i) => (i === at ? deck : d)))
          }
          const id = decodeURIComponent((req.url ?? '').split('?')[0].replace(/^\//, ''))
          if (req.method === 'DELETE' && id) return save(list.filter((d) => d.id !== id))
          fail(405, 'Not allowed')
        })
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  // Relative, so the built site works from any folder: GitHub Pages serves it from /<repo>/
  base: './',
  plugins: [react(), artList(), publishSets(), featuredDecks()],
})
