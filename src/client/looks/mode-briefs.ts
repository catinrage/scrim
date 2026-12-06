/**
 * A game's brief (the owner, 2026-10-24: "for each mode except the tutorial, show a pop up when the player first plays
 * it: what this game is, its goal, and some help — and F2 shows it again"): what the game is, how it is won, and a few
 * notes on how to play it, each with the keys it is about. The page shows a game's brief over its match the first time
 * the player plays it (client/brief-memory.ts remembers which), and its key (`brief`, F2) shows it again any time
 * (ui/mode-brief.ts).
 *
 * A code registry by the sim's mode ids, as the HUDs are (mode-huds.ts). A game played in more than one form shares
 * its brief (`id`: what is remembered) — Strike's practice is Strike's, Shardfall's demo Shardfall's. A mode without
 * one (the Tutorial, which teaches as it goes) has no brief, and its key does nothing there.
 */
import type { BindableAction } from "../../core/bindings";

/** One note of help: its keys, and what to do with them. */
export interface BriefNote {
  /**
   * The keys it is about, as caps before it: a bindable action's name prints the key the player has given it now
   * (ui/key-labels.ts `actionKey`); anything else prints as it is written ("Q", a script's own key). Absent: none.
   */
  readonly keys?: readonly (BindableAction | (string & {}))[];
  /** One short line. */
  readonly text: string;
}

/** A game's brief. */
export interface ModeBrief {
  /** What is remembered once it has been shown: the game's, whatever form of it is played. */
  readonly id: string;
  /** Its name, as the menu lists it. */
  readonly title: string;
  /** Small print over the name: the kind of game at a glance ("Stealth · one thief, five guards"). */
  readonly kind: string;
  /** What it is: two or three sentences. */
  readonly about: string;
  /** How it is won: one or two sentences. */
  readonly goal: string;
  /** How to play it: three to five notes. */
  readonly notes: readonly BriefNote[];
}

const SANDBOX: ModeBrief = {
  id: "sandbox",
  title: "Sandbox",
  kind: "Free play · no clock, no score",
  about: "Every weapon, vehicle and tool in the game, and an enemy to try them on. Nothing is at stake: bend the rules, call in bots, change the map, the weather and the hour.",
  goal: "There is none. Try things, learn how they work, and practise for as long as you like.",
  notes: [
    { keys: ["panel"], text: "The sandbox panel: give yourself anything, add or remove bots, set the rules, the map and the sky." },
    { keys: ["use"], text: "Pick up what lies on the ground, open a door, man a gun, take a seat in a vehicle." },
    { keys: ["slot1", "slot2", "slot3", "slot4"], text: "Take up a weapon by its kind: long gun, sidearm, blade, grenades. 5 to 8 hold the rest." },
    { keys: ["respawn"], text: "Fallen? Back in at once." },
  ],
};

const TDM: ModeBrief = {
  id: "tdm",
  title: "Team Deathmatch",
  kind: "Two teams · respawns",
  about: "Two sides and one yard. Fall and you are back in a few seconds. Every kill you make scores a point for your team.",
  goal: "Be the first team to 25 kills, or lead when the ten minutes run out.",
  notes: [
    { keys: ["walk", "crouch"], text: "Walk or crouch to move quietly: running feet are heard, and so are you." },
    { keys: ["ping"], text: "Mark a spot for your team. Hold it for the ping wheel: enemy, go, defend, help." },
    { keys: ["radar"], text: "The radar's zoom. Your team shows on it, and the enemies your team can see." },
    { keys: ["scoreboard"], text: "Hold for the scoreboard." },
  ],
};

const DM: ModeBrief = {
  id: "dm",
  title: "Deathmatch",
  kind: "Free for all · respawns",
  about: "Everyone for themselves. No friends, no shared sight, and you start far from the guns.",
  goal: "Be the first to 15 kills, or have the most when the clock runs out.",
  notes: [
    { keys: ["use"], text: "Arm up fast: take what lies on the floor and on the racks." },
    { keys: ["walk", "crouch"], text: "Move quietly. Everyone hears a runner, and everyone is your enemy." },
    { keys: ["scoreboard"], text: "Hold to see where you stand." },
  ],
};

const ELIMINATION: ModeBrief = {
  id: "elimination",
  title: "Elimination",
  kind: "Rounds · one life each",
  about: "Two teams play rounds with no respawn. The yard is reset for every round, and the fallen are back for the next one.",
  goal: "Wipe out the other team to take a round. The first team to 8 rounds wins.",
  notes: [
    { keys: ["walk", "crouch"], text: "One life: move quietly, take cover, and let them come to you." },
    { keys: ["ping"], text: "Mark where you saw an enemy for your team." },
    { keys: ["spectateNext", "spectatePrev"], text: "Fallen, you watch your team mates until the next round: the next one, the one before." },
  ],
};

const STRIKE: ModeBrief = {
  id: "strike",
  title: "Strike",
  kind: "5 v 5 · bomb defusal · rounds",
  about: "The Raiders attack and the Task Force defends; the sides swap at the half. One life a round. Kills and rounds earn money, and money buys your guns and gear.",
  goal: "Win 13 rounds. Attackers plant the bomb at a site and keep it there, or wipe out the defenders. Defenders stop the plant, defuse the bomb, or hold out until the clock runs out.",
  notes: [
    { keys: ["buy"], text: "The buy list, at the start of a round in your buy zone. What you keep alive, you keep next round." },
    { keys: ["slot8", "fire"], text: "Carrying the bomb: take it up, and hold Fire in a site to plant it." },
    { keys: ["use"], text: "Hold on a planted bomb to defuse it." },
    { keys: ["spectateNext", "spectatePrev"], text: "Fallen, you watch your team mates until the next round." },
  ],
};

const HEIST: ModeBrief = {
  id: "heist",
  title: "Heist",
  kind: "Stealth · one thief, nine guards",
  about: "A depot at night and nine guards on their rounds. Past a few metres they see only what is lit, but they hear everything. You carry no gun: a lockpick, a sap, one smoke and three noise makers.",
  goal: "Take what you can (the safe's loot and the valuables about the depot) and carry it out through a way out. What you secure counts in money; leave when you like.",
  notes: [
    { keys: ["walk", "crouch"], text: "Walk or crouch to stay quiet, and keep to the dark. The gem shows how lit you are." },
    { keys: ["use"], text: "Hold on the safe to pick its lock; press on loot to take it. Laden, you are slower and louder." },
    { keys: ["slot3", "fire"], text: "The sap: hold Fire right behind a guard to knock him out. If a guard finds the body, he raises the alarm." },
    { keys: ["slot4"], text: "A noise maker draws the guards to where it lands; the smoke hides you." },
    { text: "An alarm calls the police: they arrive 90 s later and doors lock down. Find a way out: there are two." },
  ],
};

const BEACON: ModeBrief = {
  id: "beacon",
  title: "Beacon",
  kind: "5 v 5 · hold the light",
  about: "A strong light moves through the dusk, to a new place every minute. Standing in its pool scores for your team, and makes you easy to see from far away.",
  goal: "Be the first team to 200 points, or lead when the clock runs out.",
  notes: [
    { text: "Every minute the light moves on, announced ten seconds before. Be first to the next spot." },
    { text: "Both teams in the pool: nobody scores. Three or more of yours alone in it: two points a second." },
    { keys: ["respawn"], text: "Fallen? Back in at once instead of waiting." },
  ],
};

const NIGHTFALL: ModeBrief = {
  id: "nightfall",
  title: "Nightfall",
  kind: "Survival · one in eight turns",
  about: "A night on the Depot, dusk to dawn. At the end of the first minute one of you turns into the Hollow: fast, tough, at home in the dark. Whoever the Hollow kill rises as one of them.",
  goal: "Survivors win if any of them is alive at dawn. The Hollow win when no survivor is left.",
  notes: [
    { keys: ["flashlight"], text: "Strong light slows the Hollow, a flare burns them, and the dark heals them." },
    { keys: ["use"], text: "Take what lies about, and work the fuse box to keep the lamps on." },
    { text: "Ammunition is what you carry. Stay together: a lone survivor is the next Hollow." },
  ],
};

const CTF: ModeBrief = {
  id: "ctf",
  title: "Capture the Flag",
  kind: "Two teams · flags · respawns",
  about: "Each team has a flag in its base. Touch theirs to take it, then carry it home: you keep your guns, but run a little slower.",
  goal: "Bring their flag to your base while your own is there. First to 3 captures, or the most when the clock runs out.",
  notes: [
    { text: "A carrier who falls drops the flag. Touch your own flag where it lies to send it home at once." },
    { keys: ["ping"], text: "Mark the carrier for your team, or ask for an escort." },
    { keys: ["radar"], text: "Both flags are always on the radar: home, carried, or dropped." },
  ],
};

const DEADWATCH: ModeBrief = {
  id: "deadwatch",
  title: "Deadwatch",
  kind: "Survival · endless waves · up to four",
  about: "The infected come wave after wave through the eight entrances to the district. Between waves you have 45 seconds to scavenge, spend salvage and train talents.",
  goal: "Survive as many waves as you can. The run ends when every survivor has fallen.",
  notes: [
    { keys: ["buy"], text: "Between waves: the quartermaster's armoury, talents and upgrades." },
    { keys: ["use"], text: "Caches about the district refill between waves: ammunition, medkits, gear." },
    { keys: ["flashlight"], text: "Much of the district is dark: a light, night vision or thermal shows what comes." },
    { text: "Kills pay salvage, every wave cleared pays more, and insight trains talents." },
  ],
};

const WILDCARD: ModeBrief = {
  id: "wildcard",
  title: "Wildcard",
  kind: "8 v 8 · a new game every round",
  about: "Every round deals a new game: its own kit, its own arena, its own twist. One life each; everyone also carries a knife.",
  goal: "Be the last team standing to take a round. The running series is the score.",
  notes: [
    { text: "Read the card dealt under the score bar during the four-second countdown: it says this round's rules." },
    { text: "At the time limit a closing ring forces the fight; then the team with more alive wins." },
    { keys: ["chatAll"], text: "Type !wildcard in chat to read this round's rules again." },
  ],
};

const SHARDFALL: ModeBrief = {
  id: "shardfall",
  title: "Shardfall",
  kind: "5 v 5 heroes · rounds",
  about: "Pick one of ten heroes, each with a gun of their own, an innate, three abilities and an ultimate. Each round, a shard of a fallen star strikes the middle of Meridian.",
  goal: "Charge the shard by standing in its circle, or wipe out the other team, to take a round. First to 7 rounds.",
  notes: [
    { keys: ["Q", "E", "F"], text: "Your hero's abilities: their charges come back on cooldowns." },
    { keys: ["X"], text: "The ultimate, once it is charged: kills, deaths, new rounds and the shard fill it." },
    { keys: ["buy"], text: "The shop, while the round is prepared: spend your shards on items." },
  ],
};

const BASEWAR: ModeBrief = {
  id: "basewar",
  title: "Base War",
  kind: "Commander · two bases · three lanes",
  about: "You command a base on Old Town. Spawners you build send squads down three lanes on their own; money comes in by the second and for every kill.",
  goal: "Wreck the enemy HQ. Its shield holds while its side keeps a forward pad, or until it has lost three buildings.",
  notes: [
    { keys: ["1", "2", "3", "4", "5"], text: "Pick a spawner from the build bar, then click your own ground or a pad you hold." },
    { text: "The mouse wheel zooms from the street to the whole town; Space jumps between the two." },
    { text: "Click a building to send it to another lane, upgrade it, or buy the next age at the HQ." },
    { text: "Drag a lane's flag to rally its squads; Attack, Hold and Fall back set how they fight." },
  ],
};

const BATTLE_ROYALE: ModeBrief = {
  id: "battle-royale",
  title: "Battle Royale",
  kind: "Solo · 64 players · shrinking zone",
  about: "Drop from the plane over Riverbend, scavenge weapons, armour and medkits across desert, forest, city and farms, and stay inside the safe zone.",
  goal: "Be the last survivor standing. No respawns once you hit the ground.",
  notes: [
    { keys: ["use"], text: "Jump from the plane when you choose, then steer your glide to land." },
    { keys: ["M"], text: "Toggle the full Riverbend map to plan rotations, bridges and safe zones." },
    { text: "Deep water slows you to a swim with your hands away; bridges and fords keep your gun up." },
  ],
};

/** Every game's brief, by mode id (a game in more than one form: each form's id, one brief). */
export const MODE_BRIEFS: Readonly<Record<string, ModeBrief>> = {
  sandbox: SANDBOX,
  tdm: TDM,
  dm: DM,
  elimination: ELIMINATION,
  strike: STRIKE,
  "strike-practice": STRIKE,
  heist: HEIST,
  beacon: BEACON,
  nightfall: NIGHTFALL,
  ctf: CTF,
  deadwatch: DEADWATCH,
  wildcard: WILDCARD,
  shardfall: SHARDFALL,
  "shardfall-demo": SHARDFALL,
  basewar: BASEWAR,
  "battle-royale": BATTLE_ROYALE,
};

/** The brief of mode `id`; null: it has none. */
export const briefOf = (id: string): ModeBrief | null => MODE_BRIEFS[id] ?? null;
