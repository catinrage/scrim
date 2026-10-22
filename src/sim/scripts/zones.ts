import { control } from "../hooks/control";
/**
 * Who stands in which zone, tick by tick (sim/hooks/zones.ts): the crossings told to the `zoneEnter` and `zoneLeave`
 * hooks as the tick ends. Run only while one of them is registered; what it found is kept in `state.scripts.inside`.
 */
import * as smath from "../../core/smath";
import type { SimContext } from "../context";
import { notify } from "../hooks/list";
import { inRegion, REGION_KINDS, regionsOf, type Region } from "../map-regions";
import type { MapData } from "../map-types";
import { scriptsOf } from "./store";
import type { ScriptZone } from "./types";

/** A map's zones: each region with its key. */
const MAP_ZONES = new WeakMap<MapData, readonly (readonly [string, Region])[]>();

function mapZones(map: MapData): readonly (readonly [string, Region])[] {
  let zones = MAP_ZONES.get(map);
  if (zones) return zones;
  zones = REGION_KINDS.flatMap((kind) => regionsOf(map, kind).map((r) => [`${kind}:${r.name !== "" ? r.name : r.index}`, r] as const));
  MAP_ZONES.set(map, zones);
  return zones;
}

/** Is (x, y) on script zone `z`'s ground (a disc of `r`, else a `w` × `h` box turned `angle`)? */
export function inZone(z: Readonly<ScriptZone>, x: number, y: number): boolean {
  const dx = x - z.x;
  const dy = y - z.y;
  if (z.r > 0) return dx * dx + dy * dy <= z.r * z.r;
  const ux = smath.cos(z.angle);
  const uy = smath.sin(z.angle);
  return Math.abs(dx * ux + dy * uy) <= z.w / 2 && Math.abs(dy * ux - dx * uy) <= z.h / 2;
}

/** The zones (x, y) is in, by key, in a fixed order: the map's, then the scripts'. */
function zonesAt(ctx: SimContext, x: number, y: number): string[] {
  const out: string[] = [];
  for (const [key, r] of mapZones(ctx.map.data)) if (inRegion(r, x, y) && !out.includes(key)) out.push(key);
  for (const z of ctx.state.scripts?.zones ?? []) if (inZone(z, x, y)) out.push(`script:${z.id}`);
  return out;
}

const NOWHERE: readonly string[] = [];

/** The tick's crossings (see the file's comment), told; nothing when no zone hook is registered. */
export function stepZones(ctx: SimContext): void {
  const enter = ctx.hooks.zoneEnter;
  const leave = ctx.hooks.zoneLeave;
  if (enter.size === 0 && leave.size === 0 && ctx.hooks.mapTrigger.size === 0) return;
  const inside = scriptsOf(ctx.state).inside;
  for (const s of ctx.state.soldiers) {
    const key = String(s.id);
    const had = Object.hasOwn(inside, key) ? inside[key]! : NOWHERE;
    const now = s.alive ? zonesAt(ctx, s.x, s.y) : [];
    if (now.length === 0) delete inside[key];
    else inside[key] = now;
    for (const zone of had) if (!now.includes(zone)) { notify(ctx, leave, { soldierId: s.id, zone }); if (ctx.hooks.mapTrigger.size) control(ctx, "mapTrigger", { soldierId: s.id, trigger: zone, phase: "leave" }); }
    for (const zone of now) if (!had.includes(zone)) { notify(ctx, enter, { soldierId: s.id, zone }); if (ctx.hooks.mapTrigger.size) control(ctx, "mapTrigger", { soldierId: s.id, trigger: zone, phase: "enter" }); }
  }
  // Those who left the match standing in a zone: off it.
  for (const key of Object.keys(inside)) {
    const id = Number(key);
    if (ctx.state.soldiers.some((s) => s.id === id)) continue;
    const had = inside[key]!;
    delete inside[key];
    for (const zone of had) { notify(ctx, leave, { soldierId: id, zone }); if (ctx.hooks.mapTrigger.size) control(ctx, "mapTrigger", { soldierId: id, trigger: zone, phase: "leave" }); }
  }
}
