/**
 * The M1 Garand (sim/content/arsenal/garand.ts) and its en-bloc clip (sim/items/clip.ts): eight rounds of .30-06,
 * semi-automatic; the last round throws the empty clip out (the `clip` event: its ping); a reload loads only a whole
 * clip — a part-spent one is thrown out first, its rounds lost with it; two body hits kill.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { AMMO, ITEMS } from "../src/sim/content";
import { reloadOf } from "../src/sim/items/reload";
import { heldItem } from "../src/sim/loadout";
import { cycleTicks, fire, range, shotsToKill } from "./arsenal-long-kit";
import { addAt, arm, cmd, hold, of, rangeSim, runTicks, setRules } from "./sim-fixtures";

const GARAND = ITEMS.get("garand");

/** A soldier on the range holding a fresh Garand (reserves counted). */
function rifleman() {
  const sim = rangeSim();
  const s = addAt(sim, 5.5, 4.5);
  arm(sim, s, "garand");
  return { sim, s, gun: heldItem(s)! };
}

/** Press R once, and let the reload run out. */
const reload = (sim: ReturnType<typeof rangeSim>, id: number) => [
  ...runTicks(sim, 2, (k) => new Map([[id, cmd({ buttons: k === 0 ? BUTTON.Reload : 0 })]])),
  ...hold(sim, id, cmd(), 2.5),
];

describe("the M1 Garand's numbers", () => {
  test("a semi-automatic rifle: eight rounds of .30-06 in an en-bloc clip, ten clips more, 80 a round", () => {
    const fire = GARAND.fire;
    const reloadDef = reloadOf(GARAND);
    expect([GARAND.name, GARAND.category, GARAND.tags.includes("rifle"), GARAND.ammo!.magazine, GARAND.ammo!.reserve, GARAND.ammo!.types[0]]).toEqual(["M1 Garand", "primary", true, 8, 80, "3006"]);
    expect(AMMO.get("3006").name).toBe(".30-06 Springfield");
    expect(reloadDef).toMatchObject({ kind: "mag", clip: true });
    expect(fire?.kind === "hitscan" && [fire.trigger.press, fire.trigger.rpm, fire.damage, fire.recoil.length]).toEqual(["press", 240, 80, 8]);
  });

  test("two aimed hits kill, armoured or not; one never does", () => {
    for (const armour of [0, 100]) {
      // Aimed: a press every 0.6 s, the kick settled between them.
      const { shots } = shotsToKill("garand", 20, { armour, every: 40 });
      expect({ armour, shots }).toEqual({ armour, shots: 2 });
    }
  });

  test("one round a press, never faster than its quarter second", () => {
    const r = range("garand", 30);
    // Held down for a second: one round.
    expect(of(runTicks(r.sim, 64, () => new Map([[r.shooter.id, cmd({ buttons: BUTTON.Fire })]])), "shot")).toHaveLength(1);
    // Pressed every tick for a second: four (240 a minute), never more.
    const pressed = of(runTicks(r.sim, 64, (i) => new Map([[r.shooter.id, cmd({ buttons: i % 2 === 0 ? BUTTON.Fire : 0 })]])), "shot");
    expect(pressed.length).toBeGreaterThanOrEqual(3);
    expect(pressed.length).toBeLessThanOrEqual(5);
  });
});

describe("the en-bloc clip", () => {
  test("the eighth round throws the empty clip out — the ping — and only the eighth", () => {
    const { sim, s, gun } = rifleman();
    const log = fire({ sim, shooter: s, target: s }, 8, cycleTicks(GARAND));
    const shots = of(log, "shot");
    const clips = of(log, "clip");
    expect(shots).toHaveLength(8);
    expect(gun.mag).toBe(0);
    expect(clips).toHaveLength(1);
    expect(clips[0]).toMatchObject({ soldierId: s.id, weapon: "garand", rounds: 0 });
    // Straight after the last shot, on its tick.
    expect(clips[0]!.at).toBe(shots[7]!.at);
    expect(log.indexOf(clips[0]!)).toBeGreaterThan(log.indexOf(shots[7]!));
  });

  test("empty, a reload loads a whole clip of eight from the pouches", () => {
    const { sim, s, gun } = rifleman();
    gun.mag = 0;
    const log = reload(sim, s.id);
    expect(of(log, "clip")).toHaveLength(0);
    expect([gun.mag, gun.reserve]).toEqual([8, 72]);
  });

  test("no top-up: a reload with rounds left throws the clip out with them, then loads a whole one", () => {
    const { sim, s, gun } = rifleman();
    gun.mag = 3;
    const log = reload(sim, s.id);
    const clips = of(log, "clip");
    expect(clips).toHaveLength(1);
    expect(clips[0]).toMatchObject({ weapon: "garand", rounds: 3 });
    // The three rounds went with the clip: eight came out of the pouches, the magazine holds eight, not eleven.
    expect([gun.mag, gun.reserve]).toEqual([8, 72]);
    // As it starts.
    expect(clips[0]!.at).toBe(of(log, "reload").find((e) => e.stage === "start")!.at);
  });

  test("a full clip is not reloaded; nothing is thrown out", () => {
    const { sim, s, gun } = rifleman();
    const log = reload(sim, s.id);
    expect(of(log, "reload")).toHaveLength(0);
    expect(of(log, "clip")).toHaveLength(0);
    expect([gun.mag, gun.reserve]).toEqual([8, 80]);
  });

  test("a part-spent clip with no clip to replace it stays in", () => {
    const { sim, s, gun } = rifleman();
    gun.mag = 4;
    gun.reserve = 0;
    expect(of(reload(sim, s.id), "clip")).toHaveLength(0);
    expect(gun.mag).toBe(4);
  });

  test("the magazine guns are as they were: a reload tops an AK up, nothing thrown out", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5);
    arm(sim, s, "ak47");
    const ak = heldItem(s)!;
    ak.mag = 10;
    const log = reload(sim, s.id);
    expect(of(log, "clip")).toHaveLength(0);
    expect([ak.mag, ak.reserve]).toEqual([30, 70]);
  });

  test("under No reloads no round is spent, so the clip never runs out and never pings", () => {
    const { sim, s, gun } = rifleman();
    setRules(sim, { noReloads: true });
    const log = fire({ sim, shooter: s, target: s }, 10, cycleTicks(GARAND));
    expect(of(log, "shot")).toHaveLength(10);
    expect(of(log, "clip")).toHaveLength(0);
    expect(gun.mag).toBe(8);
  });
});
