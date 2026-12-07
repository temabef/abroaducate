// Weekly fee waiver auto-updater.
//
//   node scripts/fee-waivers/weekly-update.ts [--dry-run] [--force] [--only=<school-slug>] [--no-discovery]
//
// Runs from .github/workflows/fee-waiver-weekly-update.yml. Writes straight to Supabase, so the live
// pages change without a PR or deploy. What it does each run:
//   1. Closes routes whose last date has passed (status = closed).
//   2. Finds fee waiver links on each school's admissions page, and reads new reader reports.
//   3. Re-fetches every official page an entry cites. Unchanged fee text → entry re-confirmed
//      (last_verified_on = today). Changed or never seen → the model compares page and record and
//      proposes changes, each with a quote that must appear verbatim on the page.
//   4. Searches the web for US schools not yet listed and drafts new entries from their .edu pages.
//   5. Publishing (FEE_WAIVER_PUBLISH_MODE): 'edu' (default) applies medium-risk changes backed by a
//      verified quote on a .edu page and queues the rest in /admin/fee-waivers; 'review' queues all.
//   6. Logs every change in fee_waiver_changes (with undo data) and emails a summary.
//
// Env: SUPABASE_SERVICE_ROLE_KEY, ANTHROPIC_API_KEY (required); PUBLIC_SUPABASE_URL, CUSTOMER_IO_API_KEY,
// FEE_WAIVER_REPORT_EMAIL, FEE_WAIVER_PUBLISH_MODE, FEE_WAIVER_MODEL, FEE_WAIVER_MAX_LLM_CALLS,
// FEE_WAIVER_MAX_FETCHES, FEE_WAIVER_MAX_NEW_SCHOOLS, FEE_WAIVER_MAX_NEW_ROUTES (optional).

import { appendFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import {
	applyChange,
	describeChange,
	ENTRY_FIELDS,
	ROUTE_FIELDS,
	sameValue,
	isoToday,
	type ChangeRow,
	type FieldChanges
} from '../../src/lib/server/feeWaiverUpdates/apply.ts';
import { Fetcher, isEduHost, quoteOnPage, siteOf, normaliseUrl, type FetchedPage } from './fetcher.ts';
import { Llm } from './llm.ts';
import { WAIVER_TYPES, INTL, DEGREES, cleanValue, dateInQuote, evidenceSupports, riskFor, slugify } from './validate.ts';

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------
const args = new Set(process.argv.slice(2));
const argVal = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
const DRY_RUN = args.has('--dry-run') || process.env.FEE_WAIVER_DRY_RUN === 'true';
const FORCE = args.has('--force') || process.env.FEE_WAIVER_FORCE === 'true';
const ONLY = argVal('only') || process.env.FEE_WAIVER_ONLY || '';
const DISCOVERY = !args.has('--no-discovery') && process.env.FEE_WAIVER_DISCOVERY !== 'false';
const MODE = (process.env.FEE_WAIVER_PUBLISH_MODE || 'edu').toLowerCase() === 'review' ? 'review' : 'edu';
const MODEL = process.env.FEE_WAIVER_MODEL || 'claude-opus-5-5';
const MAX_LLM = Number(process.env.FEE_WAIVER_MAX_LLM_CALLS || 120);
const MAX_FETCHES = Number(process.env.FEE_WAIVER_MAX_FETCHES || 400);
const MAX_NEW_SCHOOLS = Number(process.env.FEE_WAIVER_MAX_NEW_SCHOOLS || 5);
const MAX_NEW_ROUTES = Number(process.env.FEE_WAIVER_MAX_NEW_ROUTES || 3);
const RECHECK_CLOSED_AFTER_DAYS = 28;
const SITE = 'https://www.abroaducate.com';
const SUPABASE_URL = process.env.PUBLIC_SUPABASE_URL || 'https://yiubrielkgrzcwdabepp.supabase.co';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const ANTHROPIC_KEY = process.env.ANTHROPIC_API_KEY || '';
const REPORT_TO = process.env.FEE_WAIVER_REPORT_EMAIL || 'hello@abroaducate.com';


const log = (msg: string) => console.log(msg);
const today = isoToday();

if (!SERVICE_KEY || !ANTHROPIC_KEY) {
	console.error('Missing SUPABASE_SERVICE_ROLE_KEY or ANTHROPIC_API_KEY. Add them as GitHub repository secrets.');
	process.exit(1);
}

const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const fetcher = new Fetcher({ minHostIntervalMs: 3000, maxFetches: MAX_FETCHES, log });
const llm = new Llm({ apiKey: ANTHROPIC_KEY, model: MODEL, maxCalls: MAX_LLM, log });

const stats = {
	routes_closed: 0,
	entries_checked: 0,
	entries_reconfirmed: 0,
	pages_fetched: 0,
	pages_changed: 0,
	pages_failed: 0,
	llm_checks: 0,
	applied: 0,
	queued: 0,
	dropped_unverified: 0,
	new_schools: 0,
	reports_read: 0,
	errors: 0
};
const appliedChanges: { text: string; url?: string | null }[] = [];
const queuedChanges: { text: string; reason: string }[] = [];
const closedRoutes: string[] = [];
const problems: string[] = [];
let runId: string | null = null;
const llmCheckedUrls = new Set<string>();

// ---------------------------------------------------------------------------
// Run bookkeeping (one completed run per ISO week unless --force)
// ---------------------------------------------------------------------------
function isoWeekKey(d = new Date()): string {
	const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
	const day = t.getUTCDay() || 7;
	t.setUTCDate(t.getUTCDate() + 4 - day);
	const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
	const week = Math.ceil(((t.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
	return `weekly-${t.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

async function startRun(): Promise<boolean> {
	if (DRY_RUN) return true;
	const key = FORCE || ONLY ? `manual-${new Date().toISOString()}` : isoWeekKey();
	const { data: existing } = await db.from('fee_waiver_update_runs').select('*').eq('run_key', key).maybeSingle();
	if (existing) {
		const ageH = (Date.now() - new Date(existing.started_at).getTime()) / 3600000;
		if (existing.status === 'completed') {
			log(`Run ${key} already completed at ${existing.finished_at}. Nothing to do (use --force to run again).`);
			return false;
		}
		if (existing.status === 'running' && ageH < 3) {
			log(`Run ${key} is already in progress (started ${Math.round(ageH * 60)} min ago).`);
			return false;
		}
		await db
			.from('fee_waiver_update_runs')
			.update({ status: 'running', started_at: new Date().toISOString(), error: null, publish_mode: MODE })
			.eq('id', existing.id);
		runId = existing.id;
		return true;
	}
	const { data, error } = await db
		.from('fee_waiver_update_runs')
		.insert({ run_key: key, publish_mode: MODE, dry_run: DRY_RUN })
		.select('id')
		.single();
	if (error) throw new Error(`could not start run: ${error.message}`);
	runId = data.id;
	return true;
}

async function finishRun(status: 'completed' | 'failed', summary: string, err?: string) {
	if (DRY_RUN || !runId) return;
	await db
		.from('fee_waiver_update_runs')
		.update({
			status,
			finished_at: new Date().toISOString(),
			stats: { ...stats, problems, llm_calls: llm.calls, input_tokens: llm.inputTokens, output_tokens: llm.outputTokens, fetches: fetcher.fetchCount },
			summary_text: summary,
			error: err ?? null
		})
		.eq('id', runId);
}

// ---------------------------------------------------------------------------
// Recording + applying changes
// ---------------------------------------------------------------------------
type Decision = 'apply' | 'queue';

function decide(risk: ChangeRow['risk'], eduBacked: boolean): { decision: Decision; reason: string | null } {
	if (risk === 'low') return { decision: 'apply', reason: null };
	if (MODE === 'review') return { decision: 'queue', reason: 'review mode: every fact change waits for approval' };
	if (risk === 'high') return { decision: 'queue', reason: 'would remove a waiver that is live now' };
	if (!eduBacked) return { decision: 'queue', reason: 'evidence is not on a .edu page' };
	return { decision: 'apply', reason: null };
}

/**
 * Inserts the change (skipped if the same fingerprint was ever recorded, so rejected proposals stay
 * rejected and nothing is applied twice), then applies it if the policy allows.
 */
async function record(change: ChangeRow, eduBacked: boolean, label: string): Promise<'applied' | 'queued' | 'duplicate' | 'failed'> {
	const { decision, reason } = decide(change.risk, eduBacked);
	const text = describeChange(change, label);
	if (DRY_RUN) {
		log(`  [dry-run] would ${decision}: ${text}`);
		if (decision === 'queue') {
			stats.queued++;
			queuedChanges.push({ text, reason: reason ?? '' });
			return 'queued';
		}
		if (change.action !== 'reverify' && change.action !== 'close_route') {
			stats.applied++;
			appliedChanges.push({ text, url: change.evidence_url });
		}
		return 'applied';
	}

	// A newer proposal for the same fields replaces an older pending one.
	if (change.action === 'update_entry' || change.action === 'update_route') {
		const col = change.action === 'update_entry' ? 'entry_id' : 'route_id';
		const { data: pend } = await db
			.from('fee_waiver_changes')
			.select('id, changes')
			.eq('status', 'pending')
			.eq('action', change.action)
			.eq(col, (change as any)[col]);
		const fields = Object.keys(change.changes);
		const old = (pend ?? []).filter((p: any) => Object.keys(p.changes ?? {}).some((f) => fields.includes(f)));
		if (old.length) {
			await db
				.from('fee_waiver_changes')
				.update({ status: 'superseded', decided_at: new Date().toISOString() })
				.in('id', old.map((o: any) => o.id));
		}
	}

	const row = {
		...change,
		run_id: runId,
		model: change.model ?? (change.action === 'close_route' || change.action === 'reverify' ? null : llm.model),
		status: 'pending',
		reason
	};
	const { data: inserted, error } = await db
		.from('fee_waiver_changes')
		.upsert(row, { onConflict: 'fingerprint', ignoreDuplicates: true })
		.select('id');
	if (error) {
		stats.errors++;
		problems.push(`Could not log change (${text}): ${error.message}`);
		return 'failed';
	}
	if (!inserted?.length) return 'duplicate';
	const id = inserted[0].id;

	if (decision === 'queue') {
		stats.queued++;
		queuedChanges.push({ text, reason: reason ?? '' });
		return 'queued';
	}

	const res: any = await applyChange(db, change, today);
	if (!res.ok) {
		await db.from('fee_waiver_changes').update({ status: 'failed', reason: res.reason }).eq('id', id);
		if (!res.reason.startsWith('superseded')) {
			stats.errors++;
			problems.push(`Could not apply (${text}): ${res.reason}`);
		}
		return 'failed';
	}
	await db
		.from('fee_waiver_changes')
		.update({
			status: 'applied',
			applied_at: new Date().toISOString(),
			route_id: res.route_id ?? change.route_id ?? null,
			entry_id: res.entry_id ?? change.entry_id ?? null,
			school_id: res.school_id ?? change.school_id ?? null,
			payload: res.payload ?? change.payload ?? null
		})
		.eq('id', id);
	if (change.action !== 'reverify' && change.action !== 'close_route') {
		stats.applied++;
		appliedChanges.push({ text, url: change.evidence_url });
	}
	return 'applied';
}

// ---------------------------------------------------------------------------
// Data loading
// ---------------------------------------------------------------------------
async function loadAll(table: string, columns: string, filter?: (q: any) => any): Promise<any[]> {
	const out: any[] = [];
	for (let from = 0; ; from += 1000) {
		let q = db.from(table).select(columns).range(from, from + 999);
		if (filter) q = filter(q);
		const { data, error } = await q;
		if (error) throw new Error(`${table}: ${error.message}`);
		out.push(...(data ?? []));
		if (!data || data.length < 1000) break;
	}
	return out;
}

// ---------------------------------------------------------------------------
// Step 1: close routes whose date has passed
// ---------------------------------------------------------------------------
async function closePastRoutes(routes: any[], entryLabel: Map<string, string>) {
	for (const r of routes) {
		if (r.status !== 'active') continue;
		const last = r.closes_on ?? r.apply_by;
		if (!last || last >= today || (r.opens_on && r.opens_on > today)) continue;
		const label = `${entryLabel.get(r.entry_id) ?? 'entry'} · ${r.title}`;
		const outcome = await record(
			{
				action: 'close_route',
				entry_id: r.entry_id,
				route_id: r.id,
				changes: { status: { old: 'active', new: 'closed' } },
				risk: 'low',
				status: 'pending',
				fingerprint: `close_route:${r.id}:${last}`
			},
			true,
			label
		);
		if (outcome === 'applied') {
			r.status = 'closed';
			stats.routes_closed++;
			closedRoutes.push(`${label} (last day ${last})`);
		}
	}
}

// ---------------------------------------------------------------------------
// Step 2: discover fee waiver pages on admissions sites, read reader reports
// ---------------------------------------------------------------------------
const WAIVER_LINK = /fee[\s_-]*waiv|waive[rd]?|application[\s_-]*fee/i;

/**
 * Links from a non-university page (event site, blog, aggregator) to the university's own pages,
 * so a claim can be checked at the source. Fee/waiver/admissions links first. Optionally one site only.
 */
async function universityPagesLinkedFrom(url: string, site?: string, max = 3): Promise<string[]> {
	if (isEduHost(url)) return [url];
	const page = await fetcher.get(url);
	if (!page.ok) return [];
	const score = (l: { href: string; text: string }) =>
		(WAIVER_LINK.test(l.text) || WAIVER_LINK.test(l.href) ? 2 : 0) + (/admission|apply|graduate|grad/i.test(l.text + ' ' + l.href) ? 1 : 0);
	return page.links
		.filter((l) => isEduHost(l.href) && (!site || siteOf(l.href) === site))
		.sort((a, b) => score(b) - score(a))
		.map((l) => normaliseUrl(l.href))
		.filter((u, i, a) => a.indexOf(u) === i)
		.slice(0, max);
}

async function discoverSchoolPages(schools: any[], sourcesByUrl: Map<string, any>, extraSources: Map<string, Set<string>>) {
	for (const s of schools) {
		const start = s.grad_admissions_url || s.website_url;
		if (!start) continue;
		const page = await fetcher.get(start);
		if (!page.ok) continue;
		const site = siteOf(page.finalUrl);
		const found = page.links
			.filter((l) => siteOf(l.href) === site && isEduHost(l.href) && (WAIVER_LINK.test(l.text) || WAIVER_LINK.test(l.href)))
			.map((l) => normaliseUrl(l.href))
			.filter((u, i, a) => a.indexOf(u) === i && u !== normaliseUrl(start))
			.slice(0, 2);
		for (const url of found) {
			if (!extraSources.has(s.id)) extraSources.set(s.id, new Set());
			extraSources.get(s.id)!.add(url);
			if (!sourcesByUrl.has(url) && !DRY_RUN) {
				await db.from('fee_waiver_sources').upsert({ url, school_id: s.id, kind: 'discovered' }, { onConflict: 'url', ignoreDuplicates: true });
				log(`  discovered ${url} for ${s.name}`);
			}
		}
	}
}

async function readReports(entries: any[], schoolsById: Map<string, any>, extraSources: Map<string, Set<string>>, candidates: { name: string; url: string }[]) {
	const reports = await loadAll(
		'fee_waiver_reports',
		'id, entry_id, school_name, report_type, evidence_url',
		(q) => q.eq('status', 'new').is('auto_checked_at', null).not('evidence_url', 'is', null)
	);
	for (const r of reports) {
		stats.reports_read++;
		const entry = entries.find((e) => e.id === r.entry_id);
		const school = entry ? schoolsById.get(entry.school_id) : null;
		const site = school ? siteOf(school.website_url || school.grad_admissions_url || entry.official_source_url || '') : undefined;
		// Evidence on another website counts only through the university pages it links to.
		const eduUrls = await universityPagesLinkedFrom(normaliseUrl(r.evidence_url), site || undefined, 2);
		for (const url of eduUrls) {
			if (entry) {
				if (!extraSources.has(entry.school_id)) extraSources.set(entry.school_id, new Set());
				extraSources.get(entry.school_id)!.add(url);
				if (!DRY_RUN)
					await db.from('fee_waiver_sources').upsert(
						{ url, school_id: entry.school_id, kind: 'report' },
						{ onConflict: 'url', ignoreDuplicates: true }
					);
			} else if (r.report_type === 'new_waiver') {
				candidates.push({ name: r.school_name ?? '', url });
			}
		}
		if (!DRY_RUN) await db.from('fee_waiver_reports').update({ auto_checked_at: new Date().toISOString() }).eq('id', r.id);
	}
}

// ---------------------------------------------------------------------------
// Step 3: re-check entries against their pages
// ---------------------------------------------------------------------------
const CHECK_SYSTEM = `You keep a database of graduate school application fee waivers accurate.
You get one stored record (an "entry" for one school unit, with its "routes" = ways to get the fee waived) and text from official pages.
Report only differences the page text states explicitly. Never guess or infer beyond the text.
Every change needs "quote": an exact excerpt copied character for character from the page text (8 to 40 words) that proves it, and "source_url": the page it came from.
Dates are YYYY-MM-DD. If a date on the page has no year, use the year implied by the record's entry cycle only if unambiguous; otherwise skip it.
Ignore text about other units, programs or schools than the record's unit, unless the page states a school-wide rule that covers the unit.
A deadline or event date that has simply passed does NOT mean the route ended. Only report a route in "ended_routes" if the page says the waiver is no longer offered or was discontinued.
If the page now gives dates for a later cycle (for example new info session dates), report them as route_changes, and change entry_cycle / cycle_year if the record's cycle should move forward.
Allowed entry fields: ${ENTRY_FIELDS.join(', ')}. Allowed route fields: ${ROUTE_FIELDS.join(', ')}.
waiver_type / headline_type values: ${WAIVER_TYPES.join(', ')}. intl_eligible values: ${INTL.join(', ')}.
Return JSON only:
{"still_matches": boolean,
 "entry_changes": [{"field": string, "new": any, "quote": string, "source_url": string}],
 "route_changes": [{"route_id": string, "field": string, "new": any, "quote": string, "source_url": string}],
 "ended_routes": [{"route_id": string, "quote": string, "source_url": string}],
 "new_routes": [{"waiver_type": string, "title": string, "eligibility": string|null, "intl_eligible": string, "how_to_get": string|null, "code": string|null, "event_name": string|null, "event_url": string|null, "opens_on": string|null, "closes_on": string|null, "apply_by": string|null, "deadline_rule": string|null, "limit_note": string|null, "quote": string, "source_url": string}],
 "notes": string}
"new_routes" are ways to avoid the fee for this unit that the record does not list yet. Titles are short (max 8 words). Use empty arrays when nothing changed.
ROUTE RULES (keep the list short and useful to a reader):
- One route per distinct way to get the fee waived. When a page lists several service or partner programs together (AmeriCorps, Peace Corps, Teach For America, McNair, PPIA, Leadership Alliance, military, alumni and so on), make ONE route for the group and name the programs in "eligibility". Military or veteran waivers may be their own route only if the page treats them separately.
- Never add a route that an existing route already covers, even under a different name or inside another route's eligibility text.
- If the unit already waives the fee for all applicants, do not add narrower routes for the same unit and cycle.
- Titles name the waiver plainly (for example "Need-based fee waiver", "Virtual open house waiver"). No vague titles such as "Program-specific waiver categories"; skip a route you cannot describe concretely.`;

/** Finds which fetched page a quote is really on; returns its URL or null. */
function locateQuote(quote: string, preferred: string | undefined, pages: FetchedPage[]): string | null {
	const holding = pages.filter((p) => p.ok && quoteOnPage(quote, p.text));
	if (!holding.length) return null;
	// The university's own page beats any other page carrying the same words.
	const edu = holding.filter((p) => isEduHost(p.finalUrl));
	const pool = edu.length ? edu : holding;
	const pref = pool.find((p) => preferred && (normaliseUrl(preferred) === p.url || normaliseUrl(preferred) === normaliseUrl(p.finalUrl)));
	return (pref ?? pool[0]).finalUrl;
}

async function checkEntry(
	entry: any,
	school: any,
	routes: any[],
	urls: string[],
	storedSources: Map<string, any>,
	hasPending: boolean,
	failedLlmUrls: Set<string>
) {
	const label = `${school.name} · ${entry.unit_name}`;
	stats.entries_checked++;
	const pages = await Promise.all(urls.map((u) => fetcher.get(u)));
	// Non-university sources (event platforms, blogs): also read the university pages they link to,
	// so a change can be confirmed on the school's own site before it goes live.
	const schoolSite = siteOf(school.website_url || school.grad_admissions_url || entry.official_source_url || '');
	for (const p of pages.filter((x) => x.ok && !isEduHost(x.finalUrl))) {
		for (const u of await universityPagesLinkedFrom(p.url, schoolSite || undefined, 2)) {
			if (!pages.some((x) => x.url === u)) pages.push(await fetcher.get(u));
		}
	}
	const okPages = pages.filter((p) => p.ok);
	const failed = pages.filter((p) => !p.ok);

	const changed = okPages.filter((p) => storedSources.get(p.url)?.content_hash !== p.hash);
	const hasClosed = routes.some((r) => r.status === 'closed');
	const staleLlm = okPages.some((p) => {
		const at = storedSources.get(p.url)?.last_llm_checked_at;
		return !at || (Date.now() - Date.parse(at)) / 86400000 > RECHECK_CLOSED_AFTER_DAYS;
	});
	const needsLlm = changed.length > 0 || (hasClosed && staleLlm);
	const citedOk = okPages.some((p) => p.url === normaliseUrl(entry.official_source_url));

	const why = (f: FetchedPage) =>
		f.error === 'blocked by robots.txt'
			? 'the site asks bots not to read this page'
			: f.status === 403
				? 'the site refused automated requests (HTTP 403)'
				: f.error ?? 'unknown error';
	// Blocked pages stay blocked: mention them the first week, then every 4th week, not every summary.
	const remind = failed.length > 0 && (storedSources.get(failed[0].url)?.consecutive_failures ?? 0) % 4 === 0;
	if (!okPages.length) {
		if (remind) problems.push(`${label}: not checked, ${why(failed[0])}. Check ${failed[0].url} by hand.`);
		return;
	}
	if (failed.length && remind) {
		problems.push(`${label}: ${failed.length} of ${pages.length} pages not readable (${why(failed[0])}: ${failed[0].url}); checked the rest`);
	}

	if (!needsLlm) {
		if (citedOk && !hasPending && !failed.some((f) => f.url === normaliseUrl(entry.official_source_url))) {
			const out = await record(
				{
					action: 'reverify',
					entry_id: entry.id,
					school_id: school.id,
					changes: {},
					payload: { route_ids: routes.filter((r) => r.source_url && urls.includes(normaliseUrl(r.source_url))).map((r) => r.id) },
					risk: 'low',
					status: 'pending',
					fingerprint: `reverify:${entry.id}:${today}`
				},
				true,
				label
			);
			if (out === 'applied') stats.entries_reconfirmed++;
		}
		return;
	}

	if (llm.budgetLeft <= 0) {
		problems.push(`${label}: page changed but the model budget for this run was used up; will retry next week`);
		okPages.forEach((p) => failedLlmUrls.add(p.url));
		return;
	}

	stats.llm_checks++;
	log(`  model check: ${label} (${changed.length} changed page(s))`);
	const record_ = {
		entry: Object.fromEntries(['unit_name', 'degree_levels', 'summary', 'official_source_url', ...ENTRY_FIELDS].map((f) => [f, entry[f]])),
		school: school.name,
		routes: routes.map((r) => ({ route_id: r.id, status: r.status, ...Object.fromEntries(ROUTE_FIELDS.map((f) => [f, r[f]])) }))
	};
	const sourcesText = okPages.map((p) => `=== SOURCE ${p.finalUrl} ===\n${p.relevant || p.text.slice(0, 8000)}`).join('\n\n');
	let result: any;
	try {
		result = await llm.json(CHECK_SYSTEM, `Today is ${today}.\n\nSTORED RECORD:\n${JSON.stringify(record_, null, 1)}\n\nPAGE TEXT:\n${sourcesText.slice(0, 40000)}`);
	} catch (e: any) {
		stats.errors++;
		problems.push(`${label}: model check failed (${String(e?.message ?? e).slice(0, 200)}); will retry next week`);
		okPages.forEach((p) => failedLlmUrls.add(p.url));
		return;
	}
	okPages.forEach((p) => llmCheckedUrls.add(p.url));

	let accepted = 0;
	let queuedOrApplied = 0;

	// Entry field changes → one change row
	const entryChanges: FieldChanges = {};
	let entryRisk: ChangeRow['risk'] = 'medium';
	let entryEvidence: { url: string; quote: string } | null = null;
	let entryEdu = true;
	for (const c of Array.isArray(result?.entry_changes) ? result.entry_changes : []) {
		if (!(ENTRY_FIELDS as readonly string[]).includes(c?.field)) continue;
		const { ok, value } = cleanValue(c.field, c.new);
		if (!ok || sameValue(entry[c.field], value)) continue;
		const at = c.quote ? locateQuote(c.quote, c.source_url, okPages) : null;
		if (!at || !evidenceSupports(c.field, value, c.quote)) {
			stats.dropped_unverified++;
			continue;
		}
		entryChanges[c.field] = { old: entry[c.field] ?? null, new: value, quote: c.quote, source_url: at } as any;
		if (riskFor(c.field, value) === 'high') entryRisk = 'high';
		entryEdu = entryEdu && isEduHost(at);
		entryEvidence ??= { url: at, quote: c.quote };
	}
	if (Object.keys(entryChanges).length) {
		accepted++;
		const fp = Object.entries(entryChanges).map(([f, v]) => `${f}=${v.new}`).sort().join('&');
		const out = await record(
			{
				action: 'update_entry',
				entry_id: entry.id,
				school_id: school.id,
				changes: entryChanges,
				evidence_url: entryEvidence!.url,
				evidence_quote: entryEvidence!.quote,
				risk: entryRisk,
				status: 'pending',
				fingerprint: `update_entry:${entry.id}:${fp}`
			},
			entryEdu,
			label
		);
		if (out === 'applied' || out === 'queued' || out === 'duplicate') queuedOrApplied++;
	}

	// Route field changes → one change row per route
	const byRoute = new Map<string, { changes: FieldChanges; risk: ChangeRow['risk']; edu: boolean; ev: { url: string; quote: string } }>();
	for (const c of Array.isArray(result?.route_changes) ? result.route_changes : []) {
		const route = routes.find((r) => r.id === c?.route_id);
		if (!route || route.status === 'ended' || !(ROUTE_FIELDS as readonly string[]).includes(c?.field)) continue;
		const { ok, value } = cleanValue(c.field, c.new);
		if (!ok || sameValue(route[c.field], value)) continue;
		const at = c.quote ? locateQuote(c.quote, c.source_url, okPages) : null;
		if (!at || !evidenceSupports(c.field, value, c.quote)) {
			stats.dropped_unverified++;
			continue;
		}
		const g = byRoute.get(route.id) ?? { changes: {} as FieldChanges, risk: 'medium' as ChangeRow['risk'], edu: true, ev: { url: at, quote: c.quote } };
		g.changes[c.field] = { old: route[c.field] ?? null, new: value, quote: c.quote, source_url: at } as any;
		if (riskFor(c.field, value) === 'high') g.risk = 'high';
		g.edu = g.edu && isEduHost(at);
		byRoute.set(route.id, g);
	}
	for (const [routeId, g] of byRoute) {
		accepted++;
		const route = routes.find((r) => r.id === routeId);
		const fp = Object.entries(g.changes).map(([f, v]) => `${f}=${v.new}`).sort().join('&');
		const out = await record(
			{
				action: 'update_route',
				entry_id: entry.id,
				route_id: routeId,
				school_id: school.id,
				changes: g.changes,
				evidence_url: g.ev.url,
				evidence_quote: g.ev.quote,
				risk: g.risk,
				status: 'pending',
				fingerprint: `update_route:${routeId}:${fp}`
			},
			g.edu,
			`${label} · ${route.title}`
		);
		if (out !== 'failed') queuedOrApplied++;
	}

	// Ended routes: always high risk (queued)
	for (const c of Array.isArray(result?.ended_routes) ? result.ended_routes : []) {
		const route = routes.find((r) => r.id === c?.route_id);
		if (!route || route.status === 'ended') continue;
		const at = c.quote ? locateQuote(c.quote, c.source_url, okPages) : null;
		if (!at) {
			stats.dropped_unverified++;
			continue;
		}
		accepted++;
		await record(
			{
				action: 'end_route',
				entry_id: entry.id,
				route_id: route.id,
				school_id: school.id,
				changes: { status: { old: route.status, new: 'ended' } },
				evidence_url: at,
				evidence_quote: c.quote,
				risk: 'high',
				status: 'pending',
				fingerprint: `end_route:${route.id}`
			},
			isEduHost(at),
			`${label} · ${route.title}`
		);
		queuedOrApplied++;
	}

	// New routes (capped per entry per run, so one noisy page can't flood a school's listing)
	let newRoutes = 0;
	for (const n of Array.isArray(result?.new_routes) ? result.new_routes : []) {
		if (newRoutes >= MAX_NEW_ROUTES) {
			log(`  skipped extra new route for ${label}: ${n?.title} (limit ${MAX_NEW_ROUTES} per run)`);
			continue;
		}
		const route: Record<string, unknown> = {};
		let valid = WAIVER_TYPES.includes(n?.waiver_type) && n.waiver_type !== 'none' && typeof n?.title === 'string' && n.title.trim();
		for (const f of ROUTE_FIELDS) {
			if (n?.[f] === undefined || n[f] === null || n[f] === '') continue;
			const { ok, value } = cleanValue(f, n[f]);
			if (ok) route[f] = value;
			else if (['opens_on', 'closes_on', 'apply_by'].includes(f)) valid = false;
		}
		if (!route.intl_eligible) route.intl_eligible = 'unclear';
		if (!valid) continue;
		if (routes.some((r) => slugify(r.title) === slugify(String(route.title)))) continue;
		const at = n.quote ? locateQuote(n.quote, n.source_url, okPages) : null;
		const datesOk = ['opens_on', 'closes_on', 'apply_by'].every((f) => !route[f] || dateInQuote(String(route[f]), n.quote));
		if (!at || !datesOk) {
			stats.dropped_unverified++;
			continue;
		}
		route.source_url = at;
		route.source_type = 'official_page';
		accepted++;
		await record(
			{
				action: 'add_route',
				entry_id: entry.id,
				school_id: school.id,
				changes: {},
				payload: { route },
				evidence_url: at,
				evidence_quote: n.quote,
				risk: 'medium',
				status: 'pending',
				fingerprint: `add_route:${entry.id}:${slugify(String(route.title))}`
			},
			isEduHost(at),
			label
		);
		queuedOrApplied++;
		newRoutes++;
	}

	if (!DRY_RUN) {
		await db.from('fee_waiver_entries').update({ last_checked_at: new Date().toISOString() }).eq('id', entry.id);
	}

	// Nothing to change and the model says the page still matches → re-confirmed.
	if (accepted === 0 && result?.still_matches !== false && citedOk && !hasPending) {
		const out = await record(
			{
				action: 'reverify',
				entry_id: entry.id,
				school_id: school.id,
				changes: {},
				payload: { route_ids: routes.filter((r) => r.source_url && urls.includes(normaliseUrl(r.source_url))).map((r) => r.id) },
				risk: 'low',
				status: 'pending',
				fingerprint: `reverify:${entry.id}:${today}`
			},
			true,
			label
		);
		if (out === 'applied') stats.entries_reconfirmed++;
	} else if (accepted === 0 && result?.still_matches === false) {
		problems.push(`${label}: the model thinks the page no longer matches but gave no checkable change (${String(result?.notes ?? '').slice(0, 200)})`);
	}
	void queuedOrApplied;
}

// ---------------------------------------------------------------------------
// Step 4: find new schools
// ---------------------------------------------------------------------------
const SEARCH_SYSTEM = `You research graduate school application fee waivers in the United States.
Find pages, preferably official university pages on .edu domains, that currently describe a way for graduate applicants to get the application fee waived or that charge no graduate application fee, for the upcoming admission cycle. Prefer waivers open to international applicants.
Return JSON only: {"candidates": [{"school_name": string, "url": string}]}. Only include pages you actually found in search results. If the waiver is announced on another site (an event platform, a newsletter), give that page; it will be checked against the university's own page it links to.`;

const NEW_SCHOOL_SYSTEM = `You turn an official US university page into a fee waiver database record. Use only facts stated in the page text.
Every route needs "quote": an exact excerpt copied character for character from the page text (8 to 40 words) proving it.
Dates YYYY-MM-DD (skip a date if the year is unclear). waiver_type / headline_type: ${WAIVER_TYPES.join(', ')}. intl_eligible: ${INTL.join(', ')}. degree_levels subset of: ${DEGREES.join(', ')}.
headline_type is the best route for an international applicant. summary: at most 2 short factual sentences.
Return JSON only:
{"is_fee_waiver_page": boolean,
 "school": {"name": string, "aliases": string[], "region": string|null, "city": string|null},
 "entry": {"unit_name": string, "degree_levels": string[], "entry_cycle": string, "cycle_year": number, "fee_amount": number|null, "fee_currency": "USD", "fee_notes": string|null, "headline_type": string, "intl_eligible": string, "summary": string, "fee_quote": string|null},
 "routes": [{"waiver_type": string, "title": string, "eligibility": string|null, "intl_eligible": string, "how_to_get": string|null, "code": string|null, "event_name": string|null, "event_url": string|null, "opens_on": string|null, "closes_on": string|null, "apply_by": string|null, "deadline_rule": string|null, "limit_note": string|null, "quote": string}]}
unit_name is the admitting unit, e.g. "Graduate School" or "College of Engineering".
Titles are short (max 8 words).
ROUTE RULES (keep the list short and useful to a reader):
- One route per distinct way to get the fee waived. When a page lists several service or partner programs together (AmeriCorps, Peace Corps, Teach For America, McNair, PPIA, Leadership Alliance, military, alumni and so on), make ONE route for the group and name the programs in "eligibility". Military or veteran waivers may be their own route only if the page treats them separately.
- Never add a route that an existing route already covers, even under a different name or inside another route's eligibility text.
- If the unit already waives the fee for all applicants, do not add narrower routes for the same unit and cycle.
- Titles name the waiver plainly (for example "Need-based fee waiver", "Virtual open house waiver"). No vague titles such as "Program-specific waiver categories"; skip a route you cannot describe concretely.`;

async function discoverNewSchools(schools: any[], extraCandidates: { name: string; url: string }[]) {
	const knownSites = new Set<string>();
	const knownNames = new Set<string>();
	for (const s of schools) {
		[s.website_url, s.grad_admissions_url].filter(Boolean).forEach((u: string) => knownSites.add(siteOf(u)));
		[s.name, ...(s.aliases ?? [])].forEach((n: string) => knownNames.add(slugify(n)));
	}
	const candidates: { name: string; url: string }[] = [...extraCandidates];

	if (MAX_NEW_SCHOOLS > 0 && llm.budgetLeft > 2) {
		try {
			const known = schools.map((s) => s.name).join('; ');
			const { text, urls } = await llm.search(
				SEARCH_SYSTEM,
				`Today is ${today}. Find up to ${MAX_NEW_SCHOOLS * 2} US schools not in this list: ${known}`
			);
			let parsed: any = {};
			try {
				parsed = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
			} catch {
				/* fall back to cited URLs */
			}
			for (const c of parsed?.candidates ?? []) if (c?.url) candidates.push({ name: String(c.school_name ?? ''), url: String(c.url) });
			for (const u of urls) if (!candidates.some((c) => c.url === u)) candidates.push({ name: '', url: u });
		} catch (e: any) {
			problems.push(`New school search failed: ${String(e?.message ?? e).slice(0, 200)}`);
		}
	}

	const seenSites = new Set<string>();
	let added = 0;
	for (const c of candidates) {
		if (added >= MAX_NEW_SCHOOLS || llm.budgetLeft <= 0) break;
		let url = normaliseUrl(c.url.replace(/[?&]utm_[^&]+/g, ''));
		if (!isEduHost(url)) {
			// Found on another site: only go ahead if it links to the university's own page.
			const linked = await universityPagesLinkedFrom(url, undefined, 1);
			if (!linked.length) continue;
			url = linked[0];
		}
		const site = siteOf(url);
		if (knownSites.has(site) || seenSites.has(site)) continue;
		if (c.name && knownNames.has(slugify(c.name))) continue;
		seenSites.add(site);

		const page = await fetcher.get(url);
		if (!page.ok) continue;
		let r: any;
		try {
			stats.llm_checks++;
			r = await llm.json(NEW_SCHOOL_SYSTEM, `Today is ${today}. Page URL: ${page.finalUrl}\n\nPAGE TEXT:\n${(page.relevant || page.text).slice(0, 30000)}`);
		} catch (e: any) {
			problems.push(`New school ${url}: model failed (${String(e?.message ?? e).slice(0, 120)})`);
			continue;
		}
		if (!r?.is_fee_waiver_page || !r?.school?.name || !r?.entry?.unit_name) continue;
		if (knownNames.has(slugify(r.school.name))) continue;

		const routes: any[] = [];
		for (const n of r.routes ?? []) {
			if (!WAIVER_TYPES.includes(n?.waiver_type) || n.waiver_type === 'none' || !n?.title) continue;
			if (!quoteOnPage(n.quote, page.text)) {
				stats.dropped_unverified++;
				continue;
			}
			const route: Record<string, unknown> = { source_url: page.finalUrl, source_type: 'official_page' };
			let ok = true;
			for (const f of ROUTE_FIELDS) {
				if (n[f] === undefined || n[f] === null || n[f] === '') continue;
				const v = cleanValue(f, n[f]);
				if (v.ok) route[f] = v.value;
				else if (['opens_on', 'closes_on', 'apply_by'].includes(f)) ok = false;
			}
			if (['opens_on', 'closes_on', 'apply_by'].some((f) => route[f] && !dateInQuote(String(route[f]), n.quote))) ok = false;
			if (!route.intl_eligible) route.intl_eligible = 'unclear';
			if (ok) routes.push(route);
		}
		if (!routes.length) continue;

		const e = r.entry;
		const fee = cleanValue('fee_amount', e.fee_amount);
		const feeOk = e.fee_amount === null || e.fee_amount === undefined || (fee.ok && e.fee_quote && quoteOnPage(e.fee_quote, page.text) && evidenceSupports('fee_amount', fee.value, e.fee_quote));
		const cycleYear = cleanValue('cycle_year', e.cycle_year);
		const headline = WAIVER_TYPES.includes(e.headline_type) && e.headline_type !== 'none' ? e.headline_type : routes[0].waiver_type;
		if (!cycleYear.ok || Number(cycleYear.value) < Number(today.slice(0, 4))) continue;
		const schoolSlug = slugify(r.school.name);
		const unitSlug = slugify(e.unit_name) || 'graduate-school';
		const payload = {
			school: {
				slug: schoolSlug,
				name: String(r.school.name).trim(),
				aliases: Array.isArray(r.school.aliases) ? r.school.aliases.filter((a: any) => typeof a === 'string').slice(0, 5) : [],
				country_code: 'US',
				region: r.school.region ?? null,
				city: r.school.city ?? null,
				website_url: `https://${new URL(page.finalUrl).hostname}`,
				grad_admissions_url: page.finalUrl
			},
			entry: {
				unit_name: String(e.unit_name).trim(),
				unit_slug: unitSlug,
				degree_levels: (Array.isArray(e.degree_levels) ? e.degree_levels : []).filter((d: string) => DEGREES.includes(d)),
				entry_cycle: typeof e.entry_cycle === 'string' && e.entry_cycle.trim() ? e.entry_cycle.trim() : `Fall ${cycleYear.value}`,
				cycle_year: cycleYear.value,
				fee_amount: feeOk && fee.ok ? fee.value : null,
				fee_currency: 'USD',
				fee_notes: typeof e.fee_notes === 'string' ? e.fee_notes.slice(0, 500) : null,
				headline_type: headline,
				intl_eligible: INTL.includes(e.intl_eligible) ? e.intl_eligible : 'unclear',
				summary: String(e.summary ?? '').slice(0, 400) || `${r.school.name} offers a graduate application fee waiver.`,
				official_source_url: page.finalUrl,
				editor_notes: `Added automatically by the weekly job on ${today} from ${page.finalUrl}.`
			},
			routes
		};
		const out = await record(
			{
				action: 'add_school',
				changes: {},
				payload,
				evidence_url: page.finalUrl,
				evidence_quote: routes[0] ? (r.routes.find((x: any) => x.title === routes[0].title)?.quote ?? null) : null,
				risk: 'medium',
				status: 'pending',
				fingerprint: `add_school:${schoolSlug}:${unitSlug}:${cycleYear.value}`
			},
			true,
			payload.school.name
		);
		if (out === 'applied' || out === 'queued') {
			added++;
			knownSites.add(site);
			knownNames.add(schoolSlug);
			if (out === 'applied') stats.new_schools++;
		}
	}
}

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------
function buildSummary(pendingTotal: number): { subject: string; text: string; html: string; markdown: string } {
	const lines: string[] = [];
	const md: string[] = [];
	const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
	const section = (title: string, items: string[]) => {
		if (!items.length) return;
		lines.push(`\n${title}`, ...items.map((i) => `- ${i}`));
		md.push(`\n### ${title}`, ...items.map((i) => `- ${i}`));
	};
	const head =
		`${stats.entries_checked} entries checked, ${stats.entries_reconfirmed} re-confirmed unchanged, ` +
		`${stats.applied} changes published, ${stats.new_schools} new schools, ${stats.routes_closed} routes closed, ` +
		`${pendingTotal} waiting for approval.`;
	lines.push(head);
	md.push(`## Fee waiver weekly update ${DRY_RUN ? '(dry run)' : ''}`, head);
	section('Published automatically', appliedChanges.map((c) => c.text + (c.url ? ` (${c.url})` : '')));
	section('Closed because the date passed', closedRoutes);
	section('Waiting for your approval', queuedChanges.map((c) => `${c.text}: ${c.reason}`));
	section('Needs a look', problems);
	const footer = `Review, approve or undo: ${SITE}/admin/fee-waivers`;
	lines.push('', footer);
	md.push('', footer, '', `Model calls ${llm.calls}, pages fetched ${fetcher.fetchCount}, mode ${MODE}.`);

	const htmlList = (title: string, items: string[]) =>
		items.length ? `<h3 style="font-size:15px;margin:18px 0 6px">${esc(title)}</h3><ul style="margin:0;padding-left:18px">${items.map((i) => `<li style="margin:3px 0">${esc(i)}</li>`).join('')}</ul>` : '';
	const html = `<div style="font-family:system-ui,Segoe UI,Arial,sans-serif;font-size:14px;color:#111;max-width:640px">
<p style="margin:0 0 10px">${esc(head)}</p>
${htmlList('Published automatically', appliedChanges.map((c) => c.text))}
${htmlList('Closed because the date passed', closedRoutes)}
${htmlList('Waiting for your approval', queuedChanges.map((c) => `${c.text}: ${c.reason}`))}
${htmlList('Needs a look', problems)}
<p style="margin:20px 0 0"><a href="${SITE}/admin/fee-waivers" style="background:#111;color:#fff;padding:9px 14px;border-radius:6px;text-decoration:none">Review, approve or undo</a></p>
</div>`;
	const nothing = !appliedChanges.length && !queuedChanges.length && !closedRoutes.length && !problems.length;
	const subject = nothing
		? `Fee waivers: no changes this week (${stats.entries_reconfirmed} re-confirmed)`
		: `Fee waivers: ${stats.applied} published, ${pendingTotal} to approve, ${stats.routes_closed} closed`;
	return { subject, text: lines.join('\n'), html, markdown: md.join('\n') };
}

async function sendSummaryEmail(subject: string, html: string, text: string) {
	const key = process.env.CUSTOMER_IO_API_KEY;
	if (!key) {
		log('CUSTOMER_IO_API_KEY not set: summary only in the GitHub run log.');
		return;
	}
	const res = await fetch('https://api-eu.customer.io/v1/send/email', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
		body: JSON.stringify({
			to: REPORT_TO,
			from: 'Abroaducate <hello@abroaducate.com>',
			subject,
			body: html,
			body_plain: text,
			identifiers: { email: REPORT_TO }
		})
	});
	if (!res.ok) log(`Summary email failed: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
	else log(`Summary emailed.`);
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function main() {
	log(`Fee waiver weekly update · ${today} · mode=${MODE} · model=${MODEL}${DRY_RUN ? ' · DRY RUN' : ''}${ONLY ? ` · only=${ONLY}` : ''}`);
	if (!(await startRun())) return;

	let schools = await loadAll('fee_waiver_schools', 'id, slug, name, aliases, website_url, grad_admissions_url');
	const allSchools = schools;
	if (ONLY) schools = schools.filter((s) => s.slug === ONLY);
	const schoolIds = new Set(schools.map((s) => s.id));
	const entries = (
		await loadAll('fee_waiver_entries', '*', (q) => q.eq('status', 'published').eq('auto_update', true))
	).filter((e) => schoolIds.has(e.school_id));
	const entryIds = new Set(entries.map((e) => e.id));
	const routes = (await loadAll('fee_waiver_routes', '*')).filter((r) => entryIds.has(r.entry_id));
	const sources = await loadAll('fee_waiver_sources', '*');
	const storedSources = new Map<string, any>(sources.map((s) => [s.url, s]));
	const pending = await loadAll('fee_waiver_changes', 'entry_id', (q) => q.eq('status', 'pending'));
	const pendingEntries = new Set(pending.map((p) => p.entry_id).filter(Boolean));
	const schoolById = new Map<string, any>(allSchools.map((s) => [s.id, s]));
	const entryLabel = new Map<string, string>(entries.map((e) => [e.id, `${schoolById.get(e.school_id)?.name} · ${e.unit_name}`]));
	log(`${schools.length} schools, ${entries.length} entries, ${routes.length} routes, ${sources.length} watched pages`);

	// 1. Close past routes
	await closePastRoutes(routes, entryLabel);

	// 2. Discovery inputs
	const extraSources = new Map<string, Set<string>>();
	for (const s of sources) {
		if ((s.kind === 'discovered' || s.kind === 'report') && s.school_id) {
			if (!extraSources.has(s.school_id)) extraSources.set(s.school_id, new Set());
			extraSources.get(s.school_id)!.add(s.url);
		}
	}
	const reportCandidates: { name: string; url: string }[] = [];
	if (DISCOVERY) {
		await discoverSchoolPages(schools, storedSources, extraSources);
		if (!ONLY) await readReports(entries, schoolById, extraSources, reportCandidates);
	}

	// 3. Check entries
	const failedLlmUrls = new Set<string>();
	const usedUrls = new Map<string, string>(); // url -> school_id
	for (const entry of entries) {
		const school = schoolById.get(entry.school_id);
		const entryRoutes = routes.filter((r) => r.entry_id === entry.id);
		const urls = new Set<string>();
		if (entry.official_source_url) urls.add(normaliseUrl(entry.official_source_url));
		for (const r of entryRoutes) {
			if (r.status === 'ended') continue;
			if (r.source_url && ['official_page', 'event_page', 'application_portal'].includes(r.source_type)) urls.add(normaliseUrl(r.source_url));
			if (r.event_url) urls.add(normaliseUrl(r.event_url));
		}
		for (const u of extraSources.get(entry.school_id) ?? []) urls.add(u);
		const list = [...urls].filter((u) => /^https?:\/\//.test(u)).slice(0, 6);
		list.forEach((u) => usedUrls.set(u, entry.school_id));
		try {
			await checkEntry(entry, school, entryRoutes, list, storedSources, pendingEntries.has(entry.id), failedLlmUrls);
		} catch (e: any) {
			stats.errors++;
			problems.push(`${entryLabel.get(entry.id)}: ${String(e?.message ?? e).slice(0, 200)}`);
		}
	}

	// Save page state (after all entries, so a page shared by several entries is compared once)
	for (const [url, schoolId] of usedUrls) {
		const page = await fetcher.get(url);
		const prev = storedSources.get(url);
		if (page.ok) stats.pages_fetched++;
		else stats.pages_failed++;
		const changedNow = page.ok && prev?.content_hash && prev.content_hash !== page.hash;
		if (changedNow) stats.pages_changed++;
		const failures = page.ok ? 0 : (prev?.consecutive_failures ?? 0) + 1;
		if (DRY_RUN) continue;
		const keepOldHash = failedLlmUrls.has(url);
		const row: Record<string, unknown> = {
			url,
			school_id: prev?.school_id ?? schoolId,
			kind: prev?.kind ?? 'cited',
			http_status: page.status,
			last_fetched_at: new Date().toISOString(),
			consecutive_failures: failures,
			last_error: page.ok ? null : page.error
		};
		if (page.ok) {
			row.last_ok_at = new Date().toISOString();
			if (!keepOldHash) {
				row.content_hash = page.hash;
				row.content_text = page.relevant.slice(0, 20000);
				row.last_llm_checked_at = llmCheckedUrls.has(url) ? new Date().toISOString() : (prev?.last_llm_checked_at ?? null);
				if (changedNow) row.last_changed_at = new Date().toISOString();
			}
		}
		const { error } = await db.from('fee_waiver_sources').upsert(row, { onConflict: 'url' });
		if (error) problems.push(`Could not save page state for ${url}: ${error.message}`);
	}

	// 4. New schools
	if (DISCOVERY && !ONLY) await discoverNewSchools(allSchools, reportCandidates);

	// 5. Summary
	const { count: pendingTotal } = DRY_RUN
		? { count: queuedChanges.length }
		: await db.from('fee_waiver_changes').select('id', { count: 'exact', head: true }).eq('status', 'pending');
	const summary = buildSummary(pendingTotal ?? 0);
	log('\n' + summary.text);
	if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary.markdown + '\n');
	if (!DRY_RUN) await sendSummaryEmail(summary.subject, summary.html, summary.text);
	await finishRun('completed', summary.text);
}

main().catch(async (e) => {
	console.error(e);
	try {
		await finishRun('failed', '', String(e?.message ?? e));
		if (!DRY_RUN) await sendSummaryEmail('Fee waivers: weekly update failed', `<p>The weekly fee waiver job failed: ${String(e?.message ?? e)}</p>`, String(e?.message ?? e));
	} catch {
		/* ignore */
	}
	process.exit(1);
});
