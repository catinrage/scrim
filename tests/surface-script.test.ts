/**
 * Tests for Scrim Surface server scripting API:
 * - SyncTables (`tables.set / setFor / setTeam / get / delete / keys / clear`) + strict interest scoping.
 * - Server -> Client typed UI events (`ui.send / sendTeam / broadcast`) + ring buffer + interest scoping.
 * - Client -> Server typed UI events (`ui.on` via authenticated `!__ui`) + 4 KB payload cap + rate limiting.
 */
import { describe, expect, test } from "bun:test";
import { mapById } from "../src/maps";
import { loopback } from "../src/net/loopback";
import type { ClientMessage, ServerMessage } from "../src/net/protocol";
import { ScriptHost } from "../src/script/host/host";
import { parseUiCommandLine, relay, UI_CLIENT_PAYLOAD_MAX } from "../src/server/chat";
import { MatchServer } from "../src/server/match-server";
import { Seat, UI_EVENTS_BURST } from "../src/server/seat";
import { createKnowledge } from "../src/sim/interest/knowledge";
import { stateFor } from "../src/sim/interest/state-for";
import { playerView } from "../src/sim/perception/player";
import type { SimView } from "../src/sim/view";
import { extractSyncTables, extractUiEvents } from "../src/ui/surface/bridge";
import { hostedMatch, run, source } from "./script-host-fixtures";

function filteredView(sim: MatchServer["sim"], soldierId: number): SimView {
  const view = playerView(sim, soldierId);
  const client = stateFor(sim, view, createKnowledge(sim));
  return {
    state: client.state,
    map: sim.map,
    soldier: (id: number) => client.state.soldiers.find((x) => x.id === id),
  } as unknown as SimView;
}

describe("Surface SyncTables (tables.*) & interest-filter scoping", () => {
  test("set/setFor/setTeam/get/delete/keys/clear replicate strictly by scope (public, team, owner)", async () => {
    const code = `import { tables, players, store } from "scrim";
      const all = players.all();
      const t0 = players.ofTeam(0);
      const t1 = players.ofTeam(1);
      tables.set("hud", "banner", "Match Live");
      tables.set("hud", "shared", 1);
      tables.set("hud", "temp", "remove-me");
      store.set("pubGet", tables.get("hud", "banner") ?? null);
      store.set("pubKeysBefore", tables.keys("hud"));
      tables.delete("hud", "temp");
      store.set("pubKeysAfter", tables.keys("hud"));

      tables.setTeam(0, "hud", "shared", 10);
      tables.setTeam(0, "hud", "teamSecret", "alpha-code");
      tables.setTeam(1, "hud", "teamSecret", "bravo-code");
      store.set("teamGet", tables.getTeam(0, "hud", "teamSecret") ?? null);

      tables.setFor(t0[0], "hud", "shared", 100);
      tables.setFor(t0[0], "hud", "privateGold", 999);
      tables.setFor(t1[0], "hud", "privateGold", 42);
      store.set("ownGet", tables.getFor(t0[0], "hud", "privateGold") ?? null);

      tables.set("tempTable", "k1", true);
      tables.clear("tempTable");
      store.set("clearedKeys", tables.keys("tempTable"));
    `;

    const { sim, host } = await hostedMatch({ mode: "tdm", map: "dust-yard", bots: [2, 2], seed: 7 }, [source("nt-test", code)]);
    try {
      const bag = sim.state.scripts!.bags["nt-test"]!.data;
      expect(bag.pubGet).toBe("Match Live");
      expect(bag.pubKeysBefore).toEqual(["banner", "shared", "temp"]);
      expect(bag.pubKeysAfter).toEqual(["banner", "shared"]);
      expect(bag.teamGet).toBe("alpha-code");
      expect(bag.ownGet).toBe(999);
      expect(bag.clearedKeys).toEqual([]);

      const team0 = sim.state.soldiers.filter((s) => s.team === 0);
      const team1 = sim.state.soldiers.filter((s) => s.team === 1);
      const p0a = team0[0]!.id;
      const p0b = team0[1]!.id;
      const p1a = team1[0]!.id;

      // Filter state through the real interest filter for each player!
      const view0a = filteredView(sim, p0a);
      const view0b = filteredView(sim, p0b);
      const view1a = filteredView(sim, p1a);

      // Verify wire-level interest filtering: p0b NEVER receives p0a's owner table or Team 1's table.
      const raw0b = view0b.state.scripts!.bags["nt-test"]!;
      expect(raw0b.data["$st_t:1:hud"]).toBeUndefined();
      expect(raw0b.soldiers[String(p0a)]?.["$st_o:hud"]).toBeUndefined();

      const raw1a = view1a.state.scripts!.bags["nt-test"]!;
      expect(raw1a.data["$st_t:0:hud"]).toBeUndefined();
      expect(raw1a.soldiers[String(p0a)]?.["$st_o:hud"]).toBeUndefined();

      // Verify merged client SyncTables (`public < team < owner` precedence).
      expect(extractSyncTables(view0a, p0a).hud).toEqual({
        banner: "Match Live",
        shared: 100,
        teamSecret: "alpha-code",
        privateGold: 999,
      });
      expect(extractSyncTables(view0b, p0b).hud).toEqual({
        banner: "Match Live",
        shared: 10,
        teamSecret: "alpha-code",
      });
      expect(extractSyncTables(view1a, p1a).hud).toEqual({
        banner: "Match Live",
        shared: 1,
        teamSecret: "bravo-code",
        privateGold: 42,
      });
    } finally {
      host.close();
    }
  });
});

describe("Surface Typed UI Events (ui.send / sendTeam / broadcast / on)", () => {
  test("server -> client events respect owner, team, and broadcast scoping and deliver incrementally", async () => {
    const code = `import { ui, players } from "scrim";
      const t0 = players.ofTeam(0);
      const t1 = players.ofTeam(1);
      ui.broadcast("announcement", { text: "Round Start" });
      ui.sendTeam(0, "teamPing", { site: "A" });
      ui.sendTeam(1, "teamPing", { site: "B" });
      ui.send(t0[0], "secretDrop", { gold: 500 });
    `;
    const { sim, host } = await hostedMatch({ mode: "tdm", map: "dust-yard", bots: [2, 2], seed: 11 }, [source("ev-test", code)]);
    try {
      const p0a = sim.state.soldiers.filter((s) => s.team === 0)[0]!.id;
      const p0b = sim.state.soldiers.filter((s) => s.team === 0)[1]!.id;
      const p1a = sim.state.soldiers.filter((s) => s.team === 1)[0]!.id;

      const seen0a = new Map<string, number>();
      const ev0a = extractUiEvents(filteredView(sim, p0a), p0a, seen0a);
      expect(ev0a.map((e) => [e.event, e.payload])).toEqual([
        ["announcement", { text: "Round Start" }],
        ["teamPing", { site: "A" }],
        ["secretDrop", { gold: 500 }],
      ]);
      // Second extraction with same state yields zero duplicates.
      expect(extractUiEvents(filteredView(sim, p0a), p0a, seen0a)).toEqual([]);

      const ev0b = extractUiEvents(filteredView(sim, p0b), p0b, new Map());
      expect(ev0b.map((e) => [e.event, e.payload])).toEqual([
        ["announcement", { text: "Round Start" }],
        ["teamPing", { site: "A" }],
      ]);

      const ev1a = extractUiEvents(filteredView(sim, p1a), p1a, new Map());
      expect(ev1a.map((e) => [e.event, e.payload])).toEqual([
        ["announcement", { text: "Round Start" }],
        ["teamPing", { site: "B" }],
      ]);
    } finally {
      host.close();
    }
  });

  test("client -> server ui.on roundtrip over MatchServer !__ui enforces auth, JSON fidelity, 4 KB cap, and rate limit", async () => {
    const code = `import { ui, store } from "scrim";
      const log = [];
      ui.on("shop:buy", (who, payload) => {
        log.push({ by: who.id, name: who.name, payload });
        store.set("received", log);
      });
    `;
    const server = new MatchServer({ mode: "tdm", map: mapById("dust-yard"), bots: [1, 1], seed: 22 });
    const host = new ScriptHost([source("ui-in", code)]);
    await host.attachTo(server);
    try {
      const p0 = server.sim.state.soldiers[0]!;
      const link = loopback<ClientMessage, ServerMessage>();
      const seat = new Seat(1, link.server, { soldier: p0.id, name: p0.name });
      const chatSent: unknown[] = [];

      const sendRaw = (text: string, now = 1000) =>
        relay(seat, { t: "chat", text }, {
          seats: [seat],
          state: server.sim.state,
          now,
          send: (_to, line) => chatSent.push(line),
          sim: server.sim,
          hooks: server.hooks,
        });

      // Valid event with spaces inside JSON string arrives intact and NEVER echoes into chat!
      const relayed = sendRaw('!__ui shop:buy {"item":"ak47","note":"hello   world","qty":2}', 1000);
      expect(relayed).toBeNull();
      expect(chatSent).toEqual([]);
      run(server.sim, 1);

      const received = server.sim.state.scripts!.bags["ui-in"]!.data.received as { by: number; name: string; payload: unknown }[];
      expect(received).toEqual([
        { by: p0.id, name: p0.name, payload: { item: "ak47", note: "hello   world", qty: 2 } },
      ]);

      // Oversized payload (> 4 KB) is rejected!
      const huge = JSON.stringify({ pad: "x".repeat(UI_CLIENT_PAYLOAD_MAX + 32) });
      expect(parseUiCommandLine(`!__ui shop:buy ${huge}`)).toBeNull();
      sendRaw(`!__ui shop:buy ${huge}`, 1100);

      // Prototype pollution & malformed JSON are rejected!
      expect(parseUiCommandLine('!__ui shop:buy {"__proto__":{"pwn":true}}')).toBeNull();
      expect(parseUiCommandLine("!__ui shop:buy {not-json")).toBeNull();
      expect(parseUiCommandLine("!__ui bad/event {}")).toBeNull();

      // Per-player rate limit drops burst overflow silently (no chat spam).
      const floodSeat = new Seat(2, link.server, { soldier: p0.id, name: p0.name });
      let beforeCount = (server.sim.state.scripts!.bags["ui-in"]!.data.received as unknown[]).length;
      for (let i = 0; i < UI_EVENTS_BURST + 15; i++) {
        relay(floodSeat, { t: "chat", text: `!__ui shop:buy {"i":${i}}` }, {
          seats: [floodSeat],
          state: server.sim.state,
          now: 5000, // same instant -> bursts strictly capped at UI_EVENTS_BURST
          send: (_to, line) => chatSent.push(line),
          sim: server.sim,
          hooks: server.hooks,
        });
      }
      run(server.sim, 1);
      const afterCount = (server.sim.state.scripts!.bags["ui-in"]!.data.received as unknown[]).length;
      expect(afterCount - beforeCount).toBe(UI_EVENTS_BURST);
      expect(chatSent).toEqual([]);
    } finally {
      host.close();
    }
  });
});
