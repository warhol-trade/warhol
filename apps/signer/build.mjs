// One self-contained file (all packages bundled in): the signer runs as its own system user from
// /opt/warhol-signer and must not read anything from the app's release folder.
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

const core = fileURLToPath(new URL("../../packages/core/src/", import.meta.url));
await build({
  entryPoints: ["src/signer.ts"],
  outfile: "dist/signer.js",
  bundle: true,
  platform: "node",
  target: "node24",
  format: "esm",
  sourcemap: false,
  legalComments: "none",
  banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' },
  plugins: [{
    name: "warhol-core",
    setup(b) {
      b.onResolve({ filter: /^@warhol\/core\// }, (a) => ({ path: core + a.path.slice("@warhol/core/".length) + ".ts" }));
    },
  }],
});
console.log("built dist/signer.js");
