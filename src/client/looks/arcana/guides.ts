/**
 * What the sandbox panel's Give list says of each Arcana item (ui/item-guides.ts, which appends this list to its own):
 * what it does and how it is used, as every guide there. The numbers are the batches' (sim/content/arcana/).
 */
import type { ItemGuide } from "../../../ui/item-guides";

/** The Arcana's guides, by item id, in the Give list's order. */
export const ARCANA_GUIDES: Readonly<Record<string, ItemGuide>> = {
  "changeling-bolt": {
    does: "A slow bolt that does no damage: whoever it hits swaps places with you.",
    use: ["[LMB] Fire · reaches 45 m, recharges in about 3 s"],
  },
  "gale-fan": {
    does: "A cone of wind 8 m long: shoves soldiers and grenades, blows smoke and gas away and fans fires.",
    use: ["Hold [LMB] Beat the fan at what you aim at"],
  },
  bonecaller: {
    does: "Raises an enemy corpse as a skeleton with a knife that fights for you for 15 s.",
    use: ["Hold [LMB] on an enemy body within 14 m · 2 charges"],
  },
  "stormcaller-staff": {
    does: "A lightning bolt that stuns and arcs to up to 3 more enemies nearby. Double damage on soaked targets.",
    use: ["[LMB] Cast · reaches 28 m", "3 charges that come back by themselves"],
  },
  sunlance: {
    does: "Calls a column of burning sunlight that lights up and spots everyone in it for your team.",
    use: ["Hold [LMB] Call the beam · drag it with the cursor", "[R] Swap the sun cell"],
  },
  "banshee-horn": {
    does: "A scream in a 60° cone: deafens, dazes and shoves everyone in front, and bats grenades back.",
    use: ["[LMB] Blow · reaches 10 m", "2 breaths that come back by themselves"],
  },
  "rift-dagger": {
    does: "Throw it, then teleport to wherever it landed.",
    use: ["[LMB] Throw", "[LMB] again or [V] within 4 s: jump to it", "[RMB] Stab"],
  },
  "bloodthirst-blade": {
    does: "Every hit heals you for half the damage it deals.",
    use: ["[LMB] Slash · [RMB] Thrust, harder"],
  },
  "void-pearl": {
    does: "Opens a small black hole: pulls in soldiers, grenades and rockets for 3 s, then bursts.",
    use: ["Hold [LMB] to aim · release to throw at the cursor"],
  },
  "rime-flask": {
    does: "Freezes a pool of ground into ice: anyone on it slides and cannot stop, and fires go out.",
    use: ["Hold [LMB] to aim · release to throw at the cursor"],
  },
  "tide-orb": {
    does: "Bursts into water that soaks everyone in it and puts out fires. Soaked targets take double shock damage.",
    use: ["Hold [LMB] to aim · release to throw", "Follow up with the taser or the Stormcaller Staff"],
  },
  thornseed: {
    does: "Grows a ring of thorn hedge for 15 s: low cover you can shoot over but not walk through. Fire burns it.",
    use: ["Hold [LMB] to aim · release to throw", "Land it on an enemy to cage him"],
  },
  "dusk-lantern": {
    does: "A 5 m sphere of darkness for 12 s: blocks sight and swallows light. Thermal goggles see through it.",
    use: ["Hold [LMB] to aim · release to throw at the cursor"],
  },
  "will-o-wisp": {
    does: "A glowing orb that drifts to the nearest enemy it sees and hangs over him for 10 s, lit and on your radar.",
    use: ["Hold [LMB] to aim · release to throw toward the enemy"],
  },
  "whisper-stone": {
    does: "A decoy: fakes footsteps, gunfire and a reload for 12 s where it lands. Bots go to look.",
    use: ["Hold [LMB] to aim · release to throw away from you"],
  },
  "echo-bell": {
    does: "Its toll sweeps 15 m through walls and shows every enemy it touches. Everyone within 30 m hears it.",
    use: ["[LMB] Ring · once every 8 s"],
  },
  "starfall-scroll": {
    does: "Calls a meteor down on a spot you can see: a huge blast 2.5 s later that leaves fires and a crater.",
    use: ["Aim at a spot within 45 m", "Hold [LMB] for 0.8 s to read it"],
  },
  "backstep-hourglass": {
    does: "Takes you back to where you were 3 s ago, with the health you had then. Recharges in 12 s.",
    use: ["[T] Turn it"],
  },
  nightveil: {
    does: "While you crouch in darkness, enemies only see you within 2 m. Running, firing or light breaks it.",
    use: ["Worn: always on", "Crouch with [C] in the dark"],
  },
  "mirror-ward": {
    does: "A magic shield that reflects bullets and rockets back at the mirrored angle.",
    use: ["[RMB] Raise it in front or lower it aside", "Your sidearm fires only while it is aside"],
  },
};
