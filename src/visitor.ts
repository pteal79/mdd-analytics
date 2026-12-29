/**
 * Whether the current request comes from a signed-in EmDash user. EmDash never
 * tells a public plugin route who is calling, so the plugin's middleware works
 * it out and passes it on through this store. The store sits on globalThis
 * because the middleware and the plugin are bundled separately.
 */
import { AsyncLocalStorage } from "node:async_hooks";

export interface Visitor {
	staff: boolean;
}

const KEY = Symbol.for("mdd-analytics:visitor");
type Holder = Record<symbol, AsyncLocalStorage<Visitor> | undefined>;

export function createVisitorStore(): AsyncLocalStorage<Visitor> {
	const holder = globalThis as unknown as Holder;
	return (holder[KEY] ??= new AsyncLocalStorage<Visitor>());
}

/** Undefined when the middleware isn't installed. */
export const visitorStore = () => (globalThis as unknown as Holder)[KEY];
