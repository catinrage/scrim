/**
 * Team pings on the client (sim/pings.ts): the hands become a command's ping (client/pinging.ts: a click pings, a
 * hold opens the wheel; client/ping-target.ts: on what — an enemy the player sees, a weapon or a vehicle, the floor);
 * the wheel (ui/ping-wheel.ts); the pings the player's side sees as markers in the world and at the screen's edge
 * (ui/ping-marks.ts), and as their list for the radar (`shownPings`: ui/game-ui.ts draws it); the rings a new ping sends
 * across the floor (glow fronts: drawn over the fog of war); "Too many pings". Its chime is the audio director's
 * (audio/cues.ts). Registers __scrim.ext.pings.
 */
import { PINGS } from "../../sim/content";
import { blindness } from "../../sim/damage/status";
import { PICKUP, type PickupEntity } from "../../sim/drops";
import type { SimEventMap } from "../../sim/events";
import { pingSeenBy } from "../../sim/pings";
import { eyeHeight } from "../../sim/stance";
import { teamSees } from "../../sim/team-sight";
import { AIM_HEIGHT } from "../../sim/types";
import { glareFade } from "../../ui/floaters";
import { PingMarksView } from "../../ui/ping-marks";
import { bombMarks } from "../strike/bomb-marks";
import { beaconMarks } from "../beacon/marks";
import { flagMarks } from "../ctf/flag-marks";
import { pingMarks, type PingMark } from "../../ui/ping-model";
import { PingWheelView } from "../../ui/ping-wheel";
import type { Point } from "../camera";
import { registerDebug } from "../debug-ext";
import type { Pose } from "../interpolate";
import { iconOf, WORLD_ICON, type IconId } from "../looks";
import { pingLookOf } from "../looks/ping-looks";
import { GLOW_KIND } from "../particles";
import { matchLayer } from "../match-layer";
import { PingControl, type PingPick } from "../pinging";
import { pingSpot } from "../ping-target";
import type { ClientContext, ClientSystem, FrameInfo } from "../system";
import type { Known, KnownSoldier } from "../../sim/known";
import { ownSoldier } from "../../sim/view";

/** The rings a new ping sends across the floor: how far (m) and how long (s); a ping on something rings smaller. */
const RING = { reach: 2.6, life: 0.9, echoReach: 1.7, echoLife: 1.25, onThing: 0.7, z: 0.06 } as const;

let shown: readonly PingMark[] = [];

/** The pings the local player sees this frame (their markers' list: the radar draws it too). */
export const shownPings = (): readonly PingMark[] => shown;

export function pingsSystem(): ClientSystem {
  const control = new PingControl();
  /** The look's icon of each thing a ping rode (by entity id: kept once the thing is gone, picked up). */
  const icons = new Map<number, IconId | null>();
  const pose: Pose = { x: 0, y: 0, z: 0, angle: 0 };
  let marks: PingMarksView | null = null;
  let wheel: PingWheelView | null = null;
  let off: (() => void)[] = [];
  return {
    name: "pings",
    attach(ctx) {
      const root = matchLayer();
      if (root) {
        marks = new PingMarksView(root);
        wheel = new PingWheelView(root);
      }
      const ev = ctx.sim.events;
      off = [
        ev.on("ping", (e) => rings(ctx, e)),
        ev.on("pingRefused", (e) => {
          if (e.soldierId === ctx.localId) marks?.refused();
        }),
        ev.on("reset", () => {
          shown = [];
          icons.clear();
          control.cancel();
        }),
      ];
      registerDebug("pings", {
        /** Show the wheel at (x, y) CSS px with `choice` lit, held open whatever the input says (x null: let it go). */
        wheel: (x: number | null, y = 0, choice = "spot") => (x === null ? control.unpin() : control.pin(x, y, choice)),
        /** The pings the local player sees now. */
        shown: () => shown.map((m) => ({ id: m.id, kind: m.kind, x: m.x, y: m.y, label: m.label, dist: Math.round(m.dist) })),
      });
    },
    update(ctx, frame) {
      const pick = control.update(ctx.input, frame.realDt, ctx.controlsLive ?? true);
      if (pick) send(ctx, frame, pick);
      shown = visible(ctx, frame, icons, pose);
    },
    draw(ctx) {
      if (!marks || !wheel) return;
      const w = ctx.input.viewWidth;
      const h = ctx.input.viewHeight;
      const aspect = ctx.aspect();
      const me = ownSoldier(ctx.sim, ctx.localId);
      const project = (x: number, y: number): Point => {
        const p = ctx.camera.worldToScreen(x, y, aspect, 0);
        return { x: p.x * w, y: p.y * h };
      };
      marks.render(shown, project, w, h, h / ctx.camera.view().viewHeight, me ? glareFade(blindness(me)) : 1);
      wheel.render(control.wheel, control.choice);
    },
    dispose() {
      for (const f of off) f();
      off = [];
      marks?.dispose();
      wheel?.dispose();
      marks = null;
      wheel = null;
      shown = [];
    },
  };
}

/** A pick made a command's ping: the screen point on the floor and at chest height (or the aim's, a gamepad's), what it is on. */
function send(ctx: ClientContext, frame: FrameInfo, pick: PingPick): void {
  const me = ownSoldier(ctx.sim, ctx.localId);
  if (!me || !ctx.sendPing) return;
  const w = ctx.input.viewWidth;
  const h = ctx.input.viewHeight;
  const aspect = ctx.aspect();
  const atPointer = pick.pointer && w > 0 && h > 0;
  const floor = atPointer ? ctx.camera.screenToWorld(pick.x / w, pick.y / h, aspect, 0) : { x: frame.aim.x, y: frame.aim.y };
  const chest = atPointer ? ctx.camera.screenToWorld(pick.x / w, pick.y / h, aspect, AIM_HEIGHT) : floor;
  const st = ctx.sim.state;
  // An enemy the player's side sees (the sim checks it again), or one the local eye sees on this screen.
  const sees = (s: KnownSoldier): boolean => teamSees(st, me.team, s.id) || ctx.visibility.canSeeSoldier(s.x, s.y, eyeHeight(s), s.id);
  const spot = pingSpot(ctx.sim, me, floor, chest, sees);
  ctx.sendPing({ kind: PINGS.index(pick.kind), x: spot.x, y: spot.y, target: spot.target });
}

/** The pings the local player's side sees, measured from its eye (none while it has no soldier). */
function visible(ctx: ClientContext, frame: FrameInfo, icons: Map<number, IconId | null>, pose: Pose): PingMark[] {
  const me = ownSoldier(ctx.sim, ctx.localId);
  if (!me) return [];
  const eye = frame.interp.pose(me.id, me.x, me.y, 0, me.aim, frame.alpha, pose);
  const marks = pingMarks(ctx.sim.state, me, eye, frame.time, (target) => {
    if (!icons.has(target)) {
      const icon = thingIcon(ctx, target);
      if (icon === null) return null;
      icons.set(target, icon);
    }
    return icons.get(target) ?? null;
  });
  // Strike's bomb, planted or dropped (client/strike/bomb-marks.ts): marks like the pings', in the same list.
  marks.push(...bombMarks(ctx.sim, eye, ctx.sim.state.time));
  // Beacon's light and the spot it rises at next (client/beacon/marks.ts): everyone's, marks like the pings'.
  marks.push(...beaconMarks(ctx.sim, eye, ctx.sim.state.time));
  // Capture the Flag's flags (client/ctf/flag-marks.ts): both, for everyone — marks like the pings', in the same list.
  marks.push(...flagMarks(ctx.sim, ctx.localId, me.team, eye, ctx.sim.state.time));
  return marks;
}

/** The look's icon of entity `id` (a weapon on the floor: its gun's; one with a definition: its own), or null. */
function thingIcon(ctx: ClientContext, id: number): IconId | null {
  const e = ctx.sim.world.get(id);
  if (!e) return null;
  const source = e.kind === PICKUP.id ? (e as Known<PickupEntity>).item.def : "def" in e ? String((e as { def: unknown }).def) : e.kind;
  const icon = iconOf(source);
  return icon === WORLD_ICON ? null : icon;
}

/** A new ping the local player's side sees: two rings run out across the floor from its spot, in its colour. */
function rings(ctx: ClientContext, e: SimEventMap["ping"]): void {
  const me = ownSoldier(ctx.sim, ctx.localId);
  if (!me || !pingSeenBy(ctx.sim.state, me, { by: e.soldierId, team: e.team })) return;
  const look = pingLookOf(e.kind);
  const k = e.target >= 0 ? RING.onThing : 1;
  const [r, g, b] = look.glow;
  ctx.glow.spawn({ x: e.x, y: e.y, z: RING.z, life: RING.life, size: 0.25, sizeEnd: RING.reach * k, color: look.glow, kind: GLOW_KIND.Front, stretch: 0.09, fadeIn: 0.03, fadeOut: RING.life * 0.75 });
  ctx.glow.spawn({ x: e.x, y: e.y, z: RING.z, life: RING.echoLife, size: 0.12, sizeEnd: RING.echoReach * k, color: [r * 0.5, g * 0.5, b * 0.5], kind: GLOW_KIND.Front, stretch: 0.06, fadeIn: 0.15, fadeOut: RING.echoLife * 0.7 });
}
