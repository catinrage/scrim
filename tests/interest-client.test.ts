/**
 * A replica with holes must work (docs/plan M7; principle 6): the real `Game` and all its systems behind a server's
 * interest filter (tests/interest-replica.ts) — its sim holds only what its player may know. Nothing throws, nothing
 * is drawn that the player was not sent, an enemy leaves and enters as the fog of war always showed it — with its
 * fade —, and a body nobody saw fall lies where it is.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { DEBUG_EXT } from "../src/client/debug-ext";
import { DUST_YARD } from "../src/maps/dust-yard";
import { BUTTON } from "../src/sim/command";
import { EAST, NEAR, WEST } from "./interest-fixtures";
import { filteredGames, kill } from "./interest-replica";

// (A game is built for each test: seconds, on a busy machine.)
setDefaultTimeout(60_000);
const games = filteredGames();
afterEach(() => games.end());
const { frames, yard } = games;

interface SoldierExt {
  stats(): { drawn: number; hidden: number; corpses: number; flashlights: number };
  fallen(id: number): boolean;
  seen(id: number): number | null;
  fading(): { id: number; seen: number }[];
  corpses(): number;
}
const ext = (): SoldierExt => DEBUG_EXT.soldier as unknown as SoldierExt;

describe("a whole match on a replica with holes", () => {
  test("three a side on Dust Yard: nothing throws, every frame is drawn, and no body is shown that the player was not sent", () => {
    const { game, driver } = games.make({ map: DUST_YARD, mode: "tdm", bots: [2, 3], seed: 4 });
    game.forced = { moveX: 1, buttons: BUTTON.Fire };
    let hidden = 0;
    let faded = 0;
    const deadSince = new Map<number, number>();
    for (let f = 0; f < 60 * 25; f++) {
      if (f === 600) game.forced = { moveY: 1 };
      if (f === 1000) game.forced = { moveX: -1, buttons: BUTTON.Fire };
      game.advance(1 / 60, true);
      const st = game.sim.state;
      expect(st.tick).toBe(driver.server.state.tick);
      // The replica is what was sent, and nothing else.
      expect(st.soldiers.map((s) => s.id)).toEqual(driver.last!.state.soldiers.map((s) => s.id));
      hidden += driver.server.state.soldiers.length - st.soldiers.length;
      const held = new Set(st.soldiers.map((s) => s.id));
      // What still fades is gone from the state, and on its way out.
      for (const fd of ext().fading()) {
        expect({ f, id: fd.id, held: held.has(fd.id) }).toEqual({ f, id: fd.id, held: false });
        expect(fd.seen).toBeLessThan(1);
        faded++;
      }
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
      const stats = ext().stats();
      expect(stats.drawn + stats.hidden).toBeLessThanOrEqual(st.soldiers.length + ext().fading().length);
    }
    // The match did hide and show: enemies out of the state, bodies fading as they went.
    expect(hidden).toBeGreaterThan(1000);
    expect(faded).toBeGreaterThan(0);
    expect(driver.sent.get("sound") ?? 0).toBeGreaterThan(0);
  }, 120_000);
});

describe("an enemy in and out of sight", () => {
  test("leaving the state, a body that showed fades where it stood — over frames, not at once — and then nothing of it is kept", () => {
    const { game, driver, add } = yard();
    const foe = add(NEAR.x, NEAR.y);
    frames(game, 30);
    expect(game.sim.soldier(foe.id)).toBeDefined();
    expect(ext().seen(foe.id)).toBeGreaterThan(0.95);
    // Behind the wall: the server stops sending it.
    Object.assign(foe, { x: EAST.x, y: EAST.y });
    const shown: number[] = [];
    for (let i = 0; i < 40; i++) {
      frames(game, 1);
      if (!game.sim.soldier(foe.id)) shown.push(ext().fading().find((f) => f.id === foe.id)?.seen ?? 0);
    }
    expect(game.sim.soldier(foe.id)).toBeUndefined();
    // Several frames of it, each fainter than the last, then none.
    const fade = shown.filter((v) => v > 0);
    expect(fade.length).toBeGreaterThan(3);
    for (let i = 1; i < fade.length; i++) expect(fade[i]!).toBeLessThan(fade[i - 1]!);
    expect(shown.at(-1)).toBe(0);
    expect(ext().fading()).toEqual([]);
    expect(ext().seen(foe.id)).toBeNull();
    void driver;
  });

  test("coming into the state mid-match, a body fades in; one there as the match opens is taken as it is", () => {
    const { game, add } = yard();
    const foe = add(EAST.x, EAST.y);
    frames(game, 20);
    expect(game.sim.soldier(foe.id)).toBeUndefined();
    Object.assign(foe, { x: NEAR.x, y: NEAR.y });
    const seen: number[] = [];
    for (let i = 0; i < 30; i++) {
      frames(game, 1);
      const v = ext().seen(foe.id);
      if (v !== null) seen.push(v);
    }
    expect(game.sim.soldier(foe.id)).toBeDefined();
    expect(seen[0]!).toBeLessThan(0.5);
    for (let i = 1; i < seen.length; i++) expect(seen[i]!).toBeGreaterThanOrEqual(seen[i - 1]!);
    expect(seen.at(-1)).toBeGreaterThan(0.95);
    // (The local player's own body was there from the first frame: whole at once.)
    expect(ext().seen(game.localId)).toBe(1);
  });

  test("a soldier that died out of sight lies where it is when the player comes to see it: nobody stands dead", () => {
    const { game, driver, add } = yard();
    const foe = add(EAST.x, EAST.y);
    frames(game, 10);
    kill(driver, foe);
    frames(game, 20);
    expect(game.sim.soldier(foe.id)).toBeUndefined();
    // (All the client was told of it is the kill feed's row.)
    expect(driver.sent.get("kill")).toBe(1);
    expect(driver.sent.get("death") ?? 0).toBe(0);
    // Round the wall's end, to where the body lies in plain sight.
    game.teleport(EAST.x - 2, EAST.y + 8);
    frames(game, 1);
    const body = game.sim.soldier(foe.id);
    expect(body).toMatchObject({ alive: false, x: EAST.x, y: EAST.y });
    expect(ext().fallen(foe.id)).toBe(true);
    frames(game, 30);
    expect(ext().fallen(foe.id)).toBe(true);
    expect(ext().seen(foe.id)).toBeGreaterThan(0.9);
  });

  test("a corpse the player walks away from and back to is one body, the one that fell", () => {
    const { game, driver, add } = yard();
    const foe = add(NEAR.x, NEAR.y);
    frames(game, 20);
    kill(driver, foe);
    frames(game, 20);
    expect(driver.sent.get("death")).toBe(1);
    expect(game.sim.soldier(foe.id)?.alive).toBe(false);
    expect(ext().fallen(foe.id)).toBe(true);
    expect(ext().corpses()).toBe(0);
    // Away behind the wall: the dead soldier is out of the state, its corpse is kept.
    game.teleport(EAST.x + 4, EAST.y);
    frames(game, 20);
    expect(game.sim.soldier(foe.id)).toBeUndefined();
    expect(ext().corpses()).toBe(1);
    // And back: the soldier is in the state again, dead — in its own body, no second one beside it.
    game.teleport(WEST.x, WEST.y);
    frames(game, 20);
    expect(game.sim.soldier(foe.id)?.alive).toBe(false);
    expect(ext().fallen(foe.id)).toBe(true);
    expect(ext().corpses()).toBe(0);
    void driver;
  });

  test("an enemy that falls in sight and stands up again out of it leaves its corpse where it fell", () => {
    const { game, driver, add } = yard();
    const foe = add(NEAR.x, NEAR.y);
    frames(game, 20);
    kill(driver, foe);
    frames(game, 30);
    expect(ext().fallen(foe.id)).toBe(true);
    // It respawns far off, out of sight: no `spawn` reaches the client, the soldier just goes out of its state.
    foe.respawnTimer = 0;
    frames(game, 6);
    expect(driver.server.soldier(foe.id)!.alive).toBe(true);
    Object.assign(driver.server.soldier(foe.id)!, { x: EAST.x + 20, y: EAST.y });
    frames(game, 6);
    expect(game.sim.soldier(foe.id)).toBeUndefined();
    expect(ext().corpses()).toBe(1);
    expect(ext().stats().corpses).toBe(1);
    expect(ext().fading()).toEqual([]);
  });

  test("a body known only by its torch's beam is not drawn — its light is", () => {
    const { game, add } = yard();
    const foe = add(EAST.x, EAST.y);
    Object.assign(foe, { aim: Math.PI / 2, flashlight: true });
    // (It stands still: nobody commands it, so its torch stays as it was put.)
    frames(game, 20);
    const sent = game.sim.soldier(foe.id);
    expect(sent).toMatchObject({ flashlight: true, x: EAST.x });
    const stats = ext().stats();
    expect(stats.flashlights).toBe(1);
    expect(ext().seen(foe.id)).toBe(0);
    // Me, and nobody else.
    expect(stats.drawn).toBe(1);
  });
});
