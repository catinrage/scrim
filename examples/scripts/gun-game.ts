/**
 * @title Gun Game
 * @blurb Climb through every weapon — one kill per tier, finish with the knife.
 * @mode dm
 * @map dust-yard
 *
 * Gun game: every kill moves you up a ladder of weapons; the first to make a kill with the last one wins the match.
 * A knife kill takes a level off its victim. Nothing else is picked up or dropped: you fight with what the ladder gives.
 *
 * Play it in a deathmatch or a team deathmatch: `scrim-server --mode=dm --script=examples/scripts/gun-game.ts`.
 * Rules (the console, server.cfg): `gg.levels` — how many rungs of the ladder are played (the last is the knife).
 */
import { centerPrint, command, defineRule, hook, match, on, player, players, say, show, store, type Player } from "scrim";

/** The ladder, pistol to knife. */
const LADDER = ["glock-18", "usp-s", "p250", "deagle", "mp9", "p90", "nova", "galil", "ak47", "m4a1s", "ssg08", "awp", "knife"];

const levels = defineRule("gg.levels", { value: LADDER.length, min: 2, max: LADDER.length, help: "How many rungs of the gun game's ladder are played (the last is always the knife)." });

/** The rungs played: the first `levels - 1`, then the knife. */
const ladder = (): string[] => [...LADDER.slice(0, levels.value - 1), "knife"];

/** A player's level (0: the first rung), kept in its data — shown to everyone (a scoreboard's column, later). */
const levelOf = (p: Player): number => (p.data.get("level") as number | undefined) ?? 0;
show("level", "public");

/** What a player at its level carries: its rung, and a knife. */
function kitOf(level: number): string[] {
  const rung = ladder()[Math.min(level, ladder().length - 1)]!;
  return rung === "knife" ? ["knife"] : [rung, "knife"];
}

/** Arm `p` for its level now. */
function arm(p: Player): void {
  if (!p.alive) return;
  p.strip();
  for (const item of kitOf(levelOf(p))) p.give(item);
}

function setLevel(p: Player, level: number): void {
  p.data.set("level", Math.max(0, level));
}

// Everyone in the match as the script loads starts at the bottom.
for (const p of players.all()) {
  setLevel(p, 0);
  arm(p);
}

// A spawn is dressed for its level; nothing lies about to be taken, nothing is let go.
hook("beforeSpawnFinalize", (s) => {
  const p = player(s.soldierId);
  return p ? { kit: kitOf(levelOf(p)) } : undefined;
});
hook("beforePickup", () => null);
hook("beforeDrop", () => null);
// The mode's own end (its score or its clock) waits for the ladder's.
hook("beforeMatchEnd", () => (store.get("winner") === undefined ? null : undefined));

on("death", (e) => {
  const victim = player(e.victimId);
  const killer = player(e.killerId);
  if (!victim || e.summon !== undefined || e.switched) return;
  if (e.source === "knife" && killer && !killer.is(victim)) {
    setLevel(victim, levelOf(victim) - 1);
    victim.tell(`${killer.name} took a level off you with a knife.`);
  }
  if (!killer || killer.is(victim) || store.get("winner") !== undefined) return;
  const next = levelOf(killer) + 1;
  if (next >= ladder().length) {
    store.set("winner", killer.id);
    say(`${killer.name} wins the gun game!`);
    centerPrint(`${killer.name} wins`);
    match.end(killer.team);
    return;
  }
  setLevel(killer, next);
  arm(killer);
  killer.centerPrint(`Level ${next + 1} of ${ladder().length}: ${ladder()[next]}`);
});

command("!level", (who) => (who ? `You are on level ${levelOf(who) + 1} of ${ladder().length}: ${ladder()[levelOf(who)]}.` : undefined), "Your level in the gun game.");

command(
  "gg.reset",
  () => {
    store.set("winner", undefined);
    for (const p of players.all()) {
      setLevel(p, 0);
      arm(p);
    }
    say("The gun game starts again from the first rung.");
    return "every level is back to the first";
  },
  "Every player back to the first rung.",
);
