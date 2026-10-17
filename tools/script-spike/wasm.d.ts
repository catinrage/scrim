// The QuickJS wasm binaries, imported `with { type: "file" }`: Bun gives their path (embedded under --compile).
declare module "@jitl/quickjs-wasmfile-release-sync/wasm" { const path: string; export default path; }
declare module "@jitl/quickjs-ng-wasmfile-release-sync/wasm" { const path: string; export default path; }
