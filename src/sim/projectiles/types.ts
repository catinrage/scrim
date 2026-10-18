/**
 * Projectiles as data (docs/design/foundation.md §3.6, F4): everything in
 * flight — a thrown grenade, a rocket, a 40 mm round, a mortar shell — is
 * one entity kind, `projectile` (sim/projectiles/projectile.ts), configured
 * by a `ProjectileDef` in the PROJECTILES registry (src/sim/content). A
 * definition says how it moves (its `motion`: MOTIONS, code), when it goes
 * off (its fuse, arming and trigger) and what it does then (its `payload`:
 * PAYLOADS, code, shared by projectiles and — later — mines, satchels,
 * barrels and vehicles). Content fills these shapes; code never names a
 * projectile.
 */
import type { SearDef } from "../areas/types";
import type { AreaId, DamageTypeId, ProjectileId, StatusId } from "../items/types";
import type { ForceDef } from "../forces/types";
import type { PortalPayload } from "../portals/types";
import type { DecoyDef } from "../decoys/types";

/** How it moves (MOTIONS, sim/projectiles/motions.ts). */
export type MotionKind = "bounce" | "ballistic" | "rocket";

/**
 * The bounce motion's numbers (sim/projectiles/motion-bounce.ts: today's
 * grenade physics, exact 2.5D flight in sub-steps).
 */
export interface BounceDef {
  /** Physics steps per sim tick. */
  readonly substeps: number;
  /** Wall bounce: share of the normal speed kept, and share of the sliding speed lost. */
  readonly wallRestitution: number;
  readonly wallFriction: number;
  /** Floor bounce: share of the vertical speed kept, and the Coulomb friction coefficient. */
  readonly floorRestitution: number;
  readonly floorFriction: number;
  /** A bounce slower than this (m/s, vertical) ends the hopping: it rolls. */
  readonly rollSpeed: number;
  /** Contacts softer than this (m/s into the surface) make no sound (no `bounce` event). */
  readonly quietImpact: number;
}

/** A rocket's motor (the rocket motion): it pushes along the rocket's heading for `burn` s, up to `top` m/s. */
export interface ThrustDef {
  /** m/s² along the heading while it burns. */
  readonly accel: number;
  /** s it burns from launch; then it coasts (gravity and drag). */
  readonly burn: number;
  /** m/s it stops pushing at. */
  readonly top: number;
  /** A little wobble of the push (radians either way), and how fast it swings (Hz). */
  readonly wobble: number;
  readonly wobbleRate: number;
  // appended (Phase 5: the RPG)
  /**
   * The share of gravity its fins and motor hold it up against while it flies (0..1; none when absent): an RPG's
   * rocket flies true over its fighting range. A dud (the bounce motion) falls whole.
   */
  readonly lift?: number;
}

/** Before it has flown `distance` m and `time` s it is not armed: what it strikes, it strikes as a dud. */
export interface ArmDef {
  readonly distance: number;
  readonly time: number;
}

/** A shallow strike skips off (the ballistic motion): up to `count` times, off a surface met at less than `angle` (radians; a right angle or more: at any angle), keeping `keep` of its speed. */
export interface SkipDef {
  readonly count: number;
  readonly angle: number;
  readonly keep: number;
}

/**
 * What sets it off besides its fuse: nothing ("fuse": HE, flashbangs), coming
 * to rest ("rest-or-fuse": smoke), striking anything once armed ("impact":
 * walls, floors, roofs, props and bodies — rockets, shells, 40 mm rounds, a
 * Molotov's bottle), or a detonator ("command": a satchel, later). Appended
 * (Phase 4: the taser): striking a body once armed ("body": a taser's
 * probes) — anything else ends its flight, and it drops, spent.
 */
export type TriggerKind = "fuse" | "impact" | "rest-or-fuse" | "command" | "body";

export interface ProjectileDef {
  /** "he", "flash", "smoke"; later "molotov", "40mm-he", "rpg-rocket", "mortar-he" … */
  readonly id: ProjectileId;
  readonly motion: MotionKind;
  /** m: its body (the bounce motion's ball; how near a body it strikes). */
  readonly radius: number;
  /** m/s². */
  readonly gravity: number;
  /** 1/s: the share of its speed lost per second (0 for grenades). */
  readonly drag: number;
  /** The bounce motion's numbers; also how it tumbles once its flight ends without going off (a dud). */
  readonly bounce?: BounceDef;
  /** The rocket motion's motor. */
  readonly thrust?: ThrustDef;
  /** The ballistic motion's skips (none: its first strike ends its flight). */
  readonly skip?: SkipDef;
  /** Arming (none: armed from launch). */
  readonly arm?: ArmDef;
  /** s from launch until it goes off by itself (-1: never). Rest-or-fuse: until it goes off at the latest. */
  readonly fuse: number;
  readonly trigger: TriggerKind;
  /** m: once armed, it goes off when a body comes this near (a proximity fuze; none: never). */
  readonly proximity?: number;
  /** Strikes bodies (rockets, shells), or bounces off them (grenades). */
  readonly hitsBodies: boolean;
  /** rad/s it tumbles at when thrown as hard as a throw goes. */
  readonly tumble: number;
  readonly payload: PayloadDef;
  /** s before it strikes to announce it (`incoming`: a mortar's whistle, an RPG's warning); none: never. */
  readonly incoming?: number;
  // appended (Phase 4: the taser's probes)
  /**
   * m of wire it pays out behind it (a taser's probes): once it has flown that far without striking, the wire stops it
   * and it drops, spent (a dud). Absent: no wire.
   */
  readonly tether?: number;
  // appended (jumps: what waits for its thrower's press waits only so long)
  /**
   * s it stays in the world from its launch: past that it is gone, spent, without going off ("lapsed": a rift dagger's
   * rift closing). Absent: until it goes off — or, a dud, lingers out.
   */
  readonly life?: number;
  // appended (forces: what holds a field — a void pearl)
  /**
   * The force it holds round itself from when it is armed (`arm`; none: from its launch) until it goes off or is gone
   * (sim/forces/forces.ts: a pull on the soldiers and loose things round it; `field` and `fieldEnd` announce it).
   */
  readonly field?: ForceDef;
  // appended (light and shadow: a spirit's orb — sim/projectiles/homing.ts, sim/carried-lights.ts, sim/areas/swallow.ts)
  /** It steers itself toward the nearest enemy it sees (a swept motion's parameter). */
  readonly homing?: HomingDef;
  /** m: how far its light shows a soldier in the dark while it flies (a line from it must reach). */
  readonly light?: number;
  /** Its light sears while it flies: darkness does not swallow it, and it burns its way through one. */
  readonly sears?: SearDef;
  // appended (Buildings: what shoots things out of the air — sim/projectiles/intercept.ts)
  /**
   * What a round that strikes it in the air does to it — only what looks for what flies strikes it (a gun whose
   * action has `flak`: sim/items/hitscan.ts): "detonate": it goes off where it is, in the air; "destroy": it is
   * knocked out of the air, spent, without going off. Absent: rounds pass it by, as ever.
   */
  readonly intercept?: InterceptKind;
  // appended (a rocket's smoke: sim/projectiles/trail.ts)
  /** The smoke it leaves along its path in flight — smoke in the sim, as a smoke grenade's; none when absent. */
  readonly trail?: SmokeTrailDef;
  /** Adheres on first contact; an entity carries the charge until that body is gone. */
  readonly sticky?: boolean;
}

/**
 * A puff of smoke laid where something fired or flew (sim/projectiles/trail.ts): an area of `area` — one that hides,
 * by smoke's rules (content/areas.ts ROCKET_SMOKE_AREA) — `radius` m across once swollen, lasting `life` s (thinning
 * over its area's `fade` at the end).
 */
export interface SmokePuffDef {
  readonly area: AreaId;
  readonly radius: number;
  readonly life: number;
}

/**
 * The smoke a rocket leaves along its path (sim/projectiles/trail.ts): a puff every `every` m it flies, over its
 * first `reach` m — reach / every puffs a rocket at most —, each as `SmokePuffDef` says; over its first `near.reach`
 * m, by the launcher, thicker: `near.radius` and `near.life`.
 */
export interface SmokeTrailDef extends SmokePuffDef {
  readonly every: number;
  readonly reach: number;
  readonly near?: { readonly reach: number; readonly radius: number; readonly life: number };
}

/**
 * Homing (sim/projectiles/homing.ts: a swept motion's steering). Each tick it looks for the nearest soldier hostile
 * to its launcher that it **sees** — as a device's eye does (sim/perception/viewer.ts: `sight` m all round; a wall,
 * smoke, the dark and a veil hide from it what they hide from anyone) — and steers for a point `over` m above that
 * one's head: its velocity is pulled toward `speed` m/s that way by at most `accel` m/s². Within `latch` m of it
 * across the floor it has it: it strikes that body (its trigger's). With nobody in sight it flies on the way it was
 * going at `speed`, levelling off `cruise` m over the floor. Thrown, it is let go level at `launch` m/s.
 */
export interface HomingDef {
  readonly launch: number;
  readonly speed: number;
  readonly accel: number;
  readonly sight: number;
  readonly over: number;
  readonly cruise: number;
  readonly latch: number;
}

/** What becomes of a projectile shot in the air (`ProjectileDef.intercept`). */
export type InterceptKind = "detonate" | "destroy";

// ------------------------------------------------------------------ payloads

/**
 * How a bang deafens (sim/projectiles/bang.ts): whole within `near` m, none
 * from `far`, `throughWall` of it with a wall between the bang and the ears.
 */
export interface BangDef {
  readonly near: number;
  readonly far: number;
  readonly throughWall: number;
  /** Weaker than this deafens nobody. */
  readonly min: number;
  /** The bang's least height for the wall test (m): at ear level a low wall does not muffle it, a wall does. */
  readonly z: number;
}

/** An explosion (sim/projectiles/blast.ts): today's HE, later every explosive's. */
export interface BlastPayload {
  readonly kind: "blast";
  /** Damage at the body, before armour, falling off linearly to 0 at `radius` (m, to the body's nearest point). */
  readonly damage: number;
  readonly radius: number;
  /** The blast's centre above where it went off (m), and the torso height it must reach (the one line rule). */
  readonly lift: number;
  readonly bodyZ: number;
  /** What it beats of facing armour (0..1). */
  readonly penetration: number;
  /** It shoves loose things (sim/projectiles/blast-push.ts), and blows a hole through smoke (sim/smoke-carve.ts). */
  readonly push: boolean;
  readonly carve: boolean;
  /** Share of its damage the wall tiles it reaches take (0: none, as today's HE; sim/damage/tiles.ts). */
  readonly tiles: number;
  /** Its bang: `deafened` on everyone near (none: silent to the ears). */
  readonly bang?: BangDef;
  // appended (Phase 5: the tripwire's claymore, sim/projectiles/blast-cone.ts)
  /**
   * A directional blast (a claymore's fan of fragments): toward where it faces — the outward normal of what it went
   * off on (`PayloadSource.nx, ny`: a tripwire's wall) — within `half` rad either side it reaches `reach` m, its damage
   * falling off over that instead of its radius; everywhere else, its radius. Facing nowhere (no normal), a plain blast.
   */
  readonly cone?: { readonly half: number; readonly reach: number };
  // appended (a blast that leaves fire behind it: a meteor's — sim/projectiles/blast-leaves.ts)
  /** What it leaves burning where it went off and round it (none when absent). */
  readonly leaves?: BlastLeaves;
}

/**
 * What a blast leaves behind it (sim/projectiles/blast-leaves.ts): `count` areas of `area` — the first at its heart,
 * the rest scattered round it out to `reach` m, each only on open floor the blast itself reaches (never past a wall,
 * never up on a block) —, owned by whoever set it off. One that went off on a roof leaves nothing under it.
 */
export interface BlastLeaves {
  readonly area: AreaId;
  readonly count: number;
  readonly reach: number;
}

/** A flashbang's light (sim/projectiles/flash.ts): direct and reflected glare. */
export interface FlashLightDef {
  /** Direct glare: whole up to `near` (m), none from `far` (straight at it; less the more it is to the side). */
  readonly near: number;
  readonly far: number;
  /** Reflected glare in the open and fully enclosed (a room, under a roof), at arm's length. */
  readonly reflectOpen: number;
  readonly reflectIn: number;
  /** Reflected glare: whole up to `reflectNear`, none from `reflectFar` (m). */
  readonly reflectNear: number;
  readonly reflectFar: number;
  /** Seconds a whole whiteout holds before it fades (× the amount squared: a partial one is brief). */
  readonly holdMax: number;
  /** Weaker than this does nothing. */
  readonly min: number;
}

/** How a flash's surroundings are judged (`enclosureAt`): rays round it, how far, at what height. */
export interface EncloseDef {
  readonly rays: number;
  /** A wall this close counts whole, one at `reach` not at all (m). */
  readonly near: number;
  readonly reach: number;
  /** The rays' height (m): walls reflect, a knee-high block under it hardly. */
  readonly z: number;
  /** The walls' share (0..1 of the rays, weighted) that starts to count, and that is a room. */
  readonly from: number;
  readonly full: number;
}

/** A flashbang's bang: a bang (sim/projectiles/bang.ts) that also dazes close by, past `dazeFrom`. */
export interface FlashBangDef extends BangDef {
  readonly dazeFrom: number;
}

/**
 * A flashbang (sim/projectiles/flash.ts): light → `blinded`, bang → `deafened`
 * and `dazed`. (Its kind is "flashbang", the mechanism: no code names an item,
 * and "flash" is the flashbang item's id.)
 */
export interface FlashPayload {
  readonly kind: "flashbang";
  /** The flash's height above where it went off (m). */
  readonly lift: number;
  readonly light: FlashLightDef;
  readonly enclose: EncloseDef;
  readonly bang: FlashBangDef;
}

/** An area starts where it went off (smoke today; fire, gas, a flare with the areas framework, F5). */
export interface AreaPayload {
  readonly kind: "area";
  readonly area: AreaId;
}

/** Nothing: it only strikes (a test slug), or it is spent. */
export interface NoPayload {
  readonly kind: "none";
}

/** A portal opens where it strikes a wall face (the portal gun: sim/portals/place.ts); anywhere else it fizzles. */
export type { PortalPayload };

/**
 * A taser's current through the body it struck (sim/damage/stun.ts): `damage` of `damageType`, and the stun held
 * `hold` s — unless the body resists it (stunned already, or numb after a stun). Striking no body, nothing.
 */
export interface StunPayload {
  readonly kind: "stun";
  readonly hold: number;
  readonly damage: number;
  readonly damageType: DamageTypeId;
}

/**
 * A burst of a status (the freeze grenade's cold: sim/projectiles/burst.ts): every soldier within `radius` m of where
 * it went off (to the body's edge) that the burst reaches — the blast's one line rule from `lift` m over it to the
 * body's middle at `bodyZ` (`blastReaches`: walls and tall blocks stop it, a little wrap round an edge) — takes
 * `status` held `hold` s, unless it resists it; the thrower always, its friends only with friendly fire on, a soldier
 * inside a hull never. Then an area of `area` starts there (absent: none), as the `area` payload starts one. A `burst`
 * event says where, and how many it took.
 */
export interface BurstPayload {
  readonly kind: "burst";
  readonly status: StatusId;
  readonly hold: number;
  readonly radius: number;
  readonly lift: number;
  readonly bodyZ: number;
  readonly area?: AreaId;
}

/**
 * A noise where it went off (sim/noise.ts `makeNoise`: a noise maker landing): heard `reach` m away — bots that near go
 * and look, players see its ring —, put down to whoever threw it. It hurts nobody and leaves nothing.
 */
export interface NoisePayload {
  readonly kind: "noise";
  readonly reach: number;
  // appended (what each client may know: sim/interest/)
  /** How far its sound is still made out by an ear (m: a `noise`'s `audible`, sim/noise.ts); absent: as far as it carries, and a little. */
  readonly audible?: number;
}

/**
 * Its thrower jumps to where it went off (sim/projectiles/teleport.ts, under the jumps' rules: sim/warp.ts): a living
 * soldier, onto the floor there — or, with no room for its body exactly there, pushed out to room no further than
 * `nudge` m off. No room, nothing happens (`warpFail` "no-room"); a detonator that asks for it then leaves it lying
 * where it is, to be asked again.
 */
export interface TeleportPayload {
  readonly kind: "teleport";
  readonly nudge: number;
}

/**
 * Whoever it struck changes places with whoever launched it (sim/projectiles/swap.ts, under the jumps' rules:
 * sim/warp.ts): two living soldiers, each with room for its body where the other stands — or pushed out to room no
 * further than `nudge` m off. Striking no soldier, or with no room at either end, nothing happens (`warpFail`).
 */
export interface SwapPayload {
  readonly kind: "swap";
  readonly nudge: number;
}

/**
 * A decoy where it went off (appended, sound — sim/decoys/decoy.ts `startDecoy`: a whisper stone come to rest): it
 * lies there and plays its script — running footsteps, its thrower's own gun firing and reloading — for its life,
 * put down to whoever threw it. It hurts nobody.
 */
export interface DecoyPayload extends DecoyDef {
  readonly kind: "decoy";
}

/**
 * Statuses on the body it struck (sim/projectiles/mark.ts: a spirit's orb settling over a head): each `status` held
 * `hold` s, dosed by whoever launched it. Striking no living soldier, nothing. A `mark` event says who and for how long.
 */
export interface MarkPayload {
  readonly kind: "mark";
  readonly statuses: readonly { readonly status: StatusId; readonly hold: number }[];
}

export type PayloadDef = BlastPayload | FlashPayload | AreaPayload | NoPayload | PortalPayload | StunPayload | BurstPayload | NoisePayload | TeleportPayload | SwapPayload | DecoyPayload | MarkPayload;
export type PayloadKind = PayloadDef["kind"];
