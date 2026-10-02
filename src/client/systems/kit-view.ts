/**
 * The local player's view through its kit and its statuses (Phase 6, P7d):
 *
 * - night vision on (its eyes slot: client/kit-worn.ts wornKit) — the green
 *   phosphor view (glsl/post.ts nightVision), the bloom's bright pass lowered
 *   so lights bloom hard, a flare of green as the tube warms up;
 * - thermal goggles on (the eyes slot too) — the thermal view (glsl/post.ts
 *   thermalView: heat, not light, client/systems/thermal.ts), a flat grey
 *   flash as the sensor calibrates;
 * - a gas mask on (its face slot) — the view through its two eyes, pulled on
 *   and off with the mask;
 * - its statuses as their looks say (client/looks/status-looks.ts `screen`):
 *   on fire a hot edge, gassed a sickly blur and tears, a wound's red pulse
 *   in time with a heart that quickens as the health falls.
 *
 * Every layer is raised with Math.max into the frame's post (client/post.ts
 * zeroes them each frame), so nothing lingers once the player is down.
 */
import { clamp01, damp } from "../../core/math";
import type { SimEventMap } from "../../sim/events";
import { MAX_HP } from "../../sim/types";
import { wornKit } from "../kit-worn";
import { statusLookOf } from "../looks/status-looks";
import type { ClientContext, ClientSystem, FrameInfo } from "../system";
import { registerDebug } from "../debug-ext";
import { ownSoldier } from "../../sim/view";

/** The bloom's bright pass under night vision (1 without): what glows through the tube. */
export const NV_BLOOM_THRESHOLD = 0.14;
/** How fast the view follows the kit (1/s), and how long night vision's warm-up flare and thermal's calibration flash last (s). */
const FOLLOW = 16;
const FLARE = 0.4;
const SHUTTER = 0.3;
/** A wound's heart: beats a second at full health, and more at none. */
const HEART = { calm: 1.05, racing: 2.4 };

export interface KitView {
  nv: number;
  thermal: number;
  mask: number;
  burn: number;
  gas: number;
  bleed: number;
}

export function kitViewSystem(): ClientSystem {
  const kit = [0, 0, 0, 0, 0];
  const view: KitView = { nv: 0, thermal: 0, mask: 0, burn: 0, gas: 0, bleed: 0 };
  let flare = 0;
  let shutter = 0;
  let beat = 0;
  let off: (() => void) | null = null;
  return {
    name: "kit-view",
    attach(ctx) {
      // Night vision switching on: the tube flares green as it warms up; thermal: its shutter's flat grey as it calibrates.
      off = ctx.sim.events.on("toggle", (e: SimEventMap["toggle"]) => {
        if (e.soldierId === ctx.localId && e.what === "worn" && e.on) {
          const me = ownSoldier(ctx.sim, ctx.localId);
          if (me && wornKit(me, kit)[1]! > 1) {
            if (kit[4]! > 0.5) shutter = SHUTTER;
            else flare = FLARE;
          }
        }
      });
      registerDebug("kit", {
        /** What the local player's view shows of its kit and statuses now (0..1 each). */
        view: () => ({ ...view }),
      });
    },
    update(ctx: ClientContext, frame: FrameInfo) {
      const dt = frame.realDt;
      flare = Math.max(0, flare - dt);
      shutter = Math.max(0, shutter - dt);
      const me = ownSoldier(ctx.sim, ctx.localId);
      const up = !!me && me.alive;
      if (up) wornKit(me, kit);
      // The eyes' goggles: night vision's look, or thermal's for goggles that see heat.
      const heat = kit[4]! > 0.5;
      view.nv = damp(view.nv, up && !heat ? kit[2]! : 0, FOLLOW, dt);
      view.thermal = damp(view.thermal, up && heat ? kit[2]! : 0, FOLLOW, dt);
      view.mask = up ? kit[0]! : 0;
      let burn = 0;
      let gas = 0;
      let bleed = 0;
      if (up) {
        for (const inst of me.status) {
          const screen = statusLookOf(inst.id)?.screen;
          if (!screen) continue;
          const a = clamp01(inst.amount);
          burn = Math.max(burn, (screen.burn ?? 0) * a);
          gas = Math.max(gas, (screen.gas ?? 0) * a);
          // A wound deepens with its stacks (bleeding stacks to 3).
          bleed = Math.max(bleed, (screen.bleed ?? 0) * clamp01(0.4 + inst.amount * 0.2));
        }
        const hurt = 1 - clamp01(me.hp / MAX_HP);
        beat += dt * (HEART.calm + (HEART.racing - HEART.calm) * hurt);
      }
      view.burn = damp(view.burn, burn, 8, dt);
      view.gas = damp(view.gas, gas, 3, dt);
      // The heart: a sharp beat and a softer second one, stronger as the health falls.
      const phase = beat % 1;
      const pulse = Math.exp(-phase * 14) + 0.5 * Math.exp(-Math.max(0, phase - 0.28) * 16) * (phase > 0.28 ? 1 : 0);
      view.bleed = bleed * (0.35 + 0.65 * clamp01(pulse)) * (0.6 + 0.4 * (up ? 1 - clamp01(me.hp / MAX_HP) : 0));
    },
    draw(_ctx, _frame, out) {
      const p = out.post;
      if (view.nv > 0.001) {
        p.nv = Math.max(p.nv ?? 0, view.nv);
        p.bloomThreshold = Math.min(p.bloomThreshold ?? 1, 1 + (NV_BLOOM_THRESHOLD - 1) * view.nv);
      }
      if (flare > 0) p.nvFlare = Math.max(p.nvFlare ?? 0, (flare / FLARE) ** 2 * 0.6);
      if (view.thermal > 0.001) p.thermal = Math.max(p.thermal ?? 0, view.thermal);
      if (shutter > 0) p.thermalFlare = Math.max(p.thermalFlare ?? 0, (shutter / SHUTTER) ** 2 * 0.8);
      if (view.mask > 0.001) p.mask = Math.max(p.mask ?? 0, view.mask);
      if (view.burn > 0.001) p.burn = Math.max(p.burn ?? 0, view.burn);
      if (view.gas > 0.001) p.gas = Math.max(p.gas ?? 0, view.gas);
      if (view.bleed > 0.001) p.bleed = Math.max(p.bleed ?? 0, view.bleed);
    },
    dispose() {
      off?.();
      off = null;
    },
  };
}
