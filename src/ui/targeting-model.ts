/**
 * What the mortar's targeting view shows (docs/tracks/emplacements.md), from what the local player's team knows:
 *
 * - the tube's reach: its least and most range round it (its steepest and its farthest arc: sim/projectiles/arc.ts);
 * - where the tube is laid now — it turns toward the cursor at its traverse speed — with the circle its next shell
 *   lands in (it grows with the range: sim/items/dispersion.ts), the range, the flight time, and whether that is in
 *   its reach; and where the cursor is;
 * - the enemies the team sees now, and where it last saw the others (`state.sightings`: the radar's rules — team
 *   sight, a teammate's view, a spotting flare; later the drone), fading over CONTACT_MEMORY s;
 * - the team's shells in the air: where each will land, and in how long;
 * - the roofs (every covered tile's: sim/roofs.ts), where a shell bursts up on the roof and spares those under it —
 *   and whether it is laid on one.
 *
 * Screen points are CSS px of a `width` × `height` view (the camera's floor projection).
 */
import type { Camera } from "../client/camera";
import { mountArc, mountLook } from "../client/mounts";
import { AMMO, EMPLACEMENTS, ITEMS } from "../sim/content";
import { dispersionAt } from "../sim/items/dispersion";
import { arcAt } from "../sim/projectiles/arc";
import { pivotOf } from "../sim/seats/mount";
import { seatWeapon } from "../sim/seats/seats";
import type { EmplacementEntity } from "../sim/seats/types";
import type { SimView } from "../sim/view";
import { sightingOf } from "../sim/team-sight";
import { underRoof } from "../sim/roofs";
import { mountReload } from "./seat-hud";
import type { Known, KnownSoldier } from "../sim/known";

/** Seconds a last-seen mark stays on the view (fading). */
export const CONTACT_MEMORY = 30;

export interface ScreenPoint {
  x: number;
  y: number;
}

/** A rectangle of the floor on screen (CSS px). */
export interface ScreenRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A rectangle of tiles (x0..x1, y0..y1: the far edges excluded). */
export interface TileRect {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** What `roofRects` needs of a map. */
export interface RoofMap {
  readonly w: number;
  readonly h: number;
  isCovered(tx: number, ty: number): boolean;
}

const roofCache = new WeakMap<object, readonly TileRect[]>();

/** The map's covered tiles as rectangles (each row's runs, runs alike in the rows below joined): computed once a map. */
export function roofRects(map: RoofMap): readonly TileRect[] {
  const known = roofCache.get(map);
  if (known) return known;
  const out: TileRect[] = [];
  let open = new Map<string, { x0: number; x1: number; y0: number }>();
  for (let ty = 0; ty <= map.h; ty++) {
    const next = new Map<string, { x0: number; x1: number; y0: number }>();
    for (let tx = 0; ty < map.h && tx < map.w; tx++) {
      if (!map.isCovered(tx, ty)) continue;
      const x0 = tx;
      while (tx + 1 < map.w && map.isCovered(tx + 1, ty)) tx++;
      const key = `${x0},${tx + 1}`;
      next.set(key, open.get(key) ?? { x0, x1: tx + 1, y0: ty });
    }
    for (const [key, r] of open) if (next.get(key) !== r) out.push({ x0: r.x0, y0: r.y0, x1: r.x1, y1: ty });
    open = next;
  }
  roofCache.set(map, out);
  return out;
}

export interface TargetingModel {
  /** Screen px per metre of floor. */
  scale: number;
  /** The tube on screen. */
  origin: ScreenPoint;
  /** Its least and most range (m). */
  min: number;
  max: number;
  /**
   * Where it is laid: where its next shell lands (screen), the range and the flight (s), the circle's radius (m), in
   * reach or not, and on a roof (it bursts up there, sparing those under it).
   */
  laid: ScreenPoint & { range: number; flight: number; radius: number; reach: "ok" | "near" | "far"; roof: boolean };
  /** The roofs on screen: where a shell bursts on the roof. */
  roofs: ScreenRect[];
  /** The cursor on the floor (screen) and its range (m). */
  cursor: ScreenPoint & { range: number };
  /** The enemies the team knows of: seen now, or last seen `age` s ago. */
  contacts: (ScreenPoint & { seen: boolean; age: number })[];
  /** The team's shells in the air: where each lands (screen) and in how long (s), and its circle (m). */
  inbound: (ScreenPoint & { eta: number })[];
  /** The rounds it loads, in key order: what each is called and whether it is the next. */
  rounds: { key: string; name: string; active: boolean }[];
  /** Shells at hand and a stack's worth; the restock under way (0..1, -1: none); the loader's readiness (0..1). */
  mag: number;
  magSize: number;
  restock: number;
  ready: number;
  /** What the HUD calls the tube. */
  name: string;
}

/** A shell of the team's in the air: where it will land and when (sim time). */
export interface Inbound {
  readonly x: number;
  readonly y: number;
  readonly at: number;
}

/** How far the cursor's floor point is from the tube (m). */
function cursorRange(camera: Camera, aspect: number, width: number, height: number, aim: ScreenPoint, pivot: { x: number; y: number }): number {
  const p = camera.screenToWorld(aim.x / width, aim.y / height, aspect, 0);
  return Math.hypot(p.x - pivot.x, p.y - pivot.y);
}

/** A round's name as the view shows it: its name's first word ("HE", "Smoke"). */
const roundName = (ammo: string): string => (AMMO.find(ammo)?.name ?? ammo).split(" ")[0] ?? ammo;

/**
 * The model for `me` manning a targeting mount (null: it mans none). `aim`: the cursor's floor point; `inbound`: the
 * team's shells in the air (ui/targeting.ts keeps them from the sim's `launch` and `incoming`).
 */
export function targetingModel(sim: SimView, me: Readonly<KnownSoldier>, camera: Camera, aspect: number, width: number, height: number, aim: ScreenPoint, inbound: Iterable<Inbound>): TargetingModel | null {
  const seat = me.alive ? seatWeapon(sim, me) : null;
  const e = seat?.e as Known<EmplacementEntity> | undefined;
  const looks = e && seat ? mountLook(e.def, seat.index) : undefined;
  if (!seat || !e || !looks?.look.view.targeting) return null;
  const arc = mountArc(e, seat.index);
  const m = e.mounts[seat.index]!;
  const def = ITEMS.get(m.item.def);
  const fire = def.fire;
  if (!arc || fire?.kind !== "projectile") return null;
  const view = camera.view();
  const toScreen = (x: number, y: number): ScreenPoint => {
    const p = camera.worldToScreen(x, y, aspect, 0);
    return { x: p.x * width, y: p.y * height };
  };
  const pivot = pivotOf(e, EMPLACEMENTS.get(e.def).mounts[seat.index]!);
  const laidX = pivot.x + Math.cos(m.yaw) * m.aimDist;
  const laidY = pivot.y + Math.sin(m.yaw) * m.aimDist;
  const range = m.aimDist;
  const reach = range < arc.min ? "near" : range > arc.max ? "far" : "ok";
  const st = sim.state;
  const contacts: TargetingModel["contacts"] = [];
  for (const o of st.soldiers) {
    const s = sightingOf(st, me.team, o.id);
    if (!s) continue;
    const age = st.time - s.at;
    if (!s.seen && age > CONTACT_MEMORY) continue;
    contacts.push({ ...toScreen(s.x, s.y), seen: s.seen, age: s.seen ? 0 : age });
  }
  const shells: TargetingModel["inbound"] = [];
  for (const b of inbound) if (b.at > st.time) shells.push({ ...toScreen(b.x, b.y), eta: b.at - st.time });
  const cycle = 60 / fire.trigger.rpm;
  return {
    scale: height / view.viewHeight,
    origin: toScreen(pivot.x, pivot.y),
    min: arc.min,
    max: arc.max,
    laid: { ...toScreen(laidX, laidY), range, flight: arcAt(arc, range).time, radius: fire.dispersion ? dispersionAt(fire.dispersion, range) : 0, reach, roof: underRoof(sim.map, laidX, laidY) },
    roofs: roofRects(sim.map).map((r) => {
      const a = toScreen(r.x0, r.y0);
      const b = toScreen(r.x1, r.y1);
      return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
    }),
    cursor: { ...aim, range: cursorRange(camera, aspect, width, height, aim, pivot) },
    contacts,
    inbound: shells,
    rounds: (def.ammo?.types ?? []).map((t, i) => ({ key: String(i + 1), name: roundName(t), active: t === m.item.ammo })),
    mag: m.item.mag,
    magSize: def.ammo?.magazine ?? 0,
    restock: mountReload(m, def),
    ready: m.fireCooldown <= 0 ? 1 : 1 - m.fireCooldown / cycle,
    name: def.name,
  };
}
