/**
 * The state as a client may know it (docs/plan principle 6: "the server only sends a client what its player may
 * know"): the types of everything the client side is handed — the view's state and what its queries find
 * (sim/view.ts) — and what a rule that a server and a client both ask is written against (sim/context.ts `SimRead`).
 *
 * They are the sim's own records cut by the field groups (sim/field-groups.ts: the very tables a server's filter
 * sends by), so the type and the wire cannot drift apart:
 *
 * - **server** fields are not there at all — a bot's mind, the dice, the shot counter that seeds a spread, what
 *   says who is owed a kill, a decoy's script. Reading one does not compile: in a client system, and in any function
 *   written against what a client knows;
 * - **public** and **presence** fields are as they are: whoever knows of the body or the thing at all has them;
 * - **team** and **owner** fields may be absent (`?`). They are there for one's own side and for oneself; of another's
 *   thing a server sends none of them, and of another's body it sends them at rest — never the truth — so that
 *   nothing reads a hole. Either way a client does not know them, and what reads one says what it does without it.
 *   `OwnSoldier`, `Own<E>` and the like are the same records with those fields there: one's own soldier, a thing one
 *   owns or sits in (sim/view.ts `ownSoldier`, `isOwn` and `ownThing` narrow to them).
 *
 * The whole records (`Soldier`, `SimState`, `ItemInstance`, an entity's) are assignable to these — the truth holds
 * all a client may know, and more — so a function written against a `Known…` takes the sim's own records too: a
 * server asks the same rule with the truth that a client asks with its share. A function that needs the whole record
 * says so in its signature, and no client can call it.
 */
import type { ENTITY_GROUPS, FieldGroup, ITEM_GROUPS, KIND_TABLES, KindRecords, LYING_ITEM_GROUPS, SOLDIER_GROUPS, STATE_GROUPS } from "./field-groups";
import type { ItemInstance } from "./items/inventory";
import type { SimState, Soldier } from "./state";
import type { Entity } from "./world/entity";

/** What whoever knows of a body or a thing knows of it. */
type Shown = "public" | "presence";
/** What only its side, or its owner, knows of it. */
type Kept = "team" | "owner";

/** The fields a table `G` puts in one of the groups `W`. */
export type FieldsIn<G, W extends FieldGroup> = { [K in keyof G]: G[K] extends W ? K : never }[keyof G];

/** `T`, each field on its own line (an intersection read as one record). */
type Flat<T> = { [K in keyof T]: T[K] };

/** Record `T` by its table `G`: the fields of the groups `There` as they are, those of `Maybe` perhaps absent, the rest not there. */
type Cut<T, G, There extends FieldGroup, Maybe extends FieldGroup = never> = Pick<T, Extract<FieldsIn<G, There>, keyof T>> & Partial<Pick<T, Extract<FieldsIn<G, Maybe>, keyof T>>>;

// ------------------------------------------------------------------ items

/** An item as whoever perceives its bearer knows it: what it is and how it is set; how much is in it is its bearer's own. */
export interface KnownItem extends Flat<Cut<ItemInstance, typeof ITEM_GROUPS, Shown, Kept>> {}
/** An item as its bearer knows it: everything but the server's own. */
export interface OwnItem extends Flat<Cut<ItemInstance, typeof ITEM_GROUPS, Shown | Kept>> {}
/** An item lying on the floor (a pickup's): it shows whether it is loaded too. */
export interface LyingItem extends Flat<Cut<ItemInstance, typeof LYING_ITEM_GROUPS, Shown, Kept>> {}

// ------------------------------------------------------------------ soldiers

type SoldierCut<There extends FieldGroup, Maybe extends FieldGroup, Item> = Flat<Omit<Cut<Soldier, typeof SOLDIER_GROUPS, There, Maybe>, "items"> & { items: Item[] }>;

/**
 * A soldier as a client may know it (see the file's comment): its public row and its body; its side's and its own
 * fields perhaps absent; nothing of the server's.
 */
export interface KnownSoldier extends SoldierCut<Shown, Kept, KnownItem> {}
/** A soldier as its side knows it: its team's fields there. */
export interface SideSoldier extends SoldierCut<Shown | "team", "owner", KnownItem> {}
/** A soldier as its own player knows it: everything but the server's own. */
export interface OwnSoldier extends SoldierCut<Shown | Kept, never, OwnItem> {}

// ------------------------------------------------------------------ entities

/** The kinds whose record `E` is (by its shape: a kind's record names no kind). */
type KindOf<E> = { [K in keyof KindRecords]: [E] extends [KindRecords[K]] ? ([KindRecords[K]] extends [E] ? K : never) : never }[keyof KindRecords];
/** The fields of entity record `E` its kind's table puts in one of the groups `W` (none for a record that is no kind's: the header alone). */
type KindFields<E, W extends FieldGroup> = KindOf<E> extends infer K ? (K extends keyof typeof KIND_TABLES ? FieldsIn<(typeof KIND_TABLES)[K], W> : never) : never;
/** The fields of entity record `E` in one of the groups `W`: its header's and its kind's. */
type EntityFields<E, W extends FieldGroup> = FieldsIn<typeof ENTITY_GROUPS, W> | KindFields<E, W>;

/** A value inside a thing as a client may know it: an item in it (a mount's gun) without the server's own. */
type Inside<V> = V extends ItemInstance ? OwnItem : V extends readonly (infer U)[] ? Inside<U>[] : V extends object ? { [K in keyof V]: Inside<V[K]> } : V;
/** A thing's fields as a client may know them: what lies there (`item`) as an item on the floor shows; items deeper in it without the server's own. */
type Shape<T> = { [K in keyof T]: K extends "item" ? (T[K] extends ItemInstance ? LyingItem : Inside<T[K]>) : Inside<T[K]> };

type EntityCut<E, Gone extends FieldGroup, Maybe extends FieldGroup> = Shape<Omit<E, EntityFields<E, Gone | Maybe>> & Partial<Pick<E, Extract<EntityFields<E, Maybe>, keyof E>>>>;

/**
 * A world object as a client may know it (see the file's comment): entity record `E` without the server's fields —
 * its header's and its kind's —, its side's and its owner's perhaps absent.
 */
export type Known<E extends Entity> = E extends Entity ? (Entity extends E ? KnownEntity : EntityCut<E, "server", Kept>) : never;
/** A world object as its side knows it: its team's fields there. */
export type Sided<E extends Entity> = E extends Entity ? EntityCut<E, "server", "owner"> : never;
/** A world object as its owner — or whoever sits in it — knows it: everything but the server's own. */
export type Own<E extends Entity> = E extends Entity ? EntityCut<E, "server", never> : never;
/** Any world object as a client may know it: the header every entity has, less the server's. */
export interface KnownEntity extends EntityCut<Entity, "server", Kept> {}

// ------------------------------------------------------------------ the state

/**
 * The state as a client may know it: its public fields, the world as its player last saw it, its side's sightings and
 * pings — in the lists, an enemy's are simply not there —, the soldiers and things it knows; nothing of the server's
 * (the dice, the id counters, whose a raised tile is).
 */
export interface KnownState extends Flat<Omit<SimState, FieldsIn<typeof STATE_GROUPS, "server"> | "soldiers" | "entities">> {
  soldiers: KnownSoldier[];
  entities: KnownEntity[];
}
