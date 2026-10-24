/**
 * The way to a server from the console (docs/plan D21: players connect by
 * address): `connect <address> [admin-token]` (with the server's admin token:
 * as its operator — the token echoed as dots, never in the history) and `disconnect` hand over to the page's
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
  define(
    {
      id: "connect",
      group: "net",
      full: true,
      may: "anyone",
      secretFrom: 1,
      args: [
        { name: "address", type: "text" },
        { name: "admin-token", type: "text", optional: true },
      ],
      help: "Join a server by its address — with its admin token, as its operator (the token is never kept in the history).",
    },
    (c, [address, token]) => {
      const session = c.env.session;
      if (!session?.join) return c.fail(`connect ${UNAVAILABLE}`);
      const request = token === undefined ? String(address) : { address: String(address), token: String(token) };
      if (!sessionTook(c, session, session.join(request))) return;
      c.say(`Joining ${address}${token === undefined ? "" : " as its operator"} …`);
      c.close();
    },
  ),
  define({ id: "disconnect", group: "net", full: true, may: "anyone", args: [], help: "Leave the server." }, (c) => {
    const session = c.env.session;
    if (!session?.disconnect) return c.fail(`disconnect ${UNAVAILABLE}`);
    if (session.server === null) return c.fail("Not on a server.");
    if (sessionTook(c, session, session.disconnect())) c.close();
  }),
  // appended (M9: the server's console)
  define({ id: "rcon_password", group: "net", full: true, may: "anyone", secret: true, args: [{ name: "password", type: "text", rest: true, optional: true }], help: "The server's admin token, for rcon (alone: forget it)." }, (c, [password]) => {
    const word = password === undefined ? "" : String(password);
    if (!c.setRcon(word === "" ? null : word)) return c.fail("rcon_password is for the server you are on: join it first (connect <address>).");
    c.say(word === "" ? "rcon has no password now." : "rcon will send it to this server, while you are on it: rcon <command> runs a line there as its operator.");
  }),
  define({ id: "rcon", group: "net", full: true, may: "anyone", args: [{ name: "command", type: "text", rest: true }], help: "Run a line on the server as its operator (rcon_password first)." }, (c, [line]) => c.server(String(line), true)),
];
