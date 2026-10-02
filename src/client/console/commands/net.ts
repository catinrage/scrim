/**
 * The way to a server from the console (docs/plan D21: players connect by
 * address): `connect <address>` and `disconnect` hand over to the page's
 * session's join flow (client/console/env.ts `ConsoleSession.join`:
 * client/session/session.ts `Session.join`, the same one the menu's Join a
 * server takes) — and say so where there is none (a game on its own). Nothing
 * here opens a socket, and there is no remote console.
 */
import { define, type DefinedCommand } from "../defs";
import { sessionTook } from "./shared";

const UNAVAILABLE = "is not available in this build.";

export const NET_COMMANDS: readonly DefinedCommand[] = [
  define({ id: "connect", group: "net", may: "anyone", args: [{ name: "address", type: "text", rest: true }], help: "Join a server by its address." }, (c, [address]) => {
    const session = c.env.session;
    if (!session?.join) return c.fail(`connect ${UNAVAILABLE}`);
    if (!sessionTook(c, session, session.join(String(address)))) return;
    c.say(`Joining ${address} …`);
    c.close();
  }),
  define({ id: "disconnect", group: "net", may: "anyone", args: [], help: "Leave the server." }, (c) => {
    const session = c.env.session;
    if (!session?.disconnect) return c.fail(`disconnect ${UNAVAILABLE}`);
    if (session.server === null) return c.fail("Not on a server.");
    if (sessionTook(c, session, session.disconnect())) c.close();
  }),
];
