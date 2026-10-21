import { ScriptMarkers } from "./script-markers";
import { ScriptAudio } from "../../audio/script-audio";
/** Owner-scoped scripted interfaces. UI controls never dispatch privileged sim actions. */
import type { ClientContext, ClientSystem } from "../system";
import { matchLayer } from "../match-layer";
import { screenFor, scriptCommand, type ScreenModel } from "../../ui/script-screen-model";
import { ScriptScreen } from "../../ui/script-screen";
import { registerDebug } from "../debug-ext";

export function scriptScreenSystem(): ClientSystem {
  let audio: ScriptAudio | null = null;
  let markers: ScriptMarkers | null = null;
  let view: ScriptScreen | null = null;
  let current: ScreenModel | null = null;
  let last = "";
  let holding = false;
  let ownsControls = false;
  let context: ClientContext;
  const send = (command: string): void => { if (scriptCommand(command)) context.chat?.say(command, false); };
  const syncControls = (taken = false): void => {
    const next = !taken && (holding || current?.phase === "over");
    if(next === ownsControls)return;
    ownsControls=next;
    if(!taken)context.setControlsEnabled(!next);
    document.body.classList.toggle("ui-cursor",next || taken);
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
      return () => { offClaim(); offDebug(); window.removeEventListener("keydown", key); current=null; toggle(false); view?.dispose(); markers?.dispose(); audio?.reset(); };
    },
    update(ctx, frame) {
      current = screenFor(ctx.sim.state, ctx.homeId ?? ctx.localId);
      if (!current) { if (view) { toggle(false); view.dispose(); view = null; markers?.dispose(); markers=null; audio?.reset(); last = ""; } return; }
      const mount = matchLayer();
      if (!mount || ctx.backdrop) return;
      if (!audio && ctx.audio) audio = new ScriptAudio(ctx.audio);
      audio?.follow(ctx.settings.volumeSfx); audio?.handle(current.cue);
      view ??= new ScriptScreen(mount, send, toggle,ctx.sim.map);
      markers ??= new ScriptMarkers(mount);
      markers.update(ctx, frame, current.markers ?? []);
      const changed = JSON.stringify(current);
      if (changed !== last) { last = changed; view.render(current, ctx.sim.state.tick); }
      const taken = ctx.paused || ctx.input.pressed("pause") || mount.classList.contains("has-screen") || mount.classList.contains("has-panel");
      if (holding && (taken || current.phase !== "prepare"&&!(current.phase==="active"&&view.liveControls))) toggle(false, !taken);
      else if (!holding && (current.phase === "prepare"||current.phase==="active"&&current.squad) && ctx.controlsLive !== false && ctx.input.pressed("buy")) toggle(true);
      syncControls(taken);
      view.clock(ctx.sim.state.tick);
    },
    draw(_ctx, frame, out) { if(current) markers?.draw(frame, out, current.markers ?? []); },
    clearRound() { last = ""; audio?.reset(); },
  };
}
