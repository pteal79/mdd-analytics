/**
 * The EmDash side: puts the script tag on public pages, and receives events at
 * POST /_emdash/api/plugins/mdd-analytics/collect. Nothing is stored or logged.
 */
import { isIP } from "node:net";
import { definePlugin, definePluginRoute, pluginResponse } from "emdash";
import { COLLECT_PATH, ID, SCRIPT_PATH } from "./constants";
import { parseEvent } from "./event";
import { forward } from "./forward";
import { createRateLimit } from "./rate-limit";
import { readSettings } from "./settings";
import { visitorStore } from "./visitor";

const MAX_BYTES = 4096;
const reply = (status: number) => pluginResponse({ status });

const originOf = (value: string | undefined | null) => {
	try {
		return value ? new URL(value).origin : "";
	} catch {
		return "";
	}
};

export function createPlugin() {
	const allow = createRateLimit();

	return definePlugin({
		id: ID,
		version: __VERSION__,
		displayName: "MDD Analytics",
		description: "Sends anonymous, cookieless visit data to the CRM.",
		capabilities: ["hooks.page-fragments:register"],
		hooks: {
			"page:fragments": async ({ page }) => {
				// Off without settings, or without the middleware that spots signed-in users.
				if (!readSettings() || !visitorStore()) return null;
				if (page.path.startsWith("/_emdash")) return null;
				const query = URL.canParse(page.url) ? new URL(page.url).searchParams : null;
				if (query?.has("_preview") || query?.has("_edit")) return null;
				return {
					kind: "external-script",
					placement: "head",
					src: `${SCRIPT_PATH}?v=${__VERSION__}`,
					defer: true,
					key: ID,
					attributes: {
						"data-mdd-analytics": COLLECT_PATH,
						// Astro renders the site's 404 page at /404, whatever the visitor's address.
						...(/^\/404\/?$/.test(page.path) ? { "data-not-found": "" } : {}),
					},
				};
			},
		},
		routes: {
			collect: definePluginRoute({
				public: true,
				methods: ["POST"],
				request: { body: "text", maxBytes: MAX_BYTES },
				response: "raw",
				handler: async (ctx) => {
					const settings = readSettings();
					if (!settings) return reply(204);

					// Same origin only. EmDash lets a request without an Origin through; this doesn't.
					const headers = ctx.request.headers;
					const origin = originOf(headers.get("origin"));
					const fetchSite = headers.get("sec-fetch-site");
					const own = [originOf(ctx.request.url), originOf(ctx.site.url)];
					if (!origin || !own.includes(origin) || (fetchSite && fetchSite !== "same-origin")) return reply(403);

					// Not recorded: signed-in users (or no way to tell), and browsers asking not to be tracked.
					const visitor = visitorStore()?.getStore();
					if (!visitor || visitor.staff) return reply(204);
					if (headers.get("sec-gpc") === "1" || headers.get("dnt") === "1") return reply(204);

					// Nginx sets X-Real-IP. No other address header is trusted.
					const realIp = headers.get("x-real-ip")?.trim() ?? "";
					const client = { ip: isIP(realIp) ? realIp : "", ua: (headers.get("user-agent") ?? "").slice(0, 512) };
					if (!allow(client.ip, client.ua)) return reply(429);

					let input: unknown;
					try {
						input = JSON.parse(ctx.input);
					} catch {
						return reply(400);
					}
					const event = parseEvent(input);
					if (!event) return reply(400);
					if (/^\/_emdash(\/|$)/.test(event.path)) return reply(204);

					const host = new URL(origin).host;
					if (event.referrer === new URL(origin).hostname) event.referrer = null;
					forward(settings, event, host, client);
					return reply(204);
				},
			}),
		},
	});
}

export default createPlugin;
