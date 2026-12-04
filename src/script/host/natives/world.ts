import { contentAllowed } from "../../../sim/script-content";
/**
 * The world's natives (src/script/guest/world.ts is their face): its things by number, lines of sight, what is put
 * down — a weapon loose on the floor, a vehicle, anything a map may place (sim/placements.ts `SPAWNERS`: the same
 * code the map's own placements run) —, the script's zones (sim/scripts/zones.ts) and the map as a script may know
 * it. Changes only inside the tick.
 */
import { ITEMS, VEHICLES } from "../../../sim/content";
import { VEHICLES_MOST } from "../../../sim/content/vehicles";
import { PICKUP } from "../../../sim/drops";
import { newItem } from "../../../sim/items/inventory";
import { lineOfSight } from "../../../sim/los";
import type { PlacementKind } from "../../../sim/map-placements";
import { REGION_KINDS, regionsOf } from "../../../sim/map-regions";
import { SPAWNERS } from "../../../sim/placements";
import { scriptsOf } from "../../../sim/scripts/store";
import type { ScriptZone } from "../../../sim/scripts/types";
import { EYE_HEIGHT } from "../../../sim/types";
import { spawnVehicle, VEHICLE } from "../../../sim/vehicles/vehicle";
import { WRECK } from "../../../sim/vehicles/wreck";
import type { Entity } from "../../../sim/world/entity";
import type { GuestValue, NativeFn } from "../../engine/quickjs";
import type { HostedScript } from "../script";
import {blast} from "../../../sim/projectiles/blast";
import {HE_BLAST, HE_PROJECTILE} from "../../../sim/content/projectiles";
import { bombOfItem } from "../../../sim/strike/bomb-read";
import { spawnDroppedBomb } from "../../../sim/strike/bomb";

const finite = (v: GuestValue): v is number => typeof v === "number" && Number.isFinite(v);
/** A loose weapon is put down at hand's height, and settles. */
const HAND_HEIGHT = 1;
/** The most zones scripts keep, and the shape of a zone's id. */
const ZONES_MOST = 256;
const ZONE_ID = /^[\w.:-]{1,48}$/;
/** The most live entities allowed in the world when a script spawns an item or placement. */
const ENTITIES_MOST = 512;

/** What an entity is of (an item lying loose, a vehicle's definition), or "". */
function defOf(e: Entity): string {
  const r = e as unknown as { item?: { def?: unknown }; def?: unknown };
  if (typeof r.item?.def === "string") return r.item.def;
  return typeof r.def === "string" ? r.def : "";
}

export function worldNatives(hs: HostedScript): Record<string, NativeFn> {
  const ctx = () => hs.api.sim;
  const live = (): Entity[] => ctx().state.entities.filter((e) => !e.dead);
  const find = (id: GuestValue): Entity | undefined => (typeof id === "number" ? ctx().world.get(id) : undefined);
  const inBounds = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < ctx().map.w && y < ctx().map.h;
  return {
    blast:(x,y,radius,damage,owner)=>{
      hs.must("Creating a blast");
      hs.spendNativeWork(64);
      const c=ctx();
      if(!finite(x)||!finite(y)||!finite(radius)||!finite(damage)||!finite(owner)||radius<.5||radius>12||damage<0||damage>5000||x<0||y<0||x>=c.map.w||y>=c.map.h)return false;
      const by=c.state.soldiers.find(s=>s.id===owner);
      if(owner!==-1&&!by)return false;
      blast(c,{id:-1,owner,team:by?.team??-1,item:HE_PROJECTILE.id,x,y,z:.4},{...HE_BLAST,radius,damage,tiles:0});
      return true;
    },
    los: (ax, ay, bx, by) => {
      hs.spendNativeWork(4);
      return finite(ax) && finite(ay) && finite(bx) && finite(by) && lineOfSight(ctx().map, ctx().world.sightBlockers(), ax, ay, bx, by, EYE_HEIGHT, EYE_HEIGHT);
    },
    eIds: (kind) => JSON.stringify(live().filter((e) => kind === "" || e.kind === kind).map((e) => e.id)),
    eNear: (x, y, r, kind) => {
      if (!finite(x) || !finite(y) || !finite(r)) return "[]";
      const near = live()
        .filter((e) => kind === "" || e.kind === kind)
        .map((e) => [e.id, (e.x - x) * (e.x - x) + (e.y - y) * (e.y - y)] as const)
        .filter(([, d]) => d <= r * r);
      near.sort((p, q) => p[1] - q[1]);
      return JSON.stringify(near.map(([id]) => id));
    },
    eGet: (id, field) => {
      const e = find(id);
      if (!e || e.dead) return field === "exists" ? false : undefined;
      switch (field) {
        case "exists":
          return true;
        case "kind":
        case "x":
        case "y":
        case "owner":
        case "team":
          return e[field];
        case "def":
          return defOf(e);
        case "state":
          return typeof (e as Entity & { state?: unknown }).state === "string" ? (e as Entity & { state: string }).state : "";
        default:
          throw new Error(`a thing has no "${String(field)}"`);
      }
    },
    eDo: (id, op, a, b) => {
      hs.must("Acting on a thing");
      hs.spendNativeWork(4);
      const e = find(id);
      if (!e || e.dead) return false;
      switch (op) {
        case "remove":
          ctx().world.remove(e, `script:${hs.id}`);
          return true;
        case "move":
          if (!finite(a) || !finite(b) || !inBounds(a, b)) return false;
          e.x = a;
          e.y = b;
          ctx().world.moved(e);
          return true;
        default:
          throw new Error(`a thing cannot "${String(op)}"`);
      }
    },
    spawn: (what, def, x, y, opts) => {
      hs.must("Putting something down");
      hs.spendNativeWork(32);
      if (!finite(x) || !finite(y) || !inBounds(x, y) || typeof def !== "string") return -1;
      const o = (typeof opts === "string" && opts !== "" ? JSON.parse(opts) : {}) as { angle?: number; params?: Record<string, string | number | boolean> };
      const angle = finite(o.angle ?? 0) ? (o.angle ?? 0) : 0;
      const c = ctx();
      switch (what) {
        case "item": {
          if (live().length >= ENTITIES_MOST) return -1;
          const item = ITEMS.find(def);
          if (!contentAllowed(c.state,def,"item") || !item?.droppable) return -1;
          if (item.lies !== undefined) {
            const bomb = bombOfItem(item.id);
            return bomb ? spawnDroppedBomb(c, bomb.id, { x, y, angle }).id : -1;
          }
          const d = c.world.spawn(PICKUP, { x, y, z: HAND_HEIGHT, vx: 0, vy: 0, vz: 0, angle, owner: -1, team: -1, item: newItem(c.state, item.id), spin: 0, age: 0, rack: -1 });
          c.emit("drop", { soldierId: -1, dropId: d.id, weapon: item.id, x, y, vx: 0, vy: 0 });
          return d.id;
        }
        case "vehicle": {
          const v = VEHICLES.find(def);
          if (!v || !c.state.rules.vehicles || live().length >= ENTITIES_MOST || c.world.all(VEHICLE).length + c.world.all(WRECK).length >= VEHICLES_MOST) return -1;
          return spawnVehicle(c, v, x, y, angle).id;
        }
        case "place": {
          if (live().length >= ENTITIES_MOST) return -1;
          const spawner = SPAWNERS[def as PlacementKind];
          if (!spawner) return -1;
          // (What a placement makes takes the map's ids or the match's: the thing it made is the newest in the store.)
          const before = c.state.entities.length;
          spawner(c, { kind: def, x, y, angle, ...(o.params ? { params: o.params } : {}) });
          return c.state.entities.length > before ? c.state.entities.at(-1)!.id : -1;
        }
        default:
          return -1;
      }
    },
    zone: (op, text) => {
      hs.must("Making a zone");
      hs.spendNativeWork(8);
      const z = JSON.parse(String(text)) as Partial<ScriptZone>;
      if (typeof z.id !== "string" || !ZONE_ID.test(z.id)) throw new Error(`a zone's id is letters, digits and . : - (48 at most)`);
      const zones = scriptsOf(ctx().state).zones;
      const at = zones.findIndex((q) => q.id === z.id);
      if (op === "remove") {
        if (at < 0) return false;
        zones.splice(at, 1);
        return true;
      }
      if (!finite(z.x ?? NaN) || !finite(z.y ?? NaN)) return false;
      const shape: ScriptZone = { id: z.id, x: z.x!, y: z.y!, r: Math.max(0, z.r ?? 0), w: Math.max(0, z.w ?? 0), h: Math.max(0, z.h ?? 0), angle: finite(z.angle ?? 0) ? (z.angle ?? 0) : 0 };
      if (shape.r === 0 && (shape.w === 0 || shape.h === 0)) throw new Error("a zone is a disc (r) or a box (w, h)");
      if (at >= 0) zones[at] = shape;
      else if (zones.length >= ZONES_MOST) throw new Error(`scripts keep ${ZONES_MOST} zones at most`);
      else zones.push(shape);
      return true;
    },
    map: () => {
      const m = ctx().map.data;
      const spawns: { x: number; y: number }[][] = [];
      for (const s of m.spawns) (spawns[s.team] ??= []).push({ x: s.x, y: s.y });
      const zones = REGION_KINDS.flatMap((kind) => regionsOf(m, kind).map((r) => `${kind}:${r.name !== "" ? r.name : r.index}`));
      const regions = REGION_KINDS.flatMap((kind) => {
        const placements = m.entities.filter((p) => p.kind === kind);
        return regionsOf(m, kind).map((r, i) => ({ kind, name: r.name, team: r.group, x: r.x, y: r.y, angle: placements[i]!.angle, w: r.halfLength * 2, h: r.halfWidth * 2, radius: r.radius }));
      });
      return JSON.stringify({ id: m.def.id, name: m.def.name, width: m.w, height: m.h, spawns: Array.from(spawns, (s) => s ?? []), zones, regions });
    },
  };
}
