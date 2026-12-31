import type { SupabaseClient } from '@supabase/supabase-js';

type Deadline = { deadline?: string | null; deadline_recurrence?: string | null };

function day(value: string | null | undefined): string | null {
	return /^\d{4}-\d{2}-\d{2}/.exec(value ?? '')?.[0] ?? null;
}

/** True once a scholarship's deadline day is over (UTC). The deadline day itself still counts as open. */
export function isDeadlinePassed(deadline: string | null | undefined, today = new Date()): boolean {
	const d = day(deadline);
	return !!d && d < today.toISOString().slice(0, 10);
}

/**
 * For a closed scholarship that is checked to run every year, the same day in its next
 * cycle. It is an estimate, so always show it as one. Null for anything else.
 */
export function expectedNextDeadline(s: Deadline, today = new Date()): string | null {
	const d = day(s.deadline);
	if (!d || s.deadline_recurrence !== 'yearly' || !isDeadlinePassed(d, today)) return null;
	const now = today.toISOString().slice(0, 10);
	let year = Number(d.slice(0, 4)) + 1;
	while (`${year}${d.slice(4)}` < now) year += 1;
	const next = `${year}${d.slice(4)}`;
	return next.endsWith('-02-29') ? `${year}-02-28` : next;
}

/** "27 December 2026", without shifting the day in other time zones. */
export function formatDeadlineDate(value: string): string {
	return new Date(`${day(value) ?? value}T00:00:00Z`).toLocaleDateString('en-GB', {
		day: 'numeric',
		month: 'long',
		year: 'numeric',
		timeZone: 'UTC'
	});
}

/** Ids of closed scholarships that run every year. The public view doesn't carry this column. */
export async function fetchReopeningIds(supabase: SupabaseClient, ids?: string[]): Promise<Set<string>> {
	const found = new Set<string>();
	const PAGE = 1000;
	for (let from = 0; ; from += PAGE) {
		let query = supabase
			.from('scholarships')
			.select('id')
			.eq('is_active', true)
			.eq('deadline_recurrence', 'yearly')
			.lt('deadline', new Date().toISOString().slice(0, 10));
		if (ids) query = query.in('id', ids);
		const { data, error } = await query.order('id').range(from, from + PAGE - 1);
		if (error) console.error('Could not load yearly scholarships:', error);
		for (const row of data ?? []) found.add(row.id);
		if (!data || data.length < PAGE) return found;
	}
}
