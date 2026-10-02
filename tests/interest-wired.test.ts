/**
 * The interest filter behind the match server's seam (server/seat.ts `ShareFilter`; docs/plan principle 6, M7): the
 * real `Game`, its `ReplicaDriver` and a `MatchServer` in the page, the server made with `filter: interestFilter()` —
 * so the game's sim holds only what its player may know. A whole bot match: nothing throws, the replica is what the
 * filter let through, and nobody stands dead.
 *
 * The server arrives with the loopback track (src/server/, src/client/replica-driver.ts): until it is in the tree
 * there is nothing to wire, and this file says so and waits — its modules are loaded by name, so it compiles without
 * them. With them, it runs as it stands.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync } from "node:fs";
import { DEBUG_EXT } from "../src/client/debug-ext";
import type { SimDriver } from "../src/client/driver";
import { DUST_YARD } from "../src/maps/dust-yard";
import { loopback } from "../src/net/loopback";
import { BUTTON } from "../src/sim/command";
import { interestFilter, type InterestFilter } from "../src/sim/interest";
import type { MapData } from "../src/sim/map-types";
import type { Sim } from "../src/sim/sim";
import { gamesToEnd } from "./game-fixtures";

const here = (path: string): URL => new URL(path, import.meta.url);
const SERVER = "../src/server/match-server.ts";
const DRIVER = "../src/client/replica-driver.ts";
const WIRED = existsSync(here(SERVER)) && existsSync(here(DRIVER));

/** What this file asks of the server's modules (their own types are theirs: loaded by name, see the header). */
interface ServerLike {
  readonly sim: Sim;
  readonly players: readonly number[];
  connect(end: unknown, seat: { soldier: number; operator: boolean }): unknown;
}
interface Wiring {
  MatchServer: new (recipe: unknown, options: { filter: InterestFilter; left: InterestFilter["left"] }) => ServerLike;
  ReplicaDriver: new (end: unknown, options: { map: () => MapData; server: ServerLike }) => SimDriver & { readonly sim: Sim; readonly you: number };
}
const wiring = async (): Promise<Wiring> => ({
  MatchServer: ((await import(here(SERVER).href)) as { MatchServer: Wiring["MatchServer"] }).MatchServer,
  ReplicaDriver: ((await import(here(DRIVER).href)) as { ReplicaDriver: Wiring["ReplicaDriver"] }).ReplicaDriver,
});

setDefaultTimeout(120_000);
const games = gamesToEnd();
afterEach(() => games.end());

interface SoldierExt {
  fallen(id: number): boolean;
  fading(): { id: number; seen: number }[];
}

describe.skipIf(!WIRED)("a game whose server filters what it sends", () => {
  for (const wire of ["none", "json"] as const) {
    test(`three a side on Dust Yard, every message ${wire === "json" ? "through a JSON round trip" : "as it is"}: the replica holds what the player may know, and the game plays on it`, async () => {
      const { MatchServer, ReplicaDriver } = await wiring();
      const filter = interestFilter();
      let server: ServerLike | null = null;
      // The page's own server behind a loopback link, as client/listen.ts opens it — made with the interest filter.
      const open = (recipe: { readonly map: MapData }) => {
        const made = (server = new MatchServer(recipe, { filter, left: filter.left }));
        const link = loopback<unknown, unknown>({ copy: wire });
        const driver = new ReplicaDriver(link.client, { map: () => recipe.map, server: made });
        made.connect(link.server, { soldier: made.players[0] ?? -1, operator: true });
        return { sim: driver.sim, driver, you: driver.you };
      };
      const { game } = games.make({ map: DUST_YARD, mode: "tdm", bots: [2, 3], seed: 4, open, watchReplica: false } as never);
      const truth = server!.sim;
      game.forced = { moveX: 1, buttons: BUTTON.Fire };
      let hidden = 0;
      const deadSince = new Map<number, number>();
      const ext = (): SoldierExt => DEBUG_EXT.soldier as unknown as SoldierExt;
      for (let f = 0; f < 60 * 20; f++) {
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
      expect(hidden).toBeGreaterThan(500);
      // The player's own soldier is whole in its replica.
      const me = game.sim.soldier(game.localId)!;
      const mine = truth.soldier(game.localId)!;
      expect(me.items.map((it) => [it.def, it.mag, it.reserve])).toEqual(mine.items.map((it) => [it.def, it.mag, it.reserve]));
      expect(filter.interest).not.toBeNull();
    });
  }
});

if (!WIRED) test.skip("WAITING: the match server (src/server/) is not in this tree yet — the filter is ready behind `interestFilter()`, and nothing is wired", () => {});
