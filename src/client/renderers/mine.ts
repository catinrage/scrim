/**
 * The `mine` kind's renderer (ROADMAP Phase 5): each mine drawn with its
 * look's model (MINE_LOOKS, by its definition) where it lies — an AP mine or
 * an AT plate sunk into the dirt so only its top and fuze show, a tripwire's
 * box on its wall facing out along its beam — larger than life by its look's
 * scale so it reads from the camera's height.
 *
 * - **Who sees it**: its own side always, ringed in its team's colour on the
 *   ground; an enemy only once its team knows where it is (sim/deployables/
 *   spotting.ts: close by, or seen by a teammate) and the eye can see it —
 *   then with a faint warning ring. A tripwire hides nothing: its box and its
 *   beam are there for anyone who looks.
 * - **Its LED**: blinking fast while it arms, a short blink every so often
 *   once armed (client-side clocks from `mineArmed`).
 * - **Set off**: a bounding charge pops out of the ground and leaps to waist
 *   height, tumbling (the sim's leap, eased the same way from `mineTrip`);
 *   the rest just blink fast until they go.
 * - **The beam** (a tripwire armed): client/renderers/mine-beam.ts.
 */
import { MINES } from "../../sim/content";
import type { MineEntity } from "../../sim/deployables/mine";
import { knows } from "../../sim/deployables/spotting";
import { friendly } from "../../sim/teams/teams";
import { MINE_LOOKS, type MineLook } from "../looks";
import { drawModel, placeOf } from "../looks/model-draw";
import { modelRow } from "../looks/models";
import { teamRing } from "../looks/team-looks";
import { GLOW_KIND, type FrameParticle } from "../particles";
import type { ClientContext } from "../system";
import { drawBeam } from "./mine-beam";
import { seenByEye } from "./fog";
import type { EntityRenderer } from "./types";
import type { Known } from "../../sim/known";
import { ownSoldier } from "../../sim/view";

/** Draw orders: a mine in the dirt under everything standing on it; a box on a wall over the floor's things. */
const ORDER = { floor: 2, wall: 3 } as const;
/** The LED: blinks per second while arming; once armed, a blink every `every` s lasting `on` s. */
const LED = { arming: 3.2, every: 1.8, on: 0.12, tripped: 9 } as const;
/** The warning ring an enemy sees round a mine its team has found (HDR), and its pulse (Hz). */
const WARN = { color: [2.4, 0.7, 0.12] as const, pulse: 0.8 } as const;

const place = placeOf();
/** The draw's animation (action, light, spin, heat): the LED rides on the light. */
const ANIM: [number, number, number, number] = [0, 0, 0, 0];
place.anim = ANIM;
const RING: [number, number, number] = [0, 0, 0];
const ring: FrameParticle = { x: 0, y: 0, z: 0, size: 0, color: RING, alpha: 1, kind: GLOW_KIND.Ring };
const side = { id: -1, team: -1 };

export function mineRenderer(): EntityRenderer<Known<MineEntity>> {
  /** When each mine was set off, and when it armed (sim time). */
  const trips = new Map<number, number>();
  const armed = new Map<number, number>();
  const offs: (() => void)[] = [];
  return {
    kind: "mine",
    attach(ctx) {
      const ev = ctx.sim.events;
      offs.push(
        ev.on("mineTrip", (e) => trips.set(e.entityId, ctx.sim.state.time)),
        ev.on("mineArmed", (e) => armed.set(e.entityId, ctx.sim.state.time)),
      );
    },
    visible(ctx, m, pose) {
      const def = MINES.get(m.def);
      if (!seenByEye(ctx, m.owner, m.team, pose.x, pose.y, pose.z + def.body.z1)) return false;
      if (!def.hidden) return true;
      const me = ownSoldier(ctx.sim, ctx.localId);
      if (!me) return true;
      side.id = m.owner;
      side.team = m.team;
      return friendly(ctx.sim.state, me, side) || (def.hidden.untilTriggered ? m.fuse >= 0 : knows(m, me.team));
    },
    draw(ctx, frame, m, pose, out, cam) {
      const look = MINE_LOOKS.find(m.def);
      if (!look) return;
      const def = MINES.get(m.def);
      const time = frame.time;
      const ground = ctx.sim.map.groundAt(pose.x, pose.y);
      const wall = def.mount === "wall";
      const leap = leapOf(def.bound?.height ?? 0, def.delay, trips.get(m.id), time);
      place.x = pose.x;
      place.y = pose.y;
      // In the dirt its body is buried to the top; leaping, it comes out whole and flies up.
      const buried = wall ? 0 : look.sink * look.scale * (1 - Math.min(1, leap.t * 5));
      place.z = (wall ? m.z : ground) - buried + leap.lift;
      place.yaw = m.angle;
      place.pitch = leap.t > 0 ? Math.sin(leap.t * 9) * 0.5 * leap.t : 0;
      place.roll = leap.t > 0 ? leap.t * 4.2 : 0;
      place.scale = look.scale;
      ANIM[1] = m.fuse >= 0 ? 4 : ledOn(m, trips.has(m.id), armed.get(m.id), time) ? 1 : 0;
      place.baseX = pose.x;
      place.baseY = pose.y;
      place.floor = wall ? m.z : ground;
      place.shadow = wall ? 0 : 0.18 + 0.2 * Math.min(1, leap.lift);
      drawModel(out, cam, modelRow(look.model), place, wall ? ORDER.wall : ORDER.floor);
      if (!wall && (leap.t === 0 || m.fuse >= 0)) drawRing(ctx, m, look, ground, time);
      if (def.trigger.kind === "beam" && m.armIn <= 0 && m.beam > 0) drawBeam(ctx, frame, m, look);
    },
    forget(id) {
      trips.delete(id);
      armed.delete(id);
    },
    reset() {
      trips.clear();
      armed.clear();
    },
    held: () => trips.size + armed.size,
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
    },
  };
}

/** How far into its leap a bounding charge is (t 0..1) and how high it is (m): the sim's curve, from when it was set off. */
function leapOf(height: number, delay: number, tripped: number | undefined, time: number): { t: number; lift: number } {
  // (`tripped`: when its `mineTrip` came — a body's doing; one that cooks off from a blow says none, and does not leap.)
  if (height <= 0 || tripped === undefined || delay <= 0) return NO_LEAP;
  const t = Math.min(1, Math.max(0, (time - tripped) / delay));
  LEAP.t = t;
  LEAP.lift = height * (1 - (1 - t) * (1 - t));
  return LEAP;
}
const NO_LEAP = { t: 0, lift: 0 };
const LEAP = { t: 0, lift: 0 };

/** Is its LED lit now: fast while arming, a short blink now and then once armed, frantic once set off. */
function ledOn(m: Known<MineEntity>, tripped: boolean, armedAt: number | undefined, time: number): boolean {
  if (tripped) return Math.sin(time * Math.PI * 2 * LED.tripped) > 0;
  if (m.armIn > 0) return Math.sin(time * Math.PI * 2 * LED.arming) > 0;
  const since = time - (armedAt ?? 0) + (m.id % 7) * 0.23;
  return since % LED.every < LED.on;
}

/** The ring round a mine in the dirt: its own side's in its team's colour; an enemy's that its team has found, a pulsing warning. */
function drawRing(ctx: ClientContext, m: Known<MineEntity>, look: MineLook, ground: number, time: number): void {
  const me = ownSoldier(ctx.sim, ctx.localId);
  side.id = m.owner;
  side.team = m.team;
  const own = !me || friendly(ctx.sim.state, me, side);
  ring.x = m.x;
  ring.y = m.y;
  ring.z = ground + 0.03;
  ring.size = look.ring;
  if (m.fuse >= 0) {
    RING[0] = 5; RING[1] = 1.2; RING[2] = 0.12;
    ring.size *= 1.6;
    ring.alpha = 1;
  } else if (own) {
    const c = teamRing(ctx.sim.state, m.team) ?? [0.6, 0.6, 0.6];
    RING[0] = c[0] * 0.9 + 0.08;
    RING[1] = c[1] * 0.9 + 0.08;
    RING[2] = c[2] * 0.9 + 0.08;
    ring.alpha = 0.38;
  } else {
    const k = 0.55 + 0.45 * Math.sin(time * Math.PI * 2 * WARN.pulse);
    RING[0] = WARN.color[0] * k;
    RING[1] = WARN.color[1] * k;
    RING[2] = WARN.color[2] * k;
    ring.alpha = 0.7;
  }
  ctx.glow.emit(ring);
}
