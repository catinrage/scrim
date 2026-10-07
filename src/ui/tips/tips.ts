/**
 * The tips the loading screens show (ui/tips/tip-line.ts), as data: each a sentence or two that is true of the game as
 * it is — checked against the code it speaks of, named beside it — and tied to modes or not (ui/tips/deck.ts: a mode
 * with tips of its own shows only those while it loads; every other wait shows the general ones). A key is named by
 * its action in braces, `{crouch}`, and prints the player's own binding; a key no binding takes by its code,
 * `{Backquote}`. A tip about something that changes is changed with it.
 */
import { HEIST_MODE } from "../../sim/heist/types";
import { STRIKE_MODE, STRIKE_PRACTICE_MODE } from "../../sim/strike/types";
import type { Tip } from "./deck";
import { BEACON_TIPS } from "./tips-beacon";
import { NIGHTFALL_TIPS } from "./tips-nightfall";
import { CTF_TIPS } from "./tips-ctf";

const HEIST = [HEIST_MODE] as const;
const STRIKE = [STRIKE_MODE] as const;
const PRACTICE = [STRIKE_PRACTICE_MODE] as const;
/** Strike's rules that practice keeps. */
const ROUNDS = [STRIKE_MODE, STRIKE_PRACTICE_MODE] as const;

/** Shown while the menu, the sandbox, a deathmatch — any mode without tips of its own — loads, and while a server is asked. */
const GENERAL: readonly Tip[] = [
  // sim/soldier-step.ts (loud: not walking, faster than MOVE.quietSpeed), sim/stance.ts (crouched speed)
  { id: "quiet-feet", text: "Running footsteps carry. Walk with {walk} held, or move crouched with {crouch}, and you make no footsteps at all." },
  // sim/shot-line.ts: chest to chest, the 2.5D line rule; a low wall is 0.95 m (sim/map-types.ts)
  { id: "low-wall", text: "A low wall covers you only when you crouch close behind it with {crouch}. Your own shots hit it too: stand up to fire over it." },
  // ui/ui-events.ts: rings for what is heard and not seen; sim/perception/hearing.ts: walls and doors cut the reach
  { id: "sound-rings", text: "What you hear but cannot see is drawn as a ring: an unseen shot, a running step, a blast. Walls and shut doors cut how far it carries." },
  // sim/smoke-carve.ts, sim/content/areas.ts (a bullet's tunnel refills in 1.75 s)
  { id: "smoke-carve", text: "Bullets carve a tunnel through smoke that closes again within two seconds, and anyone can see down it while it is open. Bots too." },
  // sim/pickup.ts (autoPickup, E swaps, G tosses a gun), sim/death.ts (the gun in hand drops)
  { id: "pick-up", text: "The fallen drop their gun. Walk over one to take it if you have room, or press {use} to swap it for yours; {drop} throws yours down." },
  // sim/items/spread.ts: no moving inaccuracy at a walk; crouching narrows the cone
  { id: "walk-aim", text: "At a walk your shots go where you aim; at a run they spread wide. Crouched, the cone is tighter still." },
  // sim/items/spread.ts: a fixed recoil pattern per weapon, starting over once the trigger rests
  { id: "recoil", text: "Every gun kicks in a fixed pattern of its own, which starts over once the trigger rests. Short bursts stay on target." },
  // sim/dark-sight.ts: an unlit soldier is seen near / gloom; lit by a lamp's pool, a shot, a flashlight
  { id: "dark", text: "On a dark night an unlit soldier is made out only close by. A lamp's pool, your muzzle flash or your flashlight ({flashlight}) shows you from afar." },
  // sim/bot-senses.ts (a bot fires at what it sees; a sound sends it to look), sim/bot-memory.ts (its guess is off)
  { id: "bots-see", text: "Bots shoot only at what they see. A sound sends them to look, and their guess at where it came from can be wrong." },
  // client/pinging.ts (tap, hold 0.2 s, the wheel), sim/pings.ts (your side sees them; bots answer)
  { id: "ping", text: "Tap {ping} to mark a spot for your side, bots included. Hold it, or press {pingWheel}, for the wheel: enemy, go, defend, help, danger." },
  // sim/content/profiles.ts: BODY_ZONES ×1.25 / ×1 / ×0.75; HELMET_ZONES
  { id: "centre-hits", text: "There are no headshots: a hit through the middle of a body does a quarter more, a graze a quarter less. A helmet takes the bonus away." },
  // sim/items/throw.ts: hold Fire to aim, let go to throw at the aim point; a tap throws at once
  { id: "throw", text: "Hold {fire} with a grenade to see its arc, and let go: it flies to where you aim. A tap throws it at once." },
  // sim/weather-mix.ts stepHearingOf: full rain 0.45 of the reach; only footsteps are masked
  { id: "rain", text: "Rain and wind drum out footsteps: in a downpour bots hear a running step at less than half the distance. Gunfire still carries." },
  // ui/console: the backquote, Tab completes, the arrows' history, `help`
  { id: "console", text: "Press {Backquote} anywhere for the console. Tab completes, the arrows bring back what you typed, and help lists every command." },
  // client/console: every setting is a variable by its id; `bind <key> <action>`
  { id: "console-vars", text: "Every setting is a console variable: type its name to read it, or a value after it to set it, as in audio.master 50%." },
  // client/replays/keeper.ts (a match's tape kept as it ends), client/console/commands/session.ts `replay`
  { id: "replays", text: "Your matches are recorded as you play. Type replay in the console to watch the last one again." },
  // ui/shell/host.ts, ui/pause/hosting.ts (the addresses in the pause menu; a click copies), net/address.ts (4477)
  { id: "host", text: "In the desktop app, Host a game starts a server for your friends. The address to give them is in the pause menu: a click copies it." },
  // ui/game-ui.ts: the panel opens for the operator in a mode with tools; ui/sandbox-panel.ts
  { id: "panel", text: "In a game of your own, {panel} opens the sandbox panel: the hour, the weather, the bots, the rules, and any weapon to try." },
];

/** Heist (sim/teams/mode-heist.ts; sim/heist/, sim/guards/). */
const HEIST_TIPS: readonly Tip[] = [
  // sim/heist/score.ts: the loot at a way out wins; every thief cuffed or down loses
  { id: "heist-goal", modes: HEIST, text: "Find the safe, crack it, take the loot and carry it to a way out. The guards win once every thief is cuffed or down." },
  // sim/dark-sight.ts, client/looks/mode-hud-heist.ts gemOf
  { id: "heist-light", modes: HEIST, text: "Past a few metres a guard sees you only if you are lit. Watch the light gem: Hidden, Half light, Exposed." },
  // sim/content/switches.ts (the fuse box: 2.5 s), sim/content/guards.ts (after 18 s a guard walks to the switch)
  { id: "heist-fuse", modes: HEIST, text: "Hold {use} at the fuse box for 2.5 s and its lamps go dark. Not for long: a guard soon walks over to set it right." },
  // sim/perception/hearing.ts (a step 9 m), sim/content/heist.ts LOOT_BAG (running with it: 14.4 m)
  { id: "heist-feet", modes: HEIST, text: "Walking ({walk}) and crouching ({crouch}) are silent. A running step is heard 9 m off — over 14 m with the loot on your back." },
  // sim/content/noise.ts: the rattle where it rests, 2.5 s at the latest, heard 14 m; guards look where it lies
  { id: "heist-noise-maker", modes: HEIST, text: "A noise maker rattles where it lands, or 2.5 s after the throw. Guards go to look where it lies: be somewhere else." },
  // sim/content/doors.ts: a wooden door at a walk 4 m, at a run 9 m; steel louder
  { id: "heist-doors", modes: HEIST, text: "Doors are loud: a wooden one opened at a walk is heard 4 m away, flung open at a run 9 m. Steel is louder still." },
  // client/looks/mode-stealth.ts (? and !, the wedge), sim/content/guards.ts (slower in the dark)
  { id: "heist-marks", modes: HEIST, text: "A guard's ? means he is suspicious, his ! that he has you. The wedge fills as he makes you out, slower in the dark." },
  // sim/content/taser.ts (a 3 s stun), sim/content/heist.ts (cuffing: 2 s), sim/content/statuses.ts (cuffed for good)
  { id: "heist-taser", modes: HEIST, text: "A guard's taser stuns you for 3 s, long enough to be cuffed — and nobody frees a cuffed thief." },
  // sim/heist/safe.ts: 8 s held; moving, letting go or a hit starts it over
  { id: "heist-safe", modes: HEIST, text: "Picking the safe takes 8 s of holding {use}. Move, let go or take a hit and it starts over." },
  // sim/heist/score.ts starsOf, sim/teams/mode-heist.ts (the alarm lasts 60 s from the last clear sighting)
  { id: "heist-alarm", modes: HEIST, text: "An alarm lasts a minute from the last time you were clearly seen, and costs a star: a heist with no alarm earns three." },
];

/** Strike (sim/teams/mode-strike.ts; sim/strike/, sim/content/strike.ts) and its practice. */
const STRIKE_TIPS: readonly Tip[] = [
  // sim/content/strike.ts freezeTime 15; sim/content/statuses.ts (frozen: no moving, no firing)
  { id: "strike-freeze", modes: STRIKE, text: "Every round opens with a 15 s freeze: nobody moves, but you can buy, switch weapons and reload." },
  // sim/content/strike.ts buyTime 20, sim/strike/buy.ts (your side's buy zone), client/strike/buy-control.ts
  { id: "strike-buy", modes: STRIKE, text: "{buy} opens the buy list, in your side's buy zone, through the freeze and the round's first 20 s." },
  // sim/content/strike.ts STRIKE_ECONOMY.kill, sim/content/strike-catalogue.ts (the AWP's own)
  { id: "strike-kill-pay", modes: STRIKE, text: "A kill pays $300 with most guns, $600 with an SMG, $900 with a shotgun and $1,500 with a knife — but only $100 with the AWP." },
  // sim/content/strike.ts loss ladder and lossStart, sim/strike/economy.ts (a win steps one rung back)
  { id: "strike-loss-ladder", modes: STRIKE, text: "Losing pays more each time in a row: $1,900 for a half's first loss, up to $3,400. A win only steps the ladder back a rung." },
  // sim/strike/buy.ts refund: the last purchase of an item, unused, while buying is open
  { id: "strike-refund", modes: STRIKE, text: "Bought the wrong thing? While buying is open, your last purchase of an item can be refunded, if you have not used it." },
  // sim/strike/buy.ts: a gun bought drops the one it replaces at your feet
  { id: "strike-drop-buy", modes: STRIKE, text: "Buying a gun drops the one it replaces at your feet: leave it for a teammate short of money." },
  // sim/strike/round.ts (sides swap at the half), sim/strike/economy.ts halfMoney ($800), sim/strike/reset.ts (fresh kits)
  { id: "strike-half", modes: STRIKE, text: "At the half the sides swap, and everyone starts again with $800, a pistol and a knife." },
  // sim/strike/reset.ts: a survivor keeps its guns refilled, its grenades and armour; the dead get the side's kit
  { id: "strike-survive", modes: ROUNDS, text: "Live through a round and you keep your guns, refilled, your grenades and your armour. The dead come back with a pistol and a knife." },
  // sim/teams/mode-strike.ts: respawnDelay null; its rule `spectate` Team only
  { id: "strike-no-respawn", modes: ROUNDS, text: "Nobody comes back inside a round: the dead watch it through their living teammates' eyes." },
  // sim/teams/mode-strike.ts onDeath flingGun; sim/round-reset.ts (loose weapons go at the next round)
  { id: "strike-fling", modes: ROUNDS, text: "A soldier's gun flies from his hands as he falls. Pick it up: it may be better than yours, and it is gone next round." },
  // sim/content/strike.ts STRIKE_PRACTICE_OPTIONS, sim/strike/buy.ts (free, anywhere, all round)
  { id: "practice-free", modes: PRACTICE, text: "In practice everything is free and can be bought anywhere, all round, with {buy}. There is no round clock." },
  // sim/teams/mode-strike.ts (practice keeps the tools), ui/game-ui.ts (the panel)
  { id: "practice-panel", modes: PRACTICE, text: "Practice keeps the sandbox tools: {panel} opens the panel for bots, the hour, the weather and the rules." },
];

/** Every tip, in the order each pool goes round. */
export const TIPS: readonly Tip[] = [...GENERAL, ...HEIST_TIPS, ...STRIKE_TIPS, ...BEACON_TIPS, ...NIGHTFALL_TIPS, ...CTF_TIPS];
