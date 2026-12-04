import { api, type Session } from './api'
import { summarize, type GameRecord } from '../server/engine/record.ts'
import type { GameState } from '../server/engine/types.ts'

// A Simulator game saved to the server as it is played, for the Admin panel's stats: once as it
// starts, again each new round, and as it ends (or is left). The saves go one after another;
// one that fails is let go, the next carrying the whole record anyway. Signed out, the game is
// saved without an account. A game resumed after a reload goes on with the save it had (`resume`);
// `onSaved` hears of a new one, to keep it with the game. `seen`: who may see it while it goes on,
// told the server as it starts: listed for anyone (public) and open to watch (spectators).
export type SavedGame = { id: number; key: string }
// pool: the cards it is played with, DUNE's or the community's
// pool SWU: the SWU tab's games against the AI (tools/stored-games.ts)
export type GameSeen = { public?: boolean; spectators?: boolean; pool?: 'DUNE' | 'community' | 'SWU' }
export function gameLog(
  session: Session | null,
  record: GameRecord,
  decks: [string, string],
  resume: SavedGame | null = null,
  onSaved?: (saved: SavedGame) => void,
  seen: GameSeen = {},
) {
  let saved = resume
  let round = -1
  let done = false
  let chain = Promise.resolve()
  const send = (state: GameState, left = false) => {
    const summary = summarize(record, state, { left, decks })
    chain = chain
      .then(async () => {
        const body = { record, summary }
        if (!saved) {
          saved = await api<SavedGame>('/api/games', { method: 'POST', body: { ...body, ...seen }, token: session?.token })
          onSaved?.(saved)
        } else await api(`/api/games/${saved.id}`, { method: 'PUT', body: { ...body, key: saved.key } })
      })
      .catch(() => undefined)
  }
  return {
    // The game as it is after each action
    moved(state: GameState) {
      if (done) return
      if (state.phase === 'over') {
        done = true
        send(state)
      } else if (state.round !== round) {
        round = state.round
        send(state)
      }
    },
    // A move flagged: saved at once, the flag with it
    flagged(state: GameState) {
      send(state)
    },
    // Moves taken back: a game over may go on again, its end saved anew
    undone() {
      done = false
    },
    // Left before it was over
    left(state: GameState) {
      if (done) return
      done = true
      send(state, true)
    },
  }
}
