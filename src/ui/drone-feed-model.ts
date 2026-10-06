/**
 * What the drone feed's HUD shows (docs/tracks/drone.md; ui/drone-feed.ts draws it): the local player's drone as its
 * view has it this frame (client/systems/drone-view.ts `feedOf`) and the sim, read — never written:
 *
 * - its battery (share and seconds), its link (bars, the distance back to the pilot), its height and the height it
 *   holds, its heading (the compass), its speed, what is in its clamp and whether it may drop;
 * - on the screen: the point under it (the nadir), where a grenade let go of now would strike and how long it falls
 *   (sim/drone/drop.ts `dropArc`), its pilot (on screen, or an arrow at the edge toward it), and a bracket round each
 *   enemy its camera sees now (sim/drone/spot.ts `droneSees`: what it spots for the team);
 * - its warnings: the link weak or going, the battery low, the pilot's body hit, nothing left to drop;
 * - its camera's mode (N cycles it: off, night vision, thermal).
 */
import type { Camera } from "../client/camera";
import type { Interpolator, Pose } from "../client/interpolate";
import type { FeedState } from "../client/systems/drone-view";
import { DRONES } from "../sim/content";
import { dropArc } from "../sim/drone/drop";
import type { FeedMode } from "../sim/drone/feed";
import { CONTROLLER_Z } from "../sim/drone/flight";
import { linkOf, linkView, radioReach } from "../sim/drone/link";
import { droneSees } from "../sim/drone/spot";
import type { DroneEntity } from "../sim/drone/types";
import { ownSoldier, type SimView } from "../sim/view";
import { bodyTop } from "../sim/stance";
import { hostile } from "../sim/teams/teams";
import { PROJECTILE, predictStrike } from "../sim/projectiles/projectile";
import type { Known } from "../sim/known";

/** A point on the screen (CSS px). */
export interface ScreenPoint {
  x: number;
  y: number;
}

/** A grenade the pilot let go of, falling: where it is now and where it will strike (px), in how long (s). */
export interface FeedFall extends ScreenPoint {
  hit: ScreenPoint;
  t: number;
}

export interface FeedTarget extends ScreenPoint {
  id: number;
  /** Half the bracket's size (px) and the distance from the drone (m). */
  r: number;
  dist: number;
}

export interface DroneFeedModel {
  /** 0..1: how far the feed is up (the HUD fades in with it). */
  up: number;
  name: string;
  /** Seconds since the feed came up (the REC's timecode). */
  time: number;
  battery: number;
  batterySeconds: number;
  /** 0..1 and 0..5 bars; the distance back to its pilot (m); its reach now (m, walls taken off). */
  signal: number;
  bars: number;
  pilotDist: number;
  reach: number;
  /** Its height over the ground under it, and the height it holds (m). */
  alt: number;
  altWant: number;
  altMin: number;
  altMax: number;
  /** Compass bearing it faces (degrees, 0 north, clockwise); its speed (m/s). */
  heading: number;
  speed: number;
  bombs: number;
  bombsMax: number;
  /** Its airframe: hit points left (0..1). */
  hull: number;
  /** Its clamp may let one go now. */
  ready: boolean;
  /** The point under it, where a drop would strike (and in how long), its pilot, what it sees. */
  nadir: ScreenPoint;
  impact: (ScreenPoint & { t: number }) | null;
  pilot: { x: number; y: number; on: boolean; angle: number };
  targets: FeedTarget[];
  falling: FeedFall[];
  warnings: string[];
  /** The link's static (0..1): the HUD flickers with it. */
  static: number;
  /** Its feed's night vision is on (N): the HUD's NV chip. */
  nv: boolean;
  /** Its camera's mode (N cycles off → night vision → thermal): the chip's word and colour. */
  camera: FeedMode;
}

/** Below this share of battery, a warning. */
export const LOW_BATTERY = 0.2;
/** Seconds after the pilot's body is hit that its warning shows. */
const HIT_SHOWS = 1.6;
/** How far in from the screen's edge the pilot's arrow sits (px). */
const EDGE = 46;

const link = linkView();
const seen: Pose = { x: 0, y: 0, z: 0, angle: 0 };
const probe = { x: 0, y: 0, z: 0 } as Known<DroneEntity>;

/** The feed's HUD for `f` on a `w` × `h` view (CSS px), or null when there is no feed. */
export function droneFeedModel(sim: SimView, f: FeedState | null, localId: number, camera: Camera, aspect: number, w: number, h: number, interp: Interpolator, alpha: number): DroneFeedModel | null {
  if (!f || f.up <= 0.01) return null;
  const e = f.e;
  const def = DRONES.get(e.def);
  const p = f.pose;
  const me = ownSoldier(sim, localId);
  const toScreen = (x: number, y: number, z: number): ScreenPoint => {
    const s = camera.worldToScreen(x, y, aspect, z);
    return { x: s.x * w, y: s.y * h };
  };
  const ground = sim.map.groundAt(p.x, p.y);
  // The link (the sim's own reckoning, from the pilot's controller).
  const z = e.station >= 0 ? CONTROLLER_Z.stand : CONTROLLER_Z.kneel;
  if (me) linkOf(sim.map, def, me.x, me.y, z, p.x, p.y, p.z, link, radioReach(sim.state.env));
  // Where a drop would strike now, and how long it falls.
  const arc = dropArc(sim.map, def, p.x, p.y, p.z, e.vx, e.vy);
  const impact = arc.struck ? { ...toScreen(arc.end.x, arc.end.y, arc.end.z), t: (arc.points.length - 1) / 64 } : null;
  // Its pilot: on the screen, or an arrow at its edge.
  const pilot = { x: w / 2, y: h / 2, on: false, angle: 0 };
  if (me) {
    const at = toScreen(me.x, me.y, 1);
    pilot.on = at.x > EDGE && at.x < w - EDGE && at.y > EDGE && at.y < h - EDGE;
    pilot.angle = Math.atan2(at.y - h / 2, at.x - w / 2);
    if (pilot.on) {
      pilot.x = at.x;
      pilot.y = at.y;
    } else {
      // Where the line from the middle to it leaves the screen (inset).
      const dx = Math.cos(pilot.angle);
      const dy = Math.sin(pilot.angle);
      const k = Math.min((w / 2 - EDGE) / Math.max(1e-6, Math.abs(dx)), (h / 2 - EDGE) / Math.max(1e-6, Math.abs(dy)));
      pilot.x = w / 2 + dx * k;
      pilot.y = h / 2 + dy * k;
    }
  }
  // What its camera sees of the enemy: a bracket round each (the pilot's side's enemies).
  const targets: FeedTarget[] = [];
  if (me) {
    probe.x = p.x;
    probe.y = p.y;
    probe.z = p.z;
    const clouds = sim.world.sightBlockers();
    for (const s of sim.state.soldiers) {
      if (!s.alive || !hostile(sim.state, me, s)) continue;
      if (!droneSees(sim.map, clouds, sim.rules, def, probe, s)) continue;
      interp.pose(s.id, s.x, s.y, s.crouch, s.aim, alpha, seen);
      const top = toScreen(seen.x, seen.y, bodyTop(s));
      const foot = toScreen(seen.x, seen.y, 0);
      const pxPerM = Math.abs(toScreen(seen.x + 1, seen.y, 0).x - foot.x);
      targets.push({ id: s.id, x: (top.x + foot.x) / 2, y: (top.y + foot.y) / 2, r: Math.max(12, pxPerM * 0.55), dist: Math.hypot(s.x - p.x, s.y - p.y, p.z - 1) });
    }
  }
  // Its grenades on their way down: where each is, and where and when it strikes (the sim's own prediction).
  const falling: FeedFall[] = [];
  for (const b of sim.world.all(PROJECTILE)) {
    if (b.owner !== localId || b.def !== def.bomb) continue;
    const strike = predictStrike(sim, b);
    if (!strike) continue;
    interp.pose(b.id, b.x, b.y, b.z, b.angle, alpha, seen);
    falling.push({ ...toScreen(seen.x, seen.y, seen.z), hit: toScreen(strike.x, strike.y, strike.z), t: Math.max(0, strike.t - b.age) });
  }
  const battery = e.battery / def.battery;
  const warnings: string[] = [];
  if (e.beyond > 0 || link.distance > link.reach) warnings.push("Link lost — turn back");
  else if (e.signal < 0.45) warnings.push("Signal weak");
  // The weather cuts the reach (a storm, a blizzard: sim/weather-mix.ts RADIO): said while it takes a tenth or more.
  if (link.weather < 0.9) warnings.push(`Interference — reach ${Math.round(link.weather * 100)} %`);
  if (battery < LOW_BATTERY) warnings.push("Low battery — return");
  if (e.hp < e.maxHp * 0.5) warnings.push("Airframe damaged");
  const hit = me?.lastHit;
  if (me && hit && (sim.state.tick - hit.tick) / 64 < HIT_SHOWS) warnings.push("Your soldier is hit");
  return {
    up: f.up,
    name: def.name,
    time: f.since,
    battery,
    batterySeconds: e.battery,
    signal: e.signal,
    bars: Math.max(0, Math.min(5, Math.ceil(e.signal * 5 - 0.05))),
    pilotDist: link.distance,
    reach: link.reach,
    alt: p.z - ground,
    altWant: e.alt,
    altMin: def.minAlt,
    altMax: def.maxAlt,
    heading: (((p.angle + Math.PI / 2) * 180) / Math.PI + 720) % 360,
    speed: Math.hypot(e.vx, e.vy),
    bombs: e.bombs,
    bombsMax: def.bombs,
    hull: e.hp / Math.max(1, e.maxHp),
    ready: e.bombs > 0 && e.dropIn <= 0,
    nadir: toScreen(p.x, p.y, ground),
    impact,
    pilot,
    targets,
    falling,
    warnings,
    static: f.static,
    nv: f.nv,
    camera: f.thermal ? "thermal" : f.nv ? "nv" : "off",
  };
}
