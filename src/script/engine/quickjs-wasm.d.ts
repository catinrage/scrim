// The QuickJS-ng wasm binary, imported `with { type: "file" }`: Bun gives its path (embedded under --compile), the
// page's bundler its URL.
declare module "@jitl/quickjs-ng-wasmfile-release-sync/wasm" {
  const path: string;
  export default path;
}
