/**
 * Shardfall's demo (its own mode, "shardfall-demo": Dota's demo hero): a practice ground run from a panel (the client's
 * ui/shardfall/demo.ts), each button a `!demo` command. Any hero at any time; allies and enemies called in by hero,
 * at the point you aim, and sent away again; switches for no cooldowns, money without end, a body that takes no harm,
 * idle bots; the abilities refreshed, health topped up, the fallen back, the shard down on call. The round never ends
 * (game.ts holds it) and the fallen are back in three seconds.
 */
import { after, command, dice, player, players, rules, store, timer, type Player } from "scrim";
import { heroActor, heroById, HEROES } from "./catalogue";
import { rearm } from "./kit";
import { dropShard } from "./rounds";
import { demo, demoFlags, fx, kitOf, live, mates, reach, roster, saveKit, sfx, type DemoFlags } from "./state";

/** The bots the demo called in (the only ones it may send away). */
const called = (): number[] => (store.get("demoBots") as number[] | undefined) ?? [];
const MOST_BOTS = 9;
const SWITCHES: readonly (keyof DemoFlags)[] = ["nocd", "gold", "god", "idle"];

/** A bot of hero `id` (or one at random) for `team`, where `by` aims. */
function call(by: Player, team: number, id: string, pick: (p: Player, id: string, force: boolean) => string | void): string | void {
  if (called().length >= MOST_BOTS) return `At most ${MOST_BOTS} bots: send some away first.`;
  const hero = heroById(id) ?? dice.pick(HEROES)!;
  const at = reach(by, 6);
  const bot = players.spawn(team, heroActor(hero.id), hero.name, at.x, at.y);
  if (!bot) return "No room there: aim at open ground.";
  store.set("demoBots", [...called(), bot.id]);
  pick(bot, hero.id, true);
  if (live()) bot.unfreeze();
  fx("burst", at, hero.color, { scale: 1.2 });
}

/** Send away the called bots of `which` side as `by` sees it ("ally", "enemy", or all). */
function clear(by: Player, which: string): void {
  const keep: number[] = [];
  for (const id of called()) {
    const bot = roster().find((p) => p.id === id);
    if (!bot) continue;
    const ours = mates(by, bot);
    if (which === "ally" && !ours || which === "enemy" && ours) keep.push(id);
    else players.remove(bot);
  }
  store.set("demoBots", keep);
}

/** Every charge and the ultimate back, at once. */
function refresh(p: Player): void {
  const hero = heroById(kitOf(p).hero);
  if (!hero) return;
  rearm(p);
  const k = kitOf(p);
  for (let i = 0; i < 3; i++) { k.charges[i] = hero.abilities[i]!.charges ?? 1; k.ready[i] = 0; }
  k.ult = k.cost;
  saveKit(p, k);
  fx("aura", p.position, hero.color, { scale: 1 });
}

/** The demo's commands; `pick` is the game's (game.ts). Nothing of it outside the demo's mode. */
export function registerDemo(pick: (p: Player, id: string, force: boolean) => string | void): void {
  if (!demo) return;
  command("!demo", (who, [what, arg]) => {
    if (!who) return "For players.";
    const word = String(what ?? ""), id = String(arg ?? "");
    if (word === "hero") return pick(who, id, true);
    if (word === "ally" || word === "enemy") return call(who, word === "ally" ? who.team : 1 - who.team, id, pick);
    if (word === "clear") return clear(who, id);
    if ((SWITCHES as readonly string[]).includes(word)) {
      const flags = demoFlags(), flag = word as keyof DemoFlags;
      flags[flag] = !flags[flag];
      store.set("demo", { ...flags });
      if (flag === "idle") rules.set("botsAi", !flags.idle);
      return;
    }
    if (word === "refresh") { for (const p of roster()) if (!p.isBot) refresh(p); sfx("charge", who.position, 0.5); return; }
    if (word === "heal") { for (const p of roster()) if (p.alive) p.hp = p.hpMax; return; }
    if (word === "respawn") { for (const p of roster()) if (!p.alive) p.respawn(); return; }
    if (word === "shard") return void dropShard();
    return "Demo: hero <id> · ally|enemy [hero] · clear [ally|enemy] · nocd · gold · god · idle · refresh · heal · respawn · shard";
  }, "The demo's tools (Shardfall: Demo only).");
}

/** Each quarter second: money without end, for those who have it on. */
export function demoStep(): void {
  if (!demo || !demoFlags().gold) return;
  for (const p of roster()) {
    if (p.isBot) continue;
    const k = kitOf(p);
    if (k.gold < 50000) { k.gold = 99999; saveKit(p, k); }
  }
}

timer("sf:demo_respawn", (id) => {
  const p = player(Number(id));
  if (p && !p.alive) p.respawn();
});

/** A fallen hero of the demo is back in three seconds. */
export function demoFell(p: Player): void {
  if (demo) after(3, "sf:demo_respawn", p.id);
}
