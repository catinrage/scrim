# Custom Items, 3D SDF Models & VFX

Packages can declare brand-new weapons, hardware-accelerated 3D SDF models with PBR materials, and multi-layer particle/beam/light/decal VFX recipes — either declaratively in `data/*.json` (auto-replicated in `.scrimpack`) or dynamically from scripts.

## Custom 3D SDF Models (`data/models.json`)

Scrim renders items and props using a procedural **3D Signed Distance Field (SDF)** pipeline with animated parts (`pulse`, `spin`, `recoil`) and PBR materials (`metal`, `hex`, `emissive`):

```json
{
  "materials": {
    "obsidian-frame": {
      "color": "#1a1f2b",
      "roughness": 0.3,
      "metallic": 0.88,
      "pattern": "metal"
    },
    "prism-cyan": {
      "color": "#22e6ff",
      "roughness": 0.14,
      "emissive": "#22e6ff",
      "emissiveStrength": 3.2,
      "pattern": "emissive"
    }
  },
  "models": {
    "prism-katana": {
      "kind": "item",
      "scale": 1.15,
      "parts": [
        { "shape": "cylinder", "pos": [-0.09, 0, 0], "size": [0.18, 0.024, 0.024], "material": "obsidian-frame", "detail": "ribs", "n": 8 },
        { "shape": "ring", "pos": [0.02, 0, 0], "size": [0.048, 0.008, 0.008], "rot": [0, 90, 0], "material": "prism-cyan", "anim": "spin" },
        { "shape": "box", "pos": [0.27, 0, 0], "size": [0.46, 0.036, 0.008], "round": 0.003, "taper": 0.12, "material": "prism-cyan" }
      ]
    }
  }
}
```

Use any custom model either on a custom item (`"look": "prism-katana"`) or directly on a spawned 3D entity (`world.spawnEntity({ shape: "prism-katana", x, y })`)!

## Custom Weapons & Items

### Option A: Declarative `data/items.json`

```json
{
  "items": [
    {
      "id": "void-railgun",
      "base": "longshot",
      "name": "Void Railgun",
      "look": "void-railgun",
      "damage": 125,
      "fireRate": 95,
      "magSize": 8,
      "spread": 0.004,
      "tint": "#9b5cff",
      "sound": "cannon"
    }
  ]
}
```

### Option B: Script-Defined Variants (`items.define`)

```ts
import { items } from "scrim";

const hyperRifle = items.define("hyper-carbine", {
  extends: "carbine",
  name: "Hyper Carbine",
  damage: 42,
  rpm: 850,
  magazine: 40,
  reserve: 160,
  reloadTime: 1.4,
});

p.give(hyperRifle);
```

## Multi-Layer Custom VFX (`vfx`)

Compose up to **8 synchronized layers** (`particles`, `shock`, `light`, `beam`, `decal`) in `vfx.define(...)` or `data/vfx.json`, then trigger them anywhere in 3D space:

```ts
import { vfx } from "scrim";

vfx.define("rail-impact", {
  layers: [
    {
      kind: "particles",
      count: 28,
      shape: "spark",
      speed: [3, 12],
      gravity: 14,
      life: [0.25, 0.65],
      sizeStart: 0.14,
      sizeEnd: 0.02,
      colorStart: "#9b5cff",
      colorEnd: "#22e6ff",
      emissive: 4.5,
    },
    { kind: "shock", radius: 4.5, strength: 0.65, duration: 0.35, color: "#9b5cff" },
    { kind: "light", color: "#9b5cff", radius: 8, intensity: 2.2, duration: 0.3 },
    { kind: "decal", style: "scorch", radius: 1.4, color: "#191426", duration: 15 },
  ],
});

// Emit at impact point:
vfx.emit("rail-impact", { x: hit.x, y: hit.y, scale: 1.1 });
```

### Persistent Dynamic Lights, Beams & Decals

```ts
// Dynamic spotlight sweeping a corridor:
vfx.addLight("alert-spot", {
  x: 18,
  y: 12,
  z: 2.8,
  color: "#ff3322",
  radius: 10,
  intensity: 1.8,
  coneAngle: 0.7,
  coneDir: 0,
  pulseSpeed: 2.5,
});

// Persistent laser tether between two world points:
vfx.addBeam("tether-1", {
  x: 10,
  y: 10,
  z: 1.1,
  tx: 16,
  ty: 14,
  tz: 1.1,
  width: 0.08,
  color: "#22e6ff",
  glow: 2.5,
  jitter: 0.05,
});

// Ground warning rune:
vfx.addDecal("zone-rune", {
  x: 20,
  y: 20,
  style: "rune",
  radius: 3.5,
  color: "#f4b247",
});
```
