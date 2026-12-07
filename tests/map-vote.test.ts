/**
 * Zero-VPS Networking — End-of-match Map & Mode Vote tests (`src/server/map-vote.ts`,
 * `src/net/protocol.ts`, `src/net/wire/`, `server/dedicated.ts`, `src/client/net/vote-inbox.ts`,
 * `src/ui/results/map-vote.ts`).
 */
import { afterEach, describe, expect, test } from "bun:test";
import { configOf, parseArgs as serverArgs } from "../server/config";
import { MAPS, mapSuits } from "../src/maps";
import { VoteInbox } from "../src/client/net/vote-inbox";
import { PROTOCOL, SERVER_MESSAGE_CLASS, type VoteCastMessage, type VoteStartMessage, type VoteStateMessage } from "../src/net/protocol";
import { pack, unpack } from "../src/net/wire";
import { MAP_VOTE_SECONDS, MapVoteSession, pickVoteCandidates } from "../src/server/map-vote";
import { hashValue } from "../src/sim/hash";
import { mapVoteHtml, MapVoteView, voteHotkeyIndex } from "../src/ui/results/map-vote";
import { fakeEvent, installFakeDom, type FakeDom, type FakeElement } from "./fake-dom";
import { held, testDice } from "./holding-fixtures";

describe("Map vote protocol, binary wire framing, and client filter classification", () => {
  test("PROTOCOL is at least 17 and vote messages are classified for client filtering", () => {
    expect(PROTOCOL).toBeGreaterThanOrEqual(17);
    expect(SERVER_MESSAGE_CLASS.voteStart).toBe("public");
    expect(SERVER_MESSAGE_CLASS.voteState).toBe("owner");
  });

  test("voteStart, voteCast, and voteState pack/unpack losslessly with identical canonical hashes and reject malformed bytes", () => {
    const start: VoteStartMessage = {
      t: "voteStart",
      n: 42,
      id: 1,
      seconds: 15,
      candidates: [
        { id: 0, map: "crossfire", mapName: "Crossfire", mode: "tdm", modeName: "Team Deathmatch" },
        { id: 1, map: "dust-strike", mapName: "Dust Strike", mode: "strike", modeName: "Strike" },
        { id: 2, map: "dust-yard", mapName: "Dust Yard", mode: "tdm", modeName: "Team Deathmatch", replay: true },
      ],
    };
    const cast: VoteCastMessage = { t: "voteCast", id: 1, choice: 2 };
    const openState: VoteStateMessage = { t: "voteState", n: 43, id: 1, tallies: [1, 0, 2], left: 11, yours: 2, voters: 3 };
    const finalState: VoteStateMessage = { t: "voteState", n: 44, id: 1, tallies: [1, 0, 2], left: 0, yours: 2, voters: 3, winner: 2 };

    for (const msg of [start, cast, openState, finalState]) {
      const bytes = pack(msg);
      const back = unpack(bytes);
      expect(back.bad).toBeUndefined();
      expect(back.message).toEqual(msg);
      expect(hashValue(back.message)).toBe(hashValue(msg));
    }

    // Compact size: VoteCast fits in 3 bytes!
    expect(pack(cast).length).toBe(3);

    // Malformed / out-of-range bytes rejected cleanly (never throw).
    expect(unpack(new Uint8Array([9, 1, 99])).bad).toBeDefined(); // choice >= 4
    expect(unpack(new Uint8Array([10, 1, 1, 0, 10, 0, 1])).bad).toBeDefined(); // tallies len 0
    expect(unpack(new Uint8Array([10 | (1 << 4), 1, 1, 2, 0, 0, 0, 0, 1, 5])).bad).toBeDefined(); // winner >= len
  });
});

describe("Curated candidate selection & MapVoteSession state machine", () => {
  test("pickVoteCandidates curates 3-4 unique candidates excluding current map when possible plus Replay current", () => {
    const candidates = pickVoteCandidates("dust-yard", "tdm", { maps: MAPS, suits: mapSuits, random: testDice(7) });
    expect(candidates.length).toBeGreaterThanOrEqual(3);
    expect(candidates.length).toBeLessThanOrEqual(4);
    const replay = candidates.at(-1)!;
    expect(replay).toMatchObject({ map: "dust-yard", mode: "tdm", replay: true });

    const fresh = candidates.slice(0, -1);
    expect(fresh.every((c) => c.replay === undefined)).toBe(true);
    expect(fresh.every((c) => c.map !== "dust-yard")).toBe(true);
    // At least one alternate mode is offered for mode variety.
    expect(fresh.some((c) => c.mode !== "tdm")).toBe(true);
    // No duplicate (map, mode) pairs.
    const keys = candidates.map((c) => `${c.map}|${c.mode}`);
    expect(new Set(keys).size).toBe(candidates.length);
  });

  test("MapVoteSession handles voting, vote changes, early finish, and countdown expiry", () => {
    const candidates = pickVoteCandidates("dust-yard", "tdm", { maps: MAPS, suits: mapSuits, random: testDice(3) });
    const session = new MapVoteSession(1, candidates, MAP_VOTE_SECONDS);
    const eligible = new Set([1, 2]);

    expect(session.left).toBe(15);
    expect(session.cast(1, 1, 1, eligible)).toBe(true);
    expect(session.tallies()).toEqual(candidates.map((_, i) => (i === 1 ? 1 : 0)));
    // Duplicate same choice is a no-op; changing choice moves the ballot cleanly.
    expect(session.cast(1, 1, 1, eligible)).toBe(false);
    expect(session.cast(1, 1, 2, eligible)).toBe(true);
    expect(session.tallies()).toEqual(candidates.map((_, i) => (i === 2 ? 1 : 0)));
    // Wrong voteId, out-of-range choice, or ineligible seat refused.
    expect(session.cast(1, 99, 0, eligible)).toBe(false);
    expect(session.cast(1, 1, 9, eligible)).toBe(false);
    expect(session.cast(99, 1, 0, eligible)).toBe(false);

    // Owner-filtered state carries each voter's own `yours`.
    expect(session.stateMessageFor(1, 2).yours).toBe(2);
    expect(session.stateMessageFor(2, 2).yours).toBe(-1);

    // Second player votes -> all connected humans have voted -> early finish.
    expect(session.cast(2, 1, 2, eligible)).toBe(true);
    expect(session.allVoted(eligible)).toBe(true);
    const step = session.step(0.1, eligible);
    expect(step.finished).toBe(true);
    expect(step.winner?.id).toBe(2);
    expect(session.winnerIndex).toBe(2);
  });
});

describe("Dedicated server end-of-match map vote integration", () => {
  test("sv.map_vote defaults off in unit tests and can be toggled via config flags and console", () => {
    const def = configOf(undefined, serverArgs([]).values);
    expect(def.errors).toEqual([]);
    expect(def.config.mapVote).toBeNull();
    const on = configOf(undefined, serverArgs(["--map-vote"]).values);
    expect(on.config.mapVote).toBe(true);
    const off = configOf(undefined, serverArgs(["--no-map-vote"]).values);
    expect(off.config.mapVote).toBe(false);

    const h = held({ mode: "tdm", map: "dust-yard", bots: "1v1", maxPlayers: 2 });
    expect(h.dedicated.settings.mapVote).toBe(false);
    h.dedicated.run("sv.map_vote 1");
    expect(h.dedicated.settings.mapVote).toBe(true);
    h.dedicated.run("sv.map_vote 0");
    expect(h.dedicated.settings.mapVote).toBe(false);
  });

  test("match end opens 15s vote, updates live tallies per client, and finishes early with changelevel when all humans vote", () => {
    const h = held({ mode: "tdm", map: "dust-yard", bots: "1v1", maxPlayers: 4, limit: 1, mapVote: true });
    const ada = h.join("Ada", "10.0.0.1");
    const bo = h.join("Bo", "10.0.0.2");
    ada.ready(0);
    bo.ready(1);
    h.pass(0.2);

    // End the TDM match by hitting score limit.
    h.dedicated.match.sim.state.teams[0]!.score = 1;
    h.pass(0.1);

    expect(h.dedicated.vote?.active).toBe(true);
    expect(ada.driver.vote.open).toBe(true);
    expect(bo.driver.vote.open).toBe(true);
    expect(ada.driver.vote.current!.left).toBe(15);
    const targetCandidate = ada.driver.vote.current!.candidates[1]!;

    // Ada votes for candidate 1: both clients see live tally update, each with their own `yours`.
    expect(ada.driver.vote.cast(1)).toBe(true);
    expect(ada.driver.vote.current!.tallies[1]).toBe(1);
    expect(ada.driver.vote.current!.yours).toBe(1);
    expect(bo.driver.vote.current!.tallies[1]).toBe(1);
    expect(bo.driver.vote.current!.yours).toBe(-1);

    // Bo also votes for candidate 1 -> all connected humans have voted -> changelevel triggers immediately!
    expect(bo.driver.vote.cast(1)).toBe(true);
    expect(h.dedicated.vote).toBeNull();
    expect(h.dedicated.map).toBe(targetCandidate.map);
    expect(h.dedicated.mode).toBe(targetCandidate.mode);
    expect(h.log.some((l) => l.startsWith("changelevel:"))).toBe(true);
  });

  test("countdown expiry automatically triggers changelevel to the winning candidate (including Replay current)", () => {
    const h = held({ mode: "tdm", map: "dust-yard", bots: "1v1", maxPlayers: 4, limit: 1, mapVote: true }, { mapVoteSeconds: 5 });
    const ada = h.join("Ada", "10.0.0.1");
    const bo = h.join("Bo", "10.0.0.2");
    ada.ready(0);
    bo.ready(1);
    h.pass(0.2);

    h.dedicated.match.sim.state.teams[0]!.score = 1;
    h.pass(0.1);

    const vote = ada.driver.vote.current!;
    const replayIdx = vote.candidates.findIndex((c) => c.replay === true);
    expect(replayIdx).toBeGreaterThanOrEqual(2);

    // Only Ada votes (for Replay current); Bo does not vote -> waits for countdown expiry.
    ada.driver.vote.cast(replayIdx);
    h.pass(2);
    expect(h.dedicated.vote?.active).toBe(true);
    expect(ada.driver.vote.current!.left).toBeLessThanOrEqual(3);

    // Advance past remaining countdown -> Replay current wins and triggers changelevel.
    h.pass(3.5);
    expect(h.dedicated.vote).toBeNull();
    expect(h.dedicated.map).toBe("dust-yard");
    expect(h.dedicated.mode).toBe("tdm");
    expect(h.log.some((l) => l.includes("[replay]"))).toBe(true);
    expect(h.log.some((l) => l.startsWith("changelevel:"))).toBe(true);
  });
});

describe("Results screen MapVoteView UI & 1-4 hotkeys", () => {
  let dom: FakeDom | null = null;
  afterEach(() => {
    dom?.restore();
    dom = null;
  });

  test("renders candidates with live tallies, handles clicks and 1-4 hotkeys, and updates via VoteInbox", () => {
    const sent: VoteCastMessage[] = [];
    const inbox = new VoteInbox((m) => sent.push(m));
    inbox.take({
      t: "voteStart",
      n: 1,
      id: 3,
      seconds: 15,
      candidates: [
        { id: 0, map: "crossfire", mapName: "Crossfire", mode: "tdm", modeName: "Team Deathmatch" },
        { id: 1, map: "dust-strike", mapName: "Dust Strike", mode: "strike", modeName: "Strike" },
        { id: 2, map: "dust-yard", mapName: "Dust Yard", mode: "tdm", modeName: "Team Deathmatch", replay: true },
      ],
    });
    inbox.take({ t: "voteState", n: 2, id: 3, tallies: [1, 2, 0], left: 12, yours: 1, voters: 3 });

    const html = mapVoteHtml(inbox.current!);
    expect(html).toContain("Crossfire");
    expect(html).toContain("Dust Strike");
    expect(html).toContain("Replay current");
    expect(html).toContain("12 s · 3/3 voted");

    expect(voteHotkeyIndex({ key: "1" }, 3)).toBe(0);
    expect(voteHotkeyIndex({ key: "3" }, 3)).toBe(2);
    expect(voteHotkeyIndex({ key: "4" }, 3)).toBe(-1);
    expect(voteHotkeyIndex({ key: "1", ctrlKey: true }, 3)).toBe(-1);

    dom = installFakeDom();
    const mount = dom.document.createElement("div") as unknown as HTMLElement;
    const view = new MapVoteView(mount);
    view.render(inbox.current, (choice) => inbox.cast(choice));

    const buttons = (view.root as unknown as FakeElement).querySelectorAll("[data-vote]") as unknown as FakeElement[];
    expect(buttons).toHaveLength(3);
    buttons[2]!.dispatchEvent(fakeEvent("click", { target: buttons[2] }));
    expect(sent).toEqual([{ t: "voteCast", id: 3, choice: 2 }]);
    view.dispose();
  });
});
