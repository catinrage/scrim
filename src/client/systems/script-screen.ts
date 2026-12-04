import { ScriptMarkers } from "./script-markers";
import { ScriptAudio } from "../../audio/script-audio";
/** Owner-scoped scripted interfaces. UI controls never dispatch privileged sim actions. */
import type { ClientContext, ClientSystem } from "../system";
import { matchLayer } from "../match-layer";
import { parseScreen, scriptCommand, type ScreenModel } from "../../ui/script-screen-model";
import { hashJson } from "../../ui/script-bestiary";
import { ScriptScreen } from "../../ui/script-screen";
import { cursorClaimsFor } from "../../ui/cursor-claim";
import { registerDebug } from "../debug-ext";

/** First raw `$screen` payload for soldier `id` without re-validating unchanged frames. */
function rawScreenOf(bags: Record<string, { soldiers: Record<string, Record<string, unknown>> }> | undefined, id: number): unknown {
  if (!bags) return undefined;
  const key = String(id);
  for (const name in bags) {
    const raw = bags[name]?.soldiers[key]?.$screen;
    if (raw !== undefined) return raw;
  }
  return undefined;
}

export function scriptScreenSystem(): ClientSystem {
  let audio: ScriptAudio | null = null;
  let markers: ScriptMarkers | null = null;
  let view: ScriptScreen | null = null;
  let current: ScreenModel | null = null;
  let lastRaw: unknown = undefined;
  let lastTick = -1;
  let lastWho = -1;
  let lastH1 = 0;
  let lastH2 = 0;
  let hasHash = false;
  const hashScratch: [number, number] = [0, 0];
  let holding = false;
  let ownsControls = false;
  let context: ClientContext;
  const claimOwner = {};
  const resetCache = (): void => { lastRaw = undefined; lastTick = -1; lastWho = -1; hasHash = false; };
  const send = (command: string): void => { if (scriptCommand(command)) context.chat?.say(command, false); };
  const syncControls = (taken = false): void => {
    const next = !taken && (holding || current?.phase === "over");
    if (next === ownsControls) return;
    ownsControls = next;
    if (context) cursorClaimsFor(context).set(claimOwner, next);
  };
  const toggle = (open: boolean, own = true): void => {
    view?.setOpen(open);
    holding=view?.open??false;
    syncControls(!own);
  };
  return {
    name: "script-screen",
    attach(ctx) {
      context = ctx;
      const mount = matchLayer();
      if (!mount || ctx.backdrop) return;
      const offClaim = ctx.input.claimKeys?.((e) => holding || (ownsControls && e.code !== "Escape")) ?? (() => {});
      const key = (e: KeyboardEvent): void => {
        if (!holding || e.repeat) return;
        if(e.target instanceof HTMLInputElement&&e.code!=="Escape")return;
        if (e.code === "KeyB" || e.code === "Escape") { toggle(false); e.preventDefault(); }
        else if (e.code === "ArrowDown" || e.code === "KeyS") { view?.move(1); e.preventDefault(); }
        else if (e.code === "ArrowUp" || e.code === "KeyW") { view?.move(-1); e.preventDefault(); }
        else if (e.code === "Enter" && !(e.target instanceof HTMLButtonElement)) { view?.buy(); e.preventDefault(); }
      };
      window.addEventListener("keydown", key);
      const offDebug = registerDebug("scriptScreen", { open: (open = true) => toggle(open), state: () => ({ open: holding, model: current, audio: audio?.stats() ?? null }), command: send });
      return () => { offClaim(); offDebug(); window.removeEventListener("keydown", key); current=null; resetCache(); toggle(false); view?.dispose(); markers?.dispose(); audio?.reset(); };
    },
    update(ctx, frame) {
      const who = ctx.homeId ?? ctx.localId;
      const tick = ctx.sim.state.tick;
      const raw = rawScreenOf(ctx.sim.state.scripts?.bags as Record<string, { soldiers: Record<string, Record<string, unknown>> }> | undefined, who);
      let screenChanged = false;
      if (raw === undefined) {
        current = null;
        resetCache();
      } else if (!(raw === lastRaw && who === lastWho && tick === lastTick)) {
        hashJson(raw, hashScratch);
        if (raw === lastRaw && who === lastWho && hasHash && hashScratch[0] === lastH1 && hashScratch[1] === lastH2) {
          lastTick = tick;
        } else {
          current = parseScreen(raw);
          lastRaw = raw;
          lastWho = who;
          lastTick = tick;
          lastH1 = hashScratch[0];
          lastH2 = hashScratch[1];
          hasHash = true;
          screenChanged = current !== null;
        }
      }
      if (!current) { if (view) { toggle(false); view.dispose(); view = null; markers?.dispose(); markers=null; audio?.reset(); resetCache(); } return; }
      const mount = matchLayer();
      if (!mount || ctx.backdrop) return;
      if (!audio && ctx.audio) audio = new ScriptAudio(ctx.audio);
      audio?.follow(ctx.settings.volumeSfx); audio?.handle(current.cue);
      const created = !view;
      view ??= new ScriptScreen(mount, send, toggle,ctx.sim.map);
      markers ??= new ScriptMarkers(mount);
      markers.update(ctx, frame, current.markers ?? []);
      if (screenChanged || created) view.render(current, tick);
      const taken = ctx.paused || ctx.input.pressed("pause") || mount.classList.contains("has-screen") || mount.classList.contains("has-panel");
      if (holding && (taken || current.phase !== "prepare"&&!(current.phase==="active"&&view.liveControls))) toggle(false, !taken);
      else if (!holding && (current.phase === "prepare"||current.phase==="active"&&current.squad) && ctx.controlsLive !== false && ctx.input.pressed("buy")) toggle(true);
      syncControls(taken);
      view.clock(tick);
    },
    draw(_ctx, frame, out) { if(current) markers?.draw(frame, out, current.markers ?? []); },
    clearRound() { resetCache(); audio?.reset(); },
  };
}
