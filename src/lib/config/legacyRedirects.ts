/**
 * Old WordPress-era URLs -> where they live now. Served as 301s from hooks.server.ts
 * (these used to sit in vercel.json, which Cloudflare never reads).
 * Keys are paths without a trailing slash.
 */
export const LEGACY_REDIRECTS: Record<string, string> = {
	'/50-u-s-universities-with-fully-funded-scholarships-for-fall-2025': '/scholarships',
	'/study-in-ireland-with-funded-scholarships': '/scholarships',
	'/studying-in-the-uk-vs-usa': '/universities',
	'/affordable-uk-universities': '/universities',
	'/sponsorship-visa-letters': '/toolkit',
	'/best-countries-in-europe-scholarships': '/scholarships',
	'/u-s-schools-that-accept-hnd': '/universities',
	'/explaining-study-gap-in-visa-interview': '/toolkit',
	'/toefl-vs-ielts-vs-duolingo': '/blog',
	'/scholarships-list': '/scholarships',
	'/sitemap_index.xml': '/sitemap.xml',
	'/apus_header-sitemap.xml': '/sitemap.xml',
	'/post-sitemap.xml': '/sitemap.xml',
	'/page-sitemap.xml': '/sitemap.xml',
	'/wp-sitemap.xml': '/sitemap.xml',
	'/wp-load.php': '/',
	'/index.php': '/',
	'/feed': '/blog/rss.xml',
	'/about-us': '/',
	'/contact-us': '/contact',
	'/privacy-policy': '/privacy',
	'/terms-of-service': '/terms',
	'/statement-of-purpose': '/sop',
	'/cover-letter': '/cover-letters',
	'/personal-statement': '/personal-statements',
	'/calculator': '/toolkit',
	'/ielts-practice': '/blog',
	'/visa-practice': '/toolkit',
	'/tools/gpa-converter': '/toolkit',
	'/tools/word-optimization': '/toolkit'
};

/** Path-prefix rules for WordPress taxonomies and plugin pages. First match wins. */
export const LEGACY_PREFIX_REDIRECTS: Array<[RegExp, string]> = [
	[/^\/scholarship-type(\/|$)/, '/scholarships'],
	[/^\/scholarship(\/|$)/, '/scholarships'],
	[/^\/category\/scholarships?(\/|$)/, '/scholarships'],
	[/^\/category(\/|$)/, '/blog'],
	[/^\/tag(\/|$)/, '/blog'],
	[/^\/author(\/|$)/, '/blog'],
	[/^\/candidate(\/|$)/, '/'],
	[/^\/wp-content(\/|$)/, '/'],
	[/^\/wp-json(\/|$)/, '/'],
	[/^\/(\d{4})\/(\d{2})(\/\d{2})?\/?$/, '/blog']
];

/** Mangled social links WordPress emitted as relative paths. */
const SOCIAL_HOSTS = ['linkedin.com', 'youtube.com', 'instagram.com', 'facebook.com', 'twitter.com'];

/**
 * Returns the redirect target for a legacy URL, or null. Handles trailing slashes,
 * WordPress ?p=/?page_id= links and /YYYY/MM/DD/slug permalinks.
 */
export function legacyRedirect(url: URL): string | null {
	const raw = url.pathname;
	const path = raw.length > 1 ? raw.replace(/\/+$/, '') : raw;

	// WordPress query-string permalinks (/?p=123, /?page_id=45, /?s=term)
	if (path === '/' && (url.searchParams.has('p') || url.searchParams.has('page_id') || url.searchParams.has('cat'))) {
		return '/blog';
	}

	// /YYYY/MM/DD/slug -> /blog/slug
	const dated = path.match(/^\/\d{4}\/\d{2}\/\d{2}\/([^/]+)$/);
	if (dated) return `/blog/${dated[1]}`;

	// /https%3A/linkedin.com/company/abroaducate -> https://linkedin.com/company/abroaducate
	const social = raw.match(/^\/https(?:%3A|:)\/+((?:www\.)?([^/]+)\/.*)$/i);
	if (social && SOCIAL_HOSTS.includes(social[2].replace(/^www\./, '').toLowerCase())) {
		return `https://${decodeURIComponent(social[1])}`;
	}

	if (LEGACY_REDIRECTS[path]) return LEGACY_REDIRECTS[path];
	for (const [re, target] of LEGACY_PREFIX_REDIRECTS) {
		if (re.test(path)) return target;
	}
	return null;
}
