/**
 * What the arsenal's suppressors share (the USP-S's and the M4A1-S's cans, toggled on Alt: a channel, the hands
 * doing nothing else meanwhile, client/rig/toggle.ts turning the can): the time to screw one off or on, the same
 * for both guns, and whether a fresh gun comes with its can on.
 */

/** Seconds to screw a suppressor off or on. */
export const SUPPRESSOR_TIME = 1.5;

/**
 * Does a fresh gun with a suppressor mode (a mode tagged "silenced") come with its can screwed on? No (the owner's
 * call, 2026-10-16): every one — bought, a kit's, a rack's, given — starts in its first mode that is not silenced,
 * and Alt screws the can on (sim/items/modes.ts `startMode`). A gun keeps its mode on the floor and in the next hands.
 */
export const SUPPRESSOR_ON_AT_START = false;
