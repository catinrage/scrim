/**
 * The net graph's system (ui/net-graph.ts): how the link to the match's
 * server is doing, on a link that takes time (`ClientContext.net`: a server
 * elsewhere, or `?ping=…`). Alone nothing waits on the link, and there is
 * nothing to show or to read. Registers `__scrim.ext.net`.
 */
import { NetGraphView } from "../../ui/net-graph";
import { registerDebug } from "../debug-ext";
import { matchLayer } from "../match-layer";
import type { ClientSystem } from "../system";

export function netGraphSystem(): ClientSystem {
  let view: NetGraphView | null = null;
  /** The console's own word on it (null: the page's). */
  let forced: boolean | null = null;
  return {
    name: "net-graph",
    attach(ctx) {
      const root = matchLayer();
      if (root) view = new NetGraphView(root);
      registerDebug("net", {
        /** How the link is doing now (client/net/timeline.ts `NetStats`); null: nothing waits on it. */
        stats: () => ctx.net?.() ?? null,
        /** Show the graph (true), hide it (false), or leave it to the page (null). */
        graph: (on: boolean | null = true) => (forced = on),
      });
    },
    update(ctx, frame) {
      if (!view) return;
      const wanted = forced ?? ctx.netGraph ?? ctx.settings.showStats;
      if (!wanted || !ctx.net) return view.render(null);
      if (view.due(frame.realDt)) view.render(ctx.net());
    },
  };
}
