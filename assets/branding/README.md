# Scrim branding

The approved mark is concept 1 from the flat Scrim sheet: an angular sand-gold S with subtle worn print texture. The icon and logo use the same text-free transparent artwork.

- Master icon: [scrim-icon.png](scrim-icon.png), 1254 × 1254, RGBA PNG.
- Master logo: [scrim-logo.png](scrim-logo.png), identical artwork for reuse outside the game.
- Windows icon: [scrim.ico](scrim.ico), containing 16, 24, 32, 48, 64, 128 and 256 px images.
- Small PNG exports: [icons/](icons/), the same seven sizes.
- [Production notes and prompts](scrim-notes.md).

The browser tab uses the 32 px PNG; the loading screen uses the 256 px PNG. Bun bundles both files into the web build, which is also included in the desktop package. Desktop builds use the master through ICON_SOURCE in desktop/icon.ts for the executable, window, taskbar and shortcut icon.

The artwork suits dark backgrounds. Use the raster master at native resolution or smaller. The previous Echo Strike icon remains available as echo-strike-icon-02.png; its original prompt is in icon-02-notes.md.
