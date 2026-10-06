/**
 * A round's world reset on the client (client/round-clean.ts; the sim's `roundReset`): after a messy stretch — shots,
 * a body left lying, an HE — the particles (casings, chips, the holes on walls), the decals waiting to be drawn, the
 * blood still spreading, the bodies and the sound rings are all gone, and the decal map is wiped on the next frame. A
 * new kind of mark joins by declaring `clearRound`: every system that keeps a round's marks does.
 */
import { describe, expect, test } from "bun:test";
import { DEBUG_EXT } from "../src/client/debug-ext";
import { followRounds } from "../src/client/round-clean";
import type { ClientSystem } from "../src/client/system";
import { SYSTEM_FACTORIES } from "../src/client/systems";
import { hudSystem } from "../src/client/systems/hud";
import { soldierSystem } from "../src/client/systems/soldiers";
import { LIT_KIND } from "../src/client/particles";
import { BUTTON } from "../src/sim/command";
import { applyDamage } from "../src/sim/damage/damage";
import { TICK_DT } from "../src/sim/types";
import { blow } from "./damage-fixtures";
import { harness, kinds } from "./effects-fixtures";
import { arm, cmd } from "./sim-fixtures";

const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);

/** What the effects system reports of itself (its debug helpers). */
const effects = () => DEBUG_EXT.effects!.stats!() as { decals: { pending: number; hidden: number; prints: number }; bleeding: { bleeding: number; spreading: number } };
const corpses = () => DEBUG_EXT.soldier!.corpses!() as number;

describe("a world reset for a round, on the client", () => {
  test("takes the particles, the decals, the blood, the bodies and the rings of the round before; the map is wiped", () => {
    const h = harness();
    const sim = h.ctx.sim;
    const soldiers = soldierSystem();
    soldiers.attach?.(h.ctx);
    const hud = hudSystem();
    hud.attach?.(h.ctx);
    const systems: ClientSystem[] = [h.fx, soldiers, hud];
    let wiped = 0;
    let forgot = 0;
    followRounds(sim, { glow: h.ctx.glow, lit: h.ctx.lit, interp: { reset: () => forgot++ }, clearDecals: () => wiped++ }, systems);
    const me = sim.soldier(h.ctx.localId)!;
    const them = sim.state.soldiers.find((s) => s.id !== me.id)!;
    Object.assign(me, { x: 20.5, y: 12.5, aim: 0 });
    Object.assign(them, { x: 24.5, y: 12.5 });
    const run = (seconds: number, buttons = 0, aimDist = 4) => {
      for (let i = 0; i < ticks(seconds); i++) {
        h.step(new Map([[me.id, cmd({ aimAngle: 0, aimDist, buttons })]]));
        for (const s of [soldiers, hud]) s.update?.(h.ctx, h.frame(TICK_DT));
      }
    };
    // Shots into them and past them, a kill, an HE beyond; then them back on its feet elsewhere: its body lies.
    run(0.5, BUTTON.Fire);
    applyDamage(sim, them.id, blow({ damage: 500, attackerId: me.id, x: them.x, y: them.y, z: 1 }));
    arm(sim, me, "he");
    run(0.4, BUTTON.Fire, 6);
    for (let i = 0; i < ticks(15) && !them.alive; i++) run(TICK_DT);
    run(0.5);
    expect(them.alive).toBe(true);
    expect(kinds(h.ctx.lit).get(LIT_KIND.Casing) ?? 0).toBeGreaterThan(0);
    expect(effects().decals.pending + effects().decals.hidden).toBeGreaterThan(0);
    expect(corpses()).toBe(1);
    h.emit("roundReset", { mode: "strike", cleared: 3, restored: 0 });
    expect([h.ctx.glow.count, h.ctx.lit.count, wiped, forgot]).toEqual([0, 0, 1, 1]);
    expect(effects().decals).toMatchObject({ pending: 0, hidden: 0, prints: 0 });
    expect(effects().bleeding).toMatchObject({ bleeding: 0, spreading: 0 });
    expect(corpses()).toBe(0);
    expect(DEBUG_EXT.ui!.stats!()).toMatchObject({ numbers: 0, pings: 0, rays: 0, ownRings: 0 });
  });

  test("every system that keeps marks of a round's — bodies, blood, embers, burns, wires, tracks, heat — declares it", () => {
    const declared = SYSTEM_FACTORIES.map((f) => f())
      .filter((s) => s.clearRound)
      .map((s) => s.name);
    for (const name of ["effects", "soldiers", "hud", "beams", "vehicle-fx", "thermal", "snow-melt", "taser", "throwables", "streams", "areas", "deployables", "flares", "build-fx"]) {
      expect(declared).toContain(name);
    }
  });
});
