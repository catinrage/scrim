/**
 * The server's own hook points (M10 SC2; server/hooks.ts): a chat line changed or silenced, a chat command answered,
 * a team change sent elsewhere or refused — on a real MatchServer and its clients.
 */
import { describe, expect, test } from "bun:test";
import type { ChatLine } from "../src/client/net/chat-inbox";
import { DUST_YARD } from "../src/maps/dust-yard";
import type { ClientMessage } from "../src/net/protocol";
import { commandOf, TEAM_REFUSED } from "../src/server/hooks";
import { MatchServer } from "../src/server/match-server";
import { held } from "./holding-fixtures";
import { join } from "./server-fixtures";

function match() {
  const server = new MatchServer({ mode: "tdm", map: DUST_YARD, bots: [2, 2], seed: 4 });
  const side = (team: number): number[] => server.sim.state.soldiers.filter((s) => s.team === team).map((s) => s.id);
  const ada = join(server, { seat: { soldier: side(0)[0]!, operator: false, name: "Ada" } });
  const cy = join(server, { seat: { soldier: side(1)[0]!, operator: false, name: "Cy" } });
  const say = (text: string, team = false): void => ada.link.client.send({ t: "chat", text, ...(team ? { team: true } : {}) } as ClientMessage);
  const read = (c: typeof ada): string[] => c.driver.chat.lines.map((l: ChatLine) => `${l.from}:${l.team ? "(team) " : ""}${l.text}`);
  return { server, ada, cy, say, read, adaBody: side(0)[0]! };
}

describe("chat", () => {
  test("a line changed — its words, to its side alone —, or silenced: nobody hears it, its speaker neither", () => {
    const w = match();
    w.server.hooks.chat.add((_sim, p) => (p.text.includes("cheat") ? null : p.text === "gg" ? { text: "good game", team: true } : undefined));
    w.say("hello");
    w.say("gg");
    w.say("i cheat");
    expect(w.read(w.ada)).toEqual(["player:hello", "player:(team) good game"]);
    expect(w.read(w.cy)).toEqual(["player:hello"]);
  });

  test("a command: its word and args to the hook, a reply to its speaker alone, the line kept out of chat", () => {
    const w = match();
    const seen: unknown[] = [];
    w.server.hooks.command.add((sim, p) => {
      seen.push([p.command, p.args, p.name, p.soldierId === w.adaBody]);
      if (p.command !== "hp") return undefined;
      return { reply: `you have ${sim.soldier(p.soldierId)?.hp ?? 0} hp`, show: false };
    });
    w.say("!HP now please");
    w.say("/other");
    expect(seen).toEqual([
      ["hp", ["now", "please"], "Ada", true],
      ["other", [], "Ada", true],
    ]);
    expect(w.read(w.ada)).toEqual(["notice:you have 100 hp", "player:/other"]);
    expect(w.read(w.cy)).toEqual(["player:/other"]);
    expect([commandOf("plain"), commandOf("!"), commandOf("! rtv")]).toEqual([null, null, { command: "rtv", args: [] }]);
  });
});

describe("a script action's key", () => {
  test("is never chat: taken by its script or by none (its script stopped), nobody hears it", () => {
    const w = match();
    w.say("!act_bfe21f32_ability_e");
    w.server.hooks.command.add(() => undefined);
    w.say("!act_bfe21f32_ability_e");
    w.say("!act and more");
    expect(w.read(w.ada)).toEqual(["player:!act and more"]);
    expect(w.read(w.cy)).toEqual(["player:!act and more"]);
  });
});

describe("a team change", () => {
  test("refused in the hook's words, or by a cancel; sent to watch instead of the side asked for", () => {
    const h = held({ bots: "1v1", maxPlayers: 4 });
    const ada = h.join("Ada");
    ada.ready(0);
    h.pass(0.1);
    const hooks = h.dedicated.match.hooks;
    const off = hooks.teamChange.add(() => ({ refusal: "Teams are locked." }));
    ada.driver.change(1);
    h.pass(1 / 64);
    expect(ada.driver.team.refused).toBe("Teams are locked.");
    off();
    const off2 = hooks.teamChange.add(() => null);
    ada.driver.change(1);
    h.pass(1 / 64);
    expect(ada.driver.team.refused).toBe(TEAM_REFUSED);
    off2();
    hooks.teamChange.add((_sim, p) => (p.side === 1 ? { watch: true, side: -1 } : undefined));
    ada.driver.change(1);
    h.pass(1 / 64);
    expect([ada.you, ada.driver.watcher?.side, h.dedicated.match.sim.state.watchers?.map((w) => w.name)]).toEqual([-1, -1, ["Ada"]]);
  });
});
