# Item sounds

Eighteen bundled ElevenLabs effects, generated with `eleven_text_to_sound_v2`. Fourteen replacement handling clips
come from [the natural foley flow](https://elevenlabs.io/app/flows/dl7igALFvorkvUGfuNYA).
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

Pickups emphasize brief cloth movement and the object's body; drops use one weighted landing. The first set's
metallic weapon pickup/drop recordings are preserved byte for byte as `cuffs-apply` and `cuffs-release`, used
when a bracelet is closed/locked and when uncuffing finishes. Those and the unchanged noise/mine effects come
from [the original flow](https://elevenlabs.io/app/flows/FJbBatuCtCrpSFNGqt6i).

Handling v2 mastering: 60 Hz high-pass, 7.5 kHz low-pass, treble reduced 4 dB above 3.2 kHz; pickup RMS targets
−25 dBFS and drop RMS −23 dBFS, with a −6 dBFS sample peak cap before MP3 encoding. Initial silence is trimmed,
with 3 ms/35 ms edge fades and at most 0.65 seconds per clip. Output is mono 44.1 kHz MP3 at 128 kbit/s.
Reproduce it with `bun tools/master-item-foley.ts <sources>`, using the manifest's `sourceFile` names.
The old cuff and noise/mine clips keep their original mastering. All source generations remain on ElevenLabs.

Audition through the game's actual audio chain with `bun tools/render-sounds.ts /tmp/item-audition pickup-weapon
drop-weapon pickup-armour-light drop-armour-heavy cuffs cuffs-release` (one command). The renderer awaits the
recorded bank so these previews use the bundled clips, rather than the synthesized fallback.
