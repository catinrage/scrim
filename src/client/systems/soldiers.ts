/**
 * The soldiers (soldier track, M2): one CPU rig per soldier (client/rig/),
 * fed the interpolated sim position, the aim and the sim's events, drawn by
 * the soldier shader with its sun and contact shadows; the bodies of the
 * fallen, which stay a while after their soldier respawns and which an HE
 * blast shoves away (rig/corpse-push.ts); and flashlights (shadowed soft
 * cones from the lamp on the shoulder: rig/lamp-light.ts). Training dummies and weapons on the floor
 * are world entities, drawn by their renderers (client/renderers/, P7c).
 *
 * A body left behind keeps the rig it fell on: its fall is its own, played on
 * to the ground however soon its soldier is back — which stands up at its
 * spawn on a new rig.
 *
 * A blow is felt when its tracer arrives (client/tracer.ts): the flinch and
 * the fall wait for it, and the rig keeps the gun in hand meanwhile (the gun
 * the fallen lets go of waits for the fall too: renderers/pickup.ts). So does
 * the aim punch: each body is drawn facing its aim plus its punch as shown
 * (client/shown-punch.ts), which the crosshair and the scope read too.
 *
 * A body goes down on its own floor, short of walls and props: along the
 * killing blow when there is room, else turned along the wall, lying flat
 * with a shorter slide or crumpled against it (rig/fall-room.ts layFall).
 *
 * Fog of war: the world shows what the player's own eyes see. A soldier the
 * local eye cannot see eye to eye (ctx.visibility.canSeeSoldier, the bots'
 * own rule: over low walls, not through walls) is not drawn — nor its shadow
 * or its body —, an enemy or a friend (a teammate, an ally: the radar shows
 * friends), never the local player. A fallen body is judged where it lies
 * (its pelvis, chest or head: rig/fallen.ts lyingPoint), at the height it
 * lies at, not where it stood. A body fades in and out of
 * the fog, but is judged at once the first time it is shown and as it
 * respawns: an enemy added or respawned out of sight starts hidden. A
 * flashlight's light is kept (like explosion light, it spills). Each body is
 * drawn in its team look's palette row and ring (client/looks/team-looks.ts).
 * At night a body is lit by the world's light like everything else — nothing
 * of it glows —; the local player's own and its friends' keep a quiet mark
 * (rig/draw.ts MARK: whose each body is, for the shaders).
 *
 * A state with holes (a server sends a client only what its player may know:
 * sim/interest/): a soldier may go out of the state and come back into it
 * with no word said (soldier-presence.ts). One that showed as it went fades
 * where it stood; one that lay dead lies on, its own body until its soldier
 * is up again (soldier-corpses.ts); one that comes in fades in — lying where
 * it is, if it comes in dead: nobody saw it fall.
 * Publishes each pose for the effects track's anchors (rig/anchors.ts) and
 * registers __scrim.ext.soldier.
 *
 * A jump that says the way it came (a rewind) leaves the soldier's ghosts
 * along it, as its item's look has them (rig/ghosts.ts). The forces that
 * hold (sim/forces/forces.ts: a pull) drag the fallen too (rig/corpse-pull.ts).
 */
import { climbOf } from "../build/climb";
import { damp } from "../../core/math";
import type { SimEventMap } from "../../sim/events";
import { blastPush, PUSH, pushVelocity, type BlastPush } from "../../sim/projectiles/blast-push";
import { blindness, isHeld, statusMod } from "../../sim/damage/status";
import type { GameMap } from "../../sim/game-map";
import { ITEMS } from "../../sim/content";
import { openFields, type Field } from "../../sim/forces/forces";
import { HANDS, held, wielded } from "../../sim/items/inventory";
import { eyeHeight } from "../../sim/stance";
import { friendly as friendlyTo, type TeamsView } from "../../sim/teams/teams";
import { registerDebug } from "../debug-ext";
import { lookOf } from "../looks";
import { bodyRow, teamLook, teamRing } from "../looks/team-looks";
import { wieldedRow } from "../looks/model-items";
import type { Pose } from "../interpolate";
import type { RigPose } from "../rig/body";
import { liftPose } from "../rig/lift";
import { clearPoses, publishPose } from "../rig/anchors";
import { pullCorpse } from "../rig/corpse-pull";
import { devourTarget } from "./arcana/devour-target";
import type { DrawLists } from "../frame-builder";
import { CORPSE, corpseMotion, movedPose, resetMotion, shoveCorpse, stepCorpse, type CorpseMotion } from "../rig/corpse-push";
import { layFall } from "../rig/fall-room";
import { BLAST_FALL } from "../rig/death";
import { beginFallen, clearFallen, endFallen, fallenKey, lyingPoint, publishFallen } from "../rig/fallen";
import { rosterRow } from "../../sim/interest/roster";
import { ageCorpses, corpseFade, keepCorpse, takeCorpse, type Corpse } from "./soldier-corpses";
import { Presence } from "./soldier-presence";
import { Ghosts, ghostSpots } from "../rig/ghosts";
import { bodyBuffers, drawSoldier, MARK, NO_PAINT, ORDER, type SoldierLook } from "../rig/draw";
import { addLampLight, lampGlare } from "../rig/lamp-light";
import { SoldierRig, type RigInput } from "../rig/rig";
import { BONE_THIN, INFECTION, type Rgb } from "../rig/skins";
import { actorLookOf } from "../looks/actor-looks";
import { drawCustomActorModel } from "../looks/custom-models";
import { DRAW_SCALE, toBody } from "../rig/space";
import { veiledAlpha, veiledRim, veilLookOf } from "../veil-body";
import type { ClientContext, ClientSystem, FrameInfo } from "../system";
import { handsOn, handsOnMount, seatedHands } from "../mounts";
import { rideInput, rideOf } from "../rides";
import { punchedPoint, publishPunches, retractPunches, ShownPunch } from "../shown-punch";
import { TracerClock } from "../tracer";
import { Barrels, publishBarrels, retractBarrels } from "../barrels";
import { KitWorn, packKit } from "../kit-worn";
import { convulsionOf, swayOf } from "./status-fx";
import { stillOf } from "./status-ice";
import { meleeRig, stepMeleeRig } from "./melee-rig";
import { bodyState, restraints, stepBodyState, type Restraint } from "./body-state";
import type { Body } from "./soldier-body";
import { clearCues, cueBody } from "../rig/cues";
import type { KnownSoldier } from "../../sim/known";
import { ownSoldier } from "../../sim/view";
import { drawnFor, inHands, wornRow } from "./soldier-hands";
import { ArmourWear, armingOf, cloakViewOf } from "../armour-wear";
import { gaitStyleOf } from "../rig/gait-styles";

/** A body nobody saw fall is laid down as one that fell this long ago (s): its fall is over. */
const LONG_FALLEN = 60;
/** How fast a soldier fades in and out of the fog of war (1/s). */
const SEEN_RATE = 14;
/** What something summoned leaves when it falls fades out over the last of its remains' time (s). */
const REMAINS_FADE = 1.2;
/** Extra world margin around the camera view (m) beyond which unseen living soldiers defer CPU IK. */
const OFFSCREEN_MARGIN = 6;

/** Something has raised the body soldier `s` left at its last death (sim/summons/remains.ts): that body is gone. */
const raised = (s: KnownSoldier): boolean => s.fell !== null && (s.fell.raised || s.fell.consumed === true) && s.fell.life === s.deaths;
/** Soldier `s` is down and its body has been raised since: there is no body of it to draw. */
const taken = (s: KnownSoldier): boolean => !s.alive && raised(s);
/** Soldier `s` is off the field (sim/basewar/bench.ts): it has no body at all. */
const benched = (s: KnownSoldier): boolean => !s.alive && s.offField === true;

/** How thin soldier `s`'s limbs are drawn (its row's kit: bare bones), for its shadow's capsules. */
const thinOf = (s: Pick<KnownSoldier, "actor">): number => (actorLookOf(s.actor)?.skin.bones ? BONE_THIN : 1);
/** Rim light: every soldier's, and the local player's (a faint sheen by day; at night no stronger, and as faint as the moon is: the shader's). */
const RIM = 0.2;
const RIM_LOCAL = 0.26;

export interface SoldierStats {
  drawn: number;
  hidden: number;
  corpses: number;
  flashlights: number;
}

export function soldierSystem(): ClientSystem {
  const bodies = new Map<number, Body>();
  const corpses: Corpse<Body>[] = [];
  const stats: SoldierStats = { drawn: 0, hidden: 0, corpses: 0, flashlights: 0 };
  const interp: Pose = { x: 0, y: 0, z: 0, angle: 0 };
  const look: SoldierLook = { row: 0, ring: NO_PAINT, local: false, seed: 0, alpha: 1, rim: RIM, flashlight: false, lie: null, held: 0, crouch: 0, spin: 0, heat: 0, worn: 0, kit: null, thin: 1, mark: MARK.None };
  /** The guns' barrels as shown: their heat and their rotary barrels' turn (client/barrels.ts). */
  const barrels = new Barrels();
  /** What each soldier wears, as drawn (client/kit-worn.ts: a mask, goggles, a bandage's wrap), and its scratch. */
  const kitWorn = new KitWorn();
  const kit = [0, 0, 0, 0, 0];
  const kitPacked = [0, 0, 0, 0];
  /** The teams in play (the sim's, set for its life): a soldier's palette row and ring are its team look's. */
  let teams: TeamsView = { teams: [], relations: [] };
  /** (An actor with a look of its own — a skeleton — is drawn in that, whatever its side: client/looks/actor-looks.ts.) */
  const rowOf = (s: KnownSoldier): number => bodyRow(teams, s);
  const ringOf = (s: KnownSoldier): Rgb => teamRing(teams, s.team) ?? NO_PAINT;
  /** Where a corpse lies this frame (rig/fallen.ts lyingPoint). */
  const lie = { x: 0, y: 0 };
  const unsub: (() => void)[] = [];
  /** Where the flash that last blinded each soldier went off (its head turns away from it). */
  const flashes = new Map<number, { x: number; y: number }>();
  const towardFlash = (s: KnownSoldier): number | null => {
    const f = flashes.get(s.id);
    return f && (f.x !== s.x || f.y !== s.y) ? Math.atan2(f.y - s.y, f.x - s.x) : null;
  };
  /** HE blasts since the last frame (they shove the fallen). */
  const blasts: { x: number; y: number; z: number }[] = [];
  const push: BlastPush = { strength: 0, dx: 0, dy: 0 };
  const vel = { vx: 0, vy: 0, vz: 0 };
  let now = 0;
  /** Flinches and falls wait for the tracer (keys: `s<id>`); `at` is told in frame time. */
  const tracers = new TracerClock();
  /** Each soldier's aim punch as shown: a blow's joins it as its tracer lands. */
  const punches = new ShownPunch();
  /** The local player's aim point, turned by its punch (reused). */
  const aimAt = { x: 0, y: 0 };
  /** A seated soldier's hands on its mount's grips, a rider's seat astride a saddle (reused). */
  const mountHands = seatedHands();
  const rideIn = rideInput();
  /** Reused input object for `SoldierRig.update` (avoids per-soldier per-frame allocations). */
  const rigIn: RigInput = { x: 0, y: 0, aim: 0, aimX: 0, aimY: 0, inHand: null, mode: 0, grenadeHold: 0, time: 0, dt: 0, blind: 0, toFlash: null, crouch: 0, mount: null, sway: 0, shock: 0, empty: false, shield: undefined, shake: 0, shieldTurn: 0, bearing: undefined, alert: 0, lit: false, work: null, cue: null, burden: 0, bound: 0, boundFacing: undefined, handsUp: 0, scope: 0, gait: undefined, ride: null };
  /** Off-screen unseen living soldiers whose CPU IK was deferred; snapped cleanly on wake or death. */
  const dormant = new Set<number>();
  /** Whom cuffs are going on this frame, how far they have got and from which side (systems/body-state.ts `restraints`). */
  const bound = new Map<number, Restraint>();
  /** The ghosts soldiers left along a way they came back (rig/ghosts.ts). */
  const ghosts = new Ghosts();
  /** The forces that hold this frame (they drag the fallen). */
  const fields: Field[] = [];

  /** Who the state held last frame: a soldier may go out of it and come back with no word said (soldier-presence.ts). */
  const presence = new Presence();
  const left: KnownSoldier[] = [];
  /** Whose bodies left behind were drawn last frame, and whose torches' light (the debug helpers' `corpsesShown`, `torches`). */
  const shownCorpses: number[] = [];
  const shownTorches: number[] = [];
  /** Bodies gone from the state while they still showed: each fades where it stood, as the fog of war fades one. */
  const fading: { body: Body; soldier: KnownSoldier }[] = [];

  const newBody = (rig: SoldierRig, seen: number, judged: boolean): Body => ({ rig, buf: bodyBuffers(), seen, judged, motion: corpseMotion(), shown: rig.pose, hand: null, mode: 0, lie: { x: 0, y: 0 }, melee: meleeRig(), lifted: null, blown: null, stillAt: null, state: bodyState(), armour: new ArmourWear(rig.id) });
  const bodyOf = (s: KnownSoldier): Body => {
    let b = bodies.get(s.id);
    if (!b) {
      // Back in the state, dead as it was when it went out of it: its own corpse, if that still lies there.
      // Else the one that still fades where it went out of the state a moment ago; else a new one (one that comes into
      // the state mid-match fades in; one made as the match opens is taken as it is).
      const faded = fading.findIndex((f) => f.soldier.id === s.id);
      b = (s.alive ? undefined : takeCorpse(corpses, fallenKey(s.id, s.deaths))) ?? (faded < 0 ? newBody(new SoldierRig(s.id, toBody(s.x), toBody(s.y), s.aim), 0, presence.started) : fading.splice(faded, 1)[0]!.body);
      bodies.set(s.id, b);
    }
    return b;
  };

  /**
   * Soldier `last` is gone from the state with no word of its leaving (it is out of what the local player knows): a
   * body that lies dead lies on where it fell, that soldier's still (its corpse, once the roster says the soldier is
   * up again: soldier-corpses.ts); one that showed fades where it stood; nothing else of it is kept.
   */
  function depart(last: KnownSoldier): void {
    const id = last.id;
    // A fall still waiting for its tracer is shown first.
    tracers.flush(`s${id}`);
    const b = bodies.get(id);
    bodies.delete(id);
    dormant.delete(id);
    punches.forget(id);
    flashes.delete(id);
    barrels.forget(id);
    publishPose(id, null);
    if (!b) return;
    // (Felled in the very tick it went out of the state, it is held as it stood: that death is one more.)
    const fell = b.rig.dead && last.alive ? { ...last, alive: false, deaths: last.deaths + 1 } : last;
    // A body lies on — but one something raised (it is gone), and what something summoned leaves (it goes by itself).
    if (b.rig.dead && !fell.summon) {
      if (!raised(fell)) keep(b, fell, true);
    } else if (b.seen >= 0.02) fading.push({ body: b, soldier: fell });
  }

  /** What the fallen left behind goes (a restart, a new round: client/round-clean.ts): the bodies lying and fading, the ghosts, the blasts on them. */
  function forgetLeftBehind(): void {
    fading.length = 0;
    ghosts.clear();
    corpses.length = 0;
    blasts.length = 0;
    clearFallen();
  }

  function attach(ctx: ClientContext): void {
    const ev = ctx.sim.events;
    teams = ctx.sim.state;
    // A fallen body's parts, each at the height it lies at (rig/fallen.ts lyingPoint): the line rule from the eye to it.
    canSee = (x, y, z) => ctx.visibility.canSee(x, y, z);
    const soldier = (id: number) => ctx.sim.soldier(id);
    const on = <K extends keyof SimEventMap>(type: K, fn: (e: SimEventMap[K]) => void) => unsub.push(ev.on(type, fn));
    const t = () => ctx.sim.state.time;
    unsub.push(tracers.follow(ev));
    unsub.push(kitWorn.follow((type, fn) => ev.on(type, fn)));
    publishPunches(punches);
    publishBarrels(barrels);
    // The rigs' cues are this game's from here on (a match before it in the page may have left some: rig/cues.ts).
    clearCues();
    on("spawn", (e) => {
      const s = soldier(e.soldierId);
      if (!s) return;
      // A fall still waiting for its tracer is shown first (it leaves a corpse); the sim's punch starts over.
      tracers.flush(`s${e.soldierId}`);
      punches.forget(e.soldierId);
      // Fallen: its body stays behind as a corpse, rig and all (its fall is its own: it plays on however soon the
      // soldier is back), and the soldier stands up at its spawn in a new one.
      const fell = bodies.get(s.id);
      if (fell?.rig.dead) {
        // (A body something raised meanwhile is gone: it leaves no corpse.)
        if (!raised(s)) keep(fell, s);
        bodies.delete(s.id);
      }
      const b = bodyOf(s);
      dormant.delete(s.id);
      b.rig.onSpawn(toBody(e.x), toBody(e.y), e.angle);
      b.armour.reset();
      resetMotion(b.motion);
      b.blown = null;
      // Somewhere else now: seen or not is judged afresh there (how it showed where it fell does not follow it).
      b.judged = false;
    });
    // Through a portal (the portal gun): the body is carried out of the other end, stride and all.
    on("transit", (e) => {
      if (e.what === "soldier") bodies.get(e.id)?.rig.onTransit(toBody(e.x), toBody(e.y), toBody(e.x2), toBody(e.y2), e.turn);
    });
    // A jump (a teleport, a swap, a rewind: sim/warp.ts): carried there as it stood, stride and all, nothing turned.
    // One that says the way it came leaves its ghosts along it — as it was drawn when it went, where the eye sees.
    on("warp", (e) => {
      const b = bodies.get(e.soldierId);
      if (!b) return;
      const s = soldier(e.soldierId);
      const trail = lookOf(e.item)?.warp?.ghosts;
      if (trail && e.path && s && !b.rig.dead) {
        const own = s.id === ctx.localId;
        const spots = ghostSpots([...e.path, e.x, e.y], trail);
        ghosts.leave(b.shown, lookFor(ctx, s, b), spots, trail, (x, y) => own || ctx.visibility.canSeeSoldier(x, y, eyeHeight(s), s.id));
      }
      b.rig.onTransit(toBody(e.x), toBody(e.y), toBody(e.x2), toBody(e.y2), 0);
    });
    on("shot", (e) => {
      // (A gun that fires by itself — a sentry, whose rounds are its owner's — moves nobody's arms.)
      if (!handsOn(ctx.sim, e.soldierId, e.mountId)) return;
      bodies.get(e.soldierId)?.rig.onShot(t(), e.weapon);
      barrels.onShot(e, soldier(e.soldierId));
    });
    on("reload", (e) => bodies.get(e.soldierId)?.rig.onReload(t(), e.weapon, e.stage));
    on("switch", (e) => {
      // To (or from) a riot shield: the rig draws the pistol held with it (the plate swings round on its own).
      const s = soldier(e.soldierId);
      // (Holstered — sim/items/switching.ts `holster` —, what was held is put away: the hands are empty, `to` null.)
      const to = e.to === HANDS.id ? null : drawnFor(ctx.sim, s, e.to);
      if (to !== null || e.to === HANDS.id) bodies.get(e.soldierId)?.rig.onSwitch(t(), e.from === null ? null : drawnFor(ctx.sim, s, e.from), to, e.drawTime);
    });
    // A chainsaw's pulses are no swing (its fire style cuts); a shield's bash thrusts its plate (rig/shield-arm.ts).
    on("melee", (e) => !e.pulse && bodies.get(e.soldierId)?.rig.onMelee(t(), e.heavy, e.item));
    // A fan's beat (a gust) is swung as a blade is.
    on("gust", (e) => bodies.get(e.soldierId)?.rig.onMelee(t(), false, e.item));
    // A bell rung (a pulse) too: a flick of the wrist.
    on("pulse", (e) => bodies.get(e.soldierId)?.rig.onMelee(t(), false, e.item));
    // A horn blown (a scream) kicks in the hands as a shot does.
    on("scream", (e) => bodies.get(e.soldierId)?.rig.onShot(t(), e.item));
    // A beam let go a bolt at a time (one tick a press: a storm's) kicks as a shot does; a held one is steady. (One
    // that fires by itself — a coil's, its owner's by name — kicks nobody's hands.)
    on("beam", (e) => {
      const fire = ITEMS.find(e.item)?.fire;
      if (e.hop === 0 && fire?.kind === "beam" && fire.trigger.press !== "hold" && handsOn(ctx.sim, e.soldierId, e.mountId)) bodies.get(e.soldierId)?.rig.onShot(t(), e.item);
    });
    on("charge", (e) => bodies.get(e.soldierId)?.rig.onCharge(t(), e.stage, e.item));
    on("busy", (e) => {
      const s = soldier(e.soldierId);
      // Is the thing the channel is on switched on now (worn equipment coming off)?
      const on = s?.busy?.ref !== undefined ? (s.items.find((it) => it.uid === s.busy!.ref)?.on ?? false) : false;
      bodies.get(e.soldierId)?.rig.onBusy(t(), e.what, e.state, e.item, e.time, (s && held(s)?.mode) ?? 0, on);
    });
    on("pin", (e) => bodies.get(e.soldierId)?.rig.onPin(t(), (soldier(e.soldierId)?.grenadeHold ?? 1) === 2));
    // A blast vest arming: the trigger up in the off fist; let go of, it comes down (rig.ts onTrigger).
    on("vest", (e) => {
      const b = bodies.get(e.soldierId);
      b?.rig.onTrigger(t(), e.what === "arming" ? e.time : 0);
      // (A vest gone off is gone: its wearer's body falls without it.)
      if (e.what === "detonate") b?.armour.reset();
    });
    on("throw", (e) => bodies.get(e.soldierId)?.rig.onThrow(t(), e.lob, e.kind));
    // A dummy's blows are its renderer's (renderers/dummy.ts).
    on("hit", (e) => {
      if (e.targetKind === "dummy") return;
      const hitAt = t();
      tracers.when(`s${e.targetId}`, e.attackerId, e.source, e.x, e.y, () => {
        bodies.get(e.targetId)?.rig.onHit(e.angle, e.damage + e.armourDamage);
        // The jolt to its aim, where the sim's spring has taken it by now (sim/punch.ts).
        if (e.punch !== undefined) punches.land(e.targetId, e.punch, now - hitAt);
      });
    });
    on("death", (e) => {
      if (e.victimKind === "dummy") return;
      // Down on its own floor, short of walls: along the blow, or turned along the wall, or crumpled against it.
      const lay = layFall(ctx.sim.map, e.x, e.y, e.angle);
      // A blast's kill is thrown off its feet, then flung away from it (`flingBlown`, once the tick's blasts are in).
      const blast = e.damageType === "explosive";
      tracers.when(`s${e.victimId}`, e.killerId, e.source, e.x, e.y, (at) => {
        const b = bodies.get(e.victimId);
        if (!b) return;
        if (dormant.delete(e.victimId)) b.rig.snap(toBody(e.x), toBody(e.y), soldier(e.victimId)?.aim ?? e.angle);
        b.rig.onDeath(at, e.angle, lay, blast ? BLAST_FALL : 1);
        if (blast) b.blown = { x: e.x, y: e.y, angle: e.angle };
      });
    });
    // A body raised (sim/summons/): what stands up in its place — its `spawn` came just before — gets up off the
    // floor where that body lay, its fall played backwards; and the body itself is gone (its soldier still down, it
    // is no longer drawn: `taken`; already back, the corpse it left goes).
    on("raise", (e) => {
      const up = soldier(e.summonId);
      if (up) bodyOf(up).rig.onRise(t(), e.angle, e.rise, layFall(ctx.sim.map, e.x, e.y, e.angle));
      takeCorpse(corpses, fallenKey(e.bodyId, e.life));
    });
    // A body the local player sees only now, where it fell out of its sight — its soldier long back on its feet
    // elsewhere (a server's word: sim/interest/remains.ts): a corpse laid there, its fall over, as old as it is. Or
    // (`gone`) one it holds that lies there no more.
    on("remains", (e) => {
      const key = fallenKey(e.soldierId, e.life);
      const had = takeCorpse(corpses, key);
      const row = rosterRow(ctx.sim.state, e.soldierId);
      if (e.gone || !row) return;
      const rig = had?.rig ?? new SoldierRig(e.soldierId, toBody(e.x), toBody(e.y), e.angle + Math.PI);
      if (!had) rig.onDeath(now - LONG_FALLEN, e.angle, layFall(ctx.sim.map, e.x, e.y, e.angle));
      const body = had ?? { ...newBody(rig, 1, true), shown: rig.fall(now) };
      keepCorpse(corpses, { key, side: { id: row.id, team: row.team }, life: e.life, body, row: bodyRow(teams, row), ring: teamRing(teams, row.team) ?? NO_PAINT, thin: thinOf(row), at: now - e.ago, down: null });
    });
    on("blind", (e) => flashes.set(e.soldierId, { x: e.fromX, y: e.fromY }));
    // Blasts shove the fallen once the tick's deaths are in (a body the blast killed flies too).
    on("explode", (e) => blasts.push({ x: e.x, y: e.y, z: e.z }));
    // (One heard and not seen — a server's word for it, sim/interest/ — shoves them all the same.)
    on("heard", (e) => e.of === "explode" && blasts.push({ x: e.x, y: e.y, z: e.z }));
    on("leave", (e) => {
      tracers.cancel(`s${e.soldierId}`);
      punches.forget(e.soldierId);
      bodies.delete(e.soldierId);
      dormant.delete(e.soldierId);
      flashes.delete(e.soldierId);
      barrels.forget(e.soldierId);
      presence.forget(e.soldierId);
      publishPose(e.soldierId, null);
      cueBody(e.soldierId, null);
    });
    on("reset", () => {
      punches.clear();
      barrels.clear();
      bodies.clear();
      dormant.clear();
      presence.clear();
      flashes.clear();
      clearPoses();
      forgetLeftBehind();
      clearCues();
    });
    registerDebug("soldier", {
      stats: () => ({ ...stats }),
      /** The rig's pose (body space: multiply floor coordinates by DRAW_SCALE for the world). */
      pose: (id?: number) => bodies.get(id ?? ctx.localId)?.rig.pose ?? null,
      /** The pose as drawn (a fallen body carried by blasts; body space). */
      shown: (id?: number) => bodies.get(id ?? ctx.localId)?.shown ?? null,
      corpses: () => corpses.length,
      /** Does the rig show soldier `id` fallen? (Its fall waits for the killing tracer.) */
      fallen: (id: number) => bodies.get(id)?.rig.dead ?? corpses.some((c) => c.down?.id === id),
      /** How much of soldier `id` shows through the fog of war (0 hidden .. 1 seen; null: no body of it is kept). */
      seen: (id: number) => bodies.get(id)?.seen ?? null,
      /** The bodies gone from the state that still show — fading where they stood, lying dead where they fell —: whose, and how much of each. */
      fading: () => [...fading.map((f) => ({ id: f.soldier.id, seen: f.body.seen })), ...corpses.filter((c) => c.down).map((c) => ({ id: c.side.id, seen: c.body.seen }))],
      /** Whose bodies left behind were drawn in the last frame (the soldiers' ids: a corpse the eye sees where it lies). */
      corpsesShown: () => shownCorpses.slice(),
      /** Whose flashlights threw their light into the last frame (the soldiers' ids). */
      torches: () => shownTorches.slice(),
      /** How much soldier `id` breathes idly (rig/breath.ts: 0 moving or busy .. 1 standing still). */
      breathing: (id?: number) => bodies.get(id ?? ctx.localId)?.rig.breathing ?? 0,
      /** The ghosts there are now: how solid each is (rig/ghosts.ts). */
      ghosts: () => ghosts.alphas,
    });
  }

  /** How soldier `s`'s body `b` is drawn now (the one `look`, reused). */
  function lookFor(ctx: ClientContext, s: KnownSoldier, b: Body): SoldierLook {
    const local = s.id === ctx.localId;
    const me = ownSoldier(ctx.sim, ctx.localId);
    look.row = rowOf(s);
    look.ring = ringOf(s);
    look.local = local;
    // Whose it is (rig/draw.ts MARK): the player's own, a friend's — and anyone's to a watcher with no soldier, who
    // is on every side — keep a quiet mark at night; an enemy's is lit by the world alone.
    look.mark = local ? MARK.Own : !me || friendlyTo(ctx.sim.state, me, s) ? MARK.Friend : MARK.None;
    look.seed = b.rig.seed;
    // A veil gathered over it (sim/veil.ts): what is left of it to see, and its edge (client/veil-body.ts).
    const veil = veilLookOf(s);
    // (What something summoned leaves fades over its remains' last moments: sim/summons/summon.ts.)
    const fade = s.summon && !s.alive ? Math.min(1, Math.max(0, s.summon.bones / REMAINS_FADE)) : 1;
    look.alpha = (veil ? b.seen * veiledAlpha(veil, s.veil) : b.seen) * fade;
    look.thin = thinOf(s);
    // (A side dressed in black takes a stronger rim: its team look's.)
    look.rim = (local ? RIM_LOCAL : RIM) * (teamLook(teams, s.team)?.rim ?? 1) * (veil ? veiledRim(veil, s.veil) : 1);
    // (Its light is the lamp on its shoulder, rig/lamp-light.ts: no gun's light nor head torch burns with it.)
    look.flashlight = false;
    look.lie = b.rig.dead ? b.lie : null;
    look.held = wieldedRow(s.id);
    look.crouch = s.alive ? s.crouch : 0;
    // Its gun's barrels (turned, hot), and what it wears for what it carries (a minigun's ammo pack).
    const barrel = barrels.of(s.id);
    look.spin = barrel?.angle ?? 0;
    look.heat = barrel?.heat ?? 0;
    look.worn = s.alive ? wornRow(s) : 0;
    look.kit = packKit(kitWorn.pack(s, kit), kitPacked);
    look.armour = b.armour.shown;
    look.noRing = ctx.backdrop === true;
    return look;
  }

  /** Body `b` of soldier `s`, fallen, stays where it fell: the corpse takes it whole (the soldier gets another). `down`: its soldier lies dead still. */
  function keep(b: Body, s: KnownSoldier, down = false): void {
    keepCorpse(corpses, { key: fallenKey(s.id, s.deaths), side: { id: s.id, team: s.team }, life: s.deaths, body: b, row: rowOf(s), ring: ringOf(s), thin: thinOf(s), at: now, down: down ? s : null });
  }

  /** Shove every fallen body the blasts since the last frame reach (sim/blast-push.ts's rule, PUSH.corpse). */
  function shoveBodies(map: GameMap): void {
    for (const e of blasts) {
      const shove = (pose: RigPose, m: CorpseMotion, seed: number) => {
        const x = pose.pelvis.x * DRAW_SCALE.xy + m.x;
        const y = pose.pelvis.y * DRAW_SCALE.xy + m.y;
        if (!blastPush(map, e.x, e.y, e.z, x, y, map.groundAt(x, y), seed * 997, push)) return;
        pushVelocity(push, PUSH.corpse, vel);
        shoveCorpse(m, vel.vx, vel.vy, vel.vz, seed);
      };
      for (const b of bodies.values()) if (b.rig.dead && !b.blown) shove(b.rig.pose, b.motion, b.rig.seed);
      for (const { body: b } of corpses) if (!b.blown) shove(b.rig.pose, b.motion, b.rig.seed);
    }
    for (const b of bodies.values()) if (b.blown) flingBlown(b);
    for (const { body: b } of corpses) if (b.blown) flingBlown(b);
    blasts.length = 0;
  }

  /**
   * A body a blast killed flies straight away from it, along the killing blow: harder the nearer the blast (the
   * nearest of the frame's to where it stood: the one that killed it; none, a blast's own share), turning little
   * (rig/corpse-push.ts CORPSE.fling), so it lands lying along its flight.
   */
  function flingBlown(b: Body): void {
    const k = b.blown!;
    b.blown = null;
    let near = Infinity;
    for (const e of blasts) near = Math.min(near, Math.hypot(k.x - e.x, k.y - e.y));
    const share = near === Infinity ? 0.5 : Math.max(CORPSE.flingMin, 1 - near / PUSH.radius);
    const v = CORPSE.fling * share;
    shoveCorpse(b.motion, Math.cos(k.angle) * v, Math.sin(k.angle) * v, v * CORPSE.flingLift, b.rig.seed, CORPSE.flingSpin);
  }

  /** A fallen body's motion this frame, and the pose it is drawn in. */
  function carry(pose: RigPose, m: CorpseMotion, map: GameMap, dt: number): RigPose {
    stepCorpse(m, dt, map, pose.pelvis.x * DRAW_SCALE.xy, pose.pelvis.y * DRAW_SCALE.xy);
    return movedPose(pose, m);
  }

  /**
   * Can the local player see soldier s — itself always; anyone else, friend or foe, eye to eye, as they see the player
   * (the world under the fog shows what the player's own eyes see)? Fallen, it is judged where it lies, at the height
   * it lies at (and `b.lie` says where that is).
   */
  function visible(ctx: ClientContext, s: KnownSoldier, b: Body): boolean {
    const own = s.id === ctx.localId;
    if (b.rig.dead) return own || lyingPoint(b.shown, canSee, b.lie);
    return own || ctx.visibility.canSeeSoldier(s.x, s.y, eyeHeight(s), s.id);
  }
  let canSee: (x: number, y: number, z: number) => boolean = () => true;

  /**
   * How much of soldier `s` shows now: easing in and out of the fog of war — but taken at once the first time it is
   * judged and as it respawns, so a body the local eye cannot see is never drawn fading out where it appeared.
   */
  function judge(ctx: ClientContext, s: KnownSoldier, b: Body, dt: number): void {
    const to = visible(ctx, s, b) ? 1 : 0;
    b.seen = b.judged ? damp(b.seen, to, SEEN_RATE, dt) : to;
    b.judged = true;
  }

  /**
   * Body `b` agrees with soldier `s` where no event said what became of it (a state with holes): dead with nobody
   * having seen it fall — it comes into the state dead, or its death was out of sight —, it lies where it is, its
   * fall as far on as its remains say (one that comes into the state a moment after it fell is still going down, as
   * a client that saw it fall draws it); alive with its rig still fallen — it stood up again out of sight —, the
   * fallen body stays as its corpse and it stands in a new one.
   */
  function settle(ctx: ClientContext, s: KnownSoldier, b: Body): Body {
    if (!s.alive && !b.rig.dead && !tracers.pending(`s${s.id}`)) {
      // Along the blow that felled it, from when it fell, as its remains say (sim/summons/remains.ts); with none,
      // back the way it faced, long ago.
      const fell = s.fell && s.fell.life === s.deaths ? s.fell : null;
      const angle = fell ? fell.angle : s.aim + Math.PI;
      const at = fell ? now - Math.max(0, ctx.sim.state.time - fell.at) : now - LONG_FALLEN;
      b.rig.snap(toBody(s.x), toBody(s.y), s.aim);
      b.rig.onDeath(at, angle, layFall(ctx.sim.map, s.x, s.y, angle));
      resetMotion(b.motion);
    } else if (s.alive && b.rig.dead) {
      keep(b, s);
      bodies.delete(s.id);
      return bodyOf(s);
    }
    return b;
  }

  function update(ctx: ClientContext, frame: FrameInfo): void {
    now = frame.time;
    // The shown punches move on to now; then the blows whose tracers land join them at their age.
    punches.step(frame.dt);
    tracers.advance(frame.dt, frame.time);
    barrels.update(ctx.sim.state.soldiers, frame.dt);
    // Who went out of the state with no word said (out of what the local player knows): soldier-presence.ts.
    for (const last of presence.gone(ctx.sim.state.soldiers, left)) depart(last);
    for (let i = fading.length - 1; i >= 0; i--) {
      const f = fading[i]!;
      f.body.seen = damp(f.body.seen, 0, SEEN_RATE, frame.realDt);
      if (f.body.seen < 0.02) fading.splice(i, 1);
    }
    restraints(ctx.sim, bound);
    const cam = ctx.camera.view();
    const cullH = cam.viewHeight * 0.5 + OFFSCREEN_MARGIN;
    const cullW = cam.viewHeight * 0.5 * ctx.aspect() + OFFSCREEN_MARGIN;
    for (const s of ctx.sim.state.soldiers) {
      // Off the field (a base war commander: sim/basewar/bench.ts): no body — the one it had lies or fades as one
      // gone from the state does.
      if (benched(s)) {
        if (bodies.has(s.id)) depart(s);
        continue;
      }
      const b = settle(ctx, s, bodyOf(s));
      const local = s.id === ctx.localId;
      if (!local && s.alive && !b.rig.dead && !s.flashlight && b.judged && b.seen < 0.02 && (Math.abs(s.x - cam.x) > cullW || Math.abs(s.y - cam.y) > cullH) && !(ctx.subViews && ctx.subViews.near(s.x, s.y, OFFSCREEN_MARGIN))) {
        dormant.add(s.id);
        continue;
      }
      // Down in the sim, its fall not shown yet: it still stands, gun in hand.
      const up = s.alive || !b.rig.dead;
      // How it carries itself, what its hands work at, its load and its bonds (systems/body-state.ts).
      const st = stepBodyState(ctx.sim, s, b.state, bound.get(s.id), up);
      if (s.alive) {
        b.hand = inHands(ctx.sim, s);
        b.mode = wielded(s)?.mode ?? 0;
      }
      // z: how far down it is, blended between ticks (client/interpolate.ts).
      frame.interp.pose(s.id, s.x, s.y, s.crouch, s.aim, frame.alpha, interp);
      // What it wears over its kit (client/armour-wear.ts): kept on the body as it falls.
      if (s.alive) b.armour.follow(ctx.sim, s, interp.x, interp.y, interp.angle, teamLook(teams, s.team)?.color ?? NO_PAINT, frame.time, frame.dt, ctx.weather.ground.snowCover, cloakViewOf(ctx, s), armingOf(s, ctx.sim.state.tick));
      // Manning a gun (sim/seats/): its hands on the grips, facing where the gun points (client/mounts.ts).
      const seated = s.alive ? handsOnMount(ctx.sim, s, frame.interp, frame.alpha, mountHands) : null;
      // On a ladder (a watchtower's: client/build/climb.ts): drawn on its way up it, or down, while its dial fills.
      const climb = s.alive ? climbOf(ctx.sim, s) : null;
      if (climb) {
        interp.x += climb.dx;
        interp.y += climb.dy;
      }
      // Standing up in a hull's ring (a Humvee's gunner), on a deck: posed as if on the floor, then raised (rig/lift.ts).
      const lift = s.alive ? Math.max(0, s.lift + (climb?.lift ?? 0)) / DRAW_SCALE.z : 0;
      if (seated && lift > 0) {
        seated.left.z -= lift;
        seated.right.z -= lift;
      }
      // The local soldier faces the live cursor: no tick of latency on the aim. A hit's punch turns it (and its aim point).
      // Held by a status (a taser's stun: it can't turn), it faces where the sim holds it.
      const punch = s.alive ? punches.of(s.id) : 0;
      // Stiff with cold (a status's `swing`: chilled), its aim lags the cursor: it faces where the sim turns it.
      const live = local && !seated && !(s.alive && (isHeld(s) || statusMod(s, "swing") < 1));
      const aim = (live ? Math.atan2(frame.aim.y - interp.y, frame.aim.x - interp.x) : interp.angle) + punch;
      if (live) punchedPoint(interp.x, interp.y, frame.aim.x, frame.aim.y, punch, aimAt);
      const aimX = live ? aimAt.x : interp.x + Math.cos(aim) * s.aimDist;
      const aimY = live ? aimAt.y : interp.y + Math.sin(aim) * s.aimDist;
      // Frozen solid (client/systems/status-ice.ts): its rig's clock stops — its pose held as it froze.
      if (stillOf(s)) b.stillAt ??= frame.time;
      else b.stillAt = null;
      const bx = toBody(interp.x);
      const by = toBody(interp.y);
      if (dormant.delete(s.id)) b.rig.snap(bx, by, aim);
      // The rig works in body space (rig/space.ts: the draw scale about the world's origin).
      rigIn.x = bx; rigIn.y = by; rigIn.aim = aim; rigIn.aimX = toBody(aimX); rigIn.aimY = toBody(aimY);
      rigIn.inHand = seated ? null : up ? b.hand : null; rigIn.mode = b.mode; rigIn.grenadeHold = s.grenadeHold;
      rigIn.time = b.stillAt ?? frame.time; rigIn.dt = b.stillAt === null ? frame.dt : 0;
      rigIn.blind = up ? blindness(s) : 0; rigIn.toFlash = towardFlash(s);
      const crawling = actorLookOf(s.actor)?.skin.infection === INFECTION.Crawling;
      rigIn.crouch = s.alive ? (crawling ? 1 : interp.z) : 0;
      rigIn.mount = seated; rigIn.sway = up ? swayOf(s) : 0; rigIn.shock = up ? convulsionOf(s) : 0;
      rigIn.empty = s.alive && s.reloadStage === "idle" && (wielded(s)?.mag ?? 1) === 0;
      rigIn.shield = stepMeleeRig(b.melee, s).shield; rigIn.shake = b.melee.shake; rigIn.shieldTurn = b.melee.turn;
      rigIn.bearing = st.bearing; rigIn.alert = st.alert; rigIn.lit = st.lit; rigIn.work = st.work; rigIn.cue = st.cue;
      rigIn.burden = st.burden; rigIn.bound = st.bound; rigIn.boundFacing = st.boundFacing; rigIn.handsUp = st.handsUp;
      rigIn.scope = s.alive ? s.scope : 0; rigIn.gait = b.armour.shown ? gaitStyleOf(b.armour.look.gait) : undefined;
      rigIn.ride = s.alive ? rideOf(ctx.sim, s, frame.interp, frame.alpha, rideIn) : null;
      const pose = b.rig.update(rigIn);
      const drawn = lift > 0 ? (b.lifted = liftPose(pose, lift, b.lifted)) : pose;
      publishPose(s.id, drawn);
      b.shown = drawn;
    }
    // (The match's first bodies are made: whoever comes into the state from now on comes in mid-match.)
    presence.started = true;
    const map = ctx.sim.map;
    shoveBodies(map);
    // The forces that hold drag the fallen (the sim's own rule: rig/corpse-pull.ts).
    if (openFields(ctx.sim, fields).length > 0) {
      for (const b of bodies.values()) if (b.rig.dead) pullCorpse(map, fields, b.rig.pose, b.motion, b.rig.seed, frame.dt);
      for (const { body: b } of corpses) pullCorpse(map, fields, b.rig.pose, b.motion, b.rig.seed, frame.dt);
    }
    for (const b of bodies.values()) if (b.rig.dead) b.shown = carry(b.rig.pose, b.motion, map, frame.dt);
    // Seen or not, judged on the pose as drawn (a fallen body where it lies now).
    for (const s of ctx.sim.state.soldiers) {
      const b = bodies.get(s.id);
      if (b) judge(ctx, s, b, frame.realDt);
    }
    ghosts.update(frame.dt);
    // The bodies left behind: each one's own rig plays its fall on (a soldier back early leaves one still going down).
    for (const c of corpses) {
      c.body.shown = carry(c.body.rig.fall(frame.time), c.body.motion, map, frame.dt);
      // (One whose soldier lies dead still, out of the state, goes in and out of the fog as a body in the state does.)
      if (c.down) judge(ctx, c.down, c.body, frame.realDt);
    }
    ageCorpses(corpses, now, ctx.sim.state);
    // Where each fallen body lies now, so the blood it bleeds can follow it (rig/fallen.ts).
    beginFallen();
    for (const s of ctx.sim.state.soldiers) {
      const b = bodies.get(s.id);
      if (b?.rig.dead && !taken(s)) publishFallen(fallenKey(s.id, s.deaths), b.rig.pose.pelvis.x * DRAW_SCALE.xy, b.rig.pose.pelvis.y * DRAW_SCALE.xy, b.motion);
    }
    for (const { key, body: b } of corpses) publishFallen(key, b.rig.pose.pelvis.x * DRAW_SCALE.xy, b.rig.pose.pelvis.y * DRAW_SCALE.xy, b.motion);
    endFallen();
  }

  function markCorpse(out: DrawLists, key: string, b: Body, owner: number, team: number, first: number, consumed = false): void {
    const p = b.shown.pelvis;
    devourTarget(out, `body:${key}`, { x: p.x * DRAW_SCALE.xy, y: p.y * DRAW_SCALE.xy, z: p.z * DRAW_SCALE.z }, owner, team, first, consumed);
  }

  function draw(ctx: ClientContext, frame: FrameInfo, out: Parameters<NonNullable<ClientSystem["draw"]>>[2]): void {
    const cam = ctx.camera.view();
    const state = ctx.sim.state;
    const me = ownSoldier(ctx.sim, ctx.localId);
    stats.drawn = stats.hidden = stats.corpses = stats.flashlights = 0;
    shownCorpses.length = 0;
    shownTorches.length = 0;
    for (const c of corpses) {
      const body = c.body;
      if (body.motion.consumed) {
        markCorpse(out, c.key, body, c.side.id, c.side.team, out.entities.items.length, true);
        continue;
      }
      const first = out.entities.items.length;
      if (c.down) {
        // Its soldier lies dead still, out of the state: the body it is, drawn as that soldier's.
        if (body.seen < 0.02) continue;
        drawSoldier(out, cam, body.shown, lookFor(ctx, c.down, body), body.buf, frame.time, ORDER.corpse);
        markCorpse(out, c.key, body, c.side.id, c.side.team, first);
        stats.drawn++;
        continue;
      }
      const fade = corpseFade(c, now);
      // (A friend's as an enemy's: drawn where the eye sees it — with nobody to look, everything is.)
      if (me && !lyingPoint(body.shown, canSee, lie)) continue;
      look.row = c.row;
      look.ring = c.ring;
      look.thin = c.thin;
      look.local = false;
      // (A body left behind is part of the world: lit by it alone.)
      look.mark = MARK.None;
      look.seed = body.rig.seed;
      look.alpha = fade;
      look.rim = RIM * 0.5;
      look.flashlight = false;
      look.lie = lie;
      look.held = 0;
      look.crouch = 0;
      look.spin = look.heat = look.worn = 0;
      look.kit = null;
      look.armour = body.armour.shown;
      look.noRing = ctx.backdrop === true;
      drawSoldier(out, cam, body.shown, look, body.buf, frame.time, ORDER.corpse);
      markCorpse(out, c.key, body, c.side.id, c.side.team, first);
      stats.corpses++;
      shownCorpses.push(c.side.id);
    }
    for (const s of state.soldiers) {
      // Inside a hull (a vehicle's driver or passenger): not seen. Down, its body raised (sim/summons/): none to see.
      const body = bodies.get(s.id);
      const consumed = !s.alive && (body?.motion.consumed || s.fell?.consumed);
      if (consumed && body) markCorpse(out, fallenKey(s.id, s.deaths), body, s.id, s.team, out.entities.items.length, true);
      if ((s.hidden && s.alive) || taken(s) || consumed || benched(s)) continue;
      const b = bodyOf(s);
      // Made since the last update (it never is, in a frame of the game): judged before it is drawn.
      if (!b.judged) judge(ctx, s, b, 0);
      // Its lamp's light: from the lens on its shoulder, as the sim shines it (rig/lamp-light.ts), and the glare there.
      if (addLampLight(out, s, b.rig.pose, b.buf.light, ctx.sim.map)) {
        lampGlare(ctx.glow, s, b.rig.pose, b.seen, ctx.settings.timeOfDay);
        stats.flashlights++;
        shownTorches.push(s.id);
      }
      if (b.seen < 0.02) {
        stats.hidden++;
        continue;
      }
      const local = s.id === ctx.localId;
      const first = out.entities.items.length;
      const order = local ? ORDER.local : s.alive || !b.rig.dead ? ORDER.soldier : ORDER.corpse;
      if (!s.alive || !drawCustomActorModel(out, cam, s.actor, b.shown.pelvis.x * DRAW_SCALE.xy, b.shown.pelvis.y * DRAW_SCALE.xy, 0, b.shown.aim, order)) {
        drawSoldier(out, cam, b.shown, lookFor(ctx, s, b), b.buf, frame.time, order);
      }
      if (!s.alive && b.rig.dead) markCorpse(out, fallenKey(s.id, s.deaths), b, s.id, s.team, first);
      stats.drawn++;
    }
    // Gone from the state, still fading: where each stood, as it was (its light went with it).
    for (const f of fading) {
      const fade = lookFor(ctx, f.soldier, f.body);
      fade.flashlight = false;
      drawSoldier(out, cam, f.body.shown, fade, f.body.buf, frame.time, ORDER.soldier);
      stats.drawn++;
    }
    ghosts.draw(out, cam, frame.time);
  }

  return {
    name: "soldiers",
    attach,
    update,
    draw,
    clearRound: forgetLeftBehind,
    dispose() {
      for (const u of unsub) u();
      unsub.length = 0;
      // What it published for the other systems goes with it (module state: client/rig/anchors.ts, fallen.ts).
      clearPoses();
      clearFallen();
      retractPunches(punches);
      retractBarrels(barrels);
    },
  };
}
