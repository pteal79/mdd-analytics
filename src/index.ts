/**
 * For astro.config.mjs. Both are needed:
 *   emdash({ plugins: [mddAnalytics()] })
 *   integrations: [mddAnalyticsIntegration()]
 * The first is the EmDash plugin (script tag and collection route). The second
 * serves the browser script and recognises signed-in EmDash users; without it
 * the plugin stays off.
 *
 * The package must be installed under the name mdd-analytics (see README.md):
 * the entrypoints below are looked up by that name.
 */
import type { AstroIntegration } from "astro";
import type { PluginDescriptor } from "emdash";
import { ID, SCRIPT_PATH } from "./constants";

const VIRTUAL = "virtual:mdd-analytics/session";

export function mddAnalytics(): PluginDescriptor {
	return { id: ID, version: __VERSION__, format: "native", entrypoint: "mdd-analytics/plugin" };
}

export function mddAnalyticsIntegration(): AstroIntegration {
	let sessionCookie = "astro-session";
	return {
		name: ID,
		hooks: {
			"astro:config:setup": ({ addMiddleware, injectRoute, updateConfig }) => {
				addMiddleware({ entrypoint: "mdd-analytics/middleware", order: "post" });
				injectRoute({ pattern: SCRIPT_PATH, entrypoint: "mdd-analytics/script", prerender: false });
				updateConfig({
					vite: {
						ssr: { noExternal: [ID] },
						plugins: [
							{
								name: ID,
								resolveId: (id: string) => (id === VIRTUAL ? `\0${VIRTUAL}` : undefined),
								load: (id: string) =>
									id === `\0${VIRTUAL}` ? `export const sessionCookie = ${JSON.stringify(sessionCookie)};` : undefined,
							},
						],
					},
				});
			},
			// EmDash may rename the cookie, so read it once the config is final.
			"astro:config:done": ({ config }) => {
				const cookie = config.session ? config.session.cookie : undefined;
				sessionCookie = (typeof cookie === "string" ? cookie : cookie?.name) || "astro-session";
			},
		},
	};
}

export default mddAnalytics;
