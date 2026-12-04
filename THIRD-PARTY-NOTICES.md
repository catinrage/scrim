# Third-party notices

<!-- The game's own copyright line is written in at the mark below by the build (tools/copyright.ts; the name is package.json's "author"). -->
Scrim — {{copyright}}

Scrim is built with the work of others. This file lists what a build of the game carries of it, with the notices
their licences ask to be kept. It ships with the web build (beside `index.html`), with the desktop app (in its
`resources` folder) and beside the server program. The tools the game is built with — TypeScript, Playwright,
@electron/packager — are not distributed with it; Bun's runtime is, inside the server program (see Bun below).

Kept by hand, and checked against what a build bundles by `tests/third-party-notices.test.ts`: a font, a port or a
runtime dependency added without its entry here fails that test, which names what is missing.

## fdlibm

The game's deterministic maths — sin, cos, tan, atan, atan2, asin, acos, exp, log, pow and cbrt (`src/core/smath`) —
is a port to TypeScript of functions of fdlibm, the Freely Distributable LIBM. Its notices:

```
====================================================
Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.

Developed at SunSoft, a Sun Microsystems, Inc. business.
Permission to use, copy, modify, and distribute this
software is freely granted, provided that this notice
is preserved.
====================================================
```

```
====================================================
Copyright (C) 2004 by Sun Microsystems, Inc. All rights reserved.

Permission to use, copy, modify, and distribute this
software is freely granted, provided that this notice
is preserved.
====================================================
```

```
k_tan.c: Copyright 2004 Sun Microsystems, Inc. All Rights Reserved.
Permission to use, copy, modify, and distribute this software is freely
granted, provided that this notice is preserved.
```

```
s_cbrt.c: Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.
Developed at SunPro, a Sun Microsystems, Inc. business. Permission to use,
copy, modify, and distribute this software is freely granted, provided
that this notice is preserved. Optimized by Bruce D. Evans.
```

```
e_rem_pio2.c was optimized by Bruce D. Evans.
```

## Fonts

The typefaces of the interface are bundled with the game, inside its stylesheet. Each is licensed under the SIL Open
Font License, Version 1.1, reproduced once below.

### Tektur

```
Copyright 2023 The Tektur Project Authors (https://www.github.com/hyvyys/Tektur)
```

### Jost

```
Copyright 2020 The Jost Project Authors (https://github.com/indestructible-type/Jost) Jost-Italic[wght].ttf: Copyright 2020 The Jost Project Authors (https://github.com/indestructible-type/Jost)
```

### Cinzel

```
Copyright 2020 The Cinzel Project Authors (https://github.com/NDISCOVER/Cinzel)
```

### Martian Mono

The console's face. The game carries one cut of it, made from the variable font: its Latin subset at width 75 and
weight 350.

```
Copyright 2021 The Martian Mono Project Authors (https://github.com/evilmartians/mono)
```

## SIL Open Font License

```
-----------------------------------------------------------
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded,
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.
```

## Reload sounds

The reloads' recorded sounds (`reloads-*.mp3`: a magazine released and seated, a charging handle, a bolt, a shell into
a tube…) were generated for the game with ElevenLabs Sound Effects on the owner's own account; under ElevenLabs' terms
the output is the owner's. They carry no third party's notice; they are named here so a reader knows where they came
from (`tools/reload-sfx/` in the source).

## Item sounds

Eighteen bundled item foley and equipment sounds (`assets/sounds/items/*.mp3`: pickups, drops, handcuffs, noise maker
and pressure-mine warning) were generated for the game with ElevenLabs Sound Effects (`eleven_text_to_sound_v2`) on the
owner's own account; under ElevenLabs' terms the output is the owner's. Provenance, prompts and mastering details are
recorded in `assets/sounds/items/README.md` and `assets/sounds/items/elevenlabs.json`. They carry no third party's
notice, are bundled locally and require no ElevenLabs service at play time.

## Round announcements

Fifteen bundled tactical-radio announcer clips (`assets/sounds/announcer/*.mp3`: team victory lines, draws, Nightfall
survival/infection and Heist endings, plus the mixed creature accent in `everyone-infected.mp3`) were generated on the
owner's own ElevenLabs account (Clive — Determined Hero, `eleven_v4`; Sound Effects `eleven_text_to_sound_v2`); under
ElevenLabs' terms the output is the owner's. Provenance, voice settings and radio mastering are recorded in
`assets/sounds/announcer/README.md`, `assets/sounds/announcer/scenarios.json` and `assets/sounds/announcer/radio.json`.
They carry no third party's notice, are bundled locally and require no ElevenLabs service at play time.

## Deadwatch audio

Deadwatch's nine announcement and interface/creature clips (`assets/sounds/deadwatch/*.mp3`) were generated on the
owner's connected ElevenLabs account (Clive — Determined Hero, ElevenLabs v4; Sound Effects v2); under ElevenLabs'
terms the output is the owner's. Generation provenance, prompts and the tactical radio filter are recorded in
`assets/sounds/deadwatch/manifest.json`; clean source clips are retained beside it. They carry no third party's notice,
are bundled locally and require no ElevenLabs service at play time.

## Menu music

The main menu soundtrack (`assets/sounds/theme.mp3`, *Silent Breach*) is bundled locally with the game for offline
playback (`src/ui/kit/theme.ts`) and carries no third party's notice.

## quickjs-emscripten-core

Scripts (the game's mods: `src/script/`) run in QuickJS compiled to WebAssembly — on a server, and in the page where
single player hosts them. The engine is driven through quickjs-emscripten (`quickjs-emscripten-core`, and the types it
shares, `@jitl/quickjs-ffi-types`), MIT-licensed:

```
The MIT License

quickjs-emscripten copyright (c) 2019-2024 Jake Teton-Landis

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## @jitl/quickjs-ng-wasmfile-release-sync

The engine itself: QuickJS-ng, built to WebAssembly by quickjs-emscripten (the `.wasm` beside the web build's bundle,
and inside the server program). Its licences, as the package carries them — quickjs-emscripten's build and QuickJS-ng's:

```
quickjs-emscripten:
The MIT License

quickjs-emscripten copyright (c) 2019-2024 Jake Teton-Landis

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.


quickjs-ng:
The MIT License (MIT)
 
Copyright (c) 2017-2024 Fabrice Bellard
Copyright (c) 2017-2024 Charlie Gordon
Copyright (c) 2023-2025 Ben Noordhuis
Copyright (c) 2023-2025 Saúl Ibarra Corretgé

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL
THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

## Electron

The desktop app is built on Electron, which it carries whole. Electron's licence (also `LICENSE`, beside
`Scrim.exe`):

```
Copyright (c) Electron contributors
Copyright (c) 2013-2020 GitHub Inc.

Permission is hereby granted, free of charge, to any person obtaining
a copy of this software and associated documentation files (the
"Software"), to deal in the Software without restriction, including
without limitation the rights to use, copy, modify, merge, publish,
distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so, subject to
the following conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE
LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION
OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION
WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

## Chromium

Electron contains Chromium and the software Chromium is built with — V8, ANGLE, Skia, FFmpeg and many more. Their
notices are in `LICENSES.chromium.html`, which the desktop app carries beside `Scrim.exe`. The web build runs in the
player's own browser and carries none of it.

## Bun

The server program — `scrim-server.exe`, which the desktop app carries in its `resources` folder and starts to host a
game, and `scrim-server` for Linux — is the game's server and Bun's runtime in one file (Bun 1.4.2). Bun itself is
MIT-licensed. It statically links JavaScriptCore (and WebKit), which is LGPL-2 licensed: the patched version of WebKit
that Bun uses is at <https://github.com/oven-sh/webkit>, and Bun's licence file says how Bun is relinked with a changed
one. It also statically links boringssl, brotli, libarchive, lol-html, ls-hpack, ls-qpack, lsquic, mimalloc,
picohttpparser, zstd, simdutf, tinycc, uSockets, a fork of uWebSockets, zlib-ng, c-ares, ICU, libbase64, libuv (on
Windows), libdeflate, libjpeg-turbo, libspng, libwebp, highway and uucode, each under its own licence, and embeds a
set of MIT-licensed packages that stand in for Node's modules. The whole list, with every library's licence, is Bun's
`LICENSE.md`: <https://github.com/oven-sh/bun/blob/bun-v1.4.2/LICENSE.md>. The web build carries none of it.
