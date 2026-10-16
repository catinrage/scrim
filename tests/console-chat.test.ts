/**
 * Chat from the console (client/console/commands/chat.ts): `say` and `say_team` send the chat box's message through
 * the match's server, which relays it as any line of chat; refused with no match, and with nothing to say.
 */
import { describe, expect, test } from "bun:test";
import type { Game } from "../src/client/game";
import { mapById } from "../src/maps";
import { gameConsole, sessionConsole } from "./console-fixtures";

const frames = (game: Game, n = 3): void => {
  for (let i = 0; i < n; i++) game.advance(1 / 60, false);
};

describe("console chat", () => {
  test("say and say_team send the chat message, to everyone and to the side, and it comes back from the server", () => {
    const c = gameConsole({ map: mapById("dust-yard"), mode: "tdm", bots: [1, 1], settings: { botsAi: false } });
    const chat = c.game.chat!;
    const sent: unknown[] = [];
    const say = chat.say.bind(chat);
    chat.say = (text, team) => (sent.push({ text, team }), say(text, team));
    expect(c.run("say hello there")).toEqual([]);
    expect(c.run("say_team rotate B")).toEqual([]);
    expect(sent).toEqual([{ text: "hello there", team: false }, { text: "rotate B", team: true }]);
    frames(c.game);
    expect(chat.lines.map((l) => [l.text, l.team])).toEqual([["hello there", false], ["rotate B", true]]);
  });

  test("nothing to say is refused, and so is a line with no match", () => {
    const c = gameConsole({ map: mapById("dust-yard"), mode: "tdm", bots: [1, 1], settings: { botsAi: false } });
    expect(c.run("say")[0]).toStartWith("error say needs a text");
    expect(c.run("say_team")[0]).toStartWith("error say_team needs a text");
    expect(c.run('say "  "')).toEqual(["error say needs something to say."]);
    frames(c.game);
    expect(c.game.chat!.lines).toEqual([]);
    const menu = sessionConsole({}, { menu: true });
    expect(menu.run("say hi")).toEqual(["error say needs a match: none is being played."]);
    expect(menu.run("say_team hi")).toEqual(["error say_team needs a match: none is being played."]);
  });
});
