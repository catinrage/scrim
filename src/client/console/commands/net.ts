/**
 * The way to a server from the console (docs/plan D21: players connect by
 * address): `connect <address>` and `disconnect` hand over to the page's
 * session's join flow (client/console/env.ts `ConsoleSession.join`:
 * client/session/session.ts `Session.join`, the same one the menu's Join a
 * server takes) — and say so where there is none (a game on its own). Nothing
 * here opens a socket.
 *
 * `rcon_password <password>` and `rcon <command>` (CS2's): a line run on the
 * match's server as its operator's, for whoever knows its admin token — the
 * server judges the password (a few tries a minute). The password is kept
 * for the server it was given on, while the page is on it — echoed as dots,
 * never in the history, forgotten as the page leaves that server.
 * (The server's operator needs neither: its console runs the server's
 * commands as they are typed — client/console/server-lines.ts.)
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
  // appended (M9: the server's console)
  define({ id: "rcon_password", group: "net", may: "anyone", secret: true, args: [{ name: "password", type: "text", rest: true, optional: true }], help: "The server's admin token, for rcon (alone: forget it)." }, (c, [password]) => {
    const word = password === undefined ? "" : String(password);
    if (!c.setRcon(word === "" ? null : word)) return c.fail("rcon_password is for the server you are on: join it first (connect <address>).");
    c.say(word === "" ? "rcon has no password now." : "rcon will send it to this server, while you are on it: rcon <command> runs a line there as its operator.");
  }),
  define({ id: "rcon", group: "net", may: "anyone", args: [{ name: "command", type: "text", rest: true }], help: "Run a line on the server as its operator (rcon_password first)." }, (c, [line]) => c.server(String(line), true)),
];
