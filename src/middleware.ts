/**
 * Runs after EmDash's own middleware, which sets `locals.user`. A request that
 * carries the session cookie counts as staff even when no user was found: the
 * lookup may have failed or timed out, and only people who have signed in to
 * EmDash have that cookie.
 */
import type { MiddlewareHandler } from "astro";
// @ts-ignore: virtual module from the integration (src/index.ts)
import { sessionCookie } from "virtual:mdd-analytics/session";
import { COLLECT_PATH } from "./constants";
import { hasSessionCookie } from "./session-cookie";
import { createVisitorStore } from "./visitor";

const store = createVisitorStore();

export const onRequest: MiddlewareHandler = (context, next) => {
	if (context.isPrerendered || context.url.pathname.replace(/\/$/, "") !== COLLECT_PATH) return next();
	const user = (context.locals as { user?: unknown }).user;
	const staff = Boolean(user) || hasSessionCookie(context.request.headers.get("cookie"), sessionCookie);
	return store.run({ staff }, () => next());
};
