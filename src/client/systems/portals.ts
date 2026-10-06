/**
 * The portal gun's client system (docs/tracks/portal.md): portals' windows,
 * the bolts in flight, and what the portals' events look like
 * (client/systems/portal-effects.ts). The portals themselves are drawn by
 * their renderer (client/renderers/portal.ts).
 *
 * Windows: every frame, for each way through a linked pair whose near end's
 * window is on screen — the nearest MAX_WINDOWS to the camera — it asks for
 * a view of the far end's window (`ctx.subViews`, client/sub-views.ts): a
 * camera over it, the fog of war's eye at the far end's peek point
 * (sim/portals/sight.ts: the rule the fog of war, team sight and the bots
 * share), shown as far as the local eye sees the near window's spot, eased.
 * The renderer draws each view first, then lays it on the floor in front of
 * the near end (render/portal-views.ts).
 *
 * Registers `__scrim.ext.portals`: `stats()` (windows asked for, bolts drawn,
 * effect lights and ripples alive), `pairs()` (the linked pairs), `portals()`
 * and `windows(on)` (ask for windows or not: their cost, `portal-perf`).
 */
import type { RGB } from "../../core/math";
import { PROJECTILES } from "../../sim/content";
import { PROJECTILE, type ProjectileEntity } from "../../sim/projectiles/projectile";
import { PORTAL } from "../../sim/portals/portal";
import { peekX, peekY, seesWindow } from "../../sim/portals/sight";
import { links, type Link } from "../../sim/portals/transit";
import type { PortalEntity } from "../../sim/portals/types";
import { EYE_HEIGHT } from "../../sim/types";
import { registerDebug } from "../debug-ext";
import type { Pose } from "../interpolate";
import { endLook, type PortalEndLook } from "../looks/portal/looks";
import { OPEN } from "../renderers/portal";
import { MAX_WINDOWS, type WindowRequest } from "../sub-views";
import type { ClientContext, ClientSystem, FrameInfo } from "../system";
import { eyeSight } from "../visibility";
import { TimedLights, TimedShocks } from "./effects-core";
import { boltTrail, drawBolt, onFire, onFizzle, onOpen, onTransit, type PortalFx } from "./portal-effects";
import type { Known } from "../../sim/known";

/** The end a projectile opens when it is a portal bolt (its `portal` payload), else null. */
export function boltEnd(def: string): number | null {
  const payload = PROJECTILES.find(def)?.payload;
  return payload?.kind === "portal" ? payload.end : null;
}

/** A window's view reaches this far past its half ellipse (m): the swirl at its rim samples a little outside it. */
const VIEW_MARGIN = 0.35;
/** How fast a window's view fades in and out as its spot comes into or goes out of sight (1/s). */
const SHOW_RATE = 6;
/** The local player's own passage washes the screen in the far end's colour, fading at this rate (1/s). */
const WASH = { amount: 0.28, fade: 4.5 } as const;

/** Window `w`: a lone portal's (or one past the budget): no view, only its swirl. */
function lone(w: WindowRequest, a: Known<PortalEntity>, look: PortalEndLook, open: number): void {
  w.live = false;
  w.x = w.fromX = a.x;
  w.y = w.fromY = a.y;
  w.nx = w.fromNx = a.nx;
  w.ny = w.fromNy = a.ny;
  w.reach = a.reach;
  w.wide = a.wide;
  w.rim = look.rim;
  w.core = look.core;
  w.open = open;
  w.shows = 0;
  w.seed = (a.id % 97) / 97;
}

/** How far a portal has opened by `time` (0..1). */
const openOf = (p: Known<PortalEntity>, time: number): number => {
  const t = Math.min(1, Math.max(0, (time - p.since) / OPEN));
  return t * t * (3 - 2 * t);
};

export function portalSystem(): ClientSystem {
  const lights = new TimedLights();
  const shocks = new TimedShocks();
  let fx: PortalFx | null = null;
  /** Where each bolt's trail was last laid (by id). */
  const trails = new Map<number, { x: number; y: number; z: number }>();
  /** Each window's view, eased in and out (by its near end's id). */
  const shows = new Map<number, number>();
  const candidates: { a: Known<PortalEntity>; l: Link | null; d: number }[] = [];
  /** The live windows asked for this frame (by near end's id): one not asked for last frame starts afresh. */
  const asked = new Set<number>();
  const pose: Pose = { x: 0, y: 0, z: 0, angle: 0 };
  let wash = 0;
  let washColor: RGB = [0, 0, 0];
  let bolts = 0;
  /** Windows are asked for (a debug switch, `__scrim.ext.portals.windows(on)`: their cost measured against none). */
  let windowsOn = true;
  const offs: (() => void)[] = [];

  /**
   * Every portal's window on screen this frame, nearest first: the nearest MAX_WINDOWS of a linked pair asked for as
   * live views of their far ends, the rest (and lone portals) swirling.
   */
  function askWindows(ctx: ClientContext, frame: FrameInfo): void {
    const views = ctx.subViews;
    const all = ctx.sim.world.all(PORTAL);
    if (!views || all.length === 0) return;
    const pairs = links(ctx.sim.world);
    const cam = ctx.camera.view();
    const hw = (cam.viewHeight * ctx.aspect()) / 2 + 1;
    const hh = cam.viewHeight / 2 + 1;
    candidates.length = 0;
    for (const a of all) {
      // The window's box in plan: `wide` along the face either side, `reach` out from it.
      const cx = a.x + a.nx * (a.reach / 2);
      const cy = a.y + a.ny * (a.reach / 2);
      const ex = a.nx !== 0 ? a.reach / 2 : a.wide;
      const ey = a.nx !== 0 ? a.wide : a.reach / 2;
      if (Math.abs(cx - cam.x) > hw + ex || Math.abs(cy - cam.y) > hh + ey) continue;
      candidates.push({ a, l: pairs.find((l) => l.from === a) ?? null, d: Math.hypot(cx - cam.x, cy - cam.y) });
    }
    candidates.sort((p, q) => p.d - q.d);
    const vis = ctx.visibility;
    const map = ctx.sim.map;
    const clouds = ctx.sim.world.sightBlockers();
    const sight = eyeSight(ctx.sim.rules);
    let live = 0;
    asked.clear();
    for (const { a, l } of candidates) {
      const look = endLook(a.end);
      if (!l || live >= MAX_WINDOWS) {
        // A lone portal (or one past the budget): its window swirls.
        views.add((w) => {
          lone(w, a, look, openOf(a, frame.time));
        }, 0);
        continue;
      }
      live++;
      asked.add(a.id);
      const b = l.to;
      const see = !vis.enabled || seesWindow(map, clouds, a, vis.eyeX, vis.eyeY, vis.eyeZ, sight) ? 1 : 0;
      const was = shows.get(a.id) ?? see;
      const k = Math.min(1, frame.realDt * SHOW_RATE);
      const shown = was + (see - was) * k;
      shows.set(a.id, shown);
      const half = Math.max(a.wide, a.reach / 2) + VIEW_MARGIN;
      views.add((w) => {
        w.live = true;
        w.x = a.x;
        w.y = a.y;
        w.nx = a.nx;
        w.ny = a.ny;
        w.fromX = b.x;
        w.fromY = b.y;
        w.fromNx = b.nx;
        w.fromNy = b.ny;
        w.reach = a.reach;
        w.wide = a.wide;
        w.rim = look.rim;
        w.core = look.core;
        w.open = Math.min(openOf(a, frame.time), openOf(b, frame.time));
        w.shows = shown;
        w.seed = (a.id % 97) / 97;
        w.camX = b.x + b.nx * (a.reach / 2);
        w.camY = b.y + b.ny * (a.reach / 2);
        w.viewHeight = half * 2;
        w.eyeX = peekX(b);
        w.eyeY = peekY(b);
        w.eyeZ = EYE_HEIGHT;
        w.aim = Math.atan2(b.ny, b.nx);
        w.hide = b.id;
      }, 1.5);
    }
    // A window off screen (or past the budget) forgets how far it showed: back on screen it starts where the eye is.
    for (const id of shows.keys()) if (!asked.has(id)) shows.delete(id);
  }

  /** What a restart, or a new round, takes (client/round-clean.ts): the lights, the shocks, the trails, the windows' show, the wash. */
  const clear = (): void => {
    lights.clear();
    shocks.clear();
    trails.clear();
    shows.clear();
    wash = 0;
  };
  return {
    name: "portals",
    attach(ctx) {
      const env: PortalFx = { ctx, lights, shocks };
      fx = env;
      const ev = ctx.sim.events;
      const endOf = (id: number): number => (ctx.sim.world.get(id) as Known<PortalEntity> | undefined)?.end ?? 0;
      offs.push(
        ev.on("launch", (e) => {
          const end = boltEnd(e.def);
          if (end !== null) onFire(env, e, end);
        }),
        ev.on("portal", (e) => onOpen(env, e)),
        ev.on("portalFizzle", (e) => onFizzle(env, e)),
        ev.on("transit", (e) => {
          const to = endOf(e.to);
          const local = e.what === "soldier" && e.id === ctx.localId;
          onTransit(env, e, endOf(e.from), to, local);
          // A bolt through a portal: its trail runs on to the face it went into and starts again at the other.
          const last = trails.get(e.id);
          const bolt = last ? boltEnd((ctx.sim.world.get(e.id) as Known<ProjectileEntity> | undefined)?.def ?? "") : null;
          if (last && bolt !== null) {
            boltTrail(env, { x: e.x, y: e.y, z: e.z }, bolt, last);
            trails.set(e.id, { x: e.x2, y: e.y2, z: e.z2 });
          }
          if (!local) return;
          wash = 1;
          washColor = endLook(to).light;
        }),
        ev.on("entityEnd", (e) => {
          trails.delete(e.entityId);
          shows.delete(e.entityId);
        }),
        ev.on("reset", clear),
      );
      registerDebug("portals", {
        stats: () => ({ windows: ctx.subViews?.windows.length ?? 0, bolts, lights: lights.count, shocks: shocks.count }),
        pairs: () => links(ctx.sim.world).map((l) => ({ from: l.from.id, to: l.to.id, end: l.from.end, owner: l.from.owner, x: l.from.x, y: l.from.y, nx: l.from.nx, ny: l.from.ny })),
        portals: () => ctx.sim.world.all(PORTAL).map((p) => ({ id: p.id, owner: p.owner, end: p.end, x: p.x, y: p.y, nx: p.nx, ny: p.ny })),
        windows: (on: boolean = true) => (windowsOn = on),
      });
    },
    update(ctx, frame) {
      lights.update(frame.dt);
      shocks.update(frame.dt);
      wash = Math.max(0, wash - WASH.fade * frame.realDt);
      if (fx && frame.dt > 0) {
        for (const p of ctx.sim.world.all(PROJECTILE)) {
          const end = boltEnd(p.def);
          if (end === null) continue;
          const last = trails.get(p.id);
          if (last) boltTrail(fx, p, end, last);
          trails.set(p.id, { x: p.x, y: p.y, z: p.z });
        }
      }
      if (windowsOn) askWindows(ctx, frame);
    },
    draw(ctx, frame, out) {
      lights.draw(out.lights);
      shocks.draw(out.shocks);
      bolts = 0;
      if (fx) {
        for (const p of ctx.sim.world.all(PROJECTILE)) {
          const end = boltEnd(p.def);
          if (end === null) continue;
          frame.interp.pose(p.id, p.x, p.y, p.z, p.angle, frame.alpha, pose);
          drawBolt(fx, out, p as Known<ProjectileEntity>, pose, end);
          bolts++;
        }
      }
      if (wash > 0) {
        const f = out.post.flash;
        const k = wash * wash * WASH.amount;
        f[0] = Math.max(f[0], washColor[0] * 0.3);
        f[1] = Math.max(f[1], washColor[1] * 0.3);
        f[2] = Math.max(f[2], washColor[2] * 0.3);
        f[3] = Math.max(f[3], k);
      }
    },
    clearRound: clear,
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
    },
  };
}
