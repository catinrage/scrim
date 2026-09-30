/**
 * Portals vanish with their gun (the playtest: "if portal gun is dropped for
 * any reason, like death or player just drop it, the gun's portals should be
 * removed too"): a portal is held open by the gun that opened it
 * (PortalEntity.gun). Dropped with G, or fallen from its owner's hands at its
 * death, both its portals close (`portalClose` "dropped": the client's
 * closing look and sound); a bolt still flying when its gun goes opens
 * nothing; whoever picks the gun up starts with no portals. Deterministic.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { applyDamage } from "../src/sim/damage/damage";
import { PICKUP } from "../src/sim/drops";
import { portalOf } from "../src/sim/portals/portal";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { openPortals, PORTAL_YARD, yardPair } from "./portal-fixtures";
import { addAt, arm, cmd, hold, of, runTicks, type Logged } from "./sim-fixtures";

const N = -Math.PI / 2;
const E = 0;

const yard = (): Sim => new Sim(PORTAL_YARD, { seed: 3 });

/** `s` opens its pair with the gun: blue on the north wall (W1), orange on the east one (W2). */
function openPair(sim: Sim, s: Soldier): Logged[] {
  const log = [...hold(sim, s.id, cmd({ aimAngle: N, aimDist: 3, buttons: BUTTON.Fire }), TICK_DT), ...hold(sim, s.id, cmd({ aimAngle: N, aimDist: 3 }), 0.6)];
  log.push(...hold(sim, s.id, cmd({ aimAngle: E, aimDist: 16, buttons: BUTTON.Alt }), TICK_DT), ...hold(sim, s.id, cmd({ aimAngle: E, aimDist: 16 }), 0.6));
  return log;
}

/** A soldier with the portal gun in hand at (8, 8), its pair open. */
function withPair(sim: Sim): Soldier {
  const s = addAt(sim, 8, 8, { aim: N });
  arm(sim, s, "portal-gun");
  expect(of(openPair(sim, s), "portal")).toHaveLength(2);
  expect(openPortals(sim).map((p) => p.owner)).toEqual([s.id, s.id]);
  return s;
}

const closes = (log: readonly Logged[]) => of(log, "portalClose").map((e) => [e.owner, e.end, e.reason]);

describe("portals vanish with their gun", () => {
  test("dropped with G: both close at once, with their closing event; the one who picks it up starts with none", () => {
    const sim = yard();
    const s = withPair(sim);
    const log = hold(sim, s.id, cmd({ aimAngle: N, buttons: BUTTON.Drop }), TICK_DT);
    expect(of(log, "drop").map((e) => e.weapon)).toEqual(["portal-gun"]);
    expect(closes(log).sort()).toEqual([
      [s.id, 0, "dropped"],
      [s.id, 1, "dropped"],
    ]);
    expect(openPortals(sim)).toEqual([]);
    // Another soldier picks it up off the floor: no portals of anyone's, until it fires its own.
    runTicks(sim, 64);
    const lying = sim.world.all(PICKUP).find((d) => d.item.def === "portal-gun")!;
    const t = addAt(sim, lying.x - 0.6, lying.y, { aim: 0, team: 0 });
    const picked = runTicks(sim, 3, (i) => new Map([[t.id, cmd({ buttons: i === 0 ? BUTTON.Use : 0 })]]));
    expect(of(picked, "pickup").map((e) => [e.soldierId, e.weapon])).toEqual([[t.id, "portal-gun"]]);
    expect(openPortals(sim)).toEqual([]);
    expect([portalOf(sim, t.id, 0), portalOf(sim, t.id, 1), portalOf(sim, s.id, 0), portalOf(sim, s.id, 1)]).toEqual([undefined, undefined, undefined, undefined]);
    // Once drawn, its first shot opens its own blue, held open by the same gun.
    const held = t.items.find((it) => it.def === "portal-gun")!;
    hold(sim, t.id, cmd({ aimAngle: N, aimDist: 3 }), 1);
    expect(t.hand).toBe(held.uid);
    const shot = [...hold(sim, t.id, cmd({ aimAngle: N, aimDist: 3, buttons: BUTTON.Fire }), TICK_DT), ...hold(sim, t.id, cmd({ aimAngle: N, aimDist: 3 }), 0.8)];
    expect(of(shot, "portal").map((e) => [e.owner, e.end])).toEqual([[t.id, 0]]);
    expect(openPortals(sim)[0]!.gun).toBe(held.uid);
  });

  test("its owner killed with it in hand: it falls and both close; killed with it slung, they stay until the kit is gone", () => {
    const sim = yard();
    const s = withPair(sim);
    const blow = { attackerId: -1, source: "he", damage: 500, angle: 0, x: s.x, y: s.y, z: 1, type: "explosive", penetration: 0, byId: -1, fromAbove: false } as const;
    applyDamage(sim, s.id, blow);
    const log = runTicks(sim, 1);
    expect(s.alive).toBe(false);
    expect(sim.world.all(PICKUP).some((d) => d.item.def === "portal-gun")).toBe(true);
    expect(closes(log).sort()).toEqual([
      [s.id, 0, "dropped"],
      [s.id, 1, "dropped"],
    ]);
    expect(openPortals(sim)).toEqual([]);

    // Slung (a carbine in hand): the carbine falls, the gun stays with the body and so do its portals — until the
    // respawn's kit takes it.
    const sim2 = yard();
    const u = withPair(sim2);
    arm(sim2, u, "carbine");
    applyDamage(sim2, u.id, { ...blow, x: u.x, y: u.y });
    runTicks(sim2, 1);
    expect(openPortals(sim2)).toHaveLength(2);
    const back = runTicks(sim2, 64 * 6);
    expect(u.alive).toBe(true);
    expect(u.items.some((it) => it.def === "portal-gun")).toBe(false);
    expect(closes(back).sort()).toEqual([
      [u.id, 0, "dropped"],
      [u.id, 1, "dropped"],
    ]);
  });

  test("a bolt still flying when the gun is dropped opens nothing; portals no gun holds (a sandbox's) stay", () => {
    const sim = yard();
    const s = addAt(sim, 8, 8, { aim: E });
    arm(sim, s, "portal-gun");
    // Fired east at the far wall (16 m: about 0.2 s of flight), dropped the next tick.
    const log = [...hold(sim, s.id, cmd({ aimAngle: E, aimDist: 16, buttons: BUTTON.Fire }), TICK_DT), ...hold(sim, s.id, cmd({ aimAngle: E, buttons: BUTTON.Drop }), TICK_DT)];
    log.push(...runTicks(sim, 64));
    expect(of(log, "launch")).toHaveLength(1);
    expect(of(log, "portal")).toEqual([]);
    expect(of(log, "portalFizzle")).toHaveLength(1);
    // A pair opened by hand for a soldier with no gun at all: nothing holds it, nothing closes it.
    const t = addAt(sim, 15, 15, { aim: N });
    yardPair(sim, t.id);
    runTicks(sim, 8);
    expect(openPortals(sim)).toHaveLength(2);
  });

  test("the same drop gives the same states, tick for tick", () => {
    const run = (): number[] => {
      const sim = yard();
      const s = withPair(sim);
      const hashes: number[] = [];
      for (let i = 0; i < 40; i++) {
        runTicks(sim, 1, () => new Map([[s.id, cmd({ aimAngle: N, buttons: i === 5 ? BUTTON.Drop : 0 })]]));
        hashes.push(sim.stateHash());
      }
      expect(openPortals(sim)).toEqual([]);
      return hashes;
    };
    expect(run()).toEqual(run());
  });
});
