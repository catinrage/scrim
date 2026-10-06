/**
 * Nightfall on the client (sim/teams/mode-nightfall.ts): its own instruments on the HUD (ui/nightfall-hud.ts) beside
 * the generic mode bar — the sky from dusk to dawn with the moon where the night is and the hour, the night's calls
 * one after another, a fallen player's rise counted down. Everything read off what the client is sent: the night's
 * state (where the fallen will rise is not in it, only when), the roster, the environment's hour.
 *
 * Nothing in another mode: no night, no instruments.
 */
import { nightShare } from "../../../sim/nightfall/night";
import { hollowAwake, nightfallOf } from "../../../sim/nightfall/state";
import { NIGHTFALL_PHASE, TURN_HOW } from "../../../sim/nightfall/types";
import { ownSoldier } from "../../../sim/view";
import { hourText, NightfallHud, type NightCall, type NightHudModel } from "../../../ui/nightfall-hud";
import { matchLayer } from "../../match-layer";
import type { ClientContext, ClientSystem, FrameInfo } from "../../system";
import { callOf, NIGHT_FALLS } from "./calls";

/** How long a call stays up (real s: its entrance, its hold, its exit — css/nightfall.css). */
export const CALL_TIME = 3.4;
/** A night that began this lately (s) opens with its first call. */
const FRESH = 4;

export function nightfallSystem(): ClientSystem {
  let hud: NightfallHud | null = null;
  const queue: NightCall[] = [];
  let call: NightCall | null = null;
  let callLeft = 0;
  let model: NightHudModel | null = null;
  let opened = false;
  const offs: (() => void)[] = [];

  const clear = (): void => {
    queue.length = 0;
    call = null;
    callLeft = 0;
    opened = false;
  };

  return {
    name: "nightfall",
    attach(ctx) {
      const root = matchLayer();
      if (root) hud = new NightfallHud(root);
      const ev = ctx.sim.events;
      offs.push(
        ev.on("nightfall", (e) => {
          const st = nightfallOf(ctx.sim.state);
          const woke = e.what === "wake" && st ? st.turns.filter((t) => t.how === TURN_HOW.Wake).map((t) => t.id) : [];
          const c = callOf(ctx.sim.state, e, ctx.localId, woke);
          // (Dawn and the night's fall are the result's banner: it says them.)
          if (c && e.what !== "dawn" && e.what !== "fallen") queue.push(c);
        }),
        ev.on("reset", clear),
      );
    },
    update(ctx: ClientContext, frame: FrameInfo) {
      const st = nightfallOf(ctx.sim.state);
      if (!st) {
        model = null;
        return;
      }
      const now = ctx.sim.state.time;
      if (!opened && st.phase === NIGHTFALL_PHASE.Evening && now - st.startedAt < FRESH) queue.unshift(NIGHT_FALLS);
      opened = true;
      // One call at a time, each for its while.
      callLeft -= frame.realDt;
      if (callLeft <= 0) {
        call = queue.shift() ?? null;
        callLeft = call ? CALL_TIME : 0;
      }
      const hour = ctx.sim.state.env?.hour ?? st.duskHour;
      const me = ownSoldier(ctx.sim, ctx.localId);
      const wait = me && !me.alive ? st.waiting.find((w) => w.id === me.id) : undefined;
      model = {
        sky: st.phase === NIGHTFALL_PHASE.Over ? null : { share: nightShare(now, st), hour: hourText(hour), wake: st.length > 0 ? st.wakeAfter / st.length : 0, awake: hollowAwake(st) },
        call,
        rise: wait ? { text: wait.rise ? "You rise Hollow in" : "Back from the dark in", seconds: Math.max(0, wait.at - now) } : null,
      };
    },
    draw() {
      hud?.render(model);
    },
    clearRound: clear,
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      hud?.dispose();
      hud = null;
      clear();
    },
  };
}
