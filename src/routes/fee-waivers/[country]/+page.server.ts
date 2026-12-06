import type { PageServerLoad } from './$types';
import { error } from '@sveltejs/kit';
import { loadFeeWaiverEntries } from '$lib/server/feeWaivers';
import { FEE_WAIVER_COUNTRIES, todayIso } from '$lib/feeWaivers';

export const load: PageServerLoad = async ({ locals, params }) => {
	const country = FEE_WAIVER_COUNTRIES[params.country];
	if (!country) throw error(404, 'Country not found');
	const entries = await loadFeeWaiverEntries(locals.supabase, country.code);
	return { entries, country: { ...country, segment: params.country }, today: todayIso() };
};
