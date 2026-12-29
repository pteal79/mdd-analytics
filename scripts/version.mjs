/**
 * Runs inside `npm version`, after package.json has the new number. Updates the
 * README's version numbers and records the browser script's fingerprint for
 * that version. A recorded fingerprint is never replaced: browsers keep each
 * version of the script for a year, so a changed script needs a new number.
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const at = (path) => new URL(`../${path}`, import.meta.url);
const { version } = JSON.parse(readFileSync(at("package.json"), "utf8"));

if (!readFileSync(at("CHANGELOG.md"), "utf8").includes(`\n## ${version}\n`)) throw new Error(`Add "## ${version}" to CHANGELOG.md first.`);

process.env.MDD_ANALYTICS_KEY = "x";
process.env.MDD_ANALYTICS_URL = "https://crm.example.com/";
const { GET } = await import(at("dist/script.mjs").href);
const hash = createHash("sha256").update(await (await GET({})).text()).digest("hex");
const scripts = JSON.parse(readFileSync(at("tests/browser-script.json"), "utf8"));
if (scripts[version] && scripts[version] !== hash) throw new Error(`The browser script changed, but ${version} is already recorded. Use a new version number.`);
scripts[version] = hash;
writeFileSync(at("tests/browser-script.json"), `${JSON.stringify(scripts, null, "\t")}\n`);

const readme = readFileSync(at("README.md"), "utf8");
writeFileSync(
	at("README.md"),
	readme.replace(/(@middevondigital\/mdd-analytics@)\d[\w.-]*/g, `$1${version}`).replace(/("plugin": ")\d[\w.-]*/g, `$1${version}`),
);
