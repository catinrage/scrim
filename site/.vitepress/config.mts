import { defineConfig } from "vitepress";

export default defineConfig({
  lang: "en-US",
  title: "Scrim SDK",
  description:
    "Build deterministic 2.5D multiplayer games, custom 3D entities, shaders, and sandboxed HUDs on the Scrim platform.",
  base: process.env.DOCS_BASE ?? "/scrim/",
  cleanUrls: true,
  lastUpdated: true,
  appearance: "dark",
  head: [
    ["link", { rel: "icon", type: "image/png", href: "/scrim/favicon.png" }],
    ["meta", { name: "theme-color", content: "#f0a93a" }],
    ["meta", { property: "og:type", content: "website" }],
    ["meta", { property: "og:title", content: "Scrim SDK — Build Games on Scrim" }],
    [
      "meta",
      {
        property: "og:description",
        content:
          "Official documentation for Scrim SDK v1.19: blank scripted engine, scrim/std, generic 3D entities, Scrim Surface HUDs, and .scrimpack packages.",
      },
    ],
  ],
  markdown: {
    theme: {
      light: "github-light",
      dark: "vitesse-dark",
    },
    lineNumbers: false,
  },
  themeConfig: {
    logo: "/scrim-logo.png",
    siteTitle: "Scrim SDK",
    search: {
      provider: "local",
      options: {
        detailedView: true,
      },
    },
    nav: [
      { text: "Guide", link: "/guide/getting-started", activeMatch: "/guide/" },
      { text: "API Reference", link: "/reference/scrim-sdk", activeMatch: "/reference/" },
      { text: "Examples", link: "/examples/tdm-dm-elimination", activeMatch: "/examples/" },
      {
        text: "v1.19.0",
        items: [
          { text: "Platform Architecture (v0.5)", link: "/guide/architecture" },
          { text: "GitHub Repository", link: "https://github.com/catinrage/scrim" },
          { text: "Releases", link: "https://github.com/catinrage/scrim/releases" },
        ],
      },
    ],
    sidebar: {
      "/guide/": [
        {
          text: "Start Here",
          items: [
            { text: "Getting Started", link: "/guide/getting-started" },
            { text: "Creator Workflow (CLI & Tools)", link: "/guide/creator-workflow" },
            { text: "Platform Architecture", link: "/guide/architecture" },
            { text: "Packages & scrim.json", link: "/guide/packages" },
          ],
        },
        {
          text: "Core Gameplay",
          items: [
            { text: "Standard Library (scrim/std)", link: "/guide/stdlib" },
            { text: "Players, Teams & Loadouts", link: "/guide/players-and-teams" },
            { text: "Generic 3D Entities", link: "/guide/entities" },
            { text: "Control Modes & Camera", link: "/guide/controls-and-camera" },
            { text: "Bots & Tactical Orders", link: "/guide/bots" },
          ],
        },
        {
          text: "UI, Graphics & Content",
          items: [
            { text: "Scrim Surface UI & Standard HUD", link: "/guide/surface-ui" },
            { text: "Custom Items, 3D Models & VFX", link: "/guide/content-and-vfx" },
            { text: "Post-Processing & GLSL Shaders", link: "/guide/graphics-and-shaders" },
          ],
        },
        {
          text: "Advanced & Production",
          items: [
            { text: "Hooks, Events & Determinism", link: "/guide/hooks-and-determinism" },
            { text: "Persistence, SQLite & HTTP", link: "/guide/persistence-and-http" },
          ],
        },
      ],
      "/reference/": [
        {
          text: "scrim SDK (v1.19.0)",
          items: [
            { text: "Core Globals, Timers & Math", link: "/reference/scrim-sdk" },
            { text: "Players & Bots", link: "/reference/players-and-bots" },
            { text: "World & 3D Entities", link: "/reference/world-and-entities" },
            { text: "Match, Rules & Content", link: "/reference/match-and-content" },
            { text: "Events & Hooks Catalog", link: "/reference/events-and-hooks" },
            { text: "Graphics, VFX & Audio", link: "/reference/graphics-vfx-audio" },
            { text: "Networking, Input & Storage", link: "/reference/networking-and-storage" },
          ],
        },
        {
          text: "Libraries, UI & Packages",
          items: [
            { text: "scrim/std Standard Library", link: "/reference/scrim-std" },
            { text: "window.ScrimUI (Surface)", link: "/reference/surface-api" },
            { text: "scrim.json Schema", link: "/reference/manifest" },
          ],
        },
      ],
      "/examples/": [
        {
          text: "Annotated Games",
          items: [
            { text: "Shadow Ops (Stealth & Surface HUD)", link: "/examples/shadow-ops" },
            { text: "TDM, DM & Elimination", link: "/examples/tdm-dm-elimination" },
            { text: "Capture the Flag (3D Entities)", link: "/examples/capture-the-flag" },
            { text: "PRISM (Shaders, Models & Surface UI)", link: "/examples/prism-showcase" },
            { text: "Top-Down RTS / Cursor Game", link: "/examples/cursor-rts" },
          ],
        },
      ],
    },
    socialLinks: [
      { icon: "discord", link: "https://discord.gg/vnHCYHsHek" },
      { icon: "github", link: "https://github.com/catinrage/scrim" },
    ],
    editLink: {
      pattern: "https://github.com/catinrage/scrim/edit/main/site/:path",
      text: "Edit this page on GitHub",
    },
    footer: {
      message: "Built for Scrim's deterministic 64 Hz QuickJS-NG & Scrim Surface platform.",
      copyright: "Scrim SDK v1.19.0",
    },
    outline: {
      level: [2, 3],
      label: "On this page",
    },
  },
});
