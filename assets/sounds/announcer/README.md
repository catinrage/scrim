# Round announcements

These three original lines are bundled, so they work offline without a speech service:
`Raiders win.`, `Task Force win.`, `Round draw.`

Recorded with Windows SAPI's Microsoft David Desktop voice (rate -1); mono MP3, 44.1 kHz, 96 kbps,
high-pass 140 Hz, low-pass 7 kHz, normalised to -18 LUFS / -2 dBTP with FFmpeg.

They are the spoken fallback, not the ElevenLabs recordings. The original ElevenLabs takes and their flow are
recorded in `examples/doghouse/announcer.json`; their download host blocked this machine with HTTP 403. Replacing
the corresponding MP3s with those takes needs no gameplay or networking change.
