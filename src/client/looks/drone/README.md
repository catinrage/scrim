# Drone airframes

The piloted `quad` and its station stay in `models.ts`. Autonomous followers have independent airframes:

| Role | Silhouette / equipment | Powered accents |
| --- | --- | --- |
| Assault | Swept manta wings, enclosed twin turbines, paired gun rails | Amber |
| Heavy | Broad armoured gunship, large outboard lift fans, rotary cannon and ammunition panniers | Red |
| Medic | Pearl medical orb, three lift pods, vial packs and treatment manipulators | Mint |
| Scout | Needle hull, sensor fins, triple optical array and rotating lidar | Lime |
| Shield | Annular six-emitter array, containment lens and central reactor | Cyan |

`escorts.ts` assembles the existing model rows from `escort-combat.ts` / `escort-support.ts`; each role also has a
stopped model and a compact folded hull for its item. Shared machining details live in `escort-parts.ts`.
Materials append to the global registry in `models.ts`, preserving the existing rows.

`airframes.ts` declares the lamp anchors, shadow ellipses (eight maximum), field and scale. The renderer uses that
data, including the airframe's lean, after the ordinary visibility test. Stopped models have no powered field.
The medic's treatment channel reads the server-selected `healTarget`; it never selects a patient in client code.
`client/renderers/drone-heal.ts` draws a bowed mint filament, winding wisps, travelling motes and a segmented seal
using the existing drone glow shader. Both endpoints must be visible. The link stops during damage recovery,
when nobody qualifies, or when the drone stops supporting. Pausing freezes its motion with simulation time.

Autonomous kit and HUD names retain the word **Drone**. The piloted kit is **Remote-Controlled Drone** (**RC Drone**
in the compact HUD); its control scheme is unchanged.

Run `bun tools/shot.ts escort-drones /tmp/escort-shots` for the deployed models by day and night and the folded
items. `ESCORT_ONLY=combat-day,support-day,squad-night,hardware-close,folded-kits` selects views.
