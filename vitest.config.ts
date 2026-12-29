import { defineConfig } from "vitest/config";

const VIRTUAL = "virtual:mdd-analytics/session";

// The tests run the built files in dist/, which is what a site loads.
export default defineConfig({
	plugins: [
		{
			name: "session-cookie-name",
			resolveId: (id) => (id === VIRTUAL ? `\0${VIRTUAL}` : undefined),
			// What EmDash 1.8 and later use on HTTPS.
			load: (id) => (id === `\0${VIRTUAL}` ? 'export const sessionCookie = "__Host-astro-session";' : undefined),
		},
	],
	test: { environment: "node", include: ["tests/**/*.test.ts"] },
});
