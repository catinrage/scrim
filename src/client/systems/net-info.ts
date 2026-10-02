/**
 * The network information's system (ui/net-info.ts): the two small lines in
 * the HUD's corner — frames a second and the ping, what is lost on the way in
 * and out — while the player's setting asks for them (the settings' Game tab:
 * `game.net_info`). The frames are counted whether it shows or not, so the
 * figure is there the moment it is switched on.
 */
import { FrameRate, netInfo, NetInfoView } from "../../ui/net-info";
import { matchLayer } from "../match-layer";
import type { ClientSystem } from "../system";

/** Seconds a link is counted before its loss is said: the count is of the last second. */
const SETTLE = 1.5;

export function netInfoSystem(): ClientSystem {
  let view: NetInfoView | null = null;
  const rate = new FrameRate();
  /** Seconds the link has had something to say (0: there is none). */
  let linked = 0;
  return {
    name: "net-info",
    attach() {
      const root = matchLayer();
      if (root) view = new NetInfoView(root);
    },
    update(ctx, frame) {
      const fresh = rate.frame(frame.realDt);
      linked = ctx.net ? linked + frame.realDt : 0;
      if (!view) return;
      if (!ctx.settings.netInfo) return view.show(false);
      view.show(true);
      // Twice a second, with the frame rate (and at once when it comes up): figures that change every frame cannot be read.
      if (!fresh && !view.blank) return;
      // The match's pace, as this frame ran: slow motion is owed fewer states, a pause none.
      const pace = frame.realDt > 0 ? Math.min(1, Math.max(0, frame.dt / frame.realDt)) : 1;
      const net = ctx.net?.() ?? null;
      if (!net) linked = 0;
      view.render(netInfo(rate.fps, net, pace, linked >= SETTLE));
    },
  };
}
