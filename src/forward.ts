/**
 * Sends one event to the CRM after the browser has had its reply. At most
 * MAX_WAITING are in memory at once; more than that, or any failure, drops the
 * event quietly. No retries. Redirects are refused so the key can't follow one
 * to another address.
 */
import { randomUUID } from "node:crypto";
import type { VisitEvent } from "./event";
import type { Settings } from "./settings";

const TIMEOUT_MS = 2000;
const MAX_WAITING = 50;
let waiting = 0;

export interface Client {
	ip: string;
	ua: string;
}

export function forward(settings: Settings, event: VisitEvent, host: string, client: Client): void {
	if (waiting >= MAX_WAITING) return;
	waiting++;
	const { view, type, name, path, title, referrer, screen, utm, data } = event;
	const body = JSON.stringify({
		v: 1,
		plugin: __VERSION__,
		id: randomUUID(),
		view,
		sent_at: new Date().toISOString(),
		host,
		type,
		name,
		path,
		title,
		referrer,
		screen,
		utm,
		data,
		client,
	});
	setImmediate(async () => {
		try {
			const res = await fetch(settings.url, {
				method: "POST",
				headers: { "Content-Type": "application/json", Authorization: `Bearer ${settings.key}` },
				body,
				redirect: "error",
				signal: AbortSignal.timeout(TIMEOUT_MS),
			});
			await res.body?.cancel();
		} catch {
			// The CRM is slow, down or refusing: the event is dropped.
		} finally {
			waiting--;
		}
	});
}
