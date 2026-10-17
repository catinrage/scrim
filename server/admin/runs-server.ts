/**
 * The server's commands and its players' (server/admin/console.ts): `status`, `say`, `changelevel` (`map`), `quit`;
 * `kick`, `ban`, `unban`, `banlist`. A player is put out by its link closing with the operator's words (net/ws-link.ts
 * `CLOSE.Kicked`): it leaves between two ticks, as anyone who goes does. A ban is by address, for the server's life.
 */
import { mapById, mapSuits } from "../../src/maps";
import { CLOSE } from "../../src/net/ws-link";
import { oneLine } from "../log-line";
import type { AdminContext, AdminRun } from "./console";
import { botNamed, clientNamed } from "./players";
import { printStatus } from "./status";
import { modeById } from "../../src/sim/teams/modes";

/** What looks like an address of the internet (four numbers, or v6's hex and colons) rather than a player's name. */
const ADDRESS = /^(?:\d{1,3}(?:\.\d{1,3}){3}|[0-9a-f]*:[0-9a-f:.]+)$/i;

/** The longest reason a kick carries (the close frame's words are few). */
const REASON_MOST = 100;

const status: AdminRun = (c) => printStatus(c);

const say: AdminRun = (c, [text]) => {
  const said = oneLine(String(text), 200).trim();
  if (said === "") return c.fail("say needs something to say.");
  c.host.chat(said);
  c.say(`Said: ${said}`);
};

const changelevel: AdminRun = (c, [map, mode]) => {
  const host = c.host;
  const to = String(map);
  const def = mapById(to);
  const m = mode === undefined ? host.mode : String(mode);
  if (mode === undefined && !mapSuits(def, m, (host.scripts?.sources.length ?? 0) > 0)) return c.fail(`${modeById(m).name} is not played on ${def.name}: name the mode too (changelevel ${to} <mode>).`);
  const refused = host.changeLevel(to, m);
  if (refused) return c.fail(refused);
  c.say(`Changing to ${def.name}, ${modeById(m).name}: everyone joins it again.`);
};

const quit: AdminRun = (c) => {
  if (!c.host.quit()) c.fail("This server cannot be stopped from its console.");
  else c.say("The server is shutting down.");
};

/** Put a client out, saying why (its words). */
function putOut(c: AdminContext, text: string, reason: string | undefined, verb: "Kicked" | "Banned"): { readonly address: string; readonly name: string } | null {
  const host = c.host;
  const seat = clientNamed(host, text);
  if (typeof seat === "string") {
    const bot = botNamed(host.match.sim, text);
    c.fail(typeof bot === "string" ? seat : `${JSON.stringify(bot.name)} is a bot: bot.kick takes it out.`);
    return null;
  }
  if (seat.operator) {
    c.fail(`${JSON.stringify(seat.name ?? "")} is the server's operator: it is not put out of its own server.`);
    return null;
  }
  const why = oneLine(reason ?? "", REASON_MOST).trim();
  const address = host.addressOf(seat);
  host.match.drop(seat, { code: CLOSE.Kicked, reason: why === "" ? `${verb} by the server's operator` : `${verb}: ${why}` });
  c.changed(`${verb.toLowerCase()}: ${JSON.stringify(seat.name ?? "")} (client ${seat.id}, ${address})${why === "" ? "" : `: ${why}`}`);
  return { address, name: seat.name ?? "" };
}

const kick: AdminRun = (c, [who, reason]) => {
  const out = putOut(c, String(who), reason === undefined ? undefined : String(reason), "Kicked");
  if (out) c.say(`${JSON.stringify(out.name)} is out.`);
};

const ban: AdminRun = (c, [who, reason]) => {
  const host = c.host;
  const text = String(who).trim();
  const why = reason === undefined ? "" : oneLine(String(reason), REASON_MOST).trim();
  // An address of its own (nobody playing from it): banned as it is.
  if (ADDRESS.test(text) && typeof clientNamed(host, text) === "string") {
    if (!host.bans.add(text, why)) return c.fail("The ban list is full: unban some first.");
    for (const seat of host.match.joined.filter((s) => host.addressOf(s) === text && !s.operator)) host.match.drop(seat, { code: CLOSE.Kicked, reason: "Banned by the server's operator" });
    c.changed(`ban: ${text}${why === "" ? "" : `: ${why}`}`);
    return c.say(`${text} is banned.`);
  }
  const out = putOut(c, text, why === "" ? undefined : why, "Banned");
  if (!out) return;
  if (!host.bans.add(out.address, why, out.name)) return c.fail("The ban list is full: unban some first.");
  c.say(`${JSON.stringify(out.name)} is out, and ${out.address} is banned while the server runs.`);
};

const unban: AdminRun = (c, [which]) => {
  const ban = c.host.bans.remove(String(which));
  if (!ban) return c.fail(`"${which}" is no banned address: banlist lists them.`);
  c.changed(`unban: ${ban.address}`);
  c.say(`${ban.address} may join again.`);
};

const banlist: AdminRun = (c) => {
  const all = c.host.bans.all;
  if (all.length === 0) return c.say("Nobody is banned.");
  all.forEach((b, i) => c.row(`#${i + 1}`, `${b.address}${b.name !== "" ? ` · ${JSON.stringify(b.name)}` : ""}${b.reason !== "" ? ` · ${b.reason}` : ""}`));
};

export const SERVER_RUNS: Readonly<Record<string, AdminRun>> = { status, say, changelevel, quit, kick, ban, unban, banlist };
