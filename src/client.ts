/**
 * The browser script. No cookies, no storage (except the opt-out flag, saved
 * only when someone opts out) and nothing typed by the visitor. Everything is
 * wrapped so a fault here can never affect the page.
 */
import { cut } from "./cut";

type Data = Record<string, string | number>;
interface Api {
	track(name: string): void;
	optOut(): void;
	optIn(): void;
	status(): "counted" | "opted-out" | "signal";
}

const w = window as Window & { mddAnalytics?: Api; doNotTrack?: string };
const d = document;
const l = location;
const n = navigator as Navigator & { globalPrivacyControl?: boolean };

const FLAG = "mdd-analytics-opt-out";
const FILES = /\.(pdf|docx?|xlsx?|pptx?|csv|txt|rtf|od[tsp]|zip|rar|7z|gz|dmg|exe|apk|ics|vcf|epub|mp3|mp4|mov|wav)$/i;
const MAPS =
	/^(maps\.google\.|maps\.apple\.com|maps\.app\.goo\.gl|goo\.gl\/maps|(www\.)?google\.[a-z.]+\/maps|(www\.)?openstreetmap\.org|(www\.)?bing\.com\/maps|(www\.)?waze\.com|ul\.waze\.com)/i;
const UTM = ["source", "medium", "campaign", "term", "content"].map((k) => "utm_" + k);

let view = "";
let path = "";
let booked = false;
let visibleFor = 0;
let visibleSince = 0;
let deepest = 0;
let sentSeconds = -1;
let sentScroll = -1;

const safe =
	<A extends unknown[]>(fn: (...args: A) => void) =>
	(...args: A) => {
		try {
			fn(...args);
		} catch {}
	};
const tag = () => d.querySelector<HTMLScriptElement>("script[data-mdd-analytics]");
const bare = (host: string) => host.replace(/^www\./, "");

const state = (): ReturnType<Api["status"]> => {
	if (n.globalPrivacyControl || n.doNotTrack === "1" || w.doNotTrack === "1") return "signal";
	try {
		if (localStorage.getItem(FLAG)) return "opted-out";
	} catch {}
	return "counted";
};

/** crypto.randomUUID only exists on secure addresses, so make one by hand. */
const uuid = () => {
	const b = crypto.getRandomValues(new Uint8Array(16));
	b[6] = (b[6]! & 15) | 64;
	b[8] = (b[8]! & 63) | 128;
	const h = Array.from(b, (x) => (x + 256).toString(16).slice(1)).join("");
	return h.replace(/(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-");
};

const send = (type: string, name: string | null, data: Data = {}, extra: object = {}) => {
	const url = tag()?.dataset.mddAnalytics;
	if (!url || !view || state() !== "counted") return;
	const width = innerWidth;
	const body = JSON.stringify({
		type,
		name,
		view,
		path,
		screen: width < 768 ? "mobile" : width < 1024 ? "tablet" : "desktop",
		data,
		...extra,
	});
	if (!n.sendBeacon?.(url, new Blob([body], { type: "application/json" })))
		fetch(url, { method: "POST", body, keepalive: true }).catch(() => {});
};

/** Blank if it repeats anything from the query string, such as a search. */
const title = (query: URLSearchParams) => {
	const tidy = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
	const text = tidy(d.title);
	for (const value of query.values()) {
		// The page may have cut a long value short, so its start is enough.
		const part = tidy(value).slice(0, 40).trim();
		if (part && text.includes(part)) return "";
	}
	return cut(d.title, 200);
};

const start = (first?: boolean) => {
	view = "";
	if (state() !== "counted") return;
	view = uuid();
	path = l.pathname.slice(0, 500);
	booked = false;
	visibleFor = deepest = 0;
	sentSeconds = sentScroll = -1;
	visibleSince = d.hidden ? 0 : performance.now();

	const query = new URLSearchParams(l.search);
	const utm: Record<string, string> = {};
	for (const key of UTM) {
		const value = query.get(key);
		if (value) utm[key] = cut(value, 100);
	}
	let referrer = null;
	if (first && d.referrer) {
		const host = new URL(d.referrer).hostname;
		if (bare(host) !== bare(l.hostname)) referrer = host;
	}
	send("pageview", null, {}, { title: title(query), referrer, utm: Object.keys(utm).length ? utm : null });

	const nav = performance.getEntriesByType?.("navigation")[0] as { responseStatus?: number } | undefined;
	if (tag()?.hasAttribute("data-not-found") || (first && nav?.responseStatus === 404)) send("event", "not_found");
};

/** Time visible and depth reached so far. Sent again only when either has grown. */
const flush = () => {
	if (!view) return;
	const now = performance.now();
	if (visibleSince) visibleFor += now - visibleSince;
	visibleSince = d.hidden ? 0 : now;
	const height = d.documentElement.scrollHeight || 1;
	const seconds = Math.round(visibleFor / 1000);
	const scroll = Math.min(100, Math.round(((Math.max(deepest, scrollY) + innerHeight) / height) * 100));
	if (seconds <= sentSeconds && scroll <= sentScroll) return;
	sentSeconds = Math.max(seconds, sentSeconds);
	sentScroll = Math.max(scroll, sentScroll);
	send("engagement", null, { seconds: sentSeconds, scroll: sentScroll });
};

const track = (label: string) => send("event", "custom", { label: String(label) });

const click = (e: MouseEvent) => {
	if (e.type === "auxclick" && e.button !== 1) return;
	const el = e.target instanceof Element ? e.target : null;
	const custom = el?.closest("[data-mdd-event]")?.getAttribute("data-mdd-event");
	if (custom) track(custom);

	const link = el?.closest<HTMLAnchorElement>("a[href]");
	if (!link || typeof link.href !== "string") return;
	const { protocol, host, hostname, pathname } = link;
	if (protocol === "tel:") send("event", "phone_click");
	// "mailto:?subject=" is a share link, not a message to the business.
	else if (protocol === "mailto:") pathname && send("event", "email_click");
	else if (protocol === "geo:" || MAPS.test(host + pathname)) send("event", "map_click");
	else if (!/^https?:$/.test(protocol)) return;
	else if (link.hasAttribute("download") || FILES.test(pathname)) send("event", "file_download", { file: pathname });
	else if (bare(hostname) !== bare(l.hostname)) send("event", "outbound_click", { host: hostname });
};

/** Only from a frame marked for bookings, from its own window and address, once per page view. */
const message = (e: MessageEvent) => {
	if (booked || e.data?.type !== "mdd:booking" || e.data.status !== "confirmed") return;
	for (const frame of d.querySelectorAll<HTMLIFrameElement>("iframe[data-mdd-booking]")) {
		if (frame.contentWindow === e.source && frame.src && new URL(frame.src).origin === e.origin) {
			booked = true;
			send("event", "booking_success");
			return;
		}
	}
};

/** Shows the right message in any opt-out control on the page (OptOut.astro). */
const render = () => {
	for (const box of d.querySelectorAll<HTMLElement>("[data-mdd-optout]")) {
		box.hidden = false;
		for (const part of box.querySelectorAll<HTMLElement>("[data-mdd-when]"))
			part.hidden = part.dataset.mddWhen !== state();
	}
};

const choose = (out: boolean) => {
	try {
		if (out) localStorage.setItem(FLAG, "1");
		else localStorage.removeItem(FLAG);
	} catch {}
	// Time spent opted out isn't counted.
	if (out) visibleSince = 0;
	else if (!view) start(true);
	else visibleSince = performance.now();
	render();
};

/** Kept apart so a fault in counting can't hide the opt-out control. */
const begin = () => {
	safe(start)(true);
	safe(render)();
};

safe(() => {
	if (w.mddAnalytics) return;
	w.mddAnalytics = { track: safe(track), optOut: () => choose(true), optIn: () => choose(false), status: state };

	const on = (target: EventTarget, type: string, fn: (e: any) => void, capture = false) =>
		target.addEventListener(type, safe(fn), { capture, passive: true });
	on(d, "click", (e: MouseEvent) => {
		const button = e.target instanceof Element && e.target.closest("[data-mdd-optout] button");
		if (button) {
			choose(state() === "counted");
			// The pressed button is now hidden: keep a keyboard user's place.
			button.closest("[data-mdd-optout]")?.querySelector<HTMLElement>("button:not([hidden])")?.focus();
		} else click(e);
	}, true);
	on(d, "auxclick", click, true);
	on(d, "visibilitychange", () => (d.hidden ? flush() : (visibleSince = state() === "counted" ? performance.now() : 0)));
	on(w, "pagehide", flush);
	on(w, "scroll", () => (deepest = Math.max(deepest, scrollY)));
	on(w, "message", message);
	on(d, "mdd:form-success", (e) => send("event", "form_success", e.detail?.form ? { form: String(e.detail.form) } : {}));
	// Back or forward to a page the browser kept in memory.
	on(w, "pageshow", (e) => e.persisted && start());
	// Astro view transitions: a new page without a page load.
	on(d, "astro:before-swap", flush);
	on(d, "astro:after-swap", () => {
		safe(start)();
		safe(render)();
	});

	if ((d as Document & { prerendering?: boolean }).prerendering) on(d, "prerenderingchange", begin);
	else begin();
})();

export {};
