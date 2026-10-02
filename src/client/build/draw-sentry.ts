/**
 * How a `sentry` work is drawn (sim/build/work-sentry.ts: a gun that thinks for itself): everything that makes it
 * look alive is here — the building's renderer draws what stands (client/renderers/building.ts).
 *
 *  - **Its head** (the look's `head`: client/looks/buildings/types.ts): its gun's model — in the mode the gun is in:
 *    a second barrel — on the building's pivot, turned where the sim's mount points, blended between ticks
 *    (client/mounts.ts), with what each fitted module adds. It goes up last (the site's last share), throws its own
 *    shadow as it turns, kicks back with every round (the barrel on its cradle, the head a little with it), hangs
 *    when it is dead (no power) and sags and shudders when it is hurt.
 *    A tube (its look's `arc`: a mortar's) stands at the pitch its aim point's arc calls for, eased as its range
 *    changes, on a cradle that only turns; the shells it has left stand in the rack on what it turns on, one model
 *    each; and what stands scans (the base model's spin) while it works. A gun that fires at what flies (`elevates`)
 *    is laid up at its aim point from its yoke; a rotary one's barrels (`spins`) turn while it fires and glow after.
 *    A charge that gathers by itself (`charge`: a coil's) burns in the head's `light` parts.
 *  - **What burns on it** — its status lamp, its aim laser, its spotlight, its pilot light, the sparks of one that is
 *    hurt — is client/build/sentry-lights.ts; here only the lamp on its control box (alive, empty, or dead) and
 *    the lens of a spotlight's module.
 *
 * Its muzzle flash, tracers and brass are the gun's own item look's, as any gun's (client/systems/effects-guns.ts:
 * a mount's muzzle and port are found on the building). An enemy's is drawn while the building is.
 */
import { BUILDING } from "../../sim/build/building";
import type { SentryState } from "../../sim/build/sentry-brain";
import type { SentryWork } from "../../sim/build/sentry-types";
import type { BuildingEntity } from "../../sim/build/types";
import { spotOf } from "../../sim/build/work-sentry";
import { mountIndexOf } from "../../sim/build/works";
import { ITEMS } from "../../sim/content";
import { reachOf, SHELL_MARGIN } from "../../sim/seats/shelling";
import type { CameraView } from "../../render/frame";
import type { DrawLists } from "../frame-builder";
import type { HeadLook } from "../looks/buildings/types";
import { itemModelRow } from "../looks/model-items";
import { boundsOf, drawModel, NO_ANIM2, placeOf } from "../looks/model-draw";
import { modelAt, modelRow } from "../looks/models";
import { teamLook } from "../looks/team-looks";
import { chargeOf, mountAt, mountFrame, type Crewed } from "../mounts";
import { drawShadow, NO_PAINT, RING } from "../rig/draw";
import { darkness } from "../sky";
import { planLine } from "./ghost";
import { LAMP_BLINK, sentryLights } from "./sentry-lights";
import type { BuildingView, WorkDrawer } from "./view";
import type { Known } from "../../sim/known";

/** The head's draw order: just over what it stands on (client/renderers/building.ts BUILDING_ORDER.body, 4.85). */
const HEAD_ORDER = 4.87;
/** A round's kick: how fast it comes home (1/s). An alert's flash of the lamp: how fast it dies (1/s). */
const SETTLE = { kick: 15, alert: 3.5 } as const;
/** Hurt: how far the head sags at its end (rad), how far it leans, how hard it shudders (rad) and how fast (rad/s). */
const HURT = { sag: 0.16, lean: 0.11, shudder: 0.012, rate: 23 } as const;
/** How charred a sentry at the end of its hit points is drawn (as the building under it: client/renderers/building.ts WORN). */
const SCORCH = 0.62;
/** The paint of a head of no team. */
const NO_TEAM = [0.42, 0.42, 0.4] as const;
/** A plan's arc: its edges bright this far (m), its far end as this many lines. */
const PLAN = { near: 4, sides: 14, width: 0.02 } as const;
/** A tube: how fast it is laid to a new arc (rad/s), and how fast what stands under it scans (rad/s). */
const TUBE = { lay: 1.1, scan: 2.6 } as const;
/** A gun counts as firing while its last round is this young (s); its barrels cool this many times slower than they heat. */
const FIRING = 0.12;
const COOL = 0.35;
/** What is drawn under the head: its cradle, and the rounds in their rack. */
const UNDER = { cradle: -0.005, rounds: -0.01 } as const;

interface Show {
  /** The head's uExtra (parts, livery, scorch) and its animation (action, light, spin, heat); the modules' own. */
  readonly extra: Float32Array;
  readonly anim: [number, number, number, number];
  readonly lit: [number, number, number, number];
  readonly shadow: Float32Array;
  /** A round's kick, 1 just fired .. 0 home; an alert's flash, the same. */
  kick: number;
  alert: number;
  /**
   * What pitches: its pitch as it is drawn (rad; < 0: not laid yet), the one it is to be laid to and how fast
   * (rad/s); its cradle's uExtra; how far what stands has scanned (rad).
   */
  pitch: number;
  want: number;
  lay: number;
  cradle: Float32Array | null;
  scan: number;
  /** Barrels that turn (its look's `spins`: null, none): firing this frame, how fast they turn (rad/s), how far (rad), how hot (0..1). */
  turns: HeadLook["spins"] | null;
  firing: boolean;
  speed: number;
  spin: number;
  heat: number;
}

const head = placeOf();
const round = placeOf();
const mf = mountFrame();

export function sentryDrawer(): WorkDrawer<SentryWork> {
  const shows = new Map<number, Show>();
  const lights = sentryLights();
  const offs: (() => void)[] = [];
  const showOf = (id: number): Show => {
    let s = shows.get(id);
    if (!s) {
      s = { extra: new Float32Array(12), anim: [0, 0, 0, 0], lit: [0, 0, 0, 0], shadow: new Float32Array(64), kick: 0, alert: 0, pitch: -1, want: 0, lay: 0, cradle: null, scan: 0, turns: null, firing: false, speed: 0, spin: 0, heat: 0 };
      shows.set(id, s);
    }
    return s;
  };

  return {
    kind: "sentry",
    attach(ctx) {
      const ev = ctx.sim.events;
      offs.push(
        // Each round kicks its gun back on its cradle.
        ev.on("shot", (e) => {
          if (e.mountId === undefined) return;
          if (ctx.sim.world.get(e.mountId)?.kind === BUILDING.id) showOf(e.mountId).kick = 1;
        }),
        ev.on("building", (e) => {
          if (e.what === "alert") showOf(e.entityId).alert = 1;
        }),
      );
    },
    update(_ctx, frame) {
      const dt = Math.min(frame.dt, 0.1);
      const kick = Math.exp(-SETTLE.kick * dt);
      const alert = Math.exp(-SETTLE.alert * dt);
      for (const s of shows.values()) {
        s.kick = s.kick < 0.005 ? 0 : s.kick * kick;
        s.alert = s.alert < 0.005 ? 0 : s.alert * alert;
        // What pitches is laid to the pitch its last draw wanted, at its own pace.
        const lay = s.lay * dt;
        if (s.pitch >= 0) s.pitch += Math.max(-lay, Math.min(lay, s.want - s.pitch));
        // Its barrels spin up at once and run down; their heat comes with long fire and goes as slowly.
        const turns = s.turns;
        if (!turns) continue;
        s.speed = s.firing ? turns.rate : Math.max(0, s.speed - (turns.rate / turns.down) * dt);
        s.spin = (s.spin + s.speed * dt) % (Math.PI * 2);
        s.heat = Math.max(0, Math.min(1, s.heat + (s.firing ? dt : -dt * COOL) / turns.heat));
        s.firing = false;
      }
    },
    pose(_ctx, frame, v, _work, state, anim) {
      // The control box's lamp: steady while it works, a slow blink while its belt is empty, dark when it is dead.
      const st = state as SentryState;
      anim[1] = !v.whole || !st.live ? 0 : st.dry ? (Math.sin(frame.time * Math.PI * 2 * LAMP_BLINK) > 0 ? 1 : 0.05) : 0.7;
      // What scans on it (a link's antenna) turns while it works, and stops where it was.
      const s = showOf(v.e.id);
      if (v.whole && st.live) s.scan += Math.min(frame.dt, 0.1) * TUBE.scan;
      anim[2] = s.scan;
    },
    draw(ctx, frame, v, work, state, out, cam) {
      const look = v.look.head;
      const index = mountIndexOf(v.def, v.def.works.indexOf(work));
      const m = v.e.mounts[index];
      if (!look || !m) return;
      const from = look.from;
      if (!v.whole && v.e.progress < from) return;
      const st = state as SentryState;
      const s = showOf(v.e.id);
      const live = v.whole && st.live;
      mountAt(v.e as Known<BuildingEntity> as Crewed, index, frame.interp, frame.alpha, mf);
      const yaw = mf.yaw;
      const c = Math.cos(yaw);
      const n = Math.sin(yaw);
      // The head: its gun's model in the gun's mode, its parts as they go up, its side's paint, its char.
      const row = itemModelRow(m.item.def, m.item.mode);
      const ex = s.extra;
      ex[6] = v.whole ? 0 : Math.max(1, Math.ceil((modelAt(row)?.parts.length ?? 1) * ((v.e.progress - from) / Math.max(1e-6, 1 - from))));
      const paint = teamLook(ctx.sim.state, v.e.team)?.color ?? NO_TEAM;
      ex[8] = paint[0];
      ex[9] = paint[1];
      ex[10] = paint[2];
      ex[11] = v.hurt * SCORCH;
      const shudder = v.hurt > 0 && live ? Math.sin(frame.time * HURT.rate + v.e.id) * Math.sin(frame.time * 7.3) * HURT.shudder * v.hurt : 0;
      const back = s.kick * look.kick;
      // A tube stands at its arc's pitch, a gun that fires at what flies at its aim point's: laid to a new one at its own pace.
      const pitches = look.arc === true || look.elevates !== undefined;
      if (pitches) {
        s.want = mf.pitch;
        s.lay = look.elevates?.rate ?? TUBE.lay;
        if (s.pitch < 0) s.pitch = mf.pitch;
      }
      // What gathers in a gun that refills by itself (a coil's charge): its model's light burns with it.
      const charge = look.charge && live ? chargeOf(m) : 0;
      if (look.charge) s.anim[1] = charge * charge;
      // Its barrels turn while it fires, and glow when they have fired long.
      if (look.spins) {
        s.turns = look.spins;
        s.firing = live && m.sinceShot < FIRING;
        s.anim[2] = s.spin;
        s.anim[3] = s.heat;
      }
      head.x = mf.x - c * back;
      head.y = mf.y - n * back;
      head.z = look.z;
      head.yaw = yaw;
      head.roll = v.hurt * HURT.lean + shudder * 0.6;
      head.scale = 1;
      head.baseX = v.x;
      head.baseY = v.y;
      head.floor = 0;
      head.shadow = 0;
      s.anim[0] = s.kick;
      head.anim = s.anim;
      // What it hangs in turns with it and never pitches.
      if (look.cradle) {
        const cr = (s.cradle ??= new Float32Array(12));
        cr.set(ex);
        cr[6] = v.whole ? 0 : Math.max(1, Math.ceil((modelAt(modelRow(look.cradle))?.parts.length ?? 1) * ((v.e.progress - from) / Math.max(1e-6, 1 - from))));
        head.pitch = 0;
        head.anim2 = cr;
        drawModel(out, cam, modelRow(look.cradle), head, HEAD_ORDER + UNDER.cradle);
      }
      head.pitch = (pitches ? s.pitch : 0) - (v.whole && !st.live ? look.droop : 0) - v.hurt * HURT.sag + shudder;
      head.anim2 = ex;
      drawModel(out, cam, row, head, HEAD_ORDER);
      // The rounds it has left, standing in their rack.
      if (look.rounds && v.whole) roundsOf(out, cam, v, look.rounds, m.item.mag);
      // What each fitted module adds; the spotlight's lens burns while it is on.
      const spot = live ? spotOf(work, st.mods) : null;
      const dark = darkness(ctx.settings.timeOfDay);
      s.lit[1] = spot ? 0.35 + 0.65 * dark : 0;
      head.anim = s.lit;
      for (let i = 0; i < st.mods && i < look.modules.length; i++) {
        const model = look.modules[i];
        if (model) drawModel(out, cam, modelRow(model), head, HEAD_ORDER + 0.01);
      }
      shadowOf(out, cam, look, s, mf.x, mf.y, c, n);
      if (!v.whole) return;
      lights.draw(ctx, frame, v, work, st, look, m, mf, live, spot, s.alert, charge, out);
    },
    plan(ctx, spot, work, color) {
      // The arc it would cover: its two edges, bright near it and faint to its range, and its far end.
      const arc = Math.min(work.mount.arc, Math.PI);
      // What it reaches: an eye's range, the sky's; of a tube that shells what the radar shows, the ring it cannot
      // shell inside (its far end is the map's).
      const sense = work.sense;
      const range = sense.kind === "radar" ? reachOf(work.mount, ITEMS.get(work.mount.item).ammo?.types[0] ?? "").min + SHELL_MARGIN : sense.range;
      if (range <= 0) return;
      const at = (a: number, r: number): [number, number] => [spot.x + Math.cos(a) * r, spot.y + Math.sin(a) * r];
      if (arc < Math.PI) {
        for (const side of [-1, 1]) {
          const a = spot.angle + side * arc;
          const [nx, ny] = at(a, PLAN.near);
          const [fx, fy] = at(a, range);
          planLine(ctx.glow, spot.x, spot.y, nx, ny, color, 0.5, PLAN.width);
          planLine(ctx.glow, nx, ny, fx, fy, color, 0.16, PLAN.width);
        }
      }
      let [ax, ay] = at(spot.angle - arc, range);
      for (let i = 1; i <= PLAN.sides; i++) {
        const [bx, by] = at(spot.angle - arc + (2 * arc * i) / PLAN.sides, range);
        planLine(ctx.glow, ax, ay, bx, by, color, 0.14, PLAN.width);
        ax = bx;
        ay = by;
      }
    },
    forget(id) {
      shows.delete(id);
      lights.forget(id);
    },
    reset() {
      shows.clear();
      lights.reset();
    },
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
    },
  };
}

/** The head's sun shadow: its look's capsules, turned with it (`c`, `n`: its heading) on its pivot at (x, y). */
function shadowOf(out: Parameters<typeof drawShadow>[0], cam: Parameters<typeof drawShadow>[1], look: HeadLook, s: Show, x: number, y: number, c: number, n: number): void {
  const buf = s.shadow;
  let count = 0;
  for (const cap of look.shadow) {
    if (count >= 8) break;
    const k = count * 8;
    buf[k] = x + c * cap.a.x - n * cap.a.y;
    buf[k + 1] = y + n * cap.a.x + c * cap.a.y;
    buf[k + 2] = look.z + cap.a.z;
    buf[k + 3] = cap.r;
    buf[k + 4] = x + c * cap.b.x - n * cap.b.y;
    buf[k + 5] = y + n * cap.b.x + c * cap.b.y;
    buf[k + 6] = look.z + cap.b.z;
    buf[k + 7] = 0;
    count++;
  }
  if (count > 0) drawShadow(out, cam, buf, count, x, y, 0, 1, RING.None, NO_PAINT);
}

/** The rounds a head has left (`mag`), standing nose up in their rack on building `v`: one model each, the first spots kept longest. */
function roundsOf(out: DrawLists, cam: CameraView, v: Readonly<BuildingView>, rounds: NonNullable<HeadLook["rounds"]>, mag: number): void {
  const row = modelRow(rounds.model);
  const c = Math.cos(v.angle);
  const n = Math.sin(v.angle);
  const half = boundsOf(row)?.max[0] ?? 0;
  round.yaw = v.angle;
  round.pitch = Math.PI / 2;
  round.roll = 0;
  round.scale = 1;
  round.anim2 = NO_ANIM2;
  round.baseX = v.x;
  round.baseY = v.y;
  round.floor = 0;
  round.shadow = 0;
  for (let i = 0; i < mag && i < rounds.spots.length; i++) {
    const p = rounds.spots[i]!;
    round.x = v.x + c * p.x - n * p.y;
    round.y = v.y + n * p.x + c * p.y;
    round.z = p.z + half;
    drawModel(out, cam, row, round, HEAD_ORDER + UNDER.rounds);
  }
}
