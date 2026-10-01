# Scrim icon and logo - selected concept 1

Created with built-in imagegen from the user's attached flat concept sheet. The selected design is the angular S at the top left of that sheet, not the rounded S from the later exploration. The chosen output is the extraction followed by the edge-cleanup edit.

The masters are 1254 × 1254 RGBA PNGs. Real alpha transparency is present in the background, corners and negative spaces. The existing premultiplied-alpha Lanczos resizer supplies 16–256 px exports and the seven-size Windows ICO, with sharpening at the smallest sizes. No presentation label, border or wordmark is included.

## Extraction prompt

Use case: background-extraction. Asset type: production game icon and logo for SCRIM. Edit target: the attached 10-concept sheet. Extract ONLY icon number 1, the angular gold S in the top-left cell. Preserve this exact angular S silhouette: wide horizontal top and bottom strokes, chamfered corners, sharp diagonal middle stroke, straight geometric cutouts. Preserve the original flat warm amber/sand-gold fill and subtle worn speckled grain. Remove everything else: dark presentation background, cell border, label 1, SCRIM heading and all other nine icons. One single centered large S mark on a square canvas with balanced clear padding about 10% each edge. Genuinely transparent alpha background, including both diagonal negative spaces. High resolution crisp edge antialiasing. No text, no border, no drop shadow, no glow, no bevel, no extrusion, no extra elements, no redesign, no rounded corners. Keep the approved design unchanged; this is a clean standalone extraction of the top-left concept.

## Final cleanup prompt

Edit this standalone SCRIM S icon for final production cleanup. Keep its exact angular S silhouette, flat gold palette and fine worn speckled texture INSIDE the solid mark. Change only alpha edges and placement: remove every detached pixel, dust fleck, fuzzy fringe and thin yellow/pink outline outside the exact polygon silhouette, including in both diagonal cutouts. All space outside the crisp antialiased polygon must have alpha zero. Negative spaces completely clean and transparent. No glow, outline, bevel, relief, shadow or extra colored edge. Recenter the whole S with equal balanced top/bottom and left/right transparent safe padding of about 10%, on a square high-resolution canvas. Preserve the selected S shape, no redesign, no text or any other elements. Return one clean usable genuinely transparent PNG.

## Integration

- desktop/icon.ts selects assets/branding/scrim-icon.png.
- src/index.html uses icons/scrim-32.png for the browser tab and icons/scrim-256.png for the loading logo.
- The page title and loading name display Scrim.
- Desktop packaging keeps its existing executable, installation paths and profile naming. Rebuilding includes the new icon; an already installed application retains its previous icon until updated.

## Verification

- 9 existing icon and bundle tests passed, including every ICO size, alpha margins and shape-area preservation.
- Project type checking passed; desktop type checking passed as part of its build.
- Web production build passed and included both referenced PNGs with hashed filenames.
- Windows desktop packaging passed for Electron 44.5.1.
- Headless Chromium loaded the bundled page with game scripts disabled to hold the loading screen for inspection: title Scrim, 256 px logo loaded, favicon served with HTTP 200 and image/png.
- Loading-screen screenshots: out/branding/loading-desktop.png and out/branding/loading-narrow.png.
- This asset change did not run a full gameplay match or install the desktop package over an existing installation.
