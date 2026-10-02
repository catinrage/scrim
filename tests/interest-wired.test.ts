/**
 * The interest filter in the page's server (client/listen.ts `openMatch`, `shares`; docs/plan principle 6, M7): every
 * client of a match is sent what its player may know — the client that runs the match (an operator: single player's
 * own) the whole of it, unless it asks to be sent what a guest is (`GameOptions.filtered`).
 *
 * - A guest and the host on one server made as the page makes it: the guest's replica has holes, the host's has none.
 * - The real `Game` with `filtered`, through the page's own path (its `MatchServer`, its loopback link, its
 *   `ReplicaDriver`), every message as it is and through a JSON round trip: a whole bot match on a replica with
 *   holes — nothing throws, the replica is what the filter let through, and nobody stands dead.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { DEBUG_EXT } from "../src/client/debug-ext";
import { shares } from "../src/client/listen";
import { DUST_YARD } from "../src/maps/dust-yard";
import { MatchServer } from "../src/server/match-server";
import { BUTTON } from "../src/sim/command";
import { rosterOf } from "../src/sim/interest";
import { createMatch } from "../src/sim/recipe";
import { friendly } from "../src/sim/teams/teams";
import { TICK_DT } from "../src/sim/types";
import { gamesToEnd } from "./game-fixtures";
import { join } from "./server-fixtures";

setDefaultTimeout(120_000);
const games = gamesToEnd();
afterEach(() => games.end());

interface SoldierExt {
  fallen(id: number): boolean;
  fading(): { id: number; seen: number }[];
}

describe("the page's server sends each client what its player may know", () => {
  test("a guest of the match is sent its own player's share — bodies in and out of it as they come into its sight; the client that runs the match, the whole", () => {
    const match = createMatch({ mode: "tdm", map: DUST_YARD, bots: [3, 3], seed: 21 });
    const server = new MatchServer(match, shares());
    const host = join(server).driver.sim;
    // A guest, elsewhere, playing a soldier of the other side: every message it gets goes through a JSON round trip.
    const first = match.sim.state.soldiers[0]!;
    const other = match.sim.state.soldiers.find((s) => !friendly(match.sim.state, first, s))!;
    const guest = join(server, { seat: { soldier: other.id, operator: false }, link: { copy: "json" }, remote: true }).driver.sim;
    let hidden = 0;
    let shown = 0;
    for (let t = 0; t < 64 * 10; t++) {
      server.advance(TICK_DT);
      const all = match.sim.state.soldiers.length;
      // The host: every body, and no roster beside them (its state is the match's own, as a client may know it:
      // nothing of the server's own — the dice, a bot's mind — is sent to anyone).
      expect(host.state.soldiers.length).toBe(all);
      expect(host.state.roster).toBeUndefined();
      expect([host.state.rng, host.state.soldiers.some((s) => s.bot !== null)]).toEqual([0, false]);
      expect(host.state.soldiers.map((s) => [s.x, s.hp, s.items.map((it) => it.mag)])).toEqual(match.sim.state.soldiers.map((s) => [s.x, s.hp, s.items.map((it) => it.mag)]));
      // The guest: everyone's row, its own side's bodies always, the other side's only while it knows them; nothing of the server's own.
      expect(rosterOf(guest.state).length).toBe(all);
      expect(guest.state.roster).toBeDefined();
      expect([guest.state.rng, guest.state.nextId]).toEqual([0, 0]);
      const mine = guest.soldier(other.id)!;
      expect(mine.items.map((it) => [it.def, it.mag])).toEqual(match.sim.soldier(other.id)!.items.map((it) => [it.def, it.mag]));
      const foes = guest.state.soldiers.filter((s) => !friendly(guest.state, mine, s)).length;
      hidden += all - guest.state.soldiers.length;
      shown += foes;
    }
    expect(hidden).toBeGreaterThan(200);
    expect(shown).toBeGreaterThan(0);
    server.close();
  });

  test("single player is sent the whole unless it asks: its sim holds every body, and `filtered` gives it a guest's share", () => {
    const whole = games.make({ map: DUST_YARD, mode: "tdm", bots: [2, 3], seed: 4 }).game;
    for (let f = 0; f < 120; f++) whole.advance(1 / 60, true);
    expect(whole.sim.state.soldiers.length).toBe(6);
    expect(whole.sim.state.roster).toBeUndefined();
    const holes = games.make({ map: DUST_YARD, mode: "tdm", bots: [2, 3], seed: 4, filtered: true }).game;
    for (let f = 0; f < 120; f++) holes.advance(1 / 60, true);
    expect(holes.sim.state.roster?.length).toBe(6);
    expect(holes.sim.state.soldiers.length).toBeLessThan(6);
    expect(holes.authority.state.soldiers.length).toBe(6);
  });
});

describe("a game whose server filters what it sends", () => {
  // (A whole match as its messages are; a shorter one with each through a JSON round trip: nothing is shared.)
  for (const [wire, frames] of [["none", 60 * 14], ["json", 60 * 5]] as const) {
    test(`three a side on Dust Yard, every message ${wire === "json" ? "through a JSON round trip" : "as it is"}: the replica holds what the player may know, and the game plays on it`, () => {
      const { game } = games.make({ map: DUST_YARD, mode: "tdm", bots: [2, 3], seed: 4, filtered: true, wire });
      const truth = game.authority;
      game.forced = { moveX: 1, buttons: BUTTON.Fire };
      let hidden = 0;
      const deadSince = new Map<number, number>();
      const ext = (): SoldierExt => DEBUG_EXT.soldier as unknown as SoldierExt;
      for (let f = 0; f < frames; f++) {
        if (f === 500) game.forced = { moveY: 1 };
        game.advance(1 / 60, true);
        const st = game.sim.state;
        expect(st.tick).toBe(truth.state.tick);
        hidden += truth.state.soldiers.length - st.soldiers.length;
        // Everyone's row is there, whoever's body is not; the server's own never is.
        expect(st.roster?.length).toBe(truth.state.soldiers.length);
        expect([st.rng, st.nextId]).toEqual([0, 0]);
        // Nobody stands who is dead (a fall may wait a moment for its tracer), nobody lies who is alive.
        for (const s of st.soldiers) {
          if (s.alive) {
            deadSince.delete(s.id);
            expect({ f, id: s.id, fallen: ext().fallen(s.id) }).toEqual({ f, id: s.id, fallen: false });
          } else {
            const since = deadSince.get(s.id) ?? f;
            deadSince.set(s.id, since);
            if (f - since > 30) expect({ f, id: s.id, fallen: ext().fallen(s.id) }).toEqual({ f, id: s.id, fallen: true });
          }
        }
        const held = new Set(st.soldiers.map((s) => s.id));
        for (const fd of ext().fading()) expect(held.has(fd.id)).toBe(false);
      }
      expect(hidden).toBeGreaterThan(frames);
      // The player's own soldier is whole in its replica.
      const me = game.sim.soldier(game.localId)!;
      const mine = truth.soldier(game.localId)!;
      expect(me.items.map((it) => [it.def, it.mag, it.reserve])).toEqual(mine.items.map((it) => [it.def, it.mag, it.reserve]));
      // A restart keeps the player its place (by the roster: its replica does not hold every body).
      const before = game.localId;
      game.restart(false);
      game.advance(1 / 60, true);
      expect(game.localId).toBe(before);
      expect(game.sim.soldier(game.localId)).toBeDefined();
    });
  }
});
