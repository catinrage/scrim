/**
 * WebGL2 renderer for generic scriptable 3D entities (`CUSTOM_ENTITY`, `kind = "custom"`):
 * - `"flag"`: uses Scrim's real billowing cloth shader (`drawCloth`, `POLE`, `COLLAR`, `FLAG_LOOKS.standard`),
 *   standing upright at home, slung on the carrier's back when carried, or lying on the floor when dropped.
 * - Registered 3D SDF model ids (`modelRow(e.shape)`): draws the actual 3D SDF model via `drawModel`.
 * - Built-in objective shapes (`"beacon"`, `"orb"`, `"crate"`, `"pillar"`, `"pad"`): crisp shaded glow + ring.
 * - Optional dynamic point light (`e.lightRadius > 0`, `e.lightIntensity > 0`) pushed to `out.lights`.
 */
import type { RGB } from "../../core/math";
import type { Known } from "../../sim/known";
import { CUSTOM_ENTITY_KIND, type CustomEntity } from "../../sim/world/custom-entity";
import { windAt } from "../../sim/weather";
import { cloth, drawCloth } from "../ctf/flag-cloth";
import { FLAG_LOOKS } from "../looks/ctf/looks";
import { COLLAR, POLE } from "../looks/ctf/models";
import { drawModel, placeOf } from "../looks/model-draw";
import { modelRow, MODELS } from "../looks/models";
import { GLOW_KIND } from "../particles";
import { ORDER } from "../rig/draw";
import { seenByLocal } from "../seen";
import { hexToLinearRgb } from "../vfx-recipes";
import type { EntityRenderer } from "./types";

const place = placeOf();
const sheet = cloth();
const AFTER = 0.04;
const IDLE_AIR = 0.8;

function parseTint(hex: string, fallback: RGB): RGB {
  if (!hex || typeof hex !== "string") return fallback;
  return hexToLinearRgb(hex) ?? fallback;
}

function setPlace(x: number, y: number, z: number, yaw: number, pitch: number, scale: number, floor: number, shadow: number): void {
  place.x = x;
  place.y = y;
  place.z = z;
  place.yaw = yaw;
  place.pitch = pitch;
  place.roll = 0;
  place.scale = scale;
  place.baseX = x;
  place.baseY = y;
  place.floor = floor;
  place.shadow = shadow;
}

export function customEntityRenderer(): EntityRenderer<Known<CustomEntity>> {
  const phases = new Map<number, number>();

  return {
    kind: CUSTOM_ENTITY_KIND,
    visible(ctx, e, pose) {
      if (e.everywhere) return true;
      if (e.carrier >= 0) {
        const s = ctx.sim.soldier(e.carrier);
        return s !== undefined && s.alive && seenByLocal(ctx, s);
      }
      return ctx.visibility.canSee(pose.x, pose.y, pose.z + 0.35);
    },
    draw(ctx, frame, e, pose, out, cam) {
      const ground = ctx.sim.map.groundAt(pose.x, pose.y);
      const rgb = parseTint(e.color, [0.95, 0.72, 0.24]);
      const t = frame.time;

      // Optional dynamic point light
      if (e.lightRadius > 0 && e.lightIntensity > 0) {
        out.lights.add({
          x: pose.x,
          y: pose.y,
          z: Math.max(ground + 0.4, pose.z + e.height * 0.6),
          color: [rgb[0] * e.lightIntensity, rgb[1] * e.lightIntensity, rgb[2] * e.lightIntensity],
          radius: e.lightRadius,
        });
      }

      // 1. Flag shape — real billowing cloth shader + pole/collar
      if (e.shape === "flag") {
        const look = FLAG_LOOKS.flag;
        if (!look) return;
        const dye: RGB = rgb;
        const pPrev = phases.get(e.id) ?? e.id * 1.7;
        const pNext = (pPrev + frame.realDt * 5.2) % (Math.PI * 200);
        phases.set(e.id, pNext);
        const w = windAt(ctx.sim.rules, ctx.sim.state.time);

        if (e.state === "dropped" && e.carrier < 0) {
          const half = POLE.length / 2;
          const fx = pose.x - Math.cos(pose.angle) * half;
          const fy = pose.y - Math.sin(pose.angle) * half;
          setPlace(fx, fy, ground + POLE.r, pose.angle, 0, 1, ground, look.shadow);
          drawModel(out, cam, modelRow(look.pole), place, ORDER.drop);
          const reach = POLE.length - POLE.tie;
          sheet.x = fx + Math.cos(pose.angle) * reach;
          sheet.y = fy + Math.sin(pose.angle) * reach;
          sheet.z = ground + look.air.lying + 0.012;
          sheet.heading = pose.angle + Math.PI / 2;
          sheet.lean = Math.PI / 2;
          sheet.amplitude = look.air.lying;
          sheet.waves = look.air.waves;
          sheet.phase = pNext;
          sheet.length = look.cloth.length;
          sheet.height = look.cloth.height;
          sheet.baseX = pose.x;
          sheet.baseY = pose.y;
          drawCloth(out, cam, look, sheet, dye, ORDER.drop);
          return;
        }

        const carried = e.carrier >= 0;
        const zBase = carried ? pose.z : ground + COLLAR;
        if (!carried) {
          setPlace(pose.x, pose.y, ground, pose.angle, 0, 1, ground, look.shadow);
          drawModel(out, cam, modelRow(look.stand), place, ORDER.drop);
        }
        setPlace(pose.x, pose.y, zBase, pose.angle, Math.PI / 2, carried ? 0.72 : 1, ground, 0);
        drawModel(out, cam, modelRow(look.pole), place, ORDER.drop + AFTER);
        const poleH = (POLE.length - POLE.tie) * (carried ? 0.72 : 1);
        sheet.x = pose.x;
        sheet.y = pose.y;
        sheet.z = zBase + poleH;
        const sway = (carried ? pose.angle + Math.PI : pose.angle) + 0.25 * Math.sin(t * 0.9 + e.id);
        const ax = w.x + Math.cos(sway) * IDLE_AIR;
        const ay = w.y + Math.sin(sway) * IDLE_AIR;
        sheet.heading = Math.atan2(ay, ax);
        sheet.lean = look.air.lean[0];
        sheet.amplitude = look.air.amplitude[0];
        sheet.waves = look.air.waves;
        sheet.phase = pNext;
        sheet.length = carried ? look.worn.length : look.cloth.length;
        sheet.height = carried ? look.worn.height : look.cloth.height;
        sheet.baseX = pose.x;
        sheet.baseY = pose.y;
        drawCloth(out, cam, look, sheet, dye, ORDER.drop + AFTER);
        return;
      }

      // 2. Registered 3D SDF model (`models.define(...)` or built-in model atlas id)
      if (MODELS.has(e.shape)) {
        const row = modelRow(e.shape);
        const scale = Math.max(0.25, Math.min(4, e.radius / 0.35));
        setPlace(pose.x, pose.y, Math.max(ground, pose.z), pose.angle, 0, scale, ground, 0.35);
        drawModel(out, cam, row, place, ORDER.drop + AFTER);
        return;
      }

      // 3. Built-in procedural objective shapes ("beacon", "orb", "crate", "pillar", "pad")
      const pulse = 0.85 + 0.15 * Math.sin(t * 3.6 + e.id);
      const r = Math.max(0.22, e.radius);
      const zCore = Math.max(ground + 0.15, pose.z + (e.shape === "pad" ? 0.05 : e.height * 0.5));
      if (e.shape === "beacon" && MODELS.has("beacon-lantern")) {
        setPlace(pose.x, pose.y, ground, pose.angle, 0, 1, ground, 0.45);
        drawModel(out, cam, modelRow("beacon-lantern"), place, ORDER.drop + AFTER);
      }
      ctx.glow.spawn({
        x: pose.x,
        y: pose.y,
        z: ground + 0.04,
        life: 0.05,
        size: r * (e.shape === "beacon" || e.shape === "pad" ? 2.1 : 1.7),
        color: rgb,
        alpha: e.shape === "pad" || e.shape === "beacon" ? 0.55 * pulse : 0.42 * pulse,
        kind: GLOW_KIND.Ring,
      });
      if (e.shape !== "pad") {
        ctx.glow.spawn({
          x: pose.x,
          y: pose.y,
          z: zCore,
          life: 0.05,
          size: e.shape === "beacon" ? 1.1 : r * 1.15,
          color: [rgb[0] * 1.25, rgb[1] * 1.25, rgb[2] * 1.25],
          alpha: 0.85 * pulse,
          kind: GLOW_KIND.Glow,
        });
      }
    },
    forget(id) {
      phases.delete(id);
    },
    reset() {
      phases.clear();
    },
    held: () => phases.size,
  };
}
