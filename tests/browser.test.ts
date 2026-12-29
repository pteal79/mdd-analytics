import { JSDOM } from "jsdom";
import { afterEach, describe, expect, it } from "vitest";
// @ts-ignore: built file
import { GET } from "../dist/script.mjs";

process.env.MDD_ANALYTICS_KEY = "k";
process.env.MDD_ANALYTICS_URL = "https://crm.test/";
const code: string = await (await (GET as any)({})).text();

interface Opts {
	url?: string;
	title?: string;
	body?: string;
	referrer?: string;
	attrs?: string;
	before?: (w: any) => void;
}
let dom: JSDOM | undefined;
afterEach(() => dom?.window.close());

async function load({ url = "https://example.test/about", title = "About us", body = "", referrer, attrs = "", before }: Opts = {}) {
	dom = new JSDOM(`<!doctype html><head><title>${title}</title><script data-mdd-analytics="/collect" ${attrs}></script></head><body>${body}</body>`, {
		url,
		referrer,
		runScripts: "outside-only",
		pretendToBeVisual: true,
	});
	const w = dom.window as any;
	const sent: any[] = [];
	w.Blob = class {
		constructor(public parts: string[]) {}
	};
	w.navigator.sendBeacon = (_u: string, b: any) => (sent.push(JSON.parse(b.parts[0])), true);
	w.scrollTo = () => {};
	w.document.addEventListener("click", (e: Event) => e.preventDefault());
	before?.(w);
	w.eval(code);
	const click = (sel: string) => w.document.querySelector(sel).dispatchEvent(new w.MouseEvent("click", { bubbles: true, cancelable: true }));
	return { w, d: w.document, sent, click, names: () => sent.map((s) => s.name ?? s.type) };
}

describe("page views", () => {
	it("sends one, with no query string, and keeps nothing", async () => {
		const { sent, w } = await load({ url: "https://example.test/about?x=1#team", referrer: "https://www.google.com/search?q=secret" });
		expect(sent).toHaveLength(1);
		expect(sent[0]).toMatchObject({ type: "pageview", path: "/about", title: "About us", referrer: "www.google.com", utm: null, screen: "desktop" });
		expect(JSON.stringify(sent)).not.toContain("secret");
		expect([w.localStorage.length, w.sessionStorage.length, w.document.cookie]).toEqual([0, 0, ""]);
	});
	it("runs once even if the script is added twice", async () => {
		const { w, sent } = await load();
		w.eval(code);
		expect(sent).toHaveLength(1);
	});
	it("leaves out a referrer from this site, with or without www", async () => {
		expect((await load({ referrer: "https://www.example.test/x" })).sent[0].referrer).toBeNull();
	});
	it("sends UTMs only for the page whose address has them, and doesn't change links", async () => {
		const { sent, w, d } = await load({ url: "https://example.test/?utm_source=news&utm_medium=email&gclid=z", title: "Home", body: '<a href="/next">n</a>' });
		expect(sent[0].utm).toEqual({ utm_source: "news", utm_medium: "email" });
		expect(d.querySelector("a").getAttribute("href")).toBe("/next");
		w.history.pushState({}, "", "/next");
		d.dispatchEvent(new w.Event("astro:after-swap"));
		expect(sent.at(-1)).toMatchObject({ type: "pageview", path: "/next", utm: null });
	});
	it.each([
		["?q=Mrs+Smith", "Search results for “mrs smith” | Site", ""],
		["?q=" + "long word ".repeat(30), "Search: " + "long word ".repeat(12), ""],
		["?q=&page=7", "Guides | Site", "Guides | Site"],
	])("title for %s", async (query, title, want) => {
		expect((await load({ url: `https://example.test/search${query}`, title })).sent[0].title).toBe(want);
	});
	it.each([
		["an emoji", 199, "\u{1F600}"],
		["a family emoji", 195, "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}"],
	])("shortens titles and UTMs without splitting %s", async (_name, before, emoji) => {
		const utm = "c".repeat(before - 100);
		const { sent } = await load({ url: `https://example.test/?utm_campaign=${encodeURIComponent(utm + emoji)}`, title: "t".repeat(before) + emoji });
		expect(sent[0]).toMatchObject({ title: "t".repeat(before), utm: { utm_campaign: utm } });
	});
	it("keeps an emoji that just fits, and still never splits one without Intl.Segmenter", async () => {
		expect((await load({ title: `${"t".repeat(198)}\u{1F600}x` })).sent[0].title).toBe(`${"t".repeat(198)}\u{1F600}`);
		const { sent } = await load({ title: `${"t".repeat(199)}\u{1F600}`, before: (w) => w.eval("delete Intl.Segmenter") });
		expect(sent[0].title).toBe("t".repeat(199));
	});
	it("counts view transitions once each, with a new view", async () => {
		const { sent, w, d } = await load();
		w.history.pushState({}, "", "/two");
		d.dispatchEvent(new w.Event("astro:before-swap"));
		d.dispatchEvent(new w.Event("astro:after-swap"));
		d.dispatchEvent(new w.Event("astro:page-load"));
		const views = sent.filter((s) => s.type === "pageview");
		expect(views.map((v) => v.path)).toEqual(["/about", "/two"]);
		expect(views[0].view).not.toBe(views[1].view);
		expect(sent.find((s) => s.type === "engagement").view).toBe(views[0].view);
	});
	it("reports a 404 as a page view and an event on the same view", async () => {
		const { sent, names } = await load({ url: "https://example.test/gone", attrs: "data-not-found" });
		expect(names()).toEqual(["pageview", "not_found"]);
		expect(sent[0].view).toBe(sent[1].view);
	});
});

describe("clicks", () => {
	const cases: [string, string | null, object][] = [
		['<a href="tel:01632960123">01632 960123</a>', "phone_click", {}],
		['<a href="mailto:jo@example.test">x</a>', "email_click", {}],
		['<a href="mailto:?subject=Hi">share</a>', null, {}],
		['<a href="https://www.google.com/maps/search/?q=Town+Hall">x</a>', "map_click", {}],
		['<a href="https://maps.app.goo.gl/abc">x</a>', "map_click", {}],
		['<a href="/files/price%20list.pdf?token=secret#p2">x</a>', "file_download", { file: "/files/price%20list.pdf" }],
		['<a href="/file" download>x</a>', "file_download", { file: "/file" }],
		['<a href="https://other.test/a?b=secret"><b>x</b></a>', "outbound_click", { host: "other.test" }],
		['<a href="https://www.example.test/a">x</a>', null, {}],
		['<a href="/contact">x</a>', null, {}],
		['<button data-mdd-event="open_quote">x</button>', "custom", { label: "open_quote" }],
	];
	it.each(cases)("%s", async (html, name, data) => {
		const { sent, click } = await load({ body: html });
		click("body b, body a, body button");
		if (!name) return expect(sent).toHaveLength(1);
		expect(sent[1]).toMatchObject({ type: "event", name, data });
		expect(JSON.stringify(sent)).not.toMatch(/01632|jo@|secret|\?|#/);
	});
	it("has window.mddAnalytics.track", async () => {
		const { w, sent } = await load();
		w.mddAnalytics.track("video_played");
		expect(sent[1]).toMatchObject({ name: "custom", data: { label: "video_played" } });
	});
});

describe("forms and bookings", () => {
	it("counts a reported success, not a submit", async () => {
		const { w, d, sent } = await load({ body: '<form id="quote"><input name="email" value="jo@x.test"></form>' });
		d.querySelector("form").dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
		expect(sent).toHaveLength(1);
		d.dispatchEvent(new w.CustomEvent("mdd:form-success", { detail: { form: "quote" } }));
		expect(sent[1]).toMatchObject({ name: "form_success", data: { form: "quote" } });
		expect(JSON.stringify(sent)).not.toContain("jo@");
	});

	const frames = '<iframe data-mdd-booking src="https://crm.test/book/x?embed=1"></iframe><iframe id="other" src="https://crm.test/else"></iframe>';
	const ok = { type: "mdd:booking", status: "confirmed" };
	const tell = (w: any, init: object) => w.dispatchEvent(new w.MessageEvent("message", init));

	it("counts one booking per page view, from the marked frame only", async () => {
		const { w, d, names } = await load({ body: frames });
		const [marked, other] = [...d.querySelectorAll("iframe")].map((f: any) => f.contentWindow);
		tell(w, { data: ok, origin: "https://crm.test", source: other });
		tell(w, { data: ok, origin: "https://crm.test", source: w });
		tell(w, { data: ok, origin: "https://evil.test", source: marked });
		tell(w, { data: { type: "mdd:booking", status: "cancelled" }, origin: "https://crm.test", source: marked });
		tell(w, { data: "mdd:booking", origin: "https://crm.test", source: marked });
		tell(w, { data: null, origin: "https://crm.test", source: marked });
		expect(names()).toEqual(["pageview"]);
		tell(w, { data: ok, origin: "https://crm.test", source: marked });
		tell(w, { data: ok, origin: "https://crm.test", source: marked });
		expect(names()).toEqual(["pageview", "booking_success"]);
	});
});

describe("not counted", () => {
	it.each<[string, (w: any) => void]>([
		["Global Privacy Control", (w) => Object.defineProperty(w.navigator, "globalPrivacyControl", { value: true })],
		["Do Not Track", (w) => Object.defineProperty(w.navigator, "doNotTrack", { value: "1" })],
		["the opt-out", (w) => w.localStorage.setItem("mdd-analytics-opt-out", "1")],
	])("%s", async (_n, before) => {
		const { w, d, sent, click } = await load({ body: '<a href="tel:1">x</a>', before });
		click("a");
		w.mddAnalytics.track("x");
		w.dispatchEvent(new w.Event("pagehide"));
		d.dispatchEvent(new w.Event("astro:after-swap"));
		expect(sent).toEqual([]);
	});
	it("never breaks the page when storage or sending throws", async () => {
		const { w, click } = await load({
			body: '<a href="tel:1">x</a>',
			before: (w) => {
				Object.defineProperty(w, "localStorage", { get: () => { throw new Error("blocked"); } });
				w.navigator.sendBeacon = () => { throw new Error("no"); };
			},
		});
		expect(() => (click("a"), w.mddAnalytics.track("x"), w.mddAnalytics.optOut())).not.toThrow();
	});
});

describe("opt-out control", () => {
	const control =
		'<div data-mdd-optout hidden><p data-mdd-when="counted" hidden></p><p data-mdd-when="opted-out" hidden></p><p data-mdd-when="signal" hidden></p><button data-mdd-when="counted" hidden></button><button data-mdd-when="opted-out" hidden></button></div>';
	const shown = (d: any) => [...d.querySelectorAll("[data-mdd-when]:not([hidden])")].map((e: any) => `${e.localName}:${e.dataset.mddWhen}`);

	it("switches both ways, saving one flag only while opted out", async () => {
		const { w, d, sent, click } = await load({ body: control });
		expect(d.querySelector("[data-mdd-optout]").hidden).toBe(false);
		expect(shown(d)).toEqual(["p:counted", "button:counted"]);
		expect(w.localStorage.length).toBe(0);
		click('button[data-mdd-when="counted"]');
		expect(shown(d)).toEqual(["p:opted-out", "button:opted-out"]);
		expect(Object.keys(w.localStorage)).toEqual(["mdd-analytics-opt-out"]);
		w.dispatchEvent(new w.Event("pagehide"));
		w.mddAnalytics.track("x");
		expect(sent).toHaveLength(1);
		click('button[data-mdd-when="opted-out"]');
		expect(shown(d)).toEqual(["p:counted", "button:counted"]);
		expect(w.localStorage.length).toBe(0);
		expect(sent.filter((s: any) => s.type === "pageview")).toHaveLength(1);
	});
	it("keeps the keyboard focus on the control", async () => {
		const { d, click } = await load({ body: control });
		for (const next of ["opted-out", "counted"]) {
			click("button:not([hidden])");
			expect(d.activeElement.dataset.mddWhen).toBe(next);
		}
	});
	it("explains a browser signal and offers no button", async () => {
		const { d } = await load({ body: control, before: (w) => Object.defineProperty(w.navigator, "globalPrivacyControl", { value: true }) });
		expect(shown(d)).toEqual(["p:signal"]);
	});
});
