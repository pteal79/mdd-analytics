/**
 * Builds dist/ with esbuild, and the type definitions with tsc. The browser script (src/client.ts) is minified
 * and embedded in dist/script.mjs, and the build fails if it reaches 3 KB
 * gzipped. The version comes from package.json.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, renameSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { build } from "esbuild";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const LIMIT = 3 * 1024;

const client = await build({
	entryPoints: [join(root, "src/client.ts")],
	bundle: true,
	minify: true,
	format: "iife",
	target: "es2020",
	legalComments: "none",
	write: false,
});
const code = client.outputFiles[0].text.trim();
const size = gzipSync(code).length;
if (size >= LIMIT) throw new Error(`Browser script is ${size} bytes gzipped; the limit is ${LIMIT}.`);

rmSync(join(root, "dist"), { recursive: true, force: true });
await build({
	entryPoints: ["index", "plugin", "middleware", "script"].map((n) => join(root, `src/${n}.ts`)),
	outdir: join(root, "dist"),
	outExtension: { ".js": ".mjs" },
	bundle: true,
	platform: "node",
	target: "node22",
	format: "esm",
	external: ["emdash", "astro", "virtual:*"],
	define: { __VERSION__: JSON.stringify(version), __CLIENT__: JSON.stringify(code) },
});
const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc");
execFileSync(process.execPath, [tsc, "-p", join(root, "tsconfig.types.json")], { stdio: "inherit" });
renameSync(join(root, "dist/types/index.d.ts"), join(root, "dist/index.d.mts"));
rmSync(join(root, "dist/types"), { recursive: true });
console.log(`mdd-analytics ${version}: browser script ${code.length} bytes, ${size} gzipped`);
