// Checks that keep the model honest: values must be well-formed and backed by the quoted page text.

import { isoToday, type ChangeRow } from '../../src/lib/server/feeWaiverUpdates/apply.ts';

export const WAIVER_TYPES = ['no_fee', 'automatic', 'request', 'code', 'event', 'partner_program', 'none'];
export const INTL = ['yes', 'no', 'unclear'];
export const DEGREES = ['masters', 'phd', 'doctorate', 'mba', 'certificate', 'undergrad'];

export const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

export function validDate(v: unknown, today = isoToday()): v is string {
	if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
	const d = new Date(`${v}T00:00:00Z`);
	if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) return false;
	const days = (d.getTime() - Date.parse(`${today}T00:00:00Z`)) / 86400000;
	return days > -400 && days < 900;
}

/** The quote must mention the date (day + month) it supports. */
export function dateInQuote(iso: string, quote: string): boolean {
	const [, m, d] = iso.split('-').map(Number);
	const q = quote.toLowerCase();
	const month = MONTHS[m - 1];
	const dayRe = new RegExp(`(^|\\D)0?${d}(st|nd|rd|th)?(\\D|$)`);
	if (q.includes(month) && dayRe.test(q)) return true;
	return new RegExp(`(^|\\D)0?${m}[/.-]0?${d}([/.-]|\\D|$)`).test(q);
}

export function cleanValue(field: string, v: unknown): { ok: boolean; value: unknown } {
	if (v === undefined) return { ok: false, value: null };
	if (v === null || v === '') return { ok: !['title', 'waiver_type', 'headline_type', 'intl_eligible', 'entry_cycle', 'cycle_year', 'fee_currency'].includes(field), value: null };
	switch (field) {
		case 'opens_on':
		case 'closes_on':
		case 'apply_by':
			return { ok: validDate(v), value: v };
		case 'fee_amount': {
			const n = Number(String(v).replace(/[$,\s]/g, ''));
			return { ok: Number.isFinite(n) && n >= 0 && n < 2000, value: n };
		}
		case 'cycle_year': {
			const n = Number(v);
			return { ok: Number.isInteger(n) && n >= 2025 && n <= 2035, value: n };
		}
		case 'fee_currency':
			return { ok: typeof v === 'string' && /^[A-Z]{3}$/.test(v), value: v };
		case 'waiver_type':
		case 'headline_type':
			return { ok: WAIVER_TYPES.includes(String(v)), value: String(v) };
		case 'intl_eligible':
			return { ok: INTL.includes(String(v)), value: String(v) };
		case 'event_url':
			return { ok: typeof v === 'string' && /^https?:\/\//.test(v), value: v };
		default:
			return { ok: typeof v === 'string' && v.trim().length > 0 && v.length <= 1200, value: typeof v === 'string' ? v.trim() : v };
	}
}

export function evidenceSupports(field: string, value: unknown, quote: string): boolean {
	if (value === null) return true;
	if (['opens_on', 'closes_on', 'apply_by'].includes(field)) return dateInQuote(String(value), quote);
	if (field === 'fee_amount') return quote.replace(/,/g, '').includes(String(value)) || (value === 0 && /no (application )?fee|free|waive/i.test(quote));
	if (field === 'code') return quote.toLowerCase().includes(String(value).toLowerCase());
	if (field === 'cycle_year') return quote.includes(String(value));
	return true;
}

export function riskFor(field: string, value: unknown): ChangeRow['risk'] {
	if (field === 'intl_eligible' && value === 'no') return 'high';
	if ((field === 'headline_type' || field === 'waiver_type') && value === 'none') return 'high';
	return 'medium';
}

export const slugify = (s: string) =>
	s
		.normalize('NFKD')
		.replace(/[̀-ͯ]/g, '')
		.toLowerCase()
		.replace(/&/g, ' and ')
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 80);

