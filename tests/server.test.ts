import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// @ts-ignore: built file
import { onRequest } from "../dist/middleware.mjs";
// @ts-ignore: built file
import { createPlugin } from "../dist/plugin.mjs";
// @ts-ignore: built file
import { GET } from "../dist/script.mjs";

const KEY = "secret-key-do-not-leak-1234567890";
const SITE = "https://example.test";
const COLLECT = `${SITE}/_emdash/api/plugins/mdd-analytics/collect`;
const VIEW = "3f0c8a52-6d0e-4b7e-9d55-0a3f7d1f2b11";

interface Got {
	headers: Record<string, string | string[] | undefined>;
	body: any;
	raw: string;
}
let crm: Server;
let got: Got[];
let delay = 0;
let status = 204;
let plugin: any;
let logs: string[];

const settle = (ms = 80) => new Promise((r) => setTimeout(r, ms));

beforeEach(async () => {
	got = [];
	delay = 0;
	status = 204;
	crm = createServer((req, res) => {
		let raw = "";
		req.on("data", (c) => (raw += c));
		req.on("end", () => {
			got.push({ headers: req.headers, raw, body: JSON.parse(raw) });
			setTimeout(() => res.writeHead(status, status === 302 ? { location: "http://127.0.0.1:1/" } : {}).end(), delay);
		});
	});
	await new Promise<void>((r) => crm.listen(0, "127.0.0.1", r));
	process.env.MDD_ANALYTICS_KEY = KEY;
	process.env.MDD_ANALYTICS_URL = `http://127.0.0.1:${(crm.address() as AddressInfo).port}/events`;
	plugin = createPlugin();
	logs = [];
	for (const m of ["log", "info", "warn", "error", "debug"] as const)
		vi.spyOn(console, m).mockImplementation((...a) => void logs.push(a.map(String).join(" ")));
});

afterEach(async () => {
	vi.restoreAllMocks();
	delete process.env.MDD_ANALYTICS_KEY;
	delete process.env.MDD_ANALYTICS_URL;
	delete process.env.NODE_ENV;
	crm.closeAllConnections();
	await new Promise((r) => crm.close(r));
	// Whatever a test did, the key never reached a log.
	expect(logs.join("\n")).not.toContain(KEY);
});

const pageview = (extra: object = {}) => ({
	type: "pageview",
	name: null,
	view: VIEW,
	path: "/contact",
	title: "Contact",
	referrer: "www.google.com",
	screen: "mobile",
	utm: null,
	data: {},
	...extra,
});
const event = (name: string, data: object = {}) => pageview({ type: "event", name, data });

/** Posts through the plugin's middleware and route, as EmDash would. */
async function post(
	body: unknown,
	{ headers = {}, user, middleware = true, url = COLLECT }: { headers?: Record<string, string | null>; user?: object; middleware?: boolean; url?: string } = {},
): Promise<number> {
	const h = new Headers({ origin: SITE, "x-real-ip": "203.0.113.9", "user-agent": "TestBrowser/1.0" });
	for (const [k, v] of Object.entries(headers)) v === null ? h.delete(k) : h.set(k, v);
	const request = new Request(url, { method: "POST", headers: h });
	const run = () =>
		plugin.routes.collect.handler({ request, input: typeof body === "string" ? body : JSON.stringify(body), site: { url: SITE } });
	const context = { url: new URL(url), request, locals: { user }, isPrerendered: false };
	const res = middleware ? await (onRequest as any)(context, run) : await run();
	return res.status;
}

const fragment = (path = "/about", query = "") =>
	plugin.hooks["page:fragments"].handler({ page: { path, url: `${SITE}${path}${query}` } }, {});

describe("settings", () => {
	const off: [string, Record<string, string | undefined>][] = [
		["no key", { MDD_ANALYTICS_KEY: undefined }],
		["no address", { MDD_ANALYTICS_URL: undefined }],
		["blank key", { MDD_ANALYTICS_KEY: "  " }],
		["key with a line break", { MDD_ANALYTICS_KEY: "a\nb" }],
		["address that isn't one", { MDD_ANALYTICS_URL: "crm.example.com" }],
		["plain http address", { MDD_ANALYTICS_URL: "http://crm.example.com/x" }],
		["address with a password", { MDD_ANALYTICS_URL: "https://u:p@crm.example.com/x" }],
	];
	it.each(off)("does nothing with %s", async (_n, env) => {
		for (const [k, v] of Object.entries(env)) v === undefined ? delete process.env[k] : (process.env[k] = v);
		const sent = vi.spyOn(globalThis, "fetch");
		expect(await fragment()).toBeNull();
		expect((await (GET as any)({})).status).toBe(404);
		expect(await post(pageview())).toBe(204);
		await settle();
		expect(sent).not.toHaveBeenCalled();
		expect(logs).toEqual([]);
	});

	it("allows http://localhost in development but not in production", async () => {
		process.env.MDD_ANALYTICS_URL = "http://localhost:4555/";
		expect(await fragment()).not.toBeNull();
		process.env.NODE_ENV = "production";
		expect(await fragment()).toBeNull();
	});

	it("takes effect without building the plugin again", async () => {
		expect(await fragment()).not.toBeNull();
		delete process.env.MDD_ANALYTICS_KEY;
		expect(await fragment()).toBeNull();
	});
});

describe("page output", () => {
	it("adds one deferred script, without the key or the CRM address", async () => {
		const f = await fragment();
		expect(f).toMatchObject({ kind: "external-script", placement: "head", defer: true });
		const script = await (await (GET as any)({})).text();
		for (const out of [JSON.stringify(f), script]) {
			expect(out).not.toContain(KEY);
			expect(out).not.toContain("127.0.0.1");
		}
	});
	it("leaves out previews, the edit view and /_emdash", async () => {
		expect(await fragment("/about", "?_preview=abc")).toBeNull();
		expect(await fragment("/about", "?_edit=1")).toBeNull();
		expect(await fragment("/_emdash/admin")).toBeNull();
	});
	it("marks the 404 page", async () => {
		expect((await fragment("/404")).attributes).toHaveProperty("data-not-found");
		expect((await fragment("/about")).attributes).not.toHaveProperty("data-not-found");
	});
});

describe("request to the CRM", () => {
	it("has the documented shape and the bearer key", async () => {
		expect(await post(pageview({ utm: { utm_source: "news" } }))).toBe(204);
		await vi.waitFor(() => expect(got).toHaveLength(1));
		const { headers, body, raw } = got[0]!;
		expect(headers.authorization).toBe(`Bearer ${KEY}`);
		expect(headers["content-type"]).toBe("application/json");
		expect(raw).not.toContain(KEY);
		expect(Object.keys(body)).toEqual(
			["v", "plugin", "id", "view", "sent_at", "host", "type", "name", "path", "title", "referrer", "screen", "utm", "data", "client"],
		);
		expect(body).toMatchObject({
			v: 1,
			view: VIEW,
			host: "example.test",
			type: "pageview",
			name: null,
			path: "/contact",
			title: "Contact",
			referrer: "www.google.com",
			screen: "mobile",
			utm: { utm_source: "news" },
			data: {},
			client: { ip: "203.0.113.9", ua: "TestBrowser/1.0" },
		});
		expect(body.id).toMatch(/^[0-9a-f-]{36}$/);
		expect(new Date(body.sent_at).toISOString()).toBe(body.sent_at);
	});
	// X-Real-IP is required: the CRM refuses a blank address (its own tests cover that).
	it("takes the address from X-Real-IP only, and sends a blank one without it", async () => {
		await post(pageview(), { headers: { "x-real-ip": null, "x-forwarded-for": "198.51.100.1", "cf-connecting-ip": "198.51.100.2" } });
		await post(pageview(), { headers: { "x-real-ip": "<script>" } });
		await vi.waitFor(() => expect(got).toHaveLength(2));
		expect(got.map((g) => g.body.client.ip)).toEqual(["", ""]);
	});
});

describe("not recorded", () => {
	const none = async (body: unknown, opts?: Parameters<typeof post>[1]) => {
		expect(await post(body, opts)).toBe(204);
		await settle();
		expect(got).toEqual([]);
	};
	it("a signed-in EmDash user", () => none(pageview(), { user: { id: "u1", role: 50 } }));
	it.each(["astro-session", "__Host-astro-session", "__Secure-astro-session"])(
		"a request with the %s cookie whose user lookup failed or timed out",
		(name) => none(pageview(), { headers: { cookie: `mdd_consent=x; ${name}=abc123` } }),
	);
	it("anyone, if the middleware that spots signed-in users is missing", () => none(pageview(), { middleware: false }));
	it("Global Privacy Control", () => none(pageview(), { headers: { "sec-gpc": "1" } }));
	it("Do Not Track", () => none(pageview(), { headers: { dnt: "1" } }));
	it("/_emdash pages", () => none(pageview({ path: "/_emdash/admin/content" })));
	it("but a visitor with other cookies is", async () => {
		await post(pageview(), { headers: { cookie: "mdd_consent=x; my-astro-session=1; astro-session-theme=2" } });
		await vi.waitFor(() => expect(got).toHaveLength(1));
	});
});

describe("the route's limits", () => {
	it("accepts POST only, up to 4 KB", () => {
		expect(plugin.routes.collect).toMatchObject({ public: true, methods: ["POST"], request: { body: "text", maxBytes: 4096 }, response: "raw" });
	});
	it.each([
		["another site", { origin: "https://evil.test" }],
		["another site using EmDash's bypass header", { origin: "https://evil.test", "x-emdash-request": "1" }],
		["no origin", { origin: null }],
		["a null origin", { origin: "null" }],
		["a cross-site fetch", { "sec-fetch-site": "cross-site" }],
	])("refuses %s", async (_n, headers) => {
		expect(await post(pageview(), { headers })).toBe(403);
		await settle();
		expect(got).toEqual([]);
	});
	it("allows 120 a minute per address and browser, so people sharing an address aren't lumped together", async () => {
		vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null));
		for (let i = 0; i < 120; i++) expect(await post(pageview())).toBe(204);
		expect(await post(pageview())).toBe(429);
		expect(await post(pageview(), { headers: { "user-agent": "OtherBrowser/2.0" } })).toBe(204);
		expect(await post(pageview(), { headers: { "x-real-ip": "203.0.113.10" } })).toBe(204);
		const now = Date.now();
		vi.spyOn(Date, "now").mockReturnValue(now + 61_000);
		expect(await post(pageview())).toBe(204);
		await settle();
	});
});

describe("allow-list", () => {
	it("drops unknown fields everywhere", async () => {
		await post({ ...pageview({ email: "jo@example.com", client: { ip: "192.0.2.1" }, v: 9, host: "x", utm: { utm_source: "a", gclid: "b" } }) });
		await post({ ...event("phone_click", { number: "01632 960123" }), title: "no", utm: { utm_source: "no" } });
		await post(event("form_success", { form: "quote", message: "typed text" }));
		await vi.waitFor(() => expect(got).toHaveLength(3));
		const by = (n: string | null) => got.find((g) => g.body.name === n)!.body;
		expect(by(null)).toMatchObject({ v: 1, host: "example.test", utm: { utm_source: "a" }, client: { ip: "203.0.113.9" } });
		expect(by("phone_click")).toMatchObject({ data: {}, title: "", utm: null });
		expect(by("form_success").data).toEqual({ form: "quote" });
		expect(got.map((g) => g.raw).join()).not.toMatch(/jo@|gclid|01632|typed text/);
	});
	it("removes query strings and fragments from paths and downloads", async () => {
		await post(pageview({ path: "/search?q=private#x" }));
		await post(event("file_download", { file: "/a/price.pdf?token=private#p2" }));
		await vi.waitFor(() => expect(got).toHaveLength(2));
		expect(got.map((g) => g.raw).join()).not.toMatch(/private|[?#]/);
	});
	it("shortens titles and UTMs by whole characters, so the CRM can read them", async () => {
		const emoji = "\u{1F600}";
		await post(pageview({ title: "t".repeat(199) + emoji, utm: { utm_campaign: "c".repeat(99) + emoji, utm_term: `${"c".repeat(98)}${emoji}x` } }));
		await vi.waitFor(() => expect(got).toHaveLength(1));
		expect(got[0]!.body).toMatchObject({ title: "t".repeat(199), utm: { utm_campaign: "c".repeat(99), utm_term: "c".repeat(98) + emoji } });
		expect(got[0]!.raw).not.toMatch(/\\ud[89ab]/i);
	});
	it("leaves out UTM values that look like an email address, and says null when none are left", async () => {
		await post(pageview({ utm: { utm_term: "jo@example.com" } }));
		await vi.waitFor(() => expect(got).toHaveLength(1));
		expect(got[0]!.body.utm).toBeNull();
	});
	it("caps engagement figures", async () => {
		await post(pageview({ type: "engagement", data: { seconds: 1e9, scroll: 250, x: 1 } }));
		await vi.waitFor(() => expect(got).toHaveLength(1));
		expect(got[0]!.body.data).toEqual({ seconds: 86400, scroll: 100 });
	});
	it.each([
		["text that isn't JSON", "{nope"],
		["a list", []],
		["an unknown type", pageview({ type: "identify" })],
		["an unknown event", event("password_typed")],
		["an inherited property name", event("constructor")],
		["a bad view", pageview({ view: "1" })],
		["a missing path", pageview({ path: undefined })],
		["a full address as the path", pageview({ path: "https://example.test/x" })],
		["a referrer in the outbound host", event("outbound_click", { host: "x.test/path?q=1" })],
		["free text in a custom event", event("custom", { label: "Jo Bloggs, 01632" })],
		["engagement without figures", pageview({ type: "engagement" })],
	])("refuses %s", async (_n, body) => {
		expect(await post(body)).toBe(400);
		await settle(30);
		expect(got).toEqual([]);
	});
	it("ignores a referrer that is more than a hostname, or this site", async () => {
		await post(pageview({ referrer: "https://google.com/search?q=private" }));
		await post(pageview({ referrer: "example.test" }));
		await vi.waitFor(() => expect(got).toHaveLength(2));
		expect(got.map((g) => g.body.referrer)).toEqual([null, null]);
	});
});

describe("when the CRM has trouble", () => {
	it("replies before a slow CRM answers, and gives up after 2 seconds", async () => {
		delay = 10_000;
		const signals: AbortSignal[] = [];
		const real = globalThis.fetch;
		vi.spyOn(globalThis, "fetch").mockImplementation((u, o) => (signals.push(o!.signal!), real(u, o)));
		const t = performance.now();
		expect(await post(pageview())).toBe(204);
		expect(performance.now() - t).toBeLessThan(100);
		await settle(1500);
		expect(signals[0]!.aborted).toBe(false);
		await settle(800);
		expect(signals[0]!.aborted).toBe(true);
		expect(logs).toEqual([]);
	});
	it("drops events quietly when it is down or failing", async () => {
		status = 500;
		expect(await post(pageview())).toBe(204);
		process.env.MDD_ANALYTICS_URL = "http://127.0.0.1:1/";
		expect(await post(pageview())).toBe(204);
		await settle(200);
		expect(got).toHaveLength(1);
		expect(logs).toEqual([]);
	});
	it("doesn't follow a redirect with the key", async () => {
		status = 302;
		const real = globalThis.fetch;
		const results: Promise<unknown>[] = [];
		vi.spyOn(globalThis, "fetch").mockImplementation((u, o) => {
			const p = real(u, o);
			results.push(p.then(() => "followed", () => "refused"));
			return p;
		});
		await post(pageview());
		await vi.waitFor(() => expect(results).toHaveLength(1));
		expect(await results[0]).toBe("refused");
	});
	it("holds at most 50 events", async () => {
		let release = () => {};
		const gate = new Promise<void>((r) => (release = r));
		const sent = vi.spyOn(globalThis, "fetch").mockImplementation(async () => (await gate, new Response(null)));
		for (let i = 0; i < 80; i++) await post(pageview());
		await settle(30);
		expect(sent).toHaveBeenCalledTimes(50);
		release();
		await settle(30);
		await post(pageview());
		await settle(30);
		expect(sent).toHaveBeenCalledTimes(51);
	});
});
