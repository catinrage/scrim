# Item sounds

Sixteen ElevenLabs sound effects, generated with `eleven_text_to_sound_v2` in
[this flow](https://elevenlabs.io/app/flows/FJbBatuCtCrpSFNGqt6i). `elevenlabs.json` records each prompt,
generation, flow node, session and mastered duration. These files ship with the game and work offline.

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

Mastering: mono 44.1 kHz MP3 at 128 kbit/s, 70 Hz high-pass, loudness normalization (`I=-20`, `TP=-3`, `LRA=7`),
final limiter (`limit=0.63`, `level=false`, latency compensation), 4 ms fade in and 35 ms fade out. The mine
warning is sped up twice to fit the trigger window. The source generations are unmodified on ElevenLabs.
