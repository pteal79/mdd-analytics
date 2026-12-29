/**
 * Settings from the server's environment, read on every use so that a changed
 * environment and a restart are all it takes to switch the plugin on or off.
 * Anything missing or invalid means "off". Nothing is logged about it, so a
 * misplaced key can't end up in a log.
 */
export interface Settings {
	key: string;
	url: string;
}

const LOCAL = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function readSettings(env: Record<string, string | undefined> = process.env): Settings | null {
	const key = env.MDD_ANALYTICS_KEY?.trim() ?? "";
	const raw = env.MDD_ANALYTICS_URL?.trim() ?? "";
	// Printable ASCII without spaces: anything else can't go in a header.
	if (!/^[\x21-\x7e]{1,512}$/.test(key) || !raw) return null;

	let url: URL;
	try {
		url = new URL(raw);
	} catch {
		return null;
	}
	if (url.username || url.password) return null;
	// Looked up by variable: a bundler would replace a literal NODE_ENV at build time.
	const mode = "NODE_ENV";
	const local = url.protocol === "http:" && LOCAL.has(url.hostname) && env[mode] !== "production";
	if (url.protocol !== "https:" && !local) return null;
	url.hash = "";
	return { key, url: url.href };
}
