/**
 * How the page joins a server (the session's `JoinPort`,
 * client/session/session.ts): the game's own join (client/join/join.ts) on a
 * WebSocket, the join screen that says how it goes (ui/shell/join-screen.ts),
 * and — once a server has answered — its address remembered for the menu's
 * list (client/join/recent.ts). `host`: how a game is hosted, where the page
 * can host one (the desktop app's bridge: client/desktop-bridge.ts).
 */
import { joinServer, type JoinEnv } from "../../client/join/join";
import type { HostPort } from "../../client/join/host";
import type { RecentServers } from "../../client/join/recent";
import type { JoinPort } from "../../client/session/session";
import type { JoinScreen } from "./join-screen";

export function joinPort(screen: Pick<JoinScreen, "show">, recent: Pick<RecentServers, "add" | "name"> | null, env: JoinEnv = {}, host?: HostPort): JoinPort {
  return {
    ...(host ? { host } : {}),
    join: (request, hear) =>
      joinServer(
        // (Whoever asks without a name — the page's address, the console — joins under the one the page remembers.)
        { ...request, name: request.name ?? recent?.name ?? "Player" },
        {
          joined: (match) => {
            // (A game the page hosts is on this machine's own address: nothing to remember.)
            if (!request.own) recent?.add(match.url);
            hear.joined(match);
          },
          failed: hear.failed,
          progress: hear.progress,
        },
        env,
      ),
    show: (view) => screen.show(view),
  };
}
