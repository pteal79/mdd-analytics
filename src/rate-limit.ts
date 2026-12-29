/**
 * Events per visitor per minute. A visitor is a scrambled IP address plus user
 * agent, because offices and mobile networks share addresses. The random salt
 * and every count are thrown away each minute and exist only in memory, so a
 * scrambled value can't be matched to a person or carried over.
 */
import { createHmac, randomBytes } from "node:crypto";

const WINDOW_MS = 60_000;
const MAX_VISITORS = 10_000;

export function createRateLimit(limit = 120) {
	let salt = randomBytes(32);
	let counts = new Map<string, number>();
	let started = Date.now();

	return (ip: string, ua: string): boolean => {
		const now = Date.now();
		if (now - started >= WINDOW_MS || now < started) {
			salt = randomBytes(32);
			counts = new Map();
			started = now;
		}
		const visitor = createHmac("sha256", salt).update(`${ip}\n${ua}`).digest("base64url");
		const count = counts.get(visitor) ?? 0;
		if (count >= limit || (count === 0 && counts.size >= MAX_VISITORS)) return false;
		counts.set(visitor, count + 1);
		return true;
	};
}
