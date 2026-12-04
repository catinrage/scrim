/**
 * The server enforces what only a client's screens offered (docs/plan M8b piece 4; D22; server/policy.ts): one test a
 * refusal — the mode's tools in competitive Strike, from anyone, the operator too; a rule the mode does not offer; a
 * knob alike; what only a server says; a debug operation but from a page's own harness; a guest's asks past their
 * budget — each refused with nothing done, while what is allowed still is.
 */
import { describe, expect, test } from "bun:test";
import { mapForMode } from "../src/maps";
import { loopback } from "../src/net/loopback";
import type { ActionAnswer, ClientMessage, ServerMessage, StateMessage } from "../src/net/protocol";
import { MatchServer } from "../src/server/match-server";
import { knobMay, mayAct, MODE_TOOLS, ruleFieldMay, SERVER_ACTIONS, type Asker, type MatchOf } from "../src/server/policy";
import { GUEST_ASKS_BURST } from "../src/server/seat";
import type { SimAction } from "../src/sim/actions";
import type { MatchRecipe } from "../src/sim/recipe";
import { DEFAULT_RULES } from "../src/sim/state";

const STRIKE: MatchRecipe = { mode: "strike", map: mapForMode("strike"), bots: [1, 1], seed: 3, options: { players: [{ name: "P", team: 0 }] } };
const SANDBOX: MatchRecipe = { mode: "sandbox", map: mapForMode("sandbox"), bots: [1, 1], seed: 3, options: { players: [{ name: "P", team: 0 }], rules: { botsAi: false } } };

const match = (mode: string, tools = true): MatchOf => ({ mode: { id: mode, state: null }, rules: { ...DEFAULT_RULES, tools } }) as unknown as MatchOf;
const OPERATOR: Asker = { operator: true, soldier: 0 };
const GUEST: Asker = { operator: false, soldier: 0 };
const PLAIN = { playing: false } as const;

/** Each tool, as an operator would ask for it of its own soldier. */
const TOOLS: Record<string, SimAction> = {
  give: { type: "give", id: 0, item: "scattergun" },
  refill: { type: "refill", id: 0 },
  teleport: { type: "teleport", id: 0, x: 5, y: 5 },
  spawnVehicle: { type: "spawnVehicle", def: "pickup", x: 5, y: 5, angle: 0 },
  removeVehicles: { type: "removeVehicles" },
  setTimeOfDay: { type: "setTimeOfDay", hour: 3 },
  setWeatherTarget: { type: "setWeatherTarget", target: { rain: 1 } as never },
  settleWeather: { type: "settleWeather" },
  addSoldier: { type: "addSoldier", init: { name: "X", team: 0, isBot: true } },
  removeSoldier: { type: "removeSoldier", id: 1 },
  takeControl: { type: "takeControl", from: 0, to: 1 },
  god: { type: "god", id: 0 },
};

/** A client of `server` that keeps what it is sent, and asks for actions. */
function client(server: MatchServer, seat: { soldier: number; operator: boolean }) {
  const link = loopback<ClientMessage, ServerMessage>();
  const got: ServerMessage[] = [];
  link.client.receive((m) => void got.push(m));
  server.connect(link.server, seat);
  let seq = 0;
  const states = (): StateMessage[] => got.filter((m): m is StateMessage => m.t === "state");
  return {
    states,
    answers: (): ActionAnswer[] => states().flatMap((m) => m.answers ?? []),
    act(action: SimAction): number {
      link.client.send({ t: "act", tick: server.steps, seq: ++seq, action });
      return seq;
    },
    watch: (follow: number) => link.client.send({ t: "watch", follow, free: false } as ClientMessage),
  };
}

describe("the mode's tools (D22)", () => {
  test("every tool is refused in competitive Strike from the operator, and taken in the sandbox", () => {
    expect(Object.keys(TOOLS).sort()).toEqual([...MODE_TOOLS].sort());
    for (const action of Object.values(TOOLS)) {
      expect(mayAct(OPERATOR, action, match("strike"), PLAIN)).toBe(false);
      expect(mayAct(OPERATOR, action, match("sandbox"), PLAIN)).toBe(true);
      // (Strike's practice form has them.)
      expect(mayAct(OPERATOR, action, match("strike-practice"), PLAIN)).toBe(true);
    }
  });

  test("a guest under the server's cheats is refused them in competitive Strike, and where a host turned the tools off", () => {
    expect(mayAct(GUEST, TOOLS.refill!, match("strike"), { playing: false, cheats: true })).toBe(false);
    expect(mayAct(GUEST, TOOLS.refill!, match("sandbox", false), { playing: false, cheats: true })).toBe(false);
    expect(mayAct(GUEST, TOOLS.refill!, match("sandbox"), { playing: false, cheats: true })).toBe(true);
  });

  test("over a link: the operator's teleport in Strike is answered refused and moves nobody", () => {
    const server = new MatchServer(STRIKE);
    const me = server.players[0]!;
    const op = client(server, { soldier: me, operator: true });
    const before = server.sim.stateHash();
    const seq = op.act({ type: "teleport", id: me, x: 3, y: 3 });
    expect(op.answers().find((a) => a.seq === seq)).toEqual({ seq, result: false });
    expect(server.sim.stateHash()).toBe(before);
    expect(server.sim.actionLog.some((l) => l.action.type === "teleport")).toBe(false);
  });

  test("the page's own harness (a dev or check build) may use them anywhere", () => {
    expect(mayAct(OPERATOR, TOOLS.teleport!, match("strike"), { playing: false, harness: true })).toBe(true);
    // (A guest is never the harness.)
    expect(mayAct(GUEST, TOOLS.teleport!, match("strike"), { playing: false, harness: true })).toBe(false);
  });
});

describe("the rules", () => {
  test("a rule competitive Strike does not offer is refused from the operator: no infinite ammunition, no fog of war off, no free camera", () => {
    for (const key of ["infiniteAmmo", "armour", "fogOfWar", "spectate", "freeCamera"]) {
      expect(ruleFieldMay(key, match("strike"))).toBe(false);
      expect(mayAct(OPERATOR, { type: "setRules", rules: { [key]: true } }, match("strike"), PLAIN)).toBe(false);
      expect(ruleFieldMay(key, match("sandbox"))).toBe(true);
    }
  });

  test("a switch no match rule stands for is a sandbox tool: refused in Strike, taken in the sandbox", () => {
    expect(mayAct(OPERATOR, { type: "setRules", rules: { godMode: true } }, match("strike"), PLAIN)).toBe(false);
    expect(mayAct(OPERATOR, { type: "setRules", rules: { godMode: true } }, match("sandbox"), PLAIN)).toBe(true);
    // (One key the mode does not offer refuses the whole change.)
    expect(mayAct(OPERATOR, { type: "setRules", rules: { friendlyFire: true, infiniteAmmo: true } }, match("strike"), PLAIN)).toBe(false);
  });

  test("an offered rule is the operator's alone", () => {
    expect(mayAct(OPERATOR, { type: "setRules", rules: { friendlyFire: true } }, match("strike"), PLAIN)).toBe(true);
    expect(mayAct(GUEST, { type: "setRules", rules: { friendlyFire: true } }, match("strike"), PLAIN)).toBe(false);
    expect(mayAct(GUEST, { type: "setRules", rules: { friendlyFire: true } }, match("sandbox"), { playing: false, cheats: true })).toBe(false);
  });

  test("the mode's knobs: one an offered rule stands for is the operator's, any other a tool", () => {
    expect(knobMay("scoreLimit", match("strike"))).toBe(true);
    expect(knobMay("noSuchKnob", match("strike"))).toBe(false);
    expect(mayAct(OPERATOR, { type: "setModeOptions", options: { scoreLimit: 9 } }, match("strike"), PLAIN)).toBe(true);
    expect(mayAct(OPERATOR, { type: "setModeOptions", options: { noSuchKnob: 1 } }, match("strike"), PLAIN)).toBe(false);
    expect(mayAct(GUEST, { type: "setModeOptions", options: { scoreLimit: 9 } }, match("strike"), PLAIN)).toBe(false);
  });

  test("over a link: the operator's infinite ammunition in Strike is refused, and the rules are as they were", () => {
    const server = new MatchServer(STRIKE);
    const op = client(server, { soldier: server.players[0]!, operator: true });
    const seq = op.act({ type: "setRules", rules: { infiniteAmmo: true } });
    expect(op.answers().find((a) => a.seq === seq)).toEqual({ seq, result: false });
    expect(server.sim.rules.infiniteAmmo).toBe(false);
  });
});

describe("what nobody may ask", () => {
  test("what only the match's server says — away, back, gone, watching, another side — is refused from the operator too", () => {
    const of: Record<string, SimAction> = {
      away: { type: "away", id: 0 },
      back: { type: "back", id: 0 },
      quit: { type: "quit", id: 0 },
      watch: { type: "watch", id: -5, name: "W", team: -1 },
      unwatch: { type: "unwatch", id: -5 },
      leaveSide: { type: "leaveSide", id: 0 },
      script: { type: "script", op: "detach", id: "demo" },
    };
    expect(Object.keys(of).sort()).toEqual([...SERVER_ACTIONS].sort());
    for (const action of Object.values(of)) expect(mayAct(OPERATOR, action, match("sandbox"), PLAIN)).toBe(false);
  });

  test("a debug operation is refused from anyone but the page's own harness", () => {
    const poke: SimAction = { type: "debug", op: "areas.blast", args: [5, 5, null, 0] };
    expect(mayAct(OPERATOR, poke, match("sandbox"), PLAIN)).toBe(false);
    expect(mayAct(OPERATOR, poke, match("sandbox"), { playing: false, harness: true })).toBe(true);
  });

  test("nothing while a replay is played, the harness's neither", () => {
    expect(mayAct(OPERATOR, { type: "reset" }, match("sandbox"), { playing: true, harness: true })).toBe(false);
  });
});

describe("a guest's asks", () => {
  test("past its budget a guest's actions are refused unseen: nothing is done, and no state is sent for them", () => {
    const server = new MatchServer(SANDBOX);
    const me = server.players[0]!;
    const guest = client(server, { soldier: me, operator: false });
    const sent = guest.states().length;
    for (let i = 0; i < GUEST_ASKS_BURST * 3; i++) guest.act({ type: "setSkin", id: me, skin: i % 2 });
    // Its budget's worth were taken, each with its state; the rest wait for the next state, refused.
    expect(guest.states().length - sent).toBe(GUEST_ASKS_BURST);
    server.step();
    const answers = guest.answers();
    expect(answers).toHaveLength(GUEST_ASKS_BURST * 3);
    expect(answers.filter((a) => a.result === true)).toHaveLength(GUEST_ASKS_BURST);
  });

  test("a guest asks of its own soldier only, and a refusal is answered at once", () => {
    const server = new MatchServer(SANDBOX);
    const me = server.players[0]!;
    const other = server.sim.state.soldiers.find((s) => s.id !== me)!.id;
    const guest = client(server, { soldier: me, operator: false });
    const seq = guest.act({ type: "setSkin", id: other, skin: 1 });
    expect(guest.answers().find((a) => a.seq === seq)).toEqual({ seq, result: false });
  });

  test("a guest's changes of how it watches are budgeted with its actions: past it, none is sent a state", () => {
    const server = new MatchServer(SANDBOX);
    const guest = client(server, { soldier: -1, operator: false });
    const sent = guest.states().length;
    for (let i = 0; i < GUEST_ASKS_BURST * 3; i++) guest.watch(i % 2);
    expect(guest.states().length - sent).toBeLessThanOrEqual(GUEST_ASKS_BURST);
  });
});
