/**
 * Why a thing left a player's replica without ending in its sight: the reasons of the `entityEnd`, `areaEnd` and
 * `smokeEnd` a server's filter makes of its own (sim/interest/events-for.ts). It is still there, **unseen**; or it
 * is **gone** — it ended out of sight, and the player sees the empty place only now. A client takes the thing away
 * and plays nothing of an end: no burst, no puff, no sound.
 *
 * On its own so that the client's handlers may ask without the filter behind them.
 */
export const LEFT = { unseen: "unseen", gone: "gone" } as const;

/** Is `reason` (an `entityEnd`'s, an `areaEnd`'s) one of the filter's own: the thing left the player's sight, it did not end in it? */
export const leftUnseen = (reason: string): boolean => reason === LEFT.unseen || reason === LEFT.gone;
