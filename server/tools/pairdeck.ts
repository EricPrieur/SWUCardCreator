// One deck's games in two runs on the same seed (a full gauntlet, and a VERSUS run of that deck),
// game by game: its wins in each, the games turned and thrown, per opponent.
//   node tools/pairdeck.ts <baseTag> <trialTag> "<deck name>"
import { readFileSync, existsSync } from 'node:fs'
const [baseTag, trialTag, deck] = process.argv.slice(2)
const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
// The full gauntlet's summary, or a VERSUS run's (gauntlet-<deck>.json)
const full = `records/${baseTag}-gauntlet.json`
const base = JSON.parse(readFileSync(existsSync(full) ? full : `records/${baseTag}-gauntlet-${slug(deck)}.json`, 'utf8'))
const rows: string[] = []
let tw = 0, bw = 0, turned = 0, thrown = 0, n = 0
for (const r of base.results) {
  if (r.a !== deck && r.b !== deck) continue
  const trialFile = r.records.replace(`${baseTag}-gauntlet-`, `${trialTag}-gauntlet-`)
  if (!existsSync(trialFile)) continue
  const read = (f: string) => readFileSync(f, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
  const A = read(r.records), B = read(trialFile)
  let a = 0, b = 0, t = 0, h = 0
  A.forEach((g: any, i: number) => {
    const me = g.decks.findIndex((d: any) => d.name === deck)
    const x = g.result?.winner === me, y = B[i]?.result?.winner === me
    a += +x; b += +y; t += +(!x && y); h += +(x && !y)
  })
  const opp = r.a === deck ? r.b : r.a
  rows.push(`${opp.padEnd(28)} ${String(a).padStart(2)} -> ${String(b).padStart(2)}   turned ${t}, thrown ${h}`)
  tw += b; bw += a; turned += t; thrown += h; n += A.length
}
console.log(rows.join('\n'))
const z = (turned - thrown) / Math.sqrt(turned + thrown || 1)
console.log(`\n${deck}: ${bw}/${n} (${Math.round(100 * bw / n)}%) with ${baseTag}, ${tw}/${n} (${Math.round(100 * tw / n)}%) with ${trialTag}; turned ${turned}, thrown ${thrown}, z ${z.toFixed(1)}`)
