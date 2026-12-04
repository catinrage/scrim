/**
 * Grass that grows (the owner: short grass coming out of the ground on the grass tiles, that reacts to the players,
 * the vehicles moving on it, the wind and the blasts): what bends the blades, kept in the grass field
 * (client/grass-field.ts), and the grass tiles in view, handed to the renderer (DrawLists.grass; render/grass.ts
 * draws the blades and sways them in the wind itself).
 *
 * What presses the grass, every frame, read from what the client knows (never a bot's mind):
 *  - a soldier on the floor: the blades part round its body and lean the way it goes, pressed under its feet;
 *  - a fallen one: pressed flat under it while it lies there;
 *  - a vehicle: flattened under its hull along the way it drives, pressed hard under its wheels (lanes that stay a
 *    while), parted at its sides; a wreck lies on the grass flat;
 *  - a blast (every `explode`): the grass thrown flat outward, burnt at its heart (the shock ring sways it as it
 *    passes, on the GPU);
 *  - a round striking the floor (an `impact` from above): a tuft kicked flat round it;
 *  - a fire on the ground (an area whose definition is hot): the grass under it burnt.
 * Only what the local eye sees presses it: an enemy hidden in the grass does not give itself away by it.
 */
import { AREA, areaExtent } from "../../sim/areas/area";
import { AREAS, VEHICLES } from "../../sim/content";
import { FLOOR } from "../../sim/map-types";
import { VEHICLE } from "../../sim/vehicles/vehicle";
import { WRECK } from "../../sim/vehicles/wreck";
import type { GrassView } from "../../render/frame";
import { GrassField } from "../grass-field";
import { VEHICLE_LOOKS } from "../looks/vehicle-looks";
import { hullSeenByEye } from "../renderers/fog";
import { seenByLocal } from "../seen";
import { registerDebug } from "../debug-ext";
import type { ClientContext, ClientSystem } from "../system";

/** How a body presses the grass: its reach (m) standing, more crouched; how far over, and how hard underfoot. */
const BODY = { reach: 0.45, crouched: 0.58, push: 0.6, run: 0.35, crush: 0.6 } as const;
/** A fallen body: its reach (m), how flat. */
const FALLEN = { reach: 0.65, push: 0.5, crush: 0.7 } as const;
/** A hull: the margin round it (m) the blades part over; a wheel's reach (m). */
const HULL = { margin: 0.35, push: 0.75, crush: 0.45, wheel: 0.32, wheelCrush: 1 } as const;
/** A fire burns the grass under it: its share of the area's radius, burnt a second. */
const FIRE = { share: 0.8, rate: 0.9 } as const;
/** A round into the floor: the tuft it kicks (m), how far over, how pressed. */
const KICK = { reach: 0.2, push: 0.8, crush: 0.2 } as const;
/** The field is stepped this often at most (s): what presses it is read, and it springs back, at 30 Hz. */
const STEP = 1 / 30;
/** The tiles beyond the view's edge given blades too (a blade leans over the edge). */
const MARGIN = 1;

export function grassSystem(): ClientSystem {
  const field = new GrassField();
  const blasts: { x: number; y: number; radius: number }[] = [];
  const kicks: { x: number; y: number }[] = [];
  let tiles = new Float32Array(4 * 512);
  let mapW = 0;
  let mapH = 0;
  let mapVersion = -1;
  let lastMapData: unknown = null;
  let baseGrass = 0;
  let hadStateTiles = false;
  let owed = 0;
  let any = false;
  const view: GrassView = { tiles, count: 0, field: field.bytes, w: 0, h: 0, res: field.res, version: 0 };
  const offs: (() => void)[] = [];
  const clear = (): void => {
    blasts.length = 0;
    kicks.length = 0;
    field.clear();
  };

  /**
   * Size the field for the match's map, and see whether it has any grass at all — scanning the base map once and
   * checking only `state.tiles` overrides when `map.version` bumps.
   */
  function fit(ctx: ClientContext): void {
    const map = ctx.sim.map;
    if (map.w === mapW && map.h === mapH && map.version === mapVersion && map.data === lastMapData) return;
    const grass = (tx: number, ty: number): boolean => map.floorAt(tx, ty) === FLOOR.grass && map.heightAt(tx, ty) === 0;
    const newMap = map.data !== lastMapData || map.w !== mapW || map.h !== mapH;
    const d = map.data;
    if (newMap) {
      let n = 0;
      for (let i = 0; i < d.floor.length; i++) if (d.floor[i] === FLOOR.grass && d.height[i] === 0) n++;
      baseGrass = n;
      lastMapData = d;
    }
    const stateTiles = ctx.sim.state.tiles;
    let found = false;
    // Direct `map.setTile` bypass without `state.tiles` (synthetic test): fall back to scanning `map.tiles`.
    if (stateTiles.length === 0 && ((!newMap && !hadStateTiles) || (newMap && map.version > 0))) {
      for (let ty = 0; ty < map.h && !found; ty++) for (let tx = 0; tx < map.w; tx++) if (grass(tx, ty)) { found = true; break; }
    } else {
      let count = baseGrass;
      const curFloor = map.tiles.floor;
      const curHeight = map.tiles.height;
      for (let k = 0; k < stateTiles.length; k++) {
        const i = stateTiles[k]!.i;
        const was = d.floor[i] === FLOOR.grass && d.height[i] === 0;
        const now = curFloor[i] === FLOOR.grass && curHeight[i] === 0;
        if (now && !was) count++;
        else if (was && !now) count--;
      }
      found = count > 0;
    }
    hadStateTiles = stateTiles.length > 0;
    // (A map with no grass keeps a field of a cell; the grid is made again only when its size changes.)
    if (map.w !== mapW || map.h !== mapH || found !== any) field.resize(found ? map.w : 1, found ? map.h : 1, grass);
    mapW = map.w;
    mapH = map.h;
    mapVersion = map.version;
    any = found;
  }

  /** A point of a hull's frame (x forward, y right) in the world. */
  const pt = { x: 0, y: 0 };
  const world = (x: number, y: number, angle: number, fx: number, fy: number): typeof pt => {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    pt.x = x + c * fx - s * fy;
    pt.y = y + s * fx + c * fy;
    return pt;
  };

  /** A hull of `def` at (x, y) facing `angle`, going (vx, vy): flat under it, parted round it, pressed under its wheels. */
  function hull(def: string, x: number, y: number, angle: number, vx: number, vy: number, dt: number, wreck: boolean): void {
    const v = VEHICLES.find(def);
    if (!v) return;
    const speed = Math.hypot(vx, vy);
    const dx = speed > 0.3 ? vx / speed : 0;
    const dy = speed > 0.3 ? vy / speed : 0;
    const hl = v.hull.length / 2;
    const hw = v.hull.width / 2;
    // Discs along its length, as wide as it is (and the margin): the grass parts round it and lies the way it goes.
    const r = hw + HULL.margin;
    const n = Math.max(2, Math.ceil((hl * 2) / r) + 1);
    for (let k = 0; k < n; k++) {
      const f = -hl + (hl * 2 * k) / (n - 1);
      world(x, y, angle, f, 0);
      field.press(pt.x, pt.y, r, wreck ? 0.9 : HULL.push, dx, dy, wreck ? 0.9 : HULL.crush, dt);
    }
    const look = VEHICLE_LOOKS.find(def);
    if (!look || wreck) return;
    for (const c of look.contacts) {
      world(x, y, angle, c.x, c.y);
      field.press(pt.x, pt.y, HULL.wheel, 1, dx, dy, HULL.wheelCrush * Math.min(1, 0.4 + speed / 3), dt);
    }
  }

  return {
    name: "grass",
    attach(ctx) {
      const ev = ctx.sim.events;
      offs.push(
        ev.on("explode", (e) => {
          if (blasts.length < 32) blasts.push({ x: e.x, y: e.y, radius: e.radius });
        }),
        ev.on("impact", (e) => {
          if (e.nz > 0.7 && e.z < 0.05 && kicks.length < 128) kicks.push({ x: e.x, y: e.y });
        }),
        ev.on("reset", clear),
        registerDebug("grass", {
          /** The map's grass, the tiles drawn last frame, the cells still settling. */
          stats: () => ({ any, tiles: view.count, active: field.active, w: field.w, h: field.h, res: field.res }),
          /** The field's cell under (x, y): its bend, how pressed and how burnt. */
          at: (x: number, y: number) => {
            const i = Math.floor(y * field.res) * field.w + Math.floor(x * field.res);
            return { bend: [field.bend[i * 2], field.bend[i * 2 + 1]], crush: field.crush[i], burn: field.burn[i], bytes: [...field.bytes.subarray(i * 4, i * 4 + 4)] };
          },
        }),
      );
    },
    update(ctx, frame) {
      fit(ctx);
      owed += Math.max(0, frame.dt);
      if (any && owed < STEP) return;
      const dt = Math.min(owed, 0.25);
      owed = 0;
      if (!any || dt <= 0) {
        blasts.length = 0;
        kicks.length = 0;
        return;
      }
      const map = ctx.sim.map;
      for (const b of blasts) field.blast(b.x, b.y, b.radius);
      blasts.length = 0;
      // (Only where the local eye sees the floor: a round into the grass behind a wall tells nothing.)
      for (const k of kicks) if (ctx.visibility.canSee(k.x, k.y, 0)) field.press(k.x, k.y, KICK.reach, KICK.push, 0, 0, KICK.crush, 1);
      kicks.length = 0;
      for (const s of ctx.sim.state.soldiers) {
        if (s.seat >= 0 || map.groundAt(s.x, s.y) > 0) continue;
        if (!s.alive) {
          if (ctx.visibility.canSee(s.x, s.y, 0.3)) field.press(s.x, s.y, FALLEN.reach, FALLEN.push, 0, 0, FALLEN.crush, dt);
          continue;
        }
        if (!seenByLocal(ctx, s)) continue;
        const speed = Math.hypot(s.vx, s.vy);
        const run = Math.min(1, speed / 5);
        const dx = speed > 0.2 ? s.vx / speed : 0;
        const dy = speed > 0.2 ? s.vy / speed : 0;
        const reach = s.crouch > 0.5 ? BODY.crouched : BODY.reach;
        field.press(s.x, s.y, reach, BODY.push + BODY.run * run, dx * 0.8, dy * 0.8, BODY.crush, dt);
      }
      for (const e of ctx.sim.world.all(VEHICLE)) {
        if (!hullSeenByEye(ctx, e.owner, e.team, e.x, e.y, e.angle, VEHICLES.get(e.def).hull)) continue;
        hull(e.def, e.x, e.y, e.angle, e.vx, e.vy, dt, false);
      }
      for (const w of ctx.sim.world.all(WRECK)) hull(w.def, w.x, w.y, w.angle, 0, 0, dt, true);
      for (const a of ctx.sim.world.all(AREA)) {
        const heat = AREAS.find(a.def)?.heat ?? 0;
        if (heat <= 0 || a.strength <= 0) continue;
        const r = areaExtent(a).radius * FIRE.share;
        if (r > 0.1) field.scorch(a.x, a.y, r, FIRE.rate * heat * Math.min(1, a.strength), dt);
      }
      field.step(dt);
    },
    draw(ctx, _frame, out) {
      if (!any) return;
      const map = ctx.sim.map;
      const cam = ctx.camera.view();
      const halfW = (cam.viewHeight * ctx.aspect()) / 2 + MARGIN;
      const halfH = cam.viewHeight / 2 + MARGIN;
      const x0 = Math.max(0, Math.floor(cam.x - halfW));
      const x1 = Math.min(map.w - 1, Math.floor(cam.x + halfW));
      const y0 = Math.max(0, Math.floor(cam.y - halfH));
      const y1 = Math.min(map.h - 1, Math.floor(cam.y + halfH));
      const grass = (tx: number, ty: number): boolean => map.floorAt(tx, ty) === FLOOR.grass && map.heightAt(tx, ty) === 0;
      let n = 0;
      for (let ty = y0; ty <= y1; ty++) {
        for (let tx = x0; tx <= x1; tx++) {
          if (!grass(tx, ty)) continue;
          if ((n + 1) * 4 > tiles.length) {
            const more = new Float32Array(tiles.length * 2);
            more.set(tiles);
            tiles = more;
          }
          const mask = (grass(tx - 1, ty) ? 1 : 0) | (grass(tx + 1, ty) ? 2 : 0) | (grass(tx, ty - 1) ? 4 : 0) | (grass(tx, ty + 1) ? 8 : 0);
          tiles[n * 4] = tx;
          tiles[n * 4 + 1] = ty;
          tiles[n * 4 + 2] = mask;
          tiles[n * 4 + 3] = 0;
          n++;
        }
      }
      view.tiles = tiles;
      view.count = n;
      view.field = field.bytes;
      view.w = field.w;
      view.h = field.h;
      view.res = field.res;
      view.version = field.version;
      out.grass = view;
    },
    clearRound: clear,
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
    },
  };
}
