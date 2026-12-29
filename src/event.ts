/**
 * The strict allow-list. Takes whatever the browser posted and returns only
 * known, checked fields, or null if it isn't a valid event. Unknown fields
 * are left out.
 */
import { cut } from "./cut";

export const UTM = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"] as const;
export type UtmKey = (typeof UTM)[number];

export interface VisitEvent {
	view: string;
	type: "pageview" | "engagement" | "event";
	name: string | null;
	path: string;
	title: string;
	referrer: string | null;
	screen: "mobile" | "tablet" | "desktop";
	utm: Partial<Record<UtmKey, string>> | null;
	data: Record<string, string | number>;
}

type Raw = Record<string, unknown>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HOST = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/;
const LABEL = /^[A-Za-z0-9][A-Za-z0-9_-]{0,49}$/;

const isRecord = (v: unknown): v is Raw => typeof v === "object" && v !== null && !Array.isArray(v);
/** One line of plain text, cut to length by whole characters. */
const text = (v: unknown, max: number) =>
	typeof v === "string" ? cut(v.replace(/[\u0000-\u001f\u007f]+/g, " ").trim(), max) : "";
/** A path with any query string or fragment removed, or "". */
const cleanPath = (v: unknown) => {
	const path = text(v, 2000).split(/[?#]/)[0]!.slice(0, 500);
	return path.startsWith("/") ? path : "";
};
const host = (v: unknown) => (typeof v === "string" && HOST.test(v) ? v : "");
const label = (v: unknown) => (typeof v === "string" && LABEL.test(v) ? v : "");
const whole = (v: unknown, max: number) =>
	typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.min(Math.round(v), max) : null;

/** Each event name with the data it may carry. null means the event is invalid. */
const EVENTS: Record<string, (data: Raw) => Record<string, string> | null> = {
	phone_click: () => ({}),
	email_click: () => ({}),
	map_click: () => ({}),
	booking_success: () => ({}),
	not_found: () => ({}),
	file_download: (d) => ((file) => (file ? { file } : null))(cleanPath(d.file)),
	outbound_click: (d) => ((h) => (h ? { host: h } : null))(host(d.host)),
	form_success: (d): Record<string, string> => {
		const form = label(d.form);
		return form ? { form } : {};
	},
	custom: (d) => ((l) => (l ? { label: l } : null))(label(d.label)),
};

export function parseEvent(input: unknown): VisitEvent | null {
	if (!isRecord(input)) return null;
	const { type, view, screen } = input;
	const path = cleanPath(input.path);
	if (typeof view !== "string" || !UUID.test(view) || !path) return null;
	if (screen !== "mobile" && screen !== "tablet" && screen !== "desktop") return null;
	const base = { view, path, screen, title: "", referrer: null, utm: null } as const;
	const data = isRecord(input.data) ? input.data : {};

	if (type === "pageview") {
		const utm: VisitEvent["utm"] = {};
		const rawUtm = isRecord(input.utm) ? input.utm : {};
		for (const key of UTM) {
			const value = text(rawUtm[key], 100);
			// An @ suggests someone's email address was put in a campaign link.
			if (value && !value.includes("@")) utm[key] = value;
		}
		return {
			...base,
			type,
			name: null,
			title: text(input.title, 200),
			referrer: host(input.referrer) || null,
			utm: Object.keys(utm).length ? utm : null,
			data: {},
		};
	}
	if (type === "engagement") {
		const seconds = whole(data.seconds, 86_400);
		const scroll = whole(data.scroll, 100);
		return seconds === null || scroll === null ? null : { ...base, type, name: null, data: { seconds, scroll } };
	}
	if (type === "event" && typeof input.name === "string" && Object.hasOwn(EVENTS, input.name)) {
		const clean = EVENTS[input.name]!(data);
		return clean && { ...base, type, name: input.name, data: clean };
	}
	return null;
}
