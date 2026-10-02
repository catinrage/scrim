/**
 * Buildings, batch 2 (sim/content/buildings/sentries.ts): the Interceptor — definitions only.
 *
 * A fast gun under a scanner that watches the sky (the `sky` sense: sim/build/sentry-senses.ts): what an enemy has
 * thrown, launched or flown within 8 m of it — over the floor, up to 12 m high —, in a clear line from its gun, is
 * shot out of the air. It makes a thing out 20 m off and lays its gun on it (it traverses at 14 rad/s), 0.1 s
 * later it is ready, and from 8 m it fires: a burst of six, 25 rounds a second, each bursting within 0.35 m of what
 * flies (its action's `flak`: sim/projectiles/intercept.ts). What a round does to a thing is the thing's own
 * (`ProjectileDef.intercept`): an HE or a flash grenade, a rocket, a 40 mm round, a shell and a drone's bomb go off
 * up there — and a burst high overhead reaches nobody under it —; a smoke, gas or frost canister and a bottle of
 * fuel are knocked down, spent; a drone takes its rounds as it takes anyone's (three bring one down).
 *
 * It shoots at nothing on the ground — a soldier walks up to it —, at nothing that rolls or lies on the floor, at
 * nothing behind a wall or over a roof, and at one thing at a time: the second of two waits for its gun. A belt of
 * 300 rounds — fifty bursts —, restocked as any belt is. A satchel charge, a flare and a noise maker are nothing
 * to it. One a player. *Counter:* walk up and shoot it; roll it in low; two at once; run its belt dry; a satchel.
 *
 * APPEND ONLY.
 */
import type { BuildingDef } from "../../build/types";
import type { AmmoDef, ItemDef } from "../../items/types";
import { TURRET, WRECK } from "./sentry-armour";

/** Its round: a small shell with a proximity fuze — little to a body it happens to meet. */
export const FLAK_AMMO: AmmoDef = { id: "20mm-flak", name: "20 mm flak", penetration: 0.3 };

/**
 * The Interceptor's gun: mounted only. Bursts of six at 1500 rounds a minute, every round a tracer; a cone 2° either
 * side that opens a little as it fires; 9 a round to a body in its line; its rounds reach 10.5 m over the floor and
 * are spent in the air where they end.
 */
export const INTERCEPTOR_GUN: ItemDef = {
  id: "interceptor-gun",
  name: "Interceptor",
  category: "heavy",
  tags: ["mounted", "sentry", "automatic", "flak"],
  weight: 30,
  runSpeed: 1,
  drawTime: 0.3,
  stack: 1,
  droppable: false,
  aim: "chest",
  ammo: { types: [FLAK_AMMO.id], magazine: 300, reserve: 0, reload: { kind: "none" } },
  fire: {
    kind: "hitscan",
    // A burst of six at 1500 a minute a pull, a pull every 0.3 s: what is left of a burst after its first round has
    // struck goes on through where the thing was, and is spent beyond it.
    trigger: { press: "burst", rpm: 200, burst: { count: 6, rpm: 1500 } },
    damage: 9,
    damageType: "bullet",
    pellets: 1,
    // (Over the floor: what flies inside its reach is within this at any height.)
    range: 10.5,
    falloff: 0.9,
    falloffStart: 8,
    spread: { base: 0.018, moving: 0, perShot: 0.002, max: 0.035, recovery: 0.2 },
    recoil: [0, 0.006, -0.005, 0.007, -0.006, 0.004],
    recoilJitter: 0.004,
    tracerEvery: 1,
    flak: { pad: 0.35 },
  },
};

export const INTERCEPTOR: BuildingDef = {
  id: "interceptor",
  name: "Interceptor",
  blurb: "Shoots grenades, rockets, shells and drones out of the air within 8 m of it.",
  geometry: { kind: "object", length: 1, width: 1, height: 1.4 },
  hp: 230,
  profile: TURRET.id,
  buildTime: 7,
  dismantle: 2,
  cap: 1,
  price: 2400,
  turns: 4,
  spacing: 0.8,
  power: { needs: true },
  works: [
    {
      kind: "sentry",
      // All round, and quick: what it fires at crosses its reach in a blink.
      mount: { item: INTERCEPTOR_GUN.id, at: { x: 0, y: 0, z: 1.45 }, arc: Math.PI, turn: 14, reach: 0.5 },
      sense: { kind: "sky", range: 8, ceiling: 12, watch: 20, floor: 1.9 },
      react: 0.1,
      linger: 0.4,
      laid: 0.05,
      scan: { share: 0.9, period: 6 },
    },
  ],
  damaged: 0.5,
  wreck: WRECK,
};
