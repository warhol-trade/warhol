// Bundle the API into dist/server.js: our own code (apps/api + packages/core TypeScript) is compiled in,
// every npm package stays external and is loaded from node_modules at run time.
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

const core = fileURLToPath(new URL("../../packages/core/src/", import.meta.url));
// paths are relative to the app being built (npm runs this from its folder)
// usage: node build.mjs [entry] [outfile]  (defaults: the API server; the worker reuses this script)
const [entry = "src/server.ts", outfile = "dist/server.js"] = process.argv.slice(2);
await build({
  entryPoints: [entry],
  outfile,
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  sourcemap: true,
  packages: "external",
  plugins: [{
    name: "warhol-core",
    setup(b) {
      b.onResolve({ filter: /^@warhol\/core\// }, (a) => ({ path: core + a.path.slice("@warhol/core/".length) + ".ts" }));
    },
  }],
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
});
console.log(`built ${outfile}`);
