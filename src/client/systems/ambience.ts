/**
 * The idle world (world+light track, PLAN §3 effects table "Idle world"):
 *  - dust motes drifting on the wind everywhere in view, thickest where the
 *    light falls into the arcade and the tunnel; they are lit particles, so
 *    they glow in a sunbeam and vanish in the shade;
 *  - at night, moths fluttering round every lit lamp in view.
 * Seeded, so the shot harness gets the same frames every run.
 */
import { Rng } from "../../core/rng";
import type { GameMap } from "../../sim/game-map";
import { BULKHEAD_OUT, PROP_INFO, type PropPlacement } from "../../sim/map-types";
import { windAt, type WindNow } from "../../sim/weather";
import { LIT_KIND } from "../particles";
import { darkness } from "../sky";
import type { ClientContext, ClientSystem } from "../system";
import { propLit } from "../../sim/lamps/lamps";
import { distToRect, viewRect, type ViewRect } from "../world-props";
import { floodlightsOn } from "./map-lights";
import { worldStats } from "./world-debug";

/** Motes drift at this share of the wind (sim/weather.ts windAt): sheltered air near the ground. */
const MOTE_WIND: readonly [number, number] = [0.06, 0.15];
/** A strong wind over dry sand fills the air with dust (the weather's dust): up to this many times the motes. */
const DUST_MOTES = 2.5;
/** Motes spawned per second in view (about MOTE_RATE × 7 s alive), and the share spawned at the openings. */
const MOTE_RATE = 18;
const AT_OPENINGS = 0.5;
/** Moths spawned per second round each lamp at full night. */
const MOTH_RATE = 14;
/** Motes scatter sunlight toward the eye far more than a matte surface would: an albedo above 1. */
const MOTE_COLOR = [2.3, 2.05, 1.7] as const;
const MOTH_COLOR = [1.5, 1.4, 1.2] as const;
/** A wall lamp's moths circle this far (m) past its light, out from the wall: their widest turn just clears it. */
const MOTH_CLEAR = 0.45;
/** How much fainter the motes are at full night. */
const NIGHT_MOTE_FADE = 0.75;

/** Points on the edges between covered floor and open floor: where the light falls in. */
export function openings(map: GameMap): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (let y = 0; y < map.h; y++) {
    for (let x = 0; x < map.w; x++) {
      if (!map.isCovered(x, y) || map.isSolid(x, y)) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        if (!map.isSolid(x + dx, y + dy) && !map.isCovered(x + dx, y + dy)) out.push({ x: x + 0.5 + dx * 0.5, y: y + 0.5 + dy * 0.5 });
      }
    }
  }
  return out;
}

/** A view jump longer than this (m) — a teleport, a restart — refills the motes at once. */
const JUMP = 6;
/** Motes alive in a settled view: the spawn rate times their mean life. */
const MOTES_SETTLED = Math.round(MOTE_RATE * 7);

export function ambienceSystem(): ClientSystem {
  const rng = new Rng(0x5eed1e);
  const wind: WindNow = { x: 0, y: 0, speed: 0, gust: 0 };
  let arches: { x: number; y: number }[] = [];
  /** The map's tile version the openings were found at. */
  let built = -1;
  let lamps: readonly PropPlacement[] = [];
  let moteDue = 0;
  let mothDue = 0;
  let motes = 0;
  let moths = 0;
  let lastX = Number.NaN;
  let lastY = Number.NaN;
  /** One dust mote somewhere in the view (half of them at the openings); `life` in seconds, `fade` scales its opacity. */
  const spawnMote = (lit: ClientContext["lit"], view: ViewRect, inView: readonly { x: number; y: number }[], life: number, fade: number) => {
    let x: number;
    let y: number;
    if (inView.length > 0 && rng.chance(AT_OPENINGS)) {
      const a = rng.pick(inView);
      const d = rng.disc(1.6);
      x = a.x + d.x;
      y = a.y + d.y;
    } else {
      x = rng.range(view.x0, view.x1);
      y = rng.range(view.y0, view.y1);
    }
    lit.spawn({
      x,
      y,
      z: rng.range(0.3, 2.4),
      vx: wind.x * rng.range(MOTE_WIND[0], MOTE_WIND[1]) + rng.range(-0.06, 0.06),
      vy: wind.y * rng.range(MOTE_WIND[0], MOTE_WIND[1]) + rng.range(-0.06, 0.06),
      vz: rng.range(-0.04, 0.05),
      life,
      size: rng.range(0.035, 0.065),
      color: MOTE_COLOR,
      alpha: rng.range(0.3, 0.6) * fade,
      drag: 0.2,
      kind: LIT_KIND.Dust,
    });
    motes++;
  };
  return {
    name: "ambience",
    attach(ctx) {
      arches = openings(ctx.sim.map);
      built = ctx.sim.map.version;
      lamps = ctx.sim.map.data.props.filter((p) => PROP_INFO[p.kind].light);
      ctx.sim.events.on("reset", () => {
        moteDue = 0;
        mothDue = 0;
        lastX = Number.NaN;
      });
    },
    update(ctx, frame) {
      const dt = frame.dt;
      if (dt <= 0) return;
      const cam = ctx.camera.view();
      const view = viewRect(cam.x, cam.y, cam.viewHeight, ctx.aspect(), 1.5);
      const hours = ctx.settings.timeOfDay;
      // A tile changed (a door opened under a roof's edge: sim/game-map.ts `version`): where the light falls in, afresh.
      if (ctx.sim.map.version !== built) {
        arches = openings(ctx.sim.map);
        built = ctx.sim.map.version;
      }
      const inView = arches.filter((a) => distToRect(view, a.x, a.y) === 0);
      // At night the motes all but vanish: only lamplight would show them, and the moon turned them into a blue sprinkle.
      // Rain and snow wash the dust out of the air; a strong wind over dry sand fills it (the weather round).
      windAt(ctx.sim.rules, frame.time, wind);
      const w = ctx.weather;
      const fade = (1 - NIGHT_MOTE_FADE * darkness(hours)) * (1 - 0.92 * Math.max(w.mix.rain, w.mix.snow));
      const rate = MOTE_RATE * (1 + DUST_MOTES * w.dust);
      // Dust: a settled view's worth at once after a jump (with their lives part spent), then a steady trickle.
      const jumped = !(Math.hypot(cam.x - lastX, cam.y - lastY) < JUMP);
      lastX = cam.x;
      lastY = cam.y;
      if (jumped) for (let i = 0; i < MOTES_SETTLED; i++) spawnMote(ctx.lit, view, inView, rng.range(0.6, 9), fade);
      moteDue += dt * rate;
      while (moteDue >= 1) {
        moteDue--;
        spawnMote(ctx.lit, view, inView, rng.range(5, 9), fade);
      }
      // Moths, round the lamps that are lit.
      const night = Math.max(0, darkness(hours) - 0.4) / 0.6;
      if (night > 0) {
        const lit = lamps.filter((l) => distToRect(view, l.x, l.y) === 0 && (l.kind !== "floodlight" || floodlightsOn(hours) > 0.5) && propLit(ctx.sim, l.id));
        mothDue += dt * MOTH_RATE * night * lit.length;
        while (mothDue >= 1 && lit.length > 0) {
          mothDue--;
          const l = rng.pick(lit);
          const h = PROP_INFO[l.kind].light!.height;
          const a = rng.range(0, Math.PI * 2);
          const r = rng.range(0.22, 0.75);
          const speed = rng.range(1.2, 2.6);
          const turn = rng.chance(0.5) ? 1 : -1;
          // Round a bulkhead's light out before its wall, never in the wall it hangs on.
          const out = l.kind === "bulkhead" ? BULKHEAD_OUT + MOTH_CLEAR : 0;
          ctx.lit.spawn({
            x: l.x + Math.cos(l.rot) * out + Math.cos(a) * r,
            y: l.y + Math.sin(l.rot) * out + Math.sin(a) * r,
            z: h + rng.range(-0.3, 0.25),
            vx: -Math.sin(a) * speed * turn + rng.range(-0.5, 0.5),
            vy: Math.cos(a) * speed * turn + rng.range(-0.5, 0.5),
            vz: rng.range(-0.6, 0.6),
            life: rng.range(0.22, 0.5),
            size: rng.range(0.022, 0.034),
            color: MOTH_COLOR,
            alpha: 0.9,
            drag: 1.5,
            kind: LIT_KIND.Chunk,
          });
          moths++;
        }
      }
      worldStats.motes = motes;
      worldStats.moths = moths;
    },
  };
}
