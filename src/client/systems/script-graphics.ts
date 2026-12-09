/**
 * Client system for Tier 1 & Tier 4 scriptable graphics:
 * - Reads replicated `$gfx:post`, `$gfx:atmo`, `$gfx:cam`, `$gfx:shader` from `ctx.sim.state.scripts`
 *   resolving owner > team > public precedence.
 * - Smoothly interpolates post grade, atmosphere, and camera overrides over `transition` seconds.
 * - Handles one-shot `scriptMedia` `"gfxShake"` and `"gfxFlash"` events (respecting `to`/`team` & `reduceFlashes`).
 * - Feeds `out.customPost`, `out.customAtmosphere`, `out.customShader`, sky/weather tints, and camera zoom/offset/roll.
 */
import type { RGB } from "../../core/math";
import { isCustomGradeActive } from "../../render/custom-post";
import type { CustomAtmosphereView, CustomPostView, CustomShaderView } from "../../render/frame";
import {
  GFX_EVENT_FLASH,
  GFX_EVENT_SHAKE,
  GFX_KEYS,
  GFX_MEDIA_KIND,
  intToRgb,
  parseHexRgb,
  sanitizeAtmosphereOverride,
  sanitizeCameraOverride,
  sanitizePostOverride,
  sanitizeShaderSpec,
  type StoredShaderSpec,
} from "../../script/graphics-protocol";
import type { AtmosphereOverride, CameraOverride, PostOverride } from "../../script/guest/graphics";
import type { SimEventMap } from "../../sim/events";
import { soldierControlMode } from "../../sim/scripts/control-mode";
import type { ScriptsState } from "../../sim/scripts/types";
import { cursorClaimsFor } from "../../ui/cursor-claim";
import { LOOK_AHEAD, LOOK_AHEAD_MAX } from "../camera";
import { flashGain, raiseFlash } from "../post";
import type { ClientContext, ClientSystem } from "../system";
import { gustOf } from "../weather-sky";

const DEFAULT_TRANSITION = 0.25;
const DEG_TO_RAD = Math.PI / 180;

export interface ResolvedScriptGraphics {
  readonly post: PostOverride | null;
  readonly atmo: AtmosphereOverride | null;
  readonly cam: CameraOverride | null;
  readonly shader: { readonly id: string; readonly uniforms: Readonly<Record<string, number | readonly number[]>> } | null;
}

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const mergeObj = <T extends object>(prev: T | null, next: T): T => (prev ? { ...prev, ...next } : next);

/**
 * Resolve effective script graphics for `(localId, localTeam)` from replicated `scripts.bags`,
 * enforcing owner > team > public precedence. Pure helper (zero DOM/GL).
 */
export function resolveScriptGraphics(
  scripts: Readonly<ScriptsState> | undefined,
  localId: number,
  localTeam: number,
): ResolvedScriptGraphics {
  if (!scripts?.bags) return { post: null, atmo: null, cam: null, shader: null };

  let pubPost: PostOverride | null = null;
  let teamPost: PostOverride | null = null;
  let ownPost: PostOverride | null = null;
  let pubAtmo: AtmosphereOverride | null = null;
  let pubCam: CameraOverride | null = null;
  let ownCam: CameraOverride | null = null;
  let pubShader: StoredShaderSpec | null = null;
  let ownShader: StoredShaderSpec | null = null;

  const idKey = localId >= 0 ? String(localId) : "";
  const teamKey = localTeam >= 0 ? String(localTeam) : "";

  for (const bagName in scripts.bags) {
    const bag = scripts.bags[bagName];
    if (!bag) continue;
    const data = bag.data;

    if (data[GFX_KEYS.post] !== undefined) {
      const p = sanitizePostOverride(data[GFX_KEYS.post]);
      if (p) pubPost = mergeObj(pubPost, p);
    }
    if (teamKey && isRecord(data[GFX_KEYS.postTeam])) {
      const tRaw = (data[GFX_KEYS.postTeam] as Record<string, unknown>)[teamKey];
      if (tRaw !== undefined) {
        const p = sanitizePostOverride(tRaw);
        if (p) teamPost = mergeObj(teamPost, p);
      }
    }
    if (data[GFX_KEYS.atmo] !== undefined) {
      const a = sanitizeAtmosphereOverride(data[GFX_KEYS.atmo]);
      if (a) pubAtmo = mergeObj(pubAtmo, a);
    }
    if (data[GFX_KEYS.cam] !== undefined) {
      const c = sanitizeCameraOverride(data[GFX_KEYS.cam]);
      if (c) pubCam = mergeObj(pubCam, c);
    }
    if (data[GFX_KEYS.shader] !== undefined) {
      const s = sanitizeShaderSpec(data[GFX_KEYS.shader]);
      if (s) pubShader = s;
    }

    if (idKey && bag.soldiers[idKey]) {
      const row = bag.soldiers[idKey]!;
      const rawPost = row[GFX_KEYS.postOwn] ?? row[GFX_KEYS.post];
      if (rawPost !== undefined) {
        const p = sanitizePostOverride(rawPost);
        if (p) ownPost = mergeObj(ownPost, p);
      }
      const rawCam = row[GFX_KEYS.camOwn] ?? row[GFX_KEYS.cam];
      if (rawCam !== undefined) {
        const c = sanitizeCameraOverride(rawCam);
        if (c) ownCam = mergeObj(ownCam, c);
      }
      const rawShader = row[GFX_KEYS.shaderOwn] ?? row[GFX_KEYS.shader];
      if (rawShader !== undefined) {
        const s = sanitizeShaderSpec(rawShader);
        if (s) ownShader = s;
      }
    }
  }

  const post = pubPost || teamPost || ownPost ? { ...pubPost, ...teamPost, ...ownPost } : null;
  const cam = pubCam || ownCam ? { ...pubCam, ...ownCam } : null;
  const shaderId = ownShader?.id ?? pubShader?.id;
  const shader = shaderId
    ? {
        id: shaderId,
        uniforms: { ...(pubShader?.uniforms ?? {}), ...(ownShader?.uniforms ?? {}) },
      }
    : null;

  return { post, atmo: pubAtmo, cam, shader };
}

interface PostValues {
  saturation: number;
  contrast: number;
  brightness: number;
  exposure: number;
  tint: [number, number, number];
  tintStrength: number;
  shadowTint: [number, number, number];
  highlightTint: [number, number, number];
  splitToneStrength: number;
  hueShift: number;
  sepia: number;
  invert: number;
  posterize: number;
  pixelate: number;
  scanlines: number;
  vignette: number;
  grain: number;
  chromaticAberration: number;
  blur: number;
  bloom: number;
}

interface AtmoValues {
  fogColor: [number, number, number];
  fogDensity: number;
  sunTint: [number, number, number];
  sunTintBlend: number;
  ambientTint: [number, number, number];
  ambientTintBlend: number;
  heat: number;
  heatBlend: number;
  windX: number;
  windY: number;
  windBlend: number;
}

interface CamValues {
  zoom: number;
  offsetX: number;
  offsetY: number;
  roll: number;
}

const neutralPost = (): PostValues => ({
  saturation: 1,
  contrast: 1,
  brightness: 0,
  exposure: 1,
  tint: [1, 1, 1],
  tintStrength: 0,
  shadowTint: [1, 1, 1],
  highlightTint: [1, 1, 1],
  splitToneStrength: 0,
  hueShift: 0,
  sepia: 0,
  invert: 0,
  posterize: 0,
  pixelate: 0,
  scanlines: 0,
  vignette: 0,
  grain: 0,
  chromaticAberration: 0,
  blur: 0,
  bloom: 1,
});

const neutralAtmo = (): AtmoValues => ({
  fogColor: [0, 0, 0],
  fogDensity: 0,
  sunTint: [1, 1, 1],
  sunTintBlend: 0,
  ambientTint: [1, 1, 1],
  ambientTintBlend: 0,
  heat: 0,
  heatBlend: 0,
  windX: 0,
  windY: 0,
  windBlend: 0,
});

const neutralCam = (): CamValues => ({
  zoom: 1,
  offsetX: 0,
  offsetY: 0,
  roll: 0,
});

function targetPostFrom(spec: PostOverride | null): PostValues {
  const v = neutralPost();
  if (!spec) return v;
  if (spec.saturation !== undefined) v.saturation = spec.saturation;
  if (spec.contrast !== undefined) v.contrast = spec.contrast;
  if (spec.brightness !== undefined) v.brightness = spec.brightness;
  if (spec.exposure !== undefined) v.exposure = spec.exposure;
  if (spec.tint !== undefined) {
    v.tint = parseHexRgb(spec.tint);
    v.tintStrength = spec.tintStrength ?? 0.5;
  } else if (spec.tintStrength !== undefined) {
    v.tintStrength = spec.tintStrength;
  }
  if (spec.shadowTint !== undefined) v.shadowTint = parseHexRgb(spec.shadowTint);
  if (spec.highlightTint !== undefined) v.highlightTint = parseHexRgb(spec.highlightTint);
  if (spec.splitToneStrength !== undefined) {
    v.splitToneStrength = spec.splitToneStrength;
  } else if (spec.shadowTint !== undefined || spec.highlightTint !== undefined) {
    v.splitToneStrength = 0.5;
  }
  if (spec.hueShift !== undefined) v.hueShift = spec.hueShift;
  if (spec.sepia !== undefined) v.sepia = spec.sepia;
  if (spec.invert !== undefined) v.invert = spec.invert;
  if (spec.posterize !== undefined) v.posterize = spec.posterize;
  if (spec.pixelate !== undefined) v.pixelate = spec.pixelate;
  if (spec.scanlines !== undefined) v.scanlines = spec.scanlines;
  if (spec.vignette !== undefined) v.vignette = spec.vignette;
  if (spec.grain !== undefined) v.grain = spec.grain;
  if (spec.chromaticAberration !== undefined) v.chromaticAberration = spec.chromaticAberration;
  if (spec.blur !== undefined) v.blur = spec.blur;
  if (spec.bloom !== undefined) v.bloom = spec.bloom;
  return v;
}

function targetAtmoFrom(spec: AtmosphereOverride | null): AtmoValues {
  const v = neutralAtmo();
  if (!spec) return v;
  if (spec.fogColor !== undefined) v.fogColor = parseHexRgb(spec.fogColor);
  if (spec.fogDensity !== undefined) v.fogDensity = spec.fogDensity;
  if (spec.sunTint !== undefined) {
    v.sunTint = parseHexRgb(spec.sunTint);
    v.sunTintBlend = 1;
  }
  if (spec.ambientTint !== undefined) {
    v.ambientTint = parseHexRgb(spec.ambientTint);
    v.ambientTintBlend = 1;
  }
  if (spec.heat !== undefined) {
    v.heat = spec.heat;
    v.heatBlend = 1;
  }
  if (spec.windX !== undefined || spec.windY !== undefined) {
    v.windX = spec.windX ?? 0;
    v.windY = spec.windY ?? 0;
    v.windBlend = 1;
  }
  return v;
}

function targetCamFrom(spec: CameraOverride | null): CamValues {
  const v = neutralCam();
  if (!spec) return v;
  if (spec.zoom !== undefined) v.zoom = spec.zoom;
  if (spec.offsetX !== undefined) v.offsetX = spec.offsetX;
  if (spec.offsetY !== undefined) v.offsetY = spec.offsetY;
  if (spec.roll !== undefined) v.roll = spec.roll;
  return v;
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const lerpRgb = (a: RGB, b: RGB, t: number, out: [number, number, number]): void => {
  out[0] = lerp(a[0], b[0], t);
  out[1] = lerp(a[1], b[1], t);
  out[2] = lerp(a[2], b[2], t);
};
const smooth = (p: number): number => p * p * (3 - 2 * p);

function clonePost(v: PostValues): PostValues {
  return { ...v, tint: [...v.tint], shadowTint: [...v.shadowTint], highlightTint: [...v.highlightTint] };
}
function cloneAtmo(v: AtmoValues): AtmoValues {
  return { ...v, fogColor: [...v.fogColor], sunTint: [...v.sunTint], ambientTint: [...v.ambientTint] };
}
function cloneCam(v: CamValues): CamValues {
  return { ...v };
}

class Tween<T> {
  cur: T;
  private start: T;
  private target: T;
  private sig = "";
  private elapsed = 1;
  private duration = 0;

  constructor(
    initial: T,
    private readonly clone: (v: T) => T,
    private readonly blend: (a: T, b: T, t: number, out: T) => void,
  ) {
    this.cur = clone(initial);
    this.start = clone(initial);
    this.target = clone(initial);
  }

  setTarget(sig: string, next: T, transition: number): void {
    if (sig === this.sig) return;
    this.sig = sig;
    this.target = this.clone(next);
    if (transition <= 1e-4) {
      this.cur = this.clone(next);
      this.start = this.clone(next);
      this.elapsed = 1;
      this.duration = 0;
    } else {
      this.start = this.clone(this.cur);
      this.elapsed = 0;
      this.duration = transition;
    }
  }

  step(dt: number): void {
    if (this.duration <= 0 || this.elapsed >= this.duration) return;
    this.elapsed = Math.min(this.duration, this.elapsed + Math.max(0, dt));
    const p = this.elapsed / this.duration;
    this.blend(this.start, this.target, p >= 1 ? 1 : smooth(p), this.cur);
  }

  reset(initial: T): void {
    this.sig = "";
    this.cur = this.clone(initial);
    this.start = this.clone(initial);
    this.target = this.clone(initial);
    this.elapsed = 1;
    this.duration = 0;
  }
}

function blendPost(a: PostValues, b: PostValues, t: number, out: PostValues): void {
  out.saturation = lerp(a.saturation, b.saturation, t);
  out.contrast = lerp(a.contrast, b.contrast, t);
  out.brightness = lerp(a.brightness, b.brightness, t);
  out.exposure = lerp(a.exposure, b.exposure, t);
  lerpRgb(a.tint, b.tint, t, out.tint);
  out.tintStrength = lerp(a.tintStrength, b.tintStrength, t);
  lerpRgb(a.shadowTint, b.shadowTint, t, out.shadowTint);
  lerpRgb(a.highlightTint, b.highlightTint, t, out.highlightTint);
  out.splitToneStrength = lerp(a.splitToneStrength, b.splitToneStrength, t);
  out.hueShift = lerp(a.hueShift, b.hueShift, t);
  out.sepia = lerp(a.sepia, b.sepia, t);
  out.invert = lerp(a.invert, b.invert, t);
  out.posterize = lerp(a.posterize, b.posterize, t);
  out.pixelate = lerp(a.pixelate, b.pixelate, t);
  out.scanlines = lerp(a.scanlines, b.scanlines, t);
  out.vignette = lerp(a.vignette, b.vignette, t);
  out.grain = lerp(a.grain, b.grain, t);
  out.chromaticAberration = lerp(a.chromaticAberration, b.chromaticAberration, t);
  out.blur = lerp(a.blur, b.blur, t);
  out.bloom = lerp(a.bloom, b.bloom, t);
}

function blendAtmo(a: AtmoValues, b: AtmoValues, t: number, out: AtmoValues): void {
  lerpRgb(a.fogColor, b.fogColor, t, out.fogColor);
  out.fogDensity = lerp(a.fogDensity, b.fogDensity, t);
  lerpRgb(a.sunTint, b.sunTint, t, out.sunTint);
  out.sunTintBlend = lerp(a.sunTintBlend, b.sunTintBlend, t);
  lerpRgb(a.ambientTint, b.ambientTint, t, out.ambientTint);
  out.ambientTintBlend = lerp(a.ambientTintBlend, b.ambientTintBlend, t);
  out.heat = lerp(a.heat, b.heat, t);
  out.heatBlend = lerp(a.heatBlend, b.heatBlend, t);
  out.windX = lerp(a.windX, b.windX, t);
  out.windY = lerp(a.windY, b.windY, t);
  out.windBlend = lerp(a.windBlend, b.windBlend, t);
}

function blendCam(a: CamValues, b: CamValues, t: number, out: CamValues): void {
  out.zoom = lerp(a.zoom, b.zoom, t);
  out.offsetX = lerp(a.offsetX, b.offsetX, t);
  out.offsetY = lerp(a.offsetY, b.offsetY, t);
  out.roll = lerp(a.roll, b.roll, t);
}

interface ShakePulse {
  intensity: number;
  age: number;
  duration: number;
}
interface FlashPulse {
  color: [number, number, number];
  amount: number;
  age: number;
  duration: number;
}

/** Convert sRGB 0..1 channel to approximate linear light for sky/sun tinting. */
const toLinear = (c: number): number => Math.pow(Math.max(0, c), 2.2);

function applyTintRgb(target: RGB, tint: RGB, blend: number): [number, number, number] {
  const lr = toLinear(tint[0]);
  const lg = toLinear(tint[1]);
  const lb = toLinear(tint[2]);
  return [
    lerp(target[0], target[0] * lr, blend),
    lerp(target[1], target[1] * lg, blend),
    lerp(target[2], target[2] * lb, blend),
  ];
}

export function scriptGraphicsSystem(): ClientSystem {
  const postTween = new Tween(neutralPost(), clonePost, blendPost);
  const atmoTween = new Tween(neutralAtmo(), cloneAtmo, blendAtmo);
  const camTween = new Tween(neutralCam(), cloneCam, blendCam);
  const shakes: ShakePulse[] = [];
  const flashes: FlashPulse[] = [];
  let activeShader: { readonly id: string; readonly uniforms: Readonly<Record<string, number | readonly number[]>> } | null = null;
  let bloomIn = 0.3;
  let bloomOut = Number.NaN;
  let attachedCtx: ClientContext | null = null;
  let suppressedLookAhead = false;
  const cursorOwner = {};

  const postView: CustomPostView = {
    saturation: 1,
    contrast: 1,
    brightness: 0,
    exposure: 1,
    tint: [1, 1, 1],
    tintStrength: 0,
    shadowTint: [1, 1, 1],
    highlightTint: [1, 1, 1],
    splitToneStrength: 0,
    hueShift: 0,
    sepia: 0,
    invert: 0,
    posterize: 0,
    pixelate: 0,
    scanlines: 0,
    vignette: 0,
    grain: 0,
    chromaticAberration: 0,
    blur: 0,
    bloom: 1,
    roll: 0,
    fogColor: [0, 0, 0],
    fogDensity: 0,
  };

  const resetAll = (): void => {
    postTween.reset(neutralPost());
    atmoTween.reset(neutralAtmo());
    camTween.reset(neutralCam());
    shakes.length = 0;
    flashes.length = 0;
    activeShader = null;
    bloomOut = Number.NaN;
    if (attachedCtx) {
      attachedCtx.camera.scriptOffsetX = 0;
      attachedCtx.camera.scriptOffsetY = 0;
      if (suppressedLookAhead) {
        attachedCtx.camera.lookAhead = LOOK_AHEAD;
        attachedCtx.camera.lookAheadMax = LOOK_AHEAD_MAX;
        suppressedLookAhead = false;
      }
      cursorClaimsFor(attachedCtx).release(cursorOwner);
    }
  };

  const localTeamOf = (ctx: ClientContext): number => {
    const id = ctx.localId >= 0 ? ctx.localId : (ctx.homeId ?? -1);
    const s = id >= 0 ? ctx.sim.soldier(id) : undefined;
    return s ? s.team : (ctx.watcher?.side ?? -1);
  };

  const onMedia = (ctx: ClientContext, e: SimEventMap["scriptMedia"]): void => {
    if (e.kind !== GFX_MEDIA_KIND) return;
    const id = ctx.localId >= 0 ? ctx.localId : (ctx.homeId ?? -1);
    const team = localTeamOf(ctx);
    if (e.to >= 0 && e.to !== id) return;
    if (e.team >= 0 && e.team !== team) return;
    const duration = Math.max(0.05, Math.min(5, e.scale));
    if (e.id === GFX_EVENT_SHAKE) {
      const intensity = Math.max(0, Math.min(2, e.volume));
      if (intensity > 0) {
        shakes.push({ intensity, age: 0, duration });
        ctx.camera.shake(Math.min(1, intensity));
      }
    } else if (e.id === GFX_EVENT_FLASH) {
      const amount = Math.max(0, Math.min(1, e.volume));
      if (amount > 0) {
        const rgb = intToRgb(e.color ?? 0xffffff);
        flashes.push({ color: rgb, amount, age: 0, duration });
      }
    }
  };

  return {
    name: "script-graphics",
    attach(ctx) {
      attachedCtx = ctx;
      const offMedia = ctx.sim.events.on("scriptMedia", (e) => onMedia(ctx, e));
      const offReset = ctx.sim.events.on("reset", () => resetAll());
      return () => {
        offMedia();
        offReset();
        resetAll();
        attachedCtx = null;
      };
    },
    update(ctx, frame) {
      const id = ctx.localId >= 0 ? ctx.localId : (ctx.homeId ?? -1);
      const team = localTeamOf(ctx);
      const resolved = resolveScriptGraphics(ctx.sim.state.scripts, id, team);

      postTween.setTarget(
        resolved.post ? JSON.stringify(resolved.post) : "null",
        targetPostFrom(resolved.post),
        resolved.post?.transition ?? DEFAULT_TRANSITION,
      );
      atmoTween.setTarget(
        resolved.atmo ? JSON.stringify(resolved.atmo) : "null",
        targetAtmoFrom(resolved.atmo),
        resolved.atmo?.transition ?? DEFAULT_TRANSITION,
      );
      camTween.setTarget(
        resolved.cam ? JSON.stringify(resolved.cam) : "null",
        targetCamFrom(resolved.cam),
        resolved.cam?.transition ?? DEFAULT_TRANSITION,
      );
      activeShader = resolved.shader;

      const dt = frame.realDt;
      postTween.step(dt);
      atmoTween.step(dt);
      camTween.step(dt);

      // Apply camera zoom & offset cleanly (Game.advance resets baseViewHeight before system updates).
      const cam = camTween.cur;
      if (Math.abs(cam.zoom - 1) > 1e-4) {
        ctx.camera.baseViewHeight = ctx.camera.baseViewHeight / cam.zoom;
      }
      let extraX = cam.offsetX;
      let extraY = cam.offsetY;
      const specCam = resolved.cam;
      if (specCam) {
        const local = id >= 0 ? ctx.sim.soldier(id) : undefined;
        let anchorX: number | null = null;
        let anchorY: number | null = null;
        if (typeof specCam.followEntity === "number" && specCam.followEntity >= 0) {
          const ent = ctx.sim.world.get(specCam.followEntity);
          if (ent) {
            anchorX = ent.x;
            anchorY = ent.y;
          }
        } else if (typeof specCam.followSoldier === "number" && specCam.followSoldier >= 0) {
          const target = ctx.sim.soldier(specCam.followSoldier);
          if (target) {
            anchorX = target.x;
            anchorY = target.y;
          }
        }
        if (typeof specCam.lockX === "number") anchorX = specCam.lockX;
        if (typeof specCam.lockY === "number") anchorY = specCam.lockY;
        if (local && anchorX !== null) extraX += anchorX - local.x;
        if (local && anchorY !== null) extraY += anchorY - local.y;
      }
      ctx.camera.scriptOffsetX = extraX;
      ctx.camera.scriptOffsetY = extraY;
      if (specCam?.lookAhead === false) {
        ctx.camera.lookAhead = 0;
        ctx.camera.lookAheadMax = 0;
        suppressedLookAhead = true;
      } else if (suppressedLookAhead) {
        ctx.camera.lookAhead = LOOK_AHEAD;
        ctx.camera.lookAheadMax = LOOK_AHEAD_MAX;
        suppressedLookAhead = false;
      }

      // Free cursor visibility for `"cursor"` control mode (RTS / point-and-click games).
      const ctrlMode = id >= 0 ? soldierControlMode(ctx.sim.state.scripts, id) : "soldier";
      const claims = cursorClaimsFor(ctx);
      if (ctrlMode === "cursor") claims.set(cursorOwner, { cursor: true, controls: false });
      else claims.release(cursorOwner);

      // Advance one-shot shakes & flashes.
      for (let i = shakes.length - 1; i >= 0; i--) {
        const sh = shakes[i]!;
        sh.age += dt;
        if (sh.age >= sh.duration) {
          shakes.splice(i, 1);
        } else {
          const remain = 1 - sh.age / sh.duration;
          ctx.camera.shake(Math.min(1, sh.intensity * remain * Math.min(1, dt * 3.5)));
        }
      }
      for (let i = flashes.length - 1; i >= 0; i--) {
        const fl = flashes[i]!;
        fl.age += dt;
        if (fl.age >= fl.duration) flashes.splice(i, 1);
      }
    },
    draw(ctx, _frame, out) {
      const p = postTween.cur;
      const a = atmoTween.cur;
      const c = camTween.cur;

      // One-shot screen flashes (honoring reduceFlashes accessibility setting).
      if (flashes.length > 0) {
        const gain = flashGain(ctx.settings);
        for (const fl of flashes) {
          const t = Math.min(1, fl.age / fl.duration);
          const falloff = (1 - t) * (1 - t);
          raiseFlash(out.post, fl.color[0], fl.color[1], fl.color[2], fl.amount * falloff * gain);
        }
      }

      // Bloom multiplier (non-compounding, matching weather.ts exposure handling).
      if (out.post.bloom !== bloomOut) bloomIn = out.post.bloom;
      out.post.bloom = Math.abs(p.bloom - 1) > 1e-4 ? bloomIn * p.bloom : bloomIn;
      bloomOut = out.post.bloom;

      // Atmosphere overrides onto sky & weather.
      const atmoActive = a.fogDensity > 1e-4 || a.sunTintBlend > 1e-4 || a.ambientTintBlend > 1e-4 || a.heatBlend > 1e-4 || a.windBlend > 1e-4;
      if (atmoActive) {
        if (a.sunTintBlend > 1e-4) {
          out.sky.sunColor = applyTintRgb(out.sky.sunColor, a.sunTint, a.sunTintBlend);
        }
        if (a.ambientTintBlend > 1e-4) {
          out.sky.skyColor = applyTintRgb(out.sky.skyColor, a.ambientTint, a.ambientTintBlend);
          out.sky.groundColor = applyTintRgb(out.sky.groundColor, a.ambientTint, a.ambientTintBlend);
        }
        if (a.heatBlend > 1e-4) {
          out.sky.heat = lerp(out.sky.heat, a.heat, a.heatBlend);
        }
        if (a.windBlend > 1e-4) {
          out.sky.windX = lerp(out.sky.windX, a.windX, a.windBlend);
          out.sky.windY = lerp(out.sky.windY, a.windY, a.windBlend);
          out.sky.gust = gustOf(Math.hypot(out.sky.windX, out.sky.windY));
        }
        if (a.fogDensity > 1e-4) {
          out.weather.mist = Math.max(out.weather.mist, a.fogDensity * 0.75);
          out.weather.extinction = Math.max(out.weather.extinction, a.fogDensity * 0.08);
        }
        const atmoView: CustomAtmosphereView = {
          ...(a.fogDensity > 1e-4 ? { fogColor: [...a.fogColor] as RGB, fogDensity: a.fogDensity } : {}),
          ...(a.sunTintBlend > 1e-4 ? { sunTint: [...a.sunTint] as RGB } : {}),
          ...(a.ambientTintBlend > 1e-4 ? { ambientTint: [...a.ambientTint] as RGB } : {}),
          ...(a.heatBlend > 1e-4 ? { heat: a.heat } : {}),
          ...(a.windBlend > 1e-4 ? { windX: a.windX, windY: a.windY } : {}),
        };
        out.customAtmosphere = atmoView;
      }

      // Fill CustomPostView and attach ONLY when non-identity (zero extra GPU pass when idle!).
      postView.saturation = p.saturation;
      postView.contrast = p.contrast;
      postView.brightness = p.brightness;
      postView.exposure = p.exposure;
      postView.tint = p.tint;
      postView.tintStrength = p.tintStrength;
      postView.shadowTint = p.shadowTint;
      postView.highlightTint = p.highlightTint;
      postView.splitToneStrength = p.splitToneStrength;
      postView.hueShift = p.hueShift;
      postView.sepia = p.sepia;
      postView.invert = p.invert;
      postView.posterize = p.posterize;
      postView.pixelate = p.pixelate;
      postView.scanlines = p.scanlines;
      postView.vignette = p.vignette;
      postView.grain = p.grain;
      postView.chromaticAberration = p.chromaticAberration;
      postView.blur = p.blur;
      postView.bloom = p.bloom;
      postView.roll = c.roll * DEG_TO_RAD;
      postView.fogColor = a.fogColor;
      postView.fogDensity = a.fogDensity;

      if (isCustomGradeActive(postView)) {
        out.customPost = postView;
      }

      if (activeShader) {
        const shaderView: CustomShaderView = {
          id: activeShader.id,
          uniforms: activeShader.uniforms,
          enabled: ctx.settings.customShaders,
        };
        out.customShader = shaderView;
      }
    },
    clearRound() {
      shakes.length = 0;
      flashes.length = 0;
    },
    dispose() {
      resetAll();
    },
  };
}
