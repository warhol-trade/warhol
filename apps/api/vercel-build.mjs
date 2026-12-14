// Build the API as a Vercel function (Build Output API): one bundled file with every package compiled in, except
// sharp (native; card images are made on our own server). Output: apps/api/.vercel/output, deployed with
// `vercel deploy --prebuilt`. Every path goes to the one function; Vercel region iad1 (US East), next to Claude,
// ChatGPT, Helius, Jupiter and the database.
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { cpSync, readFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const core = fileURLToPath(new URL("../../packages/core/src/", import.meta.url));
const out = ".vercel/output/";
rmSync(out, { recursive: true, force: true });
const fn = out + "functions/index.func/";
mkdirSync(fn, { recursive: true });
await build({
  entryPoints: ["src/vercel.ts"],
  outfile: fn + "index.mjs",
  bundle: true, platform: "node", format: "esm", target: "node22", minify: false, sourcemap: false,
  external: ["sharp", "@warhol/web"],
  plugins: [{ name: "warhol-core", setup(b) { b.onResolve({ filter: /^@warhol\/core\// }, (a) => ({ path: core + a.path.slice("@warhol/core/".length) + ".ts" })); } }],
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  logLevel: "warning",
});
// sharp for Linux x64 (Vercel's machines), for coin-launch images; the card images stay on our own server
const tmp = mkdtempSync(tmpdir() + "/warhol-sharp-");
execFileSync("npm", ["install", "--no-save", "--no-audit", "--no-fund", "--os=linux", "--cpu=x64", "--libc=glibc", "--prefix", tmp, `sharp@${JSON.parse(readFileSync(fileURLToPath(new URL("../../node_modules/sharp/package.json", import.meta.url)), "utf8")).version}`], { stdio: "ignore" });
cpSync(tmp + "/node_modules", fn + "node_modules", { recursive: true });
rmSync(tmp, { recursive: true, force: true });
writeFileSync(fn + ".vc-config.json", JSON.stringify({ runtime: "nodejs22.x", handler: "index.mjs", launcherType: "Nodejs", shouldAddHelpers: false, supportsResponseStreaming: true, maxDuration: 300, regions: ["iad1"] }, null, 1));
writeFileSync(out + "config.json", JSON.stringify({ version: 3, routes: [{ src: "/(.*)", dest: "/index" }] }, null, 1));
console.log("vercel output ready");
