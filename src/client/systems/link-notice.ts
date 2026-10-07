/**
 * The link's notice's system (ui/link-notice.ts): once a frame, how the match's link stands
 * (`ClientContext.trouble`: client/net/link-trouble.ts) — quiet, or lost and being come back on
 * (client/join/join.ts) — printed at the top of the match, and nothing while it is up. A match stepped in this page
 * has no link that can drop: nothing is ever said.
 */
import { LinkNoticeView } from "../../ui/link-notice";
import { matchLayer } from "../match-layer";
import type { ClientSystem } from "../system";

export function linkNoticeSystem(): ClientSystem {
  let view: LinkNoticeView | null = null;
  return {
    name: "link-notice",
    attach() {
      const root = matchLayer();
      if (root) view = new LinkNoticeView(root);
    },
    update(ctx) {
      view?.render(ctx.backdrop ? null : (ctx.trouble?.() ?? null));
    },
    dispose() {
      view?.dispose();
      view = null;
    },
  };
}
