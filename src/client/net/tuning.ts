/**
 * The numbers the client keeps time by on a link that takes time
 * (client/net/; docs/ARCHITECTURE.md "The client's timing"). All of them in
 * one place, each with what it buys and what it costs. Ticks are the
 * server's: 1/64 s.
 */

/** Arrivals the clocks remember: two seconds of states at 64 Hz. Long enough to have seen a link's quickest message and its slowest, short enough to follow a link that changes. */
export const WINDOW = 128;

/**
 * What is later than the quickest by more than this many ticks (62 ms) is a **stall** — a stream sending a lost
 * segment again, a frozen tab — not jitter. Jitter is absorbed by a buffer (a little delay, always); a stall is not:
 * the buffer that would absorb it costs that much delay on every tick, so the picture is bridged and the soldier's
 * last command held instead.
 */
export const STALL = 4;

// ------------------------------------------------------------------ what is drawn of the others (play-out)

/**
 * The least the world is drawn behind the newest state: two states, so that there is always one to blend toward and
 * one to spare (a state up to a tick late is not seen).
 */
export const PLAY_BEHIND = 2;
/** Room kept over the latest arrival the link has shown lately, in ticks: half of one. */
export const PLAY_SPARE = 0.5;
/**
 * On a link that loses states (they come as datagrams, and one never came: net/chain.ts) the world is drawn this many
 * ticks further behind, for `CUSHION_FOR` ms after the last loss: a state lost is a state a whole tick late, which
 * `PLAY_BEHIND` alone meets with a picture that eases for a frame — one tick more (16 ms) and nothing shows.
 */
export const LOSS_CUSHION = 1;
export const CUSHION_FOR = 10_000;
/** How fast the play-out follows its target: a tick behind, a tenth faster. */
export const PLAY_GAIN = 0.1;
/** It never runs slower than this much under real time to let the buffer fill, nor faster than this much over it to catch up (a body is never drawn half as fast again as it moved). */
export const PLAY_SLOWER = 0.2;
export const PLAY_FASTER = 0.5;
/** Further behind than this (ticks: three eighths of a second) it does not catch up, it jumps: everything is where the server has it, at once. */
export const PLAY_JUMP = 24;
/**
 * The most states kept waiting to be shown (two seconds' worth). A client whose frames have stopped — a hidden tab —
 * still hears its server: what waits beyond this is shown as it arrives, so the wait never grows, and a client that
 * comes back is two seconds behind at most (and jumps).
 */
export const PLAY_KEEP = 128;
/**
 * The bridge: with less than this much known ahead of what is drawn (ticks), the play-out slows in proportion, down
 * to `BRIDGE_LEAST` of real time — a state that is a little late is met by a picture that eases, not one that stops —
 * and it never draws past the newest state: no body is carried on where nothing said it went.
 */
export const BRIDGE = 0.5;
export const BRIDGE_LEAST = 0.1;

// ------------------------------------------------------------------ what the player's commands are stamped (lead)

/**
 * Commands the command clock remembers the needs of: six seconds' worth. Longer than the states' window, because the
 * two fail differently: a state that comes later than the buffer holds is bridged, a command that does is dropped —
 * so the clock is slow to forget the worst the link has done, and quick to follow one that turned slower.
 */
export const LEAD_WINDOW = 384;
/** Ticks ahead of the server's clock the first commands are stamped, before the server has said how they arrive (156 ms: a round trip of 140 with room). Too far ahead costs a moment's delay; too little, the commands. */
export const LEAD_START = 10;
/** Until the server has told of this many commands (a second's), the clock jumps to its aim whenever it is short of it by `LEAD_SETTLE` ticks, and aims a tick further: it has not seen the link's worst yet. */
export const LEAD_SETTLING = 64;
export const LEAD_SETTLE = 0.25;
/** Room kept over the slowest command the link has shown lately, in ticks: half of one (8 ms). */
export const LEAD_SPARE = 0.5;
/** Short of its target by more than this (ticks), the command clock jumps there — those commands were coming late anyway — and by less, it runs up to `LEAD_FASTER` over real time; ahead of it, `LEAD_SLOWER` under. */
export const LEAD_JUMP = 1;
export const LEAD_FASTER = 0.2;
export const LEAD_SLOWER = 0.1;
/** How fast the command clock follows its target: a tick off, a fifth faster or slower. */
export const LEAD_GAIN = 0.2;
/** Ticks' commands sent again with each message, besides its own (net/protocol.ts `back`): the last three travel together, so two messages lost in a row lose no command. */
export const REPEATS = 2;
/** The most ticks' commands sampled in one frame (as the fixed step's: sim/fixed-step.ts); a longer hitch skips the oldest — they would come late. */
export const BURST = 8;

// ------------------------------------------------------------------ the player's own soldier (prediction)

/** A correction's size (m) from which it is not eased but taken at once: further than a body is wide and half again — no slip of a prediction, a move by fiat (a jump, a respawn, a seat). */
export const SNAP = 1;
/** How fast a smaller one is eased in: what is left of it falls to a third every this many seconds (three frames at 60 a second, and gone to the eye in six). */
export const EASE = 0.05;
/** Under this (m) nothing is left to ease. */
export const EASED = 0.0005;
/** A predicted step that carries the body further than this (m) is not a step (a portal took it): it waits for the server's word. */
export const LEAP = 0.75;
/** Commands kept behind the state shown (ticks: a second): the one the server took last is among them, for a soldier whose held command the state does not bring. */
export const HISTORY = 64;

// ------------------------------------------------------------------ what the player's own hands throw (stand-ins)

/**
 * How fast a stand-in flies before the server's own grenade is shown, as a share of its true speed: three quarters.
 * The server's own is shown a round trip and the buffer after the throw, that far behind the stand-in on the same
 * arc; a stand-in at full speed would never be caught up with, and one much slower looks thrown underarm.
 */
export const STAND_IN_PACE = 0.75;
/**
 * Once the server's own is shown the stand-in lets it catch up: it flies slower by a share of how far ahead it is —
 * at first exactly `STAND_IN_PACE`, so its pace does not step as the server's word arrives — and the gap falls away
 * by itself, the pace coming back to the true one as it does. The picture goes over where the two are this many
 * seconds of flight apart: half a frame.
 */
export const STAND_IN_MET = 0.008;
/** The least a stand-in flies at while it waits to be caught up with: half its speed. */
export const STAND_IN_SLOWEST = 0.5;
/** Seconds a stand-in flies with no word of the server's own: a throw the server never made is taken back then. */
export const STAND_IN_WAIT = 0.75;
/** What is left between a stand-in and the server's own as the picture goes over (a body it bounced off) is eased in: it falls to a third every this many seconds. */
export const STAND_IN_EASE = 0.06;
/** A stand-in further than this (m) from where its lead puts it on the server's arc has gone astray (the server's grenade met a body the stand-in knows nothing of): the picture goes over to the server's own. */
export const STAND_IN_ASTRAY = 0.35;
/** Further apart than this (m) as they meet, the two were never the same throw: the picture goes over at once. */
export const STAND_IN_APART = 2;
