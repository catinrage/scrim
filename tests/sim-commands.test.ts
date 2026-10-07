/**
 * The commands' appended fields (foundation P3c.2, §3.5 "Commands"):
 * `aimZ`, `item`, `equip`, `seat` — optional, sanitised to defaults, so
 * today's literal commands mean what they meant — the vertical aim they give
 * (one rule with chest to chest: sim/shot-line.ts), `Command.item` raising a
 * given item, BUTTON.Gadget, and the CommandSampler that carries them all.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON_ACTIONS, CommandSampler } from "../src/client/controls";
import { KEY_BINDINGS, PAD_BINDINGS, type Action, type InputSource } from "../src/core/input";
import { AIM_DIST_MAX, AIM_Z_MAX, BUTTON, sanitizeCommand, SEAT_MAX } from "../src/sim/command";
import { ITEMS } from "../src/sim/content";
import type { Target } from "../src/sim/hitscan";
import { held } from "../src/sim/items/inventory";
import type { ItemDef } from "../src/sim/items/types";
import { WORN_SLOTS } from "../src/sim/items/types";
import { traceShot } from "../src/sim/shot-line";
import { Sim } from "../src/sim/sim";
import { AIM_HEIGHT } from "../src/sim/types";
import { addAt, arm, cmd, hold, of, rangeSim, runTicks, setBelt, slotItem, SLOT } from "./sim-fixtures";
import { LANE, LANES, LANES_MAP } from "./sim-yards";
import { withTestDefs } from "./test-defs";

/** A dead-straight rifle: every round goes exactly where it is aimed. */
const RIFLE: ItemDef = {
  ...ITEMS.get("carbine"),
  id: "test-commands-rifle",
  name: "Test rifle",
  fire: {
    kind: "hitscan",
    trigger: { press: "press", rpm: 60 },
    damage: 30,
    damageType: "bullet",
    pellets: 1,
    range: 40,
    falloff: 1,
    falloffStart: 0,
    spread: { base: 0, moving: 0, perShot: 0, max: 0, recovery: 1 },
    recoil: [0],
    recoilJitter: 0,
    tracerEvery: 1,
  },
};
withTestDefs(ITEMS, RIFLE);

describe("sanitising the appended fields", () => {
  test("absent, they come out as none: no vertical aim, and item, equip and seat -1", () => {
    const c = sanitizeCommand(cmd());
    expect(c.aimZ).toBeUndefined();
    expect([c.item, c.equip, c.seat]).toEqual([-1, -1, -1]);
  });

  test("aimZ is clamped to 0..AIM_Z_MAX, and anything not finite is none; aimDist now reaches AIM_DIST_MAX", () => {
    expect(sanitizeCommand(cmd({ aimZ: 3.5 })).aimZ).toBe(3.5);
    expect(sanitizeCommand(cmd({ aimZ: -2 })).aimZ).toBe(0);
    expect(sanitizeCommand(cmd({ aimZ: 99 })).aimZ).toBe(AIM_Z_MAX);
    for (const bad of [NaN, Infinity, -Infinity]) expect(sanitizeCommand(cmd({ aimZ: bad })).aimZ).toBeUndefined();
    expect(sanitizeCommand(cmd({ aimDist: 300 })).aimDist).toBe(300);
    expect(sanitizeCommand(cmd({ aimDist: 9999 })).aimDist).toBe(AIM_DIST_MAX);
  });

  test("item, equip and seat are whole indices in range, else -1", () => {
    expect(sanitizeCommand(cmd({ item: 12 })).item).toBe(12);
    for (const bad of [-3, 1.5, NaN, Infinity]) expect(sanitizeCommand(cmd({ item: bad })).item).toBe(-1);
    expect(WORN_SLOTS.map((_, i) => sanitizeCommand(cmd({ equip: i })).equip)).toEqual([0, 1, 2, 3]);
    expect(sanitizeCommand(cmd({ equip: WORN_SLOTS.length })).equip).toBe(-1);
    expect(sanitizeCommand(cmd({ seat: SEAT_MAX - 1 })).seat).toBe(SEAT_MAX - 1);
    expect(sanitizeCommand(cmd({ seat: SEAT_MAX })).seat).toBe(-1);
  });
});

describe("Command.item", () => {
  test("raises the item it names, as its key would: a switch, its draw, Q remembering what was held", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5);
    const knife = slotItem(s, SLOT.knife)!;
    const log = hold(sim, s.id, cmd({ item: knife.uid }), 0.1);
    expect(of(log, "switch")).toEqual([expect.objectContaining({ soldierId: s.id, slot: SLOT.knife, from: "carbine", to: "knife" })]);
    expect(held(s)).toBe(knife);
    expect(s.lastHand).toBe(slotItem(s, SLOT.primary)!.uid);
    // Asked again while in hand: nothing.
    expect(of(hold(sim, s.id, cmd({ item: knife.uid }), 0.1), "switch")).toHaveLength(0);
  });

  test("raises a given kind off a belt directly; nothing for an item not carried, a stack used up, or a uid nobody has", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5);
    const smoke = s.items.find((i) => i.def === "smoke")!;
    expect(of(hold(sim, s.id, cmd({ item: smoke.uid }), 0.1), "switch").map((e) => e.to)).toEqual(["smoke"]);
    const flash = s.items.find((i) => i.def === "flash")!;
    setBelt(s, { flash: 0 });
    const other = addAt(sim, 7.5, 4.5);
    for (const uid of [flash.uid, slotItem(other, SLOT.primary)!.uid, 9999]) expect(of(hold(sim, s.id, cmd({ item: uid }), 0.1), "switch")).toHaveLength(0);
    expect(held(s)).toBe(smoke);
  });
});

describe("the vertical aim (Command.aimZ): one rule with chest to chest", () => {
  const lanes = (): Sim => new Sim(LANES, { seed: 3, rules: { infiniteAmmo: true, botsAi: false } });
  /** One shot of the straight rifle from (2.5, y) east, with `aimZ` at `aimDist` (none: chest to chest). */
  function fire(sim: Sim, id: number, aimDist: number, aimZ?: number) {
    return runTicks(sim, 2, (i) => new Map([[id, cmd({ aimAngle: 0, aimDist, buttons: i === 0 ? BUTTON.Fire : 0, ...(aimZ !== undefined ? { aimZ } : {}) })]]));
  }

  test("aimed at the floor 6 m ahead, the round strikes the floor there", () => {
    const sim = lanes();
    const s = addAt(sim, 2.5, LANE.lowWall + 1.5);
    arm(sim, s, RIFLE.id);
    const log = fire(sim, s.id, 6, 0);
    const bullet = of(log, "bullet")[0]!;
    expect(bullet.end).toBe("floor");
    expect(bullet.z1).toBe(0);
    expect(bullet.x1).toBeCloseTo(8.5, 9);
    expect(of(log, "impact")[0]).toMatchObject({ z: 0, nz: 1 });
    expect(of(log, "impact")[0]!.x).toBeCloseTo(8.5, 9);
  });

  test("a crouched soldier behind a low wall: chest to chest strikes the wall; aimed over it at his head, it clears the wall and flies over him (crouch cover: he is all under its top)", () => {
    for (const aimZ of [undefined, 1.0]) {
      const sim = lanes();
      const s = addAt(sim, 2.5, LANE.lowWall + 0.5);
      const t = addAt(sim, 11.5, LANE.lowWall + 0.5, { team: 1, aim: Math.PI });
      arm(sim, s, RIFLE.id);
      runTicks(sim, 16, () => new Map([[t.id, cmd({ aimAngle: Math.PI, buttons: BUTTON.Crouch })]]));
      expect(t.crouch).toBe(1);
      const log = runTicks(sim, 2, (i) =>
        new Map([
          [s.id, cmd({ aimAngle: 0, aimDist: 9, buttons: i === 0 ? BUTTON.Fire : 0, ...(aimZ !== undefined ? { aimZ } : {}) })],
          [t.id, cmd({ aimAngle: Math.PI, buttons: BUTTON.Crouch })],
        ]),
      );
      if (aimZ === undefined) {
        expect(of(log, "bullet")[0]!.end).toBe("wall");
        expect(of(log, "hit")).toHaveLength(0);
      } else {
        // Over the wall's top (0.95 m) right in front of him, the line is over his (0.9 m crouched) too.
        expect(of(log, "bullet")[0]!.end).not.toBe("body");
        expect(of(log, "hit")).toHaveLength(0);
        expect(of(log, "impact").filter((e) => e.x >= 9.99 && e.x <= 11.01)).toHaveLength(0);
      }
    }
  });

  test("aimed above a crouched body, the round flies over it (chest to chest would have hit him)", () => {
    const sim = lanes();
    const s = addAt(sim, 2.5, LANE.lowWall + 1.5);
    const t = addAt(sim, 7.5, LANE.lowWall + 1.5, { team: 1, aim: Math.PI });
    arm(sim, s, RIFLE.id);
    runTicks(sim, 16, () => new Map([[t.id, cmd({ aimAngle: Math.PI, buttons: BUTTON.Crouch })]]));
    const log = fire(sim, s.id, 10, 1.6);
    expect(of(log, "hit")).toHaveLength(0);
    expect(of(log, "bullet")[0]!.x1).toBeGreaterThan(t.x);
  });

  test("the line meets a body through its side within its band, or down through its top; it passes over a crouched one", () => {
    // On the lanes' open row, from x 2.5: a body 2 m out.
    const y = LANE.lowWall + 1.5;
    const standing: Target = { kind: "soldier", id: 1, x: 4.5, y, r: 0.3 };
    const crouched: Target = { ...standing, crouch: 1 };
    // From 3 m up (a roof, later a turret), aimed at the floor 5 m out: 1.98 m at the body's edge, above its top (1.8);
    // it drops through the top at 2 m, inside the circle.
    const down = traceShot(LANES_MAP, [standing], 2.5, y, 3, 0, 20, { dist: 5, z: 0 });
    expect(down.end).toBe("body");
    expect(down.t).toBeCloseTo(2, 12);
    expect(down.z).toBeCloseTo(1.8, 12);
    // The same line passes over a crouched body (top 1.2 m) and reaches the floor at 5 m.
    const over = traceShot(LANES_MAP, [crouched], 2.5, y, 3, 0, 20, { dist: 5, z: 0 });
    expect(over).toMatchObject({ end: "floor", target: null, z: 0 });
    expect(over.t).toBeCloseTo(5, 12);
    // Rising from the chest to 4 m at 10 m, it goes over a standing body 5 m out (2.6 m there) and ends at its range in the air.
    const up = traceShot(LANES_MAP, [{ ...standing, x: 7.5 }], 2.5, y, AIM_HEIGHT, 0, 20, { dist: 10, z: 4 });
    expect(up.end).toBe("floor");
    expect(up.t).toBe(20);
    expect(up.z).toBeCloseTo(AIM_HEIGHT + 2.8 * 2, 12);
  });

  test("aimed at the chest's own height, a given aim point is chest to chest's level line, to the bit", () => {
    const targets: Target[] = [{ kind: "soldier", id: 1, x: 12.5, y: 7.5, r: 0.3 }];
    for (const angle of [0, 0.01, -0.02]) {
      const given = traceShot(LANES_MAP, targets, 2.5, 7.5, AIM_HEIGHT, angle, 40, { dist: 7, z: AIM_HEIGHT });
      const own = traceShot(LANES_MAP, targets, 2.5, 7.5, AIM_HEIGHT, angle, 40);
      expect(given).toEqual(own);
    }
  });
});

describe("the gadget and the sampler", () => {
  test("V and the d-pad's right give the gadget, and its bit reaches the sim", () => {
    expect(KEY_BINDINGS.KeyV).toContain("gadget");
    expect(PAD_BINDINGS.some(([b, a]) => b === 15 && a === "gadget")).toBe(true);
    expect(BUTTON_ACTIONS.find(([a]) => a === "gadget")?.[1]).toBe(BUTTON.Gadget);
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5);
    hold(sim, s.id, cmd({ buttons: BUTTON.Gadget }), 0.05);
    expect(s.buttons & BUTTON.Gadget).toBe(BUTTON.Gadget);
  });

  /** Nothing pressed: the sampler's inputs are its latches and the aim. */
  const still: InputSource = {
    isDown: () => false,
    pressed: () => false,
    released: () => false,
    moveVector: () => ({ x: 0, y: 0 }),
    aimStick: () => null,
    mouseX: 0,
    mouseY: 0,
    mouseInside: false,
    viewWidth: 100,
    viewHeight: 100,
  };

  test("an item to hold, a worn slot to toggle and a seat go out on the next tick only; an aim's height becomes aimZ", () => {
    const sampler = new CommandSampler();
    const aim = { angle: 0.5, dist: 7 };
    expect(sampler.next(still, aim)).toMatchObject({ item: -1, equip: -1, seat: -1 });
    expect(sampler.next(still, aim).aimZ).toBeUndefined();
    sampler.holdItem(42);
    sampler.toggleWorn(1);
    sampler.takeSeat(2);
    expect(sampler.next(still, { ...aim, z: 3 })).toMatchObject({ item: 42, equip: 1, seat: 2, aimZ: 3 });
    expect(sampler.next(still, aim)).toMatchObject({ item: -1, equip: -1, seat: -1 });
    // A menu holds the controls: nothing is asked for.
    sampler.enabled = false;
    sampler.holdItem(42);
    sampler.enabled = true;
    expect(sampler.next(still, aim).item).toBe(-1);
  });

  test("a held key reaches the command through the sampler (the gadget)", () => {
    const sampler = new CommandSampler();
    const input: InputSource = { ...still, isDown: (a: Action) => a === "gadget" };
    expect(sampler.next(input, { angle: 0, dist: 4 }).buttons & BUTTON.Gadget).toBe(BUTTON.Gadget);
  });
});
