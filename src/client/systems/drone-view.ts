/**
 * The pilot's view (docs/tracks/drone.md): while the local player flies a drone (a remote seat), the camera leaves its
 * soldier for the drone — gliding over as it climbs off its spot — and, once it is up, the screen is its camera's feed:
 *
 * - the camera follows the drone, a wider view the higher it flies, leaning toward the pointer to look ahead;
 * - the local eye is the drone's camera (the fog of war and what is drawn: client/visibility.ts `sky`): roofs, palm
 *   crowns and dense smoke hide what is under them, and roofs show solid (the roof layer's `sky`);
 * - the feed's look over everything (glsl/post.ts `droneFeed`): sensor noise, the colour split, scanlines; the
 *   static rising as the link weakens (its `signal`); a camera's gain lifting the night; a flash of snow as the feed
 *   comes up, and a burst of it as the link is lost — then back to the soldier. What the soldier's own eyes wear (night
 *   vision, a mask, gas, fire) is not the feed's: those looks are off while it is up;
 * - the feed's own night vision (N while flying: the drone's `nv`, sim/drone/fly.ts): the soldier's night-vision look
 *   (glsl/post.ts nightVision — green phosphor, the dark amplified, grain, lights blooming; no tube's round field on a
 *   camera) inside the feed's, a flare as it comes on, the camera's own gain off meanwhile;
 * - its thermal camera (N again: the drone's `thermal`): the thermal goggles' view (glsl/post.ts thermalView — heat,
 *   not light, smoke all but gone: client/systems/thermal.ts) inside the feed's, its calibration's flash as it comes on.
 *
 * `feedOf(ctx)` is what the HUD reads (ui/drone-feed.ts). Registers `__scrim.ext.drone` (see client/drone-debug.ts).
 */
import { DRONE } from "../../sim/drone/drone";
import { CLEAR_HEIGHT } from "../../sim/drone/flight";
import type { DroneEntity } from "../../sim/drone/types";
import { LOOK_AHEAD, LOOK_AHEAD_MAX, type Point } from "../camera";
import { footViewHeight } from "../view-box";
import type { Pose } from "../interpolate";
import { DRONE_LOOKS, type DroneLook } from "../looks/drone-looks";
import { darkness } from "../sky";
import type { ClientContext, ClientSystem, FrameInfo } from "../system";
import { registerDebug } from "../debug-ext";
import { NV_BLOOM_THRESHOLD } from "./kit-view";
import { FeedDropouts, weatherStatic } from "./feed-dropout";
import { radioReach } from "../../sim/drone/link";
import type { Known, Own } from "../../sim/known";
import { ownSoldier, ownThing } from "../../sim/view";

/** What the local player's drone feed is now (null: it flies none). */
export interface FeedState {
  /** Its drone — its pilot's: its battery, its link and its camera with it (sim/known.ts `Own`) —, and how it looks. */
  e: Own<DroneEntity>;
  look: DroneLook;
  /** Where it is between ticks. */
  pose: Pose;
  /** 0..1: the feed is up (it eases in as the drone climbs clear, and out as it lands). */
  up: number;
  /** The link's static, 0..1 (eased), and seconds since the feed came up. */
  static: number;
  since: number;
  /** Its night vision is on (the drone's `nv`), and how far the view shows it, 0..1 (eased). */
  nv: boolean;
  nvShown: number;
  // appended (thermal goggles: the feed's thermal camera)
  /** Its camera is in thermal (the drone's `thermal`), and how far the view shows it, 0..1 (eased). */
  thermal: boolean;
  thermalShown: number;
}

/**
 * Seconds the feed takes to come up and the snow's flash as it does; the burst of snow as the link is lost; how fast
 * its night vision follows the switch (1/s) and how long its warm-up flare lasts (s).
 */
export const FEED = { rise: 0.35, flash: 0.28, cut: 0.7, nvFollow: 16, nvFlare: 0.4, thermalFlare: 0.3 } as const;

let current: FeedState | null = null;

/** The local player's drone feed now (null: it flies none): the HUD's and the audio's. */
export const feedOf = (): FeedState | null => current;

let cutLeft = 0;
/** Seconds left of the snow after the local player's link was lost (0: none): the HUD's "signal lost". */
export const feedCutOf = (): number => cutLeft;

/** The drone the local player flies now, seated (null: none): as its pilot knows it. */
export function pilotedDrone(ctx: Pick<ClientContext, "sim" | "localId">): Own<DroneEntity> | null {
  const me = ownSoldier(ctx.sim, ctx.localId);
  if (!me?.alive || me.seat < 0) return null;
  const e = ctx.sim.world.get(me.seat);
  return e?.kind === DRONE.id ? (ownThing<DroneEntity>(e as Known<DroneEntity>, me) ?? null) : null;
}

/** The drone is up where its feed shows (flying, or climbing clear of the blocks). */
export const feedShows = (e: Readonly<Known<DroneEntity>>): boolean => e.mode === "fly" || (e.mode === "launch" && e.z > CLEAR_HEIGHT);

export function droneViewSystem(): ClientSystem {
  const pose: Pose = { x: 0, y: 0, z: 0, angle: 0 };
  const follow: Point = { x: 0, y: 0 };
  const eye = { x: 0, y: 0, z: 0 };
  let active = false;
  let up = 0;
  let noise = 0;
  let since = 0;
  /** Seconds of the cut's snow left (the link lost), and of the feed's coming-up flash. */
  let cut = 0;
  let flash = 0;
  /** Its night vision: on last frame, shown (eased), seconds of its warm-up flare left. */
  let nvWas = false;
  let nvShown = 0;
  let nvFlare = 0;
  /** Its thermal camera: on last frame, shown (eased), seconds of its calibration's flash left. */
  let thermalWas = false;
  let thermalShown = 0;
  let thermalFlare = 0;
  /** The picture dropping out near the edge of the link (feed-dropout.ts): out this frame. */
  const dropouts = new FeedDropouts();
  let dropped = false;
  const offs: (() => void)[] = [];

  const release = (ctx: ClientContext): void => {
    const cam = ctx.camera;
    cam.follow = null;
    cam.eye = null;
    cam.sky = 0;
    cam.baseViewHeight = footViewHeight(ctx.settings.viewHeight, ctx.sim.state, ctx.visibility.enabled);
    cam.baseHeight = ctx.settings.cameraHeight;
    cam.lookAhead = LOOK_AHEAD;
    cam.lookAheadMax = LOOK_AHEAD_MAX;
    active = false;
  };

  return {
    name: "drone-view",
    attach(ctx) {
      registerDebug("drone", {
        /** The local player's feed now (null: it flies nothing). */
        feed: () => (current ? { id: current.e.id, mode: current.e.mode, x: current.pose.x, y: current.pose.y, z: current.pose.z, up: current.up, static: current.static, signal: current.e.signal, battery: current.e.battery, bombs: current.e.bombs, hp: current.e.hp, nv: current.nv, thermal: current.thermal } : null),
        /** Every drone in the world. */
        drones: () => ctx.sim.world.all(DRONE).map((e) => ({ id: e.id, def: e.def, mode: e.mode, x: e.x, y: e.y, z: e.z, pilot: e.seats[0] ?? -1, owner: e.owner, battery: e.battery, bombs: e.bombs, hp: e.hp, signal: e.signal, station: e.station })),
      });
      offs.push(
        ctx.sim.events.on("drone", (e) => {
          // The link lost (shot down, out of reach, flat) while the local player flew it: a burst of snow.
          if (e.pilotId === ctx.localId && (e.what === "down" || e.what === "lost" || e.what === "flat")) cut = FEED.cut;
        }),
        ctx.sim.events.on("reset", () => {
          cut = 0;
          flash = 0;
          up = 0;
        }),
      );
    },
    update(ctx: ClientContext, frame: FrameInfo) {
      const dt = frame.realDt;
      cut = Math.max(0, cut - dt);
      cutLeft = cut;
      flash = Math.max(0, flash - dt);
      nvFlare = Math.max(0, nvFlare - dt);
      thermalFlare = Math.max(0, thermalFlare - dt);
      const e = pilotedDrone(ctx);
      if (!e) {
        if (active) release(ctx);
        dropouts.reset();
        dropped = false;
        up = Math.max(0, up - dt / FEED.rise);
        current = null;
        nvWas = false;
        nvShown = 0;
        thermalWas = false;
        thermalShown = 0;
        return;
      }
      const nv = e.nv === true;
      if (nv && !nvWas) nvFlare = FEED.nvFlare;
      nvWas = nv;
      nvShown += ((nv ? 1 : 0) - nvShown) * Math.min(1, dt * FEED.nvFollow);
      const thermal = e.thermal === true;
      if (thermal && !thermalWas) thermalFlare = FEED.thermalFlare;
      thermalWas = thermal;
      thermalShown += ((thermal ? 1 : 0) - thermalShown) * Math.min(1, dt * FEED.nvFollow);
      const look = DRONE_LOOKS.get(e.def);
      frame.interp.pose(e.id, e.x, e.y, e.z, e.angle, frame.alpha, pose);
      const shows = feedShows(e);
      if (shows && up === 0) {
        flash = FEED.flash;
        since = 0;
      }
      up = shows ? Math.min(1, up + dt / FEED.rise) : Math.max(0, up - dt / FEED.rise);
      since += dt;
      // The static follows the link, a little eased (the feed's own breakup flickers on top in the shader), and the
      // weather grains it wherever the drone is; near the link's edge the picture drops out now and then.
      const want = Math.max(Math.pow(1 - e.signal, 1.6), weatherStatic(radioReach(ctx.sim.state.env)));
      dropped = shows && dropouts.step(e.signal, dt);
      noise += (want - noise) * Math.min(1, dt * 10);
      // The camera: on the drone, wider the higher it flies (from its cruise), leaning to look ahead.
      const cam = ctx.camera;
      const s = ctx.settings;
      follow.x = pose.x;
      follow.y = pose.y;
      cam.follow = follow;
      eye.x = pose.x;
      eye.y = pose.y;
      eye.z = pose.z;
      cam.eye = eye;
      cam.sky = up;
      const footH = footViewHeight(s.viewHeight, ctx.sim.state, ctx.visibility.enabled);
      const view = footH + (look.feed.view + (pose.z - 10) * look.feed.widen - footH) * smooth(up);
      cam.baseViewHeight = view;
      cam.baseHeight = s.cameraHeight * (view / footH);
      cam.lookAhead = LOOK_AHEAD + (look.feed.lean - LOOK_AHEAD) * up;
      cam.lookAheadMax = LOOK_AHEAD_MAX + (look.feed.leanMax - LOOK_AHEAD_MAX) * up;
      active = true;
      current = { e, look, pose, up, static: noise, since, nv, nvShown, thermal, thermalShown };
    },
    draw(ctx, _frame, out) {
      const p = out.post;
      if (cut > 0) p.feedCut = Math.max(p.feedCut ?? 0, Math.min(1, cut / (FEED.cut * 0.6)));
      const f = current;
      if (!f) return;
      const k = smooth(f.up);
      p.feed = Math.max(p.feed ?? 0, k);
      p.feedStatic = Math.max(p.feedStatic ?? 0, f.static);
      // The camera's gain lifts the night — not through its night vision, which amplifies the dark itself.
      p.feedGain = Math.max(p.feedGain ?? 0, (f.look.feed.nightGain - 1) * darkness(ctx.settings.timeOfDay) * k * Math.max(0, 1 - f.nvShown - f.thermalShown));
      if (flash > 0) p.feedCut = Math.max(p.feedCut ?? 0, (flash / FEED.flash) * 0.85);
      if (dropped) p.feedCut = Math.max(p.feedCut ?? 0, 0.8 * k);
      // The feed is a screen, not the soldier's eyes: what those wear does not show on it.
      if (k > 0.5) {
        p.nv = 0;
        p.nvFlare = 0;
        p.thermal = 0;
        p.thermalFlare = 0;
        p.mask = 0;
        p.gas = 0;
        p.burn = 0;
        p.bloomThreshold = 1;
      }
      // Its own night vision: the tube's picture inside the feed's look, lights blooming hard, a flare as it comes on.
      const v = f.nvShown * k;
      if (v > 0.001) {
        p.nv = Math.max(p.nv ?? 0, v);
        p.bloomThreshold = Math.min(p.bloomThreshold ?? 1, 1 + (NV_BLOOM_THRESHOLD - 1) * v);
        if (nvFlare > 0) p.nvFlare = Math.max(p.nvFlare ?? 0, (nvFlare / FEED.nvFlare) ** 2 * 0.6 * k);
      }
      // Its thermal camera: the thermal view inside the feed's look, its calibration's flash as it comes on.
      const tv = f.thermalShown * k;
      if (tv > 0.001) {
        p.thermal = Math.max(p.thermal ?? 0, tv);
        if (thermalFlare > 0) p.thermalFlare = Math.max(p.thermalFlare ?? 0, (thermalFlare / FEED.thermalFlare) ** 2 * 0.8);
      }
    },
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      current = null;
    },
  };
}

const smooth = (t: number): number => {
  const k = Math.max(0, Math.min(1, t));
  return k * k * (3 - 2 * k);
};
