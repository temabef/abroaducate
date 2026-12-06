// Shared types and display helpers for the application fee waiver database.
// Data lives in fee_waiver_schools / fee_waiver_entries / fee_waiver_routes
// (supabase/migrations/20261206000001_fee_waiver_database.sql).

export type WaiverType =
	| 'no_fee'
	| 'automatic'
	| 'request'
	| 'code'
	| 'event'
	| 'partner_program'
	| 'none';
export type IntlEligible = 'yes' | 'no' | 'unclear';

export interface FeeWaiverSchool {
	id: string;
	slug: string;
	name: string;
	aliases: string[];
	country_code: string;
	region: string | null;
	city: string | null;
	grad_admissions_url: string | null;
	blog_post_slug: string | null;
}

export interface FeeWaiverRoute {
	id: string;
	waiver_type: WaiverType;
	title: string;
	eligibility: string | null;
	intl_eligible: IntlEligible;
	nationality_notes: string | null;
	how_to_get: string | null;
	code: string | null;
	event_name: string | null;
	event_url: string | null;
	opens_on: string | null;
	closes_on: string | null;
	apply_by: string | null;
	deadline_rule: string | null;
	limit_note: string | null;
	source_type: string;
	source_url: string | null;
	last_verified_on: string | null;
	sort_order: number;
}

export interface FeeWaiverEntry {
	id: string;
	unit_name: string;
	unit_slug: string;
	degree_levels: string[];
	entry_cycle: string;
	cycle_year: number;
	fee_amount: number | null;
	fee_currency: string;
	fee_notes: string | null;
	headline_type: WaiverType;
	intl_eligible: IntlEligible;
	summary: string;
	official_source_url: string;
	last_verified_on: string | null;
	review_due_on: string | null;
	verification_status: 'verified' | 'needs_review' | 'outdated' | 'unverified';
	school: FeeWaiverSchool;
	routes: FeeWaiverRoute[];
}

/** URL-friendly country segments; add 'uk', 'canada' here when those countries go live. */
export const FEE_WAIVER_COUNTRIES: Record<
	string,
	{ code: string; name: string; adjective: string }
> = {
	us: { code: 'US', name: 'United States', adjective: 'US' }
};

export function countrySegment(code: string): string | null {
	const hit = Object.entries(FEE_WAIVER_COUNTRIES).find(([, c]) => c.code === code);
	return hit ? hit[0] : null;
}

export const WAIVER_TYPE_LABELS: Record<WaiverType, string> = {
	no_fee: 'No application fee',
	automatic: 'Waived automatically',
	request: 'Waiver on request',
	code: 'Waiver code',
	event: 'Attend an event',
	partner_program: 'Partner programs',
	none: 'No waiver'
};

export const INTL_LABELS: Record<IntlEligible, string> = {
	yes: 'Open to international applicants',
	no: 'Not open to international applicants',
	unclear: 'International eligibility unclear'
};

export const DEGREE_LABELS: Record<string, string> = {
	masters: "Master's",
	phd: 'PhD',
	doctorate: 'Doctorate',
	mba: 'MBA',
	certificate: 'Certificate',
	undergrad: 'Undergraduate'
};

/** Where a school's page lives: its existing blog guide if it has one (that page ranks), else the database page. */
export function schoolHref(
	school: Pick<FeeWaiverSchool, 'slug' | 'country_code' | 'blog_post_slug'>
): string {
	if (school.blog_post_slug) return `/blog/${school.blog_post_slug}`;
	const seg = countrySegment(school.country_code) ?? school.country_code.toLowerCase();
	return `/fee-waivers/${seg}/${school.slug}`;
}

export function todayIso(now: Date = new Date()): string {
	return now.toISOString().slice(0, 10);
}

/** Dates are stored as plain YYYY-MM-DD; format them without timezone drift. */
export function formatDate(iso: string | null | undefined): string {
	if (!iso) return '';
	const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
	if (!y || !m || !d) return '';
	return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', {
		day: 'numeric',
		month: 'short',
		year: 'numeric',
		timeZone: 'UTC'
	});
}

export function formatFee(entry: Pick<FeeWaiverEntry, 'fee_amount' | 'fee_currency'>): string {
	if (entry.fee_amount === null || entry.fee_amount === undefined) return 'Fee not published';
	const amount = Number(entry.fee_amount);
	if (amount === 0) return 'Free';
	const symbol =
		entry.fee_currency === 'USD'
			? '$'
			: entry.fee_currency === 'GBP'
				? '£'
				: entry.fee_currency === 'EUR'
					? '€'
					: '';
	const n = Number.isInteger(amount) ? String(amount) : amount.toFixed(2);
	return symbol ? `${symbol}${n}` : `${n} ${entry.fee_currency}`;
}

export type RouteWindow = 'open' | 'upcoming' | 'closed' | 'ongoing';

/** Whether a route can still be used today. Routes without dates are 'ongoing'. */
export function routeWindow(
	route: Pick<FeeWaiverRoute, 'opens_on' | 'closes_on' | 'apply_by'>,
	today = todayIso()
): RouteWindow {
	const lastDay = route.closes_on ?? null;
	if (route.opens_on && today < route.opens_on) return 'upcoming';
	if (lastDay && today > lastDay) return 'closed';
	if (!lastDay && route.apply_by && today > route.apply_by) return 'closed';
	if (route.opens_on || lastDay || route.apply_by) return 'open';
	return 'ongoing';
}

export const WINDOW_LABELS: Record<RouteWindow, string> = {
	open: 'Open now',
	upcoming: 'Opens soon',
	closed: 'Closed this cycle',
	ongoing: 'Available'
};

/** A usable route today: anything except 'none', not closed. */
export function isUsableNow(route: FeeWaiverRoute, today = todayIso()): boolean {
	return route.waiver_type !== 'none' && routeWindow(route, today) !== 'closed';
}

export function entryHasOpenRoute(entry: FeeWaiverEntry, today = todayIso()): boolean {
	return entry.routes.some((r) => isUsableNow(r, today));
}

export type Freshness = 'fresh' | 'due';

export function entryFreshness(
	entry: Pick<FeeWaiverEntry, 'review_due_on'>,
	today = todayIso()
): Freshness {
	return entry.review_due_on && today > entry.review_due_on ? 'due' : 'fresh';
}

export function sortRoutes(routes: FeeWaiverRoute[]): FeeWaiverRoute[] {
	return [...routes].sort((a, b) => a.sort_order - b.sort_order || a.title.localeCompare(b.title));
}

/** Plain-text search over school name, aliases, unit and summary. */
export function matchesQuery(entry: FeeWaiverEntry, q: string): boolean {
	const needle = q.trim().toLowerCase();
	if (!needle) return true;
	const hay = [
		entry.school.name,
		...(entry.school.aliases ?? []),
		entry.unit_name,
		entry.summary,
		entry.school.region ?? ''
	]
		.join(' ')
		.toLowerCase();
	return needle.split(/\s+/).every((w) => hay.includes(w));
}

export type EntryStatus = 'free' | 'open' | 'upcoming' | 'closed' | 'none';

/** One status for a whole entry, for the directory's status column. */
export function entryStatus(entry: FeeWaiverEntry, today = todayIso()): EntryStatus {
	if (
		entry.headline_type === 'no_fee' ||
		(entry.headline_type === 'automatic' && entry.intl_eligible !== 'no')
	)
		return 'free';
	const windows = entry.routes
		.filter((r) => r.waiver_type !== 'none')
		.map((r) => routeWindow(r, today));
	if (windows.some((w) => w === 'open' || w === 'ongoing')) return 'open';
	if (windows.includes('upcoming')) return 'upcoming';
	if (windows.length) return 'closed';
	return 'none';
}

export const ENTRY_STATUS_LABELS: Record<EntryStatus, string> = {
	free: 'Free to apply',
	open: 'Open now',
	upcoming: 'Opens soon',
	closed: 'Closed this cycle',
	none: 'No waiver'
};
