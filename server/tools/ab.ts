// Two gauntlet runs on the same seeds, game by game: the usual AI (TAG A) against an AI_ON trial on
// one deck of each pairing (TAG B, run with AI_ON_SEAT=alt). Each game is played twice, the same
// seed, so a game the trial deck won in one run and lost in the other is the trial's doing, give or
// take the luck its other choices change: far fewer games tell a change apart than two win rates.
//
//   node tools/ab.ts <tag A> <tag B>
//
// Per deck on the trial AI and in all: its wins in each run, the games it turned (lost then won)
// and those it threw (won then lost), the change in win rate, and how sure it is (z: the turned
// less the thrown over the root of their sum; past 2, unlikely to be chance).
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const [tagA, tagB] = process.argv.slice(2)
if (!tagA || !tagB) throw new Error('node tools/ab.ts <tag A> <tag B>')
const records = fileURLToPath(new URL('../records/', import.meta.url))
type Result = { a: string; b: string; records: string }
type Summary = { decks: string[]; results: Result[] }
const read = (tag: string): Summary => JSON.parse(readFileSync(`${records}${tag}-gauntlet.json`, 'utf8'))
const A = read(tagA)
const B = read(tagB)
// The pairings in gauntlet.ts's order: the trial deck is the first of an even one, the second of an odd
const order: [string, string][] = []
for (let i = 0; i < B.decks.length; i++) for (let j = i + 1; j < B.decks.length; j++) order.push([B.decks[i], B.decks[j]])
const games = (file: string) => readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line))

type Tally = { games: number; winsA: number; winsB: number; turned: number; thrown: number }
const tally = new Map<string, Tally>()
const all: Tally = { games: 0, winsA: 0, winsB: 0, turned: 0, thrown: 0 }
for (const rb of B.results) {
  const ra = A.results.find((r) => r.a === rb.a && r.b === rb.b)
  if (!ra) continue
  const index = order.findIndex(([x, y]) => x === rb.a && y === rb.b)
  const trial = index % 2 ? rb.b : rb.a
  const ga = games(ra.records)
  const gb = games(rb.records)
  const t = tally.get(trial) ?? { games: 0, winsA: 0, winsB: 0, turned: 0, thrown: 0 }
  for (let i = 0; i < Math.min(ga.length, gb.length); i++) {
    if (ga[i].seed !== gb[i].seed) throw new Error(`${rb.a} vs ${rb.b}: game ${i + 1} seeds differ`)
    const won = (g: { decks: { name: string }[]; result?: { winner?: number } }) => g.result?.winner !== undefined && g.decks[g.result.winner]?.name === trial
    const a = won(ga[i])
    const b = won(gb[i])
    for (const x of [t, all]) {
      x.games++
      if (a) x.winsA++
      if (b) x.winsB++
      if (b && !a) x.turned++
      if (a && !b) x.thrown++
    }
  }
  tally.set(trial, t)
}
const pct = (n: number, d: number) => `${Math.round((100 * n) / d)}%`
const line = (name: string, t: Tally) => {
  const z = t.turned + t.thrown ? (t.turned - t.thrown) / Math.sqrt(t.turned + t.thrown) : 0
  const change = ((100 * (t.winsB - t.winsA)) / t.games).toFixed(1)
  return `| ${name} | ${t.games} | ${pct(t.winsA, t.games)} | ${pct(t.winsB, t.games)} | ${t.turned} | ${t.thrown} | ${Number(change) > 0 ? '+' : ''}${change} | ${z.toFixed(1)} |`
}
console.log(`${tagA} (usual AI) against ${tagB} (trial), game by game\n`)
console.log('| Deck on the trial AI | Games | Won before | Won with it | Turned | Thrown | Change (pts) | z |')
console.log('|---|---|---|---|---|---|---|---|')
for (const [name, t] of [...tally].sort((a, b) => b[1].turned - b[1].thrown - (a[1].turned - a[1].thrown))) console.log(line(name, t))
console.log(line('**All**', all))
