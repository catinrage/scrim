/**
 * The quad's pillion predicted on a replica (sim/predict.ts; client/net/prediction-seat.ts), as a soldier's own hands
 * are on foot: on a moving quad, its command sweeping the aim all round, firing, reloading and switching — its aim and
 * its hands (what it holds, its magazines, its reload, its trigger's cycle, its spread) come out as the server's, tick
 * for tick, and nothing of the replica is written.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON, type Command } from "../src/sim/command";
import { hashValue } from "../src/sim/hash";
import { InertContext, predictSoldier } from "../src/sim/predict";
import { Sim } from "../src/sim/sim";
import { clonePlain } from "../src/sim/snapshot";
import type { Soldier } from "../src/sim/state";
import { cmd } from "./sim-fixtures";
import { quadScene } from "./quad-fixtures";
import { drive } from "./vehicle-fixtures";

/** The pillion's command for tick `t`: the aim swept round and round, bursts, a reload, a switch to its sidearm and back. */
function pillionCommand(t: number): Command {
  const buttons = (t % 30 < 9 ? BUTTON.Fire : 0) | (t === 150 ? BUTTON.Reload : 0) | (t % 200 === 190 ? BUTTON.Use : 0);
  return cmd({ aimAngle: t * 0.045, aimDist: 9 + Math.sin(t * 0.05) * 3, buttons, slot: t === 260 ? 1 : t === 330 ? 0 : -1 });
}

/** What of the pillion its prediction must get right: its aim and its hands. */
const hands = (s: Soldier): unknown => [s.aim, s.aimDist, s.hand, s.drawTimer, s.fireCooldown, s.reloadStage, s.reloadTimer, s.spread, s.recoil, s.shotCount, s.items.map((i) => [i.uid, i.mag, i.reserve])];

describe("the quad's pillion predicted", () => {
  test("on the move, sweeping its aim all round and firing: its aim and its hands are the server's every tick, the replica untouched", () => {
    const { sim: server, q, rider, pillion } = quadScene({ rules: { infiniteAmmo: false } });
    const replica = new Sim(server.map.data, { seed: 1 });
    replica.loadState(server.snapshot());
    const ctx = new InertContext(replica);
    let leaks = 0;
    let exact = 0;
    let predicted = 0;
    const ticks = 400;
    for (let t = 1; t <= ticks; t++) {
      replica.loadState(server.snapshot(), true);
      const mine = clonePlain(replica.soldier(pillion.id)!);
      ctx.refresh(mine, clonePlain(replica.world.get(q.id)!));
      const before = replica.stateHash();
      const c = pillionCommand(t);
      // (What would take it out of its seat is the server's word: a client leaves it out.)
      const kept = { ...c, buttons: c.buttons & ~BUTTON.Use, seat: -1 };
      const did = predictSoldier(ctx, pillion.id, kept, replica.state.tick + 1, true);
      if (replica.stateHash() !== before) leaks++;
      // The rider drives round in circles (the quad turning under the pillion).
      server.step(new Map([[pillion.id, kept], [rider.id, drive(0.4, 0.7)]]));
      if (!did) continue;
      predicted++;
      if (hashValue(hands(mine)) === hashValue(hands(server.soldier(pillion.id)!))) exact++;
    }
    expect(leaks).toBe(0);
    expect(predicted).toBe(ticks);
    expect(exact).toBe(ticks);
    expect(pillion.seat).toBe(q.id);
    expect(Math.hypot(q.vx, q.vy)).toBeGreaterThan(2);
  });
});
