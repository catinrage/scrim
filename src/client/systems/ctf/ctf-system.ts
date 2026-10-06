/**
 * Capture the Flag on the client: its own instruments (ui/ctf-hud.ts over ui/ctf-model.ts) — both flags' cards under
 * the mode bar, the news of a flag as the sim says it (`flag` events: everyone's news), the carrier's line. The flags'
 * markers in the world and on the radar are the pings' marks (client/ctf/flag-marks.ts, client/systems/pings.ts); their
 * stings are the audio director's (audio/cues-ctf.ts).
 *
 * Nothing in another mode: no match of Capture the Flag, no panel.
 *
 * Registers `__scrim.ext.ctf` (the shot harness, the console): `state()` — the panel and the headline up.
 */
import { ctfOf } from "../../../sim/ctf/state";
import { CtfHud } from "../../../ui/ctf-hud";
import { ctfPanel, flagHeadline, type CtfPanel, type FlagHeadline } from "../../../ui/ctf-model";
import { registerDebug } from "../../debug-ext";
import { matchLayer } from "../../match-layer";
import type { ClientSystem } from "../../system";

export function ctfSystem(): ClientSystem {
  let hud: CtfHud | null = null;
  let panel: CtfPanel | null = null;
  /** The headline up now, and the real seconds it still shows. */
  let news: FlagHeadline | null = null;
  let newsLeft = 0;
  return {
    name: "ctf",
    attach(ctx) {
      const root = matchLayer();
      if (root) hud = new CtfHud(root);
      registerDebug("ctf", {
        /** The panel as it is drawn, and the headline up (null: none). */
        state: () => ({ panel, news }),
      });
      const offFlag = ctx.sim.events.on("flag", (e) => {
        if (!ctfOf(ctx.sim.state)) return;
        const h = flagHeadline(ctx.sim.state, e, ctx.localId);
        if (!h) return;
        news = h;
        newsLeft = h.hold;
      });
      const offReset = ctx.sim.events.on("reset", () => {
        news = null;
      });
      return () => {
        offFlag();
        offReset();
      };
    },
    update(ctx, frame) {
      panel = ctfPanel(ctx.sim.state, ctx.localId);
      if (news && (newsLeft -= frame.realDt) <= 0) news = null;
    },
    draw() {
      hud?.render(panel, news);
    },
    dispose() {
      hud?.dispose();
      hud = null;
    },
  };
}
