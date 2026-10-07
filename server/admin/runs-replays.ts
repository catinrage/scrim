/**
 * The server's replays from its console (docs/plan D23; server/replays.ts, server/taping.ts): `replays` lists them,
 * `replay.get` (`replay_get`) sends one to the client that asked — into its player's Replays (client/session).
 *
 * **Whose.** The server's operator may fetch any. A guest may fetch the match it plays once that has ended (a match
 * in play is not handed out: its tape is the whole of it — where everyone is, its spread's key), and a replay of this
 * server's, when it played in it — known by its address and its name, for the files this run of the server wrote —
 * or any of them when the operator allows it (`sv.replays_public`). A replay a guest may not fetch is not named to it:
 * `replays` lists only its own, and asking for another is answered as for one that is not there.
 *
 * The file goes on the client's reliable lane a piece at a time, between two ticks, within a share of the link
 * (src/server/tape-send.ts): the line is answered at once, and the file follows.
 */
import { headerOf, headText, lengthText, tapeName } from "../../src/replay/header";
import type { AdminContext, AdminRun } from "./console";
import type { AdminHost, Caller } from "./host";
import type { ServerTape } from "../replays";

const kb = (bytes: number): string => `${Math.max(1, Math.round(bytes / 1024))} KB`;

/** May `caller` fetch `tape` (see the header)? */
export function mayFetch(host: AdminHost, caller: Caller, tape: Pick<ServerTape, "players">): boolean {
  if (caller.operator || host.settings.replaysPublic) return true;
  return caller.seat !== null && tape.players.has(host.playerKey(caller.seat));
}

/** A replay as a line of the list: what was played, how long, how it ended, when, how large. */
function rowOf(tape: ServerTape): string {
  const h = tape.header;
  const ended = h.ended === "" || h.result === "" ? "" : ` · ${h.result}`;
  return `${h.modeName} on ${h.mapName} · ${lengthText(h.steps)}${ended} · ${h.date.slice(0, 16).replace("T", " ")} UTC · ${kb(tape.size)} · ${tape.name}`;
}

const replays: AdminRun = (c) => {
  const { host, caller } = c;
  const status = host.match.taping;
  if (status && status.steps > 0) c.row("now", `the match being played · ${lengthText(status.steps)} so far · ${caller.operator || host.sitting.over ? "replay.get fetches it" : "fetched once it ends"}`);
  const mine = host.replays.all.map((tape, i) => ({ tape, place: i + 1 })).filter(({ tape }) => mayFetch(host, caller, tape));
  if (mine.length === 0) {
    const none = host.replays.all.length === 0 ? "No replay is kept here yet." : "None of the replays kept here is one you played in (sv.replays_public is off).";
    return c.say(host.replays.writes || host.replays.all.length > 0 ? none : "This server writes no replays (sv.replays_keep is 0, or it has no folder).");
  }
  for (const { tape, place } of mine) c.row(`#${place}`, rowOf(tape));
  c.say("replay.get <number> fetches one into your Replays.");
};

/** Send the match being played, as its tape stands now (made a file on the way: the line is answered at once). */
function sendNow(c: AdminContext): void {
  const { host, caller } = c;
  const seat = caller.seat!;
  if (!mayFetch(host, caller, host.sitting)) return c.fail("You have not played in this match: there is nothing of yours to fetch yet.");
  // (A match in play is not handed to a guest: a tape is the whole of it — where everyone is, the spread's key.)
  if (!caller.operator && !host.sitting.over) return c.fail("This match is still being played: its replay can be fetched once it ends.");
  const status = host.match.taping;
  if (!status || status.lost !== null || status.steps === 0) return c.fail(status?.lost ?? (status ? "Nothing of this match has been played yet." : "This server does not record its matches."));
  const match = host.match;
  const sitting = host.sitting;
  c.changed(`replay.get: the match being played (${lengthText(status.steps)})`);
  c.say(`Sending the match being played (${lengthText(status.steps)}): it comes into your Replays.`);
  void sitting.file().then((made) => {
    if (made.refused !== undefined) return match.files.refuse(seat, "", made.refused);
    const header = headerOf(headText(made.bytes));
    const name = sitting.name ?? (header ? tapeName(header) : null);
    if (!name) return match.files.refuse(seat, "", "The match's tape could not be made into a file.");
    const refused = match.files.send(seat, name, made.bytes);
    if (refused) match.files.refuse(seat, name, refused);
  });
}

const get: AdminRun = (c, [which]) => {
  const { host, caller } = c;
  const seat = caller.seat;
  if (!seat) return c.fail("replay.get sends a replay to a player: the server's own are the files of its replays folder.");
  const named = which === undefined ? "" : String(which).trim();
  if (named === "" || named === "now") return sendNow(c);
  const tape = host.replays.find(named);
  // (One that is not the caller's to fetch is not named to it: as one that is not there.)
  if (!tape || !mayFetch(host, caller, tape)) return c.fail(`No replay of yours is "${named}": replays lists them.`);
  const match = host.match;
  c.changed(`replay.get: ${tape.name}`);
  c.say(`Sending ${tape.header.modeName} on ${tape.header.mapName} (${lengthText(tape.header.steps)}, ${kb(tape.size)}): it comes into your Replays.`);
  // (Read from the disk, then sent: the line is answered at once, the file follows.)
  void host.replays.read(tape).then((bytes) => {
    if (!bytes) return match.files.refuse(seat, tape.name, "The replay could not be read on the server: it is gone, or damaged.");
    const refused = match.files.send(seat, tape.name, bytes);
    if (refused) match.files.refuse(seat, tape.name, refused);
  });
};

export const REPLAY_RUNS: Readonly<Record<string, AdminRun>> = { replays, "replay.get": get };
