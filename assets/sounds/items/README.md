# Item sounds

Eighteen bundled ElevenLabs effects, generated with `eleven_text_to_sound_v2`. The seven approved pickup clips
come from [the natural foley flow](https://elevenlabs.io/app/flows/dl7igALFvorkvUGfuNYA), and seven shorter drop
clips come from [the crisp drop flow](https://elevenlabs.io/app/flows/9L5UQ7XV6Id2sY3nl9zv).
`elevenlabs.json` records prompts, selected takes, source generations, flow nodes, sessions and mastering.
These files ship with the game and work offline.

Pickup and drop share families selected from content categories/tags and sound looks:

| Family | Items |
| --- | --- |
| weapon | Ordinary firearms and melee weapons |
| gear | Other equipment and gadgets |
| armour-light | Soft vest, stealth suit and ghillie suit |
| armour-heavy | Plate carriers, heavy armour and special plated suits |
| arcane | Magical items |
| drone | Drone kit |
| storm-staff | Stormcaller Staff |

`noise-maker-rattle` sounds when the deployed noise maker emits noise. `mine-pressure-warning` accompanies
the quarter-second pressure-mine reveal. Other sonic equipment retains its own sound recipes.
The bank uses the normal spatial voice path, wall filtering, effects/master volume and voice budget.
Before a clip finishes decoding, synthesized handling sounds remain available.

Pickups emphasize brief cloth movement and the object's body; drops use a short clack and settling clatter. The first set's
metallic weapon pickup/drop recordings are preserved byte for byte as `cuffs-apply` and `cuffs-release`, used
when a bracelet is closed/locked and when uncuffing finishes. Those and the unchanged noise/mine effects come
from [the original flow](https://elevenlabs.io/app/flows/FJbBatuCtCrpSFNGqt6i).

Pickups keep their v2 mastering and exact bytes: 60 Hz high-pass, 7.5 kHz low-pass, treble reduced 4 dB above
3.2 kHz, −25 dBFS RMS target and at most 0.65 seconds. Drop v3 mastering uses a 70 Hz high-pass and 11 kHz
low-pass, −22 dBFS RMS target and at most 0.42 seconds, retaining a clear attack. Both cap sample peaks at
−6 dBFS before MP3 encoding, trim initial silence, and use 3 ms/35 ms edge fades. Output is mono 44.1 kHz MP3
at 128 kbit/s. Reproduce drops with `bun tools/master-item-foley.ts <sources> --only=drop`, using the manifest's
`sourceFile` names; `--only=pickup` selects only pickups.
The old cuff and noise/mine clips keep their original mastering. All source generations remain on ElevenLabs.

Audition through the game's actual audio chain with `bun tools/render-sounds.ts /tmp/item-audition pickup-weapon drop-weapon cuffs cuffs-release`. The renderer awaits the
recorded bank so these previews use the bundled clips, rather than the synthesized fallback.
