/**
 * Shortens text to at most `max` UTF-16 units without splitting a character as
 * a reader sees it, such as an emoji. Half an emoji isn't valid JSON for the
 * CRM, which then refuses the whole event. Used by the browser and the server.
 */
export function cut(text: string, max: number): string {
	if (text.length <= max) return text;
	// Older browsers have no Segmenter: whole code points still make valid JSON.
	const parts = "Segmenter" in Intl ? Array.from(new Intl.Segmenter().segment(text.slice(0, max * 2)), (s) => s.segment) : Array.from(text);
	let out = "";
	for (const part of parts) {
		if (out.length + part.length > max) break;
		out += part;
	}
	return out;
}
