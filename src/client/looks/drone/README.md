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
No simulation fields, flight rules or abilities are changed by the look.

Run `bun tools/shot.ts escort-drones /tmp/escort-shots` for the deployed models by day and night and the folded
items. `ESCORT_ONLY=combat-day,support-day,squad-night,hardware-close,folded-kits` selects views.
