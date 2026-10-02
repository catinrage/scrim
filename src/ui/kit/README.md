# The UI kit

The parts the shell's screens are built from (docs/plan/milestones/shell.md SH.1): the main menu, the settings page,
the pause menu and the results, then the console. Plain TypeScript and CSS, no framework.

**The look:** a night-ops field manual. Near-black ink, bone text, the sand gold of the S logo as the only accent;
Tektur (condensed) for display, Jost for text; hairline rules, small print, cut corners like the logo's strokes.
Hierarchy by scale and space, not by boxes. The in-game HUD keeps its own faces and tokens; its menus and panels
take the kit's (a root with `.kit`, sized at the HUD's own scale where it stands in the HUD).

| File | What |
| --- | --- |
| `tokens.css` | Colours, faces, the unit (times the player's interface scale), timings: custom properties on `.kit`; small print (`.k-label`), key caps (`.k-key`), `--k-legible` for print that lies over the scene; `--k-alarm`, a warning's red; `--k-mono`, the face of what is typed and answered (Martian Mono: the console's lines). |
| `controls.css` | The controls' looks and states: list and entry, option row, slab, text button, the focus ring. |
| `fields.css` | A setting on a line (the field: stepped, switch, range), the slider, the switch, the choice, the tabs, the key slots. |
| `overlays.css` | What lies over a screen: the confirm, the toast, the tooltip, and the plate (a small framed button). |
| `kit.css` | Imports them; `src/styles.css` imports it. |
| `button.ts` | `entryButton`, `slabButton`, `textButton`, `keyCap`, `keyHint`, `setFocusMark`. |
| `list.ts` | `KitList`: a column of large entries, one in focus, a marker that travels to it. |
| `option.ts` | `KitOption`: a value to step through (a select, a stepper), its two arrows at the row's end. |
| `nav.ts` | The actions (up, down, left, right, accept, back; the tab before and after, reset, clear) and how the keyboard, a gamepad and its stick give them; `NavDevices`: all of it for a screen — its keys heard before the game's, the device in hand; `claims(e)`: would this key be the screen's now — what the game's input asks before it reads one (`Input.claimKeys`), so a menu's key is never also the game's; `holdNav()`: every screen's devices held while something lies over them all (the console) — `navHeld()` for what hears a device outside `NavDevices` (`keys.ts`: a key waited for hears nothing meanwhile). |
| `tabs.ts` | `KitTabs`: a screen's sections as words under their numbers, a gold bar travelling to the open one, the keys that turn them at the row's ends. |
| `field.ts` | `KitField`: one setting on one line — a value stepped through, a switch, or a range with its slider; a value may have a small picture before it (`figure`: a kit as worn, the crosshair as drawn), and its row then stands taller. |
| `slider.ts` | `KitSlider`: a ruled track and a stroke for its thumb; reports where the pointer pressed and dragged to. |
| `toggle.ts` | `KitToggle`: a frame with a knob, off at the left, on and gold at the right. |
| `choice.ts` | `KitChoice`: a few options side by side as words, the chosen one struck under in gold. |
| `keys.ts` | `KitKeys`: an action's keys as slots of caps; `KeyCapture`: the next key, mouse button, wheel notch or gamepad button, heard before anything else on the page. |
| `modal.ts` | `KitModal`: a question over the screen — its answers as plates, the one in focus in gold. |
| `toast.ts` | `KitToasts`: a short word at the page's edge that stays a few seconds and asks for nothing — under the radar in a match, at the right edge over a screen of the kit. The page has one (`src/main.ts`): the notice of effects that are off is its first user (`ui/skipped-notice.ts`). |
| `tooltip.ts` | `attachTooltips`: a line beside what the pointer rests on (`data-tip`). |
| `transitions.ts` | `swapPanels`: one level of a screen for another, the motion saying which way; `prefersReducedMotion`. |
| `sounds.ts` | `UiSounds`: move, adjust, confirm, back, deny, start — synthesized, through the game's audio engine. |

## Rules

- **Put `.kit` on a screen's root.** Everything inside is sized in em of the kit's unit (`--k-u`: 16px at 1280 × 720,
  24px at 1920 × 1080, 48px at 4K), so a screen is the same picture at every size: lay it out for 45 units of height
  and 80 of width, and nothing overflows or reflows.
- **One control is in focus, whatever the device.** A screen keeps the focus in its model; controls show it
  (`is-focus`) and report what the pointer does (`point`, `press`, `step`). The pointer over a control is the focus
  moving there — there is no separate hover state. The root's `data-nav` (`keys`, `pad`, `pointer`) is the device in
  hand: the focus ring shows for the first two.
- **Every control has four states:** at rest, in focus, pressed (`:active`), unavailable (`:disabled`).
- **A control shows what it is told and reports the pointer.** `render(view)` prints it; its handlers say what the
  pointer did (`point`, `press`, `step`, `drag`). The screen's model turns that, and the keyboard's and the gamepad's
  actions, into the next state — so every device changes the same thing.
- **What moves, moves by transform and opacity**, briefly, and says something (where the focus went, which way a
  level lies); a state's colour fades in over `--k-fast`. Check `prefersReducedMotion()` before animating from
  script; the page's stylesheet already cuts CSS motion short.
- **Gold is for one thing at a time:** the control in focus, or the screen's one slab.
- **Text goes in through `textContent`**; no markup from data. (A field's `figure` is the one exception: an SVG a
  pure function made from numbers, colours and fixed names — `ui/settings/figures.ts`.)

## A screen, in short

```ts
const list = new KitList("my-list", { point: (row) => act({ type: "point", row }), press: (row) => act({ type: "press", row }) });
list.setItems([{ index: "01", label: "Resume" }, { index: "02", label: "Settings" }]);
root.append(list.root);                       // root has class "kit"
window.addEventListener("keydown", (e) => {   // the keyboard; a gamepad: padActions(input) once a frame
  const action = keyAction(e.code, e.shiftKey);
  if (action) act({ type: "nav", action });
});
// after each change of the model:
list.setFocus(model.focus, root.dataset.nav !== "pointer");
sounds.play("move");
```

`src/ui/shell/` is the worked example: `model.ts` (the state and what each action does to it), `view.ts` (the DOM),
`shell.ts` (the devices, the effects). `src/ui/settings/` is the second: tabs, fields, key slots and the confirm, over
the registry of settings (`src/client/config`). `src/ui/pause/` and `src/ui/results.ts` are the smallest: a list and a
row of plates over a match (`src/ui/match-screens.ts` is their glue).

## The console

`src/ui/console/` is not a screen but a sheet over every screen (the backquote; `ui/css/console.css`): the same model,
view and glue, the kit's rule, small print, chevron, marker and key caps — and one text field, the line being typed,
which is the browser's own. While it is up it holds the game's devices (`Input.hold`) and every screen's (`holdNav`).
What it runs is `src/client/console/`: commands as definitions, the settings as variables.

## A panel that lays itself out

The sandbox panel and its pickers are not screens of the kit: they keep their own layout and walk the DOM's own focus
(`src/ui/focus.ts`). They still take the kit's parts and tokens: `src/ui/form.ts` puts the kit's slider, switch,
choice and chevrons on rows of its own (`slider`, `toggle`, `choice`, `stepper`, `group`), each bound to a value by a
getter and a setter and able to take the focus; the panel's root carries `.kit` with its type size put back to the
overlay's (`ui/css/form.css`).
