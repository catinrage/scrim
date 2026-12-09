/**
 * A script made ready to attach (M10 SC3): its engine created (src/script/engine/quickjs.ts), the host's natives put in
 * it, the prelude (the deterministic environment) and the API's library (src/script/guest/library.gen.ts) run in it
 * — all before the match is touched, since an engine is made asynchronously (the wasm). Attaching it then is
 * synchronous: the module its setup runs is the script's code, its `import … from "scrim"` given the library's
 * exports.
 *
 * The runtime a replay holds a script to is the engine's version, the API's, and the hash of the text the engine ran
 * before the script (prelude and library): another of any of them may count interrupts otherwise.
 */
import { textHash } from "../../sim/random";
import type { ScriptApi, ScriptModule } from "../../sim/scripts/host";
import type { Json } from "../../sim/scripts/types";
import { ENGINE_VERSION, ScriptEngine } from "../engine/quickjs";
import { GUEST_LIBRARY } from "../guest/library.gen";
import { PRELUDE } from "../guest/prelude";
import { API_VERSION } from "../guest/version";
import { ScriptFetch } from "./fetch";
import { sqlNative } from "./database";
import { Bridge } from "./bridge";
import { botNatives } from "./bot";
import { HUD_CFG_KEY, matchNatives } from "./natives/match";
import { ownNatives, type Registrar } from "./natives/own";
import { soldierNatives } from "./natives/soldiers";
import { strike } from "../../sim/summons/summon";
import { actorNatives } from "./natives/actors";
import { worldNatives } from "./natives/world";
import { contentNatives } from "./natives/content";
import { presentationNatives } from "./natives/presentation";
import { graphicsNatives } from "./natives/graphics";
import { GFX_KEYS } from "../graphics-protocol";
import { VFX_KEY_BEAMS, VFX_KEY_DECALS, VFX_KEY_DEFS, VFX_KEY_LIGHTS, vfxNatives } from "./natives/vfx";
import { uiNatives } from "./natives/ui";
import { worldToolNatives } from "./natives/world-tools";
import { budgetsOf, DEFAULT_MEMORY, DEFAULT_STACK, type HostOptions } from "./options";
import { HostedScript, type ScriptCode } from "./script";

/** The runtime every script of this build runs in (see the file's comment). */
export const SCRIPT_RUNTIME = `${ENGINE_VERSION}+api@${API_VERSION}+${(textHash(PRELUDE + GUEST_LIBRARY) >>> 0).toString(16).padStart(8, "0")}`;

/** What a script is handed as it is attached (its ref carries it: a replay hands it the same). */
export interface ScriptInput {
  readonly http?: import("./fetch").HttpJournal;
  readonly database?: import("./database").SqlJournal;
  /** Its saved store as the server keeps it. */
  readonly saved?: Readonly<Record<string, Json>>;
  /** Its own rules as the server set them (its console, server.cfg). */
  readonly rules?: Readonly<Record<string, Json>>;
}

/** A script ready to attach. */
export interface Prepared {
  readonly hs: HostedScript;
  readonly bridge: Bridge;
  /** The module to attach, handed `input`. */
  module(input?: ScriptInput): ScriptModule;
}

/** The module "scrim": the library's exports, by name. */
const scrimModule = (names: readonly string[]): string => `const s = globalThis.scrim;\nexport default s;\nexport const { ${names.join(", ")} } = s;\n`;
/** The module "scrim/std": the standard library's exports, by name. */
const stdModule = (names: readonly string[]): string => `const s = globalThis.scrimStd;\nexport default s;\nexport const { ${names.join(", ")} } = s;\n`;

/** Make `code` ready (see the file's comment); `index` is its place among its host's scripts. Throws for a library that does not load. */
export async function prepare(code: Omit<ScriptCode, "runtime">, o: HostOptions, index: number, reg: Registrar): Promise<Prepared> {
  const engine = await ScriptEngine.create({ memory: o.memory ?? DEFAULT_MEMORY, stack: o.stack ?? DEFAULT_STACK, ...(o.clock ? { clock: o.clock } : {}) });
  const hs = new HostedScript({ ...code, runtime: SCRIPT_RUNTIME }, engine, o, index);
  const bridge = new Bridge(hs);
  const http = new ScriptFetch(hs, o.http, o.playback === true);
  hs.onDispose = () => http.dispose();
  const natives = { http: (value: import("../engine/quickjs").GuestValue) => http.request(value), httpCancel: (value: import("../engine/quickjs").GuestValue) => http.cancel(value), sql: sqlNative(hs, o.database, o.playback === true), ...ownNatives(hs, bridge, reg), ...soldierNatives(hs), ...botNatives(hs), ...actorNatives(hs), ...worldNatives(hs), ...worldToolNatives(hs), ...presentationNatives(hs), ...graphicsNatives(hs), ...vfxNatives(hs), ...uiNatives(hs, reg), ...contentNatives(hs), ...matchNatives(hs, bridge) };
  const reads = new Set(["contentQuery", "wQuery", "botGet", "id", "log", "tick", "time", "dGet", "dKeys", "stGet", "stKeys", "sIds", "sNear", "sGet", "sees", "los", "eIds", "eNear", "eGet", "map", "mGet", "rGet", "rAll", "ruleOwn", "iDef", "iList", "iTuned"]);
  for (const [name, fn] of Object.entries(natives)) engine.native(name, (...args) => {
    const queryOperation = name === "mDo" ? ["score", "enemies", "option", "state"].includes(String(args[0])) : name === "sDo" && ["items", "has", "tuning"].includes(String(args[1]));
    if (hs.queryDepth > 0 && !reads.has(name) && !queryOperation) throw new Error(`${name} is not allowed inside visibilityCheck`);
    return (fn as import("../engine/quickjs").NativeFn)(...args);
  });
  const load = budgetsOf(o).load;
  engine.evalScript(PRELUDE, "prelude.js", load);
  engine.evalScript(GUEST_LIBRARY, "scrim.js", load);
  const names = String(engine.call("exports", [], load)).split(",");
  const stdNames = String(engine.call("stdExports", [], load)).split(",").filter(Boolean);
  const scrim = scrimModule(names);
  const scrimStd = stdModule(stdNames);
  const modules = (name: string): string | null =>
    name === "scrim" ? scrim : name === "scrim/std" ? scrimStd : (code.modules?.(name) ?? null);
  const setup = (api: ScriptApi, input: ScriptInput | undefined): void => {
    const bag = api.sim.state.scripts?.bags[hs.id];
    // A fresh host part, its saved store as the server kept it (a part there already — a restart's — keeps its own;
    // one that was detached/reloaded resets its stopped state, error count and stale timers so the new engine runs clean).
    if (bag && !bag.host) {
      const part = hs.part();
      part.saved = JSON.parse(JSON.stringify(input?.saved ?? {})) as Record<string, Json>;
    } else if (bag?.host && bag.host.off !== "") {
      bag.host.off = "";
      bag.host.errors = 0;
      bag.host.timers = [];
      bag.host.saved = JSON.parse(JSON.stringify(input?.saved ?? {})) as Record<string, Json>;
    }
    hs.input = input ?? {};
    api.hook("preStep", () => void hs.flushPendingStop(), -1e9 - 1);
    bridge.begin();
    http.begin();
    api.onDetach(() => {
      if (!api.writable()) return;
      const ids = api.env.get("$actors") as number[] | undefined;
      for (const id of ids ?? []) if (api.sim.state.soldiers.find((s) => s.id === id)?.isBot) strike(api.sim, id);
      api.env.set("$actors", undefined);
      api.env.set("$actions", undefined);
      api.env.set(GFX_KEYS.post, undefined);
      api.env.set(GFX_KEYS.postTeam, undefined);
      api.env.set(GFX_KEYS.atmo, undefined);
      api.env.set(GFX_KEYS.cam, undefined);
      api.env.set(GFX_KEYS.shader, undefined);
      api.env.set(VFX_KEY_DEFS, undefined);
      api.env.set(VFX_KEY_LIGHTS, undefined);
      api.env.set(VFX_KEY_BEAMS, undefined);
      api.env.set(VFX_KEY_DECALS, undefined);
      api.env.set("$ui_ev", undefined);
      api.env.set(HUD_CFG_KEY, undefined);
      const detachBag = api.sim.state.scripts?.bags[hs.id];
      if (detachBag) {
        for (const k of Object.keys(detachBag.data)) {
          if (k.startsWith("$ui_ev_t:")) api.env.set(k, undefined);
        }
      }
      for (const s of api.sim.state.soldiers) {
        api.env.soldierSet(s.id, "$screen", undefined);
        api.env.soldierSet(s.id, "$widgets", undefined);
        api.env.soldierSet(s.id, "$ui_ev_o", undefined);
        api.env.soldierSet(s.id, "$ctrl_mode", undefined);
        api.env.soldierSet(s.id, GFX_KEYS.postOwn, undefined);
        api.env.soldierSet(s.id, GFX_KEYS.camOwn, undefined);
        api.env.soldierSet(s.id, GFX_KEYS.shaderOwn, undefined);
      }
    });
    try {
      hs.load(modules);
    } catch (e) {
      // (Said here: attached by an action, the attach only answers that it failed.)
      hs.report("error", `its loading failed: ${e instanceof Error ? e.message : String(e)}`);
      throw e;
    }
  };
  return {
    hs,
    bridge,
    module: (input) => hs.module(input as Json | undefined, (api) => setup(api, input)),
  };
}
