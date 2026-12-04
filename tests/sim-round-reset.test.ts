/**
 * A round's reset (sim/round-reset.ts; docs/plan defect A5): what is `roundScoped` leaves the world — each kind by its
 * own way out —, what is not stays; a living soldier lets go of whatever it is in the middle of; and a new match of the
 * deathmatches begins on a clean yard (`nextMatch`).
 */
import { describe, expect, test } from "bun:test";
import { AREA, startArea } from "../src/sim/areas/area";
import { BUTTON } from "../src/sim/command";
import { applyDamage } from "../src/sim/damage/damage";
import { PICKUP, RACK } from "../src/sim/drops";
import { held } from "../src/sim/items/inventory";
import { PROJECTILE } from "../src/sim/projectiles/projectile";
import { clearRound, standDown } from "../src/sim/round-reset";
import { Sim } from "../src/sim/sim";
import { placeAtSpawn } from "../src/sim/soldiers";
import { SINCE_SHOT_CAP } from "../src/sim/state";
import { MATCH, type MatchState } from "../src/sim/teams/match";
import { TICK_DT } from "../src/sim/types";
import type { Entity } from "../src/sim/world/entity";
import { entityKinds } from "../src/sim/world/kinds";
import { blow } from "./damage-fixtures";
import { emplacement, emplacementSim, NEST, pressUse } from "./emplacement-fixtures";
import { addAt, arm, cmd, of, RANGE, rangeSim, runTicks, type Logged } from "./sim-fixtures";
import { withTestKind } from "./test-kinds";

interface Thing extends Entity {
  note: string;
}
const base = { layers: 0, extent: () => 0, interpolate: false } as const;
/** A round-scoped kind with no way out of its own, one with its own, and one that is the map's. */
const LEFT = withTestKind<Thing>({ ...base, id: "test-left", roundScoped: true });
const KEPT_SOME = withTestKind<Thing>({
  ...base,
  id: "test-own-way",
  roundScoped: true,
  clear: (ctx, e) => {
    if (e.note !== "stays") ctx.world.remove(e, "own-way");
  },
});
const FIXED = withTestKind<Thing>({ ...base, id: "test-fixed", roundScoped: false });

const thing = (sim: Sim, kind: typeof LEFT, note = ""): Thing => sim.world.spawn(kind, { x: 5, y: 3, z: 0, vx: 0, vy: 0, vz: 0, angle: 0, owner: -1, team: -1, note });
const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);

/** Run the clear as a mode would: a logged call, its events collected. */
function cleared(sim: Sim): Logged[] {
  const out: Logged[] = [];
  const off = sim.events.onAny((type, payload) => out.push({ type, ...payload, at: sim.state.tick } as Logged));
  clearRound(sim);
  off();
  return out;
}

describe("clearRound", () => {
  test("what is round-scoped goes — by its kind's own way out, or taken out —; what is not stays", () => {
    const sim = rangeSim();
    const a = thing(sim, LEFT);
    const b = thing(sim, KEPT_SOME, "goes");
    const c = thing(sim, KEPT_SOME, "stays");
    const d = thing(sim, FIXED);
    const log = cleared(sim);
    expect([sim.world.get(a.id), sim.world.get(b.id)]).toEqual([undefined, undefined]);
    expect([sim.world.get(c.id), sim.world.get(d.id)]).toEqual([c, d]);
    const ends = of(log, "entityEnd").map((e) => [e.entityId, e.reason]);
    expect(ends).toEqual([
      [a.id, "round"],
      [b.id, "own-way"],
    ]);
  });

  test("a gun lying loose goes, a rack's stays on its rack; smoke ends as smoke ends; a grenade in flight is gone without going off", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 3.5);
    const x = addAt(sim, 30.5, 3.5, { team: 1 });
    // A loose gun: s lets go of its own.
    runTicks(sim, 2, (i) => new Map([[s.id, cmd({ buttons: i === 0 ? BUTTON.Drop : 0 })]]));
    // Smoke, and an HE on its way.
    const cloud = startArea(sim, "smoke", { x: 20.5, y: 4.5, owner: s.id, team: s.team, item: "smoke", source: -1 });
    arm(sim, x, "he");
    runTicks(sim, ticks(0.6), (i) => new Map([[x.id, cmd({ aimAngle: Math.PI, aimDist: 12, buttons: i < ticks(0.4) ? BUTTON.Fire : 0 })]]));
    expect(sim.world.all(PROJECTILE).length).toBe(1);
    const rack = sim.world.all(RACK)[0]!;
    const loose = sim.world.all(PICKUP).filter((p) => p.rack < 0);
    expect([loose.length, sim.world.all(AREA).length, rack.pickup >= 0]).toEqual([1, 1, true]);
    const log = cleared(sim);
    expect(sim.world.all(PICKUP).map((p) => p.rack)).toEqual([rack.id]);
    expect([sim.world.all(AREA).length, sim.world.all(PROJECTILE).length, sim.world.get(rack.pickup)?.kind]).toEqual([0, 0, "pickup"]);
    expect(of(log, "areaEnd")).toEqual([expect.objectContaining({ areaId: cloud.id, reason: "removed" })]);
    expect(of(log, "smokeEnd").map((e) => e.smokeId)).toEqual([cloud.id]);
    expect(of(log, "explode")).toEqual([]);
    // Every kind the game has answers the question (a kind that forgot would not compile; this names them).
    expect(Object.values(entityKinds()).every((k) => typeof k.roundScoped === "boolean")).toBe(true);
  });
});

describe("standDown", () => {
  test("a soldier at a gun is out of its seat, its own gun back in hand; a reload and a pin pulled are let go", () => {
    const sim = emplacementSim();
    const s = addAt(sim, NEST.x - 0.6, NEST.y);
    pressUse(sim, s);
    const nest = emplacement(sim);
    expect([s.seat, nest.seats[0]]).toEqual([nest.id, s.id]);
    standDown(sim, s);
    expect([s.seat, s.seatIndex, nest.seats[0], held(s)?.def]).toEqual([-1, -1, -1, "carbine"]);
    // On its feet: a pin pulled goes back in, a reload under way stops.
    arm(sim, s, "he");
    runTicks(sim, ticks(0.3), () => new Map([[s.id, cmd({ buttons: BUTTON.Fire })]]));
    expect(s.grenadeHold).toBe(1);
    standDown(sim, s);
    expect(s.grenadeHold).toBe(0);
    const gun = arm(sim, s, "carbine");
    gun.mag = 3;
    runTicks(sim, 3, (i) => new Map([[s.id, cmd({ buttons: i === 0 ? BUTTON.Reload : 0 })]]));
    expect(s.reloadStage).not.toBe("idle");
    standDown(sim, s);
    expect([s.reloadStage, s.busy]).toEqual(["idle", null]);
  });

  test("standDown and placeAtSpawn clear shot/hit/notice/stealth/trail carryover", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 3.5);
    const dirty = () => {
      s.sinceShot = 0.05;
      s.fireCooldown = 0.4;
      s.drawTimer = 0.3;
      s.lastHit = { attackerId: 99, source: "carbine", angle: 0, damage: 25, tick: 12, headshot: false };
      s.noticedBy = [{ by: 4, notice: 0.7 }];
      s.veil = 0.8;
      s.stealth = 0.6;
      s.cloak = 3;
      s.trail = { from: 1, poses: [1, 2, 0, 0] };
    };
    dirty();
    standDown(sim, s);
    expect({
      sinceShot: s.sinceShot,
      fireCooldown: s.fireCooldown,
      drawTimer: s.drawTimer,
      lastHit: s.lastHit,
      noticedBy: s.noticedBy,
      veil: s.veil,
      stealth: s.stealth,
      cloak: s.cloak,
      trail: s.trail,
    }).toEqual({
      sinceShot: SINCE_SHOT_CAP,
      fireCooldown: 0,
      drawTimer: 0,
      lastHit: null,
      noticedBy: [],
      veil: 0,
      stealth: 0,
      cloak: 0,
      trail: undefined,
    });
    expect("trail" in s).toBe(false);

    dirty();
    placeAtSpawn(s, { x: 5.5, y: 3.5, angle: 0, team: 0 }, false);
    expect({
      sinceShot: s.sinceShot,
      fireCooldown: s.fireCooldown,
      drawTimer: s.drawTimer,
      lastHit: s.lastHit,
      noticedBy: s.noticedBy,
      veil: s.veil,
      stealth: s.stealth,
      cloak: s.cloak,
      trail: s.trail,
    }).toEqual({
      sinceShot: SINCE_SHOT_CAP,
      fireCooldown: 0,
      drawTimer: 0,
      lastHit: null,
      noticedBy: [],
      veil: 0,
      stealth: 0,
      cloak: 0,
      trail: undefined,
    });
    expect("trail" in s).toBe(false);
  });
});

describe("a new match begins on a clean yard (A5)", () => {
  test("Team Deathmatch's next match: the last one's smoke and loose guns are gone, the rack keeps its gun", () => {
    const sim = new Sim(RANGE, { mode: "tdm", rules: { infiniteAmmo: false }, modeOptions: { scoreLimit: 1, intermission: 1 } });
    const a = addAt(sim, 5.5, 3.5, { team: 0 });
    const x = addAt(sim, 20.5, 3.5, { team: 1 });
    startArea(sim, "smoke", { x: 12.5, y: 4.5, owner: a.id, team: a.team, item: "smoke", source: -1 });
    // The kill flings x's gun: it lies loose.
    applyDamage(sim, x.id, blow({ damage: 500, attackerId: a.id }));
    runTicks(sim, 1);
    const st = sim.state.mode.state as MatchState;
    expect([st.phase, sim.world.all(AREA).length, sim.world.all(PICKUP).filter((p) => p.rack < 0).length]).toEqual([MATCH.Over, 1, 1]);
    runTicks(sim, ticks(1) + 1);
    expect([st.phase, st.match]).toEqual([MATCH.Play, 2]);
    expect([sim.world.all(AREA).length, sim.world.all(PICKUP).filter((p) => p.rack < 0).length, sim.world.all(PICKUP).length]).toEqual([0, 0, 1]);
    expect([a.alive, x.alive, held(x)?.def]).toEqual([true, true, "carbine"]);
  });
});
