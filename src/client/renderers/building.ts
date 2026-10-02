/**
 * The `building` kind's renderer (Buildings: sim/build/; P7c's recipe): what a builder's kit puts up, drawn from its
 * look (client/looks/buildings/) with the model shader at life size, from the first moment of its site.
 *
 *  - **Going up**: its model's parts in the order they are written, as many as are built (the draw's `parts`), with
 *    the site's stakes and tape round it until it stands; its canvas, if it has one, is drawn over the frame from
 *    its look's share of the work on.
 *  - **Standing**: its side's colour on its `livery` parts; its sun shadow (capsules, no taller than what is built)
 *    and a contact shadow; each of its works shown by that work's drawer (client/build/drawers.ts: a lamp's cone, a
 *    store's lid).
 *  - **Hurt**: below its definition's `damaged` share of its hit points it chars (the model shader's scorch) and its
 *    canvas tears; a blow shakes it. Its smoke and sparks are the effects' (client/systems/build/fx.ts).
 *  - **A tile building** (sandbags, a wall, a gate) is the level's own tiles; what is drawn of it here is what its
 *    look dresses them in: what lies on their top (rising with them, laid as the last of the work), or a frame
 *    standing round them — and what shows of its hurt (a look's `damage`: as many parts as it is hurt).
 *  - **Its canvas** is drawn less while someone the player sees stands under it — never giving away an enemy the
 *    eye does not see — and whole from a camera in the sky.
 *
 * An enemy's is drawn while the eye sees its middle or a corner of its box (the hulls' rule, renderers/fog.ts).
 */
import { damp } from "../../core/math";
import { BUILDING } from "../../sim/build/building";
import { inBox } from "../../sim/build/geometry";
import { SITE, type BuildingEntity, type WorkState } from "../../sim/build/types";
import { BUILDINGS } from "../../sim/content";
import { eyeHeight } from "../../sim/stance";
import { drawCanvas, drawLantern } from "../build/canvas";
import { WORK_DRAWERS } from "../build/drawers";
import type { BuildingView, ModelAnim, WorkDrawer } from "../build/view";
import { BUILDING_LOOKS, type BuildingLook } from "../looks/buildings";
import { drawModel, NO_ANIM2, placeOf } from "../looks/model-draw";
import { modelAt, modelRow } from "../looks/models";
import { teamLook } from "../looks/team-looks";
import { drawShadow, NO_PAINT, RING } from "../rig/draw";
import { darkness } from "../sky";
import { hullSeenByEye } from "./fog";
import type { EntityRenderer } from "./types";
import type { Known } from "../../sim/known";

/** Draw orders: the site's stakes and the building among the bodies (a vehicle's body is 4.9). */
export const BUILDING_ORDER = { site: 4.6, body: 4.85 } as const;
/** How much of a canvas is left while someone the player sees stands under it, and how fast it goes (1/s). */
const SEEN_THROUGH = { there: 0.2, rate: 8 } as const;
/** A blow's shake: how fast it settles (1/s), how far it rocks a metre-wide thing (rad), how fast (rad/s). */
const SHAKE = { settle: 9, roll: 0.022, rate: 46 } as const;
/** How charred a building at the end of its hit points is drawn, and how torn its canvas. */
const WORN = { scorch: 0.62, torn: 0.85 } as const;
/** The paint of a building of no team. */
const NO_TEAM = [0.42, 0.42, 0.4] as const;

interface Show {
  /** Its uExtra (anim2; steering, embers, parts, ghost; livery, scorch) and its shadow's capsules. */
  readonly extra: Float32Array;
  /** The same for what shows of its hurt (made when it first shows). */
  damage?: Float32Array;
  readonly shadow: Float32Array;
  readonly anim: ModelAnim;
  /** A blow's shake, 1 just struck .. 0 still. */
  shake: number;
  /** How much of its canvas is there (1 whole .. SEEN_THROUGH.there). */
  there: number;
}

const body = placeOf();
const site = placeOf();
const hurt = placeOf();
/** What lies on a tile building's tiles (a "top" dressing) is laid over the last of the work: from this share built on. */
const TOP_FROM = 0.72;

/** The model building `e` is dressed in: its look's, or one of its variants by where it stands. */
function variantOf(look: BuildingLook, e: Readonly<Known<BuildingEntity>>): string {
  const n = look.variants?.length ?? 0;
  if (n === 0) return look.model!;
  const i = spotHash(e) % (n + 1);
  return i === 0 ? look.model! : look.variants![i - 1]!;
}

/** A number from where building `e` stands: the same for it always, different for its neighbours. */
const spotHash = (e: Readonly<Known<BuildingEntity>>): number => Math.abs((Math.floor(e.x) * 73856093) ^ (Math.floor(e.y) * 19349663)) >>> 3;

/** What lies on a tile is laid one way or the other by where it stands: half a turn for every other one. */
const flipOf = (e: Readonly<Known<BuildingEntity>>): number => ((spotHash(e) >> 4) & 1) * Math.PI;
const NO_STATE: Readonly<WorkState> = {};

/** How hurt a building shows, 0 sound .. 1 at its end: from its definition's `damaged` share of what it has built down. */
export function hurtOf(e: Readonly<Known<BuildingEntity>>, damaged: number, hp: number): number {
  const share = e.hp / Math.max(1e-6, hp * Math.max(e.progress, SITE.start));
  return damaged <= 0 ? 0 : Math.min(1, Math.max(0, (damaged - share) / damaged));
}

export function buildingRenderer(): EntityRenderer<Known<BuildingEntity>> {
  const shows = new Map<number, Show>();
  const drawers = new Map<string, WorkDrawer>();
  for (const make of WORK_DRAWERS) {
    const d = make();
    drawers.set(d.kind, d);
  }
  const offs: (() => void)[] = [];
  const view = {} as BuildingView;
  const showOf = (e: Readonly<Known<BuildingEntity>>): Show => {
    let s = shows.get(e.id);
    if (!s) {
      s = { extra: new Float32Array(12), shadow: new Float32Array(64), anim: [0, 0, 0, 0], shake: 0, there: 1 };
      shows.set(e.id, s);
    }
    return s;
  };
  return {
    kind: BUILDING.id,
    attach(ctx) {
      offs.push(
        ctx.sim.events.on("buildingHit", (ev) => {
          const e = ctx.sim.world.get(ev.entityId) as Known<BuildingEntity> | undefined;
          if (e?.kind === BUILDING.id) showOf(e).shake = 1;
        }),
      );
      for (const d of drawers.values()) d.attach?.(ctx);
    },
    update(ctx, frame) {
      for (const d of drawers.values()) d.update?.(ctx, frame);
      const dt = Math.min(frame.realDt, 0.1);
      const soldiers = ctx.sim.state.soldiers;
      for (const e of ctx.sim.world.all(BUILDING)) {
        const cloth = BUILDING_LOOKS.find(e.def)?.canvas !== undefined;
        // (A canvas is followed from the building's first moment, drawn yet or not.)
        const s = cloth ? showOf(e) : shows.get(e.id);
        if (!s) continue;
        if (s.shake > 0) s.shake = s.shake < 0.01 ? 0 : damp(s.shake, 0, SHAKE.settle, dt);
        if (!cloth) continue;
        const def = BUILDINGS.get(e.def);
        const under = soldiers.some((o) => o.alive && inBox(def, e, o.x, o.y) && (o.id === ctx.localId || ctx.visibility.canSeeSoldier(o.x, o.y, eyeHeight(o), o.id)));
        s.there = damp(s.there, under ? SEEN_THROUGH.there : 1, SEEN_THROUGH.rate, dt);
      }
    },
    visible(ctx, e, pose) {
      return hullSeenByEye(ctx, e.owner, e.team, pose.x, pose.y, pose.angle, BUILDINGS.get(e.def).geometry);
    },
    draw(ctx, frame, e, pose, out, cam) {
      const look = BUILDING_LOOKS.find(e.def);
      if (!look) return;
      const def = BUILDINGS.get(e.def);
      const s = showOf(e);
      const whole = e.progress >= 1;
      const x = pose.x;
      const y = pose.y;
      const yaw = pose.angle;
      if (!whole) {
        // The site round it: stakes and tape.
        place(site, x, y, yaw, 0, NO_ANIM2, 0.25);
        drawModel(out, cam, modelRow(look.site), site, BUILDING_ORDER.site);
      }
      const geo = def.geometry;
      // A tile building's tiles are the level's own: what is drawn of it here is what dresses them, if anything.
      const dress = geo.kind === "tile" ? look.dress : undefined;
      if (!look.model || (geo.kind === "tile" && !dress)) return;
      // What lies on its tiles rises with them: drawn that much lower while they are lower; it comes last of all.
      const onTop = geo.kind === "tile" && dress === "top";
      const z = onTop ? e.raised - geo.height : 0;
      if (onTop && e.progress < TOP_FROM) return;
      const built = onTop ? (e.progress - TOP_FROM) / (1 - TOP_FROM) : e.progress;
      const turn = yaw + (look.yaw ?? 0) + (onTop ? flipOf(e) : 0);
      view.e = e;
      view.def = def;
      view.look = look;
      view.x = x;
      view.y = y;
      view.angle = yaw;
      view.whole = whole;
      view.hurt = hurtOf(e, def.damaged, def.hp);
      if (look.shadow.length > 0) shadowOf(out, cam, look, s, x, y, turn, whole ? Infinity : Math.max(SITE.low, geo.height * e.progress));
      // Its uExtra: what is built of it, its side's paint, how charred it is.
      const row = modelRow(variantOf(look, e));
      const ex = s.extra;
      ex[6] = whole ? 0 : Math.max(1, Math.ceil((modelAt(row)?.parts.length ?? 1) * built));
      const paint = teamLook(ctx.sim.state, e.team)?.color ?? NO_TEAM;
      ex[8] = paint[0];
      ex[9] = paint[1];
      ex[10] = paint[2];
      ex[11] = view.hurt * WORN.scorch;
      // What its works move of it.
      const anim = s.anim;
      anim[0] = anim[1] = anim[2] = anim[3] = 0;
      for (let i = 0; i < def.works.length; i++) {
        const work = def.works[i]!;
        drawers.get(work.kind)?.pose?.(ctx, frame, view, work, e.work[i] ?? NO_STATE, anim);
      }
      // (A tile does not rock: what lies on it shivers a little; a frame round it stands.)
      const rock = s.shake > 0 && geo.kind === "object" ? (s.shake * Math.sin(frame.time * SHAKE.rate) * SHAKE.roll) / Math.max(1, geo.width) : 0;
      place(body, x, y, turn, rock, ex, look.contact);
      body.z = z;
      body.floor = onTop ? e.raised : 0;
      body.anim = anim;
      drawModel(out, cam, row, body, BUILDING_ORDER.body);
      // What shows of its hurt: as many parts of its damage as it is hurt.
      if (look.damage && view.hurt > 0 && whole) {
        const drow = modelRow(look.damage);
        const dx = s.damage ?? (s.damage = new Float32Array(12));
        dx[6] = Math.max(1, Math.ceil((modelAt(drow)?.parts.length ?? 1) * view.hurt));
        dx[8] = paint[0];
        dx[9] = paint[1];
        dx[10] = paint[2];
        place(hurt, x, y, turn, 0, dx, 0);
        hurt.z = z;
        hurt.floor = body.floor;
        drawModel(out, cam, drow, hurt, BUILDING_ORDER.body + 0.01);
      }
      const cloth = look.canvas;
      if (cloth && e.progress > cloth.from) {
        const there = s.there + (1 - s.there) * ctx.camera.sky;
        drawCanvas(out, cam, cloth, x, y, yaw, geo.length, geo.width, { there, unrolled: (e.progress - cloth.from) / (1 - cloth.from), torn: view.hurt * WORN.torn, plan: 0, seed: (e.id * 0.618) % 1 });
        if (whole) drawLantern(out, cloth, x, y, darkness(ctx.settings.timeOfDay));
      }
      for (let i = 0; i < def.works.length; i++) {
        const work = def.works[i]!;
        drawers.get(work.kind)?.draw?.(ctx, frame, view, work, e.work[i] ?? NO_STATE, out, cam);
      }
    },
    forget(id) {
      shows.delete(id);
      for (const d of drawers.values()) d.forget?.(id);
    },
    reset() {
      shows.clear();
      for (const d of drawers.values()) d.reset?.();
    },
    held: () => shows.size,
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      for (const d of drawers.values()) d.dispose?.();
    },
  };
}

/** A model's place: on the building's pose, life size, rocked by `roll`, its uExtra `ex`, a contact shadow of `shadow`. */
function place(p: typeof body, x: number, y: number, yaw: number, roll: number, ex: Float32Array, shadow: number): void {
  p.x = x;
  p.y = y;
  p.z = 0;
  p.yaw = yaw;
  p.pitch = 0;
  p.roll = roll;
  p.scale = 1;
  p.anim2 = ex;
  p.baseX = x;
  p.baseY = y;
  p.floor = 0;
  p.shadow = shadow;
}

/** Its sun shadow: the look's capsules, cast along the sun, none of them taller than `top` (what is built). */
function shadowOf(out: Parameters<typeof drawShadow>[0], cam: Parameters<typeof drawShadow>[1], look: BuildingLook, s: Show, x: number, y: number, yaw: number, top: number): void {
  const c = Math.cos(yaw);
  const n = Math.sin(yaw);
  const buf = s.shadow;
  let count = 0;
  for (const cap of look.shadow) {
    if (count >= 8 || Math.min(cap.a.z, cap.b.z) - cap.r > top) continue;
    const k = count * 8;
    buf[k] = x + c * cap.a.x - n * cap.a.y;
    buf[k + 1] = y + n * cap.a.x + c * cap.a.y;
    buf[k + 2] = Math.min(cap.a.z, top);
    buf[k + 3] = cap.r;
    buf[k + 4] = x + c * cap.b.x - n * cap.b.y;
    buf[k + 5] = y + n * cap.b.x + c * cap.b.y;
    buf[k + 6] = Math.min(cap.b.z, top);
    buf[k + 7] = 0;
    count++;
  }
  if (count > 0) drawShadow(out, cam, buf, count, x, y, 0, 1, RING.None, NO_PAINT);
}
