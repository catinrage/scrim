/**
 * A seated soldier's step predicted on a replica (sim/predict.ts: `InertContext.refresh(standIn, seatIn)`;
 * client/net/prediction-seat.ts): its command drives a copy of what it sits in — an M2 nest's gun, a Humvee's ring, a
 * drone — and nothing of the replica is written; the copy comes out as the server's thing does, to the bit: where its
 * gun points and its hands (its belt, its heat), or a drone's flight.
 */
import { describe, expect, test } from "bun:test";
import { FLIGHT } from "../src/client/net/prediction-seat";
import { BUTTON, type Command } from "../src/sim/command";
import { DRONES } from "../src/sim/content";
import { launchDrone } from "../src/sim/drone/drone";
import { hashValue } from "../src/sim/hash";
import { InertContext, predictSoldier } from "../src/sim/predict";
import { EMPLACEMENT } from "../src/sim/seats/emplacement";
import { takeSeat } from "../src/sim/seats/seats";
import type { CrewedEntity } from "../src/sim/seats/types";
import { Sim } from "../src/sim/sim";
import { clonePlain } from "../src/sim/snapshot";
import type { Soldier } from "../src/sim/state";
import { VEHICLE } from "../src/sim/vehicles/vehicle";
import type { Entity } from "../src/sim/world/entity";
import { droneSim } from "./drone-fixtures";
import { emplacementSim, NEST } from "./emplacement-fixtures";
import { addAt, cmd } from "./sim-fixtures";
import { HUMVEE_AT, vehicleSim } from "./vehicle-fixtures";

interface Seated {
  readonly server: Sim;
  readonly s: Soldier;
  readonly e: Entity;
}

/** A gunner's command for tick `t`: it sweeps the aim, fires in bursts, ducks now and then, presses E (the seat keeps it). */
function gunner(_s: Readonly<Soldier>, t: number): Command {
  const buttons = (t % 40 < 18 ? BUTTON.Fire : 0) | (t % 150 > 130 ? BUTTON.Crouch : 0) | (t % 200 === 190 ? BUTTON.Use : 0);
  return cmd({ aimAngle: Math.sin(t * 0.03) * 0.9, aimDist: 8 + Math.sin(t * 0.07) * 3, buttons, seat: t % 210 === 205 ? 0 : -1 });
}

/** A pilot's: its stick goes round, it points about, the wheel and its camera now and then. */
function pilotCommand(_s: Readonly<Soldier>, t: number): Command {
  const buttons = (t % 90 === 30 ? BUTTON.Prev : 0) | (t % 90 === 60 ? BUTTON.Next : 0);
  return { ...cmd({ moveX: Math.cos(t * 0.02), moveY: Math.sin(t * 0.035), aimAngle: t * 0.04, aimDist: 9, buttons }), ...(t % 120 === 7 ? { equip: 1 } : {}) };
}

/** Predict `ticks` of the seated soldier on a replica beside the server, then let the server take them: what leaks, what matches. */
function predictSeated(scene: Seated, command: (s: Readonly<Soldier>, t: number) => Command, ticks: number, fields: (e: Entity) => unknown) {
  const { server, s, e } = scene;
  const replica = new Sim(server.map.data, { seed: 1 });
  replica.loadState(server.snapshot());
  const ctx = new InertContext(replica);
  let leaks = 0;
  let exact = 0;
  let predicted = 0;
  let seatCopy: Entity | null = null;
  for (let t = 1; t <= ticks; t++) {
    replica.loadState(server.snapshot(), true);
    const mine = clonePlain(replica.soldier(s.id)!);
    const it = clonePlain(replica.world.get(e.id)!);
    // (The same record from tick to tick, as a client keeps it.)
    seatCopy = seatCopy ? Object.assign(seatCopy, it) : it;
    ctx.refresh(mine, seatCopy);
    const before = replica.stateHash();
    const c = command(server.soldier(s.id)!, t);
    // (What would take it out of its seat is the server's word: a client leaves it out — client/net/prediction-seat.ts.)
    const kept = { ...c, buttons: c.buttons & ~BUTTON.Use, seat: -1 };
    const did = predictSoldier(ctx, s.id, kept, replica.state.tick + 1, true);
    if (replica.stateHash() !== before) leaks++;
    server.step(new Map([[s.id, kept]]));
    if (!did) continue;
    predicted++;
    if (hashValue(fields(seatCopy)) === hashValue(fields(server.world.get(e.id)!))) exact++;
  }
  return { leaks, exact, predicted };
}

const mounts = (e: Entity): unknown => (e as CrewedEntity).mounts;
const flight = (e: Entity): unknown => FLIGHT.map((k) => (e as unknown as Record<string, unknown>)[k] ?? null);

describe("a seated soldier's step predicted on a copy of what it sits in", () => {
  test("an M2 nest's gunner: nothing of the replica is written; the gun — where it points, its belt, its heat — is the server's every tick", () => {
    const server = emplacementSim({ rules: { infiniteAmmo: true } });
    const s = addAt(server, NEST.x - 1, NEST.y, { team: 0 });
    const e = server.world.all(EMPLACEMENT)[0]!;
    expect(takeSeat(server, s, e, 0)).toBe(true);
    const r = predictSeated({ server, s, e }, gunner, 64 * 8, mounts);
    expect(r.predicted).toBe(64 * 8);
    expect(r.leaks).toBe(0);
    expect(r.exact).toBe(r.predicted);
  });

  test("a Humvee's gunner: the same — the ring turns and fires on the copy, the hull stands where the server has it", () => {
    const server = vehicleSim({ rules: { infiniteAmmo: true } });
    const s = addAt(server, HUMVEE_AT.x - 2, HUMVEE_AT.y, { team: 0 });
    const e = server.world.all(VEHICLE).find((v) => v.def === "humvee")!;
    expect(takeSeat(server, s, e, 1)).toBe(true);
    const r = predictSeated({ server, s, e }, gunner, 64 * 6, mounts);
    expect(r.leaks).toBe(0);
    expect(r.exact).toBe(r.predicted);
    expect(r.predicted).toBe(64 * 6);
  });

  test("a drone's pilot: the drone flies, climbs and turns on the copy as on the server, its feed's camera with it — nothing of the replica moves", () => {
    const server = droneSim({ station: false });
    const s = addAt(server, 20.5, 20.5, { team: 0 });
    const e = launchDrone(server, DRONES.get("quad"), s, { x: 22, y: 20.5, z: 0, angle: 0 }, -1);
    expect(takeSeat(server, s, e, 0)).toBe(true);
    // Up to its height first (the launch is the server's).
    for (let t = 0; t < 64 * 4; t++) server.step(new Map([[s.id, pilotCommand(s, 0)]]));
    expect(e.mode).toBe("fly");
    const r = predictSeated({ server, s, e }, pilotCommand, 64 * 8, flight);
    expect(r.leaks).toBe(0);
    expect(r.predicted).toBe(64 * 8);
    expect(r.exact).toBe(r.predicted);
  });
});
