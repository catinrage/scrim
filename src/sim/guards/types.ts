/**
 * The guard brain's shapes (docs/plan M14: "the guards"): how well a guard does its job, as data (GUARDS,
 * content/guards.ts: its difficulty), and what it has on its mind (`GuardMind`: in its brain, in the state — hashed,
 * saved, never sent to a client: a bot's mind is the server's).
 */

/**
 * How well a guard watches, searches and arrests: one definition per bot difficulty (its id is the difficulty's:
 * `rules.botDifficulty`, or its team's). Read through `guardDef` (sim/guards/mind.ts), never by name.
 */
export interface GuardDef {
  /** A bot difficulty's id: "easy", "normal", "hard", "expert". */
  readonly id: string;
  readonly name: string;

  // ------------------------------------------------------------------ its eyes
  /** Half its field of view (rad): a thief farther round than this is not in its view, unless it is `near`. */
  readonly fov: number;
  /** Within this of the middle of its view (rad) a thief is noticed at full speed; from there the speed falls to `edge` of it at the view's edge. */
  readonly centre: number;
  readonly edge: number;
  /** A thief this near (m) is in its view whichever way it faces, at the edge's speed. */
  readonly near: number;

  // ------------------------------------------------------------------ the meter (`Soldier.notice`)
  /** Seconds from nothing to a clear sight of a thief fully exposed, close by, in the middle of its view: the notice speed. */
  readonly time: number;
  /** The share of that speed a thief in full dark is noticed at (exposure 0); fully exposed, all of it. */
  readonly dark: number;
  /** Full speed within `close` m; from there it falls to `far` of it at `reach` m and beyond. */
  readonly close: number;
  readonly reach: number;
  readonly far: number;
  /** The share of the speed a thief crouched all the way down is noticed at. */
  readonly crouched: number;
  /** How fast the meter drains with no thief in its view (1/s). */
  readonly drain: number;
  /** The mark at which it turns suspicious (a glimpse): the "?". */
  readonly mark: number;
  /** Times as fast it notices once an alarm has run out (caution), and while one is on. */
  readonly wary: number;
  readonly alarmed: number;

  // ------------------------------------------------------------------ suspicion
  /** Seconds it stands, turned to what it noticed, before it goes to look. */
  readonly pause: number;
  /** Seconds it looks round at the place. */
  readonly look: number;
  /** Seconds after it last noticed something before it gives up and goes back to its route: the search time. */
  readonly giveUp: number;

  // ------------------------------------------------------------------ the alarm
  /** How many guards answer an alarm — the nearest to where the thief was seen; the rest keep their routes. */
  readonly responders: number;
  /** Seconds it looks round at each place it searches. */
  readonly search: number;

  // ------------------------------------------------------------------ the lamps (sim/guards/lamps.ts)
  /** How many guards go to put back a lamp gone dark — the nearest to its switch of those whose beats it lights; the rest keep their routes. */
  readonly lampHands: number;
  /** Seconds a lamp of its beat has been dark, to its knowledge, before it goes to put it back: a blackout lasts this, the walk to the switch and the switch's own time. */
  readonly lampWait: number;
  /** Times as fast it notices while a lamp of its beat is dark (its torch on meanwhile, whatever the night asks). */
  readonly lampWary: number;

  // ------------------------------------------------------------------ the arrest
  /** Seconds a thief it clearly sees is in its taser's reach before it fires. */
  readonly taseDelay: number;
  /** How fast it turns (rad/s). */
  readonly turnRate: number;
}

/** The guard brain's id (BRAINS, sim/brains.ts): what a mode names for its guards. */
export const GUARD_BRAIN_ID = "guard";

/** What a guard is doing (`GuardMind.task`). */
export const TASK = {
  /** Calm: at its post, or walking its route. */
  Patrol: "patrol",
  /** Suspicious: turned to what it noticed, going to look, looking round — or seeing to a lamp or a door there. */
  Look: "look",
  /** Alarmed: running to where the thief was last seen, searching from there. */
  Hunt: "hunt",
  /** Alarmed, a thief in its clear sight: after it, its taser, its cuffs. */
  Arrest: "arrest",
} as const;
export type GuardTask = (typeof TASK)[keyof typeof TASK];

/** A guard's mind (`BotBrain.guard`): plain data, every field always present. */
export interface GuardMind {
  /** TASK. */
  task: string;

  // ------------------------------------------------------------------ its post and its route
  /** Where it stood, and the way it faced, as it began to think: where it stands when it has no route. */
  postX: number;
  postY: number;
  postAim: number;
  /** Its route's name ("": none — it keeps its post): its post's `params.route` (the map's `guard-post` placement). */
  route: string;
  /** Its beat: the lamps whose light falls where it walks, or stands (the map's lamps, by index, ascending: sim/guards/beat.ts), as the house was when it began. */
  beat: number[];
  /** The stop of its route it heads for (an index into the route's stops), and the way round it walks them (1; -1 once an alarm has run out). */
  stop: number;
  way: number;
  /** It stands at that stop, for `wait` more seconds. */
  waiting: boolean;
  wait: number;

  // ------------------------------------------------------------------ what it looks into, or hunts from
  /** The place (m), why (ALERT_WHY), since when (sim time, s), and what it sees to there (a switch to throw, a door to shut: an entity id; -1: nothing). */
  x: number;
  y: number;
  why: string;
  since: number;
  thing: number;
  /** Seconds it still stands turned to it before it goes; seconds it has looked round at the place. */
  pause: number;
  linger: number;
  /** When it last reported a suspicion (sim time, s; -1: never): it does not report one after another. */
  reported: number;

  // ------------------------------------------------------------------ whom it notices
  /** The thief it is noticing (a soldier id; -1: nobody), and when it last saw one clearly (sim time, s; -1: never). */
  thief: number;
  clearAt: number;

  // ------------------------------------------------------------------ the alarm
  /** The alarm it has made up its mind about (the heist's count of alarms; 0: none), and whether it is one of those who answer it. */
  alarmNo: number;
  responds: boolean;
  /** It has got to where the thief was last seen (`x`, `y`) and searches from there: the places it has been to (search spots, by index), the one it heads for (-1: none yet), how many it made up for want of any. */
  reached: boolean;
  searched: number[];
  spot: number;
  made: number;

  // ------------------------------------------------------------------ the arrest
  /** Seconds a thief it clearly sees has been in its taser's reach. */
  aimed: number;

  // ------------------------------------------------------------------ the house
  /** The doors it believes shut (entity ids, ascending): one of them found open is suspicious. */
  shut: number[];
  /** The lamps it knows dark (the map's lamps, by index, ascending): those it has seen dark, and those a fellow guard has. */
  dark: number[];
  /** Since when (sim time, s) a lamp of its beat has been dark, to its knowledge (-1: none is). */
  darkAt: number;
  /** The switches it found no way to (entity ids, ascending; while they stay off): it leaves them to the others. */
  left: number[];
  /** The doors it left open in a hurry (entity ids, ascending): calm again, it goes back and shuts them. */
  ajar: number[];
  /** Seconds it has spent on the door it means to shut behind it (it gives up after a while). */
  doorTime: number;
  /** When the last sound it has answered was heard (sim time, s): one sound is answered once. */
  heardAt: number;
  // appended (Heist's takedowns: sim/guards/bodies.ts)
  /** It was out cold as it last thought (a sap's `out`): coming to, it raises the alarm. */
  out: boolean;
}
