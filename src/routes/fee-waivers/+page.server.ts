import type { PageServerLoad } from './$types';
import { loadFeeWaiverEntries } from '$lib/server/feeWaivers';
import { todayIso } from '$lib/feeWaivers';

export const load: PageServerLoad = async ({ locals }) => {
	const entries = await loadFeeWaiverEntries(locals.supabase);
	return { entries, today: todayIso() };
};
