/**
 * Interest-group bitmask definitions (`sim/field-groups.ts`, `sim/scripts/shown.ts`).
 * Kept as a leaf module so script projection helpers never create a runtime cycle with `field-groups.ts`.
 */
export type FieldGroup = "public" | "presence" | "team" | "owner" | "server";

/** The groups as bits: a set of them is a sum (`GROUPS.public | GROUPS.presence`). */
export const GROUPS = { public: 1, presence: 2, owner: 4, server: 8, team: 16 } as const satisfies Record<FieldGroup, number>;

/** Every group: the state whole. */
export const ALL_GROUPS = GROUPS.public | GROUPS.presence | GROUPS.team | GROUPS.owner | GROUPS.server;
