/**
 * A decoy through a server's filter (sim/interest/; the Whisper Stone: sim/decoys/decoy.ts, sim/sounds.ts): what a
 * client that hears a shot, a step or a reload it does not see is sent is one record — `heardOf`'s — whether a
 * soldier made the sound or a decoy did, so on the wire a false sound cannot be told from a real one; which sounds
 * are a decoy's own, and what it plays, are its owner's side's and the server's alone.
 */
import { describe, expect, test } from "bun:test";
import { PROJECTILES } from "../src/sim/content";
import { DECOY_KIND, startDecoy, type DecoyDef, type DecoyEntity } from "../src/sim/decoys/decoy";
import type { SimEventMap } from "../src/sim/events";
import { entityFieldGroup } from "../src/sim/field-groups";
import type { ClientFrame } from "../src/sim/interest";
import type { DecoyPayload } from "../src/sim/projectiles/types";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { EAST, got, serve, VIEW_YARD, WEST } from "./interest-fixtures";
import { addAt, arm } from "./sim-fixtures";

const STONE = "whisper-stone";
/** A decoy that fires one round at once, steps once, works a reload, and then rests. */
const SCRIPT: DecoyDef = { life: 30, delay: 0, range: 0, script: [{ kind: "shots", count: 1, time: 0.05 }, { kind: "reload" }, { kind: "rest", time: 60 }] };
const voice = (): DecoyPayload => PROJECTILES.get(STONE).payload as DecoyPayload;

/**
 * Me west of the wall; an enemy and its friend east of it, out of my sight, the enemy with a carbine; a friend of
 * mine far off. `mode`: "tdm" by default (sides), "dm" for everyone for itself.
 */
function scene(mode = "tdm") {
  const sim = new Sim(VIEW_YARD, { seed: 3, rules: { botsAi: false }, mode });
  const other = sim.state.teams.length > 1 ? 1 : 0;
  const me = addAt(sim, WEST.x, WEST.y, { team: 0, name: "me" });
  const owner = addAt(sim, EAST.x, EAST.y, { team: other, name: "owner", aim: 0 });
  const ally = addAt(sim, 50.5, 30.5, { team: other, name: "ally" });
  arm(sim, owner, "carbine");
  const served = serve(sim, [me.id, owner.id, ally.id, -1]);
  served.step();
  return { sim, served, me, owner, ally };
}

const decoyAt = (sim: Sim, owner: Soldier, x: number, y: number, def: DecoyDef = SCRIPT): DecoyEntity => startDecoy(sim, { x, y, z: 0, owner: owner.id, team: owner.team, item: STONE, def });
const types = (f: ClientFrame): string[] => f.events.map((e) => e.type);
const bare = <T extends { tick: number; seq: number }>(e: T): Omit<T, "tick" | "seq"> => {
  const { tick: _tick, seq: _seq, ...rest } = e;
  return rest;
};

/** Every `sound` player `id` is sent over `ticks` steps. */
function soundsOver(served: ReturnType<typeof serve>, id: number, ticks: number): (SimEventMap["sound"] & { tick: number; seq: number })[] {
  const out: (SimEventMap["sound"] & { tick: number; seq: number })[] = [];
  for (let i = 0; i < ticks; i++) {
    served.step();
    out.push(...got(served.frame(id), "sound"));
  }
  return out;
}

describe("a false sound and a real one are one record on the wire", () => {
  test("a decoy's shot and a soldier's, both out of sight: field for field the same, and nobody's", () => {
    const { sim, served, me, owner } = scene();
    // The decoy's, where the enemy stands; then the enemy's own, from the same muzzle.
    const d = decoyAt(sim, owner, EAST.x, EAST.y);
    const heard = soundsOver(served, me.id, 6);
    const fake = heard.find((e) => e.of === "shot")!;
    expect(fake).toBeDefined();
    sim.emit("shot", { soldierId: owner.id, weapon: "carbine", x: fake.x, y: fake.y, z: fake.z, angle: fake.angle!, burst: 0, mag: 29, ...(fake.mode !== undefined ? { mode: fake.mode } : {}) });
    served.step();
    const real = got(served.frame(me.id), "sound").find((e) => e.of === "shot")!;
    expect(bare(real)).toEqual(bare(fake));
    expect(Object.keys(real)).toEqual(Object.keys(fake));
    expect(fake.by).toBe(-1);
    // Nothing else of either reaches me: no `decoy`, no `shot`.
    expect(types(served.frame(me.id)).filter((t) => t === "decoy" || t === "shot")).toEqual([]);
    void d;
  });

  test("its reload's stages and its steps come as a soldier's would: by the same reach, with the same fields", () => {
    const { sim, served, me, owner } = scene();
    decoyAt(sim, owner, EAST.x, EAST.y, { life: 30, delay: 0, range: 3, script: [{ kind: "steps", time: 0.6 }, { kind: "reload" }, { kind: "rest", time: 60 }] });
    const heard = soundsOver(served, me.id, 64 * 4);
    const step = heard.find((e) => e.of === "step")!;
    const reload = heard.find((e) => e.of === "reload")!;
    expect(Object.keys(bare(step)).sort()).toEqual(["by", "foot", "of", "speed", "surface", "x", "y", "z"]);
    expect(Object.keys(bare(reload)).sort()).toEqual(["by", "item", "of", "stage", "x", "y", "z"]);
    expect(heard.every((e) => e.by === -1)).toBe(true);
    // The sound record's fields come in one order, whoever made it.
    for (const e of heard) expect(Object.keys(e).slice(0, 5)).toEqual(["of", "x", "y", "z", "by"]);
    // A soldier's own, out of sight: the same shapes.
    sim.emit("step", { soldierId: owner.id, x: step.x, y: step.y, foot: step.foot!, surface: step.surface!, speed: step.speed!, loud: true });
    sim.emit("reload", { soldierId: owner.id, weapon: "carbine", stage: reload.stage as SimEventMap["reload"]["stage"] });
    served.step();
    const real = got(served.frame(me.id), "sound");
    expect(bare(real[0]!)).toEqual(bare(step));
    // (A reload is heard from its maker — about there: a metre's grid.)
    expect(bare(real[1]!)).toEqual({ ...bare(reload), x: Math.round(owner.x), y: Math.round(owner.y) });
  });

  test("where the phantom stands in plain sight, it is still only a sound: there is nobody to see", () => {
    const { sim, served, me, owner } = scene();
    // Beside me, my side of the wall.
    decoyAt(sim, owner, WEST.x + 3, WEST.y);
    const heard = soundsOver(served, me.id, 6);
    expect(heard.filter((e) => e.of === "shot")).toHaveLength(1);
    expect(heard[0]!.by).toBe(-1);
  });

  test("its owner in my plain sight changes nothing: the sound is nobody's — a real one's is its maker's only if I know that body", () => {
    const { sim, served, me, owner } = scene();
    Object.assign(owner, { x: WEST.x + 3, y: WEST.y - 1 });
    served.step();
    expect(served.frame(me.id).state.soldiers.map((s) => s.id)).toContain(owner.id);
    decoyAt(sim, owner, EAST.x, EAST.y);
    const heard = soundsOver(served, me.id, 6);
    expect(heard.filter((e) => e.of === "shot").map((e) => e.by)).toEqual([-1]);
  });

  test("out of earshot it is nothing at all", () => {
    const { sim, served, me, owner } = scene();
    // A reload carries 16 m: the decoy 30 m off works one, unheard.
    Object.assign(me, { x: 3.5, y: 30.5 });
    decoyAt(sim, owner, 33.5, 30.5, { life: 30, delay: 0, range: 0, script: [{ kind: "reload" }, { kind: "rest", time: 60 }] });
    Object.assign(owner, { x: 60.5, y: 2.5 });
    expect(soundsOver(served, me.id, 64 * 3)).toEqual([]);
  });
});

describe("whose it is, is its owner's side's to know", () => {
  test("the owner and its friends get `decoy` and each sound whole, put down to the owner; the other side gets neither word", () => {
    const { sim, served, me, owner, ally } = scene();
    const d = decoyAt(sim, owner, EAST.x, EAST.y);
    served.step();
    for (const id of [owner.id, ally.id]) {
      const f = served.frame(id);
      expect(got(f, "decoy").map((e) => e.what)).toEqual(["start", "sound"]);
      expect(got(f, "sound")).toMatchObject([{ of: "shot", by: owner.id }]);
      // (The word that it is its own comes just before the sound itself, as the sim said them.)
      expect(types(f).filter((t) => t === "decoy" || t === "sound")).toEqual(["decoy", "decoy", "sound"]);
    }
    expect(got(served.frame(me.id), "decoy")).toEqual([]);
    // A spectator is nobody's rival: all of it.
    expect(got(served.frame(-1), "decoy")).toHaveLength(2);
    expect(got(served.frame(-1), "sound")).toMatchObject([{ by: owner.id }]);
    void d;
  });

  test("in a free-for-all it is its owner's alone", () => {
    const { sim, served, me, owner, ally } = scene("dm");
    decoyAt(sim, owner, EAST.x, EAST.y);
    served.step();
    expect(got(served.frame(owner.id), "decoy")).toHaveLength(2);
    expect(got(served.frame(owner.id), "sound")).toMatchObject([{ by: owner.id }]);
    for (const id of [me.id, ally.id]) expect(got(served.frame(id), "decoy")).toEqual([]);
    expect(got(served.frame(me.id), "sound")).toMatchObject([{ by: -1 }]);
  });

  test("what it plays is nobody's but the server's: the stone lying there is all any client holds of it", () => {
    const { sim, served, me, owner } = scene();
    // In my sight, and its owner's own.
    const d = decoyAt(sim, owner, WEST.x + 2, WEST.y, voice());
    served.run(40);
    expect(d.script.length).toBeGreaterThan(3);
    for (const id of [me.id, owner.id]) {
      const rec = served.frame(id).state.entities.find((e) => e.id === d.id) as DecoyEntity | undefined;
      expect(rec).toBeDefined();
      expect(rec).toMatchObject({ kind: DECOY_KIND.id, x: d.x, y: d.y, item: STONE });
      for (const key of Object.keys(d)) if (entityFieldGroup(DECOY_KIND.id, key) === "server") expect({ id, key, sent: key in rec! }).toEqual({ id, key, sent: false });
    }
    // Out of my sight it is not in my state at all (its owner's side holds it wherever it lies).
    const far = decoyAt(sim, owner, EAST.x + 4, EAST.y, voice());
    served.step();
    expect(served.frame(me.id).state.entities.some((e) => e.id === far.id)).toBe(false);
    expect(served.frame(owner.id).state.entities.some((e) => e.id === far.id)).toBe(true);
  });
});
