import { SITE_URL } from '$lib/config/site';

/**
 * Absolute canonical URL on https://www.abroaducate.com for a path or URL:
 * any abroaducate.com host (www or not, http or https) is rewritten to SITE_URL,
 * the query string and #fragment are dropped, and trailing slashes are removed
 * (except on the homepage, which stays "https://www.abroaducate.com/").
 */
export function toCanonical(pathOrUrl: string): string {
	const clean = pathOrUrl
		.replace(/^https?:\/\/(www\.)?abroaducate\.com/i, SITE_URL)
		.replace(/[?#].*$/, '');
	const absolute = clean.startsWith('/') ? `${SITE_URL}${clean}` : clean;
	const stripped = absolute.replace(/\/+$/, '');
	return stripped === SITE_URL ? `${SITE_URL}/` : stripped;
}
