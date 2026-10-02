/**
 * Item looks (docs/design/foundation.md §3.10, F7; work package P7a):
 * everything a player sees and hears of an item, found by the item's id in
 * the client — the model it is drawn with and how the rig holds, reloads and
 * cycles it, what its shots, rounds and casings look like, what it sounds
 * like, its icon. The systems (effects, audio, the rig, the HUD and the kill
 * feed) read a look's styles and numbers; none of them names an item
 * (tests/looks-lint.test.ts). A new item ships with its look in its family's
 * file (item-looks-<family>.ts) and one line in index.ts.
 *
 * Looks are plain data in registries (sim/registry.ts: append-only, deep-
 * frozen, no functions), like the sim's definitions; the styles they name are
 * the systems' code (FIRE_STYLES, the rig's HOLDS and reload keys, the synth's
 * recipes).
 */
import type { RGB } from "../../core/math";
import type { ItemId } from "../../sim/items/types";
import type { SplashLook } from "../wall-splash";
import type { BoltLook, FieldLook, WarpLook } from "./types-jumps";
import type { ElementLooks } from "./element-looks";
import type { FallLook, NatureLooks } from "./types-nature";

// A jump's look, a bolt's and a field's (types-jumps.ts), under their names here.
export type { BoltLook, FieldLook, GhostLook, WarpLook } from "./types-jumps";
// What nature and death show for an item, what comes down out of the sky and its crater (types-nature.ts).
export type { CallLook, CraterLook, FallLook, LeechLook, MirrorLook, NatureLooks } from "./types-nature";
import type { LightLooks } from "./light-looks";

/** A model (P7b's parts atlas, client/looks/model-*.ts; before it, the weapon shader's hand-written looks). */
export type ModelId = string;
/** An icon in ICONS: an SVG path in the kill feed's 64 × 20 frame. */
export type IconId = string;

/**
 * How the rig holds it (client/rig/holds.ts HOLDS): rifles grip and foregrip, the pistol two hands, a blade and a
 * grenade the right hand; a machine gun low on its sling, braced (`lmg`); a minigun at the hip, the off hand on its
 * carrying handle (`hip`); a chainsaw low in both hands, the bar forward (`saw`).
 */
export type HoldStyleId = "rifle" | "pistol" | "blade" | "grenade" | "lmg" | "hip" | "saw";
/**
 * How the rig reloads it (client/rig/reloads.ts), from its model's anchors:
 * a magazine at a rifle's tilt with the off hand on the charging handle, at a
 * pistol's, or with the firing hand working a bolt (`bolt-right`); shells
 * into a tube one by one, then the pump; nothing; a revolver's cylinder
 * swung out, emptied, loaded from a speedloader and snapped shut (`cylinder`:
 * a magazine's stages, the model's cylinder hidden while it is out); a machine
 * gun's belt box (`belt-box`: the feed cover raised, the box off and a full one
 * on, the belt laid in, the cover slammed shut — client/rig/reload-belt.ts); a
 * launcher's round fetched from the back and pushed into its muzzle, the
 * hammer cocked (`muzzle`: client/rig/reload-muzzle.ts); a taser's cartridge pulled off its front and a fresh one
 * pushed on (`cartridge`: client/rig/reload-cartridge.ts).
 */
export type ReloadStyleId = "mag-rifle" | "mag-pistol" | "bolt-right" | "shell-tube" | "none" | "cylinder" | "belt-box" | "muzzle" | "refuel" | "cartridge";
/** The action worked after each shot (the rig's keys and the audio's cycle sound): a pump, a bolt. */
export type CycleStyleId = "pump" | "bolt";
/**
 * What its Fire looks like (FIRE_STYLES, client/looks/fire-styles.ts): `suppressed` is a gun through a can; `minigun`
 * a stream of rounds; `energy` a launcher of energy bolts (the portal gun: no flash, casing or smoke of its own; its
 * bolt and its splash are its projectile's look, client/looks/portal/); `projectile` a launcher's round (its look's
 * `launcher`: the flash, the backblast). Phase 6: `consume` (a bandage, a medkit: used up over a channel), `deploy`
 * (an ammo box put down), `none` (worn equipment: nothing fires). Phase 4: `saw` a blade that runs (a chainsaw: it
 * cuts, it does not swing); `shield` worn equipment whose blow is a shove (a riot shield's bash); `beam` a continuous
 * beam (a laser rifle: its look's `beam`, client/systems/beams.ts — no flash, casing or tracer of its own); `taser` a
 * taser's probes on their wires (its look's `wires`, client/systems/taser.ts: the wires, the current's arcs). Heist:
 * `restrain` a restraint put on an enemy over a channel (handcuffs: nothing fires). Arcana: `thrown-blade` a blade
 * whose Fire throws it and whose Alt stabs (a rift dagger): it flies as a throw, swings and strikes as a blade;
 * `call` something called down out of the sky over a channel (a scroll: its look's `call`,
 * client/systems/arcana/call-fx.ts — nothing leaves the hand).
 */
export type FireStyleId = "gun" | "shotgun" | "melee" | "throw" | "suppressed" | "minigun" | "energy" | "projectile" | "consume" | "deploy" | "none" | "saw" | "shield" | "beam" | "stream" | "taser" | "restrain" | "thrown-blade" | "gust" | "build" | "call" | "sustain";
/** The sound of raising it: a rifle's sling and rattle, a pistol's holster, a blade's shing, a grenade off the belt. */
export type DrawSoundId = "rifle" | "pistol" | "blade" | "grenade";
/** What its casings are (the audio's tinkle): brass, a shotgun hull, none. */
export type CasingSoundId = "brass" | "shell" | "none";
/** A thrown one striking things: a solid body's clack, a hollow canister's ring over it, a blade's steel singing. */
export type BounceSoundId = "solid" | "hollow" | "blade";
/**
 * The reload's last stage (a bolt, a slide, a charging handle), as heard: the charging handle, the slide released,
 * the pump or bolt cycled, a revolver's cylinder shut, a machine gun's feed cover slammed down (`cover`).
 */
export type BoltSoundId = "handle" | "slide" | "cycle" | "cylinder" | "cover";
/**
 * What a toggle sounds like and how the hands work it (the rig): a fire selector's click, a suppressor screwed on or
 * off, a riot shield brought up off the back.
 */
export type ToggleStyleId = "selector" | "suppressor" | "shield";
/** How the rig swings a blade (client/rig/swings.ts): the knife's slash and stab, a machete's wide sweep and overhead chop, a shield's shove, a sword's sweep and lunge. */
export type SwingStyleId = "knife" | "machete" | "bash" | "sword";
/**
 * What a swing sounds like (audio/synth-melee.ts): a knife's whoosh, a machete's heavier sweep, a shield's shove; a
 * taser's arc across its electrodes (a drive stun: audio/synth-taser.ts).
 */
export type SwingSoundId = "knife" | "machete" | "bash" | "arc";

/** What a charge sounds like as it builds: a revolver's hammer drawn back. */
export type ChargeSoundId = "hammer";
/**
 * What a launch sounds like (its `launch` event): a portal bolt leaving the gun's emitter (audio/synth-portal.ts); a
 * rocket's whoosh-bang and roar, a grenade launcher's thunk and puff (audio/synth-launchers.ts); a bolt of the jump
 * its item makes (`bolt`: its `warp` sound's own launch, audio/synth-warp.ts).
 */
export type LaunchSoundId = "portal" | "rocket" | "thump" | "mortar" | "taser" | "bolt";
/** How a launcher's reload sounds (audio/synth-launchers.ts): a rocket slid into the tube, 40 mm rounds into a cylinder. */
export type LoadSoundId = "rocket" | "cylinder";
/**
 * What using it sounds like (audio/synth-equipment.ts, Phase 6): a bandage's rip and wrap, a medkit's zip and
 * clicks, an ammo box's latches and rattle (put down, and each time a friend takes rounds from its crate).
 */
export type UseSoundId = "bandage" | "medkit" | "crate";
/**
 * What wearing it sounds like: a gas mask's rubber pulled on and its breathing, night vision's power whine, thermal
 * goggles' core humming up and their shutter's clack.
 */
export type WearSoundId = "mask" | "goggles" | "thermal";

/** A tweak to its hold's grip spot (m, in the aim frame): a longer gun sits a little further forward and up. */
export interface HoldOffset {
  readonly forward: number;
  readonly up: number;
}

/** A gun's shots (the `gun` and `shotgun` fire styles): today's GUN_LOOK entry. */
export interface GunLook {
  /** Muzzle flash sprite half-width (m) and forward stretch. */
  readonly flash: number;
  readonly stretch: number;
  /** Flash light: power (× the warm colour) and reach (m). */
  readonly light: number;
  readonly reach: number;
  /** Camera kick back along the shot (m) and shake trauma, for the local player. */
  readonly kick: number;
  readonly shake: number;
  /**
   * Casing: half-width, stretch (length), albedo; seconds after the shot it flies (pump, bolt: at its cycle style's
   * reference cycle, stretched by the gun's own — client/looks/cycle.ts).
   */
  readonly casing: { readonly width: number; readonly stretch: number; readonly color: RGB; readonly delay: number } | null;
  /** Magazine dropped on a reload (half-width, stretch; appended: its albedo, a dark steel one's when absent), or null (shells). */
  readonly mag: { readonly width: number; readonly stretch: number; readonly color?: RGB } | null;
  /** Muzzle smoke puffs. */
  readonly smoke: number;
  /** Tracer half-width (m) scale. */
  readonly tracer: number;
  /** How its round's exit wound sprays the wall behind a body (client/wall-splash.ts). */
  readonly splash: SplashLook;
  // appended (the Phase 3 arsenal)
  /**
   * A wide burst (a shotgun's blast): `tongues` more flames fanned either side of the shot, out to `spread` rad,
   * each `size` × the flash (none when absent: a rifle's single star).
   */
  readonly burst?: { readonly tongues: number; readonly spread: number; readonly size: number };
  // appended (Phase 3: the revolver)
  /** Empties that fall all at once on a reload (its `magOut`) out of where its port anchor is: a revolver's cylinder. */
  readonly dump?: { readonly count: number; readonly width: number; readonly stretch: number; readonly color: RGB };
  // appended (Phase 3: the heavies)
  /**
   * Its barrel glows after a long burst (client/barrels.ts): the heat each shot adds and what it loses a second (a
   * shown heat, 0..1: a box of a hundred rounds brings a machine gun's barrel to a dull red). An item that heats in
   * the sim (the M134) shows the sim's heat instead.
   */
  readonly glow?: { readonly perShot: number; readonly cool: number };
  /** A belt's links, thrown down and forward out of the gun with every `every`-th shot (half-width, stretch, albedo). */
  readonly links?: { readonly every: number; readonly width: number; readonly stretch: number; readonly color: RGB };
}

/**
 * A thrown one: its model in flight, rolling and at rest (client/renderers/projectile.ts), the arc predicted while
 * it is held and the trail behind it (client/systems/effects-grenades.ts).
 */
export interface GrenadeLook {
  /** How much larger than life its model is drawn in the world (it reads from the camera's height). */
  readonly scale: number;
  /**
   * Its sprite before it had a model (render/glsl/entity-grenade.ts: 0 a frag, 1 a flashbang, 2 a smoke canister),
   * drawn half length × radius (m) — the arsenal scenario's originals; the trail flies at `radius`.
   */
  readonly half: number;
  readonly radius: number;
  readonly shader: number;
  /** The predicted arc's dots (HDR), and the faint trail behind it in flight. */
  readonly arc: RGB;
  readonly trail: RGB;
  /** The ring where the predicted arc ends (m). */
  readonly ring: number;
  // appended (Phases 4–5: fire and gas, client/systems/throwables-fx.ts)
  /** A burning rag in its neck (a Molotov's): lit once the pin is pulled, burning in the hand and in flight. */
  readonly wick?: WickLook;
  /** It breaks where it lands (a bottle): glass flying, its fuel splashed and catching with a whoomph. */
  readonly shatter?: ShatterLook;
  /** It vents its cloud (a gas canister): a hissing jet out of its top while the cloud swells, the canister lying under it. */
  readonly vent?: VentLook;
  // appended (the freeze grenade, client/systems/cryo-fx.ts)
  /** It bursts with cold (its `burst` event): a white-blue flash, ice shards and crystals, a ring of vapour rolling out low. */
  readonly burst?: BurstLook;
  // appended (Heist's world pieces: the noise maker, client/renderers/projectile.ts)
  /**
   * It lies where it went off, spent, for this long (s) — a noise maker rattling on the floor, then lying still —
   * shaking for the first `shake` s of it.
   */
  readonly husk?: { readonly time: number; readonly shake: number };
  // appended (a thrown thing with a blast of its own look: a void pearl's pop)
  /** Its blast (the `explode` of what it carries), as an HE's scaled (client/systems/effects-blasts.ts); an HE's when absent. */
  readonly blast?: BlastLook;
}

/**
 * A burst of cold (a freeze grenade's, client/systems/cryo-fx.ts): a sharp white-blue flash and its light, shards of
 * ice flung out glinting and skittering, crystals twinkling in the air, and a ring of cold vapour rolling out low
 * over the ground from where it went off.
 */
export interface BurstLook {
  /** The flash: its light (HDR) and reach (m), how long it lasts (s); its glow for the bloom (HDR) and size (m). */
  readonly light: RGB;
  readonly reach: number;
  readonly time: number;
  readonly glow: RGB;
  readonly size: number;
  /** Shards of ice flung out: how many, their colour (albedo), how hard they fly (m/s). */
  readonly shards: number;
  readonly ice: RGB;
  readonly speed: number;
  /** Crystals glinting in the air round it: how many, their glint (HDR). */
  readonly crystals: number;
  readonly glint: RGB;
  /** The ring of cold vapour: puffs, their colour (lit albedo), how far it rolls out (m) and how long a puff lives (s). */
  readonly puffs: number;
  readonly vapour: RGB;
  readonly roll: number;
  readonly life: number;
}

/** A burning rag (a Molotov's wick): where its tip is on the model (its frame), its flame's size and colour, its light. */
export interface WickLook {
  /** The rag's tip on the model (m, the model's frame: x forward along the neck, z up). */
  readonly at: { readonly x: number; readonly y: number; readonly z: number };
  /** The flame's size (m) and its brightness (HDR). */
  readonly size: number;
  readonly bright: number;
  /** Its light: colour (HDR) and reach (m); by day a third of it. */
  readonly light: RGB;
  readonly reach: number;
}

/** A bottle breaking (on its area's start): glass shards thrown off, fuel splashed out, the whoomph of it catching. */
export interface ShatterLook {
  /** Shards of glass, their colour (albedo), how hard they fly (m/s). */
  readonly shards: number;
  readonly glass: RGB;
  readonly speed: number;
  /** Drops of burning fuel splashed out. */
  readonly drops: number;
  /** The whoomph: the fireball's size (m), its flash light (HDR) and reach (m). */
  readonly whoomph: number;
  readonly light: RGB;
  readonly reach: number;
}

/** A canister venting its cloud: how long its jet runs (s), its colour (lit), how fast it pours out (puffs a second), how far it reaches (m). */
export interface VentLook {
  readonly time: number;
  readonly color: RGB;
  readonly rate: number;
  readonly reach: number;
}

/**
 * One gun's shot (PLAN §3 "Shot": transient, body, thump, tail), synthesized
 * by audio/synth-guns.ts: a parameter set, so a new gun is a new voice, not a
 * new recipe.
 */
export interface ShotVoice {
  /** The supersonic / muzzle crack: high-passed noise, a few ms. */
  readonly crack: { readonly freq: number; readonly decay: number; readonly gain: number; readonly doubled?: boolean };
  /** The bang: band-passed noise sweeping down. */
  readonly body: { readonly freq: number; readonly to: number; readonly q: number; readonly decay: number; readonly gain: number };
  /** The low punch: a sine dropping in pitch. */
  readonly thump: { readonly f0: number; readonly f1: number; readonly decay: number; readonly gain: number };
  /** Air and ground answering: low-passed brown noise. */
  readonly tail: { readonly freq: number; readonly to: number; readonly decay: number; readonly gain: number };
  /** A second, later roll of the tail (a sniper's thunder). */
  readonly roll?: { readonly at: number; readonly freq: number; readonly decay: number; readonly gain: number };
  /** The action cycling right after the shot (bolt carrier, slide). */
  readonly action?: { readonly at: number; readonly freq: number; readonly gain: number };
}

/** What it sounds like (audio/cues.ts places the cues, the synth-*.ts recipes read this). */
export interface SoundLook {
  /** Its shot (guns). */
  readonly shot?: ShotVoice;
  /**
   * The action it works after each shot, heard `cycleDelay` s after it — at its style's reference cycle: a gun that
   * cycles slower or quicker is heard later or sooner (client/looks/cycle.ts), as its hands and casing are.
   */
  readonly cycle?: CycleStyleId;
  readonly cycleDelay?: number;
  /** Its casings (none when absent), landing `casingDelay` s after the shot. */
  readonly casing?: CasingSoundId;
  readonly casingDelay?: number;
  /** Reload foley: `light` raises its clicks' pitch (a pistol's small parts); `bolt` is its last stage. */
  readonly reload?: { readonly light: number; readonly bolt: BoltSoundId };
  readonly draw: DrawSoundId;
  /** How loud it clatters when it falls to the floor (1 when absent: a long gun). */
  readonly clatter?: number;
  /** Thrown: what it sounds like striking things. */
  readonly bounce?: BounceSoundId;
  // appended (the Phase 3 arsenal)
  /** Its own pump or bolt: `pitch` × the cycle's frequencies (a light bolt higher), `weight` × its low knocks (1, 1 when absent). */
  readonly cycleTone?: { readonly pitch: number; readonly weight: number };
  // appended (Phase 3: the item mechanics' sounds)
  /** A charge building (its `charge` event's start): a revolver's hammer. */
  readonly charge?: ChargeSoundId;
  /** A toggle (a fire selector's click; a suppressor's thread, then its seat). */
  readonly toggle?: ToggleStyleId;
  // appended (Phase 3: the heavies)
  /**
   * A gun that spins (the M134): its motor's whine and the roar of its stream are loops the audio director drives
   * from the spin and the firing (audio/spin-loops.ts) — it has no `shot`: one voice a round would drown the rest.
   */
  readonly spin?: SpinVoice;
  /**
   * What an overheat sounds like (its `overheat` event): the steam's hiss as it locks, a tick as it frees; a laser's
   * `vent` — a warning chirp, the vent's pressurised jet of steam and the fins ticking as they cool, the charge's
   * chime as it frees.
   */
  readonly overheat?: "steam" | "vent";
  // appended (the portal gun)
  /** What a launch of it sounds like (its `launch` event; a gun's shot is its `shot`): a portal bolt's zap, a rocket's whoosh-bang, a 40 mm's thunk. */
  readonly launch?: LaunchSoundId;
  // appended (Phase 5: the launchers)
  /** Its reload's own sounds (a launcher's): its stages heard as a rocket or 40 mm rounds going in. */
  readonly load?: LoadSoundId;
  // appended (Phase 6: equipment)
  /** Using it (its channel, and what it does: `use`, `deploy`, a crate's `supply`). */
  readonly use?: UseSoundId;
  /** Wearing it (its worn toggle, and while it is on). */
  readonly wear?: WearSoundId;
  // appended (Phase 4: melee)
  /** Its swing's whoosh (a `melee` event): a knife's when absent. */
  readonly swing?: SwingSoundId;
  /** An engine that runs while it is in hand (audio/engine-loops.ts: a chainsaw's putter and scream). */
  readonly engine?: EngineVoice;
  /** What blows sound like on it (a `block` event): a riot shield's thunk and ping. */
  readonly block?: "shield";
  // appended (Phase 5: the deployables; fire and gas)
  /**
   * What its pin is (the `pin` event): a flare's striker catching (its fizz), a satchel's arming switch, a Molotov's
   * lighter flicked and its rag catching; a pin pulled when absent.
   */
  readonly pin?: "strike" | "switch" | "lighter";
  // appended (Phases 4–5: fire and gas, audio/synth-fire.ts, audio/stream-loops.ts)
  /**
   * It breaks where it lands (its area's start): a bottle's glass bursting and the fuel catching with a whoomph;
   * (appended) a flask's glass and the ground freezing over (`ice`); a lantern's glass and the dark pouring out of it,
   * the air going with the light (`dark`: audio/synth-light.ts).
   */
  readonly shatter?: "bottle" | "ice" | "dark";
  /** It vents its cloud (its area's start): a gas canister's pop and harsh hiss. */
  readonly vent?: "gas";
  // appended (Phase 5: the freeze grenade, audio/synth-frost.ts)
  /** It bursts with cold (its `burst` event): a crystalline crack and the hiss of the vapour; (appended) with water: a slap, a wash of spray, its drops. */
  readonly burst?: "frost" | "water";
  // appended (Heist's world pieces: the noise maker, audio/synth-fixtures.ts)
  /** The noise it makes where it lands (its `noise` event): a wind-up clacker's rattle. */
  readonly noise?: "rattle";
  /** A stream's loops (a flamethrower): the pilot's hiss while in hand, the roar while it pours, the tail as it stops. */
  readonly stream?: StreamVoice;
  // appended (Phase 4: the laser rifle)
  /** A beam's loops while it is on (audio/beam-loops.ts): its charge hum, its crackle, the sizzle where it burns. */
  readonly beam?: BeamVoice;
  // appended (jumps: the sim's `warp` and `warpFail` by this item — audio/synth-warp.ts)
  /**
   * What a jump it makes sounds like: a rift torn open and shut (`rift`: a dagger's), two places changing hands
   * (`swap`), time run back (`rewind`).
   */
  readonly warp?: WarpSoundId;
  // appended (forces)
  /** The field what it throws holds (its `field` and `fieldEnd` events): the air drawn out of the place, and let go. */
  readonly field?: FieldSoundId;
}

/** How a jump sounds (audio/synth-warp.ts). */
export type WarpSoundId = "rift" | "swap" | "rewind";
/** What a field it holds sounds like (the `field` cue, audio/synth-field.ts): a void pearl's pull. */
export type FieldSoundId = "void";

/**
 * A beam's loops (audio/beam-loops.ts), the director's while the beam is on: at the emitter a hum that charges up
 * from `hum.from` to `hum.to` Hz as it comes on, a crackling buzz of energy over it (noise in a band round
 * `crackle.freq`, broken up `crackle.rate` times a second); where it burns, a sizzle (hiss round `sizzle.freq`,
 * spitting) — louder on a body. Levels are each part's at full.
 */
export interface BeamVoice {
  readonly hum: { readonly from: number; readonly to: number; readonly gain: number };
  readonly crackle: { readonly freq: number; readonly rate: number; readonly gain: number };
  readonly sizzle: { readonly freq: number; readonly gain: number };
}

/**
 * A continuous beam (the `beam` fire style: client/systems/beams.ts on the sim's `beam`): a white-hot core in a
 * coloured glow, the light it throws along its length (a line light: render/glsl/common.ts `lightFrom`), its glow in
 * smoke, dust and mist, the emitter's glow, and where it strikes — sparks, a molten spot cooling into a scorch.
 */
export interface BeamLook {
  /** The glow's colour and the core's (linear HDR): the core runs white-hot. */
  readonly color: RGB;
  readonly core: RGB;
  /** Half widths (m): the core, and the glow round it. */
  readonly width: number;
  readonly glow: number;
  /** The light along it (HDR) and how far from it it reaches (m); the light where it strikes (HDR, m). */
  readonly light: RGB;
  readonly reach: number;
  readonly splash: RGB;
  readonly splashReach: number;
  /** How fast both fall off with distance (LightInput.falloff: higher keeps it closer to the beam). */
  readonly falloff: number;
  /** The emitter's glow at the muzzle (half size, m). */
  readonly muzzle: number;
  /** Sparks a second where it burns a wall; the molten spot's half size (m) and seconds to cool to a scorch. */
  readonly sparks: number;
  readonly spot: number;
  readonly cool: number;
  /** How much its glow thickens in smoke, dust and mist (× the medium's density). */
  readonly scatter: number;
  // appended (the laser's colours)
  /** The white heat of a spot it burns, tinged with its colour (HDR; hot metal's own white when absent). */
  readonly molten?: RGB;
}

/**
 * A flamethrower's loops (audio/stream-loops.ts): the pilot light's soft hiss and flutter while it is in hand; while
 * it pours, a roar — low rumbling noise and a breathy whoosh in a band, a crackle of burning fuel over it —, and as it
 * stops, the roar falling away into a sputter.
 */
export interface StreamVoice {
  /** The pilot's hiss: its band (Hz) and level. */
  readonly pilot: { readonly freq: number; readonly gain: number };
  /** The roar: its low rumble's cutoff (Hz), its whoosh's band (Hz, Q), its level. */
  readonly roar: { readonly low: number; readonly freq: number; readonly q: number; readonly gain: number };
  /** The crackle over it: pops a second and their level. */
  readonly crackle: { readonly rate: number; readonly gain: number };
}

/**
 * A spinning gun's loops (audio/spin-loops.ts): the motor whining up and down with the spin, and while it fires a
 * buzz-saw roar — noise pulsed at its rate of fire, a low punch at the same rate, the brass and links pouring out.
 */
export interface SpinVoice {
  /** The motor's whine: its pitch from a stand to full spin (Hz), and its level at full spin. */
  readonly whine: { readonly from: number; readonly to: number; readonly gain: number };
  /** The roar: rounds a second (the buzz), the noise band's centre (Hz), its width (Q), its level. */
  readonly roar: { readonly rate: number; readonly freq: number; readonly q: number; readonly gain: number };
  /** The low punch under the roar: its pitch (Hz) and level. */
  readonly thump: { readonly freq: number; readonly gain: number };
  /** The brass and links pouring out: the clinks' band (Hz) and level. */
  readonly brass: { readonly freq: number; readonly gain: number };
}

/**
 * A launcher's round leaving it (the `projectile` fire style: client/systems/effects-launchers.ts on the sim's
 * `launch` and `backblast`): the flash and its light, the kick, the smoke, and the backblast's cloud. (Its sound is
 * its SoundLook's `launch`.)
 */
export interface LauncherLook {
  /** The flash out of its muzzle: half-width (m) and forward stretch; its light: power (× the warm colour) and reach (m). */
  readonly flash: number;
  readonly stretch: number;
  readonly light: number;
  readonly reach: number;
  /** Camera kick back along the shot (m) and shake trauma, for the local player. */
  readonly kick: number;
  readonly shake: number;
  /** Puffs of smoke out of the muzzle. */
  readonly smoke: number;
  /**
   * Its backblast's cloud (on the sim's `backblast`): `dust` puffs raised off the ground and `smoke` billowing out
   * behind along the cone, `flame` tongues out of the tube's end, the flash's light behind it (power).
   */
  readonly backblast?: { readonly dust: number; readonly smoke: number; readonly flame: number; readonly light: number };
}

/**
 * What flies (PROJECTILE_LOOKS, by a projectile definition's id: client/looks/projectile-looks.ts): its model
 * pointing along its flight (client/renderers/flying.ts), a rocket's motor — flame, light and a long smoke trail
 * drifting on the wind (client/systems/projectiles.ts) —, a faint trail, and how big its blast looks.
 */
export interface ProjectileLook {
  /** The projectile definition it dresses. */
  readonly id: string;
  /** Its model in flight, x along its flight; before `folded.until` s of flight, `folded.model` (a rocket's fins still folded). */
  readonly model: ModelId;
  readonly folded?: { readonly model: ModelId; readonly until: number };
  /** How much larger than life it is drawn (it reads from the camera's height). */
  readonly scale: number;
  /** How fast it turns about its axis in flight (rad/s): a rocket's spin. */
  readonly spin: number;
  /** A rocket's motor while it burns, and the smoke it leaves. */
  readonly motor?: MotorLook;
  /** A faint glowing trail behind it in flight (none when absent). */
  readonly trail?: { readonly color: RGB; readonly size: number; readonly life: number };
  /** The thin smoke it leaves in flight without a motor (a 40 mm round's faint wake; none when absent). */
  readonly wake?: TrailSmoke;
  /** Its blast (the `explode` of what it carries): as an HE's, scaled (client/systems/effects-blasts.ts). */
  readonly blast?: BlastLook;
  // appended (the emplacements)
  /**
   * What its `incoming` sounds like where it will land: a mortar shell's falling whistle (audio/synth-mortar.ts); a
   * meteor's roar building all the way down (`meteor`: audio/synth-call.ts).
   */
  readonly incoming?: "whistle" | "meteor";
  // appended (what is called down out of the sky: a meteor)
  /** It comes down burning (client/systems/arcana/fall-fx.ts): its head and tail of fire, its light, where it will land, its crater. */
  readonly fall?: FallLook;
  // appended (Buildings: a shell whose coming is shown — the Spotter Mortar's)
  /** Where it will land is marked on the ground from its `incoming` until it does (client/systems/build/shell-warning.ts). */
  readonly warn?: WarnLook;
}

/**
 * A warning on the ground where a shell will land (its `incoming`'s point), for whoever sees that ground: a ring as
 * wide as its burst — its payload's radius × `share` —, a second closing from it to the middle as the shell comes
 * down, and a cross at the middle. Lines of light (they keep their colour by day), a little glow by night.
 */
export interface WarnLook {
  /** Its colour (HDR). */
  readonly color: RGB;
  /** The ring's radius as a share of its burst's (1: where the burst reaches nothing). */
  readonly share: number;
}

/** A rocket motor's flame, light and smoke trail. */
export interface MotorLook {
  /** The flame at its tail (HDR) and how long a tongue of it lives (s); the light it casts (HDR) and how far (m). */
  readonly flame: RGB;
  readonly flameLife: number;
  readonly light: RGB;
  readonly lightRadius: number;
  /** Its smoke trail. */
  readonly smoke: TrailSmoke;
  /** The share of that smoke it still leaves once its motor has burnt out (a tracer's thin smoke; 0: none). */
  readonly coast: number;
}

/**
 * A smoke trail (client/systems/projectiles.ts): a puff laid every `every` m of flight, born `size` m wide and swelling
 * to `sizeEnd`, living `life` s, `alpha` thick, rising at `rise` m/s and drifting on the wind at `drift` of it; `color`
 * its albedo.
 */
export interface TrailSmoke {
  readonly color: RGB;
  readonly every: number;
  readonly size: number;
  readonly sizeEnd: number;
  readonly life: number;
  readonly alpha: number;
  readonly rise: number;
  readonly drift: number;
}

/** How a blast looks against an HE's (1: an HE's): its fireball, smoke, dust ring, debris and light scale by `size`. */
export interface BlastLook {
  readonly size: number;
  /** Its flash light's reach and power, × an HE's. */
  readonly light: number;
  /** Burning bits thrown round it (an HE's three). */
  readonly burning: number;
  // appended (a blast that is no fire: a void pearl's pop)
  /**
   * False: nothing burns in it — no ball of fire, no fire's light, heat haze, smoke, soot, scorch or embers: only its
   * shock, the dust it lifts and the debris it throws (what went off draws the rest itself). An explosive's when absent.
   */
  readonly fire?: boolean;
  // appended (a strike that shakes the ground: a meteor's)
  /** The ground shakes under its bang (the `boom` cue's weight, as under a big charge: audio/cues.ts). */
  readonly boom?: boolean;
  /** The share of a blast's smoke it rolls up (1 when absent): less for one whose mark on the ground is to be seen (a crater). */
  readonly smoke?: number;
}

/**
 * A two-stroke engine's loop (audio/engine-loops.ts), driven by its item's spin (its revs): its firing putters at
 * `idle` Hz in hand, climbing to `full` Hz under throttle, a saw's chain screaming over it (`scream`: its band, Hz)
 * and bogging down as it cuts.
 */
export interface EngineVoice {
  readonly idle: number;
  readonly full: number;
  readonly scream: number;
  /** Its level at full revs. */
  readonly gain: number;
}

/** A blade's motion trail (client/systems/melee-fx.ts): a bright arc streak behind its edge as it swings. */
export interface TrailLook {
  /** Its colour (linear HDR). */
  readonly color: RGB;
  /** Its half width (m), and how long a stretch of it lingers (s). */
  readonly width: number;
  readonly life: number;
}

/** A running saw (client/systems/melee-fx.ts): its exhaust, the sparks and spray off its bar, how it shakes its holder. */
export interface SawLook {
  /** Exhaust puffs a second, idling and at full revs. */
  readonly exhaust: readonly [number, number];
  /** How far its holder's hands and body shake at full revs (m). */
  readonly shake: number;
  /** How fast its chain runs at full revs (m/s, as drawn). */
  readonly chain: number;
  /** The can its refuel pours from (a model drawn in the off hand). */
  readonly can?: ModelId;
}

/** A riot shield (client/systems/shield-fx.ts): what blows leave on it and throw off it. */
export interface ShieldLook {
  /** Its marks' models: a round's splat, a heavy blow's crack. */
  readonly marks: readonly [ModelId, ModelId];
  /** Sparks a round throws off it. */
  readonly sparks: number;
  /** The colour of its pieces when it shatters (linear). */
  readonly shards: RGB;
}

/** Everything a player sees and hears of an item (ITEM_LOOKS, by the item's id). */
export interface ItemLook {
  /** The item it dresses (an ITEMS id). */
  readonly id: ItemId;
  /** In hand, on the floor, in flight (its anchors: the rig's grips and the effects' muzzle, port and magazine well). */
  readonly model: ModelId;
  readonly hold: HoldStyleId;
  readonly holdOffset?: HoldOffset;
  readonly reload: ReloadStyleId;
  readonly cycle?: CycleStyleId;
  readonly fire: FireStyleId;
  /** The gun styles' parameters. */
  readonly gun?: GunLook;
  /** A thrown one's. */
  readonly grenade?: GrenadeLook;
  readonly sound: SoundLook;
  /** Kill feed, HUD, pickup hint, loadout picker. */
  readonly icon: IconId;
  /** A short label for a belt's chip on the HUD ("HE"); its name when absent. */
  readonly short?: string;
  // appended (Phase 3: guns with modes)
  /** What its modes change (ItemDef.modes, by the mode's id): a suppressor screwed on or off. */
  readonly modes?: readonly ModeLook[];
  /** How the hands work its toggle (the rig): a thumb on the selector, the off hand turning a can. */
  readonly toggle?: ToggleStyleId;
  // appended (Phase 3: the heavies)
  /** What its carrier wears on the back while it is carried (a minigun's ammo pack: a model with a `hose` the feed chute leaves by). */
  readonly pack?: ModelId;
  // appended (Phase 5: the launchers)
  /** A launcher's round leaving it (the `projectile` fire style). */
  readonly launcher?: LauncherLook;
  /**
   * Its magazine's parts show only while it is loaded (a launcher's round sits in its muzzle: an RPG's warhead is
   * gone once fired, until the reload pushes the next one in).
   */
  readonly showsLoad?: boolean;
  // appended (Phase 6: the channel bar, ui/channel-bar.ts)
  /** What the channel bar calls a channel on it ("Bandaging"; a worn toggle's `off` while it is on). Its name when absent. */
  readonly channel?: ChannelLook;
  // appended (Phase 4: melee)
  /** How the rig swings it (a melee fire style): the knife's when absent. */
  readonly swing?: SwingStyleId;
  /** Its edge's motion trail as it swings (a machete's bright arc). */
  readonly trail?: TrailLook;
  /** A running saw's look (a chainsaw). */
  readonly saw?: SawLook;
  /** A riot shield's look. */
  readonly shield?: ShieldLook;
  // appended (Phase 4: the laser rifle)
  /** A beam's look (the `beam` fire style). */
  readonly beam?: BeamLook;
  // appended (Phase 4: the flamethrower, client/systems/stream-fx.ts)
  /** A stream of burning fuel (the `stream` fire style) and the pilot light at its nozzle. */
  readonly stream?: StreamLook;
  // appended (Phase 4: the taser)
  /** Its probes' wires and the current's arcs (the `taser` fire style: client/systems/taser.ts). */
  readonly wires?: WireLook;
  /** Its Alt's blow is the gun thrust forward in both hands (a taser's drive stun: rig/thrust.ts), not a swing. */
  readonly thrust?: boolean;
  // appended (jumps: the sim's `warp` by this item — client/systems/arcana/warp-fx.ts)
  /** What a jump it makes looks like, where the soldier left and where it came out. */
  readonly warp?: WarpLook;
  /** What it fires is a bolt of light (an `energy` fire style: client/systems/arcana/bolt-fx.ts draws it in flight and as it leaves). */
  readonly bolt?: BoltLook;
  // appended (forces: what it throws holds a field — a void pearl)
  /** The field what it throws holds (the sim's `field`), as it is seen. */
  readonly field?: FieldLook;
  // appended (surfaces and the elements — ice, water, a storm's current, wind: looks/element-looks.ts)
  /** What the elements show and sound for it: a crack of cold or a gush where it lands, its lightning, its gust. */
  readonly elements?: ElementLooks;
  // appended (nature and death — a call down out of the sky …: looks/types-nature.ts)
  /** What nature and death show and sound for it: a call's mark, reading and cast (the `call` fire style). */
  readonly nature?: NatureLooks;
  // appended (light and shadow — a veil worn, a column of sunlight, a spirit's orb: looks/light-looks.ts)
  /** What light and shadow show for it. */
  readonly light?: LightLooks;
}

/**
 * A flamethrower's stream as it is seen (client/systems/stream-fx.ts): blobs of burning fuel leaving the nozzle
 * along the sim's arc, turbulent, widening and cooling as they fly, splashing where they end — against a wall, on
 * the floor, on a body — and burning there a moment; its jet of unburnt fuel out of the nozzle; its flickering,
 * shadowed light; heat haze along it; black smoke rolling off it; burning drops falling from it; scorch where it
 * comes down and on the walls it strikes; and, while it is in hand, its pilot light.
 */
export interface StreamLook {
  /** Blobs a second, how fast they fly (m/s), and how long one burns on where it ended (s). */
  readonly rate: number;
  readonly speed: number;
  readonly linger: number;
  /** A blob's size (m) leaving the nozzle and at full range; how bright it burns (HDR). */
  readonly size: readonly [number, number];
  readonly bright: number;
  /** The jet of unburnt fuel: how far out of the nozzle it runs before it catches (m). */
  readonly jet: number;
  /** Its light: colour (HDR), reach (m), how much it flickers (0..1). */
  readonly light: RGB;
  readonly lightRadius: number;
  readonly flicker: number;
  /** Black smoke off it: puffs a second, colour (lit), opacity, size leaving and at its end (m), life (s), rise (m/s). */
  readonly smoke: { readonly rate: number; readonly color: RGB; readonly alpha: number; readonly size: readonly [number, number]; readonly life: readonly [number, number]; readonly rise: number };
  /** Burning drops falling off it, a second. */
  readonly drips: number;
  /** Heat haze along it (0: none). */
  readonly haze: number;
  /** The scorch it leaves where it comes down and on the walls it strikes (alpha). */
  readonly scorch: number;
  /** The pilot light at its nozzle while in hand with fuel: its flame (m, HDR colour) and its light (HDR, reach m). */
  readonly pilot: { readonly size: number; readonly color: RGB; readonly light: RGB; readonly reach: number };
}

/**
 * A taser's wires and current (the `taser` fire style: client/systems/taser.ts): two thin wires from the cartridge to
 * its probes — in flight, then to the body they struck while its stun holds, the current's arcs crackling blue-white
 * at the probes, then lying slack on the floor a while.
 */
export interface WireLook {
  /** The wire's albedo (linear: lacquered copper) and its half width as drawn (m: about a pixel at play zoom). */
  readonly color: RGB;
  readonly width: number;
  /** How far a wire sags at its middle (m, over a taut 6 m: less as it shortens). */
  readonly sag: number;
  /** The current's arcs (HDR: blue-white), the light they throw (HDR) and how far (m). */
  readonly arc: RGB;
  readonly light: RGB;
  readonly reach: number;
  /** Seconds the wires lie on the floor once they drop, and the confetti tags a cartridge throws out as it fires. */
  readonly linger: number;
  readonly tags: number;
  /** Camera kick back along the shot (m) and shake trauma, for the local player; the spent cartridge's albedo (linear). */
  readonly kick: number;
  readonly shake: number;
  readonly cartridge: RGB;
}

/**
 * How the hands work a channel on an item (client/rig/kit-hands.ts; Phase 6): the roll wound round the left forearm
 * (`wrap`: it leaves the wrap on the arm, client/kit-worn.ts), a case opened low in front (`case`), a crate set down on
 * the floor ahead (`set-down`), a mask pulled over the face (`face`), goggles flipped at the brow (`brow`); a scroll
 * held open in both hands before the chest and, at the last, thrust up at the sky (`read`).
 */
export type ChannelHandsId = "wrap" | "case" | "set-down" | "face" | "brow" | "work" | "read";

/** How a channel on an item is named on the channel bar, and how the hands work it. */
export interface ChannelLook {
  readonly label: string;
  /** A worn toggle taking it off (absent: `label` either way). */
  readonly off?: string;
  /** How the hands work it (absent: they hold still). */
  readonly hands?: ChannelHandsId;
}

/**
 * How an item looks in one of its modes (`ItemDef.modes`: a USP-S or an M4A1-S with the can on or off): what
 * differs from its look. The systems ask for the look in the mode a shot or an item instance says (`lookOf(item,
 * mode)`); a mode without one looks as the item does.
 */
export interface ModeLook {
  /** The mode it dresses (an ItemMode's id). */
  readonly mode: string;
  /** Drawn with this model (its anchors: the muzzle at the can's end or the barrel's). */
  readonly model?: ModelId;
  readonly fire?: FireStyleId;
  readonly gun?: GunLook;
  /** Its shot's voice. */
  readonly shot?: ShotVoice;
  // appended (the Arsenal polish)
  /** Its icon in this mode (the HUD shows the one in hand: a USP-S or an M4A1-S bare, without its can). */
  readonly icon?: IconId;
  /**
   * What the channel dial calls a toggle into this mode, while it runs (ui/channel-bar.ts: the can screwed off,
   * "Removing suppressor"; on, "Fitting suppressor"); the item's channel look or name when absent.
   */
  readonly channel?: string;
  // appended (the laser's colours)
  /** Its beam in this mode (a laser's colour: client/systems/beams.ts draws the beam the shot's mode names). */
  readonly beam?: BeamLook;
}

/** An icon: an SVG path in the kill feed's 64 × 20 frame, muzzle to the right (ui/glyphs.ts draws it). */
export interface IconDef {
  readonly id: IconId;
  readonly path: string;
}
