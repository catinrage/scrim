/**
 * Host natives for Tier 1 & Tier 4 scriptable graphics (`src/script/guest/graphics.ts`).
 *
 * Persistent state is written into `sim.state.scripts` bags under reserved `$gfx:*` keys with explicit
 * `show()` visibility scopes (`public` for match/team data, `owner` for per-player overrides).
 * One-shot shake & flash effects emit bounded `scriptMedia` events (`kind: "gfx"`).
 */
import type { Json } from "../../../sim/scripts/types";
import type { NativeFn } from "../../engine/quickjs";
import {
  GFX_EVENT_FLASH,
  GFX_EVENT_SHAKE,
  GFX_KEYS,
  GFX_MEDIA_KIND,
  MAX_SHADER_UNIFORMS,
  parseHexInt,
  sanitizeAtmosphereOverride,
  sanitizeCameraOverride,
  sanitizePostOverride,
  sanitizeShaderSpec,
  sanitizeUniformValue,
  SHADER_ID_RE,
  UNIFORM_NAME_RE,
} from "../../graphics-protocol";
import type { HostedScript } from "../script";

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

function validateTarget(hs: HostedScript, who: number, team: number): boolean {
  if (!Number.isInteger(who) || !Number.isInteger(team)) return false;
  if (who < -1 || team < -1 || (who >= 0 && team >= 0)) return false;
  const st = hs.api.sim.state;
  if (who >= 0 && !st.soldiers.some((s) => s.id === who)) return false;
  if (team >= 0 && team >= st.teams.length) return false;
  return true;
}

export function graphicsNatives(hs: HostedScript): Record<string, NativeFn> {
  const env = () => hs.api.env;

  return {
    gfx: (op, rawWho, rawTeam, rawJson) => {
      hs.must("Changing graphics");
      const who = Number(rawWho);
      const team = Number(rawTeam);
      if (!validateTarget(hs, who, team)) throw new Error("Invalid graphics target player or team");
      const text = String(rawJson ?? "");
      const cleared = text === "";
      const parsed = cleared ? null : (JSON.parse(text) as unknown);

      switch (String(op)) {
        case "post": {
          const spec = cleared ? undefined : sanitizePostOverride(parsed);
          if (!cleared && !spec) throw new Error("Invalid PostOverride specification");
          if (who >= 0) {
            env().show(GFX_KEYS.postOwn, "owner");
            env().soldierSet(who, GFX_KEYS.postOwn, spec as Json | undefined);
          } else if (team >= 0) {
            const cur = (env().get(GFX_KEYS.postTeam) as Record<string, Json> | undefined) ?? {};
            const next: Record<string, Json> = { ...cur };
            if (spec === undefined) delete next[String(team)];
            else next[String(team)] = spec as unknown as Json;
            env().show(GFX_KEYS.postTeam, "public");
            env().set(GFX_KEYS.postTeam, Object.keys(next).length > 0 ? next : undefined);
          } else {
            env().show(GFX_KEYS.post, "public");
            env().set(GFX_KEYS.post, spec as Json | undefined);
          }
          return undefined;
        }

        case "atmo": {
          if (who >= 0 || team >= 0) throw new Error("Atmosphere override is match-wide only");
          const spec = cleared ? undefined : sanitizeAtmosphereOverride(parsed);
          if (!cleared && !spec) throw new Error("Invalid AtmosphereOverride specification");
          env().show(GFX_KEYS.atmo, "public");
          env().set(GFX_KEYS.atmo, spec as Json | undefined);
          return undefined;
        }

        case "cam": {
          if (team >= 0) throw new Error("Camera override does not support team targeting");
          const spec = cleared ? undefined : sanitizeCameraOverride(parsed);
          if (!cleared && !spec) throw new Error("Invalid CameraOverride specification");
          if (who >= 0) {
            env().show(GFX_KEYS.camOwn, "owner");
            env().soldierSet(who, GFX_KEYS.camOwn, spec as Json | undefined);
          } else {
            env().show(GFX_KEYS.cam, "public");
            env().set(GFX_KEYS.cam, spec as Json | undefined);
          }
          return undefined;
        }

        case "shader": {
          if (team >= 0) throw new Error("Custom shader does not support team targeting");
          let spec: Json | undefined;
          if (!cleared) {
            if (!parsed || typeof parsed !== "object" || typeof (parsed as Record<string, unknown>).id !== "string" || !SHADER_ID_RE.test((parsed as Record<string, unknown>).id as string)) {
              throw new Error("Invalid custom shader id");
            }
            const clean = sanitizeShaderSpec(parsed);
            if (!clean) throw new Error("Invalid custom shader specification");
            spec = clean as unknown as Json;
          }
          if (who >= 0) {
            env().show(GFX_KEYS.shaderOwn, "owner");
            env().soldierSet(who, GFX_KEYS.shaderOwn, spec);
          } else {
            env().show(GFX_KEYS.shader, "public");
            env().set(GFX_KEYS.shader, spec);
          }
          return undefined;
        }

        case "uniform": {
          if (team >= 0 || !parsed || typeof parsed !== "object") throw new Error("Invalid uniform update");
          const r = parsed as Record<string, unknown>;
          if (typeof r.name !== "string" || !UNIFORM_NAME_RE.test(r.name)) throw new Error("Invalid uniform name");
          const val = sanitizeUniformValue(r.value);
          if (val === null) throw new Error("Invalid uniform value");
          const curRaw = who >= 0 ? env().soldierGet(who, GFX_KEYS.shaderOwn) : env().get(GFX_KEYS.shader);
          const cur = curRaw && typeof curRaw === "object" && !Array.isArray(curRaw) ? (curRaw as Record<string, Json>) : {};
          const prevUniforms = cur.uniforms && typeof cur.uniforms === "object" && !Array.isArray(cur.uniforms)
            ? { ...(cur.uniforms as Record<string, Json>) }
            : {};
          if (!Object.hasOwn(prevUniforms, r.name) && Object.keys(prevUniforms).length >= MAX_SHADER_UNIFORMS) {
            throw new Error(`At most ${MAX_SHADER_UNIFORMS} custom shader uniforms`);
          }
          prevUniforms[r.name] = val as Json;
          const next: Record<string, Json> = {
            ...(typeof cur.id === "string" ? { id: cur.id } : {}),
            uniforms: prevUniforms,
          };
          if (who >= 0) {
            env().show(GFX_KEYS.shaderOwn, "owner");
            env().soldierSet(who, GFX_KEYS.shaderOwn, next);
          } else {
            env().show(GFX_KEYS.shader, "public");
            env().set(GFX_KEYS.shader, next);
          }
          return undefined;
        }

        default:
          throw new Error(`Unknown graphics operation "${String(op)}"`);
      }
    },

    gfxEvent: (rawId, rawTo, rawTeam, rawJson) => {
      hs.must("Emitting graphics event");
      const id = String(rawId);
      const to = Number(rawTo);
      const team = Number(rawTeam);
      if (id !== GFX_EVENT_SHAKE && id !== GFX_EVENT_FLASH) return false;
      if (!validateTarget(hs, to, team)) return false;
      const p = JSON.parse(String(rawJson ?? "{}")) as Record<string, unknown>;
      const c = hs.api.sim;
      const quota = env().get("$mediaQuota") as { tick: number; count: number } | undefined;
      const count = quota?.tick === c.state.tick ? quota.count : 0;
      if (count >= 32) return false;

      if (id === GFX_EVENT_SHAKE) {
        if (!finite(p.intensity) || !finite(p.duration)) return false;
        const intensity = clamp(p.intensity, 0, 2);
        const duration = clamp(p.duration, 0.05, 5);
        if (intensity <= 0) return false;
        env().set("$mediaQuota", { tick: c.state.tick, count: count + 1 });
        c.emit("scriptMedia", { script: hs.id, kind: GFX_MEDIA_KIND, id, x: 0, y: 0, z: 0, volume: intensity, scale: duration, to, team });
        return true;
      }

      const color = parseHexInt(p.color);
      if (color === null || !finite(p.amount) || !finite(p.duration)) return false;
      const amount = clamp(p.amount, 0, 1);
      const duration = clamp(p.duration, 0.05, 5);
      if (amount <= 0) return false;
      env().set("$mediaQuota", { tick: c.state.tick, count: count + 1 });
      c.emit("scriptMedia", { script: hs.id, kind: GFX_MEDIA_KIND, id, x: 0, y: 0, z: 0, volume: amount, scale: duration, to, team, color });
      return true;
    },
  };
}
