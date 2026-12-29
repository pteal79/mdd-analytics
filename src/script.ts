/** Serves the browser script, only while the plugin is switched on. */
import type { APIRoute } from "astro";
import { readSettings } from "./settings";

export const prerender = false;

export const GET: APIRoute = () => {
	if (!readSettings()) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
	return new Response(__CLIENT__, {
		headers: {
			"Content-Type": "text/javascript; charset=utf-8",
			// The address carries the plugin version (?v=), so it can be kept.
			"Cache-Control": "public, max-age=31536000, immutable",
			"X-Content-Type-Options": "nosniff",
		},
	});
};
