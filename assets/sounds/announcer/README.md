# Round announcements

These lines are bundled, so they work offline without a speech service.

All 15 playback clips have a tactical radio treatment: 300–3400 Hz voice filtering, a presence boost, compression,
soft saturation, faint carrier hiss, and short transmit/release clicks. They are mastered to -18 LUFS with a
-2 dBTP ceiling, mono 44.1 kHz / 128 kbps MP3. The same ElevenLabs performances are preserved.

`everyone-infected.mp3` also mixes a generated zombie scream underneath the voice, ducked while it speaks, with a
short fading tail. Its original effect is `source/zombie-scream.mp3`; generation details and the clean voice revision
are in `radio.json`. That source effect is not imported by the game or shipped separately.

Rebuild the playback files with `bun tools/master-announcer.ts` (FFmpeg and FFprobe required). The tool always
reads clean voices from `radio.json`'s `sourceRef` in git history, so rerunning never adds the effect twice.

`Raiders win.` and `Task Force win.` are the ElevenLabs recordings: Clive - Determined Hero, model `eleven_v4`,
with confident delivery. The flow, generation IDs and original durations are recorded in
`examples/doghouse/announcer.json`. Downloaded on 2026-10-18; mono MP3, 44.1 kHz, 128 kbps, normalised to
-18 LUFS / -2 dBTP with FFmpeg.

The additional ElevenLabs clips in `scenarios.json` use the same Clive voice and model, downloaded on
2026-10-18 and normalised to the same format and loudness as the team victories:

| Clip ID | Spoken line |
| --- | --- |
| `round-draw` | Round draw. |
| `survivors-win` | Survivors win. |
| `everyone-infected` | Everyone is infected. |
| `red-team-win` | Red team wins. |
| `blue-team-win` | Blue team wins. |
| `green-team-win` | Green team wins. |
| `yellow-team-win` | Yellow team wins. |
| `orange-team-win` | Orange team wins. |
| `purple-team-win` | Purple team wins. |
| `cyan-team-win` | Cyan team wins. |
| `pink-team-win` | Pink team wins. |
| `thieves-win` | Thieves win. |
| `guards-win` | Guards win. |

`thieves-win` and `guards-win` were recorded on 2026-10-24, after the radio treatment's source revision: their clean
voices are kept in `source/clean/` (each clip's `clean` in `scenarios.json`), and
`bun tools/master-announcer.ts thieves-win guards-win` masters only those.

Nightfall selects the survival or infection clip for its result. Every clip is registered in
`src/audio/announcer-clips.ts`: a mode HUD selects it through `ModeBanner.sound`, or a team look through
`TeamLook.victory`: every match end that names no clip of its own, every round won in Elimination, Wildcard and
Strike, and a heist's end (the thieves' or the guards'). Color clips are ready for games that define those teams; the existing
Raiders and Task Force keep their named announcements. All clips follow effects and master volume.
