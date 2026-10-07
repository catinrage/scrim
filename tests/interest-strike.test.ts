/**
 * Who sees what of a match of Strike (docs/plan principle 6; sim/field-groups.ts, sim/strike/secrets.ts): nobody
 * learns another's money — not a team mate's, not an enemy's in plain sight — but its own side's total; what it
 * bought is its own; a helmet is its side's, as armour is; what a soldier is paid is told to it alone, the round's
 * news to everyone. And over a server: a guest buys for its own soldier, by an action the server judges, and for
 * nobody else.
 */
import { describe, expect, test } from "bun:test";
import { shares } from "../src/client/listen";
import { ReplicaDriver } from "../src/client/replica-driver";
import { loopback } from "../src/net/loopback";
import type { ClientMessage, ServerMessage } from "../src/net/protocol";
import { MatchServer } from "../src/server/match-server";
import type { SeatView } from "../src/server/seat";
import { Seating } from "../src/server/seating";
import { BUTTON, idleCommand } from "../src/sim/command";
import { GROUPS, projectSoldier, SOLDIER_GROUPS } from "../src/sim/field-groups";
import { interestFilter } from "../src/sim/interest";
import type { CommandSet } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { buy } from "../src/sim/strike/buy";
import { strikeFor } from "../src/sim/strike/secrets";
import { strikeOf } from "../src/sim/strike/state";
import { STRIKE_MODE, type StrikeState } from "../src/sim/strike/types";
import { modeById } from "../src/sim/teams/modes";
import { TICK_DT } from "../src/sim/types";
import { got, inFrame, serve } from "./interest-fixtures";
import { NetWorld } from "./lag-fixtures";
import { addAt } from "./sim-fixtures";
import { goLive, kill, QUICK, strike, STRIKE_YARD, strikeSim } from "./strike-fixtures";

/** Me and a mate in the attackers' zone, a foe a few metres off in plain sight, another in the defenders' zone; a spectator beside the two players served. */
function scene() {
  const sim = strikeSim(QUICK);
  const me = addAt(sim, 3.5, 3.5, { team: 0, name: "me" });
  const mate = addAt(sim, 3.5, 5.5, { team: 0, name: "mate" });
  const foe = addAt(sim, 7.5, 3.5, { team: 1, name: "foe", aim: Math.PI });
  const far = addAt(sim, 30.5, 3.5, { team: 1, name: "far", aim: Math.PI });
  me.money = 5000;
  mate.money = 3000;
  foe.money = 7000;
  far.money = 900;
  const served = serve(sim, [me.id, foe.id, -1]);
  return { sim, served, me, mate, foe, far };
}

const funds = (state: { mode: { state: unknown } }): number[] => (state.mode.state as StrikeState).funds;

describe("money is its owner's", () => {
  test("the fields' groups: money and what was bought the owner's, the helmet its side's", () => {
    expect([SOLDIER_GROUPS.money, SOLDIER_GROUPS.bought, SOLDIER_GROUPS.helmet, SOLDIER_GROUPS.armour]).toEqual(["owner", "owner", "team", "team"]);
    const s = { money: 4200, bought: [{ buy: "ak47", price: 2700, uid: 9, armour: 0, helmet: false }], helmet: true, armour: 100, items: [], hand: -1 } as unknown as Soldier;
    const seen = projectSoldier(s, GROUPS.public | GROUPS.presence);
    expect(["money" in seen, "bought" in seen, "helmet" in seen]).toEqual([false, false, false]);
    const sided = projectSoldier(s, GROUPS.public | GROUPS.presence | GROUPS.team);
    expect([sided.helmet, "money" in sided]).toEqual([true, false]);
  });

  test("a player's state holds its own money and purchases; a mate's and an enemy's are at rest — in plain sight too", () => {
    const { sim, served, me, mate, foe } = scene();
    buy(sim, strike(sim), me, "kevlar-helmet");
    buy(sim, strike(sim), mate, "kevlar-helmet");
    buy(sim, strike(sim), mate, "galil");
    // (The foe stands outside its own buy zone: its armour is put on by hand.)
    foe.armour = 100;
    foe.helmet = true;
    served.step();
    const f = served.frame(me.id);
    const own = inFrame(f, me.id)!;
    expect([own.money, own.bought, own.helmet, own.armour]).toEqual([4000, me.bought, true, 100]);
    // A mate: where it is, its armour and helmet (its side's) and the rifle it now carries — not what it holds or bought.
    const friend = inFrame(f, mate.id)!;
    expect([friend.x, friend.armour, friend.helmet, friend.items.map((i) => i.def)]).toEqual([mate.x, 100, true, ["galil", "glock-18", "knife", "flashlight"]]);
    expect([friend.money, friend.bought, mate.money]).toEqual([0, [], 200]);
    // An enemy in plain sight: its body, and nothing of its purse, its purchases or its armour.
    const enemy = inFrame(f, foe.id)!;
    expect([enemy.x, enemy.money, enemy.bought, enemy.armour, enemy.helmet, foe.money]).toEqual([foe.x, 0, [], 0, false, 7000]);
    // The other way round, the same.
    const g = served.frame(foe.id);
    expect([inFrame(g, foe.id)!.money, inFrame(g, foe.id)!.helmet, inFrame(g, me.id)!.money, inFrame(g, me.id)!.helmet]).toEqual([7000, true, 0, false]);
    // Nobody else's purse is anywhere in what the player is sent: the only money in it is its own.
    const purses = [...JSON.stringify(f.state).matchAll(/"money":(\d+)/g)].map((m) => Number(m[1])).filter((n) => n !== 0);
    expect(purses).toEqual([me.money]);
  });

  test("its side's total is its side's: each side is told its own, a spectator both", () => {
    const { served, me, foe } = scene();
    served.step();
    expect(funds(served.sim.state)).toEqual([8000, 7900]);
    expect(funds(served.frame(me.id).state)).toEqual([8000, 0]);
    expect(funds(served.frame(foe.id).state)).toEqual([0, 7900]);
    expect(funds(served.frame(-1).state)).toEqual([8000, 7900]);
    // The mode's own cut: a side sees its own, nobody's player nothing, whoever sees all everything.
    const st = strikeOf(served.sim.state)!;
    const project = modeById(STRIKE_MODE).project!;
    expect((project(st, { team: 1, all: false }, served.sim.state) as StrikeState).funds).toEqual([0, 7900]);
    expect((project(st, { team: -1, all: false }, served.sim.state) as StrikeState).funds).toEqual([0, 0]);
    expect(strikeFor(st, { team: 0, all: true }, served.sim.state)).toBe(st);
    // The rest of the round is everyone's: the same in each.
    const { funds: _mine, ...mine } = served.frame(me.id).state.mode.state as StrikeState;
    const { funds: _theirs, ...theirs } = served.frame(foe.id).state.mode.state as StrikeState;
    expect(mine).toEqual(theirs);
  });

  test("what it is paid, and what it pays, is told to it alone; the round's news to everyone", () => {
    const { sim, served, me, foe, far } = scene();
    goLive(sim);
    served.step();
    buy(sim, strike(sim), far, "kevlar");
    kill(sim, foe, me, "mp9");
    served.step();
    expect(got(served.frame(me.id), "money")).toEqual([expect.objectContaining({ soldierId: me.id, amount: 600, why: "kill", item: "mp9", money: 5600 })]);
    expect(got(served.frame(foe.id), "money")).toEqual([]);
    expect(got(served.frame(-1), "money").map((e) => e.soldierId)).toEqual([far.id, me.id]);
    kill(sim, far, me);
    served.step();
    for (const id of [me.id, foe.id, -1]) expect(got(served.frame(id), "strike")).toEqual([expect.objectContaining({ what: "won", team: 0, note: "eliminated" })]);
    // The round's pay: each hears its own.
    expect(got(served.frame(me.id), "money").map((e) => [e.soldierId, e.why])).toEqual([
      [me.id, "kill"],
      [me.id, "won"],
    ]);
    expect(got(served.frame(foe.id), "money").map((e) => [e.soldierId, e.why])).toEqual([[foe.id, "lost"]]);
  });
});

describe("over a server", () => {
  /** A dedicated server's match of Strike, its filter and its seats, and a guest who joins it. */
  function hosted() {
    const filter = interestFilter<SeatView>();
    const seating = new Seating();
    const server = new MatchServer(
      { mode: STRIKE_MODE, map: STRIKE_YARD, bots: [2, 2], seed: 4, options: { players: [], rules: { botsAi: false }, modeOptions: QUICK } },
      {
        filter,
        seated: (seat, sim) => seating.join(sim, seat.id, seat.name ?? "")?.soldier ?? -1,
        left: (seat, sim) => {
          filter.left(seat);
          if (!server.ended) seating.leave(sim, seat.id, seat.soldier);
        },
      },
    );
    const link = loopback<ClientMessage, ServerMessage>({ copy: "json" });
    const driver = new ReplicaDriver(link.client, { map: () => server.sim.map.data });
    server.connect(link.server, { soldier: -1, operator: false, waiting: true, name: "Ada" });
    driver.enter();
    return { server, sim: server.sim, driver };
  }

  test("a guest buys for its own soldier — the server judges it, its replica shows it — and for nobody else", () => {
    const h = hosted();
    const me = h.driver.you;
    const body = h.sim.soldier(me)!;
    expect([body.isBot, body.money, body.team]).toEqual([false, 800, 0]);
    const other = h.sim.state.soldiers.find((s) => s.team === 0 && s.id !== me)!;
    const answers: unknown[] = [];
    const ask = (action: Parameters<ReplicaDriver["request"]>[0]): void => h.driver.request(action, (result, error) => void answers.push(error ?? result));
    ask({ type: "buy", id: me, item: "kevlar" });
    ask({ type: "buy", id: me, item: "ak47" });
    ask({ type: "buy", id: other.id, item: "kevlar" });
    ask({ type: "refund", id: other.id, item: "kevlar" });
    ask({ type: "give", id: me, item: "ak47" });
    h.server.advance(TICK_DT);
    expect(answers).toEqual(["", "money", "refused", "refused", false]);
    expect([body.money, body.armour, other.money, other.armour]).toEqual([150, 100, 800, 0]);
    // Its replica: its own money and armour; its mate's money never.
    const mine = h.driver.sim.soldier(me)!;
    const mate = h.driver.sim.soldier(other.id)!;
    expect([mine.money, mine.armour, mine.bought.map((p) => p.buy), mate.money]).toEqual([150, 100, ["kevlar"], 0]);
    expect((h.driver.sim.state.mode.state as StrikeState).funds).toEqual([150 + 800, 0]);
    // It gives the kevlar back.
    ask({ type: "refund", id: me, item: "kevlar" });
    h.server.advance(TICK_DT);
    expect([answers.at(-1), body.money, h.driver.sim.soldier(me)!.money, h.driver.sim.soldier(me)!.armour]).toEqual(["", 800, 800, 0]);
  });

  test("the freeze holds a player's predicted soldier too, and lets it go on the tick the server does: no step is predicted wrong", () => {
    // A player on a link of 100 ms who leans on its move key from the first tick, through a two-second freeze and on.
    const world = new NetWorld(
      { mode: STRIKE_MODE, map: STRIKE_YARD, bots: [0, 1], seed: 4, options: { players: [{ name: "Ada", team: 0 }], rules: { botsAi: false }, modeOptions: { ...QUICK, freezeTime: 2 } } },
      shares(true),
    );
    const sim = world.server.sim;
    const truth = new Map<number, number>();
    let me = -1;
    const step = sim.step.bind(sim);
    sim.step = (commands: CommandSet, actions) => {
      const tick = world.server.steps + 1;
      step(commands, actions);
      truth.set(tick, sim.soldier(me)!.x);
    };
    const client = world.join({ lag: { ping: 100 }, play: () => ({ ...idleCommand(), moveX: 1, buttons: BUTTON.Fire }) });
    me = client.you;
    const at = sim.soldier(me)!.x;
    const prediction = client.driver.timing!.prediction!;
    const predicted = new Map<number, number>();
    world.run(3500, () => {
      if (prediction.body) predicted.set(prediction.tick, prediction.body.x);
    });
    // The server held it for the freeze's 128 ticks, then it ran; nothing was fired in the freeze.
    expect([truth.get(128), truth.get(129)! > at, sim.soldier(me)!.x > at + 3]).toEqual([at, true, true]);
    let n = 0;
    let wrong = 0;
    for (const [tick, x] of predicted) {
      const t = truth.get(tick);
      if (t === undefined) continue;
      n++;
      if (x !== t) wrong++;
    }
    expect(n).toBeGreaterThan(150);
    expect(wrong).toBe(0);
    // In the freeze the predicted body stood where the server's did.
    expect([...predicted].filter(([tick]) => tick <= 128).every(([, x]) => x === at)).toBe(true);
    world.close();
  });
});
