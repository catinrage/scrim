# Round announcements

These lines are bundled, so they work offline without a speech service.

`Raiders win.` and `Task Force win.` are the ElevenLabs recordings: Clive - Determined Hero, model `eleven_v4`,
with confident delivery. The flow, generation IDs and original durations are recorded in
`examples/doghouse/announcer.json`. Downloaded on 2026-10-18; mono MP3, 44.1 kHz, 128 kbps, normalised to
-18 LUFS / -2 dBTP with FFmpeg.

`Round draw.` is the offline fallback recorded with Windows SAPI's Microsoft David Desktop voice (rate -1):
mono MP3, 44.1 kHz, 96 kbps, high-pass 140 Hz, low-pass 7 kHz, normalised to -18 LUFS / -2 dBTP with FFmpeg.

The ten additional ElevenLabs clips in `scenarios.json` use the same Clive voice and model, downloaded on
2026-10-18 and normalised to the same format and loudness as the team victories:

| Clip ID | Spoken line |
| --- | --- |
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

Nightfall selects the survival or infection clip for its result. Every clip is registered in
`src/audio/announcer-clips.ts`: a mode HUD selects it through `ModeBanner.sound`, or a team look through
`TeamLook.victory` in Team Deathmatch. Color clips are ready for games that define those teams; the existing
Raiders and Task Force keep their named announcements. All clips follow effects and master volume.
