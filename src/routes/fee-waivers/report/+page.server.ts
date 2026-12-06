import type { Actions, PageServerLoad } from './$types';
import { fail } from '@sveltejs/kit';
import { TURNSTILE_SECRET_KEY } from '$env/static/private';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REPORT_TYPES = ['new_waiver', 'changed', 'ended', 'wrong_info'] as const;

export const load: PageServerLoad = async ({ url, locals }) => {
	const entryId = url.searchParams.get('entry');
	if (!entryId || !UUID.test(entryId)) return { entry: null };

	const { data } = await locals.supabase
		.from('fee_waiver_entries')
		.select('id, unit_name, school:fee_waiver_schools ( name )')
		.eq('id', entryId)
		.maybeSingle();
	if (!data) return { entry: null };
	const school = Array.isArray((data as any).school)
		? (data as any).school[0]
		: (data as any).school;
	return { entry: { id: data.id as string, label: `${school?.name ?? ''} · ${data.unit_name}` } };
};

export const actions: Actions = {
	default: async ({ request, locals, getClientAddress }) => {
		const form = await request.formData();
		const str = (k: string) => String(form.get(k) ?? '').trim();

		// Honeypot: real people never fill this hidden field.
		if (str('website')) return { success: true };

		const values = {
			entry_id: str('entry_id'),
			school_name: str('school_name'),
			report_type: str('report_type'),
			message: str('message'),
			evidence_url: str('evidence_url'),
			reporter_email: str('reporter_email')
		};

		const errors: Record<string, string> = {};
		if (!REPORT_TYPES.includes(values.report_type as any))
			errors.report_type = 'Choose what kind of change this is.';
		if (!values.entry_id && !values.school_name)
			errors.school_name = 'Tell us which university this is about.';
		if (values.school_name.length > 200)
			errors.school_name = 'Keep the university name under 200 characters.';
		if (values.message.length < 5 || values.message.length > 4000)
			errors.message = 'Describe the change in 5 to 4,000 characters.';
		if (values.evidence_url && !/^https?:\/\/\S+$/i.test(values.evidence_url))
			errors.evidence_url = 'Enter a full link starting with https://';
		if (values.evidence_url.length > 1000) errors.evidence_url = 'That link is too long.';
		if (values.reporter_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.reporter_email))
			errors.reporter_email = 'Enter a valid email or leave it blank.';
		if (values.entry_id && !UUID.test(values.entry_id)) values.entry_id = '';

		if (Object.keys(errors).length) return fail(400, { errors, values });

		// Cloudflare Turnstile (same check as the contact form)
		const token = str('cf-turnstile-response');
		let ip = '';
		try {
			ip = getClientAddress();
		} catch {
			/* not available in every adapter */
		}
		const verify = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				secret: TURNSTILE_SECRET_KEY,
				response: token,
				remoteip: ip || undefined
			})
		})
			.then((r) => r.json())
			.catch(() => ({ success: false }));
		if (!verify.success) {
			return fail(403, {
				errors: { form: 'Security check failed. Please refresh the page and try again.' },
				values
			});
		}

		const { error } = await locals.supabase.from('fee_waiver_reports').insert({
			entry_id: values.entry_id || null,
			school_name: values.school_name || null,
			report_type: values.report_type,
			message: values.message,
			evidence_url: values.evidence_url || null,
			reporter_email: values.reporter_email || null
		});
		if (error) {
			console.error('fee waiver report insert failed', error.message);
			return fail(500, { errors: { form: 'Something went wrong. Please try again.' }, values });
		}
		return { success: true };
	}
};
