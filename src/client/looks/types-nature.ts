/**
 * What nature and death show and sound for an item (an item look's `nature`: a call down out of the sky, as the sim's
 * `call` action makes one — sim/items/call.ts), and what comes down, as its projectile's look says
 * (`ProjectileLook.fall`, with the crater it leaves) — parts of the looks in client/looks/types.ts, which names them
 * too. Its own file beside it, as a jump's looks are (types-jumps.ts): that one is long enough.
 *
 * APPEND ONLY.
 */
import type { RGB } from "../../core/math";
import type { TrailSmoke } from "./types";

/**
 * A call as it is seen (client/systems/arcana/call-fx.ts): while the item is in its holder's hand, a mark on the
 * ground where what it calls would come down — a ring, in the look's colour where it may be called and in `deny`
 * where it may not; over a roof, dimmer (the roof will take the strike) —, for the holder alone; while it is read,
 * motes of its light rising off it; as it is cast, a flash and its light, sparks thrown up, a ring racing out; a
 * call refused, a spit of `deny` sparks at the hands. And as it is heard (`sound`: audio/synth-call.ts).
 */
export interface CallLook {
  /** What calling with it sounds like (its channel, the call made, a call refused): a scroll read and cast. */
  readonly sound: CallSoundId;
  /** The mark: its colour where the call may be made, where it may not (HDR), and how wide its ring is (m across). */
  readonly mark: RGB;
  readonly deny: RGB;
  readonly ring: number;
  /** While it is read: motes rising off it, a second, in this colour (HDR). */
  readonly glow: RGB;
  readonly motes: number;
  /** As it is cast: the flash's light (HDR), its reach (m) and how long it lasts (s); sparks thrown up. */
  readonly light: RGB;
  readonly reach: number;
  readonly time: number;
  readonly sparks: number;
}

/**
 * What comes down out of the sky burning, as it is seen (a meteor: client/systems/arcana/fall-fx.ts): a white-hot
 * heart in a glow, fire streaming back up the way it came and going to smoke, sparks shed off it, the light it
 * carries — brighter on the ground the nearer it comes —; where it will land, a shadow gathering and its glow on the
 * ground, both growing all the way down; and where it lands, its crater (`crater`). Its body is its model's
 * (client/renderers/flying.ts), its blast its look's (`ProjectileLook.blast`).
 */
export interface FallLook {
  /**
   * Its head: a ball of fire `size` m across (it keeps its colour by day), the faint glow round it for the bloom (HDR:
   * fuller by night) and its white-hot nose (HDR).
   */
  readonly glow: RGB;
  readonly heart: RGB;
  readonly size: number;
  /**
   * Its tail of fire: how bright it burns as it leaves the head (the fire's brightness, then its tint for the sparks:
   * HDR), how long a tongue of it lives (s), one laid every `every` m of its flight.
   */
  readonly flame: RGB;
  readonly flameLife: number;
  readonly every: number;
  /** Sparks shed off it, a second. */
  readonly sparks: number;
  /** The smoke its fire goes to. */
  readonly smoke: TrailSmoke;
  /** The light it carries (HDR) and its reach (m) as it lands; high up, a part of both. */
  readonly light: RGB;
  readonly reach: number;
  /** Where it will land: the shadow under it (m across as it lands; how dark, 0..1) and the ground red-hot at its middle (HDR; m across as it lands). */
  readonly shadow: number;
  readonly dark: number;
  readonly ground: RGB;
  readonly spread: number;
  /** What it leaves where it lands. */
  readonly crater: CraterLook;
}

/**
 * A crater (client/systems/arcana/fall-fx.ts, on the `explode` of what leaves one; never on a roof): a bowl burnt
 * into the ground — the decal map's `Crater`: a charred heart, the dark of its wall, a rim of thrown earth, rays of
 * soot and earth out past it —, its heart molten at first and cooling, a pillar of fire over it for a moment, rocks
 * thrown out of it, embers raining back.
 */
export interface CraterLook {
  /** Its bowl's radius (m); its rays reach `rays` × that. */
  readonly radius: number;
  readonly rays: number;
  /** Its heart molten (HDR) and the seconds it takes to cool; the light it gives meanwhile (HDR) and its reach (m). */
  readonly molten: RGB;
  readonly cool: number;
  readonly light: RGB;
  readonly reach: number;
  /** The pillar of fire over it (m tall), the rocks thrown out of it, the embers raining back. */
  readonly pillar: number;
  readonly rocks: number;
  readonly embers: number;
}

/** How a call sounds (audio/synth-call.ts). */
export type CallSoundId = "scroll";

/**
 * A blade that drinks, as it is seen (the sim's `leech`: client/systems/arcana/leech-fx.ts): motes of the victim's
 * life torn out of the wound — thrown out of it first, then drawn across to whoever struck, each trailing its light
 * and arriving at its chest —, a pulse of their colour on the wielder as they arrive. And as it is heard (`sound`:
 * audio/synth-leech.ts).
 */
export interface LeechLook {
  /** What it sounds like: the life torn out at the wound, its wielder filled. */
  readonly sound: LeechSoundId;
  /** The motes: their glow and their bright heart (HDR), how big each is drawn (m). */
  readonly color: RGB;
  readonly core: RGB;
  readonly size: number;
  /** How many leave a wound for every ten points it took: `least` at least, `most` at most. */
  readonly per10: number;
  readonly least: number;
  readonly most: number;
  /** How long one takes to reach the wielder (s), and how far it is thrown out of the wound first (m). */
  readonly time: number;
  readonly burst: number;
  /** As they arrive: a pulse of light on the wielder (HDR), its reach (m) and how long it lasts (s). */
  readonly light: RGB;
  readonly reach: number;
  readonly pulse: number;
}

/** How a leech sounds (audio/synth-leech.ts). */
export type LeechSoundId = "blood";

/**
 * A plate that reflects, as it is seen (the sim's `reflect`: client/systems/arcana/mirror-fx.ts): where a round or
 * a rocket meets it, a hard glint of its light on the plate and a ring of it racing over its face, sparks of it
 * thrown off along the way the thing leaves, a flash of light for a moment; a ripple in the air for something big.
 * (The tracer bent off it is the tracers' own: the round's next leg.) And as it is heard (`sound`:
 * audio/synth-reflect.ts). What blades leave on it and how it breaks is its `ItemLook.shield`.
 */
export interface MirrorLook {
  /** What it sounds like throwing something back. */
  readonly sound: MirrorSoundId;
  /** The glint: its colour and its white heart (HDR), how big (m), how long it lasts (s). */
  readonly color: RGB;
  readonly core: RGB;
  readonly size: number;
  readonly time: number;
  /** Sparks thrown off along the way the thing leaves. */
  readonly sparks: number;
  /** The flash's light (HDR) and its reach (m). */
  readonly light: RGB;
  readonly reach: number;
}

/** How a mirror sounds (audio/synth-reflect.ts). */
export type MirrorSoundId = "ward";

/**
 * A raise, as it is seen (the sim's `raise` action by this item: client/systems/arcana/raise-fx.ts): while the item
 * is in its holder's hand, a mark of its light round the body its aim means — for the holder alone; nothing where no
 * body may be raised —; while it calls, wisps of that light drawn from the hand to the body; as the body rises, the
 * ground under it alight, motes climbing round it, a light; and when what it raised falls, its pieces thrown out. And
 * as it is heard (`sound`: audio/synth-raise.ts).
 */
export interface RaiseLook {
  /** What raising with it sounds like: its call, its cast, the body rising, a refusal — and what it raised falling apart. */
  readonly sound: RaiseSoundId;
  /** Its light (HDR), and its bright heart. */
  readonly color: RGB;
  readonly core: RGB;
  /** The mark round the body its holder's aim means (m across). */
  readonly ring: number;
  /** Wisps a second from the hand to the body while it calls. */
  readonly wisps: number;
  /** As it rises: the motes that climb round it (in all), the light under it (HDR) and its reach (m). */
  readonly motes: number;
  readonly light: RGB;
  readonly reach: number;
  /** When what it raised falls: the pieces thrown out of it, and their colour (linear, lit). */
  readonly pieces: number;
  readonly piece: RGB;
}

/** How a raise sounds (audio/synth-raise.ts). */
export type RaiseSoundId = "bones";

/**
 * What an area raises, as it is seen (the sim's `AreaDef.raises`: a hedge of thorn — client/systems/arcana/
 * hedge-fx.ts; an area look's `hedge`). Its tiles themselves are the scene's (their wall material); this is what
 * makes them grow, not pop, and stand as a thicket, not a box: as a tile comes up, earth thrown aside and leaves
 * bursting out of it; while it stands, sprigs standing ragged out of its top and its sides, stirring; cut down by
 * blows, leaves and twigs flying; burning, flames along it, embers, its leaves gone brown; withering, they fall. And
 * as it is heard (`sound`: audio/synth-hedge.ts).
 */
export interface HedgeLook {
  /** What it sounds like growing, withering and burning away. */
  readonly sound: HedgeSoundId;
  /** Its leaves, fresh and dead, its canes, and the earth it throws aside (lit albedo). */
  readonly leaf: RGB;
  readonly dead: RGB;
  readonly cane: RGB;
  readonly earth: RGB;
  /** Sprigs standing out of each tile, and how long one is drawn (m). */
  readonly sprigs: number;
  readonly sprig: number;
  /** Leaves a step of growing throws off a tile; leaves and twigs flying when one is cut down. */
  readonly burst: number;
  readonly cut: number;
  /** Burning: how bright its flames are (the lit fire's), the light they give (HDR) and its reach (m). */
  readonly flame: number;
  readonly light: RGB;
  readonly reach: number;
}

/** How a hedge sounds (audio/synth-hedge.ts). */
export type HedgeSoundId = "thorn";

export interface NatureLooks {
  /** A call with it (the sim's `call` action by this item), as it is seen and heard: the mark where it would land, the reading, the cast. */
  readonly call?: CallLook;
  /** Its blows drink (the sim's `leech` by this item), as it is seen and heard: the motes from the wound to its wielder. */
  readonly leech?: LeechLook;
  /** Its plate reflects (the sim's `reflect` off this shield), as it is seen and heard: the glint where it throws something back. */
  readonly mirror?: MirrorLook;
  /** It raises the dead (the sim's `raise` action by this item), as it is seen and heard: the mark on the body, the call, the rising, the fall. */
  readonly raise?: RaiseLook;
}
