/**
 * The roof layer (overhead round, docs/tracks/overhead.md): every covered tile's roof — it stops the rain and
 * throws a shadow — drawn faintly over what is under it (render/glsl/entity-roof.ts), one quad per rectangle of
 * roof in view (client/overhead.ts roofRects), in the overhead layer: after the particles under it. Nothing on a
 * map without roofs. `__scrim.ext.overhead`: the layer on or off (the perf A/B: off draws every canopy in the old
 * order too), its rectangles, what the last frame drew.
 */
import type { GameMap } from "../../sim/game-map";
import { COVERED_ROOF_HEIGHT, TILE_FLAG } from "../../sim/map-types";
import { registerDebug } from "../debug-ext";
import { MAX_EDGES, OVERHEAD, OVERHEAD_ORDER, overheadDraw, roofRects, roofsInView, type RoofRect } from "../overhead";
import { viewRect } from "../world-props";
import type { ClientContext, ClientSystem } from "../system";
import { canvasTiles } from "../build/roofed";

/** How far past the floor's view a roof may still show (m): a roof leans out from the view's centre. */
const VIEW_MARGIN = 1;

/** Compact signature of roof-affecting overrides in `sim.state.tiles` plus standing building canvases (O(changed tiles)). */
function roofSignature(map: GameMap, list: readonly { readonly i: number }[], canvas: readonly { x: number; y: number }[]): string {
  const d = map.data;
  const tiles = map.tiles;
  // Base map's covered/height vs current overrides: only tiles in `state.tiles` can differ from `map.data`.
  let sig = "";
  for (let k = 0; k < list.length; k++) {
    const i = list[k]!.i;
    const baseRoof = (d.flags[i]! & TILE_FLAG.Covered) !== 0 && d.height[i]! <= COVERED_ROOF_HEIGHT + 0.01;
    const nowRoof = (tiles.flags[i]! & TILE_FLAG.Covered) !== 0 && tiles.height[i]! <= COVERED_ROOF_HEIGHT + 0.01;
    const floor = tiles.floor[i]!;
    if (baseRoof !== nowRoof || (nowRoof && floor !== d.floor[i]!)) sig += `${i}:${nowRoof ? 1 : 0}:${floor},`;
  }
  if (canvas.length > 0) {
    sig += "|";
    for (let k = 0; k < canvas.length; k++) sig += `${canvas[k]!.x},${canvas[k]!.y};`;
  }
  return sig;
}

export function roofsSystem(): ClientSystem {
  let rects: RoofRect[] = [];
  /** Each rect's outline segments as the shader reads them (uExtra), packed once. */
  const outlines = new Map<RoofRect, Float32Array>();
  const shown: RoofRect[] = [];
  const P0 = [0, 0, 0, 0];
  const P1 = [0, 0, 0, 0];
  const P2 = [0, 0, 0, 0];
  const stats = { rects: 0, drawn: 0, rebuilds: 0 };
  /** The map's tile version the rects were built from (a changed tile rebuilds them only if roofs/canvases changed). */
  let built = -1;
  let lastData: GameMap["data"] | null = null;
  let baseAwnings: { x: number; y: number }[] = [];
  let lastSig = "";
  let hadStateTiles = false;
  const build = (map: GameMap, sim: ClientContext["sim"], force = false): void => {
    const canvas = canvasTiles(sim);
    const sameMap = map.data === lastData;
    if (!sameMap) {
      lastData = map.data;
      baseAwnings = map.data.props.filter((p) => p.kind === "awning");
    }
    const stateTiles = sim.state.tiles;
    const sig = roofSignature(map, stateTiles, canvas);
    // If `map.version` changed while `state.tiles` stayed empty (direct map.setTile in a test), rebuild safely.
    const bypassed = sameMap && stateTiles.length === 0 && !hadStateTiles;
    hadStateTiles = stateTiles.length > 0;
    built = map.version;
    if (!force && sameMap && !bypassed && sig === lastSig) return;
    lastSig = sig;
    // Where an awning hangs, or a tent's own canvas lies, that is the tile's cover: drawn by itself.
    rects = roofRects(map.tiles, canvas.length > 0 ? [...baseAwnings, ...canvas] : baseAwnings);
    outlines.clear();
    for (const r of rects) outlines.set(r, Float32Array.from({ length: MAX_EDGES * 4 }, (_, i) => r.edges[i] ?? 0));
    stats.rects = rects.length;
    stats.rebuilds++;
  };
  return {
    name: "roofs",
    attach(ctx) {
      build(ctx.sim.map, ctx.sim, true);
      registerDebug("overhead", {
        /** The overhead layer on or off (no argument: as it is); returns whether it is on. */
        enabled: (on?: boolean) => {
          if (on !== undefined) OVERHEAD.enabled = on;
          return OVERHEAD.enabled;
        },
        rects: () => rects.map((r) => ({ ...r })),
        stats: () => ({ ...stats }),
      });
    },
    draw(ctx, _frame, out) {
      stats.drawn = 0;
      if (ctx.sim.map.version !== built) build(ctx.sim.map, ctx.sim);
      if (!OVERHEAD.enabled || rects.length === 0) return;
      const cam = ctx.camera.view();
      for (const r of roofsInView(rects, viewRect(cam.x, cam.y, cam.viewHeight, ctx.aspect(), VIEW_MARGIN), shown)) {
        P0[0] = r.x0;
        P0[1] = r.y0;
        P0[2] = r.x1;
        P0[3] = r.y1;
        P1[0] = r.material;
        P1[1] = r.alongX ? 1 : 0;
        P1[2] = r.rx0;
        P1[3] = r.ry0;
        P2[0] = r.edges.length / 4;
        // Seen from a camera in the sky (a drone's), a roof is solid: what is under it is hidden.
        P2[1] = ctx.camera.sky;
        const extra = outlines.get(r);
        const d = out.entities.add("roof-layer", (r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2, COVERED_ROOF_HEIGHT, 0, (r.x1 - r.x0) / 2, (r.y1 - r.y0) / 2, OVERHEAD_ORDER.roof, P0, P1, P2, undefined, extra);
        d.scenery = true;
        overheadDraw(d, COVERED_ROOF_HEIGHT, out);
        stats.drawn++;
      }
    },
  };
}
