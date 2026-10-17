/**
 * The sandbox's tools as commands (docs/plan/milestones/shell.md SH.5:
 * "whatever the sandbox panel can do, the console can do, through the same
 * actions — never by a second path"): an item given, the ammunition filled
 * up, a vehicle put down and all of them taken away, bots added and removed,
 * a body taken over, the yard started again in place — each the action the
 * panel's own control dispatches (sim/actions.ts; ui/give-picker.ts,
 * ui/vehicles-picker.ts, ui/roster.ts, ui/take-control.ts) — and the hour,
 * the moon, the weather and the clock's speed, which are settings and are set
 * as the panel sets them: through the page's settings (`set`).
 *
 * What an action did is said once the match has answered it (`c.ask`): at
 * once from a match stepped in the page, with its server's word from one
 * elsewhere — where several are asked in a row (`bots`), each once the one
 * before it is answered, as the state it reads then shows it.
 *
 * `god` is CS's: god mode for the player's own soldier alone (sim/soldier-tools.ts) — under a server's cheats a
 * guest's too, as every tool here is (server/policy.ts).
 *
 * The rest of the panel is variables already: every rule (`rules.god`,
 * `rules.infinite_ammo` …), the bots' wits (`bots.difficulty`, `bots.think`,
 * `bots.fire`), the wind (`env.wind`, `env.wind_from`).
 *
 * All of them are the match's operator's, need a match that is played, and
 * are no part of a mode without the sandbox's tools (docs/plan D22):
 * client/console/defs.ts refuses them there.
 */
import { addBot, botCount, isFull, MAX_BOTS_PER_TEAM, removeBot, type RosterHost } from "../../../ui/roster";
import { MAX_BOTS } from "../../../sim/recipe";
import { vehicleSpot } from "../../../ui/vehicles-picker";
import { ITEMS, VEHICLES } from "../../../sim/content";
import { rosterRow } from "../../../sim/interest/roster";
import { teamDef } from "../../../sim/teams/teams";
import { settingById } from "../../config";
import { define, type ConsoleContext, type DefinedCommand } from "../defs";
import type { ConsoleWorld } from "../env";
import { setVariable } from "../variables";
import { askAndSay } from "./shared";

const tool = { group: "sandbox", may: "operator", match: true } as const;

/** The player's own soldier's id in `match` — or, with none (it only watches), −1 after saying so. */
function me(c: ConsoleContext, match: ConsoleWorld): number {
  if (match.localId < 0) c.fail("You have no soldier in this match.");
  return match.localId;
}

/**
 * Bring team `team`'s bots to `want`, one action a bot (the panel's own: ui/roster.ts), each asked once the match has
 * answered the one before it. `done` hears how many the team has then; a match that refuses one ends it there.
 */
function setBots(c: ConsoleContext, match: ConsoleWorld, team: number, want: number, done: (now: number) => void): void {
  const home = match.homeId ?? match.localId;
  // (The match as the roster asks it: its state as it stands at each step, and the console's own way to ask.)
  const host: RosterHost = {
    get state() {
      return match.sim.state;
    },
    dispatch: (action) => match.dispatch(action),
    request: (action, answer) => c.ask(action, answer),
  };
  const count = (): number => botCount(host, team, home);
  // (No more asks than bots to add or remove: an answer that changes nothing ends it.)
  let left = Math.abs(want - count());
  const step = (): void => {
    const n = count();
    if (n === want || left-- <= 0 || (n < want && (n >= MAX_BOTS_PER_TEAM || isFull(host)))) return done(n);
    if (n < want) addBot(host, team, home, (id) => (id < 0 ? done(count()) : step()));
    else removeBot(host, team, home, step);
  };
  step();
}

export const SANDBOX_COMMANDS: readonly DefinedCommand[] = [
  define({ ...tool, id: "give", args: [{ name: "item", type: "item" }], help: "A fresh item into your hands." }, (c, [item]) => {
    const match = c.match();
    const id = match ? me(c, match) : -1;
    if (id < 0) return;
    const name = ITEMS.find(String(item))?.name ?? String(item);
    askAndSay(c, { type: "give", id, item: String(item) }, (ok) => ok, `${name} given.`, `${name} was not given: you are down.`);
  }),
  define({ ...tool, id: "refill", args: [], help: "Your magazines, reserves and belts full again." }, (c) => {
    const match = c.match();
    const id = match ? me(c, match) : -1;
    if (id < 0) return;
    askAndSay(c, { type: "refill", id }, (ok) => ok, "Ammunition refilled.", "Nothing was refilled: you are down.");
  }),
  // (CS's `god` under sv_cheats: your own soldier's, and nobody else's — the match's own is rules.god, its operator's.)
  define({ ...tool, id: "god", args: [], help: "God mode for you alone: nothing hurts you (again: off). rules.god is everyone's." }, (c) => {
    const match = c.match();
    const id = match ? me(c, match) : -1;
    if (id < 0) return;
    c.ask({ type: "god", id }, (now) => {
      if (now === undefined) c.say("God mode asked: it is taken with the match's next tick.");
      else if (now === "refused") c.fail("God mode is for a player's own soldier: you have none here.");
      else c.say(`God mode ${now}`);
    });
  }),
  define({ ...tool, id: "spawn", args: [{ name: "vehicle", type: "vehicle" }], help: "A vehicle put down ahead of you." }, (c, [vehicle]) => {
    const match = c.match();
    const id = match ? me(c, match) : -1;
    if (!match || id < 0) return;
    const def = String(vehicle);
    const name = VEHICLES.find(def)?.name ?? def;
    const at = vehicleSpot(match.sim, id, def);
    if (!at) return c.fail(`There is no room near you for a ${name}.`);
    askAndSay(c, { type: "spawnVehicle", def, x: at.x, y: at.y, angle: at.angle, roomy: true }, (entity) => entity >= 0, `${name} put down ahead of you.`, `There is no room there for a ${name}.`);
  }),
  define({ ...tool, id: "despawn", args: [], help: "Every vehicle and wreck off the map." }, (c) => {
    c.ask({ type: "removeVehicles" }, (n) => c.say(n === undefined ? "Asked: it is taken with the match's next tick." : n === 0 ? "There was no vehicle to remove." : `${n} vehicle${n === 1 ? "" : "s"} removed.`));
  }),
  define(
    {
      ...tool,
      id: "bots",
      args: [
        { name: "team", type: "side", optional: true },
        { name: "count", type: "number", optional: true, min: 0, max: MAX_BOTS_PER_TEAM },
      ],
      help: "The bots of each team: bots 2v3 sets them all, bots <team> <count> one team's; alone it counts them.",
    },
    (c, [side, count], def) => {
      const match = c.match();
      if (!match) return;
      const st = match.sim.state;
      const home = match.homeId ?? match.localId;
      const bots = (n: number): string => `${n} bot${n === 1 ? "" : "s"}`;
      const print = (): void => st.teams.forEach((_, t) => c.row(teamDef(match.sim.state, t).name, bots(botCount(match.sim, t, home))));
      if (side === undefined) return print();
      if (typeof side === "string") {
        // A count a team, as the page's address writes it: 2v3.
        const wants = side.split("v").map(Number);
        if (wants.length !== st.teams.length) return c.fail(`${st.teams.length} team${st.teams.length === 1 ? " is" : "s are"} in play: bots takes a count for each (${st.teams.map(() => "n").join("v")}).`);
        if (wants.some((n) => n > MAX_BOTS_PER_TEAM)) return c.fail(`A team takes ${MAX_BOTS_PER_TEAM} bots at most.`);
        if (wants.reduce((a, n) => a + n, 0) > MAX_BOTS) return c.fail(`A match takes ${MAX_BOTS} bots at most.`);
        if (count !== undefined) return c.fail(`${def.id} ${side} sets every team's: it takes no count after it.`);
        // One team after the other; the count once the last is answered.
        const team = (t: number): void => (t < wants.length ? setBots(c, match, t, wants[t]!, () => team(t + 1)) : print());
        return team(0);
      }
      const team = Number(side);
      if (count === undefined) return c.row(teamDef(st, team).name, bots(botCount(match.sim, team, home)));
      setBots(c, match, team, Number(count), (now) => {
        c.row(teamDef(match.sim.state, team).name, bots(now));
        if (now !== Number(count)) c.warn(`${def.id}: the match took ${now}, not ${count}.`);
      });
    },
  ),
  define({ ...tool, id: "control", args: [{ name: "soldier", type: "soldier" }], help: "Play as another soldier of the match; control home goes back to your own." }, (c, [soldier]) => {
    const match = c.match();
    if (!match) return;
    const id = Number(soldier);
    const name = rosterRow(match.sim.state, id)?.name ?? `soldier ${id}`;
    if (id === match.localId) return c.say(`You are ${name} already.`);
    // (The panel's own action — client/game.ts `takeControl` —; the game follows the match's `control` event.)
    askAndSay(c, { type: "takeControl", from: match.localId, to: id }, (ok) => ok, `You are ${name} now.`, `${name} cannot be taken: it is down, or gone.`);
  }),
  define({ ...tool, id: "reset", args: [], help: "The yard again from its first tick, in place: same roster, rules and weather." }, (c) => {
    c.match()?.restart();
    c.say("The yard starts again.");
  }),
  define({ ...tool, id: "time", does: "set", setting: "env.hour", args: [{ name: "hour", type: "value", optional: true }], help: "The hour of the day: 21.5, 21:30, noon, golden, night." }),
  define({ ...tool, id: "moonlight", does: "set", setting: "env.moonlight", args: [{ name: "share", type: "value", optional: true }], help: "The moon's light at night: 0 to 1, or 0% to 100%." }),
  define({ ...tool, id: "slowmo", does: "set", setting: "sandbox.slow_motion", args: [{ name: "speed", type: "value", optional: true }], help: "The match's clock: full, half or quarter speed." }),
  define(
    {
      ...tool,
      id: "weather",
      args: [
        { name: "kind", type: "weather", optional: true },
        { name: "amount", type: "text", optional: true },
      ],
      help: "The sky's preset, with its own wind — and how much of it: weather rain 80%.",
    },
    (c, [kind, amount]) => {
      const weather = settingById("env.weather");
      const share = settingById("env.weather_intensity");
      if (!weather || !share) return c.fail("The weather's settings are not there.");
      if (kind === undefined) {
        c.row(weather.id, String(c.env.settings.get(weather.id)));
        return c.row(share.id, `${Math.round(Number(c.env.settings.get(share.id)) * 100)} %`);
      }
      setVariable(c, weather, String(kind));
      if (amount !== undefined) setVariable(c, share, String(amount));
    },
  ),
];
