/**
 * Body armour and the body (sim/armour/: `mods`, `steps`, `push`): each piece's speed, its footsteps heard further
 * (by a bot as by a server's ear), the Juggernaut's slow aim, slow switch and loud crouch, the bomb suit's slow aim and
 * its halved shove, a bot's turn — and a piece put on and taken off said so.
 */
import { describe, expect, test } from "bun:test";
import { SLOT, addAt, arm, cmd, of, rangeSim, runTicks, type Logged } from "./sim-fixtures";
import { BUTTON, DROP_GEAR_ANY } from "../src/sim/command";
import { lampOff } from "./armour-fixtures";
import { ITEMS } from "../src/sim/content";
import { statusMod } from "../src/sim/damage/status";
import { SWING } from "../src/sim/melee/heft";
import { soundRow, heardOf } from "../src/sim/sounds";
import { SOUNDS } from "../src/sim/perception/hearing";
import { pushShare } from "../src/sim/armour/worn";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { MOVE } from "../src/sim/soldiers";

/** A soldier wearing `piece` (null: bare) in the range, at (x, 4.5). */
function dressed(sim: Sim, piece: string | null, x = 5.5, o: Parameters<typeof addAt>[3] = {}): Soldier {
  const s = addAt(sim, x, 4.5, o);
  if (piece) sim.give(s.id, piece);
  return s;
}

/** `s` runs east (or as `part` says) for `seconds`; what happened. */
const run = (sim: Sim, s: Soldier, seconds: number, part: Parameters<typeof cmd>[0] = { moveX: 1 }): Logged[] => runTicks(sim, Math.round(seconds / TICK_DT), () => new Map([[s.id, cmd(part)]]));

const speed = (s: Soldier): number => Math.hypot(s.vx, s.vy);

describe("speed", () => {
  test("each piece's own: none for the light vest, −2.5 % plates, −7.5 % heavy, −17.5 % Juggernaut, −20 % bomb suit, −5 % riot, +15 % exo", () => {
    const top = (piece: string | null): number => {
      const sim = rangeSim();
      const s = dressed(sim, piece);
      run(sim, s, 0.5);
      return speed(s);
    };
    const bare = top(null);
    const shares = { "vest-light": 1, "plate-carrier": 0.975, "heavy-armour": 0.925, juggernaut: 0.825, "eod-suit": 0.8, "riot-gear": 0.95, "exo-suit": 1.15, "stealth-suit": 1, "ghillie-suit": 1, "thorns-vest": 1, "blast-vest": 1 };
    for (const [piece, k] of Object.entries(shares)) expect({ piece, k: top(piece) / bare }).toEqual({ piece, k: expect.closeTo(k, 9) });
    // Exactly as before, bare: no armour, no mod.
    const sim = rangeSim();
    expect(statusMod(dressed(sim, null), "speed")).toBe(1);
  });
});

describe("footsteps", () => {
  /** The steps `piece`'s wearer takes running, then crouched and moving. */
  type Step = ReturnType<typeof of<"step">>[number];
  function steps(piece: string | null): { running: Step[]; crouched: Step[] } {
    const sim = rangeSim();
    const s = dressed(sim, piece);
    const running = of(run(sim, s, 1), "step");
    run(sim, s, 0.5, { buttons: BUTTON.Crouch });
    const crouched = of(run(sim, s, 1.5, { moveX: 1, buttons: BUTTON.Crouch }), "step");
    return { running, crouched };
  }

  test("heard further in a heavy suit (×1.25), the Juggernaut and the exo (×1.5); as anyone's in the rest", () => {
    for (const [piece, far] of [[null, undefined], ["vest-light", undefined], ["heavy-armour", 1.25], ["juggernaut", 1.5], ["exo-suit", 1.5], ["stealth-suit", undefined]] as const) {
      const { running } = steps(piece);
      expect(running.length).toBeGreaterThan(2);
      for (const e of running) expect({ piece, loud: e.loud, far: e.far }).toEqual({ piece, loud: true, far });
      // What an ear that does not see the body gets of it reaches as far (sim/sounds.ts).
      const sound = heardOf(running[0]!)!;
      expect({ piece, reach: soundRow(sound)!.reach, audible: soundRow(sound)!.audible }).toEqual({ piece, reach: SOUNDS.step.reach * (far ?? 1), audible: SOUNDS.step.audible * (far ?? 1) });
    }
  });

  test("crouch-walking is silent — but never in the Juggernaut", () => {
    for (const piece of [null, "heavy-armour", "exo-suit"]) expect(steps(piece).crouched.every((e) => !e.loud)).toBe(true);
    const jugg = steps("juggernaut").crouched;
    expect(jugg.length).toBeGreaterThan(1);
    expect(jugg.every((e) => e.loud && e.far === 1.5)).toBe(true);
  });

  test("a bot hears a heavy suit's run further off than a bare one's (9 m, 11.25 m in the open)", () => {
    const heard = (piece: string | null): string | null => {
      const sim = rangeSim();
      const b = addAt(sim, 30.5, 4.5, { team: 1, isBot: true });
      const s = dressed(sim, piece, 20.5);
      runTicks(sim, 24, () => new Map([[s.id, cmd({ moveY: 1 })], [b.id, cmd({ aimAngle: Math.PI })]]));
      return b.bot!.memory.heard?.kind ?? null;
    };
    expect([heard(null), heard("heavy-armour"), heard("juggernaut")]).toEqual([null, "step", "step"]);
  });
});

describe("the Juggernaut's and the bomb suit's hands", () => {
  test("the aim swings round a quarter slower (the Juggernaut), 15 % slower (the bomb suit); bare, at once", () => {
    const turned = (piece: string | null): number => {
      const sim = rangeSim();
      const s = dressed(sim, piece);
      runTicks(sim, 1, () => new Map([[s.id, cmd({ aimAngle: Math.PI / 2 })]]));
      return s.aim;
    };
    // (The command's aim is on its grid: sim/command.ts.)
    expect(turned(null)).toBeCloseTo(Math.PI / 2, 4);
    expect(turned("juggernaut")).toBeCloseTo(SWING.free * 0.75 * TICK_DT, 12);
    expect(turned("eod-suit")).toBeCloseTo(SWING.free * 0.85 * TICK_DT, 12);
    // A bot turns at its difficulty's rate × the same.
    const sim = rangeSim();
    expect([statusMod(dressed(sim, "juggernaut"), "turn"), statusMod(dressed(sim, "eod-suit", 8.5), "turn")]).toEqual([0.75, 0.85]);
  });

  test("a switch takes a quarter longer in the Juggernaut", () => {
    const drawn = (piece: string | null): number => {
      const sim = rangeSim();
      const s = dressed(sim, piece);
      const log = runTicks(sim, 1, () => new Map([[s.id, cmd({ slot: SLOT.sidearm })]]));
      return of(log, "switch")[0]!.drawTime;
    };
    const own = ITEMS.get("sidearm").drawTime;
    expect([drawn(null), drawn("juggernaut"), drawn("heavy-armour")]).toEqual([own, own * 1.25, own]);
  });

  test("a shove on the bomb suit is halved; on anyone else whole", () => {
    const sim = rangeSim();
    expect([pushShare(dressed(sim, "eod-suit")), pushShare(dressed(sim, "juggernaut", 8.5)), pushShare(dressed(sim, null, 11.5))]).toEqual([0.5, 1, 1]);
    // The Gale Fan's beat on two side by side, one in a bomb suit.
    const fan = rangeSim();
    const w = addAt(fan, 10.5, 4.5, { aim: 0 });
    arm(fan, w, "gale-fan");
    const suit = dressed(fan, "eod-suit", 12.5, { team: 1 });
    suit.y = 4.2;
    const bare = dressed(fan, null, 12.5, { team: 1 });
    bare.y = 4.8;
    runTicks(fan, 1, () => new Map([[w.id, cmd({ buttons: BUTTON.Fire })]]));
    // (Each shoved, then braking on its own legs for the rest of the tick: what it was shoved by is that much more.)
    const shoved = (o: Soldier): number => speed(o) + MOVE.friction * TICK_DT;
    expect(bare.vx).toBeGreaterThan(0);
    expect(shoved(suit)).toBeCloseTo(shoved(bare) / 2, 6);
  });
});

describe("worn and taken off", () => {
  test("given: on; another in its place: the first off (and lying), the second on; the drop-gear key: off", () => {
    const sim = rangeSim();
    const s = dressed(sim, null);
    expect(of(runTicks(sim, 1), "armour")).toEqual([]);
    sim.give(s.id, "vest-light");
    sim.give(s.id, "riot-gear");
    const said = sim.log.filter((e) => e.type === "armour");
    expect(said.map((e) => [e.item, e.on])).toEqual([
      ["vest-light", true],
      ["vest-light", false],
      ["riot-gear", true],
    ]);
    expect(s.items.filter((it) => ITEMS.get(it.def).armour).map((it) => it.def)).toEqual(["riot-gear"]);
    lampOff(sim, s);
    const off = runTicks(sim, 1, () => new Map([[s.id, cmd({ dropGear: DROP_GEAR_ANY })]]));
    expect(of(off, "armour").map((e) => [e.item, e.on])).toEqual([["riot-gear", false]]);
    expect(of(off, "drop").map((e) => e.weapon)).toEqual(["riot-gear"]);
  });
});
