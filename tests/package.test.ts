import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// @ts-ignore: built file
import { mddAnalytics } from "../dist/index.mjs";
// @ts-ignore: built file
import { createPlugin } from "../dist/plugin.mjs";
// @ts-ignore: built file
import { GET } from "../dist/script.mjs";
// @ts-ignore: built file
import "../dist/middleware.mjs";

process.env.MDD_ANALYTICS_KEY = "k";
process.env.MDD_ANALYTICS_URL = "https://crm.test/";

const root = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const pkg = JSON.parse(read("package.json"));
const { version } = pkg;

describe("version", () => {
	it("is the same everywhere", async () => {
		const lock = JSON.parse(read("package-lock.json"));
		expect(lock.version).toBe(version);
		expect(lock.packages[""].version).toBe(version);
		expect(mddAnalytics().version).toBe(version);
		const plugin = createPlugin();
		expect(plugin.version).toBe(version);
		const fragment = await plugin.hooks["page:fragments"].handler({ page: { path: "/", url: "https://example.test/" } }, {});
		expect(fragment.src).toBe(`/_mdd/visit.js?v=${version}`);
		// Sent to the CRM as "plugin".
		expect(read("dist/plugin.mjs")).toContain(`plugin: ${JSON.stringify(version)}`);
		expect(/^## (.+)$/m.exec(read("CHANGELOG.md"))?.[1]).toBe(version);
		const readme = read("README.md");
		const named = [...readme.matchAll(/@middevondigital\/mdd-analytics@(\d[\w.-]*)/g), ...readme.matchAll(/"plugin": "(\d[\w.-]*)"/g)].map((m) => m[1]);
		expect(named.length).toBeGreaterThan(1);
		expect(new Set(named)).toEqual(new Set([version]));
	});

	it("is new whenever the browser script changes", async () => {
		const hash = createHash("sha256")
			.update(await (await (GET as any)({})).text())
			.digest("hex");
		const recorded = JSON.parse(read("tests/browser-script.json"))[version];
		expect(hash, `The browser script differs from the one recorded for ${version}. Browsers keep each version for a year, so give it a new version number with npm version (see RELEASING.md).`).toBe(recorded);
	});
});

describe("package", () => {
	it("has the names sites and the CRM rely on", () => {
		expect(mddAnalytics()).toMatchObject({ id: "mdd-analytics", format: "native", entrypoint: "mdd-analytics/plugin" });
		expect(createPlugin().id).toBe("mdd-analytics");
	});

	it("keeps the key's name readable in the built files, where the CRM looks for it", () => {
		for (const file of ["dist/plugin.mjs", "dist/script.mjs"]) expect(read(file)).toContain("MDD_ANALYTICS_KEY");
	});

	it("has no dependencies or install scripts", () => {
		expect(pkg.dependencies).toBeUndefined();
		for (const name of ["preinstall", "install", "postinstall", "prepare", "prepublish"]) expect(pkg.scripts).not.toHaveProperty(name);
	});

	it("publishes only the files needed", () => {
		const [packed] = JSON.parse(execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], { cwd: root, encoding: "utf8" }));
		expect(packed.files.map((f: { path: string }) => f.path).sort()).toEqual(
			["CHANGELOG.md", "LICENSE", "README.md", "dist/index.d.mts", "dist/index.mjs", "dist/middleware.mjs", "dist/plugin.mjs", "dist/script.mjs", "package.json", "src/OptOut.astro"].sort(),
		);
	});
});
