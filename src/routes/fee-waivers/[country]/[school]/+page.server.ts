import type { PageServerLoad } from './$types';
import { error, redirect } from '@sveltejs/kit';
import { loadFeeWaiverSchool } from '$lib/server/feeWaivers';
import { FEE_WAIVER_COUNTRIES, todayIso } from '$lib/feeWaivers';

export const load: PageServerLoad = async ({ locals, params }) => {
	const country = FEE_WAIVER_COUNTRIES[params.country];
	if (!country) throw error(404, 'Country not found');

	const result = await loadFeeWaiverSchool(locals.supabase, params.school);
	if (!result || result.school.country_code !== country.code || result.entries.length === 0) {
		throw error(404, 'School not found');
	}

	// Schools with an existing guide keep that post as their ranking page (it shows the same live data).
	if (result.school.blog_post_slug) {
		const { data: post } = await locals.supabase
			.from('blog_posts')
			.select('slug')
			.eq('slug', result.school.blog_post_slug)
			.eq('status', 'published')
			.maybeSingle();
		if (post) throw redirect(301, `/blog/${post.slug}`);
	}

	return { ...result, country: { ...country, segment: params.country }, today: todayIso() };
};
