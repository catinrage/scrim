// The QuickJS wasm binaries, imported `with { type: "file" }`: Bun gives their path (embedded under --compile).
// (The -ng one is declared by src/script/engine/wasm.d.ts, which the game's own code imports it by.)
declare module "@jitl/quickjs-wasmfile-release-sync/wasm" { const path: string; export default path; }
