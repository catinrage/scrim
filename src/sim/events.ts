/**
 * Everything the simulation announces. Effects, audio, the HUD and the
 * soldier rig react to these; none of them reach into the sim to find out.
 *
 * APPEND-ONLY registry: add new event types or new optional fields, never
 * rename or remove. Positions are metres, angles radians (world axes).
 *
 * What an event is about is an item id (foundation P7a widened `weapon`,
 * `kind`, `from` / `to` and a blow's `source` from today's closed unions:
 * the same strings for today's eight): any item of ITEMS, which the client
 * finds its look by (client/looks). A blow's `source` is an item id or
 * "world" (later an entity definition's).
 *
 * `mountId?` (appended, foundation P3a.3) is on every event a pair of hands
 * emits — shot, bullet, impact, dryfire, reload, melee, scope, pin, throw:
 * the mount entity it came from (the flash goes on its barrel); absent for a
 * soldier's own hands, so `soldierId` alone says where.
 *
 * This file is as long as a module may be (800 lines): a batch's new events
 * go in a file of their own beside it, as an interface the map extends —
 * sim/events-sonic.ts is the first. They are events of the map like any
 * other: `SimEventType` names them, every listener table must hold them.
 */
import type { SonicEvents } from "./events-sonic";
import type { Surface } from "./map-types";
import type { ItemId } from "./items/types";
import type { ReloadStage } from "./state";
import type { Team } from "./types";

export type BodyKind = "soldier" | "dummy" | "drone";

export interface SimEventMap extends SonicEvents {
  /** A soldier (re)appeared. */
  spawn: { soldierId: number; team: Team; x: number; y: number; angle: number };
  /** A footstep landed. `loud` is false while walking (silent, no ping). */
  step: { soldierId: number; x: number; y: number; foot: 0 | 1; surface: Surface; speed: number; loud: boolean };
  /** A trigger pull (once per shot, even for 12 pellets): muzzle flash, sound, casing, kick. */
  shot: {
    soldierId: number;
    weapon: ItemId;
    /** Muzzle position and height. */
    x: number;
    y: number;
    z: number;
    /** Aim angle after recoil (pellets fan out around it). */
    angle: number;
    /** Index within the burst (drives the recoil kick animation). */
    burst: number;
    /** Rounds left in the magazine after this shot. */
    mag: number;
    /** Bright tracer round (every Nth; its bullets carry the same flag). */
    tracer?: boolean;
    /** Spread cone half-angle (radians) the shot was fired with. */
    spread?: number;
    /** The mount it came from (see the header). */
    mountId?: number;
    /**
     * The mode it fired in (appended, Phase 3: `ItemDef.modes`' index), for an item that has modes: its look may
     * differ by mode (a suppressor on or off). Absent for an item without modes.
     */
    mode?: number;
  };
  /** One bullet / pellet ray, from the muzzle to where it stopped. Tracers are drawn from these. */
  bullet: {
    soldierId: number;
    weapon: ItemId;
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    z: number;
    /** Bright tracer round (every Nth). */
    tracer: boolean;
    end: "wall" | "floor" | "body" | "range";
    /**
     * Height of its line where it stopped (appended, the crouch round: rounds
     * go chest to chest, sim/shot-line.ts): a body's chest, where a solid met
     * it; `z` (level) at its range.
     */
    z1?: number;
    /** The mount it came from (see the header). */
    mountId?: number;
    /** The mode it was fired in (its shot's `mode`: appended, Phase 3), for an item that has modes. */
    mode?: number;
    // appended (the portal gun, sim/portals/transit.ts)
    /**
     * It ended going into linked portal `portal`: the round flies on out of its partner — the next `bullet` of the
     * same round, `from` that partner, `after` the metres it had flown before it (its tracer follows on then).
     */
    portal?: number;
    from?: number;
    after?: number;
    // appended (plates that reflect, sim/melee/reflect.ts)
    /**
     * It ended on soldier `mirror`'s plate, which threw it back: the round flies on from there — the next `bullet`
     * of the same round, `off` that soldier, `after` the metres it had flown before it (its tracer follows on then).
     */
    mirror?: number;
    off?: number;
  };
  /** A bullet, pellet or knife struck the world. Normal points out of the surface. */
  impact: {
    soldierId: number;
    weapon: ItemId;
    x: number;
    y: number;
    z: number;
    nx: number;
    ny: number;
    nz: number;
    surface: Surface;
    /** A glancing hit that may whine off (ricochet sound). */
    ricochet: boolean;
    /** The mount it came from (see the header). */
    mountId?: number;
  };
  /** A body took damage. `angle` is the direction the damage travelled. */
  hit: {
    targetId: number;
    targetKind: BodyKind;
    attackerId: number;
    source: string;
    damage: number;
    armourDamage: number;
    hpLeft: number;
    x: number;
    y: number;
    z: number;
    angle: number;
    headshot: boolean;
    /** How far the blow travelled (m): damage numbers, falloff tuning. */
    distance?: number;
    /** Its damage type (appended, foundation P2: DAMAGE_TYPES — "bullet", "pellet", "explosive", "melee" …): the looks pick blood, scorch or none by it. */
    damageType?: string;
    /**
     * The hit zone a round struck (appended: hit zones, sim/damage/profiles.ts):
     * "centre" (×1.25: a solid hit — the marker, the sound and the number say
     * so), "body", "graze" (×0.75). Absent for a blade or a blast.
     */
    zone?: string;
    /**
     * The jolt it gave the soldier's aim (appended, the playtest round: sim/punch.ts): the change to its
     * `punch` (rad, + turns the aim from +x toward +y), which then eases back. Absent when none (a blade, a
     * blast, a dummy, a killing round, a punch already at its cap).
     */
    punch?: number;
  };
  /** A body died (soldiers) or fell over (dummies). */
  death: {
    victimId: number;
    victimKind: BodyKind;
    killerId: number;
    source: string;
    x: number;
    y: number;
    /** Direction of the killing blow: the body falls along it. */
    angle: number;
    headshot: boolean;
    /** The killing blow's damage type (appended, foundation P2). */
    damageType?: string;
    // appended (assists: the playtest round, sim/assists.ts)
    /** Who helped the killer (an enemy of the victim: 41+ damage, or the flash it died blinded by); absent: nobody. */
    assisterId?: number;
    /** The assist was a flash's (the whiteout the victim died in), not damage; present with `assisterId`. */
    flashAssist?: boolean;
  };
  /** A dummy stood back up. */
  dummyReset: { dummyId: number };
  /** A bullet passed close to a soldier without hitting (whizz-by, camera flinch). */
  whizz: { soldierId: number; shooterId: number; x: number; y: number; distance: number };
  /** Trigger pulled on an empty magazine. */
  dryfire: { soldierId: number; weapon: ItemId; mountId?: number };
  /** A reload keyframe (start, magOut, magIn, shell, bolt) or its end / interruption. */
  reload: { soldierId: number; weapon: ItemId; stage: ReloadStage | "done" | "cancel"; mountId?: number };
  /**
   * Weapon switch started; the new weapon is ready after `drawTime`. `slot` is
   * the category raised (foundation P3b widened it from today's four slots to
   * a category index: 0–3 mean what they meant, CATEGORIES has the rest).
   */
  switch: { soldierId: number; slot: number; from: ItemId | null; to: ItemId; drawTime: number };
  /**
   * Knife swing (hits arrive as `hit` / `impact`). `item` (appended, P7a): the blade swung (its look). `pulse`
   * (appended, Phase 4): a continuous blade's cut — a chainsaw's teeth, one every pulse while it runs — not a swing.
   */
  melee: { soldierId: number; heavy: boolean; angle: number; mountId?: number; item?: string; pulse?: boolean };
  /** Sniper scope level changed. */
  scope: { soldierId: number; level: number; mountId?: number };
  flashlight: { soldierId: number; on: boolean };
  /** Grenade pin pulled (fire or alt pressed with a grenade in hand). */
  pin: { soldierId: number; kind: ItemId; mountId?: number };
  /** A grenade left the hand. */
  throw: {
    soldierId: number;
    grenadeId: number;
    kind: ItemId;
    lob: boolean;
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    /** The mount it came from (see the header). */
    mountId?: number;
  };
  /** A grenade hit a wall face or the floor/roof. */
  bounce: {
    grenadeId: number;
    kind: ItemId;
    x: number;
    y: number;
    z: number;
    nx: number;
    ny: number;
    nz: number;
    surface: Surface;
    /** Impact speed (m/s) — loudness. */
    speed: number;
  };
  /** A grenade came to rest. */
  rest: { grenadeId: number; kind: ItemId; x: number; y: number; z: number };
  /**
   * HE detonation. `item` (appended, P7a): what was thrown (its look). `def` (appended, Phase 5): what went off, when
   * it was a projectile (its definition: a rocket, a 40 mm round — its look sizes the blast). Appended (Phase 5): a
   * directional blast (a tripwire's claymore fan) says which way it faces (`dirX`, `dirY`: a unit vector), how far it
   * reaches that way (`reach`, m) and how wide its fan is (`spread`: its half angle, rad).
   */
  explode: { grenadeId: number; ownerId: number; x: number; y: number; z: number; radius: number; item?: string; def?: string; dirX?: number; dirY?: number; reach?: number; spread?: number };
  /** Flashbang pop. `item` (appended, P7a): what was thrown (its look). */
  flash: { grenadeId: number; ownerId: number; x: number; y: number; z: number; item?: string };
  /** A soldier was flashed: whiteout `amount` 0..1. */
  blind: { soldierId: number; amount: number; fromX: number; fromY: number };
  /** A smoke cloud started. `item` (appended, P7a): what was thrown — its look draws the canister at the cloud's heart. */
  smoke: { grenadeId: number; smokeId: number; x: number; y: number; radius: number; duration: number; item?: string };
  smokeEnd: { smokeId: number };
  /** A weapon fell to the floor (death or drop). */
  drop: { soldierId: number; dropId: number; weapon: ItemId; x: number; y: number; vx: number; vy: number };
  /** A weapon was picked up from the floor or a rack. */
  pickup: { soldierId: number; dropId: number; weapon: ItemId; fromRack?: boolean };
  /** A soldier left the game (sandbox: a bot removed). Forget anything kept per soldier. */
  leave: { soldierId: number };
  /**
   * The sim went back to its initial state (sandbox restart). Emitted before the
   * soldiers respawn; clear every per-entity cache, particle, decal and sound.
   */
  reset: { seed: number };
  // appended (feedback)
  /**
   * A bullet (a tunnel along its line) or an HE blast (a disc: both ends at its
   * centre) cleared a hole through a smoke cloud. It is also in the cloud's
   * `carves` (open `radius` m now, closing over `refill` s: sim/smoke-carve.ts).
   */
  smokeCarve: { smokeId: number; source: "bullet" | "blast"; ax: number; ay: number; bx: number; by: number; radius: number; refill: number };
  /**
   * An HE blast (`grenadeId`) shoved a loose thing — a weapon on the floor
   * (`drops`) or a grenade — that was at (x, y, z): its velocity changed by
   * (vx, vy, vz) m/s (sim/projectiles/blast-push.ts). Corpses and particles are the
   * client's: push them with `blastPush` on `explode`.
   */
  push: { grenadeId: number; targetKind: "drop" | "grenade"; targetId: number; x: number; y: number; z: number; vx: number; vy: number; vz: number };
  // appended (foundation P1: the world's entities, sim/world/)
  /**
   * A world object joined the entity store (sim/world/world.ts `spawn`): its
   * kind, where it is and whose it is. Anything kept per entity is keyed by
   * its id.
   */
  entity: { entityId: number; kind: string; x: number; y: number; z: number; owner: number };
  /**
   * A world object left the store (`remove`), and why: "went-off" (a
   * grenade), "picked-up", "expired", "evicted" (a weapon on the floor).
   * Drop whatever was kept for it.
   */
  entityEnd: { entityId: number; kind: string; reason: string };
  // appended (the crouch round, sim/stance.ts)
  /**
   * A soldier started down into a crouch (`crouch` true: the Crouch button
   * went down) or back up (false), at (x, y); `Soldier.crouch` gets there
   * over CROUCH.time. The rig eases its pose, the audio rustles cloth.
   */
  stance: { soldierId: number; crouch: boolean; x: number; y: number };
  // appended (foundation P2: the damage model, sim/damage/)
  /**
   * A status effect was dosed on a soldier or an entity (sim/damage/status.ts):
   * it began, or a new dose met the running one (its stack rule). `amount` and
   * `hold` (s at full before it fades) are what it has now; `source` what dosed
   * it (an item: "flash", later "molotov" …), `by` the soldier credited;
   * (fromX, fromY) where it came from, when it came from somewhere (a flash).
   */
  status: { targetId: number; status: string; amount: number; hold: number; source: string; by: number; fromX?: number; fromY?: number };
  /** A status effect ended: "faded" (it ran out), "death" (it does not outlast it), "cleansed" (a bandage, a medkit …). */
  statusEnd: { targetId: number; status: string; reason: string };
  /** A body was healed by `amount` (sim/damage/heal.ts): what healed it, and the hp it has now. */
  heal: { targetId: number; targetKind: string; amount: number; hpLeft: number; source: string };
  /**
   * A map tile changed (sim/damage/tiles.ts): a wall took damage (`hp` left),
   * broke (`broke`: into what its material leaves) or was set outright. Its
   * layers now: SolidKind, height (m), WallMaterial, TILE_FLAG bits. The
   * client rebuilds its level textures round it; caches built from the tiles
   * check `GameMap.version`.
   */
  tile: {
    tx: number;
    ty: number;
    hp: number;
    broke: boolean;
    solid: number;
    height: number;
    wall: number;
    flags: number;
    // appended (what each client may know: sim/interest/)
    /**
     * It changed earlier, out of this player's sight, and the player sees its place only now (a server's filter says
     * so; the sim itself never does): the tile as it is — rebuild round it, raise no dust and make no sound.
     */
    late?: boolean;
  };
  // appended (team sight: the radar's spotting, sim/team-sight.ts)
  /**
   * A team started seeing an enemy (`seen` true: `by` is the first member who
   * sees it, at x, y) or lost sight of it (false: last seen at x, y by `by`;
   * dying counts). The state's `sightings` hold the same, tick by tick.
   */
  sighting: { team: number; soldierId: number; seen: boolean; by: number; x: number; y: number };
  // appended (foundation P3b: the inventory, sim/items/inventory.ts)
  /**
   * A soldier was given an item outside play (a sandbox action, `Sim.give`:
   * the give-weapon picker; sim/pickup.ts `give`): one more on a belt's
   * stack, or a fresh one in its category — a `drop` follows if a full
   * category let go of a gun, and a `switch` when it is raised.
   */
  give: { soldierId: number; item: string };
  // appended (foundation P3c: the item mechanics, sim/items/)
  /**
   * A charge trigger (sim/items/trigger.ts): charging began (`start`), filled — a charge fired on release is ready
   * (`full`) — or was lost: let go early, switched away, killed (`cancel`). The round itself is its `shot`.
   */
  charge: { soldierId: number; item: string; stage: "start" | "full" | "cancel"; mountId?: number };
  /**
   * An item overheated (`locked`: it fires nothing until it has cooled — sim/items/heat.ts) or cooled enough to fire
   * again (`locked` false). Its heat, 0..1, is the item instance's (the HUD's bar).
   */
  overheat: { soldierId: number; item: string; locked: boolean; mountId?: number };
  /**
   * A channelled use (sim/items/channel.ts: a consumable being used, a deployable being placed, a toggle taking its
   * time): it began (`start`: it takes `time` s — `Soldier.busy` counts it down), ran its time (`done`: what it does
   * follows — `use`, `deploy`, `toggle`) or stopped short (`cancel`: let go of, switched away from, killed). `what` is
   * the kind of action that started it, `item` what it is on. Appended (Phase 6): a cancel's `reason` when the channel
   * was broken — "released" (its button let go), "moved" (a run), "hurt" (a blow landed).
   */
  busy: { soldierId: number; what: string; item: string; state: "start" | "done" | "cancel"; time: number; reason?: string };
  /**
   * An item changed (sim/items/toggle.ts): to its next mode (`what` "mode": `mode` is its index now — a fire
   * selector, a suppressor), or on or off (`what` "worn": `on` — worn equipment through `Command.equip`, a light).
   */
  toggle: { soldierId: number; item: string; what: string; mode: number; on: boolean };
  /** A consumable was used (sim/items/consume.ts): its `heal`, `status` (a heal over time) and `statusEnd` (cleansed) follow. */
  use: { soldierId: number; item: string };
  /**
   * A soldier placed an entity (sim/items/deploy.ts): a mine, a charge, an ammo box — `kind` and `entityId` are
   * its (its `entity` event came first), and where it went and faces.
   */
  deploy: { soldierId: number; item: string; entityId: number; kind: string; x: number; y: number; z: number; angle: number };
  /** A detonator was pressed (sim/items/detonate.ts): `count` of the soldier's entities of `kind` are set off (what they do follows). */
  detonate: { soldierId: number; item: string; kind: string; count: number };
  // appended (foundation P4: the projectile framework, sim/projectiles/)
  /**
   * A projectile left a launcher (sim/projectiles/launch.ts; a throw is
   * `throw`): `projectileId` the entity, `def` what flies (a projectile
   * definition), `item` what fired it, `soldierId` who (-1: nobody), from
   * where and how fast; `mountId` a mount's (see the header).
   */
  launch: { soldierId: number; projectileId: number; def: string; item: string; x: number; y: number; z: number; vx: number; vy: number; vz: number; mountId?: number };
  /**
   * A projectile will strike (x, y, z) in `eta` s (the map alone predicted:
   * a body in the way may take it sooner): announced once, its definition's
   * `incoming` s before — a mortar's whistle, an RPG's warning.
   */
  incoming: { projectileId: number; def: string; item: string; ownerId: number; x: number; y: number; z: number; eta: number };
  // appended (foundation P5: the area framework, sim/areas/)
  /**
   * An area started (sim/areas/area.ts `startArea`): `areaId` the entity, `def` what it is (an area definition:
   * smoke, fire, gas, a flare …), `item` what made it and `sourceId` the entity that did (a grenade, a bottle; -1:
   * none), `owner` the soldier credited; where, how big once it has swollen (m) and for how long (s; -1: until
   * removed). A smoke cloud announces itself as `smoke` too.
   */
  area: { areaId: number; def: string; item: string; sourceId: number; owner: number; x: number; y: number; radius: number; duration: number };
  /**
   * An area ended, and why: "expired" (it ran its life), "evicted" (too many of it: the oldest goes), "smothered"
   * (smoke put the fire out), "removed" (a mode, the sandbox). Where its centre was. A smoke cloud's end is also
   * `smokeEnd`.
   */
  areaEnd: { areaId: number; def: string; reason: string; x: number; y: number };
  // appended (the portal gun, sim/portals/)
  /**
   * A portal opened (sim/portals/place.ts; its `entity` event came first): whose (`owner`) and which end of the
   * pair (0 blue, 1 orange), the centre of its opening on the face (x, y), the face's outward normal, its size (half
   * its width, the band from `bottom` to `top` m up); `replaced`: the owner's portal of that end it moved from (-1:
   * none).
   */
  portal: { entityId: number; owner: number; end: number; x: number; y: number; nx: number; ny: number; half: number; bottom: number; top: number; replaced: number };
  /** A portal closed (after its `entityEnd`): "moved" (its end opened elsewhere), "left" (its owner left the game). */
  portalClose: { entityId: number; owner: number; end: number; x: number; y: number; nx: number; ny: number; reason: string };
  /**
   * A portal bolt (`item`: what fired it) could not open its owner's portal `end` where it went off — not a wall's
   * face, no room on it —: where, and the normal of what it struck (0, 0, 0: in the air, its range run out).
   */
  portalFizzle: { owner: number; end: number; item: string; x: number; y: number; z: number; nx: number; ny: number; nz: number };
  /**
   * Something passed through a linked pair of portals (sim/portals/transit.ts): `id` a soldier's or an entity's
   * (`what`: "soldier", or the entity's kind), in at portal `from` at (x, y, z), out of portal `to` at (x2, y2, z2),
   * its heading and velocity turned by `turn` (rad). A jump: nothing glides between the two.
   */
  transit: { id: number; what: string; from: number; to: number; x: number; y: number; z: number; x2: number; y2: number; z2: number; turn: number };
  // appended (foundation P6b: game modes, sim/teams/modes.ts)
  /**
   * The game mode moved on (sim/teams/match.ts): a match ended (`what` "end": `winner` is the team index — Team
   * Deathmatch — or the soldier id — Deathmatch — that won, -1 a draw) or the next one began ("start", after the
   * intermission; every soldier's `spawn` came first). `mode` is the mode's id, `match` the match's number. The
   * mode's state (`state.mode.state`) holds the same: the HUD reads that; the audio may sting.
   */
  mode: { mode: string; what: string; winner: number; match: number };
  // appended (Phase 5: the launchers, sim/items/backblast.ts)
  /**
   * A launcher's backblast: hot gas and dust blown out of the back of `item`'s tube as `soldierId` fired it, from
   * (x, y, z) along `angle` in a cone `length` m long and `arc` rad either side; the wall behind along its axis `wall`
   * m off (-1: none within its length) and the share of it a wall threw back at the shooter (`reflected`, 0..1). The
   * blows, shoves and deafness it dealt follow (`hit`, `status`); `mountId` a mount's (see the header).
   */
  backblast: { soldierId: number; item: string; x: number; y: number; z: number; angle: number; length: number; arc: number; wall: number; reflected: number; mountId?: number };
  // appended (the emplacements: seats and mounts, sim/seats/)
  /**
   * A soldier took seat `seat` of entity `entityId` (`taken`: an MG nest's gunner, a mortar's crew), or left it —
   * `reason` "left" (E), "moved" (to another seat of it), "died", "gone" (it left the game). Where it stands (x, y).
   */
  seat: { soldierId: number; entityId: number; seat: number; taken: boolean; reason: string; x: number; y: number };
  // appended (Phase 6: equipment, sim/supply/)
  /**
   * A crate (the ammo box's `supply` entity, `entityId`, of definition `def`) spent a use on `to` — a soldier it
   * topped up (`stock` "rounds": every gun full again), later a thing (a mortar pit's shells) —; `left` uses remain
   * (0: it is empty, and lingers open). Where the crate is.
   */
  supply: { entityId: number; to: number; def: string; stock: string; left: number; x: number; y: number };
  // appended (Phase 4: the riot shield, sim/melee/shield.ts)
  /**
   * A raised riot shield took a blow: a round stopped on its plate where its line met it, or a blade, a fist or a
   * blast from the front. `soldierId` bears it, `item` is the shield (its look); `source` and `damageType` are the
   * blow's item and damage type, `angle` the way it travelled; (x, y, z) the point on the plate and (nx, ny) the face it
   * struck (out of it); `damage` what the plate took and `hpLeft` what it has left; `broke`: that was the last of it —
   * it shattered, and its bearer carries it no more.
   */
  block: {
    soldierId: number;
    attackerId: number;
    item: string;
    source: string;
    damageType: string;
    x: number;
    y: number;
    z: number;
    nx: number;
    ny: number;
    angle: number;
    damage: number;
    hpLeft: number;
    broke: boolean;
  };
  // appended (Phase 5: the deployables — mines, tripwires, satchels, flares: sim/deployables/)
  /** A mine armed (sim/deployables/mine.ts): its click and blink. `def` its definition, `item` what placed it. */
  mineArmed: { entityId: number; def: string; item: string; owner: number; x: number; y: number; z: number };
  /**
   * A mine was set off (its trigger: `by` the body that did it): it goes off `delay` s later — a bounding charge
   * leaps `bound` m first (0: it goes off where it lies), a tripwire clicks.
   */
  mineTrip: { entityId: number; def: string; item: string; by: number; x: number; y: number; z: number; delay: number; bound: number };
  /** A blow struck a mine (a round, a blast): how much, what is left; at 0 it cooks off where it lies. */
  mineHit: { entityId: number; def: string; attackerId: number; source: string; x: number; y: number; z: number; damage: number; hpLeft: number };
  /** An enemy team found a mine (an enemy of its side saw it close enough): from now on that team knows where it is. */
  mineSpotted: { entityId: number; def: string; team: number; by: number; x: number; y: number };
  /**
   * A soldier tried to place `item` where its kind refuses it (sim/items/deploy.ts): `reason` "too-close" (a mine within
   * another's spacing); (x, y) the spot. Nothing started.
   */
  deployRefused: { soldierId: number; item: string; reason: string; x: number; y: number };
  // appended (Phase 4: the laser rifle, sim/items/beam.ts)
  /**
   * A tick of a beam (`item`: a laser rifle's) that `soldierId` fires: one stretch of it, from (x0, y0, z0) — the
   * muzzle, or (`hop` ≥ 1) the portal it came out of — to (x1, y1, z1), where it ends (`end`): "wall" (a solid's face
   * or top, its outward normal nx, ny, nz, its `surface`), "floor", "body" (`targetId`: a soldier or a dummy — or a
   * raised riot shield's plate, `targetId` its bearer's), "portal" (into one: the next stretch comes out of its other
   * end), "range" (it ran out in the air). `pulse`: what it is on took a pulse this tick; `burning`: it set it
   * burning. A beam that is on is an event every tick; a soldier's beam missing a tick is off.
   */
  beam: {
    soldierId: number;
    item: string;
    x0: number;
    y0: number;
    z0: number;
    x1: number;
    y1: number;
    z1: number;
    hop: number;
    end: "wall" | "floor" | "body" | "portal" | "range";
    targetId: number;
    nx: number;
    ny: number;
    nz: number;
    surface: Surface;
    pulse: boolean;
    burning: boolean;
    mountId?: number;
    /** The mode it fired in (appended: the laser's colours, `ItemDef.modes`' index), for an item that has modes. */
    mode?: number;
  };
  // appended (Phase 7: the drone, sim/drone/)
  /**
   * A drone (`droneId`, of definition `def`; `pilotId` who flies it now, -1 nobody) did something — `what`: "launch"
   * (it spins up and rises: `by` its pilot), "drop" (its clamp let go of a grenade: `projectileId`; `by` the pilot),
   * "empty" (Fire, none left), "home" (let go: it flies back), "descend" (over its spot, coming down), "land" (down
   * and switched off where it rose from), "dock" (back on its station's pad), "pickup" (`by` took it up), "down"
   * (shot down: `by` the attacker), "flat" (its battery), "lost" (its link, out of reach), "crash" (it hit the
   * ground: `by` who brought it down, -1 none), "gone" (a wreck or a drone left lying cleared away). Where it is.
   */
  drone: { droneId: number; def: string; pilotId: number; what: string; by: number; x: number; y: number; z: number; projectileId?: number };
  // appended (the sandbox tools: take control of another soldier, Sim.takeControl)
  /**
   * A sandbox action moved the bot brain: soldier `soldierId` takes the player's commands now (its brain gone), and
   * `fromId`, the body the player left, is its team's bot (a fresh brain).
   */
  control: { soldierId: number; fromId: number };
  // appended (Phase 8: the vehicles, sim/vehicles/)
  /**
   * A blow struck vehicle `entityId` (of definition `def`: its look) — a round, a blast, a crash — after its armour:
   * `damage` hit points taken, `hpLeft`. (x, y, z) where it struck, `angle` the way the blow travelled. `wreck`: it
   * struck a wreck, which takes nothing (the sparks, the clang).
   */
  vehicleHit: {
    entityId: number;
    def: string;
    attackerId: number;
    source: string;
    damage: number;
    hpLeft: number;
    x: number;
    y: number;
    z: number;
    angle: number;
    damageType: string;
    wreck?: boolean;
  };
  /** Vehicle `entityId` got worse: `state` 1 it smokes, 2 it burns (sim/vehicles/types.ts VEHICLE_STATE). */
  vehicleState: { entityId: number; def: string; state: number; x: number; y: number };
  /**
   * Vehicle `entityId` crashed into something at `speed` m/s (the hardest of its tick): `what` a wall, a prop, another
   * vehicle or a wreck (`with` its id), a soldier (`with` its id). Where they touched.
   */
  vehicleCrash: { entityId: number; def: string; x: number; y: number; speed: number; what: string; with: number };
  /**
   * Vehicle `entityId` blew up where it stood, turned `angle`: its explosion's `explode` follows (item: its definition),
   * and a wreck (`entity`) takes its place. `by` who is credited (-1: nobody), with `source`.
   */
  vehicleWrecked: { entityId: number; def: string; x: number; y: number; angle: number; by: number; source: string };
  // appended (Phase 4: the flamethrower, sim/items/stream.ts)
  /**
   * A pulse of a stream of burning fuel: `soldierId` poured `item`'s from its nozzle (x, y, z) along `angle`, aimed
   * to come down `land` m out; its middle ray ended `reach` m out (along the floor) at (ex, ey, ez) on `end` —
   * "ground", "wall", "post", "roof", "ceiling" or "body" — whose surface faces (nx, ny, nz); `fuel` is left in the
   * tank; `patch`: it lit a patch where it came down (its `area` came first). Its `shot` came before it; the bodies
   * it reached took their blows (`hit`) and doses (`status`).
   */
  stream: {
    soldierId: number;
    item: string;
    x: number;
    y: number;
    z: number;
    angle: number;
    land: number;
    reach: number;
    end: string;
    ex: number;
    ey: number;
    ez: number;
    nx: number;
    ny: number;
    nz: number;
    fuel: number;
    patch: boolean;
    mountId?: number;
  };
  // appended (Phase 4: the taser, sim/damage/stun.ts)
  /**
   * A taser's current went into body `targetId` (a soldier, or a body entity) at (x, y, z): its probes struck it
   * (`probes`: their wires run back to `soldierId`, the shooter) or its contacts were driven into it (a drive stun).
   * `hold`: how long the stun holds it (s; 0: it did not take — no soldier, stunned already, numb after one, a
   * shield's plate in the way, or the jolt killed it).
   */
  tase: { soldierId: number; targetId: number; item: string; x: number; y: number; z: number; hold: number; probes: boolean };
  // appended (the playtest round: spawn protection, sim/spawn-guard.ts)
  /**
   * A blow struck soldier `soldierId` while its spawn protection held, and did nothing (a round glances off: the
   * looks' deflect spark): who dealt it, with what, of which damage type, where it struck and the way it travelled.
   */
  deflect: { soldierId: number; attackerId: number; source: string; damageType: string; x: number; y: number; z: number; angle: number };
  // appended (team pings, sim/pings.ts)
  /**
   * Soldier `soldierId` pinged for its side (`team`, its team then: it and its allies see it — sim/pings.ts
   * `pingSeenBy`): ping `pingId` of kind `kind` (PINGS) at (x, y), riding `target` (an enemy its side sees, a thing E
   * acts on; -1: the spot on the ground). It is up in `state.pings` until it goes.
   */
  ping: { pingId: number; soldierId: number; team: number; kind: string; x: number; y: number; target: number };
  /** Soldier `soldierId` pinged too often (sim/pings.ts PING: `burst` in `window` s): nothing was placed — the pinger's soft cue. */
  pingRefused: { soldierId: number; kind: string; x: number; y: number };
  // appended (the freeze grenade, sim/projectiles/burst.ts)
  /**
   * A burst of status `status` went off at (x, y, z) — what `grenadeId` was (its projectile definition `def`), whose
   * (`ownerId`), made by `item` —: every soldier within `radius` m that it reached took `status` for `hold` s; `took`
   * of them did (resisting it, or kept off it, the rest did not). An area it starts says so after it (`area`).
   */
  burst: { grenadeId: number; ownerId: number; x: number; y: number; z: number; radius: number; status: string; hold: number; took: number; item: string; def?: string };
  // appended (Heist's world pieces: noise, sim/noise.ts)
  /**
   * Something made a noise at (x, y, z) that carries `reach` m (sim/noise.ts): `by` the soldier it is put down to
   * (-1: nobody), `source` what made it — an item (a noise maker), a door's or a switch's definition — and `sourceId`
   * its entity (-1: none). Bots within its reach who are not fighting go and look there (heard, never seen:
   * sim/bot-senses.ts); the client draws its ring, out to its reach.
   */
  noise: {
    x: number;
    y: number;
    z: number;
    reach: number;
    by: number;
    source: string;
    sourceId: number;
    /** The share of what stands between that it defies (appended: sim/perception/hearing.ts `loud`; absent: none — walls cut it whole). */
    loud?: number;
    /** How far its sound is still made out by an ear, m (appended: sim/noise.ts `audible`; absent: as far as it carries, and a little). */
    audible?: number;
  };
  // appended (Heist's world pieces: lamps as state, sim/lamps/)
  /**
   * Soldier `soldierId` threw switch `entityId` (of definition `def`: a light switch, a fuse box) at (x, y, z): the
   * lamps on its circuits (`circuit`: their names; "": every lamp) are `on` again, or dark; `count` of them changed
   * whether they burn (a lamp both switched off and cut stays dark until both are undone). `state.lamps` holds each
   * lamp's state (sim/lamps/lamps.ts); the click's `noise` follows.
   */
  lamp: { soldierId: number; entityId: number; def: string; on: boolean; circuit: string; count: number; x: number; y: number; z: number };
  // appended (Heist's world pieces: doors, sim/doors/door.ts)
  /**
   * Door `entityId` (of definition `def`, its tile's centre at x, y) did something, `soldierId` behind it (-1:
   * nobody) — `what`: "open" (its doorway is clear from now, its leaf swinging open), "close" (its leaf starts
   * shut), "shut" (it latched: its tile is wall again — the `tile` event came first), "unlock" (its lock gave to a
   * key or a pick), "locked" (rattled by someone with neither), "blocked" (a body in its doorway: it stays, or
   * swings back, open). `loud`: whoever did it was running (thrown open, slammed). Its `noise` follows.
   */
  door: { entityId: number; def: string; soldierId: number; what: string; loud: boolean; x: number; y: number };
  // appended (Heist: the mode and its objects, sim/heist/)
  /**
   * The heist moved on (sim/heist/; its state, `state.mode.state`, holds the phase, the alarm's clock and the score).
   * `what`, with who did it (`by`, a soldier id; -1: nobody), to whom (`target`; -1), with or to which thing
   * (`entityId`; -1), where (x, y), a number (`value`) and a word (`note`) of its own, and the phase it is in (`phase`:
   * "stealth", "alarm", "caution"; "" in another mode):
   * - "phase": the phase changed to `phase` from `note` — `by` the guard whose clear sight of `target` raised the
   *   alarm (-1, -1: its clock ran out), at the place the thief was last seen; `value` the alarms raised so far;
   * - "sighted": guard `by` clearly saw thief `target` there, a new sight; `value` the times seen so far;
   * - "suspicious": guard `by` noticed something there; `note` says what ("noise", "glimpse", "dark" …);
   * - "safe": `by` opened safe `entityId` (`note` its definition);
   * - "loot": `by` took loot `entityId` up (`note` its definition, `value` what it is worth); "lootDropped": it was
   *   put down, where it lies now — `note` why: "dropped" (its carrier's Drop), "caught", "died", "gone";
   * - "cuffing": guard `by` began to cuff `target`; "caught": he locked them — cuffs `entityId` hold `target` for good;
   * - "won": thief `by` got out through way out `entityId` with the loot (`value` the stars: 1..3); "lost": every
   *   thief is caught (`by` the guard who caught the last one, `target`).
   */
  heist: { what: string; phase: string; by: number; target: number; entityId: number; x: number; y: number; value: number; note: string };
  // appended (Heist: the guards' brain, sim/guards/)
  /**
   * Guard `soldierId`'s alert changed (`Soldier.alert`; sim/guards/alert.ts ALERT) to `level` from `was` — 0 calm,
   * 1 suspicious, 2 alarmed —, and it is looking at (x, y): where it goes to look, where the thief was seen, or (calm
   * again) where it stands. `why` (ALERT_WHY): "glimpse" (a thief half seen: `target`), "noise" (something heard),
   * "dark" (a lamp of its route gone out), "door" (a door it knew shut found open), "sight" (its own clear sight of
   * `target`: the alarm), "alarm" (the alarm another guard raised), "clear" (it found nothing and gives up, or the
   * alarm ran out). `target`: the thief it noticed or saw (a soldier id; -1: none — a noise never says who made it).
   */
  alert: { soldierId: number; level: number; was: number; x: number; y: number; why: string; target: number };
  // appended (jumps: a teleport, a swap of places, a rewind — sim/warp.ts)
  /**
   * Soldier `soldierId` jumped from (x, y) to (x2, y2) in this tick — a jump: nothing glides between the two; it keeps
   * its velocity and its facing. `how` it came about, and `item` what did it: "teleport" (to where what it threw lay:
   * `sourceId` that projectile), "swap" (it changed places with soldier `otherId`, whose own `warp` comes with it;
   * `sourceId` the bolt that struck), "rewind" (back to where it stood `back` s ago with the health it had then:
   * `hp` and `armour`, what it has now; `path`: where it has been since, oldest first, x and y by turns — the way it
   * came back along). An id that does not apply is -1.
   */
  warp: { soldierId: number; how: string; item: string; x: number; y: number; x2: number; y2: number; sourceId: number; otherId: number; back?: number; hp?: number; armour?: number; path?: number[] };
  /**
   * A jump that did not happen: soldier `soldierId`'s `how` by `item`, at (x, y, z) — where it would have landed, or
   * where what carried it ended. `reason`: "no-room" (no room for a body there, nor near enough), "miss" (a swap's bolt
   * struck no soldier: (nx, ny, nz) the normal of what it struck; all 0: in the air, its range run out), "seated" (one
   * of the two sits in something), "gone" (the soldier it was for is dead or has left), "empty" (a rewind with no
   * past to go back to yet), "charging" (what would do it has not its charge back yet). Nothing moved.
   */
  warpFail: { soldierId: number; how: string; item: string; reason: string; x: number; y: number; z: number; nx: number; ny: number; nz: number };
  // --- appended (forces: sim/forces/forces.ts)
  /**
   * A force holds from now: entity `sourceId` (a projectile of `def`, thrown from `item` by `ownerId`) holds its field
   * round itself — of `kind` ("pull"), reaching `radius` m — where it is now, and wherever it goes, for `time` s if
   * nothing ends it sooner (-1: until it is gone).
   */
  field: { sourceId: number; ownerId: number; item: string; def: string; kind: string; x: number; y: number; z: number; radius: number; time: number };
  /** The field entity `sourceId` held is over, where it was then (what it does as it goes — a blast — says so itself). */
  fieldEnd: { sourceId: number; ownerId: number; item: string; x: number; y: number; z: number };
  // appended (the elements: chain targeting — sim/damage/chain.ts)
  /**
   * A current arced on from one body to the next (a chain's jump `jump`: 1 the first): soldier `soldierId`'s, by
   * `item`; from (x0, y0, z0) on body `fromId` to (x1, y1, z1) on body `targetId` (`targetKind`: "soldier",
   * "dummy" …). `damage` it dealt there, `hold` s its stun holds (0: it did not take, or the body is no soldier), `wet`
   * how wet the ground it crossed is (0..1: it reached further for it). `blocked`: a raised shield's plate took it.
   */
  arc: { soldierId: number; item: string; fromId: number; targetId: number; targetKind: string; x0: number; y0: number; z0: number; x1: number; y1: number; z1: number; jump: number; damage: number; hold: number; wet: number; blocked: boolean };
  // appended (the elements: a gust — sim/items/gust.ts)
  /**
   * A gust of wind left soldier `soldierId`'s `item` (a fan's beat): a cone from (x, y, z) along `angle`, `arc` rad
   * either side, `length` m long. What it moved: `soldiers`, loose things (`loose`: their `push` events follow) and
   * `areas` (clouds blown along, fires fanned).
   */
  gust: { soldierId: number; item: string; x: number; y: number; z: number; angle: number; arc: number; length: number; soldiers: number; loose: number; areas: number; mountId?: number };
  // appended (Buildings: sim/build/)
  /**
   * Building `entityId` (of definition `def`, its centre at x, y, facing `angle`) did something, soldier `by` behind
   * it (-1: nobody) — `what`: "site" (its first planks are down: a site, from this moment a thing in the world),
   * "built" (it stands whole, and works from now on), "repaired" (a wrench has made it whole again, its head too),
   * "dismantled" (a wrench took it down, or cancelled its site: it is gone, no wreck), "on" and "off" (its switch
   * was thrown), "lit" (its lamp has warmed up to full), "dark" (its lamp has gone out: switched off, shot out or
   * without power), "head" (its head broke: a lamp shot out — the mast stands). `value`: how far it is built, 0..1.
   */
  building: { entityId: number; def: string; what: string; by: number; x: number; y: number; angle: number; value: number };
  /**
   * A blow landed on building `entityId` at (x, y, z), travelling along `angle`: what it took (after its armour:
   * `damage`, 0 for a friend's without friendly fire) and what it has left (`hpLeft`); `head`: it struck its head (a
   * lamp: `hpLeft` is the head's then). The client's sparks, splinters and clangs.
   */
  buildingHit: { entityId: number; def: string; attackerId: number; source: string; damage: number; hpLeft: number; x: number; y: number; z: number; angle: number; damageType: string; head: boolean };
  /**
   * Building `entityId` came down where it stood (`progress`: how far it was built — a site's wreck is a smaller
   * heap), brought down by `by` with `source` (-1, "": nobody's). Its `entityEnd` ("wrecked"), its explosion's
   * `explode` when it has one, and its ruin's `entity` follow.
   */
  buildingWrecked: { entityId: number; def: string; x: number; y: number; angle: number; by: number; source: string; progress: number };
  /**
   * Soldier `soldierId` pressed Fire to put building `def` up at (x, y) and could not: `reason` — "off" (the match
   * does not allow building), "cap" (it has as many standing as it may), "ground" (not on this ground: a roof over
   * it, the wrong floor), "no-room" (a wall, a prop, a body or a hull in the way), "too-close" (to another building).
   */
  buildRefused: { soldierId: number; def: string; reason: string; x: number; y: number };
  // --- appended (what is called down out of the sky: sim/items/call.ts)
  /**
   * Soldier `soldierId` tried to call what `item` calls down on (x, y), and could not: `reason` "range" (further off
   * than it reaches, or off the map), "unseen" (not a point it sees). Nothing started, nothing was used.
   */
  callRefused: { soldierId: number; item: string; reason: string; x: number; y: number };
  // --- appended (a blade that drinks: sim/melee/leech.ts)
  /**
   * A blow of soldier `soldierId`'s `item` took `taken` of body `targetId`'s health (`targetKind`: "soldier",
   * "dummy" …) where it landed, at (x, y, z), and its wielder got `healed` of it back (0: it was at full health, or
   * the heal was cancelled). Its `hit` and its `heal` came before it.
   */
  leech: { soldierId: number; targetId: number; targetKind: string; item: string; taken: number; healed: number; x: number; y: number; z: number };
  // --- appended (plates that reflect: sim/melee/reflect.ts)
  /**
   * Soldier `soldierId`'s plate (shield `item`) threw back what met its face at (x, y, z): `what` "round" (a
   * hitscan round of `source`, fired by `attackerId`) or "projectile" (one launched by `attackerId` from `source`).
   * It came along `angle` and left along `out`, mirrored about (nx, ny); its `bounce`-th reflection (1: the first).
   * `damage`: what throwing it back cost the plate, `hpLeft` what it has left, `broke`: it shattered doing it.
   */
  reflect: { soldierId: number; attackerId: number; item: string; source: string; what: string; x: number; y: number; z: number; nx: number; ny: number; angle: number; out: number; bounce: number; damage: number; hpLeft: number; broke: boolean };
  // appended (light and shadow: darkness and the light that burns it — sim/areas/swallow.ts)
  /**
   * A searing light burnt a hole through area `areaId` (of `def`: one that swallows light) at (x, y), `radius` m wide:
   * `item`'s light (a column of sunlight, a spirit's glow), `owner`'s. One every beat it stands in it; the area
   * shrinks as it is worn away, and its end ("burnt") is its `areaEnd`.
   */
  sear: { areaId: number; def: string; item: string; owner: number; x: number; y: number; radius: number };
  // appended (light and shadow: a veil — sim/veil.ts)
  /**
   * Soldier `soldierId`'s veil (worn `item`) gathered whole (`on`), or broke (not `on`) where it stands — `why`:
   * "light" (light fell on it), "stand" (it got up), "move" (it went too fast), "shot" (it fired, swung or threw),
   * "gone" (it no longer wears one, sits in something, or is dead).
   */
  veil: { soldierId: number; item: string; on: boolean; why: string; x: number; y: number };
  // --- appended (what each client may know: sim/interest/ — the two a server's filter makes; the sim never emits them)
  /**
   * Something happened where this player does not see it, and it hears it: the sound of event `of`, from (x, y, z) —
   * a blast out of sight, a door round a corner, a grenade's bounce. `event` is that event's own fields as the ear
   * knows them: who did it is nobody (-1), and what only eyes would tell is left at rest. The audio plays it and the
   * HUD rings it from there; nothing is drawn for it. (A shot, a step or a reload heard so is a `sound` instead:
   * sim/sounds.ts `heardOf` — the very record a decoy makes, so the two cannot be told apart.)
   */
  heard: { of: string; x: number; y: number; z: number; event: object };
  /**
   * A body died where this player neither saw nor owned it: what everyone is told of a death — who, by whom, with
   * what (the kill feed's row) — and nothing of where. A player who saw it gets the `death` itself instead.
   */
  kill: { victimId: number; victimKind: BodyKind; killerId: number; source: string; headshot: boolean; damageType?: string; assisterId?: number; flashAssist?: boolean };
}

export type SimEventType = keyof SimEventMap;

/** Discriminated union of all events, for logs, replays and tests. */
export type SimEvent = { [K in SimEventType]: { type: K } & SimEventMap[K] }[SimEventType];

// appended (the sim's state, M3.7: events after the step — sim/sim.ts `emit`, core/events.ts)
/**
 * When an event happened: the tick — an action's events carry the tick the action takes effect on (sim/actions.ts):
 * the one to come, when it was dispatched between two ticks — and its number among the events of that tick, from 0, in
 * the order they were emitted. The sim stamps every event it emits; a listener gets the stamp as its second argument
 * (it may ignore it), beside the event's fields, which stay exactly what was emitted.
 */
export type { EventStamp } from "../core/events";

/** An event with its stamp in one record: what a recorder keeps and a server sends (no event's own field is named `type`, `tick` or `seq`). */
export type StampedEvent = SimEvent & { readonly tick: number; readonly seq: number };
