# Round announcements

These lines are bundled, so they work offline without a speech service.

`Raiders win.` and `Task Force win.` are the ElevenLabs recordings: Clive - Determined Hero, model `eleven_v4`,
with confident delivery. The flow, generation IDs and original durations are recorded in
`examples/doghouse/announcer.json`. Downloaded on 2026-10-18; mono MP3, 44.1 kHz, 128 kbps, normalised to
-18 LUFS / -2 dBTP with FFmpeg.

`Round draw.` is the offline fallback recorded with Windows SAPI's Microsoft David Desktop voice (rate -1):
mono MP3, 44.1 kHz, 96 kbps, high-pass 140 Hz, low-pass 7 kHz, normalised to -18 LUFS / -2 dBTP with FFmpeg.
