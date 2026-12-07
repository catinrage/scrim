/**
 * Host natives for server-scripted custom 3D VFX recipes (`$vfx:defs`), persistent 3D lights (`$vfx:lights`),
 * persistent 3D beams/tethers (`$vfx:beams`), and persistent ground decals/runes (`$vfx:decals`).
 *
 * Every mutation validates & clamps inputs deterministically, enforces per-script caps (64 defs, 16 lights,
 * 16 beams, 32 decals), prunes expired timed entries using sim time, and replicates via `show(..., "public")`.
 */
import {
  MAX_SCRIPT_VFX_BEAMS,
  MAX_SCRIPT_VFX_DECALS,
  MAX_SCRIPT_VFX_LIGHTS,
  MAX_VFX_RECIPES,
  sanitizeVfxRecipe,
  VFX_DECAL_STYLES,
  VFX_HEX_COLOR_RE,
  VFX_ID_RE,
  type ReplicatedVfxBeam,
  type ReplicatedVfxDecal,
  type ReplicatedVfxLight,
  type VfxDecalStyle,
  type VfxRecipe,
} from "../../../packages/vfx";
import type { Json } from "../../../sim/scripts/types";
import type { NativeFn } from "../../engine/quickjs";
import type { HostedScript } from "../script";

export const VFX_KEY_DEFS = "$vfx:defs";
export const VFX_KEY_LIGHTS = "$vfx:lights";
export const VFX_KEY_BEAMS = "$vfx:beams";
export const VFX_KEY_DECALS = "$vfx:decals";

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const isFiniteNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

function parseJsonObject(raw: unknown): Record<string, unknown> | null {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 65536) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function readMap<T>(raw: Json | undefined): Record<string, T> {
  if (!isRecord(raw)) return {};
  return { ...(raw as unknown as Record<string, T>) };
}

function pruneExpired<T extends { readonly expiresAt?: number }>(map: Record<string, T>, now: number): Record<string, T> {
  const out: Record<string, T> = {};
  for (const [key, item] of Object.entries(map)) {
    if (item && (item.expiresAt === undefined || item.expiresAt > now)) {
      out[key] = item;
    }
  }
  return out;
}

function validTeam(raw: unknown, teamCount: number): number | undefined | null {
  if (raw === undefined) return undefined;
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < -1 || raw >= teamCount) return null;
  return raw >= 0 ? raw : undefined;
}

function defaultDecalColor(style: VfxDecalStyle): string {
  switch (style) {
    case "scorch": return "#181412";
    case "rune": return "#55bbff";
    case "ring": return "#ffaa33";
    case "crack": return "#2b241d";
    case "splat": return "#771118";
  }
}

export function vfxNatives(hs: HostedScript): Record<string, NativeFn> {
  const env = () => hs.api.env;

  const defineRecipe = (id: string, json: string): boolean => {
    hs.must("Defining a custom VFX recipe");
    if (!VFX_ID_RE.test(id)) return false;
    const raw = parseJsonObject(json);
    if (!raw) return false;
    const recipe = sanitizeVfxRecipe(id, raw);
    if (!recipe) return false;
    const defs = readMap<VfxRecipe>(env().get(VFX_KEY_DEFS));
    if (!Object.hasOwn(defs, id) && Object.keys(defs).length >= MAX_VFX_RECIPES) return false;
    defs[id] = recipe;
    env().show(VFX_KEY_DEFS, "public");
    env().set(VFX_KEY_DEFS, defs);
    return true;
  };

  const addLight = (id: string, json: string): boolean => {
    hs.must("Adding a dynamic 3D light");
    if (!VFX_ID_RE.test(id)) return false;
    const p = parseJsonObject(json);
    if (!p) return false;
    const sim = hs.api.sim;
    if (!isFiniteNum(p.x) || !isFiniteNum(p.y) || p.x < 0 || p.y < 0 || p.x >= sim.map.w || p.y >= sim.map.h) return false;
    if (typeof p.color !== "string" || !VFX_HEX_COLOR_RE.test(p.color)) return false;
    if (!isFiniteNum(p.radius)) return false;
    if (p.z !== undefined && !isFiniteNum(p.z)) return false;
    if (p.intensity !== undefined && !isFiniteNum(p.intensity)) return false;
    if (p.coneAngle !== undefined && !isFiniteNum(p.coneAngle)) return false;
    if (p.coneDir !== undefined && !isFiniteNum(p.coneDir)) return false;
    if (p.flicker !== undefined && !isFiniteNum(p.flicker)) return false;
    if (p.pulseSpeed !== undefined && !isFiniteNum(p.pulseSpeed)) return false;
    if (p.duration !== undefined && !isFiniteNum(p.duration)) return false;
    const team = validTeam(p.team, sim.state.teams.length);
    if (team === null) return false;

    const now = sim.state.time;
    const lights = pruneExpired(readMap<ReplicatedVfxLight>(env().get(VFX_KEY_LIGHTS)), now);
    if (!Object.hasOwn(lights, id) && Object.keys(lights).length >= MAX_SCRIPT_VFX_LIGHTS) return false;

    const dur = p.duration !== undefined ? clamp(p.duration, 0, 3600) : 0;
    const coneAngle = p.coneAngle !== undefined ? clamp(p.coneAngle, 0.05, Math.PI) : undefined;
    const entry: ReplicatedVfxLight = {
      id,
      x: p.x,
      y: p.y,
      z: clamp(p.z ?? 1.2, 0, 8),
      color: p.color.toLowerCase(),
      radius: clamp(p.radius, 0.2, 40),
      intensity: clamp(p.intensity ?? 2, 0.05, 12),
      ...(coneAngle !== undefined ? { coneAngle, coneDir: p.coneDir ?? 0 } : {}),
      flicker: clamp(p.flicker ?? 0, 0, 1),
      pulseSpeed: clamp(p.pulseSpeed ?? 0, 0, 30),
      createdAt: now,
      ...(dur > 0 ? { expiresAt: now + dur } : {}),
      ...(team !== undefined ? { team } : {}),
    };
    lights[id] = entry;
    env().show(VFX_KEY_LIGHTS, "public");
    env().set(VFX_KEY_LIGHTS, lights);
    return true;
  };

  const addBeam = (id: string, json: string): boolean => {
    hs.must("Adding a persistent 3D beam");
    if (!VFX_ID_RE.test(id)) return false;
    const p = parseJsonObject(json);
    if (!p) return false;
    const sim = hs.api.sim;
    if (!isFiniteNum(p.x) || !isFiniteNum(p.y) || !isFiniteNum(p.tx) || !isFiniteNum(p.ty)) return false;
    if (p.x < 0 || p.y < 0 || p.x >= sim.map.w || p.y >= sim.map.h) return false;
    if (p.tx < 0 || p.ty < 0 || p.tx >= sim.map.w || p.ty >= sim.map.h) return false;
    if (p.z !== undefined && !isFiniteNum(p.z)) return false;
    if (p.tz !== undefined && !isFiniteNum(p.tz)) return false;
    if (p.width !== undefined && !isFiniteNum(p.width)) return false;
    if (p.color !== undefined && (typeof p.color !== "string" || !VFX_HEX_COLOR_RE.test(p.color))) return false;
    if (p.glow !== undefined && !isFiniteNum(p.glow)) return false;
    if (p.jitter !== undefined && !isFiniteNum(p.jitter)) return false;
    if (p.duration !== undefined && !isFiniteNum(p.duration)) return false;
    const team = validTeam(p.team, sim.state.teams.length);
    if (team === null) return false;

    const now = sim.state.time;
    const beams = pruneExpired(readMap<ReplicatedVfxBeam>(env().get(VFX_KEY_BEAMS)), now);
    if (!Object.hasOwn(beams, id) && Object.keys(beams).length >= MAX_SCRIPT_VFX_BEAMS) return false;

    const dur = p.duration !== undefined ? clamp(p.duration, 0, 3600) : 0;
    const entry: ReplicatedVfxBeam = {
      id,
      x: p.x,
      y: p.y,
      z: clamp(p.z ?? 1.0, 0, 8),
      tx: p.tx,
      ty: p.ty,
      tz: clamp(p.tz ?? p.z ?? 1.0, 0, 8),
      width: clamp(p.width ?? 0.08, 0.005, 2),
      color: (typeof p.color === "string" ? p.color : "#66ccff").toLowerCase(),
      glow: clamp(p.glow ?? 1.2, 0, 6),
      jitter: clamp(p.jitter ?? 0, 0, 2),
      createdAt: now,
      ...(dur > 0 ? { expiresAt: now + dur } : {}),
      ...(team !== undefined ? { team } : {}),
    };
    beams[id] = entry;
    env().show(VFX_KEY_BEAMS, "public");
    env().set(VFX_KEY_BEAMS, beams);
    return true;
  };

  const addDecal = (id: string, json: string): boolean => {
    hs.must("Adding a persistent world decal");
    if (!VFX_ID_RE.test(id)) return false;
    const p = parseJsonObject(json);
    if (!p) return false;
    const sim = hs.api.sim;
    if (!isFiniteNum(p.x) || !isFiniteNum(p.y) || p.x < 0 || p.y < 0 || p.x >= sim.map.w || p.y >= sim.map.h) return false;
    if (typeof p.style !== "string" || !(VFX_DECAL_STYLES as readonly string[]).includes(p.style)) return false;
    if (!isFiniteNum(p.radius)) return false;
    if (p.color !== undefined && (typeof p.color !== "string" || !VFX_HEX_COLOR_RE.test(p.color))) return false;
    if (p.angle !== undefined && !isFiniteNum(p.angle)) return false;
    if (p.duration !== undefined && !isFiniteNum(p.duration)) return false;
    const team = validTeam(p.team, sim.state.teams.length);
    if (team === null) return false;

    const now = sim.state.time;
    const decals = pruneExpired(readMap<ReplicatedVfxDecal>(env().get(VFX_KEY_DECALS)), now);
    if (!Object.hasOwn(decals, id) && Object.keys(decals).length >= MAX_SCRIPT_VFX_DECALS) return false;

    const style = p.style as VfxDecalStyle;
    const dur = p.duration !== undefined ? clamp(p.duration, 0, 3600) : 0;
    const entry: ReplicatedVfxDecal = {
      id,
      x: p.x,
      y: p.y,
      style,
      radius: clamp(p.radius, 0.05, 20),
      color: (typeof p.color === "string" ? p.color : defaultDecalColor(style)).toLowerCase(),
      angle: p.angle ?? 0,
      createdAt: now,
      ...(dur > 0 ? { expiresAt: now + dur } : {}),
      ...(team !== undefined ? { team } : {}),
    };
    decals[id] = entry;
    env().show(VFX_KEY_DECALS, "public");
    env().set(VFX_KEY_DECALS, decals);
    return true;
  };

  const removeFrom = (key: string, what: string, id: string): boolean => {
    hs.must(what);
    if (typeof id !== "string" || id === "") return false;
    const map = readMap<unknown>(env().get(key));
    if (!Object.hasOwn(map, id)) return false;
    delete map[id];
    env().set(key, Object.keys(map).length > 0 ? map : undefined);
    return true;
  };

  return {
    vfxDo: (op, id, json) => {
      const sId = String(id);
      const sJson = String(json);
      switch (String(op)) {
        case "define": return defineRecipe(sId, sJson);
        case "addLight": return addLight(sId, sJson);
        case "removeLight": return removeFrom(VFX_KEY_LIGHTS, "Removing a dynamic 3D light", sId);
        case "addBeam": return addBeam(sId, sJson);
        case "removeBeam": return removeFrom(VFX_KEY_BEAMS, "Removing a persistent 3D beam", sId);
        case "addDecal": return addDecal(sId, sJson);
        case "removeDecal": return removeFrom(VFX_KEY_DECALS, "Removing a persistent world decal", sId);
        case "clear":
          hs.must("Clearing script VFX");
          env().set(VFX_KEY_LIGHTS, undefined);
          env().set(VFX_KEY_BEAMS, undefined);
          env().set(VFX_KEY_DECALS, undefined);
          return true;
        default:
          return false;
      }
    },
  };
}
