/**
 * A replica with holes must work (docs/plan M7; principle 6): the real `Game` and all its systems behind a server's
 * interest filter (tests/interest-replica.ts) — its sim holds only what its player may know. An enemy leaves and
 * enters as the fog of war always showed it — with its fade —, a body nobody saw fall lies where it is, and the dead
 * are one body each, however the player comes and goes. (Whole matches so: tests/interest-same.test.ts.)
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { DEBUG_EXT } from "../src/client/debug-ext";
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
  corpsesShown(): number[];
}
const ext = (): SoldierExt => DEBUG_EXT.soldier as unknown as SoldierExt;
/** The effects: the lights that burn, and how many effects the fog of war has hidden so far. */
const fx = (): { lights: number; hidden: number } => (DEBUG_EXT.effects as unknown as { stats(): { lights: number; hidden: number } }).stats();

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

  test("a body that lies dead out of the state is that soldier's still — in and out of the fog as one in the state — and its corpse once the roster says the soldier is up", () => {
    const { game, driver, add } = yard();
    const foe = add(NEAR.x, NEAR.y);
    frames(game, 20);
    kill(driver, foe);
    frames(game, 20);
    // Away behind the wall: out of the state, and out of sight — it fades as a body does, it is not cut off.
    game.teleport(EAST.x + 4, EAST.y);
    const shown: number[] = [];
    for (let i = 0; i < 12; i++) {
      frames(game, 1);
      if (!game.sim.soldier(foe.id)) shown.push(ext().fading().find((f) => f.id === foe.id)?.seen ?? -1);
    }
    expect(shown.length).toBeGreaterThan(6);
    for (let i = 1; i < shown.length; i++) expect(shown[i]!).toBeLessThan(shown[i - 1]!);
    expect(shown[0]!).toBeGreaterThan(0.5);
    // Its soldier lies dead still (the roster says so): no corpse's time runs for it, and it is the fallen soldier still.
    expect(ext().fallen(foe.id)).toBe(true);
    expect(ext().corpsesShown()).toEqual([]);
    // The soldier stands up again far off: the roster's word. The body is its corpse from now.
    foe.respawnTimer = 0;
    frames(game, 6);
    Object.assign(driver.server.soldier(foe.id)!, { x: 60.5, y: 30.5 });
    frames(game, 3);
    expect(driver.server.soldier(foe.id)!.alive).toBe(true);
    expect(ext().fading().some((f) => f.id === foe.id)).toBe(false);
    expect(ext().fallen(foe.id)).toBe(false);
    expect(ext().corpses()).toBe(1);
    // Back where it lies in sight: drawn, a corpse.
    game.teleport(WEST.x, WEST.y);
    frames(game, 3);
    expect(ext().corpsesShown()).toEqual([foe.id]);
  });

  test("an enemy felled in the very tick it goes out of the state — my side's kill, of one my side saw — falls there, one body: no second one when I come to see it lie", () => {
    const { game, driver, add } = yard();
    // A friend east of the wall sees the enemy there; I, west of it, know it by my team's eyes.
    const friend = add(EAST.x + 3, EAST.y + 5, 0, "friend");
    const foe = add(EAST.x + 3, EAST.y);
    Object.assign(friend, { aim: -Math.PI / 2 });
    Object.assign(foe, { aim: Math.PI / 2 });
    frames(game, 40);
    expect(game.sim.soldier(foe.id)).toBeDefined();
    expect(ext().seen(foe.id)).toBe(0);
    // My friend fells it: the dead are nobody's sighting, so it is out of my state with that tick — its death told whole.
    kill(driver, foe, friend.id);
    frames(game, 2);
    expect(driver.sent.get("death")).toBe(1);
    expect(game.sim.soldier(foe.id)).toBeUndefined();
    expect(ext().fallen(foe.id)).toBe(true);
    expect(ext().corpses()).toBe(1);
    // Round the wall's end: the dead soldier is in my state — in the body that fell.
    game.teleport(EAST.x - 2, EAST.y + 8);
    frames(game, 20);
    expect(game.sim.soldier(foe.id)).toMatchObject({ alive: false, deaths: 1 });
    expect(ext().fallen(foe.id)).toBe(true);
    expect(ext().corpses()).toBe(0);
    expect(driver.sent.get("remains") ?? 0).toBe(0);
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

  test("a body that fell out of sight, its soldier up again elsewhere, lies there when the player comes to see the place", () => {
    const { game, driver, add } = yard();
    const foe = add(EAST.x, EAST.y);
    frames(game, 10);
    kill(driver, foe);
    foe.respawnTimer = 0;
    frames(game, 6);
    const back = driver.server.soldier(foe.id)!;
    expect(back.alive).toBe(true);
    Object.assign(back, { x: 60.5, y: 30.5 });
    frames(game, 30);
    expect(ext().corpses()).toBe(0);
    // Round the wall's end, to where it fell.
    game.teleport(EAST.x - 2, EAST.y + 8);
    frames(game, 3);
    expect(driver.sent.get("remains")).toBe(1);
    expect(game.sim.soldier(foe.id)).toBeUndefined();
    expect(ext().corpses()).toBe(1);
    expect(ext().corpsesShown()).toEqual([foe.id]);
    // One body, however long the player looks at it.
    frames(game, 30);
    expect(driver.sent.get("remains")).toBe(1);
    expect(ext().corpses()).toBe(1);
  });

  test("a corpse my client holds, raised where I could not perceive it, is gone when I see the place again", () => {
    const { game, driver, add } = yard();
    const foe = add(NEAR.x, NEAR.y);
    frames(game, 20);
    kill(driver, foe);
    frames(game, 20);
    foe.respawnTimer = 0;
    frames(game, 6);
    Object.assign(driver.server.soldier(foe.id)!, { x: 60.5, y: 30.5 });
    frames(game, 6);
    expect(ext().corpsesShown()).toEqual([foe.id]);
    // Behind the wall; something raises the body meanwhile (no word of it reaches me).
    game.teleport(EAST.x + 4, EAST.y);
    frames(game, 10);
    driver.server.soldier(foe.id)!.fell!.raised = true;
    frames(game, 10);
    expect(ext().corpses()).toBe(1);
    expect(driver.sent.get("remains") ?? 0).toBe(0);
    // Back: the place is in sight, and empty.
    game.teleport(WEST.x, WEST.y);
    frames(game, 3);
    expect(driver.sent.get("remains")).toBe(1);
    expect(ext().corpses()).toBe(0);
    expect(ext().corpsesShown()).toEqual([]);
  });

  test("felled in my sight by a shooter I am not shown, a body falls when the tracer gets there — from where I heard the shot — not at once", () => {
    const { game, driver, add } = yard();
    const victim = add(NEAR.x, NEAR.y);
    // The shooter: far behind the wall, 37 m from its mark — an eighth of a second's flight for a tracer.
    const shooter = add(58.5, 16.5, 1, "shooter");
    frames(game, 20);
    expect(game.sim.soldier(shooter.id)).toBeUndefined();
    expect(ext().seen(victim.id)).toBeGreaterThan(0.9);
    driver.server.emit("shot", { soldierId: shooter.id, weapon: "carbine", x: shooter.x - 0.6, y: shooter.y, z: 1.2, angle: Math.PI, burst: 0, mag: 20 });
    kill(driver, victim, shooter.id);
    frames(game, 2);
    // What I was sent: the shot as its sound, nobody's; the death whole.
    expect(driver.sent.get("sound")).toBe(1);
    expect(driver.sent.get("shot") ?? 0).toBe(0);
    expect(driver.sent.get("death")).toBe(1);
    // The round is still in the air: its mark stands.
    expect(ext().fallen(victim.id)).toBe(false);
    frames(game, 3);
    expect(ext().fallen(victim.id)).toBe(false);
    frames(game, 8);
    expect(ext().fallen(victim.id)).toBe(true);
  });

  test("a blast behind the wall, on my screen: its light is mine as it always was — its fire and smoke stay the fog's, though nobody I know threw it", () => {
    const { game, driver, add } = yard();
    const foe = add(EAST.x + 6, EAST.y);
    frames(game, 10);
    expect(game.sim.soldier(foe.id)).toBeUndefined();
    const hidden = fx().hidden;
    driver.server.emit("explode", { grenadeId: 7, ownerId: foe.id, x: EAST.x + 2, y: EAST.y, z: 0, radius: 6 });
    frames(game, 2);
    // It came whole, by its light, and names nobody.
    expect(driver.sent.get("explode")).toBe(1);
    expect(fx().lights).toBeGreaterThan(0);
    // What the fog hides of an enemy's blast it hides of this one: a stranger's is no friend's.
    expect(fx().hidden).toBeGreaterThan(hidden);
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
