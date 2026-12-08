/**
 * FrameBuilder: sim state + client systems → the renderer's FrameView (the
 * role of Sonic Sense's SceneBuilder). Owns reusable draw lists so a frame
 * allocates almost nothing; culls and budgets lights.
 */
import type { RGB } from "../core/math";
import type {
  DecalStamp,
  EntityDraw,
  FogView,
  FrameView,
  LightView,
  PostParams,
  ColumnView,
  ShockView,
  SkyView,
  SmokeView,
  CarveView,
  WeatherView,
  WindowView,
  MeltView,
  GrassView,
  GasView,
  FrostView,
  HeatStamp,
  DarkView,
  CustomPostView,
  CustomAtmosphereView,
  CustomShaderView,
} from "../render/frame";
import type { WindowRequest } from "./sub-views";
import { EYE_SIGHT_LIMIT, MAX_LIGHTS, MAX_SHOCKS, MAX_SMOKES } from "../render/frame-uniforms";
import type { EntityShaderId } from "../render/glsl/entities";
import type { SmokeCloud } from "../sim/state";
import { LightBudget } from "./light-budget";
import { limitCarves, smokeDisc } from "./sight-carve";
import { markSmokeLights, type SmokeGround } from "./smoke-light";
import { areaLookOf } from "./looks/area-looks";
import { hash2 } from "../core/rng";
import { resetTransientPost } from "./post";
import { skyAt } from "./sky";
import type { ClientContext, ClientSystem, FrameInfo } from "./system";
import type { DevourTarget } from "./systems/arcana/devour-target";
import { isNonStandardAspect, playBoxUv } from "./view-box";

/** Pooled entity draw calls. */
export class EntityList {
  private readonly pool: EntityDraw[] = [];
  readonly items: EntityDraw[] = [];

  clear(): void {
    this.items.length = 0;
  }

  /**
   * Add a quad drawn by `shader` at (x, y) and height z, rotated by `rot`,
   * with half extents hw × hh. p0..p3 fill uP[0..3]; `extra` fills uExtra.
   */
  add(
    shader: EntityShaderId,
    x: number,
    y: number,
    z: number,
    rot: number,
    hw: number,
    hh: number,
    order: number,
    p0: ArrayLike<number>,
    p1?: ArrayLike<number>,
    p2?: ArrayLike<number>,
    p3?: ArrayLike<number>,
    extra?: Float32Array,
    additive = false,
  ): EntityDraw {
    let d = this.pool[this.items.length];
    if (!d) {
      d = { shader, x, y, z, rot, hw, hh, order, params: new Float32Array(16) };
      this.pool.push(d);
    }
    d.shader = shader;
    d.x = x;
    d.y = y;
    d.z = z;
    d.rot = rot;
    d.hw = hw;
    d.hh = hh;
    d.order = order;
    d.additive = additive;
    d.depth = false;
    d.overhead = false;
    d.aloft = false;
    d.scenery = false;
    d.entityId = undefined;
    d.visualScale = d.opacity = undefined;
    d.params.fill(0);
    d.params.set(p0, 0);
    if (p1) d.params.set(p1, 4);
    if (p2) d.params.set(p2, 8);
    if (p3) d.params.set(p3, 12);
    d.extra = extra;
    this.items.push(d);
    return d;
  }
}

export interface LightInput {
  x: number;
  y: number;
  z: number;
  color: RGB;
  radius: number;
  /**
   * Its cone, omitted for an omni light: the x and y of its unit axis — a level cone's are a unit vector; one pitched
   * down has them shorter, by the cosine of its pitch (the shaders take z from them: core/light-cone.ts) — and the
   * cosines of its core's and its soft edge's half-angles.
   */
  cone?: { x: number; y: number; inner: number; outer: number };
  /** Casts shadows through an occlusion row (M1). */
  shadows?: boolean;
  /** Higher wins when over budget (muzzle flashes and explosions beat lamps). */
  priority?: number;
  /** Distance² falloff coefficient (render/frame-uniforms LIGHT_FALLOFF when missing): lower reaches further. */
  falloff?: number;
  // appended (Phase 4: the laser rifle's beam)
  /**
   * A line light: it shines from the segment from (x, y, z) − line to (x, y, z) + line (its middle, and its half
   * length), `radius` m round it; omni. Its shadow row is its middle's.
   */
  line?: { x: number; y: number; z: number };
  /** True for static map scenery lamps so they still illuminate Fog-Masked Fill outer margins. */
  scenery?: boolean;
}

/** Lights requested this frame; culled to the view and budgeted to MAX_LIGHTS. */
export class LightList {
  readonly requests: LightInput[] = [];

  clear(): void {
    this.requests.length = 0;
  }

  add(light: LightInput): void {
    this.requests.push(light);
  }
}

export interface DrawLists {
  /** Visible loose objects and fallen bodies that a consuming field may animate after their removal. */
  devour: DevourTarget[];
  entities: EntityList;
  lights: LightList;
  shocks: ShockView[];
  decals: DecalStamp[];
  post: PostParams;
  sky: SkyView;
  fog: FogView;
  /** The weather as the renderer draws it (the weather system fills it every frame; weather round). */
  weather: WeatherView;
  // appended (the fix round: heat melts the snow)
  /** Heat on the snow this frame (client/systems/snow-melt.ts fills it; render/melt.ts draws it). */
  melt: MeltView;
  // appended (the gas round)
  /** Toxic clouds drawn as volumes this frame (client/systems/area-gas.ts fills it; render/gas.ts draws it). */
  gases: GasView[];
  /**
   * The top (m) of the highest overhead entity drawn this frame (EntityDraw.overhead: a palm's crown, an awning,
   * the roof layer; -Infinity: none), raised by whoever draws one: the particles above it are drawn over the
   * overhead layer, the others under it (overhead round).
   */
  overheadTop: number;
  // appended (thermal goggles)
  /** What is hot this frame, for the thermal view (client/systems/thermal.ts fills it while the view shows; render/heat.ts). */
  heat: HeatStamp[];
  // appended (the freeze grenade)
  /** Frost on the ground this frame (client/systems/area-frost.ts fills it; render/frost.ts draws it). */
  frosts: FrostView[];
  // appended (light and shadow)
  /** Columns of light drawn as volumes this frame (client/systems/arcana/column-fx.ts fills it; render/column.ts draws it). */
  columns: ColumnView[];
  // appended (grass that grows)
  /** The grass in view this frame (client/systems/grass.ts sets it; render/grass.ts draws it); null: none. */
  grass: GrassView | null;
  // appended (scriptable Tier 1 & Tier 4 graphics: client/systems/script-graphics.ts)
  customPost: CustomPostView | null;
  customAtmosphere: CustomAtmosphereView | null;
  customShader: CustomShaderView | null;
}

/**
 * How dense smoke is to eyes that see heat (the thermal view, `post.thermal`): the frame's clouds thinned to this share
 * — their veil over what is in them all but gone, and never dense enough to stop the eye's row (sim/thermal-sight.ts).
 */
export const THERMAL_SMOKE = 0.12;

/** No decals: a window's view stamps none (the frame's are stamped once, into the one decal map). */
const NO_DECALS: readonly DecalStamp[] = [];

/** Clear, calm, dry: the weather view before any system fills it. */
export function clearWeatherView(): WeatherView {
  return {
    rain: 0,
    snow: 0,
    mist: 0,
    storm: 0,
    extinction: 0,
    wet: 0,
    puddles: 0,
    snowCover: 0,
    sight: EYE_SIGHT_LIMIT,
    dust: 0,
    blowingSnow: 0,
    flash: 0,
    flashDirX: 0,
    flashDirY: 0,
    flashDirZ: 1,
    overcast: 0,
    mistDriftX: 0,
    mistDriftY: 0,
    sandDriftX: 0,
    sandDriftY: 0,
    drops: 0,
    flakes: 0,
    splashes: 0,
  };
}

export function createDrawLists(post: PostParams): DrawLists {
    return {
      devour: [],
      entities: new EntityList(),
      lights: new LightList(),
      shocks: [],
      decals: [],
      post,
      sky: skyAt(18),
      fog: {
        enabled: 0,
        eyeX: 0,
        eyeY: 0,
        eyeZ: 1.6,
        outsideDim: 0.55,
        desaturate: 0.6,
        cool: 0.5,
        aim: 0,
        focusCos: Math.cos((150 / 2) * (Math.PI / 180)),
        focusDim: 0.15,
      },
      weather: clearWeatherView(),
      overheadTop: -Infinity,
      melt: { clock: 0, any: false, clear: false, stamps: [] },
      gases: [],
      heat: [],
      frosts: [],
      columns: [],
      grass: null,
      customPost: null,
      customAtmosphere: null,
      customShader: null,
    };
  }


export class FrameBuilder {
  /** Lights drawn at most (the graphics quality's budget; MAX_LIGHTS at most). */
  lightBudget = MAX_LIGHTS;
  /** Debug (perf proof): false leaves every light unmarked, so none crosses smoke (the rendering before the smoke-lights round). */
  smokeLights = true;
  private readonly lists: DrawLists;
  private readonly lightViews: LightView[] = [];
  /** The frame's light budget, and each portal window's (client/light-budget.ts: they hold room over frames). */
  private readonly budget = new LightBudget();
  private readonly windowBudgets: LightBudget[] = [];
  private readonly smokeViews: (SmokeView & { carves: CarveView[] })[] = [];
  /** The portals' windows this frame and each one's lights (the portal gun: reused). */
  private readonly windowViews: WindowView[] = [];
  private readonly windowLights: LightView[][] = [];
  private clearDecalsNext = false;

  constructor(post: PostParams) { this.lists = createDrawLists(post); }

  build(ctx: ClientContext, frame: FrameInfo, systems: readonly ClientSystem[]): FrameView {
    const L = this.lists;
    L.entities.clear();
    L.devour.length = 0;
    L.lights.clear();
    L.shocks.length = 0;
    L.decals.length = 0;
    L.overheadTop = -Infinity;
    L.melt.stamps.length = 0;
    L.melt.clear = false;
    L.gases.length = 0;
    L.heat.length = 0;
    L.frosts.length = 0;
    L.columns.length = 0;
    L.grass = null;
    L.customPost = null;
    L.customAtmosphere = null;
    L.customShader = null;
    resetTransientPost(L.post);
    for (const s of systems) s.draw?.(ctx, frame, L);
    const camera = ctx.camera.view();
    const aspect = ctx.aspect();
    if (ctx.camera.clipPlayBox && !ctx.camera.override && isNonStandardAspect(aspect)) {
      const box = playBoxUv(aspect);
      L.post.playBox = { halfU: box.halfU, halfV: box.halfV, mode: ctx.camera.viewportMode };
    }
    const clearDecals = this.clearDecalsNext;
    this.clearDecalsNext = false;
    const lights = this.budgetLights(camera.x, camera.y, camera.viewHeight * ctx.aspect(), camera.viewHeight, frame.realDt);
    const overhead = L.overheadTop === -Infinity ? Infinity : L.overheadTop;
    // (Set by a system's draw, above: the type cannot tell.)
    const grass = L.grass as GrassView | null;
    const customPost = L.customPost as CustomPostView | null;
    const customAtmosphere = L.customAtmosphere as CustomAtmosphereView | null;
    const customShader = L.customShader as CustomShaderView | null;
    // Through the thermal view the smoke is thin: its veil all but gone, the eye's row not stopped by it.
    const smokes = this.smokesNear(ctx.sim.world.sightBlockers(), camera.x, camera.y, 1 - (1 - THERMAL_SMOKE) * Math.min(1, L.post.thermal ?? 0), ctx.sim.map);
    // Which lights cross smoke (smoke-lights round): only those get smoke rows on the GPU.
    if (this.smokeLights) markSmokeLights(lights, smokes, ctx.sim.map);
    const view: FrameView = {
      time: frame.time,
      dt: frame.dt,
      camera,
      sky: L.sky,
      fog: L.fog,
      lights,
      shocks: L.shocks.length > MAX_SHOCKS ? L.shocks.slice(0, MAX_SHOCKS) : L.shocks,
      smokes,
      entities: L.entities.items,
      // Particles above every canopy drawn go over the overhead layer (none drawn: no split).
      glow: ctx.glow.batch(overhead),
      lit: ctx.lit.batch(overhead),
      decals: L.decals,
      clearDecals,
      post: L.post,
      weather: L.weather,
      melt: L.melt,
      gases: L.gases,
      heat: L.heat,
      frosts: L.frosts,
      columns: L.columns,
      ...(grass && grass.count > 0 ? { grass } : {}),
      ...(customPost ? { customPost } : {}),
      ...(customAtmosphere ? { customAtmosphere } : {}),
      ...(customShader ? { customShader } : {}),
    };
    // Portals' windows (the portal gun, client/sub-views.ts): each a view of its own round the other end.
    const asked = ctx.subViews?.windows;
    if (asked && asked.length > 0) view.windows = this.windowsFor(ctx, view, asked, frame.realDt);
    return view;
  }

  /**
   * The windows asked for this frame; a live one with its FrameView: the frame's world (entities, particles, smoke,
   * sky, weather) seen by its camera over the other end's window, its fog of war's eye where that end looks out (no
   * focus cone), and its own lights — the requests budgeted to its view, as the frame's are to the camera's.
   */
  private windowsFor(ctx: ClientContext, main: FrameView, asked: readonly WindowRequest[], realDt: number): WindowView[] {
    const out = this.windowViews;
    out.length = 0;
    let live = 0;
    for (const w of asked) {
      const shape = { x: w.x, y: w.y, nx: w.nx, ny: w.ny, fromX: w.fromX, fromY: w.fromY, fromNx: w.fromNx, fromNy: w.fromNy, reach: w.reach, wide: w.wide, rim: w.rim, core: w.core, open: w.open, shows: w.shows, seed: w.seed };
      if (!w.live) {
        out.push({ ...shape, shows: 0 });
        continue;
      }
      const lights = this.budgetLights(w.camX, w.camY, w.viewHeight, w.viewHeight, realDt, (this.windowBudgets[live] ??= new LightBudget()), (this.windowLights[live++] ??= []));
      if (this.smokeLights) markSmokeLights(lights, main.smokes, ctx.sim.map);
      const fog = { ...main.fog, eyeX: w.eyeX, eyeY: w.eyeY, eyeZ: w.eyeZ, aim: w.aim, focusDim: 0 };
      const camera = { x: w.camX, y: w.camY, viewHeight: w.viewHeight, height: main.camera.height };
      const view: FrameView = { ...main, camera, fog, lights, decals: NO_DECALS, clearDecals: false, windows: undefined, hide: w.hide };
      out.push({ ...shape, view });
    }
    return out;
  }

  /** Wipe the decal map on the next frame (sandbox restart). */
  clearDecals(): void {
    this.clearDecalsNext = true;
  }

  /**
   * Smoke clouds as sight sees them (sim/smoke.ts): all of them (MAX_SMOKES =
   * the sim's cap; the nearest to the camera if ever more), with the holes
   * carved through them (the least filled in, MAX_CARVES over all); `density`
   * the share of theirs the frame shows (the thermal view's thin smoke).
   */
  private smokesNear(clouds: readonly SmokeCloud[], cx: number, cy: number, density = 1, map?: SmokeGround): SmokeView[] {
    const out = this.smokeViews;
    out.length = 0;
    for (const c of clouds) {
      const d = smokeDisc(c);
      if (!d) continue;
      const view: SmokeView & { carves: CarveView[] } = density < 1 ? { ...d, density: d.density * density } : d;
      // A darkness (its area's look: client/looks/area-looks.ts `dark`) is drawn as a volume of its own (render/dark.ts).
      const dark = darkViewOf(c, map);
      if (dark) view.dark = dark;
      out.push(view);
    }
    if (out.length > MAX_SMOKES) {
      out.sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy));
      out.length = MAX_SMOKES;
    }
    limitCarves(out);
    return out;
  }

  /** The lights that touch the view, the lightBudget (≤ MAX_LIGHTS) most important (client/light-budget.ts; into `out`). */
  private budgetLights(cx: number, cy: number, viewW: number, viewH: number, dt: number, budget: LightBudget = this.budget, out: LightView[] = this.lightViews): LightView[] {
    return budget.pick(this.lists.lights.requests, cx, cy, viewW, viewH, this.lightBudget, dt, out);
  }
}

/** A cloud's darkness as the renderer draws it (its area's `dark` look), or null: it is no darkness. */
function darkViewOf(c: Readonly<SmokeCloud>, map?: SmokeGround): DarkView | null {
  const def = (c as { readonly def?: string }).def;
  const look = def === undefined ? undefined : areaLookOf(def).dark;
  if (!look) return null;
  return {
    ground: map ? map.groundAt(c.originX ?? c.x, c.originY ?? c.y) : 0,
    seed: hash2(c.id, 3, 7),
    age: c.age,
    tint: look.tint,
    ember: look.ember,
    tendrils: look.tendrils,
    crawl: look.crawl,
    halo: look.halo,
    dim: look.dim,
    veins: look.veins,
  };
}

