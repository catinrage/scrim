/**
 * Who the radar shows (ui/radar-contacts.ts): friends (the relations': sim/teams/teams.ts) always; an enemy only
 * while the team sees it (the sim's team sight, or the local eye on screen),
 * then a mark where it was last seen fading over LAST_SEEN_FADE, then
 * nothing; nothing for an enemy down as shown, a blip kept while its killing
 * round is in flight.
 */
import { describe, expect, test } from "bun:test";
import type { VitalsView } from "../src/client/shown-vitals";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { sightingOf } from "../src/sim/team-sight";
import { freeForAll, friendly } from "../src/sim/teams/teams";
import { DEATH_GRACE, LAST_SEEN_FADE, RadarContacts, type ContactInput, type SeenRecord } from "../src/ui/radar-contacts";
import { addAt, runTicks } from "./sim-fixtures";
import { PHYS } from "./sim-yards";

/** A soldier as the radar reads it. */
function soldier(id: number, team: 0 | 1, x: number, y: number, o: Partial<Soldier> = {}): Soldier {
  return { id, team, x, y, aim: 0, alive: true, deaths: 0, hp: 100, armour: 0, ...o } as Soldier;
}

const ME = soldier(1, 0, 10, 10);
const MATE = soldier(2, 0, 14, 10);

/** One frame of the radar's view model. */
function frame(contacts: RadarContacts, o: Partial<ContactInput> & { soldiers: Soldier[]; now: number }): RadarContacts {
  return contacts.update({ localId: ME.id, friendly: (s) => s.team === ME.team, sighting: () => undefined, mine: () => false, ...o });
}

const seen = (x: number, y: number, at: number, life = 0): SeenRecord => ({ seen: true, x, y, at, life });
const lost = (x: number, y: number, at: number, life = 0): SeenRecord => ({ seen: false, x, y, at, life });

describe("the radar's contacts", () => {
  test("teammates always (a cross when down); an enemy nobody on the team sees is not shown at all", () => {
    const enemy = soldier(3, 1, 30, 10);
    const downMate = soldier(4, 0, 12, 12, { alive: false });
    const c = frame(new RadarContacts(), { soldiers: [ME, MATE, enemy, downMate], now: 5 });
    expect(c.friends.map((b) => [b.x, b.alive])).toEqual([
      [14, true],
      [12, false],
    ]);
    expect(c.enemies).toEqual([]);
    expect(c.ghosts).toEqual([]);
  });

  test("an enemy the team sees (the sim's record) shows where it is; one the local eye sees does too", () => {
    const spotted = soldier(3, 1, 30, 10, { aim: 1 });
    const mine = soldier(5, 1, 20, 12);
    const c = frame(new RadarContacts(), {
      soldiers: [ME, spotted, mine],
      now: 5,
      sighting: (id) => (id === spotted.id ? seen(29, 10, 5) : undefined),
      mine: (s) => s.id === mine.id,
    });
    expect(c.enemies).toEqual([
      { x: 30, y: 10, aim: 1, team: 1, alive: true },
      { x: 20, y: 12, aim: 0, team: 1, alive: true },
    ]);
    expect(c.ghosts).toEqual([]);
  });

  test("lost: a mark where it was last seen, fading over LAST_SEEN_FADE, then nothing", () => {
    const enemy = soldier(3, 1, 40, 10);
    const contacts = new RadarContacts();
    const at = (now: number) => frame(contacts, { soldiers: [ME, enemy], now, sighting: () => lost(31, 11, 5) });
    expect(at(5).ghosts).toEqual([{ x: 31, y: 11, team: 1, fade: 1 }]);
    expect(at(6).ghosts[0]!.fade).toBeCloseTo(1 - 1 / LAST_SEEN_FADE, 12);
    expect(at(6).enemies).toEqual([]);
    expect(at(5 + LAST_SEEN_FADE - 0.01).ghosts).toHaveLength(1);
    expect(at(5 + LAST_SEEN_FADE).ghosts).toEqual([]);
  });

  test("the local eye's own sightings are remembered too: the latest of the team's and the eye's marks the spot", () => {
    const enemy = soldier(3, 1, 22, 10);
    const contacts = new RadarContacts();
    // Seen by the eye only (a scope's push beyond the sim's view) at t = 5 …
    frame(contacts, { soldiers: [ME, enemy], now: 5, mine: () => true });
    // … lost at t = 5.5: its mark where the eye last saw it, not the team's older one.
    enemy.x = 25;
    const c = frame(contacts, { soldiers: [ME, enemy], now: 6, sighting: () => lost(18, 10, 4) });
    expect(c.enemies).toEqual([]);
    expect(c.ghosts).toEqual([{ x: 22, y: 10, team: 1, fade: 1 - 1 / LAST_SEEN_FADE }]);
    // The team saw it later (t = 6.5, elsewhere): that mark wins.
    const later = frame(contacts, { soldiers: [ME, enemy], now: 7, sighting: () => lost(26, 12, 6.5) });
    expect(later.ghosts).toEqual([{ x: 26, y: 12, team: 1, fade: 1 - 0.5 / LAST_SEEN_FADE }]);
  });

  test("down as shown: nothing; killed in sight with its round in flight: the blip until it lands", () => {
    const dead = soldier(3, 1, 30, 10, { alive: false, deaths: 1 });
    const shownAlive: VitalsView = { hp: (s) => s.hp, armour: (s) => s.armour, alive: () => true };
    const contacts = new RadarContacts();
    // Seen by the team the tick before it died; its killing round still flying.
    const flying = frame(contacts, { soldiers: [ME, dead], now: 5 + 1 / 64, sighting: () => lost(30, 10, 5), vitals: shownAlive });
    expect(flying.enemies).toEqual([{ x: 30, y: 10, aim: 0, team: 1, alive: true }]);
    // Longer than the grace: only a mark (it shows alive, nobody sees it).
    const long = frame(contacts, { soldiers: [ME, dead], now: 5 + DEATH_GRACE + 0.1, sighting: () => lost(30, 10, 5), vitals: shownAlive });
    expect(long.enemies).toEqual([]);
    expect(long.ghosts).toHaveLength(1);
    // The round has landed: nothing at all.
    const landed = frame(contacts, { soldiers: [ME, dead], now: 5.1, sighting: () => lost(30, 10, 5) });
    expect(landed.enemies).toEqual([]);
    expect(landed.ghosts).toEqual([]);
  });

  test("a respawn is a new body: the eye's old sighting goes; so does all it saw before a restart", () => {
    const enemy = soldier(3, 1, 22, 10);
    const contacts = new RadarContacts();
    frame(contacts, { soldiers: [ME, enemy], now: 5, mine: () => true });
    Object.assign(enemy, { deaths: 1, x: 40 });
    expect(frame(contacts, { soldiers: [ME, enemy], now: 6 }).ghosts).toEqual([]);
    frame(contacts, { soldiers: [ME, enemy], now: 7, mine: () => true });
    // A restart: sim time back to the start, the same ids.
    expect(frame(contacts, { soldiers: [ME, enemy], now: 0.5 }).ghosts).toEqual([]);
  });

  test("a soldier who left the game is forgotten (its mark goes with it)", () => {
    const enemy = soldier(3, 1, 22, 10);
    const contacts = new RadarContacts();
    frame(contacts, { soldiers: [ME, enemy], now: 5, mine: () => true });
    expect(frame(contacts, { soldiers: [ME, enemy], now: 5.5 }).ghosts).toHaveLength(1);
    expect(frame(contacts, { soldiers: [ME], now: 5.6 }).ghosts).toEqual([]);
    // Back with the same id (a sandbox bot added again, say): nothing remembered of the one who left.
    expect(frame(contacts, { soldiers: [ME, enemy], now: 5.7 }).ghosts).toEqual([]);
  });
});

describe("with the sim's team sight", () => {
  test("a teammate's sighting shows the enemy to a player who cannot see it; behind a wall, a mark, then nothing", () => {
    const sim = new Sim(PHYS, { seed: 4 });
    const me = addAt(sim, 2.5, 11.5, { team: 0 });
    addAt(sim, 12.5, 2.5, { team: 0, name: "mate" });
    const enemy = addAt(sim, 19.5, 2.5, { team: 1, aim: Math.PI });
    const contacts = new RadarContacts();
    const radar = () =>
      contacts.update({ soldiers: sim.state.soldiers, localId: me.id, friendly: (s) => friendly(sim.state, me, s), now: sim.state.time, sighting: (id) => sightingOf(sim.state, 0, id), mine: () => false });
    runTicks(sim, 1);
    expect(radar().enemies.map((b) => [b.x, b.y])).toEqual([[19.5, 2.5]]);
    // Behind the tall wall (x 16, y 4–9): lost; its mark where the mate last saw it.
    enemy.x = 19.5;
    enemy.y = 6.5;
    runTicks(sim, 1);
    expect(radar().enemies).toEqual([]);
    expect(radar().ghosts).toEqual([expect.objectContaining({ x: 19.5, y: 2.5, team: 1 })]);
    runTicks(sim, Math.round(LAST_SEEN_FADE * 64));
    expect(radar().ghosts).toEqual([]);
  });
});

describe("in a free-for-all", () => {
  test("nobody is a friend: a member of the player's own team shows only while the player sees it, and the team shares no sight", () => {
    const sim = new Sim(PHYS, { seed: 4, teams: ["raiders"], relations: freeForAll(1) });
    const me = addAt(sim, 2.5, 11.5);
    const other = addAt(sim, 12.5, 2.5, { name: "other" });
    const contacts = new RadarContacts();
    const radar = (mine: boolean) =>
      contacts.update({ soldiers: sim.state.soldiers, localId: me.id, friendly: (s) => friendly(sim.state, me, s), now: sim.state.time, sighting: (id) => sightingOf(sim.state, me.team, id), mine: () => mine });
    runTicks(sim, 1);
    expect(radar(false).friends).toEqual([]);
    expect(radar(false).enemies).toEqual([]);
    expect(radar(true).enemies.map((b) => [b.x, b.y, b.team])).toEqual([[other.x, other.y, 0]]);
  });
});
