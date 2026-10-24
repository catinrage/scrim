/**
 * What the sandbox panel's Give list says of an item that needs saying (ui/give-tip.ts): what it does, in a line, and
 * how it is used, a line a step, its keys in brackets as every hint prints them ("Hold [E] …": ui/key-labels.ts
 * follows the bindings). Only the items a player would wonder about have one — a plain gun, a knife, a frag grenade
 * need none, and show their name alone. The numbers are the items' own (src/sim/content/): a change to one there is
 * a change here. The Arcana's are theirs (client/looks/arcana/guides.ts), appended here. tests/ui-item-guides.test.ts
 * holds every id to a real item.
 */
import { ARCANA_GUIDES } from "../client/looks/arcana";

export interface ItemGuide {
  /** What it does, in a sentence. */
  readonly does: string;
  /** How to use it: a line a step. */
  readonly use: readonly string[];
}

/** The guides of the items outside the Arcana, by item id, in the Give list's order. */
const GUIDES: Readonly<Record<string, ItemGuide>> = {
  // ------------------------------------------------------------ guns that are not plain guns
  taser: {
    does: "Stuns instead of killing: 3 s on the knees, unable to move or shoot. Pair it with handcuffs.",
    use: ["[LMB] Fire the probes · reaches about 6 m", "[RMB] Drive stun at arm's reach", "[R] Load a new cartridge"],
  },
  m134: {
    does: "A minigun: must spin up before it fires, then a stream of rounds until it overheats after 7 s.",
    use: ["Hold [RMB] Spin it up without firing", "Hold [LMB] Fire · it shoots once spun up"],
  },
  rpg7: {
    does: "A rocket that blows up on whatever it hits. Its backblast hurts anyone behind you.",
    use: ["[LMB] Fire", "Never with a wall right behind you: the blast comes back"],
  },
  m32: {
    does: "A six-shot grenade launcher: each round arcs onto the cursor and bursts where it lands.",
    use: ["[LMB] Fire at the cursor", "[R] Reloads one round at a time"],
  },
  "portal-gun": {
    does: "Opens a pair of linked portals on walls: walk, see and shoot through one and come out of the other.",
    use: ["[LMB] Blue portal · [RMB] Orange portal", "Aim at a tall wall · 2 charges that come back by themselves"],
  },
  "laser-rifle": {
    does: "A continuous beam that burns what it is held on. Overheats after about 3.5 s of beam.",
    use: ["Hold [LMB] Beam · fire in bursts to keep it cool", "[RMB] Change the beam's colour"],
  },
  flamethrower: {
    does: "Pours burning fuel 3 to 9.5 m out: sets soldiers alight and leaves fire on the ground. Very heavy.",
    use: ["Hold [LMB] Spray where the cursor is", "[R] Refill the tank"],
  },

  // ------------------------------------------------------------ melee
  machete: {
    does: "A long blade whose slash cuts everyone in its wide arc. Its cuts bleed.",
    use: ["[LMB] Slash", "[RMB] Overhead chop · harder, and it dazes"],
  },
  chainsaw: {
    does: "Cuts everything in front of it while held. Loud, heavy and slow to turn.",
    use: ["Hold [LMB] Rev it up and cut", "[R] Refuel"],
  },
  baton: {
    does: "A police baton: fast blunt blows that never make anyone bleed.",
    use: ["[LMB] Strike", "[RMB] Overhead blow · harder, and it dazes"],
  },
  hammer: {
    does: "A heavy swing, or a blow to the head that holds the target in place for a second.",
    use: ["[LMB] Swing", "[RMB] Concussion strike · no damage, stuns 1 s"],
  },
  sap: {
    does: "A blackjack: knocks out anyone it reaches from behind for a whole minute.",
    use: ["Creep up behind someone who has not seen you", "Hold [LMB] or [E] for 0.8 s · they must not turn or step away"],
  },

  // ------------------------------------------------------------ grenades and throwables
  flare: {
    does: "Burns red for 40 s where it lands. At night it lights the area and spots enemies in it for your team.",
    use: ["Hold [LMB] to aim · release to throw at the cursor"],
  },
  molotov: {
    does: "Shatters on the first thing it hits and spills a pool of fire.",
    use: ["Hold [LMB] to aim · release to throw at the cursor"],
  },
  "gas-grenade": {
    does: "Vents a toxic cloud that drifts with the wind and hurts everyone without a gas mask.",
    use: ["Hold [LMB] to aim · release to throw at the cursor"],
  },
  "freeze-grenade": {
    does: "Freezes everyone within 2 m solid for 2 s, then leaves a cold mist that slows them and puts out fire.",
    use: ["Hold [LMB] to aim · release to throw · it goes off 1.5 s later"],
  },
  "noise-maker": {
    does: "A tin rattle that hurts nobody: guards and bots who hear it go to look where it landed.",
    use: ["Hold [LMB] to aim · release to throw at the cursor"],
  },

  // ------------------------------------------------------------ deployables
  "ammo-box": {
    does: "A crate on the floor that refills the guns of friends who walk up to it, six times.",
    use: ["Hold [LMB] for 1.2 s to set it down"],
  },
  "ap-mine": {
    does: "A buried mine that leaps up and bursts when an enemy steps within a metre. Hard to spot.",
    use: ["Hold [LMB] for 1.5 s to plant it at your feet", "It arms 2.5 s later"],
  },
  "at-mine": {
    does: "An anti-tank mine: only a vehicle is heavy enough to set it off. A huge blast.",
    use: ["Hold [LMB] to plant it where vehicles drive"],
  },
  tripwire: {
    does: "A box on a wall with a laser across the corridor: an enemy who crosses it sets off a fan of fragments.",
    use: ["Stand facing a wall", "Hold [LMB] for 1.2 s to stick it on"],
  },
  satchel: {
    does: "A charge that sticks where it lands and waits for you to set it off. A big blast.",
    use: ["Hold [LMB] to aim · release to throw", "[RMB] or [V] Set off every one you threw"],
  },
  drone: {
    does: "A quadcopter you fly yourself: it spots enemies below it and drops four grenades.",
    use: ["Hold [LMB] outdoors to launch and fly it", "[W][A][S][D] Fly · [Wheel] Height · [LMB] Drop", "[E] Back to your soldier · [E] on it: pick it up"],
  },
  "assault-drone": {
    does: "A drone with a carbine that flies beside you for 90 s and shoots the enemies it sees.",
    use: ["Hold [LMB] outdoors to launch it · it flies itself", "[E] on it once it lands: pick it up"],
  },
  "heavy-drone": {
    does: "A slow, tough drone with a machine gun that flies beside you for 90 s and fires on enemies.",
    use: ["Hold [LMB] outdoors to launch it · it flies itself", "[E] on it once it lands: pick it up"],
  },
  "medic-drone": {
    does: "A drone that flies beside you for 90 s and heals you and friends nearby.",
    use: ["Hold [LMB] outdoors to launch it · it flies itself", "[E] on it once it lands: pick it up"],
  },
  "scout-drone": {
    does: "A fast drone that flies beside you for 90 s and marks every enemy it sees, out to 30 m.",
    use: ["Hold [LMB] outdoors to launch it · it flies itself", "[E] on it once it lands: pick it up"],
  },
  "shield-drone": {
    does: "A sturdy drone that stays beside you for 90 s and takes part of every hit meant for you.",
    use: ["Hold [LMB] outdoors to launch it · it flies itself", "[E] on it once it lands: pick it up"],
  },
  "builder-kit": {
    does: "Builds cover, supply posts and more where you choose.",
    use: ["[RMB] Open the build menu and pick a plan", "[LMB] Put it down · [Wheel] Turn it", "Hold [LMB] on the site to build it"],
  },

  // ------------------------------------------------------------ consumables
  bandage: {
    does: "Stops bleeding and gives back a little health.",
    use: ["Hold [LMB] for 2 s · walk, don't run, and don't get hit"],
  },
  medkit: {
    does: "Heals 50 over 6 s and stops bleeding and burning.",
    use: ["Hold [LMB] for 4 s · walk, don't run, and don't get hit"],
  },

  // ------------------------------------------------------------ equipment
  "gas-mask": {
    does: "Keeps gas out while it is on.",
    use: ["[X] Pull it on or off"],
  },
  "night-vision": {
    does: "See in the dark, on a battery that recharges while it is off. A flashbang blinds you worse.",
    use: ["[N] Flip it down or up"],
  },
  thermal: {
    does: "See body heat in the dark and through smoke and darkness, on a battery that recharges while off.",
    use: ["[N] Flip it down or up"],
  },
  lockpick: {
    does: "Picks locked doors and safes, and takes handcuffs off a friend.",
    use: ["Carried: just keep it", "Hold [E] at a locked door, a safe or a cuffed friend"],
  },
  keys: {
    does: "Opens locked doors at once, and uncuffs a friend in a second.",
    use: ["Carried: just keep it", "[E] at a locked door · Hold [E] on a cuffed friend"],
  },
  cuffs: {
    does: "Cuffs an enemy for good: he kneels where he is until a friend frees him with keys or a lockpick.",
    use: ["Stun him first (the taser), or come up from behind", "Hold [LMB] or [E] next to him for 2 s"],
  },
  "defuse-kit": {
    does: "Halves the time it takes to defuse the bomb.",
    use: ["Carried: just keep it", "Hold [E] on a planted bomb"],
  },
  binoculars: {
    does: "See far down your aim, like a sniper's scope, but walking slowly.",
    use: ["[RMB] Zoom in · again to zoom further, then lower them"],
  },
  flashlight: {
    does: "A lamp on your shoulder that lights the way ahead.",
    use: ["[F] Switch it on or off"],
  },
  "duty-flashlight": {
    does: "A guard's stronger lamp with a tighter, brighter beam.",
    use: ["[F] Switch it on or off"],
  },
  "power-torch": {
    does: "A big lamp: three times the flashlight's light, in a narrow beam that reaches far down a dark street.",
    use: ["[F] Switch it on or off"],
  },

  // ------------------------------------------------------------ body armour (worn the moment it is given)
  "vest-light": { does: "Takes 25 % off every hit. No slowdown.", use: ["Worn: always on"] },
  "plate-carrier": { does: "Takes 50 % off every hit. A little slower.", use: ["Worn: always on"] },
  "heavy-armour": { does: "Takes 75 % off every hit. Slower, and your steps are heard further.", use: ["Worn: always on"] },
  juggernaut: {
    does: "Takes 95 % off every hit, but you are much slower, loud and slow to aim.",
    use: ["Worn: always on"],
  },
  "stealth-suit": {
    does: "No protection, but you are nearly invisible and off the enemy radar. Firing shows you for a second.",
    use: ["Worn: always on"],
  },
  "ghillie-suit": {
    does: "No protection, but crouched and still you can't be seen beyond 6 m. Burns easily.",
    use: ["Crouch with [C] and stay still"],
  },
  "eod-suit": {
    does: "Takes 90 % off blasts and 40 % off the rest, and softens flashes. Slow.",
    use: ["Worn: always on"],
  },
  "riot-gear": {
    does: "Takes 70 % off melee hits and 25 % off bullets and blasts. A little slower.",
    use: ["Worn: always on"],
  },
  "thorns-vest": {
    does: "No protection, but 40 % of every melee hit you take is dealt back to whoever struck you.",
    use: ["Worn: always on"],
  },
  "exo-suit": {
    does: "No protection, but 15 % faster and every melee blow you strike is half again as hard. Loud steps.",
    use: ["Worn: always on"],
  },
  "blast-vest": {
    does: "A suicide vest: blows up with you at its heart, deadly out to 8 m.",
    use: ["Hold [Y] for 0.6 s to set it off"],
  },

  // ------------------------------------------------------------ the rest
  "riot-shield": {
    does: "Stops bullets from the front, with your pistol in the other hand. On your back it covers you from behind.",
    use: ["[RMB] Shield in front or aside · the pistol fires only aside", "[V] Bash · shoves and dazes"],
  },
  c4: {
    does: "Strike's bomb: once planted it goes off in 40 s unless it is defused.",
    use: ["Hold [LMB] for 3.2 s inside a bomb site to plant it"],
  },
};

/** Every guide, by item id: the list's own, then the Arcana's. */
export const ITEM_GUIDES: Readonly<Record<string, ItemGuide>> = { ...GUIDES, ...ARCANA_GUIDES };

/** The guide of item `id`, or null when it needs none. */
export function guideOf(id: string): ItemGuide | null {
  return Object.hasOwn(ITEM_GUIDES, id) ? ITEM_GUIDES[id]! : null;
}
