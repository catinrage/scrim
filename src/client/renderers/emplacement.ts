/**
 * The `emplacement` kind's renderer (docs/tracks/emplacements.md; P7c's recipe): an MG nest, a mortar pit — the
 * sandbags round it are the map's tiles, drawn by the scene; this draws what stands in it, from its look
 * (client/looks/emplacements/looks.ts), with the model shader at the soldiers' scale:
 *
 *  - under each mount, its base (a tripod and the spare cans stacked by it), turned with the emplacement;
 *  - the brass piling up under the gun, a layer more as its rounds go (the mount's `shotCount`);
 *  - the mount's own model at its pivot, turned where it points (blended between ticks), kicked back a little by
 *    each round, its belt and can gone while a box change has them off, its charging handle hauled back twice as it
 *    ends, its barrel glowing as it heats — and over a hot barrel, a heat haze (a shimmer, the post's haze blob);
 *
 * A structure of the map: always drawn (the fog of war hides its crew, not the gun). But a gun whose crew the local eye
 * cannot see (an enemy manning it out of sight: the gadgets playtest — the mortar's targeting view showed enemy nests
 * turning and firing) stays as it was last seen: where it pointed, its heat, its brass and its rounds at hand, no kick.
 */
import { EMPLACEMENTS, ITEMS } from "../../sim/content";
import { stageDuration, reloadOf } from "../../sim/items/reload";
import { EMPLACEMENT } from "../../sim/seats/emplacement";
import { pivotOf } from "../../sim/seats/mount";
import type { EmplacementEntity } from "../../sim/seats/types";
import type { ShockView } from "../../render/frame";
import { NO_ANIM2, drawModel, placeOf } from "../looks/model-draw";
import { modelRow } from "../looks/models";
import { MAG_STATE } from "../rig/body";
import { loaderHand, loaderHolds, mountAt, mountFrame, mountLook, onGun, type MountFrame } from "../mounts";
import { eyeHeight } from "../../sim/stance";
import { friendly } from "../../sim/teams/teams";
import type { ClientContext, FrameInfo } from "../system";
import { inFrame } from "../../sim/seats/mount";
import { DRAW_SCALE } from "../rig/space";
import type { CameraView } from "../../render/frame";
import type { DrawLists } from "../frame-builder";
import type { MountLook } from "../looks/emplacement-looks";
import type { EntityRenderer } from "./types";
import type { Known } from "../../sim/known";
import { ownSoldier } from "../../sim/view";

/** Draw orders: the base and the brass on the floor (under a loose weapon, 3), the gun among the soldiers (6). */
export const EMPLACEMENT_ORDER = { base: 2.2, brass: 2.3, gun: 5.8 } as const;
/** How far a round kicks the gun back (body units) and how fast it comes home (1/s). */
const KICK = { back: 0.035, rate: 16 };
/** Heat under which the barrel does not shimmer, and the haze's strength at full heat. */
const HAZE = { from: 0.28, strength: 0.9 };

interface MountDraw {
  /** Its own second animation channel (the belt in or out): kept by reference until the frame is drawn. */
  readonly anim2: Float32Array;
  kick: number;
  haze: ShockView;
  /** The gun as the local eye last saw it (its crew hidden since, it is drawn so); null: not drawn yet. */
  seen: Seen | null;
}

/** What a gun shows of what its crew does: where it points, its box change, its heat, the rounds fired and at hand. */
interface Seen {
  readonly frame: MountFrame;
  stage: string;
  timer: number;
  heat: number;
  shots: number;
  mag: number;
}

const base = placeOf();
const gun = placeOf();
/** The gun's animation values: action (its charging handle), light, spin, heat. */
const gunAnim: [number, number, number, number] = [0, 0, 0, 0];
gun.anim = gunAnim;
const pivot = { x: 0, y: 0 };
const frame = mountFrame();
const at = { x: 0, y: 0, z: 0 };

/** Where a gun's charging handle is as a box change ends (its "bolt" stage: hauled back twice), 0 home .. 1 back. */
function handle(stage: string, left: number, total: number): number {
  if (stage !== "bolt" || total <= 0) return 0;
  const t = 1 - left / total;
  return Math.abs(Math.sin(t * Math.PI * 2));
}

export function emplacementRenderer(): EntityRenderer<Known<EmplacementEntity>> {
  const mounts = new Map<number, MountDraw>();
  const offs: (() => void)[] = [];
  const drawOf = (id: number, index: number): MountDraw => {
    const key = id * 8 + index;
    let d = mounts.get(key);
    if (!d) {
      d = { anim2: new Float32Array(4), kick: 0, haze: { x: 0, y: 0, radius: 0, width: 0, strength: 0, kind: 1 }, seen: null };
      mounts.set(key, d);
    }
    return d;
  };

  return {
    kind: EMPLACEMENT.id,
    attach(ctx) {
      // Each round kicks its gun back on the cradle.
      offs.push(
        ctx.sim.events.on("shot", (e) => {
          if (e.mountId === undefined) return;
          const em = ctx.sim.world.get(e.mountId) as Known<EmplacementEntity> | undefined;
          if (em?.kind !== EMPLACEMENT.id) return;
          const index = em.mounts.findIndex((m) => m.item.def === e.weapon);
          if (index >= 0) drawOf(em.id, index).kick = 1;
        }),
      );
    },
    update(_ctx, f) {
      const k = Math.exp(-KICK.rate * f.dt);
      for (const d of mounts.values()) d.kick *= k;
    },
    visible: () => true,
    draw(ctx, f, e, _pose, out, cam) {
      const def = EMPLACEMENTS.get(e.def);
      // Its crew out of the local eye's sight: the guns stay as they were last seen.
      const hidden = crewHidden(ctx, e);
      for (let i = 0; i < def.mounts.length; i++) {
        const looks = mountLook(e.def, i);
        if (!looks) continue;
        const { look, mount } = looks;
        const m = e.mounts[i]!;
        const d = drawOf(e.id, i);
        const seen = lastSeen(d, e, i, f, hidden);
        pivotOf(e, def.mounts[i]!, pivot);
        // The base under it, turned with the emplacement, its contact shadow on the floor.
        onFloor(pivot.x, pivot.y, e.angle, 0.35);
        drawModel(out, cam, modelRow(look.base), base, EMPLACEMENT_ORDER.base);
        // The brass, a layer more as the rounds go.
        base.shadow = 0;
        for (const layer of mount.brass ?? []) {
          if (seen.shots < layer.after) break;
          drawModel(out, cam, modelRow(layer.model), base, EMPLACEMENT_ORDER.brass);
        }
        // The gun: where it points, kicked back, its belt out while a box change has it off, its barrel's heat.
        Object.assign(frame, seen.frame);
        const item = ITEMS.get(m.item.def);
        const stage = seen.stage;
        d.anim2[0] = stage === "magOut" || stage === "magIn" ? MAG_STATE.Out : MAG_STATE.In;
        const back = hidden ? 0 : d.kick * KICK.back;
        gun.x = frame.x - Math.cos(frame.yaw) * back;
        gun.y = frame.y - Math.sin(frame.yaw) * back;
        gun.z = frame.z;
        gun.yaw = frame.yaw;
        gun.pitch = frame.pitch;
        gun.roll = 0;
        gun.scale = -1;
        gunAnim[0] = handle(stage, seen.timer, stageDuration(reloadOf(item), "bolt"));
        gunAnim[3] = seen.heat;
        gun.anim2 = d.anim2;
        gun.baseX = frame.x;
        gun.baseY = frame.y;
        gun.floor = 0;
        gun.shadow = 0.18;
        drawModel(out, cam, modelRow(mount.model), gun, EMPLACEMENT_ORDER.gun);
        // A mortar's bipod under its tube, where the pitched tube passes over its yoke; its rounds at hand, and the one in
        // the loader's hand.
        if (mount.bipod) drawBipod(out, cam, mount.bipod.model, mount.bipod.yoke);
        if (mount.rounds) drawRounds(out, cam, e, i, mount, seen.mag, !hidden);
        // A hot barrel shimmers over it.
        const heat = seen.heat;
        if (mount.haze && heat > HAZE.from) {
          onGun(frame, mount.haze.at, 0, at);
          d.haze.x = at.x;
          d.haze.y = at.y;
          d.haze.radius = mount.haze.radius * (0.8 + 0.4 * heat);
          d.haze.strength = HAZE.strength * ((heat - HAZE.from) / (1 - HAZE.from)) * (0.85 + 0.15 * Math.sin(f.time * 9 + e.id));
          out.shocks.push(d.haze);
        }
      }
    },
    forget(id) {
      for (let i = 0; i < 8; i++) mounts.delete(id * 8 + i);
    },
    reset() {
      mounts.clear();
    },
    held: () => mounts.size,
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
    },
  };
}

/** A mortar's bipod: its column's foot under the yoke, `yoke` m up the pitched tube from its breech (`frame`: the tube's). */
function drawBipod(out: DrawLists, cam: CameraView, model: string, yoke: number): void {
  const run = yoke * Math.cos(frame.pitch) * DRAW_SCALE.xy;
  onFloor(frame.x + Math.cos(frame.yaw) * run, frame.y + Math.sin(frame.yaw) * run, frame.yaw, 0.2);
  drawModel(out, cam, modelRow(model), base, EMPLACEMENT_ORDER.gun - 0.1);
}

/**
 * The rounds at hand (`mag` of them, one per spot) and, while its loader holds one (`loader`: in the eye's sight), the
 * round in its hand.
 */
function drawRounds(out: DrawLists, cam: CameraView, e: Known<EmplacementEntity>, index: number, look: MountLook, mag: number, loader: boolean): void {
  const rounds = look.rounds!;
  const m = e.mounts[index]!;
  const def = EMPLACEMENTS.get(e.def).mounts[index]!;
  pivotOf(e, def, pivot);
  const shown = Math.min(rounds.spots.length, mag);
  const row = modelRow(rounds.model);
  for (let k = 0; k < shown; k++) {
    const p = rounds.spots[k]!;
    inFrame(pivot.x, pivot.y, e.angle, { x: p.x * DRAW_SCALE.xy, y: p.y * DRAW_SCALE.xy }, spot);
    onFloor(spot.x, spot.y, e.angle + (rounds.yaws[k] ?? 0), 0.12);
    base.z = p.z * DRAW_SCALE.z;
    drawModel(out, cam, row, base, EMPLACEMENT_ORDER.brass);
  }
  // The next round, in the loader's hand (over the muzzle, fins down, or on its way there).
  if (!loader || !e.seats.some((id) => id >= 0) || !loaderHolds(e, index)) return;
  loaderHand(e, index, frame, look, hand);
  onFloor(hand.x, hand.y, frame.yaw, 0);
  base.z = hand.z - 0.12;
  base.pitch = Math.PI / 2;
  drawModel(out, cam, modelRow(rounds.inHand[m.item.ammo] ?? rounds.model), base, EMPLACEMENT_ORDER.gun + 0.1);
}

const spot = { x: 0, y: 0 };
const hand = { x: 0, y: 0, z: 0 };

const side = { id: -1, team: -1 };

/** Someone mans `e` whom the local eye cannot see (an enemy out of its sight: the soldiers' own rule). */
function crewHidden(ctx: ClientContext, e: Known<EmplacementEntity>): boolean {
  const vis = ctx.visibility;
  if (!vis.enabled) return false;
  const me = ownSoldier(ctx.sim, ctx.localId);
  for (const id of e.seats) {
    if (id < 0 || id === ctx.localId) continue;
    const s = ctx.sim.soldier(id);
    if (!s?.alive) continue;
    side.id = s.id;
    side.team = s.team;
    if (me && friendly(ctx.sim.state, me, side)) continue;
    if (!vis.canSeeSoldier(s.x, s.y, eyeHeight(s), s.id)) return true;
  }
  return false;
}

/** Mount `index` of `e` as the local eye sees it: now (and remembered), or — its crew hidden — as it was last seen. */
function lastSeen(d: MountDraw, e: Known<EmplacementEntity>, index: number, f: FrameInfo, hidden: boolean): Seen {
  if (hidden && d.seen) return d.seen;
  const m = e.mounts[index]!;
  const seen = d.seen ?? (d.seen = { frame: mountFrame(), stage: "idle", timer: 0, heat: 0, shots: 0, mag: 0 });
  mountAt(e, index, f.interp, f.alpha, seen.frame);
  seen.stage = m.reloadStage;
  seen.timer = m.reloadTimer;
  seen.heat = m.item.heat;
  seen.shots = m.shotCount;
  seen.mag = m.item.mag;
  return seen;
}

/** The base's place: on the floor at (x, y), turned `yaw`, at the soldiers' scale, with a contact shadow of `shadow`. */
function onFloor(x: number, y: number, yaw: number, shadow: number): void {
  base.x = x;
  base.y = y;
  base.z = 0;
  base.yaw = yaw;
  base.pitch = 0;
  base.roll = 0;
  base.scale = -1;
  base.anim2 = NO_ANIM2;
  base.baseX = x;
  base.baseY = y;
  base.floor = 0;
  base.shadow = shadow;
}
