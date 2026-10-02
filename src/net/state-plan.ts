/**
 * The game's state as a delta walks it (net/delta.ts, net/delta-plan.ts): the
 * plans of its records, made from the sim's own tables — who may know each
 * field (sim/field-groups.ts), how it moves by itself (sim/field-steps.ts),
 * how exactly it need be known (sim/field-precision.ts). A field added to
 * the state is covered by what it declares there; nothing is listed here.
 *
 * `statePlan(how)` is the state's plan for one way of sending it:
 *
 * - **whole** (the default): every field, to the bit. What moves by itself is
 *   left out of the patches and stepped by the client; nothing else differs
 *   from plain data. (Tests, tools, a replica held against the server's own
 *   state.)
 * - **known**: the state as a client may know it (sim/known.ts) — the
 *   server's own fields are not walked and not sent. The client's copy has a
 *   soldier's and the state's at rest, as the interest filter leaves them
 *   (sim/interest/), and an entity's or an item's not at all.
 * - **precise**: fields that declare a precision travel at it — but those of
 *   the client's own soldier, which stay to the bit: its player's prediction
 *   is reconciled against them.
 *
 * The client's side needs the steps alone, and they are the same for every
 * way of sending (`STATE_STEPS_PLAN`): the wire's handshake carries a hash of
 * them (`stepsSignature`), so that two builds that would step differently do
 * not play together.
 */
import { ENTITY_EXTRA_GROUPS, ENTITY_GROUPS, ITEM_GROUPS, KIND_GROUPS, LYING_ITEM_GROUPS, SOLDIER_GROUPS, STATE_GROUPS, type FieldGroup } from "../sim/field-groups";
import { ENTITY_PRECISION, KIND_PRECISION, SIGHTING_PRECISION, SOLDIER_PRECISION } from "../sim/field-precision";
import { ENTITY_STEPS, KIND_STEPS, SIGHTING_STEPS, SOLDIER_STEPS, STATE_STEPS, type FieldStep } from "../sim/field-steps";
import { clonePlain } from "../sim/snapshot";
import { createSoldier } from "../sim/state";
import { plainOf, shadowOf } from "./delta";
import { NO_VIEW, Plan, planOf, type FieldRule, type Made, type PlanPick } from "./delta-plan";
import { STEPPERS, WALKERS } from "./walkers";

export interface PlanWay {
  /** Leave out the server's own fields: the state as a client may know it. */
  readonly known?: boolean;
  /** Fields that declare a precision travel at it (but the client's own soldier's). */
  readonly precise?: boolean;
  /** Its records are read by their keys alone, never by name (net/walkers.ts): what the tests hold the other way against. */
  readonly bare?: boolean;
}

/** What was made for these plans from the tables they are made of (tools/wire-walkers.ts). */
const MADE: Made = { walkers: WALKERS, steppers: STEPPERS };

type Groups = Readonly<Record<string, FieldGroup>>;
type Steps = Readonly<Record<string, FieldStep | undefined>>;
type Places = Readonly<Record<string, number | undefined>>;

/** What a field nobody may know is in a client's copy of the state itself: nothing of what it holds, in its own shape (sim/interest/state-for.ts). */
function nothing(v: unknown): unknown {
  if (typeof v === "number") return 0;
  if (typeof v === "string") return "";
  if (typeof v === "boolean") return false;
  return Array.isArray(v) ? [] : null;
}

/**
 * A record's rules: a field of the server's group skipped when the way is `known` (`rest`: what the client's copy has
 * in its place; absent: nothing), each field's step, its precision where it has one, and what it holds (`nests`).
 */
function rulesOf(groups: Groups, steps: Steps, places: Places | null, nests: Readonly<Record<string, FieldRule>>, known: boolean, rest: ((key: string) => (value: unknown) => unknown) | null): Record<string, FieldRule> {
  const out: Record<string, FieldRule> = {};
  for (const key in groups) {
    if (known && groups[key] === "server") {
      const made = rest?.(key);
      // (At rest in the client's copy, it would take its step there, and the server, which does not walk it, would never know.)
      if (made && steps[key]) throw new Error(`A step is declared for "${key}", a field of the server's own that rests in a client's copy`);
      out[key] = made ? { skip: true, rest: made } : { skip: true };
      continue;
    }
    const step = steps[key];
    const precision = places?.[key];
    const rule: FieldRule = { ...nests[key], ...(step ? { step } : {}), ...(precision !== undefined ? { precision } : {}) };
    if (rule.step || rule.precision !== undefined || rule.one || rule.each) out[key] = rule;
    else if (known) out[key] = {};
  }
  // (A step declared for a field no group names would be nobody's: say so at once.)
  for (const key in steps) if (!Object.hasOwn(groups, key)) throw new Error(`A step is declared for "${key}", which no field-group table names`);
  return out;
}

/** A sighting's fields (sim/state-parts.ts `Sighting`): its team's own, all of them. */
const SIGHTING_FIELDS: Groups = { team: "team", id: "team", seen: "team", x: "team", y: "team", at: "team", by: "team", life: "team" };

let atRest: Readonly<Record<string, unknown>> | null = null;
/** A soldier at rest: what its server-only fields are in a client's copy (sim/interest/bodies.ts makes its copies of the same). */
const restSoldier = (): Readonly<Record<string, unknown>> => (atRest ??= createSoldier(0, { name: "", team: 0, x: 0, y: 0 }, { nextItemUid: 1 }, []) as unknown as Record<string, unknown>);

/** A way's plans: the state's, and every record's the tables name (`kinds`: an entity's, by its kind). */
interface Plans {
  readonly state: Plan;
  readonly records: readonly Plan[];
  readonly entity: PlanPick;
}

function build(way: Required<PlanWay>): Plans {
  const { known, precise } = way;
  const unknown = known ? "skip" : "send";
  const made = way.bare ? undefined : MADE;
  const item = new Plan("item", rulesOf(ITEM_GROUPS, {}, null, {}, known, null), unknown, made);
  const lying = new Plan("item on the floor", rulesOf(LYING_ITEM_GROUPS, {}, null, {}, known, null), unknown, made);
  const soldierRest = (key: string) => (): unknown => clonePlain(restSoldier()[key]);
  const soldierNests = { items: { each: item } };
  const own = new Plan("soldier", rulesOf(SOLDIER_GROUPS, SOLDIER_STEPS, null, soldierNests, known, soldierRest), unknown, made);
  const other = precise ? new Plan("soldier (another's)", rulesOf(SOLDIER_GROUPS, SOLDIER_STEPS, SOLDIER_PRECISION, soldierNests, known, soldierRest), unknown, made) : own;
  const soldier: PlanPick = precise ? (record, view) => (record.id === view.you ? own : other) : own;
  // An entity's plan is its kind's: the header every entity has, the kind's own fields, and what any may carry.
  const kinds = new Map<string, Plan>();
  const entity: PlanPick = (record) => {
    const kind = typeof record.kind === "string" ? record.kind : "";
    let plan = kinds.get(kind);
    if (!plan) {
      const groups = { ...ENTITY_GROUPS, ...KIND_GROUPS[kind], ...ENTITY_EXTRA_GROUPS };
      const places = precise ? { ...ENTITY_PRECISION, ...KIND_PRECISION[kind] } : null;
      // (What lies there — a pickup's `item` — shows as an item on the floor does.)
      plan = new Plan(`entity ${kind}`, rulesOf(groups, { ...ENTITY_STEPS, ...KIND_STEPS[kind] }, places, { item: { one: lying } }, known, null), unknown, made);
      kinds.set(kind, plan);
    }
    return plan;
  };
  const sighting = new Plan("sighting", rulesOf(SIGHTING_FIELDS, SIGHTING_STEPS, precise ? SIGHTING_PRECISION : null, {}, false, null), "send", made);
  const nests = { soldiers: { each: soldier }, entities: { each: entity }, sightings: { each: sighting } };
  const state = new Plan("state", rulesOf(STATE_GROUPS, STATE_STEPS, null, nests, known, () => nothing), unknown, made);
  return { state, records: [state, own, ...(other === own ? [] : [other]), item, lying, sighting], entity };
}

const ways = new Map<number, Plans>();

function plansOf(way: PlanWay): Plans {
  const key = (way.known ? 1 : 0) | (way.precise ? 2 : 0) | (way.bare ? 4 : 0);
  let plans = ways.get(key);
  if (!plans) ways.set(key, (plans = build({ known: way.known === true, precise: way.precise === true, bare: way.bare === true })));
  return plans;
}

/** The state's plan for a way of sending it (see the header). One plan a way: its layouts are shared by every client sent that way. */
export const statePlan = (way: PlanWay = {}): Plan => plansOf(way).state;

/**
 * Every plan of a way that the tables name — the state's, a soldier's, an item's, each entity kind's — as whoever
 * makes their walkers reads them (tools/wire-walkers.ts).
 */
export function tablePlans(way: PlanWay = {}): Plan[] {
  const plans = plansOf(way);
  const kinds = Object.keys(KIND_GROUPS).map((kind) => planOf(plans.entity, { kind }, NO_VIEW)!);
  return [...plans.records, ...kinds];
}

/**
 * `state` as a client that is sent the known state holds it (a copy): the server's own fields at rest, or not there.
 * What the page's own client has of its match (client/listen.ts) — and what a test holds its replica against.
 */
export const knownState = <S extends object>(state: S): S => plainOf(shadowOf(state, statePlan({ known: true }))) as S;

/** The state's plan as the client's side needs it: the fields that move by themselves, whatever the way it is sent. */
export const stepsPlan = (): Plan => statePlan();

/** Every step the tables declare, as one value: what two ends must agree on to step alike (the wire's handshake carries its hash). */
export const stepsSignature = (): unknown => ({ state: STATE_STEPS, soldier: SOLDIER_STEPS, entity: ENTITY_STEPS, kinds: KIND_STEPS, sighting: SIGHTING_STEPS });
