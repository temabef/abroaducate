// Applying and undoing fee waiver changes (fee_waiver_changes rows).
//
// Shared by the weekly job (scripts/fee-waivers/weekly-update.ts, run by Node with type stripping)
// and the admin page (/admin/fee-waivers). Keep this file free of runtime imports and of
// TypeScript-only syntax (enums, namespaces, parameter properties) so Node can run it as-is.

import type { SupabaseClient } from '@supabase/supabase-js';

export type ChangeAction =
	| 'close_route'
	| 'reverify'
	| 'update_entry'
	| 'update_route'
	| 'add_route'
	| 'end_route'
	| 'add_school';

export type FieldChanges = Record<string, { old: unknown; new: unknown }>;

export interface ChangeRow {
	id?: string;
	run_id?: string | null;
	school_id?: string | null;
	entry_id?: string | null;
	route_id?: string | null;
	action: ChangeAction;
	changes: FieldChanges;
	payload?: any;
	evidence_url?: string | null;
	evidence_quote?: string | null;
	risk: 'low' | 'medium' | 'high';
	status: 'pending' | 'applied' | 'rejected' | 'reverted' | 'superseded' | 'failed';
	reason?: string | null;
	fingerprint: string;
	model?: string | null;
}

/** Entry fields the job may change. Editorial text (summary, unit name) is left to people. */
export const ENTRY_FIELDS = [
	'fee_amount',
	'fee_currency',
	'fee_notes',
	'entry_cycle',
	'cycle_year',
	'headline_type',
	'intl_eligible'
] as const;

/** Route fields the job may change. */
export const ROUTE_FIELDS = [
	'waiver_type',
	'title',
	'eligibility',
	'intl_eligible',
	'nationality_notes',
	'how_to_get',
	'code',
	'event_name',
	'event_url',
	'opens_on',
	'closes_on',
	'apply_by',
	'deadline_rule',
	'limit_note'
] as const;

export const ROUTE_DATE_FIELDS = ['opens_on', 'closes_on', 'apply_by'];

export function isoToday(now: Date = new Date()): string {
	return now.toISOString().slice(0, 10);
}

/** Loose equality for DB values: null/undefined/'' are the same, numbers compare by value. */
export function sameValue(a: unknown, b: unknown): boolean {
	const norm = (v: unknown) => {
		if (v === null || v === undefined || v === '') return '';
		if (typeof v === 'number') return String(v);
		if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())) return String(Number(v));
		if (Array.isArray(v)) return JSON.stringify(v);
		return String(v).trim();
	};
	return norm(a) === norm(b);
}

/** active / closed for a route from its dates (mirrors routeWindow in $lib/feeWaivers). */
export function routeStatusFromDates(
	r: { opens_on?: string | null; closes_on?: string | null; apply_by?: string | null },
	today = isoToday()
): 'active' | 'closed' {
	if (r.opens_on && today < r.opens_on) return 'active';
	const last = r.closes_on ?? r.apply_by ?? null;
	return last && today > last ? 'closed' : 'active';
}

type Result = { ok: true; payload?: any; route_id?: string; entry_id?: string; school_id?: string } | { ok: false; reason: string };

function pick(obj: Record<string, unknown>, keys: readonly string[]) {
	const out: Record<string, unknown> = {};
	for (const k of keys) if (k in obj) out[k] = obj[k];
	return out;
}

/** Checks that every field still holds the value the change was proposed against. */
function stale(current: Record<string, unknown>, changes: FieldChanges, side: 'old' | 'new'): string | null {
	for (const [field, v] of Object.entries(changes)) {
		if (!sameValue(current[field], v[side])) {
			return `${field} is now "${current[field] ?? ''}", expected "${v[side] ?? ''}"`;
		}
	}
	return null;
}

/**
 * Applies one change to the live tables. Does not write the change row itself;
 * callers record the outcome (see recordOutcome). Idempotent: re-applying a change whose
 * values are already in place succeeds without writing.
 */
export async function applyChange(
	db: SupabaseClient<any>,
	change: ChangeRow,
	today = isoToday()
): Promise<Result> {
	switch (change.action) {
		case 'close_route': {
			const { error } = await db
				.from('fee_waiver_routes')
				.update({ status: 'closed', closed_on: today })
				.eq('id', change.route_id!)
				.eq('status', 'active');
			return error ? { ok: false, reason: error.message } : { ok: true };
		}

		case 'reverify': {
			const { error } = await db
				.from('fee_waiver_entries')
				.update({ last_verified_on: today, verification_status: 'verified', last_checked_at: new Date().toISOString() })
				.eq('id', change.entry_id!);
			if (error) return { ok: false, reason: error.message };
			const routeIds: string[] = change.payload?.route_ids ?? [];
			if (routeIds.length) {
				const { error: e2 } = await db
					.from('fee_waiver_routes')
					.update({ last_verified_on: today })
					.in('id', routeIds);
				if (e2) return { ok: false, reason: e2.message };
			}
			return { ok: true };
		}

		case 'update_entry': {
			const fields = Object.keys(change.changes).filter((f) => (ENTRY_FIELDS as readonly string[]).includes(f));
			if (!fields.length) return { ok: false, reason: 'no editable fields' };
			const { data: cur, error } = await db
				.from('fee_waiver_entries')
				.select(['id', ...fields].join(','))
				.eq('id', change.entry_id!)
				.maybeSingle();
			if (error || !cur) return { ok: false, reason: error?.message ?? 'entry not found' };
			if (!stale(cur as any, change.changes, 'new')) return { ok: true }; // already applied
			const why = stale(cur as any, change.changes, 'old');
			if (why) return { ok: false, reason: `superseded: ${why}` };
			const update: Record<string, unknown> = { last_verified_on: today, verification_status: 'verified' };
			for (const f of fields) update[f] = change.changes[f].new;
			const { error: e2 } = await db.from('fee_waiver_entries').update(update).eq('id', change.entry_id!);
			return e2 ? { ok: false, reason: e2.message } : { ok: true };
		}

		case 'update_route': {
			const fields = Object.keys(change.changes).filter((f) => (ROUTE_FIELDS as readonly string[]).includes(f));
			if (!fields.length) return { ok: false, reason: 'no editable fields' };
			const { data: cur, error } = await db
				.from('fee_waiver_routes')
				.select('*')
				.eq('id', change.route_id!)
				.maybeSingle();
			if (error || !cur) return { ok: false, reason: error?.message ?? 'route not found' };
			if (!stale(cur as any, change.changes, 'new')) return { ok: true };
			const why = stale(cur as any, change.changes, 'old');
			if (why) return { ok: false, reason: `superseded: ${why}` };
			const update: Record<string, unknown> = { last_verified_on: today };
			for (const f of fields) update[f] = change.changes[f].new;
			if (fields.some((f) => ROUTE_DATE_FIELDS.includes(f)) && (cur as any).status !== 'ended') {
				const next = { ...(cur as any), ...update };
				update.status = routeStatusFromDates(next, today);
				update.closed_on = update.status === 'closed' ? today : null;
			}
			const { error: e2 } = await db.from('fee_waiver_routes').update(update).eq('id', change.route_id!);
			return e2 ? { ok: false, reason: e2.message } : { ok: true };
		}

		case 'add_route': {
			const route = change.payload?.route ?? {};
			const { data: existing } = await db
				.from('fee_waiver_routes')
				.select('id, title, sort_order')
				.eq('entry_id', change.entry_id!);
			const dupe = (existing ?? []).find(
				(r: any) => r.title.trim().toLowerCase() === String(route.title ?? '').trim().toLowerCase()
			);
			if (dupe) return { ok: true, route_id: dupe.id };
			const sort = Math.max(0, ...(existing ?? []).map((r: any) => r.sort_order ?? 0)) + 1;
			const row = {
				...pick(route, [...ROUTE_FIELDS, 'source_type', 'source_url', 'nationality_rule', 'countries']),
				entry_id: change.entry_id,
				sort_order: sort,
				last_verified_on: today,
				status: routeStatusFromDates(route, today)
			};
			const { data, error } = await db.from('fee_waiver_routes').insert(row).select('id').single();
			return error ? { ok: false, reason: error.message } : { ok: true, route_id: data.id };
		}

		case 'end_route': {
			const { data: cur } = await db.from('fee_waiver_routes').select('status').eq('id', change.route_id!).maybeSingle();
			if (!cur) return { ok: false, reason: 'route not found' };
			if (cur.status === 'ended') return { ok: true };
			const { error } = await db
				.from('fee_waiver_routes')
				.update({ status: 'ended', closed_on: today })
				.eq('id', change.route_id!);
			return error ? { ok: false, reason: error.message } : { ok: true, payload: { ...(change.payload ?? {}), prev_status: cur.status } };
		}

		case 'add_school': {
			const p = change.payload ?? {};
			const school = p.school ?? {};
			const entry = p.entry ?? {};
			const routes: any[] = p.routes ?? [];
			let schoolId: string | undefined;
			const { data: found } = await db.from('fee_waiver_schools').select('id').eq('slug', school.slug).maybeSingle();
			if (found) schoolId = found.id;
			else {
				const { data, error } = await db
					.from('fee_waiver_schools')
					.insert(pick(school, ['slug', 'name', 'aliases', 'country_code', 'region', 'city', 'website_url', 'grad_admissions_url']))
					.select('id')
					.single();
				if (error) return { ok: false, reason: `school: ${error.message}` };
				schoolId = data.id;
			}
			const { data: existingEntry } = await db
				.from('fee_waiver_entries')
				.select('id')
				.eq('school_id', schoolId!)
				.eq('unit_slug', entry.unit_slug)
				.eq('cycle_year', entry.cycle_year)
				.maybeSingle();
			if (existingEntry) return { ok: true, school_id: schoolId, entry_id: existingEntry.id };
			const { data: e, error: eErr } = await db
				.from('fee_waiver_entries')
				.insert({
					...pick(entry, [
						'unit_name', 'unit_slug', 'degree_levels', 'entry_cycle', 'cycle_year', 'fee_amount',
						'fee_currency', 'fee_notes', 'headline_type', 'intl_eligible', 'summary', 'official_source_url', 'editor_notes'
					]),
					school_id: schoolId,
					status: 'published',
					verification_status: 'verified',
					last_verified_on: today,
					last_checked_at: new Date().toISOString()
				})
				.select('id')
				.single();
			if (eErr) return { ok: false, reason: `entry: ${eErr.message}` };
			const rows = routes.map((r, i) => ({
				...pick(r, [...ROUTE_FIELDS, 'source_type', 'source_url']),
				entry_id: e.id,
				sort_order: i,
				last_verified_on: today,
				status: routeStatusFromDates(r, today)
			}));
			if (rows.length) {
				const { error: rErr } = await db.from('fee_waiver_routes').insert(rows);
				if (rErr) return { ok: false, reason: `routes: ${rErr.message}` };
			}
			return { ok: true, school_id: schoolId, entry_id: e.id };
		}
	}
	return { ok: false, reason: `unknown action ${(change as any).action}` };
}

/** Undoes an applied change. New schools are archived (hidden), new routes are ended (hidden). */
export async function revertChange(db: SupabaseClient<any>, change: ChangeRow): Promise<Result> {
	switch (change.action) {
		case 'update_entry': {
			const fields = Object.keys(change.changes);
			const { data: cur } = await db.from('fee_waiver_entries').select(['id', ...fields].join(',')).eq('id', change.entry_id!).maybeSingle();
			if (!cur) return { ok: false, reason: 'entry not found' };
			const why = stale(cur as any, change.changes, 'new');
			if (why) return { ok: false, reason: `changed since: ${why}` };
			const update: Record<string, unknown> = {};
			for (const f of fields) update[f] = change.changes[f].old;
			const { error } = await db.from('fee_waiver_entries').update(update).eq('id', change.entry_id!);
			return error ? { ok: false, reason: error.message } : { ok: true };
		}
		case 'update_route': {
			const fields = Object.keys(change.changes);
			const { data: cur } = await db.from('fee_waiver_routes').select('*').eq('id', change.route_id!).maybeSingle();
			if (!cur) return { ok: false, reason: 'route not found' };
			const why = stale(cur as any, change.changes, 'new');
			if (why) return { ok: false, reason: `changed since: ${why}` };
			const update: Record<string, unknown> = {};
			for (const f of fields) update[f] = change.changes[f].old;
			if (fields.some((f) => ROUTE_DATE_FIELDS.includes(f)) && (cur as any).status !== 'ended') {
				update.status = routeStatusFromDates({ ...(cur as any), ...update });
				update.closed_on = update.status === 'closed' ? isoToday() : null;
			}
			const { error } = await db.from('fee_waiver_routes').update(update).eq('id', change.route_id!);
			return error ? { ok: false, reason: error.message } : { ok: true };
		}
		case 'add_route': {
			if (!change.route_id) return { ok: false, reason: 'no route recorded' };
			const { error } = await db.from('fee_waiver_routes').update({ status: 'ended' }).eq('id', change.route_id);
			return error ? { ok: false, reason: error.message } : { ok: true };
		}
		case 'end_route':
		case 'close_route': {
			const prev = change.action === 'end_route' ? (change.payload?.prev_status ?? 'active') : 'active';
			const { error } = await db.from('fee_waiver_routes').update({ status: prev, closed_on: null }).eq('id', change.route_id!);
			return error ? { ok: false, reason: error.message } : { ok: true };
		}
		case 'add_school': {
			if (!change.entry_id) return { ok: false, reason: 'no entry recorded' };
			const { error } = await db.from('fee_waiver_entries').update({ status: 'archived' }).eq('id', change.entry_id);
			return error ? { ok: false, reason: error.message } : { ok: true };
		}
		case 'reverify':
			return { ok: false, reason: 'a re-check cannot be undone' };
	}
	return { ok: false, reason: 'unknown action' };
}

/** Human one-liner for emails and the admin page. */
export function describeChange(c: Pick<ChangeRow, 'action' | 'changes' | 'payload'>, label = ''): string {
	const fmt = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : String(v));
	const fields = Object.entries(c.changes ?? {})
		.map(([f, v]) => `${f.replace(/_/g, ' ')}: ${fmt(v.old)} → ${fmt(v.new)}`)
		.join('; ');
	const prefix = label ? `${label}: ` : '';
	switch (c.action) {
		case 'close_route':
			return `${prefix}closed (date passed)`;
		case 'reverify':
			return `${prefix}re-confirmed against the official page`;
		case 'update_entry':
		case 'update_route':
			return `${prefix}${fields}`;
		case 'add_route':
			return `${prefix}new route "${c.payload?.route?.title ?? ''}"`;
		case 'end_route':
			return `${prefix}school no longer offers this`;
		case 'add_school':
			return `${prefix}new school ${c.payload?.school?.name ?? ''} (${c.payload?.entry?.unit_name ?? ''})`;
	}
	return prefix + c.action;
}
