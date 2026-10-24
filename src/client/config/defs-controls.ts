/**
 * The Controls tab's settings (shell.md SH.4): how the keys that hold a
 * stance work, and the keys of every action a player may bind — one
 * definition an action (`bind.<action>`), its default the tokens of
 * core/bindings.ts, in the order and under the headings the page lists them —
 * and, last, the keys that run a console line (command-binds.ts).
 */
import { BINDABLE, DEFAULT_BINDINGS, type BindableAction } from "../../core/bindings";
import { binding, choice, commandBinds, named } from "./build";
import { BINDS_ID } from "./command-binds";
import type { SettingDef } from "./registry";

/** The id of the setting that binds `action`. */
export const bindId = (action: string): string => `bind.${action}`;

interface BindRow {
  readonly group: string;
  readonly label: string;
  readonly help: string;
}

/** What the page says of each action: its heading, its name, one line. */
const ROWS: Readonly<Record<BindableAction, BindRow>> = {
  up: { group: "Movement", label: "Move up", help: "Toward the top of the screen." },
  down: { group: "Movement", label: "Move down", help: "Toward the bottom of the screen." },
  left: { group: "Movement", label: "Move left", help: "Toward the left of the screen." },
  right: { group: "Movement", label: "Move right", help: "Toward the right of the screen." },
  walk: { group: "Movement", label: "Walk", help: "Slow, quiet and steady." },
  crouch: { group: "Movement", label: "Crouch", help: "Low behind cover: slow, silent, steady." },
  fire: { group: "Weapons", label: "Fire", help: "Fire, swing, or throw to the cursor." },
  alt: { group: "Weapons", label: "Aim", help: "Scope, stab, a weapon's second action." },
  reload: { group: "Weapons", label: "Reload", help: "A fresh magazine." },
  last: { group: "Weapons", label: "Last weapon", help: "Back to what was in hand before." },
  next: { group: "Weapons", label: "Next weapon", help: "The next thing carried." },
  prev: { group: "Weapons", label: "Previous weapon", help: "The thing carried before this one." },
  slot1: { group: "Weapons", label: "Primary", help: "The long gun." },
  slot2: { group: "Weapons", label: "Sidearm", help: "The pistol." },
  slot3: { group: "Weapons", label: "Blade", help: "The knife, or what else is carried to cut with." },
  slot4: { group: "Weapons", label: "Grenades", help: "Again: the next kind of grenade." },
  slot5: { group: "Weapons", label: "Heavy weapon", help: "A launcher, a machine gun." },
  slot6: { group: "Weapons", label: "Deployables", help: "Mines, charges, an ammunition box. Again: the next." },
  slot7: { group: "Weapons", label: "Consumables", help: "A bandage, a medkit. Again: the next." },
  slot8: { group: "Weapons", label: "Bomb", help: "The bomb, where a game has one: held, Fire held in a site plants it." },
  holster: { group: "Weapons", label: "Holster", help: "Empty hands: nothing held. A weapon's key takes it up again." },
  use: { group: "Kit", label: "Use", help: "Pick up, open, man a gun, take a seat." },
  drop: { group: "Kit", label: "Drop", help: "Put down what is in hand: anything, a stack one at a time." },
  dropGear: { group: "Kit", label: "Drop gear", help: "Take off and put down what is worn: the first piece, or held with its key (mask, goggles, arm gear, flashlight) that one." },
  flashlight: { group: "Kit", label: "Flashlight", help: "The lamp on your shoulder, on and off (when you wear one). At a vehicle's wheel: its lights." },
  gadget: { group: "Kit", label: "Gadget", help: "What is carried on the arm: a shield's bash." },
  mask: { group: "Kit", label: "Gas mask", help: "On and off." },
  nightVision: { group: "Kit", label: "Goggles", help: "Night vision or thermal goggles, down and up." },
  armGear: { group: "Kit", label: "Arm gear", help: "What is worn on the arm, used." },
  detonate: { group: "Kit", label: "Detonate vest", help: "Held: a blast vest worn arms, and goes off once it has. Let go first: nothing." },
  handsUp: { group: "Kit", label: "Hands up", help: "Both empty hands high: a surrender everyone sees. Holster first (0); anything taken up lowers them." },
  buy: { group: "Kit", label: "Buy", help: "The buy list, in a game with money: opened and shut." },
  ping: { group: "Team", label: "Ping", help: "A mark for your side where the pointer is. Held: the ping wheel." },
  pingWheel: { group: "Team", label: "Ping wheel", help: "The wheel at once: enemy, go, defend, help, danger." },
  scoreboard: { group: "Team", label: "Scoreboard", help: "While held." },
  radar: { group: "Team", label: "Radar zoom", help: "Near, far, the whole map." },
  horn: { group: "Other", label: "Horn", help: "A driver's." },
  engine: { group: "Other", label: "Engine", help: "A driver's: the engine on and off. Off, it rolls to a stop; W starts it too. (F at the wheel: the lights.)" },
  respawn: { group: "Other", label: "Respawn", help: "Back in at once when down; a driver's handbrake." },
  panel: { group: "Other", label: "Sandbox panel", help: "The sandbox's tools, where a match allows them." },
  brief: { group: "Other", label: "Game guide", help: "What the game in play is, how it is won and how to play it. It also shows the first time you play each game." },
  spectateNext: { group: "Spectating", label: "Next player", help: "Down: watch the next player the match lets you." },
  spectatePrev: { group: "Spectating", label: "Previous player", help: "Down: watch the one before." },
  spectateMode: { group: "Spectating", label: "Free camera", help: "Down: leave the players for a camera of your own, and back (where the match allows one)." },
  spectateFast: { group: "Spectating", label: "Free camera faster", help: "Held: the free camera moves faster." },
  teamMenu: { group: "Spectating", label: "Team menu", help: "Choose a side to play for, or spectate: watch the whole match (CS's M)." },
  chatAll: { group: "Team", label: "Chat", help: "A line to everyone. Enter sends it, Escape lets it go." },
  chatTeam: { group: "Team", label: "Team chat", help: "A line to your side alone. Enter sends it, Escape lets it go." },
};

const HOLD = named(["hold", "toggle"], { hold: "Hold", toggle: "Toggle" });

export const CONTROL_SETTINGS: readonly SettingDef[] = [
  choice("crouch", { id: "controls.crouch", tab: "controls", group: "Stance", label: "Crouch", help: "Crouch while the key is held, or the key puts you down and up.", choices: HOLD }),
  choice("walk", { id: "controls.walk", tab: "controls", group: "Stance", label: "Walk", help: "Walk while the key is held, or the key switches walking on and off.", choices: HOLD }),
  ...BINDABLE.map((action) => binding(action, DEFAULT_BINDINGS[action], { id: bindId(action), tab: "controls", ...ROWS[action] })),
  // appended (console binds: CS's `bind f "say hi; spectate"`)
  commandBinds({ id: BINDS_ID, tab: "controls", group: "Console binds", label: "Keys and lines", help: 'Keys that run a console line, once a press: bind <key> "<line>" in the console (lines apart by ;). × takes one away.' }),
];
