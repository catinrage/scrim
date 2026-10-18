/** Explicit bot commands run in ordinary modes and the dedicated server, through authoritative actions. */
import { afterEach, expect, test } from "bun:test";
import { Dedicated } from "../server/dedicated";
import { configOf } from "../server/config";
import { sessionConsole } from "./console-fixtures";
import { endSessions } from "./session-fixtures";
afterEach(endSessions);

test("bot_add and bot_remove work in a local team game without sandbox tools", () => {
  const c = sessionConsole({ mode: "tdm", bots: [0, 1] });
  const sim = c.game().authority;
  const bots = () => sim.state.soldiers.filter((s) => s.isBot);
  const before = bots().length;
  expect(c.run("bot_add raiders")).toEqual(["say Bot added to Raiders."]);
  expect(bots()).toHaveLength(before + 1);
  expect(c.run("bot_remove")).toEqual(["say 1 bot removed."]);
  expect(bots()).toHaveLength(before);
  expect(c.run("bot_remove all")).toEqual([`say ${before} bot${before === 1 ? "" : "s"} removed.`]);
  expect(bots()).toHaveLength(0);
  expect(sim.soldier(c.game().localId)?.isBot).toBe(false);
});

test("the dedicated console accepts the same add/remove spellings", () => {
  const server = new Dedicated(configOf({ bots: "1v1", idle: "run" }).config, { log: () => {} });
  const bots = () => server.match.sim.state.soldiers.filter((s) => s.isBot).length;
  expect(bots()).toBe(2);
  server.run("bot_add raiders");
  expect(bots()).toBe(3);
  server.run("bot_remove all");
  expect(bots()).toBe(0);
});
