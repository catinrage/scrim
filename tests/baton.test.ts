/**
 * The baton (the owner: "add a baton item"; content/melee.ts BATON, its look client/looks/melee/baton.ts): a police
 * officer's extendable baton — fast blunt blows, each a little under the knife's slash but quicker, and a heavy one
 * brought down overhead after a short wind-up that dazes; no bleeding. Bots fight with it as with any blade.
 */
import { describe, expect, test } from "bun:test";
import { cuesOf, makeCue, type Cue, type CueName, type CueWorld } from "../src/audio/cues";
import { playCue } from "../src/audio/recipes";
import { emptyPlacement } from "../src/audio/spatial";
import { fireStyleOf, iconOf, lookOf } from "../src/client/looks";
import { MODELS } from "../src/client/looks/models";
import { swingPose, windupPose } from "../src/client/rig/swings";
import { BUTTON } from "../src/sim/command";
import { ITEMS } from "../src/sim/content";
import { statusAmount } from "../src/sim/damage/status";
import { held } from "../src/sim/items/inventory";
import type { MeleeAction } from "../src/sim/items/types";
import { TICK_DT } from "../src/sim/types";
import { familyOf } from "../src/ui/give-picker";
import { envelopePeak, fakeCore } from "./audio-fake";
import { addAt, arm, cmd, hold, of, rangeSim, runTicks } from "./sim-fixtures";

const BATON = ITEMS.get("baton");
const BLOW = BATON.fire as MeleeAction;
const HEAVY = BATON.alt as MeleeAction;
const KNIFE = ITEMS.get("knife");
const SLASH = KNIFE.fire as MeleeAction;
const STAB = KNIFE.alt as MeleeAction;

/** A soldier at (10.5, 4.5) aiming east with `item` in hand, drawn, and enemies at these offsets (sturdy: 400 hp). */
function duel(item: string, ...offsets: (readonly [number, number])[]) {
  const sim = rangeSim();
  const s = addAt(sim, 10.5, 4.5);
  arm(sim, s, item);
  s.drawTimer = 0;
  const foes = offsets.map(([dx, dy]) => {
    const f = addAt(sim, 10.5 + dx, 4.5 + dy, { team: 1, aim: Math.PI });
    f.hp = 400;
    return f;
  });
  return { sim, s, foes };
}

const press = (id: number, buttons: number) => (i: number) => new Map([[id, cmd({ buttons: i === 0 ? buttons : 0 })]]);

describe("the baton", () => {
  test("a melee weapon on key 3, blunt, with the Give panel's melee", () => {
    expect([BATON.name, BATON.category, BATON.tags.includes("blade")]).toEqual(["Baton", "melee", false]);
    expect([BLOW.damageType, HEAVY.damageType]).toEqual(["melee", "melee"]);
    expect(familyOf(BATON)).toBe("Melee");
  });

  test("each blow a little under the knife's slash, but quicker: more a second", () => {
    expect(BLOW.damage).toBeLessThan(SLASH.damage);
    expect(BLOW.damage).toBeGreaterThan(SLASH.damage * 0.75);
    expect(BLOW.trigger.rpm).toBeGreaterThan(SLASH.trigger.rpm);
    expect(BLOW.damage * BLOW.trigger.rpm).toBeGreaterThan(SLASH.damage * SLASH.trigger.rpm);
    const b = duel("baton", [1, 0]);
    const log = runTicks(b.sim, 1, press(b.s.id, BUTTON.Fire));
    expect(of(log, "hit")).toEqual([expect.objectContaining({ targetId: b.foes[0]!.id, source: "baton", damage: BLOW.damage, damageType: "melee" })]);
    // Held two seconds: 190 a minute, against the knife's 150.
    const far = duel("baton", [6, 0]);
    const knife = duel("knife", [6, 0]);
    const blows = of(hold(far.sim, far.s.id, cmd({ buttons: BUTTON.Fire }), 2), "melee").length;
    const slashes = of(hold(knife.sim, knife.s.id, cmd({ buttons: BUTTON.Fire }), 2), "melee").length;
    expect(blows).toBe(Math.ceil((2 * BLOW.trigger.rpm) / 60));
    expect(blows).toBeGreaterThan(slashes);
  });

  test("its blows never bleed", () => {
    const b = duel("baton", [1, 0]);
    hold(b.sim, b.s.id, cmd({ buttons: BUTTON.Fire }), 1);
    expect(b.foes[0]!.hp).toBeLessThan(400 - 3 * BLOW.damage);
    expect(statusAmount(b.foes[0]!, "bleeding")).toBe(0);
  });

  test("Alt: up over the head for a short wind-up, then down — harder, straight ahead, and a brief daze", () => {
    const b = duel("baton", [1, 0]);
    const foe = b.foes[0]!;
    const up = Math.ceil(HEAVY.windup! / TICK_DT);
    const log = runTicks(b.sim, up + 2, press(b.s.id, BUTTON.Alt));
    expect(of(log, "busy")[0]).toMatchObject({ soldierId: b.s.id, what: "melee", item: "baton", state: "start" });
    const blow = of(log, "melee")[0]!;
    expect(blow).toMatchObject({ heavy: true, item: "baton" });
    expect(blow.at - of(log, "busy")[0]!.at).toBe(up);
    expect(of(log, "hit")[0]).toMatchObject({ targetId: foe.id, damage: HEAVY.damage, damageType: "melee" });
    expect([HEAVY.damage > BLOW.damage, HEAVY.damage < STAB.damage, HEAVY.windup! < 0.25]).toEqual([true, true, true]);
    expect(statusAmount(foe, "dazed")).toBeCloseTo(HEAVY.daze!, 6);
    expect(statusAmount(foe, "bleeding")).toBe(0);
    // Brief: gone within a second and a half.
    hold(b.sim, b.s.id, cmd(), 1.5);
    expect(statusAmount(foe, "dazed")).toBe(0);
    // The quick blow does not daze.
    const q = duel("baton", [1, 0]);
    runTicks(q.sim, 1, press(q.s.id, BUTTON.Fire));
    expect(statusAmount(q.foes[0]!, "dazed")).toBe(0);
    // Narrower than the quick blow: a foe 35° off the aim is missed by the heavy one, struck by the quick one.
    const off = [Math.cos(0.6), Math.sin(0.6)] as const;
    const wide = duel("baton", off);
    expect(of(runTicks(wide.sim, up + 2, press(wide.s.id, BUTTON.Alt)), "hit")).toHaveLength(0);
    const quick = duel("baton", off);
    expect(of(runTicks(quick.sim, 1, press(quick.s.id, BUTTON.Fire)), "hit")).toHaveLength(1);
  });

  test("it reaches 1.2 m past a body's edge, one body a blow", () => {
    const edge = BLOW.reach + 0.3;
    const near = duel("baton", [edge - 0.02, 0], [1, 0.3]);
    expect(of(runTicks(near.sim, 1, press(near.s.id, BUTTON.Fire)), "hit")).toHaveLength(1);
    const out = duel("baton", [edge + 0.05, 0]);
    expect(of(runTicks(out.sim, 1, press(out.s.id, BUTTON.Fire)), "hit")).toHaveLength(0);
  });

  test("a bot with nothing else closes in and fights with it", () => {
    const sim = rangeSim({ rules: { godMode: true } });
    const bot = addAt(sim, 10.5, 4.5, { team: 1, isBot: true, aim: 0, primary: null });
    sim.give(bot.id, "baton");
    bot.items = bot.items.filter((it) => it.def === "baton" || ITEMS.get(it.def).category !== "secondary");
    const foe = addAt(sim, 14.5, 4.5, { aim: Math.PI });
    const log = runTicks(sim, 64 * 4, () => new Map([[foe.id, cmd({ aimAngle: Math.PI })]]));
    expect(held(bot)?.def).toBe("baton");
    expect(of(log, "hit").filter((h) => h.attackerId === bot.id && h.source === "baton").length).toBeGreaterThan(2);
  });
});

describe("the baton as seen", () => {
  test("its look: an extendable baton in the hand as a knife is held, swung as a baton, a club's blows, its icon", () => {
    const look = lookOf("baton")!;
    expect(look).toMatchObject({ model: "baton", hold: "blade", fire: "club", swing: "baton", icon: "baton" });
    expect(fireStyleOf("baton")?.strike).toBe("blunt");
    expect(iconOf("baton")).toBe("baton");
    const model = MODELS.get("baton");
    // Grip, collars, three shafts stepping down, the tip: about 58 cm open, tubes and a knob. Its tubes are flat (round
    // by their normals), so raised overhead it is drawn foreshortened, not end on as a row of discs.
    expect(model.parts.length).toBeGreaterThanOrEqual(8);
    expect(model.anchors!.muzzle - model.anchors!.butt).toBeGreaterThan(0.5);
    expect(model.parts.every((p) => p.shape === "ball" || (p.shape === "tube" && p.h0 === 0))).toBe(true);
  });

  test("its swing: a quick strike inside one blow's time, the heavy one falling from overhead after its wind-up", () => {
    const interval = 60 / BLOW.trigger.rpm;
    expect(swingPose("baton", false, 0.05)).not.toEqual(swingPose("knife", false, 0.05));
    // Over before the next blow comes.
    expect(swingPose("baton", false, interval * 0.8)).not.toBeNull();
    expect(swingPose("baton", false, interval + 0.01)).toBeNull();
    // The wind-up ends with the arm up over the head, where the heavy blow starts.
    const up = windupPose("baton", 1);
    const start = swingPose("baton", true, 0)!;
    expect([up.right!.b, up.right!.k]).toEqual([start.right!.a, 1]);
    expect(start.right!.k).toBe(0);
    expect(swingPose("baton", true, 0.6)).toBeNull();
  });
});

describe("the baton as heard", () => {
  /** The cues of event `type` heard by a listener at (5, 5). */
  const world: CueWorld = { localId: 1, floorSurface: () => "stone", soldierAt: () => ({ x: 5, y: 5 }), dummyAt: () => null, random: () => 0 };
  const hitCue = (armoured: boolean, source = "baton"): Cue | undefined => {
    const out: Cue[] = [];
    cuesOf("hit", { targetId: 2, targetKind: "soldier", attackerId: 1, source, damage: 11, armourDamage: 0, hpLeft: 89, x: 6, y: 5, z: 1.15, angle: 0, headshot: false, damageType: "melee", ...(armoured ? { armoured: true } : {}) }, world, out);
    return out.find((c) => c.name === "bodyHit");
  };

  test("a blow on plates that take it clacks; on a body, a thud; a round on plates is a round's", () => {
    expect(hitCue(true)?.variant).toBe("armour");
    expect(hitCue(false)?.variant).toBe("");
    expect(hitCue(true, "carbine")?.variant).toBe("");
  });

  test("the sim says when a piece of body armour took a blow: riot gear does, kevlar alone and bare do not", () => {
    for (const [wears, armoured] of [["riot-gear", true], [null, false]] as const) {
      const b = duel("baton", [1, 0]);
      const foe = b.foes[0]!;
      if (wears) b.sim.give(foe.id, wears);
      else foe.armour = 100;
      const hit = of(runTicks(b.sim, 1, press(b.s.id, BUTTON.Fire)), "hit")[0]!;
      expect({ wears, armoured: hit.armoured === true }).toEqual({ wears, armoured });
    }
  });

  /** Play cue `name` (`fields`) on a fresh fake engine: what started, and its loudest envelope. */
  function play(name: CueName, fields: Partial<Cue>): { count: number; loudest: number; top: number } {
    const { core, ctx } = fakeCore();
    const mark = ctx.nodes.length;
    expect(playCue(core, makeCue(name, 0, 0, { weapon: "baton", ...fields }), emptyPlacement(), null, 1)).not.toBeNull();
    const sources = ctx.sources(mark);
    const freqs = ctx.nodes.slice(mark).flatMap((n) => (n.kind === "biquad" || n.kind === "oscillator" ? [n.param("frequency").peak] : []));
    return { count: sources.length, loudest: Math.max(...sources.map(envelopePeak)), top: Math.max(...freqs) };
  }

  test("its flick, its whips, its thud, its clack, and its knock on walls each sound, and none too loud", () => {
    const sounds: [CueName, Partial<Cue>][] = [
      ["draw", {}],
      ["melee", { variant: "slash" }],
      ["melee", { variant: "stab" }],
      ["bodyHit", { amount: 38 }],
      ["bodyHit", { amount: 11, variant: "armour" }],
      ["impact", { surface: "stone", variant: "wall" }],
      ["impact", { surface: "metal", variant: "wall" }],
      ["impact", { surface: "wood", variant: "wall" }],
      ["impact", { surface: "sand", variant: "wall" }],
    ];
    for (const [name, fields] of sounds) {
      const p = play(name, fields);
      expect({ name, fields, some: p.count >= 2, bounded: p.loudest > 0.05 && p.loudest <= 0.6 }).toEqual({ name, fields, some: true, bounded: true });
    }
    // The clack on plates rings higher than the thud on a body.
    expect(play("bodyHit", { amount: 11, variant: "armour" }).top).toBeGreaterThan(play("bodyHit", { amount: 38 }).top * 1.5);
  });
});
