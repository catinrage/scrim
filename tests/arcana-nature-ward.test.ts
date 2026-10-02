/**
 * The Mirror Ward as seen and heard (client/looks/arcana/nature.ts, client/systems/arcana/mirror-fx.ts,
 * audio/synth-reflect.ts): its look names what it needs — a model on a riot shield's lines, an icon, a mirror's look
 * and sound —; what it throws back shows when it gets there — the glint, the sparks down the way it leaves, the
 * tracer's next leg bent off the plate —; a mirror worn through bursts; and each is heard.
 */
import { describe, expect, test } from "bun:test";
import type { CueWorld } from "../src/audio/cues";
import { cuesFor, type Cue } from "../src/audio/cues";
import { ICONS, lookOf } from "../src/client/looks";
import { SHIELD_PLATE } from "../src/client/looks/melee/shield-model";
import { itemModelRow } from "../src/client/looks/model-items";
import { MODELS } from "../src/client/looks/models";
import { GLOW_KIND, LIT_KIND } from "../src/client/particles";
import { BIG, SHARDS } from "../src/client/systems/arcana/mirror-fx";
import { TRACER_SPEED } from "../src/client/tracer";
import { BUTTON } from "../src/sim/command";
import { MIRROR_WARD } from "../src/sim/content/arcana/nature";
import type { SimEvent, SimEventMap } from "../src/sim/events";
import { shieldOf } from "../src/sim/melee/shield-plate";
import { TICK_DT } from "../src/sim/types";
import { cues, drawn, near, setup, soundsRight, world } from "./arcana-nature-fixtures";
import { arm, cmd } from "./sim-fixtures";

const WARD = MIRROR_WARD.id;
const L = () => lookOf(WARD)!.nature!.mirror!;

/** A `reflect` off the enemy's ward at (x, y): a round of soldier `attackerId`'s that came along +x and left along `out`. */
const reflect = (soldierId: number, attackerId: number, x: number, y: number, patch: Partial<SimEventMap["reflect"]> = {}): SimEventMap["reflect"] => ({
  soldierId,
  attackerId,
  item: WARD,
  source: "carbine",
  what: "round",
  x,
  y,
  z: 1.2,
  nx: -1,
  ny: 0,
  angle: 0,
  out: Math.PI,
  bounce: 1,
  damage: 15,
  hpLeft: 385,
  broke: false,
  ...patch,
});

/** The local player with a carbine at (2.5, 4.5) facing east; the enemy 9 m east of it, the ward up, turned `turn` off facing it. */
function facing(turn: number, fog = false) {
  const s = setup(fog);
  const sim = s.h.ctx.sim;
  s.me.x = 2.5;
  s.me.y = 4.5;
  arm(sim, s.me, "carbine");
  s.me.drawTimer = 0;
  s.them.x = 11.5;
  s.them.y = 4.5;
  s.them.isBot = false;
  arm(sim, s.them, "p2000");
  sim.give(s.them.id, WARD);
  s.them.drawTimer = 0;
  shieldOf(s.them)!.mode = 0;
  s.them.aim = Math.PI - turn;
  const log: SimEvent[] = [];
  sim.events.onAny((type, payload) => log.push({ type, ...payload } as SimEvent));
  /** One tick of the sim, the effects and the batch's systems: the local player firing along +x or not, the enemy holding its ward. */
  const step = (fire: boolean): void => {
    s.h.step(
      new Map([
        [s.me.id, cmd({ aimAngle: 0, aimDist: 9, buttons: fire ? BUTTON.Fire : 0 })],
        [s.them.id, cmd({ aimAngle: Math.PI - turn })],
      ]),
    );
    for (const sys of s.systems) sys.update?.(s.h.ctx, s.h.frame(TICK_DT));
  };
  const of = <K extends SimEvent["type"]>(type: K): Extract<SimEvent, { type: K }>[] => log.filter((e): e is Extract<SimEvent, { type: K }> => e.type === type);
  return { ...s, step, of };
}

describe("the Mirror Ward's look", () => {
  test("a model on a riot shield's lines, an icon, carried and swung as a shield, a mirror's look and sound", () => {
    const look = lookOf(WARD)!;
    expect(look).toMatchObject({
      model: "mirror-ward",
      hold: "blade",
      fire: "shield",
      swing: "bash",
      toggle: "shield",
      icon: "mirror-ward",
      shield: { marks: ["shield-splat", "shield-crack"] },
      nature: { mirror: { sound: "ward" } },
      sound: { block: "shield", swing: "bash" },
    });
    expect(look.modes!.map((m) => m.mode)).toEqual(MIRROR_WARD.modes!.map((m) => m.id));
    expect(itemModelRow(WARD)).toBeGreaterThan(0);
    expect(ICONS.get("mirror-ward").path.length).toBeGreaterThan(40);
    const model = MODELS.get("mirror-ward");
    expect(model.parts.length).toBeLessThanOrEqual(32);
    // Its glass is where the shields system lays a blade's marks: a riot shield's face, as tall, as wide.
    const glass = model.parts.filter((p) => p.mat === "mirror" && p.shape === "box");
    expect(glass).toHaveLength(3);
    expect(glass[0]).toMatchObject({ at: { x: SHIELD_PLATE.x, y: 0, z: SHIELD_PLATE.z }, w0: SHIELD_PLATE.centre, h0: SHIELD_PLATE.half });
    expect(glass[0]!.len).toBeCloseTo(SHIELD_PLATE.t, 9);
    expect(glass[1]!.w0).toBe(SHIELD_PLATE.side);
    expect(glass[1]!.turn!.yaw).toBeCloseTo(SHIELD_PLATE.bend, 9);
    expect(glass[2]!.turn!.yaw).toBeCloseTo(-SHIELD_PLATE.bend, 9);
    // On the floor it lies with its mirror up.
    expect(model.rest).toMatchObject({ pitch: Math.PI / 2 });
    // Cold light, not a riot shield's sparks: bluer than it is red.
    expect(L().color[2]).toBeGreaterThan(L().color[0] * 2);
  });

  test("a round thrown back: nothing at the plate until its tracer gets there; then the glint, its white heart, the ring, a blink of light", () => {
    const s = facing(0.5);
    s.step(true);
    const [e] = s.of("reflect");
    expect(e).toMatchObject({ soldierId: s.them.id, attackerId: s.me.id, what: "round" });
    const [shot] = s.of("shot");
    const flight = Math.hypot(e!.x - shot!.x, e!.y - shot!.y) / TRACER_SPEED;
    // (More than a tick away, less than two.)
    expect(flight).toBeGreaterThan(TICK_DT);
    expect(flight).toBeLessThan(2 * TICK_DT);
    const glint = () => drawn(s.build().lit, LIT_KIND.Flare).find((p) => near(p, e!.x, e!.y, 0.2));
    expect(glint()).toBeUndefined();
    expect(s.build().lights.some((l) => l.radius === L().reach)).toBe(false);
    s.step(false);
    const view = s.build();
    const star = drawn(view.lit, LIT_KIND.Flare).find((p) => near(p, e!.x, e!.y, 0.2))!;
    // The mirror's own light; out of the glass on the side the round left by.
    expect(star.color[2] / star.color[0]).toBeCloseTo(L().color[2] / L().color[0], 3);
    expect((star.x - e!.x) * e!.nx + (star.y - e!.y) * e!.ny).toBeGreaterThan(0);
    const heart = drawn(view.lit, LIT_KIND.Core).find((p) => near(p, e!.x, e!.y, 0.2))!;
    expect(heart.size).toBeLessThan(star.size);
    expect(Math.min(...heart.color)).toBeGreaterThan(2);
    expect(drawn(view.glow, GLOW_KIND.Ring).some((p) => near(p, e!.x, e!.y, 0.2))).toBe(true);
    expect(drawn(view.glow, GLOW_KIND.Star).some((p) => near(p, e!.x, e!.y, 0.2))).toBe(true);
    const light = view.lights.find((l) => l.radius === L().reach)!;
    expect(near(light, e!.x, e!.y, 0.3)).toBe(true);
    expect(light.color[2]).toBeGreaterThan(light.color[0]);
    // And it is over in a moment.
    for (let i = 0; i < Math.ceil((L().time * 2.5) / TICK_DT); i++) s.step(false);
    expect(glint()).toBeUndefined();
    expect(s.build().lights.some((l) => l.radius === L().reach)).toBe(false);
  });

  test("sparks down the way it leaves; and the tracer bends there: its next leg flies on from the plate along that way", () => {
    const s = facing(0.5);
    s.step(true);
    const [e] = s.of("reflect");
    const out = { x: Math.cos(e!.out), y: Math.sin(e!.out) };
    // The first leg's tracer is on its way; the second waits for it.
    const legs = s.of("bullet");
    expect(legs).toHaveLength(2);
    expect(legs[1]).toMatchObject({ off: s.them.id });
    const flying = () => drawn(s.build().lit, LIT_KIND.Tracer);
    expect(flying()).toHaveLength(1);
    s.step(false);
    // Thrown back: a second streak, out of the plate, heading the way the round left (the first is on its last metres).
    const second = flying().filter((p) => Math.hypot(p.x - e!.x, p.y - e!.y) > 0.5 && (p.x - e!.x) * out.x + (p.y - e!.y) * out.y > 0);
    expect(second).toHaveLength(1);
    const along = (second[0]!.x - e!.x) * out.x + (second[0]!.y - e!.y) * out.y;
    const across = Math.abs((second[0]!.x - e!.x) * out.y - (second[0]!.y - e!.y) * out.x);
    expect(along).toBeGreaterThan(1);
    expect(across).toBeLessThan(0.05);
    // The sparks: a round's handful, every one of them on the side it left by.
    const sparks = drawn(s.build().glow, GLOW_KIND.Spark).filter((p) => near(p, e!.x, e!.y, 1));
    expect(sparks.length).toBeGreaterThanOrEqual(L().sparks);
    s.step(false);
    for (const p of drawn(s.build().glow, GLOW_KIND.Spark).filter((q) => near(q, e!.x, e!.y, 1))) expect((p.x - e!.x) * out.x + (p.y - e!.y) * out.y).toBeGreaterThan(0);
  });

  test("a rocket turned: at once, larger, with a ripple in the air; a shell's pellet smaller", () => {
    const s = setup();
    s.run(2 / 64);
    s.h.emit("reflect", reflect(s.them.id, s.me.id, 11.05, 4.5, { what: "projectile", source: "rpg7" }));
    const view = s.build();
    const star = drawn(view.lit, LIT_KIND.Flare).find((p) => near(p, 11.05, 4.5, 0.2))!;
    expect(star.size).toBeCloseTo(L().size * BIG, 6);
    expect(view.shocks.some((k) => near(k, 11.05, 4.5, 0.1))).toBe(true);
    expect(view.lights.some((l) => near(l, 11.05, 4.5, 0.4) && l.radius === L().reach * 1.5)).toBe(true);
    expect(drawn(view.glow, GLOW_KIND.Spark).length).toBeGreaterThan(L().sparks * 2);
    // A pellet's (no shot of its shooter's is known: there at once).
    const p = setup();
    p.run(2 / 64);
    p.h.emit("reflect", reflect(p.them.id, p.me.id, 11.05, 4.5, { source: "nova" }));
    const small = drawn(p.build().lit, LIT_KIND.Flare).find((q) => near(q, 11.05, 4.5, 0.2))!;
    expect(small.size).toBeLessThan(L().size);
    expect(p.build().shocks).toEqual([]);
  });

  test("a mirror worn through bursts as it throws its last one back: its shards, in its own silver", () => {
    const s = setup();
    s.run(2 / 64);
    s.h.emit("reflect", reflect(s.them.id, s.me.id, 11.05, 4.5, { what: "projectile", source: "rpg7", hpLeft: 0, broke: true }));
    const shards = drawn(s.build().lit, LIT_KIND.Slab);
    expect(shards).toHaveLength(SHARDS);
    const silver = lookOf(WARD)!.shield!.shards;
    for (const p of shards) expect(p.color[2] / p.color[0]).toBeCloseTo(silver[2] / silver[0], 3);
    // One that only threw it back sheds none.
    const whole = setup();
    whole.run(2 / 64);
    whole.h.emit("reflect", reflect(whole.them.id, whole.me.id, 11.05, 4.5, { what: "projectile", source: "rpg7" }));
    expect(drawn(whole.build().lit, LIT_KIND.Slab)).toEqual([]);
  });

  test("an enemy's ward out of sight shows nothing; a plate without a mirror's look throws things back unseen", () => {
    const s = setup(true);
    // Behind the wall (x 20), east of it; what it threw back was no friend's of the local player either.
    s.them.x = 24.5;
    s.them.y = 4.5;
    s.run(0.1);
    s.h.emit("reflect", reflect(s.them.id, 99, 24.05, 4.5, { what: "projectile", source: "rpg7", broke: true }));
    const hidden = s.build();
    expect(hidden.lit.count).toBe(0);
    expect(hidden.glow.count).toBe(0);
    expect(hidden.lights).toEqual([]);
    // The local player's own ward, there, is drawn whatever it sees.
    s.h.emit("reflect", reflect(s.me.id, s.them.id, 24.05, 4.5, { what: "projectile", source: "rpg7" }));
    expect(drawn(s.build().lit, LIT_KIND.Flare).some((p) => near(p, 24.05, 4.5, 0.2))).toBe(true);
    const plain = setup();
    plain.run(2 / 64);
    plain.h.emit("reflect", reflect(plain.them.id, plain.me.id, 11.05, 4.5, { item: "riot-shield", what: "projectile" }));
    expect(plain.build().lit.count).toBe(0);
  });
});

describe("the Mirror Ward's sounds", () => {
  test("heard at the plate when what it threw back gets there: a round, a shell's pellets, a rocket; its breaking after", () => {
    const round = cues({ type: "reflect", ...reflect(2, 1, 9, 5) });
    expect(round.map((c) => [c.name, c.variant])).toEqual([["reflect", "ward-round"]]);
    expect(round[0]).toMatchObject({ x: 9, y: 5, z: 1.2, weapon: WARD, local: true, delay: 0 });
    expect(cues({ type: "reflect", ...reflect(2, 3, 9, 5, { source: "nova" }) })[0]).toMatchObject({ variant: "ward-pellet", local: false });
    const rocket = cues({ type: "reflect", ...reflect(2, 3, 9, 5, { what: "projectile", source: "rpg7", broke: true }) });
    expect(rocket.map((c) => c.variant)).toEqual(["ward-rocket", "ward-break"]);
    expect(rocket[1]!.delay).toBeGreaterThan(rocket[0]!.delay);
    // A round waits for its tracer: from its shooter's muzzle — or, on a later leg, the way it flew.
    const out: Cue[] = [];
    const muzzled: CueWorld = { ...world, muzzleOf: () => ({ x: 3, y: 5 }) };
    cuesFor({ type: "reflect", ...reflect(2, 3, 9, 5) }, muzzled, out);
    expect(out[0]!.delay).toBeCloseTo(6 / TRACER_SPEED, 9);
    const later: Cue[] = [];
    cuesFor({ type: "reflect", ...reflect(2, 3, 9, 5, { bounce: 2 }) }, { ...muzzled, legOf: () => ({ x: 9, y: 1, after: 8 }) }, later);
    expect(later[0]!.delay).toBeCloseTo((8 + 4) / TRACER_SPEED, 9);
    // What flies is there already.
    const flown: Cue[] = [];
    cuesFor({ type: "reflect", ...reflect(2, 3, 9, 5, { what: "projectile", source: "rpg7" }) }, muzzled, flown);
    expect(flown[0]!.delay).toBe(0);
    // A plate without a mirror's look throws things back in silence.
    expect(cues({ type: "reflect", ...reflect(2, 3, 9, 5, { item: "riot-shield" }) })).toEqual([]);
  });

  test("each is synthesized: finite, audible, over within its cue's time", () => {
    soundsRight("reflect", ["ward-round", "ward-pellet", "ward-rocket", "ward-break"]);
  });
});
