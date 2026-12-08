/**
 * Map props as entities (world+light track): palms, lamps, drums, the well,
 * weapon racks, range signs, domes, vents and awnings (shaders in
 * render/glsl/entity-props*.ts), culled to the view. Also the props' sun
 * shadows: every frame the casters that can reach the view (palms with their
 * current sway) go into out.sky.casters for LIGHTING's casterShadow().
 * Registers the track's debug helpers (__scrim.ext.world).
 */
import { eyeHeight } from "../../sim/stance";
import type { KnownSoldier } from "../../sim/known";
import { damp } from "../../core/math";
import type { CasterView } from "../../render/frame";
import type { EntityShaderId } from "../../render/glsl/entities";
import { PROP_INFO, STREET_ARM, type PropKind, type PropPlacement } from "../../sim/map-types";
import { registerDebug } from "../debug-ext";
import { eyeSight } from "../visibility";
import { OCC_ANGLES } from "../../render/occlusion-layout";
import { occlusionRows, rowSeesAt, type RowLight } from "../sight";
import { smokeDisc } from "../sight-carve";
import { BULKHEAD_LOOK } from "../looks/fixtures/bulkhead-model";
import { drawModel, placeOf } from "../looks/model-draw";
import { modelRow } from "../looks/models";
import { floodlightPower, floodlightsOn, lanternPower } from "./map-lights";
import { lampPower } from "../lamp-power";
import { lampFlicker, type ViewRect, awningDir, casterFor, cullCasters, palmCrown, palmSway, palmTop, PALM_TRUNK, viewRect } from "../world-props";
import { inPlayBoxUv, isNonStandardAspect } from "../view-box";
import { OVERHEAD, OVERHEAD_ORDER, overheadDraw } from "../overhead";
import type { ClientContext, ClientSystem } from "../system";
import { worldStats } from "./world-debug";

/**
 * Draw order: ground props under the soldiers (5–6), tall things over them. With the overhead layer on, a palm's
 * crown, the lanterns under the roofs and the awnings are drawn after the particles under them (OVERHEAD_ORDER).
 */
const ORDER = { ground: 2, roof: 3, palm: 60, lamp: 61, awning: 62 } as const;
/** How far a palm's trunk leans out from its base at most (m, at scale 1): its lean, the wind's push, the roots' shadow. */
const TRUNK_REACH = 1.25;
/** The palm shader's parts (entity-props.ts PALM_FS uP[1].w). */
const PALM_PART = { whole: 0, trunk: 1, crown: 2 } as const;
/** How high a lantern reaches (m above its light): its hook under the roof. */
const LANTERN_TOP = 0.45;
/** The top of an awning's canvas (m; entity-props-roof.ts AWNING_FS Z_BACK). */
const AWNING_TOP = 2.55;
/** A rack is its trestle only: the gun on it is a world entity, drawn by the pickup renderer (client/renderers/pickup.ts). */
const YARD_KIND: Partial<Record<PropKind, number>> = { barrel: 0, well: 1, rack: 2, sign: 3 };
/** How hot a lantern's glass and halo glow at full night; by day they burn lower (see lanternPower), still a warm spark in the shade. */
const LANTERN_GLOW = 1.6;
/** Opacity of an awning while someone stands under it. */
const AWNING_SEE_THROUGH = 0.25;
/** How near a portal window's view (m) a prop is drawn for it: a palm's crown reaches this far. */
const WINDOW_MARGIN = 3;
/** A bulkhead is judged by the fog of war on the floor this far out from its wall (m): a fixture, like a switch. */
const BULKHEAD_SEEN_OUT = 0.3;
/** Where a bulkhead's model is drawn, and its animation — action, light, spin, heat: only its glass's light moves (both reused). */
const fixture = placeOf();
const fixtureAnim: [number, number, number, number] = [0, 0, 0, 0];
fixture.anim = fixtureAnim;

interface Bounds {
  cx: number;
  cy: number;
  hw: number;
  hh: number;
}

/**
 * The rectangle on the plane at height z0 that covers a prop of radius r
 * standing from zLo to zHi at (x, y), as the camera at (camX, camY, camH)
 * sees it (points higher up project further from the view centre).
 */
export function projectedBounds(
  x: number,
  y: number,
  r: number,
  zLo: number,
  zHi: number,
  z0: number,
  camX: number,
  camY: number,
  camH: number,
  out: Bounds = { cx: 0, cy: 0, hw: 0, hh: 0 },
): Bounds {
  // The box's corners at both heights; k > 0, so each extreme is a corner on that side at one of the two heights.
  const kLo = (camH - z0) / Math.max(camH - zLo, 0.5);
  const kHi = (camH - z0) / Math.max(camH - zHi, 0.5);
  const x0 = Math.min(camX + (x - r - camX) * kLo, camX + (x - r - camX) * kHi);
  const x1 = Math.max(camX + (x + r - camX) * kLo, camX + (x + r - camX) * kHi);
  const y0 = Math.min(camY + (y - r - camY) * kLo, camY + (y - r - camY) * kHi);
  const y1 = Math.max(camY + (y + r - camY) * kLo, camY + (y + r - camY) * kHi);
  out.cx = (x0 + x1) / 2;
  out.cy = (y0 + y1) / 2;
  out.hw = (x1 - x0) / 2;
  out.hh = (y1 - y0) / 2;
  return out;
}

/** Fill a reused parameter array (the entity list copies it): no array literal per prop per frame. */
function four(a: number[], x: number, y: number, z: number, w: number): number[] {
  a[0] = x;
  a[1] = y;
  a[2] = z;
  a[3] = w;
  return a;
}

const overlaps = (b: Bounds, v: ViewRect) => b.cx + b.hw > v.x0 && b.cx - b.hw < v.x1 && b.cy + b.hh > v.y0 && b.cy - b.hh < v.y1;

/**
 * One seed per run of side-by-side awnings (a bay between two pillars), so
 * a run is one colour: the seed of the run's first tile.
 */
export function awningRunSeeds(props: readonly PropPlacement[], dirs: readonly { x: number; y: number }[]): number[] {
  const at = new Map<string, number>();
  props.forEach((p, i) => p.kind === "awning" && at.set(`${Math.floor(p.x)},${Math.floor(p.y)}`, i));
  return props.map((p, i) => {
    if (p.kind !== "awning") return p.seed;
    const d = dirs[i]!;
    const side = { x: -d.y, y: d.x };
    let j = i;
    for (;;) {
      const q = props[j]!;
      const k = at.get(`${Math.floor(q.x) - side.x},${Math.floor(q.y) - side.y}`);
      if (k === undefined) return props[j]!.seed;
      j = k;
    }
  });
}

export function propsSystem(): ClientSystem {
  let props: readonly PropPlacement[] = [];
  let awningDirs: { x: number; y: number }[] = [];
  let awningSeeds: number[] = [];
  let awnings: { idx: number; cx: number; cy: number }[] = [];
  let fades = new Float32Array(0);
  const nearSoldiers: KnownSoldier[] = [];
  const casters: CasterView[] = [];
  const culled: CasterView[] = [];
  // Reused every frame: a prop's screen bounds and its parameters.
  const b: Bounds = { cx: 0, cy: 0, hw: 0, hh: 0 };
  const P0 = [0, 0, 0, 0];
  const P1 = [0, 0, 0, 0];
  const P2 = [0, 0, 0, 0];
  /** One caster per prop, refilled every frame. */
  const casterPool: CasterView[] = [];
  const caster = (i: number, p: PropPlacement, sway: number): void => {
    const c = casterFor(p, sway, casterPool[i]);
    if (!c) return;
    casterPool[i] = c;
    casters.push(c);
  };
  const add = (_ctx: ClientContext, out: Parameters<NonNullable<ClientSystem["draw"]>>[2], shader: EntityShaderId, b: Bounds, z: number, order: number, p0: number[], p1: number[], p2?: number[]) => {
    worldStats.props++;
    const d = out.entities.add(shader, b.cx, b.cy, z, 0, b.hw, b.hh, order, p0, p1, p2);
    d.scenery = true;
    return d;
  };
  return {
    name: "props",
    attach(ctx) {
      props = ctx.sim.map.data.props;
      awningDirs = props.map((p) => (p.kind === "awning" ? awningDir(ctx.sim.map, p) : { x: 0, y: 0 }));
      awningSeeds = awningRunSeeds(props, awningDirs);
      awnings = [];
      for (let i = 0; i < props.length; i++) {
        const p = props[i]!;
        if (p.kind !== "awning") continue;
        const d = awningDirs[i]!;
        awnings.push({ idx: i, cx: p.x + d.x * 0.35, cy: p.y + d.y * 0.35 });
      }
      fades = new Float32Array(props.length).fill(1);
      registerDebug("world", {
        stats: () => ({ ...worldStats }),
        props: () => props.map((p) => ({ kind: p.kind, x: p.x, y: p.y })),
        /** The occlusion rows on the CPU for the last frame's eye and these lights (see sight.ts). */
        /** (`smokes`: with the world's sight blockers as sight sees them — smoke for the eye's row, darkness for the lights'.) */
        cpuRows: (lights: readonly RowLight[], smokes = false) =>
          occlusionRows(
            ctx.sim.map,
            ctx.sim.rules.fogOfWar ? { x: worldStats.eyeX, y: worldStats.eyeY, sight: eyeSight(ctx.sim.rules), z: worldStats.eyeZ } : null,
            smokes ? ctx.sim.world.sightBlockers().flatMap((c) => smokeDisc(c) ?? []) : [],
            lights,
            culled,
          ),
        /** The fog's verdict on the point (x, y), z above the floor, read from occlusion rows (the GPU's readRows()) as the shader reads row 0. */
        eyeSees: (rows: Float32Array, x: number, y: number, z = 0) => {
          const d = Math.hypot(x - worldStats.eyeX, y - worldStats.eyeY);
          return d < 0.35 || rowSeesAt(rows.subarray(0, OCC_ANGLES * 4), Math.atan2(y - worldStats.eyeY, x - worldStats.eyeX), d, worldStats.eyeZ, z);
        },
      });
    },
    update(ctx, frame) {
      // Awnings turn see-through while someone the player can see stands under them (never giving away a hidden enemy).
      if (awnings.length === 0) return;
      const cam = ctx.camera.view();
      const halfH = cam.viewHeight * 0.5 + WINDOW_MARGIN;
      const halfW = cam.viewHeight * 0.5 * ctx.aspect() + WINDOW_MARGIN;
      const minX = cam.x - halfW;
      const maxX = cam.x + halfW;
      const minY = cam.y - halfH;
      const maxY = cam.y + halfH;
      const windows = ctx.subViews;
      const soldiers = ctx.sim.state.soldiers;
      nearSoldiers.length = 0;
      for (let j = 0; j < soldiers.length; j++) {
        const s = soldiers[j]!;
        if (!s.alive) continue;
        if ((s.x >= minX - 1.2 && s.x <= maxX + 1.2 && s.y >= minY - 1.2 && s.y <= maxY + 1.2) || (windows !== undefined && windows.near(s.x, s.y, WINDOW_MARGIN + 1.2))) {
          nearSoldiers.push(s);
        }
      }
      for (let k = 0; k < awnings.length; k++) {
        const a = awnings[k]!;
        const inView = (a.cx >= minX && a.cx <= maxX && a.cy >= minY && a.cy <= maxY) || (windows !== undefined && windows.near(a.cx, a.cy, WINDOW_MARGIN));
        if (!inView) {
          if (fades[a.idx]! < 1) {
            const next = damp(fades[a.idx]!, 1, 8, frame.realDt);
            fades[a.idx] = next > 0.999 ? 1 : next;
          }
          continue;
        }
        let under = false;
        const aspect = ctx.aspect();
        const clipOuter = ctx.camera.clipPlayBox && !ctx.camera.override && isNonStandardAspect(aspect);
        for (let j = 0; j < nearSoldiers.length; j++) {
          const s = nearSoldiers[j]!;
          if (Math.abs(s.x - a.cx) < 1.1 && Math.abs(s.y - a.cy) < 1.1 && (s.id === ctx.localId || ctx.visibility.canSeeSoldier(s.x, s.y, eyeHeight(s), s.id))) {
            if (clipOuter) {
              const sp = ctx.camera.worldToScreen(s.x, s.y, aspect, eyeHeight(s));
              if (!inPlayBoxUv(sp.x, sp.y, aspect)) continue;
            }
            under = true;
            break;
          }
        }
        const next = damp(fades[a.idx]!, under ? AWNING_SEE_THROUGH : 1, 8, frame.realDt);
        fades[a.idx] = !under && next > 0.999 ? 1 : next;
      }
    },
    draw(ctx, frame, out) {
      const cam = ctx.camera.view();
      const view = viewRect(cam.x, cam.y, cam.viewHeight, ctx.aspect(), 0.5);
      // On screen, or in a portal's window (the portal gun: client/sub-views.ts): the view round its other end.
      const windows = ctx.subViews;
      const shown = (p: { x: number; y: number }): boolean => overlaps(b, view) || (windows !== undefined && windows.near(p.x, p.y, WINDOW_MARGIN));
      const H = cam.height;
      const t = frame.time;
      const gust = out.sky.gust;
      const hours = ctx.settings.timeOfDay;
      const flood = floodlightsOn(hours);
      const street = floodlightPower(hours);
      worldStats.props = 0;
      casters.length = 0;
      const overhead = OVERHEAD.enabled;
      // How much each lamp gives now (the sim's lamps, eased: client/lamp-power.ts): off, its bulb is dark and its halo gone.
      const power = lampPower(ctx.sim);
      for (let i = 0; i < props.length; i++) {
        const p = props[i]!;
        const s = p.scale;
        switch (p.kind) {
          case "palm": {
            const sway = palmSway(t, p.seed, gust);
            caster(i, p, sway);
            const top = palmTop(p);
            const crown = palmCrown(p);
            if (!overhead) {
              projectedBounds(p.x, p.y, crown + 0.9, 0, top + 0.3, 0, cam.x, cam.y, H, b);
              if (shown(p)) add(ctx, out, "palm", b, 0, ORDER.palm, four(P0, p.x, p.y, top, PALM_TRUNK * s), four(P1, p.seed, crown, sway, PALM_PART.whole));
              continue;
            }
            // The trunk with the ground props; the crown overhead, over whatever flies under it.
            four(P0, p.x, p.y, top, PALM_TRUNK * s);
            projectedBounds(p.x, p.y, TRUNK_REACH * s, 0, top, 0, cam.x, cam.y, H, b);
            if (shown(p)) add(ctx, out, "palm", b, 0, ORDER.palm, P0, four(P1, p.seed, crown, sway, PALM_PART.trunk));
            projectedBounds(p.x, p.y, crown + 0.9, top - 0.9, top + 0.3, 0, cam.x, cam.y, H, b);
            if (shown(p)) overheadDraw(add(ctx, out, "palm", b, 0, OVERHEAD_ORDER.crown, P0, four(P1, p.seed, crown, sway, PALM_PART.crown)), top + 0.3, out);
            continue;
          }
          case "lantern": {
            const light = PROP_INFO.lantern.light!;
            projectedBounds(p.x, p.y, 0.75, light.height - 0.2, light.height + 0.8, light.height, cam.x, cam.y, H, b);
            if (!shown(p)) continue;
            const glow = lampFlicker(t, p.seed, s < 0.95) * (s < 0.95 ? 0.75 : 1) * LANTERN_GLOW * (0.35 + 0.65 * lanternPower(hours)) * power.ofProp(p.id);
            const c = light.color;
            // Hung above chest height: overhead, over the rounds that pass under it.
            const d = add(ctx, out, "lamp", b, light.height, overhead ? OVERHEAD_ORDER.lantern : ORDER.lamp, four(P0, p.x, p.y, light.height, 0), four(P1, p.seed, glow, p.rot, s), four(P2, c[0], c[1], c[2], 0));
            if (overhead) overheadDraw(d, light.height + LANTERN_TOP, out);
            continue;
          }
          case "floodlight": {
            const light = PROP_INFO.floodlight.light!;
            caster(i, p, 0);
            projectedBounds(p.x + Math.cos(p.rot) * 0.3, p.y + Math.sin(p.rot) * 0.3, 1.0, 0, light.height + 0.3, 0, cam.x, cam.y, H, b);
            if (!shown(p)) continue;
            const col = light.color;
            add(ctx, out, "lamp", b, 0, ORDER.lamp, four(P0, p.x, p.y, light.height, 1), four(P1, p.seed, flood * lampFlicker(t * 0.2, p.seed, false) * power.ofProp(p.id), p.rot, s), four(P2, col[0], col[1], col[2], 0));
            continue;
          }
          case "streetlight": {
            const light = PROP_INFO.streetlight.light!;
            caster(i, p, 0);
            const arm = STREET_ARM * s;
            projectedBounds(p.x + Math.cos(p.rot) * arm * 0.5, p.y + Math.sin(p.rot) * arm * 0.5, arm * 0.5 + 0.45 * s, 0, (light.height + 0.3) * s, 0, cam.x, cam.y, H, b);
            if (!shown(p)) continue;
            const glow = Math.min(1, street * 2.2) * lampFlicker(t * 0.3, p.seed, false) * power.ofProp(p.id);
            const col = light.color;
            add(ctx, out, "streetlight", b, 0, ORDER.lamp, four(P0, p.x, p.y, (light.height + 0.2) * s, arm), four(P1, p.seed, glow, p.rot, s), four(P2, col[0], col[1], col[2], 0));
            continue;
          }
          case "bulkhead": {
            const light = PROP_INFO.bulkhead.light!;
            const look = BULKHEAD_LOOK;
            projectedBounds(p.x, p.y, 0.5 * look.scale, light.height - 0.3, light.height + 0.9, light.height, cam.x, cam.y, H, b);
            if (!shown(p)) continue;
            // On its wall, looking out of it; its glass as hot as its lamp burns (off, or its fuse pulled: dark).
            fixture.x = p.x;
            fixture.y = p.y;
            fixture.z = light.height;
            fixture.yaw = p.rot;
            fixture.scale = look.scale * s;
            fixtureAnim[1] = look.glow * lampFlicker(t, p.seed, s < 0.95) * (0.35 + 0.65 * lanternPower(hours)) * power.ofProp(p.id);
            fixture.baseX = p.x + Math.cos(p.rot) * BULKHEAD_SEEN_OUT;
            fixture.baseY = p.y + Math.sin(p.rot) * BULKHEAD_SEEN_OUT;
            fixture.floor = light.height;
            const before = out.entities.items.length;
            drawModel(out, cam, modelRow(look.model), fixture, ORDER.lamp);
            for (let k = before; k < out.entities.items.length; k++) out.entities.items[k]!.scenery = true;
            worldStats.props++;
            continue;
          }
          case "dome":
          case "vent": {
            caster(i, p, 0);
            projectedBounds(p.x, p.y, 1.0 * s, 3.0, 4.4, 3.0, cam.x, cam.y, H, b);
            if (shown(p)) add(ctx, out, "roof-prop", b, 3.0, ORDER.roof, four(P0, p.x, p.y, p.kind === "dome" ? 0 : 1, p.rot), four(P1, p.seed, s, 0, 0));
            continue;
          }
          case "awning": {
            const d = awningDirs[i]!;
            projectedBounds(p.x + d.x * 0.25, p.y + d.y * 0.25, 0.95, 2.0, 2.6, 2.3, cam.x, cam.y, H, b);
            if (!shown(p)) continue;
            const e = add(ctx, out, "awning", b, 2.3, overhead ? OVERHEAD_ORDER.awning : ORDER.awning, four(P0, p.x, p.y, d.x, d.y), four(P1, awningSeeds[i]!, fades[i]!, 0, 0));
            if (overhead) overheadDraw(e, AWNING_TOP, out);
            continue;
          }
          default: {
            const kind = YARD_KIND[p.kind];
            if (kind === undefined) continue;
            caster(i, p, 0);
            const r = p.kind === "well" ? 1.35 : p.kind === "rack" ? 0.8 : 0.55;
            const zHi = p.kind === "well" ? 2.15 : p.kind === "sign" ? 1.2 : 0.95;
            const arg = p.kind === "sign" ? Number(p.label ?? 0) : 0;
            projectedBounds(p.x, p.y, r * s, 0, zHi * s, 0, cam.x, cam.y, H, b);
            if (shown(p)) add(ctx, out, "prop", b, 0, ORDER.ground, four(P0, p.x, p.y, kind, p.rot), four(P1, p.seed, s, arg, 0));
          }
        }
      }
      out.sky.casters = cullCasters(casters, viewRect(cam.x, cam.y, cam.viewHeight, ctx.aspect(), 1), out.sky.sunDir, culled);
      worldStats.casters = culled.length;
    },
  };
}
