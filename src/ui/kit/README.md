# The UI kit

The parts the shell's screens are built from (docs/plan/milestones/shell.md SH.1): the main menu today, then
settings, the console, pause and results. Plain TypeScript and CSS, no framework.

**The look:** a night-ops field manual. Near-black ink, bone text, the sand gold of the S logo as the only accent;
Tektur (condensed) for display, Jost for text; hairline rules, small print, cut corners like the logo's strokes.
Hierarchy by scale and space, not by boxes. The in-game HUD keeps its own faces and tokens until the owner approves
this look for it.

| File | What |
| --- | --- |
| `tokens.css` | Colours, faces, the unit, timings: custom properties on `.kit`; small print (`.k-label`), key caps (`.k-key`), `--k-legible` for print that lies over the scene. |
| `controls.css` | The controls' looks and states: list and entry, option row, slab, text button, the focus ring. |
| `kit.css` | Imports the two; `src/styles.css` imports it. |
| `button.ts` | `entryButton`, `slabButton`, `textButton`, `keyCap`, `keyHint`, `setFocusMark`. |
| `list.ts` | `KitList`: a column of large entries, one in focus, a marker that travels to it. |
| `option.ts` | `KitOption`: a value to step through (a select, a stepper), its two arrows at the row's end. |
| `nav.ts` | The six actions and how the keyboard, a gamepad and its stick give them. |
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
- **What moves, moves by transform and opacity**, briefly, and says something (where the focus went, which way a
  level lies); a state's colour fades in over `--k-fast`. Check `prefersReducedMotion()` before animating from
  script; the page's stylesheet already cuts CSS motion short.
- **Gold is for one thing at a time:** the control in focus, or the screen's one slab.
- **Text goes in through `textContent`**; no markup from data.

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
`shell.ts` (the devices, the effects).

## Not here yet

Card, tabs, slider, toggle, modal, toast, tooltip: they come with the screens that need them (settings and the
console, SH.4–SH.5), and the existing form controls (`src/ui/form.ts`) move onto the kit then.
