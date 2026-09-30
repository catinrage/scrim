/**
 * The taser (ROADMAP Phase 4: "add Taser pistol"): an X26-style sidearm — the secondary category, key 2 — whose Fire
 * shoots two probes on thin wires and whose Alt is a drive stun. Data only: the probes are a projectile (the ballistic
 * motion, its `tether` and trigger "body": sim/projectiles/motion-swept.ts), the current is the `stun` payload and the
 * melee action's `stun` (sim/damage/stun.ts), and being stunned is a status (`stunned`, content/statuses.ts).
 *
 * - **The cartridge** is its magazine: one loaded, three spare; a reload swaps it (2 s: the spent one pulled off the
 *   front, a fresh one pushed on).
 * - **The probes** leave the muzzle at 55 m/s, level, and fly on 5.6 m of wire: they strike what is within ~6 m of the
 *   shooter (centre to the body's edge), or drop to the floor as the wire runs out, trailing it; one that strikes a
 *   wall or the floor drops there too.
 * - **A probe hit** puts 5 into the body (`shock`: no kevlar stops it) and stuns it for 3 s — on its knees,
 *   convulsing, it can't move, turn, fire or throw —, then it goes numb for 2.5 s, when no stun reaches it: nobody is
 *   chain-stunned forever. A raised riot shield's plate takes the probes.
 * - **The drive stun** (Alt): its contacts pressed into a body at arm's reach (0.8 m past its edge, 0.55 rad either
 *   side of the aim): 3 and a 1.5 s stun, the same rules; a second's wait after it (2 s between two).
 * - 0.4 kg, a pistol's run speed (CS2's 240 units: 4.88 m/s).
 * - **Bots** take it up against a foe within 6 m that can still be stunned, fire, and finish a stunned foe with their
 *   guns or knife (`BotHints.stuns`, sim/bot-stun.ts).
 *
 * APPEND-ONLY, like every content list.
 */
import type { AmmoDef, ItemDef } from "../items/types";
import type { ProjectileDef } from "../projectiles/types";
import { speed } from "./arsenal/cs2";

/** Its cartridge: two probes on 5.6 m of wire, fired by a charge of compressed nitrogen. */
export const TASER_AMMO: readonly AmmoDef[] = [{ id: "taser-cartridge", name: "Taser cartridge", penetration: 0, projectile: "taser-probes" }];

/** The probes: a pair of barbed darts on their wires, flown as one (the look draws both, and the wires back to the gun). */
export const TASER_PROBES: ProjectileDef = {
  id: "taser-probes",
  motion: "ballistic",
  radius: 0.02,
  gravity: 9.81,
  drag: 0,
  // Spent, they drop and hardly bounce: light plastic and a barb, their wire dragging on them.
  bounce: { substeps: 4, wallRestitution: 0.2, wallFriction: 0.6, floorRestitution: 0.15, floorFriction: 0.8, rollSpeed: 0.3, quietImpact: 99 },
  fuse: -1,
  trigger: "body",
  hitsBodies: true,
  tumble: 10,
  payload: { kind: "stun", hold: 3, damage: 5, damageType: "shock" },
  tether: 5.6,
};

export const TASER: ItemDef = {
  id: "taser",
  name: "Taser",
  category: "secondary",
  tags: ["pistol", "taser"],
  weight: 0.4,
  runSpeed: speed(240),
  drawTime: 0.4,
  stack: 1,
  droppable: true,
  aim: "chest",
  ammo: {
    types: ["taser-cartridge"],
    magazine: 1,
    reserve: 3,
    // The spent cartridge pulled off the front (magOut), a fresh one pushed on (magIn), the arc switch tested (bolt).
    reload: { kind: "mag", time: 2, stages: [["start", 0.15], ["magOut", 0.3], ["magIn", 0.4], ["bolt", 0.15]] },
  },
  // The probes: a press, one cartridge; its laser sight makes it steady (a narrow cone, wider on the move).
  fire: {
    kind: "projectile",
    projectile: "taser-probes",
    speed: 55,
    pitch: "level",
    trigger: { press: "press", rpm: 60 },
    spread: { base: 0.005, moving: 0.03, perShot: 0, max: 0.03, recovery: 1 },
    recoil: [0],
    recoilJitter: 0,
  },
  // The drive stun: its contacts pressed into a body at arm's reach — the current's 3 and a 1.5 s stun; 2 s between two.
  alt: {
    kind: "melee",
    trigger: { press: "press", rpm: 30 },
    damage: 3,
    damageType: "shock",
    reach: 0.8,
    arc: 0.55,
    height: 1.1,
    heavy: true,
    stun: 1.5,
    heard: 12,
  },
  // Within 6 m of a foe it can stun a bot takes it up, closing to 3.5 m; one stunned it finishes with its guns.
  bot: { range: 3.5, fireRange: 6, burst: [1, 1], role: "fight", stuns: "stunned" },
};

export const TASER_ITEMS: readonly ItemDef[] = [TASER];
export const TASER_PROJECTILES: readonly ProjectileDef[] = [TASER_PROBES];
