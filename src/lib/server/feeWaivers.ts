import type { SupabaseClient } from '@supabase/supabase-js';
import { sortRoutes, type FeeWaiverEntry, type FeeWaiverSchool } from '$lib/feeWaivers';

// Only the columns the public pages need (editor_notes, verified_by etc. stay server-side).
const ENTRY_COLUMNS = `
  id, unit_name, unit_slug, degree_levels, entry_cycle, cycle_year,
  fee_amount, fee_currency, fee_notes, headline_type, intl_eligible, summary,
  official_source_url, last_verified_on, review_due_on, verification_status,
  school:fee_waiver_schools!inner ( id, slug, name, aliases, country_code, region, city, grad_admissions_url, blog_post_slug ),
  routes:fee_waiver_routes ( id, waiver_type, title, eligibility, intl_eligible, nationality_notes, how_to_get, code,
    event_name, event_url, opens_on, closes_on, apply_by, deadline_rule, limit_note, source_type, source_url,
    last_verified_on, sort_order )
`;

function normalise(rows: any[] | null): FeeWaiverEntry[] {
	return (rows ?? []).map((r) => ({
		...r,
		fee_amount: r.fee_amount === null ? null : Number(r.fee_amount),
		routes: sortRoutes(r.routes ?? [])
	})) as FeeWaiverEntry[];
}

function byName(a: FeeWaiverEntry, b: FeeWaiverEntry) {
	return a.school.name.localeCompare(b.school.name) || a.unit_name.localeCompare(b.unit_name);
}

/** All published entries, optionally for one country (ISO code). RLS already hides drafts. */
export async function loadFeeWaiverEntries(
	supabase: SupabaseClient<any>,
	countryCode?: string
): Promise<FeeWaiverEntry[]> {
	let query = supabase.from('fee_waiver_entries').select(ENTRY_COLUMNS).eq('status', 'published');
	if (countryCode) query = query.eq('school.country_code', countryCode);
	const { data, error } = await query;
	if (error) {
		console.error('fee waivers: load failed', error.message);
		return [];
	}
	return normalise(data).sort(byName);
}

/** One school with its published entries. */
export async function loadFeeWaiverSchool(
	supabase: SupabaseClient<any>,
	slug: string
): Promise<{ school: FeeWaiverSchool; entries: FeeWaiverEntry[] } | null> {
	const { data: school } = await supabase
		.from('fee_waiver_schools')
		.select(
			'id, slug, name, aliases, country_code, region, city, grad_admissions_url, blog_post_slug'
		)
		.eq('slug', slug)
		.maybeSingle();
	if (!school) return null;

	const { data, error } = await supabase
		.from('fee_waiver_entries')
		.select(ENTRY_COLUMNS)
		.eq('status', 'published')
		.eq('school_id', school.id);
	if (error) console.error('fee waivers: school load failed', error.message);
	return { school: school as FeeWaiverSchool, entries: normalise(data).sort(byName) };
}

/**
 * The live status box for a blog post: entries of the school whose guide this post is.
 * Returns null (and costs one small query) for every other post.
 */
export async function loadFeeWaiverStatusForPost(
	supabase: SupabaseClient<any>,
	blogSlug: string
): Promise<{ school: FeeWaiverSchool; entries: FeeWaiverEntry[] } | null> {
	const { data: school } = await supabase
		.from('fee_waiver_schools')
		.select('slug')
		.eq('blog_post_slug', blogSlug)
		.maybeSingle();
	if (!school) return null;
	const result = await loadFeeWaiverSchool(supabase, school.slug);
	return result && result.entries.length ? result : null;
}
