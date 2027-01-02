import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Game, applyAction, createGame, handPrice, keywordsOf, legalActions, powerOf, hpOf } from './game.ts'
import { chooseAction, resourcePicks, type Weighed } from './ai.ts'
import { readText } from './cards.ts'
import { swuScripts } from './swu.ts'
import { scriptStatus } from './scripts.ts'
import { viewFor } from './view.ts'
import type { Action, CardDef, GameState, PlayerId, UnitState } from './types.ts'

// The real SWU cards scripted in swu.ts, built here from their scripts with the stats swudb gives
// them: the imported cards themselves (public/showcase/SWU) stay out of git
const card = (id: string, extra: Partial<CardDef>): CardDef => ({
  id,
  name: id,
  type: 'unit',
  cost: 0,
  power: 0,
  hp: 0,
  arena: 'ground',
  aspects: [],
  traits: [],
  unique: false,
  ...readText(extra.text),
  ...extra,
})
const swu = (id: string, extra: Partial<CardDef>) => {
  const script = swuScripts.find((s) => s.card === id)!
  return card(id, { name: script.name, subtitle: script.subtitle, ...readText(script.text), text: script.text, backText: script.backText, unique: true, ...extra })
}
const jedi = ['Force', 'Jedi', 'Republic']

const defs: CardDef[] = [
  card('leader', { type: 'leader', cost: 4, unit: { power: 3, hp: 6, arena: 'ground', keywords: {} } }),
  swu('swu-IC27-004', { type: 'leader', cost: 6, traits: jedi, unit: { power: 4, hp: 7, arena: 'ground', keywords: { restore: 2 } } }),
  card('plain', { type: 'base', hp: 30 }),
  card('kashyyyk', { type: 'base', hp: 30, traits: ['Kashyyyk'] }),
  card('big', { cost: 5, power: 5, hp: 5 }),
  card('small', { cost: 1, power: 1, hp: 4 }),
  card('cheap', { cost: 2, power: 2, hp: 2 }),
  card('forceUnit', { cost: 2, power: 2, hp: 3, traits: ['Force', 'Jedi'] }),
  card('xp', { name: 'Experience', type: 'upgrade', token: true, power: 1, hp: 1, arena: undefined }),
  card('shield', { name: 'Shield', type: 'upgrade', token: true, power: 0, hp: 0, arena: undefined }),
  card('swu-THMW-T03', { name: 'Beast', token: true, power: 3, hp: 3, traits: ['Creature'] }),
  card('commandHeroism', { type: 'event', cost: 1, arena: undefined, aspects: ['Command', 'Heroism'] }),
  card('command', { type: 'event', cost: 1, arena: undefined, aspects: ['Command'] }),
  swu('swu-LAW-039', { cost: 3, power: 2, hp: 1, traits: ['Underworld', 'Bounty Hunter'] }),
  swu('swu-LOF-100', { cost: 7, power: 7, hp: 7, traits: jedi }),
  swu('swu-IC27-079', { cost: 5, power: 5, hp: 5, traits: jedi }),
  swu('swu-IC27-039', { cost: 5, power: 4, hp: 5, traits: jedi }),
  swu('swu-SEC-051', { cost: 9, power: 8, hp: 8, traits: ['Mandalorian'] }),
  swu('swu-HMW-038', { type: 'upgrade', cost: 3, power: 2, hp: 2, arena: undefined, unique: false, traits: ['Innate'] }),
  swu('swu-HMW-035', { cost: 6, power: 4, hp: 7, traits: ['Clone'] }),
  swu('swu-SEC-098', { cost: 4, power: 4, hp: 5, traits: ['Naboo', 'Republic', 'Trooper'] }),
  swu('swu-IC27-081', { cost: 6, power: 5, hp: 5, traits: jedi }),
  swu('swu-ASH-056', { cost: 2, power: 2, hp: 4, traits: ['Jedi', 'Droid'] }),
  swu('swu-IC27-044', { type: 'event', cost: 3, arena: undefined, unique: false, aspects: [], traits: ['Trick'] }),
  swu('swu-HMW-151', { type: 'event', cost: 5, arena: undefined, unique: false, traits: ['Disaster'] }),
  swu('swu-LOF-096', { cost: 3, power: 3, hp: 5, traits: jedi }),
  swu('swu-SEC-094', { cost: 2, power: 2, hp: 4, traits: ['Separatist', 'Official'] }),
  // Legacy of Skywalker (SKY)
  swu('swu-SKY-014', { type: 'leader', cost: 7, traits: ['Force', 'Jedi', 'Resistance'], unit: { power: 5, hp: 8, arena: 'ground', keywords: {} } }),
  swu('swu-SKY-165', { cost: 7, power: 4, hp: 8, traits: jedi }),
  swu('swu-SKY-167', { type: 'upgrade', cost: 4, power: 2, hp: 2, arena: undefined, unique: true, traits: ['Item', 'Weapon', 'Lightsaber'] }),
  swu('swu-SKY-206', { cost: 2, power: 3, hp: 3, traits: jedi }),
  swu('swu-SKY-210', { cost: 3, power: 3, hp: 4, traits: ['Force', 'Jedi', 'New Republic', 'Spectre'] }),
  swu('swu-SKY-212', { cost: 3, power: 1, hp: 3, traits: ['Force', 'Jedi'] }),
  swu('swu-IC27-042', { cost: 8, power: 6, hp: 7, traits: ['Force', 'Jedi', 'Republic'] }),
  swu('swu-SKY-215', { cost: 5, power: 3, hp: 3, traits: ['Force'] }),
  swu('swu-SKY-097', { cost: 3, power: 3, hp: 4, traits: ['First Order'] }),
  swu('swu-SKY-194', { cost: 2, power: 2, hp: 4, traits: ['Separatist', 'Official'] }),
  swu('swu-SKY-257', { cost: 4, power: 4, hp: 3, traits: ['Force'] }),
  card('separatist', { cost: 3, power: 3, hp: 3, traits: ['Separatist'] }),
  swu('swu-SKY-115', { cost: 5, power: 4, hp: 6, traits: ['Resistance'] }),
  swu('swu-SKY-162', { cost: 5, power: 3, hp: 6, traits: jedi }),
  swu('swu-SKY-195', { cost: 3, power: 4, hp: 3, traits: ['Imperial', 'Official'] }),
  swu('swu-SKY-219', { type: 'upgrade', cost: 2, power: 2, hp: 1, arena: undefined, traits: ['Item', 'Weapon', 'Lightsaber'], upgrade: { power: 2, hp: 1 } }),
  card('vehicle', { cost: 2, power: 2, hp: 2, traits: ['Vehicle'] }),
  swu('swu-SKY-003', { type: 'leader', cost: 6, traits: ['Force', 'First Order', 'Official'], unit: { power: 3, hp: 7, arena: 'ground', keywords: {} } }),
  swu('swu-SKY-044', { cost: 2, power: 3, hp: 2, unique: false, traits: ['Imperial', 'Night', 'Undead', 'Trooper'] }),
  swu('swu-SKY-046', { cost: 4, power: 3, hp: 5, traits: ['First Order', 'Sith'] }),
  swu('swu-SKY-049', { cost: 5, power: 4, hp: 7, unique: false, traits: ['First Order', 'Vehicle', 'Walker'] }),
  swu('swu-SKY-053', { type: 'upgrade', cost: 2, power: 0, hp: 3, arena: undefined, traits: ['Item', 'Weapon', 'Lightsaber'] }),
  swu('swu-SKY-058', { cost: 2, power: 2, hp: 3, traits: ['Force'] }),
  swu('swu-SKY-139', { type: 'event', cost: 3, arena: undefined, unique: false, traits: ['Tactic'] }),
  swu('swu-SKY-250', { type: 'upgrade', cost: 1, power: 0, hp: 2, arena: undefined, traits: ['Item', 'Armor'] }),
  card('trooper', { cost: 2, power: 2, hp: 2, traits: ['Trooper'] }),
  // Premier's Jedi, batch 1
  swu('swu-LOF-004', { type: 'leader', cost: 6, aspects: ['Vigilance', 'Heroism'], traits: ['Force', 'Jedi', 'Rebel', 'Spectre'], unit: { power: 3, hp: 6, arena: 'ground', keywords: { shielded: true } } }),
  swu('swu-LOF-007', { type: 'leader', cost: 9, traits: jedi, unit: { power: 4, hp: 10, arena: 'ground', keywords: {} } }),
  swu('swu-LOF-011', { type: 'leader', cost: 5, traits: jedi, unit: { power: 1, hp: 6, arena: 'ground', keywords: { saboteur: true } } }),
  swu('swu-LOF-013', { type: 'leader', cost: 6, traits: jedi, unit: { power: 4, hp: 7, arena: 'ground', keywords: {} } }),
  swu('swu-LOF-016', { type: 'leader', cost: 6, traits: jedi, unit: { power: 4, hp: 7, arena: 'ground', keywords: {} } }),
  swu('swu-LOF-018', { type: 'leader', cost: 5, aspects: ['Heroism'], traits: jedi, unit: { power: 4, hp: 6, arena: 'ground', keywords: {} } }),
  swu('swu-LOF-038', { cost: 7, power: 2, hp: 9, traits: jedi }),
  swu('swu-LOF-046', { cost: 3, power: 3, hp: 5, traits: ['Force', 'Jedi', 'Rebel', 'Spectre'] }),
  swu('swu-LOF-048', { cost: 4, power: 4, hp: 4, unique: false, traits: ['Force', 'Jedi'] }),
  swu('swu-LOF-049', { cost: 5, power: 4, hp: 8, unique: false, traits: ['Force', 'Jedi'] }),
  card('spectre', { cost: 2, power: 2, hp: 3, traits: ['Spectre'] }),
  // Premier's Jedi, batch 2
  swu('swu-LOF-050', { cost: 6, power: 6, hp: 8, traits: jedi }),
  swu('swu-LOF-051', { type: 'upgrade', cost: 1, power: 1, hp: 1, arena: undefined, unique: false, traits: ['Jedi', 'Item'], attach: { only: ['Force'] } }),
  swu('swu-LOF-052', { type: 'upgrade', cost: 1, power: 0, hp: 0, arena: undefined, unique: false, traits: ['Jedi', 'Learned'], attach: { only: ['Force'] } }),
  swu('swu-LOF-060', { cost: 2, power: 1, hp: 3, arena: 'space', unique: false, traits: ['Jedi', 'Republic', 'Vehicle', 'Fighter'] }),
  swu('swu-LOF-094', { cost: 2, power: 1, hp: 4, unique: false, traits: ['Force', 'Jedi'] }),
  swu('swu-LOF-097', { cost: 4, power: 5, hp: 4, traits: jedi }),
  swu('swu-LOF-099', { cost: 5, power: 3, hp: 5, arena: 'space', unique: false, traits: ['Jedi', 'Republic', 'Vehicle', 'Capital Ship'] }),
  swu('swu-LOF-101', { cost: 8, power: 5, hp: 9, traits: jedi }),
  swu('swu-LOF-117', { cost: 5, power: 4, hp: 4, traits: jedi }),
  swu('swu-LOF-146', { cost: 4, power: 4, hp: 4, traits: jedi }),
  card('clone2', { cost: 2, power: 2, hp: 2, traits: ['Clone', 'Trooper'] }),
  card('forceOnly', { cost: 2, power: 2, hp: 3, traits: ['Force'] }),
  // Premier's Jedi, batch 3
  swu('swu-LOF-149', { cost: 6, power: 6, hp: 6, traits: jedi, keywords: { overwhelm: true } }),
  swu('swu-LOF-150', { cost: 8, power: 5, hp: 6, traits: jedi }),
  swu('swu-LOF-159', { cost: 3, power: 3, hp: 3, unique: false, traits: ['Force', 'Jedi'], keywords: { hidden: true } }),
  swu('swu-LOF-163', { cost: 4, power: 4, hp: 5, traits: jedi }),
  swu('swu-LOF-167', { cost: 5, power: 4, hp: 6, traits: jedi }),
  swu('swu-LOF-196', { cost: 4, power: 5, hp: 4, unique: false, traits: ['Force', 'Jedi'] }),
  swu('swu-LOF-197', { cost: 5, power: 3, hp: 6, arena: 'space', traits: ['Jedi', 'Republic', 'Vehicle', 'Fighter'] }),
  swu('swu-LOF-211', { cost: 4, power: 5, hp: 4, traits: ['Force', 'Jedi'], keywords: { hidden: true } }),
  swu('swu-LOF-244', { cost: 2, power: 1, hp: 3, arena: 'space', unique: false, traits: ['Jedi', 'Vehicle', 'Fighter'] }),
  swu('swu-LOF-248', { cost: 3, power: 3, hp: 4, traits: jedi }),
  card('saber', { type: 'upgrade', cost: 3, power: 2, hp: 0, arena: undefined, traits: ['Item', 'Weapon', 'Lightsaber'] }),
  card('pinger', { cost: 2, power: 1, hp: 1 }),
  // Premier's Jedi, batch 4
  swu('swu-SEC-096', { cost: 3, power: 2, hp: 5, aspects: ['Command', 'Heroism'], traits: jedi }),
  swu('swu-SEC-119', { cost: 6, power: 5, hp: 5, arena: 'space', traits: ['Jedi', 'Vehicle', 'Transport'] }),
  swu('swu-SEC-201', { cost: 3, power: 3, hp: 4, traits: jedi, keywords: { hidden: true } }),
  swu('swu-SEC-205', { cost: 4, power: 4, hp: 5, traits: jedi }),
  swu('swu-P26-134', { type: 'leader', cost: 5, traits: jedi, unit: { power: 4, hp: 5, arena: 'ground', keywords: { sentinel: true } } }),
  swu('swu-P26-204', { cost: 5, power: 4, hp: 4, traits: jedi }),
  swu('swu-LAW-036', { cost: 7, power: 7, hp: 7, traits: jedi, keywords: { sentinel: true } }),
  swu('swu-LAW-080', { cost: 7, power: 9, hp: 7, traits: ['Force', 'Jedi', 'Rebel'] }),
  swu('swu-LAW-237', { cost: 4, power: 3, hp: 5, traits: jedi, keywords: { sentinel: true } }),
  swu('swu-ASH-005', { type: 'leader', cost: 7, traits: ['Force', 'Jedi', 'Rebel'], unit: { power: 6, hp: 7, arena: 'ground', keywords: {} } }),
  card('padme', { name: 'Padmé Amidala', cost: 2, power: 1, hp: 3 }),
  card('swu-TTWI-T02', { name: 'Clone Trooper', token: true, cost: 0, power: 2, hp: 2, traits: ['Republic', 'Clone', 'Trooper'] }),
  card('foeEvent', { type: 'event', cost: 1, arena: undefined, aspects: ['Aggression', 'Villainy'] }),
  // Premier's Jedi, batch 5
  swu('swu-ASH-006', { type: 'leader', cost: 5, traits: ['Jedi', 'Mandalorian', 'Spectre'], unit: { power: 3, hp: 5, arena: 'ground', keywords: {} } }),
  swu('swu-ASH-009', { type: 'leader', cost: 6, traits: ['Force', 'Jedi'], unit: { power: 5, hp: 6, arena: 'ground', keywords: {} } }),
  swu('swu-ASH-209', { cost: 6, power: 6, hp: 6, traits: ['Force', 'Jedi', 'Spectre'] }),
  swu('swu-ASH-255', { cost: 5, power: 6, hp: 4, traits: ['Force', 'Jedi'], keywords: { hidden: true, saboteur: true } }),
  swu('swu-HMW-036', { cost: 4, power: 4, hp: 5, traits: ['Force', 'Jedi', 'Wookiee'], keywords: { restore: 2 } }),
  swu('swu-HMW-074', { cost: 2, power: 2, hp: 4, traits: ['Force', 'Jedi'] }),
  swu('swu-HMW-256', { cost: 2, power: 2, hp: 2, arena: 'space', unique: false, traits: ['Jedi', 'Republic', 'Vehicle', 'Fighter'] }),
  swu('swu-HMW-261', { cost: 5, power: 5, hp: 5, traits: ['Force', 'Fringe', 'Jedi'] }),
  swu('swu-SKY-067', { cost: 8, power: 6, hp: 7, traits: ['Force', 'Jedi', 'Rebel'], keywords: { restore: 5 } }),
  swu('swu-SKY-035', { cost: 2, power: 2, hp: 4, traits: ['Force'], aspects: ['Command', 'Aggression', 'Heroism'] }),
  swu('swu-SKY-154', { cost: 6, power: 7, hp: 5, traits: jedi, keywords: { overwhelm: true } }),
  swu('swu-SKY-203', { type: 'event', cost: 1, unique: false, traits: ['Innate'] }),
  swu('swu-SKY-151', { type: 'event', cost: 2, unique: false, traits: ['Learned'] }),
  swu('swu-SKY-055', { type: 'event', cost: 3, unique: false, traits: ['Learned'] }),
  swu('swu-SKY-105', { type: 'event', cost: 6, unique: false, traits: ['Disaster'] }),
  card('sky-eight', { cost: 8, power: 8, hp: 8, aspects: ['Vigilance', 'Heroism'] }),
  card('sky-nine', { cost: 9, power: 9, hp: 9 }),
  // Legacy of Skywalker, more previews
  swu('swu-SKY-098', { cost: 4, power: 4, hp: 5, traits: ['First Order', 'Official'] }),
  swu('swu-SKY-149', { cost: 6, power: 4, hp: 8, traits: ['Force', 'Sith', 'Imperial'] }),
  card('foLeader', { type: 'leader', cost: 5, traits: ['First Order'], unit: { power: 3, hp: 5, arena: 'ground', keywords: {} } }),
  card('anakinCard', { name: 'Anakin Skywalker', cost: 3, power: 3, hp: 3 }),
  swu('swu-JTL-235', { type: 'event', cost: 5, power: 0, hp: 0, arena: undefined, unique: false, traits: ['Trick'] }),
  swu('swu-SEC-103', { cost: 7, power: 5, hp: 8, traits: ['Rebel', 'Official'], keywords: { restore: 3 } }),
  card('walker', { cost: 5, power: 5, hp: 5, traits: ['Vehicle', 'Walker'] }),
  card('villainEvent', { type: 'event', cost: 2, arena: undefined, aspects: ['Aggression', 'Villainy'] }),
  card('upgrade2', { name: 'Upgrade Two', type: 'upgrade', cost: 3, power: 1, hp: 1, arena: undefined }),
  card('sky-wall', { cost: 4, power: 1, hp: 8 }),
  swu('swu-ASH-109', { cost: 4, power: 2, hp: 6, arena: 'space', traits: ['Jedi', 'Vehicle', 'Transport'] }),
  swu('swu-LAW-133', { type: 'event', cost: 6, arena: undefined, unique: false, traits: ['Innate'] }),
  swu('swu-LAW-041', { type: 'event', cost: 5, arena: undefined, unique: false, traits: ['Innate'] }),
  swu('swu-JTL-096', { cost: 3, power: 3, hp: 3, arena: 'space', traits: ['Rebel', 'Vehicle', 'Fighter'] }),
  // Kenobi Yellow Force
  swu('swu-LOF-008', { type: 'leader', cost: 5, traits: jedi, unit: { power: 3, hp: 6, arena: 'ground', keywords: {} } }),
  swu('swu-LOF-029', { type: 'base', hp: 28, arena: undefined, unique: false, traits: ['Ilum'] }),
  swu('swu-ASH-114', { type: 'upgrade', cost: 2, power: 2, hp: 2, arena: undefined, traits: ['Item', 'Weapon', 'Lightsaber'] }),
  swu('swu-ASH-222', { cost: 4, power: 4, hp: 4, arena: 'space', unique: false, traits: ['Vehicle', 'Fighter'] }),
  swu('swu-SEC-233', { type: 'event', cost: 3, arena: undefined, unique: false }),
  swu('swu-LOF-111', { cost: 3, power: 3, hp: 4, traits: ['Underworld'] }),
  swu('swu-HMW-048', { cost: 6, power: 5, hp: 5, traits: jedi }),
  swu('swu-LOF-193', { cost: 2, power: 2, hp: 3, unique: false, traits: ['Force', 'Jedi'] }),
  swu('swu-SEC-101', { cost: 5, power: 5, hp: 3, traits: ['Naboo', 'Official'] }),
  card('spy', { name: 'Spy', token: true, power: 0, hp: 2, traits: ['Official'], text: '[Raid 2]' }),
  swu('swu-LAW-067', { cost: 2, power: 2, hp: 2, traits: ['Rebel'] }),
  swu('swu-HMW-124', { cost: 7, power: 7, hp: 7, traits: jedi }),
  swu('swu-HMW-210', { cost: 2, power: 2, hp: 2, traits: ['Force', 'Jedi'] }),
  card('swu-HMW-235', { name: 'Gaderffii Stick', type: 'upgrade', cost: 1, power: 2, hp: 1, arena: undefined, traits: ['Item', 'Weapon'], text: 'Attach to a non-[{Vehicle}] unit with 3 or less power.' }),
  swu('swu-LOF-195', { cost: 3, power: 3, hp: 4, traits: jedi }),
  swu('swu-HMW-208', { cost: 1, power: 1, hp: 3, traits: ['Force', 'Rebel'] }),
  swu('swu-LAW-168', { type: 'event', cost: 4, arena: undefined, unique: false }),
  swu('swu-LOF-227', { type: 'event', cost: 4, arena: undefined, unique: false }),
  swu('swu-ASH-253', { cost: 3, power: 2, hp: 4, arena: 'space', unique: false, traits: ['Vehicle', 'Fighter'] }),
  card('fighter', { cost: 2, power: 2, hp: 3, arena: 'space', traits: ['Vehicle', 'Fighter'] }),
  // Wicket Green
  swu('swu-HMW-014', { type: 'leader', cost: 4, traits: ['Ewok'], aspects: ['Aggression', 'Heroism'], unit: { power: 2, hp: 5, arena: 'ground', keywords: {} } }),
  card('endor', { type: 'base', hp: 30, traits: ['Endor'] }),
  swu('swu-JTL-153', { cost: 6, power: 5, hp: 7, arena: 'space', unique: false, traits: ['Rebel', 'Vehicle', 'Capital Ship'] }),
  swu('swu-JTL-250', { cost: 3, power: 3, hp: 3, arena: 'space', traits: ['Rebel', 'Vehicle', 'Fighter'] }),
  swu('swu-HMW-126', { type: 'upgrade', cost: 2, arena: undefined, unique: false, traits: ['Fortification'] }),
  swu('swu-SEC-163', { cost: 2, power: 3, hp: 1, unique: false, traits: ['Fringe', 'Official'] }),
  swu('swu-HMW-130', { cost: 1, power: 2, hp: 1, traits: ['Imperial', 'Clone'] }),
  swu('swu-ASH-153', { cost: 2, power: 2, hp: 2, unique: false, traits: ['Droid'] }),
  swu('swu-HMW-118', { cost: 4, power: 5, hp: 4, unique: false, traits: ['Wookiee'] }),
  swu('swu-SEC-104', { type: 'upgrade', cost: 3, power: 2, hp: 2, arena: undefined, unique: false, traits: ['Innate'] }),
  swu('swu-ASH-034', { cost: 1, power: 3, hp: 3, traits: ['Ewok'] }),
  swu('swu-HMW-193', { type: 'event', cost: 2, arena: undefined, unique: false, traits: ['Disaster'] }),
  swu('swu-HMW-177', { cost: 2, power: 3, hp: 2, unique: false, traits: ['Ewok'] }),
  swu('swu-ASH-168', { cost: 2, power: 2, hp: 3, traits: ['Fringe'] }),
  swu('swu-JTL-151', { cost: 3, power: 3, hp: 4, arena: 'space', traits: ['Rebel', 'Vehicle', 'Fighter'] }),
  swu('swu-HMW-045', { cost: 2, power: 1, hp: 5, traits: ['Ewok'] }),
  swu('swu-SEC-148', { cost: 2, power: 3, hp: 2, traits: ['Rebel'] }),
  swu('swu-HMW-115', { cost: 1, power: 2, hp: 3, traits: ['Rebel', 'Official'] }),
  swu('swu-ASH-163', { type: 'event', cost: 2, arena: undefined, unique: false, traits: ['Gambit'] }),
  card('aggressionHeroism', { type: 'event', cost: 1, arena: undefined, aspects: ['Aggression', 'Heroism'] }),
  card('wall', { cost: 6, power: 1, hp: 9 }),
  // Veiled Icons Greef
  swu('swu-ASH-017', { type: 'leader', cost: 6, traits: ['Underworld', 'Official'], unit: { power: 4, hp: 7, arena: 'ground', keywords: {} } }),
  card('advantage', { name: 'Advantage', type: 'upgrade', token: true, power: 1, hp: 0, arena: undefined }),
  swu('swu-LAW-219', { cost: 3, power: 3, hp: 2, traits: ['Vehicle', 'Speeder'] }),
  swu('swu-ASH-208', { cost: 5, power: 4, hp: 5, traits: ['Mandalorian', 'Rebel'] }),
  swu('swu-LAW-224', { cost: 8, power: 9, hp: 7, arena: 'space', traits: ['Rebel', 'Vehicle', 'Capital Ship'] }),
  swu('swu-ASH-206', { cost: 4, power: 3, hp: 5, traits: ['Force', 'Jedi'] }),
  swu('swu-JTL-203', {
    cost: 5,
    power: 4,
    hp: 5,
    traits: ['Rebel', 'Pilot'],
    piloting: 2,
    upgrade: { power: 2, hp: 3 },
    pilotText: swuScripts.find((s) => s.card === 'swu-JTL-203')!.pilotText,
  }),
  swu('swu-IC27-168', { type: 'event', cost: 4, arena: undefined, unique: false }),
  card('healer', { cost: 4, power: 3, hp: 9, text: '[Restore 2]' }),
  card('brute', { cost: 4, power: 5, hp: 9 }),
  card('vigilant', { cost: 2, power: 1, hp: 3, aspects: ['Vigilance'] }),
  card('aggressive', { cost: 2, power: 1, hp: 3, aspects: ['Aggression'] }),
  // Luke Rebels
  swu('swu-IC27-006', { type: 'leader', cost: 6, traits: ['Force', 'Jedi', 'Rebel'], unit: { power: 4, hp: 6, arena: 'ground', keywords: { overwhelm: true } } }),
  swu('swu-HMW-173', { type: 'event', cost: 4, arena: undefined, unique: false, traits: ['Rebel', 'Plan'] }),
  swu('swu-IC27-117', { cost: 3, power: 4, hp: 3, traits: ['Rebel', "Twi'lek", 'Spectre'] }),
  swu('swu-IC27-160', { cost: 5, power: 3, hp: 5, arena: 'space', traits: ['Rebel', 'Vehicle', 'Capital Ship'] }),
  swu('swu-TWI-153', { type: 'event', cost: 3, arena: undefined, unique: false, traits: ['Tactic'] }),
  card('rebel', { cost: 1, power: 2, hp: 2, traits: ['Rebel'] }),
  // Single cards
  swu('swu-ASH-159', { cost: 5, power: 5, hp: 6, arena: 'space', unique: false, traits: ['Rebel', 'Vehicle', 'Transport'] }),
  swu('swu-IC27-166', { type: 'event', cost: 4, arena: undefined, unique: false, traits: ['Innate'] }),
  swu('swu-HMW-238', { type: 'event', cost: 2, arena: undefined, unique: false, traits: ['Tactic'] }),
  card('huge', { cost: 7, power: 7, hp: 7 }),
  swu('swu-ASH-013', { type: 'leader', cost: 5, traits: ['Force', 'Jedi', 'Rebel', 'Spectre'], unit: { power: 3, hp: 6, arena: 'ground', keywords: { saboteur: true } } }),
  swu('swu-JTL-164', { cost: 4, power: 5, hp: 4, traits: ['Rebel', "Twi'lek"] }),
  swu('swu-JTL-249', { cost: 3, power: 3, hp: 4, arena: 'space', traits: ['Rebel', 'Vehicle', 'Transport'] }),
  swu('swu-LOF-151', { type: 'upgrade', cost: 2, power: 3, hp: 2, arena: undefined, unique: false, traits: ['Item', 'Weapon', 'Lightsaber'] }),
  card('jediFighter', { cost: 3, power: 2, hp: 3, arena: 'space', traits: ['Jedi', 'Vehicle'] }),
  swu('swu-SEC-252', { cost: 3, power: 3, hp: 4, traits: ['Rebel'] }),
  swu('swu-LAW-068', { cost: 3, power: 2, hp: 5, arena: 'space', traits: ['Rebel', 'Vehicle', 'Transport'] }),
  swu('swu-HMW-211', { cost: 3, power: 3, hp: 5, traits: ['Clone'] }),
  card('ship', { cost: 3, power: 3, hp: 6, arena: 'space' }),
  swu('swu-SEC-172', { cost: 6, power: 5, hp: 5, traits: ['Rebel'], keywords: { plot: true } }),
  swu('swu-LOF-142', { cost: 2, power: 2, hp: 4, traits: ['Force', 'Jedi', 'Republic'] }),
  swu('swu-SEC-198', { cost: 2, power: 2, hp: 4, traits: ['Republic', 'Official'] }),
  swu('swu-JTL-147', { cost: 2, power: 2, hp: 3, arena: 'space', traits: ['Resistance', 'Vehicle', 'Fighter'] }),
  swu('swu-ASH-203', { cost: 2, power: 1, hp: 3, arena: 'space', traits: ['Mandalorian', 'Vehicle', 'Fighter'] }),
  swu('swu-IC27-115', { cost: 2, power: 2, hp: 4, traits: ['Resistance'] }),
  swu('swu-ASH-040', { cost: 2, power: 3, hp: 3, traits: ['Resistance'] }),
  swu('swu-SEC-164', { cost: 2, power: 3, hp: 3, unique: false, traits: ['Mandalorian'], aspects: ['Aggression'] }),
  card('resistance', { cost: 1, power: 1, hp: 1, traits: ['Resistance'] }),
  card('guard', { cost: 2, power: 1, hp: 5, text: '[Sentinel]' }),
  card('enemyEvent', { type: 'event', cost: 0, arena: undefined }),
  card('wingman', { cost: 3, power: 2, hp: 2, traits: ['Pilot'], piloting: 1, upgrade: { power: 1, hp: 1 } }),
  card('credit', { name: 'Credit', type: 'token', token: true, power: undefined, hp: undefined, arena: undefined }),
  // Lando7
  swu('swu-LAW-018', { type: 'leader', cost: 6, traits: ['Underworld'], unit: { power: 4, hp: 7, arena: 'ground', keywords: {} } }),
  swu('swu-IC27-043', { cost: 9, power: 8, hp: 9, arena: 'space', traits: ['Resistance', 'Vehicle', 'Capital Ship'] }),
  swu('swu-IC27-035', { cost: 3, power: 3, hp: 4, traits: jedi }),
  swu('swu-SEC-046', { cost: 4, power: 3, hp: 5, traits: ['Imperial'] }),
  swu('swu-HMW-218', { type: 'event', cost: 5, arena: undefined, unique: false, traits: ['Learned', 'Tactic'] }),
  // Kylo10
  swu('swu-IC27-003', { type: 'leader', cost: 5, aspects: ['Command', 'Villainy'], traits: ['Force', 'First Order', 'Official'], unit: { power: 5, hp: 3, arena: 'ground', keywords: {} } }),
  swu('swu-LAW-022', { type: 'base', hp: 27, aspects: ['Command'], traits: ['Aldhani'], unique: false }),
  card('vigilant', { cost: 3, power: 3, hp: 3, aspects: ['Vigilance'] }),
  card('heroic', { cost: 3, power: 3, hp: 3, aspects: ['Heroism'] }),
  swu('swu-SEC-082', { cost: 3, power: 2, hp: 2, traits: ['Republic', 'Official'], aspects: ['Command', 'Villainy'], unique: true, keywords: { plot: true } }),
  swu('swu-IC27-063', { cost: 4, power: 4, hp: 4, arena: 'space', traits: ['First Order', 'Vehicle', 'Fighter'] }),
  swu('swu-HMW-108', { cost: 4, power: 5, hp: 5, traits: ['Imperial', 'Trooper'] }),
  card('rebelGiver', { cost: 3, power: 2, hp: 5, traits: ['Rebel'] }),
  swu('swu-HMW-114', { type: 'event', cost: 2, arena: undefined, unique: false, traits: ['Tactic'] }),
  card('trampler', { cost: 4, power: 6, hp: 6, text: '[Overwhelm]', keywords: { overwhelm: true } }),
  swu('swu-LOF-091', { type: 'upgrade', cost: 5, power: 2, hp: 2, arena: undefined, unique: false, traits: ['Innate'] }),
  // Kylo10 blue reforge
  swu('swu-ASH-090', { type: 'event', cost: 2, arena: undefined, unique: false, traits: ['Supply'] }),
  swu('swu-LOF-062', { cost: 3, power: 2, hp: 2, traits: ['Mandalorian', 'Trooper'] }),
  swu('swu-LOF-070', { cost: 6, power: 5, hp: 7, traits: jedi }),
  swu('swu-LOF-231', { cost: 4, power: 4, hp: 3, traits: ['Force', 'Separatist', 'Sith'], aspects: ['Villainy'], unique: true }),
  card('wall24', { cost: 3, power: 2, hp: 4 }),
  card('four', { cost: 4, power: 4, hp: 4 }),
  card('cunningfill', { cost: 9, power: 1, hp: 1, aspects: ['Cunning'] }),
  card('guard4', { cost: 4, power: 2, hp: 6, keywords: { sentinel: true } }),
  card('three2', { cost: 2, power: 3, hp: 2 }),
  swu('swu-SEC-110', { cost: 2, power: 1, hp: 3, unique: false, traits: ['Droid'], aspects: ['Command'] }),
  swu('swu-LAW-086', { cost: 5, power: 1, hp: 7, traits: ['Force', 'Sith'], keywords: { ambush: true, grit: true } }),
  swu('swu-ASH-053', { cost: 8, power: 6, hp: 6, traits: ['Mandalorian', 'Official'] }),
  // Thrawn4 HMW: When Defeated, used again
  swu('swu-JTL-002', { type: 'leader', cost: 6, traits: ['Imperial', 'Official'], unit: { power: 4, hp: 7, arena: 'ground', keywords: {} } }),
  swu('swu-LOF-213', { cost: 5, power: 3, hp: 3, arena: 'space', traits: ['Republic', 'Vehicle', 'Transport'] }),
  swu('swu-JTL-039', { cost: 6, power: 5, hp: 6, arena: 'space', traits: ['Imperial', 'Vehicle', 'Capital Ship'] }),
  swu('swu-JTL-041', { cost: 11, power: 12, hp: 12, arena: 'space', traits: ['Imperial', 'Vehicle', 'Capital Ship'] }),
  swu('swu-JTL-033', { cost: 2, power: 2, hp: 3, arena: 'space', unique: false, traits: ['Imperial', 'Vehicle', 'Fighter'] }),
  swu('swu-SEC-078', { type: 'event', cost: 7, arena: undefined, unique: false, traits: ['Disaster'] }),
  card('tie', { name: 'TIE Fighter', token: true, power: 1, hp: 1, arena: 'space', traits: ['Vehicle', 'Fighter'] }),
  card('swu-TASH-T01', { name: 'Mandalorian', token: true, power: 2, hp: 2, traits: ['Mandalorian'] }),
  swu('swu-JTL-181', { type: 'event', cost: 6, arena: undefined, aspects: ['Aggression'] }),
  swu('swu-JTL-143', { cost: 8, power: 9, hp: 6, arena: 'space', unique: true, traits: ['Imperial', 'Vehicle', 'Capital Ship'], aspects: [] }),
  swu('swu-SEC-209', { cost: 8, power: 6, hp: 8, unique: true, traits: ['Mandalorian', 'Bounty Hunter'], aspects: ['Cunning', 'Heroism'] }),
  card('bond3', { type: 'upgrade', cost: 3, power: 2, hp: 2, arena: undefined }),
  swu('swu-SEC-052', { type: 'upgrade', cost: 2, power: 2, hp: 2, arena: undefined, aspects: ['Vigilance', 'Heroism'] }),
  card('villainy', { type: 'event', cost: 1, arena: undefined, aspects: ['Villainy'] }),
  swu('swu-LAW-006', { type: 'leader', cost: 6, aspects: [], unit: { power: 4, hp: 7, arena: 'ground', keywords: {} } }),
  swu('swu-LAW-045', { cost: 5, power: 3, hp: 6, aspects: [] }),
  swu('swu-LAW-105', { cost: 3, power: 3, hp: 3, aspects: [] }),
  swu('swu-HMW-073', { cost: 2, power: 1, hp: 3, aspects: [] }),
  swu('swu-IC27-113', { cost: 2, power: 2, hp: 2, aspects: ['Aggression', 'Heroism'] }),
  swu('swu-SEC-069', { type: 'upgrade', cost: 1, power: 1, hp: 1, arena: undefined, unique: false, aspects: [] }),
  swu('swu-LAW-191', { cost: 3, power: 3, hp: 3, aspects: [] }),
  card('tie', { name: 'TIE Fighter', token: true, power: 1, hp: 1, arena: 'space', traits: ['Imperial', 'Vehicle', 'Fighter'] }),
  card('xwing', { cost: 2, power: 2, hp: 3, arena: 'space', traits: ['Rebel', 'Vehicle', 'Fighter'] }),
  card('redFive', { cost: 3, power: 3, hp: 4, arena: 'space', traits: ['Rebel', 'Vehicle', 'Fighter'], text: '[On Attack:] You may deal 2 damage to a damaged unit.' }),
  swu('swu-JTL-006', {
    type: 'leader',
    cost: 6,
    traits: ['Force', 'Imperial', 'Sith', 'Pilot'],
    pilotText: swuScripts.find((s) => s.card === 'swu-JTL-006')!.pilotText,
    makesLeader: true,
    aspects: [],
    unit: { power: 5, hp: 6, arena: 'ground', keywords: {}, pilot: { power: 5, hp: 5 } },
  }),
  swu('swu-JTL-012', {
    type: 'leader',
    cost: 6,
    traits: ['Force', 'Rebel', 'Pilot'],
    pilotText: swuScripts.find((s) => s.card === 'swu-JTL-012')!.pilotText,
    makesLeader: true,
    aspects: [],
    unit: { power: 5, hp: 6, arena: 'ground', keywords: {}, pilot: { power: 4, hp: 5 } },
  }),
  swu('swu-JTL-085', { cost: 3, power: 2, hp: 4, arena: 'space', traits: ['Imperial', 'Vehicle', 'Fighter'], aspects: [] }),
  swu('swu-JTL-115', { cost: 4, power: 2, hp: 2, arena: 'space', unique: false, traits: ['Republic', 'Vehicle', 'Fighter'], aspects: [] }),
  swu('swu-IC27-172', { cost: 3, power: 2, hp: 5, arena: 'space', traits: ['Vehicle', 'Transport'], aspects: [] }),
  swu('swu-JTL-149', { cost: 2, power: 1, hp: 3, arena: 'space', unique: false, traits: ['Rebel', 'Vehicle', 'Fighter'], aspects: [] }),
  swu('swu-ASH-110', { cost: 5, power: 6, hp: 6, traits: ['Rebel', 'Official'], aspects: [] }),
  swu('swu-JTL-174', { type: 'event', cost: 1, power: undefined, hp: undefined, arena: undefined, unique: false, aspects: [] }),
  swu('swu-HMW-253', { type: 'event', cost: 2, power: undefined, hp: undefined, arena: undefined, unique: false, aspects: [] }),
  swu('swu-JTL-221', { cost: 3, power: 4, hp: 5, arena: 'space', unique: false, traits: ['Underworld', 'Vehicle', 'Transport'], aspects: [] }),
  swu('swu-ASH-179', { cost: 8, power: 8, hp: 9, aspects: [] }),
  swu('swu-HMW-044', { cost: 3, power: 5, hp: 3, aspects: [] }),
  swu('swu-IC27-077', { cost: 4, power: 3, hp: 6, aspects: [] }),
  swu('swu-LOF-128', { type: 'event', cost: 4, power: undefined, hp: undefined, arena: undefined, unique: false, aspects: [] }),
  card('heroUnit', { cost: 2, power: 3, hp: 3, aspects: ['Heroism'] }),
  card('commandUnit', { cost: 2, power: 1, hp: 1, aspects: ['Command'] }),
  swu('swu-IC27-124', { cost: 9, power: 7, hp: 7, unique: true, traits: ['Rebel', 'Droid'], aspects: [] }),
  swu('swu-JTL-043', { type: 'event', cost: 5, power: undefined, hp: undefined, arena: undefined, unique: false, aspects: [] }),
  swu('swu-JTL-144', { type: 'event', cost: 3, power: undefined, hp: undefined, arena: undefined, unique: false, aspects: [] }),
  card('naboo', { type: 'base', hp: 30, traits: ['Naboo'] }),
  card('tatooine', { type: 'base', hp: 30, traits: ['Tatooine'] }),
  card('zero', { cost: 3, power: 0, hp: 3 }),
  swu('swu-HMW-081', { type: 'upgrade', cost: 2, power: 0, hp: 0, arena: undefined, unique: false, traits: ['Fortification'], aspects: [] }),
  swu('swu-ASH-207', { cost: 5, power: 3, hp: 5, arena: 'space', unique: false, traits: ['Creature'], aspects: [] }),
  swu('swu-HMW-094', { cost: 8, power: 5, hp: 9, unique: false, traits: ['Creature'], aspects: [] }),
  swu('swu-ASH-043', { cost: 2, power: 2, hp: 3, arena: 'space', traits: ['Rebel', 'Vehicle', 'Fighter'], aspects: [] }),
  swu('swu-HMW-056', { cost: 3, power: 4, hp: 4, traits: ['Force', 'Fringe', 'Jedi'], aspects: [] }),
  swu('swu-HMW-234', { cost: 8, power: 6, hp: 9, unique: false, traits: ['Creature'], aspects: [] }),
  swu('swu-LAW-221', { cost: 3, power: 4, hp: 4, traits: ['Underworld'], aspects: [] }),
  swu('swu-IC27-151', { cost: 1, power: 1, hp: 3, traits: ['Droid'], aspects: [] }),
  swu('swu-SEC-211', { type: 'event', cost: 2, arena: undefined, unique: false, traits: ['Gambit'], aspects: [] }),
  card('cunhero', { cost: 5, power: 4, hp: 4, aspects: ['Cunning', 'Heroism'] }),
  card('cunning3', { cost: 3, power: 3, hp: 3, aspects: ['Cunning'] }),
  card('cunone', { cost: 1, power: 1, hp: 3, aspects: [] }),
  card('three', { cost: 3, power: 2, hp: 3 }),
  card('redbase', { type: 'base', hp: 30, aspects: ['Aggression'] }),
  card('trader', { cost: 4, power: 3, hp: 3 }),
  card('fourplus', { cost: 4, power: 6, hp: 6 }),
  card('ambush7', { cost: 7, power: 7, hp: 5, keywords: { ambush: true } }),
  card('ploy2', { type: 'event', cost: 9, aspects: ['Cunning', 'Cunning'] }),
  card('hanlike', { cost: 9, power: 1, hp: 1, aspects: ['Cunning', 'Heroism'] }),
  card('red5like', { cost: 9, power: 1, hp: 1, aspects: ['Aggression', 'Heroism'] }),
  card('tough', { cost: 6, power: 2, hp: 12 }),
  swu('swu-SEC-016', { type: 'leader', cost: 6, traits: ['Naboo', 'Republic', 'Official'], aspects: [], unit: { power: 3, hp: 8, arena: 'ground', keywords: {} } }),
  swu('swu-HMW-172', { type: 'upgrade', cost: 3, arena: undefined, unique: false, traits: ['Fortification'], aspects: [], keywords: { fortify: true } }),
  swu('swu-LAW-206', { type: 'event', cost: 1, arena: undefined, unique: false, traits: ['Gambit'], aspects: [] }),
  swu('swu-LOF-148', { cost: 5, power: 5, hp: 5, traits: ['Force', 'Jedi', 'Resistance'], aspects: [] }),
  swu('swu-LAW-229', { cost: 2, power: 1, hp: 4, traits: ['Underworld'], aspects: [] }),
  swu('swu-IC27-167', { cost: 3, power: 4, hp: 4, traits: ['Official'], aspects: [] }),
  swu('swu-ASH-077', { cost: 3, power: 2, hp: 5, traits: ['New Republic', 'Official'], aspects: [] }),
  swu('swu-IBH-052', { type: 'event', cost: 6, power: undefined, hp: undefined, arena: undefined, unique: false, traits: ['Gambit'], aspects: [] }),
  swu('swu-ASH-236', { type: 'event', cost: 3, power: undefined, hp: undefined, arena: undefined, unique: false, traits: ['Gambit'], aspects: [] }),
  swu('swu-LAW-132', { type: 'event', cost: 4, power: undefined, hp: undefined, arena: undefined, unique: false, traits: ['Tactic'], aspects: [] }),
  swu('swu-HMW-046', { cost: 4, power: 4, hp: 4, unique: true, traits: ['Underworld', 'Wookiee'], aspects: [] }),
  swu('swu-HMW-011', { type: 'leader', cost: 6, aspects: [], unit: { power: 4, hp: 5, arena: 'ground', keywords: { hidden: true } } }),
  swu('swu-LOF-130', { cost: 2, power: 2, hp: 2, traits: ['Droid'], aspects: [] }),
  swu('swu-LAW-053', { cost: 3, power: 3, hp: 3, traits: ['Underworld', 'Bounty Hunter'], aspects: [] }),
  swu('swu-IC27-109', { cost: 8, power: 6, hp: 8, traits: ['First Order'], aspects: [] }),
  card('weakness', { name: 'Weakness', type: 'upgrade', token: true, power: -1, hp: -1, arena: undefined, traits: ['Condition'] }),
  swu('swu-HMW-003', { type: 'leader', cost: 6, aspects: [], unit: { power: 3, hp: 6, arena: 'ground', keywords: {} } }),
  swu('swu-HMW-042', { cost: 8, power: 8, hp: 7, traits: ['Force', 'Jedi', 'Republic'], aspects: [] }),
  swu('swu-ASH-030', { cost: 3, power: 2, hp: 6, traits: ['Force', 'Inquisitor'], aspects: [] }),
  swu('swu-HMW-062', { cost: 3, power: 1, hp: 4, traits: ['Separatist'], aspects: [] }),
  swu('swu-ASH-049', { cost: 5, power: 6, hp: 6, traits: ['Force'], aspects: [] }),
  swu('swu-IC27-026', { cost: 7, power: 5, hp: 8, traits: ['Force', 'Separatist', 'Sith'], aspects: [] }),
  swu('swu-LAW-044', { type: 'event', cost: 8, power: undefined, hp: undefined, arena: undefined, unique: false, aspects: [] }),
  swu('swu-IC27-142', { cost: 3, power: 5, hp: 3, traits: ['Underworld', 'Bounty Hunter'], aspects: [] }),
  swu('swu-IC27-147', { cost: 6, power: 5, hp: 7, traits: ['Force', 'Separatist', 'Sith'], aspects: [] }),
  swu('swu-IC27-076', { cost: 4, power: 4, hp: 4, traits: ['Republic', 'Clone', 'Trooper'], aspects: [] }),
  swu('swu-IC27-038', { cost: 5, power: 3, hp: 7, traits: ['Resistance', 'Official'], aspects: [] }),
  swu('swu-IC27-078', { cost: 5, power: 7, hp: 4, traits: jedi, aspects: [] }),
  card('vader', { name: 'Darth Vader', cost: 5, power: 5, hp: 5, aspects: ['Villainy', 'Villainy'] }),
  swu('swu-IC27-060', { cost: 3, power: 0, hp: 8, traits: ['Underworld', 'Hutt'], aspects: [] }),
  swu('swu-IC27-019', { cost: 4, power: 3, hp: 5, arena: 'space', traits: ['Separatist', 'Vehicle', 'Fighter'], aspects: [] }),
  swu('swu-IC27-149', { cost: 10, power: 9, hp: 9, arena: 'space', traits: ['Separatist', 'Vehicle', 'Capital Ship'], aspects: [] }),
  swu('swu-IC27-045', { cost: 3, power: 1, hp: 1, traits: ['Underworld'], aspects: [] }),
  swu('swu-IC27-106', { cost: 5, power: 5, hp: 5, traits: ['Force', 'First Order'], aspects: [] }),
  swu('swu-IC27-122', { cost: 7, power: 7, hp: 7, arena: 'space', traits: ['Rebel', 'Vehicle', 'Transport', 'Spectre'], aspects: [] }),
  swu('swu-IC27-146', { cost: 5, power: 4, hp: 7, traits: ['Underworld', 'Bounty Hunter'], aspects: [] }),
  swu('swu-IC27-021', { cost: 4, power: 4, hp: 5, traits: ['Separatist', 'Official'], aspects: [] }),
  card('plainup', { type: 'upgrade', cost: 1, power: 1, hp: 1, arena: undefined }),
  // Icons 2027 Commons and Uncommons
  swu('swu-IC27-055', { type: 'event', cost: 2, arena: undefined, unique: false, traits: ['Trick'], aspects: [] }),
  swu('swu-IC27-150', { type: 'upgrade', cost: 3, power: 0, hp: 0, arena: undefined, unique: false, traits: ['Condition'], aspects: [] }),
  swu('swu-IC27-089', { cost: 2, power: 2, hp: 1, traits: ['Underworld'], aspects: [] }),
  swu('swu-IC27-022', { cost: 5, power: 3, hp: 6, traits: ['Imperial', 'Official'], aspects: [] }),
  swu('swu-IC27-185', { type: 'event', cost: 3, arena: undefined, unique: false, traits: ['Gambit'], aspects: [] }),
  swu('swu-IC27-175', { type: 'event', cost: 1, arena: undefined, unique: false, traits: ['Trick'], aspects: [] }),
  swu('swu-IC27-036', { cost: 3, power: 1, hp: 4, arena: 'space', unique: false, traits: ['Mandalorian', 'Vehicle', 'Fighter'], aspects: [] }),
  swu('swu-IC27-007', { type: 'leader', cost: 6, aspects: [], traits: ['Force', 'Separatist', 'Sith'], unit: { power: 4, hp: 6, arena: 'ground', keywords: { saboteur: true } } }),
  swu('swu-IC27-030', { type: 'event', cost: 4, arena: undefined, unique: false, traits: ['Tactic'], aspects: [] }),
  swu('swu-IC27-092', { cost: 6, power: 4, hp: 5, arena: 'space', unique: false, traits: ['Imperial', 'Vehicle', 'Capital Ship'], aspects: [] }),
  swu('swu-IC27-094', { type: 'event', cost: 1, arena: undefined, unique: false, traits: ['Tactic'], aspects: [] }),
  swu('swu-IC27-017', { cost: 3, power: 3, hp: 3, unique: false, traits: ['Imperial', 'Trooper'], aspects: ['Vigilance', 'Villainy'] }),
  swu('swu-IC27-028', { cost: 8, power: 8, hp: 6, arena: 'space', traits: ['Imperial', 'Vehicle'], aspects: [] }),
  swu('swu-IC27-161', { cost: 6, power: 4, hp: 6, traits: ['Rebel'], aspects: ['Cunning', 'Heroism'], keywords: { raid: 2 } }),
  swu('swu-LAW-028', { type: 'base', hp: 27, aspects: [], traits: [], unique: false }),
  swu('swu-JTL-217', { cost: 3, power: 3, hp: 3, arena: 'space', unique: false, traits: ['Imperial', 'Vehicle', 'Fighter'], aspects: [] }),
  swu('swu-SEC-215', { cost: 2, power: 2, hp: 4, arena: 'space', unique: false, traits: ['Vehicle', 'Transport'], aspects: [] }),
  swu('swu-JTL-182', { cost: 2, power: 3, hp: 3, arena: 'space', traits: ['Vehicle', 'Transport'], aspects: [] }),
  // Wicket, Melbourne 2nd
  swu('swu-HMW-129', { cost: 1, power: 1, hp: 2, unique: false, traits: ['Night', 'Nightsister'], aspects: [] }),
  swu('swu-ASH-124', { cost: 3, power: 2, hp: 1, arena: 'space', unique: false, traits: ['Mandalorian', 'Vehicle', 'Fighter'], aspects: [] }),
  swu('swu-SEC-127', { type: 'event', cost: 3, arena: undefined, unique: false, traits: ['Trick'], aspects: [] }),
  swu('swu-LAW-037', { cost: 1, power: 1, hp: 1, traits: ['Underworld'], aspects: ['Vigilance', 'Command'], keywords: { shielded: true } }),
  swu('swu-LAW-024', { type: 'base', cost: 0, hp: 27, power: undefined, arena: undefined, unique: false, traits: [], aspects: ['Command'] }),
  // Homeworlds 001-047
  swu('swu-HMW-001', { type: 'leader', cost: 5, aspects: [], unit: { power: 3, hp: 6, arena: 'ground', keywords: { restore: 2 } } }),
  swu('swu-HMW-002', { type: 'leader', cost: 6, aspects: [], unit: { power: 4, hp: 4, arena: 'ground', keywords: { hidden: true } } }),
  swu('swu-HMW-004', { type: 'leader', cost: 9, aspects: [], unit: { power: 2, hp: 12, arena: 'ground', keywords: {} } }),
  swu('swu-HMW-005', { type: 'leader', cost: 6, aspects: [], unit: { power: 4, hp: 5, arena: 'ground', keywords: { shielded: true } } }),
  swu('swu-HMW-007', { type: 'leader', cost: 6, aspects: [], unit: { power: 5, hp: 5, arena: 'ground', keywords: { raid: 1 } } }),
  swu('swu-HMW-008', { type: 'leader', cost: 5, aspects: [], unit: { power: 3, hp: 6, arena: 'ground', keywords: {} } }),
  swu('swu-HMW-013', { type: 'leader', cost: 6, aspects: [], unit: { power: 3, hp: 8, arena: 'ground', keywords: {} } }),
  swu('swu-HMW-017', { type: 'leader', cost: 6, aspects: [], unit: { power: 5, hp: 6, arena: 'ground', keywords: { saboteur: true } } }),
  swu('swu-HMW-018', { type: 'leader', cost: 5, aspects: [], unit: { power: 3, hp: 6, arena: 'ground', keywords: { ambush: true, raid: 1 } } }),
  swu('swu-HMW-037', { type: 'upgrade', cost: 1, power: 0, hp: 0, arena: undefined, unique: false, traits: ['Fortification'], aspects: [] }),
  swu('swu-HMW-040', { cost: 3, power: 2, hp: 4, arena: 'space', traits: ['Night', 'Vehicle', 'Transport'], aspects: [] }),
  swu('swu-HMW-041', { cost: 6, power: 5, hp: 8, traits: ['Droid', 'Vehicle', 'Walker'], aspects: [] }),
  swu('swu-HMW-047', { cost: 5, power: 1, hp: 7, arena: 'space', traits: ['Underworld', 'Vehicle', 'Transport'], aspects: [] }),
  card('fringe', { cost: 3, power: 3, hp: 3, traits: ['Fringe'] }),
  // Homeworlds 049-072
  swu('swu-HMW-049', { cost: 9, power: 9, hp: 8, unique: false, traits: ['Creature'], aspects: [], keywords: { overwhelm: true } }),
  swu('swu-HMW-051', { cost: 4, power: 6, hp: 3, traits: ['Force', 'Imperial', 'Inquisitor'], aspects: [] }),
  swu('swu-HMW-053', { cost: 6, power: 6, hp: 6, arena: 'space', traits: ['Underworld', 'Vehicle', 'Transport'], aspects: [] }),
  swu('swu-HMW-054', { type: 'event', cost: 6, power: undefined, hp: undefined, arena: undefined, unique: false, traits: ['Tactic'], aspects: [] }),
  swu('swu-HMW-060', { cost: 2, power: 1, hp: 5, traits: ['Imperial', 'Official'], aspects: [] }),
  swu('swu-HMW-061', { cost: 3, power: 3, hp: 4, traits: ['Imperial', 'Official'], aspects: [] }),
  swu('swu-HMW-065', { cost: 4, power: 6, hp: 6, traits: ['Clone', 'Creature'], aspects: [] }),
  swu('swu-HMW-066', { cost: 5, power: 3, hp: 5, arena: 'space', traits: ['Imperial', 'Vehicle', 'Capital Ship'], aspects: [], keywords: { shielded: true } }),
  swu('swu-HMW-067', { cost: 5, power: 4, hp: 7, traits: ['Creature'], aspects: [] }),
  swu('swu-HMW-070', { type: 'upgrade', cost: 3, power: 0, hp: 0, arena: undefined, unique: false, traits: ['Fortification'], aspects: [], keywords: { fortify: true } }),
  card('ambusher', { cost: 2, power: 3, hp: 2, keywords: { ambush: true } }),
  swu('swu-LAW-173', { cost: 2, power: 2, hp: 4, unique: true, traits: ['Droid'], aspects: [] }),
  card('oneDrop', { cost: 1, power: 1, hp: 1 }),
  swu('swu-HMW-186', { cost: 6, power: 5, hp: 5, arena: 'space', unique: false, traits: ['Vehicle'], aspects: [] }),
  card('raider', { cost: 2, power: 2, hp: 3, keywords: { raid: 2 } }),
  card('villain', { cost: 3, power: 3, hp: 3, aspects: ['Villainy'] }),
  card('hero', { cost: 2, power: 2, hp: 2, aspects: ['Heroism'] }),
  card('fortAggro', { type: 'upgrade', cost: 2, power: 0, hp: 0, arena: undefined, keywords: { fortify: true }, aspects: ['Aggression'] }),
  // Ashes of the Empire leaders (2026-12-09 batch)
  swu('swu-ASH-001', { type: 'leader', cost: 5, traits: ['Mandalorian'], unit: { power: 4, hp: 6, arena: 'ground', keywords: {} } }),
  swu('swu-ASH-002', { type: 'leader', cost: 4, traits: ['Underworld'], unit: { power: 3, hp: 4, arena: 'ground', keywords: { saboteur: true } } }),
  swu('swu-ASH-004', { type: 'leader', cost: 8, traits: ['Imperial', 'Official'], unit: { power: 5, hp: 8, arena: 'ground', keywords: { restore: 2 } } }),
  swu('swu-ASH-014', { type: 'leader', cost: 6, traits: ['Mandalorian'], unit: { power: 4, hp: 6, arena: 'ground', keywords: {} } }),
  swu('swu-ASH-015', { type: 'leader', cost: 7, traits: ['Force', 'Imperial', 'Sith', 'Official'], unit: { power: 4, hp: 8, arena: 'ground', keywords: {} } }),
  swu('swu-ASH-016', { type: 'leader', cost: 6, traits: ['Force'], unit: { power: 4, hp: 6, arena: 'ground', keywords: {} } }),
  swu('swu-ASH-018', { type: 'leader', cost: 4, traits: ['Force'], unit: { power: 0, hp: 3, arena: 'ground', keywords: {} } }),
  card('plainUpgrade', { type: 'upgrade', cost: 1, power: 1, hp: 1, arena: undefined }),
  // Secrets of Power leaders (2026-12-09 batch)
  swu('swu-SEC-001', { type: 'leader', cost: 6, traits: ['Republic', 'Official'], aspects: ['Vigilance', 'Villainy'], unit: { power: 6, hp: 8, arena: 'ground', keywords: {} } }),
  swu('swu-SEC-002', { type: 'leader', cost: 5, traits: ['Underworld', 'Hutt'], unit: { power: 2, hp: 8, arena: 'ground', keywords: {} } }),
  swu('swu-SEC-009', { type: 'leader', cost: 5, traits: ['Republic', 'Official'], aspects: ['Command', 'Heroism'], unit: { power: 3, hp: 7, arena: 'ground', keywords: {} } }),
  swu('swu-SEC-010', { type: 'leader', cost: 4, traits: ['Imperial', 'Official'], unit: { power: 2, hp: 5, arena: 'ground', keywords: {} } }),
  swu('swu-SEC-012', { type: 'leader', cost: 4, traits: ['Rebel'], unit: { power: 6, hp: 2, arena: 'ground', keywords: { overwhelm: true } } }),
  swu('swu-SEC-013', { type: 'leader', cost: 5, traits: ['Rebel'], unit: { power: 2, hp: 7, arena: 'ground', keywords: {} } }),
  swu('swu-SEC-018', { type: 'leader', cost: 5, traits: ['Underworld'], unit: { power: 4, hp: 6, arena: 'ground', keywords: { saboteur: true } } }),
  card('vigilanceOfficial', { cost: 2, power: 2, hp: 2, traits: ['Official'], aspects: ['Vigilance'] }),
  // LAW batch 1 (2026-12-14)
  swu('swu-LAW-047', { cost: 7, power: 6, hp: 8, traits: ['Rebel'], aspects: [] }),
  swu('swu-LAW-035', { cost: 4, power: 4, hp: 5, traits: ['Rebel'], aspects: [] }),
  swu('swu-LAW-054', { cost: 7, power: 6, hp: 8, traits: ['Underworld'], aspects: [] }),
  swu('swu-LAW-051', { cost: 5, power: 3, hp: 6, traits: ['Rebel'], aspects: [] }),
  swu('swu-LAW-062', { cost: 6, power: 6, hp: 6, arena: 'space', unique: false, traits: ['Vehicle', 'Capital Ship'], aspects: [] }),
  card('ship99', { cost: 7, power: 2, hp: 9, arena: 'space' }),
  swu('swu-LAW-057', { cost: 2, power: 3, hp: 2, traits: ['Rebel'], aspects: [] }),
  swu('swu-LAW-014', { type: 'leader', cost: 5, traits: ['Underworld'], unit: { power: 3, hp: 7, arena: 'ground', keywords: {} } }),
  swu('swu-LAW-016', { type: 'leader', cost: 5, traits: ['Imperial', 'Official'], unit: { power: 4, hp: 4, arena: 'ground', keywords: { shielded: true } } }),
  swu('swu-LAW-009', { type: 'leader', cost: 5, traits: ['Rebel'], aspects: ['Command', 'Heroism'], unit: { power: 3, hp: 6, arena: 'ground', keywords: { restore: 1 } } }),
  card('vigHero', { cost: 3, power: 3, hp: 3, aspects: ['Vigilance', 'Heroism'] }),
  swu('swu-LAW-032', { cost: 6, power: 6, hp: 6, traits: ['Underworld', 'Bounty Hunter'], aspects: [] }),
  // SKY previews (2026-12-17)
  swu('swu-SKY-021', { type: 'base', hp: 28, aspects: ['Vigilance'] }),
  swu('swu-SKY-022', { type: 'base', hp: 27, aspects: ['Command'] }),
  swu('swu-SKY-027', { type: 'base', hp: 29, aspects: ['Aggression'] }),
  swu('swu-SKY-028', { type: 'base', hp: 27, aspects: ['Cunning'] }),
  swu('swu-SKY-107', { cost: 1, power: 2, hp: 2, aspects: ['Command', 'Heroism'], traits: ['Fringe'], unique: true }),
  card('reyUnit', { name: 'Rey', cost: 3, power: 3, hp: 3, aspects: ['Aggression'] }),
  // HMW batch (2026-12-09)
  swu('swu-ASH-248', { cost: 1, power: 1, hp: 4, unique: true, traits: ['Fringe'], aspects: [] }),
  swu('swu-ASH-237', { cost: 1, power: 1, hp: 1, unique: false, traits: ['Imperial', 'Droid'], aspects: [] }),
  swu('swu-ASH-230', { type: 'upgrade', cost: 2, power: 0, hp: 3, arena: undefined, unique: false, traits: ['Gambit'], aspects: [] }),
  card('imperial3', { cost: 3, power: 3, hp: 3, traits: ['Imperial'] }),
  swu('swu-ASH-212', { cost: 1, power: 1, hp: 1, unique: true, traits: ['Fringe'], aspects: [] }),
  swu('swu-ASH-204', { cost: 3, power: 2, hp: 4, arena: 'space', unique: true, traits: ['Rebel', 'Vehicle', 'Fighter'], aspects: [] }),
  swu('swu-ASH-202', { cost: 2, power: 1, hp: 4, unique: true, traits: ['New Republic'], aspects: [] }),
  card('aggroEvent', { type: 'event', cost: 2, power: 0, hp: 0, arena: undefined, aspects: ['Aggression'] }),
  swu('swu-ASH-180', { type: 'upgrade', cost: 1, power: 1, hp: 1, arena: undefined, unique: false, traits: ['Item', 'Weapon'], aspects: [] }),
  swu('swu-ASH-196', { cost: 6, power: 6, hp: 5, arena: 'space', unique: true, traits: ['Underworld', 'Vehicle', 'Capital Ship'], aspects: [] }),
  swu('swu-ASH-186', { type: 'event', cost: 2, power: 0, hp: 0, arena: undefined, unique: false, traits: ['Plan'], aspects: [] }),
  swu('swu-ASH-161', { cost: 7, power: 5, hp: 7, unique: true, traits: ['Rebel', 'Spectre'], aspects: [] }),
  swu('swu-ASH-169', { cost: 3, power: 2, hp: 4, unique: true, traits: ['Mandalorian'], aspects: [] }),
  swu('swu-ASH-156', { cost: 3, power: 3, hp: 4, unique: true, traits: ['Droid'], aspects: [] }),
  swu('swu-ASH-150', { type: 'upgrade', cost: 1, power: 0, hp: 0, arena: undefined, unique: false, traits: ['Condition'], aspects: [] }),
  swu('swu-ASH-137', { type: 'event', cost: 2, power: 0, hp: 0, arena: undefined, unique: false, traits: ['Tactic'], aspects: [] }),
  swu('swu-ASH-128', { cost: 5, power: 4, hp: 5, arena: 'space', unique: true, traits: ['New Republic', 'Vehicle', 'Transport'], aspects: [] }),
  swu('swu-ASH-094', { cost: 2, power: 1, hp: 3, unique: true, traits: ['Imperial', 'Official'], aspects: [] }),
  swu('swu-ASH-111', { cost: 6, power: 3, hp: 3, unique: false, traits: ['Mandalorian'], aspects: [] }),
  swu('swu-ASH-101', { cost: 7, power: 6, hp: 7, unique: true, traits: ['Force', 'Night'], aspects: [] }),
  swu('swu-ASH-123', { cost: 3, power: 2, hp: 5, unique: true, traits: ['Fringe'], aspects: [] }),
  swu('swu-ASH-088', { type: 'upgrade', cost: 3, power: 0, hp: 0, arena: undefined, unique: false, traits: ['Condition'], aspects: [] }),
  swu('swu-ASH-075', { cost: 3, power: 3, hp: 3, unique: false, traits: ['Droid'], aspects: [] }),
  swu('swu-ASH-085', { type: 'upgrade', cost: 1, power: 0, hp: 0, arena: undefined, unique: false, traits: ['Condition', 'Item', 'Weapon'], aspects: [] }),
  swu('swu-ASH-083', { cost: 12, power: 15, hp: 15, arena: 'space', unique: false, traits: ['Creature'], aspects: [] }),
  swu('swu-ASH-087', { type: 'upgrade', cost: 3, power: 2, hp: 2, arena: undefined, unique: false, traits: ['Modification'], aspects: [] }),
  swu('swu-ASH-070', { cost: 2, power: 1, hp: 4, unique: false, traits: ['Republic', 'Droid'], aspects: [] }),
  swu('swu-ASH-046', { cost: 2, power: 1, hp: 3, arena: 'space', traits: ['Imperial', 'Vehicle', 'Transport'], aspects: [] }),
  swu('swu-ASH-068', { cost: 1, power: 1, hp: 3, unique: false, traits: ['Creature'], aspects: [] }),
  swu('swu-ASH-052', { cost: 7, power: 6, hp: 6, arena: 'space', traits: ['Imperial', 'Vehicle', 'Capital Ship'], aspects: [] }),
  swu('swu-ASH-054', { type: 'upgrade', cost: 1, power: 0, hp: 0, arena: undefined, unique: false, traits: ['Condition'], aspects: [] }),
  card('ship33', { cost: 3, power: 3, hp: 3, arena: 'space' }),
  card('ship11', { cost: 1, power: 1, hp: 1, arena: 'space' }),
  swu('swu-JTL-140', { cost: 4, power: 3, hp: 4, arena: 'space', traits: ['Underworld', 'Vehicle', 'Transport'], aspects: [] }),
  swu('swu-HMW-207', { type: 'event', cost: 1, arena: undefined, unique: false, traits: ['Tactic'], aspects: [] }),
  swu('swu-ASH-028', { cost: 5, power: 4, hp: 7, traits: ['Mandalorian'], aspects: [] }),
  swu('swu-ASH-033', { cost: 7, power: 5, hp: 7, traits: ['Imperial', 'Official'], aspects: [] }),
  swu('swu-ASH-035', { cost: 7, power: 8, hp: 7, unique: false, traits: ['Underworld', 'Vehicle', 'Speeder'], aspects: [] }),
  swu('swu-ASH-037', { cost: 7, power: 6, hp: 6, arena: 'space', traits: ['Rebel', 'Vehicle', 'Fighter'], aspects: [] }),
  swu('swu-ASH-063', { cost: 5, power: 4, hp: 5, arena: 'space', traits: ['Mandalorian', 'Vehicle', 'Transport'], aspects: [] }),
  swu('swu-ASH-031', { cost: 3, power: 3, hp: 4, traits: ["New Republic", "Twi'lek", 'Spectre'], aspects: [] }),
  swu('swu-LAW-077', { type: 'upgrade', cost: 4, power: 0, hp: 0, arena: undefined, unique: false, traits: ['Condition'], aspects: [] }),
  swu('swu-LAW-083', { cost: 5, power: 5, hp: 4, arena: 'space', unique: true, traits: ['Underworld', 'Vehicle', 'Transport'], aspects: [] }),
  swu('swu-HMW-239', { type: 'event', cost: 2, arena: undefined, unique: false, traits: ['Trick'], aspects: [] }),
  swu('swu-HMW-240', { type: 'event', cost: 3, arena: undefined, unique: false, traits: ['Disaster'], aspects: [] }),
  swu('swu-HMW-244', { cost: 3, power: 1, hp: 4, arena: 'space', unique: false, traits: ['Separatist', 'Vehicle', 'Transport'], aspects: [] }),
  swu('swu-HMW-236', { type: 'upgrade', cost: 3, power: 2, hp: 2, arena: undefined, unique: false, traits: ['Item', 'Weapon'], aspects: [] }),
  swu('swu-HMW-150', { type: 'event', cost: 3, arena: undefined, unique: false, traits: ['Innate'], aspects: [] }),
  swu('swu-HMW-184', { cost: 5, power: 6, hp: 4, unique: false, traits: ['Creature'], aspects: [] }),
  swu('swu-HMW-102', { type: 'event', cost: 4, arena: undefined, unique: false, traits: ['Innate'], aspects: [] }),
  swu('swu-HMW-103', { cost: 1, power: 2, hp: 1, unique: false, traits: ['Separatist', 'Droid', 'Trooper'], aspects: [] }),
  swu('swu-HMW-133', { cost: 2, power: 0, hp: 4, unique: false, traits: ['Rebel', 'Wookiee'], aspects: [] }),
  swu('swu-HMW-080', { cost: 7, power: 4, hp: 7, unique: false, traits: ['Creature', 'Gungan'], aspects: [] }),
  swu('swu-HMW-084', { cost: 2, power: 2, hp: 1, unique: false, traits: ['Gungan'], aspects: [], keywords: { restore: 1 } }),
  swu('swu-HMW-192', { type: 'event', cost: 1, arena: undefined, unique: false, traits: ['Tactic'], aspects: [] }),
  swu('swu-HMW-233', { cost: 7, power: 7, hp: 7, arena: 'space', unique: false, traits: ['Creature'], aspects: [], keywords: { hidden: true } }),
  swu('swu-HMW-263', { cost: 6, power: 6, hp: 6, traits: ['Clone'], aspects: [] }),
  card('raider2', { cost: 2, power: 2, hp: 3, keywords: { raid: 2 } }),
  swu('swu-HMW-109', { cost: 4, power: 5, hp: 3, unique: false, traits: ['Separatist', 'Droid'], aspects: [] }),
  swu('swu-HMW-122', { cost: 6, power: 6, hp: 6, traits: ['Creature'], aspects: [] }),
  swu('swu-HMW-088', { cost: 4, power: 4, hp: 4, traits: ['Rebel', "Twi'lek"], aspects: [], keywords: { restore: 1 } }),
  swu('swu-HMW-112', { type: 'upgrade', cost: 1, power: 0, hp: 0, arena: undefined, unique: false, traits: ['Fortification'], aspects: [], keywords: { fortify: true } }),
  swu('swu-HMW-125', { cost: 7, power: 5, hp: 7, arena: 'space', traits: ['Vehicle', 'Transport'], aspects: [] }),
  swu('swu-HMW-141', { cost: 5, power: 5, hp: 6, traits: ['Fringe', 'Clone'], aspects: [] }),
  swu('swu-HMW-149', { type: 'event', cost: 2, arena: undefined, unique: false, traits: ['Trick'], aspects: [] }),
  card('vanilla', { cost: 2, power: 2, hp: 3, text: '' }),
  swu('swu-HMW-161', { type: 'event', cost: 2, arena: undefined, unique: false, traits: ['Disaster', 'Plan'], aspects: [] }),
  swu('swu-HMW-164', { cost: 2, power: 1, hp: 5, traits: ['Ewok'], aspects: [] }),
  swu('swu-HMW-185', { cost: 5, power: 4, hp: 5, traits: ['Force', 'Bounty Hunter'], aspects: [] }),
  swu('swu-HMW-200', { cost: 4, power: 3, hp: 2, traits: ['Separatist', 'Gungan', 'Official'], aspects: [], keywords: { hidden: true } }),
  swu('swu-HMW-214', { cost: 4, power: 5, hp: 4, traits: ['Underworld'], aspects: [], keywords: { hidden: true } }),
  card('ewok', { cost: 1, power: 1, hp: 1, traits: ['Ewok'] }),
  card('hitter3', { cost: 3, power: 3, hp: 2 }),
  card('hitter5', { cost: 5, power: 5, hp: 5 }),
  swu('swu-HMW-159', { cost: 7, power: 8, hp: 5, traits: ['Separatist', 'Official'], aspects: [] }),
  swu('swu-HMW-169', { cost: 5, power: 5, hp: 6, traits: ['Clone'], aspects: [] }),
  swu('swu-HMW-171', { type: 'upgrade', cost: 2, power: 0, hp: 0, arena: undefined, unique: false, traits: ['Fortification'], aspects: [], keywords: { fortify: true } }),
  swu('swu-HMW-077', { cost: 4, power: 4, hp: 6, traits: ['Gungan', 'Official'] }),
  swu('swu-HMW-099', { type: 'event', cost: 2, arena: undefined, unique: false, traits: ['Innate'] }),
  swu('swu-HMW-110', { cost: 5, power: 3, hp: 2, traits: ['Force', 'Imperial', 'Sith', 'Official'] }),
  swu('swu-HMW-145', { cost: 6, power: 4, hp: 8, unique: false, traits: ['Creature'], keywords: { restore: 1 } }),
  swu('swu-HMW-215', { cost: 6, power: 5, hp: 7, traits: ['Underworld', 'Droid'] }),
  card('gungan', { cost: 2, power: 2, hp: 3, traits: ['Gungan'] }),
  card('creature2', { cost: 2, power: 2, hp: 2, traits: ['Creature'] }),
  card('creature5', { cost: 5, power: 5, hp: 5, traits: ['Creature'] }),
  card('ping', { type: 'event', cost: 1, arena: undefined, text: 'Draw a card.' }),
]

const act = (state: GameState, p: PlayerId, action: Action) => applyAction(state, p, action)
const answer = (state: GameState, ...picks: string[]) => act(state, state.prompt!.player, { type: 'answer', picks })
const yes = (state: GameState) => answer(state, 'yes')

function table(o: { leader0?: string; base0?: string; units0?: string[]; units1?: string[]; hand0?: string[]; deck0?: string[] } = {}) {
  let state = createGame({
    seed: 3,
    defs,
    decks: [
      { name: 'One', leader: o.leader0 ?? 'leader', base: o.base0 ?? 'plain', deck: o.deck0 ?? Array(20).fill('big') },
      { name: 'Two', leader: 'leader', base: 'plain', deck: Array(20).fill('big') },
    ],
  })
  state = act(state, state.chooser, { type: 'first', goFirst: true })
  state = act(state, state.initiative, { type: 'mulligan', take: false })
  state = act(state, state.initiative === 0 ? 1 : 0, { type: 'mulligan', take: false })
  for (const p of [0, 1] as const) state = act(state, p, { type: 'resource', cards: state.players[p].hand.slice(0, 2).map((c) => c.id) })
  state.active = 0
  const place = (p: PlayerId, ids: string[]): UnitState[] =>
    ids.map((id, i) => ({ id: `u${p}${i}`, def: id, owner: p, arena: defs.find((d) => d.id === id)!.arena ?? 'ground', damage: 0, exhausted: false, upgrades: [] }))
  state.players[0].units = place(0, o.units0 ?? [])
  state.players[1].units = place(1, o.units1 ?? [])
  state.players[0].hand = (o.hand0 ?? []).map((id, i) => ({ id: `h${i}`, def: id }))
  for (const pl of state.players) pl.resources = Array.from({ length: 10 }, (_, i) => ({ card: { id: `r${pl.name}${i}`, def: 'big' }, exhausted: false }))
  return state
}
const unit = (state: GameState, id: string) => [...state.players[0].units, ...state.players[1].units].find((u) => u.id === id)
const tokensOn = (state: GameState, id: string, name: string) => unit(state, id)!.upgrades.filter((u) => state.defs[u.def].name === name).length
const played = (state: GameState, name: string) => state.players[0].units.find((u) => state.defs[u.def].name === name)!
const ready = (state: GameState, p: PlayerId) => state.players[p].resources.filter((r) => !r.exhausted).length

test('Hello There: the enemy unit that entered play this phase gets -4/-4, not one already there', () => {
  let state = table({ units1: ['big', 'big'], hand0: ['swu-IC27-044'] })
  state.players[1].units[1].entered = state.phaseCount
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.equal(powerOf(state, unit(state, 'u11')!), 1)
  assert.equal(powerOf(state, unit(state, 'u10')!), 5)
})
test('Hello There: the AI plays it on an enemy unit that just entered play, and holds it with none', () => {
  let fresh = table({ units1: ['cheap'], hand0: ['swu-IC27-044'] })
  fresh.players[1].units[0].entered = fresh.phaseCount
  // This phase, first or after another move of its own (its deploy, say), the opponent passing;
  // or the unit defeated another way (deep3: the deployed leader attacks it, Hello There kept)
  let played = false
  for (let i = 0; i < 3 && !played && unit(fresh, 'u10'); i++) {
    const pick = chooseAction(fresh, 0)!
    played = pick.type === 'play' && pick.card === 'h0'
    fresh = act(fresh, 0, pick)
    while (fresh.prompt) fresh = act(fresh, fresh.prompt.player, chooseAction(fresh, fresh.prompt.player)!)
    if (fresh.phase !== 'action') break
    if (fresh.active === 1) fresh = act(fresh, 1, { type: 'pass' })
  }
  assert.ok(played || !unit(fresh, 'u10'), 'Hello There played this phase, or the unit defeated')
  const old = table({ units0: ['cheap'], units1: ['cheap'], hand0: ['swu-IC27-044'] })
  old.players[0].units[0].entered = old.phaseCount
  const hold = chooseAction(old, 0)
  assert.ok(!(hold?.type === 'play' && hold.card === 'h0'))
})

test('a regroup without a resource is logged and shown to the opponent, cleared at the next regroup', () => {
  let state = table({ hand0: ['cheap', 'small'] })
  state.phase = 'regroup'
  for (const pl of state.players) pl.regroupDone = false
  state.initiative = state.active = 1
  state = act(state, 1, { type: 'resource', cards: [] })
  assert.equal(viewFor(state, 0).players[1].skippedResource, true)
  assert.ok(state.log.some((l) => l.player === 1 && /doesn't resource a card$/.test(l.text)))
  state = act(state, 0, { type: 'resource', cards: ['h0'] })
  assert.equal(viewFor(state, 0).players[0].skippedResource, false)
})

test('the leader deploys after its other plays while the opponent can still pay for an answer (an Ambush 7 against a 4/7), first without one', () => {
  const at = (answer: boolean) => {
    const state = table({ leader0: 'swu-IC27-004', hand0: ['big'] })
    state.players[0].resources = state.players[0].resources.slice(0, 6)
    const foe = state.players[1]
    foe.deck = Array.from({ length: 10 }, (_, i) => ({ id: `fd${i}`, def: answer && i < 3 ? 'ambush7' : 'cheap' }))
    foe.hand = Array.from({ length: 4 }, (_, i) => ({ id: `fh${i}`, def: answer && i < 3 ? 'ambush7' : 'cheap' }))
    return state
  }
  assert.equal(chooseAction(at(true), 0)?.type, 'play', 'the unit first, the opponent spends before the deploy')
  assert.equal(chooseAction(at(false), 0)?.type, 'deploy')
})

test('every scripted SWU card is scripted for its text', () => {
  for (const d of defs.filter((d) => d.id.startsWith('swu-') && !d.token)) assert.equal(scriptStatus(d), 'scripted', d.name)
})

test('Mace Windu (leader): pay 1 and exhaust, attack with a unit that gains Restore 2', () => {
  let state = table({ leader0: 'swu-IC27-004', units0: ['cheap'] })
  state.players[0].base.damage = 5
  state = act(state, 0, { type: 'ability', source: 'leader', index: 0 })
  // The only unit is picked by itself; the attack's target is asked
  if (state.prompt?.options.some((o) => o.id === 'u00')) state = answer(state, 'u00')
  state = answer(state, 'base1')
  assert.equal(state.players[1].base.damage, 2)
  assert.equal(state.players[0].base.damage, 3, 'Restore 2')
  assert.equal(ready(state, 0), 9)
  assert.ok(state.players[0].leader.exhausted)
})

test('Mace Windu (leader unit): When Deployed resources the top card of the deck', () => {
  let state = table({ leader0: 'swu-IC27-004' })
  const before = state.players[0].resources.length
  const top = state.players[0].deck[0].id
  state = act(state, 0, { type: 'deploy' })
  assert.equal(state.players[0].resources.length, before + 1)
  assert.equal(state.players[0].resources.at(-1)!.card.id, top)
  assert.ok(keywordsOf(state, unit(state, 'L0')!).restore === 2)
})

test('Latts Razzi: an Experience token, then her power in damage to an enemy ground unit', () => {
  let state = table({ units1: ['big'], hand0: ['swu-LAW-039'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  state = answer(state, '0')
  if (state.prompt) state = answer(state, 'u10')
  assert.equal(tokensOn(state, 'h0', 'Experience'), 1)
  assert.equal(unit(state, 'u10')!.damage, 3, '2 power plus the Experience')
})

test('Krrsantan: his resources minus 3 in damage to a ground unit', () => {
  let state = table({ units1: ['big'], hand0: ['swu-HMW-046'] })
  state.players[0].resources = state.players[0].resources.slice(0, 6)
  state = act(state, 0, { type: 'play', card: 'h0' })
  state = answer(state, 'u10')
  assert.equal(unit(state, 'u10')!.damage, 3, '6 resources less 3')
  let few = table({ units1: ['big'], hand0: ['swu-HMW-046'] })
  few.players[0].resources = few.players[0].resources.slice(0, 4)
  few = act(few, 0, { type: 'play', card: 'h0' })
  few = answer(few, 'u10')
  assert.equal(unit(few, 'u10')!.damage, 1, '4 resources less 3')
})

test('K-2SO (Evacuate the Vault Door): defeated, 5 damage to each enemy unit and the enemy base', () => {
  let state = table({ units0: ['swu-IC27-124'], units1: ['big', 'cheap'] })
  state.players[0].units[0].damage = 6
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  while (state.prompt) state = answer(state, state.prompt.options[0]?.id ?? 'yes')
  assert.equal(unit(state, 'u00'), undefined, 'K-2SO defeated')
  assert.equal(unit(state, 'u10'), undefined, 'the 5/5 defeated by the attack and the 5')
  assert.equal(unit(state, 'u11'), undefined)
  assert.equal(state.players[1].base.damage, 5)
})

test('Vel Sartha (leader): an Experience token to a unit, a Credit token for the opponent', () => {
  let state = table({ leader0: 'swu-LAW-006', units0: ['cheap'] })
  state = act(state, 0, { type: 'ability', source: 'leader', index: 0 })
  if (state.prompt) state = answer(state, 'u00')
  assert.equal(tokensOn(state, 'u00', 'Experience'), 1)
  assert.equal(state.players[1].credits?.length, 1)
  assert.equal(state.players[0].credits?.length ?? 0, 0)
})

test('Vel Sartha (leader unit): On Attack, an Experience token only if she gives one, then the Credit', () => {
  let state = table({ leader0: 'swu-LAW-006', units1: ['big'] })
  state = act(state, 0, { type: 'deploy' })
  while (state.prompt) state = answer(state)
  const vel = state.players[0].units.find((u) => state.defs[u.def].name === 'Vel Sartha')!
  vel.exhausted = false
  state.active = 0
  state = act(state, 0, { type: 'attack', attacker: vel.id, target: 'base' })
  assert.match(state.prompt!.text, /you may give an Experience token/)
  state = answer(state)
  assert.equal(state.players[1].credits?.length ?? 0, 0, 'none given, no Credit')
})

test('Zeb Orellios: 3 damage to a ground unit, 5 with a Command or Cunning unit', () => {
  let state = table({ units1: ['big'], hand0: ['swu-LAW-045'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  state = answer(state, 'u10')
  assert.equal(unit(state, 'u10')!.damage, 3)
  let five = table({ units0: ['commandUnit'], units1: ['big'], hand0: ['swu-LAW-045'] })
  five = act(five, 0, { type: 'play', card: 'h0' })
  five = answer(five, 'u10')
  assert.equal(unit(five, 'u10'), undefined, '5 defeats the 5/5')
})

test('Cinta Kaz gains Sentinel and Peppi Bow +1/+1 while upgraded', () => {
  const state = table({ units0: ['swu-LAW-105', 'swu-HMW-073'] })
  assert.ok(!keywordsOf(state, unit(state, 'u00')!).sentinel)
  assert.equal(powerOf(state, unit(state, 'u01')!), 1)
  unit(state, 'u00')!.upgrades.push({ id: 'x1', def: 'xp', owner: 0 })
  unit(state, 'u01')!.upgrades.push({ id: 'x2', def: 'xp', owner: 0 })
  assert.ok(keywordsOf(state, unit(state, 'u00')!).sentinel)
  assert.equal(powerOf(state, unit(state, 'u01')!), 3, '1, the Experience, and her +1')
  assert.equal(hpOf(state, unit(state, 'u01')!), 5)
})

test('Ezra Bridger: On Attack, another friendly Heroism unit gains Raid 2 for this phase', () => {
  let state = table({ units0: ['swu-IC27-113', 'heroUnit'] })
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' })
  while (state.prompt) state = answer(state, state.prompt.options[0].id)
  assert.equal(state.players[1].base.damage, 4, 'his 2 and his own Raid 2')
  state.active = 0
  state = act(state, 0, { type: 'attack', attacker: 'u01', target: 'base' })
  assert.equal(state.players[1].base.damage, 4 + 5, '3 and Raid 2')
})

test("Nimble Prowess: attached, it may exhaust a unit in the attached unit's arena", () => {
  let state = table({ units0: ['cheap'], units1: ['big'], hand0: ['swu-SEC-069'] })
  state = act(state, 0, { type: 'play', card: 'h0', attachTo: 'u00' })
  state = answer(state, 'u10')
  assert.ok(unit(state, 'u10')!.exhausted)
})

test("Arvel Skeen defeats an opponent's Credit token too, the AI's first choice", () => {
  let state = table({ units1: ['cheap'], hand0: ['swu-LAW-191'] })
  state.players[1].credits = [{ id: 'c1', def: 'credit' }]
  state.players[0].credits = [{ id: 'c2', def: 'credit' }]
  state = act(state, 0, { type: 'play', card: 'h0' })
  assert.equal(state.prompt!.ai, 'yes', 'the AI says yes: their Credit to defeat')
  state = yes(state)
  assert.equal(String(state.prompt!.ai), '0', "the AI takes the opponent's")
  state = answer(state, '0')
  state = answer(state, 'u10')
  assert.equal(state.players[1].credits!.length, 0)
  assert.equal(state.players[0].credits!.length, 1)
  assert.equal(unit(state, 'u10')!.damage, 1)
})

test('Lieutenant Gorn: on attack, takes control of an enemy Credit token; none, nothing', () => {
  const state = table({ units0: ['swu-LAW-221'] })
  state.players[1].credits = [{ id: 'c1', def: 'credit' }, { id: 'c2', def: 'credit' }]
  const after = act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' })
  assert.equal(after.players[1].credits?.length, 1)
  assert.equal(after.players[0].credits?.length, 1)
  const none = act(table({ units0: ['swu-LAW-221'] }), 0, { type: 'attack', attacker: 'u00', target: 'base' })
  assert.equal(none.players[0].credits?.length ?? 0, 0)
})
test('Credit tokens at risk (an enemy Lieutenant Gorn (credit hate) on the board): the AI pays with them first', () => {
  const state = table({ units1: ['swu-LAW-191'], hand0: ['cheap'] })
  state.players[0].credits = [{ id: 'c1', def: 'credit' }, { id: 'c2', def: 'credit' }]
  // 3 resources: too few to deploy the leader (4)
  state.players[0].resources = state.players[0].resources.slice(0, 3)
  const move = chooseAction(state, 0)!
  assert.equal(move.type, 'play')
  assert.equal((move as { creditsFirst?: boolean }).creditsFirst, true)
  const after = act(state, 0, move)
  assert.equal(after.players[0].credits?.length ?? 0, 0, 'both Credits spent on the 2-cost')
  assert.equal(ready(after, 0), 3, 'resources kept')
  // Without Arvel: resources first, the Credits kept
  const safe = table({ units1: ['cheap'], hand0: ['cheap'] })
  safe.players[0].credits = [{ id: 'c1', def: 'credit' }]
  safe.players[0].resources = safe.players[0].resources.slice(0, 3)
  const plain = chooseAction(safe, 0)!
  assert.ok(!(plain as { creditsFirst?: boolean }).creditsFirst)
})

test('Credit tokens set aside: a number of them pays first, the rest from resources', () => {
  let state = table({ hand0: ['big'] })
  state.players[0].credits = [{ id: 'c1', def: 'credit' }, { id: 'c2', def: 'credit' }, { id: 'c3', def: 'credit' }]
  state = act(state, 0, { type: 'play', card: 'h0', creditsFirst: 2 })
  assert.equal(state.players[0].credits!.length, 1, '2 of the 3 spent')
  assert.equal(ready(state, 0), 10 - 3, 'the other 3 of 5 from resources')
})

test('Darth Vader (Victor Squadron Leader): deployed as a pilot, 2 TIE Fighter tokens; his action after a non-token Vehicle attacked', () => {
  let state = table({ leader0: 'swu-JTL-006', units0: ['xwing'] })
  assert.ok(!legalActions(state, 0).some((a) => a.type === 'ability' && a.source === 'leader'), 'no Vehicle attacked yet')
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' })
  state.active = 0
  state = act(state, 0, { type: 'ability', source: 'leader', index: 0 })
  assert.equal(state.players[0].units.filter((u) => state.defs[u.def].name === 'TIE Fighter').length, 1)
  let pilot = table({ leader0: 'swu-JTL-006', units0: ['xwing'] })
  pilot = act(pilot, 0, { type: 'deploy', attachTo: 'u00' })
  assert.equal(pilot.players[0].units.filter((u) => pilot.defs[u.def].name === 'TIE Fighter').length, 2)
  assert.equal(powerOf(pilot, unit(pilot, 'u00')!), 2 + 5)
})

test('Luke Skywalker (Hero of Yavin): piloting a Fighter, it deals 3 damage to a unit on attack', () => {
  let state = table({ leader0: 'swu-JTL-012', units0: ['xwing'], units1: ['big'] })
  state = act(state, 0, { type: 'deploy', attachTo: 'u00' })
  state.active = 0
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' })
  state = answer(state, 'u10')
  assert.equal(unit(state, 'u10')!.damage, 3)
  assert.equal(state.players[1].base.damage, 2 + 4)
})

// A pilot leader is an upgrade (the user, 2026-11-28): defeated by a card that defeats an upgrade,
// not by one that defeats a non-unique upgrade; Luke Skywalker's can't be by an enemy ability
function piloted(leader: string, enemyHand: string[]) {
  let state = table({ leader0: leader, units0: ['xwing'] })
  state = act(state, 0, { type: 'deploy', attachTo: 'u00' })
  state.active = 1
  state.players[1].hand = enemyHand.map((id, i) => ({ id: `e${i}`, def: id }))
  return state
}
const resolve = (state: GameState) => {
  while (state.prompt) state = act(state, state.prompt.player, chooseAction(state, state.prompt.player)!)
  return state
}
test('a pilot leader is an upgrade: Outer Rim Constable defeats Darth Vader, back to his base zone, exhausted', () => {
  let state = piloted('swu-JTL-006', ['swu-SEC-163'])
  state = resolve(act(state, 1, { type: 'play', card: 'e0' }))
  assert.equal(unit(state, 'u00')!.upgrades.length, 0)
  assert.equal(powerOf(state, unit(state, 'u00')!), 2)
  assert.ok(!state.players[0].leader.deployed && state.players[0].leader.exhausted)
  assert.ok(!legalActions(state, 0).some((a) => a.type === 'deploy'), "he can't deploy again")
})
test("a pilot leader is unique: DRK-1 Probe Droid can't defeat Darth Vader; nothing defeats Luke Skywalker's", () => {
  let state = resolve(act(piloted('swu-JTL-006', ['swu-ASH-153']), 1, { type: 'play', card: 'e0' }))
  assert.equal(unit(state, 'u00')!.upgrades.length, 1)
  state = resolve(act(piloted('swu-JTL-012', ['swu-SEC-163']), 1, { type: 'play', card: 'e0' }))
  assert.equal(unit(state, 'u00')!.upgrades.length, 1)
  assert.ok(state.players[0].leader.deployed)
})

test('the AI keeps Hotshot Maneuver out of its resources while a unit gets 4 damage out of it', () => {
  // Red Five: 2 for its On Attack, then its 2 to the unit just damaged
  let state = table({ units0: ['redFive'], hand0: ['swu-JTL-174', 'cheap'] })
  assert.deepEqual(resourcePicks(state, 0, 1), ['h1'])
  // Red Squadron Y-Wing: 2, then 3 indirect damage, at half (the opponent picks where it goes)
  state = table({ units0: ['swu-JTL-149'], hand0: ['swu-JTL-174', 'cheap'] })
  assert.deepEqual(resourcePicks(state, 0, 1), ['h0'])
  // An X-Wing has no On Attack: the cheapest card goes, Hotshot Maneuver
  state = table({ units0: ['xwing'], hand0: ['swu-JTL-174', 'cheap'] })
  assert.deepEqual(resourcePicks(state, 0, 1), ['h0'])
  // Luke Skywalker piloting it: 2, then his 3
  state = act(table({ leader0: 'swu-JTL-012', units0: ['xwing'], hand0: ['swu-JTL-174', 'cheap'] }), 0, { type: 'deploy', attachTo: 'u00' })
  assert.deepEqual(resourcePicks(state, 0, 1), ['h1'])
})

// The user, 2026-11-28: against a likely Hyperspace Disaster, the space damage first, then Vader
// deployed on the ground
test('the AI deploys Darth Vader on the ground, not piloting, into a likely Hyperspace Disaster', () => {
  const vader = (wipes: number) => {
    let state = table({ leader0: 'swu-JTL-006', units0: ['xwing'], units1: ['small'] })
    const foe = state.players[1]
    foe.hand = [...Array(wipes).fill('swu-SEC-078'), 'big', 'big'].slice(0, 3).map((def, i) => ({ id: `fh${i}`, def }))
    foe.deck = [...Array(wipes).fill('swu-SEC-078'), 'big', 'big', 'big'].map((def, i) => ({ id: `fd${i}`, def }))
    // Its moves until it deploys, the opponent passing in between
    for (let i = 0; i < 6; i++) {
      const move = chooseAction(state, 0)!
      if (move.type === 'deploy') return move
      state = resolve(act(state, 0, move))
      state.active = 0
    }
  }
  assert.deepEqual(vader(0), { type: 'deploy', attachTo: 'u00' }, 'no wipe: he pilots')
  assert.deepEqual(vader(2), { type: 'deploy' }, 'a wipe likely held: the ground')
})

test('the AI deploys Luke Skywalker (Hero of Yavin) on a ready Fighter rather than on the ground', () => {
  const state = table({ leader0: 'swu-JTL-012', units0: ['xwing'], units1: ['small'] })
  const move = chooseAction(state, 0)
  assert.deepEqual(move, { type: 'deploy', attachTo: 'u00' })
})

test('Victor Leader and Clone Combat Squadron: +1/+1 to other friendly space units; +1/+1 for each other one', () => {
  const state = table({ units0: ['swu-JTL-085', 'xwing', 'swu-JTL-115'], units1: ['xwing'] })
  assert.equal(powerOf(state, unit(state, 'u01')!), 3)
  assert.equal(hpOf(state, unit(state, 'u01')!), 4)
  assert.equal(powerOf(state, unit(state, 'u02')!), 2 + 2 + 1, 'two other space units, and Victor Leader')
  assert.equal(powerOf(state, unit(state, 'u10')!), 2, 'not an enemy')
})

test('Razor Crest (Stay Off the Ice): a defeated K-2SO deals no damage', () => {
  let state = table({ units0: ['big', 'swu-IC27-172'], units1: ['swu-IC27-124'] })
  unit(state, 'u10')!.damage = 6
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  assert.equal(unit(state, 'u10'), undefined)
  assert.equal(state.players[0].base.damage, 0)
  assert.equal(unit(state, 'u01')!.damage, 0)
})

test('Red Squadron Y-Wing: 3 indirect damage to the defending player on attack', () => {
  let state = table({ units0: ['swu-JTL-149'] })
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' })
  while (state.prompt) state = act(state, state.prompt.player, chooseAction(state, state.prompt.player)!)
  assert.equal(state.players[1].base.damage, 1 + 3)
})

test('Admiral Ackbar (Assume Attack Coordinates): defeated, he plays space units costing 5 or less in all from the top 10', () => {
  let state = table({ hand0: ['swu-ASH-110'] })
  state.players[0].deck = ['big', 'xwing', 'swu-JTL-149', 'swu-JTL-221', 'big'].map((def, i) => ({ id: `d${i}`, def }))
  state = act(state, 0, { type: 'play', card: 'h0' })
  state = yes(state)
  state = answer(state, 'd1', 'd2')
  assert.equal(state.players[0].units.length, 2)
  assert.ok(state.players[0].discard.some((c) => c.def === 'swu-ASH-110'))
})

test('Hotshot Maneuver: 2 damage to a different enemy unit for each On Attack, then the unit attacks', () => {
  let state = table({ units0: ['swu-JTL-149'], units1: ['big', 'small'], hand0: ['swu-JTL-174'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  state = answer(state, 'u00')
  state = answer(state, 'u11')
  if (state.prompt?.text.startsWith('Choose what')) state = answer(state, 'base1')
  while (state.prompt) state = act(state, state.prompt.player, chooseAction(state, state.prompt.player)!)
  assert.equal(unit(state, 'u11')!.damage, 2)
  assert.ok(unit(state, 'u00')!.exhausted, 'it attacked')
})

test('Forced Pacification: each friendly unit defeated exhausts 2 enemy units', () => {
  let state = table({ units0: ['tie', 'big'], units1: ['big', 'small', 'xwing'], hand0: ['swu-HMW-253'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  state = answer(state, 'u00')
  state = answer(state, 'u10')
  state = answer(state, 'u11')
  assert.equal(unit(state, 'u00'), undefined)
  assert.ok(unit(state, 'u10')!.exhausted && unit(state, 'u11')!.exhausted && !unit(state, 'u12')!.exhausted)
})

test("Stolen AT-Hauler: defeated, the opponent plays it from its owner's discard pile", () => {
  let state = table({ units0: ['big'], units1: ['swu-JTL-221'] })
  unit(state, 'u10')!.damage = 4
  unit(state, 'u10')!.arena = 'ground'
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  const hauler = state.players[0].units.find((u) => u.def === 'swu-JTL-221')
  assert.ok(hauler, 'player 0 has it now')
  assert.equal(hauler!.owner, 1)
})

test("Boba Fett's Rancor: 5 to his base, then 5 and 5 to an enemy ground unit; On Attack, 1 to a base per 5 on his", () => {
  let state = table({ units1: ['big'], hand0: ['swu-ASH-179'] })
  unit(state, 'u10')!.upgrades.push({ id: 'k1', def: 'shield', owner: 1 })
  state = act(state, 0, { type: 'play', card: 'h0' })
  state = answer(state, 'u10')
  assert.equal(state.players[0].base.damage, 5)
  assert.equal(unit(state, 'u10'), undefined, 'the Shield took the first 5, the second 5 defeated the 5/5')
  let attack = table({ units0: ['swu-ASH-179'] })
  attack.players[0].base.damage = 12
  attack = act(attack, 0, { type: 'attack', attacker: 'u00', target: 'base' })
  attack = answer(attack, 'base1')
  assert.equal(attack.players[1].base.damage, 2 + 8)
})

test('Ima-Gun Di: defeated with fewer resources, a card from hand and the top card of the deck resourced', () => {
  let state = table({ units0: ['swu-HMW-044'], units1: ['big'], hand0: ['cheap'] })
  state.players[0].resources = state.players[0].resources.slice(0, 6)
  state.active = 1
  state = act(state, 1, { type: 'attack', attacker: 'u10', target: 'u00' })
  state = answer(state, 'h0')
  assert.equal(state.players[0].resources.length, 8)
  assert.equal(state.players[0].hand.length, 0)
  assert.ok(state.players[0].resources.slice(6).every((r) => r.exhausted))
})

test('Mon Mothma (Truth is an Abyss): another unit attacks, even exhausted, with Overwhelm, not a base', () => {
  let state = table({ units0: ['big'], units1: ['cheap'], hand0: ['swu-IC27-077'] })
  unit(state, 'u00')!.exhausted = true
  state = act(state, 0, { type: 'play', card: 'h0' })
  state = answer(state, 'u00')
  if (state.prompt) state = answer(state, 'u10')
  assert.equal(unit(state, 'u10'), undefined)
  assert.equal(state.players[1].base.damage, 3, 'Overwhelm: 5 power on a 2-HP unit')
})

test('Protect the Pod: a friendly non-Vehicle unit deals its remaining HP in damage to an enemy unit', () => {
  let state = table({ units0: ['big'], units1: ['big'], hand0: ['swu-LOF-128'] })
  unit(state, 'u00')!.damage = 2
  state = act(state, 0, { type: 'play', card: 'h0' })
  state = answer(state, 'u00')
  state = answer(state, 'u10')
  assert.equal(unit(state, 'u10')!.damage, 3)
})

test('Kelleran Beq: plays a unit from the top 7 for 3 less', () => {
  let state = table({ hand0: ['swu-LOF-100'], deck0: ['small', 'small', 'big', ...Array(17).fill('small')] })
  const big = state.players[0].deck.find((c) => c.def === 'big')
  // The deck was shuffled: put the big unit on top
  state.players[0].deck = [big!, ...state.players[0].deck.filter((c) => c !== big)]
  state = act(state, 0, { type: 'play', card: 'h0' })
  state = answer(state, big!.id)
  assert.ok(unit(state, big!.id), 'played')
  assert.equal(ready(state, 0), 10 - 7 - 2, '5 less 3')
})

test('Qui-Gon Jinn gives another friendly unit +2/+2 for this phase', () => {
  let state = table({ units0: ['cheap'], hand0: ['swu-IC27-079'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  if (state.prompt) state = answer(state, 'u00')
  assert.equal(powerOf(state, unit(state, 'u00')!), 4)
  assert.equal(hpOf(state, unit(state, 'u00')!), 4)
})

test('Ahsoka Tano may defeat a unit that costs 3 or less', () => {
  let state = table({ units1: ['cheap', 'big'], hand0: ['swu-IC27-039'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  assert.deepEqual(state.prompt!.options.map((o) => o.id), ['u10'], 'not the 5-cost')
  state = answer(state, 'u10')
  assert.equal(unit(state, 'u10'), undefined)
})

test('Bo-Katan Kryze: each enemy unit -3/-3, and an Experience token for each enemy unit defeated', () => {
  let state = table({ units0: ['small'], units1: ['cheap', 'cheap', 'small', 'big'], hand0: ['swu-SEC-051'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  while (state.prompt) state = answer(state, state.prompt.options.find((o) => o.id === 'u00')?.id ?? state.prompt.options[0].id)
  assert.equal(unit(state, 'u10'), undefined, '2/2 defeated')
  assert.equal(unit(state, 'u11'), undefined, '2/2 defeated')
  assert.equal(hpOf(state, unit(state, 'u12')!), 1, '1/4 now -2/1')
  assert.equal(powerOf(state, unit(state, 'u13')!), 2, '5/5 now 2/2')
  const xp = tokensOn(state, 'u00', 'Experience') + tokensOn(state, 'h0', 'Experience')
  assert.equal(xp, 2)
})

test('Bestial Bond creates a Beast token on a Force unit, not on another', () => {
  let state = table({ units0: ['forceUnit'], hand0: ['swu-HMW-038'] })
  state = act(state, 0, { type: 'play', card: 'h0', attachTo: 'u00' })
  assert.equal(state.players[0].units.filter((u) => u.def === 'swu-THMW-T03').length, 1)
  let other = table({ units0: ['cheap'], hand0: ['swu-HMW-038'] })
  other = act(other, 0, { type: 'play', card: 'h0', attachTo: 'u00' })
  assert.equal(other.players[0].units.filter((u) => u.def === 'swu-THMW-T03').length, 0)
})

test('Hunter: choose two, the same twice: two attacks with exhausted units, not on bases', () => {
  let state = table({ units0: ['big'], units1: ['small', 'cheap'], hand0: ['swu-HMW-035'] })
  state.players[0].units[0].exhausted = true
  state = act(state, 0, { type: 'play', card: 'h0' })
  state = answer(state, '1')
  if (state.prompt?.options.some((o) => o.id === 'u00') && state.prompt.options.length > 1) state = answer(state, 'u00')
  assert.ok(!state.prompt!.options.some((o) => o.id === 'base1'), 'no base')
  state = answer(state, 'u11')
  assert.equal(unit(state, 'u11'), undefined)
  state = answer(state, '0')
  state = answer(state, 'u00')
  assert.equal(tokensOn(state, 'u00', 'Shield'), 1)
})

test('Captain Typho: attacked, disclosing Command and Heroism heals 1 from the base', () => {
  let state = table({ units1: ['swu-SEC-098'], units0: ['cheap'] })
  state.players[1].base.damage = 3
  state.players[1].hand = [{ id: 'x1', def: 'commandHeroism' }]
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  state = answer(state, 'x1')
  assert.equal(state.players[1].base.damage, 2)
  assert.equal(state.revealed?.[1]?.cards[0], 'commandHeroism')
})

test("Captain Typho can't disclose without the icons", () => {
  let state = table({ units1: ['swu-SEC-098'], units0: ['cheap'] })
  state.players[1].base.damage = 3
  state.players[1].hand = [{ id: 'x1', def: 'command' }]
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  assert.ok(!state.prompt)
  assert.equal(state.players[1].base.damage, 3)
})

test('Mace Windu (Dropping By) gets an Experience token on attack', () => {
  let state = table({ units0: ['swu-IC27-081'] })
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' })
  assert.equal(tokensOn(state, 'u00', 'Experience'), 1)
  assert.equal(state.players[1].base.damage, 6)
})

test('Huyang may give an upgraded unit -4/-0', () => {
  let state = table({ units0: ['swu-ASH-056'], units1: ['big'] })
  state.players[1].units[0].upgrades.push({ id: 'x9', def: 'xp', owner: 1 })
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' })
  state = answer(state, 'u10')
  assert.equal(powerOf(state, unit(state, 'u10')!), 2, '5 + 1 - 4')
})

test('Overgrowth: not played for its ramp alone once the leader has deployed and died; a unit instead', () => {
  const at = (epicUsed: boolean) => {
    const state = table({ units1: ['big', 'big'], hand0: ['swu-HMW-151', 'cheap', 'big'] })
    state.players[0].resources = state.players[0].resources.slice(0, 5)
    state.players[0].leader.epicUsed = epicUsed
    return state
  }
  const pick = (s: GameState) => { const a = chooseAction(s, 0); return a?.type === 'play' ? s.players[0].hand.find((c) => c.id === a.card)?.def : a?.type }
  assert.notEqual(pick(at(true)), 'swu-HMW-151', 'its leader defeated: nothing comes sooner')
  // On 5 with an 8-cost card in hand: 6 next round anyway, the ramp brings the 8 a round sooner
  const far = at(true)
  far.players[0].hand[2] = { id: 'h2', def: 'swu-HMW-234' }
  far.players[1].units = []
  assert.equal(pick(far), 'swu-HMW-151')
  // One short of its leader's deploy (6 on 5): the ramp deploys it now, a round sooner
  const deploy = table({ leader0: 'swu-IC27-004', hand0: ['swu-HMW-151', 'big'] })
  deploy.players[0].resources = deploy.players[0].resources.slice(0, 5)
  assert.equal(pick(deploy), 'swu-HMW-151')
})
test('Overgrowth: with a Kashyyyk base, a friendly unit deals its power to an enemy unit; then resourced', () => {
  let state = table({ base0: 'kashyyyk', units0: ['big'], units1: ['cheap', 'small'], hand0: ['swu-HMW-151'] })
  const resources = state.players[0].resources.length
  state = act(state, 0, { type: 'play', card: 'h0' })
  if (state.prompt?.options.some((o) => o.id === 'u00')) state = answer(state, 'u00')
  state = answer(state, 'u11')
  assert.equal(unit(state, 'u11'), undefined)
  assert.equal(state.players[0].resources.length, resources + 1)
  assert.ok(!state.players[0].discard.some((c) => c.id === 'h0'))
  let plain = table({ units0: ['big'], units1: ['cheap'], hand0: ['swu-HMW-151'] })
  plain = act(plain, 0, { type: 'play', card: 'h0' })
  assert.equal(unit(plain, 'u10')!.damage, 0, 'no Kashyyyk base')
})

test('Obi-Wan Kenobi gains Sentinel as he is played and when a Force unit is', () => {
  let state = table({ hand0: ['swu-LOF-096', 'forceUnit'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  assert.ok(keywordsOf(state, played(state, 'Obi-Wan Kenobi')).sentinel)
  let next = table({ units0: ['swu-LOF-096'], hand0: ['cheap', 'forceUnit'] })
  next = act(next, 0, { type: 'play', card: 'h0' })
  assert.ok(!keywordsOf(next, unit(next, 'u00')!).sentinel, 'not a Force unit')
  next.active = 0
  next = act(next, 0, { type: 'play', card: 'h1' })
  assert.ok(keywordsOf(next, unit(next, 'u00')!).sentinel)
})

test('Mina Bonteri: defeated, disclosing Command, Command, Heroism draws a card', () => {
  let state = table({ units0: ['swu-SEC-094'], units1: ['big'], hand0: ['commandHeroism', 'command'] })
  state.players[0].units[0].damage = 3
  state.active = 1
  const hand = state.players[0].hand.length
  state = act(state, 1, { type: 'attack', attacker: 'u10', target: 'u00' })
  assert.deepEqual(state.prompt!.options.map((o) => o.id), ['h0', 'h1'], 'the player picks the cards')
  state = answer(state, 'h0', 'h1')
  assert.equal(state.players[0].hand.length, hand + 1)
})

test("Disclose: cards that don't show the icons together are asked for again; none skips", () => {
  let state = table({ units0: ['swu-SEC-094'], units1: ['big'], hand0: ['commandHeroism', 'command'] })
  state.players[0].units[0].damage = 3
  state.active = 1
  const hand = state.players[0].hand.length
  state = act(state, 1, { type: 'attack', attacker: 'u10', target: 'u00' })
  state = answer(state, 'h1')
  assert.ok(state.prompt, 'Command alone: asked again')
  state = answer(state)
  assert.equal(state.players[0].hand.length, hand, 'skipped: no card drawn')
  assert.equal(state.revealed?.[0], null)
})

test('T-6 Shuttle 1974: another unit +2/+2, and it may attack', () => {
  let state = table({ units0: ['swu-ASH-109', 'cheap'] })
  state = act(state, 0, { type: 'ability', source: 'u00', index: 0 })
  state = answer(state, 'u01')
  state = yes(state)
  state = answer(state, 'base1')
  assert.equal(state.players[1].base.damage, 4)
  assert.ok(unit(state, 'u00')!.exhausted)
})

test('Lost and Forgotten defeats a non-leader unit and heals 3 from your base', () => {
  let state = table({ units1: ['big'], hand0: ['swu-LAW-133'] })
  state.players[0].base.damage = 5
  state = act(state, 0, { type: 'play', card: 'h0' })
  if (state.prompt) state = answer(state, 'u10')
  assert.equal(unit(state, 'u10'), undefined)
  assert.equal(state.players[0].base.damage, 2)
})

test('Nothing Left to Fear: +2/+2, then may defeat a unit with that much power or less', () => {
  let state = table({ units0: ['cheap'], units1: ['big', 'small'], hand0: ['swu-LAW-041'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  if (state.prompt?.options.some((o) => o.id === 'u00')) state = answer(state, 'u00')
  assert.deepEqual(state.prompt!.options.map((o) => o.id), ['u00', 'u11'], '4 power or less: not the 5/5')
  state = answer(state, 'u11')
  assert.equal(unit(state, 'u11'), undefined)
})

test('Blue Leader may pay 2 to move to the ground with 2 Experience tokens', () => {
  let state = table({ hand0: ['swu-JTL-096'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  // When Played first, then Ambush on the ground
  state = answer(state, '0')
  state = yes(state)
  const leader = played(state, 'Blue Leader')
  assert.equal(leader.arena, 'ground')
  assert.equal(tokensOn(state, leader.id, 'Experience'), 2)
  assert.equal(ready(state, 0), 10 - 3 - 2)
})

// --- Kenobi Yellow Force ---
const force = (state: GameState, p: PlayerId) => !!state.force?.[p]
const attachTargets = (state: GameState) => legalActions(state, 0).flatMap((a) => (a.type === 'play' && a.attachTo ? [a.attachTo] : []))

test('Youngling Padawan: the Force is with you', () => {
  let state = table({ hand0: ['swu-LOF-193'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  assert.ok(force(state, 0))
  assert.ok(!force(state, 1))
})

test('Obi-Wan Kenobi (leader): exhaust and use the Force to give an Experience token', () => {
  let state = table({ leader0: 'swu-LOF-008', units0: ['cheap'] })
  assert.ok(!legalActions(state, 0).some((a) => a.type === 'ability'), 'no Force token: no action')
  state.force = [true, false]
  state = act(state, 0, { type: 'ability', source: 'leader', index: 0 })
  if (state.prompt) state = answer(state, 'u00')
  assert.equal(tokensOn(state, 'u00', 'Experience'), 1)
  assert.ok(!force(state, 0), 'used')
  assert.ok(state.players[0].leader.exhausted)
})

test('Crystal Caves: a friendly Force unit attacking makes the Force with you', () => {
  let state = table({ base0: 'swu-LOF-029', units0: ['cheap', 'forceUnit'] })
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' })
  assert.ok(!force(state, 0), 'not a Force unit')
  state.active = 0
  state = act(state, 0, { type: 'attack', attacker: 'u01', target: 'base' })
  assert.ok(force(state, 0))
})

test("Sabine's Lightsaber gives a Force unit Restore 2, not another; not on a Vehicle", () => {
  let state = table({ units0: ['forceUnit', 'cheap', 'fighter'], hand0: ['swu-ASH-114'] })
  assert.ok(!attachTargets(state).includes('u02'), 'no Vehicle')
  state = act(state, 0, { type: 'play', card: 'h0', attachTo: 'u00' })
  assert.equal(keywordsOf(state, unit(state, 'u00')!).restore, 2)
  let other = table({ units0: ['cheap'], hand0: ['swu-ASH-114'] })
  other = act(other, 0, { type: 'play', card: 'h0', attachTo: 'u00' })
  assert.ok(!keywordsOf(other, unit(other, 'u00')!).restore)
})

test('Gaderffii Stick attaches only to a unit with 3 or less power', () => {
  const state = table({ units0: ['cheap', 'big'], hand0: ['swu-HMW-235'] })
  assert.deepEqual(attachTargets(state), ['u00'])
})

test('Unsanctioned Patrol (Support): another unit attacks with Saboteur, past a Sentinel', () => {
  let state = table({ units0: ['fighter'], units1: ['swu-ASH-109'], hand0: ['swu-ASH-222'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  state = answer(state, 'u00')
  // Saboteur: the base, though T-6 Shuttle is a Sentinel
  assert.ok(state.prompt!.options.some((o) => o.id === 'base1'))
  state = answer(state, 'base1')
  assert.equal(state.players[1].base.damage, 2)
})

test('Yellow Aces Bomber (Support): an upgraded supported unit deals 2 more to a base', () => {
  let state = table({ units0: ['fighter'], hand0: ['swu-ASH-253'] })
  state.players[0].units[0].upgrades.push({ id: 'x1', def: 'xp', owner: 0 })
  state = act(state, 0, { type: 'play', card: 'h0' })
  state = answer(state, 'u00')
  state = answer(state, 'base1')
  if (state.prompt) state = answer(state, 'base1')
  assert.equal(state.players[1].base.damage, 3 + 2)
})

test("Beguile returns an enemy unit that costs 6 or less to its owner's hand", () => {
  let state = table({ units1: ['big', 'swu-HMW-124'], hand0: ['swu-SEC-233'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  assert.deepEqual(state.prompt!.options.map((o) => o.id), ['u10'], 'not the 7-cost')
  state = answer(state, 'u10')
  assert.ok(state.players[1].hand.some((c) => c.id === 'u10'))
})

test('Maz Kanata: a Force unit may attack with +2/+0', () => {
  let state = table({ units0: ['forceUnit', 'cheap'], hand0: ['swu-LOF-111'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  assert.deepEqual(state.prompt!.options.map((o) => o.id), ['u00'])
  state = answer(state, 'u00')
  state = answer(state, 'base1')
  assert.equal(state.players[1].base.damage, 4)
})

test('Vernestra Rwoh (We Should Handle This Ourselves): a unit from the discard pile under the deck, its When Played hers', () => {
  let state = table({ units0: ['cheap'], hand0: ['swu-HMW-048'] })
  state.players[0].discard = [{ id: 'd1', def: 'swu-IC27-079' }, { id: 'd2', def: 'big' }]
  state = act(state, 0, { type: 'play', card: 'h0' })
  state = answer(state, 'd1')
  assert.equal(state.players[0].deck.at(-1)!.id, 'd1')
  // Qui-Gon's When Played, as hers: another friendly unit +2/+2
  if (state.prompt) state = answer(state, 'u00')
  assert.equal(powerOf(state, unit(state, 'u00')!), 4)
})

test('Queen Amidala: 2 Spy tokens, and one defeated to prevent lethal damage to her', () => {
  let state = table({ units1: ['big'], hand0: ['swu-SEC-101'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  const spies = state.players[0].units.filter((u) => state.defs[u.def].name === 'Spy')
  assert.equal(spies.length, 2)
  state.active = 1
  state = act(state, 1, { type: 'attack', attacker: 'u10', target: 'h0' })
  if (state.prompt) state = answer(state, spies[0].id)
  assert.equal(unit(state, 'h0')!.damage, 0)
  assert.equal(state.players[0].units.filter((u) => state.defs[u.def].name === 'Spy').length, 1)
})

test('Jyn Erso exhausts an enemy unit', () => {
  let state = table({ units1: ['big'], hand0: ['swu-LAW-067'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  state = answer(state, '1')
  if (state.prompt) state = answer(state, 'u10')
  assert.ok(unit(state, 'u10')!.exhausted)
})

test('Luminara Unduli: playing a unit lets a unit attack with +2/+0', () => {
  let state = table({ units0: ['swu-HMW-124', 'cheap'], hand0: ['small'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  state = answer(state, 'u01')
  state = answer(state, 'base1')
  assert.equal(state.players[1].base.damage, 4)
})

test('Sol gains Sentinel on attack', () => {
  let state = table({ units0: ['swu-HMW-210'] })
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' })
  assert.ok(keywordsOf(state, unit(state, 'u00')!).sentinel)
})

test('Vernestra Rwoh (Precocious Knight) may use the Force to ready herself', () => {
  let state = table({ hand0: ['swu-LOF-195'] })
  state.force = [true, false]
  state = act(state, 0, { type: 'play', card: 'h0' })
  state = yes(state)
  assert.ok(!unit(state, 'h0')!.exhausted)
  assert.ok(!force(state, 0))
})

test('Luke Skywalker enters play ready in the first round only', () => {
  let state = table({ hand0: ['swu-HMW-208'] })
  state.round = 1
  state = act(state, 0, { type: 'play', card: 'h0' })
  assert.ok(!unit(state, 'h0')!.exhausted)
  let later = table({ hand0: ['swu-HMW-208'] })
  later.round = 2
  later = act(later, 0, { type: 'play', card: 'h0' })
  assert.ok(unit(later, 'h0')!.exhausted)
})

test('Haymaker: an Experience token, then that much damage to an enemy unit in the same arena', () => {
  let state = table({ units0: ['cheap'], units1: ['big'], hand0: ['swu-LAW-168'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  if (state.prompt?.options.some((o) => o.id === 'u00')) state = answer(state, 'u00')
  if (state.prompt) state = answer(state, 'u10')
  assert.equal(unit(state, 'u10')!.damage, 3)
})

test('The Will of the Force: returns a unit, and with the Force its owner discards at random', () => {
  let state = table({ units1: ['big'], hand0: ['swu-LOF-227'] })
  state.force = [true, false]
  state.players[1].hand = [{ id: 'x1', def: 'small' }]
  state = act(state, 0, { type: 'play', card: 'h0' })
  state = answer(state, 'u10')
  state = yes(state)
  assert.equal(state.players[1].hand.length, 1, 'the unit back, one card discarded')
  assert.equal(state.players[1].discard.length, 1)
})

// --- Wicket Green ---

test('Wicket (leader): a friendly unit attacking a costlier unit may exhaust him to draw', () => {
  let state = table({ leader0: 'swu-HMW-014', units0: ['cheap'], units1: ['big'] })
  const hand = state.players[0].hand.length
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  state = yes(state)
  assert.equal(state.players[0].hand.length, hand + 1)
  assert.ok(state.players[0].leader.exhausted)
  // Attacking a cheaper unit: nothing asked
  let cheaper = table({ leader0: 'swu-HMW-014', units0: ['big'], units1: ['cheap'] })
  cheaper = act(cheaper, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  assert.ok(!cheaper.players[0].leader.exhausted)
  assert.ok(!cheaper.prompt || !/Wicket/.test(cheaper.prompt.text))
})

test('Wicket (leader unit): On Attack, with a unit costing 3 or less, draw a card', () => {
  let state = table({ leader0: 'swu-HMW-014', units0: ['cheap'] })
  state.players[0].leader.deployed = true
  state.players[0].units.push({ id: 'lw', def: 'swu-HMW-014', owner: 0, arena: 'ground', damage: 0, exhausted: false, upgrades: [], leader: true } as UnitState)
  const hand = state.players[0].hand.length
  state = act(state, 0, { type: 'attack', attacker: 'lw', target: 'base' })
  assert.equal(state.players[0].hand.length, hand + 1)
})

test('Rebellious Hammerhead deals damage equal to the cards in hand', () => {
  let state = table({ units1: ['big'], hand0: ['swu-JTL-153', 'small', 'small', 'small'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  state = answer(state, 'u10')
  assert.equal(unit(state, 'u10')!.damage, 3)
})

test("Sabine's Masterpiece: each aspect among friendly units adds its effect", () => {
  let state = table({ units0: ['swu-JTL-250', 'vigilant', 'aggressive'], units1: ['big'] })
  state.players[0].base.damage = 4
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' })
  state = answer(state, 'base0')
  state = answer(state, 'u10')
  assert.equal(state.players[0].base.damage, 2, 'Vigilance: heal 2')
  assert.equal(unit(state, 'u10')!.damage, 1, 'Aggression: 1 damage')
  assert.equal(state.players[1].base.damage, 3)
})

test('Verdant Fortress: on the base, friendly units gain Raid 1', () => {
  let state = table({ units0: ['cheap'], units1: ['small'], hand0: ['swu-HMW-126'] })
  state = act(state, 0, { type: 'play', card: 'h0', attachTo: 'base0' })
  assert.equal(state.players[0].base.upgrades?.length, 1)
  assert.equal(keywordsOf(state, unit(state, 'u00')!).raid, 1)
  assert.ok(!keywordsOf(state, unit(state, 'u10')!).raid)
})

test('Outer Rim Constable may defeat an upgrade', () => {
  let state = table({ units1: ['big'], hand0: ['swu-SEC-163'] })
  unit(state, 'u10')!.upgrades.push({ id: 'k1', def: 'shield', owner: 1 })
  state = act(state, 0, { type: 'play', card: 'h0' })
  state = answer(state, 'k1')
  assert.equal(unit(state, 'u10')!.upgrades.length, 0)
})

test('Emerie Karr: 1 damage to a friendly ground unit makes the next unit cost 1 less', () => {
  let state = table({ units0: ['small'], hand0: ['swu-HMW-130', 'big'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  state = answer(state, 'u00')
  assert.equal(unit(state, 'u00')!.damage, 1)
  assert.equal(ready(state, 0), 9)
  state.active = 0
  state = act(state, 0, { type: 'play', card: 'h1' })
  assert.equal(ready(state, 0), 5, 'the 5-cost unit for 4')
})

test('Ryyk Blademaster gains Ambush and Overwhelm with 6 or more resources', () => {
  const state = table({ units0: ['swu-HMW-118'] })
  const k = keywordsOf(state, unit(state, 'u00')!)
  assert.ok(k.ambush && k.overwhelm)
  state.players[0].resources = state.players[0].resources.slice(0, 5)
  assert.ok(!keywordsOf(state, unit(state, 'u00')!).overwhelm)
})

test('Figure of Unity: only on a unique unit; while it is ready, other friendly units gain Overwhelm, Raid 1 and Restore 1', () => {
  let state = table({ units0: ['swu-ASH-034', 'cheap'], hand0: ['swu-SEC-104'] })
  const onto = legalActions(state, 0).flatMap((a) => (a.type === 'play' && a.card === 'h0' && a.attachTo ? [a.attachTo] : []))
  assert.deepEqual(onto, ['u00'], 'only on the unique unit')
  state = act(state, 0, { type: 'play', card: 'h0', attachTo: 'u00' })
  assert.equal(unit(state, 'u00')!.upgrades.length, 1)
  const k = keywordsOf(state, unit(state, 'u01')!)
  assert.ok(k.overwhelm && k.raid === 1 && k.restore === 1)
  assert.ok(!keywordsOf(state, unit(state, 'u00')!).overwhelm, 'not the unit it is on')
  unit(state, 'u00')!.exhausted = true
  assert.ok(!keywordsOf(state, unit(state, 'u01')!).overwhelm)
})

test("Wicket (Yub Nub!) can't attack bases", () => {
  const state = table({ units0: ['swu-ASH-034'], units1: ['small'] })
  const targets = legalActions(state, 0)
    .filter((a) => a.type === 'attack' && a.attacker === 'u00')
    .map((a) => (a as { target: string }).target)
  assert.deepEqual(targets, ['u10'])
})

test('Nightfall: 1 damage, then with an Endor base an attack with +2/+0', () => {
  let state = table({ base0: 'endor', units0: ['cheap'], units1: ['big'], hand0: ['swu-HMW-193'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  if (state.prompt && /Nightfall: deal/.test(state.prompt.text)) state = answer(state, 'u10')
  state = answer(state, 'u00')
  state = answer(state, 'base1')
  assert.equal(unit(state, 'u10')!.damage, 1)
  assert.equal(state.players[1].base.damage, 4)
})

test('Adamant Ewoks: with another Ewok, 1 damage to a base and 1 to an enemy unit', () => {
  let state = table({ units0: ['swu-HMW-045'], units1: ['big'], hand0: ['swu-HMW-177'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  state = yes(state)
  state = answer(state, 'base1')
  if (state.prompt) state = answer(state, 'u10')
  assert.equal(state.players[1].base.damage, 1)
  assert.equal(unit(state, 'u10')!.damage, 1)
})

test('Migs Mayfeld deals 1 damage to the defender on attack, 2 when upgraded', () => {
  let state = table({ units0: ['swu-ASH-168'], units1: ['wall'] })
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  assert.equal(unit(state, 'u10')!.damage, 3, '1, then 2 combat damage')
  let up = table({ units0: ['swu-ASH-168'], units1: ['wall'] })
  unit(up, 'u00')!.upgrades.push({ id: 'k1', def: 'xp', owner: 0 })
  up = act(up, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  assert.equal(unit(up, 'u10')!.damage, 5, '2, then 3 combat damage')
})

test('Red Five may deal 2 damage to a damaged unit on attack', () => {
  let state = table({ units0: ['swu-JTL-151'], units1: ['big'] })
  unit(state, 'u10')!.damage = 1
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' })
  state = answer(state, 'u10')
  assert.equal(unit(state, 'u10')!.damage, 3)
})

test('Logray: another friendly unit costing 3 or less is dealt damage, 1 damage to an enemy unit', () => {
  let state = table({ units0: ['swu-HMW-045', 'cheap'], units1: ['big'] })
  state = act(state, 0, { type: 'attack', attacker: 'u01', target: 'u10' })
  state = answer(state, 'u10')
  assert.equal(unit(state, 'u10')!.damage, 3, '2 combat, 1 from Logray')
})

test('Karis Nemik: defeated, disclose Aggression Heroism for a ready Spy token', () => {
  let state = table({ units0: ['swu-SEC-148'], units1: ['big'], hand0: ['aggressionHeroism'] })
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  state = answer(state, 'h0')
  const spy = state.players[0].units.find((u) => state.defs[u.def].name === 'Spy')
  assert.ok(spy && !spy.exhausted)
})

test('Leia Organa: playing another unit costing 3 or less heals 1 from the base', () => {
  let state = table({ units0: ['swu-HMW-115'], hand0: ['cheap', 'big'] })
  state.players[0].base.damage = 3
  state = act(state, 0, { type: 'play', card: 'h0' })
  assert.equal(state.players[0].base.damage, 2)
  state.active = 0
  state = act(state, 0, { type: 'play', card: 'h1' })
  assert.equal(state.players[0].base.damage, 2, 'not for a 5-cost unit')
})

test('Reckless Sacrifice: discard a unit, 5 damage to a unit that costs more', () => {
  let state = table({ units1: ['wall'], hand0: ['swu-ASH-163', 'small'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  if (state.prompt?.options.some((o) => o.id === 'h1')) state = answer(state, 'h1')
  if (state.prompt) state = answer(state, 'u10')
  assert.equal(state.players[0].discard.filter((c) => c.def === 'small').length, 1)
  assert.equal(unit(state, 'u10')!.damage, 5)
})

// --- Veiled Icons Greef ---

test('Greef Karga (leader): exhaust him as you play a unit, an Advantage token on it until its attack ends', () => {
  let state = table({ leader0: 'swu-ASH-017', hand0: ['cheap'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  state = yes(state)
  const played = state.players[0].units.find((u) => u.def === 'cheap')!
  assert.equal(tokensOn(state, played.id, 'Advantage'), 1)
  assert.equal(powerOf(state, played), 3, '+1/+0')
  assert.equal(hpOf(state, played), 2)
  assert.ok(state.players[0].leader.exhausted)
  played.exhausted = false
  state.active = 0
  state = act(state, 0, { type: 'attack', attacker: played.id, target: 'base' })
  assert.equal(state.players[1].base.damage, 3)
  assert.equal(tokensOn(state, played.id, 'Advantage'), 0, 'defeated as its attack ends')
})

test('Advantage token: defeated as the unit it is on defends', () => {
  let state = table({ units0: ['cheap'], units1: ['wall'] })
  state.players[1].units[0].upgrades.push({ id: 'k1', def: 'advantage', owner: 1 })
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  assert.equal(tokensOn(state, 'u10', 'Advantage'), 0)
})

test("Anakin's Podracer: the phase's first attacker deals its combat damage first", () => {
  let state = table({ units0: ['swu-LAW-219', 'cheap'], units1: ['cheap', 'cheap'] })
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  assert.ok(unit(state, 'u00'), 'it defeats the 2/2 before it strikes back')
  assert.equal(unit(state, 'u00')!.damage, 0)
  state = table({ units0: ['swu-LAW-219', 'cheap'], units1: ['cheap', 'cheap'] })
  state = act(state, 0, { type: 'attack', attacker: 'u01', target: 'base' })
  state.active = 0
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  assert.equal(unit(state, 'u00'), undefined, 'after another unit attacked, the two trade')
})

test('Sabine Wren: her Shield token attaching lets her exhaust a ground unit, once', () => {
  let state = table({ units1: ['big'], hand0: ['swu-ASH-208'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  assert.equal(state.prompt?.text.startsWith('Sabine Wren'), true)
  state = answer(state, 'u10')
  assert.ok(unit(state, 'u10')!.exhausted)
  assert.equal(state.prompt, null)
})

test('Liberty: exhaust an enemy unit, its upgrades costing 4 or less back to hand (tokens set aside)', () => {
  let state = table({ units1: ['big'], hand0: ['swu-LAW-224'] })
  const big = state.players[1].units[0]
  big.upgrades.push({ id: 'g1', def: 'swu-ASH-114', owner: 1 }, { id: 'k1', def: 'xp', owner: 1 })
  state = act(state, 0, { type: 'play', card: 'h0' })
  if (state.prompt) state = answer(state, 'u10')
  assert.ok(unit(state, 'u10')!.exhausted)
  assert.equal(unit(state, 'u10')!.upgrades.length, 0)
  assert.ok(state.players[1].hand.some((c) => c.id === 'g1'), 'the lightsaber back to its hand')
  assert.ok(!state.players[1].hand.some((c) => c.id === 'k1'), 'the Experience token set aside')
})

test('Kelleran Beq: +1/+0 for each other unit with 0 power', () => {
  const state = table({ units0: ['swu-ASH-206', 'spy'], units1: ['spy', 'big'] })
  assert.equal(powerOf(state, unit(state, 'u00')!), 5)
})

test('Han Solo (Has His Moments): played as a pilot, the Vehicle may attack', () => {
  let state = table({ units0: ['fighter'], hand0: ['swu-JTL-203'] })
  state = act(state, 0, { type: 'play', card: 'h0', attachTo: 'u00', pilot: true })
  state = yes(state)
  if (state.prompt) state = answer(state, 'base1')
  assert.equal(state.players[1].base.damage, 4, '2 power +2 from Han')
})

test('Greef Karga (leader), AI: an Ambush that defeats its target goes first, the token kept after', () => {
  // Kelleran Beq 3/5 defeats a 2/2 without the +1: Ambush first, the Advantage token stays
  let state = table({ leader0: 'swu-ASH-017', units1: ['cheap'], hand0: ['swu-ASH-206'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  for (let i = 0; i < 6 && state.prompt; i++) state = act(state, 0, chooseAction(state, 0)!)
  const kelleran = state.players[0].units.find((u) => u.def === 'swu-ASH-206')!
  assert.equal(unit(state, 'u10'), undefined, 'the 2/2 is defeated')
  assert.equal(tokensOn(state, kelleran.id, 'Advantage'), 1, 'the token is still on it')
})

test('Greef Karga (leader), AI: the token goes first when the +1 is what defeats the Ambush target', () => {
  // Kelleran Beq 3/5 needs 4 power for a 4-HP unit
  let state = table({ leader0: 'swu-ASH-017', units1: ['small'], hand0: ['swu-ASH-206'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  for (let i = 0; i < 6 && state.prompt; i++) state = act(state, 0, chooseAction(state, 0)!)
  assert.equal(unit(state, 'u10'), undefined, 'the 1/4 is defeated with the +1')
})

test('Sabine Wren with Greef Karga: her Shield token and the Advantage token are two triggers, two units exhausted', () => {
  let state = table({ leader0: 'swu-ASH-017', units1: ['big', 'cheap'], hand0: ['swu-ASH-208'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  for (let i = 0; i < 8 && state.prompt; i++) state = act(state, 0, chooseAction(state, 0)!)
  assert.ok(unit(state, 'u10')!.exhausted && unit(state, 'u11')!.exhausted)
})

test("Cunning Ploy, AI: discards the opponent's card whose play would help them most, now if they can pay", () => {
  const ploy = (foeReady: number) => {
    let state = table({ units0: ['cheap'], units1: ['cheap'], hand0: ['swu-IC27-168'] })
    state.players[1].hand = [
      { id: 'f0', def: 'small' },
      { id: 'f1', def: 'big' },
    ]
    state.players[1].resources.forEach((r, i) => (r.exhausted = i >= foeReady))
    state = act(state, 0, { type: 'play', card: 'h0' })
    assert.equal(state.prompt?.text.startsWith('Cunning Ploy: you may discard'), true)
    state = act(state, 0, chooseAction(state, 0)!)
    return state.players[1].discard.map((c) => c.id)
  }
  assert.deepEqual(ploy(10), ['f1'], 'the 5/5 they can play now')
  assert.deepEqual(ploy(1), ['f0'], 'with 1 resource ready, the 1/4 they can play now')
  assert.deepEqual(ploy(0), ['f1'], 'with none ready, the 5/5 they could play next turn')
})

test('Han Solo (Has His Moments): too dear as a unit, still played as a pilot for his Piloting cost', () => {
  const state = table({ units0: ['fighter'], hand0: ['swu-JTL-203'] })
  state.players[0].resources.forEach((r, i) => (r.exhausted = i >= 2))
  const plays = legalActions(state, 0).filter((a) => a.type === 'play')
  assert.deepEqual(plays, [{ type: 'play', card: 'h0', attachTo: 'u00', pilot: true }])
})

test('AI: Han Solo for his Piloting cost on a ready Yellow Aces Bomber, its upgrade, attacks for 2 + 2 and 2 more', () => {
  let state = table({ units0: ['swu-ASH-253', 'cheap'], hand0: ['swu-JTL-203', 'cheap'] })
  state.players[0].resources.forEach((r, i) => (r.exhausted = i >= 2))
  const move = chooseAction(state, 0)!
  assert.deepEqual(move, { type: 'play', card: 'h0', attachTo: 'u00', pilot: true })
  state = act(state, 0, move)
  for (let i = 0; i < 8 && state.prompt; i++) state = act(state, 0, chooseAction(state, 0)!)
  assert.equal(state.players[1].base.damage, 6)
})

test("Han Solo (Has His Moments): piloting a ground Vehicle too, Anakin's Podracer", () => {
  let state = table({ units0: ['swu-LAW-219'], hand0: ['swu-JTL-203'] })
  state.players[0].resources.forEach((r, i) => (r.exhausted = i >= 2))
  const plays = legalActions(state, 0).filter((a) => a.type === 'play')
  assert.deepEqual(plays, [{ type: 'play', card: 'h0', attachTo: 'u00', pilot: true }])
  state = act(state, 0, plays[0])
  state = yes(state)
  if (state.prompt) state = answer(state, 'base1')
  assert.equal(state.players[1].base.damage, 5, '3 power +2 from Han')
})

test('Cunning Ploy, AI: exhausts a ready healer (Restore 2) before a bigger unit', () => {
  let state = table({ units0: ['cheap'], units1: ['healer', 'brute'], hand0: ['swu-IC27-168'] })
  state.players[1].hand = []
  state = act(state, 0, { type: 'play', card: 'h0' })
  for (let i = 0; i < 4 && state.prompt; i++) state = act(state, 0, chooseAction(state, 0)!)
  assert.ok(unit(state, 'u10')!.exhausted, 'the 3-power Restore 2 unit')
  assert.ok(!unit(state, 'u11')!.exhausted, 'not the 5-power one')
})

test('Luke Skywalker (I Have to Face Him): 8 cards in the starting hand, 6 for the other player', () => {
  let state = createGame({
    seed: 3,
    defs,
    decks: [
      { name: 'One', leader: 'swu-IC27-006', base: 'plain', deck: Array(20).fill('big') },
      { name: 'Two', leader: 'leader', base: 'plain', deck: Array(20).fill('big') },
    ],
  })
  state = act(state, state.chooser, { type: 'first', goFirst: true })
  assert.equal(state.players[0].hand.length, 8)
  assert.equal(state.players[1].hand.length, 6)
})

test('Luke Skywalker (unit side), AI: discards a card for +2/+0 when it lets him defeat the defender', () => {
  let state = table({ leader0: 'swu-IC27-006', units1: ['big'], hand0: ['cheap', 'cheap'] })
  state.players[0].units.push({ id: 'luke', def: 'swu-IC27-006', owner: 0, arena: 'ground', damage: 0, exhausted: false, upgrades: [], leader: true })
  state.players[0].leader.deployed = true
  state = act(state, 0, { type: 'attack', attacker: 'luke', target: 'u10' })
  for (let i = 0; i < 4 && state.prompt; i++) state = act(state, 0, chooseAction(state, 0)!)
  assert.equal(state.players[0].hand.length, 1, 'one card discarded')
  assert.ok(!unit(state, 'u10'), '4 + 2 defeats the 5-HP unit')
})

test('Tantive IV: each other friendly Rebel unit gains Raid 2 and Saboteur, not itself or the others', () => {
  const state = table({ units0: ['swu-IC27-160', 'rebel', 'cheap'], units1: ['rebel'] })
  assert.deepEqual([keywordsOf(state, unit(state, 'u01')!).raid, keywordsOf(state, unit(state, 'u01')!).saboteur], [2, true])
  assert.ok(!keywordsOf(state, unit(state, 'u00')!).raid, 'not Tantive IV itself')
  assert.ok(!keywordsOf(state, unit(state, 'u02')!).raid, 'not a non-Rebel')
  assert.ok(!keywordsOf(state, unit(state, 'u10')!).raid, "not the opponent's Rebel")
})

test('Rebel Operation: 1 less for each friendly Rebel unit and a Rebel leader; draws 2', () => {
  let state = table({ leader0: 'swu-IC27-006', units0: ['rebel', 'rebel', 'cheap'], hand0: ['swu-HMW-173'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  assert.equal(ready(state, 0), 9, '4 less 3 (two Rebel units, the Rebel leader)')
  assert.equal(state.players[0].hand.length, 2)
})

test('Hera Syndulla: playing another Rebel card deals 1 damage to a base; a non-Rebel card does not', () => {
  let state = table({ units0: ['swu-IC27-117'], hand0: ['rebel', 'cheap'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  if (state.prompt) state = answer(state, 'base1')
  assert.equal(state.players[1].base.damage, 1)
  state.active = 0
  state = act(state, 0, { type: 'play', card: 'h1' })
  assert.equal(state.players[1].base.damage, 1)
})

test('Bold Resistance, AI: +2/+0 on the ready units that share a trait, not the exhausted ones', () => {
  let state = table({ units0: ['rebel', 'rebel', 'swu-IC27-117', 'forceUnit'], hand0: ['swu-TWI-153'] })
  unit(state, 'u01')!.exhausted = true
  state = act(state, 0, { type: 'play', card: 'h0' })
  for (let i = 0; i < 4 && state.prompt; i++) state = act(state, 0, chooseAction(state, 0)!)
  assert.equal(powerOf(state, unit(state, 'u00')!), 4)
  assert.equal(powerOf(state, unit(state, 'u02')!), 6)
  assert.equal(powerOf(state, unit(state, 'u03')!), 2, 'not a Rebel')
})

test('Bold Resistance, AI: not played when no unit can still attack', () => {
  const state = table({ units0: ['rebel', 'rebel'], hand0: ['swu-TWI-153'] })
  for (const u of state.players[0].units) u.exhausted = true
  const move = chooseAction(state, 0)!
  assert.notDeepEqual(move, { type: 'play', card: 'h0' })
})

test("I've Got A Bad Feeling, AI: an enemy unit back to hand, a Shield on a friendly unit", () => {
  let state = table({ units0: ['cheap'], units1: ['big'], hand0: ['swu-IC27-166'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  for (let i = 0; i < 4 && state.prompt; i++) state = act(state, state.prompt.player, chooseAction(state, state.prompt.player)!)
  assert.equal(state.players[1].units.length, 0, 'the enemy unit returned')
  assert.equal(tokensOn(state, 'u00', 'Shield'), 1)
})

test('Exploit Confidence: only a non-leader unit with 6 or more power returns', () => {
  let state = table({ units0: ['cheap'], units1: ['big', 'huge'], hand0: ['swu-HMW-238'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  if (state.prompt) state = act(state, 0, chooseAction(state, 0)!)
  assert.deepEqual(state.players[1].units.map((u) => u.def), ['big'], 'the 7-power unit returned, the 5-power one stays')
})

test('Alphabet Squadron U-Wing: an Advantage token on a unit as the regroup phase starts', () => {
  let state = table({ units0: ['swu-ASH-159', 'big'] })
  state = act(state, 0, { type: 'pass' })
  state = act(state, 1, { type: 'pass' })
  for (let i = 0; i < 4 && state.prompt; i++) state = act(state, state.prompt.player, chooseAction(state, state.prompt.player)!)
  const total = state.players[0].units.reduce((n, u) => n + tokensOn(state, u.id, 'Advantage'), 0)
  assert.equal(total, 1)
})

test('Ezra Bridger (leader): 3 or more combat damage to a base, exhausted for an Advantage token on a different unit', () => {
  let state = table({ leader0: 'swu-ASH-013', units0: ['cheap', 'big'] })
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' })
  for (let i = 0; i < 4 && state.prompt; i++) state = act(state, 0, chooseAction(state, 0)!)
  assert.equal(tokensOn(state, 'u01', 'Advantage'), 0, '2 damage: nothing')
  state.active = 0
  state = act(state, 0, { type: 'attack', attacker: 'u01', target: 'base' })
  for (let i = 0; i < 4 && state.prompt; i++) state = act(state, 0, chooseAction(state, 0)!)
  assert.equal(tokensOn(state, 'u00', 'Advantage'), 1, '5 damage: the token on the other unit')
  assert.equal(state.players[0].leader.exhausted, true)
})

test('Cham Syndulla: fewer resources than the opponent, the top card of the deck resourced', () => {
  let state = table({ hand0: ['swu-JTL-164', 'swu-JTL-164'] })
  state.players[0].resources = state.players[0].resources.slice(0, 8)
  state = act(state, 0, { type: 'play', card: 'h0' })
  if (state.prompt) state = yes(state)
  assert.equal(state.players[0].resources.length, 9)
  state.active = 0
  state.players[0].resources.forEach((r) => (r.exhausted = false))
  state = act(state, 0, { type: 'play', card: 'h1' })
  assert.equal(state.players[0].resources.length, 9, 'not fewer any more')
})

test('Millennium Falcon (Get Out And Push): 2 Pilots, +1/+0 for each', () => {
  let state = table({ units0: ['swu-JTL-249'], hand0: ['swu-JTL-203', 'wingman', 'wingman'] })
  assert.equal(powerOf(state, unit(state, 'u00')!), 3)
  state = act(state, 0, { type: 'play', card: 'h0', attachTo: 'u00', pilot: true })
  while (state.prompt) state = answer(state, 'no')
  state.active = 0
  assert.ok(legalActions(state, 0).some((a) => a.type === 'play' && a.attachTo === 'u00'), 'room for a second Pilot')
  state = act(state, 0, { type: 'play', card: 'h1', attachTo: 'u00', pilot: true })
  while (state.prompt) state = answer(state, 'no')
  state.active = 0
  assert.equal(powerOf(state, unit(state, 'u00')!), 3 + 2 + 1 + 2, '+2 from Han, +1 from the other, +1 for each Pilot')
  assert.ok(!legalActions(state, 0).some((a) => a.type === 'play' && a.card === 'h2' && a.attachTo === 'u00'), 'no third')
})

test('A Vehicle takes 1 Pilot only', () => {
  const state = table({ units0: ['fighter'], hand0: ['swu-JTL-203', 'swu-JTL-203'] })
  const next = act(state, 0, { type: 'play', card: 'h0', attachTo: 'u00', pilot: true })
  let s2 = next
  while (s2.prompt) s2 = answer(s2, 'no')
  s2.active = 0
  assert.ok(!legalActions(s2, 0).some((a) => a.type === 'play' && a.attachTo === 'u00'))
})

test('Migs Mayfeld: 1 damage to the defending unit as he attacks, 2 when upgraded', () => {
  let state = table({ units0: ['swu-ASH-168'], units1: ['brute'] })
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  assert.equal(unit(state, 'u10')!.damage, 1 + 2)
  state = table({ units0: ['swu-ASH-168'], units1: ['brute'] })
  state.players[0].units[0].upgrades.push({ id: 'x1', def: 'xp', owner: 0 } as never)
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  assert.equal(unit(state, 'u10')!.damage, 2 + 3)
})

test("Knight's Saber: only on a Jedi unit that isn't a Vehicle", () => {
  const state = table({ units0: ['forceUnit', 'cheap', 'jediFighter'], hand0: ['swu-LOF-151'] })
  const onto = legalActions(state, 0).flatMap((a) => (a.type === 'play' && a.card === 'h0' && a.attachTo ? [a.attachTo] : []))
  assert.ok(onto.includes('u00'), 'the Jedi')
  assert.ok(!onto.includes('u01'), 'not a Jedi')
  assert.ok(!onto.includes('u02'), 'a Jedi Vehicle')
})

test('Maarva Andor: defeated, an Experience token on each other friendly Rebel unit', () => {
  let state = table({ units0: ['swu-SEC-252', 'rebel', 'cheap'], units1: ['huge'] })
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  assert.equal(unit(state, 'u00'), undefined)
  assert.equal(tokensOn(state, 'u01', 'Experience'), 1, 'the Rebel')
  assert.equal(tokensOn(state, 'u02', 'Experience'), 0, 'not a Rebel')
})

test('Millennium Falcon (Dodging Patrols), AI: -2/-0 on the space unit it attacks, +2/+0 on a ready ground unit', () => {
  let state = table({ units0: ['swu-LAW-068', 'cheap'], units1: ['ship'] })
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  for (let i = 0; i < 4 && state.prompt; i++) state = act(state, 0, chooseAction(state, 0)!)
  assert.equal(unit(state, 'u00')!.damage, 1, '3 power -2 back')
  assert.equal(powerOf(state, unit(state, 'u01')!), 4)
})

test('Tech: dealt damage and survives, may exhaust a unit; the AI picks a ready enemy', () => {
  let state = table({ units0: ['swu-HMW-211'], units1: ['cheap', 'big'] })
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  for (let i = 0; i < 4 && state.prompt; i++) state = act(state, 0, chooseAction(state, 0)!)
  assert.equal(unit(state, 'u00')!.damage, 2)
  assert.equal(unit(state, 'u11')!.exhausted, true, 'the 5/5 exhausted')
  // Defeated: nothing
  state = table({ units0: ['swu-HMW-211'], units1: ['huge', 'big'] })
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  assert.ok(!state.prompt)
  assert.equal(unit(state, 'u11')!.exhausted, false)
})

test('Cinta Kaz: played, another unit may attack', () => {
  let state = table({ units0: ['big'], hand0: ['swu-SEC-172'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  for (let i = 0; i < 4 && state.prompt; i++) state = act(state, 0, chooseAction(state, 0)!)
  assert.equal(state.players[1].base.damage, 5, 'the 5/5 attacked the base')
  assert.equal(unit(state, 'u00')!.exhausted, true)
})

test('Adi Gallia: an opponent plays an event, 1 damage to their base; a unit, nothing', () => {
  let state = table({ units0: ['swu-LOF-142'] })
  state.active = 1
  state.players[1].hand = [{ id: 'e1', def: 'enemyEvent' }, { id: 'e2', def: 'cheap' }]
  state.players[1].resources.forEach((r) => (r.exhausted = false))
  state = act(state, 1, { type: 'play', card: 'e1' })
  assert.equal(state.players[1].base.damage, 1)
  state.active = 1
  state = act(state, 1, { type: 'play', card: 'e2' })
  assert.equal(state.players[1].base.damage, 1)
})

test('Bail Organa, AI: with 3 cards in hand, the cheapest discarded for a Spy token', () => {
  let state = table({ units0: ['swu-SEC-198'], hand0: ['big', 'cheap', 'huge'] })
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' })
  for (let i = 0; i < 4 && state.prompt; i++) state = act(state, 0, chooseAction(state, 0)!)
  assert.deepEqual(state.players[0].discard.map((c) => c.def), ['cheap'])
  assert.ok(state.players[0].units.some((u) => state.defs[u.def].name === 'Spy'))
})

test('Black One: +1/+0 while upgraded; 1 damage on attack with Poe Dameron', () => {
  let state = table({ units0: ['swu-JTL-147', 'swu-IC27-115'], units1: ['ship'] })
  assert.equal(powerOf(state, unit(state, 'u00')!), 2)
  state.players[0].units[0].upgrades.push({ id: 'x1', def: 'xp', owner: 0 } as never)
  assert.equal(powerOf(state, unit(state, 'u00')!), 4, '+1 Experience, +1 upgraded')
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' })
  for (let i = 0; i < 4 && state.prompt; i++) state = act(state, 0, chooseAction(state, 0)!)
  assert.equal(unit(state, 'u10')!.damage, 1)
})

test("Mando's N-1 Starfighter: the leader exhausted for +2/+0", () => {
  let state = table({ units0: ['swu-ASH-203'] })
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' })
  for (let i = 0; i < 4 && state.prompt; i++) state = act(state, 0, chooseAction(state, 0)!)
  assert.equal(state.players[1].base.damage, 3)
  assert.equal(state.players[0].leader.exhausted, true)
})

test('Poe Dameron (Hero of the Resistance): +1/+0 for each other Resistance card played', () => {
  let state = table({ units0: ['swu-IC27-115'], hand0: ['resistance', 'cheap'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  state.active = 0
  state = act(state, 0, { type: 'play', card: 'h1' })
  assert.equal(powerOf(state, unit(state, 'u00')!), 3)
})

test("Poe Dameron (I'll Come Back For You): all units lose Sentinel", () => {
  const state = table({ units0: ['swu-ASH-040'], units1: ['guard', 'cheap'] })
  assert.equal(keywordsOf(state, unit(state, 'u10')!).sentinel, undefined)
  const targets = legalActions(state, 0).flatMap((a) => (a.type === 'attack' && a.attacker === 'u00' ? [a.target] : []))
  assert.ok(targets.includes('base') && targets.includes('u11'))
})

test('Warrior of Clan Ordo: 2 damage to your base unless you disclose Aggression', () => {
  let state = table({ units0: ['swu-SEC-164'], hand0: ['aggressive'] })
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' })
  for (let i = 0; i < 4 && state.prompt; i++) state = act(state, 0, chooseAction(state, 0)!)
  assert.equal(state.players[0].base.damage, 0, 'disclosed')
  state = table({ units0: ['swu-SEC-164'], hand0: ['cheap'] })
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' })
  for (let i = 0; i < 4 && state.prompt; i++) state = act(state, 0, chooseAction(state, 0)!)
  assert.equal(state.players[0].base.damage, 2, 'nothing to disclose')
})

test('Credit tokens: resources pay first, Credit tokens for the rest; or Credit tokens first when asked', () => {
  let state = table({ hand0: ['big', 'big'] })
  for (const r of state.players[0].resources.slice(3)) r.exhausted = true
  state.players[0].credits = [
    { id: 'c1', def: 'credit' },
    { id: 'c2', def: 'credit' },
  ]
  // 3 resources and 2 Credit tokens: a 5-cost card can be played
  assert.ok(legalActions(state, 0).some((a) => a.type === 'play' && a.card === 'h0'))
  state = act(state, 0, { type: 'play', card: 'h0' })
  assert.equal(ready(state, 0), 0)
  assert.equal(state.players[0].credits!.length, 0)
  // Credit tokens first: they go, and the resources they save stay ready
  state = table({ hand0: ['cheap'] })
  state.players[0].credits = [{ id: 'c1', def: 'credit' }]
  state = act(state, 0, { type: 'play', card: 'h0', creditsFirst: true })
  assert.equal(state.players[0].credits!.length, 0)
  assert.equal(ready(state, 0), 9)
  // By default, resources first
  state = table({ hand0: ['cheap'] })
  state.players[0].credits = [{ id: 'c1', def: 'credit' }]
  state = act(state, 0, { type: 'play', card: 'h0' })
  assert.equal(state.players[0].credits!.length, 1)
  assert.equal(ready(state, 0), 8)
})

test('Lando Calrissian (Full Sabacc): deployed, a Credit token defeated for 3', () => {
  let state = table({ leader0: 'swu-LAW-018' })
  state.players[0].credits = [{ id: 'c1', def: 'credit' }]
  state = act(state, 0, { type: 'deploy' })
  if (state.prompt) state = yes(state)
  assert.equal(state.players[0].credits!.length, 3)
})

test('Raddus: while exhausted, cards the opponent plays cost 3 more', () => {
  const state = table({ units0: ['swu-IC27-043'] })
  const big = state.defs.big
  assert.equal(handPrice(state, 1, big), 5)
  state.players[0].units[0].exhausted = true
  assert.equal(handPrice(state, 1, big), 8)
})

test('Yoda (A Disturbing Puzzle): combat damage dealt to and by the chosen unit is prevented this phase', () => {
  let state = table({ units0: ['swu-IC27-035'], units1: ['big'] })
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  state = answer(state, 'u10')
  assert.equal(unit(state, 'u10')!.damage, 0)
  assert.equal(unit(state, 'u00')!.damage, 0)
})

test('Galen Erso: the named card the opponent owns loses all abilities', () => {
  let state = table({ hand0: ['swu-SEC-046'], units1: ['guard'] })
  assert.ok(keywordsOf(state, unit(state, 'u10')!).sentinel)
  state = act(state, 0, { type: 'play', card: 'h0' })
  const named = state.prompt!.options.find((o) => o.label === 'guard')!
  state = answer(state, named.id)
  assert.ok(!keywordsOf(state, unit(state, 'u10')!).sentinel)
})

test('Galen Erso against Lando: the AI names Credit, and the Credit tokens then pay for nothing', () => {
  let state = table({ hand0: ['swu-SEC-046'], units1: ['guard'] })
  state.players[1].leader.def = 'swu-LAW-018'
  // A real deck has 3 copies at most: the test's 20 of one card left out
  state.players[1].deck = []
  state.players[1].hand = [{ id: 'h1', def: 'cheap' }]
  state.players[1].credits = [{ id: 'c1', def: 'credit' }, { id: 'c2', def: 'credit' }]
  state = act(state, 0, { type: 'play', card: 'h0' })
  const credit = state.prompt!.options.find((o) => o.label === 'Credit')
  assert.ok(credit, 'Credit among the names')
  state = byAI(state)
  assert.ok(state.named?.some((n) => n.name === 'Credit'), `named ${JSON.stringify(state.named)}`)
  // Its resources all spent: the 2 Credits can't pay for the 2-cost card in hand
  for (const r of state.players[1].resources) r.exhausted = true
  state.active = 1
  assert.ok(!legalActions(state, 1).some((a) => a.type === 'play' && a.card === 'h1'), 'no play with blanked Credits')
})
test('Lando (Credit ramp) holds no Plot card for its Plot: the deploy turn is for the 8-9 drop', () => {
  const state = table({ leader0: 'swu-LAW-018', hand0: ['swu-SEC-046', 'cheap', 'cheap', 'big', 'big', 'big'] })
  state.players[0].resources = state.players[0].resources.slice(0, 3)
  const picks = resourcePicks(state, 0, 1)
  assert.ok(!picks.includes('h0'), `not resourced first for its Plot: ${picks}`)
})
test('Galen Erso against a deployed Lando with no Credit left: the AI names a card, not Credit', () => {
  let state = table({ hand0: ['swu-SEC-046'], units1: ['guard'] })
  state.players[1].leader.def = 'swu-LAW-018'
  state.players[1].leader.deployed = true
  state.players[1].deck = []
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.ok(state.named?.some((n) => n.name === 'guard'), `named ${JSON.stringify(state.named)}`)
})
test('Galen Erso against a Credit deck: kept to play on 4, not resourced for Plot', () => {
  const state = table({ hand0: ['swu-SEC-046', 'cheap', 'cheap', 'big', 'big', 'big'] })
  state.players[0].resources = []
  // Against another deck, resourced for its Plot; against Lando, kept
  assert.ok(resourcePicks(state, 0, 2).includes('h0'), 'resourced for its Plot against a deck without Credits')
  state.players[1].leader.def = 'swu-LAW-018'
  const picks = resourcePicks(state, 0, 2)
  assert.ok(!picks.includes('h0'), `resourced ${picks}`)
})
test('Galen Erso: a named event played does nothing, and is discarded, not resourced', () => {
  // Overgrowth named, played anyway: it dealt its damage and went to the resources (2026-11-27)
  let state = table({ base0: 'kashyyyk', units0: ['big'], units1: ['swu-SEC-046', 'cheap'], hand0: ['swu-HMW-151'] })
  state.named = [{ unit: 'u10', name: 'Overgrowth' }]
  const resources = state.players[0].resources.length
  state = act(state, 0, { type: 'play', card: 'h0' })
  assert.ok(!state.prompt, 'nothing to choose')
  assert.equal(unit(state, 'u11')!.damage, 0)
  assert.equal(state.players[0].resources.length, resources)
  assert.ok(state.players[0].discard.some((c) => c.id === 'h0'))
})

test('Galen Erso: the AI holds a named event it would otherwise play', () => {
  // its unit exhausted, Overgrowth the only thing to do
  const setup = () => {
    const state = table({ base0: 'kashyyyk', units0: ['big'], units1: ['swu-SEC-046', 'cheap'], hand0: ['swu-HMW-151'] })
    state.players[0].units[0].exhausted = true
    return state
  }
  const free = setup()
  free.players[1].units = free.players[1].units.filter((u) => u.id !== 'u10')
  const move = chooseAction(free, 0)
  assert.ok(move?.type === 'play' && move.card === 'h0', 'played while not named: ' + JSON.stringify(move))
  const named = setup()
  named.named = [{ unit: 'u10', name: 'Overgrowth' }]
  const held = chooseAction(named, 0)
  assert.ok(!(held?.type === 'play' && held.card === 'h0'), 'held once named')
})

test('New Tactics: its owner puts the unit on top of their deck', () => {
  let state = table({ hand0: ['swu-HMW-218'], units1: ['huge'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  while (state.prompt) state = act(state, state.prompt.player, chooseAction(state, state.prompt.player)!)
  assert.equal(state.players[1].units.length, 0)
  assert.equal(state.players[1].deck[0].def, 'huge')
})

test('Aldhani Garrison: once a game, a card played ignoring 1 aspect penalty', () => {
  let state = table({ base0: 'swu-LAW-022', hand0: ['vigilant', 'vigilant'] })
  const epic = () => legalActions(state, 0).find((a) => a.type === 'ability' && a.source === 'base0')
  assert.ok(epic())
  state = act(state, 0, epic()!)
  if (state.prompt) state = answer(state, 'h0')
  assert.equal(ready(state, 0), 7, 'paid 3, not 5')
  state.active = 0
  assert.ok(!epic(), 'once a game')
})

test("Kylo Ren: discard Kylo's TIE Silencer for an Experience token, then play it from the discard pile", () => {
  let state = table({ leader0: 'swu-IC27-003', units0: ['cheap'], hand0: ['swu-IC27-063', 'big'] })
  state = act(state, 0, { type: 'ability', source: 'leader', index: 0 })
  while (state.prompt) state = act(state, state.prompt.player, chooseAction(state, state.prompt.player)!)
  assert.ok(state.players[0].discard.some((c) => c.id === 'h0'), 'the TIE Silencer discarded')
  assert.equal(tokensOn(state, 'u00', 'Experience'), 1)
  state.active = 0
  assert.ok(legalActions(state, 0).some((a) => a.type === 'play' && a.card === 'h0'))
})

test('The First Legion: enemy cards lose the named trait for this phase', () => {
  let state = table({ units0: ['swu-HMW-108'], units1: ['rebelGiver'] })
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' })
  const rebel = state.prompt?.options.find((o) => o.label === 'Rebel')
  if (rebel) state = answer(state, rebel.id)
  while (state.prompt) state = act(state, state.prompt.player, chooseAction(state, state.prompt.player)!)
  assert.ok(state.lostTraits?.some((l) => l.owner === 1 && l.trait === 'Rebel'))
})

test('Breach: an Overwhelm unit deals its excess damage to the enemy base', () => {
  let state = table({ units0: ['trampler'], units1: ['cheap'], hand0: ['swu-HMW-114'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  while (state.prompt) state = act(state, state.prompt.player, chooseAction(state, state.prompt.player)!)
  assert.equal(state.players[1].units.length, 0)
  assert.equal(state.players[1].base.damage, 4)
})

test("Craving Power: on a friendly unit, damage to an enemy unit equal to that unit's power", () => {
  let state = table({ units0: ['big'], units1: ['huge'], hand0: ['swu-LOF-091'] })
  state = act(state, 0, { type: 'play', card: 'h0', attachTo: 'u00' })
  while (state.prompt) state = act(state, state.prompt.player, chooseAction(state, state.prompt.player)!)
  assert.equal(state.players[1].units.length, 0, '5 + 2 damage defeats the 7/7')
  assert.ok(state.log.some((l) => l.text === 'Craving Power deals 7 damage to huge'))
})

test('Reforge: an upgrade defeated, an upgrade from the top 8 played on that unit for 4 less', () => {
  let state = table({ units0: ['big'], units1: ['huge'], hand0: ['swu-ASH-090'] })
  state.players[0].deck = ['big', 'big', 'swu-LOF-091', 'big', 'big', 'big', 'big', 'big', 'big', 'big'].map((def, i) => ({ id: `d${i}`, def }))
  state.players[0].units[0].upgrades.push({ id: 'xp0', def: 'xp', owner: 0 })
  state = act(state, 0, { type: 'play', card: 'h0' })
  while (state.prompt) state = act(state, state.prompt.player, chooseAction(state, state.prompt.player)!)
  const u = unit(state, 'u00')!
  assert.equal(tokensOn(state, 'u00', 'Experience'), 0)
  assert.ok(u.upgrades.some((x) => x.def === 'swu-LOF-091'), 'Craving Power on it')
  assert.equal(ready(state, 0), 10 - 2 - 1, 'Reforge 2, Craving Power 5 - 4')
  assert.equal(state.players[1].units.length, 0, "Craving Power's 7 damage")
})

test('Axe Woves gets +1/+1 for each upgrade on him', () => {
  const state = table({ units0: ['swu-LOF-062'] })
  const axe = unit(state, 'u00')!
  axe.upgrades.push({ id: 'xp0', def: 'xp', owner: 0 }, { id: 'sh0', def: 'shield', owner: 0 })
  assert.equal(powerOf(state, axe), 2 + 1 + 2)
  assert.equal(hpOf(state, axe), 2 + 1 + 2)
})

test('Anakin Skywalker, Champion of Mortis: both -3/-3 on the unit they defeat together', () => {
  let state = table({ units1: ['big', 'cheap'], hand0: ['swu-LOF-070'] })
  state.players[0].discard = [{ id: 'dh', def: 'commandHeroism' }, { id: 'dv', def: 'villainy' }]
  state = act(state, 0, { type: 'play', card: 'h0' })
  while (state.prompt) state = act(state, state.prompt.player, chooseAction(state, state.prompt.player)!)
  assert.deepEqual(state.players[1].units.map((u) => u.def), ['cheap'], 'the 5/5 defeated, not the 2/2')
})

test('Diplomatic Immunity: disclose 2 Vigilance 2 Heroism as the unit is attacked, the attacker gets -2/-0', () => {
  let state = table({ units0: ['big'], units1: ['big'], hand0: ['swu-SEC-052', 'swu-SEC-052'] })
  state.players[0].units[0].upgrades.push({ id: 'di', def: 'swu-SEC-052', owner: 0 })
  state.active = 1
  state = act(state, 1, { type: 'attack', attacker: 'u10', target: 'u00' })
  while (state.prompt) state = act(state, state.prompt.player, chooseAction(state, state.prompt.player)!)
  assert.equal(unit(state, 'u00')!.damage, 5 - 2)
})

test('Darth Tyranus: Ambush with the Force, a 2/4 defeated, the Shield token given after the attack', () => {
  let state = table({ units1: ['wall24'], hand0: ['swu-LOF-231'] })
  state.force = [true, false]
  state = act(state, 0, { type: 'play', card: 'h0' })
  while (state.prompt) state = act(state, state.prompt.player, chooseAction(state, state.prompt.player)!)
  const t = state.players[0].units[0]
  assert.equal(state.players[1].units.length, 0, 'the 2/4 defeated')
  assert.equal(t.damage, 2)
  assert.equal(tokensOn(state, t.id, 'Shield'), 1, 'the Shield token kept')
})

test('A deck built for a turn-1 unit keeps its turn 1, 2 and 3 plays out of the opening resources', () => {
  const state = table()
  const pl = state.players[0]
  pl.resources = []
  pl.deck = Array.from({ length: 20 }, (_, i) => ({ id: `dk${i}`, def: 'cheap' }))
  pl.hand = ['cheap', 'forceUnit', 'four', 'bond3', 'big', 'big'].map((def, i) => ({ id: `o${i}`, def }))
  const picks = resourcePicks(state, 0, 2)
  assert.deepEqual([...picks].sort(), ['o3', 'o4', 'o5'].filter((id) => picks.includes(id)).sort())
  for (const id of ['o0', 'o1', 'o2']) assert.ok(!picks.includes(id), `${id} kept`)
})

test('The Mandalorian, Cleaning Up Nevarro: defeats a unit attacking, captures another; rescued when he leaves play', () => {
  let state = table({ units0: ['swu-SEC-209'], units1: ['cheap', 'big'] })
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  while (state.prompt) state = act(state, state.prompt.player, chooseAction(state, state.prompt.player)!)
  assert.deepEqual(state.players[1].units.map((u) => u.id), [], 'cheap defeated, big captured')
  assert.deepEqual(unit(state, 'u00')!.captured?.map((c) => c.id), ['u11'])
  const g = new Game(state)
  g.defeat('u00')
  assert.deepEqual(state.players[1].units.map((u) => [u.id, u.exhausted]), [['u11', true]], 'rescued, exhausted')
})

test('Indirect damage: the player hit divides it, Shield tokens ignored and kept', () => {
  let state = table({ units1: ['cheap'], hand0: ['swu-JTL-181'] })
  state.players[1].units[0].upgrades.push({ id: 'sh1', def: 'shield', owner: 1 })
  state = act(state, 0, { type: 'play', card: 'h0' })
  state = act(state, 0, { type: 'answer', picks: ['0'] })
  // Player 1 divides, in one answer a pick for each point: 1 to the unit through its Shield
  // token, 7 to the base
  assert.equal(state.prompt?.player, 1)
  assert.equal(state.prompt?.kind, 'divide')
  // No more on the unit than its HP left
  assert.throws(() => act(state, 1, { type: 'answer', picks: Array(8).fill('u10') }))
  state = act(state, 1, { type: 'answer', picks: ['u10', ...Array(7).fill('base1')] })
  assert.equal(state.players[1].base.damage, 7)
  assert.equal(unit(state, 'u10')!.damage, 1)
  assert.equal(tokensOn(state, 'u10', 'Shield'), 1, 'the Shield token is kept')
})

test('Devastator, Hunting the Rebellion: its player divides the 4 indirect damage, defeating units', () => {
  let state = table({ units1: ['cheap', 'big'], hand0: ['swu-JTL-143'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  while (state.prompt) state = act(state, state.prompt.player, chooseAction(state, state.prompt.player)!)
  assert.deepEqual(state.players[1].units.map((u) => u.def), ['big'], 'the 2/2 defeated')
  assert.equal(state.players[1].base.damage, 2)
})

test('The AI defeats an enemy GNK Power Droid still ready to attack, rather than hit the base', () => {
  const state = table({ units0: ['three2'], units1: ['swu-SEC-110'] })
  assert.deepEqual(chooseAction(state, 0), { type: 'attack', attacker: 'u00', target: 'u10' })
})

test('The Stranger, No Survivors: the defender deals its combat damage first, then Grit makes his hit defeat it', () => {
  let state = table({ units0: ['swu-LAW-086'], units1: ['big'] })
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  while (state.prompt) state = act(state, state.prompt.player, chooseAction(state, state.prompt.player)!)
  assert.equal(unit(state, 'u10'), undefined, 'the 5/5 defeated by 1 + 5 power')
  assert.equal(unit(state, 'u00')!.damage, 5)
})

test('Pre Vizsla, Strong-Willed Ruler: defeats units with 6 HP left in total, a Mandalorian token for each', () => {
  let state = table({ units1: ['cheap', 'small', 'big'], hand0: ['swu-ASH-053'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  while (state.prompt) state = act(state, state.prompt.player, chooseAction(state, state.prompt.player)!)
  // Two units (2 + 4 HP left) and two tokens, over the 5/5 alone
  assert.deepEqual(state.players[1].units.map((u) => u.def), ['big'])
  assert.deepEqual(state.players[0].units.map((u) => state.defs[u.def].name), ['Pre Vizsla', 'Mandalorian', 'Mandalorian'])
})

// Thrawn4 HMW
const playOut = (state: GameState) => {
  while (state.prompt) state = act(state, state.prompt.player, chooseAction(state, state.prompt.player)!)
  return state
}
const damageOn = (state: GameState, p: PlayerId) => state.players[p].units.reduce((sum, u) => sum + u.damage, 0)
const logged = (state: GameState, re: RegExp) => state.log.some((l) => re.test(typeof l === 'string' ? l : (l as { text: string }).text))

test("Chimaera uses The Legacy Run's When Defeated, and Thrawn exhausts to use it again: 12 damage, The Legacy Run kept", () => {
  let state = table({ leader0: 'swu-JTL-002', units0: ['swu-LOF-213'], units1: ['big', 'big', 'big'], hand0: ['swu-JTL-039'] })
  state = playOut(act(state, 0, { type: 'play', card: 'h0' }))
  assert.equal(state.players[1].units.length, 1, 'two 5/5s defeated')
  assert.equal(damageOn(state, 1), 2)
  assert.ok(state.players[0].units.some((u) => u.def === 'swu-LOF-213'), 'The Legacy Run still in play')
  assert.equal(state.players[0].leader.exhausted, true)
})

test('Thrawn keeps his exhaust for The Legacy Run over a small When Defeated defeated with it (Hyperspace Disaster)', () => {
  let state = table({ leader0: 'swu-JTL-002', units0: ['swu-JTL-033', 'swu-LOF-213'], units1: ['big', 'big', 'big'], hand0: ['swu-SEC-078'] })
  state.players[0].base.damage = 6
  state = playOut(act(state, 0, { type: 'play', card: 'h0' }))
  assert.equal(state.players[1].units.length, 1, 'The Legacy Run twice: two 5/5s defeated')
  assert.ok(logged(state, /Grand Admiral Thrawn: The Legacy Run's When Defeated ability again/))
})

test("Annihilator: an enemy unit defeated, then each card with its name from its controller's hand and deck", () => {
  let state = table({ units1: ['big', 'cheap'], hand0: ['swu-JTL-041'] })
  for (const pl of state.players) pl.resources = Array.from({ length: 12 }, (_, i) => ({ card: { id: `r${pl.name}${i}`, def: 'big' }, exhausted: false }))
  const before = [...state.players[1].deck, ...state.players[1].hand].filter((c) => c.def === 'big').length
  state = playOut(act(state, 0, { type: 'play', card: 'h0' }))
  assert.deepEqual(state.players[1].units.map((u) => u.def), ['cheap'])
  assert.equal([...state.players[1].deck, ...state.players[1].hand].filter((c) => c.def === 'big').length, 0)
  assert.equal(state.players[1].discard.filter((c) => c.def === 'big').length, before + 1)
})

test("The Legacy Run's 6 damage is dealt at once: a shielded unit gets 1 (its Shield gone), the rest defeats other units", () => {
  let state = table({ units0: ['swu-LOF-213'], units1: ['big', 'cheap', 'cheap'], hand0: ['swu-SEC-078'] })
  state.players[1].units[0].upgrades.push({ id: 'sh1', def: 'shield', owner: 1 })
  state = playOut(act(state, 0, { type: 'play', card: 'h0' }))
  const big = unit(state, 'u10')!
  assert.deepEqual(state.players[1].units.map((u) => u.id), ['u10'], 'both 2/2s defeated')
  assert.equal(big.damage, 0, "the Shield prevented that unit's whole share")
  assert.equal(big.upgrades.length, 0, 'its Shield gone')
})

test('Luminara Unduli: her own play gives an attack, +2/+0, and the AI plays her before attacking', () => {
  let state = table({ units0: ['cheap'], hand0: ['swu-HMW-124'] })
  const move = chooseAction(state, 0)
  assert.ok(move?.type === 'play' && move.card === 'h0', 'played first: ' + JSON.stringify(move))
  state = act(state, 0, { type: 'play', card: 'h0' })
  assert.ok(state.prompt?.options.some((o) => o.id === 'u00'), 'her attack offered as she is played')
})

test('Darth Sidious (leader): 4 or more damage dealt, he exhausts for 1 damage elsewhere; less does nothing', () => {
  let state = table({ leader0: 'swu-HMW-011', units0: ['big', 'cheap'], units1: ['commandUnit'] })
  state = resolve(act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' }))
  assert.equal(state.players[1].base.damage, 5)
  assert.ok(!unit(state, 'u10'), 'the 1 damage defeats the 1/1, not the base just hit')
  assert.ok(state.players[0].leader.exhausted)
  state = table({ leader0: 'swu-HMW-011', units0: ['cheap'], units1: ['commandUnit'] })
  state = resolve(act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' }))
  assert.equal(state.players[1].base.damage, 2)
  assert.ok(unit(state, 'u10') && !state.players[0].leader.exhausted)
})
test("Darth Sidious: an Overwhelm attack's damage to a unit and to the base is one, his 1 damage goes to neither", () => {
  const seven = { ...defs.find((d) => d.id === 'big')!, id: 'seven', power: 7, hp: 7, keywords: { overwhelm: true } }
  defs.push(seven)
  let state = table({ leader0: 'swu-HMW-011', units0: ['seven'], units1: ['swu-LOF-096', 'commandUnit'] })
  state = resolve(act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' }))
  assert.equal(state.players[1].base.damage, 2, 'Obi-Wan has 5 HP: 2 over, and no ping on the base')
  assert.ok(!unit(state, 'u11'), 'the 1/1 takes it')
  defs.pop()
})
test('Dengar traded with the dearest enemy unit, both defeated at once, still makes his Credit token (7.6.4); HK-47 too, its 1 to the base', () => {
  let state = table({ units0: ['swu-LAW-053'], units1: ['trader'] })
  state = byAI(act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' }))
  assert.equal(state.players[0].units.length, 0, 'Dengar defeated')
  assert.equal(state.players[1].units.length, 0, 'the enemy too')
  assert.equal(state.players[0].credits?.length ?? 0, 1)
  let hk = table({ units0: ['swu-LOF-130'], units1: ['cheap'] })
  hk = byAI(act(hk, 0, { type: 'attack', attacker: 'u00', target: 'u10' }))
  assert.equal(hk.players[0].units.length + hk.players[1].units.length, 0)
  assert.equal(hk.players[1].base.damage, 1)
})
test("HK-47 deals 1 to the defeated unit's controller's base; Dengar makes a Credit for the dearest enemy, once a round", () => {
  let state = table({ units0: ['big', 'swu-LOF-130', 'swu-LAW-053'], units1: ['commandUnit', 'small'] })
  state = resolve(act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' }))
  assert.equal(state.players[1].base.damage, 1, 'HK-47')
  assert.equal(new Game(state, 0).credits(0), 1, 'a 2-cost unit defeated, a 1-cost one still there: cost 2 is the highest')
})
test('Supreme Leader Snoke: 4 damage to each other unit, a card drawn for each friendly unit defeated', () => {
  let state = table({ units0: ['cheap', 'big'], units1: ['small', 'big'], hand0: ['swu-IC27-109'] })
  const hand = state.players[0].hand.length
  state = resolve(act(state, 0, { type: 'play', card: 'h0' }))
  assert.ok(!unit(state, 'u00') && !unit(state, 'u10'))
  assert.equal(unit(state, 'u01')!.damage, 4)
  assert.equal(state.players[0].hand.length, hand - 1 + 1)
})

test('Ima-Gun Di: defeated with fewer resources than the opponent, a card from the hand and the top of the deck are resourced', () => {
  let state = table({ units0: ['swu-HMW-044'], units1: ['big'], hand0: ['cheap', 'small'] })
  state.players[0].resources = state.players[0].resources.slice(0, 3)
  state.players[1].resources = state.players[1].resources.slice(0, 4)
  state.active = 1
  state = resolve(act(state, 1, { type: 'attack', attacker: 'u10', target: 'u00' }))
  assert.ok(!unit(state, 'u00'))
  assert.equal(state.players[0].resources.length, 5)
  assert.equal(state.players[0].hand.length, 1)
})
test("the AI skips a regroup resource with Ima-Gun Di about to die, to ramp 2 when he does", () => {
  let state = table({ units0: ['swu-HMW-044'], units1: ['big'], hand0: ['cheap', 'small', 'big'] })
  for (const p of [0, 1] as const) state.players[p].resources = state.players[p].resources.slice(0, 3)
  state.phase = 'regroup'
  for (const pl of state.players) pl.regroupDone = false
  state.initiative = state.active = 0
  assert.deepEqual(chooseAction(state, 0), { type: 'resource', cards: [] })
  // Nothing on the other side that defeats him: the resource goes in as usual
  state.players[1].units = []
  assert.equal((chooseAction(state, 0) as { cards: string[] }).cards.length, 1)
})
test("Ima-Gun Di's skip: never 2 resources behind, nor without the initiative against a deck that bounces him", () => {
  const at = (mine: number, theirs: number) => {
    const state = table({ units0: ['swu-HMW-044'], units1: ['big'], hand0: ['cheap', 'small', 'big'] })
    state.players[0].resources = state.players[0].resources.slice(0, mine)
    state.players[1].resources = state.players[1].resources.slice(0, theirs)
    state.phase = 'regroup'
    for (const pl of state.players) pl.regroupDone = false
    state.initiative = state.active = 0
    return state
  }
  assert.deepEqual(chooseAction(at(3, 3), 0), { type: 'resource', cards: [] }, 'one behind once they resource')
  assert.equal((chooseAction(at(3, 4), 0) as { cards: string[] }).cards.length, 1, 'two behind: resource')
  const bounce = at(3, 3)
  bounce.players[1].deck.push({ id: 'wt', def: 'swu-IBH-052' })
  assert.deepEqual(chooseAction(bounce, 0), { type: 'resource', cards: [] }, 'its initiative: it acts first')
  // Their initiative: they resourced first, 4 against 3
  bounce.initiative = 1
  bounce.players[1].resources.push({ card: { id: 'r4', def: 'big' }, exhausted: false })
  bounce.players[1].regroupDone = true
  assert.equal((chooseAction(bounce, 0) as { cards: string[] }).cards.length, 1, 'their initiative and Watch This: resource')
})
test("the AI doesn't give an enemy Ima-Gun Di a unit to trade into and ramp: a space unit instead", () => {
  const state = table({ units1: ['swu-HMW-044'], hand0: ['swu-IC27-167', 'fighter'] })
  for (const p of [0, 1] as const) state.players[p].resources = state.players[p].resources.slice(0, 3)
  state.players[1].leader.deployed = false
  const move = chooseAction(state, 0) as { type: string; card?: string }
  assert.equal(move.type, 'play')
  assert.equal(state.players[0].hand.find((c) => c.id === move.card)?.def, 'fighter')
})

// Hemlock Bioweapons (melee.gg cd665813)
const settle = (state: GameState, ...prefer: string[]) => {
  for (let i = 0; state.prompt && i < 20; i++) {
    const ids = state.prompt.options.map((o) => o.id)
    state = answer(state, prefer.find((id) => ids.includes(id)) ?? ids[0])
  }
  return state
}
test("Dooku readies Darth Sidious (Move Against the Jedi): the base healed 7, and he deals 7 to an enemy unit", () => {
  let state = table({ units0: ['swu-IC27-026'], units1: ['big', 'small'], hand0: ['swu-HMW-042'] })
  unit(state, 'u00')!.exhausted = true
  state.players[0].base.damage = 10
  state = act(state, 0, { type: 'play', card: 'h0' })
  state = settle(state, 'u00', 'base0', 'u10')
  assert.equal(unit(state, 'u00')!.exhausted, false)
  assert.equal(state.players[0].base.damage, 3)
  assert.equal(unit(state, 'u10'), undefined, '7 damage defeats the 5/5')
})
test('Nuvo Vindi: an enemy unit with a Weakness token defeated, a Weakness token for another, once a round', () => {
  let state = table({ units0: ['swu-HMW-062', 'big'], units1: ['small', 'cheap', 'heroUnit'] })
  for (const id of ['u10', 'u11']) unit(state, id)!.upgrades.push({ id: 'w' + id, def: 'weakness', owner: 1 })
  state = act(state, 0, { type: 'attack', attacker: 'u01', target: 'u11' })
  state = settle(state, 'u12')
  assert.equal(tokensOn(state, 'u12', 'Weakness'), 1)
  state.active = 0
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  assert.ok(!state.prompt, 'used this round')
})
test('Single Reactor Ignition defeats every unit, 1 damage to the base for each enemy unit', () => {
  let state = table({ units0: ['big'], units1: ['big', 'small', 'cheap'], hand0: ['swu-LAW-044'] })
  state = settle(act(state, 0, { type: 'play', card: 'h0' }))
  assert.equal(state.players[0].units.length + state.players[1].units.length, 0)
  assert.equal(state.players[1].base.damage, 3)
  assert.equal(state.players[0].base.damage, 0)
})
test('Marrok upgraded: Saboteur, not Sentinel; Shin Hati alone on the ground: Sentinel', () => {
  const state = table({ units0: ['swu-ASH-030', 'swu-ASH-049'] })
  const marrok = unit(state, 'u00')!
  assert.equal(keywordsOf(state, marrok).sentinel, true)
  marrok.upgrades.push({ id: 'w1', def: 'weakness', owner: 0 })
  assert.equal(keywordsOf(state, marrok).sentinel, undefined)
  assert.equal(keywordsOf(state, marrok).saboteur, true)
  assert.equal(keywordsOf(state, unit(state, 'u01')!).sentinel, undefined, 'Marrok is there too')
  state.players[0].units = [unit(state, 'u01')!]
  assert.equal(keywordsOf(state, unit(state, 'u01')!).sentinel, true)
})
test("Doctor Hemlock's Action: 1 resource, exhausted, a Weakness token on a unit without one", () => {
  let state = table({ leader0: 'swu-HMW-003', units1: ['cheap', 'small'] })
  unit(state, 'u10')!.upgrades.push({ id: 'w1', def: 'weakness', owner: 1 })
  const before = ready(state, 0)
  state = act(state, 0, { type: 'ability', source: 'leader', index: 0 })
  if (state.prompt) assert.deepEqual(state.prompt.options.map((o) => o.id), ['u11'])
  state = settle(state, 'u11')
  assert.equal(tokensOn(state, 'u11', 'Weakness'), 1)
  assert.equal(ready(state, 0), before - 1)
  assert.equal(state.players[0].leader.exhausted, true)
})

test("No Glory, Only Results on an enemy K-2SO (Evacuate the Vault Door): taken, then defeated, his 5 damage hits his owner's units and base", () => {
  let state = table({ units0: ['cheap'], units1: ['swu-IC27-124', 'big'], hand0: ['swu-JTL-043'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  while (state.prompt) state = answer(state, state.prompt.options.some((o) => o.id === 'u10') ? 'u10' : state.prompt.options[0].id)
  assert.equal(unit(state, 'u10'), undefined, 'K-2SO defeated')
  assert.equal(unit(state, 'u11'), undefined, 'his own 5/5 defeated by the 5')
  assert.equal(state.players[1].base.damage, 5)
  assert.equal(state.players[0].base.damage, 0)
  assert.equal(unit(state, 'u00')!.damage, 0)
})

test('Dooku with its own base unhurt: Darth Sidious readied, nothing healed, the enemy base left as it is', () => {
  let state = table({ units0: ['swu-IC27-026'], units1: ['big'], hand0: ['swu-HMW-042'] })
  unit(state, 'u00')!.exhausted = true
  state.players[1].base.damage = 14
  state = act(state, 0, { type: 'play', card: 'h0' })
  if (state.prompt?.text.startsWith('Dooku: heal')) assert.deepEqual(state.prompt.options.map((o) => o.id), ['base0', 'base1'])
  state = settle(state, 'u00', 'base0')
  assert.equal(unit(state, 'u00')!.exhausted, false)
  assert.equal(state.players[1].base.damage, 14)
  assert.equal(unit(state, 'u10')!.damage, 0, 'nothing healed, no damage from Sidious')
})

test("No Disintegrations with Doctor Hemlock's Action to follow: an enemy unit without a Weakness token, then the token defeats it", () => {
  let state = table({ leader0: 'swu-HMW-003', units1: ['big', 'small'], hand0: ['swu-JTL-144'] })
  unit(state, 'u10')!.upgrades.push({ id: 'w1', def: 'weakness', owner: 1 })
  state = act(state, 0, { type: 'play', card: 'h0' })
  state = answer(state, state.prompt!.ai as string)
  assert.equal(hpOf(state, unit(state, 'u11')!) - unit(state, 'u11')!.damage, 1, 'the unit without a token, left at 1')
  state.active = 0
  state = settle(act(state, 0, { type: 'ability', source: 'leader', index: 0 }), 'u11')
  assert.equal(unit(state, 'u11'), undefined)
})

test('No Disintegrations: not into a Shield token while another enemy unit has none', () => {
  let state = table({ units1: ['big', 'small'], hand0: ['swu-JTL-144'] })
  unit(state, 'u10')!.upgrades.push({ id: 's1', def: 'shield', owner: 1 })
  state = act(state, 0, { type: 'play', card: 'h0' })
  assert.equal(state.prompt!.ai, 'u11')
})

// Lando Blue (darkcamillus) and Lando Yellow
const byAI = (state: GameState) => {
  for (let i = 0; state.prompt && i < 20; i++) state = act(state, state.prompt.player, chooseAction(state, state.prompt.player)!)
  return state
}
test('Alliance Shield Generator: 5 combat damage to its base prevented, the upgrade defeated, a card drawn; then the base takes damage', () => {
  let state = table({ units0: ['big', 'big'] })
  state.players[1].base.upgrades = [{ id: 'g1', def: 'swu-HMW-081', owner: 1 }]
  const hand = state.players[1].hand.length
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' })
  assert.equal(state.players[1].base.damage, 0)
  assert.equal(state.players[1].base.upgrades!.length, 0)
  assert.equal(state.players[1].hand.length, hand + 1)
  state.active = 0
  state = act(state, 0, { type: 'attack', attacker: 'u01', target: 'base' })
  assert.equal(state.players[1].base.damage, 5)
})
test('Alliance Shield Generator: less than 5 damage is dealt', () => {
  let state = table({ units0: ['small'] })
  state.players[1].base.upgrades = [{ id: 'g1', def: 'swu-HMW-081', owner: 1 }]
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' })
  assert.equal(state.players[1].base.damage, 1)
  assert.equal(state.players[1].base.upgrades!.length, 1)
})
test('Heroic Purrgil: +2/+0 while attacking using Ambush', () => {
  let state = table({ units1: ['swu-JTL-039'], hand0: ['swu-ASH-207'] })
  state = settle(act(state, 0, { type: 'play', card: 'h0' }), 'yes', 'u10')
  assert.equal(unit(state, 'u10')!.damage, 5)
})
test('Sando Aqua Monster with a Naboo base: enemy ground units of combined power 5 or less defeated, that much damage to it', () => {
  let state = table({ base0: 'naboo', units1: ['big', 'small', 'cheap'], hand0: ['swu-HMW-094'] })
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  const sando = played(state, 'Sando Aqua Monster')
  const gone = ['u10', 'u11', 'u12'].filter((id) => !unit(state, id))
  const power = { u10: 5, u11: 1, u12: 2 } as Record<string, number>
  assert.ok(gone.length > 0)
  assert.ok(gone.reduce((sum, id) => sum + power[id], 0) <= 5)
  assert.equal(sando.damage, gone.reduce((sum, id) => sum + power[id], 0))
})
test('Sando Aqua Monster without a Naboo base: nothing', () => {
  let state = table({ units1: ['big'], hand0: ['swu-HMW-094'] })
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.ok(unit(state, 'u10'))
})
test('Corona Four: -2/-0 on the unit it attacks; defeated, it defeats a unit with 0 power', () => {
  let state = table({ units0: ['swu-ASH-043'], units1: ['swu-JTL-039', 'zero'] })
  state = byAI(act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' }))
  assert.equal(unit(state, 'u00'), undefined, '3 damage back defeats it')
  assert.equal(unit(state, 'u11'), undefined, 'the 0-power unit defeated')
})
test('Yoda (Trickster in Exile): defeated, back on top of the deck and 2 damage healed from the base', () => {
  let state = table({ units0: ['swu-HMW-056'], units1: ['big'] })
  state.players[0].base.damage = 5
  state = byAI(act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' }))
  assert.equal(unit(state, 'u00'), undefined)
  assert.equal(state.players[0].deck[0].id, 'u00')
  assert.equal(state.players[0].base.damage, 3)
})
test('Ritual Dragon with a Tatooine base: friendly units enter play ready, itself too', () => {
  let state = table({ base0: 'tatooine', hand0: ['swu-HMW-234', 'cheap'] })
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.equal(played(state, 'Ritual Dragon').exhausted, false)
  state.active = 0
  state = byAI(act(state, 0, { type: 'play', card: 'h1' }))
  assert.equal(played(state, 'cheap').exhausted, false)
})
test('The Master Codebreaker: the first Gambit card each round costs 1 less', () => {
  let state = table({ units0: ['swu-LAW-229'], units1: ['big', 'cheap'], hand0: ['swu-IBH-052', 'swu-IBH-052'] })
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.equal(ready(state, 0), 5)
  for (const r of state.players[0].resources) r.exhausted = false
  state.active = 0
  state = byAI(act(state, 0, { type: 'play', card: 'h1' }))
  assert.equal(ready(state, 0), 4, 'the second at full cost')
})
test('Lando Calrissian (Check This Out): 3 resources back to hand, 3 cards from hand resourced', () => {
  let state = table({ hand0: ['swu-IC27-167', 'big', 'small', 'cheap'] })
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.equal(state.players[0].resources.length, 10)
  assert.equal(state.players[0].hand.length, 3)
  assert.equal(ready(state, 0), 7, 'the 3 paid for were returned')
})
test('Lando Calrissian (Check This Out): paid for with the resources holding the cards it wants back', () => {
  let state = table({ hand0: ['swu-IC27-167', 'small', 'cheap', 'cheap'] })
  const pl = state.players[0]
  pl.resources = pl.resources.slice(0, 6).map((r, i) => ({ ...r, card: { id: `res${i}`, def: 'small' } }))
  pl.resources[5].card = { id: 'want', def: 'big' }
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.ok(state.players[0].hand.some((c) => c.id === 'want'), 'the 5-cost card, last in the row, came back')
})
test('Ryder Azadi: the opponent can\'t play the named card while he is in play', () => {
  let state = table({ hand0: ['swu-ASH-077'] })
  const plays = (s: GameState) => legalActions({ ...s, active: 1 }, 1).filter((a) => a.type === 'play').length
  assert.ok(plays(state) > 0)
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.equal(plays(state), 0, 'their hand is all "big"')
  state.players[0].units = []
  assert.ok(plays(state) > 0)
})
test('Watch This: an enemy unit back to hand, the other enemy units in its arena exhausted', () => {
  let state = table({ units1: ['big', 'small'], hand0: ['swu-IBH-052'] })
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.equal(unit(state, 'u10'), undefined)
  assert.equal(unit(state, 'u11')!.exhausted, true)
})
test('Far Far Away: a friendly unit back to hand, then an enemy one', () => {
  let state = table({ units0: ['cheap'], units1: ['big'], hand0: ['swu-ASH-236'] })
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.equal(unit(state, 'u00'), undefined)
  assert.equal(unit(state, 'u10'), undefined)
  assert.ok(state.players[0].hand.some((c) => c.def === 'cheap'))
})
test('Far Far Away: its cheapest unit for the dearest enemy one, held while the gain is small', () => {
  let state = table({ units0: ['big', 'small'], units1: ['big'], hand0: ['swu-ASH-236'] })
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.ok(unit(state, 'u00'), 'the 5-cost stays')
  assert.ok(state.players[0].hand.some((c) => c.def === 'small'))
  // A 2-cost for a 4-cost: held
  const held = table({ units0: ['swu-LAW-229'], units1: ['four'], hand0: ['swu-ASH-236'] })
  assert.notDeepEqual(chooseAction(held, 0), { type: 'play', card: 'h0' })
})
test('R2-D2 (The First Protagonist): attacking a unit it can trade with, pings it first; nothing to pay for, no resource readied', () => {
  let state = table({ units0: ['swu-IC27-151'], units1: ['cheap'] })
  for (const r of state.players[0].resources) r.exhausted = true
  state = byAI(act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' }))
  assert.equal(unit(state, 'u10'), undefined, 'the 2/2 defeated: 1 ping and 1 combat damage')
  assert.equal(ready(state, 0), 0, 'no resource readied for nothing')
})
test('The Tree Remembers: a unit costing 3 or less defeated; a dearer one loses its abilities for this phase', () => {
  let state = table({ units1: ['cheap'], hand0: ['swu-LAW-132', 'swu-LAW-132'] })
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.equal(unit(state, 'u10'), undefined)
  state = table({ units1: ['swu-HMW-094'], hand0: ['swu-LAW-132'] })
  assert.equal(keywordsOf(state, unit(state, 'u10')!).grit, true)
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.ok(unit(state, 'u10'))
  assert.equal(keywordsOf(state, unit(state, 'u10')!).grit, undefined)
})
test('Lando Calrissian (Full Sabacc): deploys before spending his last Credit token, then plays the big card', () => {
  let state = table({ leader0: 'swu-LAW-018', units1: ['big'], hand0: ['swu-HMW-234'] })
  state.players[0].resources = state.players[0].resources.slice(0, 6)
  state.players[0].credits = [{ id: 'c1', def: 'credit' }, { id: 'c2', def: 'credit' }]
  assert.ok(legalActions(state, 0).some((a) => a.type === 'play' && a.card === 'h0'), '6 resources and 2 Credits pay for it now')
  const move = chooseAction(state, 0)!
  assert.equal(move.type, 'deploy')
  state = byAI(act(state, 0, move))
  assert.equal(state.players[0].credits!.length, 4, 'one Credit into 3')
  for (let i = 0; i < 4 && state.players[0].hand.length; i++) {
    state.active = 0
    state = byAI(act(state, 0, chooseAction(state, 0)!))
  }
  assert.equal(state.players[0].hand.length, 0, 'the big card played that round')
})
test('Lando Calrissian (Full Sabacc): an enemy Lieutenant Gorn (credit hate) on the board, the flip turn still deploys first and spends the Credit tokens at once', () => {
  const state = table({ leader0: 'swu-LAW-018', units1: ['swu-LAW-221'], hand0: ['swu-HMW-234'] })
  state.players[0].resources = state.players[0].resources.slice(0, 6)
  state.players[0].credits = [{ id: 'c1', def: 'credit' }, { id: 'c2', def: 'credit' }]
  let s = state
  assert.equal(chooseAction(s, 0)!.type, 'deploy')
  for (let i = 0; i < 6 && s.players[0].hand.length; i++) {
    s.active = 0
    s = byAI(act(s, 0, chooseAction(s, 0)!))
  }
  assert.ok(played(s, 'Ritual Dragon'), 'the big card that turn')
})
test('Lando Calrissian (Full Sabacc): an enemy Lieutenant Gorn on the board, no Credit token held for next turn', () => {
  const state = table({ leader0: 'swu-LAW-018', units1: ['swu-LAW-221'], hand0: ['four'] })
  state.players[0].resources = state.players[0].resources.slice(0, 5)
  state.players[0].credits = [{ id: 'c1', def: 'credit' }]
  for (const r of state.players[0].resources.slice(3)) r.exhausted = true
  assert.equal(chooseAction(state, 0)!.type, 'play', 'the 4-cost paid with the last Credit, Gorn would take it')
  // Without Gorn, the Credit is kept for next round's deploy
  const calm = structuredClone(state)
  calm.players[1].units = []
  assert.notEqual(chooseAction(calm, 0)?.type, 'play')
})
test('Faith in Your Friends on turn 1, its disclose shown by the rest of the hand: before Lando’s Credit and a 1-cost unit (R2-D2) (AI_ON=faithfirst, on trial)', { skip: !process.env.AI_ON?.includes('faithfirst') }, () => {
  const state = table({ leader0: 'swu-LAW-018', hand0: ['swu-SEC-211', 'swu-IC27-151', 'cunhero', 'cunhero', 'cunning3'], deck0: Array(20).fill('cunning3') })
  state.round = 1
  state.players[0].resources = state.players[0].resources.slice(0, 2)
  const move = chooseAction(state, 0)!
  assert.equal(move.type === 'play' && move.card, 'h0', 'Faith in Your Friends first')
  // Short of a Cunning icon, the Credit and the 1-cost unit as before
  const short = structuredClone(state)
  short.players[0].hand = short.players[0].hand.filter((c) => c.def !== 'cunning3')
  const other = chooseAction(short, 0)!
  assert.ok(!(other.type === 'play' && other.card === 'h0'), 'no disclose: not first')
})
test('Lando Calrissian (Full Sabacc), round 2: his Credit token pays for a 4-cost unit, not kept behind a 3-cost one', () => {
  const state = table({ leader0: 'swu-LAW-018', hand0: ['three', 'four'] })
  state.round = 2
  state.players[0].resources = state.players[0].resources.slice(0, 3)
  state.players[0].credits = [{ id: 'c1', def: 'credit' }]
  const move = chooseAction(state, 0)!
  assert.equal(move.type === 'play' && move.card, 'h1', 'the 4-cost unit with the Credit')
  // Near the deploy (5 resources), the Credit is kept for it
  const near = structuredClone(state)
  near.players[0].resources = state.players[0].resources.concat(table().players[0].resources.slice(0, 2))
  for (const r of near.players[0].resources.slice(3)) r.exhausted = true
  assert.notEqual(chooseAction(near, 0)?.type === 'play' && (chooseAction(near, 0) as any).card, 'h1')
})
test("Heavy Ion Cannon: its base's Action discards That's a Rock for 2 damage, the Rock's 1 and Padmé Amidala's 1", () => {
  let state = table({ leader0: 'swu-SEC-016', units1: ['tough'], hand0: ['swu-LAW-206', 'small'] })
  state.players[0].base.upgrades = [{ id: 'hic', def: 'swu-HMW-172', owner: 0 }]
  const use = legalActions(state, 0).find((a) => a.type === 'ability' && a.source === 'hic')
  assert.ok(use, 'the base has the Action')
  state = byAI(act(state, 0, use!))
  assert.ok(state.players[0].discard.some((c) => c.def === 'swu-LAW-206'), "That's a Rock discarded")
  assert.equal(unit(state, 'u10')!.damage, 4, '2 + 1 + 1')
  assert.ok(state.players[0].leader.exhausted, 'Padmé exhausted for her 1')
  assert.ok(!legalActions(state, 0).some((a) => a.type === 'ability' && a.source === 'hic'), 'once each phase')
})
test("Rey (With Palpatine's Power): drawn in the action phase with an Aggression base, revealed for 2 damage to a unit and 2 to a base", () => {
  let state = table({ leader0: 'swu-SEC-016', base0: 'redbase', units1: ['tough'], hand0: ['swu-HMW-172'] })
  state.players[0].deck.unshift({ id: 'rey', def: 'swu-LOF-148' })
  const play = legalActions(state, 0).find((a) => a.type === 'play' && a.card === 'h0')
  assert.ok(play, JSON.stringify(legalActions(state, 0)))
  state = byAI(act(state, 0, play!))
  assert.ok(state.players[0].hand.some((c) => c.def === 'swu-LOF-148'), 'Rey drawn')
  assert.equal(state.players[1].base.damage, 2)
  assert.equal(unit(state, 'u10')!.damage, 3, "Rey's 2 and Padmé's 1 on the reveal")
})
test('Heavy Ion Cannon: a turn 2 play over a 3-cost unit, then its free Action used with an enemy unit to hit', () => {
  const state = table({ leader0: 'swu-SEC-016', units1: ['tough'], hand0: ['swu-HMW-172', 'three', 'small'] })
  state.round = 2
  state.players[0].resources = state.players[0].resources.slice(0, 3)
  const move = chooseAction(state, 0)!
  assert.equal(move.type === 'play' && move.card, 'h0', 'the Cannon on turn 2')
  const later = table({ leader0: 'swu-SEC-016', units1: ['tough'], hand0: ['swu-LAW-206', 'big'] })
  later.round = 4
  later.players[0].resources = later.players[0].resources.slice(0, 5)
  for (const r of later.players[0].resources) r.exhausted = true
  later.players[0].base.upgrades = [{ id: 'hic', def: 'swu-HMW-172', owner: 0 }]
  const use = chooseAction(later, 0)!
  assert.ok(use.type === 'ability' && use.source === 'hic', `its Action, not ${JSON.stringify(use)}`)
})
test('Faith in Your Friends on turn 1 against a space deck (its units can’t reach the Spies), not against a ground one', () => {
  const state = table({ leader0: 'swu-LAW-018', hand0: ['swu-SEC-211', 'swu-IC27-151', 'cunhero', 'cunhero', 'cunning3'], deck0: Array(20).fill('cunning3') })
  state.round = 1
  state.players[0].resources = state.players[0].resources.slice(0, 2)
  for (const c of [...state.players[1].deck, ...state.players[1].hand, ...state.players[1].resources.map((r) => r.card)]) c.def = 'swu-ASH-222'
  const move = chooseAction(state, 0)!
  assert.equal(move.type === 'play' && move.card, 'h0', 'Faith first against space')
  const ground = structuredClone(state)
  for (const c of [...ground.players[1].deck, ...ground.players[1].hand, ...ground.players[1].resources.map((r) => r.card)]) c.def = 'big'
  const other = chooseAction(ground, 0)!
  assert.ok(!(other.type === 'play' && other.card === 'h0'), 'against ground: the Credit and R2-D2')
})
test('Faith in Your Friends: a card with a double Cunning icon (Cunning Ploy) counts twice, so Han Solo, Red Five and it disclose Cunning x3 Heroism x2', () => {
  let state = table({ hand0: ['swu-SEC-211', 'hanlike', 'red5like', 'ploy2'] })
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.equal(state.players[0].units.filter((u) => state.defs[u.def].name === 'Spy').length, 2)
})
test('Kelleran Beq (The Sabered Hand) with 8 resources: the 4-drop that hits as it lands (Krrsantan), not a plain one', () => {
  let state = table({ hand0: ['swu-LOF-100'], units1: ['big'], deck0: ['four', 'swu-HMW-046', 'four', ...Array(17).fill('small')] })
  state.players[0].resources = state.players[0].resources.slice(0, 8)
  const deck = state.players[0].deck
  const first = [...deck.filter((c) => c.def === 'four'), deck.find((c) => c.def === 'swu-HMW-046')!]
  state.players[0].deck = [...first, ...deck.filter((c) => !first.includes(c))]
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.ok(played(state, 'Krrsantan'))
  assert.equal(unit(state, 'u10'), undefined, '5 damage defeats the 5/5')
})
test('Kelleran Beq (The Sabered Hand): Mon Mothma, and Kelleran attacks a unit with Overwhelm', () => {
  let state = table({ hand0: ['swu-LOF-100'], units1: ['big'], deck0: ['four', 'swu-IC27-077', 'four', ...Array(17).fill('small')] })
  state.players[0].resources = state.players[0].resources.slice(0, 8)
  const deck = state.players[0].deck
  const first = [...deck.filter((c) => c.def === 'four'), deck.find((c) => c.def === 'swu-IC27-077')!]
  state.players[0].deck = [...first, ...deck.filter((c) => !first.includes(c))]
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.ok(played(state, 'Mon Mothma'))
  assert.equal(unit(state, 'u10'), undefined)
  assert.equal(state.players[1].base.damage, 2, '7 into a 5/5: 2 through')
})
test('Kelleran Beq (The Sabered Hand): in danger of dying, a Sentinel rather than the damage', () => {
  let state = table({ hand0: ['swu-LOF-100'], units1: ['big', 'big', 'big'], deck0: ['guard4', 'swu-HMW-046', 'four', ...Array(17).fill('small')] })
  state.players[0].resources = state.players[0].resources.slice(0, 8)
  state.players[0].base.damage = 21
  const deck = state.players[0].deck
  const first = [deck.find((c) => c.def === 'guard4')!, deck.find((c) => c.def === 'swu-HMW-046')!]
  state.players[0].deck = [...first, ...deck.filter((c) => !first.includes(c))]
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.ok(played(state, 'guard4'), 'Krrsantan kills one of three 5/5s: 10 power still reaches the 9 HP left')
})
test('Kelleran Beq (The Sabered Hand): in danger, a kill that ends the danger beats the Sentinel', () => {
  let state = table({ hand0: ['swu-LOF-100'], units1: ['big', 'big'], deck0: ['guard4', 'swu-HMW-046', 'four', ...Array(17).fill('small')] })
  state.players[0].resources = state.players[0].resources.slice(0, 8)
  state.players[0].base.damage = 21
  const deck = state.players[0].deck
  const first = [deck.find((c) => c.def === 'guard4')!, deck.find((c) => c.def === 'swu-HMW-046')!]
  state.players[0].deck = [...first, ...deck.filter((c) => !first.includes(c))]
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.ok(played(state, 'Krrsantan'))
})
test('Lando Calrissian (Full Sabacc): on the flip turn, deploys before a smaller play and lands the big card', () => {
  let state = table({ leader0: 'swu-LAW-018', units1: ['big', 'cheap'], hand0: ['swu-LAW-132', 'four', 'swu-HMW-234'] })
  state.players[0].resources = state.players[0].resources.slice(0, 7)
  state.players[0].credits = [{ id: 'c1', def: 'credit' }]
  for (let i = 0; i < 6 && state.players[0].hand.some((c) => c.def === 'swu-HMW-234'); i++) {
    state.active = 0
    const move = chooseAction(state, 0)!
    if (move.type === 'pass' || move.type === 'initiative') break
    state = byAI(act(state, 0, move))
  }
  assert.ok(played(state, 'Ritual Dragon'), 'the 8-cost played on the flip')
})
test('Lando Calrissian (Full Sabacc): deployed this round, a smaller card that leaves the 8-cost out of reach waits for it', () => {
  const state = table({ leader0: 'swu-LAW-018', units1: ['big', 'cheap'], hand0: ['fourplus', 'swu-HMW-234'] })
  const pl = state.players[0]
  pl.resources = pl.resources.slice(0, 7)
  for (const r of pl.resources.slice(0, 2)) r.exhausted = true
  pl.credits = [{ id: 'c1', def: 'credit' }, { id: 'c2', def: 'credit' }, { id: 'c3', def: 'credit' }]
  pl.leader.deployed = true
  pl.leader.epicUsed = true
  pl.units.push({ id: 'lando', def: 'swu-LAW-018', owner: 0, arena: 'ground', damage: 0, exhausted: true, upgrades: [], leader: true, entered: state.phaseCount } as UnitState)
  const move = chooseAction(state, 0)
  assert.ok(move?.type === 'play' && pl.hand.find((c) => c.id === move.card)?.def === 'swu-HMW-234', 'the 8-cost, not the 4-cost first')
})
test('Lando Calrissian (Full Sabacc): no Credit token on the flip turn, his ability first, then the deploy', () => {
  const state = table({ leader0: 'swu-LAW-018', units1: ['big'], hand0: ['swu-HMW-234'], deck0: Array(20).fill('cunningfill') })
  state.players[0].resources = state.players[0].resources.slice(0, 7)
  const move = chooseAction(state, 0)!
  assert.equal(move.type, 'ability')
})

// --- Icons 2027 Rares and Legendaries (2026-12-03) ---
test('Greedo deals his combat damage after the other unit, attacking or defending', () => {
  let s = table({ units0: ['swu-IC27-142'], units1: ['cheap'] })
  s = resolve(act(s, 0, { type: 'attack', attacker: 'u00', target: 'u10' }))
  assert.equal(unit(s, 'u00')!.damage, 2, 'he takes 2 first, survives')
  assert.ok(!unit(s, 'u10'), 'then deals his 5')
  s = table({ units0: ['swu-IC27-142'], units1: ['big'] })
  s = resolve(act(s, 0, { type: 'attack', attacker: 'u00', target: 'u10' }))
  assert.ok(!unit(s, 'u00'))
  assert.equal(unit(s, 'u10')!.damage, 0, 'defeated first, he deals none')
  s = table({ units0: ['big'], units1: ['swu-IC27-142'] })
  s = resolve(act(s, 0, { type: 'attack', attacker: 'u00', target: 'u10' }))
  assert.ok(!unit(s, 'u10'))
  assert.equal(unit(s, 'u00')!.damage, 0, 'defending, he is defeated before he deals his')
  s = table({ units0: ['cheap'], units1: ['swu-IC27-142'] })
  s = resolve(act(s, 0, { type: 'attack', attacker: 'u00', target: 'u10' }))
  assert.ok(!unit(s, 'u00'))
  assert.equal(unit(s, 'u10')!.damage, 2)
})
test('Asajj Ventress: from the hand, paid for, she takes the place of a ground unit attacking a base and deals her damage instead', () => {
  let s = table({ units0: ['cheap'], hand0: ['swu-IC27-147'] })
  s = act(s, 0, { type: 'attack', attacker: 'u00', target: 'base' })
  assert.match(s.prompt?.text ?? '', /Asajj Ventress/)
  s = resolve(yes(s))
  assert.equal(s.players[1].base.damage, 5)
  assert.ok(s.players[0].hand.some((c) => c.def === 'cheap'), 'the attacker back in hand')
  assert.ok(s.players[0].units.find((u) => u.def === 'swu-IC27-147')?.exhausted, 'she is in play, the attacker')
  assert.equal(ready(s, 0), 5)
})
test('Clone Commander Cody: another friendly Republic unit entering play gets an Experience token, others none', () => {
  let s = table({ units0: ['swu-IC27-076'], hand0: ['swu-SEC-098', 'cheap'] })
  s = resolve(act(s, 0, { type: 'play', card: 'h0' }))
  assert.equal(tokensOn(s, 'h0', 'Experience'), 1)
  s.active = 0
  s = resolve(act(s, 0, { type: 'play', card: 'h1' }))
  assert.equal(tokensOn(s, 'h1', 'Experience'), 0)
})
test('Admiral Holdo: her player draws 3 cards in the regroup phase', () => {
  let s = table({ units0: ['swu-IC27-038'] })
  const before = s.players.map((pl) => pl.hand.length)
  s = act(s, 0, { type: 'pass' })
  s = act(s, 1, { type: 'pass' })
  assert.equal(s.players[0].hand.length - before[0], 3)
  assert.equal(s.players[1].hand.length - before[1], 2)
})
test('Anakin Skywalker, Destined for Darkness: defeated, he draws Darth Vader from the deck; in the discard pile, no aspect penalty on Darth Vader', () => {
  let s = table({ hand0: ['vader'] })
  assert.equal(handPrice(s, 0, s.defs['vader']), 9)
  s.players[0].discard.push({ id: 'd0', def: 'swu-IC27-078' })
  assert.equal(handPrice(s, 0, s.defs['vader']), 5)
  s = table({ units0: ['swu-IC27-078'], units1: ['big'], deck0: [...Array(10).fill('big'), 'vader', 'big'] })
  s = resolve(act(s, 0, { type: 'attack', attacker: 'u00', target: 'u10' }))
  assert.ok(!unit(s, 'u00'))
  assert.ok(s.players[0].hand.some((c) => c.def === 'vader'))
})
test("Jabba the Hutt: the enemy unit he marks gives its attackers +4/+0 for the phase", () => {
  let s = table({ units0: ['swu-IC27-060', 'cheap'], units1: ['tough'] })
  s = resolve(act(s, 0, { type: 'ability', source: 'u00', index: 0 }))
  s.active = 0
  s = resolve(act(s, 0, { type: 'attack', attacker: 'u01', target: 'u10' }))
  assert.equal(unit(s, 'u10')!.damage, 6)
})
test('Soulless One: the enemy ground unit he chooses gets -3/-0 only while he is in play', () => {
  let s = table({ hand0: ['swu-IC27-019'], units1: ['big'] })
  s = resolve(act(s, 0, { type: 'play', card: 'h0' }))
  assert.equal(powerOf(s, unit(s, 'u10')!), 2)
  new Game(s, 1).defeat('h0')
  assert.equal(powerOf(s, unit(s, 'u10')!), 5)
})
test('The Invisible Hand: the next card played this phase costs 9 less', () => {
  let s = table({ hand0: ['swu-IC27-149', 'big'] })
  s = resolve(act(s, 0, { type: 'play', card: 'h0' }))
  assert.equal(ready(s, 0), 0)
  s.active = 0
  s = resolve(act(s, 0, { type: 'play', card: 'h1' }))
  assert.ok(unit(s, 'h1'), 'played for nothing')
})
test("Qi'ra: 2 Experience tokens as she is played; defeated, as many to another unit", () => {
  let s = table({ units0: ['cheap'], units1: ['big'], hand0: ['swu-IC27-045'] })
  s = resolve(act(s, 0, { type: 'play', card: 'h0' }))
  assert.equal(tokensOn(s, 'h0', 'Experience'), 2)
  s.active = 0
  unit(s, 'h0')!.exhausted = false
  s = resolve(act(s, 0, { type: 'attack', attacker: 'h0', target: 'u10' }))
  assert.ok(!unit(s, 'h0'))
  assert.equal(tokensOn(s, 'u00', 'Experience'), 2)
})
test('Kylo Ren, Relentless: ready again after his first attack of the phase, not his second', () => {
  let s = table({ units0: ['swu-IC27-106'] })
  s = resolve(act(s, 0, { type: 'attack', attacker: 'u00', target: 'base' }))
  assert.ok(!unit(s, 'u00')!.exhausted)
  s.active = 0
  s = resolve(act(s, 0, { type: 'attack', attacker: 'u00', target: 'base' }))
  assert.ok(unit(s, 'u00')!.exhausted)
  assert.equal(s.players[1].base.damage, 10)
})
test('The Ghost: a friendly unit dealing damage to the enemy base draws a card', () => {
  let s = table({ units0: ['swu-IC27-122', 'cheap'] })
  const hand = s.players[0].hand.length
  s = resolve(act(s, 0, { type: 'attack', attacker: 'u01', target: 'base' }))
  assert.equal(s.players[0].hand.length, hand + 1)
})
test('Boba Fett, Compensated If He Dies: the defender defeated, 2 resources readied', () => {
  let s = table({ units0: ['swu-IC27-146'], units1: ['cheap'] })
  for (const r of s.players[0].resources.slice(0, 3)) r.exhausted = true
  s = resolve(act(s, 0, { type: 'attack', attacker: 'u00', target: 'u10' }))
  assert.equal(ready(s, 0), 9)
})
test("General Grievous: each upgrade played on him chooses a mode not chosen this phase", () => {
  let s = table({ units0: ['swu-IC27-021'], hand0: ['plainup', 'plainup'] })
  const hand = s.players[0].hand.length
  s = resolve(act(s, 0, { type: 'play', card: 'h0', attachTo: 'u00' }))
  s.active = 0
  s = resolve(act(s, 0, { type: 'play', card: 'h1', attachTo: 'u00' }))
  assert.equal(s.players[0].hand.length, hand - 2 + 1, 'a card drawn once')
  assert.equal(tokensOn(s, 'u00', 'Experience'), 1, 'then the Experience token')
})
test("Betrayed Trust: the enemy unit deals no combat damage this phase, and still takes it", () => {
  let s = table({ units0: ['big'], units1: ['big'], hand0: ['swu-IC27-055'] })
  s = resolve(act(s, 0, { type: 'play', card: 'h0' }))
  s.active = 0
  s = resolve(act(s, 0, { type: 'attack', attacker: 'u00', target: 'u10' }))
  assert.equal(unit(s, 'u00')!.damage, 0)
  assert.ok(!unit(s, 'u10'))
})
test("Frozen in Carbonite: the unit it goes on is exhausted and can't ready, the regroup phase's included", () => {
  let s = table({ units1: ['big'], hand0: ['swu-IC27-150'] })
  s = resolve(act(s, 0, { type: 'play', card: 'h0', attachTo: 'u10' }))
  assert.ok(unit(s, 'u10')!.exhausted)
  new Game(s).ready('u10')
  assert.ok(unit(s, 'u10')!.exhausted)
})
test('Frozen in Carbonite: the AI puts it on an enemy unit', () => {
  let s = table({ units0: ['big'], units1: ['big'], hand0: ['swu-IC27-150'] })
  s = byAI(act(s, 0, chooseAction(s, 0)!))
  assert.ok(!unit(s, 'u00')!.upgrades.length)
})
test('Maz Kanata, It Calls to You: an Experience token as her player resources a card (Resupply Carrier)', () => {
  let s = table({ units0: ['swu-IC27-089'], hand0: ['swu-IC27-092'] })
  const resources = s.players[0].resources.length
  s = resolve(act(s, 0, { type: 'play', card: 'h0' }))
  assert.equal(s.players[0].resources.length, resources + 1)
  assert.equal(tokensOn(s, 'u00', 'Experience'), 1)
})
test('Moff Gideon, Cold Calling: 2 less once a friendly unit was defeated this phase', () => {
  const s = table({ units0: ['cheap'], hand0: ['swu-IC27-022'] })
  assert.equal(new Game(s).price(0, 'h0'), 5)
  new Game(s, 1).defeat('u00')
  assert.equal(new Game(s).price(0, 'h0'), 3)
})
test('I Am Your Father: the AI says "no" for a dear unit 7 damage defeats (3 cards drawn), takes it on a cheap one', () => {
  let s = table({ units1: ['big'], hand0: ['swu-IC27-185'] })
  const deck = s.players[0].deck.length
  s = resolve(act(s, 0, { type: 'play', card: 'h0' }))
  assert.ok(unit(s, 'u10'))
  assert.equal(s.players[0].deck.length, deck - 3)
  s = table({ units1: ['small'], hand0: ['swu-IC27-185'] })
  s = resolve(act(s, 0, { type: 'play', card: 'h0' }))
  assert.ok(!unit(s, 'u10'))
})
test('Shoot First: +1/+0 and its combat damage first, so a defender it defeats deals none', () => {
  let s = table({ units0: ['cheap'], units1: ['cheap'], hand0: ['swu-IC27-175'] })
  s = act(s, 0, { type: 'play', card: 'h0' })
  while (s.prompt) s = s.prompt.text.startsWith('Choose what') ? answer(s, 'u10') : act(s, s.prompt.player, chooseAction(s, s.prompt.player)!)
  assert.ok(!unit(s, 'u10'))
  assert.equal(unit(s, 'u00')!.damage, 0)
})
test('Concord Dawn Interceptors: +2/+0 while defending only', () => {
  let s = table({ units0: ['swu-ASH-109'], units1: ['swu-IC27-036'] })
  assert.equal(powerOf(s, unit(s, 'u10')!), 1)
  s = resolve(act(s, 0, { type: 'attack', attacker: 'u00', target: 'u10' }))
  assert.equal(unit(s, 'u00')!.damage, 3)
})
test('Asajj Ventress, Bald and Beautiful: the attacker survived, a resource readied', () => {
  let s = table({ leader0: 'swu-IC27-007', units0: ['big'] })
  for (const r of s.players[0].resources.slice(0, 3)) r.exhausted = true
  s = act(s, 0, { type: 'ability', source: 'leader', index: 0 })
  while (s.prompt) s = s.prompt.text.startsWith('Choose what') ? answer(s, 'base1') : act(s, s.prompt.player, chooseAction(s, s.prompt.player)!)
  assert.equal(ready(s, 0), 8)
  assert.equal(s.players[1].base.damage, 5)
})
test('Lethal Crackdown: the unit defeated, its power dealt to its own base', () => {
  let s = table({ units1: ['big', 'cheap'], hand0: ['swu-IC27-030'] })
  s = resolve(act(s, 0, { type: 'play', card: 'h0' }))
  assert.ok(!unit(s, 'u10'), 'the dearest')
  assert.equal(s.players[0].base.damage, 5)
})
test("Dogfight: an exhausted unit attacks, but not a base", () => {
  let s = table({ units0: ['big'], units1: ['cheap'], hand0: ['swu-IC27-094'] })
  unit(s, 'u00')!.exhausted = true
  s = resolve(act(s, 0, { type: 'play', card: 'h0' }))
  assert.ok(!unit(s, 'u10'))
  assert.equal(s.players[1].base.damage, 0)
})
test("A deck's arts go into the game, both players seeing them", () => {
  const state = createGame({
    seed: 3,
    defs,
    decks: [
      { name: 'One', leader: 'leader', base: 'plain', deck: Array(20).fill('big'), arts: { big: 'IC27-046' } },
      { name: 'Two', leader: 'leader', base: 'plain', deck: Array(20).fill('big') },
    ],
  })
  assert.deepEqual(state.arts, [{ big: 'IC27-046' }, {}])
  assert.deepEqual(viewFor(state, 1).arts, [{ big: 'IC27-046' }, {}])
})
test('Death Trooper: 2 damage to a friendly ground unit and 2 to an enemy one', () => {
  let s = table({ units0: ['big'], units1: ['cheap'], hand0: ['swu-IC27-017'] })
  s = resolve(act(s, 0, { type: 'play', card: 'h0' }))
  assert.equal(unit(s, 'u00')!.damage, 2, 'the friendly unit with the most HP left')
  assert.ok(!unit(s, 'u10'), 'the enemy unit defeated')
})
test('Avenger: 1 damage to each other unit, not itself', () => {
  let s = table({ units0: ['big'], units1: ['cheap'], hand0: ['swu-IC27-028'] })
  s = resolve(act(s, 0, { type: 'play', card: 'h0' }))
  assert.equal(unit(s, 'u00')!.damage, 1)
  assert.equal(unit(s, 'u10')!.damage, 1)
  assert.equal(played(s, 'Avenger').damage, 0)
})
test('Han Solo, Scruffy-Looking Nerf Herder: the defender gets -2/-0', () => {
  let s = table({ units0: ['swu-IC27-161'], units1: ['big'] })
  s = resolve(act(s, 0, { type: 'attack', attacker: 'u00', target: 'u10' }))
  assert.equal(unit(s, 'u00')!.damage, 3, 'struck back for 5 - 2')
})
test('Canto Bight: once a game, a card played ignoring 1 aspect penalty', () => {
  let state = table({ base0: 'swu-LAW-028', hand0: ['vigilant'] })
  const epic = legalActions(state, 0).find((a) => a.type === 'ability' && a.source === 'base0')
  assert.ok(epic)
  state = act(state, 0, epic!)
  if (state.prompt) state = answer(state, 'h0')
  assert.equal(ready(state, 0), 7, 'paid 3, not 5')
})
test('Canto Bight ignores only a Vigilance, Command, Aggression or Cunning penalty, not Heroism', () => {
  const state = table({ leader0: 'swu-IC27-003', base0: 'swu-LAW-028', hand0: ['heroic'] })
  assert.equal(legalActions(state, 0).some((a) => a.type === 'ability' && a.source === 'base0'), false)
})
test("Rampart doesn't ready at the regroup under 4 power; the other units do", () => {
  let state = table({ units0: ['swu-JTL-182', 'big'], hand0: [] })
  for (const u of state.players[0].units) u.exhausted = true
  state.phase = 'regroup'
  for (const pl of state.players) pl.regroupDone = false
  state.initiative = state.active = 1
  state = act(state, 1, { type: 'resource', cards: [] })
  state = act(state, 0, { type: 'resource', cards: [] })
  assert.equal(unit(state, 'u00')!.exhausted, true, 'Rampart, 3 power, stays exhausted')
  assert.equal(unit(state, 'u01')!.exhausted, false)
})
test("Emissary's Sheathipede: defeated, its opponent readies a resource", () => {
  let state = table({ units0: ['big'], units1: ['swu-SEC-215'] })
  state.players[0].units[0].arena = 'space'
  state.players[1].resources.forEach((r) => (r.exhausted = true))
  state = resolve(act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' }))
  assert.ok(!unit(state, 'u10'), 'defeated')
  assert.equal(state.players[0].resources.filter((r) => !r.exhausted).length, state.players[0].resources.length)
  assert.equal(state.players[1].resources.filter((r) => !r.exhausted).length, 0, 'its own controller readies nothing')
})
test('Death Space Skirmisher exhausts a unit only with another friendly space unit', () => {
  const play = (units0: string[]) => {
    let state = table({ units0, units1: ['big'], hand0: ['swu-JTL-217'] })
    state = resolve(act(state, 0, { type: 'play', card: 'h0' }))
    return unit(state, 'u10')!.exhausted
  }
  assert.equal(play(['swu-JTL-149']), true, 'the enemy unit exhausted')
  assert.equal(play(['big']), false, 'no other space unit: nothing')
})
test('Kylo Ren gives Rampart (3 power, readies at 4) its Experience token rather than claim the initiative', () => {
  let state = table({ leader0: 'swu-IC27-003', units0: ['swu-JTL-182'], hand0: ['vigilant', 'vigilant'] })
  state.players[0].units[0].exhausted = true
  // Nothing else to do: its resources spent
  for (const r of state.players[0].resources) r.exhausted = true
  const move = chooseAction(state, 0)
  assert.equal(move?.type === 'ability' && move.source, 'leader', `it ${JSON.stringify(move)}`)
  state = act(state, 0, move!)
  while (state.prompt?.player === 0) state = act(state, 0, chooseAction(state, 0)!)
  assert.equal(tokensOn(state, 'u00', 'Experience'), 1, 'the Experience token on Rampart')
})
test("Chancellor Palpatine waits for a leader unit (his Spy tokens): round 2, Kylo Ren plays Stolen AT-Hauler", () => {
  const state = table({ leader0: 'swu-IC27-003', hand0: ['swu-SEC-082', 'swu-JTL-221'] })
  state.players[0].resources = state.players[0].resources.slice(0, 3)
  state.players[1].resources = state.players[1].resources.slice(0, 3)
  state.round = 2
  const move = chooseAction(state, 0)
  assert.equal(move?.type === 'play' && state.defs[state.players[0].hand.find((c) => c.id === move.card)!.def].name, 'Stolen AT-Hauler', `it ${JSON.stringify(move)}`)
})
// The AI's moves for player 0 until it passes or claims, the opponent's moves played by the AI too
function turnOf(state: GameState, steps = 30) {
  const moves: Action[] = []
  for (let i = 0; i < steps && state.phase === 'action'; i++) {
    const p = state.prompt ? state.prompt.player : state.active
    const move = chooseAction(state, p)
    if (!move) break
    if (p === 0 && !state.prompt) moves.push(move)
    state = act(state, p, move)
    if (p === 0 && (move.type === 'pass' || move.type === 'initiative')) break
  }
  return moves
}
test('Support: Migs Mayfeld is played before the only unit attacks, the attack made through him', () => {
  const state = table({ units0: ['big'], hand0: ['swu-ASH-168'] })
  for (const pl of state.players) pl.resources = pl.resources.slice(0, 3)
  const moves = turnOf(state)
  const play = moves.findIndex((m) => m.type === 'play')
  const attack = moves.findIndex((m) => m.type === 'attack')
  assert.ok(play >= 0, `it played Migs: ${JSON.stringify(moves)}`)
  assert.ok(attack < 0 || play < attack, `Migs before any attack of its own: ${JSON.stringify(moves)}`)
})
test("Kylo Ren: the Experience token first, then the Support unit and its attack", () => {
  const state = table({ leader0: 'swu-IC27-003', units0: ['big'], hand0: ['swu-ASH-168', 'vigilant', 'vigilant'] })
  for (const pl of state.players) pl.resources = pl.resources.slice(0, 3)
  const moves = turnOf(state)
  const at = (test: (m: Action) => boolean) => moves.findIndex(test)
  const xp = at((m) => m.type === 'ability' && m.source === 'leader')
  const play = at((m) => m.type === 'play' && m.card === 'h0')
  const attack = at((m) => m.type === 'attack')
  assert.ok(play >= 0, `it played Migs: ${JSON.stringify(moves)}`)
  if (xp >= 0) assert.ok(xp < play, `the token before Migs: ${JSON.stringify(moves)}`)
  assert.ok(attack < 0 || play < attack, `Migs before any attack of its own: ${JSON.stringify(moves)}`)
})
test('Canto Bight: the AI plays its off-aspect card through the base, not at full price', () => {
  const state = table({ leader0: 'swu-IC27-003', base0: 'swu-LAW-028', hand0: ['vigilant'] })
  for (const pl of state.players) pl.resources = pl.resources.slice(0, 6)
  const moves = turnOf(state)
  assert.ok(!moves.some((m) => m.type === 'play' && m.card === 'h0'), `not paid in full: ${JSON.stringify(moves)}`)
  assert.ok(moves.some((m) => m.type === 'ability' && m.source === 'base0'), `through Canto Bight: ${JSON.stringify(moves)}`)
})

// --- Legacy of Skywalker (SKY) ---
test('Luke Skywalker (SKY): Bolster 2 defeats him for 2 Experience tokens on the unit entering play', () => {
  let state = table({ units0: ['swu-SKY-212'], hand0: ['cheap'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  assert.equal(state.prompt?.source, 'swu-SKY-212')
  state = yes(state)
  assert.ok(!unit(state, 'u00'), 'Luke defeated')
  assert.equal(tokensOn(state, 'h0', 'Experience'), 2)
})
test('Bolster on a leader: the AI defeats Rose Tico for Kylo Ren (5/3) unless he dies anyway', () => {
  const rose = (leader: string, foes: string[]) => {
    let state = table({ leader0: leader, units0: ['swu-SKY-115'], units1: foes })
    state = act(state, 0, { type: 'deploy' })
    for (let i = 0; i < 5 && state.prompt && state.prompt.source !== 'swu-SKY-115'; i++) state = answer(state, state.prompt.options[0].id)
    assert.equal(state.prompt?.source, 'swu-SKY-115')
    return state.prompt!.ai
  }
  assert.equal(rose('swu-IC27-003', ['hitter3']), 'yes', 'a 3-power attacker: 7/5 is out of its reach')
  assert.equal(rose('swu-IC27-003', ['hitter5']), 'no', 'a 5-power attacker defeats him anyway')
  assert.equal(rose('swu-IC27-003', []), 'yes', 'nothing on board: stacking on a leader is safe')
  assert.equal(rose('swu-IC27-004', ['hitter3']), 'yes', 'Mace (4/7) made 6/9, out of reach of more')
})
test('Bolster: a leader deployed is a unit entering play; Luke defeated for 2 Experience tokens on it', () => {
  let state = table({ leader0: 'swu-IC27-004', units0: ['swu-SKY-212'] })
  state = act(state, 0, { type: 'deploy' })
  for (let i = 0; i < 5 && state.prompt && state.prompt.source !== 'swu-SKY-212'; i++) state = answer(state, state.prompt.options[0].id)
  assert.equal(state.prompt?.source, 'swu-SKY-212')
  state = yes(state)
  assert.ok(!unit(state, 'u00'), 'Luke defeated')
  assert.equal(tokensOn(state, 'L0', 'Experience'), 2)
})
test('Luke Skywalker (SKY): exhausts each other unit in the arena chosen, defeated as the regroup phase starts', () => {
  let state = table({ units0: ['cheap'], units1: ['big', 'vehicle'], hand0: ['swu-SKY-212'] })
  state.players[1].units[1].arena = 'space'
  state = act(state, 0, { type: 'play', card: 'h0' })
  state = answer(state, '0')
  assert.ok(unit(state, 'u10')!.exhausted && unit(state, 'u00')!.exhausted)
  assert.ok(!unit(state, 'u11')!.exhausted, 'space untouched')
  state = act(state, state.active, { type: 'pass' })
  state = act(state, state.active, { type: 'pass' })
  state = byAI(state)
  assert.ok(!state.players[0].units.some((u) => u.id === 'h0'), 'Luke defeated at the regroup phase')
})
test('Mace Windu (SKY): double power attacking a unit, not a base', () => {
  let state = table({ units0: ['swu-SKY-165'], units1: ['swu-SKY-165'] })
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  state = byAI(state)
  assert.equal(unit(state, 'u10')?.damage ?? 8, 8, '8 damage: defeated')
  let base = table({ units0: ['swu-SKY-165'] })
  base = byAI(act(base, 0, { type: 'attack', attacker: 'u00', target: 'base' }))
  assert.equal(base.players[1].base.damage, 4)
})
test('Aayla Secura (SKY): the next Jedi unit played this phase enters play ready', () => {
  let state = table({ units0: ['swu-SKY-206'], hand0: ['cheap', 'forceUnit'] })
  state = byAI(act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' }))
  state.active = 0
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.ok(played(state, 'cheap').exhausted, 'not a Jedi')
  state.active = 0
  state = byAI(act(state, 0, { type: 'play', card: 'h1' }))
  assert.ok(!played(state, 'forceUnit').exhausted, 'the Jedi enters ready')
})
test('Ezra Bridger (SKY): a card discarded returns a unit of the same cost', () => {
  let state = table({ units1: ['big', 'cheap'], hand0: ['swu-SKY-210', 'cheap'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  state = answer(state, 'h1')
  state = answer(state, 'u11')
  assert.ok(!unit(state, 'u11'), 'returned')
  assert.ok(state.players[1].hand.some((c) => c.id === 'u11'))
  assert.ok(state.players[0].discard.some((c) => c.id === 'h1'))
})
test('Leia Organa (SKY): inherit Force purges a Force card, then returns a unit', () => {
  let state = table({ units1: ['big'], hand0: ['swu-SKY-215'] })
  state.players[0].discard = [{ id: 'd0', def: 'forceUnit' }]
  state = act(state, 0, { type: 'play', card: 'h0' })
  state = answer(state, 'd0')
  state = answer(state, 'u10')
  assert.equal(state.players[0].discard.length, 0, 'purged')
  assert.ok(!unit(state, 'u10'))
  const none = table({ units1: ['big'], hand0: ['swu-SKY-215'] })
  const after = byAI(act(none, 0, { type: 'play', card: 'h0' }))
  assert.ok(unit(after, 'u10'), 'nothing to inherit: no return')
})
test('The Skywalker Lightsaber (SKY): not on a Vehicle; inherit Jedi for 4 damage, the AI too', () => {
  const lightsaber = defs.find((d) => d.id === 'swu-SKY-167')!
  assert.deepEqual(lightsaber.attach?.not, ['Vehicle'])
  let state = table({ units0: ['cheap'], units1: ['big'], hand0: ['swu-SKY-167'] })
  state.players[0].discard = [{ id: 'd0', def: 'forceUnit' }]
  state = byAI(act(state, 0, { type: 'play', card: 'h0', attachTo: 'u00' }))
  assert.equal(unit(state, 'u10')!.damage, 4)
  assert.equal(state.players[0].discard.length, 0)
})
test("Rey (SKY): her Action plays a unit, then discards a Jedi from the top 3; deployed, she uses an inherited card's When Played", () => {
  let state = table({ leader0: 'swu-SKY-014', hand0: ['cheap'] })
  state.players[0].deck = ['big', 'forceUnit', 'big', 'big'].map((def, i) => ({ id: `k${i}`, def }))
  state = act(state, 0, { type: 'ability', source: 'leader', index: 0 })
  state = byAI(state)
  assert.ok(played(state, 'cheap'))
  assert.ok(state.players[0].discard.some((c) => c.def === 'forceUnit'), 'the Jedi discarded')
  // Deployed with Luke Skywalker (SKY) in the discard pile: his When Played exhausts the enemy ground units
  let deploy = table({ leader0: 'swu-SKY-014', units1: ['big'] })
  deploy.players[0].discard = [{ id: 'd0', def: 'swu-SKY-212' }]
  deploy = act(deploy, 0, { type: 'deploy' })
  deploy = answer(deploy, 'd0')
  deploy = answer(deploy, '0')
  assert.ok(unit(deploy, 'u10')!.exhausted, "Luke's When Played, as Rey's")
  assert.equal(deploy.players[0].discard.length, 0, 'purged')
})

test('Kylo Ren, Force Majeure: his Action attacks dealing remaining HP; deployed, friendly attackers do', () => {
  let state = table({ leader0: 'swu-SKY-003', units0: ['sky-wall'] })
  state = byAI(act(state, 0, { type: 'ability', source: 'leader', index: 0 }))
  assert.equal(state.players[1].base.damage, 8, '8 remaining HP, not 1 power')
  let deployed = table({ leader0: 'swu-SKY-003', units0: ['sky-wall'] })
  deployed = act(deployed, 0, { type: 'deploy' })
  deployed.active = 0
  deployed = byAI(act(deployed, 0, { type: 'attack', attacker: 'u00', target: 'base' }))
  assert.equal(deployed.players[1].base.damage, 8)
})
test("Kylo Ren's Lightsaber: the unit defends dealing its remaining HP", () => {
  let state = table({ units0: ['big'], units1: ['sky-wall'] })
  state.players[1].units[0].upgrades = [{ id: 'ls', def: 'swu-SKY-053', owner: 1 }]
  state = byAI(act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' }))
  assert.ok(!unit(state, 'u00'), '11 remaining HP back: the attacker is defeated')
})
test("Thrawn's Legionnaire: defeated, inherit Trooper returns it to the hand", () => {
  let state = table({ units0: ['swu-SKY-044'], units1: ['big'] })
  state.players[0].discard = [{ id: 'd0', def: 'trooper' }]
  state = byAI(act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' }))
  assert.ok(state.players[0].hand.some((c) => c.id === 'u00'), 'back in hand')
  assert.equal(state.players[0].discard.length, 0, 'the Trooper purged')
})
test('Albrekh: an upgrade from the top 8, its next copy 2 less this phase', () => {
  let state = table({ hand0: ['swu-SKY-046'] })
  state.players[0].deck = ['big', 'upgrade2', 'big', 'upgrade2'].map((def, i) => ({ id: `k${i}`, def }))
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.ok(state.players[0].hand.some((c) => c.def === 'upgrade2'))
  assert.equal(handPrice(state, 0, state.defs.upgrade2), 1)
})
test('Supporting UA-TT: heals up to 5 among friendly units', () => {
  let state = table({ units0: ['sky-wall', 'big'], hand0: ['swu-SKY-049'] })
  state.players[0].units[0].damage = 3
  state.players[0].units[1].damage = 4
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.equal(unit(state, 'u00')!.damage + unit(state, 'u01')!.damage, 2)
})
test('Anakin Skywalker, Small Fry: an Experience token with another unique unit only', () => {
  let state = table({ units0: ['swu-SKY-206'], hand0: ['swu-SKY-058'] })
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.equal(tokensOn(state, 'h0', 'Experience'), 1)
  let alone = table({ units0: ['big'], hand0: ['swu-SKY-058'] })
  alone = byAI(act(alone, 0, { type: 'play', card: 'h0' }))
  assert.equal(tokensOn(alone, 'h0', 'Experience'), 0)
})
test('Bash: a friendly unit deals its remaining HP to another unit in its arena', () => {
  let state = table({ units0: ['sky-wall'], units1: ['big'], hand0: ['swu-SKY-139'] })
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.ok(!unit(state, 'u10'), '8 damage defeats the 5/5')
})
test("Kylo Ren's Helmet: played from the discard pile onto Kylo Ren only", () => {
  const state = table({ leader0: 'swu-SKY-003', units0: ['big'] })
  state.players[0].discard = [{ id: 'd0', def: 'swu-SKY-250' }]
  assert.ok(!legalActions(state, 0).some((a) => a.type === 'play' && a.card === 'd0'), 'no Kylo Ren')
  let deployed = act(state, 0, { type: 'deploy' })
  deployed.active = 0
  const plays = legalActions(deployed, 0).filter((a) => a.type === 'play' && a.card === 'd0')
  assert.equal(plays.length, 1)
  assert.equal(plays[0].type === 'play' && plays[0].attachTo, deployed.players[0].units.find((u) => u.leader)!.id)
})

// --- Premier's Jedi, batch 1 ---
const leaderUnit = (state: GameState, p: PlayerId = 0) => state.players[p].units.find((u) => u.leader)!
test('Kanan Jarrus, Help Us Survive: a Shield token on a Spectre for 1; deployed, +2/+2 beside another Spectre', () => {
  let state = table({ leader0: 'swu-LOF-004', units0: ['spectre', 'big'] })
  assert.ok(legalActions(state, 0).some((a) => a.type === 'ability' && a.source === 'leader'))
  state = act(state, 0, { type: 'ability', source: 'leader', index: 0 })
  state = byAI(state)
  assert.equal(tokensOn(state, 'u00', 'Shield'), 1)
  let deployed = table({ leader0: 'swu-LOF-004', units0: ['spectre'] })
  deployed = byAI(act(deployed, 0, { type: 'deploy' }))
  assert.equal(powerOf(deployed, leaderUnit(deployed)), 5)
})
test('Avar Kriss: her Action makes the Force with you; deployed with it, +4/+0 and Overwhelm', () => {
  let state = table({ leader0: 'swu-LOF-007' })
  state = act(state, 0, { type: 'ability', source: 'leader', index: 0 })
  assert.ok(state.force?.[0])
  let deployed = table({ leader0: 'swu-LOF-007' })
  deployed.force = [true, false]
  deployed = byAI(act(deployed, 0, { type: 'deploy' }))
  const avar = leaderUnit(deployed)
  assert.equal(powerOf(deployed, avar), 8)
  assert.ok(keywordsOf(deployed, avar).overwhelm)
})
test('Kit Fisto: 2 damage once a Jedi unit attacked this phase; deployed, +1/+0 for each other Jedi', () => {
  let state = table({ leader0: 'swu-LOF-011', units0: ['forceUnit'], units1: ['cheap'] })
  assert.ok(!legalActions(state, 0).some((a) => a.type === 'ability' && a.source === 'leader'), 'no Jedi attacked yet')
  state = byAI(act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' }))
  state.active = 0
  state = byAI(act(state, 0, { type: 'ability', source: 'leader', index: 0 }))
  assert.ok(!unit(state, 'u10'), 'the 2/2 defeated')
  let deployed = table({ leader0: 'swu-LOF-011', units0: ['forceUnit', 'forceUnit'] })
  deployed = byAI(act(deployed, 0, { type: 'deploy' }))
  assert.equal(powerOf(deployed, leaderUnit(deployed)), 3)
})
test('Barriss Offee: use the Force, an event from hand for 1 less', () => {
  let state = table({ leader0: 'swu-LOF-013', hand0: ['command'] })
  state.force = [true, false]
  const before = ready(state, 0)
  state = byAI(act(state, 0, { type: 'ability', source: 'leader', index: 0 }))
  assert.ok(state.players[0].discard.some((c) => c.id === 'h0'), 'the event played')
  assert.equal(before - ready(state, 0), 2, '1, its Command penalty 2, 1 less')
  assert.ok(!state.force?.[0])
})
test('Qui-Gon Jinn, Student of the Living Force: a unit back to hand, a cheaper one played free', () => {
  let state = table({ leader0: 'swu-LOF-016', units0: ['big'], hand0: ['cheap'] })
  state.force = [true, false]
  const before = ready(state, 0)
  state = byAI(act(state, 0, { type: 'ability', source: 'leader', index: 0 }))
  assert.ok(state.players[0].hand.some((c) => c.id === 'u00'), 'the 5-cost returned')
  assert.ok(played(state, 'cheap'), 'the 2-cost played')
  assert.equal(ready(state, 0), before)
})
test('Anakin Skywalker, Tempted by the Dark Side: a Villainy event, its aspect penalties ignored', () => {
  let state = table({ leader0: 'swu-LOF-018', hand0: ['villainEvent'] })
  state.force = [true, false]
  const before = ready(state, 0)
  state = byAI(act(state, 0, { type: 'ability', source: 'leader', index: 0 }))
  assert.ok(state.players[0].discard.some((c) => c.id === 'h0'))
  assert.equal(before - ready(state, 0), 2, 'its printed cost only')
})
test('Pong Krell: having attacked, he may defeat a unit with less remaining HP than his power', () => {
  let state = table({ units0: ['swu-LOF-038'], units1: ['small', 'big'] })
  state.players[1].units[1].damage = 4
  state = byAI(act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' }))
  assert.ok(!unit(state, 'u11'), '1 remaining HP, under his 2 power')
  assert.ok(unit(state, 'u10'), '4 HP stays')
})
test('Ezra Bridger, Attuned With Life: an Experience token on another Spectre as he attacks', () => {
  let state = table({ units0: ['swu-LOF-046', 'spectre'] })
  state = byAI(act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' }))
  assert.equal(tokensOn(state, 'u01', 'Experience'), 1)
})
test('Itinerant Warrior: use the Force to heal 3 from a base', () => {
  let state = table({ hand0: ['swu-LOF-048'] })
  state.force = [true, false]
  state.players[0].base.damage = 5
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.equal(state.players[0].base.damage, 2)
  assert.equal(tokensOn(state, 'h0', 'Shield'), 1)
})
test('Jedi Guardian: +2/+0 while defending', () => {
  let state = table({ units0: ['big'], units1: ['swu-LOF-049'] })
  state = byAI(act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' }))
  assert.ok(!unit(state, 'u00'), '6 back defeats the 5/5')
})

// --- Premier's Jedi, batch 2 ---
test('Plo Koon: Grit while the Force is with you', () => {
  const state = table({ units0: ['swu-LOF-050'] })
  state.players[0].units[0].damage = 3
  assert.equal(powerOf(state, state.players[0].units[0]), 6)
  state.force = [true, false]
  assert.equal(powerOf(state, state.players[0].units[0]), 9)
})
test('Jedi Holocron: its unit heals 3 from another unit as it attacks', () => {
  let state = table({ units0: ['forceUnit', 'big'], hand0: ['swu-LOF-051'] })
  state.players[0].units[1].damage = 4
  state = byAI(act(state, 0, { type: 'play', card: 'h0', attachTo: 'u00' }))
  state.active = 0
  state = byAI(act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' }))
  assert.equal(unit(state, 'u01')!.damage, 1)
})
test('Jedi Trials: an Experience token as it attacks; the Jedi trait at 4 upgrades', () => {
  let state = table({ units0: ['forceOnly'], hand0: ['swu-LOF-052'] })
  state = byAI(act(state, 0, { type: 'play', card: 'h0', attachTo: 'u00' }))
  state.active = 0
  state = byAI(act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' }))
  assert.equal(tokensOn(state, 'u00', 'Experience'), 1)
  const g = new Game(state)
  assert.ok(!g.hasTrait(unit(state, 'u00')!, 'Jedi'))
  g.giveToken('u00', 'Experience')
  g.giveToken('u00', 'Shield')
  assert.ok(g.hasTrait(unit(state, 'u00')!, 'Jedi'))
})
test('Padawan Starfighter: +1/+1 beside a Force unit', () => {
  const state = table({ units0: ['swu-LOF-060'] })
  assert.equal(powerOf(state, state.players[0].units[0]), 1)
  const with2 = table({ units0: ['swu-LOF-060', 'forceUnit'] })
  assert.equal(powerOf(with2, with2.players[0].units[0]), 2)
})
test('Jedi Consular: use the Force, a unit from hand for 2 less', () => {
  let state = table({ units0: ['swu-LOF-094'], hand0: ['big'] })
  state.force = [true, false]
  const before = ready(state, 0)
  state = byAI(act(state, 0, { type: 'ability', source: 'u00', index: 0 }))
  assert.ok(unit(state, 'h0'))
  assert.equal(before - ready(state, 0), 3)
})
test('Eeth Koth: defeated, the Force puts him into play as a resource', () => {
  let state = table({ units0: ['swu-LOF-097'], units1: ['huge'] })
  state.force = [true, false]
  const before = state.players[0].resources.length
  state = byAI(act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' }))
  assert.equal(state.players[0].resources.length, before + 1)
  assert.ok(!state.players[0].discard.some((c) => c.id === 'u00'))
})
test('Paladin Training Corvette: Experience tokens on up to 3 Force units', () => {
  let state = table({ units0: ['forceUnit', 'forceUnit'], hand0: ['swu-LOF-099'] })
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.equal(tokensOn(state, 'u00', 'Experience'), 1)
  assert.equal(tokensOn(state, 'u01', 'Experience'), 1)
})
test('Yoda, My Ally is the Force: using the Force deals twice his side\'s units in damage', () => {
  let state = table({ units0: ['swu-LOF-101', 'cheap'], units1: ['huge'], hand0: ['swu-LOF-048'] })
  state.force = [true, false]
  state.players[0].base.damage = 5
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.equal(unit(state, 'u10')!.damage, 6, '3 units: 6 damage')
})
test('Sifo-Dyas: defeated, Clone units of 4 or less discarded and free to play this phase', () => {
  let state = table({ units0: ['swu-LOF-117'], units1: ['huge'] })
  state.players[0].deck = [{ id: 'd1', def: 'clone2' }, { id: 'd2', def: 'clone2' }, { id: 'd3', def: 'clone2' }, { id: 'd4', def: 'cheap' }]
  state = byAI(act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' }))
  const freed = state.players[0].discard.filter((c) => c.def === 'clone2').map((c) => c.id)
  assert.equal(freed.length, 2)
  state.active = 0
  const plays = legalActions(state, 0).filter((a) => a.type === 'play' && freed.includes(a.card))
  assert.equal(plays.length, 2)
  const before = ready(state, 0)
  state = byAI(act(state, 0, plays[0]))
  assert.equal(ready(state, 0), before, 'free')
})
test('Ki-Adi-Mundi: use the Force to draw 2', () => {
  let state = table({ hand0: ['swu-LOF-146'] })
  state.force = [true, false]
  state.players[0].deck = [{ id: 'd1', def: 'cheap' }, { id: 'd2', def: 'cheap' }, { id: 'd3', def: 'cheap' }]
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.equal(state.players[0].hand.length, 2)
})

// --- Premier's Jedi, batch 3 ---
test('Mace Windu, Leaping Into Action: use the Force for 4 damage', () => {
  let state = table({ hand0: ['swu-LOF-149'], units1: ['big'] })
  state.force = [true, false]
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.equal(unit(state, 'u10')!.damage, 4)
})
test('Cin Drallig: a Lightsaber from hand onto him for free, and he readies', () => {
  let state = table({ hand0: ['swu-LOF-150', 'saber'] })
  state.players[0].resources = state.players[0].resources.concat(Array.from({ length: 4 }, (_, i) => ({ card: { id: `xr${i}`, def: 'cheap' }, exhausted: false })))
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  const cin = unit(state, 'h0')!
  assert.ok(cin.upgrades.some((c) => c.id === 'h1'))
  assert.ok(!cin.exhausted)
})
test('Jedi in Hiding: defeated, the Force makes the opponent discard', () => {
  let state = table({ units0: ['swu-LOF-159'], units1: ['huge'] })
  state.force = [true, false]
  const before = state.players[1].hand.length
  state = byAI(act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' }))
  assert.equal(state.players[1].hand.length, before - 1)
})
test('Quinlan Vos: at 6 power, 2 more to the enemy base', () => {
  let state = table({ units0: ['swu-LOF-163'] })
  state = byAI(act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' }))
  assert.equal(state.players[1].base.damage, 4)
  let strong = table({ units0: ['swu-LOF-163'] })
  new Game(strong).giveToken('u00', 'Experience')
  new Game(strong).giveToken('u00', 'Experience')
  strong = byAI(act(strong, 0, { type: 'attack', attacker: 'u00', target: 'base' }))
  assert.equal(strong.players[1].base.damage, 8)
})
test('Saesee Tiin: with the initiative, 1 damage to each of up to 3 units', () => {
  let state = table({ hand0: ['swu-LOF-167'], units1: ['pinger', 'pinger', 'pinger'] })
  state.initiative = 0
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.equal(state.players[1].units.length, 0)
})
test('Jedi Sentinel: Sentinel while the Force is with you', () => {
  const state = table({ units0: ['swu-LOF-196'] })
  assert.ok(!keywordsOf(state, state.players[0].units[0]).sentinel)
  state.force = [true, false]
  assert.ok(keywordsOf(state, state.players[0].units[0]).sentinel)
})
test("Qui-Gon Jinn's Aethersprite: the next When Played ability is used again", () => {
  let state = table({ units0: ['swu-LOF-197'], hand0: ['swu-LOF-149'], units1: ['huge'] })
  state.force = [true, false]
  state = byAI(act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' }))
  state.active = 0
  state.force = [true, false]
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.equal(unit(state, 'u10')!.damage, 4, 'the second use has no Force left')
  assert.ok(state.log.some((l) => /When Played ability again/.test(typeof l === 'string' ? l : l.text)))
})
test("Dooku, It Is Too Late: friendly Hidden units can't be attacked this phase", () => {
  let state = table({ units0: ['swu-LOF-159'], hand0: ['swu-LOF-211'], units1: ['big'] })
  state.players[0].units[0].entered = -5
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  const targets = legalActions(state, 1).filter((a) => a.type === 'attack').map((a) => (a as { target: string }).target)
  assert.ok(!targets.includes('u00') && !targets.includes('h0'))
})
test('Jedi Vector: +1/+0 beside another Jedi, +1/+0 for a Lightsaber', () => {
  const state = table({ units0: ['swu-LOF-244', 'forceUnit'] })
  assert.equal(powerOf(state, state.players[0].units[0]), 2)
  state.players[0].units[1].upgrades.push({ id: 'sab', def: 'saber', owner: 0 })
  assert.equal(powerOf(state, state.players[0].units[0]), 3)
})
test('Jocasta Nu: a friendly upgrade moved to another unit', () => {
  let state = table({ units0: ['big'], hand0: ['swu-LOF-248'] })
  state.players[0].units[0].upgrades.push({ id: 'sab', def: 'saber', owner: 0 })
  state.players[0].units[0].exhausted = true
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.ok(unit(state, 'h0')!.upgrades.some((c) => c.id === 'sab'))
})

// --- Premier's Jedi, batch 4 ---
test('Ahsoka Tano, I Learned It From You: disclose, then attack with another unit', () => {
  let state = table({ units0: ['swu-SEC-096', 'big'], hand0: ['command', 'swu-SEC-096'] })
  state = byAI(act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' }))
  assert.ok(unit(state, 'u01')!.exhausted, 'the 5/5 attacked too')
  assert.equal(state.players[1].base.damage, 7)
})
test('Crucible: Experience tokens on each other friendly unit, played and defeated', () => {
  let state = table({ units0: ['cheap', 'cheap'], hand0: ['swu-SEC-119'] })
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.equal(tokensOn(state, 'u00', 'Experience'), 1)
  assert.equal(tokensOn(state, 'u01', 'Experience'), 1)
  assert.equal(tokensOn(state, 'h0', 'Experience'), 0)
})
test('Anakin Skywalker, Secret Husband: Raid 2 beside Padmé', () => {
  const state = table({ units0: ['swu-SEC-201'] })
  assert.ok(!keywordsOf(state, state.players[0].units[0]).raid)
  const withPadme = table({ units0: ['swu-SEC-201', 'padme'] })
  assert.equal(keywordsOf(withPadme, withPadme.players[0].units[0]).raid, 2)
})
test("Obi-Wan Kenobi, Finding What Doesn't Exist: the defender's top card, playable from their discard", () => {
  let state = table({ units0: ['swu-SEC-205'] })
  state.players[1].deck = [{ id: 'fd0', def: 'foeEvent' }, ...state.players[1].deck]
  state = byAI(act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' }))
  assert.ok(state.players[1].discard.some((c) => c.id === 'fd0'))
  state.active = 0
  const play = legalActions(state, 0).find((a) => a.type === 'play' && a.card === 'fd0')
  assert.ok(play, 'playable')
  assert.doesNotThrow(() => chooseAction(state, 0), 'the AI weighs it')
  const before = ready(state, 0)
  state = byAI(act(state, 0, play!))
  assert.equal(before - ready(state, 0), 1, 'its aspect penalty ignored')
  assert.ok(state.players[1].discard.some((c) => c.id === 'fd0'), 'back to its owner')
})
test('Anakin Skywalker, Protect Her At All Costs: a Shield token once 2 friendly units entered play', () => {
  let state = table({ leader0: 'swu-P26-134', hand0: ['cheap', 'cheap'] })
  assert.ok(!legalActions(state, 0).some((a) => a.type === 'ability' && a.source === 'leader'))
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  state.active = 0
  state = byAI(act(state, 0, { type: 'play', card: 'h1' }))
  state.active = 0
  state = byAI(act(state, 0, { type: 'ability', source: 'leader', index: 0 }))
  assert.equal(tokensOn(state, 'h0', 'Shield') + tokensOn(state, 'h1', 'Shield'), 1)
})
test('Yoda, Begun, the Clone War Has: 2 less at 7 resources; a Sentinel Clone Trooper', () => {
  let state = table({ hand0: ['swu-P26-204'] })
  const all10 = state.players[0].resources
  state.players[0].resources = all10.slice(0, 6)
  assert.equal(handPrice(state, 0, defs.find((d) => d.id === 'swu-P26-204')!), 5)
  state.players[0].resources = all10
  assert.equal(handPrice(state, 0, defs.find((d) => d.id === 'swu-P26-204')!), 3)
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  const clone = state.players[0].units.find((u) => new Game(state).def(u).name === 'Clone Trooper')!
  assert.ok(keywordsOf(state, clone).sentinel)
})
test('Obi-Wan Kenobi, Protector of Felucia: at 7 units, printed 7/7', () => {
  const state = table({ units0: ['swu-LAW-036', 'cheap', 'cheap', 'cheap', 'cheap', 'cheap'] })
  assert.equal(powerOf(state, state.players[0].units[1]), 2)
  const seven = table({ units0: ['swu-LAW-036', 'cheap', 'cheap', 'cheap', 'cheap', 'cheap', 'cheap'] })
  assert.equal(powerOf(seven, seven.players[0].units[1]), 7)
  assert.equal(hpOf(seven, seven.players[0].units[1]), 7)
})
test('Luke Skywalker, Profit or Be Destroyed: the opponent chooses', () => {
  let state = table({ hand0: ['swu-LAW-080'], units1: ['big'] })
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  const credit = state.players[1].units.some((u) => new Game(state).def(u).name === 'Credit') || state.log.some((l) => /creates a Credit/.test(l.text))
  assert.ok(credit ? !unit(state, 'h0')!.exhausted : unit(state, 'u10')!.damage === 5, 'either a Credit and a ready Luke, or 5 damage')
})
test('Qui-Gon Jinn, Influencing Chance: one of the top 3 may be discarded', () => {
  let state = table({ hand0: ['swu-LAW-237'] })
  state.players[0].resources = state.players[0].resources.slice(0, 4)
  state.players[0].deck = [{ id: 'd1', def: 'cheap' }, { id: 'd2', def: 'huge' }, { id: 'd3', def: 'cheap' }, { id: 'd4', def: 'cheap' }]
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.ok(state.players[0].discard.some((c) => c.id === 'd2'))
  assert.deepEqual(state.players[0].deck.map((c) => c.id), ['d1', 'd3', 'd4'])
})
test("Luke Skywalker, I Can Save Him: exhausted to heal 1 after an attack; deployed, heals 2", () => {
  let state = table({ leader0: 'swu-ASH-005', units0: ['big'], units1: ['cheap'] })
  state = byAI(act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' }))
  assert.equal(unit(state, 'u00')!.damage, 1)
})

// --- Premier's Jedi, batch 5 ---
test('Sabine Wren, Bargaining on Belief: 2 Advantage tokens to an enemy unit, the next unit Shielded', () => {
  let state = table({ leader0: 'swu-ASH-006', units1: ['big'], hand0: ['cheap'] })
  state = byAI(act(state, 0, { type: 'ability', source: 'leader', index: 0 }))
  assert.equal(tokensOn(state, 'u10', 'Advantage'), 2)
  state.active = 0
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.equal(tokensOn(state, 'h0', 'Shield'), 1)
})
test('Ahsoka Tano, Trust in the Force: +2/+0 to a unit with less power than a friendly unit', () => {
  let state = table({ leader0: 'swu-ASH-009', units0: ['big', 'cheap'] })
  state = byAI(act(state, 0, { type: 'ability', source: 'leader', index: 0 }))
  assert.equal(powerOf(state, unit(state, 'u01')!), 4)
})
test('Ezra Bridger, The Force is All I Need: upgraded, -3/-0 to a unit as he attacks', () => {
  let state = table({ units0: ['swu-ASH-209'], units1: ['big'] })
  new Game(state).giveToken('u00', 'Experience')
  state = byAI(act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' }))
  assert.equal(powerOf(state, unit(state, 'u10')!), 2)
})
test('Anakin Skywalker, You Were Right About Me: a Shield token on another friendly unit', () => {
  let state = table({ units0: ['cheap'], hand0: ['swu-ASH-255'] })
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.equal(tokensOn(state, 'u00', 'Shield'), 1)
})
test('Kelnacca: each 3 resources paid, his power in damage to an enemy unit', () => {
  let state = table({ hand0: ['swu-HMW-036'], units1: ['cheap', 'cheap'] })
  const before = ready(state, 0)
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.equal(state.players[1].units.length, 0)
  assert.equal(before - ready(state, 0), 4 + 6)
})
test('Yord Fandar: Sentinel while a base has 15 damage', () => {
  const state = table({ units0: ['swu-HMW-074'] })
  assert.ok(!keywordsOf(state, state.players[0].units[0]).sentinel)
  state.players[1].base.damage = 15
  assert.ok(keywordsOf(state, state.players[0].units[0]).sentinel)
})
test('Jedi Interceptor: +2/+0 at 6 resources', () => {
  const state = table({ units0: ['swu-HMW-256'] })
  assert.equal(powerOf(state, state.players[0].units[0]), 4)
  state.players[0].resources = state.players[0].resources.slice(0, 5)
  assert.equal(powerOf(state, state.players[0].units[0]), 2)
})
test("Ben Kenobi, Don't Be Afraid: exhausts a unit with 3 or less power; heals 3 as he attacks", () => {
  let state = table({ hand0: ['swu-HMW-261'], units0: ['big'], units1: ['cheap'] })
  state.players[0].units[0].damage = 3
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.ok(unit(state, 'u10')!.exhausted)
  state.active = 0
  unit(state, 'h0')!.exhausted = false
  state = byAI(act(state, 0, { type: 'attack', attacker: 'h0', target: 'base' }))
  assert.equal(unit(state, 'u00')!.damage, 0)
})
test('Luke Skywalker, Like My Father Before Me: inherit Jedi to defeat a non-leader unit', () => {
  let state = table({ hand0: ['swu-SKY-067'], units1: ['big'] })
  state.players[0].discard.push({ id: 'dj', def: 'forceUnit' })
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.ok(!unit(state, 'u10'))
  assert.ok(!state.players[0].discard.some((c) => c.id === 'dj'), 'purged')
  assert.ok(state.players[0].purged?.some((c) => c.id === 'dj'), 'kept with the purged cards')
})
test('Grogu, Child of Two Worlds: inherit Jedi, 2 damage to a unit and to a base', () => {
  let state = table({ hand0: ['swu-SKY-035'], units1: ['cheap'] })
  state.players[0].discard.push({ id: 'dj', def: 'forceUnit' })
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.ok(!unit(state, 'u10'), 'the 2/2 defeated')
  assert.equal(state.players[1].base.damage, 2)
  assert.ok(state.players[0].purged?.some((c) => c.id === 'dj'), 'the Jedi card purged')
})
test('Grogu, Child of Two Worlds: inherit Mandalorian, Experience to him and another friendly unit', () => {
  let state = table({ hand0: ['swu-SKY-035'], units0: ['big'], units1: ['big'] })
  state.players[0].discard.push({ id: 'dm', def: 'swu-SEC-051' })
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  const grogu = played(state, 'Grogu')
  assert.equal(tokensOn(state, grogu.id, 'Experience'), 1)
  assert.equal(tokensOn(state, 'u00', 'Experience'), 1)
  assert.equal(state.players[1].base.damage, 0)
})
test('Fear: a unit exhausted, with -2/-0 for this phase', () => {
  let state = table({ hand0: ['swu-SKY-203'], units0: ['small'], units1: ['small', 'big'] })
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  const big = unit(state, 'u11')!
  assert.ok(big.exhausted)
  assert.equal(powerOf(state, big), 3)
  assert.equal(big.damage, 0)
  assert.equal(powerOf(state, unit(state, 'u10')!), 1)
})
test('Anger: 3 damage to an exhausted, undamaged unit only', () => {
  let state = table({ hand0: ['swu-SKY-151'], units1: ['big', 'big', 'big'] })
  state.players[1].units[1].exhausted = true
  state.players[1].units[2].exhausted = true
  state.players[1].units[2].damage = 1
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.deepEqual(state.players[1].units.map((u) => u.damage), [0, 3, 1], 'not the ready one, nor the damaged one')
})
test('Hate: a unit with 3 or more damage defeated, not one with 2', () => {
  let state = table({ hand0: ['swu-SKY-055'], units1: ['big', 'big'] })
  state.players[1].units[0].damage = 2
  state.players[1].units[1].damage = 3
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.ok(unit(state, 'u10'))
  assert.ok(!unit(state, 'u11'))
})
test("Suffering: a unit from the opponent's discard pile for 6 less, its aspect penalties ignored; it stays theirs", () => {
  let state = table({ hand0: ['swu-SKY-105'], units1: ['big'] })
  const before = ready(state, 0)
  const cost = handPrice(state, 0, state.defs['swu-SKY-105'])
  state.players[1].discard.push({ id: 'd8', def: 'sky-eight' })
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  const taken = unit(state, 'd8')!
  assert.ok(state.players[0].units.includes(taken), 'on their side')
  assert.equal(taken.owner, 1)
  assert.equal(ready(state, 0), before - cost - 2, '8 - 6, no penalty')
  assert.ok(!state.players[1].discard.some((c) => c.id === 'd8'))
  assert.ok(state.players[0].discard.some((c) => c.id === 'h0'), 'the event in its own discard pile')
  // Defeated, it goes to its owner's discard pile
  taken.damage = 7
  taken.exhausted = false
  state.active = 0
  state = byAI(act(state, 0, { type: 'attack', attacker: 'd8', target: 'u10' }))
  assert.ok(state.players[1].discard.some((c) => c.id === 'd8'))
})
test('Suffering: 8 less for a unit defeated this phase; one too dear is no choice', () => {
  const start = (fell: boolean) => {
    const state = table({ hand0: ['swu-SKY-105'] })
    state.players[1].discard.push({ id: 'd9', def: 'sky-nine' })
    if (fell) state.defeatedThisPhase.push('d9')
    // Just enough for the event and 1 more
    const keep = handPrice(state, 0, state.defs['swu-SKY-105']) + 1
    state.players[0].resources.forEach((r, i) => (r.exhausted = i >= keep))
    return byAI(act(state, 0, { type: 'play', card: 'h0' }))
  }
  const fell = start(true)
  assert.ok(unit(fell, 'd9'), '9 - 8 = 1')
  assert.equal(ready(fell, 0), 0)
  const old = start(false)
  assert.ok(!unit(old, 'd9'), '9 - 6 = 3, too dear')
  assert.equal(ready(old, 0), 1)
})
test("Anakin Skywalker, I'm Taking Him Now!: 5 to one, or 2 to each", () => {
  let state = table({ hand0: ['swu-SKY-154'], units1: ['big'] })
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.ok(!unit(state, 'u10'))
  let wide = table({ hand0: ['swu-SKY-154'], units1: ['cheap', 'cheap', 'big'] })
  wide = byAI(act(wide, 0, { type: 'play', card: 'h0' }))
  const swept = wide.players[1].units.length === 1 && unit(wide, 'u12')!.damage === 2
  assert.ok(swept || !unit(wide, 'u12'), '2 to each, or 5 to the 5/5')
})

// --- Legacy of Skywalker, more previews ---
test('General Hux, Malicious Compliance: +0/+2 and Overwhelm with a First Order leader; no bases while the foe has a ground unit', () => {
  const plain = table({ units0: ['swu-SKY-098'], units1: ['cheap'] })
  assert.equal(hpOf(plain, plain.players[0].units[0]), 5)
  assert.ok(!legalActions(plain, 0).some((a) => a.type === 'attack' && a.target === 'base'))
  const fo = table({ leader0: 'foLeader', units0: ['swu-SKY-098'] })
  assert.equal(hpOf(fo, fo.players[0].units[0]), 7)
  assert.ok(keywordsOf(fo, fo.players[0].units[0]).overwhelm)
  assert.ok(legalActions(fo, 0).some((a) => a.type === 'attack' && a.target === 'base'))
})
test('Darth Vader, Fueled By Hate: +2/+0 for each Anakin Skywalker in the discard pile; Saboteur at 10', () => {
  const state = table({ units0: ['swu-SKY-149'] })
  assert.equal(powerOf(state, state.players[0].units[0]), 4)
  state.players[0].discard.push({ id: 'a1', def: 'anakinCard' }, { id: 'a2', def: 'anakinCard' })
  assert.equal(powerOf(state, state.players[0].units[0]), 8)
  assert.ok(!keywordsOf(state, state.players[0].units[0]).saboteur)
  state.players[0].discard.push({ id: 'a3', def: 'anakinCard' })
  assert.equal(powerOf(state, state.players[0].units[0]), 10)
  assert.ok(keywordsOf(state, state.players[0].units[0]).saboteur)
})

// --- The last two ---
test('Commandeer: an enemy Vehicle taken and readied, back to its owner\'s hand at the regroup', () => {
  let state = table({ hand0: ['swu-JTL-235'], units1: ['walker'] })
  state.players[1].units[0].exhausted = true
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  const walker = state.players[0].units.find((u) => u.id === 'u10')
  assert.ok(walker && !walker.exhausted, 'ours, ready')
  for (let i = 0; i < 6 && state.phase === 'action'; i++) state = byAI(act(state, state.active, { type: 'pass' }))
  assert.ok(state.players[1].hand.some((c) => c.id === 'u10'), "in its owner's hand")
})
test('Mon Mothma, Clinging To Hope: exhausted units attack units, not bases', () => {
  let state = table({ hand0: ['swu-SEC-103'], units0: ['big', 'big'], units1: ['cheap', 'cheap'] })
  state.players[0].units.forEach((u) => (u.exhausted = true))
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.equal(state.players[1].units.length, 0)
  assert.equal(state.players[1].base.damage, 0)
})

test("Rey (SKY), the AI: no card purged when its ability would do nothing; the deploy's best When Played", () => {
  // Attacking with Huyang (an upgraded unit -4/-0) and Obi-Wan Kenobi (a When Played) in the
  // discard pile and no upgraded unit: nothing purged
  let state = table({ leader0: 'swu-SKY-014', units1: ['cheap'] })
  state.players[0].discard = [{ id: 'hy', def: 'swu-ASH-056' }, { id: 'ob', def: 'swu-IC27-042' }]
  state = act(state, 0, { type: 'deploy' })
  for (let i = 0; i < 6 && state.prompt; i++) state = act(state, state.prompt.player, chooseAction(state, state.prompt.player)!)
  assert.equal(state.players[0].discard.length, 2, 'deployed: nothing worth purging')
  state.active = 0
  const rey = state.players[0].units.find((u) => u.leader)!
  rey.exhausted = false
  state = act(state, 0, { type: 'attack', attacker: rey.id, target: 'base' })
  for (let i = 0; i < 6 && state.prompt; i++) state = act(state, state.prompt.player, chooseAction(state, state.prompt.player)!)
  assert.ok(state.players[0].discard.some((c) => c.id === 'hy'), 'Huyang kept: no upgraded unit')
  assert.ok(state.players[0].discard.some((c) => c.id === 'ob'), 'Obi-Wan kept')
  // Deployed with Luke Skywalker (SKY) beside Huyang: his When Played exhausts the enemy unit
  let deploy = table({ leader0: 'swu-SKY-014', units1: ['big'] })
  deploy.players[0].discard = [{ id: 'hy', def: 'swu-ASH-056' }, { id: 'lk', def: 'swu-SKY-212' }]
  deploy = act(deploy, 0, { type: 'deploy' })
  for (let i = 0; i < 6 && deploy.prompt; i++) deploy = act(deploy, deploy.prompt.player, chooseAction(deploy, deploy.prompt.player)!)
  assert.ok(!deploy.players[0].discard.some((c) => c.id === 'lk'), 'Luke purged for his When Played')
  assert.ok(deploy.players[0].discard.some((c) => c.id === 'hy'), 'Huyang kept')
})

test("Rey (SKY), the AI: her Action discards the Jedi most worth inheriting (Obi-Wan over Huyang and Adi Gallia)", () => {
  let state = table({ leader0: 'swu-SKY-014', hand0: ['cheap'] })
  state.players[0].deck = [{ id: 'hy', def: 'swu-ASH-056' }, { id: 'ob', def: 'swu-IC27-042' }, { id: 'ad', def: 'swu-LOF-142' }, { id: 'k3', def: 'big' }]
  state = act(state, 0, { type: 'ability', source: 'leader', index: 0 })
  for (let i = 0; i < 6 && state.prompt; i++) state = act(state, state.prompt.player, chooseAction(state, state.prompt.player)!)
  assert.ok(state.players[0].discard.some((c) => c.id === 'ob'), "Obi-Wan Kenobi: an 8-cost When Played for Rey's deploy")
})

test('Child of Dathomir gets +2/+0 while you control 3 or more units', () => {
  const two = table({ units0: ['swu-HMW-129', 'cheap'] })
  assert.equal(powerOf(two, unit(two, 'u00')!), 1)
  const three = table({ units0: ['swu-HMW-129', 'cheap', 'cheap'] })
  assert.equal(powerOf(three, unit(three, 'u00')!), 3)
})
test('Protectorate Fighter: a Mandalorian token only while you control a unique unit', () => {
  const mandos = (state: GameState) => state.players[0].units.filter((u) => state.defs[u.def].name === 'Mandalorian').length
  let state = table({ units0: ['cheap'], hand0: ['swu-ASH-124'] })
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.equal(mandos(state), 0, 'no unique unit')
  state = table({ units0: ['swu-HMW-115'], hand0: ['swu-ASH-124'] })
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.equal(mandos(state), 1)
})
test('Charged with Corruption: disclose Command Command, a friendly unit captures an enemy non-leader unit', () => {
  let state = table({ units0: ['big'], units1: ['cheap'], hand0: ['swu-SEC-127', 'command', 'command'] })
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.deepEqual(state.players[1].units, [])
  assert.deepEqual(unit(state, 'u00')!.captured?.map((c) => c.id), ['u10'])
  state = table({ units0: ['big'], units1: ['cheap'], hand0: ['swu-SEC-127', 'command'] })
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.equal(state.players[1].units.length, 1, 'one Command icon is not enough')
})
test('Han Solo, Hibernation Sick: an Experience token on attack', () => {
  let state = table({ units0: ['swu-LAW-037'] })
  state = byAI(act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' }))
  assert.equal(tokensOn(state, 'u00', 'Experience'), 1)
})

// --- Homeworlds 001-047 ---
test('Darth Vader, Might of the Empire: friendly units that cost 3 or more gain Raid 1', () => {
  const state = table({ leader0: 'swu-HMW-007', units0: ['big', 'cheap'] })
  assert.equal(keywordsOf(state, unit(state, 'u00')!).raid, 1)
  assert.ok(!keywordsOf(state, unit(state, 'u01')!).raid)
})
test('General Grievous: play 2 units from your hand; deployed, +3/+0 with more units', () => {
  let state = table({ leader0: 'swu-HMW-008', hand0: ['cheap', 'cheap'] })
  state = byAI(act(state, 0, { type: 'ability', source: 'leader', index: 0 }))
  assert.equal(state.players[0].units.length, 2)
  state = table({ leader0: 'swu-HMW-008', units0: ['cheap'] })
  state = act(state, 0, { type: 'deploy' })
  assert.equal(powerOf(state, unit(state, 'L0')!), 6)
})
test('Maz Kanata: a Fringe unit for 1 less, with a Weakness token', () => {
  let state = table({ leader0: 'swu-HMW-002', hand0: ['fringe'] })
  state = byAI(act(state, 0, { type: 'ability', source: 'leader', index: 0 }))
  const fringe = played(state, 'fringe')
  assert.equal(tokensOn(state, fringe.id, 'Weakness'), 1)
  assert.equal(ready(state, 0), 8)
})
test('Cham Syndulla: non-combat damage to a friendly unit or base, not combat damage', () => {
  let state = table({ leader0: 'swu-HMW-013', units0: ['big'], units1: ['big'] })
  state.active = 1
  state.players[1].hand = [{ id: 'fh0', def: 'swu-HMW-186' }]
  state = byAI(act(state, 1, { type: 'play', card: 'fh0' }))
  assert.ok(state.players[0].leader.exhausted, 'he exhausts for 1 damage')
  assert.ok(state.players[1].base.damage + state.players[1].units.reduce((n, u) => n + u.damage, 0) >= 1)
  state = table({ leader0: 'swu-HMW-013', units0: ['big'], units1: ['big'] })
  state = byAI(act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' }))
  assert.ok(!state.players[0].leader.exhausted, 'combat damage')
})
test('Osha: after a Heroism unit was defeated, a Villainy unit played from the resources, a card resourced instead', () => {
  let state = table({ leader0: 'swu-HMW-017', hand0: ['cheap'] })
  const res = state.players[0].resources
  res[0] = { card: { id: 'rv', def: 'villain' }, exhausted: false }
  assert.ok(!legalActions(state, 0).some((a) => a.type === 'ability' && a.source === 'leader'), 'no Heroism unit defeated yet')
  state.players[0].discard.push({ id: 'dh', def: 'hero' })
  state.defeatedThisPhase.push('dh')
  state = byAI(act(state, 0, { type: 'ability', source: 'leader', index: 0 }))
  assert.ok(played(state, 'villain'))
  assert.equal(state.players[0].resources.length, 10, 'the hand card took its place')
})
test("Talzin's Shuttle: 2 Weakness tokens when the opponent played 2 or more cards this phase", () => {
  let state = table({ units1: ['big'], hand0: ['swu-HMW-040'] })
  state.thisPhase = { phase: state.phaseCount, played: [0, 2], gaveToken: [false, false] }
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.equal(tokensOn(state, 'u10', 'Weakness'), 2)
  state = table({ units1: ['big'], hand0: ['swu-HMW-040'] })
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.equal(tokensOn(state, 'u10', 'Weakness'), 0, 'not this time')
})
test('Keeper of Skara Nal: discard 2 copies for +15/+0 and Overwhelm', () => {
  let state = table({ units0: ['swu-HMW-041'], hand0: ['swu-HMW-041', 'swu-HMW-041'] })
  state = byAI(act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' }))
  assert.equal(state.players[1].base.damage, 20)
  assert.equal(state.players[0].hand.length, 0)
})
test('The Warrior: a unit with 3 or less power played with Ambush', () => {
  let state = table({ leader0: 'swu-HMW-018', hand0: ['cheap'], units1: ['small'] })
  state = act(state, 0, { type: 'ability', source: 'leader', index: 0 })
  if (state.prompt?.options.some((o) => o.id === 'h0')) state = answer(state, 'h0')
  const c = played(state, 'cheap')
  assert.ok(keywordsOf(state, c).ambush)
})
test('Asajj Ventress: a Raid 2 unit attacks with Restore 2 instead', () => {
  let state = table({ leader0: 'swu-HMW-001', units0: ['raider'] })
  state.players[0].base.damage = 10
  state = act(state, 0, { type: 'ability', source: 'leader', index: 0 })
  for (let i = 0; i < 5 && state.prompt; i++) {
    const labels = state.prompt.options.map((o) => o.label ?? o.id)
    if (state.prompt.options.some((o) => o.id === 'base1')) state = answer(state, 'base1')
    else if (labels.some((l) => /Raid becomes Restore/.test(String(l)))) state = answer(state, state.prompt.options[0].id)
    else state = act(state, 0, chooseAction(state, 0)!)
  }
  assert.equal(state.players[1].base.damage, 2, 'no Raid')
  assert.equal(state.players[0].base.damage, 8, 'Restore 2')
})
test('Grand Moff Tarkin: no aspect penalty on Fortify upgrades', () => {
  let state = table({ leader0: 'swu-HMW-004', hand0: ['fortAggro'] })
  state = byAI(act(state, 0, { type: 'play', card: 'h0', attachTo: 'base0' }))
  assert.equal(ready(state, 0), 8)
})
test('Jar Jar Binks: after giving a token upgrade, 1 damage to a unit and heal 1 from a base', () => {
  let state = table({ leader0: 'swu-HMW-005', units1: ['big'] })
  state.players[0].base.damage = 3
  assert.ok(!legalActions(state, 0).some((a) => a.type === 'ability' && a.source === 'leader'))
  state.thisPhase = { phase: state.phaseCount, played: [0, 0], gaveToken: [true, false] }
  state = byAI(act(state, 0, { type: 'ability', source: 'leader', index: 0 }))
  assert.equal(unit(state, 'u10')!.damage, 1)
  assert.equal(state.players[0].base.damage, 2)
})
test('Bacta Tank: heals 3 as it is played; defeated, a unit from the discard pile on top of the deck', () => {
  let state = table({ units0: ['big'], hand0: ['swu-HMW-037'] })
  unit(state, 'u00')!.damage = 4
  state = byAI(act(state, 0, { type: 'play', card: 'h0', attachTo: 'base0' }))
  assert.equal(unit(state, 'u00')!.damage, 1)
  state.players[0].discard.push({ id: 'dc', def: 'cheap' })
  state.active = 0
  const use = legalActions(state, 0).find((a) => a.type === 'ability' && a.source !== 'leader')
  assert.ok(use)
  state = byAI(act(state, 0, use!))
  assert.equal(state.players[0].deck[0].id, 'dc')
  assert.ok(!(state.players[0].base.upgrades ?? []).length)
})
test('Eravana: a ready Beast token on attack', () => {
  let state = table({ units0: ['swu-HMW-047'] })
  state = byAI(act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' }))
  const beast = state.players[0].units.find((u) => state.defs[u.def].name === 'Beast')
  assert.ok(beast && !beast.exhausted)
})

// --- Homeworlds 049-072 ---
test('Greater Sarlacc: ready resources defeated, 3 less each', () => {
  let state = table({ hand0: ['swu-HMW-049'] })
  state.players[0].resources = state.players[0].resources.slice(0, 4)
  assert.ok(legalActions(state, 0).some((a) => a.type === 'play' && a.card === 'h0'), '4 ready: 3 defeated pay 9, 1 pays the rest... 9 - 9 = 0')
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.ok(played(state, 'Greater Sarlacc'))
  assert.ok(state.players[0].resources.length < 4)
})
test("Fett's Firespray: an Ambush unit may attack the base", () => {
  let state = table({ units0: ['swu-HMW-053'], hand0: ['ambusher'] })
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.equal(state.players[1].base.damage, 3)
})
test('Seismic Detonation: 3 damage to each enemy unit in the arena as the next regroup starts', () => {
  let state = table({ hand0: ['swu-HMW-054'], units1: ['big', 'cheap'] })
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.equal(unit(state, 'u10')!.damage, 0)
  state = act(state, state.active, { type: 'pass' })
  state = act(state, state.active, { type: 'pass' })
  assert.equal(unit(state, 'u10')!.damage, 3)
  assert.ok(!unit(state, 'u11'))
})
test('Vice Admiral Rampart: defeated instead of an upgrade on the base', () => {
  let state = table({ units0: ['swu-HMW-060'] })
  state.players[0].base.upgrades = [{ id: 'bu', def: 'swu-HMW-070', owner: 0 }]
  state.active = 1
  state.players[1].hand = [{ id: 'fh0', def: 'swu-SEC-163' }]
  state = act(state, 1, { type: 'play', card: 'fh0' })
  if (state.prompt?.player === 1) state = answer(state, 'bu')
  if (state.prompt?.player === 0) state = act(state, 0, { type: 'answer', picks: ['yes'] })
  assert.equal(state.players[0].base.upgrades?.length, 1)
  assert.ok(!unit(state, 'u00'))
})
test('Director Krennic: a card drawn on attack while the base is upgraded', () => {
  let state = table({ units0: ['swu-HMW-061'] })
  const hand = state.players[0].hand.length
  state = byAI(act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' }))
  assert.equal(state.players[0].hand.length, hand)
  state = table({ units0: ['swu-HMW-061'] })
  state.players[0].base.upgrades = [{ id: 'bu', def: 'swu-HMW-070', owner: 0 }]
  state = byAI(act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' }))
  assert.equal(state.players[0].hand.length, hand + 1)
})
test('Clone of the Zillo Beast: other friendly units -2/-2, a 2/2 defeated', () => {
  let state = table({ units0: ['big', 'cheap'], hand0: ['swu-HMW-065'] })
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.equal(powerOf(state, unit(state, 'u00')!), 3)
  assert.ok(!unit(state, 'u01'), 'the 2/2 is defeated')
})
test('Carrion Spike: +1/+0 and Restore 1 for each upgrade on the base', () => {
  const state = table({ units0: ['swu-HMW-066'] })
  state.players[0].base.upgrades = [{ id: 'b1', def: 'swu-HMW-070', owner: 0 }, { id: 'b2', def: 'swu-HMW-070', owner: 0 }]
  assert.equal(powerOf(state, unit(state, 'u00')!), 5)
  assert.equal(keywordsOf(state, unit(state, 'u00')!).restore, 2)
})
test('The Great Progenitor: a Weakness token on itself, a Beast token for each', () => {
  let state = table({ units0: ['swu-HMW-067'] })
  state = byAI(act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' }))
  assert.equal(tokensOn(state, 'u00', 'Weakness'), 1)
  assert.equal(state.players[0].units.filter((u) => state.defs[u.def].name === 'Beast').length, 1)
})
test('Third Sister: 2 damage, then the hit player may deal 3, then 4', () => {
  let state = table({ units0: ['big'], units1: ['cheap'], hand0: ['swu-HMW-051'] })
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  assert.ok(!unit(state, 'u10'), 'the 2/2 is defeated')
  // Its controller may answer with 3 damage, then the next with 4
  assert.ok(state.log.some((l) => /Third Sister/.test(l.text)))
})
test('Dark Sanctum: a card drawn and 2 damage to the base as the regroup starts', () => {
  let state = table({})
  state.players[0].base.upgrades = [{ id: 'bu', def: 'swu-HMW-070', owner: 0 }]
  state = act(state, 0, { type: 'pass' })
  state = act(state, 1, { type: 'pass' })
  assert.equal(state.players[0].base.damage, 2)
})

test('Imperial Command Complex: on 2 resources, the AI plays Han Solo for 1 with the Epic Action', () => {
  let state = table({ leader0: 'swu-HMW-014', base0: 'swu-LAW-024', hand0: ['swu-LAW-037'], units1: ['cheap'] })
  state.players[0].resources = state.players[0].resources.slice(0, 2)
  assert.ok(!legalActions(state, 0).some((a) => a.type === 'play'), 'Han costs 3 without it')
  const choice = chooseAction(state, 0)!
  assert.equal(choice.type, 'ability')
  state = byAI(act(state, 0, choice))
  assert.ok(played(state, 'Han Solo'))
  assert.equal(ready(state, 0), 1, 'paid 1')
})

test('the AI keeps BT-1 out of its resources against a deck of 1-drops', () => {
  let state = table({ hand0: ['swu-LAW-173', 'cheap'] })
  state.players[0].resources = state.players[0].resources.slice(0, 1)
  assert.deepEqual(resourcePicks(state, 0, 1), ['h0'], 'against big units, the dearer goes')
  state.players[1].deck = Array.from({ length: 12 }, (_, i) => ({ id: 'od' + i, def: 'oneDrop' }))
  assert.deepEqual(resourcePicks(state, 0, 1), ['h1'], 'against 1-drops, BT-1 stays')
})

test('Saboteur against a unit with no Shield: no order to choose, only the leader’s draw is asked', () => {
  let state = table({ leader0: 'swu-HMW-014', units0: ['swu-ASH-034'], units1: ['big'] })
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  assert.ok(!/order|first/i.test(state.prompt?.text ?? ''), state.prompt?.text)
  assert.match(state.prompt?.text ?? '', /Wicket: exhaust this leader to draw/)
})
test('Saboteur against a shielded unit: the Shield goes by itself, then the leader’s draw is asked', () => {
  let state = table({ leader0: 'swu-HMW-014', units0: ['swu-ASH-034'], units1: ['big'] })
  unit(state, 'u10')!.upgrades.push({ id: 'sh', def: 'shield', owner: 1 })
  state = act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  assert.match(state.prompt?.text ?? '', /Wicket: exhaust this leader to draw/)
  assert.equal(tokensOn(state, 'u10', 'Shield'), 0)
})

test('the AI damages an enemy unit before Red Five attacks, so its ping has a target', () => {
  const state = table({ units0: ['swu-JTL-151'], units1: ['big'], hand0: ['swu-HMW-046'] })
  state.players[0].resources = state.players[0].resources.slice(0, 5)
  const why: Weighed[] = []
  const first = chooseAction(state, 0, why)
  const gain = (match: (a: Action) => boolean) => [{ action: first!, gain: Infinity }, ...why].filter((w) => match(w.action)).reduce((m, w) => Math.max(m, w.gain), -Infinity)
  const krrsantan = gain((a) => a.type === 'play' && a.card === 'h0')
  const attack = gain((a) => a.type === 'attack' && a.attacker === 'u00')
  assert.ok(krrsantan > attack, `Krrsantan (${krrsantan}) before Red Five's attack (${attack})`)
})
test('Red Five attacks first when it has a trade now: a unit it defeats and survives', () => {
  // A ready 2/3 space fighter: Red Five (3/4) defeats it and lives, no ping needed
  const state = table({ units0: ['swu-JTL-151'], units1: ['fighter', 'big'], hand0: ['swu-HMW-046'] })
  state.players[0].resources = state.players[0].resources.slice(0, 5)
  const why: Weighed[] = []
  const first = chooseAction(state, 0, why)
  const gain = (match: (a: Action) => boolean) => [{ action: first!, gain: Infinity }, ...why].filter((w) => match(w.action)).reduce((m, w) => Math.max(m, w.gain), -Infinity)
  const krrsantan = gain((a) => a.type === 'play' && a.card === 'h0')
  const trade = gain((a) => a.type === 'attack' && a.attacker === 'u00' && a.target === 'u10')
  assert.ok(trade > krrsantan, `Red Five on the fighter (${trade}) before Krrsantan (${krrsantan})`)
})

// --- Legacy of Skywalker, previewed 2026-12-09 ---
test('Trudgen (SKY): an Experience token to a friendly unit when an enemy unit is defeated', () => {
  let state = table({ units0: ['swu-SKY-097', 'big'], units1: ['cheap'] })
  state = byAI(act(state, 0, { type: 'attack', attacker: 'u01', target: 'u10' }))
  assert.ok(!unit(state, 'u10'))
  assert.equal(tokensOn(state, 'u00', 'Experience') + tokensOn(state, 'u01', 'Experience'), 1)
})
test("Rose Tico (SKY): the opponent's next event this round loses all abilities, only that one", () => {
  let state = table({ hand0: ['swu-SKY-115'] })
  state.players[1].hand = [{ id: 'h10', def: 'command' }, { id: 'h11', def: 'command' }]
  state = byAI(act(state, 0, { type: 'play', card: 'h0' }))
  state = act(state, 1, { type: 'play', card: 'h10' })
  assert.ok(state.blankUnits?.some((b) => b.unit === 'h10'), 'the first event blanked')
  state = byAI(act(state, 0, { type: 'pass' }))
  state = act(state, 1, { type: 'play', card: 'h11' })
  assert.ok(!state.blankUnits?.some((b) => b.unit === 'h11'), 'the second one not')
})
test('Adi Gallia (SKY): gives a friendly unit Raid 3 or Overwhelm for the phase', () => {
  let state = table({ units0: ['cheap'], hand0: ['swu-SKY-162'] })
  state = act(state, 0, { type: 'play', card: 'h0' })
  state = answer(state, 'u00')
  state = answer(state, '0')
  assert.equal(keywordsOf(state, unit(state, 'u00')!).raid, 3)
})
test('Admiral Ozzel (SKY): exhausts an enemy unit when defeated', () => {
  let state = table({ units0: ['swu-SKY-195'], units1: ['big'] })
  state = byAI(act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' }))
  assert.ok(!unit(state, 'u00'), 'Ozzel defeated')
  assert.ok(unit(state, 'u10')!.exhausted)
})
test("Leia's Lightsaber (SKY): on Leia, she attacks dealing her combat damage first; on another unit, nothing", () => {
  let state = table({ units0: ['swu-SKY-215'], units1: ['big'], hand0: ['swu-SKY-219'] })
  state.players[0].units[0].exhausted = false
  state = act(state, 0, { type: 'play', card: 'h0', attachTo: 'u00' })
  state = yes(state)
  state = answer(state, 'u10')
  state = byAI(state)
  assert.ok(unit(state, 'u00'), 'Leia (5/4) defeats the 5/5 first and takes no damage back')
  assert.ok(!unit(state, 'u10'))
  let other = table({ units0: ['cheap'], hand0: ['swu-SKY-219'] })
  other = byAI(act(other, 0, { type: 'play', card: 'h0', attachTo: 'u00' }))
  assert.ok(!unit(other, 'u00')!.exhausted, 'no attack')
})
test('Shu Mai (SKY): on attack, a resource readied for each Separatist card inherited', () => {
  let state = table({ units0: ['swu-SKY-194'] })
  state.players[0].discard = [{ id: 'd1', def: 'separatist' }, { id: 'd2', def: 'separatist' }, { id: 'd3', def: 'cheap' }]
  for (const r of state.players[0].resources.slice(0, 3)) r.exhausted = true
  state = byAI(act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' }))
  assert.equal(state.players[0].resources.filter((r) => r.exhausted).length, 1, '2 of 3 readied')
  assert.deepEqual(state.players[0].discard.map((c) => c.id), ['d3'], 'both Separatist cards purged')
})
test("Osha (SKY): after attacking, purges the opponent's card for an Experience token", () => {
  let state = table({ units0: ['swu-SKY-257'] })
  state.players[1].discard = [{ id: 'e1', def: 'big' }]
  state = byAI(act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' }))
  assert.equal(state.players[1].discard.length, 0)
  assert.equal(tokensOn(state, 'u00', 'Experience'), 1)
})

// --- Ashes of the Empire leaders (2026-12-09 batch) ---
test('The Mandalorian (ASH): taking the initiative, he pays 1 to draw a card', () => {
  let state = table({ leader0: 'swu-ASH-014' })
  const hand = state.players[0].hand.length
  state = act(state, 0, { type: 'initiative' })
  state = settle(state, 'yes')
  assert.equal(state.players[0].hand.length, hand + 1)
  assert.equal(ready(state, 0), 9)
})
test('Emperor Palpatine (ASH): an exhausted friendly unit gets an Advantage token for each other friendly unit', () => {
  let state = table({ leader0: 'swu-ASH-015', units0: ['small', 'small', 'big'] })
  unit(state, 'u02')!.exhausted = true
  state = settle(act(state, 0, { type: 'ability', source: 'leader', index: 0 }), 'u02')
  assert.equal(tokensOn(state, 'u02', 'Advantage'), 2)
})
test('Fennec Shand (ASH): a friendly unit exhausted, a unit played from hand enters play ready', () => {
  let state = table({ leader0: 'swu-ASH-002', units0: ['small'], hand0: ['cheap'] })
  state = settle(act(state, 0, { type: 'ability', source: 'leader', index: 0 }), 'u00', 'h0')
  assert.ok(unit(state, 'u00')!.exhausted)
  const cheap = played(state, 'cheap')
  assert.ok(cheap && !cheap.exhausted, 'played ready')
})
test('The Armorer (ASH): after attacking, an upgrade from the resources onto a friendly unit, the top card resourced', () => {
  let state = table({ leader0: 'swu-ASH-001', units0: ['small'] })
  state.players[0].resources[9] = { card: { id: 'rUp', def: 'plainUpgrade' }, exhausted: false }
  state = act(state, 0, { type: 'deploy' })
  state.active = 0
  unit(state, 'L0')!.exhausted = false
  const resources = state.players[0].resources.length
  state = settle(act(state, 0, { type: 'attack', attacker: 'L0', target: 'base' }), 'rUp', 'u00')
  assert.equal(unit(state, 'u00')!.upgrades.length, 1, 'the upgrade on the unit')
  assert.equal(state.players[0].resources.length, resources, 'one resource out, the top card in')
})
test('Shin Hati (ASH): exhausted, her leader side exhausts a unit cheaper than the damage dealt to the base', () => {
  let state = table({ leader0: 'swu-ASH-016', units0: ['big'], units1: ['cheap'] })
  state = settle(act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' }), 'yes', 'u10')
  assert.ok(unit(state, 'u10')!.exhausted)
  assert.ok(state.players[0].leader.exhausted)
})
test('Grand Admiral Thrawn (ASH): attacking with more units, he defeats a non-leader enemy unit', () => {
  let state = table({ leader0: 'swu-ASH-004', units0: ['small', 'small'], units1: ['big'] })
  state = act(state, 0, { type: 'deploy' })
  state.active = 0
  unit(state, 'L0')!.exhausted = false
  state = settle(act(state, 0, { type: 'attack', attacker: 'L0', target: 'base' }), 'u10')
  assert.ok(!unit(state, 'u10'), 'defeated')
})
test('Grogu (ASH): another friendly unit defending gets +1/+0', () => {
  let state = table({ leader0: 'swu-ASH-018', units0: ['small'], units1: ['cheap'] })
  state = act(state, 0, { type: 'deploy' })
  state.active = 1
  state = settle(act(state, 1, { type: 'attack', attacker: 'u10', target: 'u00' }))
  assert.ok(!unit(state, 'u10'), 'the 2/2 attacker takes 2 back and is defeated')
})

// --- Secrets of Power leaders (2026-12-09 batch) ---
test('Chancellor Palpatine (SEC): deployed, the next card played using Plot costs 3 less', () => {
  let state = table({ leader0: 'swu-SEC-001' })
  state.players[0].resources[0] = { card: { id: 'rPlot', def: 'swu-SEC-172' }, exhausted: false }
  state = act(state, 0, { type: 'deploy' })
  const first = state.prompt!.options.find((o) => /When Deployed/i.test(o.label ?? ''))!
  assert.equal(chooseAction(state, 0)!.type === 'answer' && (chooseAction(state, 0) as { picks: string[] }).picks[0], first.id, 'the AI takes the discount first')
  state = answer(state, first.id)
  assert.equal(new Game(state, 0).price(0, 'rPlot'), 3, 'its 6 less 3')
})
test('Jabba the Hutt (SEC): another friendly unit dealt damage and surviving deals as much to an enemy unit, once a round', () => {
  let state = table({ leader0: 'swu-SEC-002', units0: ['small'], units1: ['cheap'] })
  state = act(state, 0, { type: 'deploy' })
  state.active = 1
  state = settle(act(state, 1, { type: 'attack', attacker: 'u10', target: 'u00' }), 'u10')
  assert.ok(!unit(state, 'u10'), 'the 2/2 took its 1 back and 2 more: defeated')
})
test('Mon Mothma (SEC): a non-Villainy Official unit costs no aspect penalty', () => {
  const state = table({ leader0: 'swu-SEC-009', hand0: ['vigilanceOfficial'] })
  assert.equal(new Game(state, 0).price(0, 'h0'), 2)
})
test('Dedra Meero (SEC): the opponent lets you draw rather than lose the unit', () => {
  let state = table({ leader0: 'swu-SEC-010', units1: ['cheap'] })
  const hand = state.players[0].hand.length
  state = byAI(act(state, 0, { type: 'ability', source: 'leader', index: 0 }))
  assert.equal(state.players[0].hand.length, hand + 1)
  assert.ok(unit(state, 'u10'))
})
test('Cassian Andor (SEC): with the initiative, damage past his HP leaves him in play', () => {
  let state = table({ leader0: 'swu-SEC-012' })
  state = act(state, 0, { type: 'deploy' })
  state.initiative = 0
  const g = new Game(state, 1)
  g.damage('L0', 5)
  assert.ok(unit(g.state, 'L0'), 'not defeated with no HP left')
})
test('Luthen Rael (SEC): a friendly unit defeated attacking, he exhausts to deal 1 damage', () => {
  let state = table({ leader0: 'swu-SEC-013', units0: ['cheap'], units1: ['big', 'small'] })
  state = settle(act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' }), 'yes', 'base1')
  assert.ok(state.players[0].leader.exhausted)
  assert.equal(state.players[1].base.damage, 1)
})
test('DJ (SEC): the unit played is captured by a friendly unit, and comes back ready once DJ is deployed', () => {
  let state = table({ leader0: 'swu-SEC-018', units0: ['small'], hand0: ['cheap'], units1: ['big'] })
  state = settle(act(state, 0, { type: 'ability', source: 'leader', index: 0 }), 'u00', 'h0')
  assert.equal(unit(state, 'u00')!.captured?.length, 1, 'captured by the small unit')
  state.players[0].leader.exhausted = false
  state.active = 0
  state = act(state, 0, { type: 'deploy' })
  new Game(state, 1).defeat('u00')
  const back = played(state, 'cheap')
  assert.ok(back && !back.exhausted, 'rescued, ready')
})

// --- HMW batch (2026-12-09) ---
test('Boss Nass (HMW): a Shield token on a friendly Gungan traded for a Beast token with a Shield', () => {
  let state = table({ units0: ['gungan'], hand0: ['swu-HMW-077'] })
  unit(state, 'u00')!.upgrades.push({ id: 's1', def: 'shield', owner: 0 })
  state = settle(act(state, 0, { type: 'play', card: 'h0' }), 's1')
  const beast = state.players[0].units.find((u) => state.defs[u.def].name === 'Beast')
  assert.ok(beast && beast.upgrades.some((x) => state.defs[x.def].name === 'Shield'))
  assert.equal(unit(state, 'u00')!.upgrades.length, 0)
})
test('Always a Bigger Fish (HMW): a 2-cost Creature defeated, a 5-cost one played for free', () => {
  let state = table({ units0: ['creature2'], hand0: ['swu-HMW-099', 'creature5'] })
  state = settle(act(state, 0, { type: 'play', card: 'h0' }), 'u00', 'h1')
  assert.ok(!unit(state, 'u00'))
  assert.ok(played(state, 'creature5'))
  assert.equal(ready(state, 0), 8, 'only the event paid for')
})
test('Emperor Palpatine (HMW): takes an enemy unit that costs 3 or less, with 2 Weakness tokens', () => {
  let state = table({ units1: ['small'], hand0: ['swu-HMW-110'] })
  state = settle(act(state, 0, { type: 'play', card: 'h0' }), 'u10')
  const taken = state.players[0].units.find((u) => u.id === 'u10')
  assert.ok(taken, 'now on his side')
  assert.equal(taken!.upgrades.filter((x) => state.defs[x.def].name === 'Weakness').length, 2)
})
test('L3-37 (HMW): an event that costs 3 or less played again from the discard pile, once a phase', () => {
  let state = table({ units0: ['swu-HMW-215'], hand0: ['ping', 'ping'] })
  const plays = (s: GameState) => s.log.filter((l) => /plays ping/.test(typeof l === 'string' ? l : (l as { text: string }).text)).length
  state = settle(act(state, 0, { type: 'play', card: 'h0' }), 'yes')
  assert.equal(plays(state), 2, 'played, then again from the discard pile')
  assert.equal(ready(state, 0), 9, 'the second time for free')
  state.active = 0
  state = settle(act(state, 0, { type: 'play', card: 'h1' }), 'yes')
  assert.equal(plays(state), 3, 'the second event this phase: once')
})
test('Origin Tree Shyyyo (HMW): with a Kashyyyk base, played as the first unit, the next two cost 2 and 3 less', () => {
  let state = table({ base0: 'kashyyyk', hand0: ['swu-HMW-145', 'big', 'big', 'big'] })
  for (const i of [10, 11]) state.players[0].resources.push({ card: { id: `rx${i}`, def: 'big' }, exhausted: false })
  assert.equal(new Game(state, 0).price(0, 'h0'), 6, 'no discount for itself')
  state = settle(act(state, 0, { type: 'play', card: 'h0' }))
  const prices: number[] = []
  for (const card of ['h1', 'h2']) {
    prices.push(new Game(state, 0).price(0, card))
    state.active = 0
    state = settle(act(state, 0, { type: 'play', card }))
  }
  prices.push(new Game(state, 0).price(0, 'h3'))
  assert.deepEqual(prices, [3, 2, 5], 'the 2nd unit -2, the 3rd -3, the 4th full price')
})
test('Origin Tree Shyyyo (HMW): units played before it this round count', () => {
  let state = table({ base0: 'kashyyyk', hand0: ['cheap', 'swu-HMW-145', 'big'] })
  state = settle(act(state, 0, { type: 'play', card: 'h0' }))
  state.active = 0
  state = settle(act(state, 0, { type: 'play', card: 'h1' }))
  assert.equal(new Game(state, 0).price(0, 'h2'), 2, 'the third unit of the round: -3')
})
test('General Grievous (HMW): 4 damage to the enemy base, and no base heals while he is in play', () => {
  let state = table({ hand0: ['swu-HMW-159'] })
  state.players[0].base.damage = 5
  state = settle(act(state, 0, { type: 'play', card: 'h0' }), 'base1')
  assert.equal(state.players[1].base.damage, 4)
  new Game(state, 0).heal('base0', 3)
  assert.equal(state.players[0].base.damage, 5, 'not healed')
})
test('Crosshair (HMW): an opponent drawing in the action phase takes 2 damage to their base', () => {
  let state = table({ units0: ['swu-HMW-169'], units1: ['cheap'] })
  const hands = [state.players[0].hand.length, state.players[1].hand.length]
  state.active = 1
  state = settle(act(state, 1, { type: 'attack', attacker: 'u10', target: 'u00' }))
  assert.deepEqual([state.players[0].hand.length, state.players[1].hand.length], [hands[0] + 1, hands[1] + 1], 'damaged and survived: each player draws')
  assert.equal(state.players[1].base.damage, 2, 'the opponent drew: 2 damage to their base')
})
test('Trap Field (HMW): sprung on an enemy ground unit entering play, 3 damage to it', () => {
  let state = table({})
  state.players[0].base.upgrades = [{ id: 't1', def: 'swu-HMW-171', owner: 0 }]
  state.players[1].hand = [{ id: 'e0', def: 'cheap' }]
  state.players[1].resources.forEach((r) => (r.exhausted = false))
  state.active = 1
  state = settle(act(state, 1, { type: 'play', card: 'e0' }), 'yes')
  assert.ok(!state.players[1].units.length, 'the unit defeated')
  assert.equal(state.players[0].base.upgrades!.length, 0, 'the trap gone')
})

// --- HMW batch 2 (2026-12-11) ---
test('Ty Yorrick (HMW): his On Attack 1 damage to an enemy Creature is 2', () => {
  let state = table({ units0: ['swu-HMW-185'], units1: ['creature5'] })
  state = settle(act(state, 0, { type: 'attack', attacker: 'u00', target: 'base' }), 'u10')
  assert.equal(unit(state, 'u10')!.damage, 2)
})
test('Raze to Ruin (HMW): each player discards down to 3 cards', () => {
  let state = table({ hand0: ['swu-HMW-161', 'cheap', 'cheap', 'cheap', 'cheap', 'cheap'] })
  state.players[1].hand = ['e0', 'e1', 'e2', 'e3', 'e4'].map((id) => ({ id, def: 'cheap' }))
  state = resolve(act(state, 0, { type: 'play', card: 'h0' }))
  assert.deepEqual([state.players[0].hand.length, state.players[1].hand.length], [3, 3])
})
test('Rish Loo (HMW): takes an enemy unit with a Weakness token until the regroup phase', () => {
  let state = table({ units1: ['big', 'cheap'], hand0: ['swu-HMW-200'] })
  unit(state, 'u11')!.upgrades.push({ id: 'w1', def: 'weakness', owner: 1 })
  state = settle(act(state, 0, { type: 'play', card: 'h0' }))
  assert.ok(state.players[0].units.some((u) => u.id === 'u11'), 'the weakened one, on his side')
  assert.ok(state.players[1].units.some((u) => u.id === 'u10'), 'the other stays')
  assert.ok(state.borrowed.some((b) => b.unit === 'u11'), 'back at the regroup phase')
})
test('Phee Genoa (HMW): an enemy leader deploying is exhausted unless its controller pays 2', () => {
  let state = table({ units0: ['swu-HMW-214'] })
  state.players[1].leader = { ...state.players[1].leader, def: 'swu-IC27-004' }
  state.players[1].resources.forEach((r) => (r.exhausted = true))
  state.players[1].resources.slice(0, 6).forEach((r) => (r.exhausted = false))
  state.active = 1
  state = settle(act(state, 1, { type: 'deploy' }))
  assert.ok(unit(state, 'L1')?.exhausted, 'no 2 left after deploying: exhausted')
})
test('Chief Chirpa (HMW): +1/+0 for each other friendly Ewok', () => {
  const state = table({ units0: ['swu-HMW-164', 'ewok', 'ewok'] })
  assert.equal(new Game(state, 0).power(unit(state, 'u00')!), 3)
})

// --- HMW batch 3 (2026-12-11) ---
test('Numa (HMW): 1 of each damage to him prevented', () => {
  const state = table({ units0: ['swu-HMW-088'] })
  new Game(state, 1).damage('u00', 3)
  assert.equal(unit(state, 'u00')!.damage, 2)
  new Game(state, 1).damage('u00', 1)
  assert.equal(unit(state, 'u00')!.damage, 2, '1 damage: none')
})
test('Log Trap (HMW): a unit attacks twice, the second time a unit only', () => {
  let state = table({ units0: ['big'], units1: ['cheap', 'small'], hand0: ['swu-HMW-149'] })
  state = resolve(act(state, 0, { type: 'play', card: 'h0' }))
  const attacks = state.log.filter((l) => /attacks/.test(typeof l === 'string' ? l : (l as { text: string }).text)).length
  assert.ok(attacks >= 2, 'two attacks')
})
test('Rex (HMW): friendly units with no abilities get +1/+1', () => {
  const state = table({ units0: ['swu-HMW-141', 'vanilla', 'swu-HMW-088'] })
  const g = new Game(state, 0)
  assert.deepEqual([g.power(unit(state, 'u01')!), g.hp(unit(state, 'u01')!)], [3, 4], 'the vanilla 2/3')
  assert.equal(g.power(unit(state, 'u02')!), 4, 'Numa has abilities')
})
test('The Marauder (HMW): 1 less for each friendly unit, 1 damage to each', () => {
  let state = table({ units0: ['big', 'small'], hand0: ['swu-HMW-125'] })
  assert.equal(new Game(state, 0).price(0, 'h0'), 5)
  state = settle(act(state, 0, { type: 'play', card: 'h0' }))
  assert.deepEqual([unit(state, 'u00')!.damage, unit(state, 'u01')!.damage], [1, 1])
})
test('Military Academy (HMW): friendly units gain Overwhelm', () => {
  const state = table({ units0: ['cheap'], units1: ['cheap'] })
  state.players[0].base.upgrades = [{ id: 'm1', def: 'swu-HMW-112', owner: 0 }]
  assert.ok(new Game(state, 0).keywords(unit(state, 'u00')!).overwhelm)
  assert.ok(!new Game(state, 0).keywords(unit(state, 'u10')!).overwhelm, 'not the enemy')
})

test('Boga (HMW): a unit in the discard pile playable from there this phase, 1 less', () => {
  let state = table({ hand0: ['swu-HMW-122'] })
  state.players[0].discard.push({ id: 'd1', def: 'big' })
  state = settle(act(state, 0, { type: 'play', card: 'h0' }), 'd1')
  state.active = 0
  const offer = legalActions(state, 0).find((a) => a.type === 'play' && a.card === 'd1')
  assert.ok(offer, 'offered from the discard pile')
  const before = ready(state, 0)
  state = settle(act(state, 0, offer!))
  assert.ok(played(state, 'big'))
  assert.equal(before - ready(state, 0), 4, 'big costs 5: 1 less')
  state.active = 0
  assert.ok(!legalActions(state, 0).some((a) => a.type === 'play' && a.card === 'd1'), 'once')
})
test('Tireless Magnaguard (HMW): defeated with 5 power, played again for free with 2 Weakness tokens', () => {
  let state = table({ units0: ['swu-HMW-109'], units1: ['big'] })
  state.active = 1
  state = settle(act(state, 1, { type: 'attack', attacker: 'u10', target: 'u00' }))
  assert.ok(!unit(state, 'u00'), 'defeated')
  state.active = 0
  const offer = legalActions(state, 0).find((a) => a.type === 'play' && a.card === 'u00')
  assert.ok(offer, 'offered from the discard pile')
  const before = ready(state, 0)
  state = settle(act(state, 0, offer!))
  const back = unit(state, 'u00')
  assert.ok(back, 'back in play')
  assert.equal(ready(state, 0), before, 'for free')
  assert.equal(back!.upgrades.filter((x) => state.defs[x.def].name === 'Weakness').length, 2)
})

// --- HMW batch 4 (2026-12-11) ---
test('Fambaa Shield Team (HMW): a Shield token on each friendly ground unit without one', () => {
  let state = table({ units0: ['cheap', 'small'], hand0: ['swu-HMW-080'] })
  unit(state, 'u01')!.upgrades.push({ id: 's1', def: 'shield', owner: 0 })
  state = settle(act(state, 0, { type: 'play', card: 'h0' }))
  const shields = (id: string) => unit(state, id)!.upgrades.filter((x) => state.defs[x.def].name === 'Shield').length
  assert.deepEqual([shields('u00'), shields('u01'), shields('h0')], [1, 1, 1])
})
test('Gunga City Guard (HMW): Shielded while another Gungan is in play', () => {
  let state = table({ units0: ['gungan'], hand0: ['swu-HMW-084'] })
  state = settle(act(state, 0, { type: 'play', card: 'h0' }))
  assert.ok(unit(state, 'h0')!.upgrades.some((x) => state.defs[x.def].name === 'Shield'))
  let alone = table({ hand0: ['swu-HMW-084'] })
  alone = settle(act(alone, 0, { type: 'play', card: 'h0' }))
  assert.ok(!unit(alone, 'h0')!.upgrades.length, 'alone: no Shield')
})
test('Awakened Exogorth (HMW): the defending unit gets -3/-0', () => {
  let state = table({ units0: ['swu-HMW-233'], units1: ['big'] })
  unit(state, 'u10')!.arena = 'space'
  state = settle(act(state, 0, { type: 'attack', attacker: 'u00', target: 'u10' }))
  assert.equal(unit(state, 'u00')!.damage, 2, 'the 5/5 hits back for 2')
})
test('Volley Fire (HMW): a friendly unit deals damage equal to its Raid', () => {
  let state = table({ units0: ['raider2'], units1: ['big'], hand0: ['swu-HMW-192'] })
  state = settle(act(state, 0, { type: 'play', card: 'h0' }), 'u00', 'u10')
  assert.equal(unit(state, 'u10')!.damage, 2)
})
test('Wrecker (HMW): each player chooses a unit of theirs; 3 damage to each', () => {
  let state = table({ units0: ['big'], units1: ['cheap'], hand0: ['swu-HMW-263'] })
  state = resolve(act(state, 0, { type: 'play', card: 'h0' }))
  assert.ok(!unit(state, 'u10'), 'their only unit, a 2/2, defeated')
  const mine = [unit(state, 'u00')!.damage, unit(state, 'h0')!.damage]
  assert.equal(mine[0] + mine[1], 3, 'one of mine took 3')
})

// --- HMW batch 5 (2026-12-11) ---
test("Dragon's Might (HMW): defeats a non-leader unit with 4 or less power, not a 5-power one", () => {
  let state = table({ units1: ['big', 'cheap'], hand0: ['swu-HMW-102'] })
  state = settle(act(state, 0, { type: 'play', card: 'h0' }))
  assert.ok(unit(state, 'u10'), 'the 5/5 stays')
  assert.ok(!unit(state, 'u11'), 'the 2/2 defeated')
})
test('Disposable B1 (HMW): draws when another friendly unit entered play this phase', () => {
  let state = table({ hand0: ['cheap', 'swu-HMW-103', 'swu-HMW-103'] })
  state = settle(act(state, 0, { type: 'play', card: 'h0' }))
  state.active = 0
  const before = state.players[0].hand.length
  state = settle(act(state, 0, { type: 'play', card: 'h1' }))
  assert.equal(state.players[0].hand.length, before - 1 + 1)
})
test('Wroshyr Rebel (HMW): +1/+0 for every 2 resources', () => {
  const state = table({ units0: ['swu-HMW-133'] })
  const n = state.players[0].resources.length
  assert.equal(new Game(state, 0).power(unit(state, 'u00')!), Math.floor(n / 2))
})

// --- HMW batch 6 (2026-12-11) ---
test('Migrate (HMW): a Beast token for every 3 resources', () => {
  let state = table({ hand0: ['swu-HMW-150'] })
  const n = Math.floor(state.players[0].resources.length / 3)
  state = settle(act(state, 0, { type: 'play', card: 'h0' }))
  assert.equal(state.players[0].units.filter((u) => state.defs[u.def].name === 'Beast').length, n)
})
test('Aggrocrab (HMW): 1 less while you have the initiative', () => {
  const state = table({ hand0: ['swu-HMW-184'] })
  state.initiative = 0
  assert.equal(new Game(state, 0).price(0, 'h0'), 4)
  state.initiative = 1
  assert.equal(new Game(state, 0).price(0, 'h0'), 5)
})

// --- HMW batch 7 (2026-12-11) ---
test('Pounce (HMW): a Creature attacks with +4/+0', () => {
  let state = table({ units0: ['creature2'], hand0: ['swu-HMW-239'] })
  state = settle(act(state, 0, { type: 'play', card: 'h0' }), 'u00', 'base1')
  assert.equal(state.players[1].base.damage, 6)
})
test('Sandstorm (HMW): a Weakness token on each exhausted enemy unit in the arena chosen', () => {
  let state = table({ units1: ['big', 'cheap', 'small'], hand0: ['swu-HMW-240'] })
  unit(state, 'u10')!.exhausted = true
  unit(state, 'u11')!.exhausted = true
  state = settle(act(state, 0, { type: 'play', card: 'h0' }))
  const weak = (id: string) => unit(state, id)?.upgrades.filter((x) => state.defs[x.def].name === 'Weakness').length ?? -1
  assert.deepEqual([weak('u10'), weak('u12')], [1, 0], 'the exhausted 5/5, not the ready unit')
})
test('Separatist Harbinger (HMW): the opponent chooses; 2 damage to it', () => {
  let state = table({ units1: ['big'], hand0: ['swu-HMW-244'] })
  state = resolve(act(state, 0, { type: 'play', card: 'h0' }))
  assert.equal(state.players[1].base.damage + unit(state, 'u10')!.damage, 2)
})
test("Booma Ball (HMW): an enemy upgrade that costs 3 or less back to its owner's hand", () => {
  let state = table({ units0: ['cheap'], units1: ['big'], hand0: ['swu-HMW-236'] })
  unit(state, 'u10')!.upgrades.push({ id: 'x1', def: 'swu-HMW-236', owner: 1 })
  state = resolve(act(state, 0, { type: 'play', card: 'h0', attachTo: 'u00' }))
  assert.equal(unit(state, 'u10')!.upgrades.length, 0)
  assert.ok(state.players[1].hand.some((c) => c.id === 'x1'))
})

// --- Bossk deck (2026-12-11) ---
test("Shadow of Stygeon Prime: its unit can't ready, and its controller's base takes 2 as the regroup phase starts", () => {
  let s = table({ units1: ['big'], hand0: ['swu-LAW-077'] })
  s.players[0].resources.push(...Array.from({ length: 4 }, (_, i) => ({ card: { id: `xr${i}`, def: 'big' }, exhausted: false })))
  unit(s, 'u10')!.exhausted = true
  s = resolve(act(s, 0, { type: 'play', card: 'h0', attachTo: 'u10' }))
  new Game(s).ready('u10')
  assert.ok(unit(s, 'u10')!.exhausted)
  const before = s.players[1].base.damage
  s.active = 0
  s = act(s, 0, { type: 'pass' })
  s = act(s, 1, { type: 'pass' })
  s = resolve(s)
  assert.equal(s.players[1].base.damage - before, 2)
  assert.equal(s.players[0].base.damage, 0)
})
test('Broken Horn: fewer cards in hand and fewer resources than the opponent: a draw and a resource', () => {
  let s = table({ hand0: ['swu-LAW-083'] })
  s.players[0].resources.push(...Array.from({ length: 5 }, (_, i) => ({ card: { id: `xr${i}`, def: 'big' }, exhausted: false })))
  s.players[1].resources.push(...Array.from({ length: 9 }, (_, i) => ({ card: { id: `yr${i}`, def: 'big' }, exhausted: false })))
  s.players[1].hand.push({ id: 'yh0', def: 'big' }, { id: 'yh1', def: 'big' })
  const [hand, res] = [s.players[0].hand.length, s.players[0].resources.length]
  s = resolve(act(s, 0, { type: 'play', card: 'h0' }))
  assert.equal(s.players[0].hand.length, hand - 1 + 1, 'played, then a draw')
  assert.equal(s.players[0].resources.length, res + 1)
})
test('Shadow of Stygeon Prime: the AI plays it on an exhausted enemy unit', () => {
  let s = table({ units1: ['big'], hand0: ['swu-LAW-077'] })
  s.players[0].resources.push(...Array.from({ length: 4 }, (_, i) => ({ card: { id: `xr${i}`, def: 'big' }, exhausted: false })))
  unit(s, 'u10')!.exhausted = true
  // Leader deployed already (its rule held upgrades for the deploy): worth playing
  s = act(s, 0, { type: 'deploy' })
  s.active = 0
  const why: Weighed[] = []
  chooseAction(s, 0, why)
  const play = why.find((w) => w.action.type === 'play' && w.action.attachTo === 'u10')
  assert.ok(play && play.gain > 2, JSON.stringify(why))
})

// --- ASH batch 1 (2026-12-13) ---
test('Paz Vizsla: 2 Mandalorian tokens when defeated by an ability, none by combat damage', () => {
  let s = table({ units0: ['swu-ASH-028'], hand0: ['swu-HMW-207'] })
  unit(s, 'u00')!.damage = 6
  s = settle(act(s, 0, { type: 'play', card: 'h0' }), 'u00')
  assert.ok(!unit(s, 'u00'))
  assert.equal(s.players[0].units.filter((u) => s.defs[u.def].name === 'Mandalorian').length, 2)
  let c = table({ units0: ['swu-ASH-028'], units1: ['big'] })
  unit(c, 'u00')!.damage = 5
  c.active = 1
  c = resolve(act(c, 1, { type: 'attack', attacker: 'u10', target: 'u00' }))
  assert.ok(!unit(c, 'u00'))
  assert.equal(c.players[0].units.filter((u) => c.defs[u.def].name === 'Mandalorian').length, 0)
})
test("Tatooine Repulsor Train: can't be attacked while its player controls 2 or more exhausted units", () => {
  const s = table({ units0: ['swu-ASH-035', 'small', 'small'], units1: ['big'] })
  s.active = 1
  const targets = () => legalActions(s, 1).filter((a) => a.type === 'attack').map((a) => (a as { target: string }).target)
  assert.ok(targets().includes('u00'))
  unit(s, 'u01')!.exhausted = true
  unit(s, 'u02')!.exhausted = true
  assert.ok(!targets().includes('u00'))
})
test('Red Leader (Strike the Reactor): attacks a ground unit from space', () => {
  const s = table({ units0: ['swu-ASH-037'], units1: ['big'] })
  assert.ok(legalActions(s, 0).some((a) => a.type === 'attack' && a.target === 'u10'))
})
test('Grand Admiral Thrawn: ready again after his attack defeats the defender', () => {
  let s = table({ units0: ['swu-ASH-033'], units1: ['cheap'] })
  s = resolve(act(s, 0, { type: 'attack', attacker: 'u00', target: 'u10' }))
  assert.ok(!unit(s, 'u10'))
  assert.ok(!unit(s, 'u00')!.exhausted)
})
test("Bo-Katan's Gauntlet: another friendly non-token unit defeated leaves a Mandalorian token", () => {
  let s = table({ units0: ['swu-ASH-063', 'cheap'], units1: ['big'] })
  s.active = 1
  s = resolve(act(s, 1, { type: 'attack', attacker: 'u10', target: 'u01' }))
  assert.ok(!unit(s, 'u01'))
  assert.equal(s.players[0].units.filter((u) => s.defs[u.def].name === 'Mandalorian').length, 1)
})
test('Hera Syndulla (Renegade General): her combat damage to a base healed from her own', () => {
  let s = table({ units0: ['swu-ASH-031'] })
  s.players[0].base.damage = 5
  s = resolve(act(s, 0, { type: 'attack', attacker: 'u00', target: 'base' }))
  assert.equal(s.players[1].base.damage, 3)
  assert.equal(s.players[0].base.damage, 2)
})
test("Bo-Katan's Gauntlet defeated at the same time as another friendly unit: that unit still leaves a Mandalorian token (8.11, 7.6.4)", () => {
  let s = table({ units1: ['swu-ASH-063', 'cheap'], hand0: ['swu-JTL-140'] })
  unit(s, 'u10')!.damage = 4
  unit(s, 'u11')!.damage = 1
  s = resolve(act(s, 0, { type: 'play', card: 'h0' }))
  assert.ok(!unit(s, 'u10') && !unit(s, 'u11'), 'both defeated by the same ability')
  assert.equal(s.players[1].units.filter((u) => s.defs[u.def].name === 'Mandalorian').length, 1, 'one token: the other unit, not the Gauntlet')
})

// --- ASH batch 2 (2026-12-13) ---
test('At Attin Safety Droid: its base is dealt no more than 4 damage at once', () => {
  let s = table({ units1: ['swu-ASH-070'], units0: ['big'] })
  s.players[0].units[0].exhausted = false
  s = resolve(act(s, 0, { type: 'attack', attacker: 'u00', target: 'base' }))
  assert.equal(s.players[1].base.damage, 4)
})
test('Scion Shuttle: the defender gets -1/-1 while it attacks, gone after', () => {
  let s = table({ units0: ['swu-ASH-046'], units1: ['ship33'] })
  s = resolve(act(s, 0, { type: 'attack', attacker: 'u00', target: 'u10' }))
  assert.equal(unit(s, 'u00')!.damage, 2, 'hit back for 3 - 1')
  assert.equal(unit(s, 'u10')!.damage, 1)
  assert.equal(hpOf(s, unit(s, 'u10')!), 3, 'its -1/-1 ended with the attack')
})
test("Domesticated Loth-Cat: an enemy unit's Support offers no attack", () => {
  let s = table({ units0: ['big'], units1: ['swu-ASH-068'], hand0: ['swu-ASH-046'] })
  s = act(s, 0, { type: 'play', card: 'h0' })
  assert.ok(!s.prompt, 'no Support attack offered')
  assert.ok(!unit(s, 'u00')!.exhausted)
})
test('Chimaera: a friendly unit and an enemy non-leader unit defeated together', () => {
  let s = table({ units0: ['ship11'], units1: ['big'], hand0: ['swu-ASH-052'] })
  s = settle(act(s, 0, { type: 'play', card: 'h0' }), 'u00', 'u10')
  assert.ok(!unit(s, 'u00') && !unit(s, 'u10'))
  assert.ok(s.players[0].units.some((u) => u.def === 'swu-ASH-052'))
})
test('Pointless to Resist: the AI puts it on an enemy unit', () => {
  let s = table({ units0: ['big'], units1: ['big'], hand0: ['swu-ASH-054'] })
  const why: Weighed[] = []
  chooseAction(s, 0, why)
  const own = why.find((w) => w.action.type === 'play' && w.action.attachTo === 'u00')
  const theirs = why.find((w) => w.action.type === 'play' && w.action.attachTo === 'u10')
  assert.ok(!own || !theirs || theirs.gain > own.gain, JSON.stringify(why))
})

// --- ASH batch 3 (2026-12-13) ---
test("The Conflict Within: as its unit readies in the regroup phase, its player pays 3 or it's exhausted again", () => {
  let s = table({ units1: ['small'] })
  unit(s, 'u10')!.upgrades.push({ id: 'cw', def: 'swu-ASH-088', owner: 0 })
  unit(s, 'u10')!.exhausted = true
  for (const r of s.players[1].resources) r.exhausted = true
  s = act(s, 0, { type: 'pass' })
  s = act(s, 1, { type: 'pass' })
  s = resolve(s)
  for (let i = 0; i < 6 && s.phase !== 'action'; i++) {
    const seat = ([0, 1] as PlayerId[]).find((q) => legalActions(s, q).length)
    if (seat === undefined) break
    s = resolve(act(s, seat, chooseAction(s, seat)!))
  }
  assert.equal(s.phase, 'action')
  assert.ok(unit(s, 'u10')!.exhausted, 'the 1/4 not worth 3: exhausted again')
})
test('Pit Droid Team: the first upgrade on another friendly unit each phase costs 1 less', () => {
  const s = table({ units0: ['swu-ASH-075', 'big'], hand0: ['swu-ASH-087', 'swu-ASH-087'] })
  const g = new Game(s, 0)
  assert.equal(g.price(0, 'h0', { target: 'u01' }), 2)
  assert.equal(g.price(0, 'h0', { target: 'u00' }), 3, 'not on itself')
})
test("Grav Charge: as its unit's attack ends, 4 damage to it and the upgrade is defeated", () => {
  let s = table({ units0: ['big'] })
  unit(s, 'u00')!.upgrades.push({ id: 'gc', def: 'swu-ASH-085', owner: 1 })
  s = resolve(act(s, 0, { type: 'attack', attacker: 'u00', target: 'base' }))
  assert.equal(unit(s, 'u00')!.damage, 4)
  assert.equal(unit(s, 'u00')!.upgrades.length, 0)
})
test('Summa-verminoth: its attack defeats all other space units, its own side too', () => {
  let s = table({ units0: ['swu-ASH-083', 'ship11'], units1: ['ship33', 'big'] })
  s = resolve(act(s, 0, { type: 'attack', attacker: 'u00', target: 'base' }))
  assert.ok(!unit(s, 'u01') && !unit(s, 'u10'))
  assert.ok(unit(s, 'u00') && unit(s, 'u11'), 'itself and the ground unit stay')
})

// --- ASH batch 4 (2026-12-13) ---
test('Moff Jerjerrod: Children of the Watch makes 4 Mandalorian tokens, Jerjerrod defeated', () => {
  let s = table({ units0: ['swu-ASH-094'], hand0: ['swu-ASH-111'] })
  s = resolve(act(s, 0, { type: 'play', card: 'h0' }))
  assert.ok(!s.players[0].units.some((u) => u.def === 'swu-ASH-094'), 'Jerjerrod defeated')
  assert.equal(s.players[0].units.filter((u) => s.defs[u.def]?.name === 'Mandalorian').length, 4)
})
test('The Great Mothers: the non-leader unit it dealt combat damage to is defeated', () => {
  let s = table({ units0: ['swu-ASH-101'], units1: ['big'] })
  s = resolve(act(s, 0, { type: 'attack', attacker: 'u00', target: 'u10' }))
  assert.ok(!unit(s, 'u10'))
})
test('Lang: his action deals his power to a ground unit', () => {
  let s = table({ units0: ['swu-ASH-123'], units1: ['big'] })
  s = resolve(act(s, 0, { type: 'ability', source: 'u00', index: 0 }))
  assert.equal(unit(s, 'u10')!.damage, 2)
  assert.ok(unit(s, 'u00')!.exhausted)
})

// --- ASH batch 5 (2026-12-13) ---
test('Deadly Vulnerability: its unit takes twice the damage, and its attacker loses Overwhelm', () => {
  let s = table({ units0: ['big'], units1: ['big'] })
  unit(s, 'u10')!.upgrades.push({ id: 'dv', def: 'swu-ASH-150', owner: 0 })
  s = resolve(act(s, 0, { type: 'attack', attacker: 'u00', target: 'u10' }))
  assert.ok(!unit(s, 'u10'), '5 power: 10 damage')
  assert.equal(s.players[1].base.damage, 0, 'no Overwhelm')
})
test('Wipe Them Out: the excess damage goes to another unit in the same arena', () => {
  let s = table({ units0: ['big'], units1: ['small', 'cheap'], hand0: ['swu-ASH-137'] })
  s = resolve(act(s, 0, { type: 'play', card: 'h0' }))
  while (s.prompt) s = act(s, s.prompt.player, chooseAction(s, s.prompt.player)!)
  const hurt = s.players[1].units.reduce((n, u) => n + u.damage, 0)
  assert.ok(s.players[1].units.length < 2 || hurt > 0, 'the second unit took the excess')
})
test('Bothan-5: a friendly non-Vehicle unit defeated is captured from the discard pile', () => {
  let s = table({ units0: ['swu-ASH-128', 'big'], units1: ['big'] })
  s = resolve(act(s, 0, { type: 'attack', attacker: 'u01', target: 'u10' }))
  while (s.prompt) s = act(s, s.prompt.player, chooseAction(s, s.prompt.player)!)
  assert.deepEqual(unit(s, 'u00')!.captured?.map((c) => c.id), ['u01'])
  assert.ok(!s.players[0].discard.some((c) => c.id === 'u01'))
})

// --- ASH batch 6 (2026-12-13) ---
test("Zeb Orrelios: each friendly Advantage token defeated as its unit's attack ends deals 1 damage to a base", () => {
  let s = table({ units0: ['swu-ASH-161', 'big'] })
  unit(s, 'u01')!.upgrades.push({ id: 'a1', def: 'advantage', owner: 0 }, { id: 'a2', def: 'advantage', owner: 0 })
  s = resolve(act(s, 0, { type: 'attack', attacker: 'u01', target: 'base' }))
  assert.equal(s.players[1].base.damage, 7 + 2, '7 combat damage, then 1 for each token')
})
test('Axe Woves: an Advantage token each time you draw', () => {
  let s = table({ units0: ['swu-ASH-169'], hand0: ['swu-ASH-087'] })
  s = resolve(act(s, 0, { type: 'play', card: 'h0', attachTo: 'u00' }))
  assert.equal(tokensOn(s, 'u00', 'Advantage'), 1)
})
test('R5-D4: his attack defeats every upgrade on the defender', () => {
  let s = table({ units0: ['swu-ASH-156'], units1: ['big'] })
  unit(s, 'u10')!.upgrades.push({ id: 'a1', def: 'advantage', owner: 1 }, { id: 'cw', def: 'swu-ASH-088', owner: 0 })
  s = resolve(act(s, 0, { type: 'attack', attacker: 'u00', target: 'u10' }))
  assert.equal(unit(s, 'u10')!.upgrades.length, 0)
})

// --- ASH batch 7 (2026-12-13) ---
test("Bokken Saber: the Advantage token its attack's end gives stays; the one it had is defeated", () => {
  let s = table({ units0: ['big'] })
  unit(s, 'u00')!.upgrades.push({ id: 'bk', def: 'swu-ASH-180', owner: 0 }, { id: 'a1', def: 'advantage', owner: 0 })
  s = resolve(act(s, 0, { type: 'attack', attacker: 'u00', target: 'base' }))
  assert.equal(tokensOn(s, 'u00', 'Advantage'), 1)
  assert.ok(!unit(s, 'u00')!.upgrades.some((u) => u.id === 'a1'))
})
test("Gorian Shard's Corsair: its damage goes through a Shield token", () => {
  let s = table({ units0: ['swu-ASH-196'], units1: ['ship33'] })
  unit(s, 'u10')!.upgrades.push({ id: 'sh', def: 'shield', owner: 1 })
  s = resolve(act(s, 0, { type: 'attack', attacker: 'u00', target: 'u10' }))
  while (s.prompt) s = act(s, s.prompt.player, chooseAction(s, s.prompt.player)!)
  assert.ok(!unit(s, 'u10'), 'the Shield prevented nothing')
})
test('Treacherous Minefield: units in that arena take 2 damage as they attack this phase', () => {
  let s = table({ units0: ['big'], units1: ['big'], hand0: ['swu-ASH-186'] })
  s = resolve(act(s, 0, { type: 'play', card: 'h0' }))
  while (s.prompt) s = act(s, s.prompt.player, chooseAction(s, s.prompt.player)!)
  s = resolve(act(s, 1, { type: 'attack', attacker: 'u10', target: 'base' }))
  assert.equal(unit(s, 'u10')!.damage, 2)
})

// --- ASH batch 8 (2026-12-13) ---
test('Peli Motto: the first non-unit card each phase ignores its aspect penalty, not the second', () => {
  const s = table({ units0: ['swu-ASH-212'], hand0: ['aggroEvent', 'aggroEvent'] })
  const g = new Game(s, 0)
  assert.equal(g.penalty(0, 'h0'), 0)
  s.players[0].nonUnitPhase = s.phaseCount
  assert.equal(g.penalty(0, 'h0'), 2)
})
test('Blade Three: an Advantage token as your base is dealt damage', () => {
  let s = table({ units0: ['swu-ASH-204'], units1: ['big'] })
  s.active = 1
  s = resolve(act(s, 1, { type: 'attack', attacker: 'u10', target: 'base' }))
  assert.equal(tokensOn(s, 'u00', 'Advantage'), 1)
})
test('Carson Teva: attacking, he deals his combat damage first', () => {
  let s = table({ units0: ['swu-ASH-202'], units1: ['cheap'] })
  unit(s, 'u10')!.damage = 1
  s = resolve(act(s, 0, { type: 'attack', attacker: 'u00', target: 'u10' }))
  assert.ok(!unit(s, 'u10'))
  assert.equal(unit(s, 'u00')!.damage, 0)
})

// --- ASH batch 9 (2026-12-13) ---
test('Neel: the next unit with 1 or less printed power enters play ready, not a bigger one', () => {
  let s = table({ units0: ['swu-ASH-248'], hand0: ['big', 'swu-ASH-237'] })
  s = resolve(act(s, 0, { type: 'attack', attacker: 'u00', target: 'base' }))
  s = resolve(act(s, 1, { type: 'pass' }))
  s = resolve(act(s, 0, { type: 'play', card: 'h0' }))
  assert.ok(unit(s, 'h0')!.exhausted, 'the 5-power unit enters exhausted')
  s = resolve(act(s, 1, { type: 'pass' }))
  s = resolve(act(s, 0, { type: 'play', card: 'h1' }))
  assert.ok(!unit(s, 'h1')!.exhausted, 'Mouse Droid (1 power) enters ready')
})
test('Mouse Droid: the next Imperial unit costs 1 less', () => {
  let s = table({ hand0: ['swu-ASH-237', 'imperial3'] })
  s = resolve(act(s, 0, { type: 'play', card: 'h0' }))
  assert.equal(new Game(s, 0).price(0, 'h1'), 2)
})
test("Improvised Identity: its unit's Action discards a ground unit from the top 3, then attacks", () => {
  let s = table({ units0: ['big'] })
  s.players[0].deck = [{ id: 'd1', def: 'ship33' }, { id: 'd2', def: 'cheap' }, { id: 'd3', def: 'small' }]
  unit(s, 'u00')!.upgrades.push({ id: 'ii', def: 'swu-ASH-230', owner: 0 })
  s = resolve(act(s, 0, { type: 'ability', source: 'ii', index: 0 }))
  while (s.prompt) s = act(s, s.prompt.player, chooseAction(s, s.prompt.player)!)
  assert.equal(s.players[0].discard.length, 1)
  assert.equal(s.defs[s.players[0].discard[0].def]?.arena, 'ground')
  assert.ok(s.players[1].base.damage > 0, 'it attacked')
})

// --- LAW batch 1 (2026-12-14) ---
test('Baze Malbus: healed 2 damage, he deals 2 damage to a unit', () => {
  let s = table({ units0: ['swu-LAW-047'], units1: ['cheap'], hand0: ['swu-LAW-035'] })
  unit(s, 'u00')!.damage = 3
  s = byAI(act(s, 0, { type: 'play', card: 'h0' }))
  assert.equal(unit(s, 'u00')!.damage, 1)
  assert.ok(!unit(s, 'u10'), 'the 2/2 took 2 damage')
})
test("Maul: damage to a base takes control of a unit; once he leaves play, its owner takes it back", () => {
  let s = table({ units0: ['swu-LAW-054'], units1: ['big'] })
  s = byAI(act(s, 0, { type: 'attack', attacker: 'u00', target: 'base' }))
  assert.ok(s.players[0].units.some((u) => u.id === 'u10'), 'Maul took the unit')
  const g = new Game(s, 1)
  g.defeat('u00')
  assert.ok(s.players[1].units.some((u) => u.id === 'u10'), 'back to its owner')
})
test("Beilert Valance: On Attack, draws, then deals damage equal to the cards drawn this phase", () => {
  let s = table({ units0: ['swu-LAW-051'], units1: ['big'] })
  new Game(s, 0).draw(0, 1)
  s = byAI(act(s, 0, { type: 'attack', attacker: 'u00', target: 'base' }))
  assert.equal(unit(s, 'u10')!.damage, 2)
})
test('Defiant Hammerhead: +4/+0 to defeat a defender, then it is defeated', () => {
  let s = table({ units0: ['swu-LAW-062'], units1: ['ship99'] })
  s = act(s, 0, { type: 'attack', attacker: 'u00', target: 'u10' })
  s = byAI(answer(s, 'yes'))
  assert.ok(!unit(s, 'u10'), 'the 9-HP ship is defeated')
  assert.ok(!unit(s, 'u00'), 'the Hammerhead is defeated after the attack')
})
test("Enfys Nest: pay 2 and exhaust her, an On Attack ability is used again", () => {
  let s = table({ leader0: 'swu-LAW-014', units0: ['swu-LAW-057'], units1: ['big'] })
  const before = ready(s, 0)
  s = byAI(act(s, 0, { type: 'attack', attacker: 'u00', target: 'base' }))
  assert.equal(unit(s, 'u10')!.damage, 2)
  assert.equal(ready(s, 0), before - 2)
  assert.ok(s.players[0].leader.exhausted)
})
test('The Client: his Action only once a token was created this phase', () => {
  let s = table({ leader0: 'swu-LAW-016', units1: ['big'] })
  const g = new Game(s, 0)
  assert.ok(!g.createdTokenThisPhase(0))
  g.createCredit(0)
  s = byAI(act(s, 0, { type: 'ability', source: 'leader', index: 0 }))
  assert.ok(unit(s, 'u10')!.exhausted)
})
test('Hera Syndulla: with 2 units, Heroism units ignore their aspect penalties', () => {
  const s = table({ leader0: 'swu-LAW-009', units0: ['cheap'], hand0: ['vigHero'] })
  const g = new Game(s, 0)
  assert.equal(g.penalty(0, 'h0'), 2)
  s.players[0].units.push({ id: 'u01', def: 'cheap', owner: 0, arena: 'ground', damage: 0, exhausted: false, upgrades: [] })
  assert.equal(g.penalty(0, 'h0'), 0)
})
test('Cad Bane: On Attack, Credits defeated for Experience tokens', () => {
  let s = table({ units0: ['swu-LAW-032'] })
  s.players[0].hand = []
  s.players[0].credits = [{ id: 'c1', def: 'credit' }, { id: 'c2', def: 'credit' }]
  s = byAI(act(s, 0, { type: 'attack', attacker: 'u00', target: 'base' }))
  assert.equal(s.players[0].credits?.length ?? 0, 0)
  assert.equal(tokensOn(s, 'u00', 'Experience'), 2)
})
test('The Imperial Palace: when the first action phase starts, each player draws a card', () => {
  const plain = table()
  const palace = table({ base0: 'swu-SKY-027' })
  for (const p of [0, 1] as const) assert.equal(palace.players[p].deck.length, plain.players[p].deck.length - 1)
})
test('Caretaker Village: when the first action phase starts, draw 2 then discard 2', () => {
  const plain = table()
  let s = table({ base0: 'swu-SKY-028' })
  if (s.prompt) s = byAI(s)
  assert.equal(s.players[0].deck.length, plain.players[0].deck.length - 2)
  assert.equal(s.players[0].discard.length, 2)
})
test('Tomb of Bane: when the first action phase starts, an inherit fodder card from the top 8 is discarded', () => {
  let s = table({ base0: 'swu-SKY-021', deck0: [...Array(10).fill('swu-SKY-215'), ...Array(10).fill('big')] })
  if (s.prompt) s = byAI(s)
  assert.equal(s.players[0].discard.length, 1)
  assert.equal(s.players[0].discard[0].def, 'swu-SKY-215', 'a Force card, for Leia to inherit')
})
test('Coven Enclave: a unit named like the leader ignores its aspect penalties', () => {
  const s = table({ leader0: 'swu-SKY-014', base0: 'swu-SKY-022', hand0: ['reyUnit', 'big'] })
  s.defs['big'] = { ...s.defs['big'], aspects: ['Aggression'] }
  const g = new Game(s, 0)
  assert.equal(g.penalty(0, 'h0'), 0, 'Rey, as the leader')
  assert.equal(g.penalty(0, 'h1'), 2, 'another unit pays it')
  const plain = table({ leader0: 'swu-SKY-014', hand0: ['reyUnit'] })
  assert.equal(new Game(plain, 0).penalty(0, 'h0'), 2)
})
test('Shmi Skywalker: inherit Force, then a Force unit from the top 5 is drawn', () => {
  let s = table({ hand0: ['swu-SKY-107'], deck0: Array(20).fill('swu-SKY-058') })
  s.players[0].discard = [{ id: 'd1', def: 'swu-SKY-058' }]
  s = byAI(act(s, 0, { type: 'play', card: 'h0' }))
  assert.equal(s.players[0].discard.length, 0, 'the Force card purged')
  assert.ok(s.players[0].hand.some((c) => c.def === 'swu-SKY-058'), 'a Force unit drawn')
})
