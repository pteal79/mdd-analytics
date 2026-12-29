/**
 * The session cookie is `astro-session` up to EmDash 1.7 and
 * `__Host-astro-session` on HTTPS from 1.8, unless the site names its own.
 * `configured` is the name in the final Astro config; each name is matched
 * with and without its prefix so an upgrade can't quietly break the check.
 */
const PREFIX = /^__(?:Host|Secure)-/;

export function hasSessionCookie(header: string | null, configured: string): boolean {
	if (!header) return false;
	const known = new Set([configured, "astro-session"].map((n) => n.replace(PREFIX, "")));
	return header.split(";").some((part) => known.has(part.split("=")[0]!.trim().replace(PREFIX, "")));
}
