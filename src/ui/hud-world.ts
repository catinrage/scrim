/**
 * World-space HUD draw helpers for ui/game-ui.ts: screen projection, smoke
 * veiling for name tags and radar blips, crosshair placement with hit punch,
 * radar updates, floating tags/numbers, and the debug overlay frame.
 */
import type { Point } from "../client/camera";
import type { DrawLists } from "../client/frame-builder";
import type { Pose } from "../client/interpolate";
import { teamCss } from "../client/looks/team-looks";
import { scopeShows } from "../client/post";
import { livePunch, punchedPoint } from "../client/shown-punch";
import { smokeDisc } from "../client/sight-carve";
import { tagVeil } from "../client/smoke-veil";
import { inPlayBoxUv, isNonStandardAspect } from "../client/view-box";
import type { ClientContext, FrameInfo } from "../client/system";
import { shownPings } from "../client/systems/pings";
import { eyeSight } from "../client/visibility";
import { sightScale } from "../sim/bot-blind";
import { seesInDark } from "../sim/dark-sight";
import { blindness } from "../sim/damage/status";
import type { Known, KnownSoldier } from "../sim/known";
import { CUSTOM_ENTITY_KIND, type CustomEntity } from "../sim/world/custom-entity";
import { extractSyncTables } from "./surface/bridge";
import { eyeHeight } from "../sim/stance";
import { brStateOf } from "../sim/br/types";
import type { RosterRow } from "../sim/state";
import { sightingOf } from "../sim/team-sight";
import { toolsOn } from "../sim/teams/modes";
import { friendly } from "../sim/teams/teams";
import { AIM_HEIGHT } from "../sim/types";
import { ownSoldier } from "../sim/view";
import { bodiesOf, type DebugFlags, type DebugFrame, type DebugOverlay } from "./debug-overlay";
import { type Floaters, tagLightFade, tagOver, type Projector } from "./floaters";
import type { GpuReadout } from "./gpu-readout";
import { absentRows, type RadarContacts, radarLineClear } from "./radar-contacts";
import type { Radar } from "./radar";
import { RAY_LIFE, type UiEvents } from "./ui-events";

/** Keep projected points this far outside the screen (px) before dropping them. */
const SCREEN_MARGIN = 60;
/** No body to outline (the hitboxes are off). */
const NO_BODIES: DebugFrame["bodies"] = [];

/** Per-GameUi reusable scratch buffers so world HUD draws allocate nothing per frame. */
export interface WorldHudScratch {
  /** Who is in the match and out of the state this frame (reused: ui/radar-contacts.ts `absentRows`). */
  readonly absent: RosterRow[];
  readonly pose: Pose;
  readonly tagPose: Pose;
  /** The aim point turned by the local player's punch (reused). */
  readonly punched: Point;
  readonly debugFlags: DebugFlags;
}

export function createWorldHudScratch(): WorldHudScratch {
  return {
    absent: [],
    pose: { x: 0, y: 0, z: 0, angle: 0 },
    tagPose: { x: 0, y: 0, z: 0, angle: 0 },
    punched: { x: 0, y: 0 },
    debugFlags: { hitboxes: false, rays: false, occlusion: false, stats: false },
  };
}

/** World → CSS px on a w × h view (null well off screen, or outside the 16:9 play box in Fog-Masked Fill). */
export function worldProjector(ctx: ClientContext, w: number, h: number): Projector {
  const aspect = ctx.aspect();
  const clipBox = ctx.camera.clipPlayBox && !ctx.camera.override && isNonStandardAspect(aspect);
  return {
    toScreen: (x, y, z) => {
      const p = ctx.camera.worldToScreen(x, y, aspect, z);
      if (clipBox && !inPlayBoxUv(p.x, p.y, aspect)) return null;
      const sx = p.x * w;
      const sy = p.y * h;
      if (sx < -SCREEN_MARGIN || sy < -SCREEN_MARGIN || sx > w + SCREEN_MARGIN || sy > h + SCREEN_MARGIN) return null;
      return { x: sx, y: sy };
    },
  };
}

/**
 * How plainly a soldier at (x, y) shows through smoke, as its tag and blip do (client/smoke-veil.ts):
 * a friend (`friend`) always; anyone else fades with its body and is gone once only a ghost of it shows.
 */
export function hudSmokeVeil(ctx: ClientContext, friend: boolean, x: number, y: number): number {
  const clouds = ctx.sim.world.sightBlockers();
  // Eyes that see heat (thermal: client/visibility.ts) see through it.
  if (clouds.length === 0 || ctx.visibility.heat) return 1;
  const me = ownSoldier(ctx.sim, ctx.localId);
  return tagVeil(clouds, friend, x, y, { cam: ctx.camera.view(), ground: ctx.sim.map, eye: me ?? undefined });
}

/**
 * The local eye sees enemy `s` on this screen now: where the camera looks (a wide window, a scope's push, a
 * lookout — not the sim's 16:9 view), shrunk by a whiteout as the sim shrinks anyone's (`scale`: sightScale),
 * not behind the scope's black, and drawn by the fog of war (eye to eye, not lost in smoke).
 */
export function seesOnScreen(ctx: ClientContext, me: KnownSoldier, s: KnownSoldier, aspect: number, scale: number, out: DrawLists): boolean {
  if (scale <= 0) return false;
  const p = ctx.camera.worldToScreen(s.x, s.y, aspect, AIM_HEIGHT);
  const half = 0.5 * scale;
  if (Math.abs(p.x - 0.5) > half || Math.abs(p.y - 0.5) > half || !scopeShows(out.post, p.x, p.y, aspect)) return false;
  if (!ctx.visibility.enabled && !radarLineClear(ctx.sim.map, ctx.visibility.heat ? [] : ctx.sim.world.sightBlockers(), me, s)) return false;
  return ctx.visibility.canSeeSoldier(s.x, s.y, eyeHeight(s), s.id) && hudSmokeVeil(ctx, friendly(ctx.sim.state, me, s), s.x, s.y) > 0;
}

/**
 * The radar: enemies only while the team sees them (the sim's team sight, or the local eye on this screen), then
 * where they were last seen; washed out by a flashbang's whiteout as the world is.
 */
export function drawRadar(
  ctx: ClientContext,
  frame: FrameInfo,
  me: KnownSoldier,
  out: DrawLists,
  radar: Radar,
  contacts: RadarContacts,
  events: UiEvents,
  scratch: WorldHudScratch,
): void {
  const eye = frame.interp.pose(me.id, me.x, me.y, 0, me.aim, frame.alpha, scratch.pose);
  const st = ctx.sim.state;
  const glare = blindness(me);
  const aspect = ctx.aspect();
  const scale = sightScale(glare);
  const seen = contacts.update({
    soldiers: st.soldiers,
    localId: me.id,
    friendly: (s) => friendly(st, me, s),
    now: st.time,
    sighting: (id) => sightingOf(st, me.team, id),
    mine: (s) => seesOnScreen(ctx, me, s, aspect, scale, out),
    vitals: events.vitals,
    // (Behind a server: whoever is out of sight is out of the state, and keeps its last-seen mark.)
    absent: absentRows(st.roster, st.soldiers, scratch.absent),
  });
  radar.update({
    x: eye.x,
    y: eye.y,
    aim: eye.angle,
    team: me.team,
    friends: seen.friends,
    enemies: seen.enemies,
    ghosts: seen.ghosts,
    pings: ctx.sim.rules.soundPings ? events.pings : [],
    smokes: ctx.visibility.heat ? [] : ctx.sim.world.sightBlockers(),
    fog: ctx.visibility.enabled,
    sight: eyeSight(ctx.sim.rules),
    eyeZ: ctx.visibility.eyeZ,
    glare,
    darkGlare: ctx.settings.reduceFlashes,
    // The team's pings (client/systems/pings.ts): the world markers' list.
    marks: shownPings(),
    sharedEyes: out.fog.sharedEyes,
    ...(() => {
      const br = brStateOf(st);
      if (br) {
        return {
          br: {
            zoneX: br.zone.x,
            zoneY: br.zone.y,
            zoneR: br.zone.radius,
            nextX: br.zone.nextX,
            nextY: br.zone.nextY,
            nextR: br.zone.nextRadius,
            plane: br.plane.active ? br.plane : null,
            airdrops: br.airdrops,
          },
        };
      }
      const storm = extractSyncTables(ctx.sim, me.id).std_storm?.zone as
        | { active?: boolean; x?: number; y?: number; radius?: number; targetX?: number; targetY?: number; targetRadius?: number }
        | undefined;
      if (!storm || !storm.active) return {};
      return {
        br: {
          zoneX: Number(storm.x ?? 0),
          zoneY: Number(storm.y ?? 0),
          zoneR: Number(storm.radius ?? 0),
          nextX: Number(storm.targetX ?? 0),
          nextY: Number(storm.targetY ?? 0),
          nextR: Number(storm.targetRadius ?? 0),
        },
      };
    })(),
    objectives: (() => {
      const list: { x: number; y: number; color: string; shape: string }[] = [];
      for (const e of st.entities) {
        if (e.kind !== CUSTOM_ENTITY_KIND) continue;
        const ce = e as Known<CustomEntity>;
        if (!ce.everywhere && !ctx.visibility.canSee(ce.x, ce.y, ce.z + 0.35)) continue;
        list.push({ x: ce.x, y: ce.y, color: ce.color, shape: ce.shape });
      }
      return list;
    })(),
  });
}

/** Floating soldier name tags and damage numbers, filtered by sight, scope mask, smoke veil, and flash glare. */
export function drawFloaters(
  ctx: ClientContext,
  frame: FrameInfo,
  out: DrawLists,
  me: KnownSoldier | undefined,
  proj: Projector,
  glare: number,
  floaters: Floaters,
  events: UiEvents,
  scratch: WorldHudScratch,
): void {
  const st = ctx.sim.state;
  // Friends' tags where the eye sees them (the local player's side: sim/teams/teams.ts); an enemy has none (ui/floaters.ts `tagOver`)
  // — but under the sandbox's debug view (its operator's, in a mode that has the tools), and for a watcher with no body.
  const friend = (s: KnownSoldier): boolean => me !== undefined && friendly(st, me, s);
  // (Allies' tags are the match's rule: `nameTags`, on unless its host says otherwise.)
  const tagged = (s: KnownSoldier): boolean => friend(s) && ctx.sim.rules.nameTags;
  const foes = me === undefined || (ctx.settings.showFoeTags && !ctx.guest && toolsOn(st));
  // Scoped, what the black hides stays hidden: a tag or number shows only through the circle or the line of fire.
  const aspect = ctx.aspect();
  const seen = (x: number, y: number): boolean => {
    const p = ctx.camera.worldToScreen(x, y, aspect, AIM_HEIGHT);
    return scopeShows(out.post, p.x, p.y, aspect);
  };
  const nightSight = (me !== undefined && seesInDark(me)) || ctx.visibility.heat === true;
  const gloom = st.rules.gloom ?? 0;
  floaters.renderTags(
    ctx.sim.state.soldiers,
    (s) => tagOver({ own: s.id === ctx.localId, friend: tagged(s), foes, seen: () => ctx.visibility.canSeeSoldier(s.x, s.y, eyeHeight(s), s.id) }),
    (s) => frame.interp.pose(s.id, s.x, s.y, 0, s.aim, frame.alpha, scratch.tagPose),
    proj,
    (s, p) => {
      if (!seen(p.x, p.y)) return 0;
      const isFriend = friend(s);
      return hudSmokeVeil(ctx, isFriend, p.x, p.y) * tagLightFade({ friend: isFriend, lit: s.lit, exposure: s.exposure, gloom, nightSight }) * glare;
    },
    events.vitals,
    (s) => teamCss(st, s.team),
  );
  floaters.renderNumbers(events.numbers, ctx.settings.damageNumbers, proj, (n) => seen(n.x, n.y), glare);
}

/** Populate and draw the debug overlay when any debug flag is enabled (otherwise leave it idle). */
export function drawDebug(
  ctx: ClientContext,
  frame: FrameInfo,
  out: DrawLists,
  me: KnownSoldier | undefined,
  w: number,
  h: number,
  debug: DebugOverlay,
  events: UiEvents,
  gpu: GpuReadout,
  scratch: WorldHudScratch,
): void {
  const s = ctx.settings;
  const flags = scratch.debugFlags;
  flags.hitboxes = s.showHitboxes;
  flags.rays = s.showBulletRays;
  flags.occlusion = s.showOcclusion;
  flags.stats = s.showStats;
  if (!flags.hitboxes && !flags.rays && !flags.occlusion && !flags.stats) {
    debug.idle();
    return;
  }
  const aspect = ctx.aspect();
  const eye = me ? frame.interp.pose(me.id, me.x, me.y, 0, me.aim, frame.alpha, scratch.pose) : null;
  const smokes = flags.occlusion ? ctx.sim.world.sightBlockers().map((c) => smokeDisc(c)).filter((d) => d !== null) : [];
  debug.render({
    flags,
    state: ctx.sim.state,
    // The match's bodies through the debug channel, where the game has one; else those the client's state holds.
    bodies: flags.hitboxes ? (ctx.debug?.bodies() ?? bodiesOf(ctx.sim.state.soldiers)) : NO_BODIES,
    map: ctx.sim.map,
    rays: events.rays,
    rayLife: RAY_LIFE,
    eye: eye ? { x: eye.x, y: eye.y, z: ctx.visibility.eyeZ } : null,
    sight: eyeSight(ctx.sim.rules),
    smokes,
    lights: out.lights.requests,
    stats: ctx.stats,
    gpu: gpu.state,
    quality: ctx.settings.graphicsQuality,
    project: (x, y, z) => {
      const p = ctx.camera.worldToScreen(x, y, aspect, z);
      return { x: p.x * w, y: p.y * h };
    },
    width: w,
    height: h,
  });
}

/**
 * On the mouse (no lag), or over the stick's aim point at the height it aims at (client/aim.ts: a grenade's is the
 * floor). A hit's punch moves it where the next round goes — the aim point turned round the soldier — and it eases
 * back with the punch (client/shown-punch.ts).
 */
export function crosshairAt(
  ctx: ClientContext,
  frame: FrameInfo,
  proj: Projector,
  height: number,
  me: KnownSoldier,
  watching: boolean,
  scratch: WorldHudScratch,
): Point | null {
  const input = ctx.input;
  // (Watched, the crosshair is where whoever is followed aimed: the pointer is the viewer's own.)
  const at = input.mouseInside && !watching ? { x: input.mouseX, y: input.mouseY } : proj.toScreen(frame.aim.x, frame.aim.y, height);
  const punch = livePunch(me.id);
  if (!at || punch === 0) return at;
  const body = frame.interp.pose(me.id, me.x, me.y, 0, me.aim, frame.alpha, scratch.pose);
  const turned = punchedPoint(body.x, body.y, frame.aim.x, frame.aim.y, punch, scratch.punched);
  const from = proj.toScreen(frame.aim.x, frame.aim.y, height);
  const to = proj.toScreen(turned.x, turned.y, height);
  if (from && to) {
    at.x += to.x - from.x;
    at.y += to.y - from.y;
  }
  return at;
}
