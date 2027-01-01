import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Weekly scholarship deadline digest: content loading + email rendering.
 * Used by /api/cron/send-reminders. Kept small on purpose — every query here
 * counts against the Worker's per-request subrequest limit.
 */

const SITE = 'https://www.abroaducate.com';
const GREY_URL = 'https://app.grey.co/auth/register?referral=IAUZLT';

export interface DigestScholarship {
	id: string;
	title: string;
	provider: string | null;
	deadline: string | null;
	amount: string | null;
	location: string | null;
	level: string | null;
}

export interface DigestGuide {
	title: string;
	slug: string;
	excerpt: string | null;
}

export interface DigestContent {
	closingSoon: DigestScholarship[];
	newThisWeek: DigestScholarship[];
	guide: DigestGuide | null;
}

const FIELDS = 'id, title, provider, deadline, amount, location, level';

/** 3 queries: closing within 21 days, added in the last 7 days, latest published guide. */
export async function loadDigestContent(supabase: SupabaseClient): Promise<DigestContent> {
	const now = new Date();
	const nowIso = now.toISOString();
	// Start from tomorrow: a deadline that closes today is gone by the time most people read the email.
	const fromIso = new Date(now.getTime() + 864e5).toISOString();
	const in21 = new Date(now.getTime() + 21 * 864e5).toISOString();
	const weekAgo = new Date(now.getTime() - 7 * 864e5).toISOString();

	const [closing, fresh, guide] = await Promise.all([
		supabase
			.from('scholarships')
			.select(FIELDS)
			.gte('deadline', fromIso)
			.lte('deadline', in21)
			.order('deadline', { ascending: true })
			.limit(200),
		supabase
			.from('scholarships')
			.select(FIELDS)
			.gte('created_at', weekAgo)
			.or(`deadline.is.null,deadline.gte.${fromIso}`)
			.order('created_at', { ascending: false })
			.limit(12),
		supabase
			.from('blog_posts')
			.select('title, slug, excerpt')
			.eq('status', 'published')
			.lte('published_at', nowIso)
			.order('published_at', { ascending: false })
			.limit(1)
			.maybeSingle()
	]);

	// Spread "closing soon" across the 3-week window (max 2 per deadline day) and
	// drop near-duplicate titles the scraper sometimes inserts twice.
	const seen = new Set<string>();
	const perDay = new Map<string, number>();
	const closingSoon: DigestScholarship[] = [];
	for (const s of (closing.data ?? []) as DigestScholarship[]) {
		const key = titleKey(s.title);
		const day = (s.deadline ?? '').slice(0, 10);
		if (seen.has(key) || (perDay.get(day) ?? 0) >= 2) continue;
		seen.add(key);
		perDay.set(day, (perDay.get(day) ?? 0) + 1);
		closingSoon.push(s);
		if (closingSoon.length === 6) break;
	}

	const newThisWeek: DigestScholarship[] = [];
	for (const s of (fresh.data ?? []) as DigestScholarship[]) {
		const key = titleKey(s.title);
		if (seen.has(key)) continue;
		seen.add(key);
		newThisWeek.push(s);
		if (newThisWeek.length === 6) break;
	}

	return { closingSoon, newThisWeek, guide: (guide.data as DigestGuide) ?? null };
}

export function hasDigestContent(c: DigestContent): boolean {
	return c.closingSoon.length + c.newThisWeek.length > 0;
}

/** Leads with the closest deadline so the subject differs every week. */
export function digestSubject(c: DigestContent): string {
	const total = c.closingSoon.length + c.newThisWeek.length;
	const lead = c.closingSoon[0] ?? c.newThisWeek[0];
	if (!lead) return 'Your weekly scholarship deadlines';
	const more = total > 1 ? ` + ${total - 1} more` : '';
	return lead.deadline && c.closingSoon.length
		? `Closes ${fmtDayMonth(lead.deadline)}: ${shortTitle(lead.title)}${more}`
		: `New this week: ${shortTitle(lead.title)}${more}`;
}

export function unsubscribeUrl(email: string): string {
	return `${SITE}/newsletter/unsubscribe?email=${encodeURIComponent(email)}`;
}

// ---------------------------------------------------------------- helpers

/** First four significant words, lower-cased — enough to catch scraper duplicates. */
function titleKey(title: string): string {
	return title
		.toLowerCase()
		.replace(/[^a-z0-9 ]/g, ' ')
		.split(/\s+/)
		.filter((w) => w && !['the', 'of', 'at', 'for', 'in', 'and', 'a'].includes(w))
		.slice(0, 4)
		.join(' ');
}

/** Drops "| Fully Funded" style suffixes and trims to ~45 characters on a word boundary. */
function shortTitle(title: string): string {
	const t = title.split(/\s*[|(]/)[0].trim() || title.trim();
	if (t.length <= 45) return t;
	return t.slice(0, 45).replace(/\s+\S*$/, '').replace(/[,\s]+$/, '') + '…';
}

function fmtDayMonth(iso: string): string {
	return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

function esc(s: string | null | undefined): string {
	return String(s ?? '')
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

function fmtDate(iso: string): string {
	return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function daysLeft(iso: string): number {
	return Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 864e5));
}

function daysLeftLabel(iso: string): string {
	const d = daysLeft(iso);
	return d === 0 ? 'Closes today' : d === 1 ? '1 day left' : `${d} days left`;
}

function meta(s: DigestScholarship): string {
	return [s.provider, s.location].filter(Boolean).map(esc).join(' · ');
}

function scholarshipUrl(s: DigestScholarship): string {
	return `${SITE}/scholarships/${s.id}?utm_source=digest&utm_medium=email`;
}

// ---------------------------------------------------------------- HTML

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

function sectionHeading(label: string, note: string): string {
	return `
<tr><td style="padding:28px 32px 8px;">
  <p style="margin:0;font:700 12px/1.4 ${FONT};letter-spacing:1px;text-transform:uppercase;color:#f97316;">${label}</p>
  <p style="margin:4px 0 0;font:400 14px/1.5 ${FONT};color:#64748b;">${note}</p>
</td></tr>`;
}

function closingRow(s: DigestScholarship): string {
	const d = s.deadline ? daysLeft(s.deadline) : 99;
	const urgent = d <= 7;
	return `
<tr><td style="padding:6px 32px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${urgent ? '#fed7aa' : '#e2e8f0'};border-radius:10px;background:${urgent ? '#fff7ed' : '#ffffff'};">
    <tr>
      <td style="padding:14px 16px;">
        ${s.deadline ? `<p style="margin:0 0 6px;font:700 12px/1.3 ${FONT};color:${urgent ? '#c2410c' : '#0f172a'};">${daysLeftLabel(s.deadline)} <span style="font-weight:400;color:#94a3b8;">· ${fmtDate(s.deadline)}</span></p>` : ''}
        <a href="${scholarshipUrl(s)}" style="font:700 15px/1.35 ${FONT};color:#0f172a;text-decoration:none;">${esc(s.title)}</a>
        <p style="margin:4px 0 0;font:400 13px/1.4 ${FONT};color:#64748b;">${meta(s)}${s.amount ? `${meta(s) ? ' · ' : ''}${esc(s.amount)}` : ''}</p>
      </td>
    </tr>
  </table>
</td></tr>`;
}

function newRow(s: DigestScholarship): string {
	return `
<tr><td style="padding:10px 32px;border-bottom:1px solid #f1f5f9;">
  <a href="${scholarshipUrl(s)}" style="font:600 15px/1.35 ${FONT};color:#0f172a;text-decoration:none;">${esc(s.title)}</a>
  <p style="margin:3px 0 0;font:400 13px/1.4 ${FONT};color:#64748b;">${meta(s)}${s.deadline ? `${meta(s) ? ' · ' : ''}Deadline ${fmtDate(s.deadline)}` : ' · Rolling / check deadline'}</p>
</td></tr>`;
}

export function renderDigestHTML(c: DigestContent, opts: { email: string; registered: boolean }): string {
	const weekOf = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
	const preheader = c.closingSoon.length
		? `${c.closingSoon.length} deadlines in the next 3 weeks, starting with ${c.closingSoon[0].title}.`
		: `${c.newThisWeek.length} new scholarships added this week.`;

	const closing = c.closingSoon.length
		? sectionHeading('Closing soon', 'Deadlines in the next 3 weeks — apply first to these.') +
			c.closingSoon.map(closingRow).join('')
		: '';

	const fresh = c.newThisWeek.length
		? sectionHeading('New this week', 'Added to the Scholarship Radar in the last 7 days.') +
			c.newThisWeek.map(newRow).join('')
		: '';

	const guide = c.guide
		? `
<tr><td style="padding:28px 32px 0;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0f172a;border-radius:12px;">
    <tr><td style="padding:20px 22px;">
      <p style="margin:0;font:700 12px/1.4 ${FONT};letter-spacing:1px;text-transform:uppercase;color:#fdba74;">Guide of the week</p>
      <a href="${SITE}/blog/${esc(c.guide.slug)}?utm_source=digest&utm_medium=email" style="display:block;margin:6px 0 0;font:700 17px/1.35 ${FONT};color:#ffffff;text-decoration:none;">${esc(c.guide.title)}</a>
      ${c.guide.excerpt ? `<p style="margin:6px 0 0;font:400 14px/1.5 ${FONT};color:#cbd5e1;">${esc(c.guide.excerpt)}</p>` : ''}
      <a href="${SITE}/blog/${esc(c.guide.slug)}?utm_source=digest&utm_medium=email" style="display:inline-block;margin-top:12px;font:700 14px/1 ${FONT};color:#fdba74;text-decoration:none;">Read the guide →</a>
    </td></tr>
  </table>
</td></tr>`
		: '';

	return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<title>Scholarship deadlines this week</title>
</head>
<body style="margin:0;padding:0;background:#f1f5f9;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden;">

  <tr><td style="padding:24px 32px;border-bottom:1px solid #f1f5f9;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
      <td><a href="${SITE}?utm_source=digest&utm_medium=email" style="font:800 20px/1 ${FONT};color:#0f172a;text-decoration:none;">Abroad<span style="color:#f97316;">ucate</span></a></td>
      <td align="right" style="font:400 13px/1 ${FONT};color:#94a3b8;">Week of ${weekOf}</td>
    </tr></table>
  </td></tr>

  <tr><td style="padding:24px 32px 0;">
    <p style="margin:0;font:800 24px/1.25 ${FONT};color:#0f172a;">Your scholarship deadlines this week</p>
    <p style="margin:8px 0 0;font:400 15px/1.55 ${FONT};color:#475569;">Funded opportunities for international students, sorted so the closest deadlines come first. Tap any scholarship for eligibility and how to apply.</p>
  </td></tr>

  ${closing}
  ${fresh}
  ${guide}

  <tr><td align="center" style="padding:28px 32px 8px;">
    <a href="${SITE}/scholarships?utm_source=digest&utm_medium=email" style="display:inline-block;background:#f97316;color:#ffffff;font:700 15px/1 ${FONT};padding:15px 30px;border-radius:10px;text-decoration:none;">See all open scholarships</a>
  </td></tr>

  <tr><td style="padding:20px 32px 28px;">
    <p style="margin:0;font:400 13px/1.5 ${FONT};color:#64748b;border-top:1px solid #f1f5f9;padding-top:16px;">
      <strong style="color:#0f172a;">Paying application fees from Nigeria, Ghana or Kenya?</strong> A free <a href="${GREY_URL}" style="color:#f97316;">Grey.co</a> USD card can pay fees that local cards get declined for. <span style="color:#94a3b8;">(Partner link)</span>
    </p>
  </td></tr>

  <tr><td style="background:#f8fafc;padding:18px 32px;border-top:1px solid #e2e8f0;">
    <p style="margin:0;font:400 12px/1.6 ${FONT};color:#64748b;text-align:center;">
      You're getting this weekly email because you ${opts.registered ? 'have an Abroaducate account' : 'subscribed to Abroaducate scholarship updates'}.<br>
      <a href="${unsubscribeUrl(opts.email)}" style="color:#64748b;text-decoration:underline;">Unsubscribe</a> &nbsp;·&nbsp;
      <a href="${SITE}/privacy" style="color:#64748b;text-decoration:underline;">Privacy</a> &nbsp;·&nbsp;
      <a href="${SITE}" style="color:#64748b;text-decoration:underline;">abroaducate.com</a>
    </p>
  </td></tr>

</table>
</td></tr>
</table>
</body>
</html>`;
}

export function renderDigestText(c: DigestContent, opts: { email: string }): string {
	const line = (s: DigestScholarship) =>
		`- ${s.title}${s.provider ? ` (${s.provider})` : ''}${s.deadline ? ` — deadline ${fmtDate(s.deadline)}` : ''}\n  ${scholarshipUrl(s)}`;
	const out: string[] = ['Your scholarship deadlines this week — Abroaducate', ''];
	if (c.closingSoon.length) out.push('CLOSING SOON (next 3 weeks)', ...c.closingSoon.map(line), '');
	if (c.newThisWeek.length) out.push('NEW THIS WEEK', ...c.newThisWeek.map(line), '');
	if (c.guide) out.push(`GUIDE OF THE WEEK: ${c.guide.title}`, `${SITE}/blog/${c.guide.slug}`, '');
	out.push(`All open scholarships: ${SITE}/scholarships`, '', `Unsubscribe: ${unsubscribeUrl(opts.email)}`);
	return out.join('\n');
}

// ---------------------------------------------------------------- batching

/**
 * Renders the digest once and returns a cheap per-recipient fill-in.
 * Rendering per recipient cost 130-300 ms of CPU per 40 emails, far beyond what
 * a free-plan Worker request is allowed; only the unsubscribe link differs.
 */
export function prepareDigest(c: DigestContent, registered: boolean) {
	const token = 'DIGEST-RECIPIENT-TOKEN';
	const subject = digestSubject(c);
	const html = renderDigestHTML(c, { email: token, registered }).split(token);
	const text = renderDigestText(c, { email: token }).split(token);
	return (email: string) => {
		const e = encodeURIComponent(email);
		return { subject, html: html.join(e), text: text.join(e) };
	};
}
