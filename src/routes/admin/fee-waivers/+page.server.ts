import { error, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { applyChange, describeChange, revertChange, type ChangeRow } from '$lib/server/feeWaiverUpdates/apply';

// The admin layout guards page loads, but form actions skip layout loads, so actions check again.
async function requireAdmin(locals: App.Locals): Promise<string> {
	const session = await locals.getSession();
	if (!session?.user) throw error(401, 'Sign in required');
	const { data: profile } = await locals.supabase
		.from('profiles')
		.select('role')
		.eq('id', session.user.id)
		.maybeSingle();
	let ok = ['admin', 'super-admin', 'scholarship-admin'].includes((profile as any)?.role ?? '');
	if (!ok) {
		try {
			const { data } = await locals.supabase.rpc('get_current_user_admin_role');
			ok = !!data;
		} catch {
			/* not admin */
		}
	}
	if (!ok) throw error(403, 'Admin access required');
	return session.user.id;
}

async function labels(db: App.Locals['supabaseServiceRole'], rows: any[]) {
	const entryIds = [...new Set(rows.map((r) => r.entry_id).filter(Boolean))];
	const routeIds = [...new Set(rows.map((r) => r.route_id).filter(Boolean))];
	const [{ data: entries }, { data: routes }] = await Promise.all([
		entryIds.length
			? db.from('fee_waiver_entries').select('id, unit_name, school:fee_waiver_schools ( name, slug, country_code, blog_post_slug )').in('id', entryIds)
			: Promise.resolve({ data: [] as any[] }),
		routeIds.length
			? db.from('fee_waiver_routes').select('id, title').in('id', routeIds)
			: Promise.resolve({ data: [] as any[] })
	]);
	const e = new Map((entries ?? []).map((x: any) => [x.id, x]));
	const r = new Map((routes ?? []).map((x: any) => [x.id, x]));
	return rows.map((row) => {
		const entry: any = e.get(row.entry_id);
		const school = Array.isArray(entry?.school) ? entry.school[0] : entry?.school;
		const route: any = r.get(row.route_id);
		const label = [school?.name, entry?.unit_name, route?.title].filter(Boolean).join(' · ');
		return { ...row, label, description: describeChange(row, '') };
	});
}

type LookItem = { label: string; reason: string; url: string | null; partly: boolean };

/** The latest live run's "Needs a look" lines, made readable: who, what went wrong, which page to open. */
function needsLook(run: any): LookItem[] {
	if (!run) return [];
	let lines: string[] = Array.isArray(run.stats?.problems) ? run.stats.problems : [];
	if (!lines.length && typeof run.summary_text === 'string') {
		// Older runs only kept the text summary: take the "- " lines under "Needs a look".
		const part = run.summary_text.split(/\nNeeds a look\n/)[1] ?? '';
		lines = part.split('\n').filter((l: string) => l.startsWith('- ')).map((l: string) => l.slice(2));
	}
	return lines.map((line) => {
		const url = line.match(/https?:\/\/[^\s);]+/)?.[0] ?? null;
		const cut = line.indexOf(': ');
		const label = cut > 0 ? line.slice(0, cut) : line;
		let reason = cut > 0 ? line.slice(cut + 2) : '';
		const partly = /checked the rest/.test(reason);
		if (/refused automated requests|HTTP 40[35]/.test(reason)) reason = 'The school\u2019s site blocks automated checks.';
		else if (/application\/pdf/.test(reason)) reason = 'One page is a PDF, which the job can\u2019t read.';
		else if (/fetch failed|HTTP 5\d\d/.test(reason)) reason = 'The page didn\u2019t load this week.';
		else reason = reason.replace(url ?? '', '').replace(/\(\s*\)|Check\s+by hand\.?/g, '').trim();
		return { label, reason, url, partly };
	});
}

export const load: PageServerLoad = async ({ locals }) => {
	await requireAdmin(locals);
	const db = locals.supabaseServiceRole;
	const [pending, recent, runs] = await Promise.all([
		db.from('fee_waiver_changes').select('*').eq('status', 'pending').order('created_at', { ascending: false }).limit(200),
		db
			.from('fee_waiver_changes')
			.select('*')
			.in('status', ['applied', 'reverted', 'rejected', 'failed'])
			.neq('action', 'reverify')
			.order('created_at', { ascending: false })
			.limit(60),
		db.from('fee_waiver_update_runs').select('started_at, status, stats, summary_text').eq('dry_run', false).order('started_at', { ascending: false }).limit(1)
	]);
	const missingTables = [pending.error, recent.error, runs.error].some((e) => e && /does not exist|schema cache/i.test(e.message));
	return {
		missingTables,
		pending: await labels(db, pending.data ?? []),
		recent: await labels(db, recent.data ?? []),
		lastRun: runs.data?.[0] ? { started_at: runs.data[0].started_at, status: runs.data[0].status, applied: runs.data[0].stats?.applied ?? 0 } : null,
		needsLook: needsLook(runs.data?.[0])
	};
};

async function loadChange(db: App.Locals['supabaseServiceRole'], id: string): Promise<(ChangeRow & { id: string }) | null> {
	const { data } = await db.from('fee_waiver_changes').select('*').eq('id', id).maybeSingle();
	return (data as any) ?? null;
}

async function approve(db: App.Locals['supabaseServiceRole'], userId: string, change: ChangeRow & { id: string }) {
	const res: any = await applyChange(db as any, change);
	if (!res.ok) {
		await db.from('fee_waiver_changes').update({ status: 'failed', reason: res.reason, decided_by: userId, decided_at: new Date().toISOString() }).eq('id', change.id);
		return res.reason as string;
	}
	await db
		.from('fee_waiver_changes')
		.update({
			status: 'applied',
			decided_by: userId,
			decided_at: new Date().toISOString(),
			applied_at: new Date().toISOString(),
			route_id: res.route_id ?? change.route_id ?? null,
			entry_id: res.entry_id ?? change.entry_id ?? null,
			school_id: res.school_id ?? change.school_id ?? null,
			payload: res.payload ?? change.payload ?? null
		})
		.eq('id', change.id);
	return null;
}

export const actions: Actions = {
	approve: async ({ request, locals }) => {
		const userId = await requireAdmin(locals);
		const id = String((await request.formData()).get('id') ?? '');
		const change = await loadChange(locals.supabaseServiceRole, id);
		if (!change || change.status !== 'pending') return fail(400, { message: 'That change is no longer pending.' });
		const err = await approve(locals.supabaseServiceRole, userId, change);
		return err ? fail(409, { message: `Could not apply: ${err}` }) : { message: 'Published.' };
	},

	approveAll: async ({ locals }) => {
		const userId = await requireAdmin(locals);
		const db = locals.supabaseServiceRole;
		const { data } = await db.from('fee_waiver_changes').select('*').eq('status', 'pending').order('created_at').limit(200);
		let ok = 0;
		const failed: string[] = [];
		for (const c of (data ?? []) as any[]) {
			const err = await approve(db, userId, c);
			if (err) failed.push(err);
			else ok++;
		}
		return { message: `Published ${ok}.${failed.length ? ` ${failed.length} could not be applied.` : ''}` };
	},

	reject: async ({ request, locals }) => {
		const userId = await requireAdmin(locals);
		const id = String((await request.formData()).get('id') ?? '');
		const { error: e } = await locals.supabaseServiceRole
			.from('fee_waiver_changes')
			.update({ status: 'rejected', decided_by: userId, decided_at: new Date().toISOString() })
			.eq('id', id)
			.eq('status', 'pending');
		return e ? fail(500, { message: e.message }) : { message: 'Rejected. The job will not propose it again.' };
	},

	undo: async ({ request, locals }) => {
		const userId = await requireAdmin(locals);
		const id = String((await request.formData()).get('id') ?? '');
		const change = await loadChange(locals.supabaseServiceRole, id);
		if (!change || change.status !== 'applied') return fail(400, { message: 'Only applied changes can be undone.' });
		const res: any = await revertChange(locals.supabaseServiceRole as any, change);
		if (!res.ok) return fail(409, { message: `Could not undo: ${res.reason}` });
		await locals.supabaseServiceRole
			.from('fee_waiver_changes')
			.update({ status: 'reverted', decided_by: userId, decided_at: new Date().toISOString() })
			.eq('id', id);
		return { message: 'Undone. The job will not apply it again.' };
	}
};
